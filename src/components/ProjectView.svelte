<script lang="ts">
  /**
   * Um projeto: a referência (com a prévia das notas), a linha de progresso entre os
   * takes e a lista de takes. A barra de baixo grava um take novo.
   */
  import { onDestroy } from 'svelte';

  import { segmentNotes, tuningOffset, type Note } from '../lib/analysis';
  import { app, referenceOf, refreshAnalyses, takesOf, toast, trackOf } from '../lib/app.svelte';
  import { duration, shortDate } from '../lib/format';
  import { t } from '../lib/i18n';
  import { library, type Project } from '../lib/library';
  import { TUNE_COLORS } from '../lib/music';
  import GuideChart from './GuideChart.svelte';
  import Icon from './Icon.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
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
  const last = $derived(scored.length ? scored[scored.length - 1].analysis!.score : null);
  const best = $derived(scored.length ? Math.max(...scored.map((r) => r.analysis!.score)) : null);

  let refNotes = $state.raw<Note[]>([]);
  let menu = $state<{ anchor: HTMLElement; items: MenuItem[] } | null>(null);
  let moreBtn: HTMLButtonElement;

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

  function openTake(id: string) {
    audio?.pause();
    app.openId = id;
    app.screen = 'recording';
  }

  function scoreColor(v: number): string {
    return v >= 80 ? TUNE_COLORS.good : v >= 50 ? TUNE_COLORS.near : TUNE_COLORS.off;
  }

  function sourceLabel(): string {
    if (!ref) return '';
    return ref.source === 'link' ? t('srcLink') : ref.source === 'file' ? t('srcFile') : t('srcMic');
  }
</script>

<header class="bar">
  <button class="round" aria-label={t('back')} onclick={onback}><Icon name="back" /></button>
  <div class="title">
    <h1>{project.name}</h1>
    <p>{takes.length === 1 ? t('takesCountOne') : takes.length ? t('takesCount', { n: takes.length }) : t('noTakes')}</p>
  </div>
  <div class="bar-right">
    <button
      class="round"
      bind:this={moreBtn}
      aria-label={t('more')}
      onclick={() =>
        (menu = {
          anchor: moreBtn,
          items: [
            { label: t('renameProjectAction'), onselect: onrename },
            { label: ref ? t('changeReference') : t('addReference'), onselect: () => (app.referenceSheet = project.id) },
            { label: t('deleteProject'), danger: true, onselect: ondelete },
          ],
        })}><Icon name="more" /></button
    >
  </div>
</header>

<main class="scroll project-main">
  <div class="project-cols">
    <div class="project-side">
      {#if ref}
        <section class="panel ref-panel" data-testid="reference">
          <div class="panel-head">
            <div>
              <h2>{t('chooseReference')}</h2>
              <p>{ref.title} · {sourceLabel()} · {duration(ref.durationMs)}{refNotes.length ? ` · ${t('notesCount', { n: refNotes.length })}` : ''}</p>
            </div>
            <button class="round" aria-label={playing ? t('stopReference') : t('playReference')} onclick={toggleRef}>
              <Icon name={playing ? 'pause' : 'play'} size={18} />
            </button>
          </div>
          {#if refNotes.length}
            <div class="ref-preview"><GuideChart {refNotes} durationMs={ref.durationMs} compact /></div>
          {:else}
            <p class="hint">{t('noNotes')}</p>
          {/if}
        </section>
      {:else}
        <section class="panel empty-panel">
          <span class="empty-disc small" aria-hidden="true"><span class="disc"><span class="disc-label"></span></span></span>
          <h2>{t('noReference')}</h2>
          <p class="hint">{t('noReferenceBody')}</p>
          <button class="pill primary" onclick={() => (app.referenceSheet = project.id)}>{t('addReference')}</button>
        </section>
      {/if}

      <section class="panel" data-testid="progress">
        <div class="panel-head">
          <h2>{t('progress')}</h2>
        </div>
        {#if scored.length >= 2}
          <ProgressChart takes={scored} onopen={openTake} />
          <dl class="stats">
            <div><dt>{t('lastLabel')}</dt><dd>{last}%</dd></div>
            <div><dt>{t('bestLabel')}</dt><dd>{best}%</dd></div>
            <div><dt>{t('takesLabel')}</dt><dd>{takes.length}</dd></div>
          </dl>
        {:else}
          <p class="hint">{!ref ? t('progressNoRef') : scored.length === 1 ? t('progressOne') : t('progressEmpty')}</p>
        {/if}
      </section>
    </div>

    <section class="take-list" aria-label={t('takesLabel')}>
      {#each [...takes].reverse() as r (r.id)}
        <button class="take-row" onclick={() => openTake(r.id)}>
          <span class="take-score" style="--tint:{r.analysis ? scoreColor(r.analysis.score) : 'var(--ink-3)'}">
            {r.analysis ? `${r.analysis.score}%` : '—'}
          </span>
          <span class="ref-text">
            <strong>{r.title}</strong>
            <small>
              {shortDate(r.createdAt)} · {duration(r.durationMs)}{r.analysis
                ? ` · ${t('hits').toLowerCase()} ${r.analysis.hits}/${r.analysis.total}`
                : ''}
            </small>
          </span>
          <Icon name="play" size={14} />
        </button>
      {/each}
    </section>
  </div>
</main>

<footer class="dock project-dock">
  <button class="round big" aria-label={playing ? t('stopReference') : t('playReference')} disabled={!ref} onclick={toggleRef}>
    <Icon name={playing ? 'pause' : 'speaker'} />
  </button>
  <span class="grow"></span>
  <button id="btn-take" class="record-pill" disabled={!ref} onclick={() => { audio?.pause(); onrecord(); }}>
    <span class="rec-dot" aria-hidden="true"></span>
    <span>{t('recordTake')}</span>
  </button>
</footer>

{#if menu}
  <Menu anchor={menu.anchor} items={menu.items} label={t('more')} onclose={() => (menu = null)} />
{/if}
