// Ported from Subtle (github.com/0xpratzyy/subtle, MIT) scripts/spoken_numbers.py, 2 Dec 2026, for Sankalp's Reel Editor.
//
// A transcriber writes the same amount many ways: "five thousand dollars", "5000 dollars", "$5000", "one lakh rupees".
// This file rewrites each of them as one caption token ("$5,000", "₹1 lakh") that spans the time of all the words it
// replaced, so a caption never splits an amount across lines or pages.
//
// This is the English path of the Python with its "auto" digit grouping: Indian grouping (15,00,000) for rupee amounts
// and lakh or crore, Western grouping (1,500,000) for everything else. The Python's Spanish and Hindi number words and
// its European grouping (5.000 and 3,5) only run when a language or grouping flag is passed, and this interface has
// none, so they are left out.

import Foundation

public enum SpokenNumbers {
  // Runs of spoken number words in a caption's word list joined into one token written as figures, with the first
  // word's start and the last word's end: "five thousand dollars" -> "$5,000", "forty percent" -> "40%", "twenty
  // twenty four" as a year -> "2024", "one lakh rupees" -> "₹1 lakh", "3 point 5" -> "3.5". Words that are not
  // part of a number pass through unchanged. Trailing punctuation on the last word of a run is kept on the token.
  public static func merge(_ words: [(w: String, s: Double, e: Double)]) -> [(w: String, s: Double, e: Double)] {
    let parts = words.map { split($0.w) }
    var cores = parts.map { $0.core }
    let n = words.count
    var out: [(w: String, s: Double, e: Double)] = []
    out.reserveCapacity(n)

    // True when no sentence or clause punctuation sits between word a and word b, so they can be one phrase.
    func closed(_ a: Int, _ b: Int) -> Bool {
      for k in stride(from: a, to: b, by: 1) {
        if containsAny(parts[k].trail, ".,!?;:…") || !parts[k + 1].lead.isEmpty { return false }
      }
      return true
    }

    var i = 0
    while i < n {
      let (lead, core, trail) = parts[i]
      let low = core.lowercased()
      var sign = ""
      let start = i
      var j = i
      let nextLow = i + 1 < n ? cores[i + 1].lowercased() : ""
      if let p = currencyPrefix[stripTrailingDots(low)], i + 1 < n, !containsAny(trail, "!?;:…,"),
         parseDigits(cores[i + 1]) != nil || ones[nextLow] != nil || tens[nextLow] != nil {
        // "Rs 500", "Rs. 5 lakh", "rupees 500": the sign comes first and the number starts on the next word.
        sign = p
        j = i + 1
      } else if let f = core.first, signs.contains(f), parseDigits(String(core.dropFirst())) != nil {
        // "$5000", "$5", "₹500": the sign is glued to the digits.
        sign = String(f)
        cores[i] = String(core.dropFirst())
      } else if low == "a", i + 1 < n, closed(i, i + 1), smallMult[nextLow] != nil || bigMult[nextLow] != nil,
                smallMult[nextLow] != nil || (i + 2 < n && closed(i + 1, i + 2) && currencyWord[cores[i + 2].lowercased()] != nil) {
        // "a hundred", "a thousand", and "a lakh" only when money follows ("a million reasons" stays words).
        cores[i] = "one"
      }

      guard var got = readNumber(cores, j, n) else {
        // A token the transcriber already wrote with a sign or unit glued on ("10%", "3x", "10k") stays one token,
        // but its digits still get grouped.
        if let g = gluedNumber(core), let v = parseDigits(g.digits) {
          let indian = g.sign == "₹"
          let plain = !g.digits.contains(",")
          let txt = g.sign + format(v, indian: indian, yearOK: g.sign.isEmpty && g.unit.isEmpty && plain,
                                    money: !g.sign.isEmpty && g.unit.isEmpty) + g.unit
          out.append((w: lead + txt + trail, s: words[i].s, e: words[i].e))
        } else {
          out.append(words[i])
        }
        i += 1
        continue
      }

      // The phrase must not cross punctuation: shorten it until it does not, then read it again.
      var end = j + got.count
      var shortened = false
      while end - 1 > j && !closed(j, end - 1) {
        end -= 1
        shortened = true
      }
      if shortened {
        guard let sub = readNumber(cores, j, end) else {
          out.append(words[i])
          i += 1
          continue
        }
        got = sub
        end = j + got.count
      }

      // What follows the number: a currency word or a percent word becomes part of the token.
      var suffix = ""
      let nxt = end < n && closed(end - 1, end) ? cores[end].lowercased() : ""
      let nxt2 = !nxt.isEmpty && end + 1 < n && closed(end, end + 1) ? cores[end + 1].lowercased() : ""
      if let c = currencyWord[nxt], sign.isEmpty {
        sign = c
        end += 1
      } else if percentWord.contains(nxt) || (nxt == "per" && nxt2 == "cent") || (nxt == "por" && nxt2 == "ciento") {
        suffix = "%"
        end += percentWord.contains(nxt) ? 1 : 2
      }

      // Small spelled numbers stay words ("three times", "one of them"): rewrite only when there is a unit, a
      // multiplier, more than one number word, or the number was already digits.
      let onlyDigit = got.count == 1 && !got.spelled
      if sign.isEmpty && suffix.isEmpty && got.big == nil && got.used < 2 && !onlyDigit {
        out.append(words[i])
        i += 1
        continue
      }

      let indian = sign == "₹" || got.big == "lakh" || got.big == "crore"
      let bareYear = onlyDigit && sign.isEmpty && suffix.isEmpty && !cores[j].contains(",")
      var txt = sign + format(got.value, indian: indian,
                              yearOK: (bareYear || got.isYear) && sign.isEmpty && suffix.isEmpty && got.big == nil,
                              money: !sign.isEmpty && suffix.isEmpty && got.big == nil)
      if let big = got.big { txt += " " + big }
      txt += suffix
      let endTime = words[start..<end].map { $0.e }.max() ?? words[start].e
      out.append((w: parts[start].lead + txt + parts[end - 1].trail, s: words[start].s, e: endTime))
      i = end
    }
    return out
  }

