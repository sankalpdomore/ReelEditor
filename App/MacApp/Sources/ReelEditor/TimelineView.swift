// The timeline, in edit time (the clips end to end, cuts shown where they are): a ruler, the video clips with their
// filmstrips, the waveform, the words, and the animation layer whose blocks can be moved and stretched. It is drawn in
// tiles, so a long video only draws what is on screen. Drag across it to select a range, click to move the playhead.
import AppKit
import ReelCore
import SwiftUI

// Where each lane sits, top to bottom, in the web timeline's order: the ruler, the animation layer, the video, its
// sound, the voice over and the words (the captions). Every layer has a height of its own that never changes, and the
// timeline's height is dragged apart from them (Sankalp, 2 Nov 2026): the room past the last layer is left empty, and a
// timeline shorter than its layers scrolls up and down. The video is 80 points, the waveform 40.
struct Lanes: Equatable {
  static let minHeight: Double = Lanes().height // the whole timeline's lanes; the name is kept from when it could grow
  let ruler: ClosedRange<Double>, video: ClosedRange<Double>, audio: ClosedRange<Double>, words: ClosedRange<Double>, voice: ClosedRange<Double>, anim: ClosedRange<Double>
  let music: ClosedRange<Double> // the music bed, under the captions (Sankalp, 24 Nov 2026)
  let filter: ClosedRange<Double> // the filter over the picture, above the video (Sankalp, 24 Nov 2026)
  let height: Double

  init() {
    let vh: Double = 80, ah: Double = 40
    ruler = 0...28
    anim = 32...68
    filter = 76...104
    video = 112...(112 + vh)
    audio = (video.upperBound + 8)...(video.upperBound + 8 + ah)
    voice = (audio.upperBound + 8)...(audio.upperBound + 40) // the Voice over layer: audio overlays
    words = (voice.upperBound + 8)...(voice.upperBound + 32)
    music = (words.upperBound + 8)...(words.upperBound + 48)
    height = music.upperBound + 8
  }
}

private struct LanesKey: EnvironmentKey { static let defaultValue = Lanes() }
extension EnvironmentValues { var lanes: Lanes { get { self[LanesKey.self] } set { self[LanesKey.self] = newValue } } }

private let TILE: Double = 640

func timecode(_ t: Double) -> String {
  let m = Int(t) / 60, s = t - Double(m * 60)
  return String(format: "%d:%05.2f", m, s)
}

struct TimelineView: View {
  @ObservedObject var model: EditorModel
  var height: Double = Lanes.minHeight + 14 // the height under the toolbar, set by dragging its divider
  @State private var dragFrom: Double? = nil
  @State private var scrollX: Double = 0 // how far the lanes are scrolled, for zooming around the pointer
  @State private var scrollY: Double = 0 // and down, for the names column to follow
  @State private var pinchBase: Double? = nil
  @State private var wheel = TimelineWheel()
  @State private var position = ScrollPosition(point: .zero)
  // The gap between the layer names and time zero, and after the end, as the web timeline has them (LABEL_GAP 48, PAD 24).
  static let pad: Double = 48
  static let endPad: Double = 24

  var body: some View {
    let lanes = Lanes()
    let width = max(1, model.shownLength) * model.zoom
    let tiles = Int(ceil(width / TILE))
    // The lanes scroll both ways in one scroll view, so its scroll bars sit at the timeline's bottom and right edges
    // however tall it is dragged (Sankalp, 2 Nov 2026); the names column follows the lanes up and down.
    HStack(spacing: 0) {
    LaneNames(model: model)
      .offset(y: -scrollY)
      .frame(width: 160, height: height, alignment: .topLeading)
      .clipped()
    Hairline(vertical: true)
      ScrollView([.horizontal, .vertical]) {
        ZStack(alignment: .topLeading) {
          LazyHStack(spacing: 0) {
            ForEach(0..<tiles, id: \.self) { i in
              TimelineTile(model: model, t0: Double(i) * TILE / model.zoom, t1: min(Double(i + 1) * TILE, width) / model.zoom)
                .frame(width: min(TILE, width - Double(i) * TILE), height: lanes.height)
                .id(i)
            }
          }
          ClipHitLane(model: model).allowsHitTesting(!model.claudeEditing) // no trims or moves while Claude edits
          // Final view closes the cuts up, so there are none to click.
          if !model.finalView { CutLane(model: model).allowsHitTesting(!model.claudeEditing) }
          FocusBand(model: model)
          SelectionBand(model: model)
          RangeMenu(model: model)
          VoiceOverLane(model: model).allowsHitTesting(!model.claudeEditing)
          MusicLane(model: model).allowsHitTesting(!model.claudeEditing)
          FilterLane(model: model).allowsHitTesting(!model.claudeEditing)
          AnimationLane(model: model).allowsHitTesting(!model.claudeEditing)
          Playhead(model: model, clock: model.clock) { x in position.scrollTo(point: CGPoint(x: x, y: scrollY)) }
        }
        .frame(width: width, height: lanes.height, alignment: .topLeading)
        .coordinateSpace(.named("cutlane"))
        .contentShape(Rectangle())
        .gesture(DragGesture(minimumDistance: 0).onChanged { g in
          let a = model.at(g.startLocation.x), b = model.at(g.location.x)
          if abs(g.translation.width) < 3 || model.claudeEditing { return } // no range selected while Claude edits
          dragFrom = a
          model.selectedWords = nil
          model.selection = ReelCore.Range(s: max(0, min(a, b)), e: min(model.plan.editDuration, max(a, b)))
        }.onEnded { g in
          if abs(g.translation.width) < 3 {
            model.selection = nil; model.selectedWords = nil; model.selectedAnimation = nil; model.selectedCut = nil
            model.seek(model.at(g.location.x))
          }
          dragFrom = nil
        })
        .padding(.leading, Self.pad).padding(.trailing, Self.endPad)
        // A click in the gap before time zero takes the playhead to the start, and in the gap after the end to the end
        // (Sankalp, 2 Nov 2026).
        .background(Color.clear.contentShape(Rectangle()).onTapGesture { p in
          model.selection = nil; model.selectedWords = nil; model.selectedAnimation = nil
          model.seek(p.x < Self.pad ? 0 : model.plan.editDuration)
        })
      }
      .scrollPosition($position)
      .defaultScrollAnchor(.topLeading) // lanes smaller than the timeline sit at its top left, not in its middle
      .scrollBounceBehavior(.basedOnSize)
      .onScrollGeometryChange(for: CGPoint.self, of: { $0.contentOffset }) { _, o in scrollX = o.x; scrollY = max(0, o.y) }
      // A trackpad pinch zooms the timeline, keeping the moment under the fingers where it is.
      .simultaneousGesture(MagnifyGesture()
        .onChanged { v in
          let base = pinchBase ?? model.zoom
          pinchBase = base
          zoom(to: base * v.magnification, around: v.startLocation.x)
        }
        .onEnded { _ in pinchBase = nil })
      // Where the pointer is over the lanes, for zooming with the wheel around it.
      .onContinuousHover { phase in
        if case .active(let p) = phase { wheel.hoverX = p.x } else { wheel.hoverX = nil }
      }
    }
    .onAppear {
      wheel.zoom = { factor, p in zoom(to: model.zoom * factor, around: p) }
      wheel.start()
    }
    // The timeline scrolls to what Claude works on, as the transcript does, unless the video is playing.
    .onChange(of: model.agentFocus?.start) { _, s in
      guard let s, !model.clock.playing else { return }
      withAnimation(.easeInOut(duration: 0.4)) { position.scrollTo(point: CGPoint(x: max(0, model.px(s) - 48), y: scrollY)) }
    }
    .onDisappear { wheel.stop() }
    .frame(height: height, alignment: .top)
    .environment(\.lanes, lanes)
    .background(Ink.page)
  }

