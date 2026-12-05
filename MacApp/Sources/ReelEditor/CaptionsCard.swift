// The Captions card and the text style controls (Sankalp, 2 Nov 2026), the app's side of Captions.swift: the card opens
// from the Captions layer on the timeline and sets the captions' look through set_caption_style, hides them over the
// selection or the clip under the playhead through hide_captions, and shows each hidden stretch to take away. A text
// layer's card (kind text, on the Animation layer) uses the same style controls through update_text_layer. Every change
// is applied at once, one undo step, and the preview shows it.
import AppKit
import ReelCore
import SwiftUI

// Every field of a text style as controls in inset cards: the font, the colours, the box and the place. `set` gets the
// fields to change, `caption` adds the caption only ones (words a line, the spoken word's highlight, how a line comes in).
struct StyleControls: View {
  let style: TextStyle
  let frame: CGSize // the export's frame, for the sliders of the place
  let caption: Bool
  var accent: String? = nil // the accent picked from the footage, for an auto colour
  let set: ([String: JSON]) -> Void
  static let weights: [(String, String)] = [("300", "Light"), ("400", "Regular"), ("500", "Medium"), ("600", "Semibold"), ("700", "Bold"), ("800", "Extra bold"), ("900", "Black")]

  var landscape: Bool { frame.width > frame.height }
  var frameW: Double { landscape ? 1920 : 1080 }
  var frameH: Double { landscape ? 1080 : 1920 }
  func px(_ v: Double) -> String { "\(Int(v.rounded())) px" }
  func colour(_ label: String, _ key: String, _ value: String?) -> some View {
    FieldRow(label) {
      ColorPicker("", selection: Binding(get: { Color(hex: value) ?? .white }, set: { c in if let h = c.hex { set([key: .string(h)]) } }), supportsOpacity: false).labelsHidden()
    }
  }

  // The highlight look (Subtle's smart highlights, Sankalp, 2 Dec 2026): which words get it, and its font, size and colour.
  var highlightControls: some View {
    InsetCard(title: "Highlighted words", icon: "sparkle") {
      Field("Picked") {
        SegmentTabs(items: [SegmentItem(value: "hand", label: "By hand"), SegmentItem(value: "auto", label: "Auto"), SegmentItem(value: "numbers", label: "Numbers"), SegmentItem(value: "off", label: "Off")],
                    selection: Binding(get: { style.emphasis ?? "hand" }, set: { set(["emphasis": $0 == "hand" ? .null : .string($0)]) }), fullWidth: true)
      }
      Note("Auto picks numbers, prices and years first, then names, then contrast words, one a line. Select words in the transcript and Highlight to pick your own, or ask Claude.")
      Field("Font") {
        Dropdown(options: [("", "As the text")] + Captions.families().map { ($0, $0) }, selection: Binding(get: { style.emphasisFont ?? "" }, set: { set(["emphasisFont": $0.isEmpty ? .null : .string($0)]) }), icon: "text-t")
      }
      FieldRow("Italic") { Toggle("", isOn: Binding(get: { style.emphasisItalic == true }, set: { set(["emphasisItalic": .bool($0)]) })).toggleStyle(.pillSwitch).labelsHidden() }
      ValueSlider(label: "Size", range: 0.8...3, step: 0.05, format: { "\(Int(($0 * 100).rounded()))%" }, value: style.emphasisScale ?? 1) { set(["emphasisScale": .number($0)]) }
      FieldRow("Colour from the video") {
        Toggle("", isOn: Binding(get: { style.emphasisColor == "auto" }, set: { set(["emphasisColor": $0 ? "auto" : .string(accent ?? "#ffe066")]) })).toggleStyle(.pillSwitch).labelsHidden()
      }
      if style.emphasisColor == "auto" {
        Note("An accent picked from the footage, in harmony with it and readable on it.")
      } else { colour("Colour", "emphasisColor", style.emphasisColor ?? style.color) }
      FieldRow("Spoken numbers as figures") { Toggle("", isOn: Binding(get: { style.numbers == true }, set: { set(["numbers": .bool($0)]) })).toggleStyle(.pillSwitch).labelsHidden() }
    }
  }

