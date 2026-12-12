import { WebPlugin } from '@capacitor/core';

import type {
  MicPermissionStatus,
  PitchEvent,
  RecordingOptions,
  RecordingResult,
  RecordingStart,
  SonataAudioPlugin,
  TunerInfo,
  TunerOptions,
} from './definitions';

type Stage = 'worklet' | 'script';

interface Cfg {
  window: number;
  emitIntervalMs: number;
  a4: number;
  minConfidence: number;
  minHz?: number;
  maxHz?: number;
}
import { McLeodPitchDetector, defaultMinHz, DEFAULT_MAX_HZ, noteFromHz } from './mpm';
import { encodeWav } from './wav';
import { primeWebAudio, renewWebAudio } from './web-audio';

interface WebRec {
  id: string;
  sampleRate: number;
  startFrame: number;
  chunks: Float32Array[];
  frames: number;
  viaWorklet: boolean;
  onStart?: (frame: number) => void;
  onStop?: () => void;
}

/**
 * Fallback web: getUserMedia + AudioWorklet (ScriptProcessor se o worklet não carregar).
 * O worklet só junta amostras e manda a janela a cada intervalo; a detecção
 * roda na thread principal com o mesmo detector de referência (mpm.ts).
 */
const WORKLET_SOURCE = `
class SonataCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions;
    this.window = o.window;
    this.emitSamples = o.emitSamples;
    this.ring = new Float32Array(o.window * 2);
    this.pos = 0;
    this.filled = 0;
    this.since = 0;
    this.rec = null;
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.type !== 'rec') return;
      if (d.on) {
        this.rec = { buf: new Float32Array(8192), n: 0 };
        this.port.postMessage({ type: 'recstart', frame: currentFrame });
      } else if (this.rec) {
        const r = this.rec;
        this.rec = null;
        if (r.n > 0) {
          const out = r.buf.slice(0, r.n);
          this.port.postMessage({ type: 'pcm', samples: out }, [out.buffer]);
        }
        this.port.postMessage({ type: 'recstop' });
      }
    };
  }
  process(inputs) {
    this.blocks = (this.blocks || 0) + 1;
    if (this.blocks === 1 || this.blocks % 200 === 0) {
      this.port.postMessage({ type: 'hb', blocks: this.blocks, chans: inputs[0] ? inputs[0].length : 0 });
    }
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    const ring = this.ring;
    const rec = this.rec;
    if (rec) {
      for (let i = 0; i < ch.length; i++) {
        rec.buf[rec.n++] = ch[i];
        if (rec.n === rec.buf.length) {
          const full = rec.buf;
          this.port.postMessage({ type: 'pcm', samples: full }, [full.buffer]);
          rec.buf = new Float32Array(8192);
          rec.n = 0;
        }
      }
    }
    for (let i = 0; i < ch.length; i++) {
      ring[this.pos] = ch[i];
      this.pos = (this.pos + 1) % ring.length;
    }
    this.filled = Math.min(ring.length, this.filled + ch.length);
    this.since += ch.length;
    if (this.since >= this.emitSamples && this.filled >= this.window) {
      this.since = 0;
      const out = new Float32Array(this.window);
      let idx = (this.pos - this.window + ring.length) % ring.length;
      for (let i = 0; i < this.window; i++) {
        out[i] = ring[idx];
        idx = (idx + 1) % ring.length;
      }
      // currentTime é o início deste bloco; a amostra mais nova termina em currentTime + len/sr.
      this.port.postMessage({ type: 'win', samples: out, endTime: currentTime + ch.length / sampleRate, frames: currentFrame + ch.length }, [out.buffer]);
    }
    return true;
  }
}
registerProcessor('sonata-capture', SonataCapture);
`;

export class SonataAudioWeb extends WebPlugin implements SonataAudioPlugin {
  async shareRecording(): Promise<void> { throw this.unimplemented('Use the browser audio export.'); }
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private mute: GainNode | null = null;
  private readonly workletReady = new WeakSet<AudioContext>();

  private cfg: Cfg | null = null;
  private stage: Stage = 'worklet';
  private windows = 0;
  private blocks = 0;
  private chans = -1;
  private attempt = 0;
  private stageAt = 0;
  private stageClock = 0;
  private stageWindows = 0;
  private healing = false;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private rec: WebRec | null = null;
  private finished: RecordingResult | null = null;
  private scriptFrames = 0;

  async checkPermissions(): Promise<MicPermissionStatus> {
    try {
      const st = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      return { microphone: st.state };
    } catch {
      return { microphone: 'prompt' };
    }
  }

