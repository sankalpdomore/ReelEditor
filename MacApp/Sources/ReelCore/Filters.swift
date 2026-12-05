// Filters (Sankalp, 24 Nov 2026): one-tap looks laid over the whole reel's picture, as Instagram's filters are, with a
// strength from 0 to 100 that fades the filter in over the picture as it was. They sit on top of the video look
// (set_video_look) and under the captions and animations. Instagram never published its filters' values, so these are
// recipes of our own in the spirit of the well known kinds: bright and punchy, warm, airy, faded, vintage, cinematic,
// black and white. Film, Noir and the other grainy ones are dynamic: their grain is new on every frame, so it moves with
// the video as real film grain does. Drawn with Core Image by ReelCompositor, so the preview and the export match.
import CoreImage
import Foundation

public struct ReelFilter: Codable, Equatable, Sendable {
  public var id: String
  public var strength: Double = 100 // 0 to 100
  public init(id: String, strength: Double = 100) { self.id = id; self.strength = strength }
}

public enum Filters {
  // What a filter does, each step left out when it is at its neutral value. Factors are 1 for no change.
  public struct Recipe: Sendable {
    var exposure = 0.0 // EV
    var contrast = 1.0, saturation = 1.0
    var vibrance = 0.0 // -1 to 1
    var temperature = 0.0 // -100 cool to 100 warm, as set_video_look's
    var tint = 0.0 // -100 green to 100 magenta
    var shadows = 0.0 // lift the shadows, 0 to 1
    var highlights = 1.0 // pull the highlights down, 1 is none
    var fade = 0.0 // lift the blacks, 0 to 0.3
    var mono: String? = nil // CIPhotoEffectNoir, CIPhotoEffectTonal, CIPhotoEffectMono
    var sepia = 0.0
    var hue = 0.0 // degrees
    var color: (r: Double, g: Double, b: Double, amount: Double, blend: String)? = nil // a wash of colour, blended
    var split: (shadow: (Double, Double, Double), light: (Double, Double, Double), amount: Double)? = nil // split toning
    var glow = 0.0 // bloom, 0 to 1
    var sharpen = 0.0 // 0 to 1
    var vignette = 0.0 // 0 to 100
    var grain = 0.0 // 0 to 0.15, new on every frame
  }

  public struct Kind: Sendable {
    public let id: String, name: String, blurb: String
    let recipe: Recipe
  }

  static func k(_ id: String, _ name: String, _ blurb: String, _ r: Recipe) -> Kind { Kind(id: id, name: name, blurb: blurb, recipe: r) }

