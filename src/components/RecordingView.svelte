<script lang="ts">
  /** Uma gravação aberta (segunda tela da referência): card grande com as notas e a barra de tocar embaixo. */
  import { takeErrors, warpAt, type TakeAnalysis, type TakeError } from '../lib/analysis';
  import { app, fullAnalysis, projectById, projectFromRecording, referenceOf, toast } from '../lib/app.svelte';
  import { bytes, dateTime, duration } from '../lib/format';
  import { t } from '../lib/i18n';
  import { library, type Recording } from '../lib/library';
  import { NOTE_NAMES, TUNE_COLORS, tuneClass } from '../lib/music';
  import { centsOff, noteName, type PitchTrack } from '../lib/pitch';
  import GuideChart from './GuideChart.svelte';
  import Icon from './Icon.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
  import PitchChart from './PitchChart.svelte';
  import Sheet from './Sheet.svelte';

  let { rec, onback, onnew }: { rec: Recording; onback: () => void; onnew: () => void } = $props();

  let url = $state<string | null>(null);
  let track = $state.raw<PitchTrack | null>(null);
  let audio = $state<HTMLAudioElement>();
  let playing = $state(false);
  let pos = $state(0);
  let menu = $state<{ anchor: HTMLElement; items: MenuItem[] } | null>(null);
  let alertsOpen = $state(false);
  let infoOpen = $state(false);
  let moreBtn: HTMLButtonElement;
  let analysis = $state.raw<TakeAnalysis | null>(null);
  let analyzing = $state(false);

  /** Take de projeto: comparado com a referência do projeto. */
  const isTake = $derived(rec.role === 'take');
  const project = $derived(projectById(rec.projectId ?? null));
  const ref = $derived(referenceOf(project));
  const takeErrs = $derived<TakeError[]>(analysis ? takeErrors(analysis) : []);

  function errText(e: TakeError): string {
    switch (e.kind) {
      case 'wrong':
        return t('errWrong', { played: e.played ?? '?', expected: e.expected });
      case 'missed':
        return t('errMissed', { expected: e.expected });
      case 'off':
        return t('errOff', { expected: e.expected, cents: `${(e.cents ?? 0) > 0 ? '+' : '−'}${Math.abs(e.cents ?? 0)}` });
      case 'late':
        return t('errLate', { expected: e.expected, ms: e.ms ?? 0 });
      default:
        return t('errEarly', { expected: e.expected, ms: Math.abs(e.ms ?? 0) });
    }
  }

  function menuItems(): MenuItem[] {
    const items: MenuItem[] = [{ label: t('renameAction'), onselect: () => (app.renaming = rec.id) }];
    if (!rec.projectId)
      items.push({
        label: t('useAsReference'),
        onselect: async () => {
          const p = await projectFromRecording(rec.id);
          if (!p) return;
          app.openId = null;
          app.projectId = p.id;
          app.screen = 'project';
          toast(t('referenceSet'));
        },
      });
    items.push({ label: t('delete'), danger: true, onselect: () => (app.deleting = rec.id) });
    return items;
  }

  $effect(() => {
    const id = rec.id;
    let alive = true;
    url = null;
    track = null;
    analysis = null;
    analyzing = rec.role === 'take';
    if (rec.role === 'take')
      void fullAnalysis(rec)
        .then((a) => alive && (analysis = a))
        .finally(() => alive && (analyzing = false));
    library
      .audioUrl(id)
      .then((u) => alive && (url = u))
      .catch(() => alive && toast(t('audioMissing')));
    void library.pitch(id).then((p) => alive && (track = p));
    return () => {
      alive = false;
    };
  });

  $effect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      if (audio) pos = audio.currentTime * 1000;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  });

  function play() {
    if (!audio) return;
    if (playing) audio.pause();
    else void audio.play().catch((e) => toast(String(e)));
  }

  function stop() {
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    pos = 0;
  }

  function seek(ms: number) {
    pos = ms;
    if (audio) audio.currentTime = ms / 1000;
  }

  /** Trechos fora do tom (mais de 35 cents por pelo menos ~150 ms), para o alerta. */
  const errors = $derived.by(() => {
    if (!track) return [];
    const out: { t: number; note: string; cents: number }[] = [];
    let runStart = -1;
    let worst = 0;
    let note = 0;
    for (let i = 0; i <= track.m.length; i++) {
      const m = i < track.m.length ? track.m[i] : null;
      const c = m === null ? 0 : centsOff(m);
      const off = m !== null && Math.abs(c) > 35;
      if (off && runStart < 0) {
        runStart = i;
        worst = c;
        note = Math.round(m!);
      } else if (off && Math.abs(c) > Math.abs(worst)) worst = c;
      if (!off && runStart >= 0) {
        if (track.t[i - 1] - track.t[runStart] >= 150) out.push({ t: track.t[runStart], note: noteName(note), cents: Math.round(worst) });
        runStart = -1;
      }
    }
    return out.slice(0, 50);
  });

  const s = $derived(rec.stats);
  const range = $derived(s && s.low !== null && s.high !== null ? `${noteName(s.low)}–${noteName(s.high)}` : '—');
  const score = $derived(analysis?.score ?? rec.analysis?.score ?? null);
  const heading = $derived(
    isTake
      ? score !== null
        ? t('scoreHeading', { n: score })
        : analyzing
          ? t('analyzing')
          : t('noCompare')
      : s && s.voiced
        ? `${s.pctInTune}% ${t('inTune').toLowerCase()}`
        : t('noNotes'),
  );
  const color = $derived(
    isTake && score !== null
      ? score >= 80
        ? TUNE_COLORS.good
        : score >= 50
          ? TUNE_COLORS.near
          : TUNE_COLORS.off
      : s && s.voiced
        ? TUNE_COLORS[tuneClass(s.avgAbsCents)]
        : 'var(--ink-3)',
  );
  const alertCount = $derived(isTake ? takeErrs.length : errors.length);
