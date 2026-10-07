import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ConfirmInventoryCountInput } from './types';
import type { AuthContext } from '../auth/auth-context';
import { DatabaseService } from '../database/database.service';

@Injectable()
export class InventoryService {
  constructor(private readonly database: DatabaseService) {}

  async devices(businessId: string) {
    const result = await this.database.query<{
      id: string;
      name: string;
      is_active: boolean;
    }>(
      'select id, name, is_active from devices where business_id = $1 order by name',
      [businessId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      isActive: row.is_active,
    }));
  }

  async deactivateDevice(auth: AuthContext, deviceId: string) {
    if (deviceId === auth.deviceId)
      throw new BadRequestException(
        'No podés desactivar el teléfono que estás usando',
      );
    return this.database.transaction(async (client) => {
      const result = await client.query(
        'update devices set is_active=false where id=$1 and business_id=$2 and is_active=true returning 1',
        [deviceId, auth.businessId],
      );
      if (!result.rowCount)
        throw new NotFoundException(
          'El teléfono no existe o ya está desactivado',
        );
      await client.query(
        'update sessions set revoked_at=now() where device_id=$1 and business_id=$2 and revoked_at is null',
        [deviceId, auth.businessId],
      );
      return { ok: true };
    });
  }

  async transfer(
    auth: AuthContext,
    input: {
      operationId: string;
      transferId: string;
      productId: string;
      toDeviceId: string;
      quantity: string;
    },
  ) {
    return this.database.transaction(async (client) => {
      const duplicate = await client.query(
        'select 1 from inventory_transfers where operation_id = $1',
        [input.operationId],
      );
      if (duplicate.rowCount) return { accepted: true };
      const activeCount = await client.query(
        "select 1 from inventory_counts where business_id=$1 and status in ('awaiting_devices','counting')",
        [auth.businessId],
      );
      if (activeCount.rowCount)
        throw new ConflictException(
          'El inventario está bloqueado por un conteo físico',
        );
      const target = await client.query(
        'select 1 from devices where id = $1 and business_id = $2 and is_active',
        [input.toDeviceId, auth.businessId],
      );
      if (!target.rowCount || input.toDeviceId === auth.deviceId)
        throw new BadRequestException('El teléfono destino no es válido');
      const source = await client.query<{ average_cost_cup_minor: string }>(
        `update device_product_stock set quantity = quantity - $1, updated_at = now()
          where business_id = $2 and device_id = $3 and product_id = $4 and quantity >= $1
          returning average_cost_cup_minor::text`,
        [input.quantity, auth.businessId, auth.deviceId, input.productId],
      );
      const cost = source.rows[0]?.average_cost_cup_minor;
      if (!cost)
        throw new ConflictException('No hay stock suficiente en este teléfono');
      await client.query(
        `insert into device_product_stock (business_id, device_id, product_id, quantity, average_cost_cup_minor)
         values ($1, $2, $3, $4, $5)
         on conflict (business_id, device_id, product_id) do update set
           average_cost_cup_minor = round((device_product_stock.quantity * device_product_stock.average_cost_cup_minor + excluded.quantity * excluded.average_cost_cup_minor) / nullif(device_product_stock.quantity + excluded.quantity, 0))::bigint,
           quantity = device_product_stock.quantity + excluded.quantity, updated_at = now()`,
        [
          auth.businessId,
          input.toDeviceId,
          input.productId,
          input.quantity,
          cost,
        ],
      );
      const payload = {
        transferId: input.transferId,
        productId: input.productId,
        fromDeviceId: auth.deviceId,
        toDeviceId: input.toDeviceId,
        quantity: input.quantity,
        unitCostCupMinor: cost,
      };
      await client.query(
        `insert into inventory_transfers (id, business_id, product_id, from_device_id, to_device_id, quantity, unit_cost_cup_minor, operation_id) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          input.transferId,
          auth.businessId,
          input.productId,
          auth.deviceId,
          input.toDeviceId,
          input.quantity,
          cost,
          input.operationId,
        ],
      );
      await client.query(
        `insert into inventory_movements (id,business_id,product_id,device_id,related_device_id,movement_type,quantity_delta,unit_cost_cup_minor,operation_id,occurred_at) values ($1,$2,$3,$4,$5,'transfer_out',-($6::numeric),$7,$8,now()),($9,$2,$3,$5,$4,'transfer_in',$6::numeric,$7,$8,now())`,
        [
          randomUUID(),
          auth.businessId,
          input.productId,
          auth.deviceId,
          input.toDeviceId,
          input.quantity,
          cost,
          input.operationId,
          randomUUID(),
        ],
      );
      await this.insertOperation(
        client,
        input.operationId,
        auth,
        'inventory.transfer.recorded',
        payload,
      );
      return { accepted: true };
    });
  }

  async startCount(auth: AuthContext) {
    return this.database.transaction(async (client) => {
      const countId = randomUUID();
      const operationId = randomUUID();
      try {
        await client.query(
          `insert into inventory_counts (id,business_id,started_by_user_id,status,start_operation_id) values ($1,$2,$3,'awaiting_devices',$4)`,
          [countId, auth.businessId, auth.userId, operationId],
        );
      } catch (error) {
        if (isUnique(error))
          throw new ConflictException('Ya existe un conteo activo');
        throw error;
      }
      const devices = await client.query<{ id: string }>(
        'select id from devices where business_id=$1 and is_active',
        [auth.businessId],
      );
      for (const device of devices.rows)
        await client.query(
          'insert into inventory_count_devices (count_id,device_id) values ($1,$2)',
          [countId, device.id],
        );
      const payload = {
        countId,
        requiredDeviceIds: devices.rows.map((item) => item.id),
      };
      await this.insertOperation(
        client,
        operationId,
        auth,
        'inventory.count.started',
        payload,
      );
      return payload;
    });
  }

  async acknowledgeCount(auth: AuthContext, countId: string) {
    await this.database.transaction(async (client) => {
      const synchronized = await client.query(
        `select 1 from inventory_counts c join sync_operations o on o.operation_id=c.start_operation_id join devices d on d.id=$2 and d.business_id=c.business_id where c.id=$1 and c.business_id=$3 and d.last_pulled_sequence>=o.server_sequence`,
        [countId, auth.deviceId, auth.businessId],
      );
      if (!synchronized.rowCount)
        throw new ConflictException(
          'Este teléfono debe sincronizar el inicio del conteo antes de confirmarlo',
        );
      const result = await client.query(
        `update inventory_count_devices set acknowledged_at=now() where count_id=$1 and device_id=$2 and acknowledged_at is null returning 1`,
        [countId, auth.deviceId],
      );
      if (!result.rowCount)
        throw new NotFoundException('Conteo no disponible para este teléfono');
      const pending = await client.query<{ count: string }>(
        'select count(*)::text as count from inventory_count_devices where count_id=$1 and acknowledged_at is null',
        [countId],
      );
      if (pending.rows[0]?.count === '0')
        await client.query(
          `update inventory_counts set status='counting' where id=$1 and status='awaiting_devices'`,
          [countId],
        );
    });
    return { ok: true };
  }

  async confirmCount(
    auth: AuthContext,
    countId: string,
    input: ConfirmInventoryCountInput,
  ) {
    return this.database.transaction(async (client) => {
      const count = await client.query(
        'select 1 from inventory_counts where id=$1 and business_id=$2 and status=$3 for update',
        [countId, auth.businessId, 'counting'],
      );
      if (!count.rowCount)
        throw new ConflictException(
          'El conteo todavía no está listo para confirmar',
        );
      const products = await client.query<{ id: string }>(
        'select id::text from products where business_id=$1 order by id',
        [auth.businessId],
      );
      const expectedProducts = new Set(products.rows.map((row) => row.id));
      const lineProducts = new Set(input.lines.map((line) => line.productId));
      if (
        lineProducts.size !== input.lines.length ||
        lineProducts.size !== expectedProducts.size ||
        [...expectedProducts].some((id) => !lineProducts.has(id))
      )
        throw new BadRequestException(
          'El conteo debe incluir una línea para cada producto del catálogo',
        );
      const countDevices = await client.query<{ device_id: string }>(
        'select device_id::text from inventory_count_devices where count_id=$1',
        [countId],
      );
      const allowedDevices = new Set(
        countDevices.rows.map((row) => row.device_id),
      );
      const allocationKeys = new Set<string>();
      for (const allocation of input.allocations) {
        const key = `${allocation.productId}:${allocation.deviceId}`;
        if (allocationKeys.has(key))
          throw new BadRequestException(
            'La distribución contiene asignaciones duplicadas',
          );
        allocationKeys.add(key);
        if (
          !expectedProducts.has(allocation.productId) ||
          !allowedDevices.has(allocation.deviceId)
        )
          throw new BadRequestException(
            'La distribución contiene productos o teléfonos ajenos al conteo',
          );
      }
      const operationId = randomUUID();
      for (const line of input.lines) {
        const allocated = input.allocations
          .filter((item) => item.productId === line.productId)
          .reduce((sum, item) => sum + scaled(item.quantity), 0n);
        if (allocated !== scaled(line.countedQuantity))
          throw new BadRequestException(
            'La distribución debe coincidir con el conteo físico',
          );
      }
      const costs = new Map<string, string>();
      for (const line of input.lines) {
        const current = await client.query<{ quantity: string; cost: string }>(
          `select coalesce(sum(quantity),0)::text quantity, coalesce(round(sum(quantity*average_cost_cup_minor)/nullif(sum(quantity),0)),0)::bigint::text cost from device_product_stock where business_id=$1 and product_id=$2`,
          [auth.businessId, line.productId],
        );
        const systemQuantity = current.rows[0]?.quantity ?? '0';
        costs.set(line.productId, current.rows[0]?.cost ?? '0');
        await client.query(
          `insert into inventory_count_lines values ($1,$2,$3,$4,$4::numeric-$3::numeric)`,
          [countId, line.productId, systemQuantity, line.countedQuantity],
        );
        const difference = formatScaled(
          scaled(line.countedQuantity) - scaled(systemQuantity),
        );
        if (difference !== '0') {
          await client.query(
            `insert into inventory_movements (id,business_id,product_id,device_id,movement_type,quantity_delta,unit_cost_cup_minor,operation_id,occurred_at) values ($1,$2,$3,$4,'count_adjustment',$5,$6,$7,now())`,
            [
              randomUUID(),
              auth.businessId,
              line.productId,
              auth.deviceId,
              difference,
              current.rows[0]?.cost ?? '0',
              operationId,
            ],
          );
        }
      }
      await client.query(
        'delete from device_product_stock where business_id=$1',
        [auth.businessId],
      );
      for (const allocation of input.allocations) {
        await client.query(
          `insert into device_product_stock (business_id,device_id,product_id,quantity,average_cost_cup_minor) values ($1,$2,$3,$4,$5)`,
          [
            auth.businessId,
            allocation.deviceId,
            allocation.productId,
            allocation.quantity,
            costs.get(allocation.productId) ?? '0',
          ],
        );
      }
      await client.query(
        `update inventory_counts set status='confirmed',confirmed_at=now() where id=$1`,
        [countId],
      );
      const payload = {
        countId,
        lines: input.lines,
        allocations: input.allocations.map((item) => ({
          ...item,
          averageCostCupMinor: costs.get(item.productId) ?? '0',
        })),
      };
      await this.insertOperation(
        client,
        operationId,
        auth,
        'inventory.count.confirmed',
        payload,
      );
      return { ok: true };
    });
  }

  async cancelCount(auth: AuthContext, countId: string) {
    return this.database.transaction(async (client) => {
      const cancelled = await client.query(
        `update inventory_counts set status='cancelled' where id=$1 and business_id=$2 and status in ('awaiting_devices','counting') returning 1`,
        [countId, auth.businessId],
      );
      if (!cancelled.rowCount)
        throw new ConflictException('El conteo no está activo');
      const operationId = randomUUID();
      await this.insertOperation(
        client,
        operationId,
        auth,
        'inventory.count.cancelled',
        { countId },
      );
      return { ok: true };
    });
  }

  private async insertOperation(
    client: import('pg').PoolClient,
    operationId: string,
    auth: AuthContext,
    type: string,
    payload: object,
  ) {
    await client.query(
      `insert into sync_operations (operation_id,business_id,device_id,user_id,schema_version,operation_type,occurred_at,payload) values ($1,$2,$3,$4,1,$5,now(),$6::jsonb)`,
      [
        operationId,
        auth.businessId,
        auth.deviceId,
        auth.userId,
        type,
        JSON.stringify(payload),
      ],
    );
  }
}

function scaled(value: string): bigint {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0'));
}
function formatScaled(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const fraction = (absolute % 1_000_000n)
    .toString()
    .padStart(6, '0')
    .replace(/0+$/, '');
  return `${negative ? '-' : ''}${absolute / 1_000_000n}${fraction ? `.${fraction}` : ''}`;
}
function isUnique(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505'
  );
}
