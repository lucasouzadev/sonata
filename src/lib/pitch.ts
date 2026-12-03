/**
 * Trilha de notas de uma gravação: os eventos `pitch` que chegaram enquanto gravava,
 * com o tempo relativo ao começo do arquivo. É o que a tela usa para mostrar
 * acertos e erros de afinação sem processar o áudio de novo.
 */
export interface PitchTrack {
  v: 1;
  /** ms desde o começo da gravação. */
  t: number[];
  /** Nota MIDI fracionária (2 casas) ou null em silêncio. */
  m: (number | null)[];
  /** Nível em dB (inteiro). */
  db: number[];
}

export interface PitchStats {
  /** Quadros com nota reconhecida. */
  voiced: number;
  /** % dos quadros com nota que ficaram até 15 cents da nota mais próxima. */
  pctInTune: number;
  /** Desvio médio absoluto, em cents. */
  avgAbsCents: number;
  /** Nota mais frequente, ex.: "A3". */
  topNote: string | null;
  /** Nota mais grave e mais aguda (MIDI inteiro). */
  low: number | null;
  high: number | null;
}

export const IN_TUNE_CENTS = 15;
export const NEAR_CENTS = 35;

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteName(midiInt: number): string {
  return `${NAMES[((midiInt % 12) + 12) % 12]}${Math.floor(midiInt / 12) - 1}`;
}

export function centsOff(midi: number): number {
  return (midi - Math.round(midi)) * 100;
}

export function emptyTrack(): PitchTrack {
  return { v: 1, t: [], m: [], db: [] };
}

export function pushFrame(track: PitchTrack, tMs: number, midi: number | null, rms: number): void {
  track.t.push(Math.round(tMs));
  track.m.push(midi === null ? null : Math.round(midi * 100) / 100);
  track.db.push(rms > 0 ? Math.max(-99, Math.round(20 * Math.log10(rms))) : -99);
}

/**
 * Notas isoladas de um quadro (ruído, ataque da corda) não contam: só valem
 * quadros cuja nota inteira se repete no quadro vizinho.
 */
export function computeStats(track: PitchTrack): PitchStats {
  const m = track.m;
  let voiced = 0;
  let inTune = 0;
  let sumAbs = 0;
  let low: number | null = null;
  let high: number | null = null;
  const counts = new Map<number, number>();
  for (let i = 0; i < m.length; i++) {
    const v = m[i];
    if (v === null) continue;
    const n = Math.round(v);
    const prev = i > 0 ? m[i - 1] : null;
    const next = i + 1 < m.length ? m[i + 1] : null;
    const stable = (prev !== null && Math.round(prev) === n) || (next !== null && Math.round(next) === n);
    if (!stable) continue;
    voiced++;
    const c = Math.abs(centsOff(v));
    sumAbs += c;
    if (c <= IN_TUNE_CENTS) inTune++;
    counts.set(n, (counts.get(n) ?? 0) + 1);
    low = low === null ? n : Math.min(low, n);
    high = high === null ? n : Math.max(high, n);
  }
  let top: number | null = null;
  let topCount = 0;
  for (const [n, c] of counts) {
    if (c > topCount) {
      top = n;
      topCount = c;
    }
  }
  return {
    voiced,
    pctInTune: voiced ? Math.round((inTune / voiced) * 100) : 0,
    avgAbsCents: voiced ? Math.round((sumAbs / voiced) * 10) / 10 : 0,
    topNote: top === null ? null : noteName(top),
    low,
    high,
  };
}
