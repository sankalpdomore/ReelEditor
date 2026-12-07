// Split screen, picture in picture and floating windows (Sankalp, 7 Dec 2026): a second video shown with the reel's own
// picture, so the chat can try formats, for example his face talking on top and the walk through the library below.
// Each is a video overlay (AudioOverlay with a window) whose window has a mode: split divides the frame in two, each
// video cropped to fill its half round its focus point; pip is a small window in a corner; float is a window of any
// shape (1:1, 4:5, 16:9, 9:16 or free) that moves over the picture by keyframes or a motion preset. Being overlays they
// follow the cuts, ripple with the clips, are trimmed, split and undone like the face windows, and the compositor
// (Compositor.swift) draws them in the preview and the export alike; the web app's preview draws the same geometry.
// The sound stays linear: one source at a time (FaceWindow.sound), never two videos talking over each other.
import CoreGraphics
import Foundation

public enum Frames {
  // ------------------------------------------------------------------------------------------------------------------
  // Geometry, top left space, px of a frame W by H. The web app's preview (src/lib/frames.ts) does the same sums.

  // The two regions of a split: the one this overlay's video fills and the one the reel's own picture fills.
  public static func splitRects(_ sp: SplitLayout, W: Double, H: Double) -> (video: CGRect, main: CGRect) {
    let g = (sp.gap ?? 0) * W / 1080
    let a: CGRect, b: CGRect
    if sp.layout == "side" {
      let cut = (W * sp.ratio).rounded()
      a = CGRect(x: 0, y: 0, width: max(2, cut - g / 2), height: H)
      b = CGRect(x: cut + g / 2, y: 0, width: max(2, W - cut - g / 2), height: H)
    } else {
      let cut = (H * sp.ratio).rounded()
      a = CGRect(x: 0, y: 0, width: W, height: max(2, cut - g / 2))
      b = CGRect(x: 0, y: cut + g / 2, width: W, height: max(2, H - cut - g / 2))
    }
    return sp.first ? (a, b) : (b, a)
  }

  // A picture pw by ph cropped to fill a box: where the whole picture goes, scaled to cover the box (times zoom) with its
  // focus point at the box's middle as far as the picture still covers it.
  public static func cover(pic: CGSize, box: CGRect, focus: CropFocus?) -> CGRect {
    let f = focus ?? CropFocus()
    let pw = max(1, pic.width), ph = max(1, pic.height)
    let s = max(box.width / pw, box.height / ph) * CGFloat(f.zoom)
    let w = pw * s, h = ph * s
    let left = min(box.minX, max(box.maxX - w, box.midX - CGFloat(f.x) * w))
    let top = min(box.minY, max(box.maxY - h, box.midY - CGFloat(f.y) * h))
    return CGRect(x: left, y: top, width: w, height: h)
  }

  // A window's height over its width: its own ratio, else the video's shape.
  public static func ratioOf(_ win: FaceWindow, video: CGSize) -> Double { win.ratio ?? Double(max(1, video.height) / max(1, video.width)) }

