import { z } from 'zod';

export const productCreatedPayloadSchema = z.object({
  productId: z.uuid(),
  sku: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(160),
  salePriceCupMinor: z.string().regex(/^\d+$/),
  minimumStock: z.string().regex(/^\d+(\.\d{1,6})?$/),
  baseUnit: z.string().trim().min(1).max(30),
  barcode: z.string().trim().max(80).nullable(),
  category: z.string().trim().max(80).nullable().default(null),
  imageUri: z.string().trim().max(3_000_000).nullable().default(null),
  unitKind: z.enum(['unit', 'weight', 'volume', 'length']).default('unit'),
  attributes: z.record(z.string(), z.string().max(80)).default({}),
  unitsPerPackage: z.string().regex(/^\d+(\.\d{1,6})?$/).refine(value=>Number(value)>0).default('1'),
  parentProductId: z.uuid().nullable().default(null),
});

export type ProductCreatedPayload = z.infer<
  typeof productCreatedPayloadSchema
>;

export const productUpdatedPayloadSchema=z.object({product:productCreatedPayloadSchema,previous:productCreatedPayloadSchema,expectedVersion:z.number().int().positive()}).refine(value=>value.product.parentProductId!==value.product.productId,{message:'Un producto no puede ser su propio padre'});
export type ProductUpdatedPayload=z.infer<typeof productUpdatedPayloadSchema>;
