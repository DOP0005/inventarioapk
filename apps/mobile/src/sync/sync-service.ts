import {
  pullResponseSchema,
  pushResponseSchema,
  type SyncOperation,
} from '@inventario/contracts';
import type { AuthSession } from '@inventario/contracts';

import { applyRemoteProduct, applyRemoteProductUpdate } from '../catalog/product-repository';
import { applyRemoteInventoryEntry } from '../inventory/inventory-repository';
import { applyRemoteInventoryControl } from '../inventory/inventory-repository';
import { getDatabase } from '../database/database';
import { applyRemoteCommerce } from '../commerce/commerce-repository';
import { recoverRejectedOperation } from './rejection-recovery';
import { applyRemoteSettings } from '../settings/settings-repository';
import { retryPendingTransfers } from '../inventory/inventory-api';

const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:3001';

interface OutboxRow {
  operation_id: string;
  business_id: string;
  device_id: string;
  user_id: string;
  schema_version: number;
  operation_type: SyncOperation['type'];
  occurred_at: string;
  payload: string;
}

export interface SyncStatus {
  readonly pending: number;
  readonly rejected: number;
  readonly lastSyncedAt: string | null;
}

export async function synchronize(identity: AuthSession): Promise<void> {
  if(identity.role==='owner')await retryPendingTransfers(identity);
  await push(identity);
  let hasMore = true;
  while (hasMore) {
    hasMore = await pull(identity);
  }
}

export async function getSyncStatus(): Promise<SyncStatus> {
  const database = await getDatabase();
  const counts = await database.getFirstAsync<{
    pending: number;
    rejected: number;
  }>(
    `select
       sum(case when status = 'pending' then 1 else 0 end) as pending,
       sum(case when status = 'rejected' then 1 else 0 end) as rejected
     from sync_outbox`,
  );
  const lastSync = await database.getFirstAsync<{ value: string }>(
    "select value from sync_metadata where key = 'last_synced_at'",
  );
  const transfers=await database.getFirstAsync<{count:number}>('select count(*) count from pending_transfers');
  return {
    pending: (counts?.pending ?? 0)+(transfers?.count??0),
    rejected: counts?.rejected ?? 0,
    lastSyncedAt: lastSync?.value ?? null,
  };
}

async function push(identity: AuthSession): Promise<void> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<OutboxRow>(
    `select operation_id, business_id, device_id, user_id, schema_version,
            operation_type, occurred_at, payload
       from sync_outbox
      where status = 'pending'
      order by occurred_at
      limit 100`,
  );
  if (rows.length === 0) return;
  const attemptAt=new Date().toISOString();for(const row of rows)await database.runAsync(`update sync_outbox set attempt_count=attempt_count+1,last_attempt_at=? where operation_id=?`,attemptAt,row.operation_id);

  const operations: SyncOperation[] = rows.map((row) => ({
    operationId: row.operation_id,
    businessId: row.business_id,
    deviceId: row.device_id,
    userId: row.user_id,
    schemaVersion: 1,
    type: row.operation_type,
    occurredAt: row.occurred_at,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
  }));
  const response = await fetch(`${apiUrl}/v1/sync/push`, {
    method: 'POST',
    headers: headers(identity),
    body: JSON.stringify({ operations }),
  });
  if (!response.ok) {
    throw new Error(`El servidor rechazó la sincronización (${response.status})`);
  }
  const result = pushResponseSchema.parse(await response.json());

  await database.withTransactionAsync(async () => {
    for (const operationId of result.accepted) {
      await database.runAsync(
        "update sync_outbox set status = 'confirmed' where operation_id = ?",
        operationId,
      );
    }
    for (const rejection of [...result.rejected].reverse()) {
      const row=rows.find((item)=>item.operation_id===rejection.operationId);
      if(row) await recoverRejectedOperation({operationId:row.operation_id,businessId:row.business_id,deviceId:row.device_id,userId:row.user_id,schemaVersion:1,type:row.operation_type,occurredAt:row.occurred_at,payload:JSON.parse(row.payload) as Record<string,unknown>});
      await database.runAsync(
        `update sync_outbox
            set status = 'rejected', rejection_code = ?, rejection_message = ?
          where operation_id = ?`,
        rejection.code,
        rejection.message,
        rejection.operationId,
      );
    }
  });
}

async function pull(identity: AuthSession): Promise<boolean> {
  const database = await getDatabase();
  const storedCursor = await database.getFirstAsync<{ value: string }>(
    "select value from sync_metadata where key = 'server_cursor'",
  );
  const cursor = storedCursor?.value ?? '0';
  const response = await fetch(
    `${apiUrl}/v1/sync/pull?cursor=${encodeURIComponent(cursor)}`,
    { headers: headers(identity) },
  );
  if (!response.ok) {
    throw new Error(`No se pudieron descargar cambios (${response.status})`);
  }
  const result = pullResponseSchema.parse(await response.json());

  await database.withTransactionAsync(async () => {
    for (const operation of result.operations) {
      if (operation.type === 'product.created') {
        await applyRemoteProduct(
          operation.businessId,
          operation.payload,
          operation.occurredAt,
        );
      } else if(operation.type==='product.updated'){
        await applyRemoteProductUpdate(operation.businessId,operation.payload);
      } else if (operation.type === 'inventory.entry.recorded') {
        await applyRemoteInventoryEntry(operation);
      } else if (operation.type === 'inventory.transfer.recorded' || operation.type === 'inventory.count.started' || operation.type === 'inventory.count.confirmed' || operation.type === 'inventory.count.cancelled') {
        await applyRemoteInventoryControl(operation, identity.deviceId);
      } else if (operation.type === 'sale.completed' || operation.type === 'sale.reversed' || operation.type === 'cash.session.opened' || operation.type === 'cash.movement.recorded' || operation.type === 'cash.session.closed') {
        await applyRemoteCommerce(operation, identity.deviceId);
      } else if(operation.type==='settings.updated') {
        await applyRemoteSettings(operation);
      }
    }
    await database.runAsync(
      `insert into sync_metadata (key, value) values ('server_cursor', ?)
       on conflict (key) do update set value = excluded.value`,
      result.nextCursor,
    );
    await database.runAsync(
      `insert into sync_metadata (key, value) values ('last_synced_at', ?)
       on conflict (key) do update set value = excluded.value`,
      new Date().toISOString(),
    );
  });

  return result.hasMore;
}

function headers(identity: AuthSession): Record<string, string> {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${identity.accessToken}`,
  };
}
