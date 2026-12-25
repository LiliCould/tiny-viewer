import { ChevronDown, ChevronUp } from 'lucide-react';
import clsx from 'clsx';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OutlineItem } from '../../markdown/outline';
import styles from './OutlinePanel.module.css';

export interface OutlinePanelProps {
  items: OutlineItem[];
  activeAnchor: string | null;
  onSelect(item: OutlineItem): void;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  showTitle?: boolean;
  label?: string;
}

export function OutlinePanel({
  items,
  activeAnchor,
  onSelect,
  collapsible = false,
  defaultCollapsed = false,
  showTitle = true,
  label,
}: OutlinePanelProps) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const listId = useId();
  const title = label ?? t('outline.title');

  return (
    <nav className={styles.outline} aria-label={title}>
      {showTitle ? (
        collapsible ? (
          <button
            type="button"
            className={styles['collapse-button']}
            aria-expanded={!collapsed}
            aria-controls={listId}
            title={collapsed ? t('outline.expand') : t('outline.collapse')}
            onClick={() => {
              setCollapsed((current) => !current);
            }}
          >
            <span className={styles.title}>{title}</span>
            {collapsed ? (
              <ChevronDown className={styles.icon} aria-hidden="true" />
            ) : (
              <ChevronUp className={styles.icon} aria-hidden="true" />
            )}
          </button>
        ) : (
          <p className={styles.title}>{title}</p>
        )
      ) : null}
      {!collapsed ? (
        items.length > 0 ? (
          <ul id={listId} className={styles.list}>
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={clsx(styles.item, `outline-level-${String(item.level)}`)}
                  aria-current={activeAnchor === item.anchor ? 'location' : undefined}
                  onClick={() => {
                    onSelect(item);
                  }}
                >
                  {item.text}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p id={listId} className={styles.empty}>
            {t('outline.empty')}
          </p>
        )
      ) : null}
    </nav>
  );
}
