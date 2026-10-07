import { z } from 'zod';

export const operationTypeSchema = z.enum([
  'product.created',
  'product.updated',
  'inventory.entry.recorded',
  'inventory.transfer.recorded',
  'inventory.count.started',
  'inventory.count.confirmed',
  'inventory.count.cancelled',
  'sale.completed',
  'sale.reversed',
  'cash.session.opened',
  'cash.movement.recorded',
  'cash.session.closed',
  'settings.updated',
]);

export const syncOperationSchema = z.object({
  operationId: z.uuid(),
  businessId: z.uuid(),
  deviceId: z.uuid(),
  userId: z.uuid(),
  schemaVersion: z.literal(1),
  type: operationTypeSchema,
  occurredAt: z.iso.datetime({ offset: true }),
  payload: z.record(z.string(), z.unknown()),
});

export const pushRequestSchema = z.object({
  operations: z.array(syncOperationSchema).max(100),
});

export const pushResponseSchema = z.object({
  accepted: z.array(z.uuid()),
  rejected: z.array(
    z.object({
      operationId: z.uuid(),
      code: z.string(),
      message: z.string(),
    }),
  ),
  nextCursor: z.string(),
});

export const pullResponseSchema = z.object({
  operations: z.array(
    syncOperationSchema.extend({
      serverSequence: z.string(),
      receivedAt: z.iso.datetime({ offset: true }),
    }),
  ),
  nextCursor: z.string(),
  hasMore: z.boolean(),
});

export type OperationType = z.infer<typeof operationTypeSchema>;
export type SyncOperation = z.infer<typeof syncOperationSchema>;
export type PushRequest = z.infer<typeof pushRequestSchema>;
export type PushResponse = z.infer<typeof pushResponseSchema>;
export type PullResponse = z.infer<typeof pullResponseSchema>;
