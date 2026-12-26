import { z } from 'zod';
import { BUILTIN_PLUGIN_IDS, PLUGIN_SOURCE_IDS } from '../constants/plugin';

export const BuiltinPluginIdSchema = z.enum(BUILTIN_PLUGIN_IDS);
export const PluginSourceIdSchema = z.enum(PLUGIN_SOURCE_IDS);

export const PluginManifestSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.record(z.string(), z.string()),
  description: z.record(z.string(), z.string()),
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
  apiVersion: z.number().int().positive(),
  minAppVersion: z.string().min(1),
  entry: z.string().min(1),
});
export type PluginManifest = z.infer<typeof PluginManifestSchema>;

export const PluginCatalogVersionSchema = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
  apiVersion: z.number().int().positive(),
  minAppVersion: z.string().min(1),
  downloadUrl: z.string().url(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  size: z.number().int().positive(),
});
export const PluginCatalogEntrySchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.record(z.string(), z.string()),
  description: z.record(z.string(), z.string()),
  latest: z.string().min(1),
  versions: z.array(PluginCatalogVersionSchema).min(1),
});
export const PluginCatalogSchema = z.object({
  schemaVersion: z.literal(1),
  plugins: z.array(PluginCatalogEntrySchema),
});
export type PluginCatalog = z.infer<typeof PluginCatalogSchema>;

export const PluginStateSchema = z.object({
  schemaVersion: z.literal(1),
  builtins: z.record(z.string(), z.boolean()),
  installed: z.record(z.string(), z.object({ version: z.string(), enabled: z.boolean() })),
});
export type PluginState = z.infer<typeof PluginStateSchema>;

export const PluginListEntrySchema = z.object({
  id: z.string(),
  kind: z.enum(['builtin', 'official']),
  name: z.record(z.string(), z.string()),
  description: z.record(z.string(), z.string()),
  enabled: z.boolean(),
  installed: z.boolean(),
  installedVersion: z.string().optional(),
  latestVersion: z.string().optional(),
  apiVersion: z.number().int().positive().optional(),
  minAppVersion: z.string().optional(),
});
export type PluginListEntry = z.infer<typeof PluginListEntrySchema>;
