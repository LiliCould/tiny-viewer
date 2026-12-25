import { z } from 'zod';

export const WindowBoundsSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  maximized: z.boolean(),
});
export type WindowBounds = z.infer<typeof WindowBoundsSchema>;

export const WindowStateRecordSchema = z.object({
  workspace: WindowBoundsSchema.optional(),
  'single-file': WindowBoundsSchema.optional(),
});
export type WindowStateRecord = z.infer<typeof WindowStateRecordSchema>;
