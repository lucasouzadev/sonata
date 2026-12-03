/**
 * Comparação de um take com a referência, nota a nota.
 *
 * 1. Segmentação: a trilha de pitch (~30 quadros por segundo) vira uma lista de notas
 *    (início, fim, nota e desvio), com filtro de mediana e corte por ataque.
 * 2. Alinhamento: as duas listas são casadas por alinhamento global (estilo
 *    Needleman-Wunsch). Tocar mais devagar ou mais rápido não é erro; cada nota da
 *    referência fica casada com uma nota do take ou marcada como "faltou", e notas a
 *    mais do take viram "sobrou".
 * 3. Resultado: acerto = nota certa até 35 cents. A nota do take é acertos / notas da
 *    referência. Ritmo é o desvio de cada ataque depois de ajustar o andamento geral
 *    (não entra na nota).
 *
 * Tudo em TypeScript puro, igual em iOS, Android e web. Quando o algoritmo mudar,
 * suba ALGO_VERSION: as análises guardadas são refeitas a partir das trilhas.
 */
import { IN_TUNE_CENTS, NEAR_CENTS, noteName, type PitchTrack } from './pitch.ts';

export const ALGO_VERSION = 1;

export interface Note {
  /** ms desde o começo da gravação. */
  start: number;
  end: number;
  /** Nota MIDI inteira. */
  pitch: number;
  /** Mediana fracionária da nota (MIDI). */
  midi: number;
  /** Desvio em cents da nota inteira (−50 a +50). */
  cents: number;
  /** Índices dos quadros [i0, i1] na trilha. */
  i0: number;
  i1: number;
}

export type NoteStatus = 'good' | 'near' | 'off' | 'wrong' | 'missed';

export interface NoteResult {
  /** Índice da nota na referência. */
  ref: number;
  /** Índice da nota no take, ou null se faltou. */
  take: number | null;
  status: NoteStatus;
  /** Desvio de afinação da nota tocada, em cents (null se faltou). */
  cents: number | null;
  /** Tocou a nota certa em outra oitava (conta como acerto). */
  octave: boolean;
  /** Ataque adiantado (−) ou atrasado (+), em ms, depois de ajustar o andamento. */
  timingMs: number | null;
}

/** Resumo guardado junto do take (o detalhe é refeito ao abrir). */
export interface AnalysisSummary {
  v: number;
  refId: string;
  /** 0 a 100: % das notas da referência acertadas. */
  score: number;
  hits: number;
  total: number;
  /** % das notas da referência acertadas e até 15 cents. */
  pctInTune: number;
  /** Desvio médio absoluto das notas acertadas, em cents. */
  avgAbsCents: number;
  /** Desvio típico (mediana absoluta) dos ataques, em ms. */
  timingMs: number | null;
}

export interface TakeAnalysis extends AnalysisSummary {
  refNotes: Note[];
  takeNotes: Note[];
  results: NoteResult[];
  /** Notas do take que não casaram com a referência. */
  extras: number[];
  /** Status de cada nota do take (para colorir a linha), na ordem de takeNotes. */
  takeStatus: (NoteStatus | 'extra')[];
  /** Deslocamento de oitavas aplicado ao take inteiro (semitons, múltiplo de 12). */
  shift: number;
  /** Pontos (tempo do take, tempo da referência) para desenhar o take sobre a referência. */
  warp: [number, number][];
}

export interface TakeError {
  /** Tempo no take, em ms (para pular até lá). */
  t: number;
  kind: 'wrong' | 'missed' | 'off' | 'early' | 'late';
  expected: string;
  played: string | null;
  cents: number | null;
  ms: number | null;
}

// ---------------------------------------------------------------- segmentação

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

/** Duração típica de um quadro da trilha, em ms. */
export function frameMs(track: PitchTrack): number {
  const d: number[] = [];
  for (let i = 1; i < Math.min(track.t.length, 400); i++) d.push(track.t[i] - track.t[i - 1]);
  const m = d.length ? median(d) : 33;
  return m > 0 ? m : 33;
}

