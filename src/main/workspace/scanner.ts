import { readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  HIDDEN_DIRECTORY_PREFIX,
  MARKDOWN_EXTENSION,
  WORKSPACE_IGNORED_DIRECTORIES,
} from '../../shared/constants/app';
import type { DirNode, FileNode, FileTreeNode } from '../../shared/schemas/documents';
import { normalizePath } from '../platform/path';

export type { DirNode, FileNode, FileTreeNode };

/** 文件名是否为 Markdown（大小写不敏感）。 */
export function isMarkdownFileName(name: string): boolean {
  return name.toLowerCase().endsWith(MARKDOWN_EXTENSION);
}

/** 目录名是否属于工作区扫描与监听需要忽略的目录。 */
export function isIgnoredWorkspaceDirectory(name: string): boolean {
  if (name.startsWith(HIDDEN_DIRECTORY_PREFIX)) {
    return true;
  }
  const lowerName = name.toLowerCase();
  return WORKSPACE_IGNORED_DIRECTORIES.some((ignored) => ignored === lowerName);
}

/** 目录在前、文件在后；同类按名称大小写不敏感排序，大小写不同时保持确定性。 */
function compareNodes(a: FileTreeNode, b: FileTreeNode): number {
  if (a.type !== b.type) {
    return a.type === 'directory' ? -1 : 1;
  }
  const lowerA = a.name.toLowerCase();
  const lowerB = b.name.toLowerCase();
  if (lowerA < lowerB) {
    return -1;
  }
  if (lowerA > lowerB) {
    return 1;
  }
  if (a.name < b.name) {
    return -1;
  }
  if (a.name > b.name) {
    return 1;
  }
  return 0;
}

/** 递归扫描目录，返回仅包含 Markdown 文件且非空的目录树。 */
async function scanDirectory(directoryPath: string): Promise<FileTreeNode[]> {
  const entries = await readdir(directoryPath, { withFileTypes: true });
  const nodes: FileTreeNode[] = [];

  for (const entry of entries) {
    // 不跟随符号链接，避免目录环路与越界访问。
    if (entry.isSymbolicLink()) {
      continue;
    }
    const entryPath = path.join(directoryPath, entry.name);
    if (entry.isDirectory()) {
      if (isIgnoredWorkspaceDirectory(entry.name)) {
        continue;
      }
      const children = await scanDirectory(entryPath);
      if (children.length > 0) {
        nodes.push({ type: 'directory', name: entry.name, path: entryPath, children });
      }
    } else if (entry.isFile() && isMarkdownFileName(entry.name)) {
      nodes.push({ type: 'file', name: entry.name, path: entryPath });
    }
  }

  nodes.sort(compareNodes);
  return nodes;
}

/** 扫描工作区根目录，返回规范化绝对路径组成的 Markdown 目录树。 */
export async function scanMarkdownTree(rootPath: string): Promise<FileTreeNode[]> {
  return scanDirectory(normalizePath(rootPath));
}
