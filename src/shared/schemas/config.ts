import { z } from 'zod';
import { SUPPORTED_LOCALES } from '../constants/app';

export const LanguageSettingSchema = z.enum(['system', ...SUPPORTED_LOCALES] as const);
export type LanguageSetting = z.infer<typeof LanguageSettingSchema>;

export const PageModeSchema = z.enum(['multi-tab', 'single-page']);
export type PageMode = z.infer<typeof PageModeSchema>;

export const BuiltinThemeSettingSchema = z.enum(['system', 'light', 'dark']);
export type BuiltinThemeSetting = z.infer<typeof BuiltinThemeSettingSchema>;

export const CustomThemeSettingSchema = z.string().regex(/^custom:[a-z0-9][a-z0-9-]*$/);
export const ThemeSettingSchema = z.union([BuiltinThemeSettingSchema, CustomThemeSettingSchema]);
export type ThemeSetting = z.infer<typeof ThemeSettingSchema>;

export const DocumentWidthSettingSchema = z.enum(['comfortable', 'wide', 'full']);
export type DocumentWidthSetting = z.infer<typeof DocumentWidthSettingSchema>;

export const SettingsSchema = z.object({
  language: LanguageSettingSchema.default('system'),
  pageMode: PageModeSchema.default('multi-tab'),
  theme: ThemeSettingSchema.default('system'),
  docWidth: DocumentWidthSettingSchema.optional(),
  restoreSession: z.boolean().optional(),
  pluginDownloadSource: z.string().nullable().optional(),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const SettingsPatchSchema = z
  .object({
    language: LanguageSettingSchema.optional(),
    pageMode: PageModeSchema.optional(),
    theme: ThemeSettingSchema.optional(),
    docWidth: DocumentWidthSettingSchema.optional(),
    restoreSession: z.boolean().optional(),
    pluginDownloadSource: z.string().nullable().optional(),
  })
  .strict();
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;
