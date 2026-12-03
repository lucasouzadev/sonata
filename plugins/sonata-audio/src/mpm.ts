/**
 * Detector de pitch McLeod (MPM, "A Smarter Way to Find Pitch", McLeod & Wyvill 2005).
 *
 * Esta é a versão de referência em TypeScript. As versões em Swift
 * (PitchDetector.swift) e Kotlin (PitchDetector.kt) seguem exatamente os mesmos
 * passos e constantes, para que as três plataformas deem o mesmo resultado.
 *
 * Passos:
 * 1. Tira a média (DC) e mede o RMS. Abaixo de silenceRms: sem nota.
 * 2. Autocorrelação r(τ) via FFT (janela com zero padding até 2×).
 * 3. NSDF: n(τ) = 2·r(τ) / m(τ), m(τ) = Σ x[j]² + x[j+τ]².
 * 4. Pega o máximo de cada região positiva depois do primeiro cruzamento por zero.
 * 5. Escolhe o primeiro máximo ≥ cutoff × maior máximo, refina com parábola.
 */

export interface PitchResult {
  hz: number | null;
  confidence: number;
  rms: number;
}

export interface DetectorConfig {
  sampleRate: number;
  windowSize: number;
  minHz?: number;
  maxHz?: number;
  cutoff?: number;
  silenceRms?: number;
}

export const DEFAULT_MAX_HZ = 2000;
export const DEFAULT_CUTOFF = 0.9;
export const DEFAULT_SILENCE_RMS = 0.002;

/** Menor frequência que cabe 2 vezes na janela. */
export function defaultMinHz(sampleRate: number, windowSize: number): number {
  return (2 * sampleRate) / windowSize;
}

export class McLeodPitchDetector {
  readonly sampleRate: number;
  readonly windowSize: number;
  readonly minLag: number;
  readonly maxLag: number;
  private readonly cutoff: number;
  private readonly silenceRms: number;
  private readonly fftSize: number;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly x: Float64Array;
  private readonly nsdf: Float64Array;
  private readonly cosT: Float64Array;
  private readonly sinT: Float64Array;
  private readonly rev: Uint32Array;

