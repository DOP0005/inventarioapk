import { z } from 'zod';
import { roleSchema } from './auth';

export const createEmployeeSchema = z.object({
  username: z.string().trim().toLowerCase().min(3).max(50),
  role: roleSchema.exclude(['owner']),
});

export const employeeSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  role: roleSchema,
  isActive: z.boolean(),
});

export type Employee = z.infer<typeof employeeSchema>;