  // The captions fitted to the footage (Subtle's cuts, legibility and placement, Sankalp, 2 Dec 2026).
  var footageControls: some View {
    InsetCard(title: "Fitted to the video", icon: "film-strip") {
      FieldRow("Break lines at cuts") { Toggle("", isOn: Binding(get: { style.splitAtCuts != false }, set: { set(["splitAtCuts": .bool($0)]) })).toggleStyle(.pillSwitch).labelsHidden() }
      Field("Readable on busy footage") {
        Dropdown(options: [("auto", "Auto"), ("halo", "Soft shadow"), ("scrim", "Dark band"), ("stroke", "Thin outline"), ("plate", "Darker box"), ("off", "Off")],
                 selection: Binding(get: { style.legibility ?? "auto" }, set: { set(["legibility": .string($0)]) }), icon: "eye")
      }
      FieldRow("Keep off face and hands") { Toggle("", isOn: Binding(get: { style.avoidFace == true }, set: { set(["avoidFace": .bool($0)]) })).toggleStyle(.pillSwitch).labelsHidden() }
      if style.avoidFace == true {
        ValueSlider(label: "How far it may move", range: 0...600, format: px, value: style.avoidRange ?? (landscape ? 130 : 230)) { set(["avoidRange": .number($0)]) }
      }
      Note("The video is read in the background: where it cuts, where your face and hands are, and how bright and busy it is under each line. Each line gets only as much shadow as it needs.")
    }
  }

