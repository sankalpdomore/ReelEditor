# CLAUDE.md: Reel Editor for Mac

## Tables in Terminal Replies: Never Let Them Break

Sankalp reads replies in a Claude Code terminal that is often narrow (a split pane or a half-width window). A markdown table wider than the terminal does not wrap: Claude Code falls back to a stacked "Header: value" list per row, which reads as a broken table. Shortening the cells alone did not fix it (25 Nov 2026: "table broke", "table breaking, wrap text so it can come based on width in terminal", "breaking again, redo better").

**This rule is for the terminal only. In the Claude desktop app, use normal markdown tables.** When the session runs in the Claude app (the Code tab, where the environment note says "running inside the Claude desktop app"), the chat renders markdown tables properly and the text-box tables below come out broken (4 Dec 2026: "table broke", then "render normally in chat here, we're in claude app not claude code"). So in the app, write a plain markdown table; in a Claude Code terminal, follow the text-box rules below.

**Claude cannot see the terminal's width.** Its shell has no terminal attached: `$COLUMNS` reads 0 and `tput cols` falls back to 80, whatever the real width is. So never trust those numbers and never assume a wide screen. Assume about 64 columns unless Sankalp says his width.

**How to draw a table so it never breaks:**

- Draw it as a plain text box inside a code block (`+---+` borders, `|` between cells, `=` under the header), not as a markdown table. A code block keeps its layout at any width.
- Open the code block as ```` ```text ````, never a bare ```` ``` ````. A bare fence lets the terminal guess a language and colour the table blue (26 Nov 2026: "why the table in terminal is in blue color?"); marking it plain text keeps it in the normal text colour.
- Keep the whole table at most 64 characters wide, borders included. Give each column a fixed width and wrap long cells onto extra lines inside the same row.
- Generate it with a short Python script (`textwrap.wrap` per cell, `ljust` to the column width), never by hand, so every border lines up exactly.
- Put a border line between every row, so a row that wraps onto two lines still reads as one row.
- Write statuses as a few plain words (In progress, Waiting, Done). Do not put emojis or block characters (█ ░ ✅ 🚧) in the cells: they take two columns in many terminals and push the borders out of line. Use `#` and `.` for usage bars.
- Keep a markdown table only for something tiny (two or three short columns, every cell a few characters) that is certain to fit.

---

## What this is

Reel Editor for Mac is Sankalp's native Mac video editor for his talking head and job lead reels (SwiftUI and AVFoundation), with an MCP server inside it, `reel-mcp`, so Claude or any agent edits the same projects through tools. It began as `tools/reel-editor-mac` inside the ContentApp repo and was detached into this repo on 1 Nov 2026; the copy in ContentApp is frozen as it was that day, so every change happens here. `README.md` explains how the app works in detail, and `WIP-README-Reel-Editor-Mac-App.md` is the PRD with the checklist of what is done and what is open.

## Build, run and test

- `./build.sh` builds in release mode, signs, installs to `~/Applications/Reel Editor.app` and opens it. After a fix, always install with `./build.sh` so the app opens again, never `--no-open`: installing quits the running app (Sankalp, 6 Nov 2026). Quit the running app first (`osascript -e 'quit app "Reel Editor"'`).
- `swift build` builds debug binaries in `.build/debug` for quick checks.
- `python3 tests/mcp_test.py .build/debug/reel-mcp <scratch folder>` runs the MCP suite (825 checks) against a fresh projects folder in the scratch folder, with the media in `tests/media`. Run it after any change to `Sources/ReelCore` or `Sources/ReelMCP`, and add checks for new tools.
- After a visual change, check it in a window snapshot: `REEL_EDITOR_SNAPSHOT=<file.png> .build/debug/ReelEditor` writes the window every few seconds and keeps the app in the background so it never takes the keyboard. `REEL_EDITOR_FLOAT` (captions, voice and filters too), `REEL_EDITOR_SEEK`, `REEL_EDITOR_APP_SETTINGS`, `REEL_EDITOR_SELECT`, `REEL_EDITOR_MCP`, `REEL_EDITOR_OPEN_MENU`, `REEL_EDITOR_DIRECT_SAY`, `REEL_EDITOR_RULES`, `REEL_EDITOR_TAKE_WAITING`, `REEL_EDITOR_OVERLAY_COMMENT`, `REEL_EDITOR_SLIP`, `REEL_EDITOR_ATTACH` and `REEL_EDITOR_WINDOW` open a state at launch (README, Look). Report what was seen, and name what a snapshot cannot show (drags, pinch, motion) for Sankalp to try.
- Never point tests or snapshots at Sankalp's real projects: set `REEL_EDITOR_HOME` to a scratch folder. The debug binary keeps its settings in the `ReelEditor` defaults domain, apart from the installed app's `com.sankalpsinha.reeleditor`: open a scratch project in a snapshot with `defaults write ReelEditor openTabs -array <name>` and `frontTab <name>`, never by changing the installed app's. His projects are on the list in `~/Movies/Reel Editor/projects.json`, each one a `<name>.reel.json` file that may be saved anywhere.

