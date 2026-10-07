import { z } from 'zod';

const positiveQuantitySchema = z.string().regex(/^\d+(\.\d{1,6})?$/).refine((value) => Number(value) > 0);
const moneyMinorSchema = z.string().regex(/^\d+$/);

export const paymentMethodSchema = z.enum(['cash', 'transfer']);

export const saleLineSchema = z.object({
  lineId: z.uuid(),
  productId: z.uuid(),
  quantity: positiveQuantitySchema,
  unitPriceCupMinor: moneyMinorSchema,
  unitCostCupMinor: moneyMinorSchema,
  lineTotalCupMinor: moneyMinorSchema,
});

export const salePaymentSchema = z.object({
  paymentId: z.uuid(),
  method: paymentMethodSchema,
  currency: z.enum(['CUP', 'USD']),
  amountMinor: moneyMinorSchema.refine((value) => BigInt(value) > 0n),
  cupEquivalentMinor: moneyMinorSchema,
});

export const saleCompletedPayloadSchema = z.object({
  saleId: z.uuid(),
  cashSessionId: z.uuid(),
  exchangeRateCupPerUsd: z.string().regex(/^\d+(\.\d{1,6})?$/).refine((value) => Number(value) > 0),
  totalCupMinor: moneyMinorSchema,
  lines: z.array(saleLineSchema).min(1).max(100),
  payments: z.array(salePaymentSchema).min(1).max(10),
});

export const saleReversedPayloadSchema = z.object({
  reversalId: z.uuid(),
  saleId: z.uuid(),
  cashSessionId: z.uuid(),
  reason: z.string().trim().min(3).max(240),
});

export type SaleCompletedPayload = z.infer<typeof saleCompletedPayloadSchema>;
export type SaleReversedPayload = z.infer<typeof saleReversedPayloadSchema>;