  async requestPermissions(): Promise<MicPermissionStatus> {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      return { microphone: 'granted' };
    } catch {
      return { microphone: 'denied' };
    }
  }

  async startTuner(options: TunerOptions = {}): Promise<TunerInfo> {
    // Reaproveita o contexto criado no toque (unlockWebAudio); se não houver, cria aqui.
    const primed = primeWebAudio();
    await this.teardown(false);
    if (!primed) throw this.unavailable('Este navegador não tem Web Audio.');
    if (!navigator.mediaDevices?.getUserMedia) {
      throw this.unavailable('Este navegador não dá acesso ao microfone (precisa de https ou localhost).');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    this.stream = stream;
    this.cfg = {
      window: options.windowSize === 4096 ? 4096 : 2048,
      emitIntervalMs: options.emitIntervalMs ?? 33,
      a4: options.a4Hz ?? 440,
      minConfidence: options.minConfidence ?? 0.7,
      minHz: options.minHz,
      maxHz: options.maxHz,
    };
    this.windows = 0;
    this.blocks = 0;
    this.chans = -1;
    this.attempt = 0;

    await this.resumeQuickly(primed);
    const info = await this.build(primed, 'worklet');
    this.watchdog = setInterval(() => void this.check(), 500);
    this.notifyListeners('state', { running: true });
    return info;
  }

  /** Monta (ou remonta) o grafo de áudio num contexto. Pode trocar de contexto e de técnica. */
  private async build(ctx: AudioContext, want: Stage): Promise<TunerInfo> {
    const cfg = this.cfg!;
    const stream = this.stream!;
    // Trocar o grafo no meio de uma gravação quebraria o arquivo: fecha o que já foi gravado.
    this.endRecording('error');
    this.disconnectGraph();
    if (this.ctx && this.ctx !== ctx) this.ctx.onstatechange = null;
    this.ctx = ctx;
    // No iPhone o contexto pode ficar 'suspended' ou 'interrupted' quando o microfone liga.
    ctx.onstatechange = () => {
      if (this.ctx === ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => undefined);
    };

    const sr = ctx.sampleRate;
    const window = cfg.window;
    const emitSamples = Math.max(128, Math.round((cfg.emitIntervalMs * sr) / 1000));
    const detector = new McLeodPitchDetector({
      sampleRate: sr,
      windowSize: window,
      minHz: cfg.minHz ?? defaultMinHz(sr, window),
      maxHz: cfg.maxHz ?? DEFAULT_MAX_HZ,
    });

    const onWindow = (samples: Float32Array, endTime: number, frames: number): void => {
      if (this.ctx !== ctx) return;
      this.windows++;
      const p0 = performance.now();
      const res = detector.detect(samples);
      const p1 = performance.now();
      const hz = res.hz !== null && res.confidence >= cfg.minConfidence ? res.hz : null;
      const n = hz !== null ? noteFromHz(hz, cfg.a4) : null;

      // contextTime -> performance.now() pelo carimbo de saída do contexto (aproximado)
      let audioAgeMs: number | null = null;
      const ts = ctx.getOutputTimestamp?.();
      if (ts && ts.contextTime !== undefined && ts.performanceTime !== undefined) {
        // O áudio no tempo T do contexto é processado (base + saída) de latência antes de tocar.
        const renderAhead = ((ctx.baseLatency || 0) + (ctx.outputLatency || 0)) * 1000;
        const endPerf = ts.performanceTime + (endTime - ts.contextTime) * 1000 - renderAhead;
        audioAgeMs = Math.max(0, p1 - endPerf);
      }

      const ev: PitchEvent = {
        t: (frames / sr) * 1000,
        hz,
        midi: n?.midi ?? 0,
        note: n?.note ?? '',
        octave: n?.octave ?? 0,
        cents: n?.cents ?? 0,
        confidence: res.confidence,
        rms: res.rms,
        emitEpochMs: Date.now(),
        audioAgeMs,
        procMs: p1 - p0,
      };
      this.notifyListeners('pitch', ev);
    };

    const src = ctx.createMediaStreamSource(stream);
    // Ligado ao destino com ganho zero só para o navegador processar o nó.
    const mute = ctx.createGain();
    mute.gain.value = 0;
    mute.connect(ctx.destination);

    let node: AudioNode;
    let source: string;
    let bufferFrames: number;
    if (want === 'worklet' && (await this.loadWorklet(ctx))) {
      const wn = new AudioWorkletNode(ctx, 'sonata-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { window, emitSamples },
      });
      wn.port.onmessage = (e: MessageEvent) => {
        const d = e.data as { type: string; samples: Float32Array; endTime: number; frames: number; frame: number; blocks: number; chans: number };
        if (d.type === 'hb') {
          this.blocks = d.blocks;
          this.chans = d.chans;
        } else if (d.type === 'pcm') {
          if (this.rec) {
            this.rec.chunks.push(d.samples);
            this.rec.frames += d.samples.length;
          }
        } else if (d.type === 'recstart') {
          this.rec?.onStart?.(d.frame);
        } else if (d.type === 'recstop') {
          this.rec?.onStop?.();
        } else onWindow(d.samples, d.endTime, d.frames);
      };
      node = wn;
      this.stage = 'worklet';
      source = 'getUserMedia + AudioWorklet';
      bufferFrames = 128;
    } else {
      // Plano B para navegadores sem AudioWorklet: ScriptProcessorNode (obsoleto, mais latência).
      bufferFrames = 512;
      const sp = ctx.createScriptProcessor(bufferFrames, 1, 1);
      const ring = new Float32Array(window * 2);
      let pos = 0;
      let filled = 0;
      let since = 0;
      let total = 0;
      sp.onaudioprocess = (e: AudioProcessingEvent) => {
        this.blocks++;
        this.chans = e.inputBuffer.numberOfChannels;
        const ch = e.inputBuffer.getChannelData(0);
        if (this.rec && !this.rec.viaWorklet) {
          this.rec.chunks.push(new Float32Array(ch));
          this.rec.frames += ch.length;
        }
        for (let i = 0; i < ch.length; i++) {
          ring[pos] = ch[i];
          pos = (pos + 1) % ring.length;
        }
        filled = Math.min(ring.length, filled + ch.length);
        since += ch.length;
        total += ch.length;
        this.scriptFrames = total;
        if (since >= emitSamples && filled >= window) {
          since = 0;
          const out = new Float32Array(window);
          let idx = (pos - window + ring.length) % ring.length;
          for (let i = 0; i < window; i++) {
            out[i] = ring[idx];
            idx = (idx + 1) % ring.length;
          }
          onWindow(out, ctx.currentTime, total);
        }
      };
      node = sp;
      this.stage = 'script';
      source = 'getUserMedia + ScriptProcessor (plano B)';
    }
    src.connect(node);
    node.connect(mute);

    this.node = node;
    this.source = src;
    this.mute = mute;
    this.blocks = 0;
    this.chans = -1;
    this.stageAt = performance.now();
    this.stageClock = ctx.currentTime;
    this.stageWindows = this.windows;

    const settings = stream.getAudioTracks()[0]?.getSettings() as MediaTrackSettings & { latency?: number };
    const info: TunerInfo = {
      platform: 'web',
      sampleRate: sr,
      windowSize: window,
      emitSamples,
      bufferFrames,
      hwInputLatencyMs: typeof settings?.latency === 'number' ? settings.latency * 1000 : null,
      source,
    };
    this.notifyListeners('audio', { state: ctx.state, detail: this.describe(), info });
    return info;
  }

  /** Uma linha com o que está acontecendo no áudio, para aparecer na tela quando nada chega. */
  private describe(): string {
    const ctx = this.ctx;
    if (!ctx) return 'sem áudio';
    const track = this.stream?.getAudioTracks()[0];
    const mic = track ? `${track.readyState}${track.muted ? ', mudo' : ''}${track.enabled ? '' : ', desligado'}` : 'sem trilha';
    const tech = this.stage === 'worklet' ? 'worklet' : 'script';
    const ch = this.chans < 0 ? '?' : String(this.chans);
    return `${ctx.state} · ${ctx.sampleRate} Hz · relógio ${ctx.currentTime.toFixed(1)} s · ${tech} ${this.blocks} blocos, ${ch} canal · ${this.windows} janelas · mic ${mic} · tentativa ${this.attempt + 1}`;
  }

  /** A cada meio segundo: relata o estado e, se nada chegou, tenta outro caminho (até 3 vezes). */
  private async check(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || this.healing) return;
    this.notifyListeners('audio', { state: ctx.state, detail: this.describe() });
    if (this.windows > this.stageWindows) return;
    if (performance.now() - this.stageAt < 2500 || this.attempt >= 3) return;

    this.healing = true;
    try {
      this.attempt++;
      const clockStuck = ctx.currentTime - this.stageClock < 0.5;
      const why = clockStuck ? 'relógio parado' : `${this.stage} sem janelas`;
      console.warn('[sonata-diag]', `sem áudio (${why}); tentativa ${this.attempt + 1}`, this.describe());
      if (clockStuck || this.stage === 'script') {
        // Contexto novo depois do microfone ligado (o Safari deixa tocar enquanto captura).
        const fresh = renewWebAudio();
        if (fresh) {
          await this.resumeQuickly(fresh);
          await this.build(fresh, this.stage);
        }
      } else {
        await this.build(ctx, 'script');
      }
    } finally {
      this.healing = false;
    }
  }

  /** Carrega o worklet; desiste em 3 s (alguns navegadores e ambientes sem áudio travam aqui). */
  private async loadWorklet(ctx: AudioContext): Promise<boolean> {
    if (!ctx.audioWorklet) return false;
    if (this.workletReady.has(ctx)) return true;
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
    try {
      await Promise.race([
        ctx.audioWorklet.addModule(url),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
      ]);
      this.workletReady.add(ctx);
      return true;
    } catch {
      return false;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** Tenta retomar o contexto sem travar: fora de um toque o Safari pode nunca responder. */
  private async resumeQuickly(ctx: AudioContext): Promise<void> {
    if (ctx.state === 'running') return;
    await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 1000))]);
  }

  // ---------------------------------------------------------------- gravação

  async startRecording(options: RecordingOptions): Promise<RecordingStart> {
    const ctx = this.ctx;
    if (!ctx || !this.node || !this.cfg) throw new Error('Ligue o afinador antes de gravar.');
    if (this.rec) throw new Error('Já está gravando.');
    this.finished = null;
    const viaWorklet = typeof AudioWorkletNode !== 'undefined' && this.node instanceof AudioWorkletNode;
    const rec: WebRec = { id: options.id, sampleRate: ctx.sampleRate, startFrame: 0, chunks: [], frames: 0, viaWorklet };
    this.rec = rec;
    if (viaWorklet) {
      const node = this.node as AudioWorkletNode;
      rec.startFrame = await new Promise<number>((resolve) => {
        const t = setTimeout(() => resolve(Math.round(ctx.currentTime * ctx.sampleRate)), 1000);
        rec.onStart = (frame) => {
          clearTimeout(t);
          resolve(frame);
        };
        node.port.postMessage({ type: 'rec', on: true });
      });
    } else {
      rec.startFrame = this.scriptFrames;
    }
    return { id: rec.id, startT: (rec.startFrame / rec.sampleRate) * 1000, sampleRate: rec.sampleRate };
  }

  async stopRecording(): Promise<RecordingResult> {
    const rec = this.rec;
    if (rec) {
      if (rec.viaWorklet && this.node instanceof AudioWorkletNode) {
        const node = this.node;
        // Espera o worklet mandar o resto das amostras.
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 1000);
          rec.onStop = () => {
            clearTimeout(t);
            resolve();
          };
          node.port.postMessage({ type: 'rec', on: false });
        });
      }
      return this.finish(rec, 'stopped');
    }
    const done = this.finished;
    this.finished = null;
    if (done) return done;
    throw new Error('Não há gravação em andamento.');
  }

  async cancelRecording(): Promise<void> {
    if (this.rec?.viaWorklet && this.node instanceof AudioWorkletNode) this.node.port.postMessage({ type: 'rec', on: false });
    this.rec = null;
    this.finished = null;
  }

  private finish(rec: WebRec, reason: string): RecordingResult {
    if (this.rec === rec) this.rec = null;
    const blob = encodeWav(rec.chunks, rec.sampleRate);
    return {
      id: rec.id,
      durationMs: (rec.frames / rec.sampleRate) * 1000,
      sampleRate: rec.sampleRate,
      bytes: blob.size,
      blob,
      droppedFrames: 0,
      reason,
    };
  }

  /** O áudio parou sem stopRecording: guarda o que já foi gravado e avisa. */
  private endRecording(reason: string): void {
    const rec = this.rec;
    if (!rec) return;
    if (rec.viaWorklet && this.node instanceof AudioWorkletNode) this.node.port.postMessage({ type: 'rec', on: false });
    this.finished = this.finish(rec, reason);
    this.notifyListeners('recording', { recording: false, id: rec.id, reason });
  }

  async stopTuner(): Promise<void> {
    await this.teardown(true);
  }

  private disconnectGraph(): void {
    if (this.node instanceof AudioWorkletNode) this.node.port.onmessage = null;
    if (this.node instanceof ScriptProcessorNode) this.node.onaudioprocess = null;
    this.node?.disconnect();
    this.source?.disconnect();
    this.mute?.disconnect();
    this.node = null;
    this.source = null;
    this.mute = null;
  }

  private async teardown(notify: boolean): Promise<void> {
    const wasRunning = this.ctx !== null;
    this.endRecording('tuner-stopped');
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
    this.disconnectGraph();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    // O contexto é compartilhado e fica aberto (só suspenso) para o próximo Iniciar.
    const ctx = this.ctx;
    if (ctx) ctx.onstatechange = null;
    this.ctx = null;
    // Só suspende ao parar de vez; num reinício o contexto segue rodando.
    if (notify && ctx && ctx.state === 'running') await ctx.suspend().catch(() => undefined);
    if (wasRunning && notify) this.notifyListeners('state', { running: false, reason: 'stopped' });
  }
}
