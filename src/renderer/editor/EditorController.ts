import {
  Annotation,
  Compartment,
  EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { DEFAULT_EDITOR_MODE, type EditorMode } from '../../shared/constants/editor';
import type { ImageResolution } from '../markdown/images';
import type { MarkdownPluginOptions } from '../markdown/markdownIt';
import { sourceLineToCmLine } from '../markdown/scrollMapping';
import type { SearchMatch } from '../features/search/documentSearch';
import { searchHighlightExtension, setSearchHighlightsEffect } from './searchHighlight';
import { sourceEditorBaseExtensions } from './editorTheme';
import {
  livePreviewExtension,
  refreshLivePreviewEffect,
  type LivePreviewOptions,
} from './livePreview';
import {
  setActiveTableEffect,
  tablePreviewExtension,
  type TableRange,
} from './livePreview/tablePreview';
import { parseTableBlock, serializeTableBlock, type TableModel } from './table/tableModel';
import { editModeExtensions, sourceModeExtensions } from './markdownLanguage';

/** 程序化替换时的内部标记：本次事务不触发 dirty 通知。 */
const suppressDirtyAnnotation = Annotation.define<boolean>();

export interface EditorControllerOptions {
  /** 用户编辑导致文档内容变化时通知文档元数据 store 标记 dirty。 */
  onDirty?(docId: string): void;
  /** 任意内容变化（编辑、替换、外部重载）时通知阅读/大纲等派生视图刷新。 */
  onDocChanged?(docId: string): void;
  /** Ctrl+Click 即时渲染链接时触发。 */
  onOpenLink?(docId: string, href: string): void;
  /** 将图片 Markdown 源解析为安全资源 URL 或占位结果。 */
  resolveImage?(docId: string, src: string): ImageResolution;
  /** 图片占位文案（由渲染层 i18n 提供）。 */
  imageFallbackText?(): string;
  /** 即时渲染任务复选框无障碍文案（由渲染层 i18n 提供）。 */
  taskToggleLabel?(): string;
  /** 即时渲染启用的 Markdown 扩展插件。 */
  plugins?: MarkdownPluginOptions;
  /** 活动文档光标所在 1 基行号变化。 */
  onCursorLineChange?(docId: string, line: number): void;
  /** 即时渲染态点击表格时激活编辑会话。 */
  onTableActivate?(docId: string, range: TableRange): void;
  /** 表格会话打开/更新/关闭时通知。 */
  onTableSessionChange?(session: TableSession | null): void;
}

export interface ReplaceTextOptions {
  /** 为 true 时本次程序化替换不触发 dirty 回调。 */
  suppressDirty?: boolean;
}

export interface TableSession {
  docId: string;
  range: TableRange;
  model: TableModel;
}

/**
 * 按标签持有 CM6 EditorState 的窗口级控制器。
 * 同一窗口复用单个 EditorView，切换标签时通过 view.setState 恢复各自的撤销栈与选区；
 * 文档正文不进入 Zustand，只保存在这里与 EditorState 中。
 */
export class EditorController {
  private readonly states = new Map<string, EditorState>();
  private readonly modes = new Map<string, EditorMode>();
  private readonly changeListeners = new Set<(docId: string) => void>();
  private readonly modeCompartment = new Compartment();
  private view: EditorView | null = null;
  private activeId: string | null = null;
  private readonly onDirty: ((docId: string) => void) | undefined;
  private readonly onDocChanged: ((docId: string) => void) | undefined;
  private readonly onOpenLink: ((docId: string, href: string) => void) | undefined;
  private readonly resolveImage: ((docId: string, src: string) => ImageResolution) | undefined;
  private readonly imageFallbackText: (() => string) | undefined;
  private readonly taskToggleLabel: (() => string) | undefined;
  private plugins: MarkdownPluginOptions;
  private readonly onCursorLineChange: ((docId: string, line: number) => void) | undefined;
  private readonly onTableActivate: ((docId: string, range: TableRange) => void) | undefined;
  private readonly onTableSessionChange: ((session: TableSession | null) => void) | undefined;
  private tableSession: TableSession | null = null;
  private readonly tableSessionListeners = new Set<(session: TableSession | null) => void>();
  private readonly tableFlushHandlers = new Map<string, Set<() => void>>();
  private readonly scrollAnchors = new Map<string, number>();
  private readonly pendingScrollRestore = new Set<string>();

  constructor(options: EditorControllerOptions = {}) {
    this.onDirty = options.onDirty;
    this.onDocChanged = options.onDocChanged;
    this.onOpenLink = options.onOpenLink;
    this.resolveImage = options.resolveImage;
    this.imageFallbackText = options.imageFallbackText;
    this.taskToggleLabel = options.taskToggleLabel;
    this.plugins = { ...options.plugins };
    this.onCursorLineChange = options.onCursorLineChange;
    this.onTableActivate = options.onTableActivate;
    this.onTableSessionChange = options.onTableSessionChange;
  }

  private livePreviewOptions(docId: string): LivePreviewOptions {
    return {
      onOpenLink: (href) => {
        this.onOpenLink?.(docId, href);
      },
      resolveImage: (src) => this.resolveImage?.(docId, src) ?? { kind: 'blocked' },
      imageFallbackText: () => this.imageFallbackText?.() ?? '',
      taskToggleLabel: () => this.taskToggleLabel?.() ?? '',
      plugins: this.plugins,
    };
  }

  private modeExtensions(docId: string, mode: EditorMode): Extension {
    if (mode === 'source') {
      return sourceModeExtensions();
    }
    return [
      ...editModeExtensions(),
      livePreviewExtension(this.livePreviewOptions(docId)),
      tablePreviewExtension({
        onActivateTable: (range) => {
          this.openTableEditor(range);
          if (this.activeId !== null) {
            this.onTableActivate?.(this.activeId, range);
          }
        },
      }),
    ];
  }

  private createState(docId: string, text: string, mode: EditorMode): EditorState {
    return EditorState.create({
      doc: text,
      extensions: [
        ...sourceEditorBaseExtensions,
        searchHighlightExtension,
        this.modeCompartment.of(this.modeExtensions(docId, mode)),
        EditorView.updateListener.of((update) => {
          const activeId = this.activeId;
          if (activeId === null) {
            return;
          }
          if (update.docChanged) {
            this.states.set(activeId, update.state);
            this.notifyDocumentChanged(activeId);
            const suppressed = update.transactions.some((transaction) =>
              transaction.annotation(suppressDirtyAnnotation),
            );
            if (!suppressed) {
              this.onDirty?.(activeId);
            }
          }
          if (update.docChanged || update.selectionSet) {
            const line = update.state.doc.lineAt(update.state.selection.main.head).number;
            this.onCursorLineChange?.(activeId, line);
          }
        }),
      ],
    });
  }

  private notifyDocumentChanged(docId: string): void {
    this.onDocChanged?.(docId);
    for (const listener of [...this.changeListeners]) {
      listener(docId);
    }
  }

  createDocument(docId: string, text: string, mode: EditorMode = DEFAULT_EDITOR_MODE): void {
    this.modes.set(docId, mode);
    this.scrollAnchors.delete(docId);
    this.pendingScrollRestore.delete(docId);
    const state = this.createState(docId, text, mode);
    this.states.set(docId, state);
    if (this.activeId === docId && this.view) {
      this.view.setState(state);
    }
  }

  /**
   * 用全新 EditorState 替换已有文档正文（不触发 dirty 回调）。
   * 用于干净文档外部重载或冲突「加载磁盘版本」：重置撤销历史与选区。
   */
  resetText(docId: string, text: string): void {
    this.requireState(docId);
    this.flushDocument(docId);
    if (this.tableSession?.docId === docId) {
      this.closeTableEditor();
    }
    const mode = this.getMode(docId);
    const state = this.createState(docId, text, mode);
    this.states.set(docId, state);
    if (this.activeId === docId && this.view !== null) {
      this.view.setState(state);
    }
    this.notifyDocumentChanged(docId);
  }

  hasDocument(docId: string): boolean {
    return this.states.has(docId);
  }

  getText(docId: string): string {
    return this.requireState(docId).doc.toString();
  }

  getMode(docId: string): EditorMode {
    this.requireState(docId);
    return this.modes.get(docId) ?? DEFAULT_EDITOR_MODE;
  }

  setMode(docId: string, mode: EditorMode): void {
    const storedState = this.requireState(docId);
    if ((this.modes.get(docId) ?? DEFAULT_EDITOR_MODE) === mode) {
      return;
    }
    this.flushDocument(docId);
    if (this.tableSession?.docId === docId) {
      this.closeTableEditor();
    }
    const previousMode = this.modes.get(docId) ?? DEFAULT_EDITOR_MODE;
    if (mode === 'read') {
      this.pendingScrollRestore.delete(docId);
    } else if (previousMode !== mode) {
      this.pendingScrollRestore.add(docId);
    }
    this.modes.set(docId, mode);
    if (this.activeId === docId && this.view !== null) {
      const transaction = this.view.state.update({
        effects: this.modeCompartment.reconfigure(this.modeExtensions(docId, mode)),
      });
      this.view.dispatch(transaction);
      this.states.set(docId, this.view.state);
      return;
    }
    const transaction = storedState.update({
      effects: this.modeCompartment.reconfigure(this.modeExtensions(docId, mode)),
    });
    this.states.set(docId, transaction.state);
  }

  /** 更新即时渲染使用的 Markdown 插件开关，并刷新所有编辑态文档的装饰。 */
  setPlugins(plugins: MarkdownPluginOptions): void {
    const same =
      (plugins.taskList ?? true) === (this.plugins.taskList ?? true) &&
      (plugins.footnote ?? true) === (this.plugins.footnote ?? true) &&
      (plugins.math ?? true) === (this.plugins.math ?? true) &&
      (plugins.inlineHtml ?? false) === (this.plugins.inlineHtml ?? false) &&
      (plugins.mermaid ?? false) === (this.plugins.mermaid ?? false);
    if (same) {
      return;
    }
    this.plugins = { ...plugins };
    for (const [docId, storedState] of [...this.states.entries()]) {
      if (this.getMode(docId) !== 'edit') {
        continue;
      }
      const reconfigure = this.modeCompartment.reconfigure(this.modeExtensions(docId, 'edit'));
      if (this.activeId === docId && this.view !== null) {
        this.view.dispatch({ effects: reconfigure });
        this.states.set(docId, this.view.state);
      } else {
        this.states.set(docId, storedState.update({ effects: reconfigure }).state);
      }
    }
  }

  /** 更新当前文档的查找高亮范围与活动匹配项。 */
  setSearchHighlights(matches: readonly SearchMatch[], activeIndex: number): void {
    const payload = { matches: [...matches], activeIndex };
    if (this.activeId === null) {
      return;
    }
    const effect = setSearchHighlightsEffect.of(payload);
    if (this.activeId !== null && this.view !== null) {
      this.view.dispatch({ effects: effect });
      this.states.set(this.activeId, this.view.state);
      return;
    }
    const stored = this.states.get(this.activeId);
    if (stored !== undefined) {
      this.states.set(this.activeId, stored.update({ effects: effect }).state);
    }
  }

  /** 将编辑/源码态的当前匹配范围设为选区并滚动到视口中间。 */
  selectRange(docId: string, from: number, to: number): void {
    this.requireState(docId);
    if (this.activeId !== docId) {
      this.activate(docId);
    }
    if (this.view === null) {
      return;
    }
    const length = this.view.state.doc.length;
    const anchor = Math.max(0, Math.min(from, length));
    const head = Math.max(0, Math.min(to, length));
    this.view.dispatch({
      selection: { anchor, head },
      effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
    });
    this.states.set(docId, this.view.state);
  }

  /** 请求重建活动文档的即时渲染装饰（例如另存为改变文档路径后刷新图片 URL）。 */
  refreshLivePreview(docId: string): void {
    if (this.activeId !== docId || this.view === null) {
      return;
    }
    this.view.dispatch({ effects: refreshLivePreviewEffect.of(null) });
    this.states.set(docId, this.view.state);
  }

  openTableEditor(range: TableRange): void {
    if (this.activeId === null || this.view === null) {
      return;
    }
    const docId = this.activeId;
    if (
      this.tableSession !== null &&
      (this.tableSession.docId !== docId ||
        this.tableSession.range.from !== range.from ||
        this.tableSession.range.to !== range.to)
    ) {
      this.flushDocument(this.tableSession.docId);
      this.closeTableEditor();
    }
    const model = parseTableBlock(this.view.state.doc.sliceString(range.from, range.to));
    if (model === null) {
      return;
    }
    const session: TableSession = {
      docId,
      range: { from: range.from, to: range.to },
      model,
    };
    this.tableSession = session;
    this.view.dispatch({ effects: setActiveTableEffect.of({ ...range }) });
    this.states.set(docId, this.view.state);
    this.notifyTableSession(session);
  }

  getTableSession(): TableSession | null {
    return this.tableSession;
  }

  subscribeTableSession(listener: (session: TableSession | null) => void): () => void {
    this.tableSessionListeners.add(listener);
    return () => {
      this.tableSessionListeners.delete(listener);
    };
  }

  updateTableSessionModel(model: TableModel): void {
    const session = this.tableSession;
    if (session === null || this.view === null || this.activeId !== session.docId) {
      return;
    }
    const text = serializeTableBlock(model);
    const current = this.view.state.doc.sliceString(session.range.from, session.range.to);
    if (current === text) {
      this.notifyTableSession({ ...session, model });
      return;
    }
    const nextRange = { from: session.range.from, to: session.range.from + text.length };
    this.view.dispatch({
      changes: { from: session.range.from, to: session.range.to, insert: text },
      userEvent: 'input.table',
      effects: setActiveTableEffect.of(nextRange),
    });
    this.states.set(session.docId, this.view.state);
    this.notifyTableSession({ docId: session.docId, range: nextRange, model });
  }

  closeTableEditor(): void {
    const session = this.tableSession;
    if (session === null) {
      return;
    }
    this.tableSession = null;
    if (this.activeId === session.docId && this.view !== null) {
      this.view.dispatch({ effects: setActiveTableEffect.of(null) });
      this.states.set(session.docId, this.view.state);
    }
    this.notifyTableSession(null);
  }

  registerTableFlush(docId: string, handler: () => void): () => void {
    let handlers = this.tableFlushHandlers.get(docId);
    if (!handlers) {
      handlers = new Set();
      this.tableFlushHandlers.set(docId, handlers);
    }
    handlers.add(handler);
    return () => {
      const current = this.tableFlushHandlers.get(docId);
      if (!current) {
        return;
      }
      current.delete(handler);
      if (current.size === 0) {
        this.tableFlushHandlers.delete(docId);
      }
    };
  }

  flushDocument(docId: string): void {
    const handlers = this.tableFlushHandlers.get(docId);
    if (!handlers) {
      return;
    }
    for (const handler of [...handlers]) {
      handler();
    }
  }

  flushAll(): void {
    for (const docId of [...this.tableFlushHandlers.keys()]) {
      this.flushDocument(docId);
    }
  }

  formatActiveTableAndFocusSource(): boolean {
    const session = this.tableSession;
    if (session === null || this.view === null || this.activeId !== session.docId) {
      return false;
    }
    this.flushDocument(session.docId);
    const text = serializeTableBlock(session.model);
    const current = this.view.state.doc.sliceString(session.range.from, session.range.to);
    if (current !== text) {
      this.view.dispatch({
        changes: { from: session.range.from, to: session.range.to, insert: text },
        userEvent: 'input.table',
      });
      this.states.set(session.docId, this.view.state);
    }
    const start = session.range.from;
    this.closeTableEditor();
    const line = this.view.state.doc.lineAt(Math.min(start, this.view.state.doc.length));
    this.view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'start' }),
    });
    this.states.set(session.docId, this.view.state);
    this.view.focus();
    return true;
  }

  captureTopSourceLine(docId: string): number | null {
    if (this.activeId !== docId || this.view === null) {
      return null;
    }
    const state = this.view.state;
    const block = this.view.lineBlockAtHeight(this.view.scrollDOM.scrollTop);
    return state.doc.lineAt(block.from).number - 1;
  }

  setScrollAnchor(docId: string, sourceLine: number): void {
    this.scrollAnchors.set(docId, Math.max(0, Math.floor(sourceLine)));
  }

  getScrollAnchor(docId: string): number | null {
    return this.scrollAnchors.get(docId) ?? null;
  }

  restoreScrollAnchor(docId: string): void {
    if (!this.pendingScrollRestore.delete(docId)) {
      return;
    }
    if (this.activeId !== docId || this.view === null) {
      return;
    }
    const anchor = this.scrollAnchors.get(docId);
    if (anchor === undefined) {
      return;
    }
    const state = this.view.state;
    const lineNumber = sourceLineToCmLine(anchor, state.doc.lines);
    const pos = state.doc.line(Math.min(lineNumber, state.doc.lines)).from;
    this.view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'start' }) });
    this.states.set(docId, this.view.state);
  }

  gotoLine(docId: string, line: number): void {
    this.requireState(docId);
    if (this.activeId !== docId) {
      this.activate(docId);
    }
    if (this.view === null) {
      return;
    }
    const state = this.view.state;
    const target = Math.min(Math.max(1, Math.floor(line)), state.doc.lines);
    const pos = state.doc.line(target).from;
    this.view.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: 'center' }),
    });
    this.states.set(docId, this.view.state);
    this.view.focus();
  }

  private notifyTableSession(session: TableSession | null): void {
    this.tableSession = session;
    this.onTableSessionChange?.(session);
    for (const listener of [...this.tableSessionListeners]) {
      listener(session);
    }
  }

  subscribeDocumentChanges(listener: (docId: string) => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  replaceText(docId: string, text: string, options: ReplaceTextOptions = {}): void {
    const storedState = this.requireState(docId);
    const state = this.activeId === docId && this.view !== null ? this.view.state : storedState;
    const spec: TransactionSpec = {
      changes: { from: 0, to: state.doc.length, insert: text },
    };
    if (options.suppressDirty) {
      spec.annotations = suppressDirtyAnnotation.of(true);
    }

    if (this.activeId === docId && this.view !== null) {
      this.view.dispatch(spec);
      return;
    }

    const transaction = state.update(spec);
    this.states.set(docId, transaction.state);
    if (transaction.docChanged) {
      this.notifyDocumentChanged(docId);
      if (!options.suppressDirty) {
        this.onDirty?.(docId);
      }
    }
  }

  destroyDocument(docId: string): void {
    this.flushDocument(docId);
    if (this.tableSession?.docId === docId) {
      this.closeTableEditor();
    }
    this.states.delete(docId);
    this.modes.delete(docId);
    this.scrollAnchors.delete(docId);
    this.pendingScrollRestore.delete(docId);
    if (this.activeId !== docId) {
      return;
    }
    this.activeId = null;
    if (this.view !== null) {
      // 活动文档被销毁后清空视图，避免继续显示已移除的文档内容。
      this.view.setState(EditorState.create({ extensions: sourceEditorBaseExtensions }));
    }
  }

  attach(view: EditorView): void {
    this.view = view;
    if (this.activeId === null) {
      return;
    }
    const state = this.states.get(this.activeId);
    if (state !== undefined) {
      view.setState(state);
    }
  }

  /** 解除视图注册；按需补充的清理接口，供 SourceEditor 卸载时调用。 */
  detach(view?: EditorView): void {
    if (view !== undefined && this.view !== view) {
      return;
    }
    if (this.activeId !== null && this.view !== null) {
      this.states.set(this.activeId, this.view.state);
    }
    this.view = null;
  }

  activate(docId: string): void {
    this.requireState(docId);
    // 重复激活当前标签时不重建视图状态，避免用旧 Map 快照覆盖最新选区。
    if (this.activeId === docId) {
      return;
    }
    if (this.activeId !== null) {
      this.flushDocument(this.activeId);
      if (this.tableSession?.docId === this.activeId) {
        this.closeTableEditor();
      }
    }
    if (this.view === null) {
      this.activeId = docId;
      return;
    }
    // 切换前把当前活动视图状态（含选区与撤销历史）存回 Map。
    if (this.activeId !== null) {
      this.states.set(this.activeId, this.view.state);
    }
    this.activeId = docId;
    this.view.setState(this.requireState(docId));
    const state = this.view.state;
    this.onCursorLineChange?.(docId, state.doc.lineAt(state.selection.main.head).number);
  }

  focus(): void {
    this.view?.focus();
  }

  private requireState(docId: string): EditorState {
    const state = this.states.get(docId);
    if (state === undefined) {
      throw new Error(`Document state not found: ${docId}`);
    }
    return state;
  }
}
