import { X } from 'lucide-react';
import clsx from 'clsx';
import {
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  TAB_COMMANDS,
  TAB_KEYBINDINGS,
  type TabCommandId,
} from '../../../shared/constants/commands';
import type { DocumentMeta } from '../../stores/documentStore';
import styles from './TabBar.module.css';

/** 同一中键手势可能依次产生 mousedown 与 auxclick，用于避免重复关闭。 */
const MIDDLE_CLICK_DEDUPE_MS = 250;

export interface TabBarProps {
  tabs: DocumentMeta[];
  activeId: string | null;
  onSelect(id: string): void;
  onRequestClose(id: string): void;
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
export function TabBar({ tabs, activeId, onSelect, onRequestClose }: TabBarProps) {
  const { t } = useTranslation();
  const tabButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const lastMiddleCloseRef = useRef<{ id: string; time: number } | null>(null);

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

  function handleMiddleButton(event: ReactMouseEvent<HTMLDivElement>, id: string): void {
    if (event.button !== 1) {
      return;
    }
    event.preventDefault();
    const now = event.timeStamp;
    const last = lastMiddleCloseRef.current;
    if (last !== null && last.id === id && now - last.time < MIDDLE_CLICK_DEDUPE_MS) {
      return;
    }
    lastMiddleCloseRef.current = { id, time: now };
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
    <div
      role="tablist"
      className={styles['tab-bar']}
      aria-label={t('tabs.list')}
      onKeyDown={handleTabListKeyDown}
    >
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeId;
        return (
          <div
            key={tab.id}
            role="presentation"
            className={clsx(styles.tab, isActive && styles['tab-active'])}
            onMouseDown={(event) => {
              handleMiddleButton(event, tab.id);
            }}
            onAuxClick={(event) => {
              handleMiddleButton(event, tab.id);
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
              tabIndex={isActive || (activeId === null && index === 0) ? 0 : -1}
              className={styles['tab-select']}
              onClick={() => {
                onSelect(tab.id);
              }}
            >
              {tab.dirty ? (
                <>
                  <span className={styles['dirty-dot']} data-dirty-dot="true" aria-hidden="true" />
                  <span className={styles['visually-hidden']}>{t('tabs.unsaved')}</span>
                </>
              ) : null}
              <span className={styles['tab-title']}>{tab.title}</span>
            </button>
            <button
              type="button"
              className={styles['close-button']}
              aria-label={t('tabs.close', { title: tab.title })}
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
  );
}
