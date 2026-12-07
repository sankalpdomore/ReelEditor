// The captions fitted to the footage under them (Sankalp, 2 Dec 2026), brought over from Subtle (github.com/0xpratzyy/subtle,
// MIT): scripts/cuts.py, placement.py and legibility.py, worked out here from the frames Footage looks at.
//   Cuts: a caption line never runs across a hard cut. Each join of two clips is a cut when it goes to another video or
//   when the picture either side differs (a jump cut you can see); a line is broken there, and a lone short word a break
//   leaves joins the line before it in the same shot when there is room.
//   Placement (avoidFace): each line moves up or down within avoidRange of its place so it covers no face and no hand,
//   stays where it was while that is still clear, and starts again from its own place after a cut.
//   Legibility: how well the text reads on what is under it (WCAG contrast against the lighter or darker part, and how
//   busy it is), as a boost from 0 (fine as it is) to 1 (it nearly vanishes), drawn as a soft shadow round the letters,
//   a dark band behind the line, a thin outline or a darker box, in the style's own taste.
//   Palette: an accent colour picked from the footage, harmonious with it and readable on it, for any caption colour set
//   to auto.
// Everything here is read from the cache, so it is quick; Footage.look fills the cache, and until it has, a line is
// simply drawn as it was.
import CoreGraphics
import Foundation

public struct CaptionFit: Sendable, Equatable {
  public var y: Double? = nil // the line's middle, px down from the top, when it has moved off a face or a hand
  public var boost: Double = 0 // how much help it gets to read, 0 to 1
  public init(y: Double? = nil, boost: Double = 0) { self.y = y; self.boost = boost }
}

public struct CaptionPalette: Codable, Sendable, Equatable {
  public var accent: String, accent2: String, ink: String, shade: String, bg: String
  public var contrast: Double
}

// The captions of a reel as they are drawn: the style with its auto colours filled in, the lines, each line's fit, the
// cuts they keep to and the palette.
public struct CaptionSetup: Sendable {
  public var style: TextStyle
  public var lines: [Captions.Line]
  public var fits: [CaptionFit]
  public var cuts: [Double]
  public var palette: CaptionPalette?
  public var shade: String
  public var frame: CGSize
  public var mode: String // what the help is drawn as: halo, scrim, stroke, plate or none
  public func fit(_ i: Int) -> CaptionFit { i < fits.count ? fits[i] : CaptionFit() }
}

extension Captions {
  public static let LEGIBILITY = ["auto", "halo", "scrim", "stroke", "plate", "off"]
  public static let LETTERS = ["none", "flip", "type", "rise"]
  public static let AUTO_COLOURS = ["highlight", "spoken", "emphasisColor", "behindColor"] // may be auto, from the footage
  static let ACCENT_FALLBACK = "#ffe066"

  // The style with its auto colours filled from the palette, or from the fallbacks when there is none yet.
  public static func resolvingAuto(_ s0: TextStyle, _ palette: CaptionPalette?) -> TextStyle {
    var s = s0
    let a = palette?.accent ?? ACCENT_FALLBACK
    if s.highlight == "auto" { s.highlight = a }
    if s.spoken == "auto" { s.spoken = a }
    if s.emphasisColor == "auto" { s.emphasisColor = a }
    if s.behindColor == "auto" { s.behindColor = palette?.ink ?? "#ffffff" }
    return s
  }

  public static func hasAuto(_ s: TextStyle) -> Bool { [s.highlight, s.spoken, s.emphasisColor, s.behindColor].contains("auto") }

  // What the help a line gets is drawn as. Auto: none for a solid box or a thick outline (they carry it already), a darker
  // box for a see through one, else the soft shadow.
  public static func legibilityMode(_ s: TextStyle, frame: CGSize) -> String {
    let m = s.legibility ?? "auto"
    if m == "off" { return "none" }
    if m != "auto" { return m }
    if (s.box ?? "none") != "none" { return (s.boxOpacity ?? 1) >= 0.85 ? "none" : "plate" }
    if (s.strokeWidth ?? 0) >= 4 { return "none" }
    return "halo"
  }

