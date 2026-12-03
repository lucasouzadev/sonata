package app.sonata.audio

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.sin

class WavFileWriterTest {
    @Test
    fun escreveCabecalhoEAmostras() {
        val f = File.createTempFile("sonata", ".wav")
        val w = WavFileWriter(f, 48000)
        val chunk = FloatArray(256) { i -> (0.5 * sin(2 * PI * 440 * i / 48000.0)).toFloat() }
        repeat(10) { w.write(chunk) }
        w.write(floatArrayOf(2f, -2f, Float.NaN))
        w.finish()

        val bytes = f.readBytes()
        assertEquals(44 + (2560 + 3) * 2, bytes.size)
        val b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        assertEquals("RIFF", String(bytes, 0, 4, Charsets.US_ASCII))
        assertEquals(bytes.size - 8, b.getInt(4))
        assertEquals(48000, b.getInt(24))
        assertEquals((2560 + 3) * 2, b.getInt(40))
        // Valores fora de -1..1 são cortados; NaN vira silêncio.
        assertEquals(32767.toShort(), b.getShort(44 + 2560 * 2))
        assertEquals((-32768).toShort(), b.getShort(44 + 2561 * 2))
        assertEquals(0.toShort(), b.getShort(44 + 2562 * 2))
        f.delete()
    }
}
