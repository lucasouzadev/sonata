<script lang="ts">
  /**
   * Novo projeto / escolher referência. No celular é um sheet alto; em tela larga vira
   * painel centralizado (o mesmo Sheet). Quatro caminhos: gravar agora, uma gravação
   * solta, um arquivo do aparelho ou um link direto para um arquivo de áudio.
   */
  import { app, createProject, importReference, projectById, setReference, sortedRecordings, toast } from '../lib/app.svelte';
  import { duration, shortDate } from '../lib/format';
  import { t } from '../lib/i18n';
  import { decodeAndDetect, fetchLink, ImportError, readFile, type ImportedAudio } from '../lib/importAudio';
  import { prefs } from '../lib/tuner.svelte';
  import { INSTRUMENTS } from '../lib/music';
  import Icon from './Icon.svelte';
  import Sheet from './Sheet.svelte';

  let { onrecord }: { onrecord: (target: string, name: string) => void } = $props();

  const target = $derived(app.referenceSheet);
  const isNew = $derived(target === 'new');
  const project = $derived(isNew ? undefined : projectById(target));

  let name = $state('');
  let mode = $state<'menu' | 'library' | 'link'>('menu');
  let link = $state('');
  let busy = $state<string | null>(null);
  let error = $state<string | null>(null);
  let fileInput: HTMLInputElement;

  $effect(() => {
    if (target) {
      name = '';
      mode = 'menu';
      link = '';
      busy = null;
      error = null;
    }
  });

  const loose = $derived(mode === 'library' ? sortedRecordings('') : []);

  function close() {
    if (busy) return;
    app.referenceSheet = null;
  }

  function openProject(id: string) {
    app.referenceSheet = null;
    app.openId = null;
    app.projectId = id;
    app.screen = 'project';
  }

  async function ensureProject(fallback: string): Promise<string> {
    if (!isNew && target) return target;
    const p = await createProject(name.trim() || fallback);
    return p.id;
  }

  async function useRecording(id: string, title: string) {
    busy = t('analyzing');
    try {
      const pid = await ensureProject(title);
      await setReference(pid, id);
      openProject(pid);
      toast(t('referenceSet'));
    } catch (e) {
      error = t('importFailed', { msg: e instanceof Error ? e.message : String(e) });
    } finally {
      busy = null;
    }
  }

  function message(e: unknown): string {
    if (e instanceof ImportError) {
      switch (e.code) {
        case 'page':
          return t('errPage');
        case 'badUrl':
          return t('errBadUrl');
        case 'blocked':
          return t('errBlocked');
        case 'http':
          return t('errHttp', { code: e.message });
        case 'notAudio':
          return t('errNotAudio');
        case 'tooBig':
          return t('errTooBig');
        case 'decode':
          return t('errDecode');
        case 'empty':
          return t('errEmpty');
      }
    }
    return t('importFailed', { msg: e instanceof Error ? e.message : String(e) });
  }

  async function importAudio(get: () => Promise<ImportedAudio>, first: string) {
    error = null;
    busy = first;
    try {
      const audio = await get();
      busy = t('importing', { pct: 0 });
      const windowSize = INSTRUMENTS.find((i) => i.id === prefs.instrument)?.window ?? 4096;
      const detected = await decodeAndDetect(audio, {
        a4Hz: prefs.a4Hz,
        windowSize,
        onProgress: (p) => (busy = t('importing', { pct: Math.round(p * 100) })),
      });
      const pid = await ensureProject(audio.name);
      await importReference(pid, audio, detected);
      openProject(pid);
      toast(t('referenceSet'));
    } catch (e) {
      error = message(e);
    } finally {
      busy = null;
    }
  }

  function onfile() {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (f) void importAudio(() => readFile(f), t('analyzing'));
  }

  function onlink(e: SubmitEvent) {
    e.preventDefault();
    const url = link;
    void importAudio(() => fetchLink(url), t('downloading'));
  }
</script>

<Sheet open={target !== null} label={isNew ? t('newProject') : t('chooseReference')} onclose={close}>
  <h2>{isNew ? t('newProject') : (project?.name ?? t('chooseReference'))}</h2>
  {#if isNew}
    <input class="field" bind:value={name} maxlength="80" placeholder={t('projectName')} aria-label={t('projectName')} disabled={!!busy} />
  {/if}
  <p class="hint">{t('referenceHint')}</p>

  {#if busy}
    <p class="busy" role="status"><span class="spinner" aria-hidden="true"></span>{busy}</p>
  {:else if mode === 'library'}
    <div class="ref-list">
      <button class="ref-back" onclick={() => (mode = 'menu')}><Icon name="back" size={16} />{t('refLibrary')}</button>
      {#if loose.length === 0}
        <p class="hint">{t('noLoose')}</p>
      {:else}
        {#each loose as r (r.id)}
          <button class="ref-row" onclick={() => useRecording(r.id, r.title)}>
            <span class="ref-icon"><Icon name="wave" size={18} /></span>
            <span class="ref-text"><strong>{r.title}</strong><small>{shortDate(r.createdAt)} · {duration(r.durationMs)}{r.stats?.topNote ? ` · ${r.stats.topNote}` : ''}</small></span>
          </button>
        {/each}
      {/if}
    </div>
  {:else if mode === 'link'}
    <form class="stack" novalidate onsubmit={onlink}>
      <button type="button" class="ref-back" onclick={() => (mode = 'menu')}><Icon name="back" size={16} />{t('refLink')}</button>
      <!-- svelte-ignore a11y_autofocus -->
      <input class="field" type="url" inputmode="url" autocomplete="off" bind:value={link} oninput={() => (error = null)} placeholder={t('linkPlaceholder')} aria-label={t('refLink')} autofocus />
      <button type="submit" class="pill primary" disabled={!link.trim()}>{t('download')}</button>
    </form>
  {:else}
    <div class="ref-list">
      <button class="ref-row" onclick={() => onrecord(target ?? 'new', name)}>
        <span class="ref-icon rec"><Icon name="mic" size={18} /></span>
        <span class="ref-text"><strong>{t('refRecord')}</strong><small>{t('refRecordSub')}</small></span>
      </button>
      <button class="ref-row" onclick={() => (mode = 'library')}>
        <span class="ref-icon"><Icon name="folder" size={18} /></span>
        <span class="ref-text"><strong>{t('refLibrary')}</strong><small>{t('refLibrarySub')}</small></span>
      </button>
      <button class="ref-row" onclick={() => fileInput.click()}>
        <span class="ref-icon"><Icon name="file" size={18} /></span>
        <span class="ref-text"><strong>{t('refFile')}</strong><small>{t('refFileSub')}</small></span>
      </button>
      <button class="ref-row" onclick={() => (mode = 'link')}>
        <span class="ref-icon"><Icon name="wave" size={18} /></span>
        <span class="ref-text"><strong>{t('refLink')}</strong><small>{t('refLinkSub')}</small></span>
      </button>
    </div>
  {/if}
  {#if error}<p class="error-text" role="alert">{error}</p>{/if}
  <input bind:this={fileInput} type="file" accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.opus,.flac,.caf,.aif,.aiff" hidden onchange={onfile} />
  {#if !busy}<button class="pill ghost" onclick={close}>{t('cancel')}</button>{/if}
</Sheet>