  public static let all: [Kind] = [
    k("vivid", "Vivid", "Brighter, punchier colour with deeper shadows, a touch cool", Recipe(exposure: 0.05, contrast: 1.18, saturation: 1.3, temperature: -8, shadows: 0.1)),
    k("sunkissed", "Sunkissed", "Warm reds and yellows, flattering on skin", Recipe(contrast: 1.1, saturation: 1.12, vibrance: 0.2, temperature: 25)),
    k("airy", "Airy", "Light and bright, blues and greens lifted", Recipe(exposure: 0.2, saturation: 0.92, vibrance: 0.3, temperature: -10, fade: 0.04)),
    k("faded", "Faded", "Soft, hazy and washed out with a lavender cast", Recipe(contrast: 0.9, saturation: 0.75, highlights: 0.8, fade: 0.12, color: (0.9, 0.85, 1.0, 0.15, "CISoftLightBlendMode"))),
    k("vintage", "Vintage", "Warm, faded and a little antique", Recipe(contrast: 0.95, temperature: 30, fade: 0.08, sepia: 0.15, color: (1.0, 0.9, 0.75, 0.12, "CIMultiplyBlendMode"))),
    k("golden", "Golden hour", "Sunset warmth with a soft glow", Recipe(exposure: 0.08, saturation: 1.1, temperature: 45, glow: 0.25, vignette: 25)),
    k("cool", "Cool blue", "Crisp, cool and clean", Recipe(contrast: 1.05, saturation: 0.95, temperature: -35, color: (0.75, 0.85, 1.0, 0.2, "CISoftLightBlendMode"))),
    k("cinematic", "Cinematic", "Teal shadows and orange skin, like a film still", Recipe(contrast: 1.1, saturation: 1.1, split: ((0.0, 0.45, 0.5), (1.0, 0.6, 0.25), 0.5))),
    k("film", "Film", "Moving film grain, lifted blacks, a little warm", Recipe(contrast: 1.05, saturation: 0.9, temperature: 10, fade: 0.07, vignette: 20, grain: 0.07)),
    k("noir", "Noir", "Hard black and white with grain", Recipe(contrast: 1.2, mono: "CIPhotoEffectNoir", vignette: 35, grain: 0.05)),
    k("mono", "Mono", "Soft, even black and white", Recipe(fade: 0.04, mono: "CIPhotoEffectTonal")),
    k("sepia", "Sepia", "Old photograph brown", Recipe(fade: 0.05, sepia: 0.85, vignette: 20)),
    k("rose", "Rose", "Pink, soft and a little lighter", Recipe(exposure: 0.1, contrast: 0.92, saturation: 0.85, hue: -8, color: (1.0, 0.8, 0.85, 0.3, "CISoftLightBlendMode"))),
    k("matte", "Matte", "Flat, low contrast and lifted blacks", Recipe(contrast: 0.88, saturation: 0.9, highlights: 0.85, fade: 0.1)),
    k("punch", "Punch", "Every colour turned up and sharp", Recipe(contrast: 1.2, saturation: 1.15, vibrance: 0.6, sharpen: 0.4)),
    k("moody", "Moody", "Darker, cooler and muted, deep blue shadows", Recipe(exposure: -0.25, contrast: 1.12, saturation: 0.7, temperature: -15, split: ((0.1, 0.2, 0.35), (0.6, 0.6, 0.6), 0.3), vignette: 40)),
    k("pastel", "Pastel", "Bright, soft and gentle colour", Recipe(exposure: 0.25, contrast: 0.85, saturation: 0.85, fade: 0.08, color: (1.0, 0.92, 0.95, 0.12, "CIScreenBlendMode"))),
    k("seventies", "Seventies", "Warm, faded orange of 70s prints", Recipe(saturation: 1.05, temperature: 35, fade: 0.08, hue: -8, color: (1.0, 0.75, 0.6, 0.3, "CISoftLightBlendMode"), grain: 0.03)),
    k("crisp", "Crisp", "Sharper detail, open shadows, clean contrast", Recipe(contrast: 1.12, vibrance: 0.2, shadows: 0.15, sharpen: 0.6)),
    k("dreamy", "Dreamy", "A soft bright glow over everything", Recipe(exposure: 0.12, contrast: 0.9, saturation: 0.95, color: (1.0, 0.95, 1.0, 0.1, "CIScreenBlendMode"), glow: 0.5)),
  ]

  public static func kind(_ id: String) -> Kind? { all.first { $0.id == id.lowercased() || $0.name.lowercased() == id.lowercased() } }

  // A filter on a picture at output time t (for the grain), faded in by its strength and cropped back to rect.
  public static func apply(_ img: CIImage, _ f: ReelFilter, rect: CGRect, unit: CGFloat, t: Double) -> CIImage {
    guard let k = kind(f.id), f.strength > 0 else { return img }
    let done = apply(img, k.recipe, rect: rect, unit: unit, t: t).cropped(to: rect)
    if f.strength >= 99.95 { return done }
    return img.applyingFilter("CIDissolveTransition", parameters: [kCIInputTargetImageKey: done, kCIInputTimeKey: f.strength / 100]).cropped(to: rect)
  }

