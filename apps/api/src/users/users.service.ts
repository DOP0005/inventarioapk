import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import type { Role } from '@inventario/contracts';
import { DatabaseService } from '../database/database.service';

const DEMO_PASSWORD_MARKER = 'demo-access-without-password';

interface UserRow {
  id: string;
  username: string;
  role: Role;
  is_active: boolean;
}

@Injectable()
export class UsersService {
  constructor(private readonly database: DatabaseService) {}

  async list(businessId: string) {
    const result = await this.database.query<UserRow>(
      'select id, username, role, is_active from users where business_id = $1 order by username',
      [businessId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      username: row.username,
      role: row.role,
      isActive: row.is_active,
    }));
  }

  async create(
    businessId: string,
    input: { username: string; role: 'seller' | 'warehouse' },
  ) {
    try {
      const result = await this.database.query<UserRow>(
        `insert into users (id, business_id, username, password_hash, role)
         values ($1, $2, $3, $4, $5)
         returning id, username, role, is_active`,
        [
          randomUUID(),
          businessId,
          input.username,
          DEMO_PASSWORD_MARKER,
          input.role,
        ],
      );
      const row = result.rows[0];
      return {
        id: row.id,
        username: row.username,
        role: row.role,
        isActive: row.is_active,
      };
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException('Ese usuario ya existe en el negocio');
      throw error;
    }
  }

  async deactivate(businessId: string, userId: string): Promise<void> {
    await this.database.transaction(async (client) => {
      await client.query(
        `update users set is_active = false where id = $1 and business_id = $2 and role <> 'owner'`,
        [userId, businessId],
      );
      await client.query(
        `update sessions set revoked_at = now() where user_id = $1 and business_id = $2 and revoked_at is null`,
        [userId, businessId],
      );
    });
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505'
  );
}
