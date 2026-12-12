import AVFoundation
import Capacitor
import Foundation
import UIKit

@objc(SonataAudioPlugin)
public class SonataAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SonataAudioPlugin"
    public let jsName = "SonataAudio"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "checkPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startTuner", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopTuner", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareRecording", returnType: CAPPluginReturnPromise)
    ]

    private var engine: TunerEngine?
    private var recordingId: String?
    /// Gravação fechada porque o áudio parou sozinho; stopRecording a devolve.
    private var finished: [String: Any]?
    private var observers: [NSObjectProtocol] = []

    override public func load() {
        let center = NotificationCenter.default
        // App foi para segundo plano: solta o microfone (decisão da v1).
        observers.append(center.addObserver(forName: UIApplication.didEnterBackgroundNotification,
                                            object: nil, queue: .main) { [weak self] _ in
            self?.stopEngine(reason: "background")
        })
        // Ligação, Siri, alarme: o sistema interrompe a sessão de áudio.
        observers.append(center.addObserver(forName: AVAudioSession.interruptionNotification,
                                            object: nil, queue: .main) { [weak self] note in
            guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  AVAudioSession.InterruptionType(rawValue: raw) == .began else { return }
            self?.stopEngine(reason: "interruption")
        })
    }

    deinit {
        observers.forEach { NotificationCenter.default.removeObserver($0) }
    }

    // MARK: - Permissão

    private func micState() -> String {
        if #available(iOS 17.0, *) {
            switch AVAudioApplication.shared.recordPermission {
            case .granted: return "granted"
            case .denied: return "denied"
            default: return "prompt"
            }
        } else {
            switch AVAudioSession.sharedInstance().recordPermission {
            case .granted: return "granted"
            case .denied: return "denied"
            default: return "prompt"
            }
        }
    }

    private func askMic(_ done: @escaping (Bool) -> Void) {
        if #available(iOS 17.0, *) {
            AVAudioApplication.requestRecordPermission { granted in DispatchQueue.main.async { done(granted) } }
        } else {
            AVAudioSession.sharedInstance().requestRecordPermission { granted in DispatchQueue.main.async { done(granted) } }
        }
    }

    @objc override public func checkPermissions(_ call: CAPPluginCall) {
        call.resolve(["microphone": micState()])
    }

    @objc override public func requestPermissions(_ call: CAPPluginCall) {
        askMic { [weak self] _ in
            call.resolve(["microphone": self?.micState() ?? "denied"])
        }
    }

    // MARK: - Afinador

    @objc func startTuner(_ call: CAPPluginCall) {
        switch micState() {
        case "granted":
            DispatchQueue.main.async { self.start(call) }
        case "denied":
            call.reject("Permissão de microfone negada", "PERMISSION_DENIED")
        default:
            askMic { [weak self] granted in
                if granted {
                    self?.start(call)
                } else {
                    call.reject("Permissão de microfone negada", "PERMISSION_DENIED")
                }
            }
        }
    }

    private func start(_ call: CAPPluginCall) {
        closeRecording(reason: "restart")
        engine?.stop()
        engine = nil

        var opts = TunerEngine.Options()
        opts.a4Hz = call.getDouble("a4Hz") ?? 440
        opts.minHz = call.getDouble("minHz")
        opts.maxHz = call.getDouble("maxHz") ?? PitchDetector.defaultMaxHz
        opts.windowSize = call.getInt("windowSize") == 4096 ? 4096 : 2048
        opts.emitIntervalMs = call.getDouble("emitIntervalMs") ?? 33
        opts.minConfidence = call.getDouble("minConfidence") ?? 0.7
        opts.ioBufferMs = call.getDouble("ioBufferMs") ?? 5

        let e = TunerEngine(options: opts) { [weak self] frame in
            self?.emit(frame)
        }
        do {
            let info = try e.start()
            engine = e
            notifyListeners("state", data: ["running": true])
            call.resolve([
                "platform": "ios",
                "sampleRate": info.sampleRate,
                "windowSize": info.windowSize,
                "emitSamples": info.emitSamples,
                "bufferFrames": info.bufferFrames,
                "hwInputLatencyMs": info.hwInputLatencyMs,
                "source": info.source
            ])
        } catch {
            e.stop()
            call.reject("Não consegui abrir o microfone: \(error.localizedDescription)", "START_FAILED", error)
        }
    }

    private func emit(_ f: TunerEngine.Frame) {
        var data: [String: Any] = [
            "t": f.tMs,
            "confidence": f.confidence,
            "rms": f.rms,
            "emitEpochMs": f.emitEpochMs,
            "audioAgeMs": f.audioAgeMs,
            "procMs": f.procMs
        ]
        if let hz = f.hz, let note = f.note {
            data["hz"] = hz
            data["midi"] = note.midi
            data["note"] = note.name
            data["octave"] = note.octave
            data["cents"] = note.cents
        } else {
            data["hz"] = NSNull()
            data["midi"] = 0
            data["note"] = ""
            data["octave"] = 0
            data["cents"] = 0
        }
        notifyListeners("pitch", data: data)
    }

    @objc func stopTuner(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.stopEngine(reason: "stopped")
            call.resolve()
        }
    }

    // MARK: - Gravação

    /// Mesmo lugar que o Directory.Data do plugin Filesystem (Documents no iOS).
    private func recordingsDir() throws -> URL {
        let docs = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask,
                                               appropriateFor: nil, create: true)
        return docs.appendingPathComponent("recordings", isDirectory: true)
    }

    private static func validId(_ id: String) -> Bool {
        return !id.isEmpty && id.count <= 64 && id.unicodeScalars.allSatisfy {
            ($0.isASCII && CharacterSet.alphanumerics.contains($0)) || $0 == "-" || $0 == "_"
        }
    }

    @objc func shareRecording(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), Self.validId(id),
              let ext = call.getString("extension"), !ext.isEmpty, ext.count <= 10,
              ext.unicodeScalars.allSatisfy({ $0.isASCII && CharacterSet.alphanumerics.contains($0) }) else {
            call.reject("Invalid recording", "BAD_ID")
            return
        }
        do {
            let url = try recordingsDir().appendingPathComponent("\(id).\(ext)")
            guard FileManager.default.fileExists(atPath: url.path) else {
                call.reject("Audio file not found", "MISSING_AUDIO")
                return
            }
            DispatchQueue.main.async {
                guard let presenter = self.bridge?.viewController else {
                    call.reject("Share sheet unavailable", "SHARE_FAILED")
                    return
                }
                let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = presenter.view
                sheet.popoverPresentationController?.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
                sheet.completionWithItemsHandler = { _, _, _, error in
                    if let error = error { call.reject(error.localizedDescription, "SHARE_FAILED", error) }
                    else { call.resolve() }
                }
                presenter.present(sheet, animated: true)
            }
        } catch { call.reject(error.localizedDescription, "SHARE_FAILED", error) }
    }

    private func describe(_ r: TunerEngine.Recording, id: String, reason: String) -> [String: Any] {
        return [
            "id": id,
            "durationMs": Double(r.frames) * 1000 / Double(max(1, r.sampleRate)),
            "sampleRate": r.sampleRate,
            "bytes": Double(r.bytes),
            "path": "recordings/\(r.url.lastPathComponent)",
            "uri": r.url.absoluteString,
            "droppedFrames": Double(r.droppedFrames),
            "reason": reason
        ]
    }

    @objc func startRecording(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), SonataAudioPlugin.validId(id) else {
            call.reject("id inválido: use letras, números, - e _", "BAD_ID")
            return
        }
        DispatchQueue.main.async {
            guard let e = self.engine else {
                call.reject("Ligue o afinador antes de gravar", "NOT_RUNNING")
                return
            }
            do {
                let url = try self.recordingsDir().appendingPathComponent("\(id).wav")
                let first = try e.startRecording(url: url)
                self.recordingId = id
                self.finished = nil
                call.resolve([
                    "id": id,
                    "startT": Double(first) * 1000 / e.sampleRate,
                    "sampleRate": e.sampleRate
                ])
            } catch {
                call.reject("Não consegui começar a gravar: \(error.localizedDescription)", "RECORD_FAILED", error)
            }
        }
    }

    @objc func stopRecording(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let id = self.recordingId, let e = self.engine, let rec = e.stopRecording() {
                self.recordingId = nil
                call.resolve(self.describe(rec, id: id, reason: "stopped"))
            } else if let done = self.finished {
                self.finished = nil
                call.resolve(done)
            } else {
                call.reject("Não há gravação em andamento", "NOT_RECORDING")
            }
        }
    }

    @objc func cancelRecording(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            var url: URL?
            if self.recordingId != nil, let rec = self.engine?.stopRecording() { url = rec.url }
            if let done = self.finished, let s = done["uri"] as? String { url = URL(string: s) }
            self.recordingId = nil
            self.finished = nil
            if let u = url { try? FileManager.default.removeItem(at: u) }
            call.resolve()
        }
    }

    /// Fecha uma gravação em andamento porque o áudio vai parar; stopRecording a devolve depois.
    private func closeRecording(reason: String) {
        guard let id = recordingId else { return }
        recordingId = nil
        if let rec = engine?.stopRecording() {
            finished = describe(rec, id: id, reason: reason)
        }
        notifyListeners("recording", data: ["recording": false, "id": id, "reason": reason])
    }

    private func stopEngine(reason: String) {
        guard let e = engine else { return }
        closeRecording(reason: reason)
        e.stop()
        engine = nil
        notifyListeners("state", data: ["running": false, "reason": reason])
    }
}
