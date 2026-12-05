// The Chat: a conversation with the Claude the app starts itself (DirectChat), with the editor's tools. What Sankalp
// writes goes in with what he is looking at, and Claude's answers and the tools it runs show here. Since 1 Nov 2026 this
// is the only way to chat from the app: the Claude Code route, a session listening with wait_for_app_message, was
// removed (Sankalp), so no session sits in a listening loop spending tokens.
import AppKit
import ReelCore
import SwiftUI
import UniformTypeIdentifiers

struct ChatPanel: View {
  @ObservedObject var app: AppModel
  var model: EditorModel? = nil
  @ObservedObject private var direct = DirectChat.shared
  @AppStorage("chatDock") private var dock = "floating" // side: a column on the right of the window; floating: a card
  @AppStorage("chatSide") private var sideOpen = false
  @State private var draft = ""
  @State private var dropping = false // a file dragged over the chat
  @State private var atEnd = true // the chat is scrolled to its end; the Scroll to latest button shows when it is not
  @State private var following = true // new messages and Claude's growing reply take the chat down with them
  @FocusState private var typing: Bool

  var body: some View {
    VStack(spacing: 0) {
      // The account, model and effort, with where the chat sits (a side panel or a card) beside the account.
      DirectHeader(direct: direct) {
        SegmentTabs(items: [SegmentItem(value: "side", label: "Side panel", icon: "sidebar-simple"), SegmentItem(value: "floating", label: "Floating", icon: "app-window")],
                    selection: Binding(get: { dock }, set: { setDock($0) }), iconOnly: true, height: 32) // level with the account beside it
      }
      Hairline()
      ScrollViewReader { proxy in
        ScrollView {
          // A plain VStack, not a lazy one: a lazy stack guesses the height of rows it has not laid out, so scrolling to the
          // end stopped short and Claude's last lines sat under the bottom edge (Sankalp, 21 Nov 2026).
          VStack(alignment: .leading, spacing: 12) {
            if direct.messages.isEmpty {
              empty("Ask Claude to edit this reel. It runs on the account above with the editor's tools. Each message goes with the project, the playhead and what is selected. Drop, paste or attach images, PDFs, audio and video to show Claude, and .md rule books to add them to this project's rules.")
            }
            // The conversation as one timeline (Sankalp, 2 Nov 2026): every row's icon in one column joined by a line, the
            // time on the right, and a run of the same tool folded into one row with what each call worked on.
            let items = ChatItem.group(direct.messages)
            // The line joins one run of Claude's messages and tool calls only: it stops at the row before each of Sankalp's
            // messages and starts again at the icon after it, and none runs past his message (Sankalp, 2 Nov 2026).
            let you = items.map { $0.first.role == "you" }
            ForEach(Array(items.enumerated()), id: \.element.id) { k, item in
              let end = k == items.count - 1 ? direct.state != "thinking" : you[k + 1]
              ChatItemRow(item: item, last: end, first: k == 0 || you[k - 1]).id(item.id)
            }
            if direct.state == "thinking" {
              TimelineRow(last: true, first: you.last ?? true, time: nil) {
                Spinner(size: 12)
              } content: {
                Text(model?.agentFocus.map { TranscriptView.label($0) + ", " + TranscriptView.span($0) } ?? "Claude is working")
                  .font(.inter(12)).foregroundStyle(Ink.faint).lineLimit(2)
              }
              .id("thinking")
            }
            // The end of the chat, what it scrolls to.
            Color.clear.frame(height: 1).id("end")
          }
          .padding(.horizontal, 16).padding(.vertical, 16)
        }
        // Follows the chat down whenever anything is added or grows, whoever started it (Sankalp, 21 Nov 2026): a message
        // of his or Claude's, a comment sent from the transcript, a tool call folded into the row before it, Claude's reply
        // as it comes in, and the working line when a turn starts or ends. Scrolling up to read stops the following, so the
        // chat does not pull him back down mid sentence; Scroll to latest, scrolling back to the end, or sending a message
        // starts it again.
        .onScrollGeometryChange(for: Bool.self, of: { Self.isAtEnd($0) }) { _, end in atEnd = end }
        .onScrollPhaseChange { _, phase, context in
          if phase == .interacting { following = false }
          if phase == .idle { following = Self.isAtEnd(context.geometry) }
        }
        .onAppear { scrollToEnd(proxy) }
        .onChange(of: direct.messages.count) { _, _ in
          if direct.messages.last?.role == "you" { following = true }
          if following { withAnimation { scrollToEnd(proxy) } }
        }
        .onChange(of: direct.messages.last) { _, _ in if following { scrollToEnd(proxy) } }
        .onChange(of: direct.state) { _, _ in if following { withAnimation { scrollToEnd(proxy) } } }
        // Scroll to latest, at the bottom of the chat whenever it is not scrolled to its end (Sankalp, 21 Nov 2026).
        .overlay(alignment: .bottom) {
          if !atEnd && !direct.messages.isEmpty {
            Button { following = true; withAnimation(.cardOpen) { proxy.scrollTo("end", anchor: .bottom) } } label: {
              IconLabel("Scroll to latest", icon: "arrow-down")
            }
            .pill(.outline, .sm)
            .shadow(color: .black.opacity(0.08), radius: 8, y: 2)
            .help("Go to the newest message")
            .padding(.bottom, 12)
            .transition(.scale(scale: 0.9).combined(with: .opacity))
          }
        }
        .animation(.cardOpen, value: atEnd)
      }
      Hairline()
      ChatUsageRow(direct: direct).padding(.horizontal, 16).padding(.top, 12)
      // The files waiting to go with the next message, each with an x to take it off (Sankalp, 24 Nov 2026).
      if !direct.attachments.isEmpty {
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 8) {
            ForEach(direct.attachments, id: \.self) { u in
              FileChip(path: u.path) { withAnimation(.cardClose) { direct.unattach(u) } }
            }
          }
          .padding(.horizontal, 16)
        }
        .padding(.top, 8)
        .transition(.opacity)
      }
      HStack(alignment: .bottom, spacing: 8) {
        Button { chooseFiles() } label: { Icon("paperclip", size: 16) }
          .pill(.ghost, .icon)
          .help("Attach images, PDFs, audio or video for Claude. You can also drop them here, or paste a screenshot with Cmd V")
        TextField("Ask Claude to edit this reel", text: $draft, axis: .vertical)
          .textFieldStyle(.plain)
          .font(.inter(Look.pick(14, 13)))
          .lineLimit(1...6)
          .focused($typing)
          .onSubmit { send() }
          .onChange(of: typing) { _, t in direct.typing = t }
          .padding(.horizontal, Look.pick(16, 12)).padding(.vertical, 10)
          // Framer: the input is the inner card, 14 rounded, on the composer's grey shell (Canvas Studio's composer-shell).
          .background(RoundedRectangle(cornerRadius: Look.pick(20, 14), style: .continuous).fill(Ink.raised))
          .overlay(RoundedRectangle(cornerRadius: Look.pick(20, 14), style: .continuous).strokeBorder(typing ? Ink.borderHover : Ink.border, lineWidth: 1))
        // While Claude works the button stops it, so a new message can be given (Sankalp, 2 Nov 2026).
        if direct.state == "thinking" {
          Button { direct.interrupt() } label: { Icon("stop", size: 14, fill: true) }
            .pill(.primary, .icon)
            .help("Stop Claude, keeping the conversation, to give it a new message")
        } else {
          Button { send() } label: { Icon("arrow-up", size: 16) }
            .pill(.primary, .icon)
            .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && direct.attachments.isEmpty)
            .keyboardShortcut(.return, modifiers: .command)
            .help("Send (Return, or Cmd Return)")
        }
      }
      .padding(Look.framer ? 4 : 0)
      .background { if Look.framer { RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Ink.shell) } }
      .padding(.horizontal, Look.pick(16, 12)).padding(.top, 8).padding(.bottom, Look.pick(16, 12))
    }
    // Files dropped anywhere on the chat: rule books are saved into the project's rules folder, images, PDFs, audio and
    // video wait to go with the next message, and a link dragged from a browser is put into the message.
    .onDrop(of: [.fileURL, .url], isTargeted: $dropping) { providers in
      let group = DispatchGroup(); var urls: [URL] = []; let lock = NSLock()
      for p in providers {
        group.enter()
        _ = p.loadObject(ofClass: URL.self) { u, _ in if let u { lock.lock(); urls.append(u); lock.unlock() }; group.leave() }
      }
      group.notify(queue: .main) {
        direct.attach(urls.filter(\.isFileURL))
        let links = urls.filter { !$0.isFileURL }.map(\.absoluteString)
        if !links.isEmpty { draft += (draft.isEmpty ? "" : " ") + links.joined(separator: " "); typing = true }
      }
      return true
    }
    .overlay {
      if dropping {
        RoundedRectangle(cornerRadius: 12).strokeBorder(Ink.borderHover, style: StrokeStyle(lineWidth: 1, dash: [4, 3]))
          .background(RoundedRectangle(cornerRadius: 12).fill(Ink.page.opacity(0.92)))
          .overlay {
            VStack(spacing: 8) {
              Icon("paperclip", size: 24).foregroundStyle(Ink.muted)
              Text("Drop images, PDFs, audio or video to send them to Claude").font(.inter(14)).foregroundStyle(Ink.secondary)
              Text(".md files are added to this project's rules").font(.inter(12)).foregroundStyle(Ink.faint)
            }
            .multilineTextAlignment(.center).padding(16)
          }
          .padding(8).allowsHitTesting(false)
      }
    }
  }

  func empty(_ text: String) -> some View {
    VStack(spacing: 8) {
      Icon("chat-circle-text", size: 32).foregroundStyle(Ink.muted)
      Text(text).font(.inter(Look.pick(14, 12), Look.pick(.regular, .medium))).foregroundStyle(Ink.secondary).multilineTextAlignment(.center)
    }
    .padding(.top, 32).frame(maxWidth: .infinity)
  }

  // To the bottom of the chat. Not to the last message's row: a run of the same tool is folded into one row named after its
  // first call, so the last message often has no row of its own and the chat stayed where it was.
  func scrollToEnd(_ proxy: ScrollViewProxy) {
    DispatchQueue.main.async { proxy.scrollTo("end", anchor: .bottom) }
  }

  // Within 24 points of the end counts as the end, so the bottom padding and a line of rounding do not show the button.
  static func isAtEnd(_ g: ScrollGeometry) -> Bool {
    g.contentOffset.y + g.containerSize.height >= g.contentSize.height - 24
  }

  // Moves the chat: into the column on the right of the window, or back into the floating card.
  func setDock(_ d: String) {
    guard d != dock else { return }
    dock = d
    if d == "side" { model?.closeFloating(); withAnimation(.cardOpen) { sideOpen = true } }
    else { withAnimation(.cardClose) { sideOpen = false }; model?.toggle(.chat) }
  }

  func send() {
    direct.send(draft, context: app.screenContext(), files: direct.attachments)
    draft = ""
  }

  func chooseFiles() {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = true
    panel.allowedContentTypes = [.image, .pdf, .audio, .movie, .plainText, UTType(filenameExtension: "md") ?? .plainText]
    panel.message = "Images and PDFs are shown to Claude; audio and video go by their path, for the editor's tools."
    panel.prompt = "Attach"
    if panel.runModal() == .OK { direct.attach(panel.urls) }
  }
}

