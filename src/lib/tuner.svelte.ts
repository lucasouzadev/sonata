/**
 * Estado do afinador e da gravação, compartilhado pelas telas.
 *
 * Os eventos `pitch` chegam ~30 vezes por segundo: o que muda a cada evento fica em
 * `live` (fora do sistema reativo) e é lido pelo laço de desenho. Só mudanças de
 * estado (ligado, gravando, ajustes) passam pelo `$state`.
 */
import { Capacitor } from '@capacitor/core';
import { pause as pausePlayer } from './player.svelte';
import { SonataAudio, unlockWebAudio } from 'sonata-audio';
import type { PitchEvent, RecordingResult, TunerInfo } from 'sonata-audio';

import { RateMeter, Series } from '../stats';
import { t } from './i18n';
import { captureError } from './observability/sentry';
import { newRecordingId } from './library';
import { INSTRUMENTS, tuneClass } from './music';
import { centsOff, emptyTrack, noteName, pushFrame, type PitchTrack } from './pitch';
import { loadPrefs, savePrefs, type Prefs } from './prefs';

export const prefs: Prefs = $state(loadPrefs());

export const tuner = $state({
  running: false,
  starting: false,
  recording: false,
  recStartPerf: 0,
  startedAt: 0,
  info: null as TunerInfo | null,
  audioState: '',
  audioDetail: '',
  /** Quadros fora do tom (vermelho) desde que o microfone ligou: acende o alerta. */
  offCount: 0,
});

export interface Ended {
  result: RecordingResult;
  track: PitchTrack;
  auto: boolean;
  meta: { key: number; scale: string; instrument: string; a4Hz: number };
}

const hooks: { ended?: (e: Ended) => void | Promise<void>; notify?: (text: string) => void } = {};
export function setTunerHooks(h: typeof hooks): void {
  Object.assign(hooks, h);
}

/** Dados de alta frequência, lidos pelo laço de desenho. */
export const live = {
  last: null as PitchEvent | null,
  level: 0,
  recentMidi: [] as number[],
  silentSince: 0,
  /** Últimos níveis (0 a 1), para a onda no centro da roda. */
  wave: new Float32Array(48),
  waveAt: 0,
};

/** Erros por nota desde que o microfone ligou (alerta da tela de gravação). */
export const sessionErrors = new Map<number, { off: number; near: number; sumAbs: number; n: number }>();

// ---------------------------------------------------------------- medidas de latência

export const S = { age: new Series(), proc: new Series(), bridge: new Series(), draw: new Series(), total: new Series() };
export const events = new RateMeter();
export const frames = new RateMeter();
let frameIntervalAvg = 16.7;
let pendingDraw: { recvPerf: number; ev: PitchEvent; bridgeMs: number } | null = null;

export function resetStats(): void {
  Object.values(S).forEach((s) => s.reset());
  events.reset();
}

// ---------------------------------------------------------------- plugin

let rec: { id: string; startT: number; track: PitchTrack; meta: Ended['meta'] } | null = null;
let finishing: Promise<Ended | null> | null = null;
let lastAutoEndAt = -1e9;
let wantRunning = false;
let listening = false;

export function windowSize(): 2048 | 4096 {
  return INSTRUMENTS.find((i) => i.id === prefs.instrument)?.window ?? 2048;
}

