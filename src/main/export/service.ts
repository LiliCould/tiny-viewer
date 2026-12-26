import type {
  ExportFormat,
  ExportSaveRequest,
  ExportSaveResponse,
} from '../../shared/schemas/export';

export interface ExportDialogFilter {
  name: string;
  extensions: string[];
}

export interface ExportSaveDialogOptions {
  defaultPath: string;
  filters: ExportDialogFilter[];
}

export interface ExportDialogResult {
  canceled: boolean;
  filePath?: string;
}

export interface ExportServiceDeps {
  showSaveDialog(options: ExportSaveDialogOptions): Promise<ExportDialogResult>;
  writeFile(filePath: string, bytes: Uint8Array): Promise<void>;
  generatePdf(html: string): Promise<Uint8Array>;
  filters: Record<ExportFormat, ExportDialogFilter>;
}

export interface ExportService {
  save(request: ExportSaveRequest): Promise<ExportSaveResponse>;
}

/** 保存导出文件：HTML 直接原子写入；PDF 先生成再原子写入。 */
export function createExportService(deps: ExportServiceDeps): ExportService {
  return {
    async save(request) {
      const result = await deps.showSaveDialog({
        defaultPath: request.suggestedName,
        filters: [deps.filters[request.format]],
      });
      if (result.canceled || result.filePath === undefined) {
        return { canceled: true };
      }
      if (request.format === 'html') {
        await deps.writeFile(result.filePath, Buffer.from(request.html, 'utf8'));
      } else {
        const pdf = await deps.generatePdf(request.html);
        await deps.writeFile(result.filePath, pdf);
      }
      return { canceled: false, path: result.filePath };
    },
  };
}