// The direct chat's account and model, its state, and Restart or Stop, with an accessory beside the account.
struct DirectHeader<Accessory: View>: View {
  @ObservedObject var direct: DirectChat
  @ViewBuilder var accessory: () -> Accessory
  var body: some View {
    let accounts = DirectChat.accounts()
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        Dropdown(options: accounts.map { ($0.profile, $0.email) }, selection: Binding(get: { direct.profile }, set: { direct.profile = $0; if direct.state != "off" { direct.restart() } }), icon: "envelope-simple")
        accessory()
      }
      HStack(spacing: 8) {
        Dropdown(options: [("sonnet", "Sonnet"), ("opus", "Opus"), ("haiku", "Haiku")], selection: Binding(get: { direct.model }, set: { direct.model = $0; if direct.state != "off" { direct.restart() } }), icon: "cpu")
        Dropdown(options: [("default", "Default"), ("low", "Low"), ("medium", "Medium"), ("high", "High"), ("xhigh", "Extra high"), ("max", "Max")],
                 selection: Binding(get: { direct.effort }, set: { direct.effort = $0; if direct.state != "off" { direct.restart() } }), icon: "gauge")
          .help("Effort")
      }
      HStack(spacing: 8) {
        Circle().fill(direct.state == "off" ? Ink.ghost : Ink.green).frame(width: 6, height: 6)
        Text(["off": "Starts with your first message", "starting": "Starting Claude", "ready": "Ready", "thinking": "Working"][direct.state] ?? direct.state)
          .font(.inter(12)).foregroundStyle(Ink.faint)
        Spacer()
        // Each action with its icon, so it reads at a glance (Sankalp, 2 Nov 2026).
        if direct.state != "off" { Button { direct.stop() } label: { IconLabel("Stop", icon: "stop-circle", size: 12) }.pill(.ghost, .xs).fixedSize().help("End this project's Claude; your next message starts a new one") }
        if !direct.messages.isEmpty { Button { direct.clear() } label: { IconLabel("Clear", icon: "eraser", size: 12) }.pill(.ghost, .xs).fixedSize().help("Clear this project's chat") }
      }
      Hairline().padding(.horizontal, -16)
      RulesRow(direct: direct, app: AppModel.shared)
    }
    .padding(.horizontal, 16).padding(.top, 12).padding(.bottom, 8)
    .onAppear { if accounts.first(where: { $0.profile == direct.profile }) == nil, let f = accounts.first { direct.profile = f.profile } }
  }
}