export function initTuner(): void {
  if (listening) return;
  listening = true;
  void SonataAudio.addListener('pitch', onPitch);
  void SonataAudio.addListener('audio', (a) => {
    tuner.audioState = a.state;
    if (a.detail) tuner.audioDetail = a.detail;
    if (a.info && tuner.running) tuner.info = a.info;
  });
  void SonataAudio.addListener('state', (st) => {
    if (st.running) return;
    tuner.running = false;
    clearLive();
    const recordingNow = rec !== null;
    if (recordingNow) {
      // O plugin fecha o arquivo sozinho; se o aviso de gravação não vier, busca o resultado.
      setTimeout(() => {
        if (rec) void finishRecording(true);
      }, 400);
    }
    if (recordingNow || performance.now() - lastAutoEndAt < 2000) return;
    if (st.reason === 'background') hooks.notify?.(t('pausedBackground'));
    else if (st.reason === 'interruption') hooks.notify?.(t('interrupted'));
    else if (st.reason === 'error') hooks.notify?.(t('audioError', { msg: st.message ?? '' }));
  });
  void SonataAudio.addListener('recording', (e) => {
    if (!e.recording && rec && e.id === rec.id) void finishRecording(true);
  });
  // Se o Safari pausar o áudio (ligação, outra aba), qualquer toque na tela retoma.
  document.addEventListener('pointerdown', () => {
    if (tuner.running) unlockWebAudio();
  });
  // Resumo de latência no console (Xcode / navegador) a cada 5 s. No Android o registro
  // do Capacitor está desligado (capacitor.config.ts); lá a latência fica em Ajustes.
  setInterval(() => {
    if (tuner.running && S.total.count > 0) console.log('[sonata-latencia]', JSON.stringify(summary()));
  }, 5000);
}

function onPitch(ev: PitchEvent): void {
  const recvPerf = performance.now();
  const bridgeMs = Date.now() - ev.emitEpochMs;
  events.tick(recvPerf);
  S.age.push(ev.audioAgeMs);
  S.proc.push(ev.procMs);
  S.bridge.push(bridgeMs);
  live.last = ev;
  // Nível em escala de dB: -60 dB (silêncio) a 0 dB (máximo).
  live.level = ev.rms > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(ev.rms) + 60) / 60)) : 0;
  if (ev.hz !== null) {
    live.recentMidi.push(ev.midi);
    if (live.recentMidi.length > 3) live.recentMidi.shift();
    live.silentSince = 0;
    countError(ev.midi);
  } else if (!live.silentSince) {
    live.silentSince = recvPerf;
  }
  if (rec && ev.t >= rec.startT) pushFrame(rec.track, ev.t - rec.startT, ev.hz === null ? null : ev.midi, ev.rms);
  pendingDraw = { recvPerf, ev, bridgeMs };
}

function countError(midi: number): void {
  const n = Math.round(midi);
  const c = Math.abs(centsOff(midi));
  const cls = tuneClass(c);
  let e = sessionErrors.get(n);
  if (!e) sessionErrors.set(n, (e = { off: 0, near: 0, sumAbs: 0, n: 0 }));
  e.n++;
  e.sumAbs += c;
  if (cls === 'off') {
    e.off++;
    tuner.offCount++;
  } else if (cls === 'near') e.near++;
}

function clearLive(): void {
  live.last = null;
  live.recentMidi.length = 0;
  live.level = 0;
}

export async function startTuner(): Promise<boolean> {
  // O microfone vai abrir: a gravação do mini player não toca por cima.
  pausePlayer();
  wantRunning = true;
  if (tuner.running) return true;
  if (tuner.starting) return false;
  tuner.starting = true;
  resetStats();
  tuner.audioDetail = '';
  try {
    const info = await SonataAudio.startTuner({
      a4Hz: prefs.a4Hz,
      windowSize: windowSize(),
      emitIntervalMs: prefs.emitIntervalMs,
      ioBufferMs: prefs.ioBufferMs,
    });
    if (!wantRunning) {
      await SonataAudio.stopTuner();
      return false;
    }
    tuner.info = info;
    tuner.startedAt = performance.now();
    tuner.running = true;
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const denied = msg.includes('negada') || msg.toLowerCase().includes('denied') || msg.includes('NotAllowed');
    const unavailable = /NotFound|device not found|no.*microphone/i.test(msg);
    // Permission and missing microphone are the person's choice or hardware, not bugs.
    if (!denied && !unavailable) captureError('tuner_start_failed', e);
    hooks.notify?.(denied ? t('noPermission') : unavailable ? t('micUnavailable') : t('cantStart', { msg }));
    tuner.running = false;
    return false;
  } finally {
    tuner.starting = false;
  }
}

