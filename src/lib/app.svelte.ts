/** Estado das telas, da biblioteca e dos projetos. */
import { ALGO_VERSION, analyzeTake, summarize, type TakeAnalysis } from './analysis';
import { bytes, dateTime } from './format';
import { locale, t } from './i18n';
import { decodeAndDetect, type ImportedAudio } from './importAudio';
import { LibraryIndexError } from './native-index';
import { library, newProjectId, newRecordingId, type Project, type Recording } from './library';
import { computeStats, type PitchTrack } from './pitch';
import { close as closePlayer } from './player.svelte';
import { prefs, type Ended } from './tuner.svelte';
import { track as trackEvent } from './observability/analytics';
import { roundSeconds, type ProjectSource } from './observability/events';
import { captureError } from './observability/sentry';

export type Screen = 'library' | 'recorder' | 'recording' | 'project';

/** O que a próxima gravação vai ser: solta, referência ou take de um projeto. */
export interface RecordTarget {
  projectId: string;
  role: 'reference' | 'take';
}

export const app = $state({
  screen: 'library' as Screen,
  recordings: [] as Recording[],
  projects: [] as Project[],
  projectId: null as string | null,
  recordTarget: null as RecordTarget | null,
  /** Projeto com o sheet de nova referência aberto ('new' = criar projeto). */
  referenceSheet: null as string | null,
  loaded: false,
  /** Montando o projeto de exemplo (leva um instante: gera e analisa os sons). */
  buildingExample: false,
  libraryError: '',
  openId: null as string | null,
  toast: null as { text: string; key: number } | null,
  renaming: null as string | null,
  deleting: null as string | null,
});

let toastTimer = 0;
export function toast(text: string): void {
  app.toast = { text, key: Date.now() };
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (app.toast = null), 3500);
}

export async function loadLibrary(): Promise<void> {
  try {
    const [recs, projects] = await Promise.all([library.list(), library.listProjects()]);
    app.recordings = recs;
    app.projects = projects;
    app.libraryError = '';
  } catch (e) {
    app.libraryError = e instanceof LibraryIndexError ? t('libraryRecovery') : t('loadFailed', { msg: e instanceof Error ? e.message : String(e) });
    captureError('library_load_failed', e);
    toast(t('loadFailed', { msg: e instanceof Error ? e.message : String(e) }));
  } finally {
    app.loaded = true;
  }
}

export function sortedRecordings(query: string): Recording[] {
  const q = query.trim().toLocaleLowerCase();
  const loose = app.recordings.filter((r) => !r.projectId);
  const list = q ? loose.filter((r) => r.title.toLocaleLowerCase().includes(q)) : loose;
  switch (prefs.sort) {
    case 'oldest':
      return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case 'name':
      return list.sort((a, b) => a.title.localeCompare(b.title));
    case 'longest':
      return list.sort((a, b) => b.durationMs - a.durationMs);
    default:
      return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

/** Rótulo do grupo por data: hoje, ontem, últimos 7 dias, este mês, depois mês e ano. */
export function dateGroup(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff <= 0) return t('groupToday');
  if (diff === 1) return t('groupYesterday');
  if (diff < 7) return t('groupWeek');
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) return t('groupMonth');
  const sameYear = d.getFullYear() === now.getFullYear();
  const label = d.toLocaleDateString(locale, sameYear ? { month: 'long' } : { month: 'long', year: 'numeric' });
  return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
}

/** Gravações em grupos por data, só nas ordens por data; nas outras, um grupo só sem rótulo. */
export function groupedRecordings(list: Recording[]): { label: string; items: Recording[] }[] {
  if (prefs.sort !== 'newest' && prefs.sort !== 'oldest') return [{ label: '', items: list }];
  const now = new Date();
  const out: { label: string; items: Recording[] }[] = [];
  for (const r of list) {
    const label = dateGroup(r.createdAt, now);
    const last = out[out.length - 1];
    if (last && last.label === label) last.items.push(r);
    else out.push({ label, items: [r] });
  }
  return out;
}

