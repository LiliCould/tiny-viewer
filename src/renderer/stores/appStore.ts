import { create } from 'zustand';
import { decodeTinyViewerError, type ErrorPayload } from '../../shared/errors';
import type { ProjectWithExists, Settings, TinyViewerApi, WindowContext } from '../../shared/types';

export type { ProjectWithExists };

/** 应用外壳级状态；文档正文与标签状态由 documentStore 独立管理。 */
export interface AppState {
  ready: boolean;
  settings: Settings | null;
  projects: ProjectWithExists[];
  context: WindowContext | null;
  error: ErrorPayload | null;
  initialize(): Promise<void>;
  applySettings(settings: Settings): void;
  setProjects(projects: ProjectWithExists[]): void;
  setContext(context: WindowContext): void;
  setError(error: ErrorPayload | null): void;
  dispose(): void;
}

export interface AppStoreDeps {
  api: TinyViewerApi;
}

function toErrorPayload(error: unknown): ErrorPayload {
  return decodeTinyViewerError(error).toPayload();
}

/**
 * 创建可注入 IPC API 的应用 store。
 * 初始化并行拉取应用信息、配置、项目列表与窗口上下文，并订阅跨进程事件；
 * 所有订阅在 dispose 中清理，避免测试或 StrictMode 重挂载后泄漏。
 */
export function createAppStore({ api }: AppStoreDeps) {
  let disposers: Array<() => void> = [];
  let initPromise: Promise<void> | null = null;
  let generation = 0;

  return create<AppState>()((set) => ({
    ready: false,
    settings: null,
    projects: [],
    context: null,
    error: null,

    initialize(): Promise<void> {
      if (initPromise) {
        return initPromise;
      }
      const currentGeneration = generation;
      const isStale = (): boolean => generation !== currentGeneration;

      let failed = false;
      const promise = (async () => {
        try {
          const [, settings, projects, context] = await Promise.all([
            api.app.getInfo(),
            api.config.get(),
            api.workspace.listProjects(),
            api.window.getContext(),
          ]);
          if (isStale()) {
            return;
          }
          set({ settings, projects, context, error: null, ready: true });

          disposers = [
            api.config.onChanged((nextSettings) => {
              if (!isStale()) {
                set({ settings: nextSettings });
              }
            }),
            api.workspace.onChanged((event) => {
              if (!isStale()) {
                set({ projects: event.projects });
              }
            }),
            api.window.onContextChanged((nextContext) => {
              if (!isStale()) {
                set({ context: nextContext });
              }
            }),
          ];
        } catch (error) {
          if (isStale()) {
            return;
          }
          failed = true;
          // 失败后释放初始化 Promise，允许用户通过错误视图重试重新拉取。
          initPromise = null;
          set({ error: toErrorPayload(error), ready: true });
        }
      })();

      // 兼容 API 在首个 await 前同步抛错的情况，避免把失败结果缓存为已初始化。
      initPromise = failed ? null : promise;
      return promise;
    },

    applySettings(settings: Settings): void {
      set({ settings });
    },

    setProjects(projects: ProjectWithExists[]): void {
      set({ projects });
    },

    setContext(context: WindowContext): void {
      set({ context });
    },

    setError(error: ErrorPayload | null): void {
      set({ error });
    },

    dispose(): void {
      generation += 1;
      for (const unsubscribe of disposers) {
        unsubscribe();
      }
      disposers = [];
      initPromise = null;
    },
  }));
}
