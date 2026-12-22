<script lang="ts">
  /** Uma gravação aberta (segunda tela da referência): card grande com as notas e a barra de tocar embaixo. */
  import { takeErrors, warpAt, type TakeAnalysis, type TakeError } from '../lib/analysis';
  import { app, fullAnalysis, projectById, projectFromRecording, referenceOf, toast } from '../lib/app.svelte';
  import { untrack } from 'svelte';
  import { dateTime, duration, stopwatch } from '../lib/format';
  import { t } from '../lib/i18n';
  import { exportAudio } from '../lib/exportAudio';
  import { library, type Recording } from '../lib/library';
  import { load as loadPlayer, player, ready, seek as seekPlayer, toggle } from '../lib/player.svelte';
  import { tuneClass } from '../lib/music';
  import { scoreTone } from '../lib/theme.svelte';
  import { centsOff, noteName, type PitchTrack } from '../lib/pitch';
  import Actions, { type Action } from './Actions.svelte';
  import GuideChart from './GuideChart.svelte';
  import Icon from './Icon.svelte';
  import Legend from './Legend.svelte';
  import PitchChart from './PitchChart.svelte';

  let { rec, onback, onnew }: { rec: Recording; onback: () => void; onnew: () => void } = $props();

  let track = $state.raw<PitchTrack | null>(null);
  let loaded = $state(false);
  /** O tocador é um só (lib/player): continua tocando na biblioteca, no mini player. */
  const mine = $derived(player.id === rec.id);
  const playing = $derived(mine && player.playing);
  const pos = $derived(mine ? player.posMs : 0);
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
        return t((e.cents ?? 0) > 0 ? 'errHigh' : 'errLow', { expected: e.expected });
      case 'late':
        return t('errLate', { expected: e.expected });
      default:
        return t('errEarly', { expected: e.expected });
    }
  }

  const actions = $derived.by((): Action[] => {
    const items: Action[] = [
      { label: t('renameAction'), onselect: () => (app.renaming = rec.id) },
      { label: t('exportAction'), onselect: () => void exportAudio(rec).catch((e) => toast(t('exportFailed', { msg: String(e) }))) },
    ];
    if (!rec.projectId && s?.voiced)
      items.push({
        label: t('useAsReference'),
        onselect: async () => {
          const p = await projectFromRecording(rec.id);
          if (!p) return;
          app.openId = null;
          app.projectId = p.id;
          app.screen = 'project';
        },
      });
    items.push({ label: t('deleteAction'), danger: true, onselect: () => (app.deleting = rec.id) });
    return items;
  });

  $effect(() => {
    const id = rec.id;
    let alive = true;
    loaded = ready(id);
    track = null;
    analysis = null;
    analyzing = rec.role === 'take';
    if (rec.role === 'take')
      void fullAnalysis(rec)
        .then((a) => alive && (analysis = a))
        .finally(() => alive && (analyzing = false));
    // Se outra gravação está tocando, ela segue até apertar Tocar aqui.
    if (!untrack(() => player.playing && player.id !== id))
      loadPlayer(rec)
        .then(() => alive && (loaded = true))
        .catch(() => alive && toast(t('audioMissing')));
    void library.pitch(id).then((p) => alive && (track = p));
    return () => {
      alive = false;
    };
  });

  async function play() {
    try {
      if (!mine) {
        await loadPlayer(rec);
        loaded = true;
      }
      await toggle();
    } catch (e) {
      toast(mine ? String(e) : t('audioMissing'));
    }
  }

  function seek(ms: number) {
    if (mine) seekPlayer(ms);
  }

  /** Trechos fora do tom (mais de 35 cents por pelo menos ~150 ms), para a lista. */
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
  const score = $derived(analysis?.score ?? rec.analysis?.score ?? null);
  /** O resultado da tela: acertos do take ou quanto ficou no tom; a cor acompanha. */
  const mainValue = $derived(isTake ? score : s && s.voiced ? s.pctInTune : null);
  const mainTone = $derived(mainValue === null ? '' : scoreTone(mainValue));
  const backPlace = $derived(project ? project.name : t('library'));
  const noResult = $derived(!isTake ? t('noNotes') : analyzing ? t('analyzing') : s && !s.voiced ? t('noNotes') : t('noCompare'));
  /** Notas certas, mas adiantadas ou atrasadas: contam como certas e aparecem na lista. */
  const offBeat = $derived(takeErrs.filter((e) => e.kind === 'late' || e.kind === 'early').length);
  const kinds = $derived.by(() => {
    if (!isTake) return new Set<string>((track?.m ?? []).filter((m) => m !== null).map((m) => tuneClass(Math.abs(centsOff(m!)))));
    if (!analysis) return new Set<string>();
    const all = [...analysis.takeStatus, ...analysis.results.map((r) => r.status)].map((k) => (k === 'wrong' ? 'off' : k));
    return new Set<string>(['ref', ...all]);
  });
  /** O nome automático já é a data e a hora. */
  const when = $derived(rec.title.includes(dateTime(rec.createdAt)) ? '' : `${dateTime(rec.createdAt)} · `);
  const fixes = $derived(isTake ? takeErrs.map((e) => ({ at: e.t, text: errText(e) })) : errors.map((e) => ({ at: e.t, text: t(e.cents > 0 ? 'errHigh' : 'errLow', { expected: e.note }) })));