// The rule books Claude starts each conversation with: how many, which opens them to read in a modal, a folder picked in
// Finder or the default again, and the folder shown in Finder, on one row; the folder's path on its own line under it
// (Sankalp, 2 Nov 2026).
struct RulesRow: View {
  @ObservedObject var direct: DirectChat
  @ObservedObject var app: AppModel // the project in front: each project keeps its own rules folder
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      // Change and Default lose their words when the chat is too narrow for them, so the row never pushes the panel wider
      // than the window (Sankalp, 5 Nov 2026).
      ViewThatFits(in: .horizontal) {
        actions(labels: true)
        actions(labels: false)
      }
      Text(direct.rulesDir.replacingOccurrences(of: NSHomeDirectory(), with: "~")).font(.inter(12)).foregroundStyle(Ink.faint)
        .lineLimit(1).truncationMode(.middle)
        .help(direct.rulesDir)
    }
    .onAppear { direct.reloadRules() }
    .onChange(of: app.selected) { _, _ in direct.reloadRules() }
  }

  func actions(labels: Bool) -> some View {
    HStack(spacing: 8) {
      // The count opens the rule books in a modal, to read each one.
      Button { app.openRules() } label: {
        IconLabel("\(direct.rules.count) rule \(direct.rules.count == 1 ? "book" : "books")", icon: "book-open-text", size: 14).fixedSize()
      }
      .pill(.ghost, .xs).padding(.leading, -12)
      .help("Read this project's rule books")
      Spacer(minLength: 4)
      Group {
        if labels { Button { choose() } label: { IconLabel("Change", icon: "folder-simple-plus", size: 12) }.pill(.ghost, .xs).fixedSize() }
        else { Button { choose() } label: { Icon("folder-simple-plus", size: 12) }.pill(.ghost, .iconSm) }
      }
      .help("Read this project's rule books from another folder. New projects start with it too.")
      if !Rules.isDefault(URL(fileURLWithPath: direct.rulesDir)) {
        Group {
          if labels { Button { direct.setRulesFolder(nil) } label: { IconLabel("Default", icon: "arrow-counter-clockwise", size: 12) }.pill(.ghost, .xs).fixedSize() }
          else { Button { direct.setRulesFolder(nil) } label: { Icon("arrow-counter-clockwise", size: 12) }.pill(.ghost, .iconSm) }
        }
        .help("Read this project's rule books from the Reel Editor folder's _rules")
      }
      Button { NSWorkspace.shared.open(URL(fileURLWithPath: direct.rulesDir)) } label: { Icon("folder-open", size: 12) }.pill(.ghost, .iconSm)
        .help("Show the rules folder in Finder")
    }
  }

  func choose() {
    let panel = NSOpenPanel()
    panel.title = "Rules folder"
    panel.message = "Pick the folder of rule books (.md or .txt) for this project. Claude starts each chat with every one of them, and new projects start with this folder."
    panel.prompt = "Use Folder"
    panel.canChooseFiles = false
    panel.canChooseDirectories = true
    panel.canCreateDirectories = true
    panel.directoryURL = URL(fileURLWithPath: direct.rulesDir)
    if panel.runModal() == .OK, let u = panel.url { direct.setRulesFolder(u) }
  }
}

