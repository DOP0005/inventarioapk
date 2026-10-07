import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  cashMovementRecordedPayloadSchema,
  cashSessionClosedPayloadSchema,
  cashSessionOpenedPayloadSchema,
  businessSettingsUpdatedPayloadSchema,
  inventoryEntryPayloadSchema,
  productCreatedPayloadSchema,
  productUpdatedPayloadSchema,
  saleCompletedPayloadSchema,
  saleReversedPayloadSchema,
  type PullResponse,
  type PushResponse,
  type SyncOperation,
} from '@inventario/contracts';
import type { PoolClient } from 'pg';

import { DatabaseService } from '../database/database.service';
import type { AuthContext } from '../auth/auth-context';

interface StoredOperationRow {
  server_sequence: string;
  operation_id: string;
  business_id: string;
  device_id: string;
  user_id: string;
  schema_version: number;
  operation_type: SyncOperation['type'];
  occurred_at: Date;
  received_at: Date;
  payload: Record<string, unknown>;
}

class RejectedOperationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

@Injectable()
export class SyncService {
  constructor(private readonly database: DatabaseService) {}

  async push(
    device: AuthContext,
    operations: readonly SyncOperation[],
  ): Promise<PushResponse> {
    const accepted: string[] = [];
    const rejected: PushResponse['rejected'] = [];

    for (const operation of operations) {
      try {
        this.assertOwnership(device, operation);
        this.assertPermission(device, operation);
        await this.database.transaction((client) =>
          this.storeAndApply(client, operation),
        );
        accepted.push(operation.operationId);
      } catch (error) {
        const rejection =
          error instanceof RejectedOperationError
            ? error
            : new RejectedOperationError(
                'INTERNAL_ERROR',
                'La operación no pudo aplicarse',
              );
        rejected.push({
          operationId: operation.operationId,
          code: rejection.code,
          message: rejection.message,
        });
      }
    }

    return {
      accepted,
      rejected,
      nextCursor: await this.latestCursor(device.businessId),
    };
  }

  async pull(device: AuthContext, cursor: bigint): Promise<PullResponse> {
    const limit = 200;
    const result = await this.database.query<StoredOperationRow>(
      `select server_sequence::text,
              operation_id::text,
              business_id::text,
              device_id::text,
              user_id::text,
              schema_version,
              operation_type,
              occurred_at,
              received_at,
              payload
         from sync_operations
        where business_id = $1
          and server_sequence > $2
        order by server_sequence
        limit $3`,
      [device.businessId, cursor.toString(), limit + 1],
    );

    const hasMore = result.rows.length > limit;
    const rows = result.rows.slice(0, limit);
    const operations = rows.map((row) => ({
      operationId: row.operation_id,
      businessId: row.business_id,
      deviceId: row.device_id,
      userId: row.user_id,
      schemaVersion: 1 as const,
      type: row.operation_type,
      occurredAt: row.occurred_at.toISOString(),
      receivedAt: row.received_at.toISOString(),
      serverSequence: row.server_sequence,
      payload: row.payload,
    }));

    const latest = BigInt(await this.latestCursor(device.businessId));
    const boundedCursor = cursor > latest ? latest : cursor;
    const nextCursor =
      operations.at(-1)?.serverSequence ?? boundedCursor.toString();
    await this.database.query(
      'update devices set last_pulled_sequence=greatest(last_pulled_sequence,$1),last_seen_at=now() where id=$2 and business_id=$3',
      [nextCursor, device.deviceId, device.businessId],
    );
    return {
      operations,
      nextCursor,
      hasMore,
    };
  }

  private assertOwnership(device: AuthContext, operation: SyncOperation): void {
    if (
      operation.businessId !== device.businessId ||
      operation.deviceId !== device.deviceId ||
      operation.userId !== device.userId
    ) {
      throw new RejectedOperationError(
        'IDENTITY_MISMATCH',
        'La operación no pertenece al negocio y dispositivo autenticados',
      );
    }
    if (
      (operation.type === 'sale.completed' ||
        operation.type === 'cash.session.opened' ||
        operation.type === 'cash.session.closed') &&
      device.role === 'warehouse'
    )
      throw new RejectedOperationError(
        'FORBIDDEN_OPERATION',
        'El almacenero no puede vender ni operar caja',
      );
  }

