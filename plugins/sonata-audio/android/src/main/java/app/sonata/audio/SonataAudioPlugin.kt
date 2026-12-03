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
import org.json.JSONObject

@CapacitorPlugin(
    name = "SonataAudio",
    permissions = [Permission(alias = SonataAudioPlugin.MIC, strings = [Manifest.permission.RECORD_AUDIO])],
)
class SonataAudioPlugin : Plugin() {
    companion object {
        const val MIC = "microphone"
    }

    private var engine: TunerEngine? = null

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
        stopEngine()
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
        stopEngine()
        if (wasRunning) notifyListeners("state", JSObject().put("running", false).put("reason", "stopped"))
        call.resolve()
    }

    private fun stopEngine() {
        engine?.stop()
        engine = null
    }

    // App foi para segundo plano: solta o microfone (decisão da v1).
    override fun handleOnPause() {
        super.handleOnPause()
        if (engine != null) {
            stopEngine()
            notifyListeners("state", JSObject().put("running", false).put("reason", "background"))
        }
    }

    override fun handleOnDestroy() {
        stopEngine()
        super.handleOnDestroy()
    }
}
