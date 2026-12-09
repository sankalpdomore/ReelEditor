// The Mac version of Reel Editor, built from this folder with Electron (Phase 7), on Canvas Studio's pattern
// (DesignApp/MacApp/electron/main.ts). The server (server/server.ts) runs inside the app on a free port of 127.0.0.1, so
// it never meets the browser copy on 4600 and 5180, and serves the built interface (dist) beside the API; the window
// loads it with a hidden title bar. The close, minimise and full screen buttons are the page's own, drawn at 16 by 16
// (src/ui/WindowLights.tsx), so macOS's are hidden.
// The engine is the reel-mcp bundled in the app's Resources (npm run dist copies a release build there); run unpackaged
// (npm run app) it is App/MacApp/.build's. The projects folder is the Mac app's, ~/Movies/Reel Editor, so the two show
// the same list (Sankalp, 5 Dec 2026); REEL_EDITOR_HOME points it elsewhere for tests.
import { app, BrowserWindow, Menu, dialog, ipcMain, session, shell, systemPreferences, type MenuItemConstructorOptions } from 'electron';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startServer, type Picker } from '../server/server';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

// Its own name and its own folder for Chromium's data, apart from the Swift app's settings
app.setName('Reel Editor');
app.setPath('userData', path.join(app.getPath('appData'), 'Reel Editor App'));

let win: BrowserWindow | null = null;
let port = 0;
let home = '';
let srv: Awaited<ReturnType<typeof startServer>> | null = null;
// What the page last said it shows, for the menu's checkmarks
let state = { ui: 'framer', scheme: 'light', layout: 'wide', finalView: false };

// The engine: the one bundled in Resources when packaged, else the Swift app's build next door
function engineBinary(): string | undefined {
  const bundled = path.join(process.resourcesPath, 'reel-mcp');
  if (app.isPackaged && existsSync(bundled)) return bundled;
  return process.env.REEL_ENGINE || undefined; // undefined: Engine.findBinary() looks in App/MacApp/.build
}

// macOS's own window buttons stay hidden: from before the window is first shown, so they never flash on, and again
// whenever the window gains or loses focus or goes in or out of full screen, where macOS can bring them back. The page
// hears the window's focus and full screen state, to grey its own buttons in the background as macOS does.
function windowState(w: BrowserWindow) { return { focused: w.isFocused(), full: w.isFullScreen() }; }
function hideButtons(w: BrowserWindow) { if (process.platform === 'darwin' && !w.isDestroyed()) w.setWindowButtonVisibility(false); }
function watchWindow(w: BrowserWindow) {
  hideButtons(w);
  const update = () => {
    hideButtons(w);
    setTimeout(() => hideButtons(w), 300); // macOS can show them again a moment after the full screen animation
    if (!w.isDestroyed()) w.webContents.send('win:state', windowState(w));
  };
  for (const ev of ['focus', 'blur', 'enter-full-screen', 'leave-full-screen', 'restore', 'show'] as const) w.on(ev as any, update);
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1000,
    minHeight: 640,
    title: 'Reel Editor',
    titleBarStyle: 'hidden',
    backgroundColor: '#f7f7f8',
    show: false,
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  watchWindow(win);
  win.once('ready-to-show', () => win?.show());
  // no pinch zoom of the whole window: the timeline zooms itself (src/main.tsx, Sankalp, 9 Dec 2026)
  void win.webContents.setVisualZoomLevelLimits(1, 1);
  // links to the web open in the browser; the window itself only ever shows the app
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`http://127.0.0.1:${port}`)) { e.preventDefault(); if (/^https?:\/\//.test(url)) void shell.openExternal(url); }
  });
  win.on('closed', () => { win = null; });
  await win.loadURL(`http://127.0.0.1:${port}/`);
}

// Open project, Choose videos and Save the project, as Finder sheets on the window.
const pick: Picker = async (req) => {
  const w = win ?? undefined;
  if (req.kind === 'save') {
    const opts = { title: 'Save the project', message: 'The project is one file holding every edit. The video stays where it is.', defaultPath: path.join(req.folder ?? home, req.name), properties: ['createDirectory' as const] };
    const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
    return r.canceled || !r.filePath ? [] : [r.filePath];
  }
  const opts = req.kind === 'sound'
    ? { message: 'Choose a voice recording or other sound, or a video to take its sound. It is only read, never changed.', defaultPath: req.folder, filters: [{ name: 'Sound', extensions: ['m4a', 'mp3', 'wav', 'aif', 'aiff', 'caf', 'aac', 'flac', 'mp4', 'mov', 'm4v'] }], properties: ['openFile' as const, 'multiSelections' as const] }
    : req.kind === 'project'
    ? { message: 'Choose a Reel Editor project file (.reel.json).', defaultPath: req.folder, filters: [{ name: 'Reel Editor project', extensions: ['json'] }], properties: ['openFile' as const] }
    : { message: 'Choose one video, or several for one reel. They are only read, never changed.', defaultPath: req.folder, filters: [{ name: 'Videos', extensions: ['mp4', 'mov', 'm4v'] }], properties: ['openFile' as const, 'multiSelections' as const] };
  const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
  return r.canceled ? [] : r.filePaths;
};

