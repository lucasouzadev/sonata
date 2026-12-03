<script lang="ts">
  import { unlockWebAudio } from 'sonata-audio';

  import Library from './components/Library.svelte';
  import Recorder from './components/Recorder.svelte';
  import RecordingView from './components/RecordingView.svelte';
  import Sheet from './components/Sheet.svelte';
  import { app, deleteRecording, loadLibrary, renameRecording, saveEnded, toast } from './lib/app.svelte';
  import { t } from './lib/i18n';
  import { initTuner, setTunerHooks, startTuner, stopRecording, stopTuner, tuner } from './lib/tuner.svelte';

  initTuner();
  setTunerHooks({
    notify: toast,
    ended: async (e) => {
      const rec = await saveEnded(e);
      // Parou pelo botão: fecha a gravação e abre o que acabou de gravar.
      if (!e.auto && app.screen === 'recorder') {
        await stopTuner();
        if (rec) {
          app.openId = rec.id;
          app.screen = 'recording';
        } else app.screen = 'library';
      }
    },
  });
  void loadLibrary();

  const openRec = $derived(app.openId ? (app.recordings.find((r) => r.id === app.openId) ?? null) : null);

  function quickRecord() {
    // No próprio toque, antes de qualquer await (Safari do iPhone).
    unlockWebAudio();
    app.screen = 'recorder';
    void startTuner();
  }

  async function leaveRecorder() {
    if (tuner.recording) {
      await stopRecording();
      if (app.screen !== 'recorder') return;
    }
    app.screen = app.openId ? 'recording' : 'library';
    await stopTuner();
  }

  let renameValue = $state('');
  $effect(() => {
    if (app.renaming) renameValue = app.recordings.find((r) => r.id === app.renaming)?.title ?? '';
  });
  const deletingRec = $derived(app.deleting ? app.recordings.find((r) => r.id === app.deleting) : undefined);

  function onkey(e: KeyboardEvent) {
    if (app.screen !== 'library' || app.renaming || app.deleting) return;
    const el = e.target as HTMLElement | null;
    if (el?.closest('input, textarea, select, button, dialog')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      quickRecord();
    }
  }
</script>

<svelte:window onkeydown={onkey} />

<div class="screen" data-screen={app.screen}>
  {#if app.screen === 'recorder'}
    <Recorder onback={leaveRecorder} />
  {:else if app.screen === 'recording' && openRec}
    <RecordingView
      rec={openRec}
      onback={() => {
        app.openId = null;
        app.screen = 'library';
      }}
      onnew={quickRecord}
    />
  {:else}
    <Library onquick={quickRecord} />
  {/if}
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

{#if app.toast}
  {#key app.toast.key}
    <p class="toast" role="status">{app.toast.text}</p>
  {/key}
{/if}
