/**
 * Cores e fontes do visual terminal lidas das variáveis CSS, para os canvas
 * (roda, gráficos e fundo). Atualiza quando o sistema troca claro/escuro e
 * quando as fontes terminam de carregar; quem lê `palette` num $effect redesenha.
 */
export interface Palette {
  ink: string;
  mut: string;
  asc: string;
  hl: string;
  onHl: string;
  scr: string;
  err: string;
  onErr: string;
  mono: string;
  serif: string;
  /** Muda a cada leitura, para forçar redesenho de quem guarda cache. */
  v: number;
}

export const palette: Palette = $state({
  ink: '#151515',
  mut: '#5b5d57',
  asc: '#b3b5ae',
  hl: '#f0df57',
  onHl: '#151515',
  scr: '#e2e3de',
  err: '#d23f27',
  onErr: '#ffffff',
  mono: 'monospace',
  serif: 'serif',
  v: 0,
});

let probe: HTMLSpanElement | null = null;

function read(name: string): string {
  if (!probe) return '';
  probe.style.color = `var(${name})`;
  return getComputedStyle(probe).color;
}

export function readPalette(): void {
  if (typeof document === 'undefined') return;
  if (!probe) {
    probe = document.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    document.body.appendChild(probe);
  }
  const root = getComputedStyle(document.documentElement);
  palette.ink = read('--ink');
  palette.mut = read('--mut');
  palette.asc = read('--asc');
  palette.hl = read('--hl');
  palette.onHl = read('--on-hl');
  palette.scr = read('--scr');
  palette.err = read('--err');
  palette.onErr = read('--on-err');
  palette.mono = root.getPropertyValue('--mono').trim() || 'monospace';
  palette.serif = root.getPropertyValue('--serif').trim() || 'serif';
  palette.v++;
}

export function initTheme(): void {
  if (typeof window === 'undefined') return;
  readPalette();
  syncChrome();
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const changed = () => {
    readPalette();
    syncChrome();
  };
  mq.addEventListener?.('change', changed);
  matchMedia('(min-width: 900px)').addEventListener?.('change', syncChrome);
  void document.fonts?.ready.then(readPalette);
}

/* ------------------------------------------------------------ barras do sistema */

/**
 * As barras do sistema (relógio em cima, indicador de início embaixo, barras do Safari)
 * pintam uma cor lisa. Ela acompanha a tela e escurece junto quando uma sheet abre,
 * pela meta theme-color (Android, PWA, Safari antigo) e pelo fundo da página
 * (o Safari do iOS 26 e a WebView do app pintam a área segura com ele).
 */
let sheets = 0;

/** Folhas abertas que encostam no rodapé: é a cor delas que vai para a área segura de baixo. */
let footed = 0;

/** Uma sheet abriu (true) ou fechou (false). Popovers do desktop não escurecem a tela. */
export function sheetOpened(open: boolean, bottom = true): void {
  sheets = Math.max(0, sheets + (open ? 1 : -1));
  if (bottom) footed = Math.max(0, footed + (open ? 1 : -1));
  syncChrome();
}

type RGB = [number, number, number];

function rgb(css: string): RGB {
  const m = css.match(/[\d.]+/g);
  return m && m.length >= 3 ? [Number(m[0]), Number(m[1]), Number(m[2])] : [226, 227, 222];
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB;
}

const hex = (c: RGB) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** Mesma conta do CSS: a varredura do CRT (5% de tinta em 1 de cada 3 linhas) e o véu da sheet (22%). */
export function chromeColor(dim = sheets > 0): string {
  if (typeof document === 'undefined') return '#e2e3de';
  const desk = matchMedia('(min-width: 900px)').matches;
  const base = rgb(desk ? read('--bez') : palette.scr);
  let c = desk ? base : mix(base, rgb(palette.ink), 0.05 / 3);
  if (dim) c = mix(c, [21, 21, 21], 0.22);
  return hex(c);
}

export function syncChrome(): void {
  if (typeof document === 'undefined') return;
  const color = chromeColor();
  document.documentElement.style.setProperty('--page', color);
  document.documentElement.style.setProperty('--foot', footed ? hex(rgb(palette.scr)) : color);
  let metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (metas.length !== 1) {
    metas.forEach((m) => m.remove());
    const m = document.createElement('meta');
    m.name = 'theme-color';
    document.head.appendChild(m);
    metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  }
  metas[0].content = color;
}

export const reducedMotion = (): boolean =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Cor de uma nota pela afinação: verde→amarelo (marca-texto), perto→tinta, fora→coral. */
export function scoreTone(v: number): 'good' | 'near' | 'off' {
  return v >= 80 ? 'good' : v >= 50 ? 'near' : 'off';
}
