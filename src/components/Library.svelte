<script lang="ts">
  /** Tela inicial: a biblioteca em linhas de terminal, projetos primeiro e gravações depois. */
  import { app, loadLibrary, groupedRecordings, projectById, projectFromRecording, projectMatches, sortedRecordings, toast, totalSize } from '../lib/app.svelte';
  import { t } from '../lib/i18n';
  import { exportAudio } from '../lib/exportAudio';
  import { isNative } from '../lib/library';
  import { prefs, applyPrefs } from '../lib/tuner.svelte';
  import Icon from './Icon.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
  import MiniPlayer from './MiniPlayer.svelte';
  import ProjectCard from './ProjectCard.svelte';
  import RecordingCard from './RecordingCard.svelte';
  import Sheet from './Sheet.svelte';

  let {
    onquick,
    onrenameproject,
    ondeleteproject,
  }: { onquick: () => void; onrenameproject: (id: string) => void; ondeleteproject: (id: string) => void } = $props();

  let query = $state('');
  let menu = $state<{ anchor: HTMLElement; items: MenuItem[]; label: string } | null>(null);
  let profileOpen = $state(false);

  const list = $derived(sortedRecordings(query));
  const groups = $derived(groupedRecordings(list));
  const projects = $derived(projectMatches(query));
  const empty = $derived(app.recordings.length === 0 && app.projects.length === 0);
  const sortLabel = $derived(
    { newest: t('sortShortNewest'), oldest: t('sortShortOldest'), name: t('sortShortName'), longest: t('sortShortLongest') }[prefs.sort] ??
      t('sortShortNewest'),
  );

  function openRecording(id: string) {
    app.openId = id;
    app.screen = 'recording';
  }

  function openProject(id: string) {
    app.openId = null;
    app.projectId = id;
    app.screen = 'project';
  }

  function projectMenu(id: string, anchor: HTMLElement) {
    menu = {
      anchor,
      label: projectById(id)?.name ?? t('more'),
      items: [
        { label: t('renameProjectAction'), icon: 'pencil', onselect: () => onrenameproject(id) },
        { label: t('changeReference'), icon: 'target', onselect: () => (app.referenceSheet = id) },
        { label: t('deleteProject'), icon: 'trash', danger: true, onselect: () => ondeleteproject(id) },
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
      label: t('sortBy'),
      items: [opt(t('sortNewest'), 'newest'), opt(t('sortOldest'), 'oldest'), opt(t('sortName'), 'name'), opt(t('sortLongest'), 'longest')],
    };
  }

  function cardMenu(id: string, anchor: HTMLElement) {
    menu = {
      anchor,
      label: app.recordings.find((r) => r.id === id)?.title ?? t('more'),
      items: [
        { label: t('renameAction'), icon: 'pencil', onselect: () => (app.renaming = id) },
        { label: t('exportAudio'), icon: 'file', onselect: async () => {
          const rec = app.recordings.find((r) => r.id === id);
          if (rec) await exportAudio(rec).catch((e) => toast(t('exportFailed', { msg: String(e) })));
        } },
        {
          label: t('useAsReference'),
          icon: 'target',
          onselect: async () => {
            const p = await projectFromRecording(id);
            if (p) {
              openProject(p.id);
              toast(t('referenceSet'));
            }
          },
        },
        { label: t('delete'), icon: 'trash', danger: true, onselect: () => (app.deleting = id) },
      ],
    };
  }

  let sortBtn: HTMLButtonElement;
</script>

<main class="scroll library">
  <header class="hd">
    <div class="hd-row">
      <h1 class="ttl">Sonata</h1>
      <button class="ib" aria-label={t('profile')} onclick={() => (profileOpen = true)}><Icon name="device" size={22} /></button>
    </div>
    <p class="sub"><b>{t('library')}</b>{#if app.recordings.length || app.projects.length}<span>{app.recordings.length === 1 ? t('recordingsCountOne', { size: totalSize() }) : t('recordingsCount', { n: app.recordings.length, size: totalSize() })}</span>{/if}</p>
  </header>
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
      placeholder={t('searchPlaceholder')}
      onkeydown={(e) => {
        if (e.key === 'Escape') query = '';
      }}
    />
    {#if query}<button class="ib sm" aria-label={t('close')} onclick={() => (query = '')}><Icon name="close" size={16} /></button>{/if}
  </div>
  <div class="tabs-row">
<p class="cap">{t('tabRecordings')}</p>
    <span class="grow"></span>
    <button id="btn-sort" class="chip" bind:this={sortBtn} aria-haspopup="menu" aria-label={`${t('sortBy')}: ${sortLabel}`} onclick={() => sortMenu(sortBtn)}><Icon name="sort" size={15} /><span class="chip-v">{sortLabel}</span></button>
  </div>

  {#if app.libraryError}
    <section class="empty" role="alert">
      <h2>{t('libraryUnavailable')}</h2>
      <p>{app.libraryError}</p>
      <button class="pill" onclick={() => void loadLibrary()}>{t('retry')}</button>
    </section>
  {:else if app.loaded && empty}
    <section class="empty">
      <h2>{t('emptyTitle')}</h2>
      <p>{t('emptyBody')}</p>
    </section>
  {:else if app.loaded && list.length === 0 && projects.length === 0}
    <section class="empty"><p>{t('noResults', { q: query })}</p></section>
  {:else}
    {#if projects.length}
      <p class="cap">{t('projectsSection')}<span class="cnt">{projects.length}</span></p>
      <div class="list" data-testid="project-grid">
        {#each projects as p (p.id)}
          <ProjectCard project={p} current={app.screen === 'project' && app.projectId === p.id} onopen={() => openProject(p.id)} onmenu={(el) => projectMenu(p.id, el)} />
        {/each}
      </div>
    {/if}
    {#if list.length}<p class="cap">{t('tabRecordings')}<span class="cnt">{list.length}</span></p>{/if}
    <div class="list" data-testid="library-grid">
      {#each groups as g (g.label)}
        {#if g.label}<p class="grp">{g.label}</p>{/if}
        {#each g.items as rec (rec.id)}
          <RecordingCard
            {rec}
            current={app.screen === 'recording' && app.openId === rec.id}
            onopen={() => openRecording(rec.id)}
            onmenu={(el) => cardMenu(rec.id, el)}
          />
        {/each}
      {/each}
    </div>
  {/if}
</main>

<MiniPlayer onopen={openRecording} />

<footer class="dock">
  <button id="btn-quick" class="cta" disabled={!app.loaded || !!app.libraryError} onclick={onquick}><span class="dot" aria-hidden="true"></span>{t('quickRecord')}</button>
  <button id="btn-new-project" class="sq" disabled={!app.loaded || !!app.libraryError} aria-label={t('newProject')} title={t('newProject')} onclick={() => (app.referenceSheet = 'new')}><Icon name="folderPlus" size={22} /></button>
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