  // Where the captions' middle goes (px down from the top of a 1080 wide frame, 1920 wide when landscape) while a split
  // with captions seam or bottom shows, nil to leave them where the style puts them.
  public static func captionY(_ sp: SplitLayout, frame: CGSize) -> Double? {
    let unit = Double(frame.width) / (frame.width > frame.height ? 1920 : 1080)
    let H = Double(frame.height) / unit
    switch sp.captions {
    case "seam": return sp.layout == "side" ? H * 0.82 : (H * sp.ratio).rounded()
    case "bottom": return (H * 0.84).rounded()
    default: return nil
    }
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Sound: one source at a time.

  // Where the clips' own sound is silent for a window (sound video, voice or none), in output seconds before the speed.
  public static func clipSilence(_ plan: Plan, _ edl: Edl) -> [Range] {
    (edl.audioOverlays ?? []).filter { ["video", "voice", "none"].contains($0.window?.sound ?? "") }
      .flatMap { o in overlayPieces(plan, o).map { Range(s: $0.outStart, e: $0.outStart + $0.fileOut - $0.fileIn) } }
  }
  // Where everything is silent, the voice layers too (sound none), output seconds before the speed.
  public static func allSilence(_ plan: Plan, _ edl: Edl) -> [Range] {
    mergeRanges((edl.audioOverlays ?? []).filter { $0.window?.sound == "none" }
      .flatMap { o in overlayPieces(plan, o).map { Range(s: $0.outStart, e: $0.outStart + $0.fileOut - $0.fileIn) } })
  }
  // Whether an overlay's own sound is heard: a voice layer, an old face window, or a window whose sound is its video.
  public static func heard(_ o: AudioOverlay) -> Bool { o.window == nil || o.window?.sound == nil || o.window?.sound == "video" }

  public static func kind(_ o: AudioOverlay) -> String? {
    guard let w = o.window else { return nil }
    return w.isSplit ? "split" : w.mode == "pip" ? "pip" : w.mode == "float" ? "float" : "face"
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Shapes, corners and motion

  public static let SHAPES: [String: Double] = ["1:1": 1, "4:5": 1.25, "16:9": 0.5625, "9:16": 1.7778, "3:4": 1.3333, "4:3": 0.75]
  static let MARGIN = 0.04 // a corner window's distance from the frame's edges, a share of its width

  // The middle of a window w wide (ratio high over wide) in a corner, shares of the frame.
  static func cornerCenter(_ c: String, w: Double, ratio: Double, aspect: Double) -> (x: Double, y: Double) {
    let hh = w * ratio / aspect, my = MARGIN / aspect // aspect: the frame's height over its width
    let x = c.hasSuffix("l") ? MARGIN + w / 2 : 1 - MARGIN - w / 2
    let y = c.hasPrefix("t") ? my + hh / 2 : 1 - my - hh / 2
    return (round3(x), round3(y))
  }

  public struct Key { public var at: Double; public var x: Double; public var y: Double; public var w: Double?; public var ease: String? }

  // Keyframes (each the window's middle and width at a time into it) as the window's start and its moves: from each
  // keyframe to the next it travels the whole time between them, easing as the later one says.
  static func movesFrom(_ keys: [Key], w0: Double) -> (x: Double, y: Double, w: Double, moves: [WindowMove]) {
    let k = keys.sorted { $0.at < $1.at }
    guard let first = k.first else { return (0.5, 0.5, w0, []) }
    var w = first.w ?? w0
    let x0 = first.x - w / 2, y0 = first.y
    var moves: [WindowMove] = []
    var prev = first
    for key in k.dropFirst() {
      let nw = key.w ?? w
      moves.append(WindowMove(at: round3(prev.at), x: round3(key.x - nw / 2), y: round3(key.y), dur: round3(max(0, key.at - prev.at)), w: key.w.map(round3), ease: key.ease))
      w = nw; prev = key
    }
    return (round3(x0), round3(y0), round3(first.w ?? w0), moves)
  }

  // A motion preset as keyframes over a window `len` seconds long, round its middle (cx, cy).
  static func preset(_ name: String, cx: Double, cy: Double, w: Double, ratio: Double, aspect: Double, len: Double, ease: String?) -> [Key] {
    let L = max(1, len)
    func off(_ dx: Double, _ dy: Double) -> (Double, Double) { (min(1 - w / 2, max(w / 2, cx + dx)), min(0.97, max(0.03, cy + dy))) }
    switch name {
    case "drift":
      let pts = [(0.0, 0.0), (0.05, -0.03), (-0.04, 0.035), (0.03, 0.03), (0.0, 0.0)]
      return pts.enumerated().map { i, p in let o = off(p.0, p.1); return Key(at: L * Double(i) / 4, x: o.0, y: o.1, w: nil, ease: ease) }
    case "corners":
      let order = ["tl", "tr", "br", "bl"]
      let hops = max(1, min(29, Int(L / 3)))
      var keys: [Key] = []
      for h in 0...hops {
        let c = cornerCenter(order[h % 4], w: w, ratio: ratio, aspect: aspect)
        if h > 0 { let p = keys.last!; keys.append(Key(at: Double(h) * 3 - 0.6, x: p.x, y: p.y, w: nil, ease: nil)) } // hold, then hop
        keys.append(Key(at: h == 0 ? 0 : Double(h) * 3, x: c.x, y: c.y, w: nil, ease: ease ?? "smooth"))
      }
      return keys.filter { $0.at <= L + 0.001 }
    case "slide_in", "slide_out", "slide_in_out":
      let outLeft = -w / 2 - 0.03, outRight = 1 + w / 2 + 0.03
      var keys: [Key] = []
      let d = min(0.6, L / 3)
      if name != "slide_out" { keys += [Key(at: 0, x: outLeft, y: cy, w: nil, ease: nil), Key(at: d, x: cx, y: cy, w: nil, ease: ease ?? "out")] }
      else { keys.append(Key(at: 0, x: cx, y: cy, w: nil, ease: nil)) }
      if name != "slide_in" { keys += [Key(at: L - d, x: cx, y: cy, w: nil, ease: nil), Key(at: L, x: outRight, y: cy, w: nil, ease: ease ?? "in")] }
      return keys
    default: return [Key(at: 0, x: cx, y: cy, w: nil, ease: nil)]
    }
  }

  // ------------------------------------------------------------------------------------------------------------------
  // The video a window shows: a clip of the reel (its file, from its in point) or a file.

  struct Video { var file: String; var duration: Double; var inn: Double; var size: CGSize; var label: String; var hasAudio: Bool }

  static func video(_ i: JSON, _ l: Loaded) async throws -> Video? {
    if let c = i["clip"]?.string {
      guard let pc = l.plan.clips.first(where: { $0.id == c }) else { throw ToolError("not_found", "No clip \(c). The clips are \(l.plan.clips.map(\.id).joined(separator: ", "))") }
      let src = pc.source == MAIN ? l.project.main : l.project.edits.sources.first { $0.id == pc.source }
      guard let src else { throw ToolError("not_found", "The video of \(c) is not in the project") }
      return Video(file: src.file, duration: src.duration, inn: i["in"]?.double ?? pc.inn, size: CGSize(width: src.width, height: src.height),
                   label: pc.clip.label ?? "Clip \(c.dropFirst())", hasAudio: src.hasAudio)
    }
    if let p = i["path"]?.string {
      let url = try Store.videoURL(p)
      let info = try await Media.probe(url)
      return Video(file: url.path, duration: info.duration, inn: i["in"]?.double ?? 0, size: CGSize(width: info.width, height: info.height), label: humanClipLabel(url.path), hasAudio: info.hasAudio)
    }
    return nil
  }

  // The size of an overlay's video, for its shape, from the project's sources when it is one of them.
  static func videoSize(_ o: AudioOverlay, _ l: Loaded) async -> CGSize {
    if let s = ([l.project.main] + l.project.edits.sources).first(where: { $0.file == o.file }) { return CGSize(width: s.width, height: s.height) }
    if let info = try? await Media.probe(URL(fileURLWithPath: o.file)) { return CGSize(width: info.width, height: info.height) }
    return CGSize(width: 16, height: 9)
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The tools

private let windowRef: JSON = ["type": "string", "pattern": "^o[0-9]{1,3}$", "description": "The window's overlay id from get_project (audioOverlays, kind split, pip or float), for example o3."]
private let focusSchema: JSON = ["type": "object", "description": "Which part of the video stays in view when it is cropped to fill: x and y the point of the picture kept in the middle (shares of its width and height, 0.5 0.5 the centre, 0.5 0.3 keeps a face that is high in the picture), zoom 1 (just filling) to 4.",
  "properties": ["x": ["type": "number", "minimum": 0, "maximum": 1], "y": ["type": "number", "minimum": 0, "maximum": 1], "zoom": ["type": "number", "minimum": 1, "maximum": 4]], "additionalProperties": false]
private let soundSchema: JSON = ["type": "string", "enum": ["reel", "video", "voice", "none"], "description": "The one sound heard while it shows, so the audio stays linear: reel (default) keeps the reel's own sound (its clips and voice layers) and this video is silent; video plays this video's sound and silences the clips' own sound under it (the voice layers still play); voice silences both videos so only the voice layers (the voice over) are heard; none is silence (the voice layers too)."]
private let sourceFields: [String: JSON] = [
  "clip": clipArg,
  "path": ["type": "string", "minLength": 1, "maxLength": 2048, "description": "Instead of clip: a video file (mp4, mov, m4v), only read."],
  "in": sec("Seconds into the video where it starts playing. Default: the clip's own in point, or 0 for a file."),
  "start": sec("Where it begins, edit seconds (the timeline's time). Default 0."),
  "end": sec("Where it ends, edit seconds. Default: as long as the video lasts, at most to the reel's end."),
  "label": ["type": "string", "maxLength": 80, "description": "The name on the timeline."],
]
private let splitFields: [String: JSON] = [
  "layout": ["type": "string", "enum": ["stack", "side"], "description": "stack: top and bottom (the default, best for 9:16); side: left and right."],
  "at": ["type": "string", "enum": ["top", "bottom", "left", "right"], "description": "The half this video fills; the reel's own picture (whatever clip plays there) fills the other. Default bottom (right for side)."],
  "ratio": ["type": "number", "minimum": 0.2, "maximum": 0.8, "description": "The top (or left) region's share of the frame: 0.5 is 50/50, 0.6 is 60/40."],
  "gap": ["type": "number", "minimum": 0, "maximum": 120, "description": "A line between the halves, px of a 1080 wide frame, 0 for none (default)."],
  "line": ["type": "string", "pattern": "^#[0-9a-fA-F]{6}$", "description": "The line's colour, default #000000."],
  "focus": focusSchema,
  "main_focus": ["type": "object", "description": "The same for the reel's own picture in its half.", "properties": focusSchema["properties"]!, "additionalProperties": false],
  "captions": ["type": "string", "enum": ["seam", "bottom", "keep"], "description": "Where the captions sit while it shows: seam on the line between the halves, bottom at the frame's bottom, keep where the caption style puts them (default)."],
  "sound": soundSchema,
]
private let keySchema: JSON = ["type": "array", "maxItems": 40, "description": "Keyframes: where the window's middle is (x, y, shares of the frame, 0 0 top left, 1 1 bottom right) at a time into the window (at, seconds), and its width (size); from each to the next it travels the whole time between them. Leave at out to spread them evenly over the window's length. Replaces the motion preset.",
  "items": ["type": "object", "properties": ["at": ["type": "number", "minimum": 0], "x": ["type": "number", "minimum": -0.5, "maximum": 1.5], "y": ["type": "number", "minimum": -0.5, "maximum": 1.5],
                                          "size": ["type": "number", "minimum": 0.05, "maximum": 1], "ease": ["type": "string", "enum": ["smooth", "linear", "in", "out"]]],
            "required": ["x", "y"], "additionalProperties": false]]
private let floatFields: [String: JSON] = [
  "shape": ["type": "string", "enum": ["1:1", "4:5", "16:9", "9:16", "3:4", "4:3", "free", "video"], "description": "The window's shape, width:height, the video cropped to fill it: 1:1 square (default), 4:5, 16:9, 9:16, 3:4, 4:3, free (give ratio), or video (the video's own shape)."],
  "ratio": ["type": "number", "minimum": 0.2, "maximum": 3, "description": "With shape free: height over width."],
  "size": ["type": "number", "minimum": 0.05, "maximum": 1, "description": "Its width, a share of the frame's width. Default 0.4."],
  "x": ["type": "number", "minimum": -0.5, "maximum": 1.5, "description": "Where its middle is across, a share of the frame's width. Default 0.5."],
  "y": ["type": "number", "minimum": -0.5, "maximum": 1.5, "description": "Where its middle is down, a share of the frame's height. Default 0.3."],
  "corner": ["type": "string", "enum": ["tl", "tr", "bl", "br"], "description": "Instead of x and y: a corner (top left, top right, bottom left, bottom right)."],
  "radius": ["type": "number", "minimum": 0, "maximum": 540, "description": "Corner radius, px of a 1080 wide frame. Default 40."],
  "border": ["type": "boolean", "description": "A thin dark border, default true."],
  "shadow": ["type": "boolean", "description": "A soft shadow, default true."],
  "focus": focusSchema,
  "keyframes": keySchema,
  "motion": ["type": "string", "enum": ["none", "drift", "corners", "path", "slide_in", "slide_out", "slide_in_out"], "description": "A motion preset: drift (wanders gently round its place), corners (hops from corner to corner every 3 s), slide_in (slides in from the left), slide_out (slides out to the right at its end), slide_in_out, path (follows keyframes), none (stays still)."],
  "ease": ["type": "string", "enum": ["smooth", "linear", "in", "out"], "description": "How each move eases: smooth (default), linear, in (slow start), out (slow end)."],
  "sound": soundSchema,
]

private func merge(_ a: [String: JSON], _ b: [String: JSON]) -> [String: JSON] { a.merging(b) { x, _ in x } }

// The window's time in the reel: start, end and in, clamped to the video and the reel.
private func span(_ i: JSON, _ v: Frames.Video, _ l: Loaded, start s0: Double? = nil, end e0: Double? = nil) throws -> (start: Double, inn: Double, out: Double, clamped: Bool) {
  let reel = l.plan.editDuration
  let start = i["start"]?.double ?? s0 ?? 0
  if start >= reel - MIN_CLIP { throw ToolError("invalid_range", "start \(start) is at or after the reel's end, \(round3(reel)) s in edit time") }
  let inn = max(0, min(v.inn, v.duration - 0.5))
  var end = i["end"]?.double ?? e0 ?? (start + (v.duration - inn))
  var clamped = false
  if end > reel { end = reel; clamped = true }
  if end - start > v.duration - inn { end = start + (v.duration - inn); clamped = true }
  if end - start < 0.5 { throw ToolError("invalid_range", "end has to be at least 0.5 s after start (and the video has to last that long from in)") }
  return (round3(start), round3(inn), round3(inn + end - start), clamped)
}

private func focusOf(_ v: JSON?) -> CropFocus? { normalizeFocus(v) }

private func applySplit(_ win: inout FaceWindow, _ i: JSON) {
  var sp = win.split ?? SplitLayout()
  if let v = i["layout"]?.string { sp.layout = v; if (v == "side") != (sp.at == "left" || sp.at == "right") { sp.at = v == "side" ? (sp.first ? "left" : "right") : (sp.first ? "top" : "bottom") } }
  if let v = i["at"]?.string {
    sp.at = v
    if ["left", "right"].contains(v) { sp.layout = "side" } else { sp.layout = "stack" }
  }
  if let v = i["ratio"]?.double { sp.ratio = v }
  if let v = i["gap"]?.double { sp.gap = v }
  if let v = i["line"]?.string { sp.line = v }
  if let v = i["main_focus"] { sp.main = focusOf(v) }
  if let v = i["captions"]?.string { sp.captions = v == "keep" ? nil : v }
  win.mode = "split"; win.split = sp
  if let v = i["focus"] { win.focus = focusOf(v) }
  win.moves = nil; win.motion = nil
}

// Shape, size, place, motion and the rest of a floating (or corner) window from a call, over what it was.
private func applyFloat(_ win: inout FaceWindow, _ i: JSON, video: CGSize, aspect: Double, len: Double, fresh: Bool) {
  let oldW = win.w
  let oldCenter = windowFrameAt(win, 0)
  var cx = oldCenter.x + oldW / 2, cy = oldCenter.y
  if let s = i["shape"]?.string {
    if s == "video" { win.ratio = nil } else if s == "free" { win.ratio = i["ratio"]?.double ?? win.ratio ?? 1 } else { win.ratio = Frames.SHAPES[s] }
  } else if let r = i["ratio"]?.double { win.ratio = r }
  if let v = i["size"]?.double { win.w = v }
  let ratio = Frames.ratioOf(win, video: video)
  if let c = i["corner"]?.string { let p = Frames.cornerCenter(c, w: win.w, ratio: ratio, aspect: aspect); cx = p.x; cy = p.y; win.corner = c }
  if let v = i["x"]?.double { cx = v; win.corner = nil }
  if let v = i["y"]?.double { cy = v; win.corner = nil }
  if let v = i["radius"]?.double { win.radius = v }
  if let v = i["border"]?.bool { win.border = v ? nil : false }
  if let v = i["shadow"]?.bool { win.shadow = v ? nil : false }
  if let v = i["focus"] { win.focus = focusOf(v) }
  win.place = nil
  let ease = i["ease"]?.string.flatMap { $0 == "smooth" ? nil : $0 }
  var keys: [Frames.Key]? = nil
  if let ks = i["keyframes"]?.array, !ks.isEmpty {
    let n = ks.count
    keys = ks.enumerated().compactMap { k, j in
      guard let x = j["x"]?.double, let y = j["y"]?.double else { return nil }
      let at = j["at"]?.double ?? (n > 1 ? len * Double(k) / Double(n - 1) : 0)
      let e = j["ease"]?.string.flatMap { $0 == "smooth" ? nil : $0 } ?? ease
      return Frames.Key(at: at, x: x, y: y, w: j["size"]?.double, ease: e)
    }
    win.motion = "path"
  } else {
    let motion = i["motion"]?.string ?? (fresh ? "none" : nil)
    // a change of place or size remakes the preset's moves round the new place; keyframes stay unless replaced
    let remake = motion ?? ((i["x"] != nil || i["y"] != nil || i["size"] != nil || i["corner"] != nil || i["shape"] != nil || i["ease"] != nil) && win.motion != nil && win.motion != "path" ? win.motion : nil)
    if let m = remake {
      keys = m == "path" || m == "none" ? [Frames.Key(at: 0, x: cx, y: cy, w: nil, ease: nil)] : Frames.preset(m, cx: cx, cy: cy, w: win.w, ratio: ratio, aspect: aspect, len: len, ease: ease)
      win.motion = m == "none" ? nil : m
    }
  }
  if let keys {
    let r = Frames.movesFrom(keys, w0: win.w)
    win.x = r.x; win.y = r.y; win.w = r.w; win.moves = r.moves.isEmpty ? nil : r.moves
  } else if win.moves == nil || i["x"] != nil || i["y"] != nil || i["corner"] != nil || i["size"] != nil {
    win.x = round3(cx - win.w / 2); win.y = round3(cy)
  }
}

private func describe(_ o: AudioOverlay, _ l: Loaded) -> [String: JSON] {
  var j: [String: JSON] = ["id": .string(o.id), "kind": .string(Frames.kind(o) ?? "voice"), "start": .number(o.start), "end": .number(round3(o.editEnd)), "in": .number(o.inn), "file": .string(o.file)]
  if let w = o.window { j["window"] = JSON.from(w); j["sound"] = .string(w.sound ?? "both") }
  return j
}

let frameTools: [ReelTool] = [
  ReelTool(name: "set_split_screen", description: "Shows another video with the reel's own picture in split screen over a time range, to try a format: for example the face talking on top and the walk through the library below. The frame is divided top and bottom (layout stack, the default, best for 9:16) or left and right (side); this video fills the half at says (default bottom), the reel's own picture (whatever clip plays there, cuts and all) fills the other, each cropped to fill its half (never letterboxed) round its focus point, with zoom. ratio sets the split (0.5 is 50/50, 0.6 gives the top 60%); gap and line draw a line between the halves. The video is a clip already in the reel (clip, from its in point or in) or a file (path). The sound stays linear: sound says the one source heard (reel by default). captions seam puts the captions on the line between the halves. It is a layer of its own (an overlay, kind split) that follows the cuts and moves with the clips, drawn the same in the preview and the export; one undo step. For example put my face video on top and the walking one below for the first 20 seconds: set_split_screen clip (the walking clip), at bottom, start 0, end 20, with the face in the reel's own picture; or clip (the face clip), at top, when the reel shows the walk there. Change it with update_split_screen, take it off with remove_split_screen, turn it into a corner or floating window with convert_window_layout.",
           inputSchema: obj(merge(merge(["project": projectArg], sourceFields), splitFields), ["project"])) { i in
    let n = try name(i)
    let l = try Store.load(n)
    guard let v = try await Frames.video(i, l) else { throw ToolError("invalid_input", "Give clip (a clip of the reel) or path (a video file) for the other half") }
    let t = try span(i, v, l)
    var win = FaceWindow(x: 0, y: 0.5, w: 1)
    win.sound = "reel"
    applySplit(&win, i)
    if let s = i["sound"]?.string { win.sound = s }
    let label = i["label"]?.string ?? "Split, \(v.label)"
    let out = try edit(i, "set_split_screen") { e, _, m in
      let r = try addAudioOverlay(e, m, file: v.file, duration: v.duration, label: label, start: t.start, inn: t.inn, out: t.out, gain: 1, window: win)
      e = r.edl; return r.info
    }
    var o = out.object ?? [:]
    if t.clamped { o["note"] = .string("end was brought in to where the video or the reel ends: \(round3(t.start + t.out - t.inn))") }
    return .object(o)
  },
  ReelTool(name: "update_split_screen", description: "Changes a split screen (set_split_screen): any of its time (start, end, in), the layout (stack or side), which half the video fills (at), the split (ratio), the line (gap, line), each half's crop (focus for its video, main_focus for the reel's own picture), the sound and where the captions sit. Only the fields given change. One undo step.",
           inputSchema: obj(merge(["project": projectArg, "id": windowRef, "start": sec("New start, edit seconds."), "end": sec("New end, edit seconds."), "in": sec("Seconds into the video where it starts."), "label": ["type": "string", "maxLength": 80]], splitFields), ["project", "id"])) { i in
    try edit(i, "update_split_screen") { e, m, main in
      let id = i["id"]!.string!
      var o = try findOverlay(e, id)
      guard var win = o.window, win.isSplit else { throw ToolError("not_split", "\(id) is not a split screen. Turn it into one with convert_window_layout to split") }
      applySplit(&win, i)
      if let s = i["sound"]?.string { win.sound = s }
      if let s = i["start"]?.double { o.start = round3(s) }
      if let s = i["in"]?.double { o.inn = round3(s) }
      let end = i["end"]?.double ?? (o.start + o.out - o.inn)
      o.out = round3(min(o.duration, o.inn + max(0.5, end - o.start)))
      let r = try updateAudioOverlay(e, main, id, start: o.start, inn: o.inn, out: o.out, gain: nil, label: i["label"]?.string, window: win)
      e = r.edl; return r.info
    }
  },
  ReelTool(name: "add_floating_window", description: "Shows another video in a window that floats over the reel's picture and can move while it plays: a square, a 4:5, 16:9 or 9:16 rectangle, or any shape (free with ratio), the video cropped to fill it round its focus point, with rounded corners (radius), an optional thin border and shadow. Place it with x and y (its middle, shares of the frame: 0.5 0.3 is the upper middle) or a corner, and size (its width, share of the frame's width). Move it with keyframes (its middle and size at times into it, easing between) or a motion preset: drift, corners (hops corner to corner), path, slide_in, slide_out, slide_in_out. The video is a clip of the reel (clip) or a file (path). The sound stays linear: sound says the one source heard (reel by default, the window silent). A layer of its own (an overlay, kind float) that follows the cuts, drawn the same in the preview and the export; one undo step. For example put my face in a small square that floats from top left to bottom right over the first 15 seconds: clip (the face clip), shape 1:1, size 0.3, start 0, end 15, keyframes [{x 0.2, y 0.15}, {x 0.8, y 0.85}]. Change it with update_floating_window, take it off with remove_floating_window.",
           inputSchema: obj(merge(merge(["project": projectArg], sourceFields), floatFields), ["project"])) { i in
    let n = try name(i)
    let l = try Store.load(n)
    guard let v = try await Frames.video(i, l) else { throw ToolError("invalid_input", "Give clip (a clip of the reel) or path (a video file) for the window") }
    let t = try span(i, v, l)
    let aspect = l.project.main.height / max(1, l.project.main.width)
    var win = FaceWindow(x: 0.3, y: 0.3, w: 0.4, ratio: 1)
    win.mode = "float"; win.sound = "reel"
    var args = i.object ?? [:]
    if args["shape"] == nil && args["ratio"] == nil { args["shape"] = "1:1" }
    applyFloat(&win, .object(args), video: v.size, aspect: aspect, len: t.out - t.inn, fresh: true)
    if let s = i["sound"]?.string { win.sound = s }
    let label = i["label"]?.string ?? "Window, \(v.label)"
    let out = try edit(i, "add_floating_window") { e, _, m in
      let r = try addAudioOverlay(e, m, file: v.file, duration: v.duration, label: label, start: t.start, inn: t.inn, out: t.out, gain: 1, window: win)
      e = r.edl; return r.info
    }
    var o = out.object ?? [:]
    if t.clamped { o["note"] = .string("end was brought in to where the video or the reel ends: \(round3(t.start + t.out - t.inn))") }
    return .object(o)
  },
  ReelTool(name: "update_floating_window", description: "Changes a floating window (add_floating_window) or a corner window: its time (start, end, in), shape, size, place (x, y or corner), corners, border, shadow, focus, how it moves (keyframes, a motion preset, ease) and its sound. Only the fields given change; a new place or size moves a preset's motion with it, and keyframes replace the motion. One undo step.",
           inputSchema: obj(merge(["project": projectArg, "id": windowRef, "start": sec("New start, edit seconds."), "end": sec("New end, edit seconds."), "in": sec("Seconds into the video where it starts."), "label": ["type": "string", "maxLength": 80]], floatFields), ["project", "id"])) { i in
    let n = try name(i)
    let l = try Store.load(n)
    let id = i["id"]!.string!
    guard let cur = l.project.edits.audioOverlays?.first(where: { $0.id == id }) else { throw ToolError("not_found", "No overlay \(id)") }
    guard let w0 = cur.window, w0.mode == "float" || w0.mode == "pip" || w0.mode == nil else { throw ToolError("not_floating", "\(id) is a split screen. Turn it into a floating window with convert_window_layout to float") }
    let size = await Frames.videoSize(cur, l)
    let aspect = l.project.main.height / max(1, l.project.main.width)
    return try edit(i, "update_floating_window") { e, _, main in
      var o = try findOverlay(e, id)
      if let s = i["start"]?.double { o.start = round3(s) }
      if let s = i["in"]?.double { o.inn = round3(s) }
      let end = i["end"]?.double ?? (o.start + o.out - o.inn)
      o.out = round3(min(o.duration, o.inn + max(0.5, end - o.start)))
      var win = o.window ?? w0
      if win.mode == nil || i["keyframes"] != nil || i["motion"] != nil { win.mode = "float" }
      applyFloat(&win, i, video: size, aspect: aspect, len: o.out - o.inn, fresh: false)
      if win.mode == "pip" && (win.moves != nil) { win.mode = "float" }
      if let s = i["sound"]?.string { win.sound = s }
      let r = try updateAudioOverlay(e, main, id, start: o.start, inn: o.inn, out: o.out, gain: nil, label: i["label"]?.string, window: win)
      e = r.edl; return r.info
    }
  },
  ReelTool(name: "convert_window_layout", description: "Turns a split screen, a corner window (picture in picture) or a floating window into another of them, keeping its video, its time, its crop and its sound: to split (the halves, at and ratio as for set_split_screen), pip (a small window in a corner, default bottom right, size default 0.34) or float (a floating window, default a square 0.4 wide at the upper middle; motion as for add_floating_window). One undo step.",
           inputSchema: obj(["project": projectArg, "id": windowRef, "to": ["type": "string", "enum": ["split", "pip", "float"]],
                             "at": splitFields["at"]!, "layout": splitFields["layout"]!, "ratio": ["type": "number", "minimum": 0.2, "maximum": 0.8, "description": "For split: the top (or left) region's share."],
                             "corner": floatFields["corner"]!, "size": floatFields["size"]!, "shape": floatFields["shape"]!, "motion": floatFields["motion"]!], ["project", "id", "to"])) { i in
    let n = try name(i)
    let l = try Store.load(n)
    let id = i["id"]!.string!
    guard let cur = l.project.edits.audioOverlays?.first(where: { $0.id == id }), cur.window != nil else { throw ToolError("not_found", "No window \(id): give the id of a split screen, a corner or a floating window") }
    let size = await Frames.videoSize(cur, l)
    let aspect = l.project.main.height / max(1, l.project.main.width)
    let to = i["to"]!.string!
    return try edit(i, "convert_window_layout") { e, _, main in
      let o = try findOverlay(e, id)
      var win = o.window!
      let keep = (focus: win.focus, sound: win.sound ?? "reel")
      switch to {
      case "split":
        var args = i.object ?? [:]; args.removeValue(forKey: "size")
        win = FaceWindow(x: 0, y: 0.5, w: 1); applySplit(&win, .object(args))
      case "pip":
        let w = i["size"]?.double ?? 0.34
        win = FaceWindow(x: 0, y: 0, w: w, ratio: nil); win.mode = "pip"
        var args: [String: JSON] = ["corner": .string(i["corner"]?.string ?? "br"), "size": .number(w), "shape": .string(i["shape"]?.string ?? "video")]
        args["motion"] = "none"
        applyFloat(&win, .object(args), video: size, aspect: aspect, len: o.out - o.inn, fresh: true)
        win.motion = nil
      default:
        win = FaceWindow(x: 0.3, y: 0.3, w: 0.4, ratio: 1); win.mode = "float"
        var args: [String: JSON] = ["size": .number(i["size"]?.double ?? 0.4), "shape": .string(i["shape"]?.string ?? "1:1"), "motion": .string(i["motion"]?.string ?? "none")]
        if let c = i["corner"]?.string { args["corner"] = .string(c) } else { args["x"] = 0.5; args["y"] = 0.3 }
        applyFloat(&win, .object(args), video: size, aspect: aspect, len: o.out - o.inn, fresh: true)
      }
      win.focus = keep.focus; win.sound = keep.sound
      let r = try updateAudioOverlay(e, main, id, start: nil, inn: nil, out: nil, gain: nil, label: nil, window: win)
      e = r.edl
      var info = r.info; info["kind"] = .string(to)
      return info
    }
  },
  ReelTool(name: "remove_split_screen", description: "Takes a split screen off the reel (the reel's own picture fills the frame again there, and its sound comes back). Also takes off a corner or floating window. One undo step.",
           inputSchema: obj(["project": projectArg, "id": windowRef], ["project", "id"])) { i in
    try edit(i, "remove_split_screen") { e, _, m in let r = try deleteAudioOverlay(e, m, i["id"]!.string!); e = r.edl; return r.info }
  },
  ReelTool(name: "remove_floating_window", description: "Takes a floating or corner window off the reel. Also takes off a split screen. One undo step.",
           inputSchema: obj(["project": projectArg, "id": windowRef], ["project", "id"])) { i in
    try edit(i, "remove_floating_window") { e, _, m in let r = try deleteAudioOverlay(e, m, i["id"]!.string!); e = r.edl; return r.info }
  },
  ReelTool(name: "list_windows", description: "Lists the reel's split screens, corner windows and floating windows (and the older face windows): each one's id, kind, time, video, window (its layout, shape, place, moves and crop) and sound.",
           inputSchema: obj(["project": projectArg], ["project"])) { i in
    let l = try Store.load(try name(i))
    return ["windows": .array((l.project.edits.audioOverlays ?? []).filter { $0.window != nil }.map { .object(describe($0, l)) })]
  },
]
