import type { AuthSession } from '@inventario/contracts';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { listProducts, type Product } from '../catalog/product-repository';
import { cupInputToMinor, formatCupMinor } from '../ui/money';
import { listDeviceStock, recordInventoryEntry, type StockRow } from './inventory-repository';
import { getInventoryControlState } from './inventory-repository';
import { acknowledgeCount, cancelCount, confirmCount, createTransfer, deactivateDevice, listDevices, startCount } from './inventory-api';
import { synchronize } from '../sync/sync-service';
import { getExchangeRate } from '../settings/settings-repository';
import { convertCupToUsd, convertUsdToCup } from '@inventario/domain';

export function InventoryScreen({ session }: { session: AuthSession }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [selected, setSelected] = useState<string>();
  const [quantity, setQuantity] = useState('');
  const[entryMode,setEntryMode]=useState<'base'|'package'>('base');
  const [cost, setCost] = useState('');
  const [currency, setCurrency] = useState<'CUP' | 'USD'>('CUP');
  const [rate, setRate] = useState('320');
  const [devices, setDevices] = useState<Array<{id:string;name:string;isActive:boolean}>>([]);
  const [targetDevice, setTargetDevice] = useState<string>();
  const [transferQuantity, setTransferQuantity] = useState('');
  const [countId, setCountId] = useState<string | null>(null);
  const [counted, setCounted] = useState<Record<string,string>>({});
  const [allocations, setAllocations] = useState<Record<string,Record<string,string>>>({});

  const refresh = useCallback(async () => {
    const [catalog, balances, control, exchangeRate] = await Promise.all([listProducts(session.businessId), listDeviceStock(session), getInventoryControlState(),getExchangeRate()]);
    setProducts(catalog); setStock(balances); setSelected((value) => value ?? catalog[0]?.productId);
    setCountId(control.countId);setRate(exchangeRate);try{const deviceList=await listDevices(session);setDevices(deviceList.filter((item)=>item.isActive));setTargetDevice((value)=>value??deviceList.find((item)=>item.id!==session.deviceId)?.id);}catch{}
  }, [session]);
  useEffect(() => { void refresh().catch((error) => Alert.alert('Inventario', message(error))); }, [refresh]);

  async function saveEntry() {
    if (!selected) return;
    try {
      await recordInventoryEntry(session, {
        productId: selected, quantity:entryMode==='package'?multiplyDecimal(quantity,products.find(product=>product.productId===selected)?.unitsPerPackage??'1'):quantity, originalCurrency: currency,
        originalUnitCostMinor: cupInputToMinor(cost), exchangeRateCupPerUsd: rate,
      });
      setQuantity(''); setCost(''); await refresh();
    } catch (error) { Alert.alert('Entrada no guardada', message(error)); }
  }

  async function transfer() {
    if(!selected||!targetDevice) return;
    try { const sent=await createTransfer(session,selected,targetDevice,transferQuantity);if(sent)await synchronize(session);else Alert.alert('Transferencia en cola','Se enviará automáticamente cuando vuelva la conexión.'); setTransferQuantity(''); await refresh(); }
    catch(error){ Alert.alert('Transferencia no realizada',message(error)); }
  }

  async function beginCount() {
    try { await startCount(session); await synchronize(session); await refresh(); }
    catch(error){ Alert.alert('Conteo',message(error)); }
  }

  async function acknowledge() {
    if(!countId) return;
    try { await synchronize(session); await acknowledgeCount(session,countId); Alert.alert('Conteo','Este teléfono quedó bloqueado y confirmado.'); }
    catch(error){ Alert.alert('Conteo',message(error)); }
  }

  async function finishCount() {
    if(!countId) return;
    const lines=products.map((product)=>({productId:product.productId,countedQuantity:counted[product.productId]?.trim()||'0'}));
    const distribution=products.flatMap((product)=>devices.map((device)=>({productId:product.productId,deviceId:device.id,quantity:allocations[product.productId]?.[device.id]?.trim()||'0'})));
    try { await confirmCount(session,countId,{lines,allocations:distribution}); await synchronize(session); await refresh(); }
    catch(error){ Alert.alert('Conteo no confirmado',message(error)); }
  }

  async function cancelActiveCount(){if(!countId)return;try{await cancelCount(session,countId);await synchronize(session);await refresh();}catch(error){Alert.alert('Conteo no cancelado',message(error));}}
  async function deactivate(deviceId:string){try{await deactivateDevice(session,deviceId);await refresh();Alert.alert('Teléfonos','El teléfono quedó desactivado y sus sesiones fueron revocadas. Redistribuí su stock mediante un conteo.');}catch(error){Alert.alert('Teléfonos',message(error));}}

  return <View style={styles.container}>
    <Text style={styles.title}>Existencias de este teléfono</Text>
    {session.role !== 'seller' && <View style={styles.form}>
      <Text style={styles.label}>Producto</Text>
      <View style={styles.products}>{products.map((product) => <Pressable key={product.productId} onPress={() => setSelected(product.productId)} style={[styles.chip, selected === product.productId && styles.selected]}><Text>{product.name}</Text></Pressable>)}</View>
      <TextInput keyboardType="decimal-pad" placeholder="Cantidad" value={quantity} onChangeText={setQuantity} style={styles.input} />
      <View style={styles.row}><Pressable onPress={()=>setEntryMode('base')} style={[styles.chip,entryMode==='base'&&styles.selected]}><Text>Unidades base</Text></Pressable><Pressable onPress={()=>setEntryMode('package')} style={[styles.chip,entryMode==='package'&&styles.selected]}><Text>Paquetes</Text></Pressable></View>{entryMode==='package'&&<Text>Se registrarán {safeMultiply(quantity,products.find(product=>product.productId===selected)?.unitsPerPackage??'1')} unidades base.</Text>}
      <TextInput keyboardType="decimal-pad" placeholder={`Costo unitario ${currency}`} value={cost} onChangeText={setCost} style={styles.input} />
      <View style={styles.row}><Pressable onPress={() => setCurrency('CUP')} style={[styles.chip, currency === 'CUP' && styles.selected]}><Text>CUP</Text></Pressable><Pressable onPress={() => setCurrency('USD')} style={[styles.chip, currency === 'USD' && styles.selected]}><Text>USD</Text></Pressable></View>
      {currency === 'USD' && <Text>Tasa vigente: {rate} CUP por USD</Text>}
      {cost.trim()!==''&&<Text style={styles.label}>{costEquivalent(cost,currency,rate)}</Text>}
      <Pressable onPress={saveEntry} style={styles.primary}><Text style={styles.primaryText}>Registrar entrada offline</Text></Pressable>
      {session.role==='owner' && devices.some((item)=>item.id!==session.deviceId) && <><Text style={styles.label}>Transferir el producto seleccionado</Text><View style={styles.products}>{devices.filter((item)=>item.id!==session.deviceId).map((device)=><Pressable key={device.id} onPress={()=>setTargetDevice(device.id)} style={[styles.chip,targetDevice===device.id&&styles.selected]}><Text>{device.name}</Text></Pressable>)}</View><TextInput keyboardType="decimal-pad" placeholder="Cantidad a transferir" value={transferQuantity} onChangeText={setTransferQuantity} style={styles.input}/><Pressable onPress={transfer} style={styles.primary}><Text style={styles.primaryText}>Transferir con conexión</Text></Pressable></>}
    </View>}
    {session.role==='owner'&&!countId&&<><Pressable onPress={beginCount} style={styles.warning}><Text style={styles.primaryText}>Iniciar conteo físico</Text></Pressable><View style={styles.form}><Text style={styles.label}>Teléfonos activos</Text>{devices.filter(device=>device.id!==session.deviceId).map(device=><View key={device.id} style={styles.row}><Text>{device.name}</Text><Pressable onPress={()=>deactivate(device.id)} style={styles.warning}><Text style={styles.primaryText}>Desactivar</Text></Pressable></View>)}</View></>}
    {countId&&<View style={styles.form}><Text style={styles.label}>Conteo activo: ventas bloqueadas</Text><Pressable onPress={acknowledge} style={styles.warning}><Text style={styles.primaryText}>Sincronizar y confirmar este teléfono</Text></Pressable>{session.role==='owner'&&<>{products.map((product)=><View key={product.productId} style={styles.countLine}><Text style={styles.name}>{product.name}</Text><TextInput keyboardType="decimal-pad" placeholder="Total físico (vacío = 0)" value={counted[product.productId]??''} onChangeText={(value)=>setCounted((old)=>({...old,[product.productId]:value}))} style={styles.input}/>{devices.map((device)=><TextInput key={device.id} keyboardType="decimal-pad" placeholder={`Asignar a ${device.name} (vacío = 0)`} value={allocations[product.productId]?.[device.id]??''} onChangeText={(value)=>setAllocations((old)=>({...old,[product.productId]:{...old[product.productId],[device.id]:value}}))} style={styles.input}/>)}</View>)}<Pressable onPress={finishCount} style={styles.primary}><Text style={styles.primaryText}>Confirmar conteo y redistribuir</Text></Pressable><Pressable onPress={cancelActiveCount} style={styles.warning}><Text style={styles.primaryText}>Cancelar conteo</Text></Pressable></>}</View>}
    <FlatList data={stock} keyExtractor={(item) => item.productId} ListEmptyComponent={<Text>Sin existencias asignadas.</Text>} renderItem={({ item }) => <View style={styles.stock}><View><Text style={styles.name}>{item.name}</Text><Text>{item.sku}</Text></View><View><Text style={styles.quantity}>{item.quantity}</Text><Text>{formatCupMinor(item.averageCostCupMinor)} costo</Text><Text>{formatUsdMinor(convertCupToUsd(BigInt(item.averageCostCupMinor),rate).toString())}</Text></View></View>} />
  </View>;
}

