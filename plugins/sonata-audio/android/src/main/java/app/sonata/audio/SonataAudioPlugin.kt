package app.sonata.audio

import android.Manifest
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import android.net.Uri
import org.json.JSONObject
import java.io.File
import android.content.Intent
import android.content.ClipData
import androidx.core.content.FileProvider

@CapacitorPlugin(
    name = "SonataAudio",
    permissions = [Permission(alias = SonataAudioPlugin.MIC, strings = [Manifest.permission.RECORD_AUDIO])],
)
class SonataAudioPlugin : Plugin() {
    companion object {
        const val MIC = "microphone"
    }

    @Volatile private var engine: TunerEngine? = null
    private var recordingId: String? = null
    /** Gravação fechada porque o áudio parou sozinho; stopRecording a devolve. */
    private var finished: JSObject? = null

    // checkPermissions e requestPermissions vêm prontos da classe Plugin,
    // a partir do alias "microphone" declarado acima.

    @PluginMethod
    fun startTuner(call: PluginCall) {
        if (getPermissionState(MIC) != PermissionState.GRANTED) {
            requestPermissionForAlias(MIC, call, "micPermissionCallback")
            return
        }
        start(call)
    }

    @PermissionCallback
    private fun micPermissionCallback(call: PluginCall) {
        if (getPermissionState(MIC) == PermissionState.GRANTED) {
            start(call)
        } else {
            call.reject("Permissão de microfone negada", "PERMISSION_DENIED")
        }
    }

    private fun start(call: PluginCall) {
        stopEngine("restart")
        val window = if (call.getInt("windowSize", 2048) == 4096) 4096 else 2048
        val opts = TunerEngine.Options(
            a4Hz = call.getDouble("a4Hz", 440.0) ?: 440.0,
            minHz = call.getDouble("minHz"),
            maxHz = call.getDouble("maxHz", PitchDetector.DEFAULT_MAX_HZ) ?: PitchDetector.DEFAULT_MAX_HZ,
            windowSize = window,
            emitIntervalMs = call.getDouble("emitIntervalMs", 33.0) ?: 33.0,
            minConfidence = call.getDouble("minConfidence", 0.7) ?: 0.7,
        )
        val e = TunerEngine(context, opts, ::emitFrame) { msg ->
            notifyListeners("state", JSObject().put("running", false).put("reason", "error").put("message", msg))
        }
        try {
            val info = e.start()
            engine = e
            val ret = JSObject()
            ret.put("platform", "android")
            ret.put("sampleRate", info.sampleRate)
            ret.put("windowSize", info.windowSize)
            ret.put("emitSamples", info.emitSamples)
            ret.put("bufferFrames", info.bufferFrames)
            ret.put("hwInputLatencyMs", JSONObject.NULL) // o Android não informa; o audioAgeMs já inclui
            ret.put("source", info.source)
            notifyListeners("state", JSObject().put("running", true))
            call.resolve(ret)
        } catch (ex: Exception) {
            e.stop()
            call.reject("Não consegui abrir o microfone: ${ex.message}", "START_FAILED", ex)
        }
    }

    private fun emitFrame(f: TunerEngine.Frame) {
        val o = JSObject()
        o.put("t", f.tMs)
        if (f.hz != null && f.note != null) {
            o.put("hz", f.hz)
            o.put("midi", f.note.midi)
            o.put("note", f.note.name)
            o.put("octave", f.note.octave)
            o.put("cents", f.note.cents)
        } else {
            o.put("hz", JSONObject.NULL)
            o.put("midi", 0)
            o.put("note", "")
            o.put("octave", 0)
            o.put("cents", 0)
        }
        o.put("confidence", f.confidence)
        o.put("rms", f.rms)
        o.put("emitEpochMs", f.emitEpochMs)
        o.put("audioAgeMs", f.audioAgeMs ?: JSONObject.NULL)
        o.put("procMs", f.procMs)
        notifyListeners("pitch", o)
    }

    @PluginMethod
    fun stopTuner(call: PluginCall) {
        val wasRunning = engine != null
        stopEngine("stopped")
        if (wasRunning) notifyListeners("state", JSObject().put("running", false).put("reason", "stopped"))
        call.resolve()
    }

