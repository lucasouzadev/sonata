<script lang="ts">
  /** O ícone de alerta = erros de afinação (decisão do Juice): notas fora do tom desde que o microfone ligou. */
  import { t } from '../lib/i18n';
  import { noteName } from '../lib/pitch';
  import { prefs, sessionErrors } from '../lib/tuner.svelte';
  import Sheet from './Sheet.svelte';

  let { open, onclose }: { open: boolean; onclose: () => void } = $props();

  type Row = { note: string; off: string; near: string; avg: number; offN: number; nearN: number };
  const secs = (n: number) => ((n * prefs.emitIntervalMs) / 1000).toFixed(1).replace('.', ',');
  let rows = $state<Row[]>([]);

  $effect(() => {
    if (!open) return;
    const tick = () => {
      rows = [...sessionErrors.entries()]
        .filter(([, e]) => e.off + e.near > 0)
        .map(([n, e]) => ({ note: noteName(n), off: secs(e.off), near: secs(e.near), offN: e.off, nearN: e.near, avg: Math.round(e.sumAbs / e.n) }))
        .sort((a, b) => b.offN - a.offN || b.nearN - a.nearN)
        .slice(0, 12);
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  });
</script>

<Sheet {open} {onclose} id="sheet-alerts" label={t('alertsTitle')}>
  <h2>{t('alertsTitle')}</h2>
  <p class="hint">{t('alertsHint')}</p>
  {#if rows.length === 0}
    <p>{t('alertsEmpty')}</p>
  {:else}
    <ul class="alerts">
      {#each rows as r (r.note)}
        <li>
          <strong>{r.note}</strong>
          <span>{t('alertsRow', { off: r.off, near: r.near })}</span>
          <span class="muted">{t('alertsAvg', { c: r.avg })}</span>
        </li>
      {/each}
    </ul>
  {/if}
  <button class="pill ghost" onclick={onclose}>{t('close')}</button>
</Sheet>
