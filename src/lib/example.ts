/** Sons do projeto de exemplo: uma escala de Dó gerada na hora, sem arquivo no pacote. */
import { encodeWav } from '../../plugins/sonata-audio/src/wav';
import type { ImportedAudio } from './importAudio';

/** Uma nota tocada: quando começa (em tempos), a altura e o desvio em cents. */
interface Played {
  at: number;
  midi: number;
  cents?: number;
}

const RATE = 44100;
const BEAT_S = 0.6;
const NOTE_S = 0.48;
const SCALE = [60, 62, 64, 65, 67, 69, 71, 72];

async function render(notes: Played[], name: string): Promise<ImportedAudio> {
  const out = new Float32Array(Math.round((SCALE.length * BEAT_S + 0.6) * RATE));
  for (const n of notes) {
    const hz = 440 * 2 ** ((n.midi + (n.cents ?? 0) / 100 - 69) / 12);
    const start = Math.round((0.3 + n.at * BEAT_S) * RATE);
    const len = Math.round(NOTE_S * RATE);
    for (let i = 0; i < len && start + i < out.length; i++) {
      const time = i / RATE;
      // Ataque rápido, queda suave e fim sem estalo, como uma corda.
      const env = Math.min(1, i / 300, (len - i) / 900) * Math.exp(-1.6 * time);
      let v = 0;
      for (let k = 1; k <= 4; k++) v += Math.sin(2 * Math.PI * hz * k * time) / (k * k);
      out[start + i] += 0.4 * env * v;
    }
  }
  return { data: new Uint8Array(await encodeWav([out], RATE).arrayBuffer()), mime: 'audio/wav', ext: 'wav', name };
}

const right = (): Played[] => SCALE.map((midi, at) => ({ at, midi }));

export function exampleReference(name: string): Promise<ImportedAudio> {
  return render(right(), name);
}

/** Dois takes: o primeiro com nota errada, nota que faltou e duas desafinadas; o segundo só com uma. */
export function exampleTakes(): Promise<ImportedAudio[]> {
  const first = right();
  first[2].cents = -44;
  first[3].midi = 66;
  first[6].cents = 44;
  first.splice(5, 1);
  const second = right();
  second[6].cents = 44;
  return Promise.all([render(first, 'take-1'), render(second, 'take-2')]);
}
