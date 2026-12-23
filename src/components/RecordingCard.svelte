<script lang="ts">
  /** Linha da biblioteca: título e duração; embaixo, quanto ficou no tom. */
  import { dateTime, duration, shortDate } from '../lib/format';
  import { t } from '../lib/i18n';
  import Icon from './Icon.svelte';
  import type { Recording } from '../lib/library';

  let { rec, current = false, onopen }: { rec: Recording; current?: boolean; onopen: () => void } = $props();

  /** O nome automático já é a data: só mostra a data quando a gravação foi renomeada. */
  const date = $derived(rec.title.includes(dateTime(rec.createdAt)) ? '' : shortDate(rec.createdAt));
  const tuned = $derived(rec.stats?.voiced ? `${rec.stats.pctInTune}% ${t('inTune')}` : '');
</script>

<article class="card lrow ic" class:one={!date && !tuned}>
  <span class="lead" aria-hidden="true"><Icon name="wave" size={18} /></span>
  <button class="lrow-main" onclick={onopen} aria-current={current ? 'true' : undefined}>
    <span class="ln"><span class="k">{rec.title}</span><span class="d"></span><span class="v">{duration(rec.durationMs)}</span></span>
    {#if date || tuned}<span class="meta"><span>{[date, tuned].filter(Boolean).join(' · ')}</span></span>{/if}
  </button>
</article>
