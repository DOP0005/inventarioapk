import type { AuthSession } from '@inventario/contracts';
import { logout } from '../auth/session';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { biometricEnabled, configureLocalLock, hasLocalLock } from './local-lock';
import { exportEmergencyBackup } from './backup';

export function SecurityScreen({session,onLogout,onConfigured}:{session:AuthSession;onLogout:()=>void;onConfigured?:()=>void}){const[pin,setPin]=useState(''),[biometric,setBiometric]=useState(false),[configured,setConfigured]=useState(false);useEffect(()=>{void Promise.all([hasLocalLock(),biometricEnabled()]).then(([lock,bio])=>{setConfigured(lock);setBiometric(bio);});},[]);async function save(){try{await configureLocalLock(pin,biometric);setConfigured(true);setPin('');onConfigured?.();Alert.alert('Seguridad','Bloqueo local configurado');}catch(error){Alert.alert('Seguridad',message(error));}}async function backup(){try{const uri=await exportEmergencyBackup();Alert.alert('Respaldo creado',uri);}catch(error){Alert.alert('Respaldo',message(error));}}async function closeSession(){try{await logout(session);onLogout();}catch(error){Alert.alert('Sesión',message(error));}}return<ScrollView contentContainerStyle={s.page}><Text style={s.title}>Seguridad local</Text><Text>{configured?'El bloqueo está activo.':'Configurá un PIN para proteger la APK.'}</Text><TextInput secureTextEntry keyboardType="number-pad" value={pin} onChangeText={setPin} placeholder={configured?'PIN actual o nuevo':'PIN de 4 a 8 dígitos'} style={s.input}/><Pressable onPress={()=>setBiometric(value=>!value)} style={[s.chip,biometric&&s.selected]}><Text>Biometría {biometric?'activada':'desactivada'}</Text></Pressable><Pressable onPress={save} style={s.button}><Text style={s.buttonText}>{configured?'Cambiar configuración':'Activar bloqueo'}</Text></Pressable>{session.role==='owner'&&<><Text style={s.title}>Recuperación</Text><Text>El respaldo incluye datos locales y operaciones pendientes. Guardalo fuera del teléfono.</Text><Pressable onPress={backup} style={s.button}><Text style={s.buttonText}>Exportar respaldo de emergencia</Text></Pressable></>}<Pressable onPress={closeSession} style={s.danger}><Text style={s.buttonText}>Cerrar sesión de forma segura</Text></Pressable></ScrollView>;}
function message(error:unknown){return error instanceof Error?error.message:'Error inesperado';}
const s=StyleSheet.create({page:{padding:16,gap:12},title:{fontSize:24,fontWeight:'800'},input:{borderWidth:1,borderColor:'#ccd',padding:11,borderRadius:9},chip:{padding:12,backgroundColor:'#eee',borderRadius:9},selected:{backgroundColor:'#cfe8db'},button:{padding:13,backgroundColor:'#176b45',borderRadius:9},danger:{padding:13,backgroundColor:'#b42318',borderRadius:9},buttonText:{color:'#fff',fontWeight:'800',textAlign:'center'}});





