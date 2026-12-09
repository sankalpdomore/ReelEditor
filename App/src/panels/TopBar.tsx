// The top bar: room for the window buttons, the brand, undo and redo, the reel's name with its Draft or Live pill in
// the middle, then the layouts, App settings and Export, as in the Mac app.
import { EditableTitle } from '../ui/EditableTitle';
import { FilmStrip, ArrowCounterClockwise, ArrowClockwise, Rows, Columns, CornersOut, Gear, DownloadSimple, NotePencil, Check, ChatCircleText, Flask, Waveform, SealCheck, Stop, CaretDown } from '@phosphor-icons/react';
import { simulateTranscribing, simulateAudit, simulateExport, stopSimulation } from '../lib/simulate';
import { useStore, useLock, isExporting, type Layout } from '../lib/store';
import { Seg } from '../ui/Seg';
import { useEffect, useRef, useState } from 'react';
import { WindowLights } from '../ui/WindowLights';
import { tool } from '../lib/api';

export function TopBar() {
  const { project, front, layout, setSetting, set, run, settingsOpen, busy: working, chat, sim, claudeWorking } = useStore();
  const busy = working || !!sim || claudeWorking;
  const lock = useLock(); // while editing goes on the edit controls are off, the reason on hover (Sankalp, 7 Dec 2026)
  const [exportingReel, setExportingReel] = useState<string | null>(null); // the reel this button is exporting, which may not be in front
  const exporting = !!front && exportingReel === front;
  // the reel's export, from its status, whoever started it: the editor is locked under ExportLock meanwhile, and so is
  // everything here but the window buttons; only the tab row below stays free (Sankalp, 9 Dec 2026)
  const job = useStore((s) => s.job);
  const exportRuns = isExporting({ job });
  const pct = Math.round(Math.max(0, Math.min(1, job?.progress ?? 0)) * 100);
  const live = project?.status === 'live';
  const doExport = async () => {
    const reel = front;
    if (!reel) return;
    setExportingReel(reel);
    // the lock and this button start at 0 at once, not at the last export's 100% until the engine's first step comes in
    set({ job: { state: 'exporting', kind: 'export', progress: 0, message: 'Starting' } });
    useStore.getState().watchJob(5000); // its progress, for the lock's card and this button
    // straight to the engine with the reel's own name, so another reel opened meanwhile changes nothing here
    const r = await tool<{ result?: { file?: string }; file?: string }>('export', { project: reel, wait: true }).catch((e) => { set({ error: (e as Error).message }); return null; });
    setExportingReel(null);
    if (useStore.getState().front === reel) void useStore.getState().refresh();
    const file = r?.result?.file ?? r?.file;
    // the new MP4 shown in Finder, selected in its folder, after every export (Sankalp, 9 Dec 2026)
    if (file) { set({ error: null }); void tool('reveal_in_finder', { project: reel, file }).catch(() => undefined); }
  };
  return (
    // while the reel exports only the tab row stays usable: everything here but the window buttons waits, and Export
    // shows the progress (Sankalp, 9 Dec 2026: "only the project row is allowed to be tapped")
    <div className={'topbar' + (exportRuns ? ' export-locked' : '')}>
      <WindowLights />
      <div className="brand"><span className="brand-mark"><FilmStrip size={16} weight="bold" /></span>Reel editor</div>
      {project && (
        <div className="tb-lockable" style={{ display: 'flex', gap: 4 }} inert={exportRuns || undefined}>
          <button className="btn ghost icon" disabled={!project.canUndo || busy || !!lock} onClick={() => run('undo')} title={lock ?? 'Undo (Cmd Z)'}><ArrowCounterClockwise size={16} weight="bold" /></button>
          <button className="btn ghost icon" disabled={!project.canRedo || busy || !!lock} onClick={() => run('redo')} title={lock ?? 'Redo (Shift Cmd Z)'}><ArrowClockwise size={16} weight="bold" /></button>
        </div>
      )}
      <div className="title tb-lockable" inert={exportRuns || undefined}>
        {project ? <EditableTitle className="name" value={project.projectTitle} /> : <span className="name">{front ?? 'Open a reel'}</span>}
        {project && (
          <span className={'status-pill ' + (live ? 'live' : 'draft') + (lock ? ' locked' : '')} title={lock ?? 'Click to switch between Draft and Live'} onClick={() => { if (!lock) void run('set_reel_status', { status: live ? 'draft' : 'live' }); }}>
            {live ? <Check size={12} weight="bold" /> : <NotePencil size={12} weight="bold" />}{live ? 'Live' : 'Draft'}
          </span>
        )}
      </div>
      <div className="right" inert={exportRuns || undefined}>
        {import.meta.env.DEV && project && <SimulateMenu />}
        {front && ( // while a reel opens too, so its loading look can be switched like the editor (Sankalp, 7 Dec 2026)
          <div className={'tb-group' + (exportRuns ? ' off' : '')} inert={exportRuns || undefined}><Seg<Layout> value={layout} onChange={(v) => setSetting({ layout: v })} items={[
            { value: 'wide', label: 'Wide', icon: <Rows size={14} weight="bold" /> },
            { value: 'tall', label: 'Tall', icon: <Columns size={14} weight="bold" /> },
            { value: 'focus', label: 'Distraction free', icon: <CornersOut size={14} weight="bold" /> },
          ]} /></div>
        )}
        {true && ( // in a reel, while one opens, and on Open a reel, where the agent can find a reel and open it
          <button className={'btn md' + (chat ? ' on' : '')} onClick={() => setSetting({ chat: !chat })} title={chat ? 'Close the chat with the agent' : 'Open the chat with the agent'}>
            <ChatCircleText size={16} weight="bold" /> Chat
          </button>
        )}
        <button className={'btn md' + (settingsOpen ? ' on' : '')} disabled={exportRuns} onClick={() => set({ settingsOpen: !settingsOpen })} title="App settings: the appearance and the interface style">
          <Gear size={16} weight="bold" /> App settings
        </button>
        {front && (
          <button className="btn md primary" disabled={exporting || !project || !!lock} onClick={doExport} title={lock ?? "Export an MP4 with the Mac app's own renderer"}>
            <DownloadSimple size={16} weight="bold" /> {exporting || exportRuns ? `Exporting ${pct}%` : 'Export'}
          </button>
        )}
      </div>
    </div>
  );
}

