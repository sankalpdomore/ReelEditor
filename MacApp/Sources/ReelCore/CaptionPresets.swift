// Caption style presets (Sankalp, 2 Dec 2026), brought over from Subtle's styles (github.com/0xpratzyy/subtle, MIT,
// styles/*.json) as far as this app's caption engine draws them: the font, case, size, colours, outline and shadow, a
// box, the words not spoken yet dimmed or hidden, the spoken word's colour and size, the highlighted word's own look, and
// for the behind you styles the giant word behind the speaker. Subtle's sizes and places are shares of the frame, so each
// preset is made for the frame it is laid on, portrait or landscape. Motions this engine does not have (a stack of
// tilted words, a beat grid) are left out; the look of each is kept. Flip, Rise and Terminal's typing came after
// (Sankalp, 2 Dec 2026), with the footage passes: most presets keep off faces and hands, and a few take their accent from
// the footage (auto). Every preset sets every field, so nothing of the style
// before it is left behind, and the fields given with it in set_caption_style are laid on top.
import Foundation

public enum CaptionPresets {
  public struct Preset: Sendable {
    public let id: String, name: String, kind: String, blurb: String
    let make: @Sendable (Frame) -> TextStyle
    public func style(landscape: Bool) -> TextStyle { make(Frame(landscape: landscape)) }
  }

  // The frame a preset is made for, and Subtle's units on it: a size as a share of the frame's height (made larger on a
  // landscape frame by the style's wide scale), a place as a share of the height, letter spacing in ems.
  struct Frame: Sendable {
    let landscape: Bool
    var w: Double { landscape ? 1920 : 1080 }
    var h: Double { landscape ? 1080 : 1920 }
    func size(_ pct: Double, wide: Double = 1.3) -> Double { (pct / 100 * h * (landscape ? wide : 1)).rounded() }
    func y(_ pct: Double) -> Double { (pct / 100 * h).rounded() }
    func width(margin pct: Double) -> Double { (w * (1 - 2 * pct / 100)).rounded() }
  }

  // Every field set to the plain look, the one each preset starts from.
  static func plain(_ f: Frame) -> TextStyle {
    var s = TextStyle()
    s.font = "Inter"; s.weight = 700; s.italic = false; s.size = f.size(4); s.letterSpacing = 0; s.lineHeight = 1.2
    s.uppercase = false; s.lowercase = false; s.color = "#ffffff"; s.strokeWidth = 0; s.strokeColor = "#000000"; s.shadow = 0; s.shadowColor = "#000000"
    s.box = "none"; s.boxColor = "#000000"; s.boxOpacity = 1; s.boxPadX = 16; s.boxPadY = 10; s.boxRadius = 18
    s.x = 0; s.y = f.y(70); s.maxWidth = f.width(margin: 8); s.align = "center"
    s.maxWords = 4; s.highlight = "none"; s.animation = "none"
    s.upcoming = "none"; s.upcomingOpacity = 1; s.spoken = "none"; s.activeScale = 1
    s.emphasis = "auto"; s.emphasisColor = nil; s.emphasisFont = nil; s.emphasisWeight = nil; s.emphasisItalic = nil; s.emphasisScale = 1
    s.numbers = true
    s.behind = false; s.behindFont = nil; s.behindWeight = nil; s.behindItalic = nil; s.behindColor = nil
    s.behindY = nil; s.behindWidth = nil; s.behindMaxSize = nil; s.behindHollow = false; s.behindFront = false
    s.splitAtCuts = true; s.legibility = "auto"; s.avoidFace = true; s.avoidRange = nil; s.letters = "none"
    return s
  }

  static func p(_ id: String, _ name: String, _ kind: String, _ blurb: String, _ edit: @escaping @Sendable (inout TextStyle, Frame) -> Void) -> Preset {
    Preset(id: id, name: name, kind: kind, blurb: blurb) { f in var s = plain(f); edit(&s, f); return s }
  }

