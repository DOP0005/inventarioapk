import { z } from 'zod';

const quantitySchema = z.string().regex(/^\d+(\.\d{1,6})?$/);
const positiveQuantitySchema = quantitySchema.refine((value) => Number(value) > 0, 'La cantidad debe ser mayor que cero');
const moneyMinorSchema = z.string().regex(/^\d+$/);

export const inventoryEntryPayloadSchema = z.object({
  entryId: z.uuid(),
  productId: z.uuid(),
  quantity: positiveQuantitySchema,
  originalCurrency: z.enum(['CUP', 'USD']),
  originalUnitCostMinor: moneyMinorSchema,
  exchangeRateCupPerUsd: z.string().regex(/^\d+(\.\d{1,6})?$/).refine(value=>Number(value)>0),
  unitCostCupMinor: moneyMinorSchema,
});

export type InventoryEntryPayload = z.infer<typeof inventoryEntryPayloadSchema>;

export const deviceSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  isActive: z.boolean(),
});

export const stockTransferPayloadSchema = z.object({
  transferId: z.uuid(),
  productId: z.uuid(),
  fromDeviceId: z.uuid(),
  toDeviceId: z.uuid(),
  quantity: positiveQuantitySchema,
  unitCostCupMinor: moneyMinorSchema,
});

export const startInventoryCountResponseSchema = z.object({
  countId: z.uuid(),
  requiredDeviceIds: z.array(z.uuid()),
});

export const countStartedPayloadSchema = startInventoryCountResponseSchema;

export const countAllocationSchema = z.object({
  productId: z.uuid(),
  deviceId: z.uuid(),
  quantity: quantitySchema,
});

export const confirmInventoryCountSchema = z.object({
  lines: z.array(z.object({ productId: z.uuid(), countedQuantity: quantitySchema })).min(1),
  allocations: z.array(countAllocationSchema),
});

export const countConfirmedPayloadSchema = confirmInventoryCountSchema.extend({
  countId: z.uuid(),
  allocations: z.array(countAllocationSchema.extend({ averageCostCupMinor: moneyMinorSchema })),
});

export const countCancelledPayloadSchema = z.object({ countId: z.uuid() });

export type StockTransferPayload = z.infer<typeof stockTransferPayloadSchema>;
export type CountStartedPayload = z.infer<typeof countStartedPayloadSchema>;
export type CountConfirmedPayload = z.infer<typeof countConfirmedPayloadSchema>;
export type CountCancelledPayload = z.infer<typeof countCancelledPayloadSchema>;

export const createStockTransferSchema = z.object({
  operationId: z.uuid(),
  transferId: z.uuid(),
  productId: z.uuid(),
  toDeviceId: z.uuid(),
  quantity: positiveQuantitySchema,
});
