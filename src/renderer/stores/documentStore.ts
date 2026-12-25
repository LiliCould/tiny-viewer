import { create } from 'zustand';
import type { EditorMode } from '../../shared/constants/editor';
import type { Eol, TextEncoding } from '../../shared/types';

/** 文档冲突元数据；正文与撤销栈仍由 EditorController 持有。 */
export interface DocumentConflict {
  currentVersion: string;
  keepMine?: boolean;
}

export interface DocumentMeta {
  id: string;
  kind: 'file' | 'untitled';
  filePath: string | null;
  title: string;
  dirty: boolean;
  baselineVersion: string | null;
  encoding: TextEncoding;
  eol: Eol;
  mode: EditorMode;
  conflict: DocumentConflict | null;
  missing: boolean;
}

export interface DocumentState {
  docs: Record<string, DocumentMeta>;
  tabOrder: string[];
  activeId: string | null;
}

export interface DocumentStoreActions {
  addDocument(meta: DocumentMeta): void;
  removeDocument(id: string): void;
  activate(id: string): void;
  updateDocument(id: string, patch: Partial<DocumentMeta>): void;
  reset(): void;
  getActive(): DocumentMeta | null;
}

export type DocumentStoreState = DocumentState & DocumentStoreActions;
export type DocumentStore = ReturnType<typeof createDocumentStore>;

function cloneConflict(conflict: DocumentConflict | null): DocumentConflict | null {
  return conflict === null ? null : { ...conflict };
}

function cloneMeta(meta: DocumentMeta): DocumentMeta {
  return { ...meta, conflict: cloneConflict(meta.conflict) };
}

/**
 * 窗口内文档元数据 store。
 * 不变量：activeId 必须是 tabOrder 成员或 null；新增文档自动成为活动标签，
 * 移除活动标签时优先激活其右侧相邻标签，否则回退到左侧标签。
 */
export function createDocumentStore() {
  return create<DocumentStoreState>()((set, get) => ({
    docs: {},
    tabOrder: [],
    activeId: null,

    addDocument(meta: DocumentMeta): void {
      set((state) => {
        const exists = state.docs[meta.id] !== undefined;
        return {
          docs: { ...state.docs, [meta.id]: cloneMeta(meta) },
          tabOrder: exists ? state.tabOrder : [...state.tabOrder, meta.id],
          activeId: meta.id,
        };
      });
    },

    removeDocument(id: string): void {
      set((state) => {
        if (state.docs[id] === undefined) {
          return state;
        }
        const removedIndex = state.tabOrder.indexOf(id);
        const nextOrder = state.tabOrder.filter((tabId) => tabId !== id);
        const nextDocs = { ...state.docs };
        delete nextDocs[id];

        let nextActive = state.activeId;
        if (state.activeId === id) {
          if (nextOrder.length === 0) {
            nextActive = null;
          } else {
            const neighborIndex = removedIndex < 0 ? 0 : removedIndex;
            nextActive =
              nextOrder[Math.min(neighborIndex, nextOrder.length - 1)] ??
              nextOrder[nextOrder.length - 1] ??
              null;
          }
        }
        return { docs: nextDocs, tabOrder: nextOrder, activeId: nextActive };
      });
    },

    activate(id: string): void {
      set((state) => (state.docs[id] === undefined ? state : { activeId: id }));
    },

    updateDocument(id: string, patch: Partial<DocumentMeta>): void {
      set((state) => {
        const current = state.docs[id];
        if (current === undefined) {
          return state;
        }
        const nextConflict =
          patch.conflict === undefined
            ? cloneConflict(current.conflict)
            : cloneConflict(patch.conflict);
        const nextMeta: DocumentMeta = {
          ...current,
          ...patch,
          id: current.id,
          conflict: nextConflict,
        };
        return { docs: { ...state.docs, [id]: nextMeta } };
      });
    },

    reset(): void {
      set({ docs: {}, tabOrder: [], activeId: null });
    },

    getActive(): DocumentMeta | null {
      const state = get();
      if (state.activeId === null) {
        return null;
      }
      const active = state.docs[state.activeId];
      return active === undefined ? null : cloneMeta(active);
    },
  }));
}

export type DocumentStoreApi = DocumentStore;
