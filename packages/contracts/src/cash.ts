import { z } from 'zod';

const moneyMinorSchema = z.string().regex(/^\d+$/);

export const cashSessionOpenedPayloadSchema = z.object({
  cashSessionId: z.uuid(),
  openingCupMinor: moneyMinorSchema,
  openingUsdMinor: moneyMinorSchema,
});

export const cashMovementRecordedPayloadSchema = z.object({
  movementId: z.uuid(),
  cashSessionId: z.uuid(),
  direction: z.enum(['in', 'out']),
  currency: z.enum(['CUP', 'USD']),
  amountMinor: moneyMinorSchema.refine((value) => BigInt(value) > 0n),
  reason: z.string().trim().min(3).max(240),
});

export const cashSessionClosedPayloadSchema = z.object({
  cashSessionId: z.uuid(),
  declaredCupMinor: moneyMinorSchema,
  declaredUsdMinor: moneyMinorSchema,
});

export type CashSessionOpenedPayload = z.infer<typeof cashSessionOpenedPayloadSchema>;
export type CashMovementRecordedPayload = z.infer<typeof cashMovementRecordedPayloadSchema>;
export type CashSessionClosedPayload = z.infer<typeof cashSessionClosedPayloadSchema>;