  // The highlighted word giant behind the speaker (Subtle's behind you styles).
  var behindControls: some View {
    InsetCard(title: "Behind you", icon: "user-focus") {
      FieldRow("Highlighted word giant behind you") { Toggle("", isOn: Binding(get: { style.behind == true }, set: { set(["behind": .bool($0)]) })).toggleStyle(.pillSwitch).labelsHidden() }
      if style.behind == true {
        Note("Apple Vision cuts you out of every frame and the word goes between you and the background. Where you would cover most of it, as in a close up, it is drawn in front instead.")
        Field("Font") {
          Dropdown(options: Captions.families().map { ($0, $0) }, selection: Binding(get: { style.behindFont ?? style.emphasisFont ?? style.font ?? "Advercase" }, set: { set(["behindFont": .string($0)]) }), icon: "text-t")
        }
        FieldRow("Italic") { Toggle("", isOn: Binding(get: { style.behindItalic == true }, set: { set(["behindItalic": .bool($0)]) })).toggleStyle(.pillSwitch).labelsHidden() }
        FieldRow("Outline only") { Toggle("", isOn: Binding(get: { style.behindHollow == true }, set: { set(["behindHollow": .bool($0)]) })).toggleStyle(.pillSwitch).labelsHidden() }
        FieldRow("Keep it in the line too") { Toggle("", isOn: Binding(get: { style.behindFront == true }, set: { set(["behindFront": .bool($0)]) })).toggleStyle(.pillSwitch).labelsHidden() }
        if style.behindColor != "auto" { colour("Colour", "behindColor", style.behindColor ?? style.emphasisColor ?? "#ffffff") }
        FieldRow("Climbs out letter by letter") { Toggle("", isOn: Binding(get: { style.letters == "rise" }, set: { set(["letters": .string($0 ? "rise" : "none")]) })).toggleStyle(.pillSwitch).labelsHidden() }
        ValueSlider(label: "Up and down", range: 0...frameH, format: px, value: style.behindY ?? (landscape ? 400 : 560)) { set(["behindY": .number($0)]) }
        ValueSlider(label: "Widest", range: 200...frameW, format: px, value: style.behindWidth ?? (landscape ? 1500 : 950)) { set(["behindWidth": .number($0)]) }
        ValueSlider(label: "Largest size", range: 80...1000, format: px, value: style.behindMaxSize ?? 500) { set(["behindMaxSize": .number($0)]) }
      }
    }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      InsetCard(title: "Font", icon: "text-aa") {
        Field("Family") {
          Dropdown(options: Captions.families().map { ($0, $0) }, selection: Binding(get: { style.font ?? "Advercase" }, set: { set(["font": .string($0)]) }), icon: "text-t")
        }
        Field("Weight") {
          Dropdown(options: Self.weights, selection: Binding(get: { String(((style.weight ?? 700) / 100) * 100) }, set: { set(["weight": .number(Double($0) ?? 700)]) }))
        }
        ValueSlider(label: "Size", range: 24...240, format: px, value: style.size ?? 95) { set(["size": .number($0)]) }
        Field("Case and style") {
          HStack(spacing: 8) {
            SegmentTabs(items: [SegmentItem(value: "normal", label: "Aa"), SegmentItem(value: "upper", label: "AA")] + (caption ? [SegmentItem(value: "lower", label: "aa")] : []),
                        selection: Binding(get: { style.uppercase == true ? "upper" : style.lowercase == true ? "lower" : "normal" },
                                           set: { set(caption ? ["uppercase": .bool($0 == "upper"), "lowercase": .bool($0 == "lower")] : ["uppercase": .bool($0 == "upper")]) }), fullWidth: true)
            SegmentTabs(items: [SegmentItem(value: "roman", label: "Upright"), SegmentItem(value: "italic", label: "Italic")],
                        selection: Binding(get: { style.italic == true ? "italic" : "roman" }, set: { set(["italic": .bool($0 == "italic")]) }), fullWidth: true)
          }
        }
        ValueSlider(label: "Letter spacing", range: -10...40, format: px, value: style.letterSpacing ?? 0) { set(["letterSpacing": .number($0)]) }
        if !caption {
          ValueSlider(label: "Line height", range: 0.8...2, step: 0.05, format: { String(format: "%.2f", $0) }, value: style.lineHeight ?? 1.1) { set(["lineHeight": .number($0)]) }
          Field("Align") {
            SegmentTabs(items: [SegmentItem(value: "left", label: "Left"), SegmentItem(value: "center", label: "Center"), SegmentItem(value: "right", label: "Right")],
                        selection: Binding(get: { style.align ?? "center" }, set: { set(["align": .string($0)]) }), fullWidth: true)
          }
        }
      }
      InsetCard(title: "Colours", icon: "palette") {
        colour("Text", "color", style.color)
        ValueSlider(label: "Outline", range: 0...24, format: px, value: style.strokeWidth ?? 0) { set(["strokeWidth": .number($0)]) }
        colour("Outline colour", "strokeColor", style.strokeColor)
        ValueSlider(label: "Shadow", range: 0...40, format: px, value: style.shadow ?? 0) { set(["shadow": .number($0)]) }
        colour("Shadow colour", "shadowColor", style.shadowColor)
        if caption {
          let on = style.highlight.map { $0 != "none" } ?? false
          FieldRow("Spoken word in its own colour") {
            Toggle("", isOn: Binding(get: { on }, set: { set(["highlight": .string($0 ? "#ffd400" : "none")]) })).toggleStyle(.pillSwitch).labelsHidden()
          }
          if on { colour("Spoken word", "highlight", style.highlight) }
          ValueSlider(label: "Spoken word size", range: 1...1.5, step: 0.02, format: { "\(Int(($0 * 100).rounded()))%" }, value: style.activeScale ?? 1) { set(["activeScale": .number($0)]) }
          // The words not spoken yet and the ones already spoken (Subtle's karaoke, punch and highlighter looks).
          Field("Words not spoken yet") {
            SegmentTabs(items: [SegmentItem(value: "1", label: "Shown"), SegmentItem(value: "0.4", label: "Dim"), SegmentItem(value: "0", label: "Hidden")],
                        selection: Binding(get: { let o = style.upcomingOpacity ?? 1; return o > 0.7 ? "1" : o > 0.05 ? "0.4" : "0" }, set: { set(["upcomingOpacity": .number(Double($0) ?? 1)]) }), fullWidth: true)
          }
          let spokenOn = style.spoken.map { $0 != "none" } ?? false
          FieldRow("Spoken words in their own colour") {
            Toggle("", isOn: Binding(get: { spokenOn }, set: { set(["spoken": .string($0 ? "#45f715" : "none")]) })).toggleStyle(.pillSwitch).labelsHidden()
          }
          if spokenOn { colour("Spoken words", "spoken", style.spoken) }
        }
      }
      if caption { highlightControls; behindControls; footageControls }
      InsetCard(title: "Box", icon: "rectangle") {
        SegmentTabs(items: [SegmentItem(value: "none", label: "None"), SegmentItem(value: "line", label: caption ? "Whole line" : "Behind the text")] + (caption ? [SegmentItem(value: "word", label: "Spoken word")] : []),
                    selection: Binding(get: { style.box ?? "none" }, set: { set(["box": .string($0)]) }), fullWidth: true)
        if (style.box ?? "none") != "none" {
          colour("Colour", "boxColor", style.boxColor)
          ValueSlider(label: "Opacity", range: 0...1, step: 0.05, format: { "\(Int(($0 * 100).rounded()))%" }, value: style.boxOpacity ?? 1) { set(["boxOpacity": .number($0)]) }
          ValueSlider(label: "Padding across", range: 0...80, format: px, value: style.boxPadX ?? 16) { set(["boxPadX": .number($0)]) }
          ValueSlider(label: "Padding down", range: 0...80, format: px, value: style.boxPadY ?? 10) { set(["boxPadY": .number($0)]) }
          ValueSlider(label: "Corner", range: 0...80, format: px, value: style.boxRadius ?? 18) { set(["boxRadius": .number($0)]) }
        }
      }
      InsetCard(title: "Place", icon: "arrows-out-cardinal") {
        ValueSlider(label: "Up and down", range: 0...frameH, format: px, value: style.y ?? frameH / 2) { set(["y": .number($0)]) }
        ValueSlider(label: "Left and right", range: -frameW / 2...frameW / 2, format: px, value: style.x ?? 0) { set(["x": .number($0)]) }
        ValueSlider(label: "Widest line", range: 200...frameW, format: px, value: style.maxWidth ?? 900) { set(["maxWidth": .number($0)]) }
        if caption {
          ValueSlider(label: "Words a line", range: 1...8, format: { "\(Int($0))" }, value: Double(style.maxWords ?? 3)) { set(["maxWords": .number($0)]) }
          Field("Each line comes in") {
            SegmentTabs(items: [SegmentItem(value: "none", label: "At once"), SegmentItem(value: "pop", label: "Pop"), SegmentItem(value: "fade", label: "Fade"), SegmentItem(value: "rise", label: "Rise")],
                        selection: Binding(get: { style.animation ?? "none" }, set: { set(["animation": .string($0)]) }), fullWidth: true)
          }
          // Letter by letter (Subtle's flip and terminal looks): drawn frame by frame into the picture.
          Field("Letters") {
            SegmentTabs(items: [SegmentItem(value: "none", label: "Still"), SegmentItem(value: "flip", label: "Flip in"), SegmentItem(value: "type", label: "Typed")],
                        selection: Binding(get: { ["flip", "type"].contains(style.letters ?? "none") ? style.letters! : "none" }, set: { set(["letters": .string($0)]) }), fullWidth: true)
          }
        }
      }
    }
  }
}

