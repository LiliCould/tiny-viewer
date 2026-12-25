import { X } from 'lucide-react';
import clsx from 'clsx';
import {
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  TAB_COMMANDS,
  TAB_KEYBINDINGS,
  type TabCommandId,
} from '../../../shared/constants/commands';
import type { DocumentMeta } from '../../stores/documentStore';
import styles from './TabBar.module.css';

export interface TabBarProps {
  tabs: DocumentMeta[];
  activeId: string | null;
  onSelect(id: string): void;
  onRequestClose(id: string): void;
  trailing?: ReactNode;
}

function matchTabCommand(event: KeyboardEvent): TabCommandId | null {
  for (const binding of TAB_KEYBINDINGS) {
    if (
      event.key === binding.key &&
      event.ctrlKey === binding.ctrlKey &&
      event.shiftKey === binding.shiftKey &&
      event.altKey === binding.altKey &&
      event.metaKey === binding.metaKey
    ) {
      return binding.command;
    }
  }
  return null;
}

/**
 * 多标签窗口顶部标签栏：单标签同样显示；脏标签显示圆点与无障碍文案；
 * 支持关闭按钮、中键关闭、方向键在标签间移动以及 Ctrl+Tab / Ctrl+Shift+Tab 循环切换。
 */
export function TabBar({ tabs, activeId, onSelect, onRequestClose, trailing }: TabBarProps) {
  const { t } = useTranslation();
  const tabButtonRefs = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      const command = matchTabCommand(event);
      if (command === null) {
        return;
      }
      event.preventDefault();
      if (tabs.length === 0) {
        return;
      }
      const currentIndex = activeId === null ? -1 : tabs.findIndex((tab) => tab.id === activeId);
      let nextIndex: number;
      if (command === TAB_COMMANDS.next) {
        nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % tabs.length;
      } else if (command === TAB_COMMANDS.previous) {
        nextIndex =
          currentIndex === -1 ? tabs.length - 1 : (currentIndex - 1 + tabs.length) % tabs.length;
      } else {
        return;
      }
      const nextTab = tabs[nextIndex];
      if (nextTab) {
        onSelect(nextTab.id);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [tabs, activeId, onSelect]);

  useEffect(() => {
    if (activeId === null) {
      return;
    }
    const activeTab = tabButtonRefs.current.get(activeId);
    if (activeTab && typeof activeTab.scrollIntoView === 'function') {
      activeTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [activeId, tabs.length]);

  function handleAuxClick(event: ReactMouseEvent<HTMLDivElement>, id: string): void {
    if (event.button !== 1) {
      return;
    }
    event.preventDefault();
    // 仅在中键手势完成后的 auxclick 关闭，避免 mousedown 先移除标签导致后续 auxclick 命中相邻标签。
    onRequestClose(id);
  }

  function handleTabListKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (tabs.length === 0) {
      return;
    }
    const currentIndex =
      activeId === null
        ? 0
        : Math.max(
            0,
            tabs.findIndex((tab) => tab.id === activeId),
          );
    if (event.key === 'Delete') {
      const target = event.target instanceof Element ? event.target : null;
      const tabId = target?.closest('[data-tab-id]')?.getAttribute('data-tab-id');
      if (tabId) {
        event.preventDefault();
        onRequestClose(tabId);
      }
      return;
    }
    let nextIndex: number | null = null;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (currentIndex + 1) % tabs.length;
        break;
      case 'ArrowLeft':
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = tabs.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    if (!nextTab) {
      return;
    }
    onSelect(nextTab.id);
    tabButtonRefs.current.get(nextTab.id)?.focus();
  }

  if (tabs.length === 0) {
    return null;
  }

  return (
    <div className={styles['tab-bar']}>
      <div
        role="tablist"
        className={styles['tabs-scroll']}
        aria-label={t('tabs.list')}
        onKeyDown={handleTabListKeyDown}
      >
        {tabs.map((tab, index) => {
          const isActive = tab.id === activeId;
          return (
            <div
              key={tab.id}
              data-tab-id={tab.id}
              className={clsx(styles.tab, isActive && styles['tab-active'])}
              onAuxClick={(event) => {
                handleAuxClick(event, tab.id);
              }}
            >
              <button
                ref={(node) => {
                  if (node) {
                    tabButtonRefs.current.set(tab.id, node);
                  } else {
                    tabButtonRefs.current.delete(tab.id);
                  }
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-keyshortcuts="Delete"
                tabIndex={isActive || (activeId === null && index === 0) ? 0 : -1}
                className={styles['tab-select']}
                onClick={() => {
                  onSelect(tab.id);
                }}
              >
                {tab.dirty ? (
                  <>
                    <span
                      className={styles['dirty-dot']}
                      data-dirty-dot="true"
                      aria-hidden="true"
                    />
                    <span className={styles['visually-hidden']}>{t('tabs.unsaved')}</span>
                  </>
                ) : null}
                <span className={styles['tab-title']}>{tab.title}</span>
              </button>
              <button
                type="button"
                className={styles['close-button']}
                aria-label={t('tabs.close', { title: tab.title })}
                aria-hidden="true"
                tabIndex={-1}
                onClick={() => {
                  onRequestClose(tab.id);
                }}
              >
                <X className={styles.icon} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      {trailing ? <div className={styles.trailing}>{trailing}</div> : null}
    </div>
  );
}
