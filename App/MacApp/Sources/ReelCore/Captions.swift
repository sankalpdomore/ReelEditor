// Captions and text layers (Sankalp, 2 Nov 2026), brought over from the ContentApp reel editor's captions and title
// style (lib/reel-style.ts) and made agentic. One text style, TextStyle, dresses both: the font (any family on this Mac,
// Advercase and Inter bundled), its weight, italic, size, letter spacing, line height and case; the fill, an outline and a
// shadow; a box behind the line or behind the word being spoken; where it sits and how wide a line may run. Sizes and
// places are px of the 1080 by 1920 frame (1920 by 1080 for a landscape video), x from the frame's centre and y the middle
// of the text down from the top, as on the web.
//
// The captions take the project's own style (captionStyle in its file) over the default for new projects (settings.json)
// over the built in look, the web editor's: Advercase Bold 95 px in white with a black outline, the spoken word in a black
// box, three words a line at 1490 px down. They can be hidden over stretches of the reel (captionHides, edit seconds),
// and a stretch can say other words than were spoken there (captionRewrites), the sound untouched.
// A text layer is an animation of kind text on the Animation layer: its own words in the same style, at its own place,
// for a part of the reel or all of it, coming in and going out with a motion of its own.
//
// Each caption line is drawn as one picture per state (the line, or the line with word k spoken), and the export shows
// them in turn; the preview draws the picture for the playhead from the same function, so both look the same.
import AppKit
import CoreImage
import CoreText
import QuartzCore

public struct TextStyle: Codable, Equatable, Sendable {
  public var font: String? = nil // a font family on this Mac, Advercase or Inter for example
  public var weight: Int? = nil // 100 to 900, 400 regular and 700 bold
  public var italic: Bool? = nil
  public var size: Double? = nil // px of the frame
  public var letterSpacing: Double? = nil // px added between letters, below 0 tighter
  public var lineHeight: Double? = nil // times the size, for text on more than one line
  public var uppercase: Bool? = nil
  public var color: String? = nil // #rrggbb
  public var strokeWidth: Double? = nil // the outline, px, 0 for none
  public var strokeColor: String? = nil
  public var shadow: Double? = nil // the shadow's blur, px, 0 for none
  public var shadowColor: String? = nil
  public var box: String? = nil // none, line (behind the whole line) or word (behind the word being spoken)
  public var boxColor: String? = nil
  public var boxOpacity: Double? = nil // 0 to 1
  public var boxPadX: Double? = nil
  public var boxPadY: Double? = nil
  public var boxRadius: Double? = nil
  public var x: Double? = nil // the middle, px from the frame's centre, minus is left
  public var y: Double? = nil // the middle, px down from the top
  public var maxWidth: Double? = nil // a line breaks before it runs wider
  public var align: String? = nil // left, center or right, for text on more than one line
  // Captions only.
  public var maxWords: Int? = nil // and before it holds more words
  public var highlight: String? = nil // the colour of the word being spoken; none keeps it the text's colour
  public var animation: String? = nil // how each line comes in: none, pop, fade or rise
  // Brought over from Subtle's caption styles (github.com/0xpratzyy/subtle, MIT; Sankalp, 2 Dec 2026). Captions only.
  public var lowercase: Bool? = nil // every letter small, the quiet lowercase look
  public var upcoming: String? = nil // the colour of the words not spoken yet; none keeps the text's colour
  public var upcomingOpacity: Double? = nil // how much of them shows, 0 to 1: 0 builds the line word by word
  public var spoken: String? = nil // the colour of the words already spoken; none keeps the text's colour
  public var activeScale: Double? = nil // the word being spoken drawn this much larger, 1 to 1.5
  public var emphasis: String? = nil // which words get the highlight look by themselves: off, auto or numbers; nil is the ones picked by hand only
  public var emphasisColor: String? = nil // the highlighted word's colour
  public var emphasisFont: String? = nil // its font family, the text's when left out
  public var emphasisWeight: Int? = nil
  public var emphasisItalic: Bool? = nil
  public var emphasisScale: Double? = nil // its size, times the text's
  public var numbers: Bool? = nil // spoken numbers written as figures: five thousand dollars is $5,000
  public var behind: Bool? = nil // the highlighted word giant behind the speaker, cut out with Apple Vision
  public var behindFont: String? = nil
  public var behindWeight: Int? = nil
  public var behindItalic: Bool? = nil
  public var behindColor: String? = nil
  public var behindY: Double? = nil // the giant word's middle, px down from the top
  public var behindWidth: Double? = nil // the widest it runs, px
  public var behindMaxSize: Double? = nil // its largest font size, px
  public var behindHollow: Bool? = nil // drawn as an outline only
  public var behindFront: Bool? = nil // the word stays in the line in front too
  // Subtle's footage passes and letter motions (Sankalp, 2 Dec 2026). Captions only.
  public var splitAtCuts: Bool? = nil // a line never runs across a hard cut; nil is on
  public var legibility: String? = nil // the help a line gets on busy or bright footage: auto, halo, scrim, stroke, plate or off; nil is auto
  public var avoidFace: Bool? = nil // a line moves up or down off faces and hands
  public var avoidRange: Double? = nil // how far it may move either way, px
  public var letters: String? = nil // none, flip (each letter flips in), type (typed with a cursor) or rise (the giant word climbs out from behind)
  public init() {}

  public static let KEYS = ["font", "weight", "italic", "size", "letterSpacing", "lineHeight", "uppercase", "color", "strokeWidth", "strokeColor",
                            "shadow", "shadowColor", "box", "boxColor", "boxOpacity", "boxPadX", "boxPadY", "boxRadius", "x", "y", "maxWidth",
                            "align", "maxWords", "highlight", "animation", "lowercase", "upcoming", "upcomingOpacity", "spoken", "activeScale",
                            "emphasis", "emphasisColor", "emphasisFont", "emphasisWeight", "emphasisItalic", "emphasisScale", "numbers",
                            "behind", "behindFont", "behindWeight", "behindItalic", "behindColor", "behindY", "behindWidth", "behindMaxSize",
                            "behindHollow", "behindFront", "splitAtCuts", "legibility", "avoidFace", "avoidRange", "letters"]
  static let NONE_COLOURS = ["highlight", "upcoming", "spoken"] // may be none

  // This style with every field `over` sets laid on top.
  public func merged(_ over: TextStyle?) -> TextStyle {
    guard let over, let a = try? JSONSerialization.jsonObject(with: JSONEncoder().encode(self)) as? [String: Any],
          let b = try? JSONSerialization.jsonObject(with: JSONEncoder().encode(over)) as? [String: Any],
          let d = try? JSONSerialization.data(withJSONObject: a.merging(b) { _, n in n }) else { return self }
    return (try? JSONDecoder().decode(TextStyle.self, from: d)) ?? self
  }

  // The fields a tool call gives, laid on this style: a value sets a field, null clears it back to the default.
  public mutating func apply(_ i: JSON) throws {
    guard var o = try? JSONSerialization.jsonObject(with: JSONEncoder().encode(self)) as? [String: Any] else { return }
    for k in Self.KEYS {
      guard let v = i[k] else { continue }
      if case .null = v { o[k] = nil; continue }
      switch v {
      case .string(let s): o[k] = s
      case .number(let n): o[k] = ["weight", "maxWords", "emphasisWeight", "behindWeight"].contains(k) ? Int(n.rounded()) : n
      case .bool(let b): o[k] = b
      default: break
      }
    }
    for k in ["color", "strokeColor", "shadowColor", "boxColor", "highlight", "upcoming", "spoken", "emphasisColor", "behindColor"] {
      if let s = o[k] as? String, (!Self.NONE_COLOURS.contains(k) || s != "none") && (!Captions.AUTO_COLOURS.contains(k) || s != "auto") { o[k] = try Captions.hex(s, k) }
    }
    let d = try JSONSerialization.data(withJSONObject: o)
    self = try JSONDecoder().decode(TextStyle.self, from: d)
  }
}