// The Captions card: burned in or not, their look, and where they are hidden.
struct CaptionsCard: View {
  @ObservedObject var model: EditorModel

  var body: some View {
    let e = model.loaded.project.edits
    let burn = exportFlags(e, hasWords: model.loaded.hasAnyWords).captions
    VStack(alignment: .leading, spacing: 12) {
      FieldRow("Burned into the export") {
        Toggle("", isOn: Binding(get: { burn }, set: { model.run("set_captions", ["enabled": .bool($0)]) })).toggleStyle(.pillSwitch).labelsHidden()
      }
      InsetCard(title: "Hidden", icon: "eye-slash") {
        let hides = e.captionHides ?? []
        if hides.isEmpty { Note("Shown over the whole reel. Select words or a range, or put the playhead in a clip, to hide them there.") }
        ForEach(hides, id: \.id) { h in
          HStack(spacing: 8) {
            Text("\(timecode(h.start).components(separatedBy: ".")[0]) to \(timecode(h.end).components(separatedBy: ".")[0])").font(.inter(13)).foregroundStyle(Ink.text).monospacedDigit()
            Spacer()
            Button { model.seek(h.start) } label: { Icon("crosshair-simple", size: 12) }.pill(.ghost, .iconSm).help("Go there")
            Button { model.run("show_captions", ["id": .string(h.id)]) } label: { IconLabel("Show", icon: "eye", size: 12) }.pill(.ghost, .xs).fixedSize()
          }
        }
        HStack(spacing: 8) {
          Button { hideSelection() } label: { IconLabel(hideLabel, icon: "eye-slash", size: 12) }.pill(.outline, .xs).fixedSize()
          if !hides.isEmpty { Button { model.run("show_captions", ["all": true]) } label: { IconLabel("Show everywhere", icon: "eye", size: 12) }.pill(.ghost, .xs).fixedSize() }
        }
      }
      PresetGallery(model: model)
      // The style as set, its auto colours still auto, so the controls show them as from the video.
      StyleControls(style: Captions.style(e, landscape: model.exportSize.width > model.exportSize.height),
                    frame: model.exportSize, caption: true, accent: model.captionSetup?.palette?.accent) { model.run("set_caption_style", $0) }
      HStack(spacing: 8) {
        Button { model.run("set_caption_style", ["reset": true]) } label: { IconLabel("Reset", icon: "arrow-counter-clockwise", size: 12) }.pill(.ghost, .xs).fixedSize()
          .help("Back to the look new projects start with")
        Spacer()
        Button { model.run("set_caption_style", ["saveAsDefault": true]) } label: { IconLabel("Use for new projects", icon: "bookmark-simple", size: 12) }.pill(.outline, .xs).fixedSize()
          .help("New projects start with this caption look")
      }
    }
  }