/** Dev only, in the browser copy (Sankalp, 6 Dec 2026): plays transcribing or an audit on the reel in front, so their
 *  look can be judged without the transcriber or Claude. Nothing in the reel changes (lib/simulate.ts). The packaged app is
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
        <Flask size={16} weight="bold" />{sim ? (sim === 'audit' ? 'Simulating audit' : sim === 'export' ? 'Simulating export' : 'Simulating transcribing') : 'Simulate'}<CaretDown size={12} weight="bold" />
      </button>
      {open && (
        <div className="dd-menu sim-dd" role="menu">
          <button role="menuitem" className="dd-item" disabled={!!lock} onClick={() => pick(simulateTranscribing)}>
            <Waveform size={14} weight="bold" /><span className="dd-item-text"><span>Simulate transcribing</span><span className="dd-note">Each video's words come in, then the voice layers</span></span>
          </button>
          <button role="menuitem" className="dd-item" disabled={!!lock} onClick={() => pick(simulateAudit)}>
            <SealCheck size={14} weight="bold" /><span className="dd-item-text"><span>Simulate audit</span><span className="dd-note">Claude reads, audits the sound and checks the rules</span></span>
          </button>
          <button role="menuitem" className="dd-item" disabled={!!lock} onClick={() => pick(simulateExport)}>
            <DownloadSimple size={14} weight="bold" /><span className="dd-item-text"><span>Simulate export</span><span className="dd-note">The reel locks under its progress, then opens again</span></span>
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
