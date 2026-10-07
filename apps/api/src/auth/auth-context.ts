import type { Role } from '@inventario/contracts';

export interface AuthContext {
  readonly businessId: string;
  readonly userId: string;
  readonly deviceId: string;
  readonly role: Role;
}
