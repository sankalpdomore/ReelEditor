// Reduce echo on a voice layer (Sankalp, 7 Dec 2026: he records voice overs in a hall, and they come out with echo and
// reverb). DeepFilterNet 3's deep-filter command line (github.com/Rikorose/DeepFilterNet, release v0.5.6) makes a
// cleaned copy of the layer's recording beside it, and the layer plays that copy; the recording itself is never
// changed. Gentle limits the reduction to 18 dB, so a little of the room stays and nothing sounds gated; Strong takes
// it all. The copy comes out about 2 dB quieter, so the layer's gain is raised by the difference in its speech level,
// and it sounds as loud as before. Off puts the recording back, with the gain it had. Every step is undoable.
// deep-filter is found by REEL_DEEP_FILTER, beside this engine (the Electron app ships it in its Resources beside
// reel-mcp), or where Homebrew puts things. The copy is made once for each recording and strength: the same file is
// used again when it is newer than the recording.
import Foundation

public enum EchoLevel: String, Sendable { case off, gentle, strong }

enum Echo {
  static func binary() -> String? {
    let exe = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath().deletingLastPathComponent()
    return Jobs.firstFile([ProcessInfo.processInfo.environment["REEL_DEEP_FILTER"], exe.appendingPathComponent("deep-filter").path,
                           Bundle.main.resourceURL?.appendingPathComponent("deep-filter").path,
                           "/opt/homebrew/bin/deep-filter", "/usr/local/bin/deep-filter"])
  }

  /// The cleaned copy's path: beside the recording, named for it and the strength.
  static func copyPath(_ recording: String, _ level: EchoLevel) -> String {
    let u = URL(fileURLWithPath: recording)
    return u.deletingLastPathComponent().appendingPathComponent(u.deletingPathExtension().lastPathComponent + "-echo-\(level.rawValue).wav").path
  }

  /// Makes (or finds) the cleaned copy of a recording. deep-filter reads 48 kHz WAV, so anything else is turned into
  /// that with ffmpeg first, in a temporary folder.
  static func clean(_ recording: String, _ level: EchoLevel) async throws -> String {
    guard level != .off else { return recording }
    let fm = FileManager.default
    guard fm.fileExists(atPath: recording) else { throw ToolError("missing_audio", "The voice layer's recording \(recording) is not there any more") }
    let out = copyPath(recording, level)
    if let a = (try? fm.attributesOfItem(atPath: out))?[.modificationDate] as? Date, let b = (try? fm.attributesOfItem(atPath: recording))?[.modificationDate] as? Date, a >= b { return out }
    guard let df = binary() else { throw ToolError("no_deep_filter", "Reduce echo needs DeepFilterNet's deep-filter, which is not on this Mac: the Reel Editor app carries it, or set REEL_DEEP_FILTER to its path") }
    let tmp = fm.temporaryDirectory.appendingPathComponent("reel-echo-\(UUID().uuidString.prefix(8))", isDirectory: true)
    try fm.createDirectory(at: tmp, withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: tmp) }
    let input = tmp.appendingPathComponent("voice.wav")
    if let ff = Stills.ffmpeg() {
      // a tenth of a second of silence after it, as deep-filter's output comes out 30 ms short: the copy is never shorter
      let (code, err, _) = try await Jobs.run(ff, ["-nostdin", "-v", "error", "-y", "-i", recording, "-vn", "-ac", "1", "-ar", "48000", "-af", "apad=pad_dur=0.1", "-c:a", "pcm_s16le", input.path])
      guard code == 0 else { throw ToolError("echo_failed", "Could not read the recording: \(Jobs.lastLine(err))") }
    } else if recording.lowercased().hasSuffix(".wav") {
      try fm.copyItem(atPath: recording, toPath: input.path)
    } else { throw ToolError("no_ffmpeg", "Reduce echo reads WAV files; for this one it needs ffmpeg, which is not installed") }
    let done = tmp.appendingPathComponent("out", isDirectory: true)
    // -D keeps the cleaned voice in time with the recording (the model's own delay taken out)
    let (code, err, _) = try await Jobs.run(df, ["-D"] + (level == .gentle ? ["-a", "18"] : []) + ["-o", done.path, input.path])
    let made = done.appendingPathComponent("voice.wav")
    guard code == 0, fm.fileExists(atPath: made.path) else { throw ToolError("echo_failed", "deep-filter could not clean the recording: \(Jobs.lastLine(err))") }
    if fm.fileExists(atPath: out) { try fm.removeItem(atPath: out) }
    do { try fm.moveItem(at: made, to: URL(fileURLWithPath: out)) }
    catch { throw ToolError("echo_failed", "Could not write the cleaned copy beside the recording (\(out)): \(error.localizedDescription)") }
    return out
  }

  /// The speech level of a file's part, in dB.
  static func level(_ path: String, from: Double, to: Double) async throws -> Float {
    Retake.profile(try await Retake.read(URL(fileURLWithPath: path), from: from, to: to)).level
  }
}

