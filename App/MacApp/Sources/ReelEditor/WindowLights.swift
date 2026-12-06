// The window's close, minimise and full screen buttons, drawn by the app at 16 by 16 points instead of macOS's own,
// which cannot be resized and read as squeezed on macOS 27 (Sankalp, 5 Dec 2026). A copy of Canvas Studio's
// (DesignApp/MacApp/src/framer/WindowLights.tsx): three circles 8 apart, the first 16 in from the window's left edge and
// centred on the top bar; the marks show inside all three while the pointer is over the group, the green one shows a
// plus while Option is held; in the background all three turn grey until the pointer is over them; in full screen the
// yellow one is greyed out and the green one shows the exit arrows. Red closes through the window's normal close path,
// yellow minimises, green toggles full screen and Option-click zooms instead. They never move the window, never take
// the keyboard and are not reached with Tab.
// macOS's own buttons are hidden from the moment the window has its views, so they never flash on, and again around
// every full screen change, where macOS can bring them back (WindowButtons.hide).
import SwiftUI
import AppKit

enum WindowButtons {
  // Where the drawn buttons sit: 16 in from the left, and the next thing in the bar 20 after the green one.
  static let left: CGFloat = 16, size: CGFloat = 16, gap: CGFloat = 8
  static var width: CGFloat { size * 3 + gap * 2 }
  static var reserve: CGFloat { left + width + 20 } // from the window's edge to whatever comes next in the top bar

  static func hide(_ w: NSWindow) {
    for t in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] { w.standardWindowButton(t)?.isHidden = true }
  }
}

struct WindowLights: View {
  @Environment(\.colorScheme) private var scheme
  @State private var window: NSWindow?
  @State private var focused = true
  @State private var full = false
  @State private var hover = false
  @State private var alt = false
  @State private var monitor: Any?

  // REEL_EDITOR_LIGHTS=rest, hover, alt (Option held over them), background or full (full screen, the pointer over them)
  // draws that state, for checking it in a window snapshot, where there is no pointer and the window is in the background.
  private static let forced = ProcessInfo.processInfo.environment["REEL_EDITOR_LIGHTS"]
  private var isFocused: Bool { Self.forced == "background" ? false : Self.forced != nil ? true : focused }
  private var isHover: Bool { ["hover", "alt", "full"].contains(Self.forced ?? "") || hover }
  private var isAlt: Bool { Self.forced == "alt" || alt }
  private var isFull: Bool { Self.forced == "full" || full }

  var body: some View {
    HStack(spacing: WindowButtons.gap) {
      light(.close, Color(nsColor: NSColor(hex: 0xFF5F57))) { Glyph.close }
      light(.minimise, Color(nsColor: NSColor(hex: 0xFEBC2E)), disabled: isFull) { Glyph.minimise }
      light(.zoom, Color(nsColor: NSColor(hex: 0x28C840))) { isAlt && !isFull ? Glyph.plus : isFull ? Glyph.exitFull : Glyph.enterFull }
    }
    .contentShape(Rectangle())
    .onHover { hover = $0 }
    .background(WindowReader { w in attach(w) })
    .onAppear {
      alt = NSEvent.modifierFlags.contains(.option)
      monitor = NSEvent.addLocalMonitorForEvents(matching: .flagsChanged) { e in alt = e.modifierFlags.contains(.option); return e }
    }
    .onDisappear { if let m = monitor { NSEvent.removeMonitor(m) }; monitor = nil }
    .accessibilityElement(children: .contain)
  }

  enum Kind { case close, minimise, zoom }

  @ViewBuilder
  private func light(_ kind: Kind, _ colour: Color, disabled: Bool = false, glyph: () -> Glyph) -> some View {
    let grey = disabled || (!isFocused && !isHover)
    let fill = grey ? (scheme == .dark ? Color(nsColor: NSColor(hex: 0x48484A)) : Color(nsColor: NSColor(hex: 0xD6D6D8))) : colour
    let rim = grey ? (scheme == .dark ? Color.white.opacity(0.08) : Color.black.opacity(0.1)) : Color.black.opacity(0.12)
    let g = glyph()
    LightButton(fill: fill, rim: rim, glyph: g, showGlyph: isHover && !disabled, disabled: disabled) { act(kind) }
      .frame(width: WindowButtons.size, height: WindowButtons.size)
      .accessibilityLabel(kind == .close ? "Close" : kind == .minimise ? "Minimise" : isFull ? "Exit full screen" : "Enter full screen")
  }

  private func act(_ kind: Kind) {
    guard let w = window else { return }
    switch kind {
    case .close: w.performClose(nil) // the normal close path: windowShouldClose and any question about saving still come up
    case .minimise: if !w.styleMask.contains(.fullScreen) { w.miniaturize(nil) }
    case .zoom:
      if NSEvent.modifierFlags.contains(.option) && !w.styleMask.contains(.fullScreen) { w.zoom(nil) } else { w.toggleFullScreen(nil) }
    }
  }

