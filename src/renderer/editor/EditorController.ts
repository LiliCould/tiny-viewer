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
import { sourceEditorBaseExtensions } from './editorTheme';
import {
  livePreviewExtension,
  refreshLivePreviewEffect,
  type LivePreviewOptions,
} from './livePreview';
import { tablePreviewExtension, type TableRange } from './livePreview/tablePreview';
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
  /** 活动文档光标所在 1 基行号变化。 */
  onCursorLineChange?(docId: string, line: number): void;
  /** 即时渲染态点击表格时激活编辑会话。 */
  onTableActivate?(docId: string, range: TableRange): void;
}

export interface ReplaceTextOptions {
  /** 为 true 时本次程序化替换不触发 dirty 回调。 */
  suppressDirty?: boolean;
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
  private readonly onCursorLineChange: ((docId: string, line: number) => void) | undefined;
  private readonly onTableActivate: ((docId: string, range: TableRange) => void) | undefined;

  constructor(options: EditorControllerOptions = {}) {
    this.onDirty = options.onDirty;
    this.onDocChanged = options.onDocChanged;
    this.onOpenLink = options.onOpenLink;
    this.resolveImage = options.resolveImage;
    this.imageFallbackText = options.imageFallbackText;
    this.onCursorLineChange = options.onCursorLineChange;
    this.onTableActivate = options.onTableActivate;
  }

  private livePreviewOptions(docId: string): LivePreviewOptions {
    return {
      onOpenLink: (href) => {
        this.onOpenLink?.(docId, href);
      },
      resolveImage: (src) => this.resolveImage?.(docId, src) ?? { kind: 'blocked' },
      imageFallbackText: () => this.imageFallbackText?.() ?? '',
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

  /** 请求重建活动文档的即时渲染装饰（例如另存为改变文档路径后刷新图片 URL）。 */
  refreshLivePreview(docId: string): void {
    if (this.activeId !== docId || this.view === null) {
      return;
    }
    this.view.dispatch({ effects: refreshLivePreviewEffect.of(null) });
    this.states.set(docId, this.view.state);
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
    this.states.delete(docId);
    this.modes.delete(docId);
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