  constructor(cfg: DetectorConfig) {
    this.sampleRate = cfg.sampleRate;
    this.windowSize = cfg.windowSize;
    const minHz = cfg.minHz ?? defaultMinHz(cfg.sampleRate, cfg.windowSize);
    const maxHz = cfg.maxHz ?? DEFAULT_MAX_HZ;
    this.cutoff = cfg.cutoff ?? DEFAULT_CUTOFF;
    this.silenceRms = cfg.silenceRms ?? DEFAULT_SILENCE_RMS;
    this.minLag = Math.max(2, Math.floor(cfg.sampleRate / maxHz));
    this.maxLag = Math.min(cfg.windowSize - 2, Math.ceil(cfg.sampleRate / minHz));

    let n = 1;
    while (n < 2 * cfg.windowSize) n <<= 1;
    this.fftSize = n;
    this.re = new Float64Array(n);
    this.im = new Float64Array(n);
    this.x = new Float64Array(cfg.windowSize);
    this.nsdf = new Float64Array(this.maxLag + 2);

    this.cosT = new Float64Array(n / 2);
    this.sinT = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cosT[i] = Math.cos((2 * Math.PI * i) / n);
      this.sinT[i] = -Math.sin((2 * Math.PI * i) / n);
    }
    this.rev = new Uint32Array(n);
    const bits = Math.round(Math.log2(n));
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
  }

  /** `samples` precisa ter exatamente windowSize amostras, da mais antiga para a mais nova. */
  detect(samples: ArrayLike<number>): PitchResult {
    const W = this.windowSize;
    const x = this.x;

    let mean = 0;
    for (let i = 0; i < W; i++) mean += samples[i];
    mean /= W;
    let energy = 0;
    for (let i = 0; i < W; i++) {
      const v = samples[i] - mean;
      x[i] = v;
      energy += v * v;
    }
    const rms = Math.sqrt(energy / W);
    if (rms < this.silenceRms) return { hz: null, confidence: 0, rms };

    // Autocorrelação via FFT: r = IFFT(|FFT(x)|²)
    const re = this.re;
    const im = this.im;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < W; i++) re[i] = x[i];
    this.fft(re, im);
    for (let i = 0; i < this.fftSize; i++) {
      re[i] = re[i] * re[i] + im[i] * im[i];
      im[i] = 0;
    }
    // O espectro de potência é real e simétrico: a FFT direta dá n·r(τ).
    this.fft(re, im);
    const scale = 1 / this.fftSize;

    // NSDF
    const nsdf = this.nsdf;
    const last = this.maxLag + 1;
    let m = 2 * energy;
    nsdf[0] = 1;
    for (let tau = 1; tau <= last; tau++) {
      const a = x[tau - 1];
      const b = x[W - tau];
      m -= a * a + b * b;
      nsdf[tau] = m > 0 ? (2 * re[tau] * scale) / m : 0;
    }

    // Máximos-chave
    let tau = 1;
    while (tau < last && nsdf[tau] > 0) tau++; // pula a região positiva inicial
    let bestTau = -1;
    let highest = 0;
    const keyTau: number[] = [];
    const keyVal: number[] = [];
    let curTau = -1;
    let curVal = 0;
    for (; tau < last; tau++) {
      const v = nsdf[tau];
      if (v > 0) {
        if (v > curVal && tau >= this.minLag) {
          curVal = v;
          curTau = tau;
        }
      } else if (curTau > 0) {
        keyTau.push(curTau);
        keyVal.push(curVal);
        if (curVal > highest) highest = curVal;
        curTau = -1;
        curVal = 0;
      }
    }
    if (curTau > 0) {
      keyTau.push(curTau);
      keyVal.push(curVal);
      if (curVal > highest) highest = curVal;
    }
    if (keyTau.length === 0) return { hz: null, confidence: 0, rms };

    const threshold = this.cutoff * highest;
    for (let i = 0; i < keyTau.length; i++) {
      if (keyVal[i] >= threshold) {
        bestTau = keyTau[i];
        break;
      }
    }

    // Interpolação parabólica
    const a = nsdf[bestTau - 1];
    const b = nsdf[bestTau];
    const c = nsdf[bestTau + 1];
    const denom = a - 2 * b + c;
    let shift = 0;
    if (denom !== 0) shift = (0.5 * (a - c)) / denom;
    if (shift > 1 || shift < -1) shift = 0;
    const period = bestTau + shift;
    const peak = b - 0.25 * (a - c) * shift;
    return { hz: this.sampleRate / period, confidence: Math.min(1, peak), rms };
  }

  /** FFT radix-2 complexa, in-place. */
  private fft(re: Float64Array, im: Float64Array): void {
    const n = this.fftSize;
    const rev = this.rev;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = this.cosT[k * step];
          const wi = this.sinT[k * step];
          const p = start + k;
          const q = p + half;
          const tr = re[q] * wr - im[q] * wi;
          const ti = re[q] * wi + im[q] * wr;
          re[q] = re[p] - tr;
          im[q] = im[p] - ti;
          re[p] += tr;
          im[p] += ti;
        }
      }
    }
  }
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export interface NoteInfo {
  midi: number;
  note: string;
  octave: number;
  cents: number;
}

export function noteFromHz(hz: number, a4Hz: number): NoteInfo {
  const midi = 69 + 12 * Math.log2(hz / a4Hz);
  const nearest = Math.round(midi);
  const idx = ((nearest % 12) + 12) % 12;
  return {
    midi,
    note: NOTE_NAMES[idx],
    octave: Math.floor(nearest / 12) - 1,
    cents: (midi - nearest) * 100,
  };
}
