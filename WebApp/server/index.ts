// The browser copy's server, on 127.0.0.1:4600 (Canvas Studio keeps 4545, 4560 and 4570). It runs the engine (engine.ts)
// and gives the interface four things: every engine tool at POST /api/tool/<name>, the video and audio files at
// /api/media with seeking (range requests), a stream of changes at /api/events whenever a project file changes on disk
// (an edit here, in the Mac app or by Claude over MCP), and the app's own settings at /api/settings.
// The projects folder is REEL_EDITOR_HOME, by default a test folder apart from Sankalp's real projects in
// ~/Movies/Reel Editor until he says otherwise.
import express from 'express';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { Engine } from './engine';

const PORT = Number(process.env.REEL_WEB_PORT ?? 4600);
const HOME = process.env.REEL_EDITOR_HOME ?? path.join(os.homedir(), 'Library/Application Support/Reel Editor Web/projects');
const SETTINGS = path.join(path.dirname(HOME), 'settings.json');
fs.mkdirSync(HOME, { recursive: true });

const engine = new Engine(Engine.findBinary(), HOME);
const app = express();
app.use(express.json({ limit: '20mb' }));

// Every engine tool, by its MCP name, with its arguments as the JSON body.
app.post('/api/tool/:name', async (req, res) => {
  try {
    const r = await engine.call(req.params.name, req.body ?? {});
    res.status(r.ok ? 200 : 400).json(r);
  } catch (e) {
    res.status(500).json({ ok: false, data: String((e as Error).message) });
  }
});

app.get('/api/tools', async (_req, res) => { res.json(await engine.tools()); });

// The Claude account signed in on this Mac (Claude Code's ~/.claude.json), so the chat can name the account it runs
// on. Only the email and the plan's name leave the file, and only to this local page.
app.get('/api/account', (_req, res) => {
  try {
    const a = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8')).oauthAccount ?? {};
    const raw = String(a.organizationType || a.seatTier || '').replace(/^claude_/, '').replace(/_/g, ' ');
    res.json({ email: a.emailAddress ?? null, plan: raw ? raw.replace(/^\w/, (c: string) => c.toUpperCase()) : null });
  } catch { res.json({ email: null, plan: null }); }
});

app.get('/api/info', (_req, res) => { res.json({ home: HOME, engine: Engine.findBinary() }); });

// A video or audio file a project uses, served with range requests so the player can seek. Local only, and only media.
const MEDIA = /\.(mp4|mov|m4v|m4a|mp3|wav|aac|caf|aiff?)$/i;
app.get('/api/media', (req, res) => {
  const file = String(req.query.path ?? '');
  if (!path.isAbsolute(file) || !MEDIA.test(file) || !fs.existsSync(file)) { res.status(404).end(); return; }
  res.sendFile(file, { acceptRanges: true, dotfiles: 'allow' });
});

// The app's own settings (interface style, appearance, layouts), kept beside the projects folder so they last.
function readSettings(): Record<string, unknown> {
  try { return JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch { return {}; }
}
app.get('/api/settings', (_req, res) => { res.json(readSettings()); });
app.post('/api/settings', (req, res) => {
  const next = { ...readSettings(), ...(req.body ?? {}) };
  fs.writeFileSync(SETTINGS, JSON.stringify(next, null, 2));
  res.json(next);
});

// Changes as they happen: a project file written by anyone sends its name, so an open tab reloads it.
const clients = new Set<express.Response>();
app.get('/api/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write(': hello\n\n');
  clients.add(res);
  req.on('close', () => clients.delete(res));
});
const timers = new Map<string, NodeJS.Timeout>();
fs.watch(HOME, (_event, file) => {
  if (!file || !file.endsWith('.reel.json')) return;
  const name = file.replace(/\.reel\.json$/, '');
  clearTimeout(timers.get(name));
  timers.set(name, setTimeout(() => {
    for (const c of clients) c.write(`data: ${JSON.stringify({ project: name })}\n\n`);
  }, 120));
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Reel Editor web server on http://127.0.0.1:${PORT}, projects in ${HOME}`);
});
process.on('SIGINT', () => { engine.stop(); process.exit(0); });
process.on('SIGTERM', () => { engine.stop(); process.exit(0); });
