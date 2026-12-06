// The agent can do it all by tool (Sankalp, 6 Dec 2026): "All I do is drop in the videos and some images in the timeline.
// They may be jumbled but I can just point and highlight to the chat agent to reorder". So a clip or an overlay is found
// by what Sankalp calls it, not only by its id: its place on the timeline (3, clip 3, the first, the last), its name, or
// the file it came from; images go in as clips or windows; a clip moves by name; a voice is trimmed by reel time.
import Foundation

// ---------------------------------------------------------------------------------------------------------------------
// Names for clips and overlays

/// Turns what a call names into ids before its schema is checked: every argument whose schema is clipArg (or a list of
/// them), mute_clip, and every overlay id (the ^o[0-9]{1,3}$ pattern). An id that exists stays as it is.
func resolveRefs(_ tool: ReelTool, _ args: JSON) throws -> JSON {
  guard var o = args.object, let props = tool.inputSchema["properties"]?.object,
        let project = o["project"]?.string, (try? Store.checkName(project)) != nil else { return args }
  var clipKeys: [String] = [], listKeys: [String] = [], overlayKeys: [String] = []
  for (k, s) in props {
    if s == clipArg || (k == "mute_clip" && s["type"]?.string == "string") { clipKeys.append(k) }
    else if s["type"]?.string == "array", s["items"] == clipArg { listKeys.append(k) }
    else if s["pattern"]?.string == "^o[0-9]{1,3}$" { overlayKeys.append(k) }
  }
  let wanted = clipKeys.contains { o[$0]?.string != nil } || listKeys.contains { o[$0]?.array != nil } || overlayKeys.contains { o[$0]?.string != nil }
  guard wanted, let l = try? Store.load(project) else { return args }
  let base = materialize(l.project.edits, l.main)
  let clips = base.clips ?? [], sources = base.sources
  let overlays = (base.audioOverlays ?? []).sorted { ($0.start, $0.id) < ($1.start, $1.id) }
  for k in clipKeys { if let s = o[k]?.string { o[k] = .string(try clipRef(s, clips, sources)) } }
  for k in listKeys { if let a = o[k]?.array { o[k] = .array(try a.map { x in if let r = x.string { return .string(try clipRef(r, clips, sources)) }; return x }) } }
  for k in overlayKeys { if let s = o[k]?.string { o[k] = .string(try overlayRef(s, overlays)) } }
  return .object(o)
}

private func plain(_ s: String) -> String { s.lowercased().trimmingCharacters(in: .whitespacesAndNewlines) }
private func place(_ s: String, _ words: [String], count: Int) -> Int? {
  var t = plain(s)
  if t == "first" || t == "the first" { return count > 0 ? 0 : nil }
  if t == "last" || t == "the last" { return count > 0 ? count - 1 : nil }
  for w in words where t.hasPrefix(w + " ") { t = String(t.dropFirst(w.count + 1)); break }
  if t.hasPrefix("#") { t.removeFirst() }
  guard let n = Int(t), n >= 1, n <= count else { return nil }
  return n - 1
}

/// A clip by id (c3), by the name the apps show for it (Clip 3 is c3), by its place in the reel (3, #3, first, last;
/// counted from 1), by its name, or by the name of the file it plays: exact first, then the one name that contains it.
func clipRef(_ s: String, _ clips: [Clip], _ sources: [Source]) throws -> String {
  if clips.contains(where: { $0.id == s }) { return s }
  if s.range(of: "^c[0-9]+$", options: .regularExpression) != nil { return s } // an id that is not there: the tool says so
  // "Clip 3" is how both apps name c3 (the transcript's clip heads, the layer cards), so clip 3 is c3; a bare number,
  // #3, first or last is its place in the reel as it plays now.
  if let m = s.range(of: "^\\s*(clip|part)\\s*([0-9]+)\\s*$", options: [.regularExpression, .caseInsensitive]) {
    let id = "c" + s[m].filter(\.isNumber)
    if clips.contains(where: { $0.id == id }) { return id }
  }
  if let n = place(s, [], count: clips.count) { return clips[n].id }
  let t = plain(s)
  func names(_ c: Clip) -> [String] {
    var a: [String] = []
    if let x = c.label { a.append(x) }
    if let src = sources.first(where: { $0.id == c.source }) { a += [src.label, (src.file as NSString).lastPathComponent, ((src.file as NSString).lastPathComponent as NSString).deletingPathExtension] }
    return a.map(plain).filter { !$0.isEmpty }
  }
  let exact = clips.filter { names($0).contains(t) }
  if exact.count == 1 { return exact[0].id }
  let some = exact.isEmpty ? clips.filter { names($0).contains { $0.contains(t) } } : exact
  if some.count == 1 { return some[0].id }
  let list = clips.enumerated().map { (k, c) in "\(k + 1). \(c.id) (Clip \(c.id.dropFirst())) \(c.label ?? sources.first { $0.id == c.source }?.label ?? "")" }.joined(separator: "; ")
  if some.isEmpty { throw ToolError("no_such_clip", "No clip called \(s). The clips, in order: \(list)") }
  throw ToolError("ambiguous_clip", "\(s) names \(some.count) clips (\(some.map(\.id).joined(separator: ", "))). Give its id or its place. The clips, in order: \(list)")
}

