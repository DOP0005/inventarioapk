import { employeeSchema, type AuthSession, type Employee, type Role } from '@inventario/contracts';

const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:3001';

export async function listEmployees(session: AuthSession): Promise<Employee[]> {
  const response = await fetch(`${apiUrl}/v1/users`, { headers: auth(session) });
  if (!response.ok) throw new Error(`No se pudieron consultar empleados (${response.status})`);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('Respuesta de empleados inválida');
  return rows.map((row) => employeeSchema.parse(row));
}

export async function createEmployee(
  session: AuthSession,
  input: { username: string; role: Exclude<Role, 'owner'> },
): Promise<Employee> {
  const response = await fetch(`${apiUrl}/v1/users`, {
    method: 'POST',
    headers: auth(session),
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(`No se pudo crear el empleado (${response.status})`);
  return employeeSchema.parse(await response.json());
}

export async function deactivateEmployee(session: AuthSession, userId: string): Promise<void> {
  const response = await fetch(`${apiUrl}/v1/users/${userId}/deactivate`, {
    method: 'PATCH',
    headers: auth(session),
  });
  if (!response.ok) throw new Error(`No se pudo desactivar el empleado (${response.status})`);
}

function auth(session: AuthSession): Record<string, string> {
  return { 'content-type': 'application/json', authorization: `Bearer ${session.accessToken}` };
}
