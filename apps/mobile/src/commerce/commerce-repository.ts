import * as Crypto from 'expo-crypto';
import {
  cashMovementRecordedPayloadSchema,
  cashSessionClosedPayloadSchema,
  cashSessionOpenedPayloadSchema,
  saleCompletedPayloadSchema,
  saleReversedPayloadSchema,
  type AuthSession,
  type CashMovementRecordedPayload,
  type CashSessionClosedPayload,
  type CashSessionOpenedPayload,
  type SaleCompletedPayload,
  type SaleReversedPayload,
  type SyncOperation,
} from '@inventario/contracts';
import { convertUsdToCup } from '@inventario/domain';
import { getDatabase } from '../database/database';

export interface CartLineInput { productId: string; quantity: string }
export interface PaymentInput { method: 'cash' | 'transfer'; currency: 'CUP' | 'USD'; amountMinor: string }
export interface OpenCashSession { id: string; openingCupMinor: string; openingUsdMinor: string; openedAt: string }
export interface ClosedCashSession{declaredCupMinor:string;declaredUsdMinor:string;expectedCupMinor:string;expectedUsdMinor:string;closedAt:string}
export async function getCashPaymentSummary(cashSessionId:string):Promise<Record<string,string>>{const db=await getDatabase();const rows=await db.getAllAsync<{method:string;currency:string;total:string}>(`select p.method,p.currency,cast(sum(cast(p.amount_minor as integer)) as text) total from sale_payments p join sales s on s.id=p.sale_id where s.cash_session_id=? and s.status='completed' group by p.method,p.currency`,cashSessionId);return Object.fromEntries(rows.map(row=>[`${row.method}_${row.currency}`,row.total]));}
export async function getLastClosedCashSession(session:AuthSession):Promise<ClosedCashSession|null>{const db=await getDatabase();const row=await db.getFirstAsync<{declared_cup_minor:string;declared_usd_minor:string;expected_cup_minor:string;expected_usd_minor:string;closed_at:string}>(`select declared_cup_minor,declared_usd_minor,expected_cup_minor,expected_usd_minor,closed_at from cash_sessions where business_id=? and device_id=? and status='closed' order by closed_at desc limit 1`,session.businessId,session.deviceId);return row?{declaredCupMinor:row.declared_cup_minor,declaredUsdMinor:row.declared_usd_minor,expectedCupMinor:row.expected_cup_minor,expectedUsdMinor:row.expected_usd_minor,closedAt:row.closed_at}:null;}
export interface SaleSummary { id:string;deviceId:string; totalCupMinor:string; status:string; occurredAt:string }

export async function listRecentSales(session:AuthSession):Promise<SaleSummary[]>{const db=await getDatabase();const rows=session.role==='owner'?await db.getAllAsync<{id:string;device_id:string;total_cup_minor:string;status:string;occurred_at:string}>('select id,device_id,total_cup_minor,status,occurred_at from sales where business_id=? order by occurred_at desc limit 30',session.businessId):await db.getAllAsync<{id:string;device_id:string;total_cup_minor:string;status:string;occurred_at:string}>('select id,device_id,total_cup_minor,status,occurred_at from sales where business_id=? and device_id=? order by occurred_at desc limit 30',session.businessId,session.deviceId);return rows.map(row=>({id:row.id,deviceId:row.device_id,totalCupMinor:row.total_cup_minor,status:row.status,occurredAt:row.occurred_at}));}

export async function getOpenCashSession(session: AuthSession): Promise<OpenCashSession | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{id:string;opening_cup_minor:string;opening_usd_minor:string;opened_at:string}>(
    `select id,opening_cup_minor,opening_usd_minor,opened_at from cash_sessions where business_id=? and device_id=? and status='open'`,
    session.businessId, session.deviceId,
  );
  return row ? { id: row.id, openingCupMinor: row.opening_cup_minor, openingUsdMinor: row.opening_usd_minor, openedAt: row.opened_at } : null;
}

