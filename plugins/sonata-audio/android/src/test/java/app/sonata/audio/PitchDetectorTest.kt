package app.sonata.audio

import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.sin

/** Mesmos casos de test/detector.test.ts, para conferir que Kotlin e TypeScript batem. */
class PitchDetectorTest {
    private val sr = 48000.0

    private fun rng(seed: Long): () -> Double {
        var s = seed and 0xffffffffL
        return {
            s = (s * 1664525L + 1013904223L) and 0xffffffffL
            s / 4294967296.0 - 0.5
        }
    }

    private fun tone(hz: Double, n: Int, amps: DoubleArray, noise: Double = 0.0, seed: Long = 1): FloatArray {
        val r = rng(seed)
        return FloatArray(n) { i ->
            var v = 0.0
            for (k in amps.indices) v += amps[k] * sin(2 * PI * hz * (k + 1) * i / sr + k)
            (v + noise * r()).toFloat()
        }
    }

    private val guitar = doubleArrayOf(1.0, 0.6, 0.4, 0.3, 0.2, 0.15, 0.1)
    private val weakFund = doubleArrayOf(0.2, 1.0, 0.7, 0.5, 0.3)

    private fun check(name: String, hz: Double, window: Int, amps: DoubleArray, noise: Double = 0.0, minHz: Double? = null) {
        val det = if (minHz != null) PitchDetector(sr, window, minHz = minHz) else PitchDetector(sr, window)
        val res = det.detect(tone(hz, window, amps, noise))
        val err = if (res.hz != null) 1200 * ln(res.hz!! / hz) / ln(2.0) else Double.NaN
        println("%-32s %9.3f Hz  erro %6.2f cents  clareza %.3f".format(name, res.hz ?: Double.NaN, err, res.confidence))
        assertTrue("$name: erro $err cents", res.hz != null && abs(err) < 2 && res.confidence > 0.7)
    }

    @Test fun la440() = check("Lá 440 senoide", 440.0, 2048, doubleArrayOf(0.5))
    @Test fun mi82() = check("Mi 82,41 guitarra", 82.407, 2048, guitar)
    @Test fun la110() = check("Lá 110 guitarra", 110.0, 2048, guitar)
    @Test fun mi329() = check("Mi 329,63 guitarra", 329.628, 2048, guitar)
    @Test fun baixo41() = check("Mi 41,2 baixo (4096)", 41.203, 4096, weakFund, minHz = 30.0)
    @Test fun sol196() = check("Sol 196 fundamental fraca", 196.0, 2048, weakFund)
    // A amostra de ruído usa outra sequência de bits em Float; o erro tolerado é o mesmo.
    @Test fun la440mais12() = check("Lá 440 +12c com ruído", 440.0 * 2.0.pow(12.0 / 1200), 2048, guitar, noise = 0.3)
    @Test fun do1046() = check("Dó 1046,5", 1046.5, 2048, doubleArrayOf(0.5, 0.2))
    @Test fun la1760() = check("Lá 1760", 1760.0, 2048, doubleArrayOf(0.5))

    @Test fun silencio() {
        assertNull(PitchDetector(sr, 2048).detect(FloatArray(2048)).hz)
    }

    @Test fun ruido() {
        val r = rng(7)
        val res = PitchDetector(sr, 2048).detect(FloatArray(2048) { (0.3 * r()).toFloat() })
        assertTrue("clareza ${res.confidence}", res.hz == null || res.confidence < 0.7)
    }

    @Test fun nota() {
        val n = NoteMath.fromHz(440.0 * 2.0.pow(12.0 / 1200), 440.0)
        assertTrue(n.name == "A" && n.octave == 4 && abs(n.cents - 12) < 1e-6)
        val low = NoteMath.fromHz(41.203, 440.0)
        assertTrue("${low.name}${low.octave}", low.name == "E" && low.octave == 1)
    }

    @Test fun tempo() {
        val det = PitchDetector(sr, 2048)
        val sig = tone(220.0, 2048, guitar)
        repeat(200) { det.detect(sig) }
        val n = 2000
        val t0 = System.nanoTime()
        repeat(n) { det.detect(sig) }
        println("tempo médio por janela de 2048 (JVM): %.3f ms".format((System.nanoTime() - t0) / 1e6 / n))
    }
}