function message(error: unknown) { return error instanceof Error ? error.message : 'Error inesperado'; }
function costEquivalent(value:string,currency:'CUP'|'USD',rate:string){try{const minor=BigInt(cupInputToMinor(value));return currency==='CUP'?`Equivale a ${formatUsdMinor(convertCupToUsd(minor,rate).toString())}`:`Equivale a ${formatCupMinor(convertUsdToCup(minor,rate).toString())}`;}catch{return'Ingresá un costo válido';}}
function formatUsdMinor(value:string){const minor=BigInt(value);return`${minor/100n}.${(minor%100n).toString().padStart(2,'0')} USD`;}
function multiplyDecimal(left:string,right:string){const scale=1_000_000n,parse=(value:string)=>{if(!/^\d+(\.\d{0,6})?$/.test(value))throw new Error('La cantidad debe tener hasta 6 decimales');const[w='0',f='']=value.split('.');return BigInt(w)*scale+BigInt(f.padEnd(6,'0'));};const result=(parse(left)*parse(right)+scale/2n)/scale;return formatScaled(result);}
function formatScaled(value:bigint){const fraction=(value%1_000_000n).toString().padStart(6,'0').replace(/0+$/,'');return`${value/1_000_000n}${fraction?`.${fraction}`:''}`;}
function safeMultiply(left:string,right:string){try{return multiplyDecimal(left,right);}catch{return'—';}}
const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 }, title: { fontSize: 23, fontWeight: '800' }, form: { gap: 9, backgroundColor: '#fff', padding: 14, borderRadius: 14 },
  label: { fontWeight: '700' }, products: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 }, row: { flexDirection: 'row', gap: 8 },
  chip: { padding: 10, backgroundColor: '#eee', borderRadius: 9 }, selected: { backgroundColor: '#cfe8db' },
  input: { borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 10, padding: 11 }, primary: { padding: 13, backgroundColor: '#176b45', borderRadius: 10 },
  primaryText: { color: '#fff', textAlign: 'center', fontWeight: '800' }, stock: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 8 },
  name: { fontWeight: '700' }, quantity: { fontWeight: '800', textAlign: 'right' },
  warning: { padding: 13, borderRadius: 10, backgroundColor: '#b54708' }, countLine: { gap: 6, borderTopWidth: 1, borderTopColor: '#eee', paddingTop: 8 },
});
