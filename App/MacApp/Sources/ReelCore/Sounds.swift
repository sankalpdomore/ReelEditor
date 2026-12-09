// Where the sounds are (Sankalp, 9 Dec 2026: "keep the sound of the video me zipping up and then mute the rest of the
// video", on a reel with no words). The agent could not hear the clips, so a zip, a clap, a door or a music drop was out
// of its reach without a transcript. find_sounds reads each clip's own sound from the cached loudness (Voice.track, every
// 10 ms) and the speech detector's chance of speech on the same grid, and gives back the sound events in edit seconds,
// each marked speech or sound, with a coarse loudness line over the part asked for. Nothing in the reel changes.
import Foundation

enum Sounds {
  static let FRAME = 0.01 // Voice.track's grid: one loudness value every 10 ms

  struct Found { var clip: PlanClip; var file: String; var a: Int; var b: Int; var floor: Float; var peak: Float; var speech: Double?; var words: [String] }

  // A file's quiet level: the loudness that 15 in 100 of its 10 ms frames stay under.
  static func floorOf(_ db: [Float]) -> Float {
    let s = db.filter { $0.isFinite }.sorted()
    guard !s.isEmpty else { return -90 }
    return max(-90, s[Int(Double(s.count - 1) * 0.15)])
  }

  // The runs of frames in a..<b clearly louder than the floor: above floor + 12 dB (and above -60 dB), joined over gaps
  // of 0.15 s or less, widened while the sound is still 6 dB over the floor, kept from 0.03 s long.
  static func runs(_ db: [Float], _ a: Int, _ b: Int, floor: Float) -> [(Int, Int)] {
    let thr = max(floor + 12, -60), tail = floor + 6
    var out: [(Int, Int)] = []
    var k = a
    while k < b {
      guard db[k] >= thr else { k += 1; continue }
      var e = k
      while e < b && db[e] >= thr { e += 1 }
      if let last = out.last, k - last.1 <= 15 { out[out.count - 1].1 = e } else { out.append((k, e)) }
      k = e
    }
    return out.compactMap { r in
      var s = r.0, e = r.1
      var n = 0
      while s > a && n < 20 && db[s - 1] >= tail { s -= 1; n += 1 }
      n = 0
      while e < b && n < 20 && db[e] >= tail { e += 1; n += 1 }
      return e - s >= 3 ? (s, e) : nil
    }
  }

  static func r2(_ v: Double) -> Double { (v * 100).rounded() / 100 }
  static func r1(_ v: Float) -> Double { (Double(v) * 10).rounded() / 10 }

