<script lang="ts">
  /** Linha de progresso entre takes: um ponto por take, nota de 0 a 100%. */
  import type { Recording } from '../lib/library';

  let { takes, onopen }: { takes: Recording[]; onopen: (id: string) => void } = $props();

  const pts = $derived(takes.filter((r) => r.analysis).map((r) => ({ id: r.id, title: r.title, v: r.analysis!.score })));
  let width = $state(300);
  const W = $derived(Math.max(120, width));
  const H = 120;
  // Folga para o alvo de toque (raio 22) caber dentro do gráfico.
  const pad = 22;
  const x = (i: number) => (pts.length <= 1 ? W / 2 : pad + ((W - 2 * pad) * i) / (pts.length - 1));
  const y = (v: number) => pad + ((H - 2 * pad) * (100 - v)) / 100;
  const line = $derived(pts.map((p, i) => `${x(i)},${y(p.v)}`).join(' '));
  const area = $derived(pts.length > 1 ? `${x(0)},${H} ${line} ${x(pts.length - 1)},${H}` : '');
  const best = $derived(pts.length ? Math.max(...pts.map((p) => p.v)) : 0);
</script>

<div class="progress-wrap" bind:clientWidth={width}>
<svg class="progress-chart" viewBox="0 0 {W} {H}" role="img" aria-label={pts.map((p) => `${p.title}: ${p.v}%`).join(', ')}>
  {#each [25, 50, 75] as g (g)}
    <line class="grid-line" x1="0" x2={W} y1={y(g)} y2={y(g)} />
  {/each}
  {#if area}<polygon class="area" points={area} />{/if}
  {#if pts.length > 1}<polyline class="line" points={line} />{/if}
  {#each pts as p, i (p.id)}
    <circle class="dot" class:best={p.v === best} cx={x(i)} cy={y(p.v)} r={i === pts.length - 1 ? 6 : 4.5} />
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <circle
      class="hit"
      cx={x(i)}
      cy={y(p.v)}
      r="22"
      role="button"
      tabindex="-1"
      aria-label="{p.title}: {p.v}%"
      onclick={() => onopen(p.id)}
    />
  {/each}
</svg>
</div>
