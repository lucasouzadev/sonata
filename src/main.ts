import { Capacitor } from '@capacitor/core';
import { SonataAudio, unlockWebAudio } from 'sonata-audio';
import type { PitchEvent, TunerInfo, TunerOptions } from 'sonata-audio';

import { TunerDial } from './dial';
import { RateMeter, Series } from './stats';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

const dial = new TunerDial($<HTMLCanvasElement>('#dial'));
const btnStart = $<HTMLButtonElement>('#btn-start');
const quick = $<HTMLParagraphElement>('#quick');
const toast = $<HTMLParagraphElement>('#toast');
const sheetSettings = $<HTMLDialogElement>('#sheet-settings');
const sheetLatency = $<HTMLDialogElement>('#sheet-latency');

// ---------------------------------------------------------------- estado

const opts: Required<Pick<TunerOptions, 'a4Hz' | 'windowSize' | 'emitIntervalMs' | 'ioBufferMs'>> = {
  a4Hz: 440,
  windowSize: 2048,
  emitIntervalMs: 33,
  ioBufferMs: 5,
};

let running = false;
let startedAt = 0;
let audioState = '';
let audioDetail = '';
let info: TunerInfo | null = null;
let last: PitchEvent | null = null;

let pendingDraw: { recvPerf: number; ev: PitchEvent; bridgeMs: number } | null = null;
let silentSince = 0;
let level = 0;
const recentMidi: number[] = [];

// ---------------------------------------------------------------- medidas

const S = {
  age: new Series(),
  proc: new Series(),
  bridge: new Series(),
  draw: new Series(),
  total: new Series(),
};
const events = new RateMeter();
const frames = new RateMeter();
let frameIntervalAvg = 16.7;

function resetStats() {
  Object.values(S).forEach((s) => s.reset());
  events.reset();
}

// ---------------------------------------------------------------- plugin

SonataAudio.addListener('pitch', (ev) => {
  const recvPerf = performance.now();
  const bridgeMs = Date.now() - ev.emitEpochMs;
  events.tick(recvPerf);
  S.age.push(ev.audioAgeMs);
  S.proc.push(ev.procMs);
  S.bridge.push(bridgeMs);
  last = ev;
  // Nível em escala de dB: -60 dB (silêncio) a 0 dB (máximo).
  level = ev.rms > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(ev.rms) + 60) / 60)) : 0;
  if (ev.hz !== null) {
    recentMidi.push(ev.midi);
    if (recentMidi.length > 3) recentMidi.shift();
    silentSince = 0;
  } else if (!silentSince) {
    silentSince = recvPerf;
  }
  pendingDraw = { recvPerf, ev, bridgeMs };
});

SonataAudio.addListener('audio', (a) => {
  audioState = a.state;
  if (a.detail) audioDetail = a.detail;
  if (a.info && running) info = a.info;
});

SonataAudio.addListener('state', (st) => {
  setRunning(st.running);
  if (!st.running && st.reason === 'background') showToast('Pausei o microfone porque o app saiu da tela.');
  if (!st.running && st.reason === 'interruption') showToast('O sistema interrompeu o áudio (ligação, alarme...).');
  if (!st.running && st.reason === 'error') showToast(`Erro no áudio: ${st.message ?? ''}`);
});

function setRunning(v: boolean) {
  running = v;
  btnStart.textContent = v ? 'Parar' : 'Iniciar';
  if (!v) {
    last = null;
    recentMidi.length = 0;
  }
}

async function start() {
  try {
    btnStart.disabled = true;
    resetStats();
    audioDetail = '';
    info = await SonataAudio.startTuner({ ...opts });
    startedAt = performance.now();
    setRunning(true);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    showToast(msg.includes('negada') || msg.toLowerCase().includes('denied') || msg.includes('NotAllowed')
      ? 'Sem permissão de microfone. Libere nos Ajustes do aparelho.'
      : `Não consegui iniciar: ${msg}`);
    setRunning(false);
  } finally {
    btnStart.disabled = false;
  }
}

async function stop() {
  await SonataAudio.stopTuner();
  setRunning(false);
}

btnStart.addEventListener('click', () => {
  if (running) return void stop();
  // Tem que ser no próprio toque, antes de qualquer await (Safari do iPhone).
  unlockWebAudio();
  void start();
});

// Se o Safari pausar o áudio (ligação, outra aba), qualquer toque na tela retoma.
document.addEventListener('pointerdown', () => {
  if (running) unlockWebAudio();
});