export function totalSize(): string {
  return bytes(app.recordings.reduce((s, r) => s + r.bytes, 0));
}

/** Guarda uma gravação que acabou (pelo botão ou porque o áudio parou). */
export async function saveEnded(e: Ended): Promise<Recording | null> {
  const { result, track } = e;
  const target = app.recordTarget;
  if (result.durationMs < 500) {
    await library.remove(result.id).catch(() => undefined);
    toast(t('tooShort'));
    return null;
  }
  const created = new Date(Date.now() - result.durationMs).toISOString();
  const rec: Recording = {
    id: result.id,
    title: target
      ? target.role === 'reference'
        ? t('referenceTitle')
        : t('takeTitle', { n: takesOf(target.projectId).length + 1 })
      : dateTime(created),
    createdAt: created,
    durationMs: Math.round(result.durationMs),
    sampleRate: result.sampleRate,
    bytes: result.bytes,
    stats: computeStats(track),
    ...e.meta,
    ...(target ? { projectId: target.projectId, role: target.role } : {}),
  };
  if (target?.role === 'take') {
    const a = await analyzeAgainstReference(rec, track);
    if (a) rec.analysis = summarize(a);
  }
  try {
    await library.add(rec, result, track);
  } catch (err) {
    captureError('recording_save_failed', err);
    toast(t('saveFailed', { msg: err instanceof Error ? err.message : String(err) }));
    return null;
  }
  app.recordings = [rec, ...app.recordings.filter((r) => r.id !== rec.id)];
  trackEvent('take_recorded', { seconds: roundSeconds(rec.durationMs), role: target?.role ?? 'loose' });
  if (target?.role === 'reference') await setReference(target.projectId, rec.id);
  const reasonText =
    result.reason === 'background'
      ? t('savedBackground')
      : result.reason === 'interruption'
        ? t('savedInterrupted')
        : e.auto
          ? t('savedStopped')
          : t('saved');
  toast(reasonText);
  return rec;
}

export async function renameRecording(id: string, title: string): Promise<void> {
  const r = app.recordings.find((x) => x.id === id);
  const clean = title.trim().slice(0, 80);
  if (!r || !clean || clean === r.title) return;
  const next = { ...r, title: clean };
  await library.update($state.snapshot(next) as Recording);
  app.recordings = app.recordings.map((x) => (x.id === id ? next : x));
}

export async function deleteRecording(id: string): Promise<void> {
  const rec = app.recordings.find((x) => x.id === id);
  await library.remove(id);
  app.recordings = app.recordings.filter((x) => x.id !== id);
  if (app.openId === id) {
    app.openId = null;
    if (rec?.projectId) app.projectId = rec.projectId;
    app.screen = rec?.projectId ? 'project' : 'library';
  }
  closePlayer(id);
  const p = app.projects.find((x) => x.referenceId === id);
  if (p) {
    // Sem referência, os takes ficam guardados, sem comparação até entrar outra.
    await saveProject({ ...p, referenceId: null });
    await refreshAnalyses(p.id);
  }
  toast(t('deleted'));
}

export async function deleteRecordingSilently(id: string): Promise<void> {
  await library.remove(id);
  app.recordings = app.recordings.filter((x) => x.id !== id);
  closePlayer(id);
}

// ---------------------------------------------------------------- projetos

export function projectById(id: string | null): Project | undefined {
  return id ? app.projects.find((p) => p.id === id) : undefined;
}

export function takesOf(projectId: string): Recording[] {
  return app.recordings.filter((r) => r.projectId === projectId && r.role === 'take').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function referenceOf(p: Project | undefined): Recording | undefined {
  return p?.referenceId ? app.recordings.find((r) => r.id === p.referenceId) : undefined;
}

export function projectMatches(query: string): Project[] {
  const q = query.trim().toLocaleLowerCase();
  const list = q ? app.projects.filter((p) => p.name.toLocaleLowerCase().includes(q)) : [...app.projects];
  return list.sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)));
}

