<script lang="ts">
  /** Card de projeto na grade: mesma pasta com disco, com o melhor take e a contagem na capa. */
  import { referenceOf, takesOf } from '../lib/app.svelte';
  import { shortDate } from '../lib/format';
  import { t } from '../lib/i18n';
  import type { Project } from '../lib/library';
  import Icon from './Icon.svelte';

  let { project, onopen, onmenu }: { project: Project; onopen: () => void; onmenu: (el: HTMLElement) => void } = $props();

  const COVERS = ['#b69cf2', '#f08a4b', '#5b8def', '#4cb8f0', '#f2b64c', '#62d66f', '#f06f9a', '#8f9bb3'];
  const color = $derived(COVERS[project.color % COVERS.length]);
  const takes = $derived(takesOf(project.id));
  const scores = $derived(takes.filter((x) => x.analysis).map((x) => x.analysis!.score));
  const best = $derived(scores.length ? Math.max(...scores) : null);
  const ref = $derived(referenceOf(project));
  const sub = $derived(
    !ref ? t('noReference') : takes.length === 0 ? t('noTakes') : takes.length === 1 ? t('takesCountOne') : t('takesCount', { n: takes.length }),
  );
  /** Mini linha de progresso na capa (últimos 8 takes). */
  const spark = $derived.by(() => {
    const s = scores.slice(-8);
    if (s.length < 2) return '';
    return s.map((v, i) => `${(i / (s.length - 1)) * 100},${100 - v}`).join(' ');
  });
  let menuBtn: HTMLButtonElement;
</script>

<article class="card project-card" style="--cover:{color}">
  <button class="cover" onclick={onopen} aria-label={project.name}>
    <span class="disc" aria-hidden="true"><span class="disc-label"></span></span>
    <span class="folder-back" aria-hidden="true"></span>
    <span class="folder-front">
      <span class="cover-top">{t('projectLabel')}</span>
      {#if spark}
        <svg class="cover-spark" viewBox="-4 -8 108 116" preserveAspectRatio="none" aria-hidden="true">
          <polyline points={spark} vector-effect="non-scaling-stroke" />
        </svg>
      {/if}
      <span class="cover-time">
        {#if best !== null}{best}%{:else}<Icon name="folder" size={11} />{/if}
      </span>
    </span>
  </button>
  <div class="card-meta">
    <div class="card-text">
      <h3>{project.name}</h3>
      <p>{sub}{best !== null ? ` · ${t('bestShort', { n: best })}` : takes.length ? '' : ` · ${shortDate(project.createdAt)}`}</p>
    </div>
    <button class="icon-btn" bind:this={menuBtn} aria-label={t('more')} onclick={() => onmenu(menuBtn)}>
      <Icon name="more" size={18} />
    </button>
  </div>
</article>
