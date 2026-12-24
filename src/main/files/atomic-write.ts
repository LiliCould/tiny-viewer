import { randomUUID } from 'node:crypto';
import { open, rename, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../../shared/errors';

export interface AtomicWriteDeps {
  rename?: (oldPath: string, newPath: string) => Promise<void>;
}

/**
 * 原子写入：同目录独占临时文件 -> 写入 -> sync -> close -> rename。
 * 任意步骤失败都会清理临时文件并抛出 SAVE_FAILED。
 */
export async function atomicWriteFile(
  filePath: string,
  bytes: Uint8Array,
  deps: AtomicWriteDeps = {},
): Promise<void> {
  const directory = path.dirname(filePath);
  const tempPath = path.join(directory, `.${path.basename(filePath)}.${randomUUID()}.tmp`);
  const renameImpl = deps.rename ?? rename;
  let handle: FileHandle | undefined;

  try {
    handle = await open(tempPath, 'wx');
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = undefined;
    await renameImpl(tempPath, filePath);
  } catch (error) {
    if (handle !== undefined) {
      try {
        await handle.close();
      } catch {
        // 关闭失败时继续尝试清理临时文件
      }
    }
    try {
      await unlink(tempPath);
    } catch {
      // 临时文件可能尚未创建或已不存在
    }
    throw new AppError('SAVE_FAILED', { path: filePath }, error);
  }
}
