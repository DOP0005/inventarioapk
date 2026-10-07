import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { derivePinHash } from './pin-kdf';

const key='local-lock-v1';
interface LockConfig{salt:string;pinHash:string;biometric:boolean;algorithm?:'pbkdf2-sha256'}

export async function hasLocalLock():Promise<boolean>{return Boolean(await SecureStore.getItemAsync(key));}
export async function configureLocalLock(pin:string,biometric:boolean):Promise<void>{if(!/^\d{4,8}$/.test(pin))throw new Error('El PIN debe tener entre 4 y 8 dígitos');if(biometric&&!await biometricAvailable())throw new Error('Este teléfono no tiene biometría configurada');const salt=Crypto.randomUUID();const pinHash=await derive(pin,salt);await SecureStore.setItemAsync(key,JSON.stringify({salt,pinHash,biometric,algorithm:'pbkdf2-sha256'} satisfies LockConfig));}
export async function removeLocalLock(pin:string):Promise<void>{if(!await verifyPin(pin))throw new Error('PIN incorrecto');await SecureStore.deleteItemAsync(key);}
export async function verifyPin(pin:string):Promise<boolean>{const config=await read();if(!config)return true;const candidate=config.algorithm==='pbkdf2-sha256'?await derive(pin,config.salt):await digest(`${config.salt}:${pin}`);return candidate===config.pinHash;}
export async function unlockWithBiometrics():Promise<boolean>{const config=await read();if(!config?.biometric)return false;const result=await LocalAuthentication.authenticateAsync({promptMessage:'Desbloquear Inventario',cancelLabel:'Usar PIN',disableDeviceFallback:true});return result.success;}
export async function biometricEnabled():Promise<boolean>{return Boolean((await read())?.biometric);}
async function biometricAvailable(){return await LocalAuthentication.hasHardwareAsync()&&await LocalAuthentication.isEnrolledAsync();}
async function read():Promise<LockConfig|null>{const stored=await SecureStore.getItemAsync(key);return stored?JSON.parse(stored) as LockConfig:null;}
async function digest(value:string){return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,value);}
async function derive(pin:string,salt:string){return derivePinHash(pin,salt);}
