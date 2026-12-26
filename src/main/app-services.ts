import path from 'node:path';
import { RECOVERY_DIRECTORY_NAME } from '../shared/constants/storage';
import { createConfigStore, type ConfigStore, type KeyValueStore } from './config/store';
import { createFileService, type FileService } from './files/service';
import {
  createFileChangeWatcher,
  type FileChangeEvent,
  type FileChangeWatcher,
  type FileChangeWatcherDeps,
} from './files/watcher';
import { createLogger, type AppLogger } from './logging/logger';
import { createOpenFileRegistry, type OpenFileRegistry } from './open/file-registry';
import { createProjectStore, type ProjectStore } from './projects/store';
import { createRecoveryStore, type RecoveryStore } from './recovery/store';
import { createThemeService, type ThemeService } from './theme/service';
import { createPluginStateStore, type PluginStateStore } from './plugins/stateStore';
import { createPluginService, type PluginService } from './plugins/service';
import { createWindowRegistry, type WindowRegistry } from './window/registry';
import { createWorkspaceService, type WorkspaceService } from './workspace/service';

export type FileChangeListener = (event: FileChangeEvent) => void;

export interface AppServicesDeps {
  userDataPath: string;
  appVersion?: string;
  configStore: KeyValueStore;
  projectStore: KeyValueStore;
  /** 测试可注入的日志 sink；省略时使用 electron-log 写入本地文件。 */
  log?: (msg: string, err?: unknown) => void;
  /** 测试可注入的 chokidar watch 实现。 */
  watch?: FileChangeWatcherDeps['watch'];
}

export interface AppServices {
  config: ConfigStore;
  projects: ProjectStore;
  files: FileService;
  recovery: RecoveryStore;
  windows: WindowRegistry;
  openFiles: OpenFileRegistry;
  workspace: WorkspaceService;
  fileWatcher: FileChangeWatcher;
  onFileChange(listener: FileChangeListener): () => void;
  themes: ThemeService;
  plugins: PluginStateStore;
  pluginService: PluginService;
  logger: AppLogger;
}

/** 装配主进程无窗口依赖的服务集合；所有持久化与文件系统路径均经依赖注入。 */
export function createAppServices(deps: AppServicesDeps): AppServices {
  const logger = createLogger(deps.log);

  const reportError =
    (message: string) =>
    (error: unknown): void => {
      logger.error(message, error);
    };

  const config = createConfigStore(deps.configStore, {
    onError: reportError('Failed to load persisted settings'),
  });
  const projects = createProjectStore(deps.projectStore, {
    onError: reportError('Failed to load persisted projects'),
  });
  const files = createFileService();
  const recovery = createRecoveryStore(
    path.join(deps.userDataPath, RECOVERY_DIRECTORY_NAME),
    reportError('Failed to read recovery draft'),
  );
  const themes = createThemeService({
    rootDir: path.join(deps.userDataPath, 'themes'),
    onError: reportError('Failed to read custom themes'),
  });
  const plugins = createPluginStateStore({
    directory: deps.userDataPath,
    onError: reportError('Failed to read plugin state'),
  });
  const pluginService = createPluginService({
    pluginsRoot: path.join(deps.userDataPath, 'plugins'),
    appVersion: deps.appVersion ?? '0.0.0',
    stateStore: plugins,
  });
  const windows = createWindowRegistry();
  const openFiles = createOpenFileRegistry();
  const workspace = createWorkspaceService();

  const fileChangeListeners = new Set<FileChangeListener>();
  const fileWatcher = createFileChangeWatcher({
    ...(deps.watch === undefined ? {} : { watch: deps.watch }),
    onEvent: (event) => {
      for (const listener of [...fileChangeListeners]) {
        listener(event);
      }
    },
  });

  const onFileChange = (listener: FileChangeListener): (() => void) => {
    fileChangeListeners.add(listener);
    return () => {
      fileChangeListeners.delete(listener);
    };
  };

  return {
    config,
    projects,
    files,
    recovery,
    themes,
    plugins,
    pluginService,
    windows,
    openFiles,
    workspace,
    fileWatcher,
    onFileChange,
    logger,
  };
}
