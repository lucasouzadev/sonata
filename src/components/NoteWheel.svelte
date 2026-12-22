<script lang="ts">
  /**
   * A roda cromática em caracteres, com o afinador dentro: as 12 notas num anel ASCII,
   * a nota tocada acende (amarelo no tom, tinta perto, coral fora do tom) e um ponteiro
   * mostra o desvio em cents. No centro, a nota grande e a onda do microfone.
   * Atualizada a cada quadro direto no canvas e no DOM, sem passar pelo sistema reativo;
   * o anel fica em cache e só é refeito quando a nota, a cor, o tom ou o tamanho mudam.
   */
  import { prep, ring, RAMP } from '../lib/ascii';
  import { t } from '../lib/i18n';
  import { inScale, NOTE_NAMES, tuneClass, WHEEL } from '../lib/music';
  import { palette } from '../lib/theme.svelte';
  import { afterDraw, frameTick, live, shownMidi, tuner } from '../lib/tuner.svelte';

  let { keyPc, scale }: { keyPc: number; scale: string } = $props();

  let canvas: HTMLCanvasElement;
  let noteEl: HTMLSpanElement;
  let octEl: HTMLElement;
  let readoutEl: HTMLParagraphElement;
  let scaleEl: HTMLSpanElement;
  let label = $state('');

  const N = 25;

  $effect(() => {
    // Lidos aqui para refazer o cache quando mudam.
    const key = keyPc;
    const sc = scale as never;
    void palette.v;
    const cache = document.createElement('canvas');
    let cacheKey = '';
    let raf = 0;
    let prev = performance.now();
    let lastPc = -2;
    let lastCls = '-';
    let lastText = '-';
    let lastIx = -2;

    const buildCache = (W: number, H: number, k: number, pc: number, cls: string) => {
      cache.width = Math.round(W * k);
      cache.height = Math.round(H * k);
      const c = cache.getContext('2d')!;
      c.setTransform(k, 0, 0, k, 0, 0);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const P = palette;
      const R = Math.min(W, H) / 2;
      const fs = Math.max(8, Math.round(W / 44));
      const act = cls === 'good' ? { fg: P.onHl, bg: P.hl } : cls === 'off' ? { fg: P.onErr, bg: P.err } : { fg: P.ink };
      const idx = pc >= 0 ? WHEEL.indexOf(pc) : -1;
      const g = ring(c, W, H, fs, P.mono, W / 2, H / 2, R * 0.68, R * 0.985, {
        gap: true,
        style: (s) => (s === idx ? act : { fg: inScale(WHEEL[s], key, sc) ? P.mut : P.asc }),
      });
      // Círculo pontilhado por onde corre o ponteiro.
      const rn = R * 0.6;
      const steps = Math.floor((2 * Math.PI * rn) / (g.cw * 1.7));
      c.fillStyle = P.asc;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * 2 * Math.PI;
        c.fillText('·', W / 2 + Math.sin(a) * rn, H / 2 - Math.cos(a) * rn);
      }
      // Nomes das notas sobre o anel; a tônica ganha um traço embaixo.
      c.font = `600 ${Math.round(fs * 1.35)}px ${P.mono}`;
      for (let s = 0; s < 12; s++) {
        const a = (s * Math.PI) / 6;
        const r = R * 0.83;
        const lx = W / 2 + Math.sin(a) * r;
        const ly = H / 2 - Math.cos(a) * r;
        const name = NOTE_NAMES[WHEEL[s]];
        const w = c.measureText(name).width + 8;
        const h = fs * 1.5;
        const cur = s === idx;
        c.fillStyle = cur ? (act.bg ?? P.ink) : P.scr;
        c.fillRect(lx - w / 2, ly - h / 2, w, h);
        c.fillStyle = cur ? (act.bg ? act.fg : P.scr) : inScale(WHEEL[s], key, sc) ? P.ink : P.mut;
        c.fillText(name, lx, ly + 1);
        if (WHEEL[s] === key && !cur) {
          c.fillStyle = P.ink;
          c.fillRect(lx - w / 2 + 3, ly + h / 2 - 2, w - 6, 1.5);
        }
      }
    };

    const loop = (now: number) => {
      const dt = now - prev;
      prev = now;
      frameTick(now, dt);
      const midi = shownMidi(now);
      const pc = midi === null ? -1 : ((Math.round(midi) % 12) + 12) % 12;
      const cents = midi === null ? 0 : (midi - Math.round(midi)) * 100;
      const cls = midi === null ? '' : tuneClass(Math.abs(cents));

      // Texto do centro e régua de cents, só quando mudam.
      const sign = cents >= 0.5 ? '+' : cents <= -0.5 ? '−' : '±';
      const oct = midi === null ? '' : String(Math.floor(Math.round(midi) / 12) - 1);
      const text = midi === null ? '' : `${sign}${Math.abs(cents).toFixed(0)} cents`;
      if (pc !== lastPc || text !== lastText || cls !== lastCls) {
        noteEl.textContent = pc >= 0 ? NOTE_NAMES[pc] : '—';
        octEl.textContent = oct;
        readoutEl.textContent = text;
        readoutEl.className = `readout${cls === 'good' ? ' mk' : cls === 'off' ? ' ek' : ''}`;
        label = midi === null ? '' : `${NOTE_NAMES[pc]}${oct} ${sign}${Math.abs(cents).toFixed(0)}`;
        lastText = text;
      }
      const ix = midi === null ? -1 : Math.max(0, Math.min(N - 1, Math.round(((cents + 50) / 100) * (N - 1))));
      if (ix !== lastIx || cls !== lastCls) {
        let s = '';
        for (let k = 0; k < N; k++)
          s += k === ix ? `<b class="${cls === 'good' ? 'ok' : cls === 'off' ? 'bad' : ''}">#</b>` : k === 12 ? '|' : '·';
        scaleEl.innerHTML = `${t('low')} ${s} ${t('high')}`;
        lastIx = ix;
      }
      lastPc = pc;
      lastCls = cls;

      const p = prep(canvas);
      if (p) {
        const { c, W, H } = p;
        const k = canvas.width / W;
        const ck = `${pc}|${cls}|${W}|${H}|${k}`;
        if (ck !== cacheKey) {
          buildCache(W, H, k, pc, cls);
          cacheKey = ck;
        }
        c.drawImage(cache, 0, 0, W, H);
        const R = Math.min(W, H) / 2;
        const fs = Math.max(8, Math.round(W / 44));
        // Ponteiro do desvio.
        if (pc >= 0) {
          const an = (WHEEL.indexOf(pc) * Math.PI) / 6 + (Math.max(-50, Math.min(50, cents)) / 50) * (Math.PI / 12);
          const rn = R * 0.6;
          c.font = `600 ${fs + 4}px ${palette.mono}`;
          c.fillStyle = cls === 'off' ? palette.err : palette.ink;
          c.fillText('#', W / 2 + Math.sin(an) * rn, H / 2 - Math.cos(an) * rn);
        }
        // Onda do microfone em caracteres, embaixo da nota.
        const cw = fs * 0.6;
        const ch = fs * 1.05;
        const half = R * 0.34;
        const cols = Math.max(4, Math.floor((2 * half) / cw));
        const y0 = H / 2 + R * 0.4;
        const n = live.wave.length;
        c.font = `500 ${fs}px ${palette.mono}`;
        c.fillStyle = cls === 'off' ? palette.err : palette.mut;
        for (let i = 0; i < cols; i++) {
          const fade = Math.sin((Math.PI * (i + 0.5)) / cols);
          const v = tuner.running ? Math.max(0, live.wave[Math.floor((i / cols) * n)] ?? 0) * fade : 0;
          const h = Math.min(1, v * 1.6) * 2.2;
          const rows = Math.ceil(h);
          const x = W / 2 - half + i * cw + cw / 2;
          if (rows === 0) {
            c.fillText('.', x, y0);
            continue;
          }
          for (let r = -rows; r <= rows; r++) {
            const q = 1 - Math.abs(r) / (h + 1);
            if (q <= 0.05) continue;
            c.fillText(RAMP[1 + Math.floor(q * 4.99)], x, y0 + r * ch);
          }
        }
      }
      afterDraw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  });
</script>

<div class="wheel" role="img" aria-label={label || t('tuner')}>
  <canvas bind:this={canvas} aria-hidden="true"></canvas>
  <div class="wc">
    <div class="wn"><span bind:this={noteEl}>—</span><sub bind:this={octEl}></sub></div>
    <p class="readout" data-testid="readout" aria-live="off" bind:this={readoutEl}></p>
  </div>
</div>
<span class="nd" aria-hidden="true" bind:this={scaleEl}></span>