  static func run(_ i: JSON) throws -> JSON {
    let n = try name(i)
    let l = try Store.load(n)
    let plan = l.plan
    let from = max(0, i["from"]?.double ?? 0), to = min(plan.editDuration, i["to"]?.double ?? plan.editDuration)
    guard to > from else { throw ToolError("invalid_input", "to must be after from (edit seconds, the reel is \(r2(plan.editDuration)) s)") }
    let only = i["clip"]?.string
    if let only, !plan.clips.contains(where: { $0.id == only }) { throw ToolError("not_found", "No clip \(only); get_project lists the clips") }
    func fileOf(_ c: PlanClip) -> String { c.source == MAIN ? l.project.main.file : (l.project.edits.sources.first { $0.id == c.source }?.file ?? "") }
    func wordsOf(_ c: PlanClip) -> [Word] { c.source == MAIN ? l.words : (l.extra.sources[c.source] ?? []) }

    var found: [Found] = [], skipped: [JSON] = []
    var tracks: [String: Voice.Track] = [:]
    var detector = true
    for c in plan.clips where c.editEnd > from && c.editStart < to && (only == nil || c.id == only) {
      let file = fileOf(c)
      guard !file.isEmpty, FileManager.default.fileExists(atPath: file) else { skipped.append(["clip": .string(c.id), "why": "its video file is missing"]); continue }
      if tracks[file] == nil { tracks[file] = Voice.track(file, compute: true) }
      guard let t = tracks[file] else { skipped.append(["clip": .string(c.id), "why": "its video has no sound"]); continue }
      if t.speech == nil { detector = false }
      // the part of the clip inside from..to, as frames of its file
      let s0 = c.inn + max(0, from - c.editStart), s1 = c.inn + min(c.length, to - c.editStart)
      let a = max(0, Int(s0 / FRAME)), b = min(t.db.count, Int((s1 / FRAME).rounded(.up)))
      guard b > a else { continue }
      let floor = floorOf(t.db)
      let ws = wordsOf(c)
      for r in runs(t.db, a, b, floor: floor) {
        let peak = t.db[r.0..<r.1].max() ?? floor
        let speech = t.speech.map { sp -> Double in
          let part = sp[min(r.0, sp.count)..<min(r.1, sp.count)]
          return part.isEmpty ? 0 : Double(part.filter { $0 >= 0.5 }.count) / Double(part.count)
        }
        let ss = Double(r.0) * FRAME, se = Double(r.1) * FRAME
        let heard = ws.filter { $0.e > ss && $0.s < se }.map(\.w)
        found.append(Found(clip: c, file: file, a: r.0, b: r.1, floor: floor, peak: peak, speech: speech, words: heard))
      }
    }

    // the loudest 80, in time order
    let limit = min(200, max(1, i["limit"]?.int ?? 80))
    let kept = found.sorted { $0.peak > $1.peak }.prefix(limit).sorted { ($0.clip.editStart + Double($0.a) * FRAME - $0.clip.inn) < ($1.clip.editStart + Double($1.a) * FRAME - $1.clip.inn) }
    let cuts = plan.cuts
    let events: [JSON] = kept.map { f in
      let c = f.clip
      let ss = Double(f.a) * FRAME, se = Double(f.b) * FRAME
      let es = c.editStart + ss - c.inn, ee = c.editStart + se - c.inn
      let mid = (es + ee) / 2
      let isSpeech = (f.speech ?? 0) >= 0.5 || (!f.words.isEmpty && (f.speech == nil || (f.speech ?? 0) >= 0.2))
      let kind = isSpeech ? "speech" : (f.speech == nil && f.words.isEmpty ? "sound or speech" : "sound")
      var o: [String: JSON] = [
        "start": .number(r2(es)), "end": .number(r2(ee)), "length": .number(r2(ee - es)),
        "kind": .string(kind), "peakDb": .number(r1(f.peak)), "aboveQuiet": .number(r1(f.peak - f.floor)),
        "clip": .string(c.id), "sourceStart": .number(r2(ss)), "sourceEnd": .number(r2(se)),
      ]
      if let sp = f.speech { o["speechShare"] = .number(r2(sp)) }
      if !f.words.isEmpty { o["words"] = .string(f.words.prefix(12).joined(separator: " ")) }
      if c.clip.muted(at: (ss + se) / 2) { o["muted"] = true }
      if cuts.contains(where: { mid >= $0.s && mid < $0.e }) { o["cut"] = true }
      return .object(o)
    }

    var out: [String: JSON] = [
      "project": .string(n), "from": .number(r2(from)), "to": .number(r2(to)),
      "events": .array(events), "found": .number(Double(found.count)),
    ]
    if found.count > kept.count { out["shown"] = .number(Double(kept.count)); out["more"] = .string("Only the \(kept.count) loudest are listed; ask for a shorter from and to, or a higher limit, to see the rest.") }
    if !skipped.isEmpty { out["skipped"] = .array(skipped) }
    if !detector { out["speechDetector"] = .string("off on this Mac: an event with no words is marked sound or speech, judged by loudness alone") }

    // the loudness line: the loudest 10 ms in each step, in dB, over from..to of the clips' own sound (before mutes)
    if i["envelope"]?.bool ?? true {
      var step = min(2, max(0.02, i["step"]?.double ?? 0.1))
      if (to - from) / step > 1500 { step = r2((to - from) / 1500 + 0.005) }
      var line: [JSON] = []
      var t = from
      while t < to - 1e-9 {
        let e = min(to, t + step)
        var best: Float = -120
        for c in plan.clips where c.editEnd > t && c.editStart < e && (only == nil || c.id == only) {
          guard let tr = tracks[fileOf(c)] else { continue }
          let a = max(0, Int((c.inn + max(0, t - c.editStart)) / FRAME)), b = min(tr.db.count, Int(((c.inn + min(c.length, e - c.editStart)) / FRAME).rounded(.up)))
          if b > a, let m = tr.db[a..<b].max() { best = max(best, m) }
        }
        line.append(.number(Double(max(-120, best).rounded())))
        t += step
      }
      out["envelope"] = ["start": .number(r2(from)), "step": .number(step), "db": .array(line)]
    }
    out["note"] = .string(events.isEmpty
      ? "No sound stands out above the quiet in this part."
      : "Times are edit seconds. Pick the event that matches what he named by its kind, length and loudness (a zip or a clap is a short sound, not speech; speech has words or a high speechShare), and say which one you took. To keep one sound and silence the rest, mute_range from the start to its start and from its end to the end; cut_range takes a part out instead.")
    return .object(out)
  }
}

let soundTools: [ReelTool] = [
  ReelTool(name: "find_sounds", description: "Finds where the sounds are in the clips' own sound, for when he names a sound that is not a word (the zip, a clap, a door, a laugh, a beep, a bang, the music drop, the silence) or the reel has no transcript. Returns events in edit seconds: start, end, length, kind (speech or sound; sound or speech when that cannot be told), peakDb, aboveQuiet (dB over the file's quiet level), speechShare (0 to 1), words heard there when there is a transcript, the clip with sourceStart and sourceEnd, and muted or cut when it already is. Also envelope, the loudness every step seconds (default 0.1) from from to to. Give clip, from and to to look at one part. Voice overs and music are not included. Then act on the times with mute_range, cut_range, trim_clip or split_clip. Nothing in the reel changes.", inputSchema: obj([
    "project": projectArg,
    "from": sec("Edit time to start at. Default 0."),
    "to": sec("Edit time to end at. Default the end of the reel."),
    "clip": ["type": "string", "pattern": "^c[0-9]{1,4}$", "description": "Only this clip (c1 and so on, from get_project)."],
    "step": ["type": "number", "minimum": 0.02, "maximum": 2, "default": 0.1, "description": "Seconds per point of the loudness envelope."],
    "envelope": ["type": "boolean", "default": true, "description": "false leaves the loudness envelope out."],
    "limit": ["type": "integer", "minimum": 1, "maximum": 200, "default": 80, "description": "The most events to list, the loudest first chosen."],
  ], ["project"])) { i in
    try Sounds.run(i)
  },
]