  // Hides the captions over the selected words or range, or else the clip under the playhead.
  var hideLabel: String { model.selection != nil || model.selectedWords != nil ? "Hide over the selection" : "Hide over this clip" }
  func hideSelection() {
    if let r = model.selection { model.run("hide_captions", ["start": .number(r.s), "end": .number(r.e)]) }
    else if let (a, b) = model.selectedWordRange { model.run("hide_captions", ["start": .number(a), "end": .number(b)]) }
    else if let c = locate(model.plan, model.clock.time)?.clip { model.run("hide_captions", ["clip": .string(c.id)]) }
  }
}

// A text layer's own fields in the animation card: its motions and its look, applied at once.
struct TextLayerControls: View {
  @ObservedObject var model: EditorModel
  let a: ReelAnimation
  static let enters: [(String, String)] = [("fade", "Fade in"), ("pop", "Pop"), ("rise", "Rise"), ("drop", "Drop"), ("slide-left", "Slide from the left"), ("slide-right", "Slide from the right"), ("typewriter", "Typewriter"), ("none", "At once")]
  static let exits: [(String, String)] = [("fade", "Fade out"), ("pop", "Pop"), ("rise", "Rise"), ("drop", "Drop"), ("slide-left", "Slide to the left"), ("slide-right", "Slide to the right"), ("none", "At once")]

