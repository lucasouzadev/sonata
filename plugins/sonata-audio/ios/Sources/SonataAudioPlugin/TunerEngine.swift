import AVFoundation
import Foundation
import os

/// Captura do microfone com AVAudioEngine + AVAudioSinkNode.
///
/// O AVAudioSinkNode recebe o áudio no próprio ciclo de I/O (buffers de ~5 ms),
/// em vez dos blocos grandes que um installTap costuma entregar. O bloco de
/// tempo real só copia amostras para um anel; a detecção roda numa thread própria.
final class TunerEngine {
    struct Options {
        var a4Hz: Double = 440
        var minHz: Double?
        var maxHz: Double = PitchDetector.defaultMaxHz
        var windowSize: Int = 2048
        var emitIntervalMs: Double = 33
        var minConfidence: Double = 0.7
        var ioBufferMs: Double = 5
    }

    struct Info {
        let sampleRate: Double
        let windowSize: Int
        let emitSamples: Int
        let bufferFrames: Int
        let hwInputLatencyMs: Double
        let source: String
    }

    struct Frame {
        let tMs: Double
        let hz: Double?
        let note: NoteMath.Note?
        let confidence: Double
        let rms: Double
        let emitEpochMs: Double
        let audioAgeMs: Double
        let procMs: Double
    }

    private let opts: Options
    private let onFrame: (Frame) -> Void
    private let engine = AVAudioEngine()
    private var sink: AVAudioSinkNode?
    private var analysisThread: Thread?
    private let wake = DispatchSemaphore(value: 0)
    private var running = false

    // Anel compartilhado entre o bloco de tempo real e a thread de análise.
    // Lock no heap: endereço fixo, como o os_unfair_lock exige.
    private let lock: UnsafeMutablePointer<os_unfair_lock> = {
        let l = UnsafeMutablePointer<os_unfair_lock>.allocate(capacity: 1)
        l.initialize(to: os_unfair_lock())
        return l
    }()
    private var ring: UnsafeMutablePointer<Float>
    private let ringSize: Int
    private var totalFrames: Int64 = 0      // amostras escritas desde o início
    private var lastBufferEndHost: UInt64 = 0 // host time da amostra mais nova
    private var sinceEmit = 0
    private var emitSamples = 0

    private let timebase: mach_timebase_info_data_t = {
        var info = mach_timebase_info_data_t()
        mach_timebase_info(&info)
        return info
    }()

    init(options: Options, onFrame: @escaping (Frame) -> Void) {
        self.opts = options
        self.onFrame = onFrame
        self.ringSize = options.windowSize * 4
        self.ring = UnsafeMutablePointer<Float>.allocate(capacity: ringSize)
        self.ring.initialize(repeating: 0, count: ringSize)
    }

    deinit {
        stop()
        ring.deallocate()
        lock.deinitialize(count: 1)
        lock.deallocate()
    }

    private func hostToMs(_ host: UInt64) -> Double {
        return Double(host) * Double(timebase.numer) / Double(timebase.denom) / 1_000_000
    }

