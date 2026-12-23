<script lang="ts">
  import { untrack } from 'svelte';
  import { unlockWebAudio } from 'sonata-audio';

  import Library from './components/Library.svelte';
  import ProjectView from './components/ProjectView.svelte';
  import Recorder from './components/Recorder.svelte';
  import RecordingView from './components/RecordingView.svelte';
  import ReferenceSheet from './components/ReferenceSheet.svelte';
  import Sheet from './components/Sheet.svelte';
  import Welcome from './components/Welcome.svelte';
  import {
    app,
    createExample,
    createProject,
    deleteProject,
    deleteRecording,
    loadLibrary,
    projectById,
    renameProject,
    renameRecording,
    saveEnded,
    toast,
  } from './lib/app.svelte';
  import { t } from './lib/i18n';
  import { initKeyboard } from './lib/keyboard';
  import { initTheme } from './lib/theme.svelte';
  import { initTuner, setTunerHooks, startTuner, stopRecording, stopTuner, tuner } from './lib/tuner.svelte';
  import { track, trackScreen } from './lib/observability/analytics';

  initTheme();
  $effect(() => initKeyboard());
  initTuner();

  /** Tela larga: biblioteca fixa à esquerda e a tela ativa à direita, como no protótipo. */
  // Um aviso vale para a tela em que nasceu: ao navegar, o antigo sai.
  $effect(() => {
    void [app.screen, app.openId, app.projectId];
    untrack(() => {
      if (app.toast && Date.now() - app.toast.key > 1000) app.toast = null;
    });
  });

  const wideMq = typeof matchMedia !== 'undefined' ? matchMedia('(min-width: 1024px)') : null;
  let wide = $state(wideMq?.matches ?? false);
  $effect(() => {
    if (!wideMq) return;
    const on = () => (wide = wideMq.matches);
    wideMq.addEventListener('change', on);
    return () => wideMq.removeEventListener('change', on);
  });
  setTunerHooks({
    notify: toast,
    ended: async (e) => {
      const target = app.recordTarget;
      const rec = await saveEnded(e);
      // Parou pelo botão: fecha a gravação e abre o que acabou de gravar.
      // A referência de um projeto volta para o projeto; um take abre já comparado.
      if (!e.auto && app.screen === 'recorder') {
        await stopTuner();
        app.recordTarget = null;
        if (target?.role === 'reference') {
          app.openId = null;
          app.projectId = target.projectId;
          app.screen = 'project';
          if (rec?.stats?.voiced) toast(t('referenceSet'));
        } else if (rec) {
          app.openId = rec.id;
          app.screen = 'recording';
        } else app.screen = target ? 'project' : 'library';
      }
    },
  });
  void loadLibrary();

  // One `$pageview` per screen; the path is the screen name, never an id or a title.
  $effect(() => trackScreen(`/${app.screen}`));

  const openRec = $derived(app.openId ? (app.recordings.find((r) => r.id === app.openId) ?? null) : null);

  function quickRecord() {
    // No próprio toque, antes de qualquer await (Safari do iPhone).
    unlockWebAudio();
    app.recordTarget = null;
    app.screen = 'recorder';
    void startTuner();
    track('tuner_started', { target: 'quick' });
  }

  function recordTake(projectId: string) {
    unlockWebAudio();
    app.projectId = projectId;
    app.recordTarget = { projectId, role: 'take' };
    app.screen = 'recorder';
    void startTuner();
    track('tuner_started', { target: 'take' });
  }

  /** "Gravar agora" no sheet de referência; 'new' cria o projeto antes. */
  async function recordReference(target: string, name: string) {
    unlockWebAudio();
    app.referenceSheet = null;
    app.openId = null;
    app.screen = 'recorder';
    void startTuner();
    track('tuner_started', { target: 'reference' });
    const projectId = target === 'new' ? (await createProject(name, 'record_now')).id : target;
    app.projectId = projectId;
    app.recordTarget = { projectId, role: 'reference' };
  }

  async function leaveRecorder() {
    if (tuner.recording) {
      await stopRecording();
      if (app.screen !== 'recorder') return;
    }
    app.screen = app.openId ? 'recording' : app.recordTarget || app.projectId ? 'project' : 'library';
    app.recordTarget = null;
    await stopTuner();
  }

  function closeRecording() {
    const pid = openRec?.projectId;
    app.openId = null;
    if (pid && projectById(pid)) {
      app.projectId = pid;
      app.screen = 'project';
    } else app.screen = 'library';
  }

  function closeProject() {
    app.projectId = null;
    app.screen = 'library';
  }

  async function goBack() {
    if (app.screen === 'recorder') await leaveRecorder();
    else if (app.screen === 'recording') closeRecording();
    else if (app.screen === 'project') closeProject();
  }

  /**
   * O voltar do navegador (e do Android) faz o mesmo que o voltar da tela. Fora da
   * biblioteca, ou com uma folha aberta, existe sempre uma entrada a mais no histórico:
   * voltar gasta essa entrada, fecha a folha ou recua um passo e, se ainda houver para
   * onde voltar, a entrada é reposta.
   */
  let guarded = false;
  let ownBack = false;
  function syncHistory() {
    const deep = app.screen !== 'library' || document.querySelector('dialog[open]') !== null;
    if (deep && !guarded) {
      history.pushState({ sonata: true }, '');
      guarded = true;
    } else if (!deep && guarded) {
      guarded = false;
      ownBack = true;
      history.back();
    }
  }
  $effect(() => {
    void app.screen;
    syncHistory();
  });
  // As folhas abrem e fecham em vários componentes: o que conta é haver um <dialog> aberto.
  $effect(() => {
    const dialogs = new MutationObserver(syncHistory);
    dialogs.observe(document.body, { subtree: true, childList: true, attributeFilter: ['open'] });
    return () => dialogs.disconnect();
  });
  async function onpopstate() {
    if (ownBack) {
      ownBack = false;
      // Abriu outra tela antes de o navegador terminar de voltar: repõe a entrada.
      if (guarded) history.pushState({ sonata: true }, '');
      return;
    }
    if (!guarded) return;
    guarded = false;
    const sheet = [...document.querySelectorAll('dialog[open]')].pop();
    if (sheet) sheet.dispatchEvent(new Event('cancel', { cancelable: true }));
    else await goBack();
    syncHistory();
  }

  async function openExample() {
    const p = await createExample();
    if (!p || app.screen !== 'library') return;
    app.openId = null;
    app.projectId = p.id;
    app.screen = 'project';
  }

  let renameValue = $state('');
  $effect(() => {
    if (app.renaming) renameValue = app.recordings.find((r) => r.id === app.renaming)?.title ?? '';
  });
  const deletingRec = $derived(app.deleting ? app.recordings.find((r) => r.id === app.deleting) : undefined);
  const openProject = $derived(app.screen === 'project' ? projectById(app.projectId) : undefined);

  let renamingProject = $state<string | null>(null);
  let projectName = $state('');
  let deletingProject = $state<string | null>(null);
  const deletingProj = $derived(projectById(deletingProject));
  function startRenameProject(id: string) {
    projectName = projectById(id)?.name ?? '';
    renamingProject = id;
  }

  function onkey(e: KeyboardEvent) {
    if (app.screen !== 'library' || app.renaming || app.deleting || app.referenceSheet || renamingProject || deletingProject) return;
    const el = e.target as HTMLElement | null;
    if (el?.closest('input, textarea, select, button, dialog')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      quickRecord();
    }
  }
