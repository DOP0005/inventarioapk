import * as Crypto from 'expo-crypto';
import { deviceSummarySchema, startInventoryCountResponseSchema, type AuthSession } from '@inventario/contracts';
import { getDatabase } from '../database/database';

const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:3001';
const headers = (session: AuthSession) => ({ 'content-type':'application/json', authorization:`Bearer ${session.accessToken}` });

export async function listDevices(session: AuthSession) {
  const response=await fetch(`${apiUrl}/v1/inventory/devices`,{headers:headers(session)});
  if(!response.ok) throw new Error(`No se pudieron consultar teléfonos (${response.status})`);
  const value=await response.json(); if(!Array.isArray(value)) throw new Error('Respuesta inválida');
  return value.map((item)=>deviceSummarySchema.parse(item));
}
export async function deactivateDevice(session:AuthSession,deviceId:string){const response=await fetch(`${apiUrl}/v1/inventory/devices/${deviceId}/deactivate`,{method:'PATCH',headers:headers(session)});if(!response.ok)throw new Error(`No se pudo desactivar el teléfono (${response.status})`);}

export async function createTransfer(session: AuthSession, productId:string, toDeviceId:string, quantity:string) {
  const db=await getDatabase();let request=await db.getFirstAsync<{operation_id:string;transfer_id:string;product_id:string;to_device_id:string;quantity:string}>('select operation_id,transfer_id,product_id,to_device_id,quantity from pending_transfers where product_id=? and to_device_id=? and quantity=? order by created_at limit 1',productId,toDeviceId,quantity);if(!request){request={operation_id:Crypto.randomUUID(),transfer_id:Crypto.randomUUID(),product_id:productId,to_device_id:toDeviceId,quantity};await db.runAsync('insert into pending_transfers values(?,?,?,?,?,?)',request.operation_id,request.transfer_id,productId,toDeviceId,quantity,new Date().toISOString());}try{await sendPendingTransfer(session,request);return true;}catch(error){if(await db.getFirstAsync('select 1 from pending_transfers where operation_id=?',request.operation_id))return false;throw error;}
}

export async function retryPendingTransfers(session:AuthSession){const db=await getDatabase();const rows=await db.getAllAsync<{operation_id:string;transfer_id:string;product_id:string;to_device_id:string;quantity:string}>('select operation_id,transfer_id,product_id,to_device_id,quantity from pending_transfers order by created_at');for(const row of rows){try{await sendPendingTransfer(session,row);}catch(error){if(await db.getFirstAsync('select 1 from pending_transfers where operation_id=?',row.operation_id))throw error;}}}
async function sendPendingTransfer(session:AuthSession,row:{operation_id:string;transfer_id:string;product_id:string;to_device_id:string;quantity:string}){const response=await fetch(`${apiUrl}/v1/inventory/transfers`,{method:'POST',headers:headers(session),body:JSON.stringify({operationId:row.operation_id,transferId:row.transfer_id,productId:row.product_id,toDeviceId:row.to_device_id,quantity:row.quantity})});if(!response.ok){if(response.status<500){const db=await getDatabase();await db.runAsync('delete from pending_transfers where operation_id=?',row.operation_id);}throw new Error(`No se pudo transferir (${response.status})`);}const db=await getDatabase();await db.runAsync('delete from pending_transfers where operation_id=?',row.operation_id);}

export async function startCount(session: AuthSession) {
  const response=await fetch(`${apiUrl}/v1/inventory/counts`,{method:'POST',headers:headers(session)});
  if(!response.ok) throw new Error(`No se pudo iniciar el conteo (${response.status})`);
  return startInventoryCountResponseSchema.parse(await response.json());
}

export async function acknowledgeCount(session: AuthSession,countId:string) {
  const response=await fetch(`${apiUrl}/v1/inventory/counts/${countId}/ack`,{method:'POST',headers:headers(session)});
  if(!response.ok) throw new Error(`No se pudo confirmar el bloqueo (${response.status})`);
}

export async function confirmCount(session:AuthSession,countId:string,body:unknown) {
  const response=await fetch(`${apiUrl}/v1/inventory/counts/${countId}/confirm`,{method:'POST',headers:headers(session),body:JSON.stringify(body)});
  if(!response.ok) throw new Error(`No se pudo confirmar el conteo (${response.status})`);
}

export async function cancelCount(session:AuthSession,countId:string) {
  const response=await fetch(`${apiUrl}/v1/inventory/counts/${countId}/cancel`,{method:'POST',headers:headers(session)});
  if(!response.ok) throw new Error(`No se pudo cancelar el conteo (${response.status})`);
}