## Design rules

The app uses the ContentApp web app's design language, not stock macOS (Sankalp, 31 Oct 2026), ported in `Sources/ReelEditor/Design.swift`. Read and follow `/Users/sankalpsinha/Coding projects/NextDoorCompanyCode/DESIGN.md` for any interface work, applied here as:

- Reuse the components in `Design.swift` (pills, `SegmentTabs`, `InsetCard`, `Field`, `ValueSlider`, `Dropdown`, `CardChrome` and the rest) before writing a new one, and add a variant there rather than restyling at the call site.
- Spacing in multiples of 4, Inter at 14 by default, the grey stops #111 to #eee from `Ink`, every resting border #ddd, each nested box 4 points less rounded than the one around it.
- Icons are Phosphor only: `Icon("name")` as the web's `ph-bold ph-name`; run `./phosphor-codes.sh` after naming a new icon. No SF Symbols in the interface, except inside the system's own right click menus.
- Cards, menus and panels open inside the window, right aligned to what opened them, spring open and closed with `Animation.cardOpen` and `.cardClose`, and cast their shadow on their shape only.
- Red is kept for cuts on the timeline.

## Writing rules

- Never use the em dash character anywhere: code comments, docs, commit messages or interface text. Use a period, comma, colon or hyphen, or rewrite the sentence. Check new text for it before finishing.
- Docs follow `/Users/sankalpsinha/Coding projects/NextDoorCompanyCode/DOCUMENTATION-STRUCTURE.md`: the checklist with numbered phases at the top, one line per task, the Analytics phase and then the Production phase last, ASCII diagrams generated by a script, and never hand-wrapped prose in new markdown.
- Commit messages follow `/Users/sankalpsinha/Coding projects/NextDoorCompanyCode/README-Commands-Give-Commit-Message.md`: base the message on the full diff, and keep it free of parentheses, quotes, slashes, exclamation marks and the other characters that file lists. Commit or push only when Sankalp asks, and only in this repo.
- Durable decisions go in this file, `README.md` or the PRD, not in Claude Code's cross-session memory.

## Working with the background agent

Small interface tweaks (one element at a time, checked in the browser) are made directly in the session Sankalp is talking to. Bigger tasks (a whole phase of the WebApp plan, a new feature across files, packaging) go to the background agent "💻 MacBook / Support / ReelEditor", the one in the ReelEditor folder, through LiveAssistant's `send_to_agent` with a full brief: the goal, the files, what done looks like and these rules (Sankalp, 5 Dec 2026). Its reply comes back as a message; check its work before reporting it done.

## Screenshots

When Sankalp pastes a screenshot path that does not exist, the tilde characters of the iCloud folder were dropped: the real folder is `/Users/sankalpsinha/Library/Mobile Documents/com~apple~CloudDocs/Ongoing projects/Screenshots/`. Find the file there with a case-insensitive name match on the time in its name, then read it.

## Browser vs Computer Use

**For all browser-based work, use the Aside browser installed on this system (the `mcp__aside__*` tools), unless Sankalp says otherwise or the SOP in the relevant document names a different browser.**

When performing web-based tasks (testing the app on localhost, checking a live site, or any browser workflow), **always use the Aside browser tools** (`mcp__aside__*`), never use computer-use tools for these. Computer-use is only appropriate for native desktop apps that have no browser equivalent.