export async function openCashSession(session: AuthSession, openingCupMinor: string, openingUsdMinor: string): Promise<void> {
  if(session.role==='warehouse')throw new Error('El almacenero no puede operar caja');
  if (await getOpenCashSession(session)) throw new Error('Ya existe una caja abierta en este teléfono');
  const payload: CashSessionOpenedPayload = cashSessionOpenedPayloadSchema.parse({ cashSessionId: Crypto.randomUUID(), openingCupMinor, openingUsdMinor });
  const operation = makeOperation(session, 'cash.session.opened', payload);
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await applyCashOpened(operation, payload);
    await enqueue(operation);
  });
}

export async function recordCashMovement(session: AuthSession, input: Omit<CashMovementRecordedPayload, 'movementId' | 'cashSessionId'>): Promise<void> {
  if (session.role !== 'owner') throw new Error('Solo el propietario puede autorizar movimientos manuales');
  const active = await getOpenCashSession(session);
  if (!active) throw new Error('Primero tenés que abrir la caja');
  if(input.direction==='out'){const available=(await expectedCash(active.id))[input.currency];if(BigInt(input.amountMinor)>BigInt(available))throw new Error('El retiro supera el efectivo esperado en caja');}
  const payload = cashMovementRecordedPayloadSchema.parse({ ...input, movementId: Crypto.randomUUID(), cashSessionId: active.id });
  const operation = makeOperation(session, 'cash.movement.recorded', payload);
  const db = await getDatabase();
  await db.withTransactionAsync(async () => { await applyCashMovement(operation, payload); await enqueue(operation); });
}

export async function closeCashSession(session: AuthSession, declaredCupMinor: string, declaredUsdMinor: string): Promise<void> {
  if(session.role==='warehouse')throw new Error('El almacenero no puede operar caja');
  const active = await getOpenCashSession(session);
  if (!active) throw new Error('No hay una caja abierta');
  const payload = cashSessionClosedPayloadSchema.parse({ cashSessionId: active.id, declaredCupMinor, declaredUsdMinor });
  const operation = makeOperation(session, 'cash.session.closed', payload);
  const db = await getDatabase();
  await db.withTransactionAsync(async () => { await applyCashClosed(operation, payload); await enqueue(operation); });
}

export async function completeSale(session: AuthSession, cart: CartLineInput[], payments: PaymentInput[], exchangeRate: string): Promise<string> {
  if(session.role==='warehouse')throw new Error('El almacenero no puede registrar ventas');
  const db = await getDatabase();
  const lock = await db.getFirstAsync<{value:string}>(`select value from sync_metadata where key='inventory_locked'`);
  if (lock?.value === '1') throw new Error('El inventario está bloqueado por un conteo físico');
  const cashSession = await getOpenCashSession(session);
  if (!cashSession) throw new Error('Abrí la caja antes de vender');
  const lines: SaleCompletedPayload['lines'] = [];
  for (const item of cart) {
    const row = await db.getFirstAsync<{sale_price_cup_minor:string;quantity:string;average_cost_cup_minor:string}>(
      `select p.sale_price_cup_minor,s.quantity,s.average_cost_cup_minor from products p join device_product_stock s on s.product_id=p.id and s.business_id=p.business_id where p.business_id=? and p.id=? and s.device_id=?`,
      session.businessId, item.productId, session.deviceId,
    );
    if (!row || scaled(row.quantity) < scaled(item.quantity)) throw new Error('No hay stock suficiente para completar la venta');
    lines.push({ lineId: Crypto.randomUUID(), productId: item.productId, quantity: item.quantity, unitPriceCupMinor: row.sale_price_cup_minor, unitCostCupMinor: row.average_cost_cup_minor, lineTotalCupMinor: multiplyMinor(row.sale_price_cup_minor, item.quantity) });
  }
  const totalCupMinor = lines.reduce((sum, line) => sum + BigInt(line.lineTotalCupMinor), 0n).toString();
  const normalizedPayments = payments.map((payment) => ({
    paymentId: Crypto.randomUUID(), ...payment,
    cupEquivalentMinor: payment.currency === 'CUP' ? payment.amountMinor : convertUsdToCup(BigInt(payment.amountMinor), exchangeRate).toString(),
  }));
  const paid = normalizedPayments.reduce((sum, payment) => sum + BigInt(payment.cupEquivalentMinor), 0n);
  if (paid !== BigInt(totalCupMinor)) throw new Error('Los pagos deben coincidir exactamente con el total');
  const payload = saleCompletedPayloadSchema.parse({ saleId: Crypto.randomUUID(), cashSessionId: cashSession.id, exchangeRateCupPerUsd: exchangeRate, totalCupMinor, lines, payments: normalizedPayments });
  const operation = makeOperation(session, 'sale.completed', payload);
  await db.withTransactionAsync(async () => { await applySaleCompleted(operation, payload, session.deviceId); await enqueue(operation); });
  return payload.saleId;
}