  // Zooms the timeline to z points per second, keeping the moment at p (points from the lanes' left edge) where it is.
  func zoom(to z: Double, around p: Double) {
    let t = (scrollX + p - Self.pad) / model.zoom
    let z = max(1, min(160, z))
    model.zoom = z
    position.scrollTo(point: CGPoint(x: max(0, t * z + Self.pad - p), y: scrollY))
  }
}

// Command or Control with the mouse wheel, or a two finger scroll, zooms the timeline around the pointer while the
// pointer is over it, as a pinch does (Sankalp, 2 Nov 2026). Up or away zooms in. Without the keys, scrolling scrolls.
final class TimelineWheel {
  var hoverX: Double? = nil
  var zoom: ((Double, Double) -> Void)? = nil
  private var monitor: Any? = nil

  func start() {
    guard monitor == nil else { return }
    monitor = NSEvent.addLocalMonitorForEvents(matching: .scrollWheel) { [weak self] e in
      guard let self, let p = self.hoverX, !e.modifierFlags.intersection([.command, .control]).isEmpty else { return e }
      // The way the wheel or fingers moved, whatever the natural scrolling setting.
      let d = (e.isDirectionInvertedFromDevice ? -1 : 1) * Double(e.scrollingDeltaY)
      if d == 0 { return abs(e.scrollingDeltaX) > 0 ? nil : e }
      // A trackpad sends points, a mouse wheel sends lines: one notch of a wheel is the same step as = and -.
      let factor = e.hasPreciseScrollingDeltas ? exp(max(-40, min(40, d)) * 0.01) : pow(1.25, max(-4, min(4, d)))
      self.zoom?(factor, p)
      return nil
    }
  }

  func stop() {
    if let monitor { NSEvent.removeMonitor(monitor) }
    monitor = nil
  }
}

// The column of layer names on the left of the timeline, each beside its lane, with Add layer at the top.
struct LaneNames: View {
  @Environment(\.lanes) private var lanes
  @ObservedObject var model: EditorModel
  @State private var adding = false

  var body: some View {
    ZStack(alignment: .topLeading) {
      Button { adding.toggle() } label: { name("Add layer", "plus") }
        .buttonStyle(.plain)
        .disabled(model.claudeEditing).opacity(model.claudeEditing ? 0.4 : 1)
        .frame(height: lanes.ruler.upperBound - lanes.ruler.lowerBound)
        .popover(isPresented: $adding, arrowEdge: .trailing) {
          OptionList(options: [("clip", "Video clip at the end"), ("audio", "Audio at the playhead"), ("face", "Face video at the playhead"), ("music", "Music from a YouTube link"), ("musicFile", "Music from a file")] + ANIMATION_KINDS.map { ("anim:" + $0.id, "Animation: " + $0.title) },
                     icons: ["clip": "film-strip", "audio": "waveform", "face": "user-square", "music": "youtube-logo", "musicFile": "music-notes"].merging(Dictionary(uniqueKeysWithValues: ANIMATION_KINDS.map { ("anim:" + $0.id, "sparkle") })) { a, _ in a }) { id in
            adding = false
            if id == "clip" {
              let panel = NSOpenPanel()
              panel.allowedContentTypes = [.mpeg4Movie, .quickTimeMovie, .movie]
              if panel.runModal() == .OK, let u = panel.url { model.run("add_clip", ["path": .string(u.path)]) }
            } else if id == "audio" { model.chooseOverlay(at: model.clock.time, muteClip: nil) }
            else if id == "face" { model.chooseFace() }
            else if id == "music" { model.prompt = .musicLink }
            else if id == "musicFile" { model.chooseMusicFile() }
            else if let k = ANIMATION_KINDS.first(where: { "anim:" + $0.id == id }) { model.addAnimation(k) }
          }
        }
        .offset(y: lanes.ruler.lowerBound)
      row("Animation", "magic-wand", lanes.anim)
      // The Filter name opens the filters, as the layer does (Sankalp, 24 Nov 2026).
      name("Filter", "aperture").frame(height: lanes.filter.upperBound - lanes.filter.lowerBound).offset(y: lanes.filter.lowerBound)
        .onTapGesture(coordinateSpace: .named("editor")) { at in model.show(.filters, at: at) }
        .help("Filters over the whole picture, 20 to pick from")
      row("Video", "film-strip", lanes.video)
      // The Audio name opens the Voice card: how loud the voices are, up to 1000%, and their tone (Sankalp, 2 Nov 2026).
      name("Audio", "waveform").frame(height: lanes.audio.upperBound - lanes.audio.lowerBound).offset(y: lanes.audio.lowerBound)
        .onTapGesture(coordinateSpace: .named("editor")) { at in model.show(.voice, at: at) }
        .help("Voice volume, up to 1000%, and its bass and treble")
      row("Voice and face", "microphone", lanes.voice)
      // The Captions name opens the Captions card: their look and where they are hidden (Sankalp, 2 Nov 2026).
      name("Captions", "closed-captioning").frame(height: lanes.words.upperBound - lanes.words.lowerBound).offset(y: lanes.words.lowerBound)
        .onTapGesture(coordinateSpace: .named("editor")) { at in model.show(.captions, at: at) }
        .help("Caption style, and where the captions are hidden")
      // The Music name asks for a YouTube link when there is no music, and slips the song when there is.
      name("Music", "music-notes").frame(height: lanes.music.upperBound - lanes.music.lowerBound).offset(y: lanes.music.lowerBound)
        .onTapGesture { if model.musicSettings == nil { model.prompt = .musicLink } else { model.beginSlip() } }
        .help(model.musicSettings == nil ? "Add music from a YouTube link" : "Slip the song: choose the part of it that plays")
    }
    .frame(width: 160, height: lanes.height, alignment: .topLeading)
    .padding(.top, 0)
  }

  func name(_ text: String, _ icon: String) -> some View {
    HStack(spacing: 8) { Icon(icon, size: Look.pick(16, 14)).foregroundStyle(Ink.muted); Text(text).font(.inter(Look.pick(14, 12), Look.pick(.regular, .medium))).foregroundStyle(Ink.text) }
      .padding(.leading, 16)
      .frame(width: 160, alignment: .leading)
      .contentShape(Rectangle())
  }

  func row(_ text: String, _ icon: String, _ r: ClosedRange<Double>) -> some View {
    name(text, icon).frame(height: r.upperBound - r.lowerBound).offset(y: r.lowerBound)
  }
}

// One tile of the timeline, drawn with Canvas. Redraws when the project changes, not with the playhead.
struct TimelineTile: View {
  @Environment(\.lanes) private var lanes
  @ObservedObject var model: EditorModel
  let t0: Double, t1: Double