  var body: some View {
    let size = model.exportSize
    VStack(alignment: .leading, spacing: 12) {
      HStack(spacing: 12) {
        Field("Comes in") { Dropdown(options: Self.enters, selection: Binding(get: { a.enter ?? "fade" }, set: { run(["enter": .string($0)]) })) }
        Field("Goes out") { Dropdown(options: Self.exits, selection: Binding(get: { a.exit ?? "fade" }, set: { run(["exit": .string($0)]) })) }
      }
      Button { run(["whole": true]) } label: { IconLabel("Over the whole reel", icon: "arrows-horizontal", size: 12) }.pill(.outline, .xs).fixedSize()
      StyleControls(style: Captions.textStyle(a, landscape: size.width > size.height), frame: size, caption: false) { run($0) }
    }
  }

  func run(_ args: [String: JSON]) { model.run("update_text_layer", args.merging(["id": .string(a.id)]) { x, _ in x }) }
}

// The Voice card, from the Audio layer's name (Sankalp, 2 Nov 2026), as the web editor's voice card: how loud all the
// voices are together, 0 to 1000 percent, with steps for the usual boosts, and their bass and treble. Above 100 percent
// the sound runs through the app's own gain and limiter (AudioFX.swift), so it really gets louder without clipping.
struct VoiceCard: View {
  @ObservedObject var model: EditorModel

  var body: some View {
    let e = model.loaded.project.edits
    let gain = e.voiceGain ?? 1
    VStack(alignment: .leading, spacing: 12) {
      InsetCard(title: "Volume", icon: "speaker-high") {
        ValueSlider(label: "All the voices", range: 0...10, step: 0.05, format: { "\(Int(($0 * 100).rounded()))%" }, value: gain) { set($0) }
        // Steps for the usual boosts and on up to the most, 1000% (Sankalp, 2 Nov 2026), wrapping onto a second row.
        FlowLayout(spacing: 8, lineSpacing: 8) {
          ForEach([1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 10.0], id: \.self) { g in
            Button { set(g) } label: { Text(verbatim: "\(Int(g * 100))%") }.pill(abs(gain - g) < 0.001 ? .primary : .outline, .xs).fixedSize()
          }
        }
        Note("Above 100% a limiter holds the peaks, so the voice gets louder without crackling. The music and sound effects keep their own volume.")
      }
      InsetCard(title: "Tone", icon: "sliders-horizontal") {
        ValueSlider(label: "Bass", range: -12...12, format: { "\(Int($0)) dB" }, value: e.voiceEq?.bass ?? 0) { model.run("set_voice_eq", ["bass": .number($0.rounded())]) }
        ValueSlider(label: "Treble", range: -12...12, format: { "\(Int($0)) dB" }, value: e.voiceEq?.treble ?? 0) { model.run("set_voice_eq", ["treble": .number($0.rounded())]) }
      }
    }
  }

  func set(_ g: Double) { model.run("set_voice_gain", ["gain": .number((g * 100).rounded() / 100)]) }
}

// The caption styles (Sankalp, 2 Dec 2026), brought over from Subtle's: each drawn by the caption engine itself on a
// sample line, the spoken word and the highlighted one shown, a behind you style's giant word above it. A click lays the
// style on the whole reel (set_caption_style preset); the controls under it then change it further.
struct PresetGallery: View {
  @ObservedObject var model: EditorModel
  @State private var kind = "all"
  @AppStorage("captionPresetsOpen") private var open = true

