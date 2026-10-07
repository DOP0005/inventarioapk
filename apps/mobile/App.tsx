import { StatusBar } from 'expo-status-bar';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Network from 'expo-network';
import type { AuthSession } from '@inventario/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  AppState,
} from 'react-native';

import {
  createProduct,
  listProducts,
  updateProduct,
  type Product,
} from './src/catalog/product-repository';
import { activateBusiness, loadSession, loginBusiness, loginStoredBusiness, revalidateStoredSession } from './src/auth/session';
import { getSyncStatus, synchronize } from './src/sync/sync-service';
import { cupInputToMinor, formatCupMinor } from './src/ui/money';
import { EmployeesScreen } from './src/users/EmployeesScreen';
import { InventoryScreen } from './src/inventory/InventoryScreen';
import { PosScreen } from './src/commerce/PosScreen';
import { CashScreen } from './src/commerce/CashScreen';
import { ReportsScreen } from './src/reports/ReportsScreen';
import { SecurityScreen } from './src/security/SecurityScreen';
import { LockScreen } from './src/security/LockScreen';
import { hasLocalLock } from './src/security/local-lock';
import { SyncIssuesScreen } from './src/sync/SyncIssuesScreen';
import { SettingsScreen } from './src/settings/SettingsScreen';

export default function App() {
  const [identity, setIdentity] = useState<AuthSession | null>();
  const [products, setProducts] = useState<Product[]>([]);
  const[catalogSearch,setCatalogSearch]=useState('');
  const [pending, setPending] = useState(0);
  const [rejected, setRejected] = useState(0);
  const[lastSyncedAt,setLastSyncedAt]=useState<string|null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [price, setPrice] = useState('');
  const [minimumStock,setMinimumStock]=useState('0');
  const[editingProduct,setEditingProduct]=useState<Product|null>(null);
  const [category, setCategory] = useState('');
  const [baseUnit, setBaseUnit] = useState('unidad');
  const [barcode, setBarcode] = useState('');
  const [unitKind, setUnitKind] = useState<'unit' | 'weight' | 'volume' | 'length'>('unit');
  const [unitsPerPackage, setUnitsPerPackage] = useState('1');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [parentProductId, setParentProductId] = useState<string | null>(null);
  const [attributes, setAttributes] = useState('');
  const [scanning, setScanning] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(true);
  const [section, setSection] = useState<'catalog' | 'stock' | 'employees' | 'pos' | 'cash' | 'reports' | 'security' | 'syncIssues' | 'settings'>('catalog');
  const [locked,setLocked]=useState(false);
  const [needsRevalidation,setNeedsRevalidation]=useState(false);
  const[requiresLockSetup,setRequiresLockSetup]=useState(false);
  const unlock=useCallback(()=>setLocked(false),[]);
  const autoSyncing=useRef(false);

  const refresh = useCallback(async (currentIdentity: AuthSession) => {
    const [nextProducts, status] = await Promise.all([
      listProducts(currentIdentity.businessId),
      getSyncStatus(),
    ]);
    setProducts(nextProducts);
    setPending(status.pending);
    setRejected(status.rejected);
    setLastSyncedAt(status.lastSyncedAt);
  }, []);
  const autoSync=useCallback(async(current:AuthSession)=>{if(autoSyncing.current)return;autoSyncing.current=true;try{await synchronize(current);await refresh(current);}catch{}finally{autoSyncing.current=false;}},[refresh]);
  const visibleProducts=products.filter(product=>{const term=catalogSearch.trim().toLowerCase();return !term||product.name.toLowerCase().includes(term)||product.sku.toLowerCase().includes(term)||product.barcode===catalogSearch.trim();});

  useEffect(() => {
    void (async () => {
      try {
        const currentIdentity = await loadSession();
        setIdentity(currentIdentity);
        if (currentIdentity) {const lock=await hasLocalLock();setLocked(lock);setRequiresLockSetup(!lock);await autoSync(currentIdentity);await refresh(currentIdentity);}
      } catch (error) {
        setIdentity(null);setNeedsRevalidation(true);
        Alert.alert('No se pudo iniciar', errorMessage(error));
      } finally {
        setBusy(false);
      }
    })();
  }, [refresh,autoSync]);

  useEffect(()=>{const appSubscription=AppState.addEventListener('change',state=>{if(state!=='active')void hasLocalLock().then(setLocked);else if(identity)void autoSync(identity);});const networkSubscription=Network.addNetworkStateListener(state=>{if(state.isConnected&&identity)void autoSync(identity);});return()=>{appSubscription.remove();networkSubscription.remove();};},[identity,autoSync]);

  async function saveProduct() {
    if (!identity) return;
    setBusy(true);
    try {
      const input={
        name,
        sku,
        salePriceCupMinor: cupInputToMinor(price),
        minimumStock,
        baseUnit,
        barcode: barcode.trim() || null,
        category: category.trim() || null,
        imageUri,
        unitKind,
        attributes: parseAttributes(attributes),
        unitsPerPackage,
        parentProductId,
      };
      if(editingProduct)await updateProduct(identity,editingProduct,input);else await createProduct(identity,input);
      setName('');
      setSku('');
      setPrice('');
      setMinimumStock('0');
      setEditingProduct(null);
      setCategory(''); setBarcode(''); setImageUri(null); setUnitsPerPackage('1'); setParentProductId(null); setAttributes('');
      await refresh(identity);
    } catch (error) {
      Alert.alert('Producto no guardado', errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function syncNow() {
    if (!identity) return;
    setBusy(true);
    try {
      await synchronize(identity);
      await refresh(identity);
      Alert.alert('Sincronización', 'Los cambios quedaron sincronizados');
    } catch (error) {
      Alert.alert(
        'Seguís trabajando offline',
        `${errorMessage(error)}. Tus datos locales no se perdieron.`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function choosePhoto() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.45, base64: true });
    if (!result.canceled) {
      const asset = result.assets[0];
      setImageUri(asset?.base64 ? `data:${asset.mimeType ?? 'image/jpeg'};base64,${asset.base64}` : null);
    }
  }

  async function openScanner() {
    const permission = cameraPermission?.granted ? cameraPermission : await requestCameraPermission();
    if (permission.granted) setScanning(true);
    else Alert.alert('Cámara', 'Necesitás autorizar la cámara para escanear códigos.');
  }

  if (identity === undefined) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator />
        <Text>Preparando inventario local…</Text>
      </SafeAreaView>
    );
  }

  if(needsRevalidation)return <RevalidationScreen onReady={async session=>{setIdentity(session);setNeedsRevalidation(false);const lock=await hasLocalLock();setLocked(lock);setRequiresLockSetup(!lock);await refresh(session);}}/>;

  if (identity === null) {
    return <ActivationScreen onActivated={async session=>{setIdentity(session);const lock=await hasLocalLock();setLocked(lock);setRequiresLockSetup(!lock);await autoSync(session);await refresh(session);}} />;
  }

  if(locked)return <LockScreen onUnlock={unlock} onRecovered={session=>{setIdentity(session);setLocked(false);}}/>;
  if(requiresLockSetup)return <SafeAreaView style={styles.screen}><SecurityScreen session={identity} onConfigured={()=>setRequiresLockSetup(false)} onLogout={()=>{setIdentity(null);setRequiresLockSetup(false);}}/></SafeAreaView>;

  if (scanning) {
    return <SafeAreaView style={styles.screen}>
      <CameraView style={styles.camera} barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr'] }} onBarcodeScanned={({ data }) => { setBarcode(data); setScanning(false); }} />
      <Pressable onPress={() => setScanning(false)} style={styles.primaryButton}><Text style={styles.primaryText}>Cancelar</Text></Pressable>
    </SafeAreaView>;
  }

  if (section === 'employees') {
    return <SafeAreaView style={styles.screen}>
      <Pressable onPress={() => setSection('catalog')} style={styles.backButton}><Text>← Catálogo</Text></Pressable>
      <EmployeesScreen session={identity} />
    </SafeAreaView>;
  }

  if (section === 'stock') {
    return <SafeAreaView style={styles.screen}>
      <Pressable onPress={() => setSection('catalog')} style={styles.backButton}><Text>← Catálogo</Text></Pressable>
      <InventoryScreen session={identity} />
    </SafeAreaView>;
  }

  if (section === 'pos') return <SafeAreaView style={styles.screen}><Pressable onPress={() => setSection('catalog')} style={styles.backButton}><Text>← Inicio</Text></Pressable><PosScreen session={identity}/></SafeAreaView>;
  if (section === 'cash') return <SafeAreaView style={styles.screen}><Pressable onPress={() => setSection('catalog')} style={styles.backButton}><Text>← Inicio</Text></Pressable><CashScreen session={identity}/></SafeAreaView>;
  if (section === 'reports') return <SafeAreaView style={styles.screen}><Pressable onPress={() => setSection('catalog')} style={styles.backButton}><Text>← Inicio</Text></Pressable><ReportsScreen session={identity}/></SafeAreaView>;
  if (section === 'security') return <SafeAreaView style={styles.screen}><Pressable onPress={() => setSection('catalog')} style={styles.backButton}><Text>← Inicio</Text></Pressable><SecurityScreen session={identity} onLogout={()=>{setIdentity(null);setSection('catalog');}}/></SafeAreaView>;
  if (section === 'syncIssues') return <SafeAreaView style={styles.screen}><Pressable onPress={() => setSection('catalog')} style={styles.backButton}><Text>← Inicio</Text></Pressable><SyncIssuesScreen/></SafeAreaView>;
  if (section === 'settings') return <SafeAreaView style={styles.screen}><Pressable onPress={() => setSection('catalog')} style={styles.backButton}><Text>← Inicio</Text></Pressable><SettingsScreen session={identity}/></SafeAreaView>;

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.list}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Catálogo</Text>
          <Text style={styles.subtitle}>
            {pending} pendiente(s) · {rejected} rechazado(s)
          </Text>
          <Text style={styles.subtitle}>Última sync: {lastSyncedAt?new Date(lastSyncedAt).toLocaleString():'nunca'}</Text>
        </View>
        <Pressable disabled={busy} onPress={syncNow} style={styles.syncButton}>
          <Text style={styles.syncText}>{busy ? 'Procesando…' : 'Sincronizar'}</Text>
        </Pressable>
      </View>
      <Pressable onPress={() => setSection('stock')} style={styles.employeeButton}><Text style={styles.syncText}>Ver inventario y entradas</Text></Pressable>
      {identity.role!=='warehouse'&&<Pressable onPress={() => setSection('pos')} style={styles.employeeButton}><Text style={styles.syncText}>Punto de venta</Text></Pressable>}
      {identity.role!=='warehouse'&&<Pressable onPress={() => setSection('cash')} style={styles.employeeButton}><Text style={styles.syncText}>Caja</Text></Pressable>}
      {identity.role==='owner'&&<Pressable onPress={() => setSection('reports')} style={styles.employeeButton}><Text style={styles.syncText}>Reportes</Text></Pressable>}
      <Pressable onPress={() => setSection('security')} style={styles.employeeButton}><Text style={styles.syncText}>Seguridad</Text></Pressable>
      <Pressable onPress={() => setSection('settings')} style={styles.employeeButton}><Text style={styles.syncText}>Configuración y tasa</Text></Pressable>
      {rejected>0&&<Pressable onPress={() => setSection('syncIssues')} style={styles.employeeButton}><Text style={styles.syncText}>Resolver {rejected} conflicto(s)</Text></Pressable>}
      {identity.role === 'owner' && <Pressable onPress={() => setSection('employees')} style={styles.employeeButton}><Text style={styles.syncText}>Administrar empleados</Text></Pressable>}
      <TextInput value={catalogSearch} onChangeText={setCatalogSearch} placeholder="Buscar catálogo por nombre, SKU o código" style={styles.input}/>

      {identity.role !== 'seller' && <View style={styles.form}>
        <Text style={styles.sectionTitle}>{editingProduct?'Editar producto offline':'Nuevo producto offline'}</Text>
        <TextInput placeholder="Nombre" value={name} onChangeText={setName} style={styles.input} />
        <TextInput autoCapitalize="characters" placeholder="SKU" value={sku} onChangeText={setSku} style={styles.input} />
        <TextInput keyboardType="decimal-pad" placeholder="Precio en CUP" value={price} onChangeText={setPrice} style={styles.input} />
        <TextInput keyboardType="decimal-pad" placeholder="Stock mínimo" value={minimumStock} onChangeText={setMinimumStock} style={styles.input}/>
        <TextInput placeholder="Categoría" value={category} onChangeText={setCategory} style={styles.input} />
        <Text style={styles.subtitle}>Producto padre opcional para variantes</Text>
        <View style={styles.unitKinds}><Pressable onPress={() => setParentProductId(null)} style={[styles.kindButton, parentProductId === null && styles.kindSelected]}><Text>Ninguno</Text></Pressable>{products.filter(product=>product.productId!==editingProduct?.productId).map((product) => <Pressable key={product.productId} onPress={() => setParentProductId(product.productId)} style={[styles.kindButton, parentProductId === product.productId && styles.kindSelected]}><Text>{product.name}</Text></Pressable>)}</View>
        <TextInput placeholder="Atributos: color=rojo,talla=M" value={attributes} onChangeText={setAttributes} style={styles.input} />
        <TextInput placeholder="Unidad base" value={baseUnit} onChangeText={setBaseUnit} style={styles.input} />
        <View style={styles.unitKinds}>{(['unit', 'weight', 'volume', 'length'] as const).map((kind) => <Pressable key={kind} onPress={() => setUnitKind(kind)} style={[styles.kindButton, unitKind === kind && styles.kindSelected]}><Text>{kind}</Text></Pressable>)}</View>
        <TextInput keyboardType="decimal-pad" placeholder="Unidades por paquete" value={unitsPerPackage} onChangeText={setUnitsPerPackage} style={styles.input} />
        <TextInput placeholder="Código de barras" value={barcode} onChangeText={setBarcode} style={styles.input} />
        <View style={styles.unitKinds}><Pressable onPress={openScanner} style={styles.kindButton}><Text>Escanear</Text></Pressable><Pressable onPress={choosePhoto} style={styles.kindButton}><Text>{imageUri ? 'Foto elegida' : 'Elegir foto'}</Text></Pressable></View>
        <Pressable disabled={busy} onPress={saveProduct} style={styles.primaryButton}>
          <Text style={styles.primaryText}>{editingProduct?'Guardar cambios':'Guardar localmente'}</Text>
        </Pressable>
      </View>}

      {products.length===0&&<Text>Todavía no hay productos.</Text>}
      {visibleProducts.map(item=><View key={item.productId} style={styles.card}>
            {item.imageUri && <Image source={{ uri: item.imageUri }} style={styles.productImage} />}
            <View>
              <Text style={styles.productName}>{item.name}</Text>
              <Text style={styles.subtitle}>{item.sku}</Text>
            </View>
            <Text style={styles.price}>{formatCupMinor(item.salePriceCupMinor)}</Text>
            {identity.role!=='seller'&&<Pressable onPress={()=>beginEdit(item)}><Text style={styles.syncText}>Editar</Text></Pressable>}
          </View>)}
      </ScrollView>
    </SafeAreaView>
  );

  function beginEdit(product:Product){setEditingProduct(product);setName(product.name);setSku(product.sku);setPrice(minorToInput(product.salePriceCupMinor));setMinimumStock(product.minimumStock);setCategory(product.category??'');setBaseUnit(product.baseUnit);setBarcode(product.barcode??'');setUnitKind(product.unitKind);setUnitsPerPackage(product.unitsPerPackage);setImageUri(product.imageUri);setParentProductId(product.parentProductId);setAttributes(Object.entries(product.attributes).map(([key,value])=>`${key}=${value}`).join(','));}
}

