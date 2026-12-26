import { z } from 'zod';

export const ThemeDefinitionSchema = z.object({
  id: z.string().regex(/^custom:[a-z0-9][a-z0-9-]*$/),
  name: z.string().min(1),
  kind: z.literal('custom'),
  appearance: z.enum(['light', 'dark']),
  tokens: z.record(z.string(), z.string()),
});
export type ThemeDefinition = z.infer<typeof ThemeDefinitionSchema>;
