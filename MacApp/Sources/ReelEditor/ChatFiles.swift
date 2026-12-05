// Files given to the chat's Claude (Sankalp, 24 Nov 2026): images and PDFs dropped on the chat, picked with the paperclip
// or pasted (a screenshot on the clipboard), sent with the next message for Claude to see and read. Audio and video go
// by their path, which the editor's tools take (add_audio_overlay, add_clip, replace_audio). A copy of each is kept in
// the projects folder's _chat/files/<project>, so the chat can show it again after a restart. .md and .txt files stay
// rule books, as before.
import AppKit
import ImageIO
import ReelCore
import UniformTypeIdentifiers

enum ChatFiles {
  static let IMAGES = ["png", "jpg", "jpeg", "gif", "webp", "heic", "heif", "tif", "tiff", "bmp"]
  static let MEDIA = Media.AUDIO_EXTENSIONS + Store.VIDEO_EXTENSIONS + ["flac", "ogg", "opus"]
  static let MAX_PDF = 30 * 1024 * 1024 // the API's limit is 32 MB
  static let MAX_SIDE = 1568 // the longest side the API looks at; larger images are scaled down to it

  enum Kind { case image, pdf, media }
  static func kind(_ u: URL) -> Kind? {
    let e = u.pathExtension.lowercased()
    if IMAGES.contains(e) { return .image }
    if e == "pdf" { return .pdf }
    if MEDIA.contains(e) { return .media }
    return nil
  }

  static func folder(_ key: String) -> URL {
    Store.root.appendingPathComponent("_chat/files", isDirectory: true).appendingPathComponent(key.isEmpty ? "_none" : key, isDirectory: true)
  }

  // A copy of a file in the chat's folder, its name kept after the time it was given. Audio and video are not copied:
  // they can be large, and the tools read them where they are.
  static func keep(_ u: URL, key: String) throws -> URL {
    if kind(u) == .media { return u }
    let dir = folder(key)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let dest = dir.appendingPathComponent("\(stamp())-\(u.lastPathComponent)")
    try FileManager.default.copyItem(at: u, to: dest)
    return dest
  }

  // An image from the clipboard, kept as a PNG.
  static func keep(image: NSImage, key: String) throws -> URL {
    guard let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff), let png = rep.representation(using: .png, properties: [:]) else {
      throw ToolError("invalid_image", "The image on the clipboard could not be read")
    }
    let dir = folder(key)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let dest = dir.appendingPathComponent("\(stamp())-Pasted image.png")
    try png.write(to: dest)
    return dest
  }

  static func stamp() -> String {
    let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd-HHmmss"; f.locale = Locale(identifier: "en_US_POSIX")
    return f.string(from: Date()) + "-" + String(UUID().uuidString.prefix(4))
  }

  // The name shown on a file's chip, without the time it was kept under.
  static func name(_ path: String) -> String {
    let n = (path as NSString).lastPathComponent
    let parts = n.split(separator: "-", maxSplits: 5, omittingEmptySubsequences: false)
    return parts.count == 6 && parts[0].count == 4 && Int(parts[0]) != nil ? String(parts[5]) : n
  }

  // The content block Claude sees a file as: an image (scaled to MAX_SIDE when larger, PNG, JPEG, GIF and WebP sent as
  // they are, the rest as JPEG) or a PDF document. Nil for audio and video, which go by their path.
  static func block(_ u: URL) throws -> [String: Any]? {
    switch kind(u) {
    case .pdf:
      let d = try Data(contentsOf: u)
      guard d.count <= MAX_PDF else { throw ToolError("too_large", "\(u.lastPathComponent) is over 30 MB, too large to send") }
      return ["type": "document", "source": ["type": "base64", "media_type": "application/pdf", "data": d.base64EncodedString()], "title": name(u.path)]
    case .image:
      let (data, type) = try image(u)
      return ["type": "image", "source": ["type": "base64", "media_type": type, "data": data.base64EncodedString()]]
    default: return nil
    }
  }

  static func image(_ u: URL) throws -> (Data, String) {
    let raw = try Data(contentsOf: u)
    guard let src = CGImageSourceCreateWithData(raw as CFData, nil),
          let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] else { throw ToolError("invalid_image", "\(u.lastPathComponent) is not an image that can be read") }
    let w = (props[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue ?? 0, h = (props[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue ?? 0
    let types = ["png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp"]
    if max(w, h) <= MAX_SIDE, raw.count < 3_500_000, let t = types[u.pathExtension.lowercased()] { return (raw, t) }
    let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: MAX_SIDE]
    guard let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { throw ToolError("invalid_image", "\(u.lastPathComponent) could not be scaled") }
    let out = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { throw ToolError("invalid_image", "Could not write the image") }
    CGImageDestinationAddImage(dest, cg, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
    guard CGImageDestinationFinalize(dest) else { throw ToolError("invalid_image", "Could not write the image") }
    return (out as Data, "image/jpeg")
  }
}
