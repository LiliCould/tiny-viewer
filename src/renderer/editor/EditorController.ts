import { Annotation, EditorState, type TransactionSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { sourceEditorBaseExtensions } from './editorTheme';

/** 程序化替换时的内部标记：本次事务不触发 dirty 通知。 */
const suppressDirtyAnnotation = Annotation.define<boolean>();

export interface EditorControllerOptions {
  /** 用户编辑导致文档内容变化时通知文档元数据 store 标记 dirty。 */
  onDirty?(docId: string): void;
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
  private view: EditorView | null = null;
  private activeId: string | null = null;
  private readonly onDirty: ((docId: string) => void) | undefined;

  constructor(options: EditorControllerOptions = {}) {
    this.onDirty = options.onDirty;
  }

  private createState(text: string): EditorState {
    return EditorState.create({
      doc: text,
      extensions: [
        ...sourceEditorBaseExtensions,
        EditorView.updateListener.of((update) => {
          if (!update.docChanged || this.activeId === null) {
            return;
          }
          this.states.set(this.activeId, update.state);
          const suppressed = update.transactions.some((transaction) =>
            transaction.annotation(suppressDirtyAnnotation),
          );
          if (!suppressed) {
            this.onDirty?.(this.activeId);
          }
        }),
      ],
    });
  }

  createDocument(docId: string, text: string): void {
    const state = this.createState(text);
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
    const state = this.createState(text);
    this.states.set(docId, state);
    if (this.activeId === docId && this.view !== null) {
      this.view.setState(state);
    }
  }

  hasDocument(docId: string): boolean {
    return this.states.has(docId);
  }

  getText(docId: string): string {
    return this.requireState(docId).doc.toString();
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
    if (transaction.docChanged && !options.suppressDirty) {
      this.onDirty?.(docId);
    }
  }

  destroyDocument(docId: string): void {
    this.states.delete(docId);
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
