import { z } from 'zod';

const nonBlankString = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0, { message: 'Must not be blank' });

export const TextEncodingSchema = z.enum(['utf8', 'utf8-bom', 'utf16le', 'utf16be']);
export type TextEncoding = z.infer<typeof TextEncodingSchema>;

export const EolSchema = z.enum(['lf', 'crlf', 'cr']);
export type Eol = z.infer<typeof EolSchema>;

export const ProjectSchema = z.object({
  id: nonBlankString,
  path: nonBlankString,
  name: nonBlankString,
  addedAt: z.number().finite(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const ProjectWithExistsSchema = ProjectSchema.extend({
  exists: z.boolean(),
});
export type ProjectWithExists = z.infer<typeof ProjectWithExistsSchema>;

export const WindowKindSchema = z.enum(['workspace', 'single-file']);
export type WindowKind = z.infer<typeof WindowKindSchema>;

export const WindowContextSchema = z
  .object({
    windowId: nonBlankString,
    kind: WindowKindSchema,
    workspacePath: nonBlankString.nullable(),
    filePath: nonBlankString.nullable(),
    allowedRoots: z.array(nonBlankString),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'workspace' && value.workspacePath === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['workspacePath'],
        message: 'workspacePath is required for workspace windows',
      });
    }
    if (value.kind === 'single-file' && value.workspacePath !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['workspacePath'],
        message: 'workspacePath must be null for single-file windows',
      });
    }
  });
export type WindowContext = z.infer<typeof WindowContextSchema>;

export const OpenTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('file'), path: nonBlankString }),
  z.object({ kind: z.literal('folder'), path: nonBlankString }),
]);
export type OpenTarget = z.infer<typeof OpenTargetSchema>;

export const OpenChoiceSchema = z.enum(['current-window', 'new-window', 'cancel']);
export type OpenChoice = z.infer<typeof OpenChoiceSchema>;

export interface FileNode {
  type: 'file';
  name: string;
  path: string;
}

export interface DirNode {
  type: 'directory';
  name: string;
  path: string;
  children: FileTreeNode[];
}

export type FileTreeNode = FileNode | DirNode;

export const FileNodeSchema: z.ZodType<FileNode> = z.object({
  type: z.literal('file'),
  name: nonBlankString,
  path: nonBlankString,
});

export const FileTreeNodeSchema: z.ZodType<FileTreeNode> = z.lazy(() =>
  z.union([
    FileNodeSchema,
    z.object({
      type: z.literal('directory'),
      name: nonBlankString,
      path: nonBlankString,
      children: z.array(FileTreeNodeSchema),
    }),
  ]),
);

export const RecoveryDraftSchema = z.object({
  schemaVersion: z.number().int().positive(),
  id: nonBlankString,
  filePath: nonBlankString.nullable(),
  title: z.string(),
  text: z.string(),
  encoding: TextEncodingSchema,
  eol: EolSchema,
  baselineVersion: nonBlankString.nullable(),
  updatedAt: z.number().finite(),
});
export type RecoveryDraft = z.infer<typeof RecoveryDraftSchema>;

export const RecoveryStateSchema = z.enum(['unsaved', 'normal-dirty', 'conflict', 'missing']);
export type RecoveryState = z.infer<typeof RecoveryStateSchema>;

export const RecoveryListItemSchema = z.object({
  id: nonBlankString,
  title: z.string(),
  filePath: nonBlankString.nullable(),
  updatedAt: z.number().finite(),
  state: RecoveryStateSchema,
});
export type RecoveryListItem = z.infer<typeof RecoveryListItemSchema>;

export const FileChangeEventSchema = z.object({
  filePath: nonBlankString,
  kind: z.enum(['changed', 'deleted']),
});
export type FileChangeEvent = z.infer<typeof FileChangeEventSchema>;
