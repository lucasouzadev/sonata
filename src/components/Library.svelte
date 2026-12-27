<script lang="ts">
  /** Tela inicial: projetos e gravações em linhas de terminal; vazia, explica o app. */
  import Art from './Art.svelte';
  import { app, loadLibrary, groupedRecordings, projectMatches, sortedRecordings, totalSize } from '../lib/app.svelte';
  import { t } from '../lib/i18n';
  import { isNative } from '../lib/library';
  import { prefs, applyPrefs } from '../lib/tuner.svelte';
  import Icon from './Icon.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
  import MiniPlayer from './MiniPlayer.svelte';
  import ProjectCard from './ProjectCard.svelte';
  import RecordingCard from './RecordingCard.svelte';
  import Welcome from './Welcome.svelte';

  let { onquick, onexample, wide = false }: { onquick: () => void; onexample: () => void; wide?: boolean } = $props();

  let query = $state('');
  let sortOpen = $state(false);

  const list = $derived(sortedRecordings(query));
  const groups = $derived(groupedRecordings(list));
  const projects = $derived(projectMatches(query));
  const empty = $derived(app.recordings.length === 0 && app.projects.length === 0);
  const sortLabel = $derived(
    { newest: t('sortShortNewest'), oldest: t('sortShortOldest'), name: t('sortShortName'), longest: t('sortShortLongest') }[prefs.sort] ??
      t('sortShortNewest'),
  );
  const blocked = $derived(!app.loaded || !!app.libraryError);

  function openRecording(id: string) {
    app.openId = id;
    app.screen = 'recording';
  }

  function openProject(id: string) {
    app.openId = null;
    app.projectId = id;
    app.screen = 'project';
  }

  const sortItems = $derived.by((): MenuItem[] => {
    const opt = (label: string, v: typeof prefs.sort): MenuItem => ({
      label,
      checked: prefs.sort === v,
      onselect: () => {
        prefs.sort = v;
        void applyPrefs();
      },
    });
    return [opt(t('sortNewest'), 'newest'), opt(t('sortOldest'), 'oldest'), opt(t('sortName'), 'name'), opt(t('sortLongest'), 'longest')];
  });

  let sortBtn = $state<HTMLButtonElement>();
</script>

{#snippet newProject(hint: boolean)}
  <article class="lrow ic" class:one={!hint}>
    <span class="lead" aria-hidden="true"><Icon name="folderPlus" size={18} /></span>
    <button id="btn-new-project" class="lrow-main new" disabled={blocked} onclick={() => (app.referenceSheet = 'new')}>
      <span class="ln"><span class="k">{t('newProject')}</span></span>
      {#if hint}<span class="meta"><span>{t('newProjectHint')}</span></span>{/if}
    </button>
  </article>
{/snippet}

<main class="scroll library">
  <header class="hd">
    <h1 class="ttl">Sonata</h1>
    <p class="sub">{t('about')}</p>
  </header>

  {#if app.libraryError}
    <section class="empty" role="alert">
      <h2>{t('libraryUnavailable')}</h2>
      <p>{app.libraryError}</p>
      <button class="pill" onclick={() => void loadLibrary()}>{t('retry')}</button>
    </section>
  {:else if app.loaded && empty}
    {#if !wide}<Welcome {onexample} />{/if}
    {@render newProject(true)}
  {:else if app.loaded}
    <div class="srch">
      <Icon name="search" size={18} />
      <input
        id="lib-q"
        bind:value={query}
        type="text"
        inputmode="search"
        enterkeyhint="search"
        autocomplete="off"
        aria-label={t('search')}
        placeholder={t('search')}
        onkeydown={(e) => {
          if (e.key === 'Escape') query = '';
        }}
      />
      {#if query}<button class="ib" aria-label={t('close')} onclick={() => (query = '')}><Icon name="close" size={16} /></button>{/if}
    </div>

    {#if query && list.length === 0 && projects.length === 0}
      <section class="empty"><Art kind="flat" /><p>{t('noResults', { q: query })}</p></section>
    {:else}
      {#if projects.length || !query}
        <h2 class="cap">{t('projectsSection')}</h2>
        <div class="list" data-testid="project-grid">
          {#each projects as p (p.id)}
            <ProjectCard project={p} current={app.projectId === p.id && app.screen !== 'library'} onopen={() => openProject(p.id)} />
          {/each}
          {#if !query}{@render newProject(projects.length === 0)}{/if}
        </div>
      {/if}
      {#if list.length}
        <div class="cap-row">
          <h2 class="cap">{t('tabRecordings')}</h2>
          <button id="btn-sort" class="br" bind:this={sortBtn} aria-haspopup="menu" aria-label={`${t('sortBy')}: ${sortLabel}`} onclick={() => (sortOpen = true)}><span class="t">{sortLabel}</span></button>
        </div>
        <div class="list" data-testid="library-grid">
          {#each groups as g (g.label)}
            {#if g.label}<p class="grp">{g.label}</p>{/if}
            {#each g.items as rec (rec.id)}
              <RecordingCard {rec} current={app.screen === 'recording' && app.openId === rec.id} onopen={() => openRecording(rec.id)} />
            {/each}
          {/each}
        </div>
      {/if}
      {#if !query}<p class="foot">{t(isNative ? 'storageApp' : 'storageWeb', { size: totalSize() })}</p>{/if}
    {/if}
  {/if}
</main>

<MiniPlayer onopen={openRecording} />

<!-- Na tela larga, com outra tela aberta ao lado, a ação principal é a dela: esta fica discreta. -->
{#if app.screen !== 'recorder'}
  <footer class="dock">
    <button id="btn-quick" class="cta" class:quiet={app.screen !== 'library'} disabled={blocked} onclick={onquick}><span class="dot" aria-hidden="true"></span>{t('quickRecord')}</button>
  </footer>
{/if}

{#if sortOpen}
  <Menu anchor={sortBtn ?? null} items={sortItems} label={t('sortBy')} onclose={() => (sortOpen = false)} />
{/if}