export async function stopTuner(): Promise<void> {
  wantRunning = false;
  if (rec) await finishRecording(true);
  if (!tuner.running) return;
  tuner.running = false;
  clearLive();
  await SonataAudio.stopTuner().catch(() => undefined);
}

/** Aplica ajustes novos: guarda e, se o microfone estiver ligado (sem gravar), religa. */
export async function applyPrefs(): Promise<void> {
  savePrefs({ ...prefs });
  if (tuner.running && !rec) {
    await SonataAudio.stopTuner().catch(() => undefined);
    tuner.running = false;
    await startTuner();
  }
}

export async function startRecording(): Promise<boolean> {
  if (rec || finishing) return false;
  if (!tuner.running && !(await startTuner())) return false;
  const id = newRecordingId();
  try {
    const s = await SonataAudio.startRecording({ id });
    rec = {
      id,
      startT: s.startT,
      track: emptyTrack(),
      meta: { key: prefs.key, scale: prefs.scale, instrument: prefs.instrument, a4Hz: prefs.a4Hz },
    };
    tuner.recording = true;
    tuner.recStartPerf = performance.now();
    return true;
  } catch (e) {
    hooks.notify?.(t('cantStart', { msg: e instanceof Error ? e.message : String(e) }));
    return false;
  }
}

export function stopRecording(): Promise<Ended | null> {
  return finishRecording(false);
}

function finishRecording(auto: boolean): Promise<Ended | null> {
  if (finishing) return finishing;
  const cur = rec;
  if (!cur) return Promise.resolve(null);
  rec = null;
  tuner.recording = false;
  if (auto) lastAutoEndAt = performance.now();
  finishing = (async () => {
    try {
      const result = await SonataAudio.stopRecording();
      const ended: Ended = { result, track: cur.track, auto, meta: cur.meta };
      await hooks.ended?.(ended);
      return ended;
    } catch (e) {
      hooks.notify?.(t('saveFailed', { msg: e instanceof Error ? e.message : String(e) }));
      return null;
    } finally {
      finishing = null;
    }
  })();
  return finishing;
}

// ---------------------------------------------------------------- desenho

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

/** Nota exibida agora (mediana dos 3 últimos eventos), ou null. Some depois de 250 ms de silêncio. */
export function shownMidi(now: number): number | null {
  const l = live.last;
  const showing = l !== null && (l.hz !== null || (live.silentSince && now - live.silentSince < 250)) && live.recentMidi.length > 0;
  return showing ? median(live.recentMidi) : null;
}

/** Chamado a cada quadro pela tela: mede o quadro e o tempo até desenhar. */
export function frameTick(now: number, dt: number): void {
  frames.tick(now);
  if (dt > 0 && dt < 100) frameIntervalAvg += (dt - frameIntervalAvg) * 0.05;
  // Onda: um ponto novo a cada ~45 ms.
  if (now - live.waveAt > 45) {
    live.waveAt = now;
    live.wave.copyWithin(0, 1);
    live.wave[live.wave.length - 1] = tuner.running ? live.level : 0;
  }
}

export function afterDraw(): void {
  if (!pendingDraw) return;
  const drawMs = performance.now() - pendingDraw.recvPerf;
  S.draw.push(drawMs);
  const ev = pendingDraw.ev;
  const info = tuner.info;
  if (info && ev.audioAgeMs !== null) {
    const halfWindow = (info.windowSize / info.sampleRate) * 500;
    S.total.push(halfWindow + ev.audioAgeMs + pendingDraw.bridgeMs + drawMs + frameIntervalAvg);
  }
  pendingDraw = null;
}