const send = (action: string) => () => win?.webContents.send('menu', action);

function buildMenu() {
  // Undo and Redo go to the page, which undoes in a text field when one has the keyboard and through the engine
  // otherwise; the page's own keys do the same, so whichever sees Cmd Z first, it happens once.
  const item = (label: string, action: string, accelerator?: string): MenuItemConstructorOptions => ({ label, click: send(action), accelerator });
  const pick = (label: string, key: 'ui' | 'scheme' | 'layout', value: string, accelerator?: string): MenuItemConstructorOptions =>
    ({ label, type: 'radio', checked: state[key] === value, click: send(`set.${key}.${value}`), accelerator });
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'Reel Editor',
      submenu: [
        { role: 'about' }, { type: 'separator' },
        item('App Settings…', 'app.settings', 'Cmd+,'), { type: 'separator' },
        { role: 'services' }, { type: 'separator' },
        { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        item('New / Open Project', 'file.open', 'Cmd+O'),
        { label: 'Show Projects Folder in Finder', click: () => { if (home) void shell.openPath(home); } },
        { type: 'separator' },
        item('Export…', 'file.export', 'Cmd+E'),
        { type: 'separator' },
        { role: 'close' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        item('Undo', 'edit.undo', 'Cmd+Z'),
        item('Redo', 'edit.redo', 'Shift+Cmd+Z'),
        { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Interface Style', submenu: [pick('Classic', 'ui', 'classic'), pick('Framer', 'ui', 'framer')] },
        { label: 'Appearance', submenu: [pick('Light', 'scheme', 'light'), pick('Dark', 'scheme', 'dark'), pick('System', 'scheme', 'system')] },
        { type: 'separator' },
        pick('Wide', 'layout', 'wide'), pick('Tall', 'layout', 'tall'), pick('Distraction Free', 'layout', 'focus'),
        { type: 'separator' },
        { label: 'Final View', type: 'checkbox', checked: state.finalView, click: send('toggle.finalView') },
        { type: 'separator' },
        { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    { role: 'help', submenu: [{ label: 'Show Projects Folder in Finder', click: () => { if (home) void shell.openPath(home); } }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// The page says what it shows whenever that changes, and the menu's checkmarks follow.
ipcMain.on('app:state', (_e, next: Partial<typeof state>) => {
  state = { ...state, ...next };
  buildMenu();
});

// The page's window buttons. Red closes through the window's own close, so anything that asks before closing still
// does; yellow minimises, never in full screen, where macOS cannot; green toggles full screen, and with Option held
// zooms (fills the screen) instead.
ipcMain.handle('win:state', (e) => { const w = BrowserWindow.fromWebContents(e.sender); return w ? windowState(w) : null; });
ipcMain.on('win:control', (e, action: string, alt: boolean) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return;
  if (action === 'close') w.close();
  else if (action === 'minimize') { if (!w.isFullScreen()) w.minimize(); }
  else if (action === 'zoom') {
    if (alt && !w.isFullScreen()) { if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
    else w.setFullScreen(!w.isFullScreen());
  }
});

app.whenReady().then(async () => {
  srv = await startServer({ port: Number(process.env.REEL_APP_PORT ?? 0), engine: engineBinary(), staticDir: path.join(root, 'dist'), pick });
  port = srv.port;
  home = srv.home;
  // The microphone, for the Voice layer: only for the app's own page and only sound, never the camera or the screen.
  // macOS asks once (NSMicrophoneUsageDescription in package.json), and Chromium is told yes here.
  const ours = (url: string) => url.startsWith(`http://127.0.0.1:${port}`);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    const types = (details as { mediaTypes?: string[] }).mediaTypes ?? [];
    if (perm === 'media' && ours(wc.getURL()) && types.length > 0 && types.every((t) => t === 'audio')) {
      void systemPreferences.askForMediaAccess('microphone').then(cb);
      return;
    }
    cb(perm === 'clipboard-sanitized-write');
  });
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin, details) =>
    perm === 'media' && ours(origin) && (details as { mediaType?: string }).mediaType !== 'video');
  buildMenu();
  await createWindow();
  // the Dock icon brings the window back: made again after a close, out of the Dock after a minimise
  app.on('activate', () => { if (!win) void createWindow(); else if (win.isMinimized()) win.restore(); });
});

// The engine and the server stop with the app
app.on('before-quit', () => { srv?.close(); srv = null; });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
