import type { AuthSession, Employee } from '@inventario/contracts';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { createEmployee, deactivateEmployee, listEmployees } from './users-api';

export function EmployeesScreen({ session }: { session: AuthSession }) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<'seller' | 'warehouse'>('seller');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => setEmployees(await listEmployees(session)), [session]);
  useEffect(() => { void refresh().catch((error) => Alert.alert('Empleados', message(error))); }, [refresh]);

  async function save() {
    setBusy(true);
    try {
      await createEmployee(session, { username, role });
      setUsername(''); await refresh();
    } catch (error) { Alert.alert('Empleado no creado', message(error)); }
    finally { setBusy(false); }
  }

  async function deactivate(employee: Employee) {
    try { await deactivateEmployee(session, employee.id); await refresh(); }
    catch (error) { Alert.alert('No se pudo desactivar', message(error)); }
  }

  return <View style={styles.container}>
    <Text style={styles.title}>Empleados</Text>
    <TextInput autoCapitalize="none" placeholder="Usuario" value={username} onChangeText={setUsername} style={styles.input} />
    <View style={styles.row}>
      <Pressable onPress={() => setRole('seller')} style={[styles.role, role === 'seller' && styles.selected]}><Text>Vendedor</Text></Pressable>
      <Pressable onPress={() => setRole('warehouse')} style={[styles.role, role === 'warehouse' && styles.selected]}><Text>Almacenero</Text></Pressable>
    </View>
    <Pressable disabled={busy} onPress={save} style={styles.primary}><Text style={styles.primaryText}>Crear empleado</Text></Pressable>
    <FlatList data={employees} keyExtractor={(item) => item.id} renderItem={({ item }) => <View style={styles.employee}>
      <View><Text style={styles.name}>{item.username}</Text><Text>{item.role} · {item.isActive ? 'activo' : 'inactivo'}</Text></View>
      {item.role !== 'owner' && item.isActive && <Pressable onPress={() => deactivate(item)}><Text style={styles.danger}>Desactivar</Text></Pressable>}
    </View>} />
  </View>;
}

function message(error: unknown) { return error instanceof Error ? error.message : 'Error inesperado'; }
const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 10 }, title: { fontSize: 24, fontWeight: '800' },
  input: { borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 10, padding: 12, backgroundColor: '#fff' },
  row: { flexDirection: 'row', gap: 8 }, role: { flex: 1, padding: 12, borderRadius: 10, backgroundColor: '#eee', alignItems: 'center' },
  selected: { backgroundColor: '#cfe8db' }, primary: { backgroundColor: '#176b45', padding: 13, borderRadius: 10 },
  primaryText: { color: '#fff', textAlign: 'center', fontWeight: '800' }, employee: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#fff', padding: 14, borderRadius: 10, marginTop: 8 },
  name: { fontWeight: '700' }, danger: { color: '#b42318', fontWeight: '700' },
});