/** Linha curta embaixo da roda: mostra se o microfone está chegando. */
export function statusLine(now: number): string {
  if (!tuner.running) return tuner.starting ? t('startingMic') : t('micOff');
  const stale = !live.last || now - events.lastAt > 1500;
  if (stale) {
    if (now - tuner.startedAt < 1500) return t('startingMic');
    if (tuner.audioState && tuner.audioState !== 'running') return t('paused');
    return t('noSound', { detail: tuner.audioDetail });
  }
  const l = live.last;
  if (l && l.hz === null) return t('playNote');
  const db = l && l.rms > 0 ? Math.round(20 * Math.log10(l.rms)) : -99;
  return `${t('micLine', { db: Math.max(-99, db) })} · ${events.rate} ev/s`;
}

export function noteLabel(midi: number): string {
  return noteName(Math.round(midi));
}

// ---------------------------------------------------------------- latência

export function fmt(v: number | null, digits = 1): string {
  return v === null ? '–' : v.toFixed(digits).replace('.', ',');
}

export function latencyRows(): { label: string; p50: number | null; p95: number | null; cls?: string }[] {
  const info = tuner.info;
  const halfWindow = info ? (info.windowSize / info.sampleRate) * 500 : null;
  const platform = info?.platform ?? Capacitor.getPlatform();
  return [
    { label: 'Metade da janela de análise', p50: halfWindow, p95: halfWindow },
    { label: platform === 'android' ? 'Microfone → evento (nativo)' : 'Áudio → evento (nativo)', p50: S.age.percentile(50), p95: S.age.percentile(95) },
    { label: 'só a detecção', p50: S.proc.percentile(50), p95: S.proc.percentile(95), cls: 'sub' },
    { label: 'Ponte nativo → JS', p50: S.bridge.percentile(50), p95: S.bridge.percentile(95) },
    { label: 'JS → desenhado', p50: S.draw.percentile(50), p95: S.draw.percentile(95) },
    { label: 'Até a tela (1 quadro)', p50: frameIntervalAvg, p95: frameIntervalAvg },
    { label: 'Total estimado', p50: S.total.percentile(50), p95: S.total.percentile(95), cls: 'total' },
  ];
}

export function latencyNotes(): string[] {
  const info = tuner.info;
  const platform = info?.platform ?? Capacitor.getPlatform();
  const notes: string[] = [];
  if (info) {
    notes.push(
      `${platform} · ${info.sampleRate} Hz · janela ${info.windowSize} · evento a cada ${info.emitSamples} amostras · buffer ${info.bufferFrames ?? '?'} amostras · fonte ${info.source}`,
    );
  }
  notes.push(`${events.rate} eventos/s · ${frames.rate} fps · ${S.total.count} medidas`);
  if (platform === 'ios' && info?.hwInputLatencyMs != null) notes.push(`Latência de entrada informada pelo iOS: ${fmt(info.hwInputLatencyMs)} ms.`);
  if (platform === 'web') notes.push('Na web a idade do áudio é aproximada e não inclui o microfone.');
  return notes;
}

export function summary(): Record<string, unknown> {
  const p = (s: Series) => ({ p50: s.percentile(50), p95: s.percentile(95), n: s.count });
  const info = tuner.info;
  const last = live.last;
  return {
    when: new Date().toISOString(),
    platform: info?.platform ?? Capacitor.getPlatform(),
    userAgent: navigator.userAgent,
    audio: tuner.audioDetail || null,
    info,
    options: { ...prefs, windowSize: windowSize() },
    halfWindowMs: info ? (info.windowSize / info.sampleRate) * 500 : null,
    audioToEventMs: p(S.age),
    detectionMs: p(S.proc),
    bridgeMs: p(S.bridge),
    jsToDrawnMs: p(S.draw),
    frameMs: frameIntervalAvg,
    totalEstimatedMs: p(S.total),
    lastPitch: last && last.hz !== null ? { note: `${last.note}${last.octave}`, cents: Math.round(last.cents * 10) / 10, hz: Math.round(last.hz * 10) / 10 } : null,
    eventsPerSecond: events.rate,
    fps: frames.rate,
  };
}
