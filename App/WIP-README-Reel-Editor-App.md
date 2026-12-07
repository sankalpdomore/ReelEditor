# Reel Editor App

**Last Updated**: 5 December 2026
**Status**: 🚧 Phase 1 In Progress - the app runs at http://127.0.0.1:5180 for working on it, on a test projects folder, editing through the Swift engine, with Classic and Framer styles; the Mac version is built from this same folder (Phase 7).
**Priority**: High

---

## ✅ Implementation Checklist

### Phase 1: A browser copy at a URL 🚧 IN PROGRESS
- [x] New App folder (named WebApp at first, beside MacApp) with Canvas Studio's split - React 19 and Vite in src, a Node server in server run by tsx watch, npm run dev:web runs both, MacApp left untouched (Sankalp, 5 Dec 2026)
- [x] Ports clear of Canvas Studio - the server on 127.0.0.1:4600 and Vite on 127.0.0.1:5180, both set in server/index.ts and vite.config.ts
- [x] The engine is the Swift app's own reel-mcp, run over stdio by server/engine.ts - every edit, read, undo and export uses the same 111 tools and writes the same reel.json files as the Mac app, so nothing is written twice and MCP tool names stay identical
- [x] A test projects folder apart from Sankalp's real projects - ~/Library/Application Support/Reel Editor Web/projects, seeded with a demo project from MacApp/tests/media, set by REEL_EDITOR_HOME
- [x] Videos served with range requests at /api/media so the player can seek, local only and media files only
- [x] Live reload - the server watches the projects folder and /api/events tells an open tab when its project file changed, from here, the Mac app or Claude over MCP
- [x] Both interface styles as theme variables in src/styles.css - Classic copies Design.swift's Ink values, Framer copies Canvas Studio's Framer tokens, each in light and dark, picked in App settings and saved in settings.json beside the projects folder
- [x] Framer is the default style here and in the Swift Mac app, which was rebuilt and installed with it; Classic stays in App settings (Sankalp, 5 Dec 2026)
- [x] Top bar with brand, undo and redo, the reel name with its Draft or Live pill, the Wide, Tall and Distraction free layouts, App settings and Export through the engine's export tool - src/panels/TopBar.tsx
- [x] Project tabs that are remembered, and the Open a reel page listing the folder's projects - src/panels/TabStrip.tsx and src/panels/Welcome.tsx
- [x] Transcript by paragraph with drag or Shift click selection, Cut and Uncut through delete_words and restore_words, the word under the playhead lit, click to seek - src/panels/Transcript.tsx
  - [x] Every clip's words can be selected (7 Dec 2026; before, only the reel's own video's could, so in a reel of several videos nothing after clip 1 could be picked): one list of words as the Mac app keeps it, the reel's own video's by index and then the other videos' numbered on in play order (src/lib/words.ts); a click selects one word and its menu comes up, a drag or Shift click runs across clips; a selection with any other video's words is cut and brought back by its times (cut_range, restore_range) as the Mac app's cutSelection does, the reel's own by index; Record new audio, Ask Claude (the chip names the clips and times) and get_app_state's selectedWords (with start and end) take them too; the other videos' cut words are struck through, and Final view hides them; the menu stays inside the column, on two rows when it is narrow
- [x] Player that plays the kept segments back to back so cuts are skipped, with the transport and a plain caption line - src/lib/player.ts and src/panels/Preview.tsx
- [x] Timeline in edit time with the ruler, clips, words, cuts in red or amber, range selection, split, delete clip, speed and zoom steppers and Follow - src/panels/Timeline.tsx
- [x] Keys as in the Mac app - Space, Delete, Shift Delete, S, the arrows, Cmd Z and Shift Cmd Z, Escape
- [x] Checked in the browser - opened demo, cut three words, played across the cut, undid it, switched to Framer and dark, reloaded and the choice came back
- [x] One folder for the app (Sankalp, 5 Dec 2026): WebApp renamed App, the main thing, and the Swift Mac app folded inside it as App/MacApp, all in the ReelEditor repo; the engine is found at App/MacApp/.build and Vite does not watch MacApp
- [x] Started from the Browser pane - reel-editor-web in the repo's .claude/launch.json runs npm run dev:web, so the app keeps running without a Terminal tab (Sankalp, 5 Dec 2026)
- [x] Rename a reel by double clicking its title in the top bar, the transcript or its tab - rename_project, the tab follows the new name - src/ui/EditableTitle.tsx
- [x] Tabs - a tab not in front keeps a light fill, New / Open project is the tab in front on its page, and the tab in front curves out into the page at its foot
- [x] Lean scroll bars everywhere, copied from NextDoorCompanyCode's app/globals.css
- [ ] The timeline toolbar narrows in steps in a narrow column, as TimelineToolbar does in the Swift app, instead of being cut off in the Tall layout