// A row of the chat's timeline: its icon in the left column, centred on the column the Claude mark sits in, with the line
// down to the next row; then the row itself; then the time it happened.
struct TimelineRow<Mark: View, Content: View>: View {
  var last: Bool // the line ends at this row's icon
  var first = false // the line starts at this row's icon, not from above it
  var time: Date?
  var markTop: CGFloat = 2 // where the icon sits, to line up with the row's first line
  var hasMark = true // false for Sankalp's own messages, whose icon is on the right with them; the line runs past
  @ViewBuilder var mark: () -> Mark
  @ViewBuilder var content: () -> Content

  var body: some View {
    HStack(alignment: .top, spacing: 8) {
      ZStack(alignment: .top) {
        // The line runs through a run of Claude's rows, behind each icon's white circle: into the last one only as far as
        // its icon, out of the first one only from below its icon, and never through one of Sankalp's messages.
        if hasMark && !(first && last) {
          if last { Rectangle().fill(Ink.border).frame(width: 1, height: markTop + 2) }
          else { Rectangle().fill(Ink.border).frame(width: 1).frame(maxHeight: .infinity).padding(.top, first ? markTop + 8 : 0).padding(.bottom, -12) }
        }
        if hasMark { mark().frame(width: 16, height: 16).background(Circle().fill(Ink.page)).padding(.top, markTop) }
      }
      .frame(width: 16).frame(maxHeight: .infinity, alignment: .top)
      content()
      if let time {
        Text(time.formatted(date: .omitted, time: .shortened)).font(.inter(11)).foregroundStyle(Ink.faint).monospacedDigit()
          .fixedSize().padding(.top, markTop + 1)
      }
    }
  }
}

