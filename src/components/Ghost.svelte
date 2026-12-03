<script lang="ts">
  /** Anel em caracteres com um conteúdo no meio (projeto vazio, tela larga sem nada aberto). */
  import type { Snippet } from 'svelte';

  import { light, prep, ring } from '../lib/ascii';
  import { palette } from '../lib/theme.svelte';

  let { children }: { children?: Snippet } = $props();
  let cv: HTMLCanvasElement;

  function draw() {
    const p = prep(cv);
    if (!p) return;
    const { c, W, H } = p;
    const R = Math.min(W, H) / 2;
    ring(c, W, H, 10, palette.mono, W / 2, H / 2, R * 0.62, R * 0.98, { gap: true, fg: palette.mut, L: light(0) });
  }

  $effect(() => {
    void palette.v;
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(cv);
    return () => ro.disconnect();
  });
</script>

<div class="ghost">
  <canvas bind:this={cv} aria-hidden="true"></canvas>
  <div class="wc">{@render children?.()}</div>
</div>
