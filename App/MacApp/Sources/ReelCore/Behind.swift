// Text behind the speaker (Sankalp, 2 Dec 2026), brought over from Subtle's behind you styles (github.com/0xpratzyy/subtle,
// MIT; its scripts/vision-matte uses the same Apple Vision cut out). With a caption style's behind on, the highlighted word
// of each caption line is drawn giant behind the person: ReelCompositor lays the word over the picture and then the
// person, cut out of the same frame by Vision's person segmentation, back over it. Each word is checked on its own first,
// on a frame from its middle: when the person would cover most of it (a close up), it is drawn in front instead, so it is
// never lost. The preview and the export draw it the same way, through the same compositor.
import AVFoundation
import CoreImage
import Foundation
import Vision

public struct BehindPiece: @unchecked Sendable {
  public var t0: Double // output seconds after the speed
  public var t1: Double
  public var image: CIImage // the giant word, its extent from 0,0
  public var center: CGPoint // where its middle sits, Core Image's bottom left space of the render
  public var front: Bool // drawn over the person, not behind
  public var text: String
  public var letters: [(image: CIImage, x: CGFloat)]? = nil // with letters rise: each letter alone, x from the word's left
  public var floor: CGFloat = 0 // with letters rise: the line they climb out of, up from the word's bottom
}

public enum Behind {
  static let IN = 0.3, OUT = 0.17 // seconds the word takes to come in and to go

  // The giant words of a project's captions, with their times and where each is drawn. Empty unless the caption style has
  // behind on and the captions are burned in.
  public static func pieces(_ l: Loaded, _ plan: Plan, speed: Double, render: CGSize, setup: CaptionSetup? = nil, captions: Bool? = nil) async -> [BehindPiece] {
    let edl = l.project.edits
    let setup = setup ?? Captions.setup(l, plan, speed: speed, frame: render)
    let style = setup.style
    guard style.behind == true, captions ?? exportFlags(edl, hasWords: l.hasAnyWords).captions else { return [] }
    let lines = setup.lines
    let center = Captions.behindCenter(style, frame: render)
    var out: [BehindPiece] = []
    var pictures: [String: (CGImage, CGSize)] = [:]
    for line in lines {
      guard let w = line.words.first(where: \.em), line.e > line.s else { continue }
      guard let pic = pictures[w.w] ?? Captions.behindImage(w.w, style: style, frame: render, scale: 1) else { continue }
      pictures[w.w] = pic
      let rect = CGRect(x: center.x - pic.1.width / 2, y: center.y - pic.1.height / 2, width: pic.1.width, height: pic.1.height)
      let covered = await coverage(l, plan, speed: speed, at: (w.s + w.e) / 2, rect: rect, render: render)
      var piece = BehindPiece(t0: line.s, t1: line.e, image: CIImage(cgImage: pic.0), center: center, front: (covered ?? 0) > 0.55, text: w.w)
      if style.letters == "rise", let ls = Captions.behindLetters(w.w, style: style, frame: render) {
        piece.letters = ls.letters.map { (CIImage(cgImage: $0.image), $0.x) }
        piece.floor = ls.floor
      }
      out.append(piece)
    }
    return out
  }

  // How much of `rect` (bottom left space of the render) the person covers at output time t, 0 to 1, from the video's own
  // frame filled into the render's shape. Nil when the frame or the cut out cannot be read.
  static func coverage(_ l: Loaded, _ plan: Plan, speed: Double, at t: Double, rect: CGRect, render: CGSize) async -> Double? {
    guard let hit = locate(plan, editOf(plan, t * speed)) else { return nil }
    let file = hit.clip.source == MAIN ? l.project.main.file : l.project.edits.sources.first { $0.id == hit.clip.source }?.file ?? ""
    let gen = AVAssetImageGenerator(asset: AVURLAsset(url: URL(fileURLWithPath: file)))
    gen.appliesPreferredTrackTransform = true
    gen.maximumSize = CGSize(width: 720, height: 720)
    gen.requestedTimeToleranceBefore = CMTime(seconds: 0.1, preferredTimescale: 600); gen.requestedTimeToleranceAfter = CMTime(seconds: 0.1, preferredTimescale: 600)
    guard let cg = try? await gen.image(at: CMTime(seconds: hit.sourceTime, preferredTimescale: 600)).image else { return nil }
    // The frame filled into the render's shape, as the export fills it, at the render's size.
    var img = CIImage(cgImage: cg)
    let fill = max(render.width / img.extent.width, render.height / img.extent.height)
    img = img.transformed(by: CGAffineTransform(scaleX: fill, y: fill))
    img = img.transformed(by: CGAffineTransform(translationX: (render.width - img.extent.width) / 2 - img.extent.minX, y: (render.height - img.extent.height) / 2 - img.extent.minY))
    guard let m = mask(img.cropped(to: CGRect(origin: .zero, size: render)), quality: .accurate) else { return nil }
    let area = rect.intersection(CGRect(origin: .zero, size: render))
    guard !area.isEmpty else { return 0 }
    let avg = m.applyingFilter("CIAreaAverage", parameters: [kCIInputExtentKey: CIVector(cgRect: area)])
    var px = [UInt8](repeating: 0, count: 4)
    context.render(avg, toBitmap: &px, rowBytes: 4, bounds: CGRect(x: 0, y: 0, width: 1, height: 1), format: .RGBA8, colorSpace: nil)
    return Double(px[0]) / 255
  }

