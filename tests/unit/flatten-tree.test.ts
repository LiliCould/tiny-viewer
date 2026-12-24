import { describe, expect, it } from 'vitest';
import { flattenTree } from '../../src/renderer/features/workspace/flattenTree';
import type { FileTreeNode } from '../../src/shared/types';

const TREE: FileTreeNode[] = [
  {
    type: 'directory',
    name: 'docs',
    path: 'C:\\Notes\\docs',
    children: [
      {
        type: 'directory',
        name: 'nested',
        path: 'C:\\Notes\\docs\\nested',
        children: [{ type: 'file', name: 'deep.md', path: 'C:\\Notes\\docs\\nested\\deep.md' }],
      },
      { type: 'file', name: 'guide.md', path: 'C:\\Notes\\docs\\guide.md' },
    ],
  },
  { type: 'file', name: 'readme.md', path: 'C:\\Notes\\readme.md' },
];

describe('flattenTree', () => {
  it('outputs only directory rows and top-level files while every directory is collapsed', () => {
    const rows = flattenTree(TREE, new Set());

    expect(rows.map((row) => row.node.name)).toEqual(['docs', 'readme.md']);
    expect(rows[0]).toMatchObject({
      node: { path: 'C:\\Notes\\docs' },
      depth: 0,
      expanded: false,
      hasChildren: true,
    });
    expect(rows[1]).toMatchObject({
      node: { path: 'C:\\Notes\\readme.md' },
      depth: 0,
      expanded: false,
      hasChildren: false,
    });
  });

  it('outputs descendants only for expanded directories and increments depth at each level', () => {
    const expanded = new Set(['C:\\Notes\\docs', 'C:\\Notes\\docs\\nested']);
    const rows = flattenTree(TREE, expanded);

    expect(
      rows.map((row) => ({ name: row.node.name, depth: row.depth, expanded: row.expanded })),
    ).toEqual([
      { name: 'docs', depth: 0, expanded: true },
      { name: 'nested', depth: 1, expanded: true },
      { name: 'deep.md', depth: 2, expanded: false },
      { name: 'guide.md', depth: 1, expanded: false },
      { name: 'readme.md', depth: 0, expanded: false },
    ]);
  });

  it('hides descendants of a collapsed nested directory even when an ancestor is expanded', () => {
    const rows = flattenTree(TREE, new Set(['C:\\Notes\\docs']));

    expect(rows.map((row) => row.node.name)).toEqual(['docs', 'nested', 'guide.md', 'readme.md']);
    expect(rows.find((row) => row.node.name === 'nested')).toMatchObject({
      depth: 1,
      expanded: false,
      hasChildren: true,
    });
  });

  it('handles empty directories safely and never marks them expanded', () => {
    const tree: FileTreeNode[] = [
      {
        type: 'directory',
        name: 'empty',
        path: 'C:\\Notes\\empty',
        children: [],
      },
    ];

    const rows = flattenTree(tree, new Set(['C:\\Notes\\empty']));

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      node: { name: 'empty', type: 'directory' },
      depth: 0,
      expanded: false,
      hasChildren: false,
    });
  });

  it('always outputs file nodes even when their path is present in the expanded set', () => {
    const rows = flattenTree(TREE, new Set(['C:\\Notes\\readme.md']));

    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      node: { name: 'readme.md', type: 'file' },
      depth: 0,
      expanded: false,
      hasChildren: false,
    });
  });

  it('returns an empty array for an empty workspace tree', () => {
    expect(flattenTree([], new Set())).toEqual([]);
  });

  it('increments depth for arbitrarily nested directories', () => {
    const deepTree: FileTreeNode[] = [
      {
        type: 'directory',
        name: 'l1',
        path: 'C:\\r\\l1',
        children: [
          {
            type: 'directory',
            name: 'l2',
            path: 'C:\\r\\l1\\l2',
            children: [
              {
                type: 'directory',
                name: 'l3',
                path: 'C:\\r\\l1\\l2\\l3',
                children: [{ type: 'file', name: 'leaf.md', path: 'C:\\r\\l1\\l2\\l3\\leaf.md' }],
              },
            ],
          },
        ],
      },
    ];
    const expanded = new Set(['C:\\r\\l1', 'C:\\r\\l1\\l2', 'C:\\r\\l1\\l2\\l3']);

    const rows = flattenTree(deepTree, expanded);

    expect(rows.map((row) => [row.node.name, row.depth])).toEqual([
      ['l1', 0],
      ['l2', 1],
      ['l3', 2],
      ['leaf.md', 3],
    ]);
  });
});