    @Synchronized
    private fun stopEngine(reason: String = "stopped") {
        val e = engine ?: return
        val id = recordingId
        if (id != null) {
            e.stopRecording()?.let { finished = describe(it, id, reason) }
            recordingId = null
            notifyListeners("recording", JSObject().put("recording", false).put("id", id).put("reason", reason))
        }
        e.stop()
        engine = null
    }

    // ---------------------------------------------------------------- gravação

    /** Mesmo lugar que o Directory.Data do plugin Filesystem (filesDir no Android). */
    private fun recordingsDir() = File(context.filesDir, "recordings")

    @PluginMethod
    fun shareRecording(call: PluginCall) {
        val id = call.getString("id") ?: ""
        val ext = call.getString("extension") ?: ""
        if (!id.matches(Regex("[A-Za-z0-9_-]{1,64}")) || !ext.matches(Regex("[A-Za-z0-9]{1,10}"))) {
            call.reject("Invalid recording", "BAD_ID")
            return
        }
        try {
            val source = File(recordingsDir(), "$id.$ext")
            if (!source.isFile) { call.reject("Audio file not found", "MISSING_AUDIO"); return }
            val directory = File(context.cacheDir, "sonata-exports").apply { mkdirs() }
            val exported = File(directory, source.name)
            source.copyTo(exported, overwrite = true)
            val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", exported)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = call.getString("mime") ?: "audio/wav"
                putExtra(Intent.EXTRA_STREAM, uri)
                clipData = ClipData.newRawUri("Sonata audio", uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            activity.runOnUiThread {
                try { activity.startActivity(Intent.createChooser(intent, null)); call.resolve() }
                catch (error: Exception) { call.reject("Share sheet unavailable", "SHARE_FAILED", error) }
            }
        } catch (error: Exception) { call.reject("Could not export audio", "SHARE_FAILED", error) }
    }

    private fun describe(r: TunerEngine.Recording, id: String, reason: String): JSObject {
        val o = JSObject()
        o.put("id", id)
        o.put("durationMs", r.frames * 1000.0 / maxOf(1, r.sampleRate))
        o.put("sampleRate", r.sampleRate)
        o.put("bytes", r.bytes)
        o.put("path", "recordings/${r.file.name}")
        o.put("uri", Uri.fromFile(r.file).toString())
        o.put("droppedFrames", r.droppedFrames)
        o.put("reason", reason)
        return o
    }

    @PluginMethod
    fun startRecording(call: PluginCall) {
        val id = call.getString("id")
        if (id == null || id.isEmpty() || id.length > 64 || !id.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it == '-' || it == '_' }) {
            call.reject("id inválido: use letras, números, - e _", "BAD_ID")
            return
        }
        synchronized(this) {
            val e = engine
            if (e == null) {
                call.reject("Ligue o afinador antes de gravar", "NOT_RUNNING")
                return
            }
            try {
                val first = e.startRecording(File(recordingsDir(), "$id.wav"))
                recordingId = id
                finished = null
                call.resolve(
                    JSObject().put("id", id).put("startT", first * 1000.0 / e.sampleRate).put("sampleRate", e.sampleRate),
                )
            } catch (ex: Exception) {
                call.reject("Não consegui começar a gravar: ${ex.message}", "RECORD_FAILED", ex)
            }
        }
    }

    @PluginMethod
    fun stopRecording(call: PluginCall) {
        synchronized(this) {
            val id = recordingId
            val rec = if (id != null) engine?.stopRecording() else null
            if (id != null && rec != null) {
                recordingId = null
                call.resolve(describe(rec, id, "stopped"))
                return
            }
            val done = finished
            finished = null
            if (done != null) call.resolve(done) else call.reject("Não há gravação em andamento", "NOT_RECORDING")
        }
    }

    @PluginMethod
    fun cancelRecording(call: PluginCall) {
        synchronized(this) {
            val file = (if (recordingId != null) engine?.stopRecording()?.file else null)
                ?: finished?.getString("path")?.let { File(context.filesDir, it) }
            recordingId = null
            finished = null
            file?.delete()
            call.resolve()
        }
    }

    // App foi para segundo plano: solta o microfone (decisão da v1).
    override fun handleOnPause() {
        super.handleOnPause()
        if (engine != null) {
            stopEngine("background")
            notifyListeners("state", JSObject().put("running", false).put("reason", "background"))
        }
    }

    override fun handleOnDestroy() {
        stopEngine()
        super.handleOnDestroy()
    }
}