// A stretch of the reel where the captions do not show, in edit seconds.
public struct CaptionHide: Codable, Equatable, Sendable {
  public var id: String
  public var start: Double
  public var end: Double
  public init(id: String, start: Double, end: Double) { self.id = id; self.start = start; self.end = end }
}

// A stretch of the reel whose captions say `text` in place of the words spoken there, in edit seconds (edit_caption).
public struct CaptionRewrite: Codable, Equatable, Sendable {
  public var id: String
  public var start: Double
  public var end: Double
  public var text: String
  public init(id: String, start: Double, end: Double, text: String) { self.id = id; self.start = start; self.end = end; self.text = text }
}

// Words whose captions get the highlight look (Subtle's smart highlights, Sankalp, 2 Dec 2026), or never get it (on
// false), in edit seconds: picked by hand in the transcript or by Claude with a reason (highlight_caption_words).
public struct CaptionEmphasis: Codable, Equatable, Sendable {
  public var id: String
  public var start: Double
  public var end: Double
  public var on: Bool
  public var reason: String? = nil
  public init(id: String, start: Double, end: Double, on: Bool, reason: String? = nil) { self.id = id; self.start = start; self.end = end; self.on = on; self.reason = reason }
}

public enum Captions {
  // ------------------------------------------------------------------------------------------------------------------
  // The looks

  // The web editor's caption look (DEFAULT_STYLE in lib/reel-style.ts), on a portrait or a landscape frame.
  public static func builtIn(landscape: Bool) -> TextStyle {
    var s = TextStyle()
    s.font = "Advercase"; s.weight = 700; s.italic = false; s.size = landscape ? 72 : 95; s.letterSpacing = 0; s.lineHeight = 1.1
    s.uppercase = false; s.color = "#ffffff"; s.strokeWidth = 7; s.strokeColor = "#000000"; s.shadow = 0; s.shadowColor = "#000000"
    s.box = "word"; s.boxColor = "#000000"; s.boxOpacity = 1; s.boxPadX = 16; s.boxPadY = 10; s.boxRadius = 18
    s.x = 0; s.y = landscape ? 900 : 1490; s.maxWidth = landscape ? 1200 : 900; s.align = "center"
    s.maxWords = 3; s.highlight = "none"; s.animation = "none"
    return s
  }

  // A text layer's look before its own: the caption font, larger, in the middle of the frame, with no box.
  public static func textBuiltIn(landscape: Bool) -> TextStyle {
    var s = builtIn(landscape: landscape)
    s.size = landscape ? 80 : 90; s.strokeWidth = 6; s.box = "none"; s.boxColor = "#000000"; s.boxOpacity = 0.8
    s.y = landscape ? 540 : 960; s.maxWidth = landscape ? 1600 : 900; s.maxWords = nil; s.highlight = nil; s.animation = nil
    return s
  }

  static var settingsURL: URL { Store.root.appendingPathComponent("settings.json") }
  static func settings() -> [String: Any] { (try? JSONSerialization.jsonObject(with: Data(contentsOf: settingsURL)) as? [String: Any]) ?? [:] }
  static func key(_ landscape: Bool) -> String { landscape ? "captionStyleLandscape" : "captionStyle" }

  // The caption style saved for new projects, the fields set on it only.
  public static func savedDefault(landscape: Bool) -> TextStyle? {
    guard let o = settings()[key(landscape)], let d = try? JSONSerialization.data(withJSONObject: o) else { return nil }
    return try? JSONDecoder().decode(TextStyle.self, from: d)
  }