/// An overlay by id (o2), by its place on the timeline from the left (2, voice 2, overlay 2, first, last), by its label,
/// or by its file's name.
func overlayRef(_ s: String, _ overlays: [AudioOverlay]) throws -> String {
  if overlays.contains(where: { $0.id == s }) { return s }
  if s.range(of: "^o[0-9]+$", options: .regularExpression) != nil { return s }
  if let n = place(s, ["voice", "voice over", "overlay", "audio", "layer", "face", "image"], count: overlays.count) { return overlays[n].id }
  let t = plain(s)
  func names(_ o: AudioOverlay) -> [String] {
    let f = (o.file as NSString).lastPathComponent
    return [o.label, f, (f as NSString).deletingPathExtension].map(plain).filter { !$0.isEmpty }
  }
  let exact = overlays.filter { names($0).contains(t) }
  if exact.count == 1 { return exact[0].id }
  let some = exact.isEmpty ? overlays.filter { names($0).contains { $0.contains(t) } } : exact
  if some.count == 1 { return some[0].id }
  let list = overlays.enumerated().map { "\($0.offset + 1). \($0.element.id) \($0.element.label) at \(clockTime($0.element.start))" }.joined(separator: "; ")
  if some.isEmpty { throw ToolError("no_such_overlay", "No overlay called \(s). " + (overlays.isEmpty ? "The reel has none." : "The overlays, left to right: \(list)")) }
  throw ToolError("ambiguous_overlay", "\(s) names \(some.count) overlays (\(some.map(\.id).joined(separator: ", "))). Give its id or its place. Left to right: \(list)")
}

// ---------------------------------------------------------------------------------------------------------------------
// Where a clip goes: at an edit time, after or before a clip, or at an index

/// The index a new or moved clip goes to in `order` (the clips without the one moving), from after, before or index.
func placeIndex(_ i: JSON, _ order: [String]) throws -> Int? {
  if let a = i["after"]?.string { guard let k = order.firstIndex(of: a) else { throw ToolError("invalid_input", "after has to be another clip") }; return k + 1 }
  if let b = i["before"]?.string { guard let k = order.firstIndex(of: b) else { throw ToolError("invalid_input", "before has to be another clip") }; return k }
  if let n = i["index"]?.int { return max(0, min(order.count, n)) }
  return nil
}

public func moveClip(_ edl: Edl, _ main: EdlMain, _ clipId: String, _ i: JSON) throws -> OpResult {
  let base = materialize(edl, main)
  let plan = buildPlan(base, main)
  let ids = plan.clips.map(\.id)
  guard let from = ids.firstIndex(of: clipId) else { throw EdlError("no_such_clip", "No clip with id \(clipId)") }
  var rest = ids; rest.remove(at: from)
  var to: Int
  if let k = try placeIndex(i, rest) { to = k }
  else if let t = i["to"]?.double {
    // The clip edge nearest to t, as the reel is before the move.
    let edges = [0] + plan.clips.map(\.editEnd)
    let k = edges.enumerated().min { abs($0.element - t) < abs($1.element - t) }!.offset
    to = k > from ? k - 1 : k
  } else { throw ToolError("invalid_input", "Say where it goes: after, before, index or to") }
  to = max(0, min(rest.count, to))
  rest.insert(clipId, at: to)
  if rest == ids { return OpResult(edl: edl, info: ["clip": .string(clipId), "index": .number(Double(to))]) }
  let r = try reorderClips(base, main, rest)
  let moved = buildPlan(r.edl, main).clips.first { $0.id == clipId }
  return OpResult(edl: r.edl, info: ["clip": .string(clipId), "index": .number(Double(to)), "order": .array(rest.map { .string($0) }),
                                     "start": .number(round3(moved?.editStart ?? 0)), "end": .number(round3(moved?.editEnd ?? 0))])
}