// One item of the timeline: a message, or a run of calls of the same tool in a row.
struct ChatItem: Identifiable {
  let messages: [DirectMessage]
  var id: UUID { messages[0].id }
  var first: DirectMessage { messages[0] }

  static func group(_ all: [DirectMessage]) -> [ChatItem] {
    var out: [ChatItem] = []
    for m in all {
      if m.role == "activity", let last = out.last, last.first.role == "activity", (last.first.tool ?? last.first.text) == (m.tool ?? m.text) {
        out[out.count - 1] = ChatItem(messages: last.messages + [m])
      } else { out.append(ChatItem(messages: [m])) }
    }
    return out
  }
}

struct ChatItemRow: View {
  let item: ChatItem
  let last: Bool // the line ends at this row's icon
  var first = false // the line starts at this row's icon
  @State private var open = false

  var body: some View {
    let m = item.first
    switch m.role {
    case "activity":
      let n = item.messages.count
      TimelineRow(last: last, first: first, time: item.messages.last?.t) {
        Icon(Self.icon(m.tool), size: 12).foregroundStyle(Ink.muted)
      } content: {
        VStack(alignment: .leading, spacing: 4) {
          Button { if n > 1 { withAnimation(.cardOpen) { open.toggle() } } } label: {
            HStack(spacing: 6) {
              Text(m.text).font(.inter(12, .medium)).foregroundStyle(Ink.secondary)
              if n > 1 { Text("\(n) times").font(.inter(12)).foregroundStyle(Ink.faint) }
              if let d = item.messages.last?.detail { Text(n > 1 ? "last \(d)" : d).font(.inter(12)).foregroundStyle(Ink.faint).lineLimit(1) }
              if n > 1 { Icon(open ? "caret-up" : "caret-down", size: 10).foregroundStyle(Ink.faint) }
            }
            .contentShape(Rectangle())
          }
          .buttonStyle(.plain)
          if open {
            VStack(alignment: .leading, spacing: 2) {
              ForEach(item.messages) { c in
                HStack(spacing: 8) {
                  Text(c.detail ?? c.text).font(.inter(12)).foregroundStyle(Ink.faint)
                  Spacer(minLength: 8)
                  Text(c.t.formatted(date: .omitted, time: .standard)).font(.inter(11)).foregroundStyle(Ink.ghost).monospacedDigit()
                }
              }
            }
            .transition(.opacity)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
    case "rules":
      TimelineRow(last: last, first: first, time: m.t) { Icon("book-open-text", size: 12).foregroundStyle(Ink.muted) } content: {
        Text(m.text).font(.inter(12)).foregroundStyle(Ink.faint).lineLimit(3).frame(maxWidth: .infinity, alignment: .leading)
          .contentShape(Rectangle()).onTapGesture { AppModel.shared.openRules() }
          .help("Read the rule books")
      }
    case "note":
      TimelineRow(last: last, first: first, time: m.t) { Icon("arrows-clockwise", size: 12).foregroundStyle(Ink.muted) } content: {
        Text(m.text).font(.inter(12)).foregroundStyle(Ink.faint).frame(maxWidth: .infinity, alignment: .leading)
      }
    case "error":
      TimelineRow(last: last, first: first, time: m.t) { Icon("warning-circle", size: 12).foregroundStyle(Ink.red) } content: {
        Text(m.text).font(.inter(12)).foregroundStyle(Ink.red).frame(maxWidth: .infinity, alignment: .leading)
      }
    // Sankalp's messages on the right with his icon beside them, and Claude's on the left; the time of each under its
    // bubble (Sankalp, 2 Nov 2026).
    case "you":
      TimelineRow(last: last, first: first, time: nil, markTop: 12, hasMark: false) { EmptyView() } content: {
        // Each bubble is at most 80% of the chat's width (Sankalp, 2 Nov 2026).
        VStack(alignment: .trailing, spacing: 4) {
          HStack(alignment: .top, spacing: 8) {
            WidthShare(share: 0.8, trailing: true) {
              VStack(alignment: .trailing, spacing: 8) {
                if let files = m.files, !files.isEmpty {
                  FlowLayout(spacing: 8) { ForEach(files, id: \.self) { FileChip(path: $0, large: true) } }
                }
                if !m.text.isEmpty {
                  // Framer: the user's bubble is soft grey with dark text, as in Canvas Studio's chat.
                  Text(m.text).font(.inter(Look.pick(14, 13))).textSelection(.enabled)
                    .padding(.horizontal, 16).padding(.vertical, 10)
                    .foregroundStyle(Look.pick(Ink.onPrimary, Ink.text))
                    .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Look.pick(Ink.strong, Ink.shell)))
                }
              }
            }
            Icon("user", size: 12).foregroundStyle(Ink.muted).frame(width: 16, height: 16).padding(.top, 12)
          }
          Self.time(m.t).padding(.trailing, 24)
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
      }
    default:
      TimelineRow(last: last, first: first, time: nil, markTop: 12) { BrandMark(name: "claude", size: 16) } content: {
        VStack(alignment: .leading, spacing: 4) {
          WidthShare(share: 0.8) {
            MarkdownBlocks(text: m.text).textSelection(.enabled)
              .padding(.horizontal, 16).padding(.vertical, 10)
              .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Look.pick(Ink.sunken, Ink.page)))
              .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Ink.border, lineWidth: 1))
          }
          Self.time(m.t).padding(.leading, 8)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
    }
  }

