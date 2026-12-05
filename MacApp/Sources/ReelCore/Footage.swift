// What the captions need to know about the picture under them (Sankalp, 2 Dec 2026), brought over from Subtle's footage
// passes (github.com/0xpratzyy/subtle, MIT: scripts/cuts.py, legibility.py and placement.py with its vision-subject tool).
// A few frames of the reel are looked at once: three in each caption line and the two either side of each cut between
// clips. Each is kept as a coarse grid (the frame cut into cells a 24th of its short side): the cell's mean colour, how
// light its darkest, middle and lightest parts are, and how busy it is (edges and texture), plus the faces and hands Apple
// Vision finds in it. That is enough for the four uses: a cut is where the grids either side differ (CaptionFit cuts), the
// help a caption needs is read from the cells under it (legibility), an accent colour is picked from all the cells (the
// palette), and a caption is moved off the faces and hands (placement). The grids are kept on disk by video and time in
// _cache/footage, so they are worked out once, in the background in the app and before an export.
import AVFoundation
import CoreGraphics
import CryptoKit
import Foundation
import Vision

public struct FrameInfo: Codable, Sendable {
  public var cols: Int
  public var rows: Int
  public var rgb: Data // 3 bytes a cell, the mean colour, rows from the top of the frame
  public var lum: Data // 3 bytes a cell: the relative luminance (WCAG) of its darkest tenth, its mean and its lightest tenth, 0 to 255
  public var busy: Data // 1 byte a cell: edges and texture, 0 to 255
  public var faces: [[Double]]? // x, y, w, h as shares of the frame from its top left; nil until looked for
  public var hands: [[Double]]?

  // The cells whose middles fall in `r` (shares of the frame, from the top left), at least the one under its middle.
  func cells(in r: CGRect) -> [Int] {
    let c0 = max(0, Int((r.minX * Double(cols)).rounded(.down))), c1 = min(cols - 1, Int((r.maxX * Double(cols)).rounded(.up)) - 1)
    let r0 = max(0, Int((r.minY * Double(rows)).rounded(.down))), r1 = min(rows - 1, Int((r.maxY * Double(rows)).rounded(.up)) - 1)
    var out: [Int] = []
    if c0 <= c1 && r0 <= r1 {
      for y in r0...r1 { for x in c0...c1 {
        let mx = (Double(x) + 0.5) / Double(cols), my = (Double(y) + 0.5) / Double(rows)
        if r.contains(CGPoint(x: mx, y: my)) { out.append(y * cols + x) }
      } }
    }
    if out.isEmpty {
      let x = max(0, min(cols - 1, Int(r.midX * Double(cols)))), y = max(0, min(rows - 1, Int(r.midY * Double(rows))))
      out = [y * cols + x]
    }
    return out
  }
}

public enum Footage {
  public static let CELLS = 24 // across the frame's short side
  static let PX = 10 // pixels of a cell when the grid is worked out

  // ------------------------------------------------------------------------------------------------------------------
  // The cache: by video file (its path, size and date) and frame shape, then by tenth of a second in the file.

  static let lock = NSLock()
  nonisolated(unsafe) static var memory: [String: [Int: FrameInfo]] = [:]
  nonisolated(unsafe) static var loaded = Set<String>()

