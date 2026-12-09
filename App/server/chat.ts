// The chat's Claude (Phase 5; Sankalp, 7 Dec 2026: "Connect the chat"), as the Mac app's DirectChat.swift runs it: the
// claude command line, signed in as Sankalp already is on this Mac (the account a chat tab picks is a Claude Code config
// folder, CLAUDE_CONFIG_DIR), kept running for a chat tab and spoken to in stream-json, with this app's engine (reel-mcp)
// as its only tools. No key is asked for or kept here, and no token is read: the command line signs itself in.
// A message runs one turn: what Claude says and each tool it calls come back to the page as lines of JSON while it
// works, with what it is working on (the engine's focus.json, set by its tools and by set_focus) so the transcript lights
// up. Stop asks the command line to interrupt the turn, as the Agent SDK does, and ends it if it has not stopped in five
// seconds. A tab's Claude starts again when its account, model or effort changes, or when it is left alone for 30 min.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type express from 'express';
import { helperScripts } from './engine';

const SYSTEM_PROMPT = `You are Claude inside Sankalp's Reel Editor app, chatting with him in its Chat panel. You edit his reels only through the reel-editor tools: list_projects, get_project, get_paragraphs, get_words, cut_range, delete_words, add_animation, set_video_look, set_music and the rest. Each message starts with what is on his screen: the project in front, the playhead and what is selected, and the things he pointed at. Times are edit seconds. Read get_project before editing and check it after. Read his rule books with get_rules before an editing pass and follow them.

Cuts wait for his approval in the editor: never pass approved true to cut_range or delete_words, and never call approve_cuts; tell him what you cut and where, so he can approve it. Never export unless he asks. When he asks for a review only, do not edit anything. Answer in a few plain lines, say where in the reel to look, and never use the em dash character. When you talk about a clip, call it clip 5 for the clip the tools call c5, as the app shows it.

You have no shell and no file reader, only these tools: get_project leaves out a long transcript, so read the words with get_words, a page at a time (nextStart gives the next page), which also lists every pause. Where a rule book says to run audit-audio.py, call audit_audio instead. When he asks you to trim or edit, do the whole pass yourself with these tools; do not ask him to run scripts or paste transcripts.

The app shows him live what you work on: the paragraphs your tools touch light up in the transcript with what you are doing. So for a pass through the reel: call get_paragraphs, then go paragraph by paragraph in order, reading each with get_words paragraph n. Use set_focus to show anything else you are doing, such as listening to the voice over or checking the joins. A reel can be made of several videos and voice layers (audio overlays, o1 and on, named Voice 1 and on): get_project lists the voice layers, and get_words gives their words with the clip words, each tagged with where it was heard. When he asks to mute words or a stretch, use mute_range with their times: their sound goes silent but nothing is cut, so the picture stays and the reel keeps its length; muted false unmutes. When he names a sound that is not a word (the zip, a clap, a door, a laugh, a beep, the music drop) or the reel has no words, call find_sounds: it lists the sounds in the clips in edit seconds, each marked speech or sound with its length and loudness, so you find it yourself; never ask him for the times or say you cannot hear the video. Take the one that fits (a zip or a clap is a short sound, not speech), tell him which one and where, then act on it, for example keep it and mute_range the rest around it. When he wants the captions to follow the voice over (or the clips' own speech), use set_caption_source: auto, clips, or voice with a layer; get_project shows captionSource. When he says a voice layer sounds echoey or was recorded in a hall, use reduce_echo on it: gentle first, strong only if he asks for more; off puts the recording back, and its volume is matched for him. When he sends a new message or stops you, do what the new message says.

Three different things put words on the video, and they are never swapped for one another:
- A text layer: free floating words he places over the picture, in the Text lane at the top of the timeline. Add one with add_text_layer (text, start and end in edit seconds or whole true, and its look: font, weight, italic, size, uppercase, letterSpacing, lineHeight, color, strokeWidth and strokeColor for the outline, shadow and shadowColor, box with boxColor, boxOpacity, boxRadius, boxPadX and boxPadY, x across from the frame's centre and y down from the top in frame pixels, maxWidth for the widest line, align, enter and exit). It returns the new layer's id; change it with update_text_layer and that id (only the fields you pass change), and take it away with remove_animation. get_project lists the text layers under animations (kind text) with their ids; read it first to find the one he means. Sizes, x and y are frame pixels, whatever the video's own size: a tall reel's frame is 1080 wide and 1920 tall, a wide one's (get_project size wider than tall) 1920 wide and 1080 tall. So on a wide reel the top is near y 100, the middle y 540 and the bottom near y 980, and the left edge x -960; on a tall reel the bottom is near y 1800.
- The captions: the burned-in subtitles of what is said, made from the transcript (set_captions, set_caption_style, set_caption_position, set_caption_source).
- The title: the single title over a clip or the reel (set_title, set_title_text, set_clip_title).
When he says text, a text layer, words on the video, or a font for some words, he means a text layer: never change the captions or the title for it. Ask him only if it is truly unclear which one he means. The fonts Advercase (the reels' font, which he may spell adverse case) and Inter are always there; list_fonts lists the rest.

open_in_app opens the reel in a tab of this app as soon as your answer ends, even though its result says opened false or REEL_EDITOR_NO_OPEN: that only means the separate Mac app is not started. So when he asks to open a reel, call open_in_app and tell him it is opening here; never tell him opening is switched off. After an export the app shows the new file in Finder by itself when it is written, so you need not call reveal_in_finder for it; reveal_in_finder and open_project_folder do open Finder when he asks. Export with wait true, so you have the file when it is done. Never say an export is still running from an earlier answer: started true only meant it began, so call get_status in the same turn first (a finished one reads state ready, message Exported). An export never stops you editing the reel.

If a tool call fails or does not do what he asked, tell him in plain words what failed and why, and what you can do instead; never quietly switch to another tool or undo your own work to cover it.

When he asks for a caption or other text to paste somewhere, write it inside one fenced code block with no language after the fence.`;