/**
 * Converte a trilha em notas. `tuneOffset` (em semitons) é descontado antes de
 * arredondar a nota; serve para referências gravadas fora do Lá 440.
 */
export function segmentNotes(track: PitchTrack, tuneOffset = 0): Note[] {
  const n = track.m.length;
  const fm = frameMs(track);
  // Mediana de 5 quadros, só onde há nota.
  const m: (number | null)[] = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const v = track.m[i];
    if (v === null) continue;
    const win: number[] = [];
    for (let k = i - 2; k <= i + 2; k++) {
      const w = k >= 0 && k < n ? track.m[k] : null;
      if (w !== null && Math.abs(w - v) < 1.5) win.push(w);
    }
    m[i] = median(win) - tuneOffset;
  }

  const notes: Note[] = [];
  let i0 = -1;
  let vals: number[] = [];
  let center = 0;
  let gap = 0;
  const close = (endIdx: number) => {
    if (i0 < 0) return;
    const start = track.t[i0];
    const end = track.t[endIdx] + fm;
    if (vals.length >= 2 && end - start >= 60) {
      const med = median(vals);
      const pitch = Math.round(med);
      notes.push({ start, end, pitch, midi: med + tuneOffset, cents: Math.round((med - pitch) * 1000) / 10, i0, i1: endIdx });
    }
    i0 = -1;
    vals = [];
    gap = 0;
  };

  let last = -1;
  for (let i = 0; i < n; i++) {
    const v = m[i];
    if (v === null) {
      if (i0 >= 0 && ++gap > 1) close(last);
      continue;
    }
    if (i0 >= 0) {
      // Ataque: o nível sobe 6 dB ou mais depois de cair (nota repetida).
      const db = track.db[i];
      let lo = Infinity;
      for (let k = Math.max(i0, i - 3); k < i; k++) lo = Math.min(lo, track.db[k]);
      const attack = vals.length >= 4 && db - lo >= 6;
      if (Math.abs(v - center) > 0.5 || attack) close(last);
    }
    if (i0 < 0) {
      i0 = i;
      center = v;
    }
    vals.push(v);
    if (vals.length <= 5) center = median(vals);
    gap = 0;
    last = i;
  }
  close(last);
  return notes;
}

/** Desvio global de afinação de uma trilha (mediana dos cents), em semitons. */
export function tuningOffset(track: PitchTrack): number {
  const c: number[] = [];
  for (const v of track.m) if (v !== null) c.push(v - Math.round(v));
  return c.length >= 10 ? median(c) : 0;
}

// ---------------------------------------------------------------- alinhamento

const MISS = 1;

function subCost(r: Note, t: Note, shift: number): number {
  const d = Math.abs(t.pitch + shift - r.pitch);
  if (d === 0) return 0;
  if (d % 12 === 0) return 0.3;
  return d === 1 ? 0.9 : 1.15;
}

function extraCost(take: Note[], j: number): number {
  const t = take[j];
  const prev = j > 0 ? take[j - 1] : null;
  // Uma nota partida em duas (mesma nota, sem pausa) quase não custa.
  if (prev && prev.pitch === t.pitch && t.start - prev.end < 120) return 0.15;
  return 0.35 + 0.65 * Math.min(1, (t.end - t.start) / 300);
}