    func start() throws -> Info {
        let session = AVAudioSession.sharedInstance()
        // measurement: desliga AGC e processamento de voz, que atrapalham a detecção.
        try session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker])
        try session.setPreferredSampleRate(48_000)
        try session.setPreferredIOBufferDuration(opts.ioBufferMs / 1000)
        try session.setActive(true)

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        let sampleRate = format.sampleRate
        if sampleRate <= 0 || format.channelCount == 0 {
            throw NSError(domain: "SonataAudio", code: 1,
                          userInfo: [NSLocalizedDescriptionKey: "Sem entrada de áudio disponível"])
        }

        emitSamples = max(64, Int((opts.emitIntervalMs * sampleRate / 1000).rounded()))
        let window = opts.windowSize
        let detector = PitchDetector(sampleRate: sampleRate,
                                     windowSize: window,
                                     minHz: opts.minHz,
                                     maxHz: opts.maxHz)

        let ringPtr = ring
        let size = ringSize
        let sinkNode = AVAudioSinkNode { [unowned self] timestamp, frameCount, audioBufferList -> OSStatus in
            // Tempo real: nada de alocar, nada de esperar.
            let abl = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: audioBufferList))
            guard let data = abl.first?.mData?.assumingMemoryBound(to: Float.self) else { return noErr }
            let frames = Int(frameCount)
            var shouldWake = false
            os_unfair_lock_lock(self.lock)
            var pos = Int(self.totalFrames % Int64(size))
            for i in 0..<frames {
                ringPtr[pos] = data[i]
                pos += 1
                if pos == size { pos = 0 }
            }
            self.totalFrames += Int64(frames)
            if timestamp.pointee.mFlags.contains(.hostTimeValid) {
                let bufferNs = UInt64(Double(frames) / sampleRate * 1_000_000_000)
                let ticks = bufferNs * UInt64(self.timebase.denom) / UInt64(self.timebase.numer)
                self.lastBufferEndHost = timestamp.pointee.mHostTime + ticks
            } else {
                self.lastBufferEndHost = mach_absolute_time()
            }
            self.sinceEmit += frames
            if self.sinceEmit >= self.emitSamples && self.totalFrames >= Int64(window) {
                self.sinceEmit = 0
                shouldWake = true
            }
            os_unfair_lock_unlock(self.lock)
            if shouldWake { self.wake.signal() }
            return noErr
        }
        engine.attach(sinkNode)
        engine.connect(input, to: sinkNode, format: format)
        sink = sinkNode

        engine.prepare()
        try engine.start()
        running = true

        let epoch0 = Date().timeIntervalSince1970 * 1000
        let host0 = hostToMs(mach_absolute_time())
        let thread = Thread { [weak self] in
            self?.analysisLoop(detector: detector, sampleRate: sampleRate, epoch0: epoch0, host0: host0)
        }
        thread.name = "SonataAudioAnalysis"
        thread.qualityOfService = .userInteractive
        analysisThread = thread
        thread.start()

        return Info(sampleRate: sampleRate,
                    windowSize: window,
                    emitSamples: emitSamples,
                    bufferFrames: Int((session.ioBufferDuration * sampleRate).rounded()),
                    hwInputLatencyMs: session.inputLatency * 1000,
                    source: "AVAudioSinkNode/measurement")
    }

    private func analysisLoop(detector: PitchDetector, sampleRate: Double, epoch0: Double, host0: Double) {
        let window = detector.windowSize
        let linear = UnsafeMutablePointer<Float>.allocate(capacity: window)
        defer { linear.deallocate() }

        while running {
            if wake.wait(timeout: .now() + .milliseconds(250)) == .timedOut { continue }
            if !running { break }

            // Copia a janela mais recente sob o lock (cópia curta).
            os_unfair_lock_lock(lock)
            let total = totalFrames
            let endHost = lastBufferEndHost
            var idx = Int((total - Int64(window)) % Int64(ringSize))
            if idx < 0 { idx += ringSize }
            for i in 0..<window {
                linear[i] = ring[idx]
                idx += 1
                if idx == ringSize { idx = 0 }
            }
            os_unfair_lock_unlock(lock)

            let p0 = mach_absolute_time()
            let res = detector.detect(UnsafePointer(linear))
            let nowHost = mach_absolute_time()
            let procMs = hostToMs(nowHost) - hostToMs(p0)

            var hz: Double?
            if let h = res.hz, res.confidence >= opts.minConfidence { hz = h }
            let note = hz.map { NoteMath.fromHz($0, a4Hz: opts.a4Hz) }
            let nowMs = hostToMs(nowHost)
            let frame = Frame(tMs: Double(total) * 1000 / sampleRate,
                              hz: hz,
                              note: note,
                              confidence: res.confidence,
                              rms: res.rms,
                              emitEpochMs: epoch0 + (nowMs - host0),
                              audioAgeMs: nowMs - hostToMs(endHost),
                              procMs: procMs)
            onFrame(frame)
        }
    }

    func stop() {
        guard running else { return }
        running = false
        wake.signal()
        engine.stop()
        if let sinkNode = sink {
            engine.disconnectNodeInput(sinkNode)
            engine.detach(sinkNode)
        }
        sink = nil
        analysisThread = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
