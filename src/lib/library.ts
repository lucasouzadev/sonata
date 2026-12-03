/**
 * Biblioteca de gravações guardada no aparelho.
 *
 * App (iOS/Android): o plugin escreve o WAV em recordings/{id}.wav no diretório de
 * dados do app; aqui ficam o índice (recordings/index.json) e a trilha de notas
 * (recordings/{id}.pitch.json), lidos e escritos com o plugin oficial Filesystem.
 * Navegador: tudo no IndexedDB (metadados, WAV e trilha).
 *
 * Projetos ficam no mesmo índice (nativo) ou num store próprio (navegador). A referência
 * e os takes de um projeto são gravações com projectId e role; uma referência importada
 * guarda o arquivo original (mp3, m4a, wav...) em recordings/{id}.{ext}.
 *
 * O SQLite do doc de arquitetura continua adiado: com poucas dezenas de itens, um
 * índice JSON basta e não pede plugin de terceiros.
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { RecordingResult } from 'sonata-audio';

import type { AnalysisSummary } from './analysis';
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
  /** Projeto ao qual pertence (referência ou take). Sem projeto = gravação solta. */
  projectId?: string;
  role?: 'reference' | 'take';
  /** De onde veio o áudio. Sem valor = microfone. */
  source?: 'mic' | 'file' | 'link';
  sourceUrl?: string;
  /** Extensão do arquivo guardado. Sem valor = wav. */
  fileExt?: string;
  mime?: string;
  /** Resultado do take comparado com a referência do projeto. */
  analysis?: AnalysisSummary;
}

export interface Project {
  id: string;
  name: string;
  /** ISO 8601. */
  createdAt: string;
  referenceId: string | null;
  /** Índice da cor da capa. */
  color: number;
}

interface Store {
  listProjects(): Promise<Project[]>;
  putProject(p: Project): Promise<void>;
  removeProject(id: string): Promise<void>;
  /** Guarda uma referência importada: o arquivo original e a trilha de notas calculada. */
  addFile(rec: Recording, data: Uint8Array, track: PitchTrack): Promise<void>;
  list(): Promise<Recording[]>;
  add(rec: Recording, result: RecordingResult | null, track: PitchTrack): Promise<void>;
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

export function newProjectId(): string {
  return `prj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function fileName(rec: Pick<Recording, 'id' | 'fileExt'>): string {
  return `recordings/${rec.id}.${rec.fileExt ?? 'wav'}`;
}

function toBase64(data: Uint8Array): string {
  let s = '';
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---------------------------------------------------------------- app nativo

class NativeStore implements Store {
  private index: Recording[] | null = null;
  private projects: Project[] = [];
  private writing: Promise<void> = Promise.resolve();

  private async load(): Promise<Recording[]> {
    if (this.index) return this.index;
    try {
      const r = await Filesystem.readFile({ path: 'recordings/index.json', directory: Directory.Data, encoding: Encoding.UTF8 });
      const data = JSON.parse(String(r.data)) as { recordings?: Recording[]; projects?: Project[] };
      this.index = data.recordings ?? [];
      this.projects = data.projects ?? [];
    } catch {
      this.index = [];
      this.projects = [];
    }
    return this.index;
  }

  /** Grava o índice numa fila, para duas mudanças seguidas não se atropelarem. */
  private save(): Promise<void> {
    const snapshot = JSON.stringify({ v: 2, recordings: this.index ?? [], projects: this.projects });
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

  async listProjects(): Promise<Project[]> {
    await this.load();
    return [...this.projects];
  }

  async putProject(p: Project): Promise<void> {
    await this.load();
    this.projects = [p, ...this.projects.filter((x) => x.id !== p.id)];
    await this.save();
  }

  async removeProject(id: string): Promise<void> {
    await this.load();
    this.projects = this.projects.filter((x) => x.id !== id);
    await this.save();
  }

  async addFile(rec: Recording, data: Uint8Array, track: PitchTrack): Promise<void> {
    await Filesystem.writeFile({ path: fileName(rec), directory: Directory.Data, data: toBase64(data), recursive: true });
    await this.add(rec, null, track);
  }

  async add(rec: Recording, _result: RecordingResult | null, track: PitchTrack): Promise<void> {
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
    const rec = idx.find((r) => r.id === id);
    this.index = idx.filter((r) => r.id !== id);
    await this.save();
    for (const path of [fileName(rec ?? { id }), `recordings/${id}.pitch.json`]) {
      await Filesystem.deleteFile({ path, directory: Directory.Data }).catch(() => undefined);
    }
  }

  async audioUrl(id: string): Promise<string> {
    // O caminho absoluto muda entre atualizações do app no iOS: sempre pede de novo.
    const rec = (await this.load()).find((r) => r.id === id);
    const { uri } = await Filesystem.getUri({ path: fileName(rec ?? { id }), directory: Directory.Data });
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
      const req = indexedDB.open('sonata', 2);
      req.onupgradeneeded = (e) => {
        const db = req.result;
        if (e.oldVersion < 1) {
          db.createObjectStore('recordings', { keyPath: 'id' });
          db.createObjectStore('audio');
          db.createObjectStore('pitch');
        }
        if (e.oldVersion < 2) db.createObjectStore('projects', { keyPath: 'id' });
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

  async listProjects(): Promise<Project[]> {
    const all = (await this.tx<Project[]>(['projects'], 'readonly', (tx) => tx.objectStore('projects').getAll())) ?? [];
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async putProject(p: Project): Promise<void> {
    await this.tx(['projects'], 'readwrite', (tx) => {
      tx.objectStore('projects').put(p);
    });
  }

  async removeProject(id: string): Promise<void> {
    await this.tx(['projects'], 'readwrite', (tx) => {
      tx.objectStore('projects').delete(id);
    });
  }

  async addFile(rec: Recording, data: Uint8Array, track: PitchTrack): Promise<void> {
    const blob = new Blob([data as BlobPart], { type: rec.mime || 'application/octet-stream' });
    await this.put(rec, blob, track);
  }

  async add(rec: Recording, result: RecordingResult | null, track: PitchTrack): Promise<void> {
    if (!result?.blob) throw new Error('sem áudio');
    await this.put(rec, result.blob, track);
  }

  private async put(rec: Recording, blob: Blob, track: PitchTrack): Promise<void> {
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