function lastActivity(p: Project): string {
  const takes = takesOf(p.id);
  return takes.length ? takes[takes.length - 1].createdAt : p.createdAt;
}

async function saveProject(p: Project): Promise<void> {
  await library.putProject($state.snapshot(p) as Project);
  app.projects = [p, ...app.projects.filter((x) => x.id !== p.id)];
}

async function saveRecording(r: Recording): Promise<void> {
  await library.update($state.snapshot(r) as Recording);
  app.recordings = app.recordings.map((x) => (x.id === r.id ? r : x));
}

export async function createProject(name: string, source: ProjectSource): Promise<Project> {
  const p: Project = {
    id: newProjectId(),
    name: name.trim().slice(0, 80) || t('projectDefault', { n: app.projects.length + 1 }),
    createdAt: new Date().toISOString(),
    referenceId: null,
    color: app.projects.length % 8,
  };
  await saveProject(p);
  trackEvent('project_created', { source });
  return p;
}

export async function renameProject(id: string, name: string): Promise<void> {
  const p = projectById(id);
  const clean = name.trim().slice(0, 80);
  if (!p || !clean || clean === p.name) return;
  await saveProject({ ...p, name: clean });
}

/** Apaga o projeto, a referência e os takes. */
export async function setVideo(id: string, videoId: string): Promise<void> {
  const p = projectById(id);
  if (p) await saveProject({ ...p, videoId });
}

export async function setNote(id: string, note: string): Promise<void> {
  const p = projectById(id);
  if (p) await saveProject({ ...p, note });
}

export async function deleteProject(id: string): Promise<void> {
  const recs = app.recordings.filter((r) => r.projectId === id);
  app.projects = app.projects.filter((p) => p.id !== id);
  if (app.projectId === id) {
    app.projectId = null;
    app.screen = 'library';
  }
  await library.removeProject(id);
  for (const r of recs) await deleteRecordingSilently(r.id);
  toast(t('projectDeleted'));
}

/**
 * Define a referência do projeto. A anterior volta para a biblioteca como gravação
 * solta (nada se perde) e os takes são comparados de novo.
 */
export async function setReference(projectId: string, recId: string): Promise<void> {
  const p = projectById(projectId);
  const rec = app.recordings.find((r) => r.id === recId);
  if (!p || !rec) return;
  const old = referenceOf(p);
  if (old && old.id !== recId) {
    const { projectId: _p, role: _r, ...rest } = old;
    await saveRecording(rest);
  }
  if (rec.projectId !== projectId || rec.role !== 'reference') {
    const { analysis: _a, ...rest } = rec;
    await saveRecording({ ...rest, projectId, role: 'reference' });
  }
  await saveProject({ ...p, referenceId: recId });
  trackCache.delete(recId);
  await refreshAnalyses(projectId);
}

/** Cria um projeto com uma gravação solta como referência. */
export async function projectFromRecording(recId: string): Promise<Project | null> {
  const rec = app.recordings.find((r) => r.id === recId);
  if (!rec) return null;
  const p = await createProject(rec.title, 'loose_recording');
  await setReference(p.id, rec.id);
  return p;
}

/** Guarda um áudio importado (arquivo ou link) como referência do projeto. */
export async function importReference(projectId: string, audio: ImportedAudio, detected: { track: PitchTrack; durationMs: number; sampleRate: number }): Promise<void> {
  const rec: Recording = {
    id: newRecordingId(),
    title: audio.name.slice(0, 80) || t('referenceTitle'),
    createdAt: new Date().toISOString(),
    durationMs: detected.durationMs,
    sampleRate: detected.sampleRate,
    bytes: audio.data.length,
    stats: computeStats(detected.track),
    a4Hz: prefs.a4Hz,
    instrument: prefs.instrument,
    projectId,
    role: 'reference',
    source: audio.sourceUrl ? 'link' : 'file',
    sourceUrl: audio.sourceUrl,
    fileExt: audio.ext,
    mime: audio.mime,
  };
  await library.addFile(rec, audio.data, detected.track);
  app.recordings = [rec, ...app.recordings];
  await setReference(projectId, rec.id);
}

