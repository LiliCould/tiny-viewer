import { z } from 'zod';
import { WindowKindSchema } from './documents';

const nonBlankString = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0, { message: 'Must not be blank' });

export const SessionWindowSchema = z.object({
  kind: WindowKindSchema,
  workspacePath: nonBlankString.nullable(),
  filePaths: z.array(nonBlankString),
  activeFilePath: nonBlankString.nullable(),
});
export type SessionWindow = z.infer<typeof SessionWindowSchema>;

export const SessionStateSchema = z.object({
  schemaVersion: z.literal(1),
  windows: z.array(SessionWindowSchema),
});
export type SessionState = z.infer<typeof SessionStateSchema>;
export const EMPTY_SESSION: SessionState = { schemaVersion: 1, windows: [] };
