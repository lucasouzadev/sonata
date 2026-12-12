import type { PermissionState, PluginListenerHandle } from '@capacitor/core';

/**
 * Interface única do plugin SonataAudio, igual em iOS, Android e web.
 * Só resultados pequenos atravessam a ponte; áudio bruto nunca.
 */
export interface SonataAudioPlugin {
  /** Native share sheet for a saved original audio file. No upload is performed by Sonata. */
  shareRecording(options: { id: string; extension: string; mime: string }): Promise<void>;
  checkPermissions(): Promise<MicPermissionStatus>;
  requestPermissions(): Promise<MicPermissionStatus>;

  /** Liga o microfone e começa a emitir eventos `pitch`. */
  startTuner(options?: TunerOptions): Promise<TunerInfo>;
  stopTuner(): Promise<void>;

  /**
   * Começa a gravar o microfone num WAV (PCM 16 bits, mono, na taxa do aparelho).
   * O afinador precisa estar ligado e segue emitindo eventos `pitch` durante a gravação.
   * Nativo: o arquivo fica em `recordings/{id}.wav` no diretório de dados do app
   * (o mesmo `Directory.Data` do plugin Filesystem). Web: o WAV volta como Blob.
   */
  startRecording(options: RecordingOptions): Promise<RecordingStart>;
  /** Fecha o arquivo e devolve o resultado. Se o áudio parou sozinho (segundo plano, ligação), devolve o que foi gravado até ali. */
  stopRecording(): Promise<RecordingResult>;
  /** Para e apaga o arquivo. */
  cancelRecording(): Promise<void>;

  addListener(eventName: 'pitch', listenerFunc: (event: PitchEvent) => void): Promise<PluginListenerHandle>;
  /** A gravação terminou sem stopRecording (o áudio parou). Chame stopRecording para pegar o resultado. */
  addListener(eventName: 'recording', listenerFunc: (event: RecordingStateEvent) => void): Promise<PluginListenerHandle>;
  addListener(eventName: 'state', listenerFunc: (event: TunerStateEvent) => void): Promise<PluginListenerHandle>;
  /** Só na web: estado do AudioContext ('running', 'suspended', 'interrupted'...). */
  addListener(eventName: 'audio', listenerFunc: (event: AudioStateEvent) => void): Promise<PluginListenerHandle>;
  removeAllListeners(): Promise<void>;
}

export interface MicPermissionStatus {
  microphone: PermissionState;
}

export interface TunerOptions {
  /** Lá de referência. Padrão 440. */
  a4Hz?: number;
  /** Frequência mínima detectada. Padrão: 2 períodos cabendo na janela (≈47 Hz com 2048 a 48 kHz). */
  minHz?: number;
  /** Frequência máxima detectada. Padrão 2000. */
  maxHz?: number;
  /** Tamanho da janela de análise em amostras. 2048 (~43 ms) ou 4096 (~85 ms, para baixo). Padrão 2048. */
  windowSize?: 2048 | 4096;
  /** Intervalo entre eventos em ms. Padrão 33 (30 por segundo). */
  emitIntervalMs?: number;
  /** Clareza mínima (0 a 1) para considerar que há nota. Padrão 0.7. */
  minConfidence?: number;
  /** Só iOS: buffer de I/O pedido ao sistema, em ms. Padrão 5. */
  ioBufferMs?: number;
}

export interface TunerInfo {
  platform: 'ios' | 'android' | 'web';
  sampleRate: number;
  windowSize: number;
  /** Amostras entre eventos. */
  emitSamples: number;
  /** Tamanho do buffer de captura em amostras (o que o sistema realmente deu, quando dá para saber). */
  bufferFrames: number | null;
  /** Latência de entrada informada pelo sistema, em ms (iOS: AVAudioSession.inputLatency; web: track.getSettings().latency). */
  hwInputLatencyMs: number | null;
  /** Fonte de áudio usada (ex.: "UNPROCESSED", "VOICE_RECOGNITION", "AVAudioSinkNode/measurement", "getUserMedia"). */
  source: string;
}

export interface PitchEvent {
  /** ms desde o início da sessão, pelo relógio do áudio (amostras / taxa). */
  t: number;
  /** null = silêncio ou sem confiança. */
  hz: number | null;
  /** Nota MIDI fracionária, ex.: 69.12. 0 quando hz é null. */
  midi: number;
  /** 'A', 'A#'... Vazio quando hz é null. */
  note: string;
  octave: number;
  /** -50 a +50 em relação à nota mais próxima. */
  cents: number;
  /** Clareza do detector, 0 a 1. */
  confidence: number;
  /** Nível de entrada (RMS linear). */
  rms: number;

  // ---- Instrumentação de latência (só na prova de conceito) ----
  /** Relógio de parede (epoch ms) no momento em que o evento saiu do código nativo. */
  emitEpochMs: number;
  /** Tempo entre a captura da amostra mais nova da janela e a saída do evento, em ms. null se a plataforma não informa. */
  audioAgeMs: number | null;
  /** Tempo gasto só na detecção, em ms. */
  procMs: number;
}

export interface TunerStateEvent {
  running: boolean;
  /** Por que parou: 'stopped', 'background', 'interruption', 'error'. */
  reason?: string;
  message?: string;
}

export interface AudioStateEvent {
  state: string;
  /** Resumo legível do áudio (contexto, relógio, blocos, janelas, microfone). */
  detail?: string;
  /** Presente quando o áudio foi remontado (outro contexto ou outra técnica). */
  info?: TunerInfo;
}

export interface RecordingOptions {
  /** Identificador do arquivo: só letras, números, '-' e '_'. */
  id: string;
}

export interface RecordingStart {
  id: string;
  /** Instante do começo da gravação no mesmo relógio do `t` dos eventos `pitch`, em ms. */
  startT: number;
  sampleRate: number;
}

export interface RecordingResult {
  id: string;
  durationMs: number;
  sampleRate: number;
  /** Tamanho do WAV em bytes. */
  bytes: number;
  /** Caminho relativo ao diretório de dados do app (nativo), ex.: recordings/abc.wav. */
  path?: string;
  /** Endereço file:// do WAV (nativo). Para tocar: Capacitor.convertFileSrc(uri). */
  uri?: string;
  /** O WAV em si (só web). */
  blob?: Blob;
  /** Amostras perdidas (o gravador não acompanhou). Deve ser 0. */
  droppedFrames: number;
  /** Por que terminou: 'stopped' (pedido), 'background', 'interruption', 'error', 'tuner-stopped'. */
  reason: string;
}

export interface RecordingStateEvent {
  recording: boolean;
  id: string;
  reason?: string;
}