function ActivationScreen({ onActivated }: { onActivated: (session: AuthSession) => void }) {
  const [businessName, setBusinessName] = useState('');
  const [ownerUsername, setOwnerUsername] = useState('');
  const [password, setPassword] = useState('');
  const[businessId,setBusinessId]=useState('');
  const [busy, setBusy] = useState(false);

  async function activate() {
    setBusy(true);
    try {
      onActivated(await activateBusiness({ businessName, ownerUsername, password }));
    } catch (error) {
      Alert.alert('No se pudo activar', errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  async function login(){setBusy(true);try{onActivated(await loginBusiness({businessId,username:ownerUsername,password}));}catch(error){Alert.alert('No se pudo iniciar sesión',errorMessage(error));}finally{setBusy(false);}}

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.activation}>
        <Text style={styles.title}>Crear negocio</Text>
        <Text style={styles.subtitle}>El registro inicial necesita conexión.</Text>
        <TextInput placeholder="Nombre del negocio" value={businessName} onChangeText={setBusinessName} style={styles.input} />
        <TextInput autoCapitalize="none" placeholder="Usuario" value={ownerUsername} onChangeText={setOwnerUsername} style={styles.input} />
        <TextInput secureTextEntry placeholder="Contraseña" value={password} onChangeText={setPassword} style={styles.input} />
        <Pressable disabled={busy} onPress={activate} style={styles.primaryButton}>
          <Text style={styles.primaryText}>{busy ? 'Creando…' : 'Crear negocio'}</Text>
        </Pressable>
        <Text style={styles.sectionTitle}>Entrar a un negocio existente</Text><TextInput autoCapitalize="none" placeholder="ID del negocio" value={businessId} onChangeText={setBusinessId} style={styles.input}/><Pressable disabled={busy} onPress={login} style={styles.syncButton}><Text style={styles.syncText}>Iniciar sesión</Text></Pressable>
      </View>
    </SafeAreaView>
  );
}

function RevalidationScreen({onReady}:{onReady:(session:AuthSession)=>void|Promise<void>}){const[username,setUsername]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false);async function run(action:()=>Promise<AuthSession>){setBusy(true);try{await onReady(await action());}catch(error){Alert.alert('Sesión',errorMessage(error));}finally{setBusy(false);}}return<SafeAreaView style={styles.screen}><View style={styles.activation}><Text style={styles.title}>Revalidar sesión</Text><Text style={styles.subtitle}>Pasaron más de 7 días sin validar. Conectate y reintentá; si el token venció, usá tus credenciales.</Text><Pressable disabled={busy} onPress={()=>run(revalidateStoredSession)} style={styles.primaryButton}><Text style={styles.primaryText}>Reintentar con conexión</Text></Pressable><TextInput autoCapitalize="none" placeholder="Usuario" value={username} onChangeText={setUsername} style={styles.input}/><TextInput secureTextEntry placeholder="Contraseña" value={password} onChangeText={setPassword} style={styles.input}/><Pressable disabled={busy} onPress={()=>run(()=>loginStoredBusiness(username,password))} style={styles.primaryButton}><Text style={styles.primaryText}>Iniciar sesión nuevamente</Text></Pressable></View></SafeAreaView>;}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Ocurrió un error inesperado';
}