</script>

<svelte:window onkeydown={onkey} {onpopstate} />

<div class="crt">
<div class="app" class:wide data-screen={app.screen}>
  <div class="panes">
  {#if wide}
    <div class="pane pane-lib">
      <Library wide onquick={quickRecord} onexample={openExample} />
    </div>
  {/if}
  <div class="pane screen" data-screen={app.screen}>
  {#if app.screen === 'recorder'}
    <Recorder onback={leaveRecorder} />
  {:else if app.screen === 'recording' && openRec}
    <RecordingView
      rec={openRec}
      onback={closeRecording}
      onnew={() => {
        const pid = openRec.role === 'take' ? openRec.projectId : undefined;
        if (pid) recordTake(pid);
        else quickRecord();
      }}
    />
  {:else if openProject}
    <ProjectView
      project={openProject}
      onback={closeProject}
      onrecord={() => openProject && recordTake(openProject.id)}
      onrename={() => openProject && startRenameProject(openProject.id)}
      ondelete={() => openProject && (deletingProject = openProject.id)}
    />
  {:else if wide}
    <main class="scroll idle">
      {#if app.loaded && !app.recordings.length && !app.projects.length && !app.libraryError}
        <Welcome onexample={openExample} />
      {:else if app.loaded}
        <p class="sum center">{t('pickOne')}</p>
      {/if}
    </main>
  {:else}
    <Library onquick={quickRecord} onexample={openExample} />
  {/if}
  </div>
  </div>
</div>
</div>

<Sheet open={app.renaming !== null} label={t('rename')} onclose={() => (app.renaming = null)}>
  <h2>{t('rename')}</h2>
  <form
    class="stack"
    onsubmit={(e) => {
      e.preventDefault();
      const id = app.renaming;
      app.renaming = null;
      if (id) void renameRecording(id, renameValue);
    }}
  >
    <!-- svelte-ignore a11y_autofocus -->
    <input class="field" bind:value={renameValue} maxlength="80" autofocus enterkeyhint="done" aria-label={t('rename')} />
    <div class="buttons">
      <button type="button" class="pill cancel" onclick={() => (app.renaming = null)}>{t('cancel')}</button>
      <button type="submit" class="pill primary">{t('save')}</button>
    </div>
  </form>
</Sheet>

<Sheet open={app.deleting !== null} label={t('delete')} onclose={() => (app.deleting = null)}>
  <h2>{t('deleteTitle', { title: deletingRec?.title ?? '' })}</h2>
  <p class="hint">{t('deleteBody')}</p>
  <div class="buttons">
    <button class="pill cancel" onclick={() => (app.deleting = null)}>{t('cancel')}</button>
    <button
      class="pill danger"
      onclick={() => {
        const id = app.deleting;
        app.deleting = null;
        if (id) void deleteRecording(id);
      }}>{t('delete')}</button
    >
  </div>
</Sheet>

<ReferenceSheet onrecord={recordReference} />

<Sheet open={renamingProject !== null} label={t('projectName')} onclose={() => (renamingProject = null)}>
  <h2>{t('projectName')}</h2>
  <form
    class="stack"
    onsubmit={(e) => {
      e.preventDefault();
      const id = renamingProject;
      renamingProject = null;
      if (id) void renameProject(id, projectName);
    }}
  >
    <!-- svelte-ignore a11y_autofocus -->
    <input class="field" bind:value={projectName} maxlength="80" autofocus enterkeyhint="done" aria-label={t('projectName')} />
    <div class="buttons">
      <button type="button" class="pill cancel" onclick={() => (renamingProject = null)}>{t('cancel')}</button>
      <button type="submit" class="pill primary">{t('save')}</button>
    </div>
  </form>
</Sheet>

<Sheet open={deletingProject !== null} label={t('deleteProject')} onclose={() => (deletingProject = null)}>
  <h2>{t('deleteProjectTitle', { name: deletingProj?.name ?? '' })}</h2>
  <p class="hint">{t('deleteProjectBody')}</p>
  <div class="buttons">
    <button class="pill cancel" onclick={() => (deletingProject = null)}>{t('cancel')}</button>
    <button
      class="pill danger"
      onclick={() => {
        const id = deletingProject;
        deletingProject = null;
        if (id) void deleteProject(id);
      }}>{t('delete')}</button
    >
  </div>
</Sheet>

{#if app.toast}
  {#key app.toast.key}
    <p class="toast" role="status">{app.toast.text}</p>
  {/key}
{/if}
