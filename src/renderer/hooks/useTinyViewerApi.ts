import { useMemo } from 'react';
import type { TinyViewerApi } from '../../shared/types';

/**
 * 获取 preload 暴露的窄 API。
 * 渲染进程只通过该桥接访问主进程能力，不直接使用 Node/Electron API。
 */
export function getTinyViewerApi(): TinyViewerApi {
  const api = window.tinyViewer;
  if (!api) {
    // 技术错误仅用于开发定位；界面由 ErrorBoundary 展示本地化文案。
    throw new Error('tinyViewer preload bridge is unavailable');
  }
  return api;
}

export function useTinyViewerApi(): TinyViewerApi {
  return useMemo(() => getTinyViewerApi(), []);
}
