/** Estado das telas e da biblioteca. */
import { bytes, dateTime } from './format';
import { t } from './i18n';
import { library, type Recording } from './library';
import { computeStats } from './pitch';
import { prefs, type Ended } from './tuner.svelte';

export type Screen = 'library' | 'recorder' | 'recording';

export const app = $state({
  screen: 'library' as Screen,
  recordings: [] as Recording[],
  loaded: false,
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
    app.recordings = await library.list();
  } catch (e) {
    toast(t('loadFailed', { msg: e instanceof Error ? e.message : String(e) }));
  } finally {
    app.loaded = true;
  }
}

export function sortedRecordings(query: string): Recording[] {
  const q = query.trim().toLocaleLowerCase();
  const list = q ? app.recordings.filter((r) => r.title.toLocaleLowerCase().includes(q)) : [...app.recordings];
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

export function totalSize(): string {
  return bytes(app.recordings.reduce((s, r) => s + r.bytes, 0));
}

/** Guarda uma gravação que acabou (pelo botão ou porque o áudio parou). */
export async function saveEnded(e: Ended): Promise<Recording | null> {
  const { result, track } = e;
  if (result.durationMs < 500) {
    await library.remove(result.id).catch(() => undefined);
    toast(t('tooShort'));
    return null;
  }
  const created = new Date(Date.now() - result.durationMs).toISOString();
  const rec: Recording = {
    id: result.id,
    title: t('defaultTitle', { date: dateTime(created) }),
    createdAt: created,
    durationMs: Math.round(result.durationMs),
    sampleRate: result.sampleRate,
    bytes: result.bytes,
    stats: computeStats(track),
    ...e.meta,
  };
  try {
    await library.add(rec, result, track);
  } catch (err) {
    toast(t('saveFailed', { msg: err instanceof Error ? err.message : String(err) }));
    return null;
  }
  app.recordings = [rec, ...app.recordings.filter((r) => r.id !== rec.id)];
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
  app.recordings = app.recordings.map((x) => (x.id === id ? next : x));
  await library.update($state.snapshot(next) as Recording);
}

export async function deleteRecording(id: string): Promise<void> {
  app.recordings = app.recordings.filter((x) => x.id !== id);
  if (app.openId === id) {
    app.openId = null;
    app.screen = 'library';
  }
  await library.remove(id);
  toast(t('deleted'));
}
