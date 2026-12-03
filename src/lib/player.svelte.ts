/**
 * Um só tocador para as gravações. Fica fora das telas: a gravação continua tocando ao
 * voltar para a biblioteca, onde aparece o mini player. Gravar ou abrir o afinador para.
 */
import { library, type Recording } from './library';

export const player = $state({
  id: null as string | null,
  title: '',
  durationMs: 0,
  playing: false,
  posMs: 0,
  /** Já tocou desde que foi carregada: só então o mini player aparece. */
  started: false,
});

let el: HTMLAudioElement | null = null;
let raf = 0;

function audio(): HTMLAudioElement {
  if (el) return el;
  el = new Audio();
  el.preload = 'auto';
  el.addEventListener('play', () => {
    player.playing = true;
    player.started = true;
    tick();
  });
  el.addEventListener('pause', () => {
    player.playing = false;
    cancelAnimationFrame(raf);
    player.posMs = el!.currentTime * 1000;
  });
  el.addEventListener('ended', () => {
    player.playing = false;
    cancelAnimationFrame(raf);
    player.posMs = player.durationMs;
  });
  return el;
}

function tick() {
  cancelAnimationFrame(raf);
  const loop = () => {
    if (el) player.posMs = el.currentTime * 1000;
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
}

/** Prepara a gravação sem tocar (ao abrir a tela dela). Não mexe se já é a que está carregada. */
export async function load(rec: Recording): Promise<void> {
  if (player.id === rec.id) {
    player.title = rec.title;
    return;
  }
  const a = audio();
  a.pause();
  player.id = rec.id;
  player.title = rec.title;
  player.durationMs = rec.durationMs;
  player.posMs = 0;
  player.playing = false;
  player.started = false;
  const url = await library.audioUrl(rec.id);
  if (player.id !== rec.id) return;
  a.src = url;
}

export function ready(id: string): boolean {
  return player.id === id && !!el?.src;
}

export function toggle(): Promise<void> {
  const a = audio();
  if (!a.src) return Promise.resolve();
  if (player.playing) {
    a.pause();
    return Promise.resolve();
  }
  if (player.posMs >= player.durationMs - 30) a.currentTime = 0;
  return a.play();
}

export function seek(ms: number): void {
  player.posMs = ms;
  if (el) el.currentTime = ms / 1000;
}

export function stop(): void {
  if (!el) return;
  el.pause();
  el.currentTime = 0;
  player.posMs = 0;
}

/** Fecha o mini player (e para), ou esquece uma gravação apagada. */
export function close(id?: string): void {
  if (id && player.id !== id) return;
  el?.pause();
  if (el) el.removeAttribute('src');
  player.id = null;
  player.playing = false;
  player.started = false;
  player.posMs = 0;
}

/** O microfone vai abrir: não deixa a gravação tocando por cima. */
export function pause(): void {
  el?.pause();
}
