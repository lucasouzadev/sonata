<script lang="ts">
  import { Capacitor } from '@capacitor/core';

  import { toast } from '../lib/app.svelte';
  import { t } from '../lib/i18n';
  import { applyPrefs, fmt, latencyNotes, latencyRows, prefs, resetStats, summary, tuner, windowSize } from '../lib/tuner.svelte';
  import Sheet from './Sheet.svelte';

  let { open, onclose }: { open: boolean; onclose: () => void } = $props();

  let rows = $state(latencyRows());
  let notes = $state(latencyNotes());
  $effect(() => {
    if (!open) return;
    const tick = () => {
      rows = latencyRows();
      notes = latencyNotes();
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  });

  const isIos = Capacitor.getPlatform() === 'ios';

  function set(k: 'a4Hz' | 'emitIntervalMs' | 'ioBufferMs', v: number) {
    prefs[k] = v;
    void applyPrefs();
  }

  async function copy() {
    const text = JSON.stringify(summary(), null, 2);
    console.log('[sonata-latencia]', text);
    try {
      await navigator.clipboard.writeText(text);
      toast(t('copied'));
    } catch {
      toast(t('copyFailed'));
    }
  }
</script>

<Sheet {open} {onclose} id="sheet-settings" label={t('testSettings')}>
  <h2>{t('testSettings')}</h2>
  {#if tuner.recording}<p class="hint">{t('lockedWhileRecording')}</p>{/if}
  <fieldset class="plain" disabled={tuner.recording}>
    <div class="row">
      <span>{t('a4')}</span>
      <div class="stepper">
        <button class="round small" aria-label={t('decrease')} onclick={() => set('a4Hz', Math.max(415, prefs.a4Hz - 1))}>−</button>
        <output>{prefs.a4Hz} Hz</output>
        <button class="round small" aria-label={t('increase')} onclick={() => set('a4Hz', Math.min(466, prefs.a4Hz + 1))}>+</button>
      </div>
    </div>
    <div class="row">
      <span>{t('window')}</span>
      <span class="muted">{t('windowAuto', { n: windowSize() })}</span>
    </div>
    <p class="hint">{t('windowHint')}</p>
    <div class="row">
      <span>{t('eventsPerSecond')}</span>
      <div class="seg">
        <button aria-pressed={prefs.emitIntervalMs === 33} onclick={() => set('emitIntervalMs', 33)}>30</button>
        <button aria-pressed={prefs.emitIntervalMs === 16} onclick={() => set('emitIntervalMs', 16)}>60</button>
      </div>
    </div>
    {#if isIos}
      <div class="row">
        <span>{t('ioBuffer')}</span>
        <div class="seg">
          {#each [5, 10, 20] as v (v)}
            <button aria-pressed={prefs.ioBufferMs === v} onclick={() => set('ioBufferMs', v)}>{v} ms</button>
          {/each}
        </div>
      </div>
    {/if}
  </fieldset>

  <h2 class="sub">{t('latency')}</h2>
  <p class="hint">{t('latencyHint')}</p>
  <div id="lat-table" class="lat">
    <span class="h"></span><span class="h num">p50 ms</span><span class="h num">p95 ms</span>
    {#each rows as r (r.label)}
      <span class={r.cls ?? ''}>{r.label}</span><span class="num {r.cls ?? ''}">{fmt(r.p50)}</span><span class="num {r.cls ?? ''}">{fmt(r.p95)}</span>
    {/each}
  </div>
  <div class="info">
    {#each notes as n (n)}<div>{n}</div>{/each}
  </div>
  <div class="buttons">
    <button class="pill" onclick={resetStats}>{t('reset')}</button>
    <button id="btn-copy" class="pill primary" onclick={copy}>{t('copyResult')}</button>
  </div>
  <button class="pill ghost" data-close onclick={onclose}>{t('close')}</button>
</Sheet>
