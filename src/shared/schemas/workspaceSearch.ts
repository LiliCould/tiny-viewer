import { z } from 'zod';

export const WorkspaceSearchRangeSchema = z.object({
  start: z.number().int().nonnegative(),
  length: z.number().int().positive(),
});
export type WorkspaceSearchRange = z.infer<typeof WorkspaceSearchRangeSchema>;

export const WorkspaceSearchMatchSchema = z.object({
  line: z.number().int().positive(),
  column: z.number().int().positive(),
  preview: z.string(),
  ranges: z.array(WorkspaceSearchRangeSchema),
});
export type WorkspaceSearchMatch = z.infer<typeof WorkspaceSearchMatchSchema>;

export const WorkspaceSearchFileResultSchema = z.object({
  filePath: z.string().min(1),
  relativePath: z.string().min(1),
  nameMatched: z.boolean(),
  matches: z.array(WorkspaceSearchMatchSchema),
});
export type WorkspaceSearchFileResult = z.infer<typeof WorkspaceSearchFileResultSchema>;

export const WorkspaceSearchResponseSchema = z.object({
  files: z.array(WorkspaceSearchFileResultSchema),
  totalMatches: z.number().int().nonnegative(),
  truncated: z.boolean(),
});
export type WorkspaceSearchResponse = z.infer<typeof WorkspaceSearchResponseSchema>;
