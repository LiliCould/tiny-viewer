import { z } from 'zod';
import { RECOVERY_SCHEMA_VERSION } from '../constants/storage';
import { EolSchema, TextEncodingSchema } from './documents';

const SAFE_RECOVERY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * 恢复草稿 ID：仅允许安全文件名/UUID 字符，禁止以点开头、包含路径分隔符或 `..`。
 * 作为文件名 `<id>.json` 使用，必须拒绝路径穿越。
 */
export const RecoveryIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(SAFE_RECOVERY_ID_PATTERN)
  .refine((value) => !value.includes('..'), {
    message: 'Recovery draft id must not contain path traversal segments',
  });
export type RecoveryId = z.infer<typeof RecoveryIdSchema>;

export const RecoveryDraftSchema = z.object({
  schemaVersion: z.literal(RECOVERY_SCHEMA_VERSION),
  id: RecoveryIdSchema,
  filePath: z.string().min(1).nullable(),
  title: z.string(),
  text: z.string(),
  encoding: TextEncodingSchema,
  eol: EolSchema,
  baselineVersion: z.string().min(1).nullable(),
  updatedAt: z.number().finite(),
});
export type RecoveryDraft = z.infer<typeof RecoveryDraftSchema>;

export const RecoveryStateSchema = z.enum(['unsaved', 'normal-dirty', 'conflict', 'missing']);
export type RecoveryState = z.infer<typeof RecoveryStateSchema>;

export const RecoveryListItemSchema = z.object({
  id: RecoveryIdSchema,
  title: z.string(),
  filePath: z.string().min(1).nullable(),
  updatedAt: z.number().finite(),
  state: RecoveryStateSchema,
});
export type RecoveryListItem = z.infer<typeof RecoveryListItemSchema>;
