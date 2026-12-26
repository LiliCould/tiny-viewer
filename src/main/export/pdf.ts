import type { BrowserWindowConstructorOptions } from 'electron';
import { EXPORT_PDF_TIMEOUT_MS } from '../../shared/constants/limits';
import { AppError } from '../../shared/errors';

export interface PdfWindowLike {
  loadURL(url: string): Promise<void>;
  webContents: {
    printToPDF(options: Record<string, unknown>): Promise<Uint8Array | Buffer>;
  };
  destroy(): void;
  isDestroyed?(): boolean;
}

export interface GeneratePdfDeps {
  createWindow(): PdfWindowLike;
  timeoutMs?: number;
}

/** 隐藏 PDF 渲染窗口的固定安全选项。 */
export function buildPdfWindowOptions(): BrowserWindowConstructorOptions {
  return {
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
    },
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      reject(new AppError('EXPORT_FAILED'));
    }, timeoutMs);
    promise.then(
      (value) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        reject(error instanceof AppError ? error : new AppError('EXPORT_FAILED', undefined, error));
      },
    );
  });
}

/** 在启用了严格安全选项的隐藏窗口中加载 HTML 并生成 A4 PDF。 */
export async function generatePdfFromHtml(html: string, deps: GeneratePdfDeps): Promise<Buffer> {
  const timeoutMs = deps.timeoutMs ?? EXPORT_PDF_TIMEOUT_MS;
  const window = deps.createWindow();
  try {
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
    await withTimeout(window.loadURL(dataUrl), timeoutMs);
    const pdf = await withTimeout(
      window.webContents.printToPDF({
        pageSize: 'A4',
        printBackground: true,
        margins: { marginType: 'default' },
      }),
      timeoutMs,
    );
    return Buffer.isBuffer(pdf) ? pdf : Buffer.from(pdf);
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError('EXPORT_FAILED', undefined, error);
  } finally {
    if (window.isDestroyed?.() !== true) {
      try {
        window.destroy();
      } catch {
        // 销毁失败不应覆盖原始导出错误
      }
    }
  }
}