  static func fileKey(_ path: String, render: CGSize) -> String {
    let a = try? FileManager.default.attributesOfItem(atPath: path)
    let size = (a?[.size] as? NSNumber)?.int64Value ?? 0
    let date = (a?[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
    let shape = render.width > render.height ? "w\(Int((render.width / render.height * 100).rounded()))" : "t\(Int((render.height / max(1, render.width) * 100).rounded()))"
    let digest = SHA256.hash(data: Data("\(path)|\(size)|\(Int(date))|\(shape)|v1".utf8))
    return digest.prefix(12).map { String(format: "%02x", $0) }.joined()
  }

  static func cacheURL(_ key: String) -> URL { Store.root.appendingPathComponent("_cache/footage/\(key).json") }

  static func table(_ key: String) -> [Int: FrameInfo] {
    if !loaded.contains(key) {
      loaded.insert(key)
      if let d = try? Data(contentsOf: cacheURL(key)), let t = try? JSONDecoder().decode([String: FrameInfo].self, from: d) {
        var m = memory[key] ?? [:]
        for (k, v) in t { if let i = Int(k), m[i] == nil { m[i] = v } }
        memory[key] = m
      }
    }
    return memory[key] ?? [:]
  }

  static func save(_ key: String) {
    let t = Dictionary(uniqueKeysWithValues: (memory[key] ?? [:]).map { (String($0.key), $0.value) })
    guard let d = try? JSONEncoder().encode(t) else { return }
    let url = cacheURL(key)
    try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    try? d.write(to: url, options: .atomic)
  }

  public static func tenth(_ t: Double) -> Int { Int((t * 10).rounded()) }

  // The frame of `path` at `t` seconds of the file, when it has been looked at.
  public static func info(_ path: String, _ t: Double, render: CGSize, faces: Bool = false) -> FrameInfo? {
    lock.lock(); defer { lock.unlock() }
    let f = table(fileKey(path, render: render))[tenth(t)]
    if faces && f?.faces == nil { return nil }
    return f
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Where an output time is in the videos.

  public struct Spot: Hashable, Sendable { public var path: String; public var t: Double }

  // The file and the time in it shown at output second `t` (after the speed).
  public static func spot(_ l: Loaded, _ plan: Plan, speed: Double, at t: Double) -> Spot? {
    let o = t * speed
    guard let seg = plan.segments.first(where: { o >= $0.outStart && o < $0.outEnd }) ?? (o >= (plan.segments.last?.outEnd ?? 0) ? plan.segments.last : plan.segments.first) else { return nil }
    let file = seg.source == MAIN ? l.project.main.file : l.project.edits.sources.first { $0.id == seg.source }?.file ?? ""
    guard !file.isEmpty else { return nil }
    return Spot(path: file, t: max(seg.inn, min(seg.out - 0.02, seg.inn + (o - seg.outStart))))
  }

  // Each join between two clips of the output: its time (output seconds after the speed), the frames either side, and
  // whether it is a cut for certain (a clip of another video). A join that carries on the same video where it left off
  // is no cut and is left out.
  public struct Join: Sendable { public var t: Double; public var prior: Spot; public var before: Spot; public var after: Spot; public var hard: Bool }
  public static func joins(_ l: Loaded, _ plan: Plan, speed: Double) -> [Join] {
    var out: [Join] = []
    let segs = plan.segments
    func file(_ id: String) -> String { id == MAIN ? l.project.main.file : l.project.edits.sources.first { $0.id == id }?.file ?? "" }
    for i in segs.indices.dropFirst() {
      let a = segs[i - 1], b = segs[i]
      if a.source == b.source && abs(b.inn - a.out) < 0.05 { continue }
      let before = max(0, a.out - 0.08)
      out.append(Join(t: b.outStart / speed, prior: Spot(path: file(a.source), t: max(0, before - 0.2)), before: Spot(path: file(a.source), t: before),
                      after: Spot(path: file(b.source), t: min(b.out, b.inn + 0.12)), hard: file(a.source) != file(b.source)))
    }
    return out
  }

  // How different two frames are, 0 to 1: the mean difference of their cells' colours.
  public static func difference(_ a: FrameInfo, _ b: FrameInfo) -> Double {
    guard a.cols == b.cols, a.rows == b.rows, a.rgb.count == b.rgb.count, !a.rgb.isEmpty else { return 1 }
    var sum = 0
    for i in 0..<a.rgb.count { sum += abs(Int(a.rgb[i]) - Int(b.rgb[i])) }
    return Double(sum) / Double(a.rgb.count) / 255
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Looking at frames.

  actor Gate { func run<T: Sendable>(_ f: @Sendable () async -> T) async -> T { await f() } }
  static let gate = Gate()

  // Looks at every spot not yet in the cache (and for faces and hands in those that have not had them looked for, with
  // `faces`), and keeps the grids. True when anything new was found.
  @discardableResult
  public static func look(_ spots: [Spot], render: CGSize, faces: Bool) async -> Bool {
    await gate.run {
      let need: [String: [Double]] = lock.withLock {
        var need: [String: [Double]] = [:]
        for s in Set(spots.map { Spot(path: $0.path, t: Double(tenth($0.t)) / 10) }) {
          let have = table(fileKey(s.path, render: render))[tenth(s.t)]
          if have == nil || (faces && have?.faces == nil) { need[s.path, default: []].append(s.t) }
        }
        return need
      }
      if need.isEmpty { return false }
      var any = false
      for (path, times) in need {
        guard FileManager.default.fileExists(atPath: path) else { continue }
        let key = fileKey(path, render: render)
        let gen = AVAssetImageGenerator(asset: AVURLAsset(url: URL(fileURLWithPath: path)))
        gen.appliesPreferredTrackTransform = true
        gen.maximumSize = CGSize(width: 720, height: 720)
        gen.requestedTimeToleranceBefore = CMTime(seconds: 0.04, preferredTimescale: 600)
        gen.requestedTimeToleranceAfter = CMTime(seconds: 0.04, preferredTimescale: 600)
        var found: [Int: FrameInfo] = [:]
        for await r in gen.images(for: times.sorted().map { CMTime(seconds: $0, preferredTimescale: 600) }) {
          guard let img = try? r.image else { continue }
          var info = analyse(img, render: render)
          if faces { let v = subject(img, render: render); info.faces = v.faces; info.hands = v.hands }
          else {
            let old = lock.withLock { table(key)[tenth(r.requestedTime.seconds)] }
            info.faces = old?.faces; info.hands = old?.hands
          }
          found[tenth(r.requestedTime.seconds)] = info
        }
        if found.isEmpty { continue }
        any = true
        lock.withLock {
          var m = table(key)
          for (k, v) in found { m[k] = v }
          memory[key] = m
          save(key)
        }
      }
      return any
    }
  }

  // Where a frame of the source lands in the render: fitted and centred, as the composition places a clip.
  static func fitted(_ size: CGSize, in render: CGSize) -> CGRect {
    let s = min(render.width / size.width, render.height / size.height)
    return CGRect(x: (render.width - size.width * s) / 2, y: (render.height - size.height * s) / 2, width: size.width * s, height: size.height * s)
  }

  // The grid of a frame laid in the render's shape.
  static func analyse(_ img: CGImage, render: CGSize) -> FrameInfo {
    let portrait = render.height >= render.width
    let cols = portrait ? CELLS : max(1, Int((Double(CELLS) * render.width / render.height).rounded()))
    let rows = portrait ? max(1, Int((Double(CELLS) * render.height / render.width).rounded())) : CELLS
    let W = cols * PX, H = rows * PX
    var px = [UInt8](repeating: 0, count: W * H * 4)
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    px.withUnsafeMutableBytes { buf in
      guard let ctx = CGContext(data: buf.baseAddress, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return }
      ctx.setFillColor(CGColor(gray: 0, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: W, height: H))
      ctx.interpolationQuality = .medium
      let r = fitted(CGSize(width: img.width, height: img.height), in: CGSize(width: W, height: H))
      ctx.draw(img, in: r)
    }
    // Rows in memory run from the top of the picture down.
    var lin = [Double](repeating: 0, count: 256)
    for i in 0..<256 { let c = Double(i) / 255; lin[i] = c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4) }
    var L = [Double](repeating: 0, count: W * H)
    for i in 0..<(W * H) { L[i] = 0.2126 * lin[Int(px[i * 4])] + 0.7152 * lin[Int(px[i * 4 + 1])] + 0.0722 * lin[Int(px[i * 4 + 2])] }
    var rgb = Data(count: cols * rows * 3), lum = Data(count: cols * rows * 3), busy = Data(count: cols * rows)
    for cy in 0..<rows { for cx in 0..<cols {
      var r = 0, g = 0, b = 0
      var ls: [Double] = []; ls.reserveCapacity(PX * PX)
      var grad = 0.0, n = 0
      for y in (cy * PX)..<((cy + 1) * PX) { for x in (cx * PX)..<((cx + 1) * PX) {
        let i = y * W + x
        r += Int(px[i * 4]); g += Int(px[i * 4 + 1]); b += Int(px[i * 4 + 2])
        ls.append(L[i])
        if x + 1 < W && y + 1 < H { grad += hypot(L[i + 1] - L[i], L[i + W] - L[i]); n += 1 }
      } }
      let c = cy * cols + cx, count = PX * PX
      rgb[c * 3] = UInt8(r / count); rgb[c * 3 + 1] = UInt8(g / count); rgb[c * 3 + 2] = UInt8(b / count)
      ls.sort()
      let mean = ls.reduce(0, +) / Double(ls.count)
      let sd = sqrt(ls.reduce(0) { $0 + ($1 - mean) * ($1 - mean) } / Double(ls.count))
      func q(_ v: Double) -> UInt8 { UInt8(max(0, min(255, (v * 255).rounded()))) }
      lum[c * 3] = q(ls[ls.count / 10]); lum[c * 3 + 1] = q(mean); lum[c * 3 + 2] = q(ls[ls.count * 9 / 10])
      // Subtle's busyness: the mean edge strength and the spread of light, each against what reads as very busy.
      let edge = n > 0 ? grad / Double(n) : 0
      busy[c] = q(min(1, 0.6 * min(1, edge / 0.05) + 0.4 * min(1, sd / 0.25)))
    } }
    return FrameInfo(cols: cols, rows: rows, rgb: rgb, lum: lum, busy: busy, faces: nil, hands: nil)
  }

  // The faces and hands Apple Vision finds in a frame, as shares of the render from its top left.
  static func subject(_ img: CGImage, render: CGSize) -> (faces: [[Double]], hands: [[Double]]) {
    let fit = fitted(CGSize(width: img.width, height: img.height), in: render)
    // A box Vision gives (bottom left, shares of the image) as shares of the render from its top left.
    func place(_ b: CGRect) -> [Double] {
      let x = fit.minX + b.minX * fit.width, w = b.width * fit.width
      let yTop = fit.minY + (1 - b.maxY) * fit.height, h = b.height * fit.height
      return [x / render.width, yTop / render.height, w / render.width, h / render.height]
    }
    let face = VNDetectFaceRectanglesRequest()
    let hand = VNDetectHumanHandPoseRequest(); hand.maximumHandCount = 2
    let handler = VNImageRequestHandler(cgImage: img, options: [:])
    try? handler.perform([face, hand])
    let faces = (face.results ?? []).filter { $0.confidence > 0.5 }.map { place($0.boundingBox) }
    var hands: [[Double]] = []
    for h in hand.results ?? [] {
      guard let pts = try? h.recognizedPoints(.all) else { continue }
      let good = pts.values.filter { $0.confidence > 0.3 }.map(\.location)
      guard good.count >= 4, let x0 = good.map(\.x).min(), let x1 = good.map(\.x).max(), let y0 = good.map(\.y).min(), let y1 = good.map(\.y).max() else { continue }
      hands.append(place(CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)))
    }
    return (faces, hands)
  }
}
