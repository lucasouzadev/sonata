import { WebPlugin } from '@capacitor/core';

import type { MicPermissionStatus, PitchEvent, SonataAudioPlugin, TunerInfo, TunerOptions } from './definitions';
import { McLeodPitchDetector, defaultMinHz, DEFAULT_MAX_HZ, noteFromHz } from './mpm';
import { primeWebAudio } from './web-audio';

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
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    const ring = this.ring;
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
      this.port.postMessage({ samples: out, endTime: currentTime + ch.length / sampleRate, frames: currentFrame + ch.length }, [out.buffer]);
    }
    return true;
  }
}
registerProcessor('sonata-capture', SonataCapture);
`;

export class SonataAudioWeb extends WebPlugin implements SonataAudioPlugin {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private mute: GainNode | null = null;
  private readonly workletReady = new WeakSet<AudioContext>();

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
    const ctx = primeWebAudio();
    await this.teardown(false);
    if (!ctx) throw this.unavailable('Este navegador não tem Web Audio.');
    if (!navigator.mediaDevices?.getUserMedia) {
      throw this.unavailable('Este navegador não dá acesso ao microfone (precisa de https ou localhost).');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    // No iPhone o contexto pode ficar 'suspended' ou 'interrupted' quando o microfone liga.
    ctx.onstatechange = () => {
      this.notifyListeners('audio', { state: ctx.state });
      if (this.ctx === ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => undefined);
    };
    await this.resumeQuickly(ctx);
    this.notifyListeners('audio', { state: ctx.state });

    const sr = ctx.sampleRate;
    const window = options.windowSize === 4096 ? 4096 : 2048;
    const emitSamples = Math.max(128, Math.round(((options.emitIntervalMs ?? 33) * sr) / 1000));
    const a4 = options.a4Hz ?? 440;
    const minConfidence = options.minConfidence ?? 0.7;
    const detector = new McLeodPitchDetector({
      sampleRate: sr,
      windowSize: window,
      minHz: options.minHz ?? defaultMinHz(sr, window),
      maxHz: options.maxHz ?? DEFAULT_MAX_HZ,
    });

    const onWindow = (samples: Float32Array, endTime: number, frames: number): void => {
      const p0 = performance.now();
      const res = detector.detect(samples);
      const p1 = performance.now();
      const hz = res.hz !== null && res.confidence >= minConfidence ? res.hz : null;
      const n = hz !== null ? noteFromHz(hz, a4) : null;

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
    if (await this.loadWorklet(ctx)) {
      const wn = new AudioWorkletNode(ctx, 'sonata-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { window, emitSamples },
      });
      wn.port.onmessage = (e: MessageEvent<{ samples: Float32Array; endTime: number; frames: number }>) =>
        onWindow(e.data.samples, e.data.endTime, e.data.frames);
      node = wn;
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
        const ch = e.inputBuffer.getChannelData(0);
        for (let i = 0; i < ch.length; i++) {
          ring[pos] = ch[i];
          pos = (pos + 1) % ring.length;
        }
        filled = Math.min(ring.length, filled + ch.length);
        since += ch.length;
        total += ch.length;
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
      source = 'getUserMedia + ScriptProcessor (plano B)';
    }
    src.connect(node);
    node.connect(mute);

    this.ctx = ctx;
    this.stream = stream;
    this.node = node;
    this.source = src;
    this.mute = mute;
    this.notifyListeners('state', { running: true });

    const settings = stream.getAudioTracks()[0]?.getSettings() as MediaTrackSettings & { latency?: number };
    return {
      platform: 'web',
      sampleRate: sr,
      windowSize: window,
      emitSamples,
      bufferFrames,
      hwInputLatencyMs: typeof settings?.latency === 'number' ? settings.latency * 1000 : null,
      source,
    };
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

  async stopTuner(): Promise<void> {
    await this.teardown(true);
  }

  private async teardown(notify: boolean): Promise<void> {
    const wasRunning = this.ctx !== null;
    if (this.node instanceof AudioWorkletNode) this.node.port.onmessage = null;
    if (this.node instanceof ScriptProcessorNode) this.node.onaudioprocess = null;
    this.node?.disconnect();
    this.source?.disconnect();
    this.mute?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    // O contexto é compartilhado e fica aberto (só suspenso) para o próximo Iniciar.
    const ctx = this.ctx;
    if (ctx) ctx.onstatechange = null;
    this.node = null;
    this.source = null;
    this.mute = null;
    this.stream = null;
    this.ctx = null;
    // Só suspende ao parar de vez; num reinício o contexto segue rodando.
    if (notify && ctx && ctx.state === 'running') await ctx.suspend().catch(() => undefined);
    if (wasRunning && notify) this.notifyListeners('state', { running: false, reason: 'stopped' });
  }
}
