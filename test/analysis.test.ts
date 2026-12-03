// Testes da análise nota a nota com trilhas sintéticas (sem áudio).
// Rodar: npm test
import { analyzeTake, segmentNotes, takeErrors, warpAt } from '../src/lib/analysis.ts';
import type { PitchTrack } from '../src/lib/pitch.ts';

interface N {
  p: number; // nota MIDI inteira, ou -1 para pausa
  ms: number;
  cents?: number;
}

/** Trilha a ~30 quadros/s: cada nota com ataque, pequena pausa entre notas. */
function track(notes: N[], opts: { tempo?: number; start?: number; jitter?: number } = {}): PitchTrack {
  const tempo = opts.tempo ?? 1;
  const dt = 33;
  const tr: PitchTrack = { v: 1, t: [], m: [], db: [] };
  let t = opts.start ?? 0;
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296 - 0.5);
  const push = (m: number | null, db: number) => {
    tr.t.push(Math.round(t));
    tr.m.push(m === null ? null : Math.round(m * 100) / 100);
    tr.db.push(db);
    t += dt;
  };
  for (let k = 0; k < 4; k++) push(null, -70);
  for (const n of notes) {
    const frames = Math.max(2, Math.round((n.ms * tempo) / dt));
    for (let k = 0; k < frames; k++) {
      if (n.p < 0) push(null, -70);
      else push(n.p + (n.cents ?? 0) / 100 + (opts.jitter ?? 0.04) * rnd(), k === 0 ? -18 : -22 - k * 0.3);
    }
    push(null, -60); // respiro entre notas
  }
  for (let k = 0; k < 4; k++) push(null, -70);
  return tr;
}

const melody: N[] = [
  { p: 64, ms: 400 }, { p: 62, ms: 400 }, { p: 60, ms: 400 }, { p: 62, ms: 400 },
  { p: 64, ms: 400 }, { p: 64, ms: 400 }, { p: 64, ms: 800 },
  { p: 62, ms: 400 }, { p: 62, ms: 400 }, { p: 62, ms: 800 },
  { p: 64, ms: 400 }, { p: 67, ms: 400 }, { p: 67, ms: 800 },
];

let failed = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'ok  ' : 'FALHOU'} ${name} -> ${detail}`);
  if (!ok) failed++;
}

const ref = track(melody);
check('segmentação acha as 13 notas (inclui repetidas)', segmentNotes(ref).length === 13, `${segmentNotes(ref).length} notas`);

{
  const a = analyzeTake('r', ref, track(melody, { start: 250 }));
  check('take igual: 100%', a.score === 100 && a.extras.length === 0, `score ${a.score}, ${a.hits}/${a.total}, sobras ${a.extras.length}`);
}
{
  const a = analyzeTake('r', ref, track(melody, { tempo: 1.35 }));
  check('take mais lento: 100% e ritmo ok', a.score === 100 && (a.timingMs ?? 0) < 60, `score ${a.score}, ritmo ${a.timingMs} ms`);
  const mid = warpAt(a.warp, a.takeNotes[6].start);
  check('warp leva o take para o tempo da referência', Math.abs(mid - a.refNotes[6].start) < 5, `${Math.round(mid)} vs ${a.refNotes[6].start}`);
}
{
  const wrong = melody.map((n, i) => (i === 3 ? { ...n, p: 65 } : n));
  const a = analyzeTake('r', ref, track(wrong));
  const r3 = a.results.find((r) => r.ref === 3);
  check('uma nota errada', a.hits === 12 && r3?.status === 'wrong', `score ${a.score}, nota 4: ${r3?.status}`);
  const errs = takeErrors(a);
  check('erro listado com nota esperada e tocada', errs.length === 1 && errs[0].expected === 'D4' && errs[0].played === 'F4', JSON.stringify(errs[0]));
}
{
  const missing = melody.filter((_, i) => i !== 7);
  const a = analyzeTake('r', ref, track(missing));
  const r7 = a.results.find((r) => r.ref === 7);
  check('uma nota faltando', a.hits === 12 && r7?.status === 'missed', `score ${a.score}, nota 8: ${r7?.status}`);
}
{
  const extra = [...melody.slice(0, 5), { p: 70, ms: 300 }, ...melody.slice(5)];
  const a = analyzeTake('r', ref, track(extra));
  check('uma nota sobrando não tira ponto', a.score === 100 && a.extras.length === 1, `score ${a.score}, sobras ${a.extras.length}`);
}
{
  const detuned = melody.map((n, i) => (i < 4 ? { ...n, cents: 25 } : i === 4 ? { ...n, cents: -42 } : n));
  const a = analyzeTake('r', ref, track(detuned));
  const st = a.results.slice(0, 5).map((r) => r.status).join(',');
  check('desafinado: amarelo conta, vermelho não', st === 'near,near,near,near,off' && a.hits === 12 && a.pctInTune === 62, `${st}; score ${a.score}, afinadas ${a.pctInTune}%`);
}
{
  const up = melody.map((n) => ({ ...n, p: n.p + 12 }));
  const a = analyzeTake('r', ref, track(up));
  check('oitava acima no take inteiro: 100%', a.score === 100 && a.shift === -12, `score ${a.score}, shift ${a.shift}`);
}
{
  const a = analyzeTake('r', ref, track([{ p: 51, ms: 300 }]));
  check('take quase vazio', a.score === 0 && a.results.filter((r) => r.status === 'missed').length >= 12, `score ${a.score}`);
}
{
  // Referência gravada 30 cents abaixo (Lá ≈ 432): as notas continuam as certas.
  const low = track(melody.map((n) => ({ ...n, cents: -30 })));
  const a = analyzeTake('r', low, track(melody));
  check('referência fora do Lá 440', a.score === 100, `score ${a.score}`);
}

if (failed) {
  console.error(`${failed} caso(s) falharam`);
  process.exit(1);
}
console.log('análise: todos os casos passaram');
