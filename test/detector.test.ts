// Teste do detector de referência (TypeScript) com sinais sintéticos.
// Rodar: npm test   (usa o suporte nativo do Node 22.18+ a TypeScript)
// Os mesmos casos existem em Kotlin (PitchDetectorTest.kt), para conferir que as versões batem.
import { McLeodPitchDetector, noteFromHz } from '../plugins/sonata-audio/src/mpm.ts';

const SR = 48000;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296 - 0.5;
  };
}

/** Sinal com harmônicos: amps[k] é a amplitude do harmônico k+1. */
function tone(hz: number, n: number, amps: number[], noise = 0, seed = 1): Float64Array {
  const r = rng(seed);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let k = 0; k < amps.length; k++) v += amps[k] * Math.sin((2 * Math.PI * hz * (k + 1) * i) / SR + k);
    out[i] = v + noise * r();
  }
  return out;
}

interface Case {
  name: string;
  hz: number;
  window: 2048 | 4096;
  amps: number[];
  noise?: number;
  minHz?: number;
}

const GUITAR = [1, 0.6, 0.4, 0.3, 0.2, 0.15, 0.1];
const WEAK_FUND = [0.2, 1, 0.7, 0.5, 0.3]; // fundamental fraca, como em cordas graves
const cases: Case[] = [
  { name: 'Lá 440 senoide', hz: 440, window: 2048, amps: [0.5] },
  { name: 'Mi 82,41 guitarra (corda 6)', hz: 82.407, window: 2048, amps: GUITAR },
  { name: 'Lá 110 guitarra (corda 5)', hz: 110, window: 2048, amps: GUITAR },
  { name: 'Mi 329,63 guitarra (corda 1)', hz: 329.628, window: 2048, amps: GUITAR },
  { name: 'Mi 41,2 baixo (janela 4096)', hz: 41.203, window: 4096, amps: WEAK_FUND, minHz: 30 },
  { name: 'Sol 196 fundamental fraca', hz: 196, window: 2048, amps: WEAK_FUND },
  { name: 'Lá 440 +12 cents com ruído', hz: 440 * Math.pow(2, 12 / 1200), window: 2048, amps: GUITAR, noise: 0.3 },
  { name: 'Dó 1046,5 agudo', hz: 1046.5, window: 2048, amps: [0.5, 0.2] },
  { name: 'Lá 1760', hz: 1760, window: 2048, amps: [0.5] },
];

let failed = 0;
for (const c of cases) {
  const det = new McLeodPitchDetector({ sampleRate: SR, windowSize: c.window, minHz: c.minHz });
  const res = det.detect(tone(c.hz, c.window, c.amps, c.noise ?? 0));
  const errCents = res.hz ? 1200 * Math.log2(res.hz / c.hz) : NaN;
  const ok = res.hz !== null && Math.abs(errCents) < 2 && res.confidence > 0.7;
  if (!ok) failed++;
  const n = res.hz ? noteFromHz(res.hz, 440) : null;
  console.log(
    `${ok ? 'ok  ' : 'FALHOU'} ${c.name.padEnd(32)} ${res.hz?.toFixed(3).padStart(9) ?? '     null'} Hz  erro ${errCents.toFixed(2).padStart(6)} cents  clareza ${res.confidence.toFixed(3)}  ${n ? `${n.note}${n.octave} ${n.cents >= 0 ? '+' : ''}${n.cents.toFixed(1)}c` : ''}`,
  );
}

// Silêncio e ruído puro não podem virar nota confiável
{
  const det = new McLeodPitchDetector({ sampleRate: SR, windowSize: 2048 });
  const silence = det.detect(new Float64Array(2048));
  const ok1 = silence.hz === null;
  console.log(`${ok1 ? 'ok  ' : 'FALHOU'} silêncio -> hz ${silence.hz}`);
  if (!ok1) failed++;
  const r = rng(7);
  const noise = new Float64Array(2048).map(() => 0.3 * r());
  const nres = det.detect(noise);
  const ok2 = nres.hz === null || nres.confidence < 0.7;
  console.log(`${ok2 ? 'ok  ' : 'FALHOU'} ruído branco -> clareza ${nres.confidence.toFixed(3)} (precisa < 0,7)`);
  if (!ok2) failed++;
}

// Tempo de processamento
{
  const det = new McLeodPitchDetector({ sampleRate: SR, windowSize: 2048 });
  const sig = tone(220, 2048, GUITAR);
  const N = 2000;
  const t0 = performance.now();
  for (let i = 0; i < N; i++) det.detect(sig);
  console.log(`tempo médio por janela de 2048 (Node, este computador): ${((performance.now() - t0) / N).toFixed(3)} ms`);
}

if (failed) {
  console.error(`${failed} caso(s) falharam`);
  process.exit(1);
}
console.log('todos os casos passaram');