### Phase 2: Editing parity with the Mac app 🚧 IN PROGRESS
- [x] Final view - the transcript head's toggle shows only what plays, the cut words and the words a new take says over left out and the timeline in the final reel's time with its cuts closed up; off, the trims show struck through to bring back, saved as a setting (Sankalp, 5 Dec 2026)
- [x] Trims on the timeline - a cut is a soft red tint with a blur, solid red edges and its length on top; a click selects it with a handle at each end to drag (resize_cut) and Uncut above it; the stripes, faded and gap looks stay in the code behind data-cut
- [x] Clip by clip - with more than one clip the transcript reads clip by clip, each under a plain head with its video's name, its part and a line to the end; other videos' words shown from get_words; the timeline names each clip by its video, muted grey in Framer
- [x] Clips put in a new order by dragging their heads (reorder_clips), the head's icon turning to a grip on hover, and renamed by double clicking the name (rename_clip, src/lib/clipName.ts)
- [x] Colour code timeline switch beside Final view - each clip its own colour, a solid border on the timeline and its icon and name in the transcript, saved as a setting - src/lib/clipColour.ts, src/ui/Switch.tsx
- [x] Transcript look - a clock and a line down the time column per paragraph reaching the next time, End of script at the foot, 15px text at line height 1.5, paragraphs 20px and clips 60px apart, selected words one blue band, the selection menu floating above the first selected word
- [x] Voice lane above Audio - the parts recorded over the video (new takes) in green with a wave; the Audio lane shows the videos' sound with the same wave in grey (a drawn stand in until the real waveform is read)
- [x] Demo with five clips of different lengths and transcripts in the test folder, renamed Dummy project, for checking clip by clip
- [x] A click on the timeline's ruler or lanes while playing plays on from the new place, paused it stays paused, and a drag that becomes a range pauses (Sankalp, 5 Dec 2026)
- [x] Add layer at the top of the lane names, with one choice for now, Voice layer: a card like Record new audio picks a microphone with its live level, counts three, records with MediaRecorder, plays it back with Listen, then Record again, Discard or Save (Sankalp, 5 Dec 2026) - src/panels/VoiceCard.tsx
- [x] Save turns the recording into a WAV in the page, POST /api/voice writes it beside the reel in _voice/<reel>/, and add_audio_overlay lays it at the playhead as Voice 1, Voice 2 and so on, green with its wave on the Voice lane, listed by get_project with its file, start and length, and taken off by undo
- [x] Checked in the browser copy with a test tone standing in for the microphone - the menu shows only Voice layer, a 2.9 s recording saved at the playhead, stayed after a reload and Cmd Z took it off; the test recordings were deleted
- [ ] Voice layer with a real microphone, in the browser and in the Mac version (which asks macOS once, NSMicrophoneUsageDescription), and the other Add layer choices once Sankalp picks them
- [x] Simulate menu in the browser copy's top bar (dev only, never in the Mac version) - Simulate transcribing and Simulate audit play the Mac app's whole sequence on the open reel without changing it, Stop simulation ends it - src/lib/simulate.ts (Sankalp, 6 Dec 2026)
- [x] Audit looks reference - dev/audit-looks.html (src/dev/auditLooks.tsx and auditLooks.css), served at /dev/audit-looks.html in the browser copy, plays one audit in a loop in six looks side by side: Now (the blue breathing box), A Caret and scan line, B Karaoke, C Travelling glow, D Margin rail, E Claude cursor. Sankalp picked B, Karaoke: words light up as Claude reads them, a ripple runs through the script for the sound audit, a small moving sound wave sits beside a spot heard again, a green wash when done. Keep the page as the reference for the audit look (Sankalp, 6 Dec 2026)
- [x] Option B, Karaoke, built into the editor in place of the blue breathing box, for Simulate audit and real audits
- [x] Voice layers show their real waveform (src/lib/peaks.ts) and play with the reel; layers that overlap stack in rows of their own; dragging a layer snaps to layer, clip and cut edges, the playhead and 0:00 with a guide line, Option moves it freely (Sankalp, 6 Dec 2026)
- [ ] Waiting cuts in amber with Approve, Claude focus shimmer and the editing lock while Claude edits
- [ ] The selection menu in full - Edit caption, Highlight, Record new audio, Remove new audio and Comment for Claude
- [ ] Every timeline layer - Animation, Filter, Video with thumbnails, Audio with its waveform, Voice and face overlays, Captions and Music, with drag to trim, move and slip
  - [x] Video with thumbnails (6 Dec 2026): each clip block shows a filmstrip of its own part of the video, as in the Mac app; frames as tall as the lane and as wide as the video, more of them differ as you zoom in (times rounded to a power of two step, 1/8 s at the finest, so frames are reused across zooms), they follow trims, reorder and Final view, and only the frames in view and a screen either side load; the clip name sits on a tag over them, the colour code border stays; a still image clip shows its picture; frames come from /api/thumb (ffmpeg, three at a time, skipped when scrolled away) and are kept in <projects folder>/_cache/<reel>/thumbs/ (panels/Filmstrip.tsx)
  - [ ] Still to do from this line: the Animation, Filter and Music lanes and slip. The packaged app needs ffmpeg in /opt/homebrew/bin or /usr/local/bin (or REEL_FFMPEG) for frames, else the blocks stay plain