/// Keeps the part of an overlay between two edit times, from and to: its start, in and out follow, so what plays where
/// stays where it was. The file plays one second for one second of edit time.
public func trimOverlayByTime(_ edl: Edl, _ main: EdlMain, _ id: String, from: Double?, to: Double?) throws -> OpResult {
  guard let o = edl.audioOverlays?.first(where: { $0.id == id }) else { throw EdlError("no_such_overlay", "No audio overlay with id \(id)") }
  let end = o.start + (o.out - o.inn)
  let a = max(o.start, from ?? o.start), b = min(end, to ?? end)
  if b - a < MIN_CLIP { throw EdlError("invalid_range", "from and to have to be inside the overlay, \(round3(o.start)) to \(round3(end)) s in edit time, and at least \(MIN_CLIP) s apart") }
  return try updateAudioOverlay(edl, main, id, start: a, inn: o.inn + (a - o.start), out: o.inn + (b - o.start), gain: nil, label: nil)
}

// ---------------------------------------------------------------------------------------------------------------------
// Images

public let IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "heic", "heif", "webp", "gif", "tif", "tiff", "bmp"]

enum Stills {
  static var folder: URL { Store.root.appendingPathComponent("_stills", isDirectory: true) }
  static func ffmpeg() -> String? { Jobs.firstFile([ProcessInfo.processInfo.environment["REEL_FFMPEG"], "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"]) }