async function restartIfRunning() {
  if (running) {
    await SonataAudio.stopTuner();
    await start();
  }
}

// ---------------------------------------------------------------- desenho

let prevFrame = performance.now();

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

function loop(now: number) {
  const dt = now - prevFrame;
  prevFrame = now;
  frames.tick(now);
  if (dt > 0 && dt < 100) frameIntervalAvg += (dt - frameIntervalAvg) * 0.05;

  // Some com a nota depois de 250 ms de silêncio, para não piscar entre notas.
  const showing = last !== null && (last.hz !== null || (silentSince && now - silentSince < 250)) && recentMidi.length > 0;
  const midi = showing ? median(recentMidi) : null;
  dial.step(midi, dt);
  const shownCents = midi !== null ? (midi - Math.round(midi)) * 100 : 0;
  const noteIdx = midi !== null ? ((Math.round(midi) % 12) + 12) % 12 : 0;
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  dial.draw({
    midi,
    hz: midi !== null ? opts.a4Hz * Math.pow(2, (midi - 69) / 12) : null,
    cents: shownCents,
    note: NAMES[noteIdx],
    octave: midi !== null ? Math.floor(Math.round(midi) / 12) - 1 : 0,
    level: running ? level : 0,
    running,
  });

  // Tempo do evento recebido até ele estar desenhado (o quadro aparece no próximo vsync).
  if (pendingDraw) {
    const drawMs = performance.now() - pendingDraw.recvPerf;
    S.draw.push(drawMs);
    const ev = pendingDraw.ev;
    if (info && ev.audioAgeMs !== null) {
      const halfWindow = (info.windowSize / info.sampleRate) * 500;
      S.total.push(halfWindow + ev.audioAgeMs + pendingDraw.bridgeMs + drawMs + frameIntervalAvg);
    }
    pendingDraw = null;
  }

  quick.textContent = running ? quickLine(now) : '';
  if (sheetLatency.open) renderLatency();
  requestAnimationFrame(loop);
}

window.addEventListener('resize', () => dial.resize());
requestAnimationFrame(loop);

/** Linha curta embaixo do mostrador: mostra se o microfone está chegando. */
function quickLine(now: number): string {
  const stale = !last || now - events.lastAt > 1500;
  if (stale) {
    if (now - startedAt < 1500) return 'Ligando o microfone…';
    if (audioState && audioState !== 'running') return `Áudio pausado pelo navegador. Toque na tela para retomar. (${audioDetail})`;
    return `Nenhum som chegou ainda. Diagnóstico: ${audioDetail || 'sem dados'}`;
  }
  const db = last && last.rms > 0 ? Math.round(20 * Math.log10(last.rms)) : -99;
  return `Microfone ${Math.max(-99, db)} dB · ${events.rate} ev/s · total ≈ ${fmt(S.total.percentile(50))} ms`;
}

// ---------------------------------------------------------------- latência

function fmt(v: number | null, digits = 1): string {
  return v === null ? '–' : v.toFixed(digits).replace('.', ',');
}

let lastLatencyRender = 0;
function renderLatency() {
  const now = performance.now();
  if (now - lastLatencyRender < 250) return;
  lastLatencyRender = now;
  const halfWindow = info ? (info.windowSize / info.sampleRate) * 500 : null;
  const platform = info?.platform ?? Capacitor.getPlatform();
  const rows: [string, number | null, number | null, string?][] = [
    ['Metade da janela de análise', halfWindow, halfWindow],
    [
      platform === 'android' ? 'Microfone → evento (nativo)' : 'Áudio → evento (nativo)',
      S.age.percentile(50),
      S.age.percentile(95),
    ],
    ['  só a detecção', S.proc.percentile(50), S.proc.percentile(95), 'sub'],
    ['Ponte nativo → JS', S.bridge.percentile(50), S.bridge.percentile(95)],
    ['JS → desenhado', S.draw.percentile(50), S.draw.percentile(95)],
    ['Até a tela (1 quadro)', frameIntervalAvg, frameIntervalAvg],
  ];
  const html = [
    '<span class="h"></span><span class="h num">p50 ms</span><span class="h num">p95 ms</span>',
    ...rows.map(
      ([label, a, b, cls]) =>
        `<span class="${cls ?? ''}">${label.trim()}</span><span class="num ${cls ?? ''}">${fmt(a)}</span><span class="num ${cls ?? ''}">${fmt(b)}</span>`,
    ),
    `<span class="total">Total estimado</span><span class="num total">${fmt(S.total.percentile(50))}</span><span class="num total">${fmt(S.total.percentile(95))}</span>`,
  ];
  $('#lat-table').innerHTML = html.join('');

  const hw = info?.hwInputLatencyMs;
  const notes: string[] = [];
  if (info) {
    notes.push(
      `${platform} · ${info.sampleRate} Hz · janela ${info.windowSize} · evento a cada ${info.emitSamples} amostras · buffer ${info.bufferFrames ?? '?'} amostras · fonte ${info.source}`,
    );
  }
  notes.push(`${events.rate} eventos/s · ${frames.rate} fps · ${S.total.count} medidas`);
  if (platform === 'ios' && hw != null) {
    notes.push(`Latência de entrada informada pelo iOS: ${fmt(hw)} ms. Pode já estar dentro de "Áudio → evento"; confira com o teste da filmagem no README.`);
  }
  if (platform === 'android') notes.push('No Android o carimbo do AudioRecord já inclui o caminho do microfone até o app.');
  if (platform === 'web') notes.push('Na web a idade do áudio é aproximada e não inclui o microfone; a ponte é quase zero porque não há código nativo.');
  if (S.age.count === 0 && running) notes.push('Ainda sem medidas: toque uma nota.');
  $('#lat-info').innerHTML = notes.map((n) => `<div>${n}</div>`).join('');
}

