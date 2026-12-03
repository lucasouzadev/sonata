package app.sonata.audio

import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Detector McLeod (MPM). Porte direto de src/mpm.ts: mesmos passos e constantes,
 * para dar o mesmo resultado em Android, iOS e web. Sem dependência de Android,
 * então roda nos testes de JVM.
 */
class PitchDetector(
    val sampleRate: Double,
    val windowSize: Int,
    minHz: Double = defaultMinHz(sampleRate, windowSize),
    maxHz: Double = DEFAULT_MAX_HZ,
    private val cutoff: Double = DEFAULT_CUTOFF,
    private val silenceRms: Double = DEFAULT_SILENCE_RMS,
) {
    data class Result(val hz: Double?, val confidence: Double, val rms: Double)

    val minLag: Int = max(2, floor(sampleRate / maxHz).toInt())
    val maxLag: Int = min(windowSize - 2, ceil(sampleRate / minHz).toInt())

    private val fftSize: Int
    private val re: DoubleArray
    private val im: DoubleArray
    private val x = DoubleArray(windowSize)
    private val nsdf = DoubleArray(maxLag + 2)
    private val cosT: DoubleArray
    private val sinT: DoubleArray
    private val rev: IntArray
    private val keyTau = IntArray(maxLag + 2)
    private val keyVal = DoubleArray(maxLag + 2)

    init {
        var n = 1
        while (n < 2 * windowSize) n = n shl 1
        fftSize = n
        re = DoubleArray(n)
        im = DoubleArray(n)
        cosT = DoubleArray(n / 2) { cos(2 * PI * it / n) }
        sinT = DoubleArray(n / 2) { -sin(2 * PI * it / n) }
        val bits = (ln(n.toDouble()) / ln(2.0)).roundToInt()
        rev = IntArray(n) { i ->
            var r = 0
            for (b in 0 until bits) r = r or (((i shr b) and 1) shl (bits - 1 - b))
            r
        }
    }

    /**
     * Analisa `windowSize` amostras de `samples`, começando em `offset`
     * (da mais antiga para a mais nova).
     */
    fun detect(samples: FloatArray, offset: Int = 0): Result {
        val w = windowSize
        var mean = 0.0
        for (i in 0 until w) mean += samples[offset + i]
        mean /= w
        var energy = 0.0
        for (i in 0 until w) {
            val v = samples[offset + i] - mean
            x[i] = v
            energy += v * v
        }
        val rms = sqrt(energy / w)
        if (rms < silenceRms) return Result(null, 0.0, rms)

        re.fill(0.0)
        im.fill(0.0)
        for (i in 0 until w) re[i] = x[i]
        fft(re, im)
        for (i in 0 until fftSize) {
            re[i] = re[i] * re[i] + im[i] * im[i]
            im[i] = 0.0
        }
        fft(re, im)
        val scale = 1.0 / fftSize

        val last = maxLag + 1
        var m = 2 * energy
        nsdf[0] = 1.0
        for (tau in 1..last) {
            val a = x[tau - 1]
            val b = x[w - tau]
            m -= a * a + b * b
            nsdf[tau] = if (m > 0) 2 * re[tau] * scale / m else 0.0
        }

        var tau = 1
        while (tau < last && nsdf[tau] > 0) tau++
        var keyCount = 0
        var highest = 0.0
        var curTau = -1
        var curVal = 0.0
        while (tau < last) {
            val v = nsdf[tau]
            if (v > 0) {
                if (v > curVal && tau >= minLag) {
                    curVal = v
                    curTau = tau
                }
            } else if (curTau > 0) {
                keyTau[keyCount] = curTau
                keyVal[keyCount] = curVal
                keyCount++
                if (curVal > highest) highest = curVal
                curTau = -1
                curVal = 0.0
            }
            tau++
        }
        if (curTau > 0) {
            keyTau[keyCount] = curTau
            keyVal[keyCount] = curVal
            keyCount++
            if (curVal > highest) highest = curVal
        }
        if (keyCount == 0) return Result(null, 0.0, rms)

        val threshold = cutoff * highest
        var bestTau = -1
        for (i in 0 until keyCount) {
            if (keyVal[i] >= threshold) {
                bestTau = keyTau[i]
                break
            }
        }

        val a = nsdf[bestTau - 1]
        val b = nsdf[bestTau]
        val c = nsdf[bestTau + 1]
        val denom = a - 2 * b + c
        var shift = if (denom != 0.0) 0.5 * (a - c) / denom else 0.0
        if (shift > 1 || shift < -1) shift = 0.0
        val period = bestTau + shift
        val peak = b - 0.25 * (a - c) * shift
        return Result(sampleRate / period, min(1.0, peak), rms)
    }

    private fun fft(re: DoubleArray, im: DoubleArray) {
        val n = fftSize
        for (i in 0 until n) {
            val j = rev[i]
            if (j > i) {
                var t = re[i]; re[i] = re[j]; re[j] = t
                t = im[i]; im[i] = im[j]; im[j] = t
            }
        }
        var size = 2
        while (size <= n) {
            val half = size shr 1
            val step = n / size
            var start = 0
            while (start < n) {
                for (k in 0 until half) {
                    val wr = cosT[k * step]
                    val wi = sinT[k * step]
                    val p = start + k
                    val q = p + half
                    val tr = re[q] * wr - im[q] * wi
                    val ti = re[q] * wi + im[q] * wr
                    re[q] = re[p] - tr
                    im[q] = im[p] - ti
                    re[p] += tr
                    im[p] += ti
                }
                start += size
            }
            size = size shl 1
        }
    }

    companion object {
        const val DEFAULT_MAX_HZ = 2000.0
        const val DEFAULT_CUTOFF = 0.9
        const val DEFAULT_SILENCE_RMS = 0.002

        fun defaultMinHz(sampleRate: Double, windowSize: Int) = 2 * sampleRate / windowSize
    }
}

/** Nota mais próxima e desvio em cents. Igual a noteFromHz em mpm.ts. */
object NoteMath {
    val NAMES = arrayOf("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")

    data class Note(val midi: Double, val name: String, val octave: Int, val cents: Double)

    fun fromHz(hz: Double, a4Hz: Double): Note {
        val midi = 69 + 12 * (ln(hz / a4Hz) / ln(2.0))
        val nearest = Math.round(midi).toInt()
        val idx = ((nearest % 12) + 12) % 12
        return Note(midi, NAMES[idx], Math.floorDiv(nearest, 12) - 1, (midi - nearest) * 100)
    }
}
