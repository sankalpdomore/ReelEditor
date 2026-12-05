// The window, laid out like the Mac app: the top bar, the row of project tabs, then the editor in one of its layouts or
// the Open a reel page. The interface style and appearance are set on <html> as data-ui and data-scheme, so the theme
// variables in styles.css flip the whole window at once. Keys: Space plays, Delete cuts the selection, Shift Delete
// restores it, S splits at the playhead, the arrows step a frame (a second with Shift), Cmd Z and Shift Cmd Z undo
// and redo, Escape closes App settings or lets go of the selection.
import { useEffect, useRef, useState } from 'react';
import { useStore } from './lib/store';
import { tool, onProjectChange } from './lib/api';
import type { ProjectSummary } from './lib/types';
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

export function App() {
  const s = useStore();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [home, setHome] = useState('');
  const [systemDark, setSystemDark] = useState(matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    void s.load();
    const listProjects = () => tool<{ projects: ProjectSummary[]; root: string }>('list_projects').then((r) => { setProjects(r.projects); setHome(r.root); }).catch(() => {});
    void listProjects();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onMq = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onMq);
    // A project file changed on disk (here, in the Mac app or by Claude over MCP): read it again if it is in front.
    const off = onProjectChange((p) => { if (p === useStore.getState().front) void useStore.getState().refresh(); void listProjects(); });
    return () => { off(); mq.removeEventListener('change', onMq); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The style and appearance on <html>, for the theme variables.
  useEffect(() => {
    document.documentElement.dataset.ui = s.ui;
    document.documentElement.dataset.scheme = s.scheme === 'system' ? (systemDark ? 'dark' : 'light') : s.scheme;
  }, [s.ui, s.scheme, systemDark]);

  useKeys();

  const titles = Object.fromEntries(projects.map((p) => [p.name, p.title || p.name]));
  return (
    <div className="app">
      <TopBar />
      <TabStrip titles={titles} />
      {s.project ? <Editor /> : s.front ? <div className="editor"><div className="zone" style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>{s.error ?? 'Opening...'}</div></div>
        : <div className="editor"><div className="zone" style={{ flex: 1 }}><Welcome projects={projects} home={home} /></div></div>}
      {s.settingsOpen && <AppSettings />}
    </div>
  );
}

// The editor in its layout. Wide: the transcript and the video side by side, the timeline across the bottom. Tall: the
// video full height on the right, the timeline under the transcript. Distraction free: only the video.
function Editor() {
  const { layout, error, set, chat } = useStore();
  const [chatW, setChatW] = useState(() => Number(localStorage.getItem('chatW')) || 360);
  const [videoW, setVideoW] = useState(() => Number(localStorage.getItem('videoW')) || 0);
  const [tlH, setTlH] = useState(() => Number(localStorage.getItem('tlH')) || 300);
  const box = useRef<HTMLDivElement>(null);
  const vw = videoW || Math.round((box.current?.clientWidth ?? 1200) * (layout === 'tall' ? 0.4 : 0.5));

  // A divider that drags: the one between the transcript and the video, and the one above the timeline.
  const dragV = (e: React.PointerEvent) => {
    const x0 = e.clientX, w0 = vw;
    const move = (m: PointerEvent) => { const w = Math.max(320, Math.min(w0 - (m.clientX - x0), (box.current?.clientWidth ?? 1200) - 320)); setVideoW(w); localStorage.setItem('videoW', String(w)); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const dragH = (e: React.PointerEvent) => {
    const y0 = e.clientY, h0 = tlH;
    const move = (m: PointerEvent) => { const h = Math.max(140, Math.min(h0 - (m.clientY - y0), (box.current?.clientHeight ?? 800) - 260)); setTlH(h); localStorage.setItem('tlH', String(h)); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  // the divider before the chat, which sets the chat's width
  const dragC = (e: React.PointerEvent) => {
    const x0 = e.clientX, w0 = chatW;
    const move = (m: PointerEvent) => { const w = Math.max(300, Math.min(w0 - (m.clientX - x0), 560)); setChatW(w); localStorage.setItem('chatW', String(w)); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const reset = (k: 'v' | 'h') => () => { if (k === 'v') { setVideoW(0); localStorage.removeItem('videoW'); } else { setTlH(300); localStorage.removeItem('tlH'); } };

  const errorPill = error && (
    <div style={{ position: 'absolute', left: 16, bottom: 16, zIndex: 20 }}>
      <span className="error-pill">{error}<X size={12} weight="bold" style={{ cursor: 'pointer' }} onClick={() => set({ error: null })} /></span>
    </div>
  );

  // the chat sits on the right of every layout, as in the Mac app
  const withChat = (body: React.ReactNode) => (
    <div className="editor" ref={box} style={{ position: 'relative' }}>
      {body}
      {chat && <><div className="split-v" onPointerDown={dragC} onDoubleClick={() => { setChatW(360); localStorage.removeItem('chatW'); }} /><div style={{ width: chatW, flexShrink: 0, display: 'flex', minHeight: 0 }}><Chat /></div></>}
      {errorPill}
    </div>
  );

  if (layout === 'focus') return withChat(<Preview style={{ flex: 1 }} />);
  if (layout === 'tall') {
    return withChat(<>
      <div className="col" style={{ flex: 1 }}>
        <Transcript />
        <div className="split-h" onPointerDown={dragH} onDoubleClick={reset('h')} />
        <Timeline height={tlH} />
      </div>
      <div className="split-v" onPointerDown={dragV} onDoubleClick={reset('v')} />
      <Preview style={{ width: vw, flexShrink: 0 }} />
    </>);
  }
  return withChat(
    <div className="col" style={{ flex: 1 }}>
      <div className="row" style={{ flex: 1 }}>
        <Transcript />
        <div className="split-v" onPointerDown={dragV} onDoubleClick={reset('v')} />
        <Preview style={{ width: vw, flexShrink: 0 }} />
      </div>
      <div className="split-h" onPointerDown={dragH} onDoubleClick={reset('h')} />
      <Timeline height={tlH} />
    </div>
  );
}

// The editor's keys, when no text field has the keyboard.
function useKeys() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const st = useStore.getState();
      if (e.key === 'Escape') { if (st.settingsOpen) st.set({ settingsOpen: false }); else st.set({ selected: [], range: null }); return; }
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable || !st.project) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); void st.run(e.shiftKey ? 'redo' : 'undo'); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ') { e.preventDefault(); toggle(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(e.shiftKey ? -1 : -1 / 30); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(e.shiftKey ? 1 : 1 / 30); }
      else if (e.key === 's' || e.key === 'S') void st.run('split_clip', { at: outputToEdit(st.project, st.playhead) });
      else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        if (e.shiftKey) {
          if (st.selected.length) void st.run('restore_words', { indexes: st.selected }); else if (st.range) void st.run('restore_range', { start: st.range[0], end: st.range[1] });
        } else if (st.selected.length) void st.run('delete_words', { indexes: st.selected, approved: true });
        else if (st.range) void st.run('cut_range', { start: st.range[0], end: st.range[1], approved: true });
        st.set({ selected: [], range: null });
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);
}
