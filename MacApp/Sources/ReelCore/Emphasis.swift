// Ported from Subtle (github.com/0xpratzyy/subtle, MIT) scripts/emphasis.py, 2 Dec 2026, for Sankalp's Reel Editor.
//
// Picks the caption words to highlight with rules and no judgement: prices, percentages, years and other numbers first,
// then names and acronyms, then contrast words ("never", "nobody", "biggest"), then spoken counts ("three", "dozen").
// A page gets one highlight, two when it has five words or more, and filler words are never picked. A word that keeps
// coming back loses weight each time it is highlighted, so a topic is highlighted the first times it comes up and not
// forever. When a stretch of pages has nothing certain, the longest content word is guessed now and then.
//
// Left out on purpose: the Spanish word lists, the hand picks and forced words of the command line, and the page hold and
// giant word steps that follow the picks. Subtle's README also has Claude pick the punchline and topic words with a
// reason; that is a model reading the captions, not part of these rules, so it is not here.

import Foundation

public enum Emphasis {
  // The words to highlight on each caption page (a page is the words shown together on screen, in order), as indexes
  // into that page. mode "auto" follows Subtle's rules; "numbers" keeps only numbers, prices, percentages and years;
  // anything else returns no highlights. A page gets at most one highlight, two when it is long (as the Python decides).
  public static func pick(_ pages: [[String]], mode: String) -> [[Int]] {
    let auto = mode == "auto"
    guard auto || mode == "numbers" else { return pages.map { _ in [] } }

    // Curly apostrophes count as straight ones, so "India’s" and "India's" are the same word.
    var texts = pages.map { $0.map { $0.replacingOccurrences(of: "\u{2019}", with: "'") } }
    // A caption drawn in capitals throughout says nothing about names: every word would look like an acronym. Read it
    // in lower case so only the number, contrast and count rules decide.
    if isShouting(texts.flatMap { $0 }) {
      texts = texts.map { $0.map { $0.lowercased() } }
    }
    let flat = texts.flatMap { $0 }

    // Lyrics have no full stops and every line starts with a capital: there, the first word of a page is a line start,
    // not a name. Pages stand in for the lines here, since a page carries no line breaks of its own.
    var starts = Set<Int>()
    if !flat.contains(where: endsSentence) {
      var k = 0
      for page in texts {
        if !page.isEmpty { starts.insert(k) }
        k += page.count
      }
      let caps = flat.indices.filter { firstIsUpper(flat[$0]) && !notNames.contains(bare(flat[$0])) }
      let atStart = caps.filter { starts.contains($0) }.count
      // Capitals that sit mid line mean unpunctuated speech with names, not lyrics.
      if caps.count < 3 || Double(atStart) < 0.6 * Double(caps.count) { starts = [] }
    }

    // A capitalised word in the middle of a sentence is a name; the same word at a sentence start then counts too.
    var names = Set<String>()
    for i in flat.indices where i > 0 {
      let w = flat[i]
      let b = bare(w)
      if !starts.contains(i) && !opensSentence(w) && !endsSentence(flat[i - 1]) && firstIsUpper(w)
        && !notNames.contains(b) && !stop.contains(b) {
        names.insert(stem(b))
      }
    }

    var seen = [String: Int]()
    var at = 0
    var quiet = 1  // pages since the last highlight
    var result = [[Int]]()
    for ws in texts {
      var on = Array(repeating: false, count: ws.count)
      let slots = ws.count >= 5 ? 2 : 1
      var used = 0

      var cands = [(score: Double, j: Int, reason: Reason)]()
      for j in ws.indices {
        var (score, reason) = classify(flat, at + j, names, starts)
        guard let r = reason else { continue }
        if !auto && !r.isNumeric { continue }
        if numberKind(ws[j]) == nil {
          score -= 2.0 * Double(seen[stem(bare(ws[j]))] ?? 0)  // the third "India" is not news any more
        }
        if score >= 5 { cands.append((score, j, r)) }
      }
      // Highest score first; on a tie the earlier word wins.
      cands.sort { $0.score != $1.score ? $0.score > $1.score : $0.j < $1.j }
      for c in cands {
        if used >= slots { break }
        on[c.j] = true
        used += 1
        // Two neighbours share one slot only when they are one name ("New Delhi").
        if c.reason.isName && c.j + 1 < ws.count && !on[c.j + 1] {
          let next = classify(flat, at + c.j + 1, names, starts).reason
          if let n = next, n.isName, !endsSentence(ws[c.j]) { on[c.j + 1] = true }
        }
      }

      if auto && used == 0 && quiet >= 2 {
        // Nothing certain here or on the page before: guess the longest content word, so a stretch without numbers
        // or names still gets a highlight now and then.
        var best: (score: Double, j: Int) = (0, 0)
        for j in ws.indices {
          let s = guessScore(ws[j])
          if s > best.score { best = (s, j) }
        }
        if best.score >= 4.0 && (seen[stem(bare(ws[best.j]))] ?? 0) == 0 { on[best.j] = true }
      }

      var hit = false
      for j in ws.indices where on[j] {
        seen[stem(bare(ws[j])), default: 0] += 1
        hit = true
      }
      quiet = hit ? 0 : quiet + 1
      at += ws.count
      result.append(ws.indices.filter { on[$0] })
    }
    return result
  }

