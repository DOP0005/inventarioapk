import * as Crypto from 'expo-crypto';
import { countCancelledPayloadSchema, countConfirmedPayloadSchema, countStartedPayloadSchema, inventoryEntryPayloadSchema, stockTransferPayloadSchema, type AuthSession, type InventoryEntryPayload, type SyncOperation } from '@inventario/contracts';
import { convertUsdToCup, weightedAverageCost } from '@inventario/domain';
import { getDatabase } from '../database/database';

export interface StockRow { productId: string; name: string; sku: string; barcode:string|null; quantity: string; averageCostCupMinor: string; salePriceCupMinor:string }

export async function getInventoryControlState(): Promise<{ locked: boolean; countId: string | null }> {
  const database=await getDatabase();
  const locked=await database.getFirstAsync<{value:string}>(`select value from sync_metadata where key='inventory_locked'`);
  const count=await database.getFirstAsync<{value:string}>(`select value from sync_metadata where key='active_count_id'`);
  return { locked: locked?.value==='1', countId: count?.value??null };
}

export async function recordInventoryEntry(
  session: AuthSession,
  input: Omit<InventoryEntryPayload, 'entryId' | 'unitCostCupMinor'>,
): Promise<void> {
  const database = await getDatabase();
  if((await getInventoryControlState()).locked) throw new Error('El inventario está bloqueado por un conteo físico');
  const unitCostCupMinor = input.originalCurrency === 'CUP'
    ? input.originalUnitCostMinor
    : convertUsdToCup(BigInt(input.originalUnitCostMinor), input.exchangeRateCupPerUsd).toString();
  const payload: InventoryEntryPayload = { ...input, entryId: Crypto.randomUUID(), unitCostCupMinor };
  const operation: SyncOperation = {
    operationId: Crypto.randomUUID(), businessId: session.businessId, deviceId: session.deviceId,
    userId: session.userId, schemaVersion: 1, type: 'inventory.entry.recorded',
    occurredAt: new Date().toISOString(), payload,
  };
  await database.withTransactionAsync(async () => {
    await applyEntry(operation.operationId, operation.businessId, operation.deviceId, operation.occurredAt, payload);
    await database.runAsync(
      `insert into sync_outbox (operation_id, business_id, device_id, user_id, schema_version, operation_type, occurred_at, payload)
       values (?, ?, ?, ?, 1, ?, ?, ?)`,
      operation.operationId, operation.businessId, operation.deviceId, operation.userId,
      operation.type, operation.occurredAt, JSON.stringify(payload),
    );
  });
}

export async function applyRemoteInventoryEntry(operation: SyncOperation): Promise<void> {
  const payload = inventoryEntryPayloadSchema.parse(operation.payload);
  await applyEntry(operation.operationId, operation.businessId, operation.deviceId, operation.occurredAt, payload);
}

export async function applyRemoteInventoryControl(operation: SyncOperation, localDeviceId: string): Promise<void> {
  const database=await getDatabase();
  if(operation.type==='inventory.count.started') {
    const payload=countStartedPayloadSchema.parse(operation.payload);
    await database.runAsync(`insert into sync_metadata(key,value) values('active_count_id',?) on conflict(key) do update set value=excluded.value`,payload.countId);
    await database.runAsync(`insert into sync_metadata(key,value) values('inventory_locked','1') on conflict(key) do update set value='1'`);
    return;
  }
  if(operation.type==='inventory.count.confirmed') {
    const payload=countConfirmedPayloadSchema.parse(operation.payload);
    for(const line of payload.lines){const balances=await database.getAllAsync<{quantity:string}>('select quantity from device_product_stock where business_id=? and product_id=?',operation.businessId,line.productId);const system=balances.reduce((sum,row)=>sum+scaledDecimal(row.quantity),0n),difference=scaledDecimal(line.countedQuantity)-system;if(difference!==0n){const existing=await database.getFirstAsync('select 1 from inventory_movements where operation_id=?',`${operation.operationId}:${line.productId}`);if(!existing)await database.runAsync(`insert into inventory_movements(id,operation_id,business_id,product_id,device_id,movement_type,quantity_delta,unit_cost_cup_minor,occurred_at) values(?,?,?,?,?,'count_adjustment',?,?,?)`,Crypto.randomUUID(),`${operation.operationId}:${line.productId}`,operation.businessId,line.productId,operation.deviceId,formatScaledDecimal(difference),payload.allocations.find(item=>item.productId===line.productId)?.averageCostCupMinor??'0',operation.occurredAt);}}
    await database.runAsync('delete from device_product_stock where business_id=?',[operation.businessId]);
    for(const allocation of payload.allocations) {
      await database.runAsync(`insert into device_product_stock(business_id,device_id,product_id,quantity,average_cost_cup_minor) values(?,?,?,?,?)`,operation.businessId,allocation.deviceId,allocation.productId,allocation.quantity,allocation.averageCostCupMinor);
    }
    await database.runAsync(`delete from sync_metadata where key='active_count_id'`);
    await database.runAsync(`insert into sync_metadata(key,value) values('inventory_locked','0') on conflict(key) do update set value='0'`);
    return;
  }
  if(operation.type==='inventory.count.cancelled') {
    const payload=countCancelledPayloadSchema.parse(operation.payload);
    const active=await database.getFirstAsync<{value:string}>(`select value from sync_metadata where key='active_count_id'`);
    if(active?.value===payload.countId){await database.runAsync(`delete from sync_metadata where key='active_count_id'`);await database.runAsync(`insert into sync_metadata(key,value) values('inventory_locked','0') on conflict(key) do update set value='0'`);}
    return;
  }
  if(operation.type==='inventory.transfer.recorded') {
    const payload=stockTransferPayloadSchema.parse(operation.payload);
    const existing=await database.getFirstAsync<{id:string}>('select id from inventory_movements where operation_id=? or operation_id like ?',operation.operationId,`${operation.operationId}:%`);
    if(existing) return;
    for(const deviceId of [payload.fromDeviceId,payload.toDeviceId]){const current=await database.getFirstAsync<{quantity:string}>('select quantity from device_product_stock where business_id=? and device_id=? and product_id=?',operation.businessId,deviceId,payload.productId);const outgoing=deviceId===payload.fromDeviceId;const delta=outgoing?`-${payload.quantity}`:payload.quantity;const next=addSignedDecimal(current?.quantity??'0',delta);await database.runAsync(`insert into device_product_stock(business_id,device_id,product_id,quantity,average_cost_cup_minor) values(?,?,?,?,?) on conflict(business_id,device_id,product_id) do update set quantity=excluded.quantity,average_cost_cup_minor=excluded.average_cost_cup_minor`,operation.businessId,deviceId,payload.productId,next,payload.unitCostCupMinor);await database.runAsync(`insert into inventory_movements(id,operation_id,business_id,product_id,device_id,related_device_id,movement_type,quantity_delta,unit_cost_cup_minor,occurred_at) values(?,?,?,?,?,?,?,?,?,?)`,Crypto.randomUUID(),`${operation.operationId}:${deviceId}`,operation.businessId,payload.productId,deviceId,outgoing?payload.toDeviceId:payload.fromDeviceId,outgoing?'transfer_out':'transfer_in',delta,payload.unitCostCupMinor,operation.occurredAt);}
  }
}