/// Sets a voice layer's echo reduction: the layer plays the cleaned copy (or, Off, its recording again), with its gain
/// raised by what the cleaning took off its speech level.
public func setOverlayEcho(_ edl: Edl, _ id: String, level: EchoLevel, file: String, boost: Double) throws -> OpResult {
  var o = try findOverlay(edl, id)
  let gainBefore = o.gain / (o.echoBoost ?? 1)
  if level == .off {
    o.file = o.origin ?? o.file
    o.echo = nil; o.echoBoost = nil
    o.gain = round3(min(10, max(0, gainBefore)))
  } else {
    if o.origin == nil { o.origin = o.file }
    o.file = file
    o.echo = level.rawValue; o.echoBoost = round3(boost)
    o.gain = round3(min(10, max(0, gainBefore * boost)))
  }
  var e = edl
  e.audioOverlays = edl.audioOverlays!.map { $0.id == id ? o : $0 }
  return OpResult(edl: e)
}

let echoTools: [ReelTool] = [
  ReelTool(name: "reduce_echo", description: "Reduces the echo and reverb on a voice layer (a voice over or new take recorded in a hall or a big room), with DeepFilterNet: level gentle (up to 18 dB less room, the voice kept natural, a little of the room left), strong (all of it; can sound a little dry between sentences) or off (the recording as it was). It makes a cleaned copy beside the recording (<name>-echo-gentle.wav or -strong.wav, made once) and the layer plays it; the recording is never changed, and the layer's origin keeps it. The gain is raised by what the cleaning took off the speech level, so the layer sounds as loud as before. Takes about a tenth of the recording's length. Undoable. Returns level, file, gainBefore, gain and the speech levels before and after.", inputSchema: obj([
    "project": projectArg, "id": ["type": "string", "pattern": "^o[0-9]{1,3}$"],
    "level": ["type": "string", "enum": ["off", "gentle", "strong"]],
  ], ["project", "id", "level"])) { i in
    let n = try name(i), id = i["id"]!.string!
    guard let level = EchoLevel(rawValue: i["level"]?.string ?? "") else { throw ToolError("invalid_input", "level is off, gentle or strong") }
    let l = try Store.load(n)
    guard let o = (l.project.edits.audioOverlays ?? []).first(where: { $0.id == id }) else { throw ToolError("not_found", "No overlay \(id)") }
    guard !o.isFace else { throw ToolError("invalid_input", "\(id) is a face window: reduce_echo is for voice layers") }
    let recording = o.origin ?? o.file
    Focus.set(n, level == .off ? "Putting the voice back as recorded" : "Reducing the echo on \(o.label)", o.start, o.start + o.out - o.inn)
    let file = try await Echo.clean(recording, level)
    var boost = 1.0, report: [String: JSON] = [:]
    if level != .off {
      let a = try await Echo.level(recording, from: o.inn, to: o.out), b = try await Echo.level(file, from: o.inn, to: o.out)
      if a > -55, b > -70 { boost = min(4, max(1, pow(10, Double(a - b) / 20))) }
      report["levelBeforeDb"] = .number(round3(Double(a))); report["levelAfterDb"] = .number(round3(Double(b)))
    }
    let gainBefore = o.gain / (o.echoBoost ?? 1)
    var out = try edit(i, "reduce_echo") { e, _, _ in e = try setOverlayEcho(e, id, level: level, file: file, boost: boost).edl; return [:] }
    let after = try Store.load(n).project.edits.audioOverlays?.first { $0.id == id }
    report["level"] = .string(level.rawValue); report["file"] = .string(after?.file ?? file)
    report["gainBefore"] = .number(round3(gainBefore)); report["gain"] = .number(round3(after?.gain ?? gainBefore))
    if var obj = out.object { for (k, v) in report { obj[k] = v }; out = .object(obj) }
    return out
  },
]
