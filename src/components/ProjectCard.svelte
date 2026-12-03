<script lang="ts">
  /** Linha de projeto na biblioteca: nome, melhor take, quantos takes e a etiqueta de projeto. */
  import { referenceOf, takesOf } from '../lib/app.svelte';
  import { shortDate } from '../lib/format';
  import { t } from '../lib/i18n';
  import Icon from './Icon.svelte';
  import type { Project } from '../lib/library';

  let { project, current = false, onopen, onmenu }: { project: Project; current?: boolean; onopen: () => void; onmenu: (el: HTMLElement) => void } =
    $props();

  const takes = $derived(takesOf(project.id));
  const scores = $derived(takes.filter((x) => x.analysis).map((x) => x.analysis!.score));
  const best = $derived(scores.length ? Math.max(...scores) : null);
  const ref = $derived(referenceOf(project));
  const sub = $derived(
    !ref ? t('noReference') : takes.length === 0 ? t('noTakes') : takes.length === 1 ? t('takesCountOne') : t('takesCount', { n: takes.length }),
  );
  let menuBtn: HTMLButtonElement;
</script>

<article class="card lrow ic project-card">
  <span class="lead" aria-hidden="true"><Icon name="folder" size={18} /></span>
  <button class="lrow-main" onclick={onopen} aria-current={current ? 'true' : undefined}>
    <span class="ln"><span class="k">{project.name}</span><span class="d"></span><span class="v">{best !== null ? `${best}%` : '—'}</span></span>
    <span class="meta">
      <span>{sub.toLowerCase()}{takes.length ? '' : ` · ${shortDate(project.createdAt)}`}</span>
    </span>
  </button>
  <button class="ib lrow-more" bind:this={menuBtn} aria-label={t('more')} onclick={() => onmenu(menuBtn)}><Icon name="more" size={20} /></button>
</article>
