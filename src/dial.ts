/**
 * Dial do afinador em Canvas 2D: um círculo branco com as 12 notas que gira
 * continuamente com a nota tocada. A marca fixa no topo é o alvo: a nota está
 * afinada quando para embaixo dela. Um só <canvas>, redesenhado por requestAnimationFrame.
 */
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export interface DialState {
  /** Nota MIDI fracionária exibida (já suavizada), ou null sem som. */
  midi: number | null;
  hz: number | null;
  cents: number;
  note: string;
  octave: number;
  /** 0 a 1, nível de entrada. */
  level: number;
  running: boolean;
}

export class TunerDial {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  /** Rotação exibida, em notas (MIDI fracionário). Guarda a última posição no silêncio. */
  private shownMidi = 69;

  constructor(private canvas: HTMLCanvasElement) {
    const c = canvas.getContext('2d', { alpha: true });
    if (!c) throw new Error('Canvas 2D indisponível');
    this.ctx = c;
    this.resize();
  }

  resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
  }

  /** Aproxima a rotação exibida do alvo (suavização exponencial por quadro). */
  step(target: number | null, dtMs: number): void {
    if (target === null) return;
    // Mesmo nome de nota em outra oitava é a mesma posição: pega o caminho mais curto.
    let t = target;
    while (t - this.shownMidi > 6) t -= 12;
    while (t - this.shownMidi < -6) t += 12;
    const k = 1 - Math.exp(-dtMs / 45);
    this.shownMidi += (t - this.shownMidi) * k;
  }

  draw(s: DialState): void {
    const { ctx, dpr } = this;
    const w = this.w;
    const h = this.h;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2;
    const R = Math.max(40, Math.min(w, h) / 2 - 16);
    const inTune = s.midi !== null && Math.abs(s.cents) < 5;

    // Superfície branca, separada do fundo por sombra (sem borda).
    ctx.save();
    ctx.shadowColor = 'rgba(20, 20, 30, 0.10)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Anel de notas girando: cada nota ocupa 30°.
    const rot = -this.shownMidi * (Math.PI / 6);
    const current = s.midi !== null ? Math.round(s.midi) : null;
    ctx.save();
    ctx.translate(cx, cy);
    for (let m = 0; m < 12; m++) {
      const a = m * (Math.PI / 6) + rot - Math.PI / 2;
      const isCur = current !== null && ((current % 12) + 12) % 12 === m;
      // marcações a cada 10 cents
      for (let c = -5; c < 5; c++) {
        const aa = a + (c / 10) * (Math.PI / 6);
        const long = c === 0;
        const r1 = R - 10;
        const r0 = long ? R - 24 : R - 16;
        ctx.strokeStyle = long ? 'rgba(20,20,30,0.30)' : 'rgba(20,20,30,0.10)';
        ctx.lineWidth = long ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(Math.cos(aa) * r0, Math.sin(aa) * r0);
        ctx.lineTo(Math.cos(aa) * r1, Math.sin(aa) * r1);
        ctx.stroke();
      }
      const lr = R * 0.72;
      ctx.fillStyle = isCur ? '#111114' : 'rgba(20,20,30,0.28)';
      ctx.font = `${isCur ? 600 : 400} ${Math.round(R * (isCur ? 0.13 : 0.1))}px -apple-system, system-ui, Roboto, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(NAMES[m], Math.cos(a) * lr, Math.sin(a) * lr);
    }
    ctx.restore();

    // Marca fixa no topo (o alvo).
    ctx.save();
    ctx.fillStyle = inTune ? '#22a861' : '#111114';
    if (inTune) {
      ctx.shadowColor = 'rgba(34,168,97,0.55)';
      ctx.shadowBlur = 18;
    }
    ctx.beginPath();
    ctx.moveTo(cx, cy - R + 30);
    ctx.lineTo(cx - 7, cy - R + 4);
    ctx.lineTo(cx + 7, cy - R + 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Centro: nota, oitava, cents e Hz.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    if (s.midi !== null && s.hz !== null) {
      ctx.fillStyle = '#111114';
      ctx.font = `300 ${Math.round(R * 0.42)}px -apple-system, system-ui, Roboto, sans-serif`;
      const noteW = ctx.measureText(s.note).width;
      ctx.fillText(s.note, cx - R * 0.04, cy + R * 0.1);
      ctx.font = `400 ${Math.round(R * 0.12)}px -apple-system, system-ui, Roboto, sans-serif`;
      ctx.fillStyle = 'rgba(20,20,30,0.45)';
      ctx.textAlign = 'left';
      ctx.fillText(String(s.octave), cx - R * 0.04 + noteW / 2 + 4, cy + R * 0.1);
      ctx.textAlign = 'center';
      const sign = s.cents > 0.5 ? '+' : s.cents < -0.5 ? '−' : '±';
      ctx.font = `500 ${Math.round(R * 0.09)}px -apple-system, system-ui, Roboto, sans-serif`;
      ctx.fillStyle = inTune ? '#22a861' : 'rgba(20,20,30,0.7)';
      ctx.fillText(`${sign}${Math.abs(s.cents).toFixed(0)} cents`, cx, cy + R * 0.28);
      ctx.font = `400 ${Math.round(R * 0.07)}px -apple-system, system-ui, Roboto, sans-serif`;
      ctx.fillStyle = 'rgba(20,20,30,0.4)';
      ctx.fillText(`${s.hz.toFixed(1).replace('.', ',')} Hz`, cx, cy + R * 0.4);
    } else {
      ctx.fillStyle = 'rgba(20,20,30,0.25)';
      ctx.font = `300 ${Math.round(R * 0.3)}px -apple-system, system-ui, Roboto, sans-serif`;
      ctx.fillText('—', cx, cy + R * 0.08);
      ctx.font = `400 ${Math.round(R * 0.075)}px -apple-system, system-ui, Roboto, sans-serif`;
      ctx.fillStyle = 'rgba(20,20,30,0.4)';
      ctx.fillText(s.running ? 'toque uma nota' : 'toque em Iniciar', cx, cy + R * 0.28);
    }

    // Nível de entrada: barra fina abaixo do texto, para ver o microfone chegando.
    if (s.running) {
      const lv = Math.max(0, Math.min(1, s.level));
      const w = R * 0.6;
      const h = Math.max(4, R * 0.022);
      const x = cx - w / 2;
      const y = cy + R * 0.55;
      ctx.fillStyle = 'rgba(20,20,30,0.08)';
      roundRect(ctx, x, y, w, h);
      ctx.fill();
      if (lv > 0.01) {
        ctx.fillStyle = 'rgba(20,20,30,0.55)';
        roundRect(ctx, x, y, Math.max(h, w * lv), h);
        ctx.fill();
      }
    }
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + r, r, Math.PI / 2, (3 * Math.PI) / 2);
  ctx.closePath();
}
