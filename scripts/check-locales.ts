import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { SupportedLocale } from '../src/shared/constants/app';

// The CLI runs directly under Node's type stripping, which requires an explicit
// .ts extension; a dynamic URL import keeps tsc's bundler resolution happy too.
interface AppConstants {
  DEFAULT_LOCALE: SupportedLocale;
  SUPPORTED_LOCALES: readonly SupportedLocale[];
}

const appConstants = (await import(
  new URL('../src/shared/constants/app.ts', import.meta.url).href
)) as AppConstants;
const { DEFAULT_LOCALE, SUPPORTED_LOCALES } = appConstants;

export interface LocaleIssue {
  level: 'error' | 'warn';
  locale: string;
  file?: string;
  key?: string;
  message: string;
}

export type LocaleResources = Record<string, Record<string, unknown>>;

interface FlattenedFile {
  values: Map<string, string>;
  presentKeys: Set<string>;
  issues: LocaleIssue[];
}

const PLACEHOLDER_PATTERN = /\{\{\s*([^{}\s]+)\s*\}\}/g;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describeType(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return typeof value;
}

function extractPlaceholders(value: string): Set<string> {
  const placeholders = new Set<string>();
  for (const match of value.matchAll(PLACEHOLDER_PATTERN)) {
    const name = match[1];
    if (name) {
      placeholders.add(name);
    }
  }
  return placeholders;
}

function flattenFile(locale: string, file: string, fileValue: unknown): FlattenedFile {
  const values = new Map<string, string>();
  const presentKeys = new Set<string>();
  const issues: LocaleIssue[] = [];

  if (!isPlainObject(fileValue)) {
    issues.push({
      level: 'error',
      locale,
      file,
      message: `Locale file "${file}" must contain a JSON object (found ${describeType(fileValue)})`,
    });
    return { values, presentKeys, issues };
  }

  const visit = (value: unknown, path: string): void => {
    if (typeof value === 'string') {
      presentKeys.add(path);
      if (value.trim().length === 0) {
        issues.push({
          level: 'error',
          locale,
          file,
          key: path,
          message: `Key "${path}" must not be empty`,
        });
        return;
      }
      values.set(path, value);
      return;
    }

    if (isPlainObject(value)) {
      for (const [childKey, childValue] of Object.entries(value)) {
        visit(childValue, path ? `${path}.${childKey}` : childKey);
      }
      return;
    }

    presentKeys.add(path);
    issues.push({
      level: 'error',
      locale,
      file,
      key: path || undefined,
      message: `Key "${path || file}" must be a non-empty string (found ${describeType(value)})`,
    });
  };

  for (const [key, value] of Object.entries(fileValue)) {
    visit(value, key);
  }

  return { values, presentKeys, issues };
}

export function checkLocales(
  resources: LocaleResources,
  baseLocale: string = DEFAULT_LOCALE,
): LocaleIssue[] {
  const issues: LocaleIssue[] = [];
  const locales = Object.keys(resources);

  if (!Object.prototype.hasOwnProperty.call(resources, baseLocale)) {
    issues.push({
      level: 'error',
      locale: baseLocale,
      message: `Base locale "${baseLocale}" is missing from resources`,
    });
    return issues;
  }

  const flattened = new Map<string, Map<string, FlattenedFile>>();

  for (const locale of locales) {
    const localeFiles = resources[locale];
    const fileMap = new Map<string, FlattenedFile>();
    flattened.set(locale, fileMap);

    if (!isPlainObject(localeFiles)) {
      issues.push({
        level: 'error',
        locale,
        message: `Locale "${locale}" must contain a map of namespace files`,
      });
      continue;
    }

    for (const file of Object.keys(localeFiles).sort()) {
      const flattenedFile = flattenFile(locale, file, localeFiles[file]);
      fileMap.set(file, flattenedFile);
      issues.push(...flattenedFile.issues);
    }
  }

  const baseFiles = flattened.get(baseLocale) ?? new Map<string, FlattenedFile>();

  for (const locale of locales) {
    if (locale === baseLocale) {
      continue;
    }

    const localeFiles = flattened.get(locale) ?? new Map<string, FlattenedFile>();
    const allFiles = new Set([...baseFiles.keys(), ...localeFiles.keys()]);

    for (const file of [...allFiles].sort()) {
      const baseFile = baseFiles.get(file);
      const targetFile = localeFiles.get(file);
      const baseKeys = baseFile?.presentKeys ?? new Set<string>();
      const targetKeys = targetFile?.presentKeys ?? new Set<string>();

      for (const key of [...baseKeys].sort()) {
        if (!targetKeys.has(key)) {
          issues.push({
            level: 'error',
            locale,
            file,
            key,
            message: `Missing key "${key}" in "${file}" compared to ${baseLocale}`,
          });
          continue;
        }

        const baseValue = baseFile?.values.get(key);
        const targetValue = targetFile?.values.get(key);
        if (baseValue === undefined || targetValue === undefined) {
          continue;
        }

        const basePlaceholders = extractPlaceholders(baseValue);
        const targetPlaceholders = extractPlaceholders(targetValue);
        const missing = [...basePlaceholders]
          .filter((placeholder) => !targetPlaceholders.has(placeholder))
          .sort();
        const extra = [...targetPlaceholders]
          .filter((placeholder) => !basePlaceholders.has(placeholder))
          .sort();

        if (missing.length > 0 || extra.length > 0) {
          const details: string[] = [];
          if (missing.length > 0) {
            details.push(`missing ${missing.map((name) => `{{${name}}}`).join(', ')}`);
          }
          if (extra.length > 0) {
            details.push(`unexpected ${extra.map((name) => `{{${name}}}`).join(', ')}`);
          }
          issues.push({
            level: 'error',
            locale,
            file,
            key,
            message: `Placeholder mismatch for "${key}" in "${file}" compared to ${baseLocale}: ${details.join('; ')}`,
          });
        }
      }

      for (const key of [...targetKeys].sort()) {
        if (!baseKeys.has(key)) {
          issues.push({
            level: 'error',
            locale,
            file,
            key,
            message: `Unexpected key "${key}" in "${file}" not present in ${baseLocale}`,
          });
        }
      }
    }
  }

  return issues;
}

