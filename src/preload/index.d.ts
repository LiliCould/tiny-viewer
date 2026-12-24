import type { TinyViewerApi } from '../shared/types';

declare global {
  interface Window {
    tinyViewer: TinyViewerApi;
  }
}

export {};
