/**
 * Shared public domain types. Types are inferred from the zod schemas so the
 * runtime contracts and compile-time types cannot drift apart.
 */
export type { LanguageSetting, PageMode, Settings, SettingsPatch } from './schemas/config';

export type {
  DirNode,
  Eol,
  FileChangeEvent,
  FileNode,
  FileTreeNode,
  OpenChoice,
  OpenTarget,
  Project,
  ProjectWithExists,
  RecoveryDraft,
  RecoveryListItem,
  RecoveryState,
  TextEncoding,
  WindowContext,
  WindowKind,
} from './schemas/documents';

export type { ErrorCode, ErrorMessageKey, ErrorParams, ErrorPayload } from './errors';
export type { CommandId } from './constants/commands';