  static func time(_ t: Date) -> some View {
    Text(t.formatted(date: .omitted, time: .shortened)).font(.inter(11)).foregroundStyle(Ink.faint).monospacedDigit()
  }

  // The icon of each kind of tool call; the wrench for the rest.
  static func icon(_ tool: String?) -> String {
    switch tool ?? "" {
    case "cut_range", "delete_words", "split_clip", "trim_clip": return "scissors"
    case "restore_range", "restore_words", "undo", "redo": return "arrow-counter-clockwise"
    case "get_words", "get_paragraphs", "get_project", "get_timeline", "get_rules": return "article"
    case "write_rule_book", "edit_rule_book", "delete_rule_book", "make_project_rules_folder": return "book-open-text"
    case "audit_audio", "transcribe", "transcribe_source": return "waveform"
    case "list_comments", "add_comment", "resolve_comment": return "chat-text"
    case "approve_cuts": return "check-circle"
    case "set_focus": return "crosshair"
    case "correct_word", "edit_caption": return "pencil-simple"
    case "replace_audio": return "microphone"
    case "match_overlay_volume", "set_voice_gain", "update_audio_overlay": return "speaker-high"
    case "add_animation", "update_animation", "remove_animation", "set_animations": return "magic-wand"
    case "open_in_app", "get_app_state": return "app-window"
    default: return "wrench"
    }
  }
}

