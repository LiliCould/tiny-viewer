import path from 'node:path';
import { RECOVERY_DIRECTORY_NAME } from '../shared/constants/storage';
import { createConfigStore, type ConfigStore, type KeyValueStore } from './config/store';
import { createFileService, type FileService } from './files/service';
import { createLogger, type AppLogger } from './logging/logger';
import { createOpenFileRegistry, type OpenFileRegistry } from './open/file-registry';
import { createProjectStore, type ProjectStore } from './projects/store';
import { createRecoveryStore, type RecoveryStore } from './recovery/store';
import { createWindowRegistry, type WindowRegistry } from './window/registry';
import { createWorkspaceService, type WorkspaceService } from './workspace/service';

export interface AppServicesDeps {
  userDataPath: string;
  configStore: KeyValueStore;
  projectStore: KeyValueStore;
  /** 测试可注入的日志 sink；省略时使用 electron-log 写入本地文件。 */
  log?: (msg: string, err?: unknown) => void;
}

export interface AppServices {
  config: ConfigStore;
  projects: ProjectStore;
  files: FileService;
  recovery: RecoveryStore;
  windows: WindowRegistry;
  openFiles: OpenFileRegistry;
  workspace: WorkspaceService;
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
  const windows = createWindowRegistry();
  const openFiles = createOpenFileRegistry();
  const workspace = createWorkspaceService();

  return { config, projects, files, recovery, windows, openFiles, workspace, logger };
}