  /// A still video of an image, `seconds` long at 30 frames a second with silent sound, in the projects folder's
  /// _stills (made once for each image and length). The image is only read; at most 1920 on its long side.
  static func video(_ image: URL, seconds: Double) async throws -> URL {
    guard let exe = ffmpeg() else { throw ToolError("missing_tool", "ffmpeg is not installed. Install it with: brew install ffmpeg") }
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let attrs = try? FileManager.default.attributesOfItem(atPath: image.path)
    let stamp = Int((attrs?[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0)
    let base = image.deletingPathExtension().lastPathComponent.replacingOccurrences(of: "[^A-Za-z0-9 _.-]", with: "", options: .regularExpression)
    let out = folder.appendingPathComponent("\(base.isEmpty ? "image" : base) \(String(format: "%.1f", seconds))s \(stamp).mp4")
    if FileManager.default.fileExists(atPath: out.path) { return out }
    // What ffmpeg may not read (HEIC from an iPhone) becomes a PNG first, by the system's own sips.
    var input = image
    if !["png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp", "gif"].contains(image.pathExtension.lowercased()) {
      let png = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".png")
      let (s, _, e) = try await Download.run("/usr/bin/sips", ["-s", "format", "png", image.path, "--out", png.path])
      guard s == 0 else { throw ToolError("invalid_image", "Could not read the image \(image.lastPathComponent): \(e.prefix(200))") }
      input = png
    }
    let fit = "scale='trunc(min(1,1920/max(iw,ih))*iw/2)*2':'trunc(min(1,1920/max(iw,ih))*ih/2)*2',format=yuv420p"
    let tmp = out.deletingLastPathComponent().appendingPathComponent(".\(UUID().uuidString).mp4")
    let (s, _, e) = try await Download.run(exe, ["-y", "-v", "error", "-loop", "1", "-framerate", "30", "-i", input.path,
      "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", String(seconds), "-vf", fit, "-r", "30",
      "-c:v", "libx264", "-tune", "stillimage", "-preset", "veryfast", "-crf", "18", "-c:a", "aac", "-b:a", "64k", "-shortest",
      "-movflags", "+faststart", tmp.path])
    if input != image { try? FileManager.default.removeItem(at: input) }
    guard s == 0 else { try? FileManager.default.removeItem(at: tmp); throw ToolError("invalid_image", "Could not make a video of \(image.lastPathComponent): \(e.prefix(300))") }
    try FileManager.default.moveItem(at: tmp, to: out)
    return out
  }
}

let agentTools: [ReelTool] = [
  ReelTool(name: "move_clip", description: "Moves one clip to another place in the reel, with its cuts: after or before another clip, to index (0 is first), or to the clip edge nearest to (edit seconds). clip, after and before take an id (c3), the name the app shows (Clip 3 is c3), a place as it plays now (3, first, last), or its name or file name. Voice overs stay where they are. One undo step. Returns its new start and end.", inputSchema: obj([
    "project": projectArg, "clip": clipArg, "after": clipArg, "before": clipArg,
    "index": ["type": "integer", "minimum": 0, "description": "Its new place, 0 first, counted without it."],
    "to": sec("An edit time: it goes to the clip edge nearest to it."),
  ], ["project", "clip"])) { i in
    try edit(i, "move_clip") { e, _, m in let r = try moveClip(e, m, i["clip"]!.string!, i); e = r.edl; return r.info }
  },
  ReelTool(name: "trim_overlay", description: "Keeps the part of an audio, face or image overlay between two edit times, from and to (seconds, as the timeline shows them): what is left plays where it played before. Give either or both: to alone cuts its end there (slices it up to a point), from alone cuts its start. Then move it with update_audio_overlay start. id is o1, its place from the left (2, voice 2) or its label. Undoable.", inputSchema: obj([
    "project": projectArg, "id": ["type": "string", "pattern": "^o[0-9]{1,3}$", "description": "An overlay: o1, its place from the left (2, voice 2), or its label."],
    "from": sec("Edit time where the part kept starts."), "to": sec("Edit time where it ends."),
  ], ["project", "id"])) { i in
    if i["from"] == nil && i["to"] == nil { throw ToolError("invalid_input", "Give from, to or both") }
    return try edit(i, "trim_overlay") { e, _, m in let r = try trimOverlayByTime(e, m, i["id"]!.string!, from: i["from"]?.double, to: i["to"]?.double); e = r.edl; return r.info }
  },
  ReelTool(name: "add_image", description: "Puts an image (png, jpg, heic, webp, gif, tiff) in the reel for duration seconds (default 3). As a clip (the default): at an edit time (the clip there is split and it goes in between), after or before a clip, at index, or at the end; it fills the frame as a video of another size does. As an overlay (as overlay): over the picture from start (edit seconds) in a window (x, y, w as add_face_overlay takes them; default a centered window 0.8 wide), on the Face layer. The image becomes a still video in the projects folder's _stills; the image is only read. Undoable like the clip or overlay it makes.", inputSchema: obj([
    "project": projectArg,
    "path": ["type": "string", "minLength": 1, "maxLength": 2048, "description": "The image's absolute path."],
    "duration": ["type": "number", "minimum": 0.5, "maximum": 600, "default": 3, "description": "Seconds it shows."],
    "as": ["type": "string", "enum": ["clip", "overlay"], "default": "clip"],
    "at": sec("As a clip: the edit time it goes in at."), "after": clipArg, "before": clipArg,
    "index": ["type": "integer", "minimum": 0, "description": "As a clip: its place, 0 first."],
    "start": sec("As an overlay: where it begins, edit seconds. Default 0."),
    "window": windowSchema,
    "label": ["type": "string", "maxLength": 80],
  ], ["project", "path"])) { i in
    let url = URL(fileURLWithPath: (i["path"]!.string! as NSString).expandingTildeInPath)
    guard FileManager.default.fileExists(atPath: url.path) else { throw ToolError("not_found", "No file at \(url.path)") }
    guard IMAGE_EXTENSIONS.contains(url.pathExtension.lowercased()) else { throw ToolError("invalid_path", "Not an image (\(IMAGE_EXTENSIONS.joined(separator: ", ")))") }
    let seconds = i["duration"]?.double ?? 3
    let video = try await Stills.video(url, seconds: seconds)
    let label = i["label"]?.string ?? humanClipLabel(url.path)
    var a: [String: JSON] = ["project": i["project"]!, "path": .string(video.path), "transcribe": false]
    var out: JSON
    if i["as"]?.string == "overlay" {
      a["start"] = i["start"] ?? i["at"] ?? 0; a["label"] = .string(label); a["gain"] = 0
      a["window"] = i["window"] ?? ["x": 0.1, "y": 0.5, "w": 0.8]
      out = try await toolByName["add_face_overlay"]!.run(.object(a))
    } else {
      for k in ["at", "after", "before", "index"] { if let v = i[k] { a[k] = v } }
      a["label"] = .string(label)
      out = try await toolByName["add_clip"]!.run(.object(a))
    }
    var o = out.object ?? [:]; o["image"] = .string(url.path); o["still"] = .string(video.path)
    return .object(o)
  },
]
