import { useVirtualizer } from '@tanstack/react-virtual';
import clsx from 'clsx';
import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen } from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { FileTreeNode } from '../../../shared/types';
import { flattenTree, type FlatTreeRow } from './flattenTree';
import { normalizePathForCompare } from './pathCompare';
import styles from './WorkspaceSidebar.module.css';

/** 虚拟化列表的固定行高（像素），与 --tv-tree-row-height 令牌保持一致。 */
const FILE_TREE_ROW_HEIGHT = 28;
/** 虚拟化列表在视口外额外渲染的行数。 */
const FILE_TREE_OVERSCAN = 6;
/** 无布局高度（例如测试环境）时用于计算可见行的兜底视口高度（像素）。 */
const FILE_TREE_FALLBACK_VIEWPORT_HEIGHT = 600;

interface TreeRowStyle extends CSSProperties {
  '--tv-tree-depth': string;
}

function getInnerStyle(totalSize: number): CSSProperties {
  return { height: `${totalSize}px` };
}

function getRowStyle(row: FlatTreeRow, start: number, size: number): TreeRowStyle {
  // 虚拟化位置由运行时计算，仅用于绝对定位与层级缩进，视觉尺寸仍由 CSS 令牌控制。
  return {
    height: `${size}px`,
    transform: `translateY(${start}px)`,
    '--tv-tree-depth': String(row.depth),
  };
}

/** 在 JSX 表达式外判断节点类型，避免在 JSX 内出现裸字符串字面量。 */
function isDirectoryNode(node: FileTreeNode): boolean {
  return node.type === 'directory';
}

export interface FileTreeProps {
  nodes: FileTreeNode[];
  activeFilePath?: string | null;
  onOpenFile(filePath: string): void;
}

/**
 * 虚拟化 Markdown 文件树：目录点击或 Enter/Space 展开折叠，文件点击或 Enter/Space 打开。
 * 使用 roving tabIndex 让 Tab 只进入当前活动行，并用方向键/Home/End 在行间移动。
 */
export function FileTree({ nodes, activeFilePath = null, onOpenFile }: FileTreeProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set<string>());
  const rows = useMemo(() => flattenTree(nodes, expanded), [nodes, expanded]);
  const [activeIndex, setActiveIndex] = useState(0);
  const pendingFocusRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => FILE_TREE_ROW_HEIGHT,
    overscan: FILE_TREE_OVERSCAN,
    getItemKey: (index) => rows[index]?.node.path ?? index,
    observeElementRect: (instance, callback) => {
      const element = instance.scrollElement;
      if (!element) {
        return undefined;
      }
      const notify = (): void => {
        const bounds = element.getBoundingClientRect();
        callback({
          width: bounds.width,
          height: bounds.height > 0 ? bounds.height : FILE_TREE_FALLBACK_VIEWPORT_HEIGHT,
        });
      };
      notify();
      const targetWindow = instance.targetWindow;
      if (!targetWindow || typeof targetWindow.ResizeObserver === 'undefined') {
        return undefined;
      }
      const observer = new targetWindow.ResizeObserver(notify);
      observer.observe(element);
      return () => {
        observer.disconnect();
      };
    },
  });

  const safeActiveIndex = rows.length > 0 ? Math.min(activeIndex, rows.length - 1) : 0;
  const virtualItems = virtualizer.getVirtualItems();
  const innerStyle = getInnerStyle(virtualizer.getTotalSize());

  useEffect(() => {
    if (activeIndex !== safeActiveIndex) {
      setActiveIndex(safeActiveIndex);
    }
  }, [activeIndex, safeActiveIndex]);

  useEffect(() => {
    if (!pendingFocusRef.current) {
      return;
    }
    const target = scrollRef.current?.querySelector<HTMLButtonElement>(
      `[data-tree-index="${safeActiveIndex}"]`,
    );
    if (target) {
      pendingFocusRef.current = false;
      target.focus();
    }
  }, [safeActiveIndex, virtualItems]);

  function toggleDirectory(path: string): void {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  function handleActivate(row: FlatTreeRow): void {
    if (row.node.type === 'directory') {
      if (row.hasChildren) {
        toggleDirectory(row.node.path);
      }
      return;
    }
    onOpenFile(row.node.path);
  }

  function handleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
    row: FlatTreeRow,
  ): void {
    let nextIndex: number | null = null;
    switch (event.key) {
      case 'ArrowDown':
        nextIndex = Math.min(index + 1, rows.length - 1);
        break;
      case 'ArrowUp':
        nextIndex = Math.max(index - 1, 0);
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = rows.length - 1;
        break;
      case 'ArrowRight':
        if (row.node.type === 'directory' && row.hasChildren && !row.expanded) {
          event.preventDefault();
          toggleDirectory(row.node.path);
        }
        return;
      case 'ArrowLeft':
        if (row.node.type === 'directory' && row.expanded) {
          event.preventDefault();
          toggleDirectory(row.node.path);
        }
        return;
      default:
        return;
    }

    if (nextIndex === null || rows.length === 0) {
      return;
    }
    event.preventDefault();
    setActiveIndex(nextIndex);
    pendingFocusRef.current = true;
    if (!virtualItems.some((item) => item.index === nextIndex)) {
      virtualizer.scrollToIndex(nextIndex, { align: 'auto' });
    }
  }

  return (
    <div
      ref={scrollRef}
      className={styles['tree-scroll']}
      role="group"
      aria-label={t('workspace.fileTree')}
    >
      <div className={styles['tree-inner']} style={innerStyle}>
        {virtualItems.map((item) => {
          const row = rows[item.index];
          if (!row) {
            return null;
          }
          const rowStyle = getRowStyle(row, item.start, item.size);
          const isDirectory = isDirectoryNode(row.node);
          const isActiveFile =
            !isDirectory &&
            activeFilePath !== null &&
            normalizePathForCompare(row.node.path) === normalizePathForCompare(activeFilePath);
          const Icon = isDirectory ? (row.expanded ? FolderOpen : Folder) : FileText;
          const Chevron = row.expanded ? ChevronDown : ChevronRight;
          return (
            <div key={item.key} className={styles['tree-row-wrapper']} style={rowStyle}>
              <button
                type="button"
                className={clsx(styles['tree-row'], isActiveFile && styles['tree-row-active'])}
                aria-current={isActiveFile ? 'page' : undefined}
                aria-expanded={isDirectory ? row.expanded : undefined}
                tabIndex={item.index === safeActiveIndex ? 0 : -1}
                data-tree-index={item.index}
                onClick={() => {
                  handleActivate(row);
                }}
                onFocus={() => {
                  setActiveIndex(item.index);
                }}
                onKeyDown={(event) => {
                  handleKeyDown(event, item.index, row);
                }}
              >
                {isDirectory ? (
                  <Chevron className={styles['tree-chevron']} aria-hidden="true" />
                ) : (
                  <span className={styles['tree-chevron-placeholder']} aria-hidden="true" />
                )}
                <Icon className={styles['tree-icon']} aria-hidden="true" />
                <span className={styles['tree-name']}>{row.node.name}</span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