  // MARK: Word lists

  private static let ones: [String: Int] = {
    let names = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen"
    var d: [String: Int] = [:]
    for (k, w) in names.split(separator: " ").enumerated() { d[String(w)] = k }
    return d
  }()
  private static let tens: [String: Int] = [
    "twenty": 20, "thirty": 30, "forty": 40, "fourty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90,
  ]
  // Multipliers written out in digits ("5 thousand" -> "5,000").
  private static let smallMult: [String: Int] = ["hundred": 100, "thousand": 1000, "hazaar": 1000, "hazar": 1000, "sau": 100]
  // Multipliers kept as a word, because "$5 million" and "₹5 lakh" read better than a row of zeros.
  private static let bigMult: [String: String] = [
    "million": "million", "billion": "billion", "trillion": "trillion", "lakh": "lakh", "lakhs": "lakh", "lac": "lakh",
    "lacs": "lakh", "crore": "crore", "crores": "crore", "karod": "crore", "cr": "crore",
  ]
  private static let currencyWord: [String: String] = [
    "dollar": "$", "dollars": "$", "bucks": "$", "usd": "$", "rupee": "₹", "rupees": "₹", "rupaye": "₹", "rupay": "₹",
    "rupiya": "₹", "rupaiye": "₹", "inr": "₹", "rs": "₹", "euro": "€", "euros": "€", "pound": "£", "pounds": "£",
  ]
  private static let currencyPrefix: [String: String] = ["rs": "₹", "rs.": "₹", "inr": "₹", "usd": "$", "rupees": "₹"]
  private static let percentWord: Set<String> = ["percent", "percentage", "pct", "porciento"]
  private static let signs: Set<Character> = ["$", "₹", "€", "£"]
  private static let glueUnits: Set<Character> = ["%", "x", "k", "K", "M", "B"]

  // MARK: Numbers

  // A number the way Python holds it: a whole number stays whole until a decimal point or a decimal input makes it
  // fractional, and that difference decides formatting and which words may follow.
  private enum Num {
    case int(Int)
    case float(Double)

    var asDouble: Double {
      switch self {
      case .int(let v): return Double(v)
      case .float(let v): return v
      }
    }
    var asInt: Int? {
      if case .int(let v) = self { return v }
      return nil
    }
    var isZero: Bool { asDouble == 0 }
    // Python's int(): a fractional value is cut toward zero. Nil when it would not fit.
    var truncated: Int? {
      switch self {
      case .int(let v): return v
      case .float(let v): return v.isFinite && abs(v) < 9e18 ? Int(v) : nil
      }
    }
    // Sums and products give nil instead of overflowing, so absurd input stops the read rather than crashing.
    func plus(_ o: Num) -> Num? {
      if case .int(let a) = self, case .int(let b) = o {
        let r = a.addingReportingOverflow(b)
        return r.overflow ? nil : .int(r.partialValue)
      }
      return .float(asDouble + o.asDouble)
    }
    func times(_ m: Int) -> Num? {
      switch self {
      case .int(let a):
        let r = a.multipliedReportingOverflow(by: m)
        return r.overflow ? nil : .int(r.partialValue)
      case .float(let a): return .float(a * Double(m))
      }
    }
  }

