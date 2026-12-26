import clsx from 'clsx';
import { useEffect, useLayoutEffect, useMemo, useRef, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { renderDocument } from '../../markdown/markdownIt';
import { renderPluginCodeBlocks } from '../../plugins/host';
import { findLineElementAtOrBefore, resolveTopSourceLine } from '../../markdown/scrollMapping';
import type { SearchOptions } from '../search/documentSearch';
import { applyReaderHighlights } from '../search/readerHighlight';
import styles from './ReaderView.module.css';

export interface ReaderViewProps {
  text: string;
  docFilePath: string | null;
  imageFallbackText: string;
  initialSourceLine: number | null;
  activeAnchor: string | null;
  onTopLineChange(line: number): void;
  onActiveAnchorChange(anchor: string | null): void;
  onLinkClick(href: string): void;
  onToggleTaskLine?(line: number): void;
  search?: {
    query: string;
    options: SearchOptions;
    activeIndex: number;
  };
  pluginsVersion?: number;
  plugins?: {
    taskList?: boolean;
    footnote?: boolean;
    math?: boolean;
    inlineHtml?: boolean;
    mermaid?: boolean;
  };
}

const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';

export function ReaderView({
  text,
  docFilePath,
  imageFallbackText,
  initialSourceLine,
  activeAnchor,
  onTopLineChange,
  onActiveAnchorChange,
  onLinkClick,
  onToggleTaskLine,
  search,
  plugins,
  pluginsVersion = 0,
}: ReaderViewProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLElement>(null);
  const { html } = useMemo(
    () =>
      renderDocument(text, {
        docFilePath,
        imageFallbackText,
        docInfoLabel: (count) => t('reader.docInfo', { count }),
        docInfoErrorLabel: t('reader.docInfoError'),
        ...(plugins === undefined ? {} : { plugins }),
      }),
    [docFilePath, imageFallbackText, plugins, t, text],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }
    const handleError = (event: Event): void => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) {
        return;
      }
      target.classList.add('tv-image-broken');
      const fallback = target
        .closest('.tv-image-frame')
        ?.querySelector<HTMLElement>('.tv-image-fallback');
      if (fallback) {
        fallback.hidden = false;
      }
    };
    container.addEventListener('error', handleError, true);
    return () => {
      container.removeEventListener('error', handleError, true);
    };
  }, []);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || initialSourceLine === null) {
      return;
    }
    const target = findLineElementAtOrBefore(container, initialSourceLine);
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'start' });
    }
  }, [initialSourceLine]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    for (const heading of Array.from(container.querySelectorAll(HEADING_SELECTOR))) {
      heading.classList.toggle(
        'tv-heading-active',
        activeAnchor !== null && heading.id === activeAnchor,
      );
    }
  }, [activeAnchor, html]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    renderPluginCodeBlocks(container, t('reader.mermaidUnavailable'));
  }, [html, pluginsVersion, t]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    applyReaderHighlights(
      container,
      search?.query ?? '',
      search?.options ?? {},
      search?.activeIndex ?? -1,
    );
  }, [html, search]);

  const handleClick = (event: MouseEvent<HTMLElement>): void => {
    const target = event.target instanceof Element ? event.target : null;
    const checkbox = target?.closest('input.tv-task-checkbox');
    if (checkbox) {
      event.preventDefault();
      const line = Number(checkbox.getAttribute('data-task-line'));
      if (Number.isInteger(line)) {
        onToggleTaskLine?.(line);
      }
      return;
    }
    const anchor = target?.closest('a[href]');
    const href = anchor?.getAttribute('href');
    if (!href) {
      return;
    }
    event.preventDefault();
    onLinkClick(href);
  };

  const handleScroll = (): void => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const viewportTop = container.getBoundingClientRect().top;
    const line = resolveTopSourceLine(container, viewportTop);
    if (line !== null) {
      onTopLineChange(line);
    }
    let active: string | null = null;
    for (const heading of Array.from(container.querySelectorAll<HTMLElement>(HEADING_SELECTOR))) {
      if (heading.getBoundingClientRect().top <= viewportTop + 1) {
        active = heading.id || null;
      }
    }
    onActiveAnchorChange(active);
  };

  return (
    <article
      ref={containerRef}
      className={clsx('tv-document', styles.reader)}
      role="region"
      aria-label={t('reader.label')}
      onClick={handleClick}
      onScroll={handleScroll}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
