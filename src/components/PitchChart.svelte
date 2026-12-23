<script lang="ts">
  /**
   * As notas da gravação no tempo, coloridas pela afinação. Toque para pular para
   * aquele ponto. Linhas de fundo nas notas inteiras, com o nome à esquerda.
   */
  import { tuneClass } from '../lib/music';
  import { palette } from '../lib/theme.svelte';
  import { noteName, type PitchTrack } from '../lib/pitch';

  let {
    track,
    durationMs,
    posMs,
    onseek,
  }: { track: PitchTrack; durationMs: number; posMs: number; onseek: (ms: number) => void } = $props();

  let canvas: HTMLCanvasElement;
  let size = $state({ w: 0, h: 0, dpr: 1 });

  const range = $derived.by(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const m of track.m) {
      if (m === null) continue;
      lo = Math.min(lo, m);
      hi = Math.max(hi, m);
    }
    if (!Number.isFinite(lo)) return null;
    lo = Math.floor(lo) - 1;
    hi = Math.ceil(hi) + 1;
    if (hi - lo < 6) {
      const mid = (hi + lo) / 2;
      lo = Math.floor(mid - 3);
      hi = lo + 6;
    }
    return { lo, hi };
  });

  $effect(() => {
    const ro = new ResizeObserver(() => {
      const r = canvas.getBoundingClientRect();
      size = { w: r.width, h: r.height, dpr: Math.min(3, window.devicePixelRatio || 1) };
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  });

  $effect(() => {
    const { w, h, dpr } = size;
    const ctx = canvas.getContext('2d');
    if (!ctx || w === 0) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const r = range;
    const dur = Math.max(1, durationMs);
    const left = 30;
    const x = (tMs: number) => left + ((w - left - 6) * tMs) / dur;
    if (r) {
      const y = (m: number) => 8 + ((h - 16) * (r.hi - m)) / (r.hi - r.lo);
      const step = r.hi - r.lo > 14 ? 2 : 1;
      const P = palette;
      ctx.font = `500 10px ${P.mono}`;
      ctx.textBaseline = 'middle';
      // Gráfico baixo: escreve só os nomes que cabem sem encostar um no outro.
      const every = Math.ceil(11 / ((step * (h - 16)) / (r.hi - r.lo)));
      let line = 0;
      for (let m = Math.ceil(r.lo); m <= r.hi; m += step, line++) {
        ctx.fillStyle = P.asc;
        for (let gx = left; gx < w; gx += 6) ctx.fillRect(gx, Math.round(y(m)), 1.5, 1);
        if (line % every) continue;
        ctx.fillStyle = P.mut;
        ctx.fillText(noteName(m), 0, y(m));
      }
      // Duas passadas: o marca-texto amarelo por baixo do que está no tom, depois a linha.
      const cls = (b: number) => tuneClass(Math.abs((b - Math.round(b)) * 100));
      const joined = (i: number) => {
        const a = track.m[i - 1];
        const b = track.m[i];
        return !(a === null || b === null || Math.abs(a - b) > 0.8 || track.t[i] - track.t[i - 1] > 150);
      };
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 8;
      ctx.strokeStyle = P.hl;
      for (let i = 1; i < track.t.length; i++) {
        if (!joined(i) || cls(track.m[i]!) !== 'good') continue;
        ctx.beginPath();
        ctx.moveTo(x(track.t[i - 1]), y(track.m[i - 1]!));
        ctx.lineTo(x(track.t[i]), y(track.m[i]!));
        ctx.stroke();
      }
      for (let i = 1; i < track.t.length; i++) {
        const b = track.m[i];
        if (!joined(i)) {
          if (b !== null) {
            ctx.fillStyle = cls(b) === 'off' ? P.err : P.ink;
            ctx.beginPath();
            ctx.arc(x(track.t[i]), y(b), 1.5, 0, Math.PI * 2);
            ctx.fill();
          }
          continue;
        }
        const c = cls(b!);
        ctx.lineWidth = c === 'off' ? 3 : 2;
        ctx.strokeStyle = c === 'off' ? P.err : P.ink;
        ctx.beginPath();
        ctx.moveTo(x(track.t[i - 1]), y(track.m[i - 1]!));
        ctx.lineTo(x(track.t[i]), y(b!));
        ctx.stroke();
      }
    }
    // Cabeça de leitura.
    ctx.fillStyle = palette.ink;
    for (let py = 0; py < h; py += 5) ctx.fillRect(Math.round(x(Math.min(dur, posMs))) - 1, py, 2, 3);
  });

  function seek(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    const left = 30;
    const f = Math.max(0, Math.min(1, (e.clientX - r.left - left) / (r.width - left - 6)));
    onseek(f * durationMs);
  }
</script>

<canvas bind:this={canvas} class="pitch-chart" onpointerdown={seek}></canvas>
