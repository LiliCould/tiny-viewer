import { describe, expect, it, vi } from 'vitest';
import {
  buildPdfWindowOptions,
  generatePdfFromHtml,
  type PdfWindowLike,
} from '../../src/main/export/pdf';
import { createExportService } from '../../src/main/export/service';

function fakeWindow(overrides: Partial<PdfWindowLike> = {}): PdfWindowLike {
  return {
    loadURL: vi.fn(async () => undefined),
    webContents: {
      printToPDF: vi.fn(async () => Buffer.from('%PDF-1.4')),
    },
    destroy: vi.fn(),
    isDestroyed: vi.fn(() => false),
    ...overrides,
  };
}

describe('generatePdfFromHtml', () => {
  it('loads the HTML in a hidden window, prints A4 with backgrounds and destroys the window', async () => {
    const window = fakeWindow();
    const pdf = await generatePdfFromHtml('<html><body>hi</body></html>', {
      createWindow: () => window,
    });
    expect(pdf.toString()).toBe('%PDF-1.4');
    expect(window.loadURL).toHaveBeenCalledWith(
      expect.stringContaining('data:text/html;charset=utf-8,'),
    );
    expect(window.webContents.printToPDF).toHaveBeenCalledWith({
      pageSize: 'A4',
      printBackground: true,
      margins: { marginType: 'default' },
    });
    expect(window.destroy).toHaveBeenCalledTimes(1);
  });

  it('uses fixed sandboxed security options without scripts or Node integration', () => {
    const options = buildPdfWindowOptions();
    expect(options.show).toBe(false);
    expect(options.webPreferences).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
    });
  });

  it('reports EXPORT_FAILED and destroys the window on load failure or timeout', async () => {
    const failing = fakeWindow({
      loadURL: vi.fn(async () => {
        throw new Error('load failed');
      }),
    });
    await expect(
      generatePdfFromHtml('<html></html>', { createWindow: () => failing }),
    ).rejects.toMatchObject({ code: 'EXPORT_FAILED' });
    expect(failing.destroy).toHaveBeenCalledTimes(1);

    const hanging = fakeWindow({
      webContents: {
        printToPDF: vi.fn(() => new Promise<Buffer>(() => undefined)),
      },
    });
    await expect(
      generatePdfFromHtml('<html></html>', {
        createWindow: () => hanging,
        timeoutMs: 10,
      }),
    ).rejects.toMatchObject({ code: 'EXPORT_FAILED' });
    expect(hanging.destroy).toHaveBeenCalledTimes(1);
  });
});

describe('createExportService', () => {
  const filters = {
    html: { name: 'HTML 文件', extensions: ['html'] },
    pdf: { name: 'PDF 文件', extensions: ['pdf'] },
  };

  it('writes HTML and PDF after a successful save dialog and skips writing on cancel', async () => {
    const showSaveDialog = vi
      .fn()
      .mockResolvedValueOnce({ canceled: false, filePath: 'C:\\out\\a.html' })
      .mockResolvedValueOnce({ canceled: true })
      .mockResolvedValueOnce({ canceled: false, filePath: 'C:\\out\\a.pdf' });
    const writeFile = vi.fn(async () => undefined);
    const generatePdf = vi.fn(async () => Buffer.from('%PDF'));
    const service = createExportService({ showSaveDialog, writeFile, generatePdf, filters });

    expect(
      await service.save({ format: 'html', html: '<html></html>', suggestedName: 'a.html' }),
    ).toEqual({ canceled: false, path: 'C:\\out\\a.html' });
    expect(writeFile).toHaveBeenLastCalledWith('C:\\out\\a.html', Buffer.from('<html></html>'));

    expect(
      await service.save({ format: 'html', html: '<html></html>', suggestedName: 'a.html' }),
    ).toEqual({ canceled: true });
    expect(writeFile).toHaveBeenCalledTimes(1);

    expect(
      await service.save({ format: 'pdf', html: '<html></html>', suggestedName: 'a.pdf' }),
    ).toEqual({ canceled: false, path: 'C:\\out\\a.pdf' });
    expect(generatePdf).toHaveBeenCalledWith('<html></html>');
    expect(writeFile).toHaveBeenLastCalledWith('C:\\out\\a.pdf', Buffer.from('%PDF'));
    expect(showSaveDialog).toHaveBeenLastCalledWith({
      defaultPath: 'a.pdf',
      filters: [filters.pdf],
    });
  });
});
