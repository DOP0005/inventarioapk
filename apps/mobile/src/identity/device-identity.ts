import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

export interface DeviceIdentity {
  readonly businessId: string;
  readonly deviceId: string;
  readonly userId: string;
}

const identityKey = 'device-identity-v1';

export async function getOrCreateDevelopmentIdentity(): Promise<DeviceIdentity> {
  const stored = await SecureStore.getItemAsync(identityKey);
  if (stored) {
    return JSON.parse(stored) as DeviceIdentity;
  }

  const identity: DeviceIdentity = {
    businessId: Crypto.randomUUID(),
    deviceId: Crypto.randomUUID(),
    userId: Crypto.randomUUID(),
  };
  await SecureStore.setItemAsync(identityKey, JSON.stringify(identity));
  return identity;
}
