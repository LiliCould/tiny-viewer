import { create } from 'zustand';
import type { OpenTarget } from '../../shared/types';

/** 打开目标需要用户选择“当前窗口 / 新窗口 / 取消”时的提示数据。 */
export interface OpenChoicePrompt {
  target: OpenTarget;
  mode: 'ask' | 'direct';
  restoreDraftId?: string;
  /** 本地“新建未保存文档”复用同一提示时标记目标为 untitled。 */
  untitled?: boolean;
}

/** 未保存确认提示；仅携带单个文档元数据与决定回调，不包含文档正文。 */
export interface UnsavedPrompt {
  docId: string;
  title: string;
  resolve(choice: 'save' | 'discard' | 'cancel'): void;
}

/** 轻量通知，消息以静态 i18n key + 参数形式存储，由渲染层翻译。 */
export interface UiNotification {
  messageKey: string;
  params?: Record<string, string | number>;
}

export interface UiState {
  openChoice: OpenChoicePrompt | null;
  unsaved: UnsavedPrompt | null;
  notification: UiNotification | null;
  setOpenChoice(prompt: OpenChoicePrompt | null): void;
  setUnsaved(prompt: UnsavedPrompt | null): void;
  notify(messageKey: string, params?: Record<string, string | number>): void;
  clearNotification(): void;
  reset(): void;
}

/** UI 弹窗与通知状态；不保存任何文档正文。 */
export const useUiStore = create<UiState>()((set) => ({
  openChoice: null,
  unsaved: null,
  notification: null,

  setOpenChoice(prompt: OpenChoicePrompt | null): void {
    set({ openChoice: prompt });
  },

  setUnsaved(prompt: UnsavedPrompt | null): void {
    set({ unsaved: prompt });
  },

  notify(messageKey: string, params?: Record<string, string | number>): void {
    set({
      notification: params === undefined ? { messageKey } : { messageKey, params },
    });
  },

  clearNotification(): void {
    set({ notification: null });
  },

  reset(): void {
    set({ openChoice: null, unsaved: null, notification: null });
  },
}));
