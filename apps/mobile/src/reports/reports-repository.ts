import type { AuthSession } from '@inventario/contracts';
import { getDatabase } from '../database/database';
import { getSyncStatus } from '../sync/sync-service';

export interface ReportsSnapshot {
  salesCount:number; salesCupMinor:string; estimatedProfitCupMinor:string;
  lowStock:Array<{name:string;quantity:string;localQuantity:string;minimum:string}>;
  stock:Array<{name:string;quantity:string;localQuantity:string;costCupMinor:string}>;
  movements:Array<{id:string;name:string;type:string;quantity:string;occurredAt:string}>;
  lastSyncedAt:string|null;
  pending:number;rejected:number;
}

export async function loadReports(session:AuthSession):Promise<ReportsSnapshot>{
  const db=await getDatabase();const start=new Date();start.setHours(0,0,0,0);
  const sales=await db.getAllAsync<{id:string;total_cup_minor:string}>('select id,total_cup_minor from sales where business_id=? and status=\'completed\' and occurred_at>=?',session.businessId,start.toISOString());
  let revenue=0n,profit=0n;for(const sale of sales){revenue+=BigInt(sale.total_cup_minor);const lines=await db.getAllAsync<{quantity:string;unit_cost_cup_minor:string;line_total_cup_minor:string}>('select quantity,unit_cost_cup_minor,line_total_cup_minor from sale_lines where sale_id=?',sale.id);for(const line of lines)profit+=BigInt(line.line_total_cup_minor)-multiplyMinor(line.unit_cost_cup_minor,line.quantity);}
  const rawStockRows=await db.getAllAsync<{product_id:string;name:string;device_id:string|null;quantity:string|null;average_cost_cup_minor:string|null;minimum_stock:string}>(`select p.id product_id,p.name,s.device_id,s.quantity,s.average_cost_cup_minor,p.minimum_stock from products p left join device_product_stock s on s.business_id=p.business_id and s.product_id=p.id where p.business_id=? order by p.name collate nocase`,session.businessId);
  const grouped=new Map<string,{name:string;quantity:bigint;localQuantity:bigint;costValue:bigint;minimum_stock:string}>();for(const row of rawStockRows){const current=grouped.get(row.product_id)??{name:row.name,quantity:0n,localQuantity:0n,costValue:0n,minimum_stock:row.minimum_stock};const quantity=scaled(row.quantity??'0');current.quantity+=quantity;if(row.device_id===session.deviceId)current.localQuantity+=quantity;current.costValue+=quantity*BigInt(row.average_cost_cup_minor??'0');grouped.set(row.product_id,current);}const stockRows=[...grouped.values()].map(row=>({name:row.name,quantity:formatScaled(row.quantity),localQuantity:formatScaled(row.localQuantity),average_cost_cup_minor:row.quantity===0n?'0':roundDivide(row.costValue,row.quantity).toString(),minimum_stock:row.minimum_stock}));
  const movementRows=session.role==='owner'?await db.getAllAsync<{id:string;name:string;movement_type:string;quantity_delta:string;occurred_at:string}>(`select m.id,p.name,m.movement_type,m.quantity_delta,m.occurred_at from inventory_movements m join products p on p.id=m.product_id and p.business_id=m.business_id where m.business_id=? order by m.occurred_at desc limit 100`,session.businessId):await db.getAllAsync<{id:string;name:string;movement_type:string;quantity_delta:string;occurred_at:string}>(`select m.id,p.name,m.movement_type,m.quantity_delta,m.occurred_at from inventory_movements m join products p on p.id=m.product_id and p.business_id=m.business_id where m.business_id=? and m.device_id=? order by m.occurred_at desc limit 50`,session.businessId,session.deviceId);
  const sync=await db.getFirstAsync<{value:string}>(`select value from sync_metadata where key='last_synced_at'`);
  const status=await getSyncStatus();return{salesCount:sales.length,salesCupMinor:revenue.toString(),estimatedProfitCupMinor:profit.toString(),lowStock:stockRows.filter(row=>scaled(row.quantity)<=scaled(row.minimum_stock)||scaled(row.localQuantity)<=scaled(row.minimum_stock)).map(row=>({name:row.name,quantity:row.quantity,localQuantity:row.localQuantity,minimum:row.minimum_stock})),stock:stockRows.map(row=>({name:row.name,quantity:row.quantity,localQuantity:row.localQuantity,costCupMinor:row.average_cost_cup_minor})),movements:movementRows.map(row=>({id:row.id,name:row.name,type:row.movement_type,quantity:row.quantity_delta,occurredAt:row.occurred_at})),lastSyncedAt:sync?.value??null,pending:status.pending,rejected:status.rejected};
}
function scaled(value:string):bigint{const[w='0',f='']=value.split('.');return BigInt(w)*1_000_000n+BigInt(f.padEnd(6,'0'));}
function multiplyMinor(minor:string,quantity:string):bigint{return(BigInt(minor)*scaled(quantity)+500_000n)/1_000_000n;}
function formatScaled(value:bigint):string{const fraction=(value%1_000_000n).toString().padStart(6,'0').replace(/0+$/,'');return`${value/1_000_000n}${fraction?`.${fraction}`:''}`;}
function roundDivide(numerator:bigint,denominator:bigint):bigint{return(numerator+denominator/2n)/denominator;}