interface LoadedLocaleResources {
  resources: LocaleResources;
  issues: LocaleIssue[];
}

export function loadLocaleResources(
  localesRoot: string = resolve(import.meta.dirname, '../src/locales'),
): LoadedLocaleResources {
  const resources: LocaleResources = {};
  const issues: LocaleIssue[] = [];
  const physicalFiles = new Map<string, Set<string>>();

  for (const locale of SUPPORTED_LOCALES) {
    const localeDir = join(localesRoot, locale);
    resources[locale] = {};
    physicalFiles.set(locale, new Set());

    if (!existsSync(localeDir) || !statSync(localeDir).isDirectory()) {
      issues.push({
        level: 'error',
        locale,
        message: `Locale directory "${locale}" is missing`,
      });
      continue;
    }

    const fileNames = readdirSync(localeDir)
      .filter((fileName) => fileName.endsWith('.json'))
      .sort();

    for (const fileName of fileNames) {
      const file = fileName.slice(0, -'.json'.length);
      physicalFiles.get(locale)?.add(file);
      const filePath = join(localeDir, fileName);
      try {
        const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
        resources[locale][file] = parsed;
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        issues.push({
          level: 'error',
          locale,
          file,
          message: `Invalid JSON in "${locale}/${fileName}": ${detail}`,
        });
      }
    }
  }

  const baseFiles = physicalFiles.get(DEFAULT_LOCALE) ?? new Set<string>();
  for (const locale of SUPPORTED_LOCALES) {
    if (locale === DEFAULT_LOCALE) {
      continue;
    }
    const localeFiles = physicalFiles.get(locale) ?? new Set<string>();

    for (const file of [...baseFiles].sort()) {
      if (!localeFiles.has(file)) {
        issues.push({
          level: 'error',
          locale,
          file,
          message: `Missing locale file "${locale}/${file}.json"`,
        });
      }
    }

    for (const file of [...localeFiles].sort()) {
      if (!baseFiles.has(file)) {
        issues.push({
          level: 'error',
          locale,
          file,
          message: `Unexpected locale file "${locale}/${file}.json"`,
        });
      }
    }
  }

  return { resources, issues };
}

function formatIssue(issue: LocaleIssue): string {
  const location = [issue.locale, issue.file, issue.key].filter(Boolean).join(' / ');
  return `[${issue.level}] ${location}: ${issue.message}`;
}

function runCli(): number {
  const { resources, issues } = loadLocaleResources();
  const allIssues = [...issues, ...checkLocales(resources)];

  for (const issue of allIssues) {
    console.error(formatIssue(issue));
  }

  const errorCount = allIssues.filter((issue) => issue.level === 'error').length;
  const warningCount = allIssues.filter((issue) => issue.level === 'warn').length;

  if (errorCount > 0) {
    console.error(
      `Locale check failed with ${errorCount} error(s) and ${warningCount} warning(s).`,
    );
    return 1;
  }

  console.log(
    `Locale check passed for ${SUPPORTED_LOCALES.length} locales with ${warningCount} warning(s).`,
  );
  return 0;
}

const entryPath = process.argv[1];
if (entryPath && import.meta.url === pathToFileURL(resolve(entryPath)).href) {
  process.exitCode = runCli();
}
