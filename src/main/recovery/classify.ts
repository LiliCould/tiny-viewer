import type { RecoveryDraft, RecoveryState } from '../../shared/schemas/recovery';
import type { VersionCheck } from '../../shared/schemas/ipc';

export type { RecoveryState } from '../../shared/schemas/recovery';

/**
 * 判定恢复草稿相对当前磁盘的状态。
 * 恢复后的草稿一律按未保存/脏状态处理，调用方不得因 `normal-dirty` 标记为干净。
 */
export function classifyRecovery(
  draft: Pick<RecoveryDraft, 'filePath' | 'baselineVersion'>,
  disk: VersionCheck,
): RecoveryState {
  if (draft.filePath === null) {
    return 'unsaved';
  }
  if (!disk.exists) {
    return 'missing';
  }
  if (draft.baselineVersion !== null && disk.version === draft.baselineVersion) {
    return 'normal-dirty';
  }
  return 'conflict';
}