  private struct Reading {
    var value: Num
    var big: String?
    var count: Int
    var spelled: Bool
    var used: Int
    var isYear: Bool
  }

  // Reads a number that starts at cores[i], looking no further than cores[n - 1]. value is the number before a kept
  // multiplier ("five million" is 5 and "million", "five thousand" is 5000). count is how many words it covers,
  // spelled is true when a number word (not digits) was used, used counts number words and digits.
  private static func readNumber(_ cores: [String], _ i: Int, _ n: Int) -> Reading? {
    var j = i
    var total: Num = .int(0)
    var cur: Num? = nil
    var used = 0
    var spelled = false
    var anyNum = false
    var big: String? = nil
    var yearPair: Int? = nil
    func lower(_ k: Int) -> String { cores[k].lowercased() }

    scan: while j < n {
      let c = lower(j)
      if cur == nil, !anyNum, let d = parseDigits(cores[j]) {
        cur = d
        anyNum = true
        used += 1
      } else if let v = ones[c], !(c == "zero" && anyNum) {
        if cur == nil {
          cur = .int(v)
        } else if let x = cur?.asInt, x >= 20, x % 10 == 0, x < 100, v > 0, v < 10 {
          cur = .int(x + v)  // twenty + five
        } else if let x = cur?.asInt, x % 100 == 0, x >= 100 {
          guard let y = Num.int(x).plus(.int(v)) else { break scan }
          cur = y  // five hundred + six
        } else if let x = cur?.asInt, (10...99).contains(x), v >= 10, yearPair == nil, total.isZero {
          yearPair = x  // "nineteen" "ninety" is a year
          cur = .int(v)
        } else {
          break scan
        }
        anyNum = true
        spelled = true
        used += 1
      } else if let v = tens[c] {
        if cur == nil {
          cur = .int(v)
        } else if let x = cur?.asInt, x % 100 == 0, x >= 100 {
          guard let y = Num.int(x).plus(.int(v)) else { break scan }
          cur = y
        } else if let x = cur?.asInt, (10...99).contains(x), yearPair == nil, total.isZero {
          yearPair = x  // "nineteen ninety one", "twenty twenty four"
          cur = .int(v)
        } else {
          break scan
        }
        anyNum = true
        spelled = true
        used += 1
      } else if let m = smallMult[c], let x = cur {
        if m == 100 {
          if yearPair != nil || x.asInt == nil { break scan }
          guard let y = x.times(100) else { break scan }
          cur = y
        } else {
          guard let p = x.times(m), let t = total.plus(p) else { break scan }
          total = t
          cur = nil
        }
        anyNum = true
        spelled = true
        used += 1
      } else if let b = bigMult[c], cur != nil, big == nil {
        big = b
        spelled = true
        used += 1
        j += 1
        break scan
      } else if c == "and", anyNum, j + 1 < n, ones[lower(j + 1)] != nil || tens[lower(j + 1)] != nil,
                (cur?.asInt.map { $0 % 100 == 0 } ?? false) || (cur == nil && !total.isZero) {
        // "five hundred and twenty", "two thousand and five hundred": the "and" is skipped.
      } else if c == "point", let x = cur, j + 1 < n, ones[lower(j + 1)] != nil || isDigitRun(cores[j + 1]) {
        // "three point five", "3 point 5": the digits after "point" are read one word at a time.
        var k = j + 1
        var frac = ""
        while k < n {
          if let o = ones[lower(k)], o < 10 {
            frac += String(o)
          } else if isDigitRun(cores[k]) {
            frac += cores[k]
          } else {
            break
          }
          k += 1
        }
        guard let whole = x.truncated else { break scan }
        guard let d = frac.isEmpty ? Double(whole) : Double("\(whole).\(frac)") else { break scan }
        cur = .float(d)
        spelled = true
        used += k - j
        j = k
        continue
      } else {
        break scan
      }
      j += 1
    }

    if !anyNum { return nil }
    let value: Num
    if let yp = yearPair {
      guard let x = cur, total.isZero, let v = Num.int(yp * 100).plus(x) else { return nil }
      if !(1100...2099).contains(v.asDouble) { return nil }  // "ten twenty" is not a year
      value = v
    } else {
      guard let v = total.plus(cur ?? .int(0)) else { return nil }
      value = v
    }
    return Reading(value: value, big: big, count: j - i, spelled: spelled, used: used, isYear: yearPair != nil)
  }