  // Whether the captions read the footage at all.
  static func wantsFootage(_ s: TextStyle, frame: CGSize) -> (cuts: Bool, lines: Bool, faces: Bool) {
    (s.splitAtCuts != false, legibilityMode(s, frame: frame) != "none" || hasAuto(s) || s.avoidFace == true, s.avoidFace == true)
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Setup, from the cache.

  public static func setup(_ l: Loaded, _ plan: Plan, speed: Double, frame: CGSize) -> CaptionSetup {
    var s = style(l.project.edits, landscape: frame.width > frame.height)
    let want = wantsFootage(s, frame: frame)
    let cuts = want.cuts ? knownCuts(l, plan, speed: speed, render: frame) : []
    let lines = Captions.lines(l, plan, speed: speed, style: s, frame: frame, cuts: cuts)
    var fits = Array(repeating: CaptionFit(), count: lines.count)
    var palette: CaptionPalette? = nil
    let mode = legibilityMode(s, frame: frame)
    if want.lines {
      let samples = lines.map { line in sampleSpots(l, plan, speed: speed, line: line).compactMap { Footage.info($0.path, $0.t, render: frame) } }
      if s.avoidFace == true { place(&fits, lines, samples, style: s, frame: frame, cuts: cuts) }
      if hasAuto(s) {
        palette = pickPalette(samples.flatMap { $0 }, lines: lines, fits: fits, samples: samples, style: s, frame: frame)
        s = resolvingAuto(s, palette)
      }
      if mode != "none" {
        for i in lines.indices { fits[i].boost = boost(lines[i], fit: fits[i], samples[i], style: s, frame: frame, mode: mode) }
      }
    }
    // A split screen with captions seam or bottom puts the lines it shows under on its line or at the bottom (Frames.swift).
    for o in l.project.edits.audioOverlays ?? [] {
      guard let sp = o.window?.split, o.window?.isSplit == true, let y = Frames.captionY(sp, frame: frame) else { continue }
      for p in overlayPieces(plan, o) {
        let a = p.outStart / speed, b = (p.outStart + p.fileOut - p.fileIn) / speed
        for i in lines.indices where (lines[i].s + lines[i].e) / 2 >= a && (lines[i].s + lines[i].e) / 2 < b { fits[i].y = y }
      }
    }
    return CaptionSetup(style: s, lines: lines, fits: fits, cuts: cuts, palette: palette, shade: palette?.shade ?? "#000000", frame: frame, mode: mode)
  }

  // Every frame the captions want looked at: the two either side of each join, and three in each line.
  public static func footageSpots(_ l: Loaded, _ plan: Plan, speed: Double, frame: CGSize) -> (joins: [Footage.Spot], lines: [Footage.Spot], faces: Bool) {
    let s = style(l.project.edits, landscape: frame.width > frame.height)
    guard exportFlags(l.project.edits, hasWords: l.hasAnyWords).captions else { return ([], [], false) }
    let want = wantsFootage(s, frame: frame)
    let joins = want.cuts ? Footage.joins(l, plan, speed: speed).filter { !$0.hard }.flatMap { [$0.prior, $0.before, $0.after] } : []
    var lines: [Footage.Spot] = []
    if want.lines {
      let cuts = want.cuts ? knownCuts(l, plan, speed: speed, render: frame) : []
      for line in Captions.lines(l, plan, speed: speed, style: s, frame: frame, cuts: cuts) { lines += sampleSpots(l, plan, speed: speed, line: line) }
    }
    return (joins, lines, want.faces)
  }

  // Looks at the frames the captions need: the joins first (the lines depend on the cuts), then the lines. True when
  // anything new was found, so the captions are worth working out again.
  @discardableResult
  public static func lookAtFootage(_ l: Loaded, _ plan: Plan, speed: Double, frame: CGSize) async -> Bool {
    let first = footageSpots(l, plan, speed: speed, frame: frame)
    var any = await Footage.look(first.joins, render: frame, faces: false)
    let then = footageSpots(l, plan, speed: speed, frame: frame) // the cuts may have changed the lines
    if await Footage.look(then.lines, render: frame, faces: then.faces) { any = true }
    return any
  }

  // Whether some frame the captions need is not looked at yet.
  public static func footageMissing(_ l: Loaded, _ plan: Plan, speed: Double, frame: CGSize) -> Bool {
    let n = footageSpots(l, plan, speed: speed, frame: frame)
    return n.joins.contains { Footage.info($0.path, $0.t, render: frame) == nil } || n.lines.contains { Footage.info($0.path, $0.t, render: frame, faces: n.faces) == nil }
  }

  static func sampleSpots(_ l: Loaded, _ plan: Plan, speed: Double, line: Line) -> [Footage.Spot] {
    let d = max(0, line.e - line.s)
    return [0.15, 0.5, 0.85].compactMap { Footage.spot(l, plan, speed: speed, at: line.s + d * $0) }
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Cuts

  // A join within one video is a cut you can see when the picture changes across it by more than it was already changing
  // just before it (as ffmpeg's scene score, which Subtle uses, weighs a change against the motion before it): the
  // difference across the join less the difference over the same 0.2 seconds before it. Measured on Sankalp's handheld
  // footage (IMG_4591 and an intro, 2 Dec 2026): no jump scores -0.04 to +0.03, trims of a third of a second mostly under
  // 0.03, jumps of a second or more mostly 0.03 to 0.14.
  public static let CUT_SCORE = 0.025

  // The cuts of the reel known so far, output seconds after the speed: every join to another video, and every join whose
  // frames have been looked at and show a jump.
  public static func knownCuts(_ l: Loaded, _ plan: Plan, speed: Double, render: CGSize) -> [Double] {
    Footage.joins(l, plan, speed: speed).compactMap { j in
      if j.hard { return j.t }
      guard let p = Footage.info(j.prior.path, j.prior.t, render: render), let a = Footage.info(j.before.path, j.before.t, render: render),
            let b = Footage.info(j.after.path, j.after.t, render: render) else { return nil }
      return Footage.difference(a, b) - Footage.difference(p, a) > CUT_SCORE ? j.t : nil
    }
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Placement

  // A line's text box in px of the frame (the style's units): its width and height.
  static func lineBox(_ line: Line, style s: TextStyle, frame: CGSize) -> CGSize {
    let k = unit(frame)
    let f = font(s, size: CGFloat(s.size ?? 95) * k)
    let w = line.words.reduce(CGFloat(0)) { $0 + wordWidth($1.w, $1.em ? emphasisFont(s, size: f.pointSize) : f, s, k) } + wordWidth(" ", f, s, k) * CGFloat(max(0, line.words.count - 1))
    let boxed = (s.box ?? "none") != "none"
    let scale = line.words.contains(where: \.em) ? CGFloat(max(1, s.emphasisScale ?? 1)) : 1
    let h = f.pointSize * 1.15 * scale + (boxed ? CGFloat(s.boxPadY ?? 10) * k * 2 : 0)
    return CGSize(width: (w + (boxed ? CGFloat(s.boxPadX ?? 16) * k * 2 : 0)) / k, height: h / k)
  }

  static func overlap(_ a: CGRect, _ b: CGRect) -> Double { let i = a.intersection(b); return i.isNull ? 0 : Double(i.width * i.height) / max(1e-9, Double(a.width * a.height)) }

  // Subtle's choose: the best place for each line within its range, kept where it was while that is still clear.
  static func place(_ fits: inout [CaptionFit], _ lines: [Line], _ samples: [[FrameInfo]], style s: TextStyle, frame: CGSize, cuts: [Double]) {
    let k = unit(frame)
    let W = Double(frame.width / k), H = Double(frame.height / k) // the frame in the style's px
    let pref = s.y ?? 960
    let range = s.avoidRange ?? (frame.width > frame.height ? 130 : 230)
    let cx = (W / 2 + (s.x ?? 0)) / W
    var prev: Double? = nil, prevStart = -1.0
    for (i, line) in lines.enumerated() {
      let frames = samples[i].filter { $0.faces != nil }
      if cuts.contains(where: { $0 > prevStart && $0 <= line.s + 0.001 }) { prev = nil }
      prevStart = line.s
      let size = lineBox(line, style: s, frame: frame)
      let w = Double(size.width) / W, h = Double(size.height) / H
      func box(_ y: Double) -> CGRect { CGRect(x: cx - w / 2, y: y / H - h / 2, width: w, height: h) }
      func conflict(_ b: CGRect) -> Double {
        guard !frames.isEmpty else { return 0 }
        var total = 0.0
        for f in frames {
          for fb in f.faces ?? [] { total += 3 * overlap(b, CGRect(x: fb[0] - 0.025, y: fb[1] - 0.035, width: fb[2] + 0.05, height: fb[3] + 0.07)) }
          for hb in f.hands ?? [] { total += 2 * overlap(b, CGRect(x: hb[0] - 0.03, y: hb[1] - 0.04, width: hb[2] + 0.06, height: hb[3] + 0.08)) }
        }
        return total / Double(frames.count)
      }
      func busy(_ b: CGRect) -> Double {
        let v = frames.map { f in let c = f.cells(in: b); return Double(c.reduce(0) { $0 + Int(f.busy[$1]) }) / Double(c.count) / 255 }
        return v.isEmpty ? 0 : v.reduce(0, +) / Double(v.count)
      }
      let lo = max(pref - range, H * 0.03 + Double(size.height) / 2), hi = min(pref + range, H * 0.96 - Double(size.height) / 2)
      if frames.isEmpty || lo >= hi { prev = nil; continue }
      if let p = prev, p >= lo - 0.001, p <= hi + 0.001, conflict(box(p)) <= 0.01 { if abs(p - pref) > 0.5 { fits[i].y = p }; continue }
      if prev == nil && conflict(box(pref)) <= 0.01 { prev = pref; continue }
      let ref = prev ?? pref
      var best = pref, bestCost = Double.infinity
      var y = lo
      while y <= hi + 0.001 {
        let cost = 100 * conflict(box(y)) + 0.25 * busy(box(y)) + 0.01 * abs(y - ref) / H * 100
        if cost < bestCost - 1e-9 { best = y; bestCost = cost }
        y += H / 200
      }
      best = (best / 2).rounded() * 2
      prev = best
      if abs(best - pref) > 0.5 { fits[i].y = best }
    }
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Legibility

  static func relLum(_ hex: String?) -> Double {
    let c = color(hex, "#ffffff")
    let comps = c.components ?? [1, 1, 1]
    func lin(_ v: CGFloat) -> Double { let x = Double(v); return x <= 0.04045 ? x / 12.92 : pow((x + 0.055) / 1.055, 2.4) }
    return 0.2126 * lin(comps[0]) + 0.7152 * lin(comps.count > 1 ? comps[1] : comps[0]) + 0.0722 * lin(comps.count > 2 ? comps[2] : comps[0])
  }
  static func contrast(_ a: Double, _ b: Double) -> Double { (max(a, b) + 0.05) / (min(a, b) + 0.05) }

  // Subtle's boost_for: the contrast wanted rises from 4.5 on a calm background to 10.5 on a very busy one; the boost is
  // how far short the text falls, reaching 1 at a contrast of 1.2.
  public static func boostFor(contrast c: Double, busy: Double) -> Double {
    let target = 4.5 + 6 * max(0, min(1, busy))
    return pow(max(0, min(1, (target - c) / (target - 1.2))), 0.85)
  }

  // Where a line's text is, as shares of the frame from its top left.
  static func region(_ line: Line, fit: CaptionFit, style s: TextStyle, frame: CGSize) -> CGRect {
    let k = unit(frame)
    let W = Double(frame.width / k), H = Double(frame.height / k)
    let size = lineBox(line, style: s, frame: frame)
    let cx = (W / 2 + (s.x ?? 0)) / W, cy = (fit.y ?? s.y ?? 960) / H
    let w = min(1, Double(size.width) / W), h = Double(size.height) / H
    return CGRect(x: cx - w / 2, y: cy - h / 2, width: w, height: h)
  }

  static func boost(_ line: Line, fit: CaptionFit, _ frames: [FrameInfo], style s: TextStyle, frame: CGSize, mode: String) -> Double {
    guard !frames.isEmpty else { return 0 }
    let r = region(line, fit: fit, style: s, frame: frame)
    var lo: [Double] = [], mid: [Double] = [], hi: [Double] = [], busy: [Double] = []
    var mean = [0.0, 0.0, 0.0]; var n = 0.0
    for f in frames {
      for c in f.cells(in: r) {
        lo.append(Double(f.lum[c * 3]) / 255); mid.append(Double(f.lum[c * 3 + 1]) / 255); hi.append(Double(f.lum[c * 3 + 2]) / 255)
        busy.append(Double(f.busy[c]) / 255)
        mean[0] += Double(f.rgb[c * 3]); mean[1] += Double(f.rgb[c * 3 + 1]); mean[2] += Double(f.rgb[c * 3 + 2]); n += 1
      }
    }
    guard n > 0 else { return 0 }
    func pct(_ v: [Double], _ p: Double) -> Double { let x = v.sorted(); return x[min(x.count - 1, Int(Double(x.count - 1) * p))] }
    // The part of the background that is hardest for an ink: the lighter quarter under light ink, the darker under dark.
    let lightBg = 0.5 * pct(mid, 0.75) + 0.5 * pct(hi, 0.5), darkBg = 0.5 * pct(mid, 0.25) + 0.5 * pct(lo, 0.5)
    let bgLum = mid.reduce(0, +) / Double(mid.count)
    var inks: [(String?, Double)] = [(s.color, 1)]
    let dim = max(0, min(1, s.upcomingOpacity ?? 1))
    if dim < 0.999 && dim > 0.01 { inks.append((s.color, dim)) }
    if line.words.contains(where: \.em), let e = s.emphasisColor { inks.append((e, 1)) }
    if let h = s.highlight, h != "none", perWord(s) { inks.append((h, 1)) }
    var c = 21.0
    for (hex, op) in inks {
      var L = relLum(hex)
      let light = L > 0.3
      if op < 1 { L = bgLum + (L - bgLum) * op } // a dimmed word is already part mixed into what is behind it
      c = min(c, contrast(L, light ? lightBg : darkBg))
    }
    let b = busy.reduce(0, +) / Double(busy.count) * (mode == "plate" ? 0.35 : 1)
    let k = boostFor(contrast: c, busy: b)
    return k < 0.04 ? 0 : (k * 1000).rounded() / 1000
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Palette

  static func hsv(_ r: Double, _ g: Double, _ b: Double) -> (h: Double, s: Double, v: Double) {
    let mx = max(r, g, b), mn = min(r, g, b), d = mx - mn
    var h = 0.0
    if d > 0 {
      if mx == r { h = ((g - b) / d).truncatingRemainder(dividingBy: 6) } else if mx == g { h = (b - r) / d + 2 } else { h = (r - g) / d + 4 }
      h /= 6; if h < 0 { h += 1 }
    }
    return (h, mx == 0 ? 0 : d / mx, mx)
  }
  static func rgbOf(h: Double, s: Double, v: Double) -> (Double, Double, Double) {
    let i = Int(floor(h * 6)) % 6, f = h * 6 - floor(h * 6)
    let p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s)
    switch i { case 0: return (v, t, p); case 1: return (q, v, p); case 2: return (p, v, t); case 3: return (p, q, v); case 4: return (t, p, v); default: return (v, p, q) }
  }
  static func hexOf(_ r: Double, _ g: Double, _ b: Double) -> String {
    String(format: "#%02x%02x%02x", Int(max(0, min(255, (r * 255).rounded()))), Int(max(0, min(255, (g * 255).rounded()))), Int(max(0, min(255, (b * 255).rounded()))))
  }
  static func lum(_ r: Double, _ g: Double, _ b: Double) -> Double {
    func lin(_ x: Double) -> Double { x <= 0.04045 ? x / 12.92 : pow((x + 0.055) / 1.055, 2.4) }
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  }

  // Plain k-means with a fixed start, so the same footage gives the same palette: the centres and their weights.
  static func kmeans(_ pts: [(Double, Double, Double)], k: Int = 6, iters: Int = 14) -> [((Double, Double, Double), Double)] {
    guard !pts.isEmpty else { return [] }
    var seed: UInt64 = 7
    func rnd() -> Double { seed = seed &* 6364136223846793005 &+ 1442695040888963407; return Double(seed >> 11) / Double(1 << 53) }
    func d2(_ a: (Double, Double, Double), _ b: (Double, Double, Double)) -> Double { let x = a.0 - b.0, y = a.1 - b.1, z = a.2 - b.2; return x * x + y * y + z * z }
    var c = [pts[Int(rnd() * Double(pts.count)) % pts.count]]
    while c.count < min(k, pts.count) {
      let d = pts.map { p in c.map { d2(p, $0) }.min()! }
      let tot = d.reduce(0, +)
      if tot <= 0 { c.append(pts[Int(rnd() * Double(pts.count)) % pts.count]); continue }
      var r = rnd() * tot, pick = pts.count - 1
      for (i, v) in d.enumerated() { r -= v; if r <= 0 { pick = i; break } }
      c.append(pts[pick])
    }
    var lab = [Int](repeating: 0, count: pts.count)
    for _ in 0..<iters {
      for (i, p) in pts.enumerated() { lab[i] = c.indices.min { d2(p, c[$0]) < d2(p, c[$1]) }! }
      for j in c.indices {
        let m = pts.indices.filter { lab[$0] == j }
        if m.isEmpty { continue }
        c[j] = (m.reduce(0) { $0 + pts[$1].0 } / Double(m.count), m.reduce(0) { $0 + pts[$1].1 } / Double(m.count), m.reduce(0) { $0 + pts[$1].2 } / Double(m.count))
      }
    }
    for (i, p) in pts.enumerated() { lab[i] = c.indices.min { d2(p, c[$0]) < d2(p, c[$1]) }! }
    return c.indices.map { j in (c[j], Double(lab.filter { $0 == j }.count) / Double(pts.count)) }
  }

  // Subtle's pick_palette: the accent tried at hues around the scene's own (the same, either side and opposite) and at four
  // saturations, at full brightness, scored on contrast against the background under the captions (darkened as the soft
  // shadow darkens it), harmony with the scene, vibrancy and not being the wall's own colour; then made paler until it
  // reads at 4.5 to 1 where it can.
  static func pickPalette(_ all: [FrameInfo], lines: [Line], fits: [CaptionFit], samples: [[FrameInfo]], style s: TextStyle, frame: CGSize) -> CaptionPalette? {
    var pts: [(Double, Double, Double)] = []
    for f in all { for c in 0..<(f.cols * f.rows) { pts.append((Double(f.rgb[c * 3]) / 255, Double(f.rgb[c * 3 + 1]) / 255, Double(f.rgb[c * 3 + 2]) / 255)) } }
    guard !pts.isEmpty else { return nil }
    if pts.count > 6000 { let step = Double(pts.count) / 6000; pts = (0..<6000).map { pts[Int(Double($0) * step)] } }
    let centres = kmeans(pts)
    // The background under the captions: the line whose background is the 75th lightest.
    var bgs: [((Double, Double, Double), Double)] = []
    for (i, line) in lines.enumerated() {
      let r = region(line, fit: i < fits.count ? fits[i] : CaptionFit(), style: s, frame: frame)
      var m = (0.0, 0.0, 0.0), n = 0.0
      for f in samples[i] { for c in f.cells(in: r) { m.0 += Double(f.rgb[c * 3]); m.1 += Double(f.rgb[c * 3 + 1]); m.2 += Double(f.rgb[c * 3 + 2]); n += 1 } }
      if n > 0 { let c = (m.0 / n / 255, m.1 / n / 255, m.2 / n / 255); bgs.append((c, lum(c.0, c.1, c.2))) }
    }
    if bgs.isEmpty { bgs = centres.map { ($0.0, lum($0.0.0, $0.0.1, $0.0.2)) } }
    let sortedBg = bgs.sorted { $0.1 < $1.1 }
    let bg = sortedBg[min(sortedBg.count - 1, Int(Double(sortedBg.count - 1) * 0.75))]
    let bgEff = bg.1 * (1 - 0.65)
    let bgHsv = hsv(bg.0.0, bg.0.1, bg.0.2)
    let hs = centres.map { (hsv($0.0.0, $0.0.1, $0.0.2), $0.1) }
    let satW = hs.map { $0.1 * $0.0.s * ($0.0.v > 0.2 ? 1 : 0) }
    var dom = 0.13, grey = true
    if satW.reduce(0, +) >= 0.02 {
      let sx = zip(hs, satW).reduce(0.0) { $0 + $1.1 * sin($1.0.0.h * 2 * .pi) }, cx = zip(hs, satW).reduce(0.0) { $0 + $1.1 * cos($1.0.0.h * 2 * .pi) }
      dom = (atan2(sx, cx) / (2 * .pi)).truncatingRemainder(dividingBy: 1); if dom < 0 { dom += 1 }
      grey = false
    }
    func hueDist(_ a: Double, _ b: Double) -> Double { let d = abs(a - b).truncatingRemainder(dividingBy: 1); return min(d, 1 - d) }
    func cOf(_ h: Double, _ sat: Double) -> Double { let c = rgbOf(h: h, s: sat, v: 1); return contrast(lum(c.0, c.1, c.2), bgEff) }
    var best = (dom, 0.4), bestS = -1.0, best2 = (dom, 0.4), best2S = -1.0
    for (dh, harm) in [(0.0, 1.0), (0.06, 0.88), (-0.06, 0.88), (0.42, 0.7), (-0.42, 0.7), (0.5, 0.62)] {
      for sat in [0.2, 0.4, 0.62, 0.82] {
        var h = (dom + dh).truncatingRemainder(dividingBy: 1); if h < 0 { h += 1 }
        let c = cOf(h, sat)
        let vib = 1 - abs(sat - 0.5) / 0.5
        let apart = min(1, hueDist(h, bgHsv.h) / 0.1 + (bgHsv.s < 0.15 ? 1 : 0))
        var score = 0.4 * min(1, c / 7) + 0.35 * harm + 0.15 * vib + 0.1 * apart
        if grey && sat < 0.3 { score += 0.05 }
        if score > bestS { best = (h, sat); bestS = score }
        if abs(dh) >= 0.4 { let s2 = 0.35 * min(1, c / 7) + 0.35 * harm + 0.3 * vib; if s2 > best2S { best2 = (h, sat); best2S = s2 } }
      }
    }
    func paler(_ p: (Double, Double)) -> (Double, Double, Double) {
      var sat = p.1
      for _ in 0..<12 where cOf(p.0, sat) < 4.5 { sat = max(0, sat - 0.07) }
      return rgbOf(h: p.0, s: sat, v: 1)
    }
    let a = paler(best), a2 = paler(best2)
    let ink = (1 + (a.0 - 1) * 0.07, 1 + (a.1 - 1) * 0.07, 1 + (a.2 - 1) * 0.07)
    let shade = rgbOf(h: dom, s: grey ? 0 : 0.55, v: 0.09)
    return CaptionPalette(accent: hexOf(a.0, a.1, a.2), accent2: hexOf(a2.0, a2.1, a2.2), ink: hexOf(ink.0, ink.1, ink.2), shade: hexOf(shade.0, shade.1, shade.2),
                          bg: hexOf(bg.0.0, bg.0.1, bg.0.2), contrast: (contrast(lum(a.0, a.1, a.2), bgEff) * 100).rounded() / 100)
  }
}
