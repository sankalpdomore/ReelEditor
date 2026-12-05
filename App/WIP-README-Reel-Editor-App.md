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
- [ ] Waiting cuts in amber with Approve, Claude focus shimmer and the editing lock while Claude edits
- [ ] The selection menu in full - Edit caption, Highlight, Record new audio, Remove new audio and Comment for Claude
- [ ] Every timeline layer - Animation, Filter, Video with thumbnails, Audio with its waveform, Voice and face overlays, Captions and Music, with drag to trim, move and slip
- [ ] Right click menus on clips and overlays, rename, mute, split overlay and delete

### Phase 3: Preview parity ⏳ PENDING
- [ ] Captions drawn in the preview with the chosen caption style, read from the engine so they match the export
- [ ] Audio overlays, new takes and the music bed playing in the browser with their gains
- [ ] Video look and filters in the preview, approximated in the browser or drawn by the engine, and the title over the reel

### Phase 4: Cards and panels ⏳ PENDING
- [ ] Floating cards for Project, Captions with the style gallery, Voice, Filters, Clip, Overlay and Animation, opening where the Mac app opens them
- [ ] The export card with progress, the Record new audio card with microphones, the rule books modal and the MCP details card

### Phase 5: Chat with Claude ⏳ PENDING
- [x] Chat laid out as Canvas Studio's - one menu in the message box for the agent (Claude with the signed in email; Codex, Gemini and Cursor hidden until they work), the model by its full name (Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5) and the effort with rising bars; replies marked with the chosen agent's logo; Connected in the header; rule books with a change folder button and Open folder - the conversation is still a sample (Sankalp, 5 Dec 2026)
- [ ] The chat panel, floating or docked, on the Claude Agent SDK in the server as Canvas Studio does, with the account, model and effort pickers, connected to the engine's tools
- [ ] Files in the chat, the usage row and the chat history per project

### Phase 6: Projects and data ⏳ PENDING
- [ ] New project from videos with a file picker, transcription, move, rename and projects saved anywhere on the projects.json list
- [ ] Switch from the test folder to the real ~/Movies/Reel Editor only when Sankalp says so

### Phase 7: The Mac version, compiled from App with Electron ⏳ PENDING
- [ ] electron/main.ts and preload as in Canvas Studio, the server started inside the app, the window with its own title bar and traffic lights
- [ ] npm run build and npm run dist package it, with a release build of reel-mcp bundled in the app
- [ ] Menus as in the Swift app, View then Interface Style and Appearance included, and opening a reel.json from Finder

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

Then open http://127.0.0.1:5180. The engine is found at MacApp/.build/release/reel-mcp or MacApp/.build/debug/reel-mcp inside App, so run swift build in MacApp first, or set REEL_ENGINE to its path. REEL_EDITOR_HOME sets the projects folder; by default it is ~/Library/Application Support/Reel Editor Web/projects, never Sankalp's real ~/Movies/Reel Editor. The app's own settings, the style, appearance, layout and open tabs, are kept in settings.json next to that folder.

## Files

- server/index.ts - the server: tools, media, events and settings
- server/engine.ts - runs reel-mcp and calls its tools over stdio
- src/styles.css - the Classic and Framer theme variables and every component's look
- src/lib/store.ts - the interface state and saved settings
- src/lib/player.ts - plays the kept segments in one video element
- src/lib/time.ts - edit time and output time, as the Swift app counts them
- src/panels - the top bar, tabs, Open a reel page, transcript, preview and timeline
- src/theme/AppSettings.tsx - App settings with Appearance and Interface style

## Why the engine is reused instead of the old web editor's code

The old web reel editor in ContentApp, its reel-tools library and its ffmpeg export, is where the Swift app was ported from, and the Swift app has moved far past it since: caption styles from Subtle, filters, music from a link, new takes, Final view and 111 tools. Running reel-mcp keeps one engine for both apps, so a fix lands in both and the file format can never drift. The old web editor's interface code is still the reference for the React components in Phases 2 to 4.