  // Follows the window's focus and full screen state, and keeps macOS's own buttons hidden through every change.
  private func attach(_ w: NSWindow) {
    guard window !== w else { return }
    window = w
    WindowButtons.hide(w)
    focused = w.isKeyWindow
    full = w.styleMask.contains(.fullScreen)
    let nc = NotificationCenter.default
    let names: [Notification.Name] = [NSWindow.didBecomeKeyNotification, NSWindow.didResignKeyNotification, NSWindow.willEnterFullScreenNotification,
                                      NSWindow.didEnterFullScreenNotification, NSWindow.willExitFullScreenNotification, NSWindow.didExitFullScreenNotification]
    for n in names {
      nc.addObserver(forName: n, object: w, queue: .main) { [weak w] _ in
        MainActor.assumeIsolated {
          guard let w else { return }
          WindowButtons.hide(w)
          focused = w.isKeyWindow
          full = w.styleMask.contains(.fullScreen)
          // macOS can show them again a moment after the full screen animation ends
          DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { MainActor.assumeIsolated { WindowButtons.hide(w) } }
        }
      }
    }
  }
}

// One circle. An AppKit view under the SwiftUI drawing takes the click, so a press never starts a window drag or
// moves the keyboard: it does not accept first responder and does not move the window.
private struct LightButton: View {
  let fill: Color, rim: Color, glyph: Glyph, showGlyph: Bool, disabled: Bool
  let action: () -> Void
  @State private var pressed = false

  var body: some View {
    ZStack {
      Circle().fill(fill)
      Circle().strokeBorder(rim, lineWidth: 0.5)
      glyph.view.opacity(showGlyph ? 1 : 0)
    }
    .brightness(pressed && !disabled ? -0.12 : 0)
    .overlay(ClickCatcher(enabled: !disabled, pressed: $pressed, action: action))
    // VoiceOver and System Events press it as a button
    .accessibilityElement(children: .ignore)
    .accessibilityAddTraits(.isButton)
    .accessibilityAction { if !disabled { action() } }
  }
}

private struct ClickCatcher: NSViewRepresentable {
  let enabled: Bool
  @Binding var pressed: Bool
  let action: () -> Void

  final class Catcher: NSView {
    var enabled = true
    var onPress: (Bool) -> Void = { _ in }
    var action: () -> Void = {}
    override var mouseDownCanMoveWindow: Bool { false }
    override var acceptsFirstResponder: Bool { false }
    override var canBecomeKeyView: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true } // a click works while the window is in the background
    override func mouseDown(with e: NSEvent) {
      guard enabled else { return }
      onPress(true)
      // track the press until it is let go, as a button does: inside the circle it acts, outside it does nothing
      var inside = true
      while let next = window?.nextEvent(matching: [.leftMouseDragged, .leftMouseUp]) {
        inside = bounds.contains(convert(next.locationInWindow, from: nil))
        onPress(inside)
        if next.type == .leftMouseUp { break }
      }
      onPress(false)
      if inside { action() }
    }
  }

  func makeNSView(context: Context) -> Catcher { let v = Catcher(); update(v); return v }
  func updateNSView(_ v: Catcher, context: Context) { update(v) }
  private func update(_ v: Catcher) {
    v.enabled = enabled
    v.action = action
    let p = $pressed
    v.onPress = { p.wrappedValue = $0 }
  }
}

// The marks inside the circles, drawn as small shapes in a dark translucent ink as macOS does, on a 16 point grid (the
// same paths as Canvas Studio's SVGs).
private enum Glyph {
  case close, minimise, plus, enterFull, exitFull

  static let ink = Color.black.opacity(0.5)

  @ViewBuilder var view: some View {
    switch self {
    case .close: Path { p in p.move(to: .init(x: 5.2, y: 5.2)); p.addLine(to: .init(x: 10.8, y: 10.8)); p.move(to: .init(x: 10.8, y: 5.2)); p.addLine(to: .init(x: 5.2, y: 10.8)) }
        .stroke(Self.ink, style: StrokeStyle(lineWidth: 1.3, lineCap: .round))
    case .minimise: Path { p in p.move(to: .init(x: 4.6, y: 8)); p.addLine(to: .init(x: 11.4, y: 8)) }
        .stroke(Self.ink, style: StrokeStyle(lineWidth: 1.3, lineCap: .round))
    case .plus: Path { p in p.move(to: .init(x: 8, y: 4.6)); p.addLine(to: .init(x: 8, y: 11.4)); p.move(to: .init(x: 4.6, y: 8)); p.addLine(to: .init(x: 11.4, y: 8)) }
        .stroke(Self.ink, style: StrokeStyle(lineWidth: 1.3, lineCap: .round))
    case .enterFull: Path { p in p.addLines([.init(x: 5, y: 5), .init(x: 9.2, y: 5), .init(x: 5, y: 9.2)]); p.closeSubpath(); p.addLines([.init(x: 11, y: 11), .init(x: 6.8, y: 11), .init(x: 11, y: 6.8)]); p.closeSubpath() }
        .fill(Self.ink)
    case .exitFull: Path { p in p.addLines([.init(x: 8.4, y: 3.9), .init(x: 8.4, y: 7.6), .init(x: 12.1, y: 7.6)]); p.closeSubpath(); p.addLines([.init(x: 7.6, y: 12.1), .init(x: 7.6, y: 8.4), .init(x: 3.9, y: 8.4)]); p.closeSubpath() }
        .fill(Self.ink)
    }
  }
}

// Hands the hosting window to a view once it has one; the window buttons are hidden right then, before it is drawn.
struct WindowReader: NSViewRepresentable {
  let found: (NSWindow) -> Void
  final class Reader: NSView {
    var found: (NSWindow) -> Void = { _ in }
    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()
      guard let w = window else { return }
      WindowButtons.hide(w)
      let f = found
      DispatchQueue.main.async { f(w) }
    }
  }
  func makeNSView(context: Context) -> Reader { let r = Reader(); r.found = found; return r }
  func updateNSView(_ v: Reader, context: Context) { v.found = found }
}
