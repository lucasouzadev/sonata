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
  const mq = matchMedia('(prefers-color-scheme: dark)');
  // A cor da barra do sistema segue as duas metas theme-color (claro/escuro) do index.html.
  mq.addEventListener?.('change', readPalette);
  void document.fonts?.ready.then(readPalette);
}

export const reducedMotion = (): boolean =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Cor de uma nota pela afinação: verde→amarelo (marca-texto), perto→tinta, fora→coral. */
export function scoreTone(v: number): 'good' | 'near' | 'off' {
  return v >= 80 ? 'good' : v >= 50 ? 'near' : 'off';
}
