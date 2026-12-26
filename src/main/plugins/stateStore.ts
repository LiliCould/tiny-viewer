import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  BUILTIN_PLUGIN_IDS,
  DEFAULT_BUILTIN_PLUGIN_STATE,
  type BuiltinPluginId,
} from '../../shared/constants/plugin';
import { PluginStateSchema, type PluginState } from '../../shared/schemas/plugin';

export interface PluginStateStore {
  get(): PluginState;
  setBuiltinEnabled(id: BuiltinPluginId, enabled: boolean): PluginState;
  setInstalled(id: string, version: string, enabled: boolean): PluginState;
  removeInstalled(id: string): PluginState;
  setInstalledEnabled(id: string, enabled: boolean): PluginState;
}

function defaultState(): PluginState {
  return { schemaVersion: 1, builtins: { ...DEFAULT_BUILTIN_PLUGIN_STATE }, installed: {} };
}

export function createPluginStateStore(options: {
  directory: string;
  onError?: (error: unknown) => void;
}): PluginStateStore {
  const filePath = path.join(options.directory, 'plugins-state.json');
  const report = (error: unknown): void => {
    try {
      options.onError?.(error);
    } catch {
      // ignore
    }
  };
  const read = (): PluginState => {
    if (!existsSync(filePath)) return defaultState();
    try {
      const parsed = PluginStateSchema.safeParse(JSON.parse(readFileSync(filePath, 'utf8')));
      if (parsed.success) {
        for (const id of BUILTIN_PLUGIN_IDS) {
          if (parsed.data.builtins[id] === undefined) {
            parsed.data.builtins[id] = DEFAULT_BUILTIN_PLUGIN_STATE[id];
          }
        }
        return parsed.data;
      }
      report(parsed.error);
    } catch (error) {
      report(error);
    }
    return defaultState();
  };
  const write = (state: PluginState): PluginState => {
    const parsed = PluginStateSchema.safeParse(state);
    if (!parsed.success) {
      report(parsed.error);
      return read();
    }
    try {
      mkdirSync(options.directory, { recursive: true });
      writeFileSync(filePath, `${JSON.stringify(parsed.data, null, 2)}\n`, 'utf8');
    } catch (error) {
      report(error);
    }
    return parsed.data;
  };
  return {
    get: read,
    setBuiltinEnabled(id, enabled) {
      const state = read();
      state.builtins[id] = enabled;
      return write(state);
    },
    setInstalled(id, version, enabled) {
      const state = read();
      state.installed[id] = { version, enabled };
      return write(state);
    },
    removeInstalled(id) {
      const state = read();
      delete state.installed[id];
      return write(state);
    },
    setInstalledEnabled(id, enabled) {
      const state = read();
      const current = state.installed[id];
      if (!current) return state;
      current.enabled = enabled;
      return write(state);
    },
  };
}