export async function reverseSale(session: AuthSession, saleId: string, reason: string): Promise<void> {
  if (session.role !== 'owner') throw new Error('Solo el propietario puede autorizar una reversa');
  const active = await getOpenCashSession(session);
  if (!active) throw new Error('Abrí la caja antes de reversar una venta');
  const payload = saleReversedPayloadSchema.parse({ reversalId: Crypto.randomUUID(), saleId, cashSessionId: active.id, reason });
  const operation = makeOperation(session, 'sale.reversed', payload);
  const db = await getDatabase();
  await db.withTransactionAsync(async () => { await applySaleReversed(operation, payload, session.deviceId); await enqueue(operation); });
}

export async function applyRemoteCommerce(operation: SyncOperation, localDeviceId: string): Promise<void> {
  if (operation.type === 'sale.completed') return applySaleCompleted(operation, saleCompletedPayloadSchema.parse(operation.payload), localDeviceId);
  if (operation.type === 'sale.reversed') return applySaleReversed(operation, saleReversedPayloadSchema.parse(operation.payload), localDeviceId);
  if (operation.type === 'cash.session.opened') return applyCashOpened(operation, cashSessionOpenedPayloadSchema.parse(operation.payload));
  if (operation.type === 'cash.movement.recorded') return applyCashMovement(operation, cashMovementRecordedPayloadSchema.parse(operation.payload));
  if (operation.type === 'cash.session.closed') return applyCashClosed(operation, cashSessionClosedPayloadSchema.parse(operation.payload));
}

async function applySaleCompleted(operation: SyncOperation, payload: SaleCompletedPayload, localDeviceId: string): Promise<void> {
  const db=await getDatabase();
  if(await db.getFirstAsync('select 1 from sales where id=?',payload.saleId)) return;
  await db.runAsync(`insert into sales(id,business_id,device_id,user_id,cash_session_id,total_cup_minor,exchange_rate_cup_per_usd,status,operation_id,occurred_at) values(?,?,?,?,?,?,?,'completed',?,?)`,payload.saleId,operation.businessId,operation.deviceId,operation.userId,payload.cashSessionId,payload.totalCupMinor,payload.exchangeRateCupPerUsd,operation.operationId,operation.occurredAt);
  for(const line of payload.lines){
    await db.runAsync(`insert into sale_lines values(?,?,?,?,?,?,?)`,line.lineId,payload.saleId,line.productId,line.quantity,line.unitPriceCupMinor,line.unitCostCupMinor,line.lineTotalCupMinor);
    {
      const stock=await db.getFirstAsync<{quantity:string}>('select quantity from device_product_stock where business_id=? and device_id=? and product_id=?',operation.businessId,operation.deviceId,line.productId);
      const next=formatScaled(scaled(stock?.quantity??'0')-scaled(line.quantity)); if(scaled(next)<0n) throw new Error('La venta dejaría stock negativo');
      await db.runAsync('update device_product_stock set quantity=? where business_id=? and device_id=? and product_id=?',next,operation.businessId,operation.deviceId,line.productId);
      await db.runAsync(`insert into inventory_movements(id,operation_id,business_id,product_id,device_id,movement_type,quantity_delta,unit_cost_cup_minor,occurred_at) values(?,?,?,?,?,'sale',?,?,?)`,Crypto.randomUUID(),`${operation.operationId}:${line.lineId}`,operation.businessId,line.productId,operation.deviceId,`-${line.quantity}`,line.unitCostCupMinor,operation.occurredAt);
    }
  }
  for(const payment of payload.payments){
    await db.runAsync(`insert into sale_payments values(?,?,?,?,?,?)`,payment.paymentId,payload.saleId,payment.method,payment.currency,payment.amountMinor,payment.cupEquivalentMinor);
    if(payment.method==='cash') await db.runAsync(`insert into cash_movements values(?,?,?,?,?,?,?,?,?,?,?)`,Crypto.randomUUID(),operation.businessId,payload.cashSessionId,operation.userId,payload.saleId,'sale',payment.currency,payment.amountMinor,operation.operationId,'Venta',operation.occurredAt);
  }
}

