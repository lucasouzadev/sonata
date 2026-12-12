/** Crash-safe metadata index. Kept independent of Capacitor so failure recovery is testable. */
import type { Project, Recording } from './library.ts';

export interface LibraryIndex {
  v: 2;
  recordings: Recording[];
  projects: Project[];
}

export interface IndexIO {
  /** null means missing; permission and I/O failures must reject. */
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  hasAudio(): Promise<boolean>;
}

export const INDEX = 'recordings/index.json';
export const PENDING = 'recordings/index.next.json';
export const BACKUP = 'recordings/index.backup.json';
const BACKUP_PENDING = 'recordings/index.backup.next.json';

export class LibraryIndexError extends Error {
  constructor() {
    super('The local library index could not be recovered. Your files have been preserved.');
    this.name = 'LibraryIndexError';
  }
}

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

export function parseIndex(text: string): LibraryIndex {
  const value: unknown = JSON.parse(text);
  if (!object(value) || (value.v !== undefined && value.v !== 1 && value.v !== 2) || !Array.isArray(value.recordings)) throw new LibraryIndexError();
  const projects = value.projects ?? [];
  if (!Array.isArray(projects)) throw new LibraryIndexError();
  for (const r of value.recordings) {
    if (!object(r) || typeof r.id !== 'string' || !/^rec-[\w-]+$/.test(r.id) || typeof r.title !== 'string' ||
      typeof r.createdAt !== 'string' || !Number.isFinite(Date.parse(r.createdAt)) ||
      !finite(r.durationMs) || !finite(r.sampleRate) || !finite(r.bytes) ||
      (r.fileExt !== undefined && (typeof r.fileExt !== 'string' || !/^[a-zA-Z0-9]+$/.test(r.fileExt)))) throw new LibraryIndexError();
  }
  for (const p of projects) {
    if (!object(p) || typeof p.id !== 'string' || !/^prj-[\w-]+$/.test(p.id) || typeof p.name !== 'string' ||
      typeof p.createdAt !== 'string' || !Number.isFinite(Date.parse(p.createdAt))) throw new LibraryIndexError();
  }
  if (new Set(value.recordings.map((r) => r.id)).size !== value.recordings.length || new Set(projects.map((p) => p.id)).size !== projects.length) throw new LibraryIndexError();
  return { v: 2, recordings: value.recordings as Recording[], projects: projects as Project[] };
}

export class DurableIndex {
  private io: IndexIO;
  private value: LibraryIndex | null = null;
  private loading: Promise<LibraryIndex> | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(io: IndexIO) { this.io = io; }

  private async load(): Promise<LibraryIndex> {
    if (this.value) return this.value;
    if (this.loading) return this.loading;
    this.loading = this.recover();
    try { return this.value = await this.loading; }
    finally { this.loading = null; }
  }

  private async recover(): Promise<LibraryIndex> {
    let damaged = false;
    for (const path of [INDEX, PENDING, BACKUP]) {
      const text = await this.io.read(path);
      if (text === null) continue;
      try { return parseIndex(text); }
      catch { damaged = true; }
    }
    // An invalid index or orphaned files are never interpreted as a fresh install.
    if (damaged || await this.io.hasAudio()) throw new LibraryIndexError();
    return { v: 2, recordings: [], projects: [] };
  }

  async read(): Promise<LibraryIndex> {
    await this.writing.catch(() => undefined);
    return structuredClone(await this.load());
  }

  /** Publish in-memory state only after the staged file was verified and renamed. */
  change(edit: (draft: LibraryIndex) => void): Promise<void> {
    const write = this.writing.catch(() => undefined).then(async () => {
      const previous = await this.load();
      const draft = structuredClone(previous);
      edit(draft);
      const text = JSON.stringify(draft);
      parseIndex(text);
      await this.io.write(PENDING, text);
      const staged = await this.io.read(PENDING);
      if (staged === null || staged !== text) throw new LibraryIndexError();
      parseIndex(staged);
      await this.io.write(BACKUP_PENDING, JSON.stringify(previous));
      await this.io.rename(BACKUP_PENDING, BACKUP);
      await this.io.rename(PENDING, INDEX);
      this.value = draft;
    });
    this.writing = write;
    return write;
  }
}
