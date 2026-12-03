/** Guarda as últimas N medidas e devolve mediana (p50) e p95. */
export class Series {
  private buf: Float64Array;
  private n = 0;
  private i = 0;

  constructor(size = 300) {
    this.buf = new Float64Array(size);
  }

  push(v: number | null | undefined): void {
    if (v === null || v === undefined || !Number.isFinite(v)) return;
    this.buf[this.i] = v;
    this.i = (this.i + 1) % this.buf.length;
    if (this.n < this.buf.length) this.n++;
  }

  get count(): number {
    return this.n;
  }

  reset(): void {
    this.n = 0;
    this.i = 0;
  }

  percentile(p: number): number | null {
    if (this.n === 0) return null;
    const a = Array.from(this.buf.subarray(0, this.n)).sort((x, y) => x - y);
    const idx = Math.min(a.length - 1, Math.max(0, Math.round((p / 100) * (a.length - 1))));
    return a[idx];
  }
}

/** Conta eventos por segundo numa janela deslizante de 1 s. */
export class RateMeter {
  private times: number[] = [];

  tick(now = performance.now()): void {
    this.times.push(now);
    while (this.times.length && now - this.times[0] > 1000) this.times.shift();
  }

  /** Momento do último tick (0 se nenhum). */
  get lastAt(): number {
    return this.times.length ? this.times[this.times.length - 1] : 0;
  }

  get rate(): number {
    const now = performance.now();
    while (this.times.length && now - this.times[0] > 1000) this.times.shift();
    return this.times.length;
  }

  reset(): void {
    this.times = [];
  }
}