  // Saves a project's caption style as the one new projects start from (nil clears it). The other settings are kept.
  public static func saveDefault(_ style: TextStyle?, landscape: Bool) throws {
    var s = settings()
    if let style, let o = try JSONSerialization.jsonObject(with: JSONEncoder().encode(style)) as? [String: Any], !o.isEmpty { s[key(landscape)] = o } else { s[key(landscape)] = nil }
    try FileManager.default.createDirectory(at: Store.root, withIntermediateDirectories: true)
    try JSONSerialization.data(withJSONObject: s, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]).write(to: settingsURL, options: .atomic)
  }

  // The style the project's captions are drawn in: the built in look, the saved default, then the project's own; a
  // position set with set_caption_position before styles existed counts as the project's own place.
  public static func style(_ edl: Edl, landscape: Bool) -> TextStyle {
    var s = builtIn(landscape: landscape).merged(savedDefault(landscape: landscape))
    if let p = edl.captionPos { s.x = p.x; s.y = p.y }
    return s.merged(edl.captionStyle)
  }

  public static func textStyle(_ a: ReelAnimation, landscape: Bool) -> TextStyle { textBuiltIn(landscape: landscape).merged(a.style) }

  static func hex(_ s: String, _ field: String) throws -> String {
    var h = s.trimmingCharacters(in: .whitespaces).lowercased()
    if !h.hasPrefix("#") { h = "#" + h }
    if h.count == 4 { h = "#" + h.dropFirst().map { "\($0)\($0)" }.joined() }
    guard h.count == 7, UInt32(h.dropFirst(), radix: 16) != nil else { throw ToolError("invalid_input", "\(field) has to be a colour like #ffcc00") }
    return h
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Fonts

  // Advercase and Inter ship in Resources/Fonts; the app and reel-mcp both register them once, so an export from either
  // draws the same letters.
  nonisolated(unsafe) static var registered = false
  static let fontLock = NSLock()
  public static func registerFonts() {
    fontLock.lock(); defer { fontLock.unlock() }
    guard !registered else { return }
    registered = true
    let exe = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath().deletingLastPathComponent()
    let dirs = [Bundle.main.resourceURL?.appendingPathComponent("Fonts"), exe.appendingPathComponent("../Resources/Fonts").standardized,
                URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../Resources/Fonts").standardized]
    guard let dir = dirs.compactMap({ $0 }).first(where: { FileManager.default.fileExists(atPath: $0.path) }),
          let files = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) else { return }
    for f in files where ["otf", "ttf"].contains(f.pathExtension) && !f.lastPathComponent.hasPrefix("Phosphor") {
      CTFontManagerRegisterFontsForURL(f as CFURL, .process, nil)
    }
  }

  // Every font family that can be used, the bundled ones first.
  public static func families() -> [String] {
    registerFonts()
    let all = NSFontManager.shared.availableFontFamilies.filter { !$0.hasPrefix(".") && !$0.hasPrefix("Phosphor") }
    return ["Advercase", "Inter"].filter(all.contains) + all.filter { $0 != "Advercase" && $0 != "Inter" }.sorted()
  }

  // The font of a style at a size in points: its family at the nearest weight and italic, else the system font.
  public static func font(_ s: TextStyle, size: CGFloat) -> NSFont {
    registerFonts()
    let w = s.weight ?? 700
    let manager = [100: 2, 200: 3, 300: 4, 400: 5, 500: 6, 600: 8, 700: 9, 800: 10, 900: 11][(min(900, max(100, w)) / 100) * 100] ?? 5
    let family = s.font ?? "Advercase"
    if let f = NSFontManager.shared.font(withFamily: family, traits: s.italic == true ? .italicFontMask : [], weight: manager, size: size) { return f }
    if let f = NSFontManager.shared.font(withFamily: family, traits: [], weight: manager, size: size) { return f }
    if let f = NSFont(name: family, size: size) { return f }
    let sys: NSFont.Weight = w >= 900 ? .black : w >= 800 ? .heavy : w >= 700 ? .bold : w >= 600 ? .semibold : w >= 500 ? .medium : w >= 300 ? .regular : .light
    return NSFont.systemFont(ofSize: size, weight: sys)
  }

  // ------------------------------------------------------------------------------------------------------------------
  // The caption lines

  public struct LineWord: Sendable, Equatable {
    public var w: String; public var s: Double; public var e: Double
    public var em = false // drawn in the highlight look (emphasis), and giant behind the speaker with behind on
    public init(w: String, s: Double, e: Double, em: Bool = false) { self.w = w; self.s = s; self.e = e; self.em = em }
  }
  public struct Line: Sendable, Equatable {
    public var s: Double // output seconds, after the speed
    public var e: Double
    public var words: [LineWord]
    public var text: String { words.map(\.w).joined(separator: " ") }
    public init(s: Double, e: Double, words: [LineWord]) { self.s = s; self.e = e; self.words = words }
  }

  // The frame's px in points of a render of `size`.
  public static func unit(_ size: CGSize) -> CGFloat { size.width / (size.width > size.height ? 1920 : 1080) }

  // The hidden stretches in output seconds after the speed.
  public static func hiddenOutput(_ edl: Edl, _ plan: Plan, speed: Double) -> [Range] {
    (edl.captionHides ?? []).map { Range(s: outputOf(plan, $0.start) / speed, e: outputOf(plan, $0.end) / speed) }.filter { $0.e > $0.s + 0.001 }
  }

  // The words that stay, outside the hidden stretches and fitted to the voice, in lines: a line ends after a pause of half a second, at the end
  // of a sentence or a comma, at the style's word limit, or before it would run wider than its widest line. A line stays
  // up until the next one when the gap is short. Output seconds after speed.
  // `cuts` (output seconds) are the hard cuts the lines keep to (CaptionFit): a line breaks at one, a lone short word a
  // break leaves joins the line next to it in the same shot when there is room, and no line is held across one.
  public static func lines(_ l: Loaded, _ plan: Plan, speed: Double, style s: TextStyle, frame: CGSize, cuts: [Double] = []) -> [Line] {
    let k = unit(frame)
    let font = font(s, size: CGFloat(s.size ?? 95) * k)
    let maxW = CGFloat(s.maxWidth ?? 900) * k, maxWords = max(1, s.maxWords ?? 3)
    let hides = hiddenOutput(l.project.edits, plan, speed: speed)
    let space = wordWidth(" ", font, s, k)
    var out: [Line] = []
    var cur: [LineWord] = [], width: CGFloat = 0, segment = -1
    func flush() { if let f = cur.first, let z = cur.last { out.append(Line(s: f.s, e: z.e, words: cur)) }; cur = []; width = 0 }
    // Each word fitted to where its voice is, so a caption shows only while it is heard (Voice.swift).
    let heard = Voice.captionWords(l)
    var spoken = outputWords(plan, l.project.edits, heard.words, heard.extra, captions: true)
    // Spoken numbers as figures, one token each, so an amount is never split across two lines (Subtle).
    if s.numbers == true { spoken = SpokenNumbers.merge(spoken.map { (w: $0.w, s: $0.s, e: $0.e) }).map { Word(w: $0.w, s: $0.s, e: $0.e) } }
    for w in spoken {
      let ws = w.s / speed, we = w.e / speed, mid = (ws + we) / 2
      if hides.contains(where: { mid >= $0.s && mid < $0.e }) { continue }
      let seg = hides.filter { $0.e <= mid }.count
      let text = s.uppercase == true ? w.w.uppercased() : s.lowercase == true ? w.w.lowercased() : w.w
      let ww = wordWidth(text, font, s, k)
      if let last = cur.last, ws - last.e > 0.5 / speed || seg != segment || width + space + ww > maxW || cuts.contains(where: { $0 > (last.s + last.e) / 2 && $0 <= mid }) { flush() }
      segment = seg
      width = cur.isEmpty ? ww : width + space + ww
      cur.append(LineWord(w: text, s: ws, e: we))
      if cur.count >= maxWords || w.w.last.map({ ".?!,".contains($0) }) == true { flush() }
    }
    flush()
    if !cuts.isEmpty { keepToCuts(&out, cuts, maxWords: maxWords, maxW: maxW, width: { ws in ws.reduce(0) { $0 + wordWidth($1.w, font, s, k) } + space * CGFloat(max(0, ws.count - 1)) }) }
    markEmphasis(&out, l.project.edits, plan, speed: speed, style: s)
    for i in out.indices.dropLast() where out[i + 1].s - out[i].e < 0.4 {
      let gap = Range(s: out[i].e, e: out[i + 1].s)
      if !hides.contains(where: { $0.s < gap.e && $0.e > gap.s }) { out[i].e = cuts.first { $0 > out[i].e && $0 < out[i + 1].s } ?? out[i + 1].s }
    }
    return out
  }

  // Subtle's split_pages and clamp_pages: a lone short word that a cut broke off joins the line beside it in the same shot
  // when that line has room and no sentence ends between them, and each line starts and ends inside its own shot.
  static func keepToCuts(_ out: inout [Line], _ cuts: [Double], maxWords: Int, maxW: CGFloat, width: ([LineWord]) -> CGFloat) {
    func shot(_ w: LineWord) -> Int { let m = (w.s + w.e) / 2; return cuts.filter { $0 <= m }.count }
    func tiny(_ l: Line) -> Bool { l.words.count == 1 && (l.words[0].e - l.words[0].s < 0.33 || l.words[0].w.count <= 3) }
    func fits(_ a: [LineWord], _ b: [LineWord]) -> Bool { a.count + b.count <= maxWords + 1 && width(a + b) <= maxW }
    func ends(_ l: Line) -> Bool { l.words.last?.w.last.map { ".?!".contains($0) } ?? false }
    var i = 0
    while i < out.count {
      let l = out[i]
      if tiny(l) {
        let sh = shot(l.words[0])
        let cutBefore = i > 0 && shot(out[i - 1].words.last!) != sh, cutAfter = i + 1 < out.count && shot(out[i + 1].words[0]) != sh
        if cutBefore || cutAfter {
          if i > 0, !cutBefore, !ends(out[i - 1]), l.s - out[i - 1].e <= 0.5, fits(out[i - 1].words, l.words) {
            out[i - 1].words += l.words; out[i - 1].e = l.e; out.remove(at: i); continue
          }
          if i + 1 < out.count, !cutAfter, !ends(l), out[i + 1].s - l.e <= 0.5, fits(l.words, out[i + 1].words) {
            out[i + 1].words = l.words + out[i + 1].words; out[i + 1].s = l.s; out.remove(at: i); continue
          }
        }
      }
      i += 1
    }
    for i in out.indices {
      let first = out[i].words[0], last = out[i].words[out[i].words.count - 1]
      if let c = cuts.first(where: { $0 > out[i].s && $0 <= (first.s + first.e) / 2 }) { out[i].s = c }
      if let c = cuts.first(where: { $0 >= (last.s + last.e) / 2 && $0 < out[i].e }) { out[i].e = c }
    }
  }

  // Which words get the highlight look: the style's own picks (Emphasis, Subtle's rules) and those picked by hand or by
  // Claude, minus the ones kept from it. emphasis off turns every one off; with behind on and no choice made, auto.
  static func markEmphasis(_ lines: inout [Line], _ edl: Edl, _ plan: Plan, speed: Double, style s: TextStyle) {
    let mode = s.emphasis ?? (s.behind == true ? "auto" : nil)
    if mode == "off" { return }
    if mode == "auto" || mode == "numbers" {
      let picks = Emphasis.pick(lines.map { $0.words.map(\.w) }, mode: mode!)
      for (i, p) in picks.enumerated() where i < lines.count { for k in p where k < lines[i].words.count { lines[i].words[k].em = true } }
    }
    for r in edl.captionEmphasis ?? [] {
      let a = outputOf(plan, r.start) / speed, b = outputOf(plan, r.end) / speed
      for i in lines.indices { for k in lines[i].words.indices { let m = (lines[i].words[k].s + lines[i].words[k].e) / 2; if m >= a && m < b { lines[i].words[k].em = r.on } } }
    }
  }

  static func attributes(_ font: NSFont, _ s: TextStyle, _ k: CGFloat, fill: NSColor) -> [NSAttributedString.Key: Any] {
    [.font: font, .foregroundColor: fill, .kern: CGFloat(s.letterSpacing ?? 0) * k]
  }

  static func wordWidth(_ text: String, _ font: NSFont, _ s: TextStyle, _ k: CGFloat) -> CGFloat {
    ceil(NSAttributedString(string: text, attributes: attributes(font, s, k, fill: .white)).size().width)
  }

  static func ns(_ hex: String?, _ fallback: String, alpha: Double = 1) -> NSColor {
    (NSColor(cgColor: color(hex, fallback)) ?? .white).withAlphaComponent(CGFloat(alpha))
  }

  // Where the middle of the text sits, in the layer's bottom left space of a frame of `size`.
  public static func center(_ s: TextStyle, frame size: CGSize) -> CGPoint {
    let k = unit(size)
    return CGPoint(x: size.width / 2 + CGFloat(s.x ?? 0) * k, y: size.height - CGFloat(s.y ?? 960) * k)
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Drawing

  // Draws a run of text at a point (its baseline origin) with the style's outline, shadow and fill.
  static func drawText(_ text: String, at p: CGPoint, _ font: NSFont, _ s: TextStyle, _ k: CGFloat, fill: NSColor, in ctx: CGContext) {
    let stroke = CGFloat(s.strokeWidth ?? 0) * k
    let shadow = CGFloat(s.shadow ?? 0) * k
    var attr = attributes(font, s, k, fill: fill)
    ctx.saveGState()
    if shadow > 0 { ctx.setShadow(offset: .zero, blur: shadow, color: ns(s.shadowColor, "#000000", alpha: 0.9).cgColor) }
    if stroke > 0 {
      // The outline is drawn first at twice its width, then the fill over it, so the outline shows outside the letters only.
      var o = attr
      o[.strokeColor] = ns(s.strokeColor, "#000000")
      o[.strokeWidth] = stroke * 2 / font.pointSize * 100
      NSAttributedString(string: text, attributes: o).draw(at: p)
      ctx.setShadow(offset: .zero, blur: 0, color: nil)
    }
    attr[.foregroundColor] = fill
    NSAttributedString(string: text, attributes: attr).draw(at: p)
    ctx.restoreGState()
  }

  static func bitmap(_ size: CGSize, scale: CGFloat, _ draw: (CGContext) -> Void) -> CGImage? {
    let w = max(1, Int(ceil(size.width * scale))), h = max(1, Int(ceil(size.height * scale)))
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    ctx.scaleBy(x: scale, y: scale)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
    draw(ctx)
    NSGraphicsContext.restoreGraphicsState()
    return ctx.makeImage()
  }

  // The font of a highlighted word: the highlight's family, weight and italic over the text's, at its scale.
  static func emphasisFont(_ s: TextStyle, size: CGFloat) -> NSFont {
    var e = s
    if let f = s.emphasisFont { e.font = f }
    if let w = s.emphasisWeight { e.weight = w }
    if let i = s.emphasisItalic { e.italic = i }
    return font(e, size: size * CGFloat(s.emphasisScale ?? 1))
  }

  // Whether a highlighted word leaves the line in front, drawn giant behind the speaker instead.
  public static func goesBehind(_ s: TextStyle) -> Bool { s.behind == true && s.behindFront != true }

  // A caption line as a picture, with word `active` spoken (its box or its highlight) or none: the picture and its size in
  // points of a frame of `frame`, drawn at `scale` pixels a point. Its middle goes at center(style).
  public static func lineImage(_ line: Line, active: Int?, style s: TextStyle, frame: CGSize, scale: CGFloat) -> (image: CGImage, size: CGSize)? {
    linePicture(line, active: active, style: s, frame: frame, scale: scale).map { ($0.image, $0.size) }
  }

  // A line's picture, where its middle goes (the layer's bottom left space of the frame) and the band behind it when the
  // help it gets is a band.
  public struct LinePicture {
    public var image: CGImage
    public var size: CGSize
    public var center: CGPoint
    public var scrim: (image: CGImage, size: CGSize, center: CGPoint)?
  }

  // Where a line's middle goes: the style's place, or where it moved to off a face or a hand.
  public static func lineCenter(_ s: TextStyle, fit: CaptionFit, frame: CGSize) -> CGPoint {
    let c = center(s, frame: frame)
    guard let y = fit.y else { return c }
    return CGPoint(x: c.x, y: frame.height - CGFloat(y) * unit(frame))
  }

  // Each word has its own look (Subtle's styles, Sankalp, 2 Dec 2026): a highlighted word its own font, size and colour,
  // the words not spoken yet dimmed or hidden, the spoken ones their own colour and the one being spoken larger; all sit
  // on one baseline. With behind on, a highlighted word is left out here and drawn giant behind the speaker.
  // `fit` and `mode` give the help the line gets to read on its footage (CaptionFit): a soft shadow round the letters, a
  // band behind the line, a thin outline or a darker box. With `at` (output seconds) and letters set, the line is drawn as
  // it is at that moment, its letters flipping in or typed (drawn frame by frame by ReelCompositor).
  public static func linePicture(_ line: Line, active: Int?, style s0: TextStyle, frame: CGSize, scale: CGFloat, fit: CaptionFit = CaptionFit(), mode: String = "none",
                                 shade: String = "#000000", at t: Double? = nil) -> LinePicture? {
    var s = s0
    let k = unit(frame)
    let px1080 = frame.height / 1080 // Subtle's px, of a 1080 high frame, in points of this one
    let help = mode == "none" ? 0 : CGFloat(max(0, min(1, fit.boost)))
    if help > 0 && mode == "stroke" && (s.strokeWidth ?? 0) < 0.5 { s.strokeWidth = Double((0.7 + 1.5 * help) * px1080 / k); s.strokeColor = shade }
    if help > 0 && mode == "plate" && (s.box ?? "none") != "none" {
      s.boxColor = mixHex(s.boxColor ?? "#000000", shade, Double(0.55 * help)); s.boxOpacity = min(0.92, (s.boxOpacity ?? 1) + 0.32 * Double(help))
    }
    let halo = mode == "halo" ? help : 0
    let letters = t != nil && ["flip", "type"].contains(s.letters ?? "none") ? s.letters : nil
    let base = font(s, size: CGFloat(s.size ?? 95) * k)
    let behind = goesBehind(s)
    let shown = line.words.indices.filter { !(behind && line.words[$0].em) }
    guard !shown.isEmpty else { return nil }
    let activeScale = CGFloat(max(1, min(1.6, s.activeScale ?? 1)))
    func fontOf(_ i: Int) -> NSFont {
      let f = line.words[i].em ? emphasisFont(s, size: base.pointSize) : base
      return i == active && activeScale > 1.001 ? NSFontManager.shared.convert(f, toSize: f.pointSize * activeScale) : f
    }
    let fonts = Dictionary(uniqueKeysWithValues: shown.map { ($0, fontOf($0)) })
    let widths = Dictionary(uniqueKeysWithValues: shown.map { ($0, wordWidth(line.words[$0].w, fonts[$0]!, s, k)) })
    let space = wordWidth(" ", base, s, k)
    let textW = shown.reduce(0) { $0 + widths[$1]! } + space * CGFloat(max(0, shown.count - 1))
    // Where the letters really sit, measured from each font's own ink (Sankalp, 2 Nov 2026: the tops of Advercase were cut
    // off and the word box sat below the word, as a font's ascender and leading do not say where its letters are).
    let inks = shown.map { inkExtent(fonts[$0]!, s, k) }
    let ink = (bottom: inks.map(\.bottom).min() ?? 0, top: inks.map(\.top).max() ?? 0)
    let baseInk = inkExtent(base, s, k)
    let textH = ink.top - ink.bottom
    let box = s.box ?? "none"
    let padX = CGFloat(s.boxPadX ?? 16) * k, padY = CGFloat(s.boxPadY ?? 10) * k
    let stroke = CGFloat(s.strokeWidth ?? 0) * k, shadow = CGFloat(s.shadow ?? 0) * k
    let haloPad = halo > 0 ? 21 * px1080 : 0
    let typeRoom = letters == "type" ? wordWidth("0", base, s, k) * 1.1 : 0 // the cursor after the last letter
    let mx = max(box == "none" ? 0 : padX, stroke) + max(shadow, haloPad) + typeRoom + 2, my = max(box == "none" ? 0 : padY, stroke) + max(shadow, haloPad) + 2
    let size = CGSize(width: ceil(textW + mx * 2), height: ceil(textH + my * 2))
    let baseline = my - ink.bottom // the point the text is drawn at, so its ink starts at my
    let boxFill = ns(s.boxColor, "#000000", alpha: s.boxOpacity ?? 1).cgColor
    let radius = CGFloat(s.boxRadius ?? 18) * k
    let pick = { (v: String?) in v.flatMap { $0 == "none" || $0 == "auto" ? nil : $0 } }
    let highlight = pick(s.highlight), upcoming = pick(s.upcoming), spokenColour = pick(s.spoken)
    let upcomingAlpha = max(0, min(1, s.upcomingOpacity ?? 1))
    // Typed: each character comes when its word starts and no faster than 18 a second (Subtle's terminal).
    var typedAt: [Int: [Double]] = [:]
    if letters == "type" {
      var prev = -Double.infinity
      for i in shown { typedAt[i] = line.words[i].w.map { _ in let c = max(line.words[i].s, prev + 1.0 / 18); prev = c; return c } }
    }
    let fade = t.map { letters != nil ? CGFloat(max(0, min(1, (line.e - $0) / (4.0 / 30)))) : 1 } ?? 1 // a line of letters fades in its last 4 frames
    guard let content = bitmap(size, scale: scale, { ctx in
      ctx.setAlpha(fade)
      if box == "line" {
        ctx.setFillColor(boxFill)
        ctx.addPath(CGPath(roundedRect: CGRect(x: mx - padX, y: my - padY, width: textW + padX * 2, height: textH + padY * 2), cornerWidth: radius, cornerHeight: radius, transform: nil))
        ctx.fillPath()
      }
      var x = mx
      var cursor: (x: CGFloat, font: NSFont, colour: String?)? = nil
      for i in shown {
        let w = line.words[i], wi = widths[i]!, f = fonts[i]!
        defer { x += wi + space }
        let later = active.map { i > $0 } ?? false, earlier = active.map { i < $0 } ?? false
        if let t, letters != nil, t < w.s { continue } // not spoken yet: its letters have not come
        if box == "word", i == active {
          // The word box keeps to the text's own height, so a larger highlighted word does not stretch it.
          let bh = (baseInk.top - baseInk.bottom) + padY * 2, by = baseline + baseInk.bottom - padY
          ctx.setFillColor(boxFill)
          ctx.addPath(CGPath(roundedRect: CGRect(x: x - padX, y: by, width: wi + padX * 2, height: bh), cornerWidth: min(radius, bh / 2), cornerHeight: min(radius, bh / 2), transform: nil))
          ctx.fillPath()
        }
        var colour = s.color
        if earlier, let c = spokenColour { colour = c }
        if later, let c = upcoming { colour = c }
        if w.em, let c = s.emphasisColor, c != "auto" { colour = c }
        if i == active, let h = highlight { colour = h }
        let alpha = later && letters == nil ? upcomingAlpha : 1
        guard alpha > 0.01 else { continue }
        ctx.saveGState(); ctx.setAlpha(alpha * fade)
        if letters == "flip", let t {
          // Each letter flips in like a split flap tile: it turns edge on and settles upright, a short trail of ghost
          // copies behind it and darker while it is turned from the light (Subtle's flip).
          let chars = Array(w.w)
          let cy = baseline + f.capHeight / 2
          for (ci, ch) in chars.enumerated() {
            let lx = x + prefixWidth(chars, ci, f, s, k)
            let tt = (t - w.s - Double(ci) * 0.04) / 0.3
            let p = tt <= 0 ? 0 : easeOutBack(min(1, tt), 1.15)
            if p <= 0 { continue }
            func one(_ pp: Double, _ op: CGFloat) {
              let th = Double.pi * 150 / 180 * (1 - min(1, max(0, pp)))
              var sy = cos(th); if abs(sy) < 0.02 { sy = sy < 0 ? -0.02 : 0.02 }
              ctx.saveGState(); ctx.setAlpha(alpha * op * fade)
              ctx.translateBy(x: 0, y: cy); ctx.scaleBy(x: 1, y: CGFloat(sy)); ctx.translateBy(x: 0, y: -cy)
              drawText(String(ch), at: CGPoint(x: lx, y: baseline), f, s, k, fill: ns(mixHex(colour ?? "#ffffff", "#1a1208", (1 - abs(sy)) * 0.65), "#ffffff"), in: ctx)
              ctx.restoreGState()
            }
            if p < 1 { one(p - 0.2, 0.16); one(p - 0.1, 0.3) }
            one(p, 1)
          }
        } else if letters == "type", let t {
          let times = typedAt[i] ?? []
          let n = times.filter { $0 <= t + 1e-6 }.count
          if n > 0 {
            let chars = Array(w.w)
            drawText(String(chars.prefix(n)), at: CGPoint(x: x, y: baseline), f, s, k, fill: ns(colour, "#ffffff"), in: ctx)
            cursor = (x + prefixWidth(chars, n, f, s, k), f, highlight ?? s.color)
          }
        } else {
          drawText(w.w, at: CGPoint(x: x, y: baseline), f, s, k, fill: ns(colour, "#ffffff"), in: ctx)
        }
        ctx.restoreGState()
      }
      // The block cursor after the last character typed, blinking softly.
      if let c = cursor, let t {
        let adv = wordWidth("0", c.font, s, k)
        ctx.setFillColor(ns(c.colour, "#ffffff", alpha: 0.75 + 0.25 * cos(2 * .pi * t / 0.4)).cgColor)
        ctx.fill(CGRect(x: c.x + adv * 0.04, y: baseline - c.font.pointSize * 0.22, width: adv * 0.92, height: c.font.pointSize * 1.02))
      }
    }) else { return nil }
    let image = halo > 0 ? withHalo(content, k: halo, shade: shade, px: px1080 * scale) : content
    let at = lineCenter(s, fit: fit, frame: frame)
    var scrim: (image: CGImage, size: CGSize, center: CGPoint)? = nil
    if mode == "scrim" && help > 0 {
      // A feathered dark band the width of the frame behind the line, darkest in its middle, never a hard box.
      let pad = base.pointSize * CGFloat(s.lineHeight ?? 1.2) * 1.6
      let band = CGSize(width: frame.width, height: ceil(textH + pad * 2))
      if let img = bitmap(band, scale: scale, { ctx in
        let c = color(shade, "#000000").components ?? [0, 0, 0, 1]
        let stops: [CGFloat] = [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1], ops: [CGFloat] = [0, 0.2, 0.75, 1, 0.75, 0.2, 0]
        let cols = ops.map { CGColor(srgbRed: c[0], green: c.count > 1 ? c[1] : c[0], blue: c.count > 2 ? c[2] : c[0], alpha: $0 * 0.55 * help) }
        if let g = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: cols as CFArray, locations: stops) {
          ctx.drawLinearGradient(g, start: CGPoint(x: 0, y: band.height), end: .zero, options: [])
        }
      }) { scrim = (img, band, CGPoint(x: frame.width / 2, y: at.y)) }
    }
    return LinePicture(image: image, size: size, center: at, scrim: scrim)
  }

  static func prefixWidth(_ chars: [Character], _ n: Int, _ f: NSFont, _ s: TextStyle, _ k: CGFloat) -> CGFloat {
    n <= 0 ? 0 : NSAttributedString(string: String(chars.prefix(n)), attributes: attributes(f, s, k, fill: .white)).size().width
  }

  static func easeOutBack(_ t: Double, _ s: Double) -> Double { let x = t - 1; return 1 + (s + 1) * x * x * x + s * x * x }

  // Two #rrggbb colours mixed, `t` of the way from a to b.
  static func mixHex(_ a: String, _ b: String, _ t: Double) -> String {
    let x = color(a, "#ffffff").components ?? [1, 1, 1], y = color(b, "#000000").components ?? [0, 0, 0]
    func c(_ i: Int) -> Double { let p = Double(x.count > i ? x[i] : x[0]), q = Double(y.count > i ? y[i] : y[0]); return p + (q - p) * max(0, min(1, t)) }
    return String(format: "#%02x%02x%02x", Int((c(0) * 255).rounded()), Int((c(1) * 255).rounded()), Int((c(2) * 255).rounded()))
  }

  // Subtle's halo: soft shadows in the scene's own dark colour stacked so they build up close to the letters and thin out
  // away from them, `px` pixels of the picture a px of a 1080 high frame.
  static let haloContext = CIContext(options: [.cacheIntermediates: false])
  static func withHalo(_ content: CGImage, k: CGFloat, shade: String, px: CGFloat) -> CGImage {
    let img = CIImage(cgImage: content)
    let c = color(shade, "#000000").components ?? [0, 0, 0]
    let r = c[0], g = c.count > 2 ? c[1] : c[0], b = c.count > 2 ? c[2] : c[0]
    var out = CIImage.empty()
    for (blur, a, dy) in [(1.4, 0.95, 0.0), (3.5, 0.9, 0.5), (8.0, 0.85, 1.5), (18.0, 0.7, 3.0)] as [(CGFloat, CGFloat, CGFloat)] {
      let al = min(1, a * k * 1.15)
      let tint = img.applyingFilter("CIColorMatrix", parameters: ["inputRVector": CIVector(x: 0, y: 0, z: 0, w: 0), "inputGVector": CIVector(x: 0, y: 0, z: 0, w: 0),
                                                              "inputBVector": CIVector(x: 0, y: 0, z: 0, w: 0), "inputAVector": CIVector(x: 0, y: 0, z: 0, w: al),
                                                              "inputBiasVector": CIVector(x: r, y: g, z: b, w: 0)])
      out = tint.applyingGaussianBlur(sigma: Double(blur * px / 2)).transformed(by: CGAffineTransform(translationX: 0, y: -dy * px)).composited(over: out)
    }
    out = img.composited(over: out).cropped(to: img.extent)
    return haloContext.createCGImage(out, from: img.extent, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)) ?? content
  }

  // The word drawn giant behind the speaker (Subtle's behind you styles): as large as fits behindWidth, up to
  // behindMaxSize, in the behind font and colour, or as an outline. The picture and its size in points of `frame`.
  public static func behindImage(_ text: String, style s: TextStyle, frame: CGSize, scale: CGFloat) -> (image: CGImage, size: CGSize)? {
    let L = behindLayout(text, style: s, frame: frame)
    guard let img = bitmap(L.size, scale: scale, { _ in
      NSAttributedString(string: L.word, attributes: L.attr).draw(at: CGPoint(x: L.pad, y: L.baseline))
    }) else { return nil }
    return (img, L.size)
  }

  // The giant word's font, size and place inside its picture.
  static func behindLayout(_ text: String, style s: TextStyle, frame: CGSize) -> (word: String, attr: [NSAttributedString.Key: Any], size: CGSize, pad: CGFloat, baseline: CGFloat) {
    let k = unit(frame)
    var b = s
    b.font = s.behindFont ?? s.emphasisFont ?? s.font; b.weight = s.behindWeight ?? s.emphasisWeight ?? s.weight; b.italic = s.behindItalic ?? s.emphasisItalic ?? s.italic
    b.letterSpacing = 0; b.strokeWidth = 0; b.shadow = 0
    let word = s.uppercase == true || s.letters == "rise" ? text.uppercased() : text
    let probe = font(b, size: 100)
    let w100 = max(1, wordWidth(word, probe, b, 1))
    let fit = CGFloat(s.behindWidth ?? (frame.width > frame.height ? 1500 : 950)) * k / w100 * 100
    let pt = min(fit, CGFloat(s.behindMaxSize ?? 500) * k)
    let f = font(b, size: pt)
    let w = wordWidth(word, f, b, 1)
    let ink = inkExtent(f, b, 1)
    let hollow = s.behindHollow == true, line = max(2, pt * 0.022)
    let pad = hollow ? line + 2 : 4
    let size = CGSize(width: ceil(w + pad * 2), height: ceil(ink.top - ink.bottom + pad * 2))
    let colour = ns(s.behindColor ?? s.emphasisColor, "#ffffff")
    var attr = attributes(f, b, 1, fill: colour)
    if hollow { attr[.strokeColor] = colour; attr[.strokeWidth] = line / pt * 100 } // a positive width strokes only
    return (word, attr, size, pad, pad - ink.bottom)
  }

  // The giant word letter by letter, for letters rise: each letter's picture (the word's height, the letter's width with
  // room either side) and where its left edge sits from the word's left, and the line the letters stand on, up from the
  // word's bottom, in points of `frame`.
  public static func behindLetters(_ text: String, style s: TextStyle, frame: CGSize) -> (letters: [(image: CGImage, x: CGFloat)], floor: CGFloat)? {
    let L = behindLayout(text, style: s, frame: frame)
    let chars = Array(L.word)
    var out: [(image: CGImage, x: CGFloat)] = []
    let pt: CGFloat = (L.attr[.font] as? NSFont)?.pointSize ?? 100
    let room: CGFloat = pt * 0.2
    let attr = L.attr, baseline = L.baseline, height = L.size.height
    for (i, ch) in chars.enumerated() where ch != " " {
      let before: CGFloat = i == 0 ? 0 : NSAttributedString(string: String(chars.prefix(i)), attributes: attr).size().width
      let letter = NSAttributedString(string: String(ch), attributes: attr)
      let w: CGFloat = letter.size().width
      let size = CGSize(width: ceil(w + room * 2), height: height)
      let img: CGImage? = bitmap(size, scale: 1) { _ in letter.draw(at: CGPoint(x: room, y: baseline)) }
      guard let img else { continue }
      out.append((image: img, x: L.pad + before - room))
    }
    if out.isEmpty { return nil }
    let floor: CGFloat = max(0, baseline - 2)
    return (letters: out, floor: floor)
  }

  // Where the giant word's middle sits, in the layer's bottom left space of a frame of `size`.
  public static func behindCenter(_ s: TextStyle, frame size: CGSize) -> CGPoint {
    let k = unit(size)
    return CGPoint(x: size.width / 2, y: size.height - CGFloat(s.behindY ?? (size.width > size.height ? 400 : 560)) * k)
  }

  // How far below and above the point a run of text is drawn at its letters reach, for this font: measured once by drawing
  // tall and deep letters and finding their first and last inked rows.
  nonisolated(unsafe) static var inks: [String: (bottom: CGFloat, top: CGFloat)] = [:]
  static let inkLock = NSLock()
  static func inkExtent(_ font: NSFont, _ s: TextStyle, _ k: CGFloat) -> (bottom: CGFloat, top: CGFloat) {
    let key = "\(font.fontName)-\(font.pointSize)-\(s.uppercase == true)"
    inkLock.lock(); defer { inkLock.unlock() }
    if let v = inks[key] { return v }
    let sample = s.uppercase == true ? "HÉQJ" : "HÉfghjklpqy"
    let attr = NSAttributedString(string: sample, attributes: attributes(font, s, k, fill: .black))
    let sz = attr.size()
    let pad = ceil(font.pointSize)
    let w = Int(ceil(sz.width + pad * 2)), h = Int(ceil(sz.height + pad * 2))
    var result = (bottom: font.descender, top: font.ascender)
    if let ctx = CGContext(data: nil, width: max(1, w), height: max(1, h), bitsPerComponent: 8, bytesPerRow: max(1, w), space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) {
      ctx.setFillColor(gray: 1, alpha: 1); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
      NSGraphicsContext.saveGraphicsState()
      NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
      attr.draw(at: CGPoint(x: pad, y: pad))
      NSGraphicsContext.restoreGraphicsState()
      if let data = ctx.data {
        let px = data.bindMemory(to: UInt8.self, capacity: w * h)
        // Rows in memory run from the top of the picture down.
        let inked = (0..<h).filter { r in (0..<w).contains { px[r * w + $0] < 128 } }
        if let first = inked.first, let last = inked.last {
          result = (bottom: CGFloat(h - 1 - last) - pad, top: CGFloat(h - first) - pad)
        }
      }
    }
    inks[key] = result
    return result
  }

  // Whether a line has a picture for each spoken word, or one for all of it.
  public static func perWord(_ s: TextStyle) -> Bool {
    let set = { (v: String?) in v.map { $0 != "none" } ?? false }
    return s.box == "word" || set(s.highlight) || set(s.upcoming) || set(s.spoken) || (s.upcomingOpacity ?? 1) < 0.999 || (s.activeScale ?? 1) > 1.001
  }

  // The word being spoken at output time t: the last one that has started.
  public static func activeWord(_ line: Line, at t: Double) -> Int? { line.words.lastIndex { $0.s <= t } }

  // How a line looks `t` seconds after it came in: its opacity, its scale and how far it has still to rise (points).
  public static func entrance(_ kind: String?, t: Double, unit k: CGFloat) -> (opacity: Double, scale: Double, rise: CGFloat) {
    let d = 0.18
    guard t < d * 1.6 else { return (1, 1, 0) }
    let p = max(0, min(1, t / d))
    switch kind ?? "none" {
    case "fade": return (p, 1, 0)
    case "pop": return (min(1, p * 2), t < d ? 0.6 + 0.5 * p : 1.1 - 0.1 * min(1, (t - d) / (d * 0.6)), 0)
    case "rise": return (p, 1, (1 - p) * 30 * k)
    default: return (1, 1, 0)
    }
  }

  // Whether the captions are drawn frame by frame by ReelCompositor (letters that flip in or are typed) rather than as
  // pictures on the layer timeline.
  public static func drawnByCompositor(_ s: TextStyle) -> Bool { ["flip", "type"].contains(s.letters ?? "none") }

  // The captions as layers on the layer timeline, one per line, or one per spoken word for a word box or highlight, each
  // with the help it gets to read and at its place (CaptionFit), the band behind it under it.
  public static func layers(_ l: Loaded, _ plan: Plan, speed: Double, duration: Double, frame: CGSize, scale: CGFloat) -> [CALayer] {
    Voice.warm(Voice.files(l)) // the export reads every video's voice levels first, in the app too
    let setup = setup(l, plan, speed: speed, frame: frame)
    let s = setup.style
    if drawnByCompositor(s) { return [] }
    let k = unit(frame)
    return setup.lines.enumerated().filter { $0.element.e > $0.element.s && $0.element.s < duration }.flatMap { (n, line) -> [CALayer] in
      let fit = setup.fit(n)
      let at = lineCenter(s, fit: fit, frame: frame)
      let holder = CALayer()
      let states: [(Int?, Double, Double)] = perWord(s)
        ? line.words.indices.map { i in (i, i == 0 ? line.s : line.words[i].s, i == line.words.count - 1 ? line.e : line.words[i + 1].s) }
        : [(nil, line.s, line.e)]
      var box = CGSize.zero
      var band: CALayer? = nil
      for (i, a, b) in states where b > a {
        guard let pic = linePicture(line, active: i, style: s, frame: frame, scale: scale, fit: fit, mode: setup.mode, shade: setup.shade) else { continue }
        box = CGSize(width: max(box.width, pic.size.width), height: max(box.height, pic.size.height))
        let p = CALayer()
        p.bounds = CGRect(origin: .zero, size: pic.size); p.contents = pic.image; p.contentsScale = scale
        p.position = CGPoint(x: pic.size.width / 2, y: pic.size.height / 2)
        showBetween(p, a, b - a)
        holder.addSublayer(p)
        if band == nil, let sc = pic.scrim {
          let L = CALayer()
          L.bounds = CGRect(origin: .zero, size: sc.size); L.contents = sc.image; L.contentsScale = scale; L.position = sc.center
          showBetween(L, line.s, line.e - line.s, fadeIn: 4.0 / 30, fadeOut: 4.0 / 30)
          band = L
        }
      }
      guard box != .zero else { return [] }
      // The pictures of a line may differ in size (a larger spoken word), each centred in the holder.
      for p in holder.sublayers ?? [] { p.position = CGPoint(x: box.width / 2, y: box.height / 2) }
      holder.bounds = CGRect(origin: .zero, size: box)
      holder.position = at
      switch s.animation ?? "none" {
      case "fade": keyframes(holder, "opacity", start: line.s, [(0, 0.0), (0.18, 1.0)])
      case "pop": keyframes(holder, "transform.scale", start: line.s, [(0, 0.6), (0.18, 1.1), (0.29, 1.0)])
      case "rise":
        keyframes(holder, "opacity", start: line.s, [(0, 0.0), (0.18, 1.0)])
        keyframes(holder, "position.y", start: line.s, [(0, at.y - 30 * k), (0.18, at.y)])
      default: break
      }
      return (band.map { [$0] } ?? []) + [holder]
    }
  }

  // The caption on screen at output time t drawn into a frame by ReelCompositor, for letters that move frame by frame.
  static func drawFrame(_ frame: CIImage, _ setup: CaptionSetup, at t: Double) -> CIImage {
    guard let n = setup.lines.firstIndex(where: { t >= $0.s && t < $0.e }) else { return frame }
    let line = setup.lines[n], s = setup.style
    let active = perWord(s) || s.letters == "type" ? activeWord(line, at: t) : nil
    guard let pic = linePicture(line, active: active, style: s, frame: setup.frame, scale: 1, fit: setup.fit(n), mode: setup.mode, shade: setup.shade, at: t) else { return frame }
    var out = frame
    let fx = frame.extent.width / setup.frame.width // the render's pixels a point
    if let sc = pic.scrim {
      let fade = CGFloat(max(0, min(1, (t - line.s) / (4.0 / 30), (line.e - t) / (4.0 / 30))))
      let band = CIImage(cgImage: sc.image).applyingFilter("CIColorMatrix", parameters: ["inputAVector": CIVector(x: 0, y: 0, z: 0, w: fade)])
      out = band.transformed(by: CGAffineTransform(scaleX: fx, y: fx)).transformed(by: CGAffineTransform(translationX: (sc.center.x - sc.size.width / 2) * fx, y: (sc.center.y - sc.size.height / 2) * fx)).composited(over: out)
    }
    let look = entrance(s.animation, t: t - line.s, unit: unit(setup.frame))
    var img = CIImage(cgImage: pic.image)
    let w = pic.size.width, h = pic.size.height
    img = img.transformed(by: CGAffineTransform(scaleX: w / img.extent.width * fx, y: h / img.extent.height * fx))
    if look.opacity < 0.999 { img = img.applyingFilter("CIColorMatrix", parameters: ["inputRVector": CIVector(x: look.opacity, y: 0, z: 0, w: 0), "inputGVector": CIVector(x: 0, y: look.opacity, z: 0, w: 0),
                                                                                        "inputBVector": CIVector(x: 0, y: 0, z: look.opacity, w: 0), "inputAVector": CIVector(x: 0, y: 0, z: 0, w: look.opacity)]) }
    let sc = CGFloat(look.scale)
    img = img.transformed(by: CGAffineTransform(translationX: -w * fx / 2, y: -h * fx / 2).concatenating(CGAffineTransform(scaleX: sc, y: sc))
      .concatenating(CGAffineTransform(translationX: pic.center.x * fx, y: (pic.center.y - look.rise) * fx)))
    return img.composited(over: out)
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Text layers

  // A block of text, broken into lines at its widest line, aligned, as a picture: the picture and its size in points.
  public static func blockImage(_ text: String, style s: TextStyle, frame: CGSize, scale: CGFloat) -> (image: CGImage, size: CGSize)? {
    let k = unit(frame)
    let font = font(s, size: CGFloat(s.size ?? 90) * k)
    let para = NSMutableParagraphStyle()
    para.alignment = s.align == "left" ? .left : s.align == "right" ? .right : .center
    // Line height as CSS reads it, times the size, with the glyphs centred in each line box as the preview's CSS does
    // (lineHeightMultiple multiplied the font's own line height, so the export's lines sat further apart; Sankalp, 9 Dec 2026)
    let lineH = font.pointSize * CGFloat(s.lineHeight ?? 1.1)
    let natural = font.ascender - font.descender
    para.minimumLineHeight = lineH; para.maximumLineHeight = lineH
    let body = s.uppercase == true ? text.uppercased() : text
    var attr = attributes(font, s, k, fill: ns(s.color, "#ffffff"))
    attr[.paragraphStyle] = para
    attr[.baselineOffset] = (lineH - natural) / 2
    let maxW = CGFloat(s.maxWidth ?? 900) * k
    let r = NSAttributedString(string: body, attributes: attr).boundingRect(with: CGSize(width: maxW, height: .greatestFiniteMagnitude), options: [.usesLineFragmentOrigin, .usesFontLeading])
    let textW = ceil(r.width), textH = ceil(r.height)
    let box = s.box ?? "none"
    let padX = CGFloat(s.boxPadX ?? 16) * k, padY = CGFloat(s.boxPadY ?? 10) * k
    let stroke = CGFloat(s.strokeWidth ?? 0) * k, shadow = CGFloat(s.shadow ?? 0) * k
    // tight lines let the glyphs reach past the first and last line box, as in CSS: room for them so they are not clipped
    let spill = max(0, (natural - lineH) / 2)
    let mx = max(box == "none" ? 0 : padX, stroke) + shadow + 2, my = max(box == "none" ? 0 : padY, stroke + spill) + shadow + 2
    let size = CGSize(width: textW + mx * 2, height: textH + my * 2)
    let radius = CGFloat(s.boxRadius ?? 18) * k
    guard let img = bitmap(size, scale: scale, { ctx in
      if box != "none" {
        ctx.setFillColor(ns(s.boxColor, "#000000", alpha: s.boxOpacity ?? 0.8).cgColor)
        ctx.addPath(CGPath(roundedRect: CGRect(x: mx - padX, y: my - padY, width: textW + padX * 2, height: textH + padY * 2), cornerWidth: radius, cornerHeight: radius, transform: nil))
        ctx.fillPath()
      }
      let rect = CGRect(x: mx, y: my, width: textW, height: textH)
      let shadowBlur = shadow
      ctx.saveGState()
      if shadowBlur > 0 { ctx.setShadow(offset: .zero, blur: shadowBlur, color: ns(s.shadowColor, "#000000", alpha: 0.9).cgColor) }
      if stroke > 0 {
        var o = attr
        o[.strokeColor] = ns(s.strokeColor, "#000000")
        o[.strokeWidth] = stroke * 2 / font.pointSize * 100
        NSAttributedString(string: body, attributes: o).draw(with: rect, options: [.usesLineFragmentOrigin, .usesFontLeading])
        ctx.setShadow(offset: .zero, blur: 0, color: nil)
      }
      NSAttributedString(string: body, attributes: attr).draw(with: rect, options: [.usesLineFragmentOrigin, .usesFontLeading])
      ctx.restoreGState()
    }) else { return nil }
    return (img, size)
  }

  public static let ENTERS = ["fade", "pop", "rise", "drop", "slide-left", "slide-right", "typewriter", "none"]
  public static let EXITS = ["fade", "pop", "rise", "drop", "slide-left", "slide-right", "none"]

  // A text layer on the layer timeline: its picture at its place, coming in with its enter motion and going out with its
  // exit one. The exit moves a wrapper and the enter the picture inside it, so the two never fight over one property.
  static func textLayer(_ a: ReelAnimation, frame: CGSize, start: Double, length: Double, scale: CGFloat) -> CALayer? {
    let s = textStyle(a, landscape: frame.width > frame.height)
    let text = (a.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty, let pic = blockImage(text, style: s, frame: frame, scale: scale) else { return nil }
    let k = unit(frame), at = center(s, frame: frame)
    let enter = a.enter ?? "fade", exit = a.exit ?? "fade"
    let inDur = min(0.45, length / 3), outDur = min(0.4, length / 3)
    let holder = CALayer(); holder.frame = CGRect(origin: .zero, size: frame)
    let w = pic.size.width, h = pic.size.height
    // The wrapper sits on the text's own box, so its moves and scale are about the text; the picture fills it.
    let wrap = CALayer(); wrap.bounds = CGRect(origin: .zero, size: pic.size); wrap.position = at
    let content = CALayer()
    content.bounds = CGRect(origin: .zero, size: pic.size); content.position = CGPoint(x: w / 2, y: h / 2); content.contentsScale = scale
    if enter == "typewriter" {
      // The letters come in one after another over the first part of the span, each step its own picture.
      let chars = Array(text)
      let steps = min(chars.count, 40), over = min(1.5, length * 0.4)
      for i in 1...max(1, steps) {
        let n = Int((Double(chars.count) * Double(i) / Double(max(1, steps))).rounded(.up))
        guard let p = blockImage(String(chars.prefix(n)), style: s, frame: frame, scale: scale) else { continue }
        let l = CALayer()
        l.bounds = CGRect(origin: .zero, size: p.size); l.contents = p.image; l.contentsScale = scale
        // Each step keeps the full text's top, and its side by the alignment, so the text grows from where it ends up.
        let left = s.align == "left" ? 0 : s.align == "right" ? w - p.size.width : (w - p.size.width) / 2
        l.position = CGPoint(x: left + p.size.width / 2, y: h - p.size.height / 2)
        let from = start + over * Double(i - 1) / Double(max(1, steps)), until = i == steps ? start + length : start + over * Double(i) / Double(max(1, steps))
        showBetween(l, from, max(0.01, until - from))
        content.addSublayer(l)
      }
    } else {
      content.contents = pic.image
      switch enter {
      case "fade": keyframes(content, "opacity", start: start, [(0, 0.0), (inDur, 1.0)])
      case "pop": keyframes(content, "transform.scale", start: start, [(0, 0.4), (inDur * 0.6, 1.1), (inDur, 1.0)])
      case "rise":
        keyframes(content, "opacity", start: start, [(0, 0.0), (inDur, 1.0)])
        keyframes(content, "position.y", start: start, [(0, h / 2 - 60 * k), (inDur, h / 2)])
      case "drop":
        keyframes(content, "opacity", start: start, [(0, 0.0), (inDur, 1.0)])
        keyframes(content, "position.y", start: start, [(0, h / 2 + 60 * k), (inDur, h / 2)])
      case "slide-left": keyframes(content, "position.x", start: start, [(0, -at.x), (inDur, w / 2)]) // in from the left edge
      case "slide-right": keyframes(content, "position.x", start: start, [(0, w + frame.width - at.x), (inDur, w / 2)])
      default: break
      }
    }
    let outAt = start + length - outDur
    let fadeOut: [(Double, Any)] = [(0, 1.0), (outDur, 0.0)]
    switch exit {
    case "fade": keyframes(wrap, "opacity", start: outAt, fadeOut)
    case "pop": keyframes(wrap, "opacity", start: outAt, fadeOut); keyframes(wrap, "transform.scale", start: outAt, [(0, 1.0), (outDur * 0.4, 1.08), (outDur, 0.3)])
    case "rise": keyframes(wrap, "opacity", start: outAt, fadeOut); keyframes(wrap, "position.y", start: outAt, [(0, at.y), (outDur, at.y + 60 * k)])
    case "drop": keyframes(wrap, "opacity", start: outAt, fadeOut); keyframes(wrap, "position.y", start: outAt, [(0, at.y), (outDur, at.y - 60 * k)])
    case "slide-left": keyframes(wrap, "position.x", start: outAt, [(0, at.x), (outDur, -w / 2)])
    case "slide-right": keyframes(wrap, "position.x", start: outAt, [(0, at.x), (outDur, frame.width + w / 2)])
    default: break
    }
    wrap.addSublayer(content)
    holder.addSublayer(wrap)
    showBetween(holder, start, length)
    return holder
  }
}
