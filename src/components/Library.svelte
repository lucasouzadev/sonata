<script lang="ts">
  /** Tela inicial: todas as gravações ("All Project" da referência). */
  import { app, projectFromRecording, projectMatches, sortedRecordings, toast, totalSize } from '../lib/app.svelte';
  import { t } from '../lib/i18n';
  import { isNative } from '../lib/library';
  import { prefs, applyPrefs } from '../lib/tuner.svelte';
  import Icon from './Icon.svelte';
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
  let searching = $state(false);
  let query = $state('');
  let searchInput = $state<HTMLInputElement>();
  let menu = $state<{ anchor: HTMLElement; items: MenuItem[]; label: string } | null>(null);
  let profileOpen = $state(false);

  const list = $derived(sortedRecordings(query));
  const projects = $derived(projectMatches(query));
  const empty = $derived(app.recordings.length === 0 && app.projects.length === 0);

  function openProject(id: string) {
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

  function openSearch() {
    searching = true;
    queueMicrotask(() => searchInput?.focus());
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

  let moreBtn: HTMLButtonElement;
</script>

<header class="bar">
  <button class="round" aria-label={t('profile')} onclick={() => (profileOpen = true)}><Icon name="user" size={26} /></button>
  {#if searching}
    <input
      class="search-input"
      bind:this={searchInput}
      bind:value={query}
      type="search"
      placeholder={t('searchPlaceholder')}
      aria-label={t('search')}
      onkeydown={(e) => {
        if (e.key === 'Escape') {
          query = '';
          searching = false;
        }
      }}
    />
  {:else}
    <h1>{t('allRecordings')}</h1>
  {/if}
  <div class="bar-right">
    <button
      class="round"
      aria-label={searching ? t('close') : t('search')}
      onclick={() => {
        if (searching) {
          query = '';
          searching = false;
        } else openSearch();
      }}
    >
      <Icon name={searching ? 'close' : 'search'} />
    </button>
    <button class="round" bind:this={moreBtn} aria-label={t('more')} onclick={() => sortMenu(moreBtn)}><Icon name="more" /></button>
  </div>
</header>

<main class="scroll library">
  <div class="tabs-row">
    <div class="tabs" role="tablist">
      <button role="tab" aria-selected={tab === 'recordings'} onclick={() => (tab = 'recordings')}><Icon name="file" size={16} />{t('tabRecordings')}</button>
      <button role="tab" aria-selected={tab === 'folders'} onclick={() => (tab = 'folders')}><Icon name="folder" size={16} />{t('tabFolders')}</button>
    </div>
  </div>

  {#if tab === 'folders'}
    <section class="empty"><p>{t('foldersSoon')}</p></section>
  {:else if app.loaded && empty}
    <section class="empty">
      <span class="empty-disc" aria-hidden="true"><span class="disc"><span class="disc-label"></span></span></span>
      <h2>{t('emptyTitle')}</h2>
      <p>{t('emptyBody')}</p>
    </section>
  {:else if app.loaded && list.length === 0 && projects.length === 0}
    <section class="empty"><p>{t('noResults', { q: query })}</p></section>
  {:else}
    {#if projects.length}
      <h2 class="section-title">{t('projectsSection')}</h2>
      <div class="grid" data-testid="project-grid">
        {#each projects as p (p.id)}
          <ProjectCard project={p} onopen={() => openProject(p.id)} onmenu={(el) => projectMenu(p.id, el)} />
        {/each}
      </div>
      {#if list.length}<h2 class="section-title">{t('recordingsSection')}</h2>{/if}
    {/if}
    <div class="grid" data-testid="library-grid">
      {#each list as rec (rec.id)}
        <RecordingCard
          {rec}
          onopen={() => {
            app.openId = rec.id;
            app.screen = 'recording';
          }}
          onmenu={(el) => cardMenu(rec.id, el)}
        />
      {/each}
    </div>
    {#if app.recordings.length}
      <p class="foot-note">
        {app.recordings.length === 1 ? t('recordingsCountOne', { size: totalSize() }) : t('recordingsCount', { n: app.recordings.length, size: totalSize() })}
      </p>
    {/if}
  {/if}
</main>

<footer class="dock">
  <button id="btn-quick" class="quick-pill" onclick={onquick}>
    <span class="mini-disc" aria-hidden="true"><span class="disc-label"></span></span>
    <span class="qp-text"><strong>{t('quickRecord')}</strong><small>{t('quickRecordSub')}</small></span>
  </button>
  <button id="btn-new-project" class="round big" aria-label={t('newProject')} onclick={() => (app.referenceSheet = 'new')}><Icon name="plus" size={22} /></button>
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
