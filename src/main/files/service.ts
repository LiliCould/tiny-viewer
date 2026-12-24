import { open, stat } from 'node:fs/promises';
import { AppError } from '../../shared/errors';
import type {
  ReadFileResult,
  SaveBaseline,
  SaveOutcome,
  VersionCheck,
} from '../../shared/schemas/ipc';
import { atomicWriteFile } from './atomic-write';
import { decodeText, encodeText, type Eol, type TextEncoding } from './encoding';
import { hashContent } from './version';

export type { ReadFileResult, SaveBaseline, SaveOutcome, VersionCheck };

export interface SaveRequest {
  filePath: string;
  text: string;
  encoding: TextEncoding;
  eol: Eol;
  baseline: SaveBaseline;
  overwrite?: boolean;
  recreate?: boolean;
}

export interface FileService {
  read(filePath: string): Promise<ReadFileResult>;
  checkVersion(filePath: string): Promise<VersionCheck>;
  save(request: SaveRequest): Promise<SaveOutcome>;
}

function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  );
}

function isPathMissingError(error: unknown): boolean {
  if (isNotFoundError(error)) {
    return true;
  }
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOTDIR'
  );
}

async function readFileBytes(filePath: string): Promise<{ bytes: Buffer; mtimeMs: number }> {
  const handle = await open(filePath, 'r');
  try {
    const stats = await handle.stat();
    const bytes = await handle.readFile();
    return { bytes, mtimeMs: stats.mtimeMs };
  } finally {
    await handle.close();
  }
}

async function probeVersion(filePath: string): Promise<VersionCheck> {
  try {
    const { bytes, mtimeMs } = await readFileBytes(filePath);
    return { exists: true, version: hashContent(bytes), mtimeMs };
  } catch (error) {
    if (isPathMissingError(error)) {
      return { exists: false };
    }
    throw error;
  }
}

/** 创建文件读写服务：严格解码、版本校验与原子保存状态机。 */
export function createFileService(): FileService {
  return {
    async read(filePath) {
      let bytes: Buffer;
      let mtimeMs: number;
      try {
        const result = await readFileBytes(filePath);
        bytes = result.bytes;
        mtimeMs = result.mtimeMs;
      } catch (error) {
        if (isPathMissingError(error)) {
          throw new AppError('FILE_NOT_FOUND', { path: filePath }, error);
        }
        throw new AppError('READ_FAILED', { path: filePath }, error);
      }

      let decoded: ReturnType<typeof decodeText>;
      try {
        decoded = decodeText(bytes);
      } catch (error) {
        throw new AppError('UNSUPPORTED_ENCODING', { path: filePath }, error);
      }

      return {
        filePath,
        text: decoded.text,
        encoding: decoded.encoding,
        eol: decoded.eol,
        version: hashContent(bytes),
        mtimeMs,
      };
    },

    async checkVersion(filePath) {
      try {
        return await probeVersion(filePath);
      } catch (error) {
        throw new AppError('READ_FAILED', { path: filePath }, error);
      }
    },

    async save(request) {
      const { filePath, baseline } = request;
      let current: VersionCheck;
      try {
        current = await probeVersion(filePath);
      } catch (error) {
        throw new AppError('SAVE_FAILED', { path: filePath }, error);
      }

      if (baseline.exists && !current.exists) {
        if (request.recreate !== true) {
          return { status: 'missing' };
        }
      } else if (current.exists) {
        const matchesBaseline = baseline.exists && baseline.version === current.version;
        if (!matchesBaseline && request.overwrite !== true) {
          return {
            status: 'conflict',
            currentVersion: current.version,
            currentMtimeMs: current.mtimeMs,
          };
        }
      }

      const bytes = encodeText(request.text, {
        encoding: request.encoding,
        eol: request.eol,
      });
      await atomicWriteFile(filePath, bytes);

      let mtimeMs: number;
      try {
        const stats = await stat(filePath);
        mtimeMs = stats.mtimeMs;
      } catch (error) {
        throw new AppError('SAVE_FAILED', { path: filePath }, error);
      }

      return {
        status: 'saved',
        version: hashContent(bytes),
        mtimeMs,
      };
    },
  };
}
