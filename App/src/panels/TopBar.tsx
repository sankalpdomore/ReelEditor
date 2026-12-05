// The top bar: room for the window buttons, the brand, undo and redo, the reel's name with its Draft or Live pill in
// the middle, then the layouts, App settings and Export, as in the Mac app.
import { EditableTitle } from '../ui/EditableTitle';
import { FilmStrip, ArrowCounterClockwise, ArrowClockwise, Rows, Columns, CornersOut, Gear, DownloadSimple, NotePencil, Check, ChatCircleText } from '@phosphor-icons/react';
import { useStore, type Layout } from '../lib/store';
import { Seg } from '../ui/Seg';
import { useState } from 'react';
import { TrafficLights } from '../ui/TrafficLights';

export function TopBar() {
  const { project, front, layout, setSetting, set, run, settingsOpen, busy, chat } = useStore();
  const [exporting, setExporting] = useState(false);
  const live = project?.status === 'live';
  const doExport = async () => {
    setExporting(true);
    const r = await run('export', { wait: true });
    setExporting(false);
    if (r?.file) set({ error: null });
  };
  return (
    <div className="topbar">
      <TrafficLights />
      <div className="brand"><span className="brand-mark"><FilmStrip size={16} weight="bold" /></span>Reel editor</div>
      {project && (
        <div style={{ display: 'flex', gap: 4 }}>
          <button className="btn ghost icon" disabled={!project.canUndo || busy} onClick={() => run('undo')} title="Undo (Cmd Z)"><ArrowCounterClockwise size={16} weight="bold" /></button>
          <button className="btn ghost icon" disabled={!project.canRedo || busy} onClick={() => run('redo')} title="Redo (Shift Cmd Z)"><ArrowClockwise size={16} weight="bold" /></button>
        </div>
      )}
      <div className="title">
        {project ? <EditableTitle className="name" value={project.projectTitle} /> : <span className="name">{front ?? 'Open a reel'}</span>}
        {project && (
          <span className={'status-pill ' + (live ? 'live' : 'draft')} title="Click to switch between Draft and Live" onClick={() => run('set_reel_status', { status: live ? 'draft' : 'live' })}>
            {live ? <Check size={12} weight="bold" /> : <NotePencil size={12} weight="bold" />}{live ? 'Live' : 'Draft'}
          </span>
        )}
      </div>
      <div className="right">
        {project && (
          <Seg<Layout> value={layout} onChange={(v) => setSetting({ layout: v })} items={[
            { value: 'wide', label: 'Wide', icon: <Rows size={14} weight="bold" /> },
            { value: 'tall', label: 'Tall', icon: <Columns size={14} weight="bold" /> },
            { value: 'focus', label: 'Distraction free', icon: <CornersOut size={14} weight="bold" /> },
          ]} />
        )}
        {project && (
          <button className={'btn md' + (chat ? ' on' : '')} onClick={() => setSetting({ chat: !chat })} title={chat ? 'Close the chat with the agent' : 'Open the chat with the agent'}>
            <ChatCircleText size={16} weight="bold" /> Chat
          </button>
        )}
        <button className={'btn md' + (settingsOpen ? ' on' : '')} onClick={() => set({ settingsOpen: !settingsOpen })} title="App settings: the appearance and the interface style">
          <Gear size={16} weight="bold" /> App settings
        </button>
        {project && (
          <button className="btn md primary" disabled={exporting} onClick={doExport} title="Export an MP4 with the Mac app's own renderer">
            <DownloadSimple size={16} weight="bold" /> {exporting ? 'Exporting...' : 'Export'}
          </button>
        )}
      </div>
    </div>
  );
}