  var body: some View {
    Canvas { ctx, size in
      let z = model.zoom
      let plan = model.plan
      // t0 and t1 are the tile's ends as the timeline shows them; x places an edit time, e finds the edit time at a
      // point. In Final view the cuts take no room, so both go through the final reel's time.
      let fin = model.finalView, sp = model.speed
      let shown = { (t: Double) in fin ? outputOf(plan, t) / sp : t }
      let x = { (t: Double) in (shown(t) - t0) * z }
      let e = { (px: Double) in fin ? editOf(plan, max(0, t0 + px / z) * sp) : t0 + px / z }
      let rx = { (t: Double) in (t - t0) * z } // the ruler's own times

      // Ruler
      let major: Double = z > 60 ? 1 : z > 20 ? 5 : z > 6 ? 10 : z > 2 ? 30 : 60
      let minor = major / 5
      // The time labels first, then a dot at each minor tick that is clear of every label (with 6 points either side),
      // so no dot shows behind a time.
      var labels: [ClosedRange<Double>] = []
      var t = ((t0 - major) / major).rounded(.down) * major
      while t <= t1 + major {
        let label = ctx.resolve(Text(timecode(max(0, t)).replacingOccurrences(of: ".00", with: "")).font(.inter(12)).foregroundStyle(Ink.secondary))
        let w = label.measure(in: CGSize(width: 200, height: 20)).width
        // The label at time zero starts at the left edge rather than centring on it, so it is not cut in half (Sankalp, 2 Nov 2026).
        if t == 0 { ctx.draw(label, at: CGPoint(x: rx(t), y: 14), anchor: .leading); labels.append((rx(t) - 6)...(rx(t) + w + 6)) }
        else if t > 0 { ctx.draw(label, at: CGPoint(x: rx(t), y: 14), anchor: .center); labels.append((rx(t) - w / 2 - 6)...(rx(t) + w / 2 + 6)) }
        t += major
      }
      t = (t0 / minor).rounded(.down) * minor
      while t <= t1 {
        let isMajor = abs((t / major).rounded() * major - t) < 1e-6
        let px = rx(t)
        if !isMajor && !labels.contains(where: { $0.contains(px) }) {
          ctx.fill(Path(ellipseIn: CGRect(x: px - 1, y: 13, width: 2, height: 2)), with: .color(Ink.ghost))
        }
        t += minor
      }

      // Video clips with their filmstrips
      let vy = lanes.video.lowerBound, vh = lanes.video.upperBound - lanes.video.lowerBound
      for c in plan.clips where shown(c.editEnd) > t0 && shown(c.editStart) < t1 {
        let r = CGRect(x: x(c.editStart), y: vy, width: x(c.editEnd) - x(c.editStart), height: vh)
        if r.width < 0.5 { continue } // a clip cut away entirely, in Final view
        ctx.fill(Path(roundedRect: r, cornerRadius: 8), with: .color(Ink.shell))
        if let strip = model.thumbs[c.source], let first = strip.images.first {
          let thumbW = vh * Double(first.width) / Double(max(1, first.height))
          var sx = max(r.minX, (r.minX + floor((max(0, -r.minX)) / thumbW) * thumbW))
          ctx.drawLayer { l in
            l.clip(to: Path(roundedRect: r, cornerRadius: 8))
            while sx < min(r.maxX, size.width) {
              let src = c.inn + (e(sx) - c.editStart)
              let idx = min(strip.images.count - 1, max(0, Int(src / strip.step)))
              l.draw(Image(decorative: strip.images[idx], scale: 1), in: CGRect(x: sx, y: vy, width: thumbW, height: vh))
              sx += thumbW
            }
          }
        }
        ctx.stroke(Path(roundedRect: r.insetBy(dx: 0.5, dy: 0.5), cornerRadius: 8), with: .color(Ink.border), lineWidth: 1)
        let label = "\(clipName(c.id)), \(c.clip.label ?? (c.source == MAIN ? "main" : c.source))"
        if r.minX >= -1 {
          let tag = ctx.resolve(Text(label).font(.inter(12, .medium)).foregroundStyle(.white))
          let ts = tag.measure(in: CGSize(width: max(0, r.width - 16), height: 20))
          ctx.fill(Path(roundedRect: CGRect(x: r.minX + 4, y: vy + 4, width: min(ts.width + 12, max(0, r.width - 8)), height: ts.height + 4), cornerRadius: 4), with: .color(Color(nsColor: NSColor(hex: 0x333333, alpha: 0.85))))
          ctx.draw(tag, in: CGRect(x: r.minX + 10, y: vy + 6, width: max(0, min(ts.width, r.width - 20)), height: ts.height))
        }
      }

      // Waveform
      let ay = lanes.audio.lowerBound, ah = lanes.audio.upperBound - lanes.audio.lowerBound
      ctx.fill(Path(roundedRect: CGRect(x: 0, y: ay, width: size.width, height: ah), cornerRadius: 0), with: .color(Ink.sunken))
      var path = Path()
      var px = 0.0
      while px < size.width {
        let et = e(px)
        if let hit = locate(plan, et), et < plan.editDuration, let p = model.peaks[hit.clip.source], !p.isEmpty {
          let v = Double(p[min(p.count - 1, max(0, Int(hit.sourceTime * 20)))])
          let h = max(1, v * ah * 0.95)
          path.addRect(CGRect(x: px, y: ay + (ah - h) / 2, width: 1.5, height: h))
        }
        px += 2
      }
      ctx.fill(path, with: .color(Ink.faint))

      // A clip whose own sound is muted: its waveform is greyed out and marked
      for c in plan.clips where c.clip.muteAudio == true && shown(c.editEnd) > t0 && shown(c.editStart) < t1 {
        let r = CGRect(x: x(c.editStart), y: ay, width: x(c.editEnd) - x(c.editStart), height: ah)
        ctx.fill(Path(r), with: .color(Ink.page.opacity(0.75)))
        ctx.draw(Text(PhosphorCodes.glyph("speaker-slash")).font(.custom("Phosphor-Fill", size: 14)).foregroundStyle(Ink.red), at: CGPoint(x: max(r.minX, 0) + 16, y: ay + ah / 2))
      }

      // Words
      let wy = lanes.words.lowerBound, wh = lanes.words.upperBound - lanes.words.lowerBound
      for w in model.words {
        guard let s = w.s, let we = w.e, shown(we) > t0, shown(s) < t1 else { continue }
        // Final view leaves out the cut words and the words a new take says over: what is heard is what shows.
        if fin && (w.cut || w.take != nil) { continue }
        let r = CGRect(x: x(s), y: wy, width: max(1, x(we) - x(s) - 1), height: wh)
        ctx.fill(Path(roundedRect: r, cornerRadius: 4), with: .color(w.cut ? Ink.red.opacity(0.1) : Ink.shell))
        if r.width > 18 {
          ctx.draw(Text(w.text).font(.inter(11)).foregroundStyle(w.cut ? Ink.ghost : Ink.text).strikethrough(w.cut), in: r.insetBy(dx: 4, dy: 5))
        }
      }

      // The words of the added clips and of the voice overs, tinted so they read apart from the main video's
      for w in model.extraWords where shown(w.e) > t0 && shown(w.s) < t1 {
        if fin && x(w.e) - x(w.s) < 1 { continue } // inside a cut
        let r = CGRect(x: x(w.s), y: wy, width: max(1, x(w.e) - x(w.s) - 1), height: wh)
        ctx.fill(Path(roundedRect: r, cornerRadius: 4), with: .color(Color.purple.opacity(0.12)))
        if r.width > 18 { ctx.draw(Text(w.w).font(.inter(11, italic: true)).foregroundStyle(Ink.text), in: r.insetBy(dx: 4, dy: 5)) }
      }

      // Cuts, laid over the picture, the sound and the words: red hatching between two red edges, as the web timeline
      // A cut made from the chat that waits for approval is amber instead of red: its range cut, or its words.
      let waiting = plan.rangeCuts.filter { $0.pending == true }.map { Range(s: $0.s, e: $0.e) }
        + model.words.filter { $0.pending }.compactMap { w in w.s.flatMap { s in w.e.map { Range(s: s, e: $0) } } }
      // Every cut in red first, then the waiting ones over them in amber.
      for (i, cut) in (fin ? [] : plan.cuts + waiting).enumerated() where cut.e > t0 && cut.s < t1 {
        let tint = i >= plan.cuts.count ? Ink.amber : Ink.red
        let r = CGRect(x: x(cut.s), y: vy, width: (cut.e - cut.s) * z, height: lanes.words.upperBound - vy)
        ctx.fill(Path(r), with: .color(Ink.page.opacity(0.55)))
        ctx.fill(Path(r), with: .color(tint.opacity(0.08)))
        ctx.drawLayer { l in
          l.clip(to: Path(r))
          var hatch = Path()
          var hx = r.minX - r.height
          while hx < r.maxX { hatch.move(to: CGPoint(x: hx, y: r.maxY)); hatch.addLine(to: CGPoint(x: hx + r.height, y: r.minY)); hx += 8 }
          l.stroke(hatch, with: .color(tint.opacity(0.35)), lineWidth: 2)
        }
        ctx.fill(Path(CGRect(x: r.minX, y: r.minY, width: 1, height: r.height)), with: .color(tint.opacity(0.8)))
        ctx.fill(Path(CGRect(x: r.maxX - 1, y: r.minY, width: 1, height: r.height)), with: .color(tint.opacity(0.8)))
      }

      // A hairline under each lane, as the web timeline's rows
      for y in [lanes.ruler.upperBound + 2, lanes.anim.upperBound + 4, lanes.filter.upperBound + 4, lanes.video.upperBound + 4, lanes.audio.upperBound + 4, lanes.voice.upperBound + 4, lanes.words.upperBound + 4] {
        ctx.fill(Path(CGRect(x: 0, y: y, width: size.width, height: 1)), with: .color(Ink.hairline))
      }
    }
  }
}

