<script lang="ts">
  /**
   * A roda cromática da referência, com o afinador dentro: as 12 notas em volta de um
   * círculo com a onda do microfone. A nota tocada acende na cor da afinação
   * (verde até 15 cents, amarelo até 35, vermelho além) e o centro mostra o desvio.
   * Atualizada a cada quadro direto no DOM, sem passar pelo sistema reativo.
   */
  import { inScale, NOTE_NAMES, tuneClass, TUNE_COLORS, WHEEL } from '../lib/music';
  import { t } from '../lib/i18n';
  import { afterDraw, frameTick, live, shownMidi, tuner } from '../lib/tuner.svelte';

  let { keyPc, scale }: { keyPc: number; scale: string } = $props();

  let bubbles: HTMLSpanElement[] = [];
  let canvas: HTMLCanvasElement;
  let readout = $state({ text: '', cls: '' });

  const pos = WHEEL.map((pc, i) => {
    const a = (i * Math.PI) / 6;
    return { pc, x: 50 + 41 * Math.sin(a), y: 50 - 41 * Math.cos(a) };
  });

  $effect(() => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let prev = performance.now();
    let lastPc = -1;
    let lastCls = '';
    let lastText = '';
    const ro = new ResizeObserver(() => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
    });
    ro.observe(canvas);

    const loop = (now: number) => {
      const dt = now - prev;
      prev = now;
      frameTick(now, dt);
      const midi = shownMidi(now);
      const pc = midi === null ? -1 : ((Math.round(midi) % 12) + 12) % 12;
      const cents = midi === null ? 0 : (midi - Math.round(midi)) * 100;
      const cls = midi === null ? '' : tuneClass(Math.abs(cents));
      if (pc !== lastPc || cls !== lastCls) {
        if (lastPc >= 0) bubbles[WHEEL.indexOf(lastPc)]?.removeAttribute('data-tune');
        if (pc >= 0) bubbles[WHEEL.indexOf(pc)]?.setAttribute('data-tune', cls);
        lastPc = pc;
        lastCls = cls;
      }
      const text = midi === null ? '' : `${NOTE_NAMES[pc]}${Math.floor(Math.round(midi) / 12) - 1} ${cents >= 0.5 ? '+' : cents <= -0.5 ? '−' : '±'}${Math.abs(cents).toFixed(0)}`;
      if (text !== lastText) {
        readout = { text, cls };
        lastText = text;
      }
      drawWave(ctx, cls);
      afterDraw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  });

  function drawWave(ctx: CanvasRenderingContext2D, cls: string) {
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const n = live.wave.length;
    const gap = w / n;
    const bw = Math.max(1, gap * 0.45);
    ctx.fillStyle = cls ? TUNE_COLORS[cls as keyof typeof TUNE_COLORS] : 'rgba(20,20,30,0.38)';
    for (let i = 0; i < n; i++) {
      // Some nas bordas, como na referência.
      const fade = Math.sin((Math.PI * (i + 0.5)) / n);
      const v = tuner.running ? Math.max(0.04, live.wave[i]) : 0.04;
      const bh = Math.max(bw, v * h * 0.9 * fade);
      const x = i * gap + (gap - bw) / 2;
      ctx.globalAlpha = 0.35 + 0.65 * fade;
      ctx.beginPath();
      ctx.roundRect(x, (h - bh) / 2, bw, bh, bw / 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
</script>

<div class="wheel" role="img" aria-label={readout.text || t('tuner')}>
  {#each pos as p, i (p.pc)}
    <span
      class="note"
      class:out={!inScale(p.pc, keyPc, scale as never)}
      class:tonic={p.pc === keyPc}
      style="left:{p.x}%;top:{p.y}%"
      bind:this={bubbles[i]}>{NOTE_NAMES[p.pc]}</span
    >
  {/each}
  <div class="hub">
    <div class="hub-inner">
      <canvas bind:this={canvas} class="wave"></canvas>
    </div>
  </div>
  <p class="readout {readout.cls}" data-testid="readout" aria-live="off">{readout.text}</p>
</div>