function parseAttributes(value: string): Record<string, string> {
  if (!value.trim()) return {};
  return Object.fromEntries(value.split(',').map((part) => {
    const [key, ...rest] = part.split('=');
    if (!key?.trim() || rest.length === 0) throw new Error('Usá atributos como color=rojo,talla=M');
    return [key.trim(), rest.join('=').trim()];
  }));
}
function minorToInput(value:string){const minor=BigInt(value);return`${minor/100n}.${(minor%100n).toString().padStart(2,'0')}`;}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f6f7f9', paddingTop: 28 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  activation: { margin: 20, marginTop: 80, backgroundColor: '#fff', padding: 20, borderRadius: 16, gap: 12 },
  backButton: { paddingHorizontal: 20, paddingTop: 12 },
  employeeButton: { marginHorizontal: 16, padding: 12, borderRadius: 10, backgroundColor: '#e8eefc', alignItems: 'center' },
  header: { paddingHorizontal: 20, paddingVertical: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 28, fontWeight: '800', color: '#17212b' },
  subtitle: { color: '#667085', marginTop: 3 },
  syncButton: { backgroundColor: '#e8eefc', borderRadius: 10, padding: 12 },
  syncText: { color: '#254ea5', fontWeight: '700' },
  form: { backgroundColor: '#fff', margin: 16, padding: 16, borderRadius: 16, gap: 10 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  input: { borderWidth: 1, borderColor: '#d0d5dd', backgroundColor: '#fff', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11 },
  primaryButton: { backgroundColor: '#176b45', borderRadius: 10, padding: 13 },
  primaryText: { color: '#fff', textAlign: 'center', fontWeight: '800' },
  list: { paddingHorizontal: 16, paddingBottom: 32, gap: 10 },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  productName: { fontWeight: '700', fontSize: 16, color: '#17212b' },
  price: { fontWeight: '800', color: '#176b45' },
  unitKinds: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  kindButton: { padding: 9, borderRadius: 8, backgroundColor: '#eee' },
  kindSelected: { backgroundColor: '#cfe8db' },
  camera: { flex: 1 },
  productImage: { width: 44, height: 44, borderRadius: 8, marginRight: 10 },
});