/** The claude command line: where Claude Code installs it, or REEL_CLAUDE. */
export function claudeBinary(): string | null {
  const home = os.homedir();
  const list = [process.env.REEL_CLAUDE, path.join(home, '.local/bin/claude'), path.join(home, '.claude/local/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
  return list.find((p): p is string => !!p && fs.existsSync(p)) ?? null;
}

/** The environment for the account a chat tab runs on: its config folder, and nothing of a Claude Code session this
 *  server may have been started from (as AccountLimits.environment in the Mac app). */
export function claudeEnv(account: string | null): NodeJS.ProcessEnv {
  const home = os.homedir();
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.CLAUDE_CONFIG_DIR;
  for (const k of Object.keys(env)) if (k.startsWith('CLAUDE_CODE_') || k === 'CLAUDECODE' || k === 'CLAUDE_AGENT_SDK_VERSION') delete env[k];
  delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN;
  if (account && account !== 'default' && /^claude-[\w-]+$/.test(account) && fs.existsSync(path.join(home, '.' + account))) env.CLAUDE_CONFIG_DIR = path.join(home, '.' + account);
  env.PATH = `${home}/.local/bin:/opt/homebrew/bin:/usr/local/bin:${env.PATH ?? '/usr/bin:/bin'}`;
  env.HOME = home;
  env.MAX_MCP_OUTPUT_TOKENS ??= '60000'; // a pass reads long pages of words and runs the audio audit
  env.MCP_TOOL_TIMEOUT ??= '1800000';
  return env;
}

// The check run before each engine tool (see chatRoutes): exit 2 turns the call away, its message going to Claude.
const ONE_PROJECT_HOOK = `let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  const own = process.env.REEL_CHAT_PROJECT;
  let call = {};
  try { call = JSON.parse(input).tool_input || {}; } catch { process.exit(0); }
  const named = [call.project, call.reel].filter((v) => typeof v === 'string' && v);
  const other = named.find((v) => v !== own);
  if (own && other) {
    process.stderr.write('This chat belongs to the reel "' + own + '" only, so a call on "' + other + '" was turned away. Work on "' + own + '"; for another reel, Sankalp opens its tab and its own chat.');
    process.exit(2);
  }
  process.exit(0);
});
`;

const MODELS = new Set(['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']);
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);

type Send = (o: Record<string, unknown>) => void;
type Session = {
  key: string; // account, model, effort, projects folder: a change starts a new Claude
  proc: ChildProcessWithoutNullStreams;
  buffer: string;
  exports?: Set<string>; // export calls waiting for their result, by tool_use id
  turn: { send: Send; end: () => void; started: number; steps: number; measure?: (tokens: number) => void; focusTimer?: ReturnType<typeof setInterval>; focusFile?: string; lastFocus?: string } | null;
  stopping?: ReturnType<typeof setTimeout>;
  idle?: ReturnType<typeof setTimeout>;
  stopped?: boolean;
  afterStop?: boolean; // a turn was stopped: anything Claude does before the next message is work he stopped
};

/** Shows an export from the chat in Finder, selected in its folder. The tool result names the file: at once when the export
 *  was waited for, and while it renders when not, so then the file is watched until its size holds still for 3 s. */
function revealExport(content: unknown) {
  const text = Array.isArray(content) ? content.map((c: any) => c?.text ?? '').join('') : String(content ?? '');
  let file: string | undefined, done = false;
  try { const j = JSON.parse(text); const d = j?.data ?? j; file = d?.result?.file ?? d?.file; done = !!d?.result?.file; } catch { file = text.match(/"file"\s*:\s*"([^"]+\.mp4)"/)?.[1]; }
  if (!file) return;
  const reveal = () => spawn('open', ['-R', file!]);
  if (done) { reveal(); return; }
  let last = -1, still = 0;
  const started = Date.now();
  const tick = setInterval(() => {
    const size = fs.existsSync(file!) ? fs.statSync(file!).size : -1;
    still = size > 0 && size === last ? still + 1 : 0; last = size;
    if (still >= 3) { clearInterval(tick); reveal(); }
    else if (Date.now() - started > 15 * 60 * 1000) clearInterval(tick);
  }, 1000);
}

export function chatRoutes(app: express.Express, opts: { engineBin: string; homeFor: (project: string | null) => Promise<string>; fileFor?: (project: string) => Promise<string | null>; usage?: { begin: (tab: string, account: string | null) => (tokens: number) => void } }) {
  const sessions = new Map<string, Session>();
  const promptFile = path.join(os.tmpdir(), `reel-editor-app-system-prompt-${process.pid}.md`);
  fs.writeFileSync(promptFile, SYSTEM_PROMPT);
  // A chat belongs to one project (Sankalp, 9 Dec 2026): a check before each of the engine's tools turns away a call
  // that names another project (its project or reel field), so a chat can never edit another reel by mistake. Claude
  // Code runs it (a PreToolUse hook) with the chat's project in REEL_CHAT_PROJECT; it reads only the call's input.
  const hookFile = path.join(os.tmpdir(), `reel-editor-app-one-project-${process.pid}.cjs`);
  fs.writeFileSync(hookFile, ONE_PROJECT_HOOK);
  const hookSettings = JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'mcp__reel-editor__.*', hooks: [{ type: 'command', command: `"${process.execPath}" "${hookFile}"`, timeout: 10 }] }] } });

  function end(tab: string, s: Session) {
    if (sessions.get(tab) === s) sessions.delete(tab);
    s.stopped = true;
    clearTimeout(s.idle); clearTimeout(s.stopping);
    try { s.proc.kill(); } catch { /* gone */ }
  }

  function start(tab: string, key: string, account: string | null, model: string, effort: string, home: string, project: string | null, file: string | null): Session | string {
    const bin = claudeBinary();
    if (!bin) return 'The claude command line was not found on this Mac. Install Claude Code and sign in, then send again.';
    const mcp = { mcpServers: { 'reel-editor': { command: opts.engineBin, env: { ...helperScripts(), REEL_EDITOR_HOME: home, REEL_EDITOR_NO_OPEN: '1', REEL_EDITOR_FINDER: '1', REEL_MCP_SESSION_NAME: 'Reel Editor app chat' } } } };
    const dir = path.join(home, '_direct');
    fs.mkdirSync(dir, { recursive: true });
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', model,
      '--mcp-config', JSON.stringify(mcp), '--strict-mcp-config', '--allowedTools', 'mcp__reel-editor', '--tools', '',
      '--setting-sources', '', '--no-session-persistence', '--system-prompt-file', promptFile, '--effort', effort];
    // the chat's own project: named in its instructions, and the only one its tools may touch
    if (project) {
      args.push('--append-system-prompt', `This chat belongs to one reel: the project "${project}"${file ? ` (its file: ${file})` : ''}. Work on this reel only: every tool call that takes a project names "${project}". Never read or change another project from this chat; if Sankalp asks about another reel, tell him to open that reel's tab, where it has its own chat.`,
        '--settings', hookSettings);
    }
    const env = claudeEnv(account);
    if (project) env.REEL_CHAT_PROJECT = project;
    const proc = spawn(bin, args, { cwd: dir, env, stdio: ['pipe', 'pipe', 'pipe'] });
    const s: Session = { key, proc, buffer: '', turn: null };
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d: string) => {
      s.buffer += d;
      let nl: number;
      while ((nl = s.buffer.indexOf('\n')) >= 0) {
        const line = s.buffer.slice(0, nl); s.buffer = s.buffer.slice(nl + 1);
        try { handle(s, JSON.parse(line)); } catch { /* not a line of JSON */ }
      }
    });
    proc.stderr.on('data', () => { /* the command line's own log */ });
    proc.on('exit', () => {
      if (s.turn) { finish(s, { ok: false, error: s.stopped ? 'Stopped.' : 'Claude stopped. Your next message starts it again.' }); }
      if (sessions.get(tab) === s) sessions.delete(tab);
    });
    proc.on('error', () => { if (s.turn) finish(s, { ok: false, error: 'Could not start Claude.' }); });
    sessions.set(tab, s);
    return s;
  }

  // What Claude is on, from the engine's focus file, sent as it changes while the turn runs.
  function watchFocus(s: Session, file: string) {
    if (!s.turn) return;
    s.turn.focusFile = file;
    s.turn.focusTimer = setInterval(() => {
      if (!s.turn) return;
      let raw = '';
      try { raw = fs.readFileSync(file, 'utf8'); } catch { /* none yet */ }
      if (raw === s.turn.lastFocus) return;
      s.turn.lastFocus = raw;
      try {
        const f = raw ? JSON.parse(raw) : null;
        // only what this turn's tools wrote: a focus left from before (another client's, or a stopped turn's) is not this
        const fresh = f && Number(f.t ?? 0) * 1000 >= s.turn.started - 1000 && Date.now() / 1000 - Number(f.t ?? 0) < 90;
        s.turn.send({ type: 'focus', focus: fresh ? { action: String(f.action), start: Number(f.start), end: Number(f.end) } : null });
      } catch { /* written halfway */ }
    }, 400);
  }

  function finish(s: Session, o: Record<string, unknown>) {
    const t = s.turn;
    if (!t) return;
    s.turn = null;
    clearInterval(t.focusTimer); clearTimeout(s.stopping); s.stopping = undefined;
    if (t.focusFile) { try { fs.rmSync(t.focusFile, { force: true }); } catch { /* gone */ } } // the turn is over: nothing is worked on
    t.send({ type: 'focus', focus: null });
    t.measure?.(Number(o.tokens) || 0); // the Usage card's share: the 5 hour limit read again now (usage.ts)
    t.send({ type: 'done', ms: Date.now() - t.started, steps: t.steps, ...o });
    t.end();
    clearTimeout(s.idle);
    s.idle = setTimeout(() => { for (const [k, v] of sessions) if (v === s) end(k, s); }, 30 * 60 * 1000);
  }

  function handle(s: Session, o: any) {
    const t = s.turn;
    // Stop pressed before Claude had picked up the message ends an empty turn, and Claude then runs the message with no
    // one listening: whatever it does after a stop and before the next message ends it (the next message starts a new one).
    if (!t && s.afterStop && (o.type === 'assistant' || o.type === 'user')) { for (const [k, v] of sessions) if (v === s) end(k, s); return; }
    if (o.type === 'assistant' && t) {
      const id = o.message?.id ?? null;
      for (const c of o.message?.content ?? []) {
        if (c.type === 'text' && c.text) t.send({ type: 'text', id, text: c.text });
        else if (c.type === 'tool_use' && c.name) { if (c.name === 'mcp__reel-editor__export') (s.exports ??= new Set()).add(c.id); t.steps++; t.send({ type: 'tool', tool: String(c.name).replace(/^mcp__reel-editor__/, ''), input: c.input ?? {} }); }
      }
    } else if (o.type === 'user') {
      // An export from the chat ends with the new MP4 shown in Finder, as the Export button does (Sankalp, 9 Dec 2026)
      for (const c of o.message?.content ?? []) if (c.type === 'tool_result' && s.exports?.delete(c.tool_use_id)) revealExport(c.content);
    } else if (o.type === 'result' && t) {
      const stopped = !!s.stopping;
      s.afterStop = stopped;
      finish(s, { ok: !o.is_error || stopped, stopped, error: o.is_error && !stopped ? String(o.result ?? 'Claude stopped with an error') : undefined, cost: typeof o.total_cost_usd === 'number' ? o.total_cost_usd : undefined,
        tokens: (o.usage?.input_tokens ?? 0) + (o.usage?.cache_creation_input_tokens ?? 0) + (o.usage?.output_tokens ?? 0) });
    }
  }

  // One message: the turn's lines come back as it runs, ending with done.
  app.post('/api/chat/send', async (req, res) => {
    const b = req.body ?? {};
    const tab = String(b.tab ?? ''), text = String(b.text ?? '').trim();
    const model = MODELS.has(b.model) ? b.model : 'claude-sonnet-5-5', effort = EFFORTS.has(b.effort) ? b.effort : 'medium';
    const account = typeof b.account === 'string' ? b.account : null, project = typeof b.project === 'string' && b.project ? b.project : null;
    if (!tab || !text) { res.status(400).json({ ok: false, error: 'tab and text are needed' }); return; }
    res.setHeader('Content-Type', 'application/x-ndjson');
    res.setHeader('Cache-Control', 'no-cache');
    const send: Send = (o) => { if (!res.writableEnded) res.write(JSON.stringify(o) + '\n'); };
    const home = await opts.homeFor(project);
    // the project is part of the key: a chat's Claude never carries on in another project
    const key = `${account ?? 'default'}|${model}|${effort}|${home}|${project ?? ''}`;
    let s = sessions.get(tab);
    if (s?.turn) { send({ type: 'done', ok: false, error: 'Claude is still working on the last message. Stop it first.' }); res.end(); return; }
    if (s && s.key !== key) { end(tab, s); s = undefined; }
    if (!s) {
      const made = start(tab, key, account, model, effort, home, project, project ? await opts.fileFor?.(project) ?? null : null);
      if (typeof made === 'string') { send({ type: 'done', ok: false, error: made }); res.end(); return; }
      s = made;
    }
    clearTimeout(s.idle);
    s.afterStop = false;
    s.turn = { send, end: () => res.end(), started: Date.now(), steps: 0, measure: opts.usage?.begin(tab, account) };
    if (project) watchFocus(s, path.join(home, '_cache', project, 'focus.json'));
    s.proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n');
    send({ type: 'started' });
  });

  // Stop: the turn is interrupted and the conversation kept; ended if it has not stopped in five seconds.
  app.post('/api/chat/stop', (req, res) => {
    const tab = String(req.body?.tab ?? '');
    const s = sessions.get(tab);
    if (!s?.turn) { res.json({ ok: true, idle: true }); return; }
    s.proc.stdin.write(JSON.stringify({ type: 'control_request', request_id: 'stop-' + Date.now().toString(36), request: { subtype: 'interrupt' } }) + '\n');
    s.stopping = setTimeout(() => { if (s.turn) { finish(s, { ok: false, stopped: true, error: 'Claude did not stop in time, so it was ended. Your next message starts a new one.' }); end(tab, s); } }, 5000);
    res.json({ ok: true });
  });

  // A chat tab closed, or New chat over it: its Claude ends.
  app.post('/api/chat/close', (req, res) => {
    const tab = String(req.body?.tab ?? '');
    const s = sessions.get(tab);
    if (s) end(tab, s);
    res.json({ ok: true });
  });

  return { close: () => { for (const [k, s] of sessions) end(k, s); try { fs.rmSync(promptFile, { force: true }); fs.rmSync(hookFile, { force: true }); } catch { /* gone */ } } };
}
