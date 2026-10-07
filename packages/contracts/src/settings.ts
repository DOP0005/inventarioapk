import { z } from 'zod';
export const businessSettingsUpdatedPayloadSchema=z.object({exchangeRateCupPerUsd:z.string().regex(/^\d+(\.\d{1,6})?$/).refine(value=>Number(value)>0)});
export type BusinessSettingsUpdatedPayload=z.infer<typeof businessSettingsUpdatedPayloadSchema>;
