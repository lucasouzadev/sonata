<script lang="ts">
  /**
   * Um projeto: a referência (com a prévia das notas), a linha de progresso entre os
   * takes e a lista de takes. A barra de baixo grava um take novo.
   */
  import Art from './Art.svelte';
  import { onDestroy } from 'svelte';

  import { segmentNotes, tuningOffset, type Note } from '../lib/analysis';
  import { app, referenceOf, refreshAnalyses, takesOf, toast, trackOf } from '../lib/app.svelte';
  import { duration, shortDate } from '../lib/format';
  import { t } from '../lib/i18n';
  import { library, type Project } from '../lib/library';
  import { scoreTone } from '../lib/theme.svelte';
  import Actions from './Actions.svelte';
  import GuideChart from './GuideChart.svelte';
  import Icon from './Icon.svelte';
  import LessonPanel from './LessonPanel.svelte';
  import ProgressChart from './ProgressChart.svelte';

  let {
    project,
    onback,
    onrecord,
    onrename,
    ondelete,
  }: { project: Project; onback: () => void; onrecord: () => void; onrename: () => void; ondelete: () => void } = $props();

  const ref = $derived(referenceOf(project));
  const takes = $derived(takesOf(project.id));
  const scored = $derived(takes.filter((r) => r.analysis));
  const best = $derived(scored.length ? Math.max(...scored.map((r) => r.analysis!.score)) : null);

  let refNotes = $state.raw<Note[]>([]);

  $effect(() => {
    const id = ref?.id;
    let alive = true;
    refNotes = [];
    if (id)
      void trackOf(id).then((tr) => {
        if (alive && tr) refNotes = segmentNotes(tr, tuningOffset(tr));
      });
    return () => {
      alive = false;
    };
  });

  $effect(() => {
    void refreshAnalyses(project.id);
  });

  // Ouvir a referência sem sair do projeto.
  let audio: HTMLAudioElement | null = null;
  let playing = $state(false);
  async function toggleRef() {
    if (!ref) return;
    if (playing && audio) {
      audio.pause();
      return;
    }
    try {
      const url = await library.audioUrl(ref.id);
      if (!audio || audio.dataset.id !== ref.id) {
        audio?.pause();
        audio = new Audio(url);
        audio.dataset.id = ref.id;
        audio.onplay = () => (playing = true);
        audio.onpause = audio.onended = () => (playing = false);
      }
      await audio.play();
    } catch {
      toast(t('audioMissing'));
    }
  }
  onDestroy(() => audio?.pause());

  /** Referência em que nada foi reconhecido: não há com o que comparar. */
  const emptyRef = $derived(!!ref?.stats && !ref.stats.voiced);

  function openTake(id: string) {
    audio?.pause();
    app.openId = id;
    app.screen = 'recording';
  }

  function scoreTag(v: number): string {
    const tone = scoreTone(v);
    return tone === 'good' ? 'hl' : tone === 'off' ? 'er' : 'pl';
  }
</script>

<main class="scroll project-main">
  <div class="bar">
    <button class="back round" onclick={onback} aria-label={t('backTo', { place: t('library') })}><Icon name="back" size={18} /><span class="t">{t('library')}</span></button>
  </div>
  <header class="hd">
    <h1 class="ttl s">{project.name}</h1>
    <p class="sub">{takes.length === 1 ? t('takesCountOne') : takes.length ? t('takesCount', { n: takes.length }) : t('projectLabel')}</p>
  </header>

  {#if project.videoId}
    {#key project.id}<LessonPanel {project} />{/key}
  {/if}

  <!-- Ordem de quem estuda: evoluí? qual take? contra o quê? -->
  <div class="project-cols" class:solo={!takes.length}>
    <section class="progress-panel" data-testid="progress">
      {#if scored.length >= 2}
        <h2 class="cap">{t('progress')}<span class="v">{t('bestShort', { n: best ?? 0 })}</span></h2>
        <ProgressChart takes={scored} onopen={openTake} />
      {:else}
        {#if !takes.length}<Art kind="ring" />{/if}
        <p class="next">{!ref ? t(project.videoId ? 'lessonNext' : 'noReferenceBody') : emptyRef ? t('noNotesRef') : takes.length ? t('progressOne') : t('progressEmpty')}</p>
      {/if}
    </section>

    {#if takes.length}
      <section class="take-list" aria-label={t('takesLabel')}>
        <h2 class="cap">{t('takesLabel')}</h2>
        {#each [...takes].reverse() as r (r.id)}
          <button class="lrow-main take-row" onclick={() => openTake(r.id)}>
            <span class="ln">
              <span class="k">{r.title}</span><span class="d"></span>
              <span class="v">{#if r.analysis}<span class="tag {scoreTag(r.analysis.score)}">{r.analysis.score}%</span>{:else}—{/if}</span>
            </span>
            <span class="meta">{shortDate(r.createdAt)}{r.analysis ? ` · ${t('notesRight', { hits: r.analysis.hits, total: r.analysis.total })}` : ''}</span>
          </button>
        {/each}
      </section>
    {/if}

    <div class="project-side">
      {#if ref}
        <section class="ref-panel" data-testid="reference">
          <h2 class="cap">{t('referenceTitle')}</h2>
          <div class="ln"><span class="k">{ref.title}</span><span class="d"></span><span class="v">{refNotes.length ? t('notesCount', { n: refNotes.length }) : duration(ref.durationMs)}</span></div>
          {#if refNotes.length}
            <div class="ref-preview"><GuideChart {refNotes} durationMs={ref.durationMs} compact /></div>
          {/if}
          <div class="actions">
            <button id="btn-listen" class="br" aria-pressed={playing} aria-label={playing ? t('stopReference') : t('playReference')} onclick={toggleRef}><span class="t">{playing ? t('stop').toLowerCase() : t('listen')}</span></button>
            <button id="btn-change-ref" class="br" aria-label={t('changeReference')} onclick={() => (app.referenceSheet = project.id)}><span class="t">{t('change')}</span></button>
          </div>
        </section>
      {/if}
      <h2 class="cap">{t('projectLabel')}</h2>
      <Actions items={[{ label: t('renameAction'), onselect: onrename }, { label: t('deleteAction'), danger: true, onselect: ondelete }]} />
    </div>
  </div>
</main>

<footer class="dock project-dock">
  {#if ref && !emptyRef}
    <button id="btn-take" class="cta" onclick={() => { audio?.pause(); onrecord(); }}>
      <span class="dot" aria-hidden="true"></span>{t('recordTake')}
    </button>
  {:else}
    <button id="btn-take" class="cta" onclick={() => (app.referenceSheet = project.id)}>{ref ? t('changeReference') : project.videoId ? t('lessonRecord') : t('addReference')}</button>
  {/if}
</footer>