  private assertPermission(
    device: AuthContext,
    operation: SyncOperation,
  ): void {
    if (
      (operation.type === 'inventory.entry.recorded' ||
        operation.type === 'product.created' ||
        operation.type === 'product.updated') &&
      device.role === 'seller'
    ) {
      throw new RejectedOperationError(
        'FORBIDDEN_OPERATION',
        'El vendedor no puede modificar el catálogo ni registrar entradas',
      );
    }
    if (
      (operation.type === 'sale.reversed' ||
        operation.type === 'settings.updated' ||
        operation.type === 'cash.movement.recorded') &&
      device.role !== 'owner'
    ) {
      throw new RejectedOperationError(
        'OWNER_REQUIRED',
        'Solo el propietario puede autorizar esta operación',
      );
    }
  }

  private async storeAndApply(
    client: PoolClient,
    operation: SyncOperation,
  ): Promise<void> {
    const existing = await client.query(
      'select 1 from sync_operations where operation_id = $1',
      [operation.operationId],
    );
    if (existing.rowCount) {
      return;
    }

    await this.applyProjection(client, operation);
    await client.query(
      `insert into sync_operations (
         operation_id, business_id, device_id, user_id, schema_version,
         operation_type, occurred_at, payload
       ) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        operation.operationId,
        operation.businessId,
        operation.deviceId,
        operation.userId,
        operation.schemaVersion,
        operation.type,
        operation.occurredAt,
        JSON.stringify(operation.payload),
      ],
    );
  }

  private async applyProjection(
    client: PoolClient,
    operation: SyncOperation,
  ): Promise<void> {
    if (operation.type === 'inventory.entry.recorded') {
      await this.applyInventoryEntry(client, operation);
      return;
    }
    if (operation.type === 'cash.session.opened') {
      await this.applyCashOpened(client, operation);
      return;
    }
    if (operation.type === 'cash.movement.recorded') {
      await this.applyCashMovement(client, operation);
      return;
    }
    if (operation.type === 'cash.session.closed') {
      await this.applyCashClosed(client, operation);
      return;
    }
    if (operation.type === 'sale.completed') {
      await this.applySaleCompleted(client, operation);
      return;
    }
    if (operation.type === 'sale.reversed') {
      await this.applySaleReversed(client, operation);
      return;
    }
    if (operation.type === 'settings.updated') {
      const parsed = businessSettingsUpdatedPayloadSchema.safeParse(
        operation.payload,
      );
      if (!parsed.success)
        throw new RejectedOperationError(
          'INVALID_PAYLOAD',
          'La tasa de cambio no es válida',
        );
      await client.query(
        'update businesses set exchange_rate_cup_per_usd=$1 where id=$2',
        [parsed.data.exchangeRateCupPerUsd, operation.businessId],
      );
      return;
    }
    if (operation.type === 'product.updated') {
      const parsed = productUpdatedPayloadSchema.safeParse(operation.payload);
      if (!parsed.success)
        throw new RejectedOperationError(
          'INVALID_PAYLOAD',
          'Los datos del producto no son válidos',
        );
      const value = parsed.data;
      if (value.product.parentProductId) {
        const parent = await client.query(
          'select 1 from products where business_id=$1 and id=$2',
          [operation.businessId, value.product.parentProductId],
        );
        if (!parent.rowCount)
          throw new RejectedOperationError(
            'INVALID_PARENT_PRODUCT',
            'El producto padre no pertenece al negocio',
          );
      }
      try {
        const result = await client.query(
          `update products set sku=$1,name=$2,sale_price_cup_minor=$3,minimum_stock=$4,base_unit=$5,barcode=$6,category=$7,image_uri=$8,unit_kind=$9,attributes=$10::jsonb,units_per_package=$11,parent_product_id=$12,version=version+1,updated_at=now() where business_id=$13 and id=$14 and version=$15`,
          [
            value.product.sku,
            value.product.name,
            value.product.salePriceCupMinor,
            value.product.minimumStock,
            value.product.baseUnit,
            value.product.barcode,
            value.product.category,
            value.product.imageUri,
            value.product.unitKind,
            JSON.stringify(value.product.attributes),
            value.product.unitsPerPackage,
            value.product.parentProductId,
            operation.businessId,
            value.product.productId,
            value.expectedVersion,
          ],
        );
        if (!result.rowCount)
          throw new RejectedOperationError(
            'PRODUCT_VERSION_CONFLICT',
            'El producto cambió en otro teléfono; revisá los datos',
          );
      } catch (error) {
        if (error instanceof RejectedOperationError) throw error;
        if (isUnique(error))
          throw new RejectedOperationError(
            'PRODUCT_CONFLICT',
            'Ya existe otro producto con ese SKU o código de barras',
          );
        throw error;
      }
      return;
    }
    if (operation.type !== 'product.created') {
      throw new RejectedOperationError(
        'UNSUPPORTED_OPERATION',
        `La operación ${operation.type} todavía no está habilitada`,
      );
    }

    const parsed = productCreatedPayloadSchema.safeParse(operation.payload);
    if (!parsed.success) {
      throw new RejectedOperationError(
        'INVALID_PAYLOAD',
        'Los datos del producto no son válidos',
      );
    }
    const product = parsed.data;
    if (product.parentProductId) {
      const parent = await client.query(
        'select 1 from products where business_id=$1 and id=$2',
        [operation.businessId, product.parentProductId],
      );
      if (!parent.rowCount)
        throw new RejectedOperationError(
          'INVALID_PARENT_PRODUCT',
          'El producto padre no pertenece al negocio',
        );
    }
    const result = await client.query(
      `insert into products (
         id, business_id, sku, name, sale_price_cup_minor,
         minimum_stock, base_unit, barcode, created_by_operation_id,
         category, image_uri, unit_kind, attributes, units_per_package, parent_product_id
       ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15)
       on conflict do nothing`,
      [
        product.productId,
        operation.businessId,
        product.sku,
        product.name,
        product.salePriceCupMinor,
        product.minimumStock,
        product.baseUnit,
        product.barcode,
        operation.operationId,
        product.category,
        product.imageUri,
        product.unitKind,
        JSON.stringify(product.attributes),
        product.unitsPerPackage,
        product.parentProductId,
      ],
    );
    if (result.rowCount !== 1) {
      throw new RejectedOperationError(
        'PRODUCT_CONFLICT',
        'Ya existe un producto con ese identificador, SKU o código de barras',
      );
    }
  }

  private async applyInventoryEntry(
    client: PoolClient,
    operation: SyncOperation,
  ): Promise<void> {
    const activeCount = await client.query(
      "select 1 from inventory_counts where business_id=$1 and status in ('awaiting_devices','counting')",
      [operation.businessId],
    );
    if (activeCount.rowCount)
      throw new RejectedOperationError(
        'INVENTORY_LOCKED',
        'El inventario está bloqueado por un conteo físico',
      );
    const parsed = inventoryEntryPayloadSchema.safeParse(operation.payload);
    if (!parsed.success) {
      throw new RejectedOperationError(
        'INVALID_PAYLOAD',
        'Los datos de la entrada no son válidos',
      );
    }
    const entry = parsed.data;
    await client.query(
      `insert into inventory_movements (
         id, business_id, product_id, device_id, movement_type, quantity_delta,
         original_currency, original_unit_cost_minor, exchange_rate_cup_per_usd,
         unit_cost_cup_minor, operation_id, occurred_at
       ) values ($1, $2, $3, $4, 'entry', $5, $6, $7, $8, $9, $10, $11)`,
      [
        entry.entryId,
        operation.businessId,
        entry.productId,
        operation.deviceId,
        entry.quantity,
        entry.originalCurrency,
        entry.originalUnitCostMinor,
        entry.exchangeRateCupPerUsd,
        entry.unitCostCupMinor,
        operation.operationId,
        operation.occurredAt,
      ],
    );
    await client.query(
      `insert into device_product_stock (
         business_id, device_id, product_id, quantity, average_cost_cup_minor
       ) values ($1, $2, $3, $4, $5)
       on conflict (business_id, device_id, product_id) do update set
         average_cost_cup_minor = round((
           device_product_stock.quantity * device_product_stock.average_cost_cup_minor +
           excluded.quantity * excluded.average_cost_cup_minor
         ) / nullif(device_product_stock.quantity + excluded.quantity, 0))::bigint,
         quantity = device_product_stock.quantity + excluded.quantity,
         updated_at = now()`,
      [
        operation.businessId,
        operation.deviceId,
        entry.productId,
        entry.quantity,
        entry.unitCostCupMinor,
      ],
    );
  }

  private async applyCashOpened(
    client: PoolClient,
    operation: SyncOperation,
  ): Promise<void> {
    const parsed = cashSessionOpenedPayloadSchema.safeParse(operation.payload);
    if (!parsed.success)
      throw new RejectedOperationError(
        'INVALID_PAYLOAD',
        'Los datos de apertura no son válidos',
      );
    const payload = parsed.data;
    try {
      await client.query(
        `insert into cash_sessions(id,business_id,device_id,user_id,opening_cup_minor,opening_usd_minor,status,opened_at,opened_operation_id)
         values($1,$2,$3,$4,$5,$6,'open',$7,$8)`,
        [
          payload.cashSessionId,
          operation.businessId,
          operation.deviceId,
          operation.userId,
          payload.openingCupMinor,
          payload.openingUsdMinor,
          operation.occurredAt,
          operation.operationId,
        ],
      );
    } catch (error) {
      if (isUnique(error))
        throw new RejectedOperationError(
          'CASH_ALREADY_OPEN',
          'Ya existe una caja abierta en este teléfono',
        );
      throw error;
    }
  }

  private async applyCashMovement(
    client: PoolClient,
    operation: SyncOperation,
  ): Promise<void> {
    const parsed = cashMovementRecordedPayloadSchema.safeParse(
      operation.payload,
    );
    if (!parsed.success)
      throw new RejectedOperationError(
        'INVALID_PAYLOAD',
        'El movimiento de caja no es válido',
      );
    const payload = parsed.data;
    const active = await client.query(
      "select 1 from cash_sessions where id=$1 and business_id=$2 and device_id=$3 and status='open'",
      [payload.cashSessionId, operation.businessId, operation.deviceId],
    );
    if (!active.rowCount)
      throw new RejectedOperationError(
        'CASH_NOT_OPEN',
        'La caja indicada no está abierta',
      );
    if (payload.direction === 'out') {
      const balance = await client.query<{ amount: string }>(
        `select (case when $2='CUP' then s.opening_cup_minor else s.opening_usd_minor end + coalesce(sum(case when m.currency=$2 then case when m.movement_type in ('manual_out','refund') then -m.amount_minor else m.amount_minor end else 0 end),0))::text amount from cash_sessions s left join cash_movements m on m.cash_session_id=s.id where s.id=$1 group by s.id`,
        [payload.cashSessionId, payload.currency],
      );
      if (BigInt(balance.rows[0]?.amount ?? '0') < BigInt(payload.amountMinor))
        throw new RejectedOperationError(
          'INSUFFICIENT_CASH',
          'El retiro supera el efectivo esperado en caja',
        );
    }
    await client.query(
      `insert into cash_movements(id,business_id,cash_session_id,user_id,movement_type,currency,amount_minor,operation_id,reason,occurred_at)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        payload.movementId,
        operation.businessId,
        payload.cashSessionId,
        operation.userId,
        payload.direction === 'in' ? 'manual_in' : 'manual_out',
        payload.currency,
        payload.amountMinor,
        operation.operationId,
        payload.reason,
        operation.occurredAt,
      ],
    );
  }

  private async applyCashClosed(
    client: PoolClient,
    operation: SyncOperation,
  ): Promise<void> {
    const parsed = cashSessionClosedPayloadSchema.safeParse(operation.payload);
    if (!parsed.success)
      throw new RejectedOperationError(
        'INVALID_PAYLOAD',
        'El cierre de caja no es válido',
      );
    const payload = parsed.data;
    const expected = await client.query<{ cup: string; usd: string }>(
      `select (s.opening_cup_minor + coalesce(sum(case when m.currency='CUP' then case when m.movement_type in ('manual_out','refund') then -m.amount_minor else m.amount_minor end else 0 end),0))::text cup,
              (s.opening_usd_minor + coalesce(sum(case when m.currency='USD' then case when m.movement_type in ('manual_out','refund') then -m.amount_minor else m.amount_minor end else 0 end),0))::text usd
         from cash_sessions s left join cash_movements m on m.cash_session_id=s.id
        where s.id=$1 and s.business_id=$2 and s.device_id=$3 and s.status='open'
        group by s.id`,
      [payload.cashSessionId, operation.businessId, operation.deviceId],
    );
    const row = expected.rows[0];
    if (!row)
      throw new RejectedOperationError(
        'CASH_NOT_OPEN',
        'La caja indicada no está abierta',
      );
    await client.query(
      `update cash_sessions set status='closed',declared_cup_minor=$1,declared_usd_minor=$2,expected_cup_minor=$3,expected_usd_minor=$4,closed_at=$5,closed_operation_id=$6 where id=$7`,
      [
        payload.declaredCupMinor,
        payload.declaredUsdMinor,
        row.cup,
        row.usd,
        operation.occurredAt,
        operation.operationId,
        payload.cashSessionId,
      ],
    );
  }

  private async applySaleCompleted(
    client: PoolClient,
    operation: SyncOperation,
  ): Promise<void> {
    const parsed = saleCompletedPayloadSchema.safeParse(operation.payload);
    if (!parsed.success)
      throw new RejectedOperationError(
        'INVALID_PAYLOAD',
        'Los datos de la venta no son válidos',
      );
    const sale = parsed.data;
    if (
      new Set(sale.lines.map((line) => line.productId)).size !==
      sale.lines.length
    )
      throw new RejectedOperationError(
        'DUPLICATE_PRODUCT',
        'Un producto aparece más de una vez en la venta',
      );
    const count = await client.query(
      "select 1 from inventory_counts where business_id=$1 and status in ('awaiting_devices','counting')",
      [operation.businessId],
    );
    if (count.rowCount)
      throw new RejectedOperationError(
        'INVENTORY_LOCKED',
        'El inventario está bloqueado por un conteo físico',
      );
    const cash = await client.query(
      "select 1 from cash_sessions where id=$1 and business_id=$2 and device_id=$3 and status='open'",
      [sale.cashSessionId, operation.businessId, operation.deviceId],
    );
    if (!cash.rowCount)
      throw new RejectedOperationError(
        'CASH_NOT_OPEN',
        'La caja de la venta no está abierta',
      );
    let calculatedTotal = 0n;
    for (const line of sale.lines) {
      const product = await client.query<{
        sale_price_cup_minor: string;
        average_cost_cup_minor: string;
      }>(
        `select p.sale_price_cup_minor::text,s.average_cost_cup_minor::text from products p join device_product_stock s on s.business_id=p.business_id and s.product_id=p.id where p.business_id=$1 and p.id=$2 and s.device_id=$3`,
        [operation.businessId, line.productId, operation.deviceId],
      );
      const current = product.rows[0];
      if (
        !current ||
        current.sale_price_cup_minor !== line.unitPriceCupMinor ||
        current.average_cost_cup_minor !== line.unitCostCupMinor
      )
        throw new RejectedOperationError(
          'STALE_PRODUCT',
          'El precio o costo del producto cambió; revisá la venta',
        );
      const lineTotal = multiplyMinor(line.unitPriceCupMinor, line.quantity);
      if (lineTotal !== line.lineTotalCupMinor)
        throw new RejectedOperationError(
          'INVALID_TOTAL',
          'El total de una línea no coincide',
        );
      calculatedTotal += BigInt(lineTotal);
    }
    for (const payment of sale.payments) {
      const expected =
        payment.currency === 'CUP'
          ? payment.amountMinor
          : convertUsd(payment.amountMinor, sale.exchangeRateCupPerUsd);
      if (expected !== payment.cupEquivalentMinor)
        throw new RejectedOperationError(
          'INVALID_PAYMENT',
          'La conversión de un pago no coincide con la tasa de la venta',
        );
    }
    const paid = sale.payments.reduce(
      (sum, payment) => sum + BigInt(payment.cupEquivalentMinor),
      0n,
    );
    if (
      calculatedTotal.toString() !== sale.totalCupMinor ||
      paid !== calculatedTotal
    )
      throw new RejectedOperationError(
        'INVALID_TOTAL',
        'El total y los pagos de la venta no coinciden',
      );
    await client.query(
      `insert into sales(id,business_id,device_id,user_id,cash_session_id,total_cup_minor,exchange_rate_cup_per_usd,status,operation_id,occurred_at) values($1,$2,$3,$4,$5,$6,$7,'completed',$8,$9)`,
      [
        sale.saleId,
        operation.businessId,
        operation.deviceId,
        operation.userId,
        sale.cashSessionId,
        sale.totalCupMinor,
        sale.exchangeRateCupPerUsd,
        operation.operationId,
        operation.occurredAt,
      ],
    );
    for (const line of sale.lines) {
      const stock = await client.query(
        `update device_product_stock set quantity=quantity-$1,updated_at=now() where business_id=$2 and device_id=$3 and product_id=$4 and quantity >= $1`,
        [
          line.quantity,
          operation.businessId,
          operation.deviceId,
          line.productId,
        ],
      );
      if (!stock.rowCount)
        throw new RejectedOperationError(
          'INSUFFICIENT_STOCK',
          'No hay stock suficiente para completar la venta',
        );
      await client.query(
        `insert into sale_lines values($1,$2,$3,$4,$5,$6,$7)`,
        [
          line.lineId,
          sale.saleId,
          line.productId,
          line.quantity,
          line.unitPriceCupMinor,
          line.unitCostCupMinor,
          line.lineTotalCupMinor,
        ],
      );
      await client.query(
        `insert into inventory_movements(id,business_id,product_id,device_id,movement_type,quantity_delta,unit_cost_cup_minor,operation_id,occurred_at) values($1,$2,$3,$4,'sale',-($5::numeric),$6,$7,$8)`,
        [
          randomId(),
          operation.businessId,
          line.productId,
          operation.deviceId,
          line.quantity,
          line.unitCostCupMinor,
          operation.operationId,
          operation.occurredAt,
        ],
      );
    }
    for (const payment of sale.payments) {
      await client.query(
        `insert into sale_payments values($1,$2,$3,$4,$5,$6)`,
        [
          payment.paymentId,
          sale.saleId,
          payment.method,
          payment.currency,
          payment.amountMinor,
          payment.cupEquivalentMinor,
        ],
      );
      if (payment.method === 'cash')
        await client.query(
          `insert into cash_movements(id,business_id,cash_session_id,user_id,sale_id,movement_type,currency,amount_minor,operation_id,reason,occurred_at) values($1,$2,$3,$4,$5,'sale',$6,$7,$8,'Venta',$9)`,
          [
            randomId(),
            operation.businessId,
            sale.cashSessionId,
            operation.userId,
            sale.saleId,
            payment.currency,
            payment.amountMinor,
            operation.operationId,
            operation.occurredAt,
          ],
        );
    }
  }

  private async applySaleReversed(
    client: PoolClient,
    operation: SyncOperation,
  ): Promise<void> {
    const parsed = saleReversedPayloadSchema.safeParse(operation.payload);
    if (!parsed.success)
      throw new RejectedOperationError(
        'INVALID_PAYLOAD',
        'Los datos de la reversa no son válidos',
      );
    const reversal = parsed.data;
    const activeCash = await client.query(
      "select 1 from cash_sessions where id=$1 and business_id=$2 and device_id=$3 and status='open'",
      [reversal.cashSessionId, operation.businessId, operation.deviceId],
    );
    if (!activeCash.rowCount)
      throw new RejectedOperationError(
        'CASH_NOT_OPEN',
        'La caja de la reversa no está abierta',
      );
    const saleResult = await client.query<{
      device_id: string;
      cash_session_id: string;
    }>(
      `update sales set status='reversed',reversed_at=$1,reversal_operation_id=$2,reversal_reason=$3 where id=$4 and business_id=$5 and status='completed' returning device_id::text,cash_session_id::text`,
      [
        operation.occurredAt,
        operation.operationId,
        reversal.reason,
        reversal.saleId,
        operation.businessId,
      ],
    );
    const sale = saleResult.rows[0];
    if (!sale)
      throw new RejectedOperationError(
        'SALE_NOT_REVERSIBLE',
        'La venta no existe o ya fue reversada',
      );
    const lines = await client.query<{
      id: string;
      product_id: string;
      quantity: string;
      unit_cost_cup_minor: string;
    }>(
      'select id::text,product_id::text,quantity::text,unit_cost_cup_minor::text from sale_lines where sale_id=$1',
      [reversal.saleId],
    );
    for (const line of lines.rows) {
      await client.query(
        `update device_product_stock set quantity=quantity+$1,updated_at=now() where business_id=$2 and device_id=$3 and product_id=$4`,
        [line.quantity, operation.businessId, sale.device_id, line.product_id],
      );
      await client.query(
        `insert into inventory_movements(id,business_id,product_id,device_id,movement_type,quantity_delta,unit_cost_cup_minor,operation_id,occurred_at) values($1,$2,$3,$4,'sale_reversal',$5,$6,$7,$8)`,
        [
          randomId(),
          operation.businessId,
          line.product_id,
          sale.device_id,
          line.quantity,
          line.unit_cost_cup_minor,
          operation.operationId,
          operation.occurredAt,
        ],
      );
    }
    const payments = await client.query<{
      currency: string;
      amount_minor: string;
    }>(
      "select currency,amount_minor::text from sale_payments where sale_id=$1 and method='cash'",
      [reversal.saleId],
    );
    for (const payment of payments.rows)
      await client.query(
        `insert into cash_movements(id,business_id,cash_session_id,user_id,sale_id,movement_type,currency,amount_minor,operation_id,reason,occurred_at) values($1,$2,$3,$4,$5,'refund',$6,$7,$8,$9,$10)`,
        [
          randomId(),
          operation.businessId,
          reversal.cashSessionId,
          operation.userId,
          reversal.saleId,
          payment.currency,
          payment.amount_minor,
          operation.operationId,
          reversal.reason,
          operation.occurredAt,
        ],
      );
  }

  private async latestCursor(businessId: string): Promise<string> {
    const result = await this.database.query<{ cursor: string }>(
      `select coalesce(max(server_sequence), 0)::text as cursor
         from sync_operations
        where business_id = $1`,
      [businessId],
    );
    return result.rows[0]?.cursor ?? '0';
  }
}

function isUnique(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505'
  );
}
function randomId(): string {
  return randomUUID();
}
function scaled(value: string): bigint {
  const [w = '0', f = ''] = value.split('.');
  return BigInt(w) * 1_000_000n + BigInt(f.padEnd(6, '0'));
}
function multiplyMinor(minor: string, quantity: string): string {
  return (
    (BigInt(minor) * scaled(quantity) + 500_000n) /
    1_000_000n
  ).toString();
}
function convertUsd(minor: string, rate: string): string {
  return ((BigInt(minor) * scaled(rate) + 500_000n) / 1_000_000n).toString();
}
