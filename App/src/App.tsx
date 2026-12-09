// The window, laid out like the Mac app: the top bar, the row of project tabs, then the editor in one of its layouts or
// the Open a reel page. The interface style and appearance are set on <html> as data-ui and data-scheme, so the theme
// variables in styles.css flip the whole window at once. Keys: Space plays, Delete cuts the selection, Shift Delete
// restores it, S splits at the playhead, the arrows step a frame (a second with Shift), Cmd Z and Shift Cmd Z undo
// and redo, Escape closes App settings or lets go of the selection.
import { useEffect, useRef, useState } from 'react';
import { isExporting, paneSizes, useStore } from './lib/store';
import { ExportLock } from './panels/ExportLock';
import { onProjectChange } from './lib/api';
import { TopBar } from './panels/TopBar';
import { TabStrip } from './panels/TabStrip';
import { Welcome } from './panels/Welcome';
import { Transcript } from './panels/Transcript';
import { Preview } from './panels/Preview';
import { Chat } from './panels/Chat';
import { Timeline } from './panels/Timeline';
import { AppSettings } from './theme/AppSettings';
import { toggle, step } from './lib/player';
import { outputToEdit } from './lib/time';
import { X } from '@phosphor-icons/react';
import { SkTranscript, SkPreview, SkTimeline } from './panels/Skeleton';
import { native } from './native';
import { cutWords, restoreWords } from './lib/words';

