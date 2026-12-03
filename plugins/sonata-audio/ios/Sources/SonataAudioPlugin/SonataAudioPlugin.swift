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
        CAPPluginMethod(name: "stopTuner", returnType: CAPPluginReturnPromise)
    ]

    private var engine: TunerEngine?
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
        stopEngine(reason: "stopped")
        call.resolve()
    }

    private func stopEngine(reason: String) {
        guard let e = engine else { return }
        e.stop()
        engine = nil
        notifyListeners("state", data: ["running": false, "reason": reason])
    }
}