  // MARK: Word lists, as in the Python

  // Words a page should not end on when the phrase continues (article + noun, preposition + noun, ...). The romanised
  // Hindi words were already part of this list in the Python and cost nothing to keep.
  private static let weakEnd = words("""
    a an the of to in on at for from with by and or but nor so as if than that this these those my your his
    her its our their is are was were be been am i'm it's we're you're they're i you we he she they not no very just
    ka ki ke ko se mein me par aur ya hai hain tha thi the ek yeh ye woh wo kya nahi
    """)
  private static let stop = weakEnd.union(words("""
    it there here what when where who how why which do does did have has had will would can could should
    may might must also then now about into over under up down out off again more most some any all each every
    """))
  private static let numberWords = words("""
    two three four five six seven eight nine ten eleven twelve twenty thirty forty fifty sixty seventy eighty
    ninety dozen dozens hundred hundreds thousand thousands million millions billion billions trillion lakh lakhs crore
    crores half double twice triple zero
    """)
  private static let contrast = words("""
    never nothing nobody none free broke zero always worst best biggest first only wrong secret impossible
    banned illegal dead
    """)
  // Capitalised words that are not names.
  private static let notNames = words("""
    i i'm i'll i've i'd ok okay yes no hi hello hey so and but well now actually maybe monday tuesday wednesday
    thursday friday saturday sunday
    """)
  // Long words that carry no meaning by themselves: never a guess.
  private static let dull = words("""
    that's there's what's actually really basically literally something anything everything someone anyone
    everyone thing things saying said going being having doing getting making because through before after between
    together another other others always maybe quite rather though although while where which their there these those
    people person today tomorrow yesterday
    """)

  private static let quotes: Set<Character> = ["\"", "'", "\u{201C}", "\u{2018}", "(", "\u{00AB}"]
  private static let openers: Set<Character> = quotes.union(["\u{00BF}", "\u{00A1}"])  // what may sit before a first letter
  private static let currency: Set<Character> = ["$", "\u{20B9}", "\u{20AC}", "\u{00A3}"]
  private static let enders: Set<Character> = [".", "!", "?", "\u{2026}"]
  // Closing marks that may follow a full stop. The Python lists straight quotes and brackets; the curly closing
  // quotes are added because captions often carry them.
  private static let closers: Set<Character> = ["'", "\"", ")", "]", "\u{201D}", "\u{2019}", "\u{00BB}"]

  private static func words(_ text: String) -> Set<String> {
    Set(text.split(whereSeparator: { $0 == " " || $0 == "\n" }).map(String.init))
  }

  // MARK: Rules

  private enum Reason {
    case price, percentage, year, number, acronym, name, contrast, count

    var isName: Bool { self == .name || self == .acronym }
    // What "numbers" mode keeps. Spoken counts ("three") are numbers too, as in the Python.
    var isNumeric: Bool { [.price, .percentage, .year, .number, .count].contains(self) }
  }

  // The score and reason for flat[i]. Higher scores win a page's one or two highlight slots.
  private static func classify(_ flat: [String], _ i: Int, _ names: Set<String>, _ starts: Set<Int>)
    -> (score: Double, reason: Reason?) {
    let text = flat[i]
    let b = bare(text)
    if b.isEmpty { return (0, nil) }
    if let kind = numberKind(text) {
      switch kind {
      case .price: return (10, kind)
      case .percentage: return (9.6, kind)
      case .year: return (9.2, kind)
      default: return (9, kind)
      }
    }
    if stop.contains(b) && !contrast.contains(b) { return (0, nil) }
    let letters = text.filter(isNameLetter)
    if letters.count >= 2 && isAllUpper(letters) && !notNames.contains(b) { return (7.5, .acronym) }
    if firstIsUpper(text) && !notNames.contains(b) && b.count > 1 {
      let start = i == 0 || starts.contains(i) || opensSentence(text) || endsSentence(flat[i - 1])
      if !start || names.contains(stem(b)) { return (7, .name) }
    }
    if contrast.contains(b) { return (6, .contrast) }
    if numberWords.contains(b) { return (5.5, .count) }
    return (0, nil)
  }

