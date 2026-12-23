<script lang="ts">
  /** Tela de gravação (terceira tela da referência), com o afinador morando na roda. */
  import { unlockWebAudio } from 'sonata-audio';

  import { app, projectById, takesOf } from '../lib/app.svelte';
  import { stopwatch } from '../lib/format';
  import { t } from '../lib/i18n';
  import { INSTRUMENTS, NOTE_NAMES, SCALES } from '../lib/music';
  import { startTone, stopTone, toneHz } from '../lib/tone';
  import {
    applyPrefs,
    hearing,
    prefs,
    startRecording,
    startTuner,
    statusLine,
    stopRecording,
    tuner,
  } from '../lib/tuner.svelte';
  import Icon from './Icon.svelte';
  import NoteWheel from './NoteWheel.svelte';
  import PillSelect from './PillSelect.svelte';
  import SettingsSheet from './SettingsSheet.svelte';

  let { onback }: { onback: () => void } = $props();

  /** Para onde o voltar leva, escrito no próprio botão. */
  const backPlace = $derived(app.openId ? t('recordingPre') : app.recordTarget || app.projectId ? (projectById(app.recordTarget?.projectId ?? app.projectId)?.name ?? t('library')) : t('library'));

  /** Dentro de um projeto, o título diz o que vai ser gravado e a linha de baixo, onde. */
  const project = $derived(projectById(app.recordTarget?.projectId ?? null));
  const title = $derived(
    !app.recordTarget || !project
      ? t('tuner')
      : app.recordTarget.role === 'reference'
        ? t('recordingReference')
        : t('takeTitle', { n: takesOf(project.id).length + 1 }),
  );

  let status = $state('');
  let elapsed = $state(0);
  let toneOn = $state(false);
  let listening = $state(false);
  let settingsOpen = $state(false);
  /** Medidas de atraso para quem testa em aparelho (docs/latencia.md): só com ?diagnostico no endereço ou, no app instalado, VITE_DIAGNOSTICO=1 no build. */
  const diagnostics = new URLSearchParams(location.search).has('diagnostico') || import.meta.env?.VITE_DIAGNOSTICO === '1';

  $effect(() => {
    const id = setInterval(() => {
      const now = performance.now();
      status = statusLine(now);
      listening = hearing();
      elapsed = tuner.recording ? now - tuner.recStartPerf : 0;
    }, 100);
    return () => {
      clearInterval(id);
      stopTone();
    };
  });

  function toggleRecord() {
    // Tem que ser no próprio toque, antes de qualquer await (Safari do iPhone).
    unlockWebAudio();
    if (toneOn) toggleTone();
    if (tuner.recording) void stopRecording();
    else void startRecording();
  }

  function turnMicOn() {
    unlockWebAudio();
    void startTuner();
  }

  function toggleTone() {
    if (toneOn) {
      stopTone();
      toneOn = false;
      return;
    }
    toneOn = startTone(toneHz(prefs.key, prefs.a4Hz));
  }

  function setPref<K extends 'key' | 'scale' | 'instrument'>(k: K, v: string) {
    if (k === 'key') prefs.key = Number(v);
    else if (k === 'scale') prefs.scale = v as typeof prefs.scale;
    else prefs.instrument = v as typeof prefs.instrument;
    if (k === 'key' && toneOn) startTone(toneHz(prefs.key, prefs.a4Hz));
    void applyPrefs();
  }

  function setA4(hz: number) {
    prefs.a4Hz = Math.max(415, Math.min(466, hz));
    if (toneOn) startTone(toneHz(prefs.key, prefs.a4Hz));
    void applyPrefs();
  }

  function onkey(e: KeyboardEvent) {
    if (settingsOpen) return;
    const el = e.target as HTMLElement | null;
    if (el?.closest('input, textarea, select, button')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      toggleRecord();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onback();
    }
  }
</script>

<svelte:window onkeydown={onkey} />

<main class="scroll recorder">
  <div class="bar">
    <button class="back round" onclick={onback} aria-label={t('backTo', { place: backPlace })}><Icon name="back" size={18} /><span class="t">{backPlace}</span></button>
    {#if diagnostics}
      <span class="grow"></span>
      <button id="btn-settings" class="br" onclick={() => (settingsOpen = true)}><span class="t">{t('diagnostics')}</span></button>
    {/if}
  </div>
  <header class="hd">
    <h1 class="ttl s">{title}</h1>
    {#if app.recordTarget && project}<p class="sub">{project.name}</p>{/if}
  </header>

  <div class="wheel-wrap">
    <NoteWheel keyPc={prefs.key} scale={prefs.scale} />
    {#if tuner.running || tuner.starting}
      <p id="quick" class="status" aria-live="polite" data-live={listening}>{status}</p>
    {:else}
      <div class="mic-off" role="alert">
        <p data-testid="mic-problem">{tuner.problem || t('micOff')}</p>
        <button id="btn-mic" class="br" onclick={turnMicOn}><span class="t">{tuner.problem ? t('tryAgain') : t('micOn')}</span></button>
      </div>
    {/if}
  </div>

  <!-- Gravando, só a roda importa; o painel volta ao parar. -->
  {#if !tuner.recording}
    <div class="panel">
      <PillSelect
        label={t('key')}
        grid={4}
        value={String(prefs.key)}
        options={NOTE_NAMES.map((n, i) => ({ value: String(i), label: n }))}
        onchange={(v) => setPref('key', v)}
      />
      <PillSelect label={t('scale')} value={prefs.scale} options={SCALES.map((s) => ({ value: s.id, label: t(s.label) }))} onchange={(v) => setPref('scale', v)} />
      <PillSelect
        label={t('instrument')}
        value={prefs.instrument}
        options={INSTRUMENTS.map((i) => ({ value: i.id, label: t(i.label) }))}
        onchange={(v) => setPref('instrument', v)}
      />
      <div class="cell" role="group" aria-label={t('tuningCell')}>
        <span class="cell-l">{t('tuningCell')}</span>
        <span class="cell-v step">
          <button aria-label={t('decrease')} onclick={() => setA4(prefs.a4Hz - 1)}>−</button>
          <output>{prefs.a4Hz} Hz</output>
          <button aria-label={t('increase')} onclick={() => setA4(prefs.a4Hz + 1)}>+</button>
        </span>
      </div>
    </div>
  {/if}
</main>

<footer class="dock rec-dock">
  {#if !tuner.recording}
    <button id="btn-tone" class="br" aria-pressed={toneOn} onclick={toggleTone}><span class="t">{t('listenTone', { note: NOTE_NAMES[prefs.key] })}</span></button>
  {/if}
  <button id="btn-record" class="cta" class:stop={tuner.recording} disabled={tuner.starting} onclick={toggleRecord}>
    <span class="dot" aria-hidden="true"></span>
    <span>{tuner.recording ? `${t('stop')} · ${stopwatch(elapsed)}` : t('record')}</span>
  </button>
</footer>

{#if diagnostics}<SettingsSheet open={settingsOpen} onclose={() => (settingsOpen = false)} />{/if}