// What Claude is working on, as a blue band over the lanes with its action at the top, the same span the transcript
// lights up (Sankalp, 2 Nov 2026).
struct FocusBand: View {
  @Environment(\.lanes) private var lanes
  @ObservedObject var model: EditorModel
  @State private var on = false
  var body: some View {
    if let f = model.agentFocus {
      // The part Claude works on shimmers like its words in the transcript, and says so on hover (Sankalp, 2 Nov 2026).
      Rectangle().fill(Ink.focus.opacity(on ? 0.14 : 0.06))
        .shimmer(true, onGlyphs: false)
        .clipped()
        .overlay(Rectangle().stroke(Ink.focus.opacity(0.6), lineWidth: 1))
        .frame(width: max(2, model.px(f.end) - model.px(f.start)), height: lanes.words.upperBound - lanes.anim.lowerBound)
        .contentShape(Rectangle())
        .help("Claude is editing this part: \(f.action.lowercased()), \(timecode(f.start).components(separatedBy: ".")[0]) to \(timecode(f.end).components(separatedBy: ".")[0])")
        .offset(x: model.px(f.start), y: lanes.anim.lowerBound)
        .onAppear { withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { on = true } }
    }
  }
}

struct SelectionBand: View {
  @Environment(\.lanes) private var lanes
  @ObservedObject var model: EditorModel
  var body: some View {
    let range: (Double, Double)? = model.selection.map { ($0.s, $0.e) } ?? model.selectedWordRange
    if let (a, b) = range {
      Rectangle().fill(Ink.select)
        .overlay(Rectangle().stroke(Ink.focus, lineWidth: 1))
        .frame(width: max(2, model.px(b) - model.px(a)), height: lanes.words.upperBound - lanes.video.lowerBound)
        .offset(x: model.px(a), y: lanes.video.lowerBound)
        .allowsHitTesting(false)
    }
  }
}

// The selection menu over a range dragged on the timeline: Cut, Uncut and Comment for Claude.
struct RangeMenu: View {
  @Environment(\.lanes) private var lanes
  @ObservedObject var model: EditorModel
  var body: some View {
    if !model.claudeEditing, let s = model.selection, s.e - s.s > 0.05 {
      SelectionMenu(canCut: true, canUncut: model.plan.cuts.contains { $0.e > s.s && $0.s < s.e },
        cut: { model.cutSelection() }, uncut: { model.restoreSelection() },
        comment: { t in
          let on = "the range \(timecode(s.s)) to \(timecode(s.e)) of the timeline (edit seconds \(round3(s.s)) to \(round3(s.e)))"
          model.run("add_comment", ["start": .number(round3(s.s)), "end": .number(round3(s.e)), "comment": .string(t)]) { res in
            DirectChat.shared.sendComment(t, on: on, id: res["comment"]?["id"]?.string)
          }
        })
        .offset(x: max(0, model.px(s.s)), y: lanes.anim.lowerBound)
        .id("\(s.s)-\(s.e)")
    }
  }
}

struct Playhead: View {
  @Environment(\.lanes) private var lanes
  @ObservedObject var model: EditorModel
  @ObservedObject var clock: Clock
  let follow: (Double) -> Void // scrolls the lanes to an x, keeping how far down they are

  var body: some View {
    let x = model.px(clock.time)
    ZStack(alignment: .top) {
      Rectangle().fill(Ink.text).frame(width: 2, height: lanes.height)
      RoundedRectangle(cornerRadius: 4).fill(Ink.text).frame(width: 12, height: 20).padding(.top, 4)
    }
    .offset(x: x - 1)
    .allowsHitTesting(false)
    .onChange(of: Int(x / TILE)) { _, tile in
      if clock.playing && model.follow { withAnimation(.easeInOut(duration: 0.25)) { follow(Double(tile) * TILE + TimelineView.pad) } }
    }
  }
}

struct Triangle: Shape {
  func path(in r: CGRect) -> Path { Path { p in p.move(to: CGPoint(x: r.minX, y: r.minY)); p.addLine(to: CGPoint(x: r.maxX, y: r.minY)); p.addLine(to: CGPoint(x: r.midX, y: r.maxY)); p.closeSubpath() } }
}

// The animation layer: one block per animation, in edit time. Drag a block to move it, drag an edge to stretch it.
struct AnimationLane: View {
  @Environment(\.lanes) private var lanes
  @ObservedObject var model: EditorModel
  var body: some View {
    ZStack(alignment: .topLeading) {
      ForEach(model.loaded.animations.animations, id: \.id) { a in AnimationBlock(model: model, a: a) }
    }
    .offset(y: lanes.anim.lowerBound + 2)
  }
}

struct AnimationBlock: View {
  @Environment(\.lanes) private var lanes
  @ObservedObject var model: EditorModel
  let a: ReelAnimation
  @State private var dx: Double = 0
  @State private var dStart: Double = 0
  @State private var dEnd: Double = 0
  @State private var hover = false

  // Each kind's colour, its border at full strength and its fill a light wash of it. Never red or pink: red is kept for
  // cuts on the timeline.
  static func tint(_ kind: String) -> Color {
    let hex: UInt32
    switch kind {
    case "text-pop": hex = 0xf59e0b // amber
    case "lower-third": hex = 0x3b82f6 // blue
    case "counter": hex = 0x8b5cf6 // violet
    case "emoji-burst": hex = 0x14b8a6 // teal
    case "progress-bar": hex = 0x22c55e // green
    case "callout": hex = 0x06b6d4 // cyan
    default: hex = 0x84cc16 // lime, the checklist and anything newer
    }
    return Color(nsColor: NSColor(hex: hex))
  }

