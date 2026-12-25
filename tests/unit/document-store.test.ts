import { describe, expect, it } from 'vitest';
import {
  createDocumentStore,
  type DocumentMeta,
  type DocumentState,
} from '../../src/renderer/stores/documentStore';

function createMeta(id: string, overrides: Partial<DocumentMeta> = {}): DocumentMeta {
  return {
    id,
    kind: 'file',
    filePath: `C:\\docs\\${id}.md`,
    title: `${id}.md`,
    dirty: false,
    baselineVersion: 'v1',
    encoding: 'utf8',
    eol: 'lf',
    mode: 'edit',
    conflict: null,
    missing: false,
    ...overrides,
  };
}

function expectActiveInvariant(state: DocumentState): void {
  if (state.activeId !== null) {
    expect(state.tabOrder).toContain(state.activeId);
    expect(state.docs[state.activeId]).toBeDefined();
  }
}

describe('documentStore', () => {
  it('starts empty and add/activate maintain the active id invariant', () => {
    const store = createDocumentStore();
    expect(store.getState()).toMatchObject({
      docs: {},
      tabOrder: [],
      activeId: null,
    });
    expect(store.getState().getActive()).toBeNull();

    store.getState().addDocument(createMeta('a'));
    expect(store.getState().tabOrder).toEqual(['a']);
    expect(store.getState().activeId).toBe('a');
    expectActiveInvariant(store.getState());

    store.getState().addDocument(createMeta('b'));
    expect(store.getState().tabOrder).toEqual(['a', 'b']);
    expect(store.getState().activeId).toBe('b');
    expectActiveInvariant(store.getState());

    store.getState().activate('a');
    expect(store.getState().activeId).toBe('a');
    store.getState().activate('missing');
    expect(store.getState().activeId).toBe('a');
    expectActiveInvariant(store.getState());
  });

  it('updates metadata in place and returns a detached copy for the active document', () => {
    const store = createDocumentStore();
    store.getState().addDocument(
      createMeta('a', {
        conflict: { currentVersion: 'v2', keepMine: false },
      }),
    );

    store.getState().updateDocument('a', { dirty: true, title: '更新.md' });
    store.getState().updateDocument('missing', { dirty: true });

    const active = store.getState().getActive();
    expect(active).toMatchObject({ id: 'a', dirty: true, title: '更新.md' });
    expect(store.getState().tabOrder).toEqual(['a']);

    if (!active) {
      throw new Error('active document should exist');
    }
    active.title = '外部修改';
    active.dirty = false;
    active.conflict = null;
    expect(store.getState().docs.a?.title).toBe('更新.md');
    expect(store.getState().docs.a?.dirty).toBe(true);
    expect(store.getState().docs.a?.conflict).toEqual({
      currentVersion: 'v2',
      keepMine: false,
    });
    expectActiveInvariant(store.getState());
  });

  it('removes documents and auto-activates an adjacent tab when the active tab closes', () => {
    const store = createDocumentStore();
    store.getState().addDocument(createMeta('a'));
    store.getState().addDocument(createMeta('b'));
    store.getState().addDocument(createMeta('c'));
    store.getState().activate('b');

    store.getState().removeDocument('a');
    expect(store.getState().activeId).toBe('b');
    expect(store.getState().tabOrder).toEqual(['b', 'c']);
    expect(store.getState().docs.a).toBeUndefined();

    store.getState().removeDocument('b');
    expect(store.getState().tabOrder).toEqual(['c']);
    expect(store.getState().activeId).toBe('c');
    expectActiveInvariant(store.getState());

    store.getState().addDocument(createMeta('d'));
    store.getState().activate('d');
    store.getState().removeDocument('d');
    expect(store.getState().activeId).toBe('c');
    expectActiveInvariant(store.getState());

    store.getState().removeDocument('c');
    expect(store.getState().activeId).toBeNull();
    expect(store.getState().tabOrder).toEqual([]);
    expect(store.getState().docs).toEqual({});
    expectActiveInvariant(store.getState());

    store.getState().removeDocument('missing');
    expect(store.getState().activeId).toBeNull();
  });

  it('clears all documents, order and active state on reset', () => {
    const store = createDocumentStore();
    store.getState().addDocument(createMeta('a'));
    store.getState().addDocument(createMeta('b'));

    store.getState().reset();

    expect(store.getState().docs).toEqual({});
    expect(store.getState().tabOrder).toEqual([]);
    expect(store.getState().activeId).toBeNull();
    expect(store.getState().getActive()).toBeNull();
  });
});