  static func apply(_ img: CIImage, _ r: Recipe, rect: CGRect, unit: CGFloat, t: Double) -> CIImage {
    var out = img
    if let m = r.mono { out = out.applyingFilter(m) }
    if abs(r.exposure) > 0.001 { out = out.applyingFilter("CIExposureAdjust", parameters: [kCIInputEVKey: r.exposure]) }
    if r.shadows > 0.001 || r.highlights < 0.999 {
      out = out.applyingFilter("CIHighlightShadowAdjust", parameters: ["inputShadowAmount": r.shadows, "inputHighlightAmount": r.highlights])
    }
    if abs(r.contrast - 1) > 0.001 || abs(r.saturation - 1) > 0.001 {
      out = out.applyingFilter("CIColorControls", parameters: [kCIInputContrastKey: r.contrast, kCIInputSaturationKey: r.saturation, kCIInputBrightnessKey: 0])
    }
    if abs(r.vibrance) > 0.001 { out = out.applyingFilter("CIVibrance", parameters: ["inputAmount": r.vibrance]) }
    if abs(r.temperature) > 0.01 || abs(r.tint) > 0.01 {
      out = out.applyingFilter("CITemperatureAndTint", parameters: ["inputNeutral": CIVector(x: 6500, y: 0), "inputTargetNeutral": CIVector(x: 6500 - r.temperature * 30, y: r.tint)])
    }
    if abs(r.hue) > 0.01 { out = out.applyingFilter("CIHueAdjust", parameters: [kCIInputAngleKey: r.hue * .pi / 180]) }
    if r.sepia > 0.001 { out = out.applyingFilter("CISepiaTone", parameters: [kCIInputIntensityKey: r.sepia]) }
    if let c = r.color {
      let wash = CIImage(color: CIColor(red: c.r, green: c.g, blue: c.b)).cropped(to: rect)
      let blended = wash.applyingFilter(c.blend, parameters: [kCIInputBackgroundImageKey: out])
      out = out.applyingFilter("CIDissolveTransition", parameters: [kCIInputTargetImageKey: blended, kCIInputTimeKey: c.amount])
    }
    if let s = r.split {
      // Each tone washed over the picture, the light one where it is bright and the shadow one where it is dark.
      let shadow = CIImage(color: CIColor(red: s.shadow.0, green: s.shadow.1, blue: s.shadow.2)).cropped(to: rect).applyingFilter("CISoftLightBlendMode", parameters: [kCIInputBackgroundImageKey: out])
      let light = CIImage(color: CIColor(red: s.light.0, green: s.light.1, blue: s.light.2)).cropped(to: rect).applyingFilter("CISoftLightBlendMode", parameters: [kCIInputBackgroundImageKey: out])
      let mask = out.applyingFilter("CIColorControls", parameters: [kCIInputSaturationKey: 0])
      let toned = light.applyingFilter("CIBlendWithMask", parameters: [kCIInputBackgroundImageKey: shadow, kCIInputMaskImageKey: mask])
      out = out.applyingFilter("CIDissolveTransition", parameters: [kCIInputTargetImageKey: toned, kCIInputTimeKey: s.amount])
    }
    if r.fade > 0.001 {
      let k = CGFloat(1 - r.fade), b = CGFloat(r.fade)
      out = out.applyingFilter("CIColorMatrix", parameters: ["inputRVector": CIVector(x: k, y: 0, z: 0, w: 0), "inputGVector": CIVector(x: 0, y: k, z: 0, w: 0),
                                                            "inputBVector": CIVector(x: 0, y: 0, z: k, w: 0), "inputBiasVector": CIVector(x: b, y: b, z: b, w: 0)])
    }
    if r.glow > 0.001 {
      out = out.clampedToExtent().applyingFilter("CIBloom", parameters: [kCIInputRadiusKey: 12 * unit, kCIInputIntensityKey: r.glow]).cropped(to: rect)
    }
    if r.sharpen > 0.001 {
      out = out.clampedToExtent().applyingFilter("CIUnsharpMask", parameters: [kCIInputRadiusKey: 2 * unit, kCIInputIntensityKey: r.sharpen]).cropped(to: rect)
    }
    if r.vignette > 0.01 {
      let rad = hypot(rect.width, rect.height) / 2
      out = out.applyingFilter("CIVignetteEffect", parameters: [kCIInputCenterKey: CIVector(x: rect.midX, y: rect.midY), kCIInputRadiusKey: rad * (1.05 - r.vignette / 100 * 0.35),
                                                                kCIInputIntensityKey: r.vignette / 100, "inputFalloff": 0.6])
    }
    if r.grain > 0.001 {
      // Grey noise around mid grey, soft light blended so it shows in the mid tones; moved to a new place each frame.
      let frame = (t * 30).rounded()
      let shift = CGAffineTransform(translationX: -CGFloat((frame * 137).truncatingRemainder(dividingBy: 1024)), y: -CGFloat((frame * 251).truncatingRemainder(dividingBy: 1024)))
      let a = CGFloat(r.grain * 4)
      let noise = CIFilter(name: "CIRandomGenerator")!.outputImage!.transformed(by: shift)
        .applyingFilter("CIColorMatrix", parameters: ["inputRVector": CIVector(x: a, y: 0, z: 0, w: 0), "inputGVector": CIVector(x: a, y: 0, z: 0, w: 0),
                                                      "inputBVector": CIVector(x: a, y: 0, z: 0, w: 0), "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 0),
                                                      "inputBiasVector": CIVector(x: 0.5 - a / 2, y: 0.5 - a / 2, z: 0.5 - a / 2, w: 1)])
        .transformed(by: CGAffineTransform(scaleX: max(1, unit * 1.5), y: max(1, unit * 1.5)))
        .cropped(to: rect)
      out = noise.applyingFilter("CISoftLightBlendMode", parameters: [kCIInputBackgroundImageKey: out])
    }
    return out
  }

  // The filter by its id, at a strength from 0 to 100; nil for none.
  public static func normalize(_ f: ReelFilter?) -> ReelFilter? {
    guard let f, let k = kind(f.id) else { return nil }
    let s = max(0, min(100, f.strength.rounded()))
    return s == 0 ? nil : ReelFilter(id: k.id, strength: s)
  }
}
