<script lang="ts">
  /** Tela inicial: a biblioteca em linhas de terminal, projetos primeiro e gravações depois. */
  import { app, projectFromRecording, projectMatches, sortedRecordings, toast, totalSize } from '../lib/app.svelte';
  import { t } from '../lib/i18n';
  import { isNative } from '../lib/library';
  import { prefs, applyPrefs } from '../lib/tuner.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
  import ProjectCard from './ProjectCard.svelte';
  import RecordingCard from './RecordingCard.svelte';
  import Sheet from './Sheet.svelte';

  let {
    onquick,
    onrenameproject,
    ondeleteproject,
  }: { onquick: () => void; onrenameproject: (id: string) => void; ondeleteproject: (id: string) => void } = $props();

  let tab = $state<'recordings' | 'folders'>('recordings');
  let query = $state('');
  let menu = $state<{ anchor: HTMLElement; items: MenuItem[]; label: string } | null>(null);
  let profileOpen = $state(false);

  const list = $derived(sortedRecordings(query));
  const projects = $derived(projectMatches(query));
  const empty = $derived(app.recordings.length === 0 && app.projects.length === 0);
  const sortLabel = $derived(
    { newest: t('sortShortNewest'), oldest: t('sortShortOldest'), name: t('sortShortName'), longest: t('sortShortLongest') }[prefs.sort] ??
      t('sortShortNewest'),
  );

  function openProject(id: string) {
    app.openId = null;
    app.projectId = id;
    app.screen = 'project';
  }

  function projectMenu(id: string, anchor: HTMLElement) {
    menu = {
      anchor,
      label: t('more'),
      items: [
        { label: t('renameProjectAction'), onselect: () => onrenameproject(id) },
        { label: t('changeReference'), onselect: () => (app.referenceSheet = id) },
        { label: t('deleteProject'), danger: true, onselect: () => ondeleteproject(id) },
      ],
    };
  }

  function sortMenu(anchor: HTMLElement) {
    const opt = (label: string, v: typeof prefs.sort): MenuItem => ({
      label,
      checked: prefs.sort === v,
      onselect: () => {
        prefs.sort = v;
        void applyPrefs();
      },
    });
    menu = {
      anchor,
      label: t('more'),
      items: [opt(t('sortNewest'), 'newest'), opt(t('sortOldest'), 'oldest'), opt(t('sortName'), 'name'), opt(t('sortLongest'), 'longest')],
    };
  }

  function cardMenu(id: string, anchor: HTMLElement) {
    menu = {
      anchor,
      label: t('more'),
      items: [
        { label: t('renameAction'), onselect: () => (app.renaming = id) },
        {
          label: t('useAsReference'),
          onselect: async () => {
            const p = await projectFromRecording(id);
            if (p) {
              openProject(p.id);
              toast(t('referenceSet'));
            }
          },
        },
        { label: t('delete'), danger: true, onselect: () => (app.deleting = id) },
      ],
    };
  }

  let sortBtn: HTMLButtonElement;
</script>

<main class="scroll library">
  <div class="bar">
    <span class="grow"></span>
    <button class="br" onclick={() => (profileOpen = true)}><span class="t">{t('profile').toLowerCase()}</span></button>
  </div>
  <div class="hd">
    <p class="pre">{'{'}{t('library').toLowerCase()}{'}'}</p>
    <h1 class="ttl">Sonata</h1>
    <p class="sub">{'{'}{t('tagline')}{'}'}</p>
  </div>
  {#if app.recordings.length || app.projects.length}
    <p class="sum">
      {app.recordings.length === 1 ? t('recordingsCountOne', { size: totalSize() }) : t('recordingsCount', { n: app.recordings.length, size: totalSize() })}{app
        .projects.length
        ? ` · ${app.projects.length === 1 ? t('projectsCountOne') : t('projectsCount', { n: app.projects.length })}`
        : ''}
    </p>
  {/if}
  <div class="srch">
    <label for="lib-q">{t('search').toLowerCase()}</label>
    <input
      id="lib-q"
      bind:value={query}
      type="search"
      autocomplete="off"
      placeholder={t('searchPlaceholder')}
      onkeydown={(e) => {
        if (e.key === 'Escape') query = '';
      }}
    />
  </div>
  <div class="tabs-row">
    <div class="tabs" role="tablist">
      <button class="br" role="tab" aria-selected={tab === 'recordings'} onclick={() => (tab = 'recordings')}><span class="t">{t('tabRecordings').toLowerCase()}</span></button>
      <button class="br" role="tab" aria-selected={tab === 'folders'} onclick={() => (tab = 'folders')}><span class="t">{t('tabFolders').toLowerCase()}</span></button>
    </div>
    <span class="grow"></span>
    <button id="btn-sort" class="br cb" bind:this={sortBtn} aria-label={t('more')} onclick={() => sortMenu(sortBtn)}><span class="t">{sortLabel}</span></button>
  </div>

  {#if tab === 'folders'}
    <section class="empty"><p>{t('foldersSoon')}</p></section>
  {:else if app.loaded && empty}
    <section class="empty">
      <h2>{t('emptyTitle')}</h2>
      <p>{t('emptyBody')}</p>
    </section>
  {:else if app.loaded && list.length === 0 && projects.length === 0}
    <section class="empty"><p>{t('noResults', { q: query })}</p></section>
  {:else}
    {#if projects.length}
      <div class="list" data-testid="project-grid">
        {#each projects as p (p.id)}
          <ProjectCard project={p} current={app.screen === 'project' && app.projectId === p.id} onopen={() => openProject(p.id)} onmenu={(el) => projectMenu(p.id, el)} />
        {/each}
      </div>
    {/if}
    <div class="list" data-testid="library-grid">
      {#each list as rec (rec.id)}
        <RecordingCard
          {rec}
          current={app.screen === 'recording' && app.openId === rec.id}
          onopen={() => {
            app.openId = rec.id;
            app.screen = 'recording';
          }}
          onmenu={(el) => cardMenu(rec.id, el)}
        />
      {/each}
    </div>
  {/if}
</main>

<footer class="dock">
  <button id="btn-quick" class="cta" onclick={onquick}><span class="dot" aria-hidden="true"></span>{t('quickRecord')}</button>
  <button id="btn-new-project" class="sq" aria-label={t('newProject')} onclick={() => (app.referenceSheet = 'new')}>+</button>
</footer>

{#if menu}
  <Menu anchor={menu.anchor} items={menu.items} label={menu.label} onclose={() => (menu = null)} />
{/if}

<Sheet open={profileOpen} label={t('profile')} onclose={() => (profileOpen = false)}>
  <h2>{t('profile')}</h2>
  <p class="hint">{t('storageLine', { n: app.recordings.length, size: totalSize() })}</p>
  {#if !isNative}<p class="hint">{t('webStorage')}</p>{/if}
  <button class="pill" onclick={() => (profileOpen = false)}>{t('close')}</button>
</Sheet>
