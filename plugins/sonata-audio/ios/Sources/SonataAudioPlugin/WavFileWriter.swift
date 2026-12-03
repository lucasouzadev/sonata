import Foundation

/// Escreve um WAV PCM 16 bits mono aos poucos. O cabeçalho é corrigido no fim (finish).
/// Não é usado na thread de tempo real: quem chama é a thread de análise.
final class WavFileWriter {
    let url: URL
    let sampleRate: Int
    private let handle: FileHandle
    private(set) var frames: Int64 = 0
    private var scratch = Data()

    init(url: URL, sampleRate: Int) throws {
        self.url = url
        self.sampleRate = sampleRate
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(),
                                                withIntermediateDirectories: true)
        guard FileManager.default.createFile(atPath: url.path, contents: nil) else {
            throw NSError(domain: "SonataAudio", code: 2,
                          userInfo: [NSLocalizedDescriptionKey: "Não consegui criar \(url.lastPathComponent)"])
        }
        handle = try FileHandle(forWritingTo: url)
        try handle.write(contentsOf: WavFileWriter.header(sampleRate: sampleRate, dataBytes: 0))
    }

    var bytes: Int64 { 44 + frames * 2 }

    func write(_ samples: UnsafePointer<Float>, count: Int) throws {
        guard count > 0 else { return }
        if scratch.count != count * 2 { scratch = Data(count: count * 2) }
        scratch.withUnsafeMutableBytes { raw in
            let out = raw.bindMemory(to: Int16.self)
            for i in 0..<count {
                var s = samples[i]
                if s.isNaN { s = 0 }
                s = Swift.max(-1, Swift.min(1, s))
                out[i] = Int16(s < 0 ? s * 32768 : s * 32767).littleEndian
            }
        }
        try handle.write(contentsOf: scratch)
        frames += Int64(count)
    }

    func finish() throws {
        let dataBytes = UInt32(clamping: frames * 2)
        try handle.seek(toOffset: 0)
        try handle.write(contentsOf: WavFileWriter.header(sampleRate: sampleRate, dataBytes: dataBytes))
        try handle.close()
    }

    static func header(sampleRate: Int, dataBytes: UInt32) -> Data {
        var d = Data(capacity: 44)
        func u32(_ v: UInt32) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        func u16(_ v: UInt16) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        d.append(contentsOf: Array("RIFF".utf8))
        u32(36 + dataBytes)
        d.append(contentsOf: Array("WAVE".utf8))
        d.append(contentsOf: Array("fmt ".utf8))
        u32(16)
        u16(1) // PCM
        u16(1) // mono
        u32(UInt32(sampleRate))
        u32(UInt32(sampleRate * 2))
        u16(2)
        u16(16)
        d.append(contentsOf: Array("data".utf8))
        u32(dataBytes)
        return d
    }
}