  // Drags are measured in the window's space, so the block moving under the pointer never feeds back into the drag, and
  // they take priority over the timeline's own drag (seek and select), which starts as soon as the mouse goes down.
  var body: some View {
    let z = model.zoom
    let start = model.px(a.start) + dx + dStart, end = model.px(a.end) + dx + dEnd
    let selected = model.selectedAnimation == a.id
    let h = lanes.anim.upperBound - lanes.anim.lowerBound - 4
    let title = ANIMATION_KINDS.first { $0.id == a.kind }?.title ?? a.kind
    let showGrips = hover || selected || dStart != 0 || dEnd != 0
    HStack(spacing: 0) {
      handle(showGrips) { dStart = min($0, (a.end - a.start - 0.5) * z) } commit: {
        model.run("update_animation", ["id": .string(a.id), "start": .number(round3(max(0, a.start + dStart / z)))]); dStart = 0
      }
      Text("\(title)\(a.text.map { ", \($0.replacingOccurrences(of: "\n", with: " / "))" } ?? "")")
        .font(.inter(12, .medium)).lineLimit(1).foregroundStyle(Ink.text)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .highPriorityGesture(DragGesture(minimumDistance: 3, coordinateSpace: .global).onChanged { dx = $0.translation.width }.onEnded { g in
          let s = max(0, a.start + g.translation.width / z)
          model.run("update_animation", ["id": .string(a.id), "start": .number(round3(s)), "end": .number(round3(s + a.end - a.start))])
          dx = 0
        })
        // A click opens its settings in a card floating above it.
        .onTapGesture(coordinateSpace: .named("editor")) { at in model.selectedAnimation = a.id; model.seek(a.start); model.show(.animation(a.id), at: at) }
        .onHover { inside in if inside { NSCursor.openHand.push() } else { NSCursor.pop() } }
      handle(showGrips) { dEnd = max($0, -(a.end - a.start - 0.5) * z) } commit: {
        model.run("update_animation", ["id": .string(a.id), "end": .number(round3(a.end + dEnd / z))]); dEnd = 0
      }
    }
    .frame(width: max(24, end - start), height: h)
    // The light wash of its colour over the page, so the fill shows (a second background would sit under the white one).
    .background {
      ZStack {
        RoundedRectangle(cornerRadius: 8).fill(Ink.page)
        RoundedRectangle(cornerRadius: 8).fill(Self.tint(a.kind).opacity(selected ? 0.24 : 0.14))
      }
    }
    .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(selected ? Ink.strong : Self.tint(a.kind).opacity(0.7), lineWidth: 1))
    .clipShape(RoundedRectangle(cornerRadius: 8))
    .onHover { hover = $0 }
    .help("Drag to move it, drag an edge to make it longer or shorter, click for its settings")
    .offset(x: start)
  }

  // An edge to stretch it by: an 8 point grab area with the resize cursor, a small grip in it shown on hover.
  func handle(_ show: Bool, _ change: @escaping (Double) -> Void, commit: @escaping () -> Void) -> some View {
    Color.clear.frame(width: 8)
      .overlay { Capsule().fill(Ink.text.opacity(show ? 0.45 : 0)).frame(width: 2, height: 12) }
      .contentShape(Rectangle())
      .onHover { inside in if inside { NSCursor.resizeLeftRight.push() } else { NSCursor.pop() } }
      .highPriorityGesture(DragGesture(minimumDistance: 1, coordinateSpace: .global).onChanged { change($0.translation.width) }.onEnded { _ in commit() })
  }
}

// Each clip of the video lane as a hit area: its name as a hover tip, and a right click menu of what can be done to it
// (as the web editor's clip menu): rename, mute or unmute its sound, lay a voice over on it, split at the playhead, delete.
// The cuts on the timeline can be clicked (Sankalp, 4 Nov 2026): a click selects one and puts a handle on each of its
// edges, and dragging a handle makes the cut longer or shorter, applied on release as one undo step (resize_cut). A cut
// waiting for approval keeps waiting. Escape, or a click anywhere else, lets it go.
struct CutLane: View {
  @ObservedObject var model: EditorModel
  @Environment(\.lanes) private var lanes
  // 0 the start, 1 the end, and where it is being dragged to. A gesture state, so a drag cut short by a zoom, a scroll or
  // anything else that takes the gesture away lets go of it, and the box never stays where a drag left it (Sankalp, 6 Nov 2026).
  @GestureState private var drag: (edge: Int, to: Double)? = nil

  var body: some View {
    let top = lanes.video.lowerBound, h = lanes.words.upperBound - lanes.video.lowerBound, z = model.zoom
    ZStack(alignment: .topLeading) {
      ForEach(Array(model.plan.cuts.enumerated()), id: \.offset) { _, cut in
        let w = max(6, (cut.e - cut.s) * z)
        Color.clear
          .frame(width: w, height: h)
          .contentShape(Rectangle())
          .help("A cut, \(timecode(cut.s)) to \(timecode(cut.e)). Click it for handles that make it longer or shorter")
          .onTapGesture {
            model.selection = nil; model.selectedWords = nil; model.selectedAnimation = nil
            model.selectedCut = model.selectedCut == cut ? nil : cut
          }
          .offset(x: cut.s * z - (w - (cut.e - cut.s) * z) / 2, y: top)
      }
      if let cut = model.selectedCut, model.plan.cuts.contains(cut) {
        let s = drag?.edge == 0 ? drag!.to : cut.s, e = drag?.edge == 1 ? drag!.to : cut.e
        RoundedRectangle(cornerRadius: 4).stroke(Ink.red, lineWidth: 2)
          .frame(width: max(2, (e - s) * z), height: h)
          .offset(x: s * z, y: top)
          .allowsHitTesting(false)
        handle(0, at: s, other: e, top: top, h: h)
        handle(1, at: e, other: s, top: top, h: h)
        // What can be done to the selected cut, above it as the menu of a selected range (Sankalp, 6 Nov 2026): Uncut takes
        // it away and brings back what it hid, or a comment on it goes to Claude.
        if drag == nil, !model.claudeEditing {
          SelectionMenu(canCut: false, canUncut: true, cut: {}, uncut: { model.restoreSelection() },
            comment: { t in
              let on = "the cut \(timecode(cut.s)) to \(timecode(cut.e)) of the timeline (edit seconds \(round3(cut.s)) to \(round3(cut.e)))"
              model.run("add_comment", ["start": .number(round3(cut.s)), "end": .number(round3(cut.e)), "comment": .string(t)]) { res in
                DirectChat.shared.sendComment(t, on: on, id: res["comment"]?["id"]?.string)
              }
            })
            .offset(x: max(0, cut.s * z), y: lanes.anim.lowerBound)
            .id("cut-\(cut.s)-\(cut.e)")
        }
      }
    }
    .onExitCommand { model.selectedCut = nil }
    // A cut that changed under the selection (a resize, an undo, or Claude) stays selected as the cut it became, the one
    // over most of it, so the box always sits on a cut that is there; with none over it the selection goes.
    .onChange(of: model.plan.cuts) { _, cuts in
      guard let c = model.selectedCut, !cuts.contains(c) else { return }
      let over = cuts.map { ($0, min($0.e, c.e) - max($0.s, c.s)) }.filter { $0.1 > 0 }.max { $0.1 < $1.1 }
      model.selectedCut = over?.0
    }
  }

  // Where a handle is dragged to, in edit seconds: kept inside the reel, and a cut stays at least 0.05 s long.
  func to(_ g: DragGesture.Value, _ other: Double) -> Double {
    let x = max(0, min(model.plan.editDuration, g.location.x / model.zoom))
    return x < other ? min(x, other - 0.05) : max(x, other + 0.05)
  }