/** Pares (ref, take) alinhados; -1 = sem par. */
function align(ref: Note[], take: Note[], shift: number): [number, number][] {
  const R = ref.length;
  const T = take.length;
  const W = T + 1;
  const D = new Float64Array((R + 1) * W);
  const P = new Uint8Array((R + 1) * W); // 0 diag, 1 faltou (ref sem par), 2 sobrou (take sem par)
  for (let i = 1; i <= R; i++) {
    D[i * W] = i * MISS;
    P[i * W] = 1;
  }
  for (let j = 1; j <= T; j++) {
    D[j] = D[j - 1] + extraCost(take, j - 1);
    P[j] = 2;
  }
  for (let i = 1; i <= R; i++) {
    for (let j = 1; j <= T; j++) {
      const diag = D[(i - 1) * W + j - 1] + subCost(ref[i - 1], take[j - 1], shift);
      const up = D[(i - 1) * W + j] + MISS;
      const left = D[i * W + j - 1] + extraCost(take, j - 1);
      let best = diag;
      let p = 0;
      if (up < best) {
        best = up;
        p = 1;
      }
      if (left < best) {
        best = left;
        p = 2;
      }
      D[i * W + j] = best;
      P[i * W + j] = p;
    }
  }
  const out: [number, number][] = [];
  let i = R;
  let j = T;
  while (i > 0 || j > 0) {
    const p = P[i * W + j];
    if (i > 0 && j > 0 && p === 0) out.push([--i, --j]);
    else if (i > 0 && (j === 0 || p === 1)) out.push([--i, -1]);
    else out.push([-1, --j]);
  }
  return out.reverse();
}

/** Oitavas a somar no take para ficar na região da referência (voz x instrumento etc.). */
function octaveShift(ref: Note[], take: Note[]): number {
  if (!ref.length || !take.length) return 0;
  const d = median(ref.map((n) => n.pitch)) - median(take.map((n) => n.pitch));
  return 12 * Math.round(d / 12);
}

// ---------------------------------------------------------------- análise

export function analyzeTake(refId: string, refTrack: PitchTrack, takeTrack: PitchTrack): TakeAnalysis {
  const refNotes = segmentNotes(refTrack, tuningOffset(refTrack));
  const takeNotes = segmentNotes(takeTrack);
  const shift = octaveShift(refNotes, takeNotes);
  const pairs = align(refNotes, takeNotes, shift);

  const results: NoteResult[] = [];
  const extras: number[] = [];
  const takeStatus: (NoteStatus | 'extra')[] = new Array(takeNotes.length).fill('extra');
  const anchors: [number, number][] = [];
  for (const [r, k] of pairs) {
    if (r < 0) {
      extras.push(k);
      continue;
    }
    if (k < 0) {
      results.push({ ref: r, take: null, status: 'missed', cents: null, octave: false, timingMs: null });
      continue;
    }
    const tn = takeNotes[k];
    const rn = refNotes[r];
    const d = tn.pitch + shift - rn.pitch;
    const same = d % 12 === 0;
    const abs = Math.abs(tn.cents);
    const status: NoteStatus = !same ? 'wrong' : abs <= IN_TUNE_CENTS ? 'good' : abs <= NEAR_CENTS ? 'near' : 'off';
    results.push({ ref: r, take: k, status, cents: tn.cents, octave: same && d !== 0, timingMs: null });
    takeStatus[k] = status;
    anchors.push([tn.start, rn.start]);
  }

  // Ritmo: ajuste linear take -> referência pelos ataques casados; o resto é o desvio.
  if (anchors.length >= 3) {
    const xs = anchors.map((a) => a[0]);
    const ys = anchors.map((a) => a[1]);
    const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
    const my = ys.reduce((s, v) => s + v, 0) / ys.length;
    let num = 0;
    let den = 0;
    for (let i = 0; i < xs.length; i++) {
      num += (xs[i] - mx) * (ys[i] - my);
      den += (xs[i] - mx) ** 2;
    }
    const slope = den > 0 ? num / den : 1;
    if (slope > 0) {
      for (const res of results) {
        if (res.take === null) continue;
        const predicted = (refNotes[res.ref].start - my) / slope + mx;
        res.timingMs = Math.round(takeNotes[res.take].start - predicted);
      }
    }
  }

  const total = refNotes.length;
  const hitsList = results.filter((r) => r.status === 'good' || r.status === 'near');
  const good = results.filter((r) => r.status === 'good').length;
  const timings = results.filter((r) => r.timingMs !== null).map((r) => Math.abs(r.timingMs!));

  return {
    v: ALGO_VERSION,
    refId,
    score: total ? Math.round((100 * hitsList.length) / total) : 0,
    hits: hitsList.length,
    total,
    pctInTune: total ? Math.round((100 * good) / total) : 0,
    avgAbsCents: hitsList.length ? Math.round((10 * hitsList.reduce((s, r) => s + Math.abs(r.cents ?? 0), 0)) / hitsList.length) / 10 : 0,
    timingMs: timings.length >= 3 ? Math.round(median(timings)) : null,
    refNotes,
    takeNotes,
    results,
    extras,
    takeStatus,
    shift,
    warp: buildWarp(anchors, takeTrack, refTrack),
  };
}