async function applySaleReversed(operation: SyncOperation, payload: SaleReversedPayload, localDeviceId: string): Promise<void> {
  const db=await getDatabase();
  const sale=await db.getFirstAsync<{device_id:string;cash_session_id:string;status:string}>('select device_id,cash_session_id,status from sales where id=? and business_id=?',payload.saleId,operation.businessId);
  if(!sale) throw new Error('La venta no existe en este dispositivo'); if(sale.status==='reversed') return;
  await db.runAsync(`update sales set status='reversed',reversed_at=?,reversal_operation_id=?,reversal_reason=? where id=?`,operation.occurredAt,operation.operationId,payload.reason,payload.saleId);
  const lines=await db.getAllAsync<{id:string;product_id:string;quantity:string;unit_cost_cup_minor:string}>('select id,product_id,quantity,unit_cost_cup_minor from sale_lines where sale_id=?',payload.saleId);
  for(const line of lines){
    const stock=await db.getFirstAsync<{quantity:string}>('select quantity from device_product_stock where business_id=? and device_id=? and product_id=?',operation.businessId,sale.device_id,line.product_id);
    const next=formatScaled(scaled(stock?.quantity??'0')+scaled(line.quantity));
    await db.runAsync(`insert into device_product_stock(business_id,device_id,product_id,quantity,average_cost_cup_minor) values(?,?,?,?,?) on conflict(business_id,device_id,product_id) do update set quantity=excluded.quantity`,operation.businessId,sale.device_id,line.product_id,next,line.unit_cost_cup_minor);
    await db.runAsync(`insert into inventory_movements(id,operation_id,business_id,product_id,device_id,movement_type,quantity_delta,unit_cost_cup_minor,occurred_at) values(?,?,?,?,?,'sale_reversal',?,?,?)`,Crypto.randomUUID(),`${operation.operationId}:${line.id}`,operation.businessId,line.product_id,sale.device_id,line.quantity,line.unit_cost_cup_minor,operation.occurredAt);
  }
  const cash=await db.getAllAsync<{currency:string;amount_minor:string}>('select currency,amount_minor from sale_payments where sale_id=? and method=\'cash\'',payload.saleId);
  for(const payment of cash) await db.runAsync(`insert into cash_movements values(?,?,?,?,?,?,?,?,?,?,?)`,Crypto.randomUUID(),operation.businessId,payload.cashSessionId,operation.userId,payload.saleId,'refund',payment.currency,payment.amount_minor,operation.operationId,payload.reason,operation.occurredAt);
}