  // The fallback: a long content word, a bit more when it ends a sentence. Only used in auto mode on quiet pages.
  private static func guessScore(_ text: String) -> Double {
    let b = bare(text)
    if b.isEmpty || stop.contains(b) || dull.contains(b) || b.count < 4 { return 0 }
    var s = Double(min(b.count, 10)) / 2.0
    if endsSentence(text) { s += 1.0 }
    return s
  }

  // Price, percentage, year or number for a word with digits or a currency sign, else nil.
  private static func numberKind(_ text: String) -> Reason? {
    var core = Substring(text)
    while let c = core.first, !(isWordChar(c) || currency.contains(c)) { core = core.dropFirst() }
    while let c = core.last, !(isWordChar(c) || c == "%") { core = core.dropLast() }
    if core.isEmpty { return nil }
    if core.contains(where: currency.contains) { return .price }
    if !core.contains(where: isDigit) { return nil }
    if core.last == "%" { return .percentage }
    let cs = Array(core)
    if cs.count == 4 && isDigit(cs[2]) && isDigit(cs[3])
      && ((cs[0] == "1" && "56789".contains(cs[1])) || (cs[0] == "2" && cs[1] == "0")) {
      return .year
    }
    return .number
  }

  // MARK: Text helpers

  // A caption is in capitals throughout when most of its words of two letters or more are all upper case.
  private static func isShouting(_ flat: [String]) -> Bool {
    var n = 0
    var upper = 0
    for w in flat {
      let cased = w.filter { $0.isUppercase || $0.isLowercase }
      if cased.count < 2 { continue }
      n += 1
      if isAllUpper(cased) { upper += 1 }
    }
    return upper >= 2 && Double(upper) >= 0.7 * Double(n)
  }

  // Letters and digits only, lower case, keeping the apostrophe ("India's," -> "india's").
  private static func bare(_ text: String) -> String {
    String(text.filter { isWordChar($0) || $0 == "'" }).lowercased()
  }

  // "india's" -> "india", so the possessive counts as the same name.
  private static func stem(_ b: String) -> String {
    b.hasSuffix("'s") ? String(b.dropLast(2)) : b
  }

  // A word that ends a sentence, closing quotes or brackets allowed after the stop ("did.", "now?\"").
  private static func endsSentence(_ text: String) -> Bool {
    var t = Substring(text)
    while let c = t.last, closers.contains(c) { t = t.dropLast() }
    return t.last.map(enders.contains) ?? false
  }

  // A word that carries an opening ¿ or ¡ starts a sentence, so its capital is not a name's.
  private static func opensSentence(_ text: String) -> Bool {
    let c = text.drop(while: quotes.contains).first
    return c == "\u{00BF}" || c == "\u{00A1}"
  }

  private static func firstIsUpper(_ text: String) -> Bool {
    text.drop(while: openers.contains).first?.isUppercase ?? false
  }

  // At least one upper case letter and no lower case ones, like Python's str.isupper.
  private static func isAllUpper<S: Sequence>(_ s: S) -> Bool where S.Element == Character {
    var any = false
    for c in s {
      if c.isLowercase { return false }
      if c.isUppercase { any = true }
    }
    return any
  }

  // The letters the Python's acronym test looks at: Latin with accents, and Devanagari (which has no case).
  private static func isNameLetter(_ c: Character) -> Bool {
    guard let v = c.unicodeScalars.first?.value else { return false }
    return (v >= 0x41 && v <= 0x5A) || (v >= 0x61 && v <= 0x7A) || (v >= 0xC0 && v <= 0x24F) || (v >= 0x900 && v <= 0x97F)
  }

  // Python's \w: a letter, a number or an underscore.
  private static func isWordChar(_ c: Character) -> Bool {
    c.isLetter || c.isNumber || c == "_"
  }

  // Python's \d: a decimal digit in any script, not a superscript or a fraction.
  private static func isDigit(_ c: Character) -> Bool {
    c.unicodeScalars.first?.properties.numericType == .decimal
  }
}
