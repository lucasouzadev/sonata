/**
 * Referência importada: um arquivo do aparelho ou um link direto para um arquivo de
 * áudio. O áudio é decodificado pela própria WebView (decodeAudioData) e as notas são
 * detectadas num Web Worker com o mesmo detector do afinador.
 *
 * O doc de arquitetura previa um analyzeFile nativo; fazer em TypeScript dá o mesmo
 * resultado nas três plataformas sem mexer nos plugins Swift e Kotlin.
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';

import type { DetectMessage, DetectRequest } from './detect.worker';
import DetectWorker from './detect.worker?worker';
import type { PitchTrack } from './pitch';

export const MAX_IMPORT_BYTES = 60 * 1024 * 1024;

export interface ImportedAudio {
  data: Uint8Array;
  mime: string;
  ext: string;
  /** Nome sugerido (do arquivo ou do link), sem extensão. */
  name: string;
  sourceUrl?: string;
}

export class ImportError extends Error {
  constructor(
    public code: 'page' | 'badUrl' | 'blocked' | 'http' | 'notAudio' | 'tooBig' | 'decode' | 'empty',
    detail = '',
  ) {
    super(detail || code);
  }
}

const EXT_BY_MIME: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/webm': 'webm',
  'video/mp4': 'mp4',
};
const AUDIO_EXTS = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac', 'webm', 'mp4', 'caf', 'aif', 'aiff'];

/** Sites de vídeo e streaming: o link é de uma página, não de um arquivo. */
const PAGE_HOSTS = ['youtube.com', 'youtu.be', 'instagram.com', 'tiktok.com', 'spotify.com', 'soundcloud.com', 'facebook.com', 'music.apple.com', 'deezer.com', 'vimeo.com'];

function splitName(path: string): { base: string; ext: string } {
  const last = decodeURIComponent(path.split('/').pop() ?? '').trim();
  const dot = last.lastIndexOf('.');
  if (dot <= 0) return { base: last, ext: '' };
  return { base: last.slice(0, dot), ext: last.slice(dot + 1).toLowerCase() };
}

function pickExt(mime: string, nameExt: string): string {
  const m = mime.split(';')[0].trim().toLowerCase();
  if (AUDIO_EXTS.includes(nameExt)) return nameExt;
  return EXT_BY_MIME[m] ?? (nameExt || 'audio');
}

export function checkLink(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ImportError('badUrl');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ImportError('badUrl');
  const host = url.hostname.toLowerCase();
  if (PAGE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) throw new ImportError('page');
  return url;
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Baixa o arquivo de um link direto. No app nativo passa pelo CapacitorHttp, sem a trava de CORS do navegador. */
export async function fetchLink(raw: string): Promise<ImportedAudio> {
  const url = checkLink(raw);
  const { base, ext: nameExt } = splitName(url.pathname);
  let data: Uint8Array;
  let mime = '';
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({ url: url.href, method: 'GET', responseType: 'blob', connectTimeout: 20000, readTimeout: 60000 });
    if (res.status >= 400) throw new ImportError('http', String(res.status));
    const headers = Object.fromEntries(Object.entries(res.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
    mime = headers['content-type'] ?? '';
    if (typeof res.data !== 'string') throw new ImportError('notAudio');
    data = fromBase64(res.data);
  } else {
    let res: Response;
    try {
      res = await fetch(url.href);
    } catch {
      throw new ImportError('blocked');
    }
    if (!res.ok) throw new ImportError('http', String(res.status));
    mime = res.headers.get('content-type') ?? '';
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > MAX_IMPORT_BYTES) throw new ImportError('tooBig');
    data = new Uint8Array(await res.arrayBuffer());
  }
  if (/^text\/html|^application\/json/i.test(mime)) throw new ImportError('page');
  if (data.length > MAX_IMPORT_BYTES) throw new ImportError('tooBig');
  if (data.length < 1000) throw new ImportError('empty');
  return { data, mime: mime.split(';')[0] || 'application/octet-stream', ext: pickExt(mime, nameExt), name: base || url.hostname, sourceUrl: url.href };
}

export async function readFile(file: File): Promise<ImportedAudio> {
  if (file.size > MAX_IMPORT_BYTES) throw new ImportError('tooBig');
  const { base, ext } = splitName(file.name);
  const data = new Uint8Array(await file.arrayBuffer());
  if (data.length < 1000) throw new ImportError('empty');
  return { data, mime: file.type || 'application/octet-stream', ext: pickExt(file.type, ext), name: base || file.name };
}

export interface Detected {
  track: PitchTrack;
  durationMs: number;
  sampleRate: number;
}

/** Decodifica o áudio e detecta as notas. `onProgress` vai de 0 a 1. */
export async function decodeAndDetect(
  audio: ImportedAudio,
  opts: { a4Hz: number; windowSize: 2048 | 4096; onProgress?: (p: number) => void },
): Promise<Detected> {
  const sampleRate = 44100;
  let buf: AudioBuffer;
  try {
    // OfflineAudioContext decodifica sem precisar de toque e já reamostra para 44,1 kHz.
    const ctx = new OfflineAudioContext(1, 1, sampleRate);
    buf = await ctx.decodeAudioData(audio.data.slice().buffer as ArrayBuffer);
  } catch {
    throw new ImportError('decode');
  }
  if (buf.duration < 0.5) throw new ImportError('empty');
  // Mistura os canais em mono.
  const mono = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / buf.numberOfChannels;
  }
  const track = await new Promise<PitchTrack>((resolve, reject) => {
    const w = new DetectWorker();
    w.onmessage = (e: MessageEvent<DetectMessage>) => {
      const m = e.data;
      if ('progress' in m) opts.onProgress?.(m.progress);
      else {
        w.terminate();
        if ('track' in m) resolve(m.track);
        else reject(new ImportError('decode', m.error));
      }
    };
    w.onerror = (e) => {
      w.terminate();
      reject(new ImportError('decode', e.message));
    };
    const req: DetectRequest = { samples: mono, sampleRate: buf.sampleRate, a4Hz: opts.a4Hz, windowSize: opts.windowSize, minConfidence: 0.7, emitMs: 33 };
    w.postMessage(req, [mono.buffer]);
  });
  opts.onProgress?.(1);
  return { track, durationMs: Math.round(buf.duration * 1000), sampleRate: buf.sampleRate };
}