  public static let all: [Preset] = [
    Preset(id: "classic", name: "Classic", kind: "bold", blurb: "The reels' own look: Advercase Bold in white with a black outline, the spoken word in a black box") { f in
      var s = Captions.builtIn(landscape: f.landscape)
      s.lowercase = false; s.upcoming = "none"; s.upcomingOpacity = 1; s.spoken = "none"; s.activeScale = 1; s.emphasis = "off"; s.numbers = false; s.behind = false
      s.splitAtCuts = true; s.legibility = "auto"; s.avoidFace = false; s.avoidRange = nil; s.letters = "none"
      return s
    },
    p("glide", "Glide", "editorial", "Key words in a large calligraphic script, the small words in bold white sans, on one baseline") { s, f in
      s.font = "Inter"; s.weight = 700; s.size = f.size(3.9); s.shadow = 14; s.highlight = "#f5f258"; s.y = f.y(52); s.maxWords = 5; s.maxWidth = f.width(margin: 6)
      s.emphasisFont = "Pinyon Script"; s.emphasisWeight = 400; s.emphasisItalic = false; s.emphasisScale = 1.8; s.emphasisColor = "#ffffff"
    },
    p("cover", "Cover", "behind", "One huge serif italic word behind the speaker's head, like a magazine masthead; the rest small and tracked in front") { s, f in
      s.font = "Inter"; s.weight = 500; s.uppercase = true; s.size = f.size(2.1, wide: 1.5); s.letterSpacing = (s.size! * 0.16).rounded(); s.color = "#f6f1e7"; s.shadow = 10
      s.y = f.y(66); s.maxWords = 4
      s.behind = true; s.behindFont = "Instrument Serif"; s.behindItalic = true; s.behindWeight = 400; s.behindColor = "#ffffff"
      s.behindY = f.y(24); s.behindWidth = (f.w * 0.88).rounded(); s.behindMaxSize = f.y(26)
    },
    p("keyword", "Keyword", "behind", "One giant pale-lime keyword behind the speaker, the other words small in front") { s, f in
      s.font = "Inter"; s.weight = 600; s.lowercase = true; s.size = f.size(2.7, wide: 1.5); s.color = "#f2f4ee"; s.shadow = 12; s.y = f.y(58); s.maxWords = 4
      s.behind = true; s.behindFont = "Inter"; s.behindWeight = 700; s.behindItalic = false; s.behindColor = "#d6fca5"
      s.behindY = f.y(28); s.behindWidth = (f.w * 0.9).rounded(); s.behindMaxSize = f.y(22); s.avoidFace = false
    },
    p("outline", "Outline", "behind", "A giant hollow word behind the speaker; a small bold line in front, the key word in yellow") { s, f in
      s.font = "Montserrat"; s.weight = 700; s.uppercase = true; s.size = f.size(2.3, wide: 1.5); s.letterSpacing = (s.size! * 0.08).rounded(); s.shadow = 12
      s.y = f.y(68); s.maxWords = 4; s.emphasisColor = "auto"
      s.behind = true; s.behindFront = false; s.behindFont = "Anton"; s.behindWeight = 400; s.behindItalic = false; s.behindColor = "#ffffff"; s.behindHollow = true
      s.behindY = f.y(24); s.behindWidth = (f.w * 0.88).rounded(); s.behindMaxSize = f.y(30)
    },
    p("punch", "Punch", "bold", "Heavy capitals that pop in word by word; the spoken word swells and turns lime, thick black outline") { s, f in
      s.font = "Montserrat Black"; s.weight = 900; s.uppercase = true; s.size = f.size(5.4, wide: 1.15); s.strokeWidth = (s.size! * 0.07).rounded(); s.shadow = 8
      s.upcomingOpacity = 0; s.highlight = "#c8ff2e"; s.activeScale = 1.08; s.emphasisColor = "#c8ff2e"; s.animation = "pop"; s.y = f.y(62); s.maxWords = 3
    },
    p("newsroom", "Newsroom", "editorial", "Bold yellow sans, every word on screen at once, the spoken word turns white; soft black outline, lower third") { s, f in
      s.font = "Montserrat ExtraBold"; s.weight = 800; s.size = f.size(4.3, wide: 1.2); s.color = "#ffe14d"; s.highlight = "#ffffff"
      s.strokeWidth = (s.size! * 0.055).rounded(); s.shadow = 18; s.animation = "fade"; s.y = f.y(73); s.maxWords = 6; s.emphasis = "off"
    },
    p("karaoke", "Karaoke", "minimal", "The whole line shows dim; each word turns solid as it is spoken") { s, f in
      s.font = "Inter"; s.weight = 600; s.size = f.size(4.3, wide: 1.15); s.upcomingOpacity = 0.4; s.shadow = 16
      s.emphasisColor = "auto"; s.emphasisScale = 1.07; s.y = f.y(74); s.maxWords = 7; s.maxWidth = f.width(margin: 9)
    },
    p("highlighter", "Highlighter", "bold", "Bold capitals with a flat box behind the spoken word, hopping from word to word; a finished word turns lime") { s, f in
      s.font = "Montserrat ExtraBold"; s.weight = 800; s.uppercase = true; s.size = f.size(3.8, wide: 1.5); s.shadow = 8
      s.box = "word"; s.boxColor = "#5a12d0"; s.boxPadX = (s.size! * 0.16).rounded(); s.boxPadY = (s.size! * 0.2).rounded(); s.boxRadius = 10
      s.spoken = "#45f715"; s.emphasis = "off"; s.y = f.y(56); s.maxWords = 4
    },
    p("bottom", "Bottom", "bold", "Big bold capitals low in the frame that build word by word; the spoken word is yellow") { s, f in
      s.font = "Poppins"; s.weight = 800; s.uppercase = true; s.size = f.size(6.4, wide: 1.15); s.letterSpacing = -(s.size! * 0.03).rounded(); s.shadow = 10
      s.highlight = "#fdf018"; s.upcomingOpacity = 0; s.emphasisColor = "#fdf018"; s.y = f.y(77); s.maxWords = 3; s.maxWidth = f.width(margin: 7)
    },
    p("chip", "Chip", "minimal", "A light rounded chip that hugs the line; words turn from grey to black as they are spoken") { s, f in
      s.font = "Poppins"; s.weight = 600; s.lowercase = true; s.size = f.size(3.4, wide: 1.4); s.color = "#111111"; s.upcoming = "#8e8e93"
      s.box = "line"; s.boxColor = "#e5e3e7"; s.boxOpacity = 0.9; s.boxPadX = (s.size! * 0.95).rounded(); s.boxPadY = (s.size! * 0.45).rounded(); s.boxRadius = (s.size! * 0.6).rounded()
      s.emphasisWeight = 700; s.emphasisColor = "#000000"; s.y = f.y(75); s.maxWords = 3; s.maxWidth = f.width(margin: 9)
    },
    p("glass", "Glass", "minimal", "A dark see-through pill in soft lowercase; upcoming words are dim and brighten as they are spoken") { s, f in
      s.font = "Inter"; s.weight = 500; s.lowercase = true; s.size = f.size(3.7, wide: 1.35); s.color = "#f4eff1"; s.upcomingOpacity = 0.45
      s.box = "line"; s.boxColor = "#56504e"; s.boxOpacity = 0.6; s.boxPadX = (s.size! * 0.9).rounded(); s.boxPadY = (s.size! * 0.5).rounded(); s.boxRadius = (s.size! * 0.8).rounded()
      s.emphasisColor = "#ffc46b"; s.emphasisWeight = 600; s.animation = "fade"; s.y = f.y(74); s.maxWords = 6; s.maxWidth = f.width(margin: 9)
    },
    p("cards", "Cards", "editorial", "White serif on a dark rounded card; the phrase appears at once, key words in red italic") { s, f in
      s.font = "Instrument Serif"; s.weight = 400; s.size = f.size(5, wide: 1.25); s.box = "line"; s.boxColor = "#0e0c0c"; s.boxOpacity = 0.7
      s.boxPadX = (s.size! * 0.65).rounded(); s.boxPadY = (s.size! * 0.28).rounded(); s.boxRadius = (s.size! * 0.5).rounded()
      s.emphasisColor = "#ff5a4f"; s.emphasisFont = "Instrument Serif"; s.emphasisItalic = true; s.animation = "fade"; s.y = f.y(71); s.maxWords = 6; s.maxWidth = f.width(margin: 9)
    },
    p("editorial", "Editorial", "editorial", "A bold lowercase line with the key word much larger in a black italic serif in cinema red") { s, f in
      s.font = "Inter"; s.weight = 700; s.lowercase = true; s.size = f.size(3.8, wide: 1.6); s.letterSpacing = -(s.size! * 0.02).rounded(); s.shadow = 14
      s.emphasisFont = "Playfair Display Black"; s.emphasisItalic = true; s.emphasisWeight = 900; s.emphasisColor = "#d81b22"; s.emphasisScale = 2.2
      s.y = f.y(70); s.maxWords = 4; s.maxWidth = f.width(margin: 6)
    },
    p("hype", "Hype", "minimal", "A calm bold line in white with a gentle shadow; the spoken word turns warm yellow") { s, f in
      s.font = "Montserrat"; s.weight = 700; s.size = f.size(4.4, wide: 1.2); s.shadow = 18; s.highlight = "#fcd402"; s.emphasis = "off"; s.y = f.y(47); s.maxWords = 5
    },
    p("quiet", "Quiet", "minimal", "Lowercase medium sans, each line rises gently into place; no box, a soft shadow. The brand-film look") { s, f in
      s.font = "Inter"; s.weight = 600; s.lowercase = true; s.size = f.size(3.7, wide: 1.25); s.shadow = 28; s.emphasisColor = "#ffd9a0"
      s.animation = "rise"; s.y = f.y(74); s.maxWords = 7; s.maxWidth = f.width(margin: 10)
    },
    p("cinema", "Cinema", "editorial", "Tiny, wide-tracked serif capitals low in the frame that fade in, like an arthouse trailer's subtitles") { s, f in
      s.font = "Libre Baskerville"; s.weight = 500; s.uppercase = true; s.size = f.size(1.9); s.letterSpacing = (s.size! * 0.36).rounded(); s.color = "#efe9dd"
      s.shadow = 14; s.animation = "fade"; s.emphasis = "off"; s.y = f.y(82); s.maxWords = 6; s.maxWidth = f.width(margin: 9)
    },
    p("serif", "Serif", "editorial", "A black italic display serif, quiet and luxurious; the key word in gold") { s, f in
      s.font = "Playfair Display Black"; s.weight = 900; s.italic = true; s.size = f.size(6.6, wide: 1.2); s.letterSpacing = -(s.size! * 0.01).rounded(); s.shadow = 22
      s.emphasisColor = "#f2c14e"; s.y = f.y(60); s.maxWords = 3
    },
    p("haiku", "Haiku", "minimal", "One serif word at a time in acid yellow, hard cuts, no box; a key word turns italic") { s, f in
      s.font = "Instrument Serif"; s.weight = 400; s.size = f.size(6.8, wide: 1.6); s.letterSpacing = -(s.size! * 0.02).rounded(); s.color = "#f4ef36"; s.shadow = 14
      s.emphasisItalic = true; s.emphasisColor = "#fff65a"; s.emphasisScale = 1.2; s.y = f.y(72); s.maxWords = 1
    },
    p("accent", "Accent", "editorial", "Pale-lime sans in very short lines, the key word in a light serif italic; a soft fade") { s, f in
      s.font = "Inter"; s.weight = 500; s.lowercase = true; s.size = f.size(5.4); s.color = "#d8f9ab"; s.shadow = 12
      s.emphasisFont = "Instrument Serif"; s.emphasisItalic = true; s.emphasisWeight = 400; s.emphasisScale = 1.38; s.animation = "fade"; s.y = f.y(72); s.maxWords = 3
    },
    p("whisper", "Whisper", "minimal", "Lowercase warm-yellow text that fades in; the key word in bold white") { s, f in
      s.font = "Inter"; s.weight = 600; s.lowercase = true; s.size = f.size(5); s.letterSpacing = -(s.size! * 0.01).rounded(); s.color = "#f0d530"; s.shadow = 10
      s.emphasisColor = "#ffffff"; s.emphasisWeight = 700; s.animation = "fade"; s.y = f.y(68); s.maxWords = 4; s.maxWidth = f.width(margin: 7)
    },
    p("ticket", "Ticket", "bold", "Black capitals on a hard-edged yellow label tight around the line; the key word larger") { s, f in
      s.font = "Archivo Black"; s.weight = 400; s.uppercase = true; s.size = f.size(3.6, wide: 1.5); s.letterSpacing = -(s.size! * 0.01).rounded(); s.color = "#0a0a0a"
      s.box = "line"; s.boxColor = "#fdfd01"; s.boxPadX = (s.size! * 0.22).rounded(); s.boxPadY = (s.size! * 0.24).rounded(); s.boxRadius = 0
      s.emphasisScale = 1.4; s.y = f.y(65); s.maxWords = 4
    },
    p("terminal", "Terminal", "minimal", "Green monospace typed a character at a time behind the speech, with a blinking block cursor") { s, f in
      s.font = "Courier Prime"; s.weight = 700; s.size = f.size(3.6); s.color = "#39ff14"; s.shadow = 12; s.shadowColor = "#0a3d0a"; s.upcomingOpacity = 0
      s.emphasis = "off"; s.y = f.y(72); s.maxWords = 5; s.letters = "type"; s.legibility = "scrim"
    },
    p("flip", "Flip", "bold", "Every letter flips in like a split flap tile as its word is spoken, turning edge on and settling upright") { s, f in
      s.font = "Montserrat ExtraBold"; s.weight = 800; s.lowercase = true; s.size = f.size(4.4); s.lineHeight = 1.25; s.shadow = 12
      s.emphasisColor = "auto"; s.y = f.y(68); s.maxWords = 4; s.maxWidth = f.width(margin: 8); s.letters = "flip"
    },
    p("rise", "Rise", "behind", "The giant word climbs out from behind the speaker letter by letter and sinks back when it is done; a small line in front") { s, f in
      s.font = "Montserrat"; s.weight = 700; s.lowercase = true; s.size = f.size(2.5, wide: 1.5); s.lineHeight = 1.5; s.shadow = 10; s.y = f.y(68); s.maxWords = 4
      s.behind = true; s.behindFont = "Anton"; s.behindWeight = 400; s.behindItalic = false; s.behindColor = "auto"; s.letters = "rise"
      s.behindY = f.y(30); s.behindWidth = (f.w * 0.9).rounded(); s.behindMaxSize = f.y(26)
    },
  ]

  public static func get(_ id: String) -> Preset? { all.first { $0.id == id.lowercased() || $0.name.lowercased() == id.lowercased() } }
}