export async function listDeviceStock(session: AuthSession): Promise<StockRow[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ product_id: string; name: string; sku: string;barcode:string|null; quantity: string; average_cost_cup_minor: string;sale_price_cup_minor:string }>(
    `select s.product_id, p.name, p.sku,p.barcode, s.quantity, s.average_cost_cup_minor,p.sale_price_cup_minor
       from device_product_stock s join products p on p.id = s.product_id
      where s.business_id = ? and s.device_id = ? order by p.name collate nocase`,
    session.businessId, session.deviceId,
  );
  return rows.map((row) => ({ productId: row.product_id, name: row.name, sku: row.sku,barcode:row.barcode, quantity: row.quantity, averageCostCupMinor: row.average_cost_cup_minor,salePriceCupMinor:row.sale_price_cup_minor }));
}

async function applyEntry(operationId: string, businessId: string, deviceId: string, occurredAt: string, entry: InventoryEntryPayload): Promise<void> {
  const database = await getDatabase();
  const existing = await database.getFirstAsync<{ id: string }>('select id from inventory_movements where operation_id = ?', operationId);
  if (existing) return;
  const current = await database.getFirstAsync<{ quantity: string; average_cost_cup_minor: string }>(
    'select quantity, average_cost_cup_minor from device_product_stock where business_id = ? and device_id = ? and product_id = ?',
    businessId, deviceId, entry.productId,
  );
  const average = weightedAverageCost(
    { quantity: current?.quantity ?? '0', averageCostCupMinor: current?.average_cost_cup_minor ?? '0' },
    entry.quantity, entry.unitCostCupMinor,
  );
  const nextQuantity = addDecimal(current?.quantity ?? '0', entry.quantity);
  await database.runAsync(
    `insert into inventory_movements values (?, ?, ?, ?, ?, 'entry', ?, ?, ?, ?, ?, ?)`,
    entry.entryId, operationId, businessId, entry.productId, deviceId, entry.quantity,
    entry.originalCurrency, entry.originalUnitCostMinor, entry.exchangeRateCupPerUsd, entry.unitCostCupMinor, occurredAt,
  );
  await database.runAsync(
    `insert into device_product_stock values (?, ?, ?, ?, ?)
     on conflict (business_id, device_id, product_id) do update set quantity = excluded.quantity, average_cost_cup_minor = excluded.average_cost_cup_minor`,
    businessId, deviceId, entry.productId, nextQuantity, average,
  );
}

function addDecimal(left: string, right: string): string {
  const scale = 1_000_000n;
  const parse = (value: string) => {
    const [whole = '0', fraction = ''] = value.split('.');
    return BigInt(whole) * scale + BigInt(fraction.padEnd(6, '0'));
  };
  const total = parse(left) + parse(right);
  const fraction = (total % scale).toString().padStart(6, '0').replace(/0+$/, '');
  return fraction ? `${total / scale}.${fraction}` : `${total / scale}`;
}

function addSignedDecimal(left:string,right:string):string {
  const scale=1_000_000n; const parse=(value:string)=>{const negative=value.startsWith('-');const clean=negative?value.slice(1):value;const [w='0',f='']=clean.split('.');const result=BigInt(w)*scale+BigInt(f.padEnd(6,'0'));return negative?-result:result;};
  const total=parse(left)+parse(right); if(total<0n) throw new Error('La transferencia dejaría stock negativo'); const fraction=(total%scale).toString().padStart(6,'0').replace(/0+$/,'');return fraction?`${total/scale}.${fraction}`:`${total/scale}`;
}
function scaledDecimal(value:string):bigint{const[w='0',f='']=value.split('.');return BigInt(w)*1_000_000n+BigInt(f.padEnd(6,'0'));}
function formatScaledDecimal(value:bigint):string{const negative=value<0n,absolute=negative?-value:value,fraction=(absolute%1_000_000n).toString().padStart(6,'0').replace(/0+$/,'');return`${negative?'-':''}${absolute/1_000_000n}${fraction?`.${fraction}`:''}`;}
