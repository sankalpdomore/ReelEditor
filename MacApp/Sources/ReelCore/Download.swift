// Music from a link (Sankalp, 24 Nov 2026): a YouTube or YouTube Music link, or any page yt-dlp can read, becomes an MP3
// in the projects folder's _music, the music bed's own library, with its title as the file name. yt-dlp downloads the
// sound only and ffmpeg makes the MP3; both are Homebrew tools (brew install yt-dlp), found in Homebrew's folders since an
// app opened from the Dock does not have them on its PATH. A link already downloaded is not downloaded again.
import Foundation

public enum Download {
  public static func ytdlp() -> String? {
    Jobs.firstFile([ProcessInfo.processInfo.environment["REEL_YTDLP"], "/opt/homebrew/bin/yt-dlp", "/usr/local/bin/yt-dlp", "~/.local/bin/yt-dlp"])
  }

  public static var folder: URL { Store.root.appendingPathComponent("_music", isDirectory: true) }

  // An http or https link with a host, from text that may have spaces or a line around it.
  public static func link(_ text: String) -> URL? {
    let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !t.contains(" "), let u = URL(string: t), ["http", "https"].contains(u.scheme?.lowercased() ?? ""), u.host != nil else { return nil }
    return u
  }

  public static func isYouTube(_ u: URL) -> Bool {
    let h = (u.host ?? "").lowercased()
    return h == "youtu.be" || h.hasSuffix("youtube.com") || h.hasSuffix("youtube-nocookie.com")
  }

  public struct Audio: Sendable { public var file: URL; public var title: String; public var duration: Double }

  // Downloads a link's sound as an MP3 into _music and returns the file, its title and its length.
  public static func audio(_ link: URL) async throws -> Audio {
    guard let exe = ytdlp() else { throw ToolError("missing_tool", "yt-dlp is not installed. Install it with: brew install yt-dlp") }
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    // One video, never the playlist a link may also name; the title cut to 80 bytes and the id kept, so two songs with one
    // title never share a file and the same link finds its earlier download.
    let args = ["--no-playlist", "--no-progress", "--no-warnings", "-x", "--audio-format", "mp3", "--audio-quality", "0",
                "--no-mtime", "-o", folder.path + "/%(title).80B [%(id)s].%(ext)s",
                "--print", "before_dl:%(title)s", "--print", "after_move:filepath", "--no-simulate", link.absoluteString]
    let (status, out, err) = try await run(exe, args)
    let lines = out.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    guard status == 0, let path = lines.last(where: { $0.hasPrefix("/") }), FileManager.default.fileExists(atPath: path) else {
      let why = err.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.last { $0.contains("ERROR") } ?? err.split(separator: "\n").last.map(String.init) ?? "yt-dlp stopped"
      throw ToolError("download_failed", "Could not get the sound of \(link.absoluteString): \(why.replacingOccurrences(of: "ERROR: ", with: ""))")
    }
    let file = URL(fileURLWithPath: path)
    let title = lines.first(where: { !$0.hasPrefix("/") }) ?? file.deletingPathExtension().lastPathComponent
    let duration = try await Media.probeAudio(file)
    return Audio(file: file, title: title, duration: duration)
  }

  // Runs a tool to its end with Homebrew on its PATH: its exit status, what it printed and its errors.
  static func run(_ exe: String, _ args: [String]) async throws -> (Int32, String, String) {
    try await withCheckedThrowingContinuation { cont in
      let p = Process()
      p.executableURL = URL(fileURLWithPath: exe)
      p.arguments = args
      p.environment = Jobs.toolEnvironment()
      let out = Pipe(), err = Pipe()
      p.standardOutput = out; p.standardError = err
      // Read while it runs, so a long log never fills the pipe and stops it.
      let o = Buffer(), e = Buffer()
      out.fileHandleForReading.readabilityHandler = { h in o.add(h.availableData) }
      err.fileHandleForReading.readabilityHandler = { h in e.add(h.availableData) }
      p.terminationHandler = { proc in
        out.fileHandleForReading.readabilityHandler = nil; err.fileHandleForReading.readabilityHandler = nil
        o.add(out.fileHandleForReading.readDataToEndOfFile()); e.add(err.fileHandleForReading.readDataToEndOfFile())
        cont.resume(returning: (proc.terminationStatus, o.text, String(e.text.suffix(2000))))
      }
      do { try p.run() } catch { cont.resume(throwing: ToolError("download_failed", "Could not start \(exe): \(error.localizedDescription)")) }
    }
  }

  final class Buffer: @unchecked Sendable {
    private var d = Data()
    private let lock = NSLock()
    func add(_ x: Data) { lock.lock(); d.append(x); lock.unlock() }
    var text: String { lock.lock(); defer { lock.unlock() }; return String(data: d, encoding: .utf8) ?? "" }
  }
}
