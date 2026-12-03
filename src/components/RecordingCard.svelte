<script lang="ts">
  /** Linha da biblioteca: título, pontilhado até a duração; embaixo a data, a nota mais tocada e a afinação. */
  import { duration, shortDate } from '../lib/format';
  import { t } from '../lib/i18n';
  import Icon from './Icon.svelte';
  import type { Recording } from '../lib/library';

  let { rec, current = false, onopen, onmenu }: { rec: Recording; current?: boolean; onopen: () => void; onmenu: (el: HTMLElement) => void } =
    $props();

  const pct = $derived(rec.stats && rec.stats.voiced ? rec.stats.pctInTune : null);
  let menuBtn: HTMLButtonElement;
</script>

<article class="card lrow ic">
  <span class="lead" aria-hidden="true"><Icon name="wave" size={18} /></span>
  <button class="lrow-main" onclick={onopen} aria-current={current ? 'true' : undefined}>
    <span class="ln"><span class="k">{rec.title}</span><span class="d"></span><span class="v">{duration(rec.durationMs)}</span></span>
    <span class="meta">
      <span>{shortDate(rec.createdAt)}{rec.stats?.topNote ? ` · ${rec.stats.topNote}` : ''}</span>
      {#if pct !== null}
        <span class="tag {pct >= 80 ? 'ok' : pct < 50 ? 'er' : 'pl'}">{pct >= 80 ? '✓ ' : pct < 50 ? '! ' : ''}{pct}% {t('inTune').toLowerCase()}</span>
      {/if}
    </span>
  </button>
  <button class="ib lrow-more" bind:this={menuBtn} aria-label={t('more')} onclick={() => onmenu(menuBtn)}><Icon name="more" size={20} /></button>
</article>
