import { useEffect, useRef, useState } from 'react';
import type { MenuAction, MenuGroup } from './menuModel';
import styles from './MenuBar.module.css';

const ITEM_KIND = { separator: 'separator', radio: 'radio' } as const;

export interface MenuBarProps {
  t(key: string): string;
  menus: readonly MenuGroup[];
  onAction(action: MenuAction): void;
}

export function MenuBar({ t, menus, onAction }: MenuBarProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [popoverLeft, setPopoverLeft] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (openId === null) return undefined;
    const onPointerDown = (event: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpenId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpenId(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openId]);

  const openGroup = openId === null ? undefined : menus.find((group) => group.id === openId);

  return (
    <div className={styles.menus} role="menubar" ref={rootRef}>
      {menus.map((group) => {
        const open = openId === group.id;
        return (
          <button
            key={group.id}
            type="button"
            className={`${styles.trigger} ${open ? styles.active : ''}`}
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={(event) => {
              if (open) {
                setOpenId(null);
              } else {
                setPopoverLeft(event.currentTarget.offsetLeft);
                setOpenId(group.id);
              }
            }}
            onMouseEnter={(event) => {
              if (openId !== null && openId !== group.id) {
                setPopoverLeft(event.currentTarget.offsetLeft);
                setOpenId(group.id);
              }
            }}
          >
            {t(group.labelKey)}
          </button>
        );
      })}
      {openGroup ? (
        <div className={styles.popover} role="menu" style={{ left: `${popoverLeft}px` }}>
          {openGroup.items.map((item) => {
            if (item.kind === ITEM_KIND.separator) {
              return <div key={item.id} className={styles.separator} role="separator" />;
            }
            if (item.kind === ITEM_KIND.radio) {
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`${styles.row} ${item.checked ? styles.checked : ''}`}
                  role="menuitemradio"
                  aria-checked={item.checked}
                  onClick={() => {
                    onAction(item);
                    setOpenId(null);
                  }}
                >
                  <span className={styles['radio-mark']} aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <path d="M5 12.5l4.2 4.2L19 7" />
                    </svg>
                  </span>
                  <span className={styles.label}>{item.label ?? t(item.labelKey ?? '')}</span>
                </button>
              );
            }
            return (
              <button
                key={item.id}
                type="button"
                className={styles.row}
                role="menuitem"
                disabled={item.disabled === true}
                onClick={() => {
                  onAction(item);
                  setOpenId(null);
                }}
              >
                <span className={styles.label}>{item.label ?? t(item.labelKey ?? '')}</span>
                {item.shortcut ? <span className={styles.shortcut}>{item.shortcut}</span> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
