import { z } from 'zod';
import { SUPPORTED_LOCALES } from '../constants/app';

export const LanguageSettingSchema = z.enum(['system', ...SUPPORTED_LOCALES] as const);
export type LanguageSetting = z.infer<typeof LanguageSettingSchema>;

export const PageModeSchema = z.enum(['multi-tab', 'single-page']);
export type PageMode = z.infer<typeof PageModeSchema>;

export const ThemeSettingSchema = z.enum(['system', 'light', 'dark']);
export type ThemeSetting = z.infer<typeof ThemeSettingSchema>;

export const SettingsSchema = z.object({
  language: LanguageSettingSchema.default('system'),
  pageMode: PageModeSchema.default('multi-tab'),
  theme: ThemeSettingSchema.default('system'),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const SettingsPatchSchema = z
  .object({
    language: LanguageSettingSchema.optional(),
    pageMode: PageModeSchema.optional(),
    theme: ThemeSettingSchema.optional(),
  })
  .strict();
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;