  // "5,000", "5000" and "3.5" as a number, or nil. Matches ^\d[\d,]*(\.\d+)?$ with ASCII digits. Longer than 15
  // digits is left as text so the arithmetic never overflows.
  private static func parseDigits(_ core: String) -> Num? {
    guard matchesDigits(core) else { return nil }
    let s = core.replacingOccurrences(of: ",", with: "")
    if s.count > 16 { return nil }
    if s.contains(".") {
      guard let d = Double(s) else { return nil }
      return .float(d)
    }
    guard let v = Int(s) else { return nil }
    return .int(v)
  }

  private static func isASCIIDigit(_ c: Character) -> Bool { c >= "0" && c <= "9" }

  private static func isDigitRun(_ s: String) -> Bool { !s.isEmpty && s.allSatisfy(isASCIIDigit) }

  private static func matchesDigits(_ s: String) -> Bool {
    let chars = Array(s)
    guard let first = chars.first, isASCIIDigit(first) else { return false }
    var k = 1
    while k < chars.count, isASCIIDigit(chars[k]) || chars[k] == "," { k += 1 }
    if k == chars.count { return true }
    guard chars[k] == "." else { return false }
    let tail = chars[(k + 1)...]
    return !tail.isEmpty && tail.allSatisfy(isASCIIDigit)
  }

  // A token like "$5000", "10%", "3x" or "10k" split into its sign, digits and unit, or nil when it is not one.
  private static func gluedNumber(_ core: String) -> (sign: String, digits: String, unit: String)? {
    var body = Substring(core)
    var sign = ""
    if let f = body.first, signs.contains(f) {
      sign = String(f)
      body = body.dropFirst()
    }
    if matchesDigits(String(body)) { return (sign, String(body), "") }
    if let l = body.last, glueUnits.contains(l), matchesDigits(String(body.dropLast())) {
      return (sign, String(body.dropLast()), String(l))
    }
    return nil
  }

  // MARK: Formatting

  // 5000 as "5,000"; with indian, 500000 as "5,00,000".
  private static func groupDigits(_ n: Int, indian: Bool) -> String {
    let s = String(n.magnitude)
    let minus = n < 0 ? "-" : ""
    if !indian || s.count <= 3 {
      var out = ""
      for (k, ch) in s.enumerated() {
        if k > 0 && (s.count - k) % 3 == 0 { out.append(",") }
        out.append(ch)
      }
      return minus + out
    }
    var head = String(s.dropLast(3))
    let tail = String(s.suffix(3))
    var groups: [String] = []
    while head.count > 2 {
      groups.insert(String(head.suffix(2)), at: 0)
      head = String(head.dropLast(2))
    }
    if !head.isEmpty { groups.insert(head, at: 0) }
    return minus + (groups + [tail]).joined(separator: ",")
  }

  // A number as caption text. Whole numbers get separators, and 1900 to 2100 stays a bare year when yearOK. Money
  // with cents keeps two decimals ($3.50, not $3.5); other fractions drop trailing zeros.
  private static func format(_ value: Num, indian: Bool, yearOK: Bool, money: Bool) -> String {
    if case .float(let d) = value, d.isFinite, d.rounded(.towardZero) != d {
      var s = String(format: money ? "%.2f" : "%.4f", d)
      if !money { while s.hasSuffix("0") { s.removeLast() } }
      let pieces = s.split(separator: ".", maxSplits: 1, omittingEmptySubsequences: false)
      let whole = Int(pieces[0]) ?? 0
      let frac = pieces.count > 1 ? String(pieces[1]) : ""
      return groupDigits(whole, indian: indian) + "." + frac
    }
    guard let v = value.truncated else { return String(format: "%.0f", value.asDouble) }
    if yearOK && (1900...2100).contains(v) { return String(v) }
    return groupDigits(v, indian: indian)
  }

  // MARK: Text

  // A word split into leading punctuation, the core and trailing punctuation. The core keeps $ ₹ € £ at its start,
  // % at its end, and commas and points inside it.
  private static func split(_ text: String) -> (lead: String, core: String, trail: String) {
    let chars = Array(text)
    var a = 0
    while a < chars.count, !isWordChar(chars[a]), !signs.contains(chars[a]) { a += 1 }
    var b = chars.count
    while b > a, !isWordChar(chars[b - 1]), chars[b - 1] != "%" { b -= 1 }
    return (String(chars[0..<a]), String(chars[a..<b]), String(chars[b...]))
  }

  // Python's \w: letters, digits and the underscore, in any script.
  private static func isWordChar(_ c: Character) -> Bool { c.isLetter || c.isNumber || c == "_" }

  private static func containsAny(_ s: String, _ set: String) -> Bool { s.contains { set.contains($0) } }

  private static func stripTrailingDots(_ s: String) -> String {
    var t = s
    while t.hasSuffix(".") { t.removeLast() }
    return t
  }
}
