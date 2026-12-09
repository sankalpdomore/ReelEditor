// The app's server, as one function so it runs two ways: on its own for the browser copy (server/index.ts, on
// 127.0.0.1:4600 beside Vite on 5180) and inside the Electron app (electron/main.ts, on a free port of its own, serving
// the built interface from dist too). It runs the engine (engine.ts) and gives the interface four things: every engine
// tool at POST /api/tool/<name>, the video and audio files at /api/media with seeking (range requests), a stream of
// changes at /api/events whenever a project file changes on disk (an edit here, in the Mac app or by Claude over MCP),
// and the app's own settings at /api/settings.
// The projects folder is home: the Reel Editor folder in Movies, the same as the Mac app's, so both show the same list
// of projects, wherever each one's file is saved (Sankalp, 5 Dec 2026). REEL_EDITOR_HOME points it at another folder,
// such as TEST_HOME for tests, which never touch the real projects.
import express from 'express';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Engine } from './engine';
import { chatRoutes, claudeEnv, claudeBinary } from './chat';
import { usageRoutes } from './usage';

export const HOME = path.join(os.homedir(), 'Movies/Reel Editor');
const APP_SUPPORT = path.join(os.homedir(), 'Library/Application Support/Reel Editor Web');
export const TEST_HOME = path.join(APP_SUPPORT, 'projects');

// What the Finder windows for Open project, Choose videos and Save the project ask for. A pick gives the chosen
// paths, none when it is cancelled.
export type PickRequest =
  | { kind: 'project'; folder?: string }
  | { kind: 'videos'; folder?: string }
  | { kind: 'sound'; folder?: string } // a voice or any sound for the Voice lane: audio files, or a video for its sound
  | { kind: 'save'; folder?: string; name: string };
export type Picker = (req: PickRequest) => Promise<string[]>;

// The Finder windows of the browser copy: AppleScript's choose file, from the server on this Mac.
const osaPicker: Picker = (req) => new Promise((resolve) => {
  const q = (t: string) => '"' + t.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  const at = req.folder && fs.existsSync(req.folder) ? ` default location (POSIX file ${q(req.folder)})` : '';
  const script = req.kind === 'save'
    ? `POSIX path of (choose file name with prompt ${q('Save the project. It is one file holding every edit; the video stays where it is.')} default name ${q(req.name)}${at})`
    : req.kind === 'sound'
      ? `set fs to choose file with prompt ${q('Choose a voice recording or other sound, or a video to take its sound. It is only read, never changed.')} of type {"public.audio", "public.movie"} with multiple selections allowed${at}\nset out to ""\nrepeat with f in fs\nset out to out & POSIX path of f & linefeed\nend repeat\nout`
    : req.kind === 'project'
      ? `POSIX path of (choose file with prompt ${q('Choose a Reel Editor project file (.reel.json).')} of type {"public.json"}${at})`
      : `set fs to choose file with prompt ${q('Choose one video, or several for one reel. They are only read, never changed.')} of type {"public.movie"} with multiple selections allowed${at}\nset out to ""\nrepeat with f in fs\nset out to out & POSIX path of f & linefeed\nend repeat\nout`;
  execFile('osascript', ['-e', 'activate', '-e', script], (err, stdout) => {
    resolve(err ? [] : stdout.split('\n').map((l) => l.trim()).filter(Boolean));
  });
});

export type ServerOptions = {
  port: number; // 0 takes any free port
  home?: string; // the projects folder; REEL_EDITOR_HOME, else the test folder
  engine?: string; // the reel-mcp binary; Engine.findBinary() when left out
  staticDir?: string | null; // the built interface (dist) to serve at /, for the Electron app
  pick?: Picker; // the Finder windows; the Electron app gives its own, attached to its window
  testHome?: string | null; // the browser copy also lists the test reels kept here, marked test, with an engine of their own
  devDir?: string | null; // reel files kept in the repo for testing (App/dev, Dummy project), put on the test list at start
};