  func handle(_ edge: Int, at t: Double, other: Double, top: Double, h: Double) -> some View {
    let z = model.zoom
    return RoundedRectangle(cornerRadius: 4).fill(Ink.red)
      .overlay(VStack(spacing: 4) { ForEach(0..<3, id: \.self) { _ in Capsule().fill(Ink.onPrimary).frame(width: 4, height: 2) } })
      .frame(width: 12, height: 40)
      .contentShape(Rectangle().inset(by: -4))
      .onHover { inside in if inside { NSCursor.resizeLeftRight.push() } else { NSCursor.pop() } }
      .gesture(DragGesture(minimumDistance: 1, coordinateSpace: .named("cutlane"))
        .updating($drag) { g, state, _ in state = (edge, to(g, other)) }
        .onEnded { g in
          guard let cut = model.selectedCut else { return }
          let x = to(g, other)
          let s = edge == 0 ? x : cut.s, e = edge == 1 ? x : cut.e
          model.selectedCut = ReelCore.Range(s: round3(s), e: round3(e))
          model.run("resize_cut", ["at": .number((cut.s + cut.e) / 2), "start": .number(s), "end": .number(e)])
        })
      .help(edge == 0 ? "Drag to move where the cut starts" : "Drag to move where the cut ends")
      .offset(x: t * z - 6, y: top + (h - 40) / 2)
  }
}

struct ClipHitLane: View {
  @ObservedObject var model: EditorModel
  @Environment(\.lanes) private var lanes

  var body: some View {
    ZStack(alignment: .topLeading) {
      ForEach(model.plan.clips, id: \.id) { c in
        let label = c.clip.label ?? (c.source == MAIN ? model.loaded.project.main.label : c.source)
        Color.clear
          .frame(width: max(1, model.px(c.editEnd) - model.px(c.editStart)), height: lanes.audio.upperBound - lanes.video.lowerBound)
          .contentShape(Rectangle())
          .help("\(c.id) · \(label)\(c.clip.muteAudio == true ? " · sound muted" : "") · \(timecode(c.length)). Click for its settings")
          // A click moves the playhead there and opens the clip's settings in a card floating above it.
          .simultaneousGesture(SpatialTapGesture(coordinateSpace: .local).onEnded { v in
            model.selection = nil; model.selectedWords = nil; model.selectedCut = nil
            model.seek(model.at(model.px(c.editStart) + v.location.x))
          })
          .simultaneousGesture(SpatialTapGesture(coordinateSpace: .named("editor")).onEnded { v in model.show(.clip(c.id), at: v.location) })
          .contextMenu {
            Text("\(c.id) · \(label)")
            Button { model.prompt = .renameClip(c.id, label) } label: { Label("Rename…", systemImage: "pencil") }
            Button { model.run("mute_clip_audio", ["clip": .string(c.id), "muted": .bool(c.clip.muteAudio != true)]) } label: {
              Label(c.clip.muteAudio == true ? "Unmute its sound" : "Mute its sound", systemImage: c.clip.muteAudio == true ? "speaker.wave.2" : "speaker.slash")
            }
            Button { model.chooseOverlay(at: c.editStart, muteClip: c.id) } label: { Label("Add a voice over on it…", systemImage: "waveform.badge.plus") }
            Divider()
            Button { model.run("set_clip_title", ["clip": .string(c.id), "visible": .bool(c.clip.hideTitle == true)]) } label: {
              Label(c.clip.hideTitle == true ? "Show the title over it" : "Hide the title over it", systemImage: c.clip.hideTitle == true ? "textformat" : "textformat.slash")
            }
            Menu("Look") {
              Button { model.run("set_clip_look", ["clip": .string(c.id), "reel_look": true]) } label: { Text("The reel's look") }
              Button { model.run("set_clip_look", ["clip": .string(c.id), "off": true]) } label: { Text("No look, as recorded") }
              let saved = Looks.list()
              if !saved.isEmpty { Divider() }
              ForEach(saved, id: \.slug) { t in Button(t.name) { model.run("set_clip_look", ["clip": .string(c.id), "look": .string(t.name)]) } }
            }
            Menu("Placement") {
              ForEach([1.0, 1.25, 1.5, 2.0], id: \.self) { zoom in
                Button("Zoom \(Int(zoom * 100))%") { model.run("set_clip_placement", ["clip": .string(c.id), "zoom": .number(zoom), "x": .number(c.clip.place?.x ?? 0), "y": .number(c.clip.place?.y ?? 0)]) }
              }
              Divider()
              Button("As recorded") { model.run("set_clip_placement", ["clip": .string(c.id), "reset": true]) }
            }
            Divider()
            Button { model.splitAtPlayhead() } label: { Label("Split at the playhead", systemImage: "square.split.2x1") }
            Button(role: .destructive) { model.run("delete_clip", ["clip": .string(c.id)]) } label: { Label("Delete clip", systemImage: "trash") }
              .disabled(model.plan.clips.count < 2)
          }
          .offset(x: model.px(c.editStart), y: lanes.video.lowerBound)
      }
    }
  }
}

// The Voice over layer: one block per audio overlay, its waveform inside it. Drag a block to move it; right click for its
// volume, a new name, its words, or to remove it. A right click on the empty layer lays a new one there.
struct VoiceOverLane: View {
  @ObservedObject var model: EditorModel
  @Environment(\.lanes) private var lanes
  @State private var hoverX: Double = 0

  var body: some View {
    let h = lanes.voice.upperBound - lanes.voice.lowerBound
    ZStack(alignment: .topLeading) {
      Color.clear
        .frame(width: max(1, model.shownLength * model.zoom), height: h)
        .contentShape(Rectangle())
        .onContinuousHover { if case .active(let p) = $0 { hoverX = p.x } }
        .help("Voice over: right click to lay an audio file here")
        .contextMenu {
          Button { model.chooseOverlay(at: model.at(hoverX), muteClip: nil) } label: { Label("Add audio here…", systemImage: "waveform.badge.plus") }
        }
      ForEach(model.loaded.project.edits.audioOverlays ?? [], id: \.id) { o in OverlayBlock(model: model, o: o, height: h) }
    }
    .offset(y: lanes.voice.lowerBound)
  }
}

struct OverlayBlock: View {
  @ObservedObject var model: EditorModel
  let o: AudioOverlay
  let height: Double
  @State private var dx: Double = 0
  var name: String { o.isTake && o.label == "New take" ? AudioOverlay.takeLabel : o.label }

