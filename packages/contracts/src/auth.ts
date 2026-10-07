import { z } from 'zod';

export const roleSchema = z.enum(['owner', 'seller', 'warehouse']);

export const activateBusinessRequestSchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  ownerUsername: z.string().trim().toLowerCase().min(3).max(50),
  deviceId: z.uuid(),
  deviceName: z.string().trim().min(1).max(80),
});

export const loginRequestSchema = z.object({
  businessId: z.uuid(),
  username: z.string().trim().toLowerCase().min(3).max(50),
  deviceId: z.uuid(),
  deviceName: z.string().trim().min(1).max(80),
});

export const authSessionSchema = z.object({
  accessToken: z.string().min(32),
  businessId: z.uuid(),
  userId: z.uuid(),
  deviceId: z.uuid(),
  role: roleSchema,
  validatedAt: z.iso.datetime({ offset: true }),
});

export type Role = z.infer<typeof roleSchema>;
export type AuthSession = z.infer<typeof authSessionSchema>;
