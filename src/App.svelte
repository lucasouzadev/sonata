<script lang="ts">
  import { unlockWebAudio } from 'sonata-audio';

  import Library from './components/Library.svelte';
  import ProjectView from './components/ProjectView.svelte';
  import Recorder from './components/Recorder.svelte';
  import RecordingView from './components/RecordingView.svelte';
  import ReferenceSheet from './components/ReferenceSheet.svelte';
  import Sheet from './components/Sheet.svelte';
  import {
    app,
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
  import { initTheme } from './lib/theme.svelte';
  import { initTuner, setTunerHooks, startTuner, stopRecording, stopTuner, tuner } from './lib/tuner.svelte';
  import { track, trackScreen } from './lib/observability/analytics';

  initTheme();
  initTuner();

  /** Tela larga: biblioteca fixa à esquerda e a tela ativa à direita, como no protótipo. */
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
          if (rec) toast(t('referenceSet'));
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

<svelte:window onkeydown={onkey} />

<div class="crt">
<div class="app" class:wide data-screen={app.screen}>
  <div class="panes">
  {#if wide}
    <div class="pane pane-lib">
      <Library onquick={quickRecord} onrenameproject={startRenameProject} ondeleteproject={(id) => (deletingProject = id)} />
    </div>
  {/if}
  <div class="pane screen" data-screen={app.screen}>
  {#if app.screen === 'recorder'}
    <Recorder onback={leaveRecorder} />
  {:else if app.screen === 'recording' && openRec}
    <RecordingView
      rec={openRec}
      onback={() => {
        const pid = openRec.projectId;
        app.openId = null;
        if (pid && projectById(pid)) {
          app.projectId = pid;
          app.screen = 'project';
        } else app.screen = 'library';
      }}
      onnew={() => {
        const pid = openRec.role === 'take' ? openRec.projectId : undefined;
        if (pid) recordTake(pid);
        else quickRecord();
      }}
    />
  {:else if openProject}
    <ProjectView
      project={openProject}
      onback={() => {
        app.projectId = null;
        app.screen = 'library';
      }}
      onrecord={() => openProject && recordTake(openProject.id)}
      onrename={() => openProject && startRenameProject(openProject.id)}
      ondelete={() => openProject && (deletingProject = openProject.id)}
    />
  {:else if wide}
    <main class="scroll idle">
      <div class="stat">
        <div class="wn">{app.recordings.length}</div>
        <p class="wcn">{t('tabRecordings').toLowerCase()}</p>
      </div>
      <p class="sum center">{t('tagline')}</p>
    </main>
  {:else}
    <Library onquick={quickRecord} onrenameproject={startRenameProject} ondeleteproject={(id) => (deletingProject = id)} />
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
    <input class="field" bind:value={renameValue} maxlength="80" autofocus aria-label={t('rename')} />
    <div class="buttons">
      <button type="button" class="pill" onclick={() => (app.renaming = null)}>{t('cancel')}</button>
      <button type="submit" class="pill primary">{t('save')}</button>
    </div>
  </form>
</Sheet>

<Sheet open={app.deleting !== null} label={t('delete')} onclose={() => (app.deleting = null)}>
  <h2>{t('deleteTitle', { title: deletingRec?.title ?? '' })}</h2>
  <p class="hint">{t('deleteBody')}</p>
  <div class="buttons">
    <button class="pill" onclick={() => (app.deleting = null)}>{t('cancel')}</button>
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

<Sheet open={renamingProject !== null} label={t('renameProjectAction')} onclose={() => (renamingProject = null)}>
  <h2>{t('renameProjectAction')}</h2>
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
    <input class="field" bind:value={projectName} maxlength="80" autofocus aria-label={t('projectName')} />
    <div class="buttons">
      <button type="button" class="pill" onclick={() => (renamingProject = null)}>{t('cancel')}</button>
      <button type="submit" class="pill primary">{t('save')}</button>
    </div>
  </form>
</Sheet>

<Sheet open={deletingProject !== null} label={t('deleteProject')} onclose={() => (deletingProject = null)}>
  <h2>{t('deleteProjectTitle', { name: deletingProj?.name ?? '' })}</h2>
  <p class="hint">{t('deleteProjectBody')}</p>
  <div class="buttons">
    <button class="pill" onclick={() => (deletingProject = null)}>{t('cancel')}</button>
    <button
      class="pill danger"
      onclick={() => {
        const id = deletingProject;
        deletingProject = null;
        if (id) void deleteProject(id);
      }}>{t('deleteProject')}</button
    >
  </div>
</Sheet>

{#if app.toast}
  {#key app.toast.key}
    <p class="toast" role="status">{app.toast.text}</p>
  {/key}
{/if}
