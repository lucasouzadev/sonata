/**
 * Biblioteca de gravações guardada no aparelho.
 *
 * App (iOS/Android): o plugin escreve o WAV em recordings/{id}.wav no diretório de
 * dados do app; aqui ficam o índice (recordings/index.json) e a trilha de notas
 * (recordings/{id}.pitch.json), lidos e escritos com o plugin oficial Filesystem.
 * Navegador: tudo no IndexedDB (metadados, WAV e trilha).
 *
 * O SQLite do doc de arquitetura entra quando houver projetos e análises para consultar.
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { RecordingResult } from 'sonata-audio';

import type { PitchStats, PitchTrack } from './pitch';

export interface Recording {
  id: string;
  title: string;
  /** ISO 8601. */
  createdAt: string;
  durationMs: number;
  sampleRate: number;
  bytes: number;
  stats: PitchStats | null;
  /** Tom (0 = C), escala, instrumento e Lá usados ao gravar. */
  key?: number;
  scale?: string;
  instrument?: string;
  a4Hz?: number;
}

interface Store {
  list(): Promise<Recording[]>;
  add(rec: Recording, result: RecordingResult, track: PitchTrack): Promise<void>;
  update(rec: Recording): Promise<void>;
  remove(id: string): Promise<void>;
  audioUrl(id: string): Promise<string>;
  pitch(id: string): Promise<PitchTrack | null>;
}

export const isNative = Capacitor.isNativePlatform();

export function newRecordingId(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  return `rec-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
}

// ---------------------------------------------------------------- app nativo

class NativeStore implements Store {
  private index: Recording[] | null = null;
  private writing: Promise<void> = Promise.resolve();

  private async load(): Promise<Recording[]> {
    if (this.index) return this.index;
    try {
      const r = await Filesystem.readFile({ path: 'recordings/index.json', directory: Directory.Data, encoding: Encoding.UTF8 });
      const data = JSON.parse(String(r.data)) as { recordings?: Recording[] };
      this.index = data.recordings ?? [];
    } catch {
      this.index = [];
    }
    return this.index;
  }

  /** Grava o índice numa fila, para duas mudanças seguidas não se atropelarem. */
  private save(): Promise<void> {
    const snapshot = JSON.stringify({ v: 1, recordings: this.index ?? [] });
    this.writing = this.writing
      .catch(() => undefined)
      .then(async () => {
        await Filesystem.writeFile({
          path: 'recordings/index.json',
          directory: Directory.Data,
          encoding: Encoding.UTF8,
          data: snapshot,
          recursive: true,
        });
      });
    return this.writing;
  }

  async list(): Promise<Recording[]> {
    return [...(await this.load())];
  }

  async add(rec: Recording, _result: RecordingResult, track: PitchTrack): Promise<void> {
    await Filesystem.writeFile({
      path: `recordings/${rec.id}.pitch.json`,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      data: JSON.stringify(track),
      recursive: true,
    });
    const idx = await this.load();
    idx.unshift(rec);
    await this.save();
  }

  async update(rec: Recording): Promise<void> {
    const idx = await this.load();
    const i = idx.findIndex((r) => r.id === rec.id);
    if (i >= 0) idx[i] = rec;
    await this.save();
  }

  async remove(id: string): Promise<void> {
    const idx = await this.load();
    this.index = idx.filter((r) => r.id !== id);
    await this.save();
    for (const path of [`recordings/${id}.wav`, `recordings/${id}.pitch.json`]) {
      await Filesystem.deleteFile({ path, directory: Directory.Data }).catch(() => undefined);
    }
  }

  async audioUrl(id: string): Promise<string> {
    // O caminho absoluto muda entre atualizações do app no iOS: sempre pede de novo.
    const { uri } = await Filesystem.getUri({ path: `recordings/${id}.wav`, directory: Directory.Data });
    return Capacitor.convertFileSrc(uri);
  }

  async pitch(id: string): Promise<PitchTrack | null> {
    try {
      const r = await Filesystem.readFile({ path: `recordings/${id}.pitch.json`, directory: Directory.Data, encoding: Encoding.UTF8 });
      return JSON.parse(String(r.data)) as PitchTrack;
    } catch {
      return null;
    }
  }
}

// ---------------------------------------------------------------- navegador

class WebStore implements Store {
  private db: Promise<IDBDatabase> | null = null;
  private urls = new Map<string, string>();

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open('sonata', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('recordings', { keyPath: 'id' });
        db.createObjectStore('audio');
        db.createObjectStore('pitch');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB indisponível'));
    });
    // Pede para o navegador não apagar os dados sozinho (quando ele deixa).
    navigator.storage?.persist?.().catch(() => undefined);
    return this.db;
  }

  private async tx<T>(stores: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const req = fn(tx);
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('transação cancelada'));
    });
  }

  async list(): Promise<Recording[]> {
    const all = (await this.tx<Recording[]>(['recordings'], 'readonly', (tx) => tx.objectStore('recordings').getAll())) ?? [];
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async add(rec: Recording, result: RecordingResult, track: PitchTrack): Promise<void> {
    if (!result.blob) throw new Error('sem áudio');
    const blob = result.blob;
    await this.tx(['recordings', 'audio', 'pitch'], 'readwrite', (tx) => {
      tx.objectStore('audio').put(blob, rec.id);
      tx.objectStore('pitch').put(track, rec.id);
      tx.objectStore('recordings').put(rec);
    });
  }

  async update(rec: Recording): Promise<void> {
    await this.tx(['recordings'], 'readwrite', (tx) => {
      tx.objectStore('recordings').put(rec);
    });
  }

  async remove(id: string): Promise<void> {
    await this.tx(['recordings', 'audio', 'pitch'], 'readwrite', (tx) => {
      for (const s of ['recordings', 'audio', 'pitch']) tx.objectStore(s).delete(id);
    });
    const u = this.urls.get(id);
    if (u) URL.revokeObjectURL(u);
    this.urls.delete(id);
  }

  async audioUrl(id: string): Promise<string> {
    const cached = this.urls.get(id);
    if (cached) return cached;
    const blob = await this.tx<Blob>(['audio'], 'readonly', (tx) => tx.objectStore('audio').get(id));
    if (!blob) throw new Error('missing');
    const url = URL.createObjectURL(blob);
    this.urls.set(id, url);
    return url;
  }

  async pitch(id: string): Promise<PitchTrack | null> {
    return (await this.tx<PitchTrack>(['pitch'], 'readonly', (tx) => tx.objectStore('pitch').get(id))) ?? null;
  }
}

export const library: Store = isNative ? new NativeStore() : new WebStore();
