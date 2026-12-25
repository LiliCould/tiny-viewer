import { COMMANDS, type CommandId } from './commands';

/** 三态编辑器模式：阅读 / 即时渲染编辑 / 源码。 */
export const EDITOR_MODES = ['read', 'edit', 'source'] as const;
export type EditorMode = (typeof EDITOR_MODES)[number];

export const DEFAULT_EDITOR_MODE: EditorMode = 'edit';

export const MODE_COMMANDS = {
  read: COMMANDS.viewModeRead,
  edit: COMMANDS.viewModeEdit,
  source: COMMANDS.viewModeSource,
} as const satisfies Record<EditorMode, CommandId>;