</script>

<main class="scroll take-main">
  <div class="bar">
    <button class="back round" onclick={onback} aria-label={t('backTo', { place: backPlace })}><Icon name="back" size={18} /><span class="t">{backPlace}</span></button>
  </div>
  <header class="hd">
    <h1 class="ttl s">{rec.title}</h1>
    <p class="sub">{when}{duration(rec.durationMs)}</p>
  </header>

  <section class="take gx" data-testid="take">
    <div class="chart-col">
      {#if mainValue !== null}
        <div class="result">
          <span class="big {mainTone === 'good' ? 'hlb' : mainTone === 'off' ? 'elb' : ''}" data-testid="score">{mainValue}%</span>
          {#if isTake}
            {@const a = analysis ?? rec.analysis}
            <p data-testid="hits">{t('notesRight', { hits: a?.hits ?? 0, total: a?.total ?? 0 })}{#if offBeat}<small>{t('offBeat', { n: offBeat })}</small>{/if}</p>
          {:else}
            <p>{t('inTune')}<small>{t('mostPlayed')} <span data-testid="top-note">{s?.topNote ?? '—'}</span></small></p>
          {/if}
        </div>
      {:else}
        <p class="sum" data-testid="no-result">{noResult}</p>
      {/if}
      {#if isTake && analysis && track && ref}
        <GuideChart
          refNotes={analysis.refNotes}
          durationMs={ref.durationMs}
          {analysis}
          takeTrack={track}
          posMs={warpAt(analysis.warp, pos)}
          onseek={(ms) => seek(Math.max(0, warpAt(analysis!.warp, ms, true)))}
        />
      {:else if track && s?.voiced}
        <PitchChart {track} durationMs={rec.durationMs} posMs={pos} onseek={seek} />
      {/if}
      {#if mainValue !== null}
        <div class="under">
          <Legend take={isTake} {kinds} />
          <p class="pt" class:on={playing}>{duration(pos)} / {duration(rec.durationMs)}</p>
        </div>
      {/if}
    </div>
    <div class="side-col">
      {#if mainValue !== null}
        <h2 class="cap">{isTake ? t('takeErrorsTitle') : t('outOfTune')}</h2>
        {#each fixes as f, i (i)}
          <button class="lrow-main err-row" onclick={() => seek(f.at)}>
            <span class="ln"><span class="k">{f.text}</span><span class="d"></span><span class="v">{stopwatch(f.at)}</span></span>
          </button>
        {:else}
          <p class="sum">{isTake ? t('noErrors') : t('allInTune')}</p>
        {/each}
      {/if}
      <Actions items={actions} />
    </div>
  </section>
</main>

<footer class="dock take-dock">
  <button id="btn-new-take" class="br" onclick={onnew}><span class="t">{isTake ? t('newTakeOf') : t('newTake')}</span></button>
  <button id="btn-play" class="cta" disabled={mine && !loaded} onclick={play}><Icon name={playing ? 'pause' : 'play'} size={20} />{playing ? t('pause') : t('play')}</button>
</footer>
