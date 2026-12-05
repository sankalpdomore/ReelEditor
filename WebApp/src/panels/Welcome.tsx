// The Open a reel page: every project in the projects folder as a card, with its length and how many cuts it has.
import { FilmStrip } from '@phosphor-icons/react';
import { useStore } from '../lib/store';
import type { ProjectSummary } from '../lib/types';
import { timecode } from '../lib/time';

export function Welcome({ projects, home }: { projects: ProjectSummary[]; home: string }) {
  const open = useStore((s) => s.open);
  return (
    <div className="welcome">
      <h1>Open a reel</h1>
      <div className="note">Projects in {home}</div>
      <div className="project-grid">
        {projects.map((p) => (
          <div key={p.name} className="project-card" onClick={() => open(p.name)}>
            <FilmStrip size={20} weight="bold" color="var(--muted)" />
            <span className="name">{p.title || p.name}</span>
            <span className="meta">{timecode(p.duration)} of {timecode(p.editDuration)}, {p.cuts} {p.cuts === 1 ? 'cut' : 'cuts'}</span>
          </div>
        ))}
        {projects.length === 0 && <div className="note">No projects here yet.</div>}
      </div>
    </div>
  );
}
