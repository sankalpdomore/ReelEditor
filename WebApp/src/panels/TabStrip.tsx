// The row of open projects under the top bar, each with its Draft or Live pill and a close button, then New / Open
// project, which goes back to the list of projects.
import { EditableTitle } from '../ui/EditableTitle';
import { Plus, X, NotePencil } from '@phosphor-icons/react';
import { useStore } from '../lib/store';

export function TabStrip({ titles }: { titles: Record<string, string> }) {
  const { tabs, front, open, close, set } = useStore();
  return (
    <div className="tabstrip">
      {tabs.map((t) => (
        <div key={t} className={'tab' + (t === front ? ' on' : '')} onClick={() => open(t)} title={t}>
          <span className="status-pill draft"><NotePencil size={12} weight="bold" />Draft</span>
          <EditableTitle className="tab-name" value={titles[t] ?? t} name={t} />
          <span className="x" onClick={(e) => { e.stopPropagation(); close(t); }} title="Close tab"><X size={12} weight="bold" /></span>
        </div>
      ))}
      <button className={'tab-new' + (front === null ? ' on' : '')} onClick={() => set({ front: null, project: null })}><Plus size={12} weight="bold" /> New / Open project</button>
    </div>
  );
}