  static let context = CIContext(options: [.workingColorSpace: NSNull(), .outputColorSpace: NSNull(), .cacheIntermediates: false])

  // The person in a picture as a matte, white where they are, the size and place of the picture. Nil when Vision cannot
  // read it.
  public static func mask(_ img: CIImage, quality: VNGeneratePersonSegmentationRequest.QualityLevel = .balanced) -> CIImage? {
    let e = img.extent
    guard e.width > 1, e.height > 1 else { return nil }
    let req = VNGeneratePersonSegmentationRequest()
    req.qualityLevel = quality
    req.outputPixelFormat = kCVPixelFormatType_OneComponent8
    let source = img.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY))
    let handler = VNImageRequestHandler(ciImage: source, options: [:])
    guard (try? handler.perform([req])) != nil, let buf = req.results?.first?.pixelBuffer else { return nil }
    let m = CIImage(cvPixelBuffer: buf)
    return m.transformed(by: CGAffineTransform(scaleX: e.width / m.extent.width, y: e.height / m.extent.height))
      .transformed(by: CGAffineTransform(translationX: e.minX, y: e.minY))
  }

  // The frame at output time t with the giant word over the picture and the person back over the word. `person` is the
  // picture the person is cut out of: the video alone, before face windows.
  static func draw(_ frame: CIImage, person: CIImage, _ pieces: [BehindPiece], at t: Double) -> CIImage {
    guard let p = pieces.first(where: { t >= $0.t0 - 0.0005 && t < $0.t1 + 0.0005 }) else { return frame }
    if p.letters != nil { return rise(frame, person: person, p, at: t) }
    let inP = max(0, min(1, (t - p.t0) / IN)), outP = max(0, min(1, (p.t1 - t) / OUT))
    let a = CGFloat(min(inP, outP))
    guard a > 0.01 else { return frame }
    let ease = 1 - pow(1 - inP, 3)
    let scale = 1.06 - 0.06 * ease // it settles into place as it comes in
    let w = p.image.extent.width, h = p.image.extent.height
    let word = p.image
      .applyingFilter("CIColorMatrix", parameters: ["inputRVector": CIVector(x: a, y: 0, z: 0, w: 0), "inputGVector": CIVector(x: 0, y: a, z: 0, w: 0),
                                                    "inputBVector": CIVector(x: 0, y: 0, z: a, w: 0), "inputAVector": CIVector(x: 0, y: 0, z: 0, w: a)])
      .transformed(by: CGAffineTransform(translationX: -w / 2, y: -h / 2).concatenating(CGAffineTransform(scaleX: scale, y: scale)).concatenating(CGAffineTransform(translationX: p.center.x, y: p.center.y)))
    let over = word.composited(over: frame)
    if p.front { return over }
    guard let m = mask(person) else { return over }
    return person.applyingFilter("CIBlendWithMask", parameters: [kCIInputBackgroundImageKey: over, kCIInputMaskImageKey: m]).cropped(to: frame.extent)
  }

  // Subtle's rise: the giant word stands up letter by letter out of a line at its feet, each letter climbing with a small
  // overshoot a beat after the one before, and sinks back into it, last letter first, as the line ends. The person is laid
  // back over it, so behind them the letters climb out of their shoulders.
  static func rise(_ frame: CIImage, person: CIImage, _ p: BehindPiece, at t: Double) -> CIImage {
    guard let letters = p.letters, !letters.isEmpty else { return frame }
    let w = p.image.extent.width, h = p.image.extent.height
    let left = p.center.x - w / 2, bottom = p.center.y - h / 2
    let floorY = bottom + p.floor
    let drop = h * 1.1
    let stagger = 1.3 / 30, inT = 0.4, outT = 8.0 / 30
    let n = letters.count
    var word = CIImage.empty()
    for (k, l) in letters.enumerated() {
      let tIn = (t - p.t0 - Double(k) * stagger) / inT
      let tOut = (t - (p.t1 - outT) - Double(n - 1 - k) * stagger * 0.6) / outT
      guard tIn > 0 else { continue }
      let up = Captions.easeOutBack(min(1, tIn), 1.0), down = max(0, min(1, tOut))
      let dy = drop * CGFloat(1 - up) + drop * CGFloat(down * down)
      if dy >= drop { continue }
      let placed = l.image.transformed(by: CGAffineTransform(translationX: left + l.x, y: bottom - dy))
      // Only the part above the floor shows: the letter comes up out of it.
      word = placed.cropped(to: CGRect(x: placed.extent.minX - 4, y: floorY, width: placed.extent.width + 8, height: placed.extent.maxY - floorY + 4)).composited(over: word)
    }
    let over = word.composited(over: frame)
    if p.front { return over }
    guard let m = mask(person) else { return over }
    return person.applyingFilter("CIBlendWithMask", parameters: [kCIInputBackgroundImageKey: over, kCIInputMaskImageKey: m]).cropped(to: frame.extent)
  }
}
