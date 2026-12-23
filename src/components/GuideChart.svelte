<script lang="ts">
  /**
   * Linha guia: a referência desenhada como faixas (uma por nota) e, por cima, o take
   * como linha, levado para o tempo da referência e colorido nota a nota.
   * Sem take, mostra só as faixas (prévia da referência no projeto).
   */
  import { warpAt, type Note, type NoteStatus, type TakeAnalysis } from '../lib/analysis';
  import { palette } from '../lib/theme.svelte';
  import { noteName, type PitchTrack } from '../lib/pitch';

  let {
    refNotes,
    durationMs,
    analysis = null,
    takeTrack = null,
    posMs = 0,
    onseek,
    compact = false,
  }: {
    refNotes: Note[];
    /** Duração no tempo da referência. */
    durationMs: number;
    analysis?: TakeAnalysis | null;
    takeTrack?: PitchTrack | null;
    /** Cabeça de leitura, no tempo da referência. */
    posMs?: number;
    onseek?: (refMs: number) => void;
    compact?: boolean;
  } = $props();

  let canvas: HTMLCanvasElement;
  let size = $state({ w: 0, h: 0, dpr: 1 });

  /** Cor da linha do take por nota: tinta no tom e perto, coral fora do tom ou errada. */
  function color(st: NoteStatus | 'extra'): string {
    if (st === 'extra') return palette.mut;
    return st === 'good' || st === 'near' ? palette.ink : palette.err;
  }

  const range = $derived.by(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const n of refNotes) {
      lo = Math.min(lo, n.pitch);
      hi = Math.max(hi, n.pitch);
    }
    if (analysis && takeTrack) {
      for (const n of analysis.takeNotes) {
        lo = Math.min(lo, n.pitch + analysis.shift);
        hi = Math.max(hi, n.pitch + analysis.shift);
      }
    }
    if (!Number.isFinite(lo)) return null;
    lo -= 1;
    hi += 1;
    if (hi - lo < 6) {
      const mid = (hi + lo) / 2;
      lo = Math.floor(mid - 3);
      hi = lo + 6;
    }
    return { lo, hi };
  });

  /** Status de cada nota da referência, para pintar a faixa da que faltou. */
  const refStatus = $derived.by(() => {
    const s: (NoteStatus | null)[] = refNotes.map(() => null);
    if (analysis) for (const r of analysis.results) s[r.ref] = r.status;
    return s;
  });

  $effect(() => {
    const ro = new ResizeObserver(() => {
      const r = canvas.getBoundingClientRect();
      size = { w: r.width, h: r.height, dpr: Math.min(3, window.devicePixelRatio || 1) };
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  });

  const LEFT = 30;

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
    const left = compact ? 0 : LEFT;
    const x = (ms: number) => left + ((w - left - 6) * ms) / dur;
    if (r) {
      const step = (h - 16) / (r.hi - r.lo);
      const y = (m: number) => 8 + step * (r.hi - m);
      if (!compact) {
        // Só as notas cujos nomes cabem sem encostar um no outro.
        const every = Math.max(r.hi - r.lo > 14 ? 2 : 1, Math.ceil(9.5 / step));
        ctx.font = `500 10px ${palette.mono}`;
        ctx.textBaseline = 'middle';
        for (let m = Math.ceil(r.lo); m <= r.hi; m += every) {
          ctx.fillStyle = palette.asc;
          for (let gx = left; gx < w; gx += 6) ctx.fillRect(gx, Math.round(y(m)), 1.5, 1);
          ctx.fillStyle = palette.mut;
          ctx.fillText(noteName(m), 0, y(m));
        }
      }
      // Faixas da referência.
      const bh = Math.max(4, Math.min(14, step * 0.8));
      refNotes.forEach((n, i) => {
        const missed = refStatus[i] === 'missed';
        ctx.fillStyle = missed ? palette.err : palette.asc;
        ctx.globalAlpha = missed ? 0.45 : 0.7;
        const x0 = x(n.start);
        const bw = Math.max(3, x(n.end) - x0 - 1);
        ctx.fillRect(x0, y(n.pitch) - bh / 2, bw, bh);
        ctx.globalAlpha = 1;
      });
      // Take por cima, no tempo da referência.
      if (analysis && takeTrack) {
        const shift = analysis.shift;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = compact ? 2 : 3;
        // Duas passadas: marca-texto amarelo nas notas no tom, depois a linha.
        const path = (n: (typeof analysis.takeNotes)[number]) => {
          ctx.beginPath();
          let started = false;
          for (let i = n.i0; i <= n.i1; i++) {
            const m = takeTrack.m[i];
            if (m === null || Math.abs(m - n.midi) > 0.8) continue;
            const px = x(warpAt(analysis.warp, takeTrack.t[i]));
            const py = y(m + shift);
            if (!started) {
              ctx.moveTo(px, py);
              started = true;
            } else ctx.lineTo(px, py);
          }
          return started;
        };
        ctx.lineWidth = compact ? 6 : 9;
        ctx.strokeStyle = palette.hl;
        analysis.takeNotes.forEach((n, k) => {
          if (analysis.takeStatus[k] === 'good' && path(n)) ctx.stroke();
        });
        ctx.lineWidth = compact ? 1.5 : 2;
        analysis.takeNotes.forEach((n, k) => {
          ctx.strokeStyle = color(analysis.takeStatus[k]);
          if (path(n)) ctx.stroke();
        });
      }
    }
    if (onseek) {
      ctx.fillStyle = palette.ink;
      const px = Math.round(x(Math.max(0, Math.min(dur, posMs)))) - 1;
      for (let py = 0; py < h; py += 5) ctx.fillRect(px, py, 2, 3);
    }
  });

  function seek(e: PointerEvent) {
    if (!onseek) return;
    const r = canvas.getBoundingClientRect();
    const left = compact ? 0 : LEFT;
    const f = Math.max(0, Math.min(1, (e.clientX - r.left - left) / (r.width - left - 6)));
    onseek(f * durationMs);
  }
</script>

<canvas bind:this={canvas} class="pitch-chart" class:compact onpointerdown={seek}></canvas>
