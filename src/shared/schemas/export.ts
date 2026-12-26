import { z } from 'zod';
import { EXPORT_HTML_MAX_LENGTH } from '../constants/limits';

export const ExportFormatSchema = z.enum(['html', 'pdf']);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;

export const ExportSaveRequestSchema = z.object({
  format: ExportFormatSchema,
  html: z.string().min(1).max(EXPORT_HTML_MAX_LENGTH),
  suggestedName: z.string().min(1).max(255),
});
export type ExportSaveRequest = z.infer<typeof ExportSaveRequestSchema>;

export const ExportSaveResponseSchema = z.union([
  z.object({ canceled: z.literal(true) }),
  z.object({ canceled: z.literal(false), path: z.string().min(1) }),
]);
export type ExportSaveResponse = z.infer<typeof ExportSaveResponseSchema>;

export const ExportReadAssetRequestSchema = z.object({
  url: z.string().min(1).max(4096),
});
export type ExportReadAssetRequest = z.infer<typeof ExportReadAssetRequestSchema>;

export const ExportReadAssetResponseSchema = z.object({
  dataUrl: z.string().nullable(),
});
export type ExportReadAssetResponse = z.infer<typeof ExportReadAssetResponseSchema>;