  var body: some View {
    let landscape = model.exportSize.width > model.exportSize.height
    InsetCard(title: "Styles", icon: "swatches") {
      HStack(alignment: .top) {
        // The kinds as pills that wrap, so none is cut short in a narrow card.
        FlowLayout(spacing: 4, lineSpacing: 4) {
          ForEach([("all", "All"), ("behind", "Behind you"), ("bold", "Bold"), ("editorial", "Editorial"), ("minimal", "Minimal")], id: \.0) { k in
            Button { kind = k.0 } label: { Text(k.1) }.pill(kind == k.0 ? .primary : .outline, .xs).fixedSize()
          }
        }
        Spacer(minLength: 4)
        Button { withAnimation(.cardOpen) { open.toggle() } } label: { Icon(open ? "caret-up" : "caret-down", size: 12) }.pill(.ghost, .iconSm).help(open ? "Fold the styles away" : "Show the styles")
      }
      if open {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 12) {
          ForEach(CaptionPresets.all.filter { kind == "all" || $0.kind == kind }, id: \.id) { p in
            Button { model.run("set_caption_style", ["preset": .string(p.id)]) } label: {
              VStack(spacing: 4) {
                ZStack {
                  RoundedRectangle(cornerRadius: 8).fill(LinearGradient(colors: [Color(nsColor: NSColor(hex: 0x56606e)), Color(nsColor: NSColor(hex: 0x23272e))], startPoint: .top, endPoint: .bottom))
                  if let img = PresetGallery.picture(p, landscape: landscape) { Image(decorative: img, scale: 1).resizable().aspectRatio(contentMode: .fit).padding(6) }
                }
                .frame(height: 76)
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Ink.border, lineWidth: 1))
                HStack(spacing: 4) {
                  if p.kind == "behind" { Icon("user-focus", size: 10).foregroundStyle(Ink.muted) }
                  Text(p.name).font(.inter(12)).foregroundStyle(Ink.secondary).lineLimit(1)
                }
              }
              .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help(p.blurb)
          }
        }
      }
    }
  }

  // A preset's sample: the caption line with its second word spoken and its last highlighted, and for a behind you
  // style the highlighted word giant above it, drawn once and kept.
  nonisolated(unsafe) static var cache: [String: CGImage] = [:]
  static func picture(_ p: CaptionPresets.Preset, landscape: Bool) -> CGImage? {
    let key = p.id + (landscape ? "-l" : "-p")
    if let c = cache[key] { return c }
    let s = Captions.resolvingAuto(p.style(landscape: landscape), nil)
    let frame = landscape ? CGSize(width: 1920, height: 1080) : CGSize(width: 1080, height: 1920)
    var texts = ["the", "gold", "price", "is", "$5,000"]
    texts = Array(texts.suffix(max(1, min(texts.count, s.maxWords ?? 4))))
    let words = texts.enumerated().map { i, t in
      Captions.LineWord(w: s.uppercase == true ? t.uppercased() : t, s: Double(i), e: Double(i) + 0.9, em: s.emphasis != "off" && i == texts.count - 1)
    }
    let line = Captions.Line(s: 0, e: Double(texts.count), words: words)
    let active = Captions.perWord(s) ? min(1, words.count - 1) : nil
    let front = Captions.lineImage(line, active: active, style: s, frame: frame, scale: 0.5)
    let big = s.behind == true ? Captions.behindImage(words.last!.w, style: s, frame: frame, scale: 0.5) : nil
    let fw = front?.size.width ?? 0, fh = front?.size.height ?? 0
    let bw = big?.size.width ?? 0, bh = big?.size.height ?? 0
    let w = max(fw, bw * 0.7), h = fh + bh * 0.7
    guard w > 0, h > 0, let ctx = CGContext(data: nil, width: Int(w * 0.5), height: Int(h * 0.5), bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    ctx.scaleBy(x: 0.5, y: 0.5)
    if let big { ctx.draw(big.image, in: CGRect(x: (w - bw * 0.7) / 2, y: fh, width: bw * 0.7, height: bh * 0.7)) }
    if let front { ctx.draw(front.image, in: CGRect(x: (w - fw) / 2, y: 0, width: fw, height: fh)) }
    let img = ctx.makeImage()
    cache[key] = img
    return img
  }
}
