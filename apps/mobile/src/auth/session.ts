import type { AuthSession } from '@inventario/contracts';
import {
  activateBusinessRequestSchema,
  authSessionSchema,
  loginRequestSchema,
} from '@inventario/contracts';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

const sessionKey = 'auth-session-v1';
const deviceKey = 'device-id-v1';
const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:3001';

export async function loadSession(): Promise<AuthSession | null> {
  const stored = await SecureStore.getItemAsync(sessionKey);
  return stored ? authSessionSchema.parse(JSON.parse(stored)) : null;
}

export async function loginBusiness(input: {
  businessId: string;
  username: string;
}): Promise<AuthSession> {
  const request = loginRequestSchema.parse({
    ...input,
    deviceId: await getDeviceId(),
    deviceName: 'Teléfono Android',
  });
  const response = await fetch(`${apiUrl}/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error(await responseMessage(response, 'Negocio o usuario incorrecto'));
  return saveSession(await response.json());
}

export async function activateBusiness(input: {
  businessName: string;
  ownerUsername: string;
}): Promise<AuthSession> {
  const request = activateBusinessRequestSchema.parse({
    ...input,
    deviceId: await getDeviceId(),
    deviceName: 'Teléfono Android',
  });
  const response = await fetch(`${apiUrl}/v1/auth/activate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error(await responseMessage(response, `No se pudo crear el negocio (${response.status})`));
  return saveSession(await response.json());
}

async function saveSession(value: unknown): Promise<AuthSession> {
  const session = authSessionSchema.parse(value);
  await SecureStore.setItemAsync(sessionKey, JSON.stringify(session));
  return session;
}

async function responseMessage(response: Response, fallback: string): Promise<string> {
  const error = (await response.json().catch(() => null)) as { message?: string } | null;
  return error?.message ?? fallback;
}

async function getDeviceId(): Promise<string> {
  const stored = await SecureStore.getItemAsync(deviceKey);
  if (stored) return stored;
  const id = Crypto.randomUUID();
  await SecureStore.setItemAsync(deviceKey, id);
  return id;
}
