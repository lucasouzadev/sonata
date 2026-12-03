/**
 * Nota de referência (o botão de alto-falante da tela de gravação): um som suave
 * na tônica escolhida, na oitava 3 ou 4. Contexto de áudio próprio, criado no toque.
 */
let ctx: AudioContext | null = null;
let voice: { osc: OscillatorNode[]; gain: GainNode } | null = null;

export function toneHz(pc: number, a4Hz: number): number {
  // Oitava 3 para notas acima de F#, oitava 4 até F#: fica numa região confortável.
  const midi = 60 + pc - (pc > 6 ? 12 : 0);
  return a4Hz * Math.pow(2, (midi - 69) / 12);
}

/** Chame dentro do toque. Devolve true se começou a tocar. */
export function startTone(hz: number): boolean {
  if (typeof AudioContext === 'undefined') return false;
  if (!ctx || ctx.state === 'closed') ctx = new AudioContext();
  if (ctx.state !== 'running') ctx.resume().catch(() => undefined);
  stopTone();
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 0.05);
  gain.connect(ctx.destination);
  const osc = [1, 2, 3].map((k) => {
    const o = ctx!.createOscillator();
    const g = ctx!.createGain();
    o.frequency.value = hz * k;
    g.gain.value = 1 / (k * k);
    o.connect(g).connect(gain);
    o.start();
    return o;
  });
  voice = { osc, gain };
  return true;
}

export function stopTone(): void {
  if (!voice || !ctx) return;
  const v = voice;
  voice = null;
  const t0 = ctx.currentTime;
  v.gain.gain.cancelScheduledValues(t0);
  v.gain.gain.setValueAtTime(v.gain.gain.value, t0);
  v.gain.gain.linearRampToValueAtTime(0, t0 + 0.08);
  v.osc.forEach((o) => o.stop(t0 + 0.1));
}
