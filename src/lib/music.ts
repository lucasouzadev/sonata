/** Tom, escala e instrumento escolhidos na tela de gravação. */
import type { TextKey } from './i18n';

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Ordem da roda, como na referência: Lá no topo, em sentido horário. */
export const WHEEL = [9, 10, 11, 0, 1, 2, 3, 4, 5, 6, 7, 8];

export type ScaleId = 'chromatic' | 'major' | 'minor' | 'pentaMajor' | 'pentaMinor';
export const SCALES: { id: ScaleId; label: TextKey; steps: number[] }[] = [
  { id: 'chromatic', label: 'scaleChromatic', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  { id: 'major', label: 'scaleMajor', steps: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'minor', label: 'scaleMinor', steps: [0, 2, 3, 5, 7, 8, 10] },
  { id: 'pentaMajor', label: 'scalePentaMajor', steps: [0, 2, 4, 7, 9] },
  { id: 'pentaMinor', label: 'scalePentaMinor', steps: [0, 3, 5, 7, 10] },
];

export type InstrumentId = 'guitar' | 'bass' | 'voice' | 'piano' | 'other';
/** A janela de análise segue o instrumento: o baixo precisa de 4096 para o Mi grave. */
export const INSTRUMENTS: { id: InstrumentId; label: TextKey; window: 2048 | 4096 }[] = [
  { id: 'guitar', label: 'instGuitar', window: 2048 },
  { id: 'bass', label: 'instBass', window: 4096 },
  { id: 'voice', label: 'instVoice', window: 2048 },
  { id: 'piano', label: 'instPiano', window: 2048 },
  { id: 'other', label: 'instOther', window: 2048 },
];

export function inScale(pc: number, key: number, scale: ScaleId): boolean {
  const s = SCALES.find((x) => x.id === scale) ?? SCALES[0];
  return s.steps.includes((((pc - key) % 12) + 12) % 12);
}

/** Cor da afinação pelo desvio: verde até 15 cents, amarelo até 35, vermelho além. */
export function tuneClass(absCents: number): 'good' | 'near' | 'off' {
  return absCents <= 15 ? 'good' : absCents <= 35 ? 'near' : 'off';
}

export const TUNE_COLORS = { good: '#1f9a58', near: '#d99a12', off: '#d6453d' } as const;
