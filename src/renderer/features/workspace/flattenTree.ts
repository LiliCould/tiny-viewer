import type { FileTreeNode } from '../../../shared/types';

export interface FlatTreeRow {
  node: FileTreeNode;
  depth: number;
  expanded: boolean;
  hasChildren: boolean;
}

/**
 * 将嵌套文件树展开为虚拟化列表所需的扁平行。
 * 文件节点始终输出；目录仅在其路径位于 expanded 且确实有子节点时输出后代。
 */
export function flattenTree(nodes: FileTreeNode[], expanded: ReadonlySet<string>): FlatTreeRow[] {
  const rows: FlatTreeRow[] = [];

  const visit = (items: FileTreeNode[], depth: number): void => {
    for (const node of items) {
      if (node.type === 'file') {
        rows.push({ node, depth, expanded: false, hasChildren: false });
        continue;
      }

      const hasChildren = node.children.length > 0;
      const isExpanded = hasChildren && expanded.has(node.path);
      rows.push({ node, depth, expanded: isExpanded, hasChildren });

      if (isExpanded) {
        visit(node.children, depth + 1);
      }
    }
  };

  visit(nodes, 0);
  return rows;
}
