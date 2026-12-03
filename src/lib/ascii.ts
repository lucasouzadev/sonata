/**
 * Desenho em caracteres (o visual terminal): o anel da roda cromática e a onda de som,
 * usados pela roda do afinador, pelo fundo animado e pelo projeto vazio.
 */

export const RAMP = ' .:-=+*#%@';

/** Prepara um canvas para o tamanho na tela; devolve o contexto já limpo. */
export function prep(cv: HTMLCanvasElement, maxDpr = 2): { c: CanvasRenderingContext2D; W: number; H: number } | null {
  const r = cv.getBoundingClientRect();
  const W = Math.max(1, r.width);
  const H = Math.max(1, r.height);
  const k = Math.min(maxDpr, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(W * k) || cv.height !== Math.round(H * k)) {
    cv.width = Math.round(W * k);
    cv.height = Math.round(H * k);
  }
  const c = cv.getContext('2d');
  if (!c) return null;
  c.setTransform(k, 0, 0, k, 0, 0);
  c.clearRect(0, 0, W, H);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  return { c, W, H };
}

export const PHI0 = Math.atan2(-0.8, -0.55);
export const light = (ph: number): [number, number] => [Math.cos(PHI0 + ph) * 0.97, Math.sin(PHI0 + ph) * 0.97];

export interface Cell {
  fg: string;
  bg?: string;
}

/**
 * Anel em ASCII centrado em (cx, cy), do raio r0 ao r1, dividido em 12 setores
 * (o setor 0 fica no topo). `style(s)` pinta cada setor; L é a direção da luz.
 */
export function ring(
  c: CanvasRenderingContext2D,
  W: number,
  H: number,
  fs: number,
  font: string,
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  o: { gap?: boolean; fg?: string; style?: (s: number) => Cell; L?: [number, number] },
): { cw: number; ch: number } {
  const cw = fs * 0.6;
  const ch = fs * 1.05;
  const mid = (r0 + r1) / 2;
  const hw = (r1 - r0) / 2;
  const P = Math.PI;
  const L = o.L ?? [-0.55, -0.8];
  const i0 = Math.max(0, Math.floor((cx - r1) / cw));
  const i1 = Math.min(Math.ceil(W / cw), Math.ceil((cx + r1) / cw));
  const j0 = Math.max(0, Math.floor((cy - r1) / ch));
  const j1 = Math.min(Math.ceil(H / ch), Math.ceil((cy + r1) / ch));
  c.font = `500 ${fs}px ${font}`;
  const plain: Cell = { fg: o.fg ?? '#888' };
  for (let j = j0; j < j1; j++)
    for (let i = i0; i < i1; i++) {
      const x = i * cw + cw / 2;
      const y = j * ch + ch / 2;
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      if (d < r0 || d > r1) continue;
      let a = Math.atan2(dx, -dy);
      if (a < 0) a += 2 * P;
      const t = (a + P / 12) / (P / 6);
      const s = Math.floor(t) % 12;
      const f = t - Math.floor(t);
      if (o.gap && (f < 0.07 || f > 0.93)) continue;
      const n = (d - mid) / hw;
      const lit = ((dx / d) * L[0] + (dy / d) * L[1]) * 0.5 + 0.5;
      const v = Math.max(0, Math.min(1, (1 - n * n) * 0.62 + lit * 0.38 * (1 - Math.abs(n) * 0.4)));
      const st = o.style ? o.style(s) : plain;
      if (st.bg) {
        c.fillStyle = st.bg;
        c.fillRect(x - cw / 2, y - ch / 2, cw + 0.5, ch + 0.5);
      }
      c.fillStyle = st.fg;
      c.fillText(RAMP[1 + Math.floor(v * (RAMP.length - 2))], x, y);
    }
  return { cw, ch };
}

/** Onda de som em caracteres, como um waveform, entre x0 e x1 na altura y0. */
export function wave(
  c: CanvasRenderingContext2D,
  W: number,
  H: number,
  fs: number,
  font: string,
  x0: number,
  x1: number,
  y0: number,
  t: number,
  amp: number,
  fg: string,
): void {
  const cw = fs * 0.6;
  const ch = fs * 1.05;
  const jc = Math.round(y0 / ch);
  c.font = `500 ${fs}px ${font}`;
  c.fillStyle = fg;
  for (let i = Math.max(0, Math.floor(x0 / cw)); i < Math.min(Math.ceil(W / cw), Math.ceil(x1 / cw)); i++) {
    const x = i * cw + cw / 2;
    const env = 0.5 + 0.5 * Math.sin(i * 0.043 + t * 0.55);
    const h = Math.abs(env * Math.sin(i * 0.19 - t * 1.7)) * amp;
    const n = Math.ceil(h);
    const k = 0.3 + 0.6 * Math.min(1, h / amp);
    for (let r = -n; r <= n; r++) {
      const v = (1 - Math.abs(r) / (h + 1)) * k;
      if (v <= 0.05) continue;
      const y = (jc + r) * ch + ch / 2;
      if (y < -ch || y > H + ch) continue;
      c.fillText(RAMP[1 + Math.floor(v * 4.99)], x, y);
    }
  }
}
