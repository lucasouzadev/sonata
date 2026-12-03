package app.sonata.audio

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTimestamp
import android.media.MediaRecorder
import android.os.Process
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Captura do microfone com AudioRecord e detecção na própria thread de áudio.
 *
 * Primeira versão com AudioRecord, como está no documento de arquitetura; se a
 * latência medida não bastar, a troca é por Oboe (AAudio) em C++.
 */
class TunerEngine(
    private val context: Context,
    private val opts: Options,
    private val onFrame: (Frame) -> Unit,
    private val onError: (String) -> Unit,
) {
    data class Options(
        val a4Hz: Double,
        val minHz: Double?,
        val maxHz: Double,
        val windowSize: Int,
        val emitIntervalMs: Double,
        val minConfidence: Double,
    )

    data class Info(
        val sampleRate: Int,
        val windowSize: Int,
        val emitSamples: Int,
        val bufferFrames: Int,
        val source: String,
    )

    data class Frame(
        val tMs: Double,
        val hz: Double?,
        val note: NoteMath.Note?,
        val confidence: Double,
        val rms: Double,
        val emitEpochMs: Double,
        val audioAgeMs: Double?,
        val procMs: Double,
    )

    @Volatile private var running = false
    private var thread: Thread? = null
    private var record: AudioRecord? = null

    @SuppressLint("MissingPermission") // a permissão é conferida no plugin antes de chegar aqui
    fun start(): Info {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val sampleRate = am.getProperty(AudioManager.PROPERTY_OUTPUT_SAMPLE_RATE)?.toIntOrNull() ?: 48000

        // Fonte sem processamento (sem AGC/supressão de ruído) quando o aparelho tem.
        val unprocessed = am.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED) == "true"
        val source = if (unprocessed) MediaRecorder.AudioSource.UNPROCESSED else MediaRecorder.AudioSource.VOICE_RECOGNITION
        val sourceName = if (unprocessed) "UNPROCESSED" else "VOICE_RECOGNITION"

        val minBytes = AudioRecord.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_FLOAT)
        if (minBytes <= 0) throw IllegalStateException("AudioRecord não aceita float a $sampleRate Hz (código $minBytes)")
        val readFrames = 256
        val bufferBytes = max(minBytes, readFrames * 4 * 4)

        val rec = AudioRecord.Builder()
            .setAudioSource(source)
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                    .build(),
            )
            .setBufferSizeInBytes(bufferBytes)
            .build()
        if (rec.state != AudioRecord.STATE_INITIALIZED) {
            rec.release()
            throw IllegalStateException("AudioRecord não inicializou")
        }
        record = rec

        val window = opts.windowSize
        val emitSamples = max(64, (opts.emitIntervalMs * sampleRate / 1000.0).roundToInt())
        val detector = PitchDetector(
            sampleRate.toDouble(),
            window,
            minHz = opts.minHz ?: PitchDetector.defaultMinHz(sampleRate.toDouble(), window),
            maxHz = opts.maxHz,
        )

        rec.startRecording()
        running = true
        val t = Thread({ loop(rec, detector, sampleRate, readFrames, emitSamples) }, "SonataAudioCapture")
        thread = t
        t.start()

        return Info(sampleRate, window, emitSamples, rec.bufferSizeInFrames, sourceName)
    }

    private fun loop(rec: AudioRecord, detector: PitchDetector, sr: Int, readFrames: Int, emitSamples: Int) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        val window = detector.windowSize
        // Anel com o dobro da janela: a janela fica sempre contígua em `linear`.
        val ring = FloatArray(window * 2)
        val linear = FloatArray(window)
        var writePos = 0
        var filled = 0
        val chunk = FloatArray(readFrames)
        var framesRead = 0L
        var sinceEmit = 0
        val ts = AudioTimestamp()
        val nano0 = System.nanoTime()
        val epoch0 = System.currentTimeMillis().toDouble()

        try {
            while (running) {
                val n = rec.read(chunk, 0, readFrames, AudioRecord.READ_BLOCKING)
                if (n < 0) {
                    onError("AudioRecord.read devolveu $n")
                    break
                }
                for (i in 0 until n) {
                    ring[writePos] = chunk[i]
                    writePos = (writePos + 1) % ring.size
                }
                filled = minOf(ring.size, filled + n)
                framesRead += n
                sinceEmit += n
                if (sinceEmit < emitSamples || filled < window) continue
                sinceEmit = 0

                // Copia a janela (mais antiga -> mais nova)
                var idx = (writePos - window + ring.size) % ring.size
                for (i in 0 until window) {
                    linear[i] = ring[idx]
                    idx++
                    if (idx == ring.size) idx = 0
                }

                val p0 = System.nanoTime()
                val res = detector.detect(linear)
                val procMs = (System.nanoTime() - p0) / 1e6

                val hz = if (res.hz != null && res.confidence >= opts.minConfidence) res.hz else null
                val note = hz?.let { NoteMath.fromHz(it, opts.a4Hz) }

                // Idade da amostra mais nova: o AudioTimestamp diz quando um quadro foi capturado.
                var ageMs: Double? = null
                if (rec.getTimestamp(ts, AudioTimestamp.TIMEBASE_MONOTONIC) == AudioRecord.SUCCESS) {
                    val lastFrame = framesRead - 1
                    val captureNs = ts.nanoTime + (lastFrame - ts.framePosition) * 1_000_000_000L / sr
                    ageMs = (System.nanoTime() - captureNs) / 1e6
                }
                val now = System.nanoTime()
                onFrame(
                    Frame(
                        tMs = framesRead * 1000.0 / sr,
                        hz = hz,
                        note = note,
                        confidence = res.confidence,
                        rms = res.rms,
                        emitEpochMs = epoch0 + (now - nano0) / 1e6,
                        audioAgeMs = ageMs,
                        procMs = procMs,
                    ),
                )
            }
        } catch (e: Exception) {
            onError(e.message ?: e.toString())
        }
    }

    fun stop() {
        running = false
        try {
            thread?.join(500)
        } catch (_: InterruptedException) {
        }
        thread = null
        record?.let {
            try {
                it.stop()
            } catch (_: IllegalStateException) {
            }
            it.release()
        }
        record = null
    }
}
