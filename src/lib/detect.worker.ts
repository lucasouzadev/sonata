/**
 * Detecta as notas de um áudio importado fora da tela (Web Worker), com o mesmo
 * detector McLeod do afinador e o mesmo ritmo de quadros (~30 por segundo), para a
 * referência importada ter a mesma trilha que uma gravada no app.
 */
import { McLeodPitchDetector } from '../../plugins/sonata-audio/src/mpm';
import type { PitchTrack } from './pitch';

export interface DetectRequest {
  samples: Float32Array;
  sampleRate: number;
  a4Hz: number;
  windowSize: 2048 | 4096;
  minConfidence: number;
  emitMs: number;
}

export type DetectMessage = { progress: number } | { track: PitchTrack } | { error: string };

self.onmessage = (e: MessageEvent<DetectRequest>) => {
  try {
    const { samples, sampleRate, a4Hz, windowSize, minConfidence, emitMs } = e.data;
    const det = new McLeodPitchDetector({ sampleRate, windowSize });
    const hop = Math.max(1, Math.round((sampleRate * emitMs) / 1000));
    const track: PitchTrack = { v: 1, t: [], m: [], db: [] };
    const total = Math.max(1, Math.floor((samples.length - windowSize) / hop) + 1);
    let k = 0;
    for (let end = windowSize; end <= samples.length; end += hop, k++) {
      const r = det.detect(samples.subarray(end - windowSize, end));
      const midi = r.hz !== null && r.confidence >= minConfidence ? 69 + 12 * Math.log2(r.hz / a4Hz) : null;
      // Tempo do quadro = fim da janela, como nos eventos ao vivo.
      track.t.push(Math.round((end / sampleRate) * 1000));
      track.m.push(midi === null ? null : Math.round(midi * 100) / 100);
      track.db.push(r.rms > 0 ? Math.max(-99, Math.round(20 * Math.log10(r.rms))) : -99);
      if (k % 200 === 0) (self as unknown as Worker).postMessage({ progress: k / total } satisfies DetectMessage);
    }
    (self as unknown as Worker).postMessage({ track } satisfies DetectMessage);
  } catch (err) {
    (self as unknown as Worker).postMessage({ error: err instanceof Error ? err.message : String(err) } satisfies DetectMessage);
  }
};