</script>

<header class="bar">
  <button class="round" aria-label={t('back')} onclick={onback}><Icon name="back" /></button>
  <div class="title">
    <h1>{rec.title}</h1>
    <p>{project && isTake ? `${project.name} · ` : ''}{dateTime(rec.createdAt)} · {duration(rec.durationMs)}</p>
  </div>
  <div class="bar-right">
    <button class="round" aria-label={t('alerts')} onclick={() => (alertsOpen = true)}>
      <Icon name="alert" />
      {#if alertCount}<span class="badge" aria-hidden="true"></span>{/if}
    </button>
    <button
      class="round"
      bind:this={moreBtn}
      aria-label={t('more')}
      onclick={() =>
        (menu = {
          anchor: moreBtn,
          items: menuItems(),
        })}><Icon name="more" /></button
    >
  </div>
</header>

<main class="scroll take-main">
  <section class="take" style="--tint:{color}" data-testid="take">
    <h2 class="take-heading">{heading}</h2>
    {#if isTake && analysis && track && ref}
      <GuideChart
        refNotes={analysis.refNotes}
        durationMs={ref.durationMs}
        {analysis}
        takeTrack={track}
        posMs={warpAt(analysis.warp, pos)}
        onseek={(ms) => seek(Math.max(0, warpAt(analysis!.warp, ms, true)))}
      />
    {:else if track && track.t.length}
      <PitchChart {track} durationMs={rec.durationMs} posMs={pos} onseek={seek} />
    {:else}
      <div class="pitch-chart placeholder" aria-hidden="true"><Icon name="wave" size={48} /></div>
    {/if}
    {#if isTake && analysis}
      <dl class="stats">
        <div><dt>{t('hits')}</dt><dd data-testid="hits">{analysis.hits}/{analysis.total}</dd></div>
        <div><dt>{t('tuningLabel')}</dt><dd>{analysis.hits ? `±${t('cents', { n: String(analysis.avgAbsCents).replace('.', ',') })}` : '—'}</dd></div>
        <div><dt>{t('rhythm')}</dt><dd>{analysis.timingMs !== null ? `±${analysis.timingMs} ms` : '—'}</dd></div>
      </dl>
      <p class="take-caption">{t('guideHint')}</p>
    {:else}
    <dl class="stats">
      <div><dt>{t('topNote')}</dt><dd data-testid="top-note">{s?.topNote ?? '—'}</dd></div>
      <div><dt>{t('avgCents')}</dt><dd>{s && s.voiced ? t('cents', { n: String(s.avgAbsCents).replace('.', ',') }) : '—'}</dd></div>
      <div><dt>{t('range')}</dt><dd>{range}</dd></div>
    </dl>
    <p class="take-caption">{t('chartHint')}</p>
    {/if}
  </section>
</main>

{#if url}
  <audio
    bind:this={audio}
    src={url}
    preload="auto"
    onplay={() => (playing = true)}
    onpause={() => (playing = false)}
    onended={() => {
      playing = false;
      pos = rec.durationMs;
    }}
  ></audio>
{/if}

<footer class="dock take-dock">
  <button class="round big" aria-label={t('details')} onclick={() => (infoOpen = true)}><Icon name="sliders" /></button>
  <button id="btn-play" class="chip big" disabled={!url} onclick={play}>
    <Icon name={playing ? 'pause' : 'play'} size={18} />{playing ? t('pause') : t('play')}
  </button>
  <button class="chip big" disabled={!url} onclick={stop}><Icon name="stop" size={18} />{t('stop')}</button>
  <span class="grow"></span>
  <button class="round big" aria-label={t('newTake')} onclick={onnew}><Icon name="plus" size={22} /></button>
</footer>

{#if menu}
  <Menu anchor={menu.anchor} items={menu.items} label={t('more')} onclose={() => (menu = null)} />
{/if}

<Sheet open={alertsOpen} label={t('alertsTitle')} onclose={() => (alertsOpen = false)}>
  {#if isTake}
    <h2>{t('takeErrorsTitle')}</h2>
    <p class="hint">{t('takeErrorsHint')}</p>
    {#if takeErrs.length === 0}
      <p>{analysis ? t('noErrors') : t('noCompare')}</p>
    {:else}
      <ul class="alerts">
        {#each takeErrs as e, i (i)}
          <li>
            <button class="link" onclick={() => { seek(e.t); alertsOpen = false; }}>{duration(e.t)}</button>
            <span class="err-dot {e.kind}" aria-hidden="true"></span>
            <span>{errText(e)}</span>
          </li>
        {/each}
      </ul>
    {/if}
  {:else}
  <h2>{t('alertsTitle')}</h2>
  <p class="hint">{t('alertsHint')}</p>
  {#if errors.length === 0}
    <p>{t('alertsEmpty')}</p>
  {:else}
    <ul class="alerts">
      {#each errors as e (e.t)}
        <li>
          <button class="link" onclick={() => { seek(e.t); alertsOpen = false; }}>{duration(e.t)}</button>
          <strong>{e.note}</strong>
          <span class="muted">{e.cents > 0 ? '+' : '−'}{Math.abs(e.cents)} cents</span>
        </li>
      {/each}
    </ul>
  {/if}
  {/if}
  <button class="pill ghost" onclick={() => (alertsOpen = false)}>{t('close')}</button>
</Sheet>

<Sheet open={infoOpen} label={t('details')} onclose={() => (infoOpen = false)}>
  <h2>{t('details')}</h2>
  <dl class="info-list">
    <div><dt>{t('duration')}</dt><dd>{duration(rec.durationMs)}</dd></div>
    <div><dt>{t('size')}</dt><dd>{bytes(rec.bytes)}</dd></div>
    <div><dt>{t('sampleRate')}</dt><dd>{rec.sampleRate} Hz</dd></div>
    {#if rec.a4Hz}<div><dt>{t('a4')}</dt><dd>{rec.a4Hz} Hz</dd></div>{/if}
    {#if rec.key !== undefined}<div><dt>{t('key')}</dt><dd>{NOTE_NAMES[rec.key]}</dd></div>{/if}
  </dl>
  <button class="pill ghost" onclick={() => (infoOpen = false)}>{t('close')}</button>
</Sheet>
