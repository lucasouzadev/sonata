import Foundation

/// Detector McLeod (MPM). Porte direto de src/mpm.ts: mesmos passos e constantes,
/// para dar o mesmo resultado em iOS, Android e web.
/// Não usa Accelerate de propósito, para ficar idêntico às outras versões;
/// trocar a FFT por vDSP é uma otimização para depois, se o tempo de análise pedir.
final class PitchDetector {
    struct Result {
        let hz: Double?
        let confidence: Double
        let rms: Double
    }

    static let defaultMaxHz = 2000.0
    static let defaultCutoff = 0.9
    static let defaultSilenceRms = 0.002

    static func defaultMinHz(sampleRate: Double, windowSize: Int) -> Double {
        return 2 * sampleRate / Double(windowSize)
    }

    let sampleRate: Double
    let windowSize: Int
    let minLag: Int
    let maxLag: Int
    private let cutoff: Double
    private let silenceRms: Double
    private let fftSize: Int
    private var re: [Double]
    private var im: [Double]
    private var x: [Double]
    private var nsdf: [Double]
    private let cosT: [Double]
    private let sinT: [Double]
    private let rev: [Int]
    private var keyTau: [Int]
    private var keyVal: [Double]

    init(sampleRate: Double,
         windowSize: Int,
         minHz: Double? = nil,
         maxHz: Double = PitchDetector.defaultMaxHz,
         cutoff: Double = PitchDetector.defaultCutoff,
         silenceRms: Double = PitchDetector.defaultSilenceRms) {
        self.sampleRate = sampleRate
        self.windowSize = windowSize
        self.cutoff = cutoff
        self.silenceRms = silenceRms
        let lowHz = minHz ?? PitchDetector.defaultMinHz(sampleRate: sampleRate, windowSize: windowSize)
        self.minLag = max(2, Int(floor(sampleRate / maxHz)))
        self.maxLag = min(windowSize - 2, Int(ceil(sampleRate / lowHz)))

        var n = 1
        while n < 2 * windowSize { n <<= 1 }
        self.fftSize = n
        self.re = [Double](repeating: 0, count: n)
        self.im = [Double](repeating: 0, count: n)
        self.x = [Double](repeating: 0, count: windowSize)
        self.nsdf = [Double](repeating: 0, count: maxLag + 2)
        self.keyTau = [Int](repeating: 0, count: maxLag + 2)
        self.keyVal = [Double](repeating: 0, count: maxLag + 2)
        self.cosT = (0..<(n / 2)).map { cos(2 * Double.pi * Double($0) / Double(n)) }
        self.sinT = (0..<(n / 2)).map { -sin(2 * Double.pi * Double($0) / Double(n)) }
        let bits = Int((log2(Double(n))).rounded())
        self.rev = (0..<n).map { i in
            var r = 0
            for b in 0..<bits { r |= ((i >> b) & 1) << (bits - 1 - b) }
            return r
        }
    }

    /// `samples` aponta para windowSize amostras, da mais antiga para a mais nova.
    func detect(_ samples: UnsafePointer<Float>) -> Result {
        let w = windowSize
        var mean = 0.0
        for i in 0..<w { mean += Double(samples[i]) }
        mean /= Double(w)
        var energy = 0.0
        for i in 0..<w {
            let v = Double(samples[i]) - mean
            x[i] = v
            energy += v * v
        }
        let rms = (energy / Double(w)).squareRoot()
        if rms < silenceRms { return Result(hz: nil, confidence: 0, rms: rms) }

        for i in 0..<fftSize {
            re[i] = 0
            im[i] = 0
        }
        for i in 0..<w { re[i] = x[i] }
        fft()
        for i in 0..<fftSize {
            re[i] = re[i] * re[i] + im[i] * im[i]
            im[i] = 0
        }
        fft()
        let scale = 1.0 / Double(fftSize)

        let last = maxLag + 1
        var m = 2 * energy
        nsdf[0] = 1
        for tau in 1...last {
            let a = x[tau - 1]
            let b = x[w - tau]
            m -= a * a + b * b
            nsdf[tau] = m > 0 ? 2 * re[tau] * scale / m : 0
        }

        var tau = 1
        while tau < last && nsdf[tau] > 0 { tau += 1 }
        var keyCount = 0
        var highest = 0.0
        var curTau = -1
        var curVal = 0.0
        while tau < last {
            let v = nsdf[tau]
            if v > 0 {
                if v > curVal && tau >= minLag {
                    curVal = v
                    curTau = tau
                }
            } else if curTau > 0 {
                keyTau[keyCount] = curTau
                keyVal[keyCount] = curVal
                keyCount += 1
                if curVal > highest { highest = curVal }
                curTau = -1
                curVal = 0
            }
            tau += 1
        }
        if curTau > 0 {
            keyTau[keyCount] = curTau
            keyVal[keyCount] = curVal
            keyCount += 1
            if curVal > highest { highest = curVal }
        }
        if keyCount == 0 { return Result(hz: nil, confidence: 0, rms: rms) }

        let threshold = cutoff * highest
        var bestTau = -1
        for i in 0..<keyCount where keyVal[i] >= threshold {
            bestTau = keyTau[i]
            break
        }

        let a = nsdf[bestTau - 1]
        let b = nsdf[bestTau]
        let c = nsdf[bestTau + 1]
        let denom = a - 2 * b + c
        var shift = denom != 0 ? 0.5 * (a - c) / denom : 0
        if shift > 1 || shift < -1 { shift = 0 }
        let period = Double(bestTau) + shift
        let peak = b - 0.25 * (a - c) * shift
        return Result(hz: sampleRate / period, confidence: min(1, peak), rms: rms)
    }

    private func fft() {
        let n = fftSize
        for i in 0..<n {
            let j = rev[i]
            if j > i {
                re.swapAt(i, j)
                im.swapAt(i, j)
            }
        }
        var size = 2
        while size <= n {
            let half = size >> 1
            let step = n / size
            var start = 0
            while start < n {
                for k in 0..<half {
                    let wr = cosT[k * step]
                    let wi = sinT[k * step]
                    let p = start + k
                    let q = p + half
                    let tr = re[q] * wr - im[q] * wi
                    let ti = re[q] * wi + im[q] * wr
                    re[q] = re[p] - tr
                    im[q] = im[p] - ti
                    re[p] += tr
                    im[p] += ti
                }
                start += size
            }
            size <<= 1
        }
    }
}

/// Nota mais próxima e desvio em cents. Igual a noteFromHz em mpm.ts.
enum NoteMath {
    static let names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

    struct Note {
        let midi: Double
        let name: String
        let octave: Int
        let cents: Double
    }

    static func fromHz(_ hz: Double, a4Hz: Double) -> Note {
        let midi = 69 + 12 * log2(hz / a4Hz)
        let nearest = Int(midi.rounded())
        let idx = ((nearest % 12) + 12) % 12
        let octave = Int(floor(Double(nearest) / 12)) - 1
        return Note(midi: midi, name: names[idx], octave: octave, cents: (midi - Double(nearest)) * 100)
    }
}