- [ ] Right click menus on clips and overlays, rename, mute, split overlay and delete

### Phase 3: Preview parity ⏳ PENDING
- [ ] Captions drawn in the preview with the chosen caption style, read from the engine so they match the export
- [ ] Audio overlays, new takes and the music bed playing in the browser with their gains
- [ ] Video look and filters in the preview, approximated in the browser or drawn by the engine, and the title over the reel

### Phase 4: Cards and panels 🚧 IN PROGRESS
- [x] A layer's settings open from the timeline as in the Mac app (src/panels/LayerCard.tsx, Sankalp, 6 Dec 2026): a click that does not move opens the card just above where it was clicked and outlines the block; the click still moves the playhead and a drag still selects a range or moves a voice layer; Escape, the close button or a click anywhere else puts it away. Every control goes through the engine tool the Mac app uses, one undo step each, and the controls grey out while Claude edits, a take is transcribed or a simulation runs
- [x] Clip card, from a clip on the Video or Audio lane: name (rename_clip), its own sound (mute_clip_audio), the title over it (set_clip_title), look (set_clip_look: the reel's, none or a saved look), placement 100 to 200% (set_clip_placement), Voice over (records at the clip's start), Split at the playhead (split_clip), Delete (delete_clip); and for the whole reel the filter with its strength (set_video_filter) and the speed (set_speed)
- [x] Overlay card, from a voice layer or new take on the Voice lane: name, volume to 1000% with steps (update_audio_overlay gain), Match the voice around it (match_overlay_volume), voice or sound effect (not on a new take, where the engine would stop it being a take), bass and treble (update_audio_overlay bass, treble), Its words (transcribe_source), Split at the playhead (split_overlay), Remove (delete_audio_overlay), Comment for Claude (add_comment on its stretch)
- [x] Voice card, from the Audio lane's name: all the voices' volume to 1000% with steps (set_voice_gain), bass and treble (set_voice_eq)
- [x] Captions card, from the Captions lane's name or its words: burned in (set_captions), the hidden stretches with Go there and Show, Hide over the selection or this clip, Show everywhere (hide_captions, show_captions), the 25 styles by kind (set_caption_style preset), font, weight, size, case, italic, letter spacing, colours, outline, shadow, spoken word colour and size, words not spoken yet, spoken words colour, highlighted words, behind you, break lines at cuts, readable on busy footage, keep off face, box, place, words a line, how a line comes in, letters, Reset and Use for new projects
- [x] A layer's length on the timeline is the part of its file that plays (out minus in), so a split or trimmed layer is drawn its own length (overlayLength in types.ts)
- [ ] Still missing from the Mac app's cards: the style tiles drawn by the caption engine (here a name on a dark tile), the behind you word's own font, colour and place, the box padding, the highlighted words' own font and italic, how far the captions may move off a face; the Filters card's tiles of the frame at the playhead (here a menu in the Clip card); Comment for Claude going to the chat at once (waits for Phase 5); muting a clip's sound under a voice over when it is added
- [ ] Animation, text layer and music cards: the App's timeline has no Animation, Filter or Music lanes yet
- [ ] Project card
- [ ] The export card with progress, the Record new audio card with microphones, the rule books modal and the MCP details card