  var body: some View {
    let z = model.zoom
    let x0 = model.px(o.start)
    let w = max(12, model.px(o.start + o.out - o.inn) - x0)
    let peaks = model.overlayPeaks[o.file] ?? []
    ZStack(alignment: .leading) {
      RoundedRectangle(cornerRadius: 8).fill(Color(nsColor: NSColor(hex: o.isFace ? 0xc9b8ec : o.isVoice ? 0x8fc79a : 0xf2c48d))) // face purple, voice green, sound effect orange
      Canvas { ctx, size in
        guard !peaks.isEmpty else { return }
        var path = Path()
        var px = 0.0
        while px < size.width {
          let t = o.inn + (model.at(x0 + px) - o.start)
          let v = Double(peaks[min(peaks.count - 1, max(0, Int(t * 20)))]) * min(1.5, o.gain)
          let bh = max(1, min(size.height - 4, v * (size.height - 4)))
          path.addRect(CGRect(x: px, y: (size.height - bh) / 2, width: 1.5, height: bh))
          px += 2
        }
        ctx.fill(path, with: .color(Color(nsColor: NSColor(hex: 0x2f7d3b, alpha: 0.45))))
      }
      // A new take has the audio icon and is New audio override, so it is told from a voice over at a glance (Sankalp,
      // 21 Nov 2026); takes laid before then were labelled New take and read the same.
      HStack(spacing: 4) {
        if o.isTake { Icon("waveform", size: 12) }
        Text("\(o.isFace ? "Face, " : "")\(name)\(abs(o.gain - 1) > 0.01 ? String(format: ", %.0f%%", o.gain * 100) : "")").lineLimit(1)
      }
      .font(.inter(12, .medium)).foregroundStyle(Ink.strong).padding(.horizontal, 8)
    }
    .frame(width: w, height: height)
    .clipShape(RoundedRectangle(cornerRadius: 8))
    .contentShape(Rectangle())
    .help("\(name) · \(timecode(o.start)) to \(timecode(o.start + o.out - o.inn)) · volume \(Int(o.gain * 100))%. Click for its settings")
    .onTapGesture(coordinateSpace: .named("editor")) { at in model.show(.overlay(o.id), at: at) }
    .highPriorityGesture(DragGesture(minimumDistance: 3, coordinateSpace: .global).onChanged { dx = $0.translation.width }.onEnded { g in
      model.run("update_audio_overlay", ["id": .string(o.id), "start": .number(round3(max(0, o.start + g.translation.width / z)))])
      dx = 0
    })
    .contextMenu {
      Text(name)
      Menu("Volume") {
        ForEach([0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10], id: \.self) { g in
          Button { model.run("update_audio_overlay", ["id": .string(o.id), "gain": .number(g)]) } label: {
            if abs(o.gain - g) < 0.01 { Label("\(Int(g * 100))%", systemImage: "checkmark") } else { Text("\(Int(g * 100))%") }
          }
        }
      }
      Button { model.prompt = .renameOverlay(o.id, o.label) } label: { Label("Rename…", systemImage: "pencil") }
      Button { model.run("transcribe_source", ["overlay": .string(o.id)]) } label: { Label("Get its words", systemImage: "text.bubble") }
      Button { model.seek(o.start) } label: { Label("Go to its start", systemImage: "arrow.right.to.line") }
      Button { model.run("split_overlay", ["id": .string(o.id), "at": .number(round3(model.clock.time))]) } label: { Label("Split at the playhead", systemImage: "square.split.2x1") }
        .disabled(!(model.clock.time > o.start && model.clock.time < o.start + o.out - o.inn))
      Button { model.run("update_audio_overlay", ["id": .string(o.id), "sound": .bool(o.sound != true)]) } label: {
        Label(o.sound == true ? "Treat as a voice" : "Treat as a sound effect", systemImage: o.sound == true ? "person.wave.2" : "speaker.wave.2")
      }
      Divider()
      Button(role: .destructive) { model.run("delete_audio_overlay", ["id": .string(o.id)]) } label: { Label("Remove", systemImage: "trash") }
    }
    .offset(x: x0 + dx)
  }
}

// The Music layer (Sankalp, 24 Nov 2026): the music bed under the whole reel, its waveform in the final reel's time, so in
// the full view a cut has no music in it. Click or drag it to slip the song: the whole song shows faintly around the part
// that plays, and dragging moves the song under the reel, which stays put. Each let go saves the start, so playing plays
// it; a click outside the layer or Return ends the slip, Escape puts the song back where it was. A YouTube link dragged
// from a browser onto the layer becomes the music.
struct MusicLane: View {
  @ObservedObject var model: EditorModel
  @Environment(\.lanes) private var lanes
  @State private var dragFrom: Double? = nil
  @State private var inside = false
  @State private var monitor: Any? = nil
  @State private var dropping = false