function summary() {
  const p = (s: Series) => ({ p50: s.percentile(50), p95: s.percentile(95), n: s.count });
  return {
    when: new Date().toISOString(),
    platform: info?.platform ?? Capacitor.getPlatform(),
    userAgent: navigator.userAgent,
    audio: audioDetail || null,
    info,
    options: opts,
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

// Também vai para o console (Xcode / Logcat / navegador) a cada 5 s.
setInterval(() => {
  if (running && S.total.count > 0) console.log('[sonata-latencia]', JSON.stringify(summary()));
}, 5000);

$('#btn-reset').addEventListener('click', () => resetStats());
$('#btn-copy').addEventListener('click', async () => {
  const text = JSON.stringify(summary(), null, 2);
  console.log('[sonata-latencia]', text);
  try {
    await navigator.clipboard.writeText(text);
    showToast('Resultado copiado.');
  } catch {
    showToast('Não deu para copiar aqui; o resultado foi para o console.');
  }
});

// ---------------------------------------------------------------- ajustes

function syncSettingsUI() {
  $('#a4-out').textContent = `${opts.a4Hz} Hz`;
  document.querySelectorAll<HTMLElement>('.seg').forEach((seg) => {
    const key = seg.dataset.key as keyof typeof opts;
    seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(Number(b.dataset.v) === opts[key]));
    });
  });
  $('#row-iobuf').hidden = Capacitor.getPlatform() !== 'ios';
}

document.querySelectorAll<HTMLButtonElement>('[data-a4]').forEach((b) =>
  b.addEventListener('click', () => {
    opts.a4Hz = Math.min(466, Math.max(415, opts.a4Hz + Number(b.dataset.a4)));
    syncSettingsUI();
    restartIfRunning();
  }),
);

document.querySelectorAll<HTMLElement>('.seg').forEach((seg) =>
  seg.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const key = seg.dataset.key as keyof typeof opts;
    (opts as Record<string, number>)[key] = Number(b.dataset.v);
    syncSettingsUI();
    restartIfRunning();
  }),
);

$('#btn-settings').addEventListener('click', () => {
  syncSettingsUI();
  sheetSettings.showModal();
});
$('#btn-latency').addEventListener('click', () => {
  lastLatencyRender = 0;
  renderLatency();
  sheetLatency.showModal();
});

// Fechar: botão, toque fora do sheet ou arrastar para baixo.
for (const sheet of [sheetSettings, sheetLatency]) {
  sheet.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => sheet.close()));
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) sheet.close();
  });
  let y0 = 0;
  sheet.addEventListener('touchstart', (e) => (y0 = e.touches[0].clientY), { passive: true });
  sheet.addEventListener(
    'touchend',
    (e) => {
      const body = sheet.querySelector('.sheet-body') as HTMLElement;
      if (e.changedTouches[0].clientY - y0 > 80 && body.scrollTop <= 0) sheet.close();
    },
    { passive: true },
  );
}

let toastTimer = 0;
function showToast(text: string) {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.hidden = true), 3500);
}

syncSettingsUI();