// What this chat has used since it was last cleared, right above the input (Sankalp, 2 Nov 2026): its cost, its tokens,
// the turns and the tools Claude ran; the tokens by kind on hover.
struct ChatUsageRow: View {
  @ObservedObject var direct: DirectChat
  var body: some View {
    // While Claude works the count runs on, read again every 5 seconds from each call it has made (Sankalp, 5 Nov 2026).
    let working = direct.state == "thinking"
    SwiftUI.TimelineView(.periodic(from: .now, by: working ? 5 : 3600)) { _ in row(working ? direct.usageNow : direct.usage, working: working) }
      .task(id: direct.profile) { await direct.updateShare() }
  }

  func row(_ u: ChatUsage, working: Bool) -> some View {
    // Two rows, so nothing is cut off in a narrow chat (Sankalp, 2 Nov 2026): the tokens first, then the share of the
    // 5 hour limit with the turns and tools under them.
    HStack(alignment: .top, spacing: 8) {
      Icon("coins", size: 14).foregroundStyle(Ink.muted).padding(.top, 1)
      VStack(alignment: .leading, spacing: 4) {
        HStack(spacing: 8) {
          Text("This chat").font(.inter(12, .medium)).foregroundStyle(Ink.secondary)
          let none = u.turns == 0 && u.tokens == 0
          Text(none ? "nothing used yet" : "\(Self.count(u.tokens)) tokens\(working ? " so far" : "")").font(.inter(12, none ? .regular : .semibold))
            .foregroundStyle(none ? Ink.faint : Ink.strong)
            .contentTransition(.numericText()).animation(.default, value: u.tokens)
        }
        if u.turns > 0 {
          HStack(spacing: 8) {
            if let f = direct.fiveHour { Text("\(Self.percent(f.chat)) of the 5 hour limit").font(.inter(12, .semibold)).foregroundStyle(Ink.strong) }
            Text("\(u.turns) \(u.turns == 1 ? "turn" : "turns"), \(u.tools) \(u.tools == 1 ? "tool" : "tools")").font(.inter(12)).foregroundStyle(Ink.faint)
          }
          .lineLimit(1)
        }
      }
      Spacer(minLength: 0)
    }
    .help(help(u))
  }

