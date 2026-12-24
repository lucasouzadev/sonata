<script lang="ts">
  /** Linha de projeto na biblioteca: nome, melhor take e quantos takes. */
  import { referenceOf, takesOf } from '../lib/app.svelte';
  import { t } from '../lib/i18n';
  import Icon from './Icon.svelte';
  import type { Project } from '../lib/library';

  let { project, current = false, onopen }: { project: Project; current?: boolean; onopen: () => void } = $props();

  const takes = $derived(takesOf(project.id));
  const scores = $derived(takes.filter((x) => x.analysis).map((x) => x.analysis!.score));
  const best = $derived(scores.length ? Math.max(...scores) : null);
  const ref = $derived(referenceOf(project));
  const sub = $derived(
    !ref ? t(project.videoId ? 'lessonTitle' : 'noReference') : takes.length === 0 ? t('noTakes') : takes.length === 1 ? t('takesCountOne') : t('takesCount', { n: takes.length }),
  );
</script>

<article class="card lrow ic project-card">
  <span class="lead" aria-hidden="true"><Icon name="folder" size={18} /></span>
  <button class="lrow-main" onclick={onopen} aria-current={current ? 'true' : undefined}>
    <span class="ln"><span class="k">{project.name}</span><span class="d"></span><span class="v">{best !== null ? t('bestShort', { n: best }) : ''}</span></span>
    <span class="meta"><span>{sub.toLowerCase()}</span></span>
  </button>
</article>
