import { createHash, randomBytes, randomUUID } from 'node:crypto';

export function createAccessToken(): {
  id: string;
  token: string;
  hash: string;
} {
  const token = randomBytes(32).toString('base64url');
  return { id: randomUUID(), token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