/**
 * Projeto de exemplo, para conhecer o app sem microfone: uma escala certa e dois takes,
 * o segundo melhor. Os sons são gerados aqui e passam pela mesma análise de uma gravação
 * de verdade, então a nota mostrada é um resultado real do comparador.
 */
export async function createExample(): Promise<Project | null> {
  if (app.buildingExample) return null;
  app.buildingExample = true;
  let p: Project | null = null;
  try {
    const { exampleReference, exampleTakes } = await import('./example');
    const opts = { a4Hz: 440, windowSize: 2048 as const };
    const refAudio = await exampleReference(t('exampleRef'));
    const refNotes = await decodeAndDetect(refAudio, opts);
    p = await createProject(t('exampleName'), 'example');
    await importReference(p.id, refAudio, refNotes);
    const takes = await exampleTakes();
    for (let i = 0; i < takes.length; i++) {
      const audio = takes[i];
      const detected = await decodeAndDetect(audio, opts);
      const rec: Recording = {
        id: newRecordingId(),
        title: t('takeTitle', { n: i + 1 }),
        createdAt: new Date(Date.now() - (takes.length - i) * 60_000).toISOString(),
        durationMs: detected.durationMs,
        sampleRate: detected.sampleRate,
        bytes: audio.data.length,
        stats: computeStats(detected.track),
        a4Hz: 440,
        projectId: p.id,
        role: 'take',
        source: 'file',
        fileExt: audio.ext,
        mime: audio.mime,
      };
      await library.addFile(rec, audio.data, detected.track);
      app.recordings = [rec, ...app.recordings];
    }
    await refreshAnalyses(p.id);
    return p;
  } catch (e) {
    captureError('example_failed', e);
    if (p) await deleteProject(p.id).catch(() => undefined);
    toast(t('exampleFailed'));
    return null;
  } finally {
    app.buildingExample = false;
  }
}

// ---------------------------------------------------------------- análises

const trackCache = new Map<string, PitchTrack | null>();

export async function trackOf(id: string): Promise<PitchTrack | null> {
  if (!trackCache.has(id)) trackCache.set(id, await library.pitch(id));
  return trackCache.get(id) ?? null;
}

async function analyzeAgainstReference(take: Recording, takeTrack?: PitchTrack): Promise<TakeAnalysis | null> {
  const p = projectById(take.projectId ?? null);
  if (!p?.referenceId) return null;
  const [refTrack, tt] = await Promise.all([trackOf(p.referenceId), takeTrack ?? trackOf(take.id)]);
  if (!refTrack || !tt) return null;
  return analyzeTake(p.referenceId, refTrack, tt);
}

/** Análise completa de um take (para a tela do take). */
export function fullAnalysis(take: Recording): Promise<TakeAnalysis | null> {
  return analyzeAgainstReference(take);
}

/** Refaz as análises dos takes que estão desatualizadas (referência nova ou algoritmo novo). */
export async function refreshAnalyses(projectId: string): Promise<void> {
  const p = projectById(projectId);
  if (!p) return;
  for (const take of takesOf(projectId)) {
    const ok = take.analysis && take.analysis.v === ALGO_VERSION && take.analysis.refId === p.referenceId;
    if (ok) continue;
    if (!p.referenceId) {
      if (take.analysis) {
        const { analysis: _a, ...rest } = take;
        await saveRecording(rest);
      }
      continue;
    }
    const a = await analyzeAgainstReference(take);
    if (a) await saveRecording({ ...take, analysis: summarize(a) });
  }
}
