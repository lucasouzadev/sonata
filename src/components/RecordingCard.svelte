<script lang="ts">
  /** Card da grade: capa de pasta colorida com um disco saindo por cima, como na referência. */
  import { duration, shortDate } from '../lib/format';
  import type { Recording } from '../lib/library';
  import { t } from '../lib/i18n';
  import Icon from './Icon.svelte';

  let { rec, onopen, onmenu }: { rec: Recording; onopen: () => void; onmenu: (el: HTMLElement) => void } = $props();

  const COVERS = ['#b69cf2', '#f08a4b', '#5b8def', '#4cb8f0', '#f2b64c', '#62d66f', '#f06f9a', '#8f9bb3'];
  function hash(s: string): number {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }
  const color = $derived(COVERS[hash(rec.id) % COVERS.length]);
  let menuBtn: HTMLButtonElement;
</script>

<article class="card" style="--cover:{color}">
  <button class="cover" onclick={onopen} aria-label={rec.title}>
    <span class="disc" aria-hidden="true"><span class="disc-label"></span></span>
    <span class="folder-back" aria-hidden="true"></span>
    <span class="folder-front">
      <span class="cover-top">{rec.stats?.topNote ?? '—'}</span>
      <span class="cover-time"><Icon name="play" size={10} />{duration(rec.durationMs)}</span>
    </span>
  </button>
  <div class="card-meta">
    <div class="card-text">
      <h3>{rec.title}</h3>
      <p>{shortDate(rec.createdAt)}{rec.stats && rec.stats.voiced ? ` · ${rec.stats.pctInTune}% ${t('inTune').toLowerCase()}` : ''}</p>
    </div>
    <button class="icon-btn" bind:this={menuBtn} aria-label={t('more')} onclick={() => onmenu(menuBtn)}>
      <Icon name="more" size={18} />
    </button>
  </div>
</article>
