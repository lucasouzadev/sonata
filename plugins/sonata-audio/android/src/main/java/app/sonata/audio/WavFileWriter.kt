package app.sonata.audio

import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Escreve um WAV PCM 16 bits mono aos poucos. O cabeçalho é corrigido no fim (finish).
 * Usado na thread do gravador, nunca na thread de captura.
 */
class WavFileWriter(val file: File, val sampleRate: Int) {
    private val out: BufferedOutputStream
    private var scratch = ByteBuffer.allocate(0).order(ByteOrder.LITTLE_ENDIAN)
    var frames = 0L
        private set

    init {
        file.parentFile?.mkdirs()
        out = BufferedOutputStream(FileOutputStream(file), 64 * 1024)
        out.write(header(sampleRate, 0))
    }

    val bytes: Long get() = 44 + frames * 2

    fun write(samples: FloatArray, count: Int = samples.size) {
        if (count <= 0) return
        if (scratch.capacity() < count * 2) scratch = ByteBuffer.allocate(count * 2).order(ByteOrder.LITTLE_ENDIAN)
        scratch.clear()
        for (i in 0 until count) {
            var s = samples[i]
            if (s.isNaN()) s = 0f
            s = s.coerceIn(-1f, 1f)
            scratch.putShort((if (s < 0) s * 32768f else s * 32767f).toInt().toShort())
        }
        out.write(scratch.array(), 0, count * 2)
        frames += count
    }

    fun finish() {
        out.flush()
        out.close()
        RandomAccessFile(file, "rw").use { raf ->
            raf.seek(0)
            raf.write(header(sampleRate, (frames * 2).coerceAtMost(0xFFFFFFFFL - 36)))
        }
    }

    companion object {
        fun header(sampleRate: Int, dataBytes: Long): ByteArray {
            val b = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
            b.put("RIFF".toByteArray(Charsets.US_ASCII))
            b.putInt((36 + dataBytes).toInt())
            b.put("WAVE".toByteArray(Charsets.US_ASCII))
            b.put("fmt ".toByteArray(Charsets.US_ASCII))
            b.putInt(16)
            b.putShort(1) // PCM
            b.putShort(1) // mono
            b.putInt(sampleRate)
            b.putInt(sampleRate * 2)
            b.putShort(2)
            b.putShort(16)
            b.put("data".toByteArray(Charsets.US_ASCII))
            b.putInt(dataBytes.toInt())
            return b.array()
        }
    }
}
