import { STORAGE_KEYS } from '../../shared/constants/storage';
import { AppError } from '../../shared/errors';
import { SettingsPatchSchema, SettingsSchema, type Settings } from '../../shared/schemas/config';

/** Minimal persistence port; production adapts an electron-store instance to this. */
export interface KeyValueStore {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

export interface ConfigStoreOptions {
  /** Called when persisted settings are unreadable or fail schema validation. */
  onError?: (error: unknown) => void;
}

export interface ConfigStore {
  get(): Settings;
  update(patch: Partial<Settings>): Settings;
  onChange(listener: (settings: Settings) => void): () => void;
}

function createDefaultSettings(): Settings {
  return SettingsSchema.parse({});
}

export function createConfigStore(
  store: KeyValueStore,
  options: ConfigStoreOptions = {},
): ConfigStore {
  const listeners = new Set<(settings: Settings) => void>();

  const reportError = (error: unknown): void => {
    if (!options.onError) {
      return;
    }
    try {
      options.onError(error);
    } catch {
      // Error reporting must never prevent startup with defaults.
    }
  };

  const load = (): Settings => {
    let raw: unknown;
    try {
      raw = store.get(STORAGE_KEYS.settings);
    } catch (error) {
      reportError(error);
      return createDefaultSettings();
    }
    if (raw === undefined) {
      return createDefaultSettings();
    }
    const parsed = SettingsSchema.safeParse(raw);
    if (!parsed.success) {
      reportError(parsed.error);
      return createDefaultSettings();
    }
    return parsed.data;
  };

  let current = load();

  const emit = (): void => {
    for (const listener of listeners) {
      listener({ ...current });
    }
  };

  return {
    get(): Settings {
      return { ...current };
    },

    update(patch: Partial<Settings>): Settings {
      const patchResult = SettingsPatchSchema.safeParse(patch);
      if (!patchResult.success) {
        throw new AppError('INVALID_PAYLOAD', undefined, patchResult.error);
      }
      const merged = SettingsSchema.safeParse({ ...current, ...patchResult.data });
      if (!merged.success) {
        throw new AppError('INVALID_PAYLOAD', undefined, merged.error);
      }
      const next = merged.data;
      store.set(STORAGE_KEYS.settings, next);
      current = next;
      emit();
      return { ...current };
    },

    onChange(listener: (settings: Settings) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
