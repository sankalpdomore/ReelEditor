// The top bar: room for the window buttons, the brand, undo and redo, the reel's name with its Draft or Live pill in
// the middle, then the layouts, App settings and Export, as in the Mac app.
import { EditableTitle } from '../ui/EditableTitle';
import { FilmStrip, ArrowCounterClockwise, ArrowClockwise, Rows, Columns, CornersOut, Gear, DownloadSimple, NotePencil, Check, ChatCircleText, Flask, Waveform, SealCheck, Stop, CaretDown } from '@phosphor-icons/react';
import { simulateTranscribing, simulateAudit, stopSimulation } from '../lib/simulate';
import { useStore, useLock, type Layout } from '../lib/store';
import { Seg } from '../ui/Seg';
import { useEffect, useRef, useState } from 'react';
import { WindowLights } from '../ui/WindowLights';

export function TopBar() {
  const { project, front, layout, setSetting, set, run, settingsOpen, busy: working, chat, sim, claudeWorking } = useStore();
  const busy = working || !!sim || claudeWorking;
  const lock = useLock(); // while editing goes on the edit controls are off, the reason on hover (Sankalp, 7 Dec 2026)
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
      <WindowLights />
      <div className="brand"><span className="brand-mark"><FilmStrip size={16} weight="bold" /></span>Reel editor</div>
      {project && (
        <div style={{ display: 'flex', gap: 4 }}>
          <button className="btn ghost icon" disabled={!project.canUndo || busy || !!lock} onClick={() => run('undo')} title={lock ?? 'Undo (Cmd Z)'}><ArrowCounterClockwise size={16} weight="bold" /></button>
          <button className="btn ghost icon" disabled={!project.canRedo || busy || !!lock} onClick={() => run('redo')} title={lock ?? 'Redo (Shift Cmd Z)'}><ArrowClockwise size={16} weight="bold" /></button>
        </div>
      )}
      <div className="title">
        {project ? <EditableTitle className="name" value={project.projectTitle} /> : <span className="name">{front ?? 'Open a reel'}</span>}
        {project && (
          <span className={'status-pill ' + (live ? 'live' : 'draft') + (lock ? ' locked' : '')} title={lock ?? 'Click to switch between Draft and Live'} onClick={() => { if (!lock) void run('set_reel_status', { status: live ? 'draft' : 'live' }); }}>
            {live ? <Check size={12} weight="bold" /> : <NotePencil size={12} weight="bold" />}{live ? 'Live' : 'Draft'}
          </span>
        )}
      </div>
      <div className="right">
        {import.meta.env.DEV && project && <SimulateMenu />}
        {front && ( // while a reel opens too, so its loading look can be switched like the editor (Sankalp, 7 Dec 2026)
          <Seg<Layout> value={layout} onChange={(v) => setSetting({ layout: v })} items={[
            { value: 'wide', label: 'Wide', icon: <Rows size={14} weight="bold" /> },
            { value: 'tall', label: 'Tall', icon: <Columns size={14} weight="bold" /> },
            { value: 'focus', label: 'Distraction free', icon: <CornersOut size={14} weight="bold" /> },
          ]} />
        )}
        {true && ( // in a reel, while one opens, and on Open a reel, where the agent can find a reel and open it
          <button className={'btn md' + (chat ? ' on' : '')} onClick={() => setSetting({ chat: !chat })} title={chat ? 'Close the chat with the agent' : 'Open the chat with the agent'}>
            <ChatCircleText size={16} weight="bold" /> Chat
          </button>
        )}
        <button className={'btn md' + (settingsOpen ? ' on' : '')} onClick={() => set({ settingsOpen: !settingsOpen })} title="App settings: the appearance and the interface style">
          <Gear size={16} weight="bold" /> App settings
        </button>
        {front && (
          <button className="btn md primary" disabled={exporting || !project || !!lock} onClick={doExport} title={lock ?? "Export an MP4 with the Mac app's own renderer"}>
            <DownloadSimple size={16} weight="bold" /> {exporting ? 'Exporting...' : 'Export'}
          </button>
        )}
      </div>
    </div>
  );
}

/** Dev only, in the browser copy (Sankalp, 6 Dec 2026): plays transcribing or an audit on the reel in front, so their
 *  look can be judged without WhisperX or Claude. Nothing in the reel changes (lib/simulate.ts). The packaged app is
 *  built without it. */
function SimulateMenu() {
  const sim = useStore((s) => s.sim);
  // off while Claude edits or a take is transcribed; while a simulation plays it opens only to stop it
  const lock = useLock(), real = !!lock && !sim;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const pick = (f: () => unknown) => { setOpen(false); void f(); };
  return (
    <div className="sim-menu" ref={ref}>
      <button className={'btn md' + (open || sim ? ' on' : '')} disabled={real} onClick={() => setOpen(!open)} title={real ? lock! : 'Dev only: play transcribing or an audit on this reel to see how they look. Nothing in the reel changes'}>
        <Flask size={16} weight="bold" />{sim ? (sim === 'audit' ? 'Simulating audit' : 'Simulating transcribing') : 'Simulate'}<CaretDown size={12} weight="bold" />
      </button>
      {open && (
        <div className="dd-menu sim-dd" role="menu">
          <button role="menuitem" className="dd-item" disabled={!!lock} onClick={() => pick(simulateTranscribing)}>
            <Waveform size={14} weight="bold" /><span className="dd-item-text"><span>Simulate transcribing</span><span className="dd-note">Each video's words come in, then the voice layers</span></span>
          </button>
          <button role="menuitem" className="dd-item" disabled={!!lock} onClick={() => pick(simulateAudit)}>
            <SealCheck size={14} weight="bold" /><span className="dd-item-text"><span>Simulate audit</span><span className="dd-note">Claude reads, audits the sound and checks the rules</span></span>
          </button>
          {sim && (
            <button role="menuitem" className="dd-item" onClick={() => pick(stopSimulation)}>
              <Stop size={14} weight="bold" /><span className="dd-item-text"><span>Stop simulation</span><span className="dd-note">Show the reel as it is again</span></span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