  func help(_ u: ChatUsage) -> String {
    var s = "Since the chat was last cleared: \(Self.count(u.input)) new input, \(Self.count(u.cacheRead)) read from cache, \(Self.count(u.cacheWrite)) written to cache, \(Self.count(u.output)) output tokens."
    if let f = direct.fiveHour {
      s += " The account has used \(Self.percent(f.account)) of its 5 hour limit\(f.resets.map { ", \(AccountLimits.resetText($0))" } ?? ""); this chat's part is estimated from its share of the account's tokens in the window."
    }
    return s + " Clear starts the count again."
  }

  static func percent(_ f: Double) -> String {
    let p = f * 100
    return p > 0 && p < 1 ? "under 1%" : "\(Int(p.rounded()))%"
  }

  static func count(_ n: Double) -> String {
    if n >= 1_000_000 { return String(format: "%.1fM", n / 1_000_000) }
    if n >= 1_000 { return String(format: "%.0fk", n / 1_000) }
    return String(Int(n))
  }
}

// A file given to Claude: an image's picture, or a PDF's, an audio's or a video's icon, with its name. Clicking it opens
// it; remove, when given, puts an x on it to take it off the next message.
struct FileChip: View {
  let path: String
  var large = false
  var remove: (() -> Void)? = nil

  var body: some View {
    let url = URL(fileURLWithPath: path)
    let kind = ChatFiles.kind(url)
    let side: Double = large ? 112 : 40
    HStack(spacing: 8) {
      if kind == .image, let img = NSImage(contentsOf: url) {
        Image(nsImage: img).resizable().aspectRatio(contentMode: .fill)
          .frame(width: large ? 160 : side, height: side).clipped()
          .clipShape(RoundedRectangle(cornerRadius: 12))
      } else {
        Icon(kind == .pdf ? "file-pdf" : kind == .media ? (Media.AUDIO_EXTENSIONS.prefix(6).contains(url.pathExtension.lowercased()) ? "file-audio" : "file-video") : "file", size: 20)
          .foregroundStyle(Ink.muted).frame(width: 40, height: 40)
          .background(RoundedRectangle(cornerRadius: 8).fill(Ink.sunken))
        Text(ChatFiles.name(path)).font(.inter(12, .medium)).foregroundStyle(Ink.text).lineLimit(1).truncationMode(.middle).frame(maxWidth: 140, alignment: .leading)
      }
    }
    .padding(kind == .image ? 0 : 4).padding(.trailing, kind == .image ? 0 : 8)
    .background(RoundedRectangle(cornerRadius: 12).fill(Ink.raised))
    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Ink.border, lineWidth: 1))
    .overlay(alignment: .topTrailing) {
      if let remove {
        Button(action: remove) { Icon("x", size: 10) }
          .pill(.outline, .iconSm).scaleEffect(0.8).offset(x: 8, y: -8)
          .help("Take it off this message")
      }
    }
    .contentShape(Rectangle())
    .onTapGesture { NSWorkspace.shared.open(url) }
    .help("\(ChatFiles.name(path)). Click to open it")
    .padding(.top, remove == nil ? 0 : 8).padding(.trailing, remove == nil ? 0 : 8)
  }
}