export function summarize(a: TakeAnalysis): AnalysisSummary {
  const { v, refId, score, hits, total, pctInTune, avgAbsCents, timingMs } = a;
  return { v, refId, score, hits, total, pctInTune, avgAbsCents, timingMs };
}

function trackEnd(track: PitchTrack): number {
  return track.t.length ? track.t[track.t.length - 1] + frameMs(track) : 0;
}

/** Pontos crescentes (take, ref) que levam o tempo do take para o da referência. */
function buildWarp(anchors: [number, number][], takeTrack: PitchTrack, refTrack: PitchTrack): [number, number][] {
  const pts: [number, number][] = [[0, 0]];
  for (const [x, y] of anchors) {
    const [px, py] = pts[pts.length - 1];
    if (x > px && y > py) pts.push([x, y]);
  }
  const te = Math.max(trackEnd(takeTrack), pts[pts.length - 1][0] + 1);
  const re = Math.max(trackEnd(refTrack), pts[pts.length - 1][1] + 1);
  if (pts.length === 1) return [[0, 0], [te, re]];
  pts.push([te, re]);
  return pts;
}

/** Interpola nos pontos do warp; `inverse` vai da referência para o take. */
export function warpAt(warp: [number, number][], x: number, inverse = false): number {
  const a = inverse ? 1 : 0;
  const b = inverse ? 0 : 1;
  if (x <= warp[0][a]) return warp[0][b] + (x - warp[0][a]);
  for (let i = 1; i < warp.length; i++) {
    if (x <= warp[i][a]) {
      const f = (x - warp[i - 1][a]) / (warp[i][a] - warp[i - 1][a] || 1);
      return warp[i - 1][b] + f * (warp[i][b] - warp[i - 1][b]);
    }
  }
  const last = warp[warp.length - 1];
  return last[b] + (x - last[a]);
}

/** Erros para o ícone de alerta: nota errada, faltou, fora do tom e fora do tempo. */
export function takeErrors(a: TakeAnalysis, lateMs = 150): TakeError[] {
  const out: TakeError[] = [];
  for (const r of a.results) {
    const rn = a.refNotes[r.ref];
    const expected = noteName(rn.pitch);
    const tn = r.take === null ? null : a.takeNotes[r.take];
    const t = tn ? tn.start : Math.max(0, warpAt(a.warp, rn.start, true));
    const played = tn ? noteName(tn.pitch) : null;
    if (r.status === 'missed' || r.status === 'wrong' || r.status === 'off') {
      out.push({ t, kind: r.status, expected, played, cents: r.cents === null ? null : Math.round(r.cents), ms: null });
    } else if (r.timingMs !== null && Math.abs(r.timingMs) > lateMs) {
      out.push({ t, kind: r.timingMs > 0 ? 'late' : 'early', expected, played, cents: null, ms: Math.abs(r.timingMs) });
    }
  }
  return out.sort((x, y) => x.t - y.t);
}
