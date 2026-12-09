// While the reel in front exports (Sankalp, 9 Dec 2026): a card over its editor, which is greyed and takes no clicks or
// keys, with how far the export is. It comes from the reel's status (get_status), so it shows whoever started the
// export: Export in the top bar, the agent in the chat or the Mac app. The reel's chat waits under it too; the tabs and Open a reel stay free,
// and it goes away by itself when the MP4 is done (Finder then shows it, see TopBar.tsx and server/chat.ts).
import { DownloadSimple, Stop } from '@phosphor-icons/react';
import { useStore } from '../lib/store';
import { stopSimulation } from '../lib/simulate';

export function ExportLock() {
  const job = useStore((s) => s.job);
  const sim = useStore((s) => s.sim);
  const p = Math.max(0, Math.min(1, job?.progress ?? 0));
  const pct = Math.round(p * 100);
  return (
    <div className="export-lock" role="dialog" aria-modal="true" aria-label="Exporting the reel">
      <div className="export-lock-card card">
        <div className="export-lock-icon"><DownloadSimple size={20} weight="bold" /></div>
        <div className="export-lock-title">Exporting the MP4</div>
        {/* the engine's step ("Rendering 26%") without its own percent, which the bar and the line under it show */}
        <div className="export-lock-message">{(job?.message || 'Starting').replace(/\s*\d+%$/, '')}</div>
        <div className="export-lock-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <span style={{ width: `${Math.max(2, pct)}%` }} />
        </div>
        <div className="export-lock-pct">{pct}%</div>
        <p className="export-lock-note">Editing this reel is off until it is done. Its chat waits too. You can open another reel and chat with it meanwhile.</p>
        {sim === 'export' && (
          <button type="button" className="btn xs" onClick={stopSimulation}><Stop size={12} weight="bold" />Stop simulation</button>
        )}
      </div>
    </div>
  );
}
