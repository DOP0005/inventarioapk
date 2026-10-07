import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { AuthSession, Role } from '@inventario/contracts';
import type { PoolClient } from 'pg';

import { DatabaseService } from '../database/database.service';
import type { AuthContext } from './auth-context';
import { createAccessToken, hashToken } from './token';

const DEMO_PASSWORD_MARKER = 'demo-access-without-password';

interface SessionRow {
  business_id: string;
  user_id: string;
  device_id: string;
  role: Role;
}

@Injectable()
export class AuthService {
  constructor(private readonly database: DatabaseService) {}

  async activate(input: {
    businessName: string;
    ownerUsername: string;
    deviceId: string;
    deviceName: string;
  }): Promise<AuthSession> {
    const token = createAccessToken();
    const now = new Date();
    const businessId = randomUUID();
    const userId = randomUUID();
    return this.database.transaction(async (client) => {
      const existingDevice = await client.query(
        'select id from devices where id = $1',
        [input.deviceId],
      );
      if (existingDevice.rowCount)
        throw new ConflictException(
          'Este teléfono ya está vinculado a otro negocio',
        );
      await client.query('insert into businesses (id, name) values ($1, $2)', [
        businessId,
        input.businessName,
      ]);
      await client.query(
        `insert into users (id, business_id, username, password_hash, role) values ($1, $2, $3, $4, 'owner')`,
        [userId, businessId, input.ownerUsername, DEMO_PASSWORD_MARKER],
      );
      await client.query(
        'insert into devices (id, business_id, name) values ($1, $2, $3)',
        [input.deviceId, businessId, input.deviceName],
      );
      await this.insertSession(
        client,
        token,
        businessId,
        userId,
        input.deviceId,
      );
      return makeSession(
        token.token,
        businessId,
        userId,
        input.deviceId,
        'owner',
        now,
      );
    });
  }

  async login(input: {
    businessId: string;
    username: string;
    deviceId: string;
    deviceName: string;
  }): Promise<AuthSession> {
    const result = await this.database.query<{
      id: string;
      role: Role;
    }>(
      `select id, role from users where business_id = $1 and username = $2 and is_active = true`,
      [input.businessId, input.username],
    );
    const user = result.rows[0];
    if (!user)
      throw new UnauthorizedException('No existe ese usuario en el negocio');
    const token = createAccessToken();
    const now = new Date();
    await this.database.transaction(async (client) => {
      const device = await client.query(
        `insert into devices (id, business_id, name, last_seen_at) values ($1, $2, $3, now()) on conflict (id) do update set name = excluded.name, last_seen_at = now() where devices.business_id=excluded.business_id returning id`,
        [input.deviceId, input.businessId, input.deviceName],
      );
      if (!device.rowCount)
        throw new UnauthorizedException(
          'El identificador del teléfono pertenece a otro negocio',
        );
      await client.query(
        'update sessions set revoked_at=now() where business_id=$1 and user_id=$2 and device_id=$3 and revoked_at is null',
        [input.businessId, user.id, input.deviceId],
      );
      await this.insertSession(
        client,
        token,
        input.businessId,
        user.id,
        input.deviceId,
      );
    });
    return makeSession(
      token.token,
      input.businessId,
      user.id,
      input.deviceId,
      user.role,
      now,
    );
  }

  async validateToken(token: string): Promise<AuthContext> {
    const result = await this.database.query<SessionRow>(
      `select s.business_id, s.user_id, s.device_id, u.role from sessions s
       join businesses b on b.id = s.business_id and b.is_active = true
       join users u on u.id = s.user_id and u.business_id=s.business_id and u.is_active = true
       join devices d on d.id = s.device_id and d.business_id=s.business_id and d.is_active = true
       where s.token_hash = $1 and s.revoked_at is null and s.expires_at > now()`,
      [hashToken(token)],
    );
    const row = result.rows[0];
    if (!row) throw new UnauthorizedException('Sesión inválida o vencida');
    return {
      businessId: row.business_id,
      userId: row.user_id,
      deviceId: row.device_id,
      role: row.role,
    };
  }

  async logout(token: string): Promise<void> {
    await this.database.query(
      'update sessions set revoked_at=now() where token_hash=$1 and revoked_at is null',
      [hashToken(token)],
    );
  }

  private async insertSession(
    client: PoolClient,
    token: ReturnType<typeof createAccessToken>,
    businessId: string,
    userId: string,
    deviceId: string,
  ): Promise<void> {
    await client.query(
      `insert into sessions (id, token_hash, business_id, user_id, device_id, expires_at) values ($1, $2, $3, $4, $5, now() + interval '30 days')`,
      [token.id, token.hash, businessId, userId, deviceId],
    );
  }
}

function makeSession(
  accessToken: string,
  businessId: string,
  userId: string,
  deviceId: string,
  role: Role,
  validatedAt: Date,
): AuthSession {
  return {
    accessToken,
    businessId,
    userId,
    deviceId,
    role,
    validatedAt: validatedAt.toISOString(),
  };
}
