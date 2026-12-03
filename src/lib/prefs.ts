/** Preferências deste aparelho (tom, escala, instrumento, Lá). Só conveniência: sem elas, valores padrão. */
import type { InstrumentId, ScaleId } from './music';

export interface Prefs {
  key: number;
  scale: ScaleId;
  instrument: InstrumentId;
  a4Hz: number;
  emitIntervalMs: number;
  ioBufferMs: number;
  sort: 'newest' | 'oldest' | 'name' | 'longest';
}

const DEFAULTS: Prefs = { key: 0, scale: 'chromatic', instrument: 'guitar', a4Hz: 440, emitIntervalMs: 33, ioBufferMs: 5, sort: 'newest' };

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem('sonata.prefs');
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    /* sem armazenamento: segue com o padrão */
  }
  return { ...DEFAULTS };
}

export function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem('sonata.prefs', JSON.stringify(p));
  } catch {
    /* idem */
  }
}