export async function startServer(opts: ServerOptions): Promise<{ port: number; home: string; close: () => void }> {
  const home = opts.home ?? (process.env.REEL_EDITOR_HOME || HOME);
  // the app's own settings stay in its own folder whichever projects folder it runs on
  const settingsFile = path.join(APP_SUPPORT, 'settings.json');
  fs.mkdirSync(APP_SUPPORT, { recursive: true });
  const pick = opts.pick ?? osaPicker;
  const engineBin = opts.engine ?? Engine.findBinary();
  fs.mkdirSync(home, { recursive: true });

  const engine = new Engine(engineBin, home);
  // The browser copy's test reels (Dummy project and the like, for reviewing the interface), in a folder apart with an
  // engine of their own, so they never go on the real list: a call naming one of them goes to that engine.
  const testHome = opts.testHome && path.resolve(opts.testHome) !== path.resolve(home) ? opts.testHome : null;
  if (testHome) fs.mkdirSync(testHome, { recursive: true });
  const testEngine = testHome ? new Engine(engineBin, testHome) : null;
  let testNames = new Set<string>();
  // The repo's own test reels (App/dev/*.reel.json) go on the test engine's list, so a fresh copy of the repo has them
  // too; a reel already there is left as it is.
  let devAdded: Promise<void> | null = null;
  const addDevReels = () => (devAdded ??= (async () => {
    if (!testEngine || !opts.devDir || !fs.existsSync(opts.devDir)) return;
    const listed = await testEngine.call('list_projects', {}).catch(() => ({ ok: false, data: null }));
    const files = new Set((listed.ok ? listed.data.projects ?? [] : []).map((p: Listed) => p.file));
    for (const f of fs.readdirSync(opts.devDir).filter((x) => x.endsWith('.reel.json'))) {
      const file = path.join(opts.devDir, f);
      if (!files.has(file)) await testEngine.call('add_project', { path: file }).catch(() => null);
    }
  })());
  type Listed = { name: string; file?: string; test?: boolean };
  // Every project on the list, then the test reels; a test reel whose name is on the real list stays hidden.
  async function listAll(): Promise<{ ok: boolean; data: any }> {
    const r = await engine.call('list_projects', {});
    if (!r.ok || !testEngine) return r;
    await addDevReels();
    const t = await testEngine.call('list_projects', {}).catch(() => ({ ok: false, data: null }));
    const real = new Set((r.data.projects ?? []).map((p: Listed) => p.name));
    const tests = t.ok ? (t.data.projects ?? []).filter((p: Listed) => !real.has(p.name)).map((p: Listed) => ({ ...p, test: true })) : [];
    testNames = new Set(tests.map((p: Listed) => p.name));
    return { ok: true, data: { ...r.data, projects: [...r.data.projects, ...tests] } };
  }
  const engineFor = async (project: unknown) => {
    if (!testEngine || typeof project !== 'string' || !project) return engine;
    if (!testNames.has(project)) await listAll();
    return testNames.has(project) ? testEngine : engine;
  };
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  // The engine's caption fonts (MacApp/Resources/Fonts, beside reel-mcp in the Electron app's Resources), the same files
  // the export draws with, for the page's caption previews (src/captionFonts.css, Sankalp, 7 Dec 2026).
  const fontDirs = [path.resolve(import.meta.dirname, '../MacApp/Resources/Fonts'), path.join((process as { resourcesPath?: string }).resourcesPath ?? '/nonexistent', 'Fonts')];
  app.get('/api/fonts/:file', (req, res) => {
    const f = path.basename(req.params.file);
    const dir = /\.(ttf|otf)$/i.test(f) ? fontDirs.find((d) => fs.existsSync(path.join(d, f))) : undefined;
    if (!dir) { res.status(404).end(); return; }
    res.setHeader('Cache-Control', 'max-age=86400');
    res.sendFile(path.join(dir, f));
  });

  // The chat's Claude (chat.ts), on the projects folder of the reel in front: a test reel's is the test folder.
  const usage = usageRoutes(app, { env: claudeEnv, bin: claudeBinary, dir: APP_SUPPORT });
  const fileFor = async (project: string) => { const l = await listAll().catch(() => null); return (l?.data?.projects ?? []).find((p: { name: string; file?: string }) => p.name === project)?.file ?? null; };
  const chat = chatRoutes(app, { engineBin, usage, fileFor, homeFor: async (project) => (project && testEngine && (await engineFor(project)) === testEngine ? testHome! : home) });

  // Every engine tool, by its MCP name, with its arguments as the JSON body.
  app.post('/api/tool/:name', async (req, res) => {
    try {
      const r = await (await engineFor(req.body?.project)).call(req.params.name, req.body ?? {});
      res.status(r.ok ? 200 : 400).json(r);
    } catch (e) {
      res.status(500).json({ ok: false, data: String((e as Error).message) });
    }
  });

  app.get('/api/tools', async (_req, res) => { res.json(await engine.tools()); });

  // A voice recorded in the app (Add layer, Voice layer): the page sends it as a WAV, which the engine reads as it is,
  // and it is written beside the reel in _voice/<reel>/ under a name made here, never one from the page. The page then
  // lays it on the reel with add_audio_overlay.
  app.post('/api/voice', express.raw({ type: 'audio/wav', limit: '200mb' }), async (req, res) => {
    try {
      const project = String(req.query.project ?? '');
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || body.length < 44 || body.toString('ascii', 0, 4) !== 'RIFF' || body.toString('ascii', 8, 12) !== 'WAVE') {
        res.status(400).json({ ok: false, data: 'Not a WAV recording' }); return;
      }
      const list = await listAll();
      const reel = (list.data?.projects ?? []).find((p: { name: string; file: string }) => p.name === project);
      if (!reel) { res.status(404).json({ ok: false, data: `No reel named ${project}` }); return; }
      const dir = path.join(path.dirname(reel.file), '_voice', project);
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `voice-${new Date().toISOString().replace(/[:.]/g, '-')}.wav`);
      fs.writeFileSync(file, body);
      res.json({ ok: true, data: { path: file } });
    } catch (e) {
      res.status(500).json({ ok: false, data: String((e as Error).message) });
    }
  });

  // A file dropped on the timeline or on Open a reel in a browser tab, which cannot tell where the file is on this Mac
  // (Sankalp, 6 Dec 2026): the page sends its bytes and it is written beside the reel in _dropped/<reel>/, or in the
  // projects folder's _dropped when no reel is open, under its own name made safe. A file of that name and size already
  // there is used again. The Electron app knows the path (webUtils.getPathForFile) and never uploads.
  app.post('/api/upload', async (req, res) => {
    try {
      const project = String(req.query.project ?? '');
      const size = Number(req.headers['content-length'] ?? 0);
      const raw = path.basename(String(req.query.name ?? 'file')).replace(/[^\w .()+-]/g, '').replace(/^\.+/, '').slice(0, 120);
      if (!raw || !/\.\w{2,5}$/.test(raw)) { res.status(400).json({ ok: false, data: 'The file needs a name with its extension' }); return; }
      let dir = path.join(home, '_dropped');
      if (project) {
        const list = await listAll();
        const reel = (list.data?.projects ?? []).find((p: Listed) => p.name === project);
        if (!reel?.file) { res.status(404).json({ ok: false, data: `No reel named ${project}` }); return; }
        dir = path.join(path.dirname(reel.file), '_dropped', project);
      }
      fs.mkdirSync(dir, { recursive: true });
      const ext = path.extname(raw), base = raw.slice(0, -ext.length);
      let file = path.join(dir, raw);
      for (let k = 2; fs.existsSync(file); k++) {
        if (size && fs.statSync(file).size === size) { req.resume(); res.json({ ok: true, data: { path: file, reused: true } }); return; }
        file = path.join(dir, `${base} ${k}${ext}`);
      }
      const part = file + '.part';
      const out = fs.createWriteStream(part);
      req.pipe(out);
      out.on('finish', () => { fs.renameSync(part, file); res.json({ ok: true, data: { path: file } }); });
      out.on('error', (e) => { fs.rmSync(part, { force: true }); res.status(500).json({ ok: false, data: String(e.message) }); });
      req.on('aborted', () => { out.destroy(); fs.rmSync(part, { force: true }); });
    } catch (e) {
      res.status(500).json({ ok: false, data: String((e as Error).message) });
    }
  });

  // What the page shows, for get_app_state (Sankalp, 6 Dec 2026): the page sends it as it changes and it is written as
  // the Mac app writes it, <root>/.app-state.json with this server's process id, in the projects folder of the engine
  // that has the reel in front (a test reel's state goes to the test folder, never the real one). One file a folder:
  // the Mac app and this app each write it as they change, the last one wins, and the state of one that has quit is
  // ignored. app says which wrote it; layer is the block selected on the timeline (a clip, an overlay, the voice or
  // the captions).
  const stateFile = (dir: string) => path.join(dir, '.app-state.json');
  const ours = (f: string) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')).pid === process.pid; } catch { return false; } };
  app.post('/api/app-state', async (req, res) => {
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const project = typeof b.project === 'string' ? b.project : null;
      const isTest = !!project && !!testEngine && (await engineFor(project)) === testEngine;
      const dir = isTest ? testHome! : home, other = isTest ? home : testHome;
      let file: string | undefined;
      if (project) {
        const reel = ((await listAll()).data?.projects ?? []).find((p: Listed) => p.name === project);
        file = reel?.file;
      }
      fs.writeFileSync(stateFile(dir), JSON.stringify({ ...b, pid: process.pid, app: 'web', file: file ?? null, updatedAt: Date.now() / 1000 }, null, 2));
      if (other && ours(stateFile(other))) fs.rmSync(stateFile(other), { force: true });
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ ok: false, data: String((e as Error).message) });
    }
  });

  // The projects for the Open a reel page: list_projects, with when each was last opened (from the list in home,
  // projects.json, which the Mac app keeps up to date). Their folders are watched too, so a change to a file saved
  // outside home (in iCloud Drive, say) still reaches an open tab.
  const readRegistry = (dir: string | null): Record<string, { path: string; openedAt?: number }> => {
    try { return dir ? JSON.parse(fs.readFileSync(path.join(dir, 'projects.json'), 'utf8')) : {}; } catch { return {}; }
  };
  const registry = () => readRegistry(home);
  const testRegistry = () => readRegistry(testHome);
  app.get('/api/projects', async (_req, res) => {
    try {
      const r = await listAll();
      if (!r.ok) { res.status(400).json(r); return; }
      const reg = registry();
      const projects = (r.data.projects ?? []).map((p: Listed) => ({ ...p, openedAt: (p.test ? testRegistry() : reg)[p.name]?.openedAt ?? null }));
      for (const p of projects) if (p.file) watchDir(path.dirname(p.file));
      res.json({ ok: true, data: { root: r.data.root, userHome: os.homedir(), projects } });
    } catch (e) {
      res.status(500).json({ ok: false, data: String((e as Error).message) });
    }
  });

  // Open project, Choose videos and Save the project: a Finder window, and the paths picked in it.
  app.post('/api/pick', async (req, res) => {
    try {
      const b = req.body ?? {};
      const kind = b.kind === 'save' ? 'save' : b.kind === 'videos' ? 'videos' : b.kind === 'sound' ? 'sound' : 'project';
      const folder = typeof b.folder === 'string' && path.isAbsolute(b.folder) ? b.folder : home;
      const paths = await pick(kind === 'save' ? { kind, folder, name: String(b.name ?? 'reel.reel.json') } : { kind, folder });
      res.json({ ok: true, data: { paths } });
    } catch (e) {
      res.status(500).json({ ok: false, data: String((e as Error).message) });
    }
  });

  // The Claude account signed in on this Mac (Claude Code's ~/.claude.json), so the chat can name the account it runs
  // on. Only the email and the plan's name leave the file, and only to this local page.
  app.get('/api/account', (_req, res) => {
    try {
      const a = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8')).oauthAccount ?? {};
      const raw = String(a.organizationType || a.seatTier || '').replace(/^claude_/, '').replace(/_/g, ' ');
      res.json({ email: a.emailAddress ?? null, plan: raw ? raw.replace(/^\w/, (c: string) => c.toUpperCase()) : null });
    } catch { res.json({ email: null, plan: null }); }
  });

  // Every Claude account on this Mac, for the chat's agent menu (Sankalp, 6 Dec 2026): Claude Code keeps one sign-in
  // per config folder, the default ~/.claude (its settings in ~/.claude.json) and any ~/.claude-<name> folder used
  // with CLAUDE_CONFIG_DIR (its settings in <folder>/.claude.json), as Canvas Studio finds them
  // (DesignApp/MacApp/server/accounts.ts). Only read, never written; only the email, the organisation and the plan's
  // name leave the files, never a token. A folder signed in to the same account as one before it shows once, and a
  // folder with no full sign-in (such as ~/.claude-sounds) is skipped.
  app.get('/api/accounts', (_req, res) => {
    const homeDir = os.homedir();
    const folders: { id: string; dir: string | null; file: string }[] = [{ id: 'default', dir: null, file: path.join(homeDir, '.claude.json') }];
    let names: string[] = [];
    try { names = fs.readdirSync(homeDir); } catch { /* none */ }
    for (const n of names.filter((x) => /^\.claude-[\w-]+$/.test(x)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
      const dir = path.join(homeDir, n);
      try { if (fs.statSync(dir).isDirectory()) folders.push({ id: n.slice(1), dir, file: path.join(dir, '.claude.json') }); } catch { /* skip */ }
    }
    const seen = new Set<string>();
    const accounts: { id: string; dir: string; email: string; org: string | null; plan: string | null }[] = [];
    for (const f of folders) {
      try {
        const a = JSON.parse(fs.readFileSync(f.file, 'utf8')).oauthAccount ?? {};
        if (!a.emailAddress || !(a.organizationType || a.organizationName)) continue;
        const key = `${String(a.emailAddress).toLowerCase()}|${String(a.organizationUuid ?? a.organizationName ?? '')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const raw = String(a.organizationType || a.seatTier || '').replace(/^claude_/, '').replace(/_/g, ' ');
        accounts.push({ id: f.id, dir: f.dir ? '~/' + path.basename(f.dir) : '~/.claude', email: a.emailAddress, org: a.organizationName ?? null, plan: raw ? raw.replace(/^\w/, (c: string) => c.toUpperCase()) : null });
      } catch { /* not signed in there */ }
    }
    res.json({ accounts });
  });

  // A reel's chat from the Mac app, <name>-chat-history.json beside its file, so a chat tab can open it again. Only
  // read; only who wrote each message, its text and its time leave the file.
  app.get('/api/chat-history', async (req, res) => {
    try {
      const project = String(req.query.project ?? '');
      const list = await listAll();
      const reel = (list.data?.projects ?? []).find((p: { name: string; file?: string }) => p.name === project);
      const file = reel?.file ? path.join(path.dirname(reel.file), project + '-chat-history.json') : null;
      if (!file || !fs.existsSync(file)) { res.json({ ok: true, data: { messages: [] } }); return; }
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      const messages = (Array.isArray(d.messages) ? d.messages : []).map((m: { role?: string; text?: string; t?: number }) => ({ role: String(m.role ?? ''), text: String(m.text ?? ''), t: Number(m.t ?? 0) }));
      res.json({ ok: true, data: { messages } });
    } catch (e) {
      res.status(500).json({ ok: false, data: String((e as Error).message) });
    }
  });

  app.get('/api/info', (_req, res) => { res.json({ home, engine: engineBin }); });

  // A video or audio file a project uses, served with range requests so the player can seek. Local only, and only media.
  const MEDIA = /\.(mp4|mov|m4v|m4a|mp3|wav|aac|caf|aiff?)$/i;
  app.get('/api/media', (req, res) => {
    const file = String(req.query.path ?? '');
    if (!path.isAbsolute(file) || !MEDIA.test(file) || !fs.existsSync(file)) { res.status(404).end(); return; }
    res.sendFile(file, { acceptRanges: true, dotfiles: 'allow' });
  });

  // One frame of a video for the Video lane's filmstrip (Sankalp, 6 Dec 2026: the timeline showed plain blocks where the
  // Mac app shows the video's frames): ?project=&path=&t=, a JPEG 144 px tall. Made once by ffmpeg, seeking to t, and
  // kept in the reel's cache, <projects folder>/_cache/<reel>/thumbs/<file key>/<ms>.jpg, the key changing when the
  // file does. Three are made at a time; a frame the page no longer wants (scrolled away) before its turn is skipped.
  const FFMPEG = [process.env.REEL_FFMPEG, '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find((f) => f && fs.existsSync(f));
  const making = new Map<string, Promise<boolean>>();
  let running = 0;
  const queue: (() => void)[] = [];
  const turn = () => new Promise<void>((go) => { if (running < 3) { running++; go(); } else queue.push(() => { running++; go(); }); });
  const done = () => { running--; queue.shift()?.(); };
  const makeFrame = (file: string, t: number, out: string, wanted: () => boolean) => {
    let job = making.get(out);
    if (job) return job;
    job = (async () => {
      await turn();
      try {
        if (!wanted()) return false;
        fs.mkdirSync(path.dirname(out), { recursive: true });
        const part = out.replace(/\.jpg$/, '.part.jpg');
        const ok = await new Promise<boolean>((resolve) => execFile(FFMPEG!, ['-v', 'error', '-y', '-ss', t.toFixed(3), '-i', file, '-frames:v', '1',
          '-vf', 'scale=-2:144', '-q:v', '5', part], { timeout: 20000 }, (err) => resolve(!err && fs.existsSync(part))));
        if (ok) fs.renameSync(part, out); else fs.rmSync(part, { force: true });
        return ok;
      } finally { done(); making.delete(out); }
    })();
    making.set(out, job);
    return job;
  };
  app.get('/api/thumb', async (req, res) => {
    try {
      const file = String(req.query.path ?? ''), project = path.basename(String(req.query.project ?? '')), t = Math.max(0, Number(req.query.t) || 0);
      if (!FFMPEG || !project || !path.isAbsolute(file) || !/\.(mp4|mov|m4v)$/i.test(file) || !fs.existsSync(file)) { res.status(404).end(); return; }
      const st = fs.statSync(file);
      const key = createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 16);
      const root = testEngine && (await engineFor(project)) === testEngine ? testHome! : home;
      const out = path.join(root, '_cache', project, 'thumbs', key, `${Math.round(t * 1000)}.jpg`);
      let gone = false;
      res.on('close', () => { if (!res.writableFinished) gone = true; }); // the page let go of it
      if (!fs.existsSync(out) && !(await makeFrame(file, t, out, () => !gone))) { if (!res.headersSent) res.status(gone ? 499 : 404).end(); return; }
      res.setHeader('Cache-Control', 'max-age=600');
      res.sendFile(out, { dotfiles: 'allow' });
    } catch (e) {
      if (!res.headersSent) res.status(500).json({ ok: false, data: String((e as Error).message) });
    }
  });

  // A video's sound as peaks, the loudest sample in each 10 ms, for drawing its real waveform on the Audio lane like a
  // voice layer's (Sankalp, 7 Dec 2026). Read once with ffmpeg at 8 kHz and kept in the reel's cache as float32.
  const peakJobs = new Map<string, Promise<boolean>>();
  app.get('/api/peaks', async (req, res) => {
    try {
      const file = String(req.query.path ?? ''), project = path.basename(String(req.query.project ?? ''));
      if (!FFMPEG || !project || !path.isAbsolute(file) || !/\.(mp4|mov|m4v)$/i.test(file) || !fs.existsSync(file)) { res.status(404).end(); return; }
      const st = fs.statSync(file);
      const key = createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 16);
      const root = testEngine && (await engineFor(project)) === testEngine ? testHome! : home;
      const out = path.join(root, '_cache', project, 'peaks', `${key}.f32`);
      if (!fs.existsSync(out)) {
        let job = peakJobs.get(out);
        if (!job) {
          job = new Promise<boolean>((resolve) => execFile(FFMPEG!, ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '8000', '-f', 'f32le', '-'],
            { encoding: 'buffer', maxBuffer: 1 << 30, timeout: 120000 }, (err, stdout) => {
              if (err || !stdout?.length) { resolve(false); return; }
              const samples = new Float32Array(stdout.buffer, stdout.byteOffset, Math.floor(stdout.length / 4));
              const per = 80, n = Math.ceil(samples.length / per), peaks = new Float32Array(n);
              for (let k = 0; k < n; k++) { let m = 0; for (let i = k * per, e = Math.min(samples.length, i + per); i < e; i++) { const v = Math.abs(samples[i]); if (v > m) m = v; } peaks[k] = m; }
              fs.mkdirSync(path.dirname(out), { recursive: true });
              fs.writeFileSync(out, Buffer.from(peaks.buffer));
              resolve(true);
            }));
          peakJobs.set(out, job);
          void job.finally(() => peakJobs.delete(out));
        }
        if (!(await job)) { res.status(404).end(); return; }
      }
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'max-age=600');
      res.sendFile(out, { dotfiles: 'allow' });
    } catch (e) {
      if (!res.headersSent) res.status(500).json({ ok: false, data: String((e as Error).message) });
    }
  });

  // The app's own settings (interface style, appearance, layouts), kept beside the projects folder so they last.
  const readSettings = (): Record<string, unknown> => {
    try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch { return {}; }
  };
  app.get('/api/settings', (_req, res) => { res.json(readSettings()); });
  app.post('/api/settings', (req, res) => {
    const next = { ...readSettings(), ...(req.body ?? {}) };
    fs.writeFileSync(settingsFile, JSON.stringify(next, null, 2));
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
  // status: only its job status changed (no need to read the project again, only to follow the job)
  const tell = (name: string, status = false) => {
    const key = (status ? 'status:' : '') + name;
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => {
      for (const c of clients) c.write(`data: ${JSON.stringify(status ? { project: name, status: true } : { project: name })}\n\n`);
    }, 120));
  };
  // each folder a project file is saved in, home first; projects.json changing (a project added, opened or taken
  // off the list) sends an empty name, so the list is read again
  const watchers = new Map<string, fs.FSWatcher>();
  function watchDir(dir: string) {
    if (watchers.has(dir) || !fs.existsSync(dir)) return;
    try {
      watchers.set(dir, fs.watch(dir, (_event, file) => {
        if (!file) return;
        if (file.endsWith('.reel.json')) tell(file.replace(/\.reel\.json$/, ''));
        else if (dir === home && file === 'projects.json') tell('');
      }));
    } catch { /* a folder that cannot be watched only misses live reloads */ }
  }
  watchDir(home);
  if (testHome) watchDir(testHome);
  // A reel's job status (_cache/<name>/status.json, written by the engine as an export or a transcription runs) sends
  // its name too, so the page sees an export the agent in the chat or the Mac app started and locks the reel while it
  // runs (Sankalp, 9 Dec 2026). Watched from the start, made if missing, so the first export is not missed.
  function watchStatus(dir: string) {
    const cache = path.join(dir, '_cache');
    if (watchers.has(cache)) return;
    try {
      fs.mkdirSync(cache, { recursive: true });
      watchers.set(cache, fs.watch(cache, { recursive: true }, (_event, file) => {
        const parts = String(file ?? '').split(path.sep);
        if (parts.length === 2 && parts[1] === 'status.json') tell(parts[0], true);
      }));
    } catch { /* without it an export started elsewhere shows once the reel is read again */ }
  }
  watchStatus(home);
  if (testHome) watchStatus(testHome);

  // The built interface, in the Electron app: its files, and index.html for any other page.
  if (opts.staticDir) {
    const dir = opts.staticDir;
    app.use(express.static(dir));
    app.use((req, res, next) => { if (req.method === 'GET' && !req.path.startsWith('/api/')) res.sendFile(path.join(dir, 'index.html')); else next(); });
  }

  const server = await new Promise<import('node:http').Server>((resolve, reject) => {
    const s = app.listen(opts.port, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  const port = (server.address() as AddressInfo).port;
  console.log(`Reel Editor server on http://127.0.0.1:${port}, projects in ${home}, engine ${engineBin}`);

  return {
    port,
    home,
    close: () => {
      // the page's state goes with the app, as the Mac app removes its own when it quits
      for (const d of [home, testHome]) if (d && ours(stateFile(d))) fs.rmSync(stateFile(d), { force: true });
      for (const w of watchers.values()) w.close();
      for (const c of clients) c.end();
      server.close();
      chat.close();
      engine.stop();
      testEngine?.stop();
    },
  };
}
