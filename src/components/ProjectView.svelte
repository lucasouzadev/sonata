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
  import { scoreTone } from '../lib/theme.svelte';
  import GuideChart from './GuideChart.svelte';
  import Ghost from './Ghost.svelte';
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

  function scoreTag(v: number): string {
    const tone = scoreTone(v);
    return tone === 'good' ? 'hl' : tone === 'off' ? 'er' : 'pl';
  }

  function sourceLabel(): string {
    if (!ref) return '';
    return ref.source === 'link' ? t('srcLink') : ref.source === 'file' ? t('srcFile') : t('srcMic');
  }
</script>

<main class="scroll project-main">
  <div class="bar">
    <button class="back round" onclick={onback} aria-label={t('backTo', { place: t('library') })}><Icon name="back" size={18} /><span class="t">{t('library')}</span></button>
    <span class="grow"></span>
    <button
      id="btn-more"
      class="ib"
      bind:this={moreBtn}
      aria-label={t('more')}
      onclick={() =>
        (menu = {
          anchor: moreBtn,
          items: [
            { label: t('renameProjectAction'), icon: 'pencil', onselect: onrename },
            { label: ref ? t('changeReference') : t('addReference'), icon: 'target', onselect: () => (app.referenceSheet = project.id) },
            { label: t('deleteProject'), icon: 'trash', danger: true, onselect: ondelete },
          ],
        })}><Icon name="more" /></button
    >
  </div>
  <header class="hd">
    <h1 class="ttl s">{project.name}</h1>
    <p class="sub"><b>{t('projectLabel')}</b><span>{(takes.length === 1 ? t('takesCountOne') : takes.length ? t('takesCount', { n: takes.length }) : t('noTakes')).toLowerCase()}</span></p>
  </header>

  <div class="project-cols">
    <div class="project-side">
      {#if ref}
        <section class="ref-panel" data-testid="reference">
          <p class="cap">{t('chooseReference').toLowerCase()}</p>
          <div class="ln"><span class="k">{ref.title}</span><span class="d"></span><span class="v">{duration(ref.durationMs)}</span></div>
          <p class="meta">
            <span>{sourceLabel().toLowerCase()}{refNotes.length ? ` · ${t('notesCount', { n: refNotes.length })}` : ''}</span>
            <button class="br" onclick={toggleRef}><span class="t">{playing ? t('stopReference').toLowerCase() : t('playReference').toLowerCase()}</span></button>
          </p>
          {#if refNotes.length}
            <div class="ref-preview"><GuideChart {refNotes} durationMs={ref.durationMs} compact /></div>
          {:else}
            <p class="sum">{t('noNotes')}</p>
          {/if}
        </section>
      {:else}
        <section class="empty-panel">
          <Ghost>
            <div class="wn small">0</div>
            <p class="wcn">takes</p>
          </Ghost>
          <p class="cap">{t('noReference').toLowerCase()}</p>
          <p class="sum">{t('noReferenceBody')}</p>
          <button class="lrow-main" onclick={() => (app.referenceSheet = project.id)}>
            <span class="ln"><span class="k">{t('addReference').toLowerCase()}</span><span class="d"></span><span class="v">&gt;</span></span>
          </button>
        </section>
      {/if}

      <section class="progress-panel" data-testid="progress">
        <div class="rule" aria-hidden="true"></div>
        <p class="cap">{t('progress').toLowerCase()}</p>
        {#if scored.length >= 2}
          <ProgressChart takes={scored} onopen={openTake} />
          <dl class="stats">
            <div class="stat"><dt>{t('lastLabel')}</dt><dd>{last}<small>%</small></dd></div>
            <div class="stat"><dt>{t('bestLabel')}</dt><dd><span class="big hlb">{best}<small>%</small></span></dd></div>
            <div class="stat"><dt>{t('takesLabel')}</dt><dd>{takes.length}</dd></div>
          </dl>
        {:else}
          <p class="sum">{!ref ? t('progressNoRef') : scored.length === 1 ? t('progressOne') : t('progressEmpty')}</p>
        {/if}
      </section>
    </div>

    <section class="take-list" aria-label={t('takesLabel')}>
      {#if takes.length}
        <div class="rule mobile-only" aria-hidden="true"></div>
        <p class="cap">{t('takesLabel').toLowerCase()} <span class="tag ok">{takes.length}</span></p>
      {/if}
      {#each [...takes].reverse() as r (r.id)}
        <button class="lrow-main take-row" onclick={() => openTake(r.id)}>
          <span class="ln">
            <span class="k">{r.title}</span><span class="d"></span>
            <span class="v">{#if r.analysis}<span class="tag {scoreTag(r.analysis.score)}">{r.analysis.score}%</span>{:else}—{/if}</span>
          </span>
          <span class="meta">
            {shortDate(r.createdAt)} · {duration(r.durationMs)}{r.analysis ? ` · ${t('hits').toLowerCase()} ${r.analysis.hits}/${r.analysis.total}` : ''}
          </span>
        </button>
      {/each}
    </section>
  </div>
</main>

<footer class="dock project-dock">
  <button class="sq lt" aria-label={playing ? t('stopReference') : t('playReference')} title={playing ? t('stopReference') : t('playReference')} disabled={!ref} onclick={toggleRef}><Icon name={playing ? 'pause' : 'speaker'} size={22} /></button>
  {#if ref}
    <button id="btn-take" class="cta" onclick={() => { audio?.pause(); onrecord(); }}>
      <span class="dot" aria-hidden="true"></span>{t('recordTake')}
    </button>
  {:else}
    <button id="btn-take" class="cta" onclick={() => (app.referenceSheet = project.id)}><Icon name="target" size={20} />{t('addReference')}</button>
  {/if}
</footer>

{#if menu}
  <Menu anchor={menu.anchor} items={menu.items} label={project.name} onclose={() => (menu = null)} />
{/if}
