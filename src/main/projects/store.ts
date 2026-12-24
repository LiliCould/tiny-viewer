import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { STORAGE_KEYS } from '../../shared/constants/storage';
import { AppError } from '../../shared/errors';
import { ProjectSchema, type Project } from '../../shared/schemas/documents';
import type { KeyValueStore } from '../config/store';
import { normalizePath, pathKey } from '../platform/path';

export type { KeyValueStore } from '../config/store';

export interface ProjectStoreOptions {
  /** Called when persisted project data is unreadable or fails schema validation. */
  onError?: (error: unknown) => void;
}

export interface ProjectStore {
  list(): Project[];
  add(folderPath: string): Project;
  remove(id: string): boolean;
  findByPath(folderPath: string): Project | undefined;
}

const StoredProjectsSchema = z.array(ProjectSchema);

export function createProjectStore(
  store: KeyValueStore,
  options: ProjectStoreOptions = {},
): ProjectStore {
  const reportError = (error: unknown): void => {
    if (!options.onError) {
      return;
    }
    try {
      options.onError(error);
    } catch {
      // Error reporting must never prevent startup with an empty list.
    }
  };

  const load = (): Project[] => {
    let raw: unknown;
    try {
      raw = store.get(STORAGE_KEYS.projects);
    } catch (error) {
      reportError(error);
      return [];
    }
    if (raw === undefined) {
      return [];
    }
    const parsed = StoredProjectsSchema.safeParse(raw);
    if (!parsed.success) {
      reportError(parsed.error);
      return [];
    }
    return parsed.data;
  };

  let projects = load();

  const findByPathInternal = (folderPath: string): Project | undefined => {
    const key = pathKey(folderPath);
    return projects.find((project) => pathKey(project.path) === key);
  };

  const persist = (next: Project[]): void => {
    store.set(STORAGE_KEYS.projects, next);
  };

  return {
    list(): Project[] {
      return projects.map((project) => ({ ...project }));
    },

    add(folderPath: string): Project {
      if (folderPath.trim().length === 0) {
        throw new AppError('INVALID_PATH');
      }
      const existing = findByPathInternal(folderPath);
      if (existing) {
        return { ...existing };
      }
      const normalized = normalizePath(folderPath);
      const created: Project = {
        id: randomUUID(),
        path: normalized,
        name: path.basename(normalized) || normalized,
        addedAt: Date.now(),
      };
      const next = [...projects, created];
      persist(next);
      projects = next;
      return { ...created };
    },

    remove(id: string): boolean {
      const remaining = projects.filter((project) => project.id !== id);
      if (remaining.length === projects.length) {
        return false;
      }
      persist(remaining);
      projects = remaining;
      return true;
    },

    findByPath(folderPath: string): Project | undefined {
      const found = findByPathInternal(folderPath);
      return found ? { ...found } : undefined;
    },
  };
}
