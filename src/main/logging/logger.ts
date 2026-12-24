import log from 'electron-log/main';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface AppLogger {
  debug(message: string, detail?: unknown): void;
  info(message: string, detail?: unknown): void;
  warn(message: string, detail?: unknown): void;
  error(message: string, detail?: unknown): void;
}

let fileLoggingInitialized = false;

function ensureFileLogging(): void {
  if (fileLoggingInitialized) {
    return;
  }
  fileLoggingInitialized = true;
  log.initialize();
  // 仅写本地文件日志，不向控制台输出或上报遥测。
  log.transports.console.level = false;
  log.transports.file.level = 'info';
}

/**
 * 创建主进程日志器。生产环境使用 electron-log 写入本地文件；
 * 测试可注入 sink 捕获日志而不触碰真实用户目录。
 */
export function createLogger(sink?: (message: string, error?: unknown) => void): AppLogger {
  if (sink) {
    return {
      debug: (message, detail) => sink(`[debug] ${message}`, detail),
      info: (message, detail) => sink(`[info] ${message}`, detail),
      warn: (message, detail) => sink(`[warn] ${message}`, detail),
      error: (message, detail) => sink(message, detail),
    };
  }

  ensureFileLogging();
  return {
    debug: (message, detail) => {
      if (detail === undefined) {
        log.debug(message);
      } else {
        log.debug(message, detail);
      }
    },
    info: (message, detail) => {
      if (detail === undefined) {
        log.info(message);
      } else {
        log.info(message, detail);
      }
    },
    warn: (message, detail) => {
      if (detail === undefined) {
        log.warn(message);
      } else {
        log.warn(message, detail);
      }
    },
    error: (message, detail) => {
      if (detail === undefined) {
        log.error(message);
      } else {
        log.error(message, detail);
      }
    },
  };
}
