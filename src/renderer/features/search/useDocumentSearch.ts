import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  findMatches,
  replaceAll,
  replaceMatchAt,
  type SearchMatch,
  type SearchOptions,
} from './documentSearch';

export interface DocumentSearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

export type SearchOptionKey = keyof DocumentSearchOptions;

export interface UseDocumentSearchOptions {
  docId: string | null;
  text: string;
  onReplaceText?(nextText: string): void;
}

export interface DocumentSearchController {
  open: boolean;
  replaceMode: boolean;
  query: string;
  replacement: string;
  options: DocumentSearchOptions;
  matches: SearchMatch[];
  activeIndex: number;
  activeMatch: SearchMatch | null;
  error: 'INVALID_REGEX' | undefined;
  openFind(): void;
  openReplace(): void;
  close(): void;
  showQuery(query: string, options: SearchOptions, activeIndex?: number): void;
  setQuery(query: string): void;
  setReplacement(replacement: string): void;
  toggleOption(option: SearchOptionKey): void;
  next(): void;
  previous(): void;
  replaceCurrent(): void;
  replaceEvery(): void;
}

const DEFAULT_OPTIONS: DocumentSearchOptions = {
  caseSensitive: false,
  wholeWord: false,
  regex: false,
};

function normalizeOptions(options: SearchOptions): DocumentSearchOptions {
  return {
    caseSensitive: options.caseSensitive ?? false,
    wholeWord: options.wholeWord ?? false,
    regex: options.regex ?? false,
  };
}

/** 管理当前文档查找/替换状态、匹配计算与替换写回。 */
export function useDocumentSearch({
  docId,
  text,
  onReplaceText,
}: UseDocumentSearchOptions): DocumentSearchController {
  const [open, setOpen] = useState(false);
  const [replaceMode, setReplaceMode] = useState(false);
  const [query, setQueryState] = useState('');
  const [replacement, setReplacementState] = useState('');
  const [options, setOptions] = useState<DocumentSearchOptions>(DEFAULT_OPTIONS);
  const [activeIndex, setActiveIndex] = useState(0);

  const result = useMemo(() => findMatches(text, query, options), [text, query, options]);
  const matches = result.matches;
  const safeIndex = matches.length === 0 ? -1 : Math.min(activeIndex, matches.length - 1);
  const activeMatch = safeIndex >= 0 ? (matches[safeIndex] ?? null) : null;

  useEffect(() => {
    setActiveIndex(0);
  }, [docId]);

  useEffect(() => {
    if (docId === null && open) {
      setOpen(false);
      setReplaceMode(false);
    }
  }, [docId, open]);

  const openFind = useCallback(() => {
    setOpen(true);
    setReplaceMode(false);
  }, []);

  const openReplace = useCallback(() => {
    setOpen(true);
    setReplaceMode(true);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setReplaceMode(false);
    setActiveIndex(0);
  }, []);

  const showQuery = useCallback(
    (nextQuery: string, nextOptions: SearchOptions, nextActiveIndex = 0) => {
      setQueryState(nextQuery);
      setOptions(normalizeOptions(nextOptions));
      setOpen(true);
      setReplaceMode(false);
      setActiveIndex(Math.max(0, nextActiveIndex));
    },
    [],
  );

  const setQuery = useCallback((nextQuery: string) => {
    setQueryState(nextQuery);
    setActiveIndex(0);
  }, []);

  const setReplacement = useCallback((nextReplacement: string) => {
    setReplacementState(nextReplacement);
  }, []);

  const toggleOption = useCallback((option: SearchOptionKey) => {
    setOptions((current) => ({ ...current, [option]: !current[option] }));
    setActiveIndex(0);
  }, []);

  const next = useCallback(() => {
    setActiveIndex((current) => {
      if (matches.length === 0) {
        return 0;
      }
      const clamped = Math.max(0, Math.min(current, matches.length - 1));
      return (clamped + 1) % matches.length;
    });
  }, [matches.length]);

  const previous = useCallback(() => {
    setActiveIndex((current) => {
      if (matches.length === 0) {
        return 0;
      }
      const clamped = Math.max(0, Math.min(current, matches.length - 1));
      return (clamped - 1 + matches.length) % matches.length;
    });
  }, [matches.length]);

  const replaceCurrent = useCallback(() => {
    if (activeMatch === null) {
      return;
    }
    const nextText = replaceMatchAt(text, activeMatch, replacement, options);
    if (nextText !== text) {
      onReplaceText?.(nextText);
    }
  }, [activeMatch, onReplaceText, options, replacement, text]);

  const replaceEvery = useCallback(() => {
    const next = replaceAll(text, query, replacement, options);
    if (next.count > 0 && next.text !== text) {
      onReplaceText?.(next.text);
    }
  }, [onReplaceText, options, query, replacement, text]);

  return {
    open,
    replaceMode,
    query,
    replacement,
    options,
    matches,
    activeIndex: safeIndex,
    activeMatch,
    error: result.error,
    openFind,
    openReplace,
    close,
    showQuery,
    setQuery,
    setReplacement,
    toggleOption,
    next,
    previous,
    replaceCurrent,
    replaceEvery,
  };
}
