import type { z } from 'zod';
import { confirmInventoryCountSchema } from '@inventario/contracts';
export type ConfirmInventoryCountInput = z.infer<
  typeof confirmInventoryCountSchema
>;
