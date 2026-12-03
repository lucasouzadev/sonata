<script lang="ts">
  /** Tela de gravação (terceira tela da referência), com o afinador morando na roda. */
  import { unlockWebAudio } from 'sonata-audio';

  import { app, projectById, takesOf, toast } from '../lib/app.svelte';
  import { stopwatch } from '../lib/format';
  import { t } from '../lib/i18n';
  import { INSTRUMENTS, NOTE_NAMES, SCALES } from '../lib/music';
  import { startTone, stopTone, toneHz } from '../lib/tone';
  import {
    applyPrefs,
    prefs,
    startRecording,
    startTuner,
    statusLine,
    stopRecording,
    stopTuner,
    tuner,
  } from '../lib/tuner.svelte';
  import AlertsSheet from './AlertsSheet.svelte';
  import Icon from './Icon.svelte';
  import NoteWheel from './NoteWheel.svelte';
  import PillSelect from './PillSelect.svelte';
  import SettingsSheet from './SettingsSheet.svelte';

  let { onback }: { onback: () => void } = $props();

  /** Para onde o voltar leva, escrito no próprio botão. */
  const backPlace = $derived(app.openId ? t('recordingPre') : app.recordTarget || app.projectId ? (projectById(app.recordTarget?.projectId ?? app.projectId)?.name ?? t('library')) : t('library'));

  /** Gravando dentro de um projeto: o título diz se é a referência ou qual take. */
  const title = $derived.by(() => {
    const tg = app.recordTarget;
    const p = projectById(tg?.projectId ?? null);
    if (!tg || !p) return t('quickRecord');
    if (tg.role === 'reference') return `${p.name} · ${t('recordingReference')}`;
    return t('recordingTake', { project: p.name, take: t('takeTitle', { n: takesOf(p.id).length + 1 }) });
  });

  let status = $state('');
  let elapsed = $state(0);
  let toneOn = $state(false);
  let settingsOpen = $state(false);
  let alertsOpen = $state(false);

  $effect(() => {
    const id = setInterval(() => {
      const now = performance.now();
      status = statusLine(now);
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
    if (tuner.recording) void stopRecording();
    else void startRecording();
  }

  function toggleMic() {
    unlockWebAudio();
    if (tuner.recording) void stopRecording();
    else if (tuner.running || tuner.starting) void stopTuner();
    else void startTuner();
  }

  function toggleTone() {
    if (toneOn) {
      stopTone();
      toneOn = false;
      return;
    }
    toneOn = startTone(toneHz(prefs.key, prefs.a4Hz));
    if (toneOn) toast(t('toneOn', { note: NOTE_NAMES[prefs.key] }));
  }

  function setPref<K extends 'key' | 'scale' | 'instrument'>(k: K, v: string) {
    if (k === 'key') prefs.key = Number(v);
    else if (k === 'scale') prefs.scale = v as typeof prefs.scale;
    else prefs.instrument = v as typeof prefs.instrument;
    if (k === 'key' && toneOn) startTone(toneHz(prefs.key, prefs.a4Hz));
    void applyPrefs();
  }

  function onkey(e: KeyboardEvent) {
    if (settingsOpen || alertsOpen) return;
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
    <span class="grow"></span>
    <button id="btn-fx" class="ib" aria-label={t('fx')} title={t('fx')} onclick={() => toast(t('fxSoon'))}><Icon name="fx" /></button>
    <button id="btn-alerts" class="ib" aria-label={t('alerts')} title={t('alerts')} onclick={() => (alertsOpen = true)}>
      <Icon name="alert" />{#if tuner.offCount > 0}<span class="badge" aria-hidden="true"></span>{/if}
    </button>
    <button id="btn-settings" class="ib" aria-label={t('settings')} title={t('settings')} onclick={() => (settingsOpen = true)}><Icon name="sliders" /></button>
  </div>
  <header class="hd">
    <h1 class="ttl s">{title}</h1>
    <p class="sub"><b>{t('tuner')}</b><span>{t('a4Line', { hz: prefs.a4Hz })}</span></p>
  </header>

  <div class="selectors">
    <PillSelect
      label={t('key')}
      icon="note"
      grid={4}
      value={String(prefs.key)}
      options={NOTE_NAMES.map((n, i) => ({ value: String(i), label: n }))}
      onchange={(v) => setPref('key', v)}
    />
    <PillSelect label={t('scale')} icon="scale" value={prefs.scale} options={SCALES.map((s) => ({ value: s.id, label: t(s.label) }))} onchange={(v) => setPref('scale', v)} />
    <PillSelect
      label={t('instrument')}
      icon="guitar"
      value={prefs.instrument}
      disabled={tuner.recording}
      options={INSTRUMENTS.map((i) => ({ value: i.id, label: t(i.label) }))}
      onchange={(v) => setPref('instrument', v)}
    />
  </div>

  {#if tuner.recording}
    <p class="ln ek recl"><span class="k"><span class="dot" aria-hidden="true"></span> {t('recordingNow')} {stopwatch(elapsed)}</span><span class="d"></span></p>
  {/if}

  <div class="wheel-wrap">
    <NoteWheel keyPc={prefs.key} scale={prefs.scale} />
    <p id="quick" class="status" aria-live="polite">{status}</p>
  </div>
</main>

<footer class="dock rec-dock">
  <button id="btn-mic" class="sq lt" aria-pressed={tuner.running} aria-label={t('mic')} title={t('mic')} onclick={toggleMic}><Icon name={tuner.running ? 'mic' : 'micOff'} size={22} /></button>
  <button id="btn-tone" class="sq lt" class:on={toneOn} aria-pressed={toneOn} aria-label={t('tone')} title={t('tone')} onclick={toggleTone}><Icon name="speaker" size={22} /></button>
  <button id="btn-record" class="cta" class:stop={tuner.recording} disabled={tuner.starting} onclick={toggleRecord}>
    <span class="dot" aria-hidden="true"></span>
    <span>{tuner.recording ? `${t('stop')} · ${stopwatch(elapsed)}` : t('record')}</span>
  </button>
</footer>

<SettingsSheet open={settingsOpen} onclose={() => (settingsOpen = false)} />
<AlertsSheet open={alertsOpen} onclose={() => (alertsOpen = false)} />