### Phase 5: Chat with Claude 🚧 IN PROGRESS
- [x] Chat laid out as Canvas Studio's - one menu in the message box for the agent (Claude with the signed in email; Codex, Gemini and Cursor hidden until they work), the model by its full name (Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5) and the effort with rising bars; replies marked with the chosen agent's logo; Connected in the header; rule books with a change folder button and Open folder - the conversation is still a sample (Sankalp, 5 Dec 2026)
- [x] Chat tabs as Canvas Studio's - up in the row of reel tabs over the chat, each a conversation with its name (its first message until named), the open one joined to the chat, a close button, New chat (+) opening an empty chat with the message box ready, kept between launches (localStorage); the chat also beside Open a reel, to ask the agent to find a reel (Sankalp, 6 Dec 2026)
- [x] Real accounts - /api/accounts reads ~/.claude.json and every ~/.claude-<name>/.claude.json, read only, emails, organisation and plan only, the same account in two folders once; the agent menu lists Claude on each and the open tab runs on the one picked, shown in the Usage card
- [x] A reel's chat from the Mac app (<name>-chat-history.json beside it) opens in a tab of its own from the clock beside New chat
- [x] The agent can do it all by tool (Sankalp, 6 Dec 2026: "I just tell it in the agent, pick this voice and slice it up until this point and move it"). Already there: voice and audio layers added at a time (add_audio_overlay), moved and trimmed in file seconds (update_audio_overlay start, in, out), split at a time (split_overlay), removed, matched in volume; clips reordered (reorder_clips), trimmed (trim_clip in, out), split at a time (split_clip), moved as a stretch of time (move_range), deleted, renamed, muted; a video put in at a time (insert_clip) or at an index (add_clip); a video in a window (add_face_overlay); text (add_text_layer); every one undoable
- [x] Added to the engine (MacApp/Sources/ReelCore/AgentTools.swift): a clip or an overlay named by what Sankalp calls it in every tool, not only its id: Clip 3 is c3 as both apps label it, a bare 3, #3, first or last its place as the reel plays, its name or its file's name; an overlay by its label, file or place from the left (voice 2); a name that fits two gives the list to pick from
- [x] Added: move_clip (after or before a clip, to an index, or to the clip edge nearest an edit time, one undo step); add_clip at an edit time, after or before a clip, with a label; trim_clip from and to in edit time as the timeline shows it; trim_overlay from and to in edit time (to alone slices a voice up to a point, what is left plays where it did); add_image (png, jpg, heic, webp, gif, tiff) as a clip for a duration at a time, after or before a clip, or as an overlay in a window from a start, made a still video in the projects folder's _stills by ffmpeg (HEIC through sips first); 864 MCP checks pass
- [x] Pointing at things: the page sends what is selected to the server, which writes .app-state.json as the Mac app does (the reel, playhead in edit time, playing, the clip under it, the range, the words with their text, and selectedLayer: the block whose card is open, with what it is in words), app web; a test reel's state goes to the test folder, never the real one; the last app to change wins, and the file goes when the server stops; get_app_state reads it
- [x] Ask Claude: in the transcript's selection menu, on every layer card's head and beside a range on the timeline; it puts a chip in the message box (Clip 3 with its name, the words, the range, a voice layer, Voice, Captions) with a cross to take it out, the message box takes the focus, and the message goes with each chip's words in front of it ([Pointing at: ...]), the chips shown in your bubble; the Mac app has no such button, it sends its screenContext with every message, which the connected chat will do here too
- [x] Drops: videos, images and audio dropped together on the timeline go in at once in drop order, at the clip edge nearest the drop (a line shows where): videos as clips (add_clip), images as 3 s clips (add_image), audio on the Voice lane from the drop time, each sound after the last; a step at a time in the bar; on Open a reel the videos make one reel and the images and audio go in after them (lib/drops.ts)
- [x] What a browser tab can and cannot do: it is never told where a dropped file is, so it sends each file to the server (/api/upload, streamed to disk), which writes it beside the reel in _dropped/<reel>/ (or the projects folder's _dropped before a reel exists) and gives its path, a copy used again for the same name and size; a project file dropped in a tab cannot be opened (Open project does it); the Electron app reads every file where it is (webUtils.getPathForFile) and copies nothing
- [ ] Still needs the chat connected: Claude acting on the chips and on get_app_state by itself, Comment for Claude going to the chat, and a drop said in words ("put this one after clip 2") done by Claude; for now each edit runs from the cards and the timeline, and an agent connected over MCP (Claude Code) can already do every step above
- [ ] Agent gaps left: a drop is one undo step a file, not one for the whole drop; images keep their EXIF rotation unread (a phone photo shot sideways may come in sideways); get_app_state reads one state a folder, so with the Mac app and this app both open the one changed last wins; a test reel's state is read only by an engine on the test folder
- [ ] Sending: the chat is still not connected to Claude (a message gets a short note); Canvas Studio keeps its own chat store, it does not read Claude Code's own session files, so neither does this
- [ ] The chat panel, floating or docked, on the Claude Agent SDK in the server as Canvas Studio does, with the account, model and effort pickers, connected to the engine's tools
- [ ] Files in the chat, the usage row, and saving the app's own chats per project

### Phase 6: Projects and data ⏳ PENDING
- [ ] New project from videos with a file picker, transcription, move, rename and projects saved anywhere on the projects.json list
- [x] Switch from the test folder to the real ~/Movies/Reel Editor - Sankalp asked for it on 6 Dec 2026, so the list is the Mac app's own projects.json; tests still run on the test folder through REEL_EDITOR_HOME
- [x] Open a reel as in the Mac app - the drop area with Choose videos (asks where to save, then create_project) and Open project (a .reel.json saved anywhere, by add_project), the Transcribe new videos switch, then Recent projects newest first with Draft or Live, when opened, Open in a tab, the file and the length; a file dropped on it works in the Electron app; the chat stays on the right so the agent can be asked to find a reel
- [x] The dev copy also lists the test reels (Dummy project) with a Test pill, through a second engine on the test folder, never on the real list; the Electron app lists only the real one
- [ ] The dev copy, started from Claude.app, cannot read reels saved in iCloud Drive, so it lists only those in ~/Movies; the Electron app asks macOS for iCloud Drive once

### Phase 7: The Mac version, compiled from App with Electron 🚧 IN PROGRESS
- [x] electron/main.ts and electron/preload.cjs as in Canvas Studio - the server (server/server.ts, shared with the browser copy's server/index.ts) starts inside the app on a free port of 127.0.0.1, so it runs beside the dev copy on 4600 and 5180, and serves the built interface from dist (Sankalp, 5 Dec 2026)
- [x] npm run build bundles the interface and the main process, npm run dist also builds reel-mcp in release mode and packages release/mac-arm64/Reel Editor.app with the engine in its Resources, with its own bundle id com.sankalpsinha.reeleditor.app and its own data folder, never installed over the Swift app
- [x] The test projects folder stays the default, never ~/Movies/Reel Editor, until Sankalp says so in Phases 6 and 9
- [x] Menus - Reel Editor with App Settings, File with New / Open Project and Show Projects Folder, Edit with Undo and Redo through the engine or the text field, View with Interface Style, Appearance, the layouts, Final View, reload and full screen, Window and Help
- [x] Hidden title bar, the top bar and tab strip move the window, and the window buttons are the app's own (below)
- [x] Checked - opened from release on its own, the same interface in Framer with Dummy project, two words cut and undone through the bundled engine, quit with nothing left running
- [ ] Opening a reel.json from Finder, and Export in the File menu
- [ ] Signing and a DMG, when it is to run on another Mac
- [ ] The Edit menu's Undo by a real keystroke and a click in the menu, tried by hand (checked here through the page's keys only)

### Phase 7b: The window buttons drawn by the app ✅ COMPLETE
- [x] Close, minimise and full screen drawn at 16 by 16, 8 apart, the first 16 from the left and centred on the top bar, the next item 20 after the green one, as in Canvas Studio, since macOS's own cannot be resized and read as squeezed on macOS 27 (Sankalp, 5 Dec 2026) - src/ui/WindowLights.tsx
- [x] Marks on hover, a plus on green with Option, grey in the background until hovered, yellow greyed out and the exit arrows in full screen, in Classic and Framer, light and dark
- [x] Electron - macOS's buttons hidden before the window first shows and again on focus and full screen changes; red closes through the window's close, yellow minimises, green toggles full screen and Option zooms; checked by clicking each one
- [x] Browser copy - the same buttons drawn as decoration
- [x] The Swift app has the same buttons (MacApp/Sources/ReelEditor/WindowLights.swift), checked in a debug build only; the installed app waits for Sankalp's go to rebuild

### Phase 8: Analytics and PostHog Tracking ⏳ PENDING
- [ ] Decide with Sankalp whether a local only app sends events at all; if yes, interface_style_changed with style and scheme, project_opened with project, words_cut with count, export_finished with duration and error_message, each with email and user_id

### Phase 9: Production and switch over ⏳ PENDING
- [ ] Feature parity checked screen by screen against MacApp with window snapshots and browser checks
- [ ] Sankalp approves pointing it at his real projects, then installing the Electron app beside or in place of the Swift app
- [ ] The Swift MacApp kept working until the switch, and its interface retired only after Sankalp says so

---

## ⚠️ Current Status / Known Issues

**Issue**: The preview shows a plain caption line, not the caption styles, and does not play audio overlays or music yet; the timeline toolbar is cut off in the Tall layout
**Fix**: Phases 1 and 3
**Impact**: Edits, cuts, undo and export are complete through the engine; what is seen and heard while playing is simpler than the Mac app
**Files Modified**: App only; MacApp is not touched

---

## 📋 Summary

The Reel Editor app, built the way Canvas Studio is: one folder, App, whose interface is worked on in a browser tab at a localhost URL and is compiled into the Mac app with Electron from the same code (Sankalp, 5 Dec 2026: it is the app, not a web app, and the Mac version is built inside it). The interface is React 19 and Vite; a small Node server runs the Swift app's own engine, reel-mcp, and passes its tools to the interface, so the browser copy edits the same reel.json files with the same tools, undo history and AVFoundation export as the Mac app and as Claude over MCP. Both interface styles from the Mac app are here: Classic, the Mac app's own look, and Framer, Canvas Studio's.

```text
    +----------------------------------------------------------+
    | Browser tab at 127.0.0.1:5180, or the Electron window    |
    +----------------------------------------------------------+
    | React 19 interface, Vite, theme variables                |
    | Classic or Framer, light or dark, from App settings      |
    +----------------------------------------------------------+
                                 |
                                 v
    +----------------------------------------------------------+
    | Node server at 127.0.0.1:4600, server/index.ts           |
    +----------------------------------------------------------+
    | POST /api/tool/<name>  every engine tool                 |
    | GET /api/media  videos with seeking                      |
    | GET /api/events  a project file changed                  |
    | GET and POST /api/settings  style, layout, tabs          |
    +----------------------------------------------------------+
                                 |
                                 v
    +----------------------------------------------------------+
    | Engine: the Swift app's reel-mcp, over stdio             |
    +----------------------------------------------------------+
    | the same 111 tools, undo history and export              |
    | run with REEL_EDITOR_HOME set to the data folder         |
    +----------------------------------------------------------+
                                 |
                                 v
    +----------------------------------------------------------+
    | Projects folder                                          |
    +----------------------------------------------------------+
    | <name>.reel.json files and projects.json,                |
    | the same files the Mac app and Claude edit               |
    +----------------------------------------------------------+
```

## How to run it

```bash
cd ~/Coding\ projects/ReelEditor/App
npm install
npm run dev:web
```

Then open http://127.0.0.1:5180. For the Mac version, npm run app builds and opens it unpackaged, and npm run dist packages release/mac-arm64/Reel Editor.app with a release reel-mcp inside it; it takes a free port of its own, so it runs beside npm run dev:web. The engine is found at MacApp/.build/release/reel-mcp or MacApp/.build/debug/reel-mcp inside App, so run swift build in MacApp first, or set REEL_ENGINE to its path. REEL_EDITOR_HOME sets the projects folder; by default it is ~/Movies/Reel Editor, the Mac app's, and tests set it to the test folder ~/Library/Application Support/Reel Editor Web/projects. The app's own settings, the style, appearance, layout and open tabs, are kept in ~/Library/Application Support/Reel Editor Web/settings.json whichever folder it runs on.

## Files

- server/server.ts - the server: tools, media, events, settings and, in the Mac version, the built interface
- server/index.ts - starts it on 4600 for the browser copy
- electron/main.ts and electron/preload.cjs - the Mac version: the window, menus, window buttons and the bundled engine
- scripts/build-electron.mjs and scripts/build-engine.mjs - bundle the main process, and build reel-mcp for the app
- src/ui/WindowLights.tsx - the close, minimise and full screen buttons
- server/engine.ts - runs reel-mcp and calls its tools over stdio
- src/styles.css - the Classic and Framer theme variables and every component's look
- src/lib/store.ts - the interface state and saved settings
- src/lib/player.ts - plays the kept segments in one video element
- src/lib/time.ts - edit time and output time, as the Swift app counts them
- src/panels - the top bar, tabs, Open a reel page, transcript, preview and timeline
- src/panels/LayerCard.tsx - a timeline layer's settings card: Clip, Overlay, Voice and Captions
- dev/audit-looks.html, src/dev/auditLooks.tsx and auditLooks.css - the audit looks reference page, Option B picked
- src/lib/context.ts - what is selected, sent for get_app_state, and the Ask Claude chips
- src/lib/words.ts - every word of the script in one list, the selection's words, and Cut and Uncut for them
- src/lib/drops.ts - files dropped on the timeline or Open a reel, uploaded from a browser tab, added in drop order
- src/panels/Filmstrip.tsx - the Video lane's frames, loaded for what is in view from /api/thumb
- MacApp/Sources/ReelCore/AgentTools.swift - clips and overlays by name or place, move_clip, trim_overlay, add_image
- src/lib/simulate.ts - the Simulate menu's transcribing and audit sequences
- src/theme/AppSettings.tsx - App settings with Appearance and Interface style

## Why the engine is reused instead of the old web editor's code

The old web reel editor in ContentApp, its reel-tools library and its ffmpeg export, is where the Swift app was ported from, and the Swift app has moved far past it since: caption styles from Subtle, filters, music from a link, new takes, Final view and 111 tools. Running reel-mcp keeps one engine for both apps, so a fix lands in both and the file format can never drift. The old web editor's interface code is still the reference for the React components in Phases 2 to 4.