async function applyCashOpened(operation:SyncOperation,payload:CashSessionOpenedPayload){const db=await getDatabase();if(await db.getFirstAsync('select 1 from cash_sessions where id=?',payload.cashSessionId))return;await db.runAsync(`insert into cash_sessions(id,business_id,device_id,user_id,opening_cup_minor,opening_usd_minor,status,opened_at,opened_operation_id) values(?,?,?,?,?,?,'open',?,?)`,payload.cashSessionId,operation.businessId,operation.deviceId,operation.userId,payload.openingCupMinor,payload.openingUsdMinor,operation.occurredAt,operation.operationId);}
async function applyCashMovement(operation:SyncOperation,payload:CashMovementRecordedPayload){const db=await getDatabase();if(await db.getFirstAsync('select 1 from cash_movements where id=?',payload.movementId))return;await db.runAsync(`insert into cash_movements values(?,?,?,?,null,?,?,?,?,?,?)`,payload.movementId,operation.businessId,payload.cashSessionId,operation.userId,payload.direction==='in'?'manual_in':'manual_out',payload.currency,payload.amountMinor,operation.operationId,payload.reason,operation.occurredAt);}
async function applyCashClosed(operation:SyncOperation,payload:CashSessionClosedPayload){const db=await getDatabase();const current=await db.getFirstAsync<{status:string}>('select status from cash_sessions where id=?',payload.cashSessionId);if(!current)throw new Error('La caja no existe');if(current.status==='closed')return;const expected=await expectedCash(payload.cashSessionId);await db.runAsync(`update cash_sessions set status='closed',declared_cup_minor=?,declared_usd_minor=?,expected_cup_minor=?,expected_usd_minor=?,closed_at=?,closed_operation_id=? where id=?`,payload.declaredCupMinor,payload.declaredUsdMinor,expected.CUP,expected.USD,operation.occurredAt,operation.operationId,payload.cashSessionId);}

export async function expectedCash(cashSessionId:string):Promise<{CUP:string;USD:string}>{const db=await getDatabase();const session=await db.getFirstAsync<{opening_cup_minor:string;opening_usd_minor:string}>('select opening_cup_minor,opening_usd_minor from cash_sessions where id=?',cashSessionId);if(!session)throw new Error('Caja inexistente');const rows=await db.getAllAsync<{currency:'CUP'|'USD';movement_type:string;amount_minor:string}>('select currency,movement_type,amount_minor from cash_movements where cash_session_id=?',cashSessionId);let cup=BigInt(session.opening_cup_minor),usd=BigInt(session.opening_usd_minor);for(const row of rows){const sign=row.movement_type==='manual_out'||row.movement_type==='refund'?-1n:1n;if(row.currency==='CUP')cup+=sign*BigInt(row.amount_minor);else usd+=sign*BigInt(row.amount_minor);}return{CUP:cup.toString(),USD:usd.toString()};}

async function enqueue(operation:SyncOperation){const db=await getDatabase();await db.runAsync(`insert into sync_outbox(operation_id,business_id,device_id,user_id,schema_version,operation_type,occurred_at,payload) values(?,?,?,?,1,?,?,?)`,operation.operationId,operation.businessId,operation.deviceId,operation.userId,operation.type,operation.occurredAt,JSON.stringify(operation.payload));}
function makeOperation(session:AuthSession,type:SyncOperation['type'],payload:Record<string,unknown>):SyncOperation{return{operationId:Crypto.randomUUID(),businessId:session.businessId,deviceId:session.deviceId,userId:session.userId,schemaVersion:1,type,occurredAt:new Date().toISOString(),payload};}
function scaled(value:string):bigint{const negative=value.startsWith('-');const clean=negative?value.slice(1):value;const[w='0',f='']=clean.split('.');const result=BigInt(w)*1_000_000n+BigInt(f.padEnd(6,'0'));return negative?-result:result;}
function formatScaled(value:bigint):string{const negative=value<0n,absolute=negative?-value:value,fraction=(absolute%1_000_000n).toString().padStart(6,'0').replace(/0+$/,'');return`${negative?'-':''}${absolute/1_000_000n}${fraction?`.${fraction}`:''}`;}
function multiplyMinor(minor:string,quantity:string):string{return((BigInt(minor)*scaled(quantity)+500_000n)/1_000_000n).toString();}
