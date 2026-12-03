<script lang="ts">
  /** Uma gravação aberta (segunda tela da referência): card grande com as notas e a barra de tocar embaixo. */
  import { takeErrors, warpAt, type TakeAnalysis, type TakeError } from '../lib/analysis';
  import { app, fullAnalysis, projectById, projectFromRecording, referenceOf, toast } from '../lib/app.svelte';
  import { bytes, dateTime, duration } from '../lib/format';
  import { t } from '../lib/i18n';
  import { library, type Recording } from '../lib/library';
  import { NOTE_NAMES } from '../lib/music';
  import { scoreTone } from '../lib/theme.svelte';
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
    const items: MenuItem[] = [{ label: t('renameAction'), icon: 'pencil', onselect: () => (app.renaming = rec.id) }];
    if (!rec.projectId)
      items.push({
        label: t('useAsReference'),
        icon: 'target',
        onselect: async () => {
          const p = await projectFromRecording(rec.id);
          if (!p) return;
          app.openId = null;
          app.projectId = p.id;
          app.screen = 'project';
          toast(t('referenceSet'));
        },
      });
    items.push({ label: t('delete'), icon: 'trash', danger: true, onselect: () => (app.deleting = rec.id) });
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
  /** Número principal: nota do take (acertos) ou % no tom; cor pelo resultado. */
  const mainValue = $derived(isTake ? (score !== null ? score : null) : s && s.voiced ? s.pctInTune : null);
  const mainLabel = $derived(isTake ? t('hits') : t('inTune'));
  const mainTone = $derived(mainValue === null ? '' : scoreTone(mainValue));
  const backPlace = $derived(project ? project.name : t('library'));
  const emptyLine = $derived(isTake ? (analyzing ? t('analyzing') : t('noCompare')) : t('noNotes'));
</script>

<main class="scroll take-main">
  <div class="bar">
    <button class="back round" onclick={onback} aria-label={t('backTo', { place: backPlace })}><Icon name="back" size={18} /><span class="t">{backPlace}</span></button>
    <span class="grow"></span>
    <button
      id="btn-more"
      class="ib"
      bind:this={moreBtn}
      aria-label={t('more')}
      onclick={() =>
        (menu = {
          anchor: moreBtn,
          items: [...menuItems().slice(0, -1), { label: t('details'), icon: 'info', onselect: () => (infoOpen = true) }, ...menuItems().slice(-1)],
        })}><Icon name="more" /></button
    >
  </div>
  <header class="hd">
    <h1 class="ttl s">{rec.title}</h1>
    <p class="sub"><b>{isTake ? t('takesLabel').replace(/s$/, '') : t('recordingPre')}</b><span>{dateTime(rec.createdAt)}</span><span>{duration(rec.durationMs)}</span></p>
  </header>

  <section class="take gx" data-testid="take">
    <div class="chart-col">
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
        <div class="pitch-chart placeholder" aria-hidden="true">. : - = + * # % @</div>
      {/if}
      <p class="pt" class:on={playing}>{duration(pos)} / {duration(rec.durationMs)}</p>
    </div>
    <div class="side-col">
      <dl class="stats">
        <div class="stat">
          <dt>{mainLabel}</dt>
          <dd data-testid="score">
            {#if mainValue !== null}<span class="big {mainTone === 'good' ? 'hlb' : mainTone === 'off' ? 'elb' : ''}">{mainValue}%</span>{:else}—{/if}
          </dd>
        </div>
        {#if isTake && analysis}
          <div class="stat"><dt>{t('tuningLabel')}</dt><dd>{analysis.hits ? `±${String(analysis.avgAbsCents).replace('.', ',')}` : '—'}<small>¢</small></dd></div>
          <div class="stat"><dt>{t('rhythm')}</dt><dd>{analysis.timingMs !== null ? `±${analysis.timingMs}` : '—'}<small>ms</small></dd></div>
          <div class="stat wide"><dt>{t('hits')}</dt><dd data-testid="hits">{analysis.hits}/{analysis.total}</dd></div>
        {:else}
          <div class="stat"><dt>{t('topNote')}</dt><dd data-testid="top-note">{s?.topNote ?? '—'}</dd></div>
          <div class="stat"><dt>{t('avgCents')}</dt><dd>{s && s.voiced ? String(s.avgAbsCents).replace('.', ',') : '—'}<small>¢</small></dd></div>
          <div class="stat wide"><dt>{t('range')}</dt><dd>{range}</dd></div>
        {/if}
      </dl>
      {#if mainValue === null}<p class="sum">{emptyLine}</p>{/if}
      <div class="rule" aria-hidden="true"></div>
      {#if isTake}
        <p class="cap">{t('takeErrorsTitle').toLowerCase()} {#if takeErrs.length}<span class="tag er">{takeErrs.length}</span>{/if}</p>
        {#if takeErrs.length === 0}
          <p class="sum">{analysis ? t('noErrors') : t('noCompare')}</p>
        {:else}
          {#each takeErrs as e, i (i)}
            <button class="lrow-main err-row" onclick={() => seek(e.t)}>
              <span class="ln"><span class="k">{duration(e.t)}  {errText(e)}</span><span class="d"></span><span class="v"><span class="tag {e.kind === 'late' || e.kind === 'early' ? 'pl' : 'er'}">{e.kind === 'late' || e.kind === 'early' ? '~' : '!'}</span></span></span>
            </button>
          {/each}
        {/if}
      {:else}
        <p class="cap">{t('outOfTune')} {#if errors.length}<span class="tag er">{errors.length}</span>{/if}</p>
        {#if errors.length === 0}
          <p class="sum">{t('alertsEmpty')}</p>
        {:else}
          {#each errors as e (e.t)}
            <button class="lrow-main err-row" onclick={() => seek(e.t)}>
              <span class="ln"><span class="k">{duration(e.t)}  {e.note}</span><span class="d"></span><span class="v"><span class="tag er">{e.cents > 0 ? '+' : '−'}{Math.abs(e.cents)} cents</span></span></span>
            </button>
          {/each}
        {/if}
      {/if}
      <p class="sum hint-line">{isTake && analysis ? t('guideHint') : t('chartHint')}</p>
    </div>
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
  <button id="btn-play" class="cta" disabled={!url} onclick={play}><Icon name={playing ? 'pause' : 'play'} size={20} />{playing ? t('pause') : t('play')}</button>
  <button class="sq" disabled={!url} aria-label={t('stop')} title={t('stop')} onclick={stop}><Icon name="stop" size={20} /></button>
  <button id="btn-new-take" class="sq lt" aria-label={t('newTake')} title={t('newTake')} onclick={onnew}><Icon name="record" size={22} /></button>
</footer>

{#if menu}
  <Menu anchor={menu.anchor} items={menu.items} label={rec.title} onclose={() => (menu = null)} />
{/if}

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