  var body: some View {
    let h = lanes.music.upperBound - lanes.music.lowerBound
    let reelW = max(1, model.px(model.plan.editDuration))
    ZStack(alignment: .topLeading) {
      if let m = model.music, let ms = model.musicSettings {
        let start = model.musicStart
        let slipping = model.slip != nil
        // The whole song, faint, while it is slipped.
        if slipping {
          let x0 = model.xOfPlay(-start), x1 = model.xOfPlay(m.length - start)
          wave(m.peaks, from: x0, to: x1, start: start, color: Ink.muted.opacity(0.35))
            .frame(width: max(1, x1 - x0), height: h)
            .background(RoundedRectangle(cornerRadius: 8).fill(Ink.sunken))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Ink.border, style: StrokeStyle(lineWidth: 1, dash: [4, 3])))
            .offset(x: x0)
            .allowsHitTesting(false)
        }
        // The part that plays, under the reel.
        ZStack(alignment: .topLeading) {
          RoundedRectangle(cornerRadius: 8).fill(Color(nsColor: NSColor(hex: 0xb9d3f5)).opacity(ms.mute ? 0.4 : 1))
          wave(m.peaks, from: 0, to: reelW, start: start, color: Color(nsColor: NSColor(hex: 0x2f5f9e, alpha: 0.5)))
          HStack(spacing: 4) {
            Icon("music-notes", size: 12)
            Text(label(m, ms, start)).lineLimit(1)
          }
          .font(.inter(12, .medium)).foregroundStyle(Ink.strong).padding(.horizontal, 8).padding(.top, 4)
        }
        .frame(width: reelW, height: h)
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(slipping ? Ink.strong : Color.clear, lineWidth: 1.5))
        .contentShape(Rectangle())
        .onTapGesture { model.beginSlip() }
        .highPriorityGesture(DragGesture(minimumDistance: 2, coordinateSpace: .global).onChanged { g in
          model.beginSlip()
          let from = dragFrom ?? model.musicStart
          dragFrom = from
          model.slipTo(from - g.translation.width / model.zoom) // the song follows the pointer: dragging right starts it earlier
        }.onEnded { _ in dragFrom = nil; model.saveSlip() })
        .help("\(m.path.split(separator: "/").last.map(String.init) ?? "Music"). Click or drag to choose the part of the song that plays; click outside to place it")
        .contextMenu { menu(ms) }
        if slipping {
          Text("Drag to choose the part of the song that plays. Click outside to place it, Esc to undo")
            .font(.inter(11)).foregroundStyle(Ink.faint)
            .offset(x: 8, y: h + 1)
            .allowsHitTesting(false)
        }
      } else {
        // No music yet: the empty layer offers a link, or says the link is downloading.
        HStack(spacing: 8) {
          if let l = model.musicLoading { Spinner(size: 12); Text(l).font(.inter(12)).foregroundStyle(Ink.secondary) }
          else {
            Icon("youtube-logo", size: 14).foregroundStyle(Ink.muted)
            Text("Add music from a YouTube link, or drop a link here").font(.inter(12)).foregroundStyle(Ink.faint)
          }
        }
        .padding(.horizontal, 12)
        .frame(width: reelW, height: h, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 8).strokeBorder(Ink.border, style: StrokeStyle(lineWidth: 1, dash: [4, 3])))
        .contentShape(Rectangle())
        .onTapGesture { if model.musicLoading == nil { model.prompt = .musicLink } }
        .contextMenu {
          Button { model.prompt = .musicLink } label: { Label("Music from a YouTube link…", systemImage: "link") }
          Button { model.chooseMusicFile() } label: { Label("Music from a file…", systemImage: "music.note") }
        }
      }
      if model.music != nil, let l = model.musicLoading {
        HStack(spacing: 8) { Spinner(size: 12); Text(l).font(.inter(12)).foregroundStyle(Ink.secondary) }
          .padding(.horizontal, 8).padding(.vertical, 4)
          .background(Capsule().fill(Ink.raised)).overlay(Capsule().strokeBorder(Ink.border, lineWidth: 1))
          .offset(x: 8, y: 8).allowsHitTesting(false)
      }
    }
    .frame(width: reelW, height: h, alignment: .topLeading)
    .overlay { if dropping { RoundedRectangle(cornerRadius: 8).strokeBorder(Ink.focus, lineWidth: 2).allowsHitTesting(false) } }
    .onHover { inside = $0 }
    .onDrop(of: [.url], isTargeted: $dropping) { providers in
      _ = providers.first?.loadObject(ofClass: URL.self) { u, _ in
        guard let u, !u.isFileURL else { return }
        Task { @MainActor in model.addMusic(link: u.absoluteString) }
      }
      return true
    }
    .offset(y: lanes.music.lowerBound)
    // While slipping, a click anywhere outside the layer places the song, Return too, and Escape puts it back.
    .onChange(of: model.slip != nil) { _, on in
      if let monitor { NSEvent.removeMonitor(monitor); self.monitor = nil }
      guard on else { return }
      monitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .keyDown]) { e in
        MainActor.assumeIsolated {
          if e.type == .keyDown {
            if e.keyCode == 53 { model.endSlip(keep: false); return nil }
            if e.keyCode == 36 || e.keyCode == 76 { model.endSlip(keep: true); return nil }
            return e
          }
          if !inside { model.endSlip(keep: true) }
          return e
        }
      }
    }
    .onDisappear { if let monitor { NSEvent.removeMonitor(monitor) }; monitor = nil }
  }

  // The song's waveform from x0 to x1 on the timeline, each point at the moment of the song it plays.
  func wave(_ peaks: [Float], from x0: Double, to x1: Double, start: Double, color: Color) -> some View {
    Canvas { ctx, size in
      guard !peaks.isEmpty else { return }
      var path = Path()
      var px = 0.0
      var last = -1.0
      while px < size.width {
        let w = model.playAt(x0 + px)
        // In the full view a cut does not move the reel's clock on: no music is drawn there.
        if w - last > 0.0001 || model.finalView {
          let t = start + w
          if t >= 0, Int(t * 20) < peaks.count {
            let v = Double(peaks[max(0, Int(t * 20))])
            let bh = max(1, min(size.height - 8, v * (size.height - 8)))
            path.addRect(CGRect(x: px, y: (size.height - bh) / 2 + 4, width: 1.5, height: bh))
          }
        }
        last = w
        px += 2
      }
      ctx.fill(path, with: .color(color))
    }
    .allowsHitTesting(false)
  }

  func label(_ m: (path: String, peaks: [Float], length: Double), _ ms: MusicSettings, _ start: Double) -> String {
    let name = ((m.path as NSString).lastPathComponent as NSString).deletingPathExtension.replacingOccurrences(of: #" \[[A-Za-z0-9_-]{6,}\]$"#, with: "", options: .regularExpression)
    let tc = { (x: Double) in timecode(x).components(separatedBy: ".")[0] }
    return "\(name) · \(tc(start)) to \(tc(min(m.length, start + model.reelSeconds))) of \(tc(m.length)) · \(Int((ms.gain * 100).rounded()))%\(ms.mute ? ", muted" : "")"
  }

  @ViewBuilder func menu(_ ms: MusicSettings) -> some View {
    Button { model.beginSlip() } label: { Label("Choose the part that plays", systemImage: "arrow.left.and.right") }
    Button { model.run("set_music", ["start": .number(0), "end": .number(0)]) } label: { Label("Start from the song's beginning", systemImage: "backward.end") }
    Menu("Volume") {
      ForEach([0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1], id: \.self) { g in
        Button { model.run("set_music", ["gain": .number(g)]) } label: {
          if abs(ms.gain - g) < 0.005 { Label("\(Int(g * 100))%", systemImage: "checkmark") } else { Text("\(Int(g * 100))%") }
        }
      }
    }
    Menu("Fade in") { ForEach([0.0, 0.5, 1, 2, 3], id: \.self) { f in Button { model.run("set_music", ["fadeIn": .number(f)]) } label: { if abs(ms.fadeIn - f) < 0.01 { Label(f == 0 ? "None" : "\(f.formatted()) s", systemImage: "checkmark") } else { Text(f == 0 ? "None" : "\(f.formatted()) s") } } } }
    Menu("Fade out") { ForEach([0.0, 1, 2.5, 4, 6], id: \.self) { f in Button { model.run("set_music", ["fadeOut": .number(f)]) } label: { if abs(ms.fadeOut - f) < 0.01 { Label(f == 0 ? "None" : "\(f.formatted()) s", systemImage: "checkmark") } else { Text(f == 0 ? "None" : "\(f.formatted()) s") } } } }
    Button { model.run("set_music", ["mute": .bool(!ms.mute)]) } label: { Label(ms.mute ? "Unmute" : "Mute", systemImage: ms.mute ? "speaker.wave.2" : "speaker.slash") }
    Divider()
    Button { model.prompt = .musicLink } label: { Label("Replace from a YouTube link…", systemImage: "link") }
    Button { model.chooseMusicFile() } label: { Label("Replace with a file…", systemImage: "music.note") }
    Button { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: model.music?.path ?? "")]) } label: { Label("Show in Finder", systemImage: "folder") }
    Divider()
    Button(role: .destructive) { model.run("set_music", ["none": .bool(true)]) } label: { Label("Remove the music", systemImage: "trash") }
  }
}

// The Filter layer (Sankalp, 24 Nov 2026): the filter over the whole reel as one block, its name and strength; a click
// opens the filters with a picture of each on the frame at the playhead.
struct FilterLane: View {
  @ObservedObject var model: EditorModel
  @Environment(\.lanes) private var lanes

  var body: some View {
    let h = lanes.filter.upperBound - lanes.filter.lowerBound
    let w = max(1, model.px(model.plan.editDuration))
    let f = model.loaded.project.edits.filter
    let kind = f.flatMap { Filters.kind($0.id) }
    HStack(spacing: 6) {
      Icon("aperture", size: 12)
      if let kind, let f { Text("\(kind.name)\(f.strength < 100 ? ", \(Int(f.strength))%" : "")").font(.inter(12, .medium)) }
      else { Text("No filter. Click to pick one of \(Filters.all.count)").font(.inter(12)) }
    }
    .foregroundStyle(kind == nil ? Ink.faint : Ink.strong)
    .padding(.horizontal, 8)
    .frame(width: w, height: h, alignment: .leading)
    .background {
      if kind != nil { RoundedRectangle(cornerRadius: 8).fill(LinearGradient(colors: [Color(nsColor: NSColor(hex: 0xf3d9c4)), Color(nsColor: NSColor(hex: 0xd6d4f5))], startPoint: .leading, endPoint: .trailing)) }
      else { RoundedRectangle(cornerRadius: 8).strokeBorder(Ink.border, style: StrokeStyle(lineWidth: 1, dash: [4, 3])) }
    }
    .contentShape(Rectangle())
    .onTapGesture(coordinateSpace: .named("editor")) { at in model.show(.filters, at: at) }
    .help(kind.map { "\($0.name): \($0.blurb). Click to change it" } ?? "Pick a filter for the whole reel")
    .contextMenu {
      if f != nil { Button(role: .destructive) { model.run("set_video_filter", ["filter": .string("none")]) } label: { Label("Remove the filter", systemImage: "xmark") } }
    }
    .offset(y: lanes.filter.lowerBound)
  }
}
