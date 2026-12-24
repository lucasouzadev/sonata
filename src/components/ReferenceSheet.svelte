<script lang="ts">
  /**
   * Novo projeto / escolher referência. No celular é um sheet alto; em tela larga vira
   * painel centralizado (o mesmo Sheet). Os quatro caminhos ficam na mesma folha:
   * gravar agora, um arquivo, um link direto ou uma gravação solta.
   */
  import { tick } from 'svelte';
  import { app, createProject, importReference, projectById, setReference, setVideo, sortedRecordings, toast } from '../lib/app.svelte';
  import { duration } from '../lib/format';
  import { t } from '../lib/i18n';
  import { decodeAndDetect, fetchLink, ImportError, readFile, type ImportedAudio } from '../lib/importAudio';
  import { prefs } from '../lib/tuner.svelte';
  import { youtubeId } from '../lib/youtube';
  import { INSTRUMENTS } from '../lib/music';
  import Icon from './Icon.svelte';
  import Sheet from './Sheet.svelte';

  let { onrecord }: { onrecord: (target: string, name: string) => void } = $props();

  const target = $derived(app.referenceSheet);
  const isNew = $derived(target === 'new');
  const project = $derived(isNew ? undefined : projectById(target));

  let name = $state('');
  let link = $state('');
  let busy = $state<string | null>(null);
  let error = $state<string | null>(null);
  let fileInput: HTMLInputElement;
  let linkInput = $state<HTMLInputElement>();

  $effect(() => {
    if (target) {
      name = '';
      link = '';
      busy = null;
      error = null;
    }
  });

  const loose = $derived(target ? sortedRecordings('') : []);
  const video = $derived(youtubeId(link));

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
    const p = await createProject(name.trim() || fallback, 'reference_sheet');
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

  /** Link do YouTube: nada é baixado, o vídeo passa a tocar dentro do projeto. */
  async function openLesson(id: string) {
    busy = t('analyzing');
    try {
      const pid = await ensureProject(t('lessonTitle'));
      await setVideo(pid, id);
      openProject(pid);
    } catch (e) {
      error = message(e);
    } finally {
      busy = null;
    }
  }

  async function onlink(e: SubmitEvent) {
    e.preventDefault();
    if (video) return openLesson(video);
    const url = link;
    await importAudio(() => fetchLink(url), t('downloading'));
    // Deu errado: o campo volta com o foco, para corrigir sem reabrir o teclado.
    if (error) {
      await tick();
      linkInput?.focus();
    }
  }
</script>

<Sheet open={target !== null} label={isNew ? t('newProject') : t('chooseReference')} onclose={close}>
  <h2>{isNew ? t('newProject') : (project?.name ?? t('chooseReference'))}</h2>
  {#if isNew}
    <input class="field" bind:value={name} maxlength="80" enterkeyhint="done" onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} placeholder={t('projectName')} aria-label={t('projectName')} disabled={!!busy} />
  {/if}
  <p class="hint">{t('referenceHint')}</p>

  {#if error}<p class="error-text" role="alert">{error}</p>{/if}
  {#if busy}
    <p class="busy" role="status"><span class="spinner" aria-hidden="true"></span>{busy}</p>
  {:else}
    <div class="ref-list">
      <button class="ref-row" onclick={() => onrecord(target ?? 'new', name)}>
        <span class="ref-icon"><Icon name="record" /></span>
        <span class="ref-text"><strong>{t('refRecord')}</strong><small>{t('refRecordSub')}</small></span>
      </button>
      <button class="ref-row" onclick={() => fileInput.click()}>
        <span class="ref-icon"><Icon name="file" /></span>
        <span class="ref-text"><strong>{t('refFile')}</strong><small>{t('refFileSub')}</small></span>
      </button>
      <form class="ref-link" novalidate onsubmit={onlink}>
        <span class="ref-icon"><Icon name="link" /></span>
        <input bind:this={linkInput} class="field" type="url" inputmode="url" enterkeyhint="go" autocomplete="off" bind:value={link} oninput={() => (error = null)} placeholder={t('refLink')} aria-label={t('refLink')} />
        {#if link.trim()}<button type="submit" class="br"><span class="t">{(video ? t('openLesson') : t('download')).toLowerCase()}</span></button>{/if}
      </form>
    </div>
    {#if loose.length}
      <h3 class="cap">{t('refLibrary')}</h3>
      <div class="ref-list">
        {#each loose as r (r.id)}
          <button class="lrow-main ref-pick" onclick={() => useRecording(r.id, r.title)}>
            <span class="ln"><span class="k">{r.title}</span><span class="d"></span><span class="v">{duration(r.durationMs)}</span></span>
          </button>
        {/each}
      </div>
    {/if}
  {/if}
  <input bind:this={fileInput} type="file" accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.opus,.flac,.caf,.aif,.aiff" hidden onchange={onfile} />
  {#if !busy}<button class="pill ghost cancel" onclick={close}>{t('cancel')}</button>{/if}
</Sheet>