export function App() {
  const s = useStore();
  const [systemDark, setSystemDark] = useState(matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    void s.load();
    const listProjects = () => useStore.getState().listProjects();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onMq = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onMq);
    // A project file changed on disk (here, in the Mac app or by Claude over MCP): read it again if it is in front.
    // Its status changing (an export started by the agent in the chat, or by the Mac app) is followed too, so the
    // export's lock comes up whoever started it.
    const off = onProjectChange((p, status) => {
      const st = useStore.getState();
      if (status) { if (p === st.front) st.watchJob(); return; }
      if (p && p === st.front) void st.refresh();
      void listProjects();
    });
    return () => { off(); mq.removeEventListener('change', onMq); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The style and appearance on <html>, for the theme variables.
  useEffect(() => {
    document.documentElement.dataset.ui = s.ui;
    document.documentElement.dataset.scheme = s.scheme === 'system' ? (systemDark ? 'dark' : 'light') : s.scheme;
  }, [s.ui, s.scheme, systemDark]);

  useKeys();
  useNativeMenu();

  // In the Electron app the menu shows the style, appearance, layout and Final view with checkmarks, so the main
  // process hears whenever one changes.
  useEffect(() => { native?.setState({ ui: s.ui, scheme: s.scheme, layout: s.layout, finalView: s.finalView }); }, [s.ui, s.scheme, s.layout, s.finalView]);

  const titles = Object.fromEntries(s.projects.map((p) => [p.name, p.title || p.name]));
  const live = new Set(s.projects.filter((p) => p.reelStatus === 'live').map((p) => p.name));
  return (
    <div className="app">
      <TopBar />
      <TabStrip titles={titles} live={live} />
      {s.project ? <Editor /> : s.front ? (s.error ? <div className="editor"><div className="zone" style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>{s.error}</div></div> : <Editor loading />)
        : <div className="editor"><div className="zone" style={{ flex: 1 }}><Welcome /></div><ChatSide /></div>}
      {s.settingsOpen && <AppSettings />}
    </div>
  );
}

// The chat on the right, with the divider before it that sets its width (double click for the usual 360), in the
// editor and on Open a reel alike, where the agent can be asked to find a reel and open it. The top bar's Chat button
// shows and hides it. Its width is the layout's own, as the other panels' sizes are.
function ChatSide() {
  const chat = useStore((s) => s.chat);
  const chatW = useStore((s) => paneSizes(s.panes, s.layout).chatW);
  if (!chat) return null;
  const setW = (w: number | null) => useStore.getState().setPane({ chatW: w ?? 0 }, w === null);
  const dragC = (e: React.PointerEvent) => {
    const x0 = e.clientX, w0 = chatW;
    const move = (m: PointerEvent) => setW(Math.max(300, Math.min(w0 - (m.clientX - x0), 560)));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  return <><div className="split-v" onPointerDown={dragC} onDoubleClick={() => setW(null)} /><div className="chat-side" style={{ width: chatW }}><Chat /></div></>;
}

// The editor in its layout. Wide: the transcript and the video side by side, the timeline across the bottom. Tall: the
// video full height on the right, the timeline under the transcript. Distraction free: only the video. A reel opens in
// the layout for its video's shape (store.open), and each layout keeps the sizes its dividers were dragged to.
function Editor({ loading = false }: { loading?: boolean }) {
  const { layout, panes, setPane, error, set } = useStore();
  const exporting = useStore((s) => !loading && isExporting(s));
  const { videoW, tlH } = paneSizes(panes, layout);
  const setVideoW = (w: number) => setPane({ videoW: w }), setTlH = (h: number) => setPane({ tlH: h });
  const box = useRef<HTMLDivElement>(null);
  const vw = videoW || Math.round((box.current?.clientWidth ?? 1200) * (layout === 'tall' ? 0.4 : 0.5));

  // A divider that drags: the one between the transcript and the video, and the one above the timeline.
  const dragV = (e: React.PointerEvent) => {
    const x0 = e.clientX, w0 = vw;
    const move = (m: PointerEvent) => { const w = Math.max(320, Math.min(w0 - (m.clientX - x0), (box.current?.clientWidth ?? 1200) - 320)); setVideoW(w); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const dragH = (e: React.PointerEvent) => {
    const y0 = e.clientY, h0 = tlH;
    const move = (m: PointerEvent) => { const h = Math.max(140, Math.min(h0 - (m.clientY - y0), (box.current?.clientHeight ?? 800) - 260)); setTlH(h); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const reset = (k: 'v' | 'h') => () => setPane(k === 'v' ? { videoW: 0 } : { tlH: 0 }, true);

  // while a reel opens the same frame shows, each panel in its loading look, so nothing moves when it arrives
  const Tr = loading ? SkTranscript : Transcript, Pv = loading ? SkPreview : Preview, Tl = loading ? SkTimeline : Timeline;
  const errorPill = error && (
    <div style={{ position: 'absolute', left: 16, bottom: 16, zIndex: 20 }}>
      <span className="error-pill">{error}<X size={12} weight="bold" style={{ cursor: 'pointer' }} onClick={() => set({ error: null })} /></span>
    </div>
  );

  // the chat sits on the right of every layout, as in the Mac app
  // while the reel exports its editor and its chat are covered and nothing in them can be changed; the tabs and Open a
  // reel stay free, so another reel can be opened and chatted with (Sankalp, 9 Dec 2026)
  const withChat = (body: React.ReactNode) => (
    <div className={'editor' + (exporting ? ' exporting' : '')} ref={box} style={{ position: 'relative' }}>
      <div className="editor-zone">
        <div className="editor-main" inert={exporting || undefined}>{body}</div>
      </div>
      <div className="chat-lockable" inert={exporting || undefined}><ChatSide /></div>
      {exporting && <ExportLock />}
      {errorPill}
    </div>
  );

  if (layout === 'focus') return withChat(<Pv style={{ flex: 1 }} />);
  if (layout === 'tall') {
    return withChat(<>
      <div className="col" style={{ flex: 1 }}>
        <Tr />
        <div className="split-h" onPointerDown={dragH} onDoubleClick={reset('h')} />
        <Tl height={tlH} />
      </div>
      <div className="split-v" onPointerDown={dragV} onDoubleClick={reset('v')} />
      <Pv style={{ flex: `0 0 ${vw}px`, width: vw }} /> {/* its own width, which the divider sets; .preview's flex 1 would split it half and half */}
    </>);
  }
  return withChat(
    <div className="col" style={{ flex: 1 }}>
      <div className="row" style={{ flex: 1 }}>
        <Tr />
        <div className="split-v" onPointerDown={dragV} onDoubleClick={reset('v')} />
        <Pv style={{ flex: `0 0 ${vw}px`, width: vw }} /> {/* its own width, which the divider sets; .preview's flex 1 would split it half and half */}
      </div>
      <div className="split-h" onPointerDown={dragH} onDoubleClick={reset('h')} />
      <Tl height={tlH} />
    </div>
  );
}

// The Electron app's menus (electron/main.ts): each item sends its action here. Undo and Redo undo in a text field when
// one has the keyboard, else through the engine, so Cmd Z does the same from the menu as from the page's own keys.
function useNativeMenu() {
  useEffect(() => {
    if (!native) return;
    return native.onMenu((action) => {
      const st = useStore.getState();
      const t = document.activeElement as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if (action === 'edit.undo' || action === 'edit.redo') {
        const redo = action === 'edit.redo';
        if (typing) document.execCommand(redo ? 'redo' : 'undo');
        else if (st.project) void st.run(redo ? 'redo' : 'undo');
      } else if (action === 'app.settings') st.set({ settingsOpen: true });
      else if (action === 'file.open') st.set({ front: null, project: null });
      else if (action === 'toggle.finalView') st.setSetting({ finalView: !st.finalView });
      else if (action.startsWith('set.')) {
        const [, key, value] = action.split('.');
        if (key === 'ui' || key === 'scheme' || key === 'layout') st.setSetting({ [key]: value } as Parameters<typeof st.setSetting>[0]);
      }
    });
  }, []);
}

// The editor's keys, when no text field has the keyboard.
function useKeys() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const st = useStore.getState();
      if (e.key === 'Escape') { if (st.settingsOpen) st.set({ settingsOpen: false }); else st.set({ selected: [], range: null }); return; }
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable || !st.project) return;
      if (isExporting(st)) return; // the reel's keys wait while it exports, as its controls do
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); void st.run(e.shiftKey ? 'redo' : 'undo'); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ') { e.preventDefault(); toggle(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(e.shiftKey ? -1 : -1 / 30); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(e.shiftKey ? 1 : 1 / 30); }
      else if (e.key === 's' || e.key === 'S') void st.run('split_clip', { at: outputToEdit(st.project, st.playhead) });
      else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        if (e.shiftKey) {
          if (st.selected.length) void restoreWords(st.run, st.project, st.paragraphs, st.selected); else if (st.range) void st.run('restore_range', { start: st.range[0], end: st.range[1] });
        } else if (st.selected.length) void cutWords(st.run, st.project, st.paragraphs, st.selected); // the other videos' words by their times
        else if (st.range) void st.run('cut_range', { start: st.range[0], end: st.range[1], approved: true });
        st.set({ selected: [], range: null });
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);
}
