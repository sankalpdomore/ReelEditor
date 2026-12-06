// Time in the reel, as the Swift app counts it. Edit time is the clips end to end before cuts (the time words and cuts
// are given in); output time is the reel as it plays, the cuts left out. A segment is a kept piece: a stretch of one
// source file (in to out) that plays from outStart to outEnd in the reel.
import type { Clip, Project, Segment } from './types';

export function timecode(t: number): string {
  const s = Number.isFinite(t) ? Math.max(0, t) : 0; // a paragraph with no words yet has no start
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
}

// The segment playing at an output time, or the last one.
export function segmentAt(p: Project, out: number): Segment | undefined {
  return p.segments.find((g) => out >= g.outStart && out < g.outEnd) ?? p.segments[p.segments.length - 1];
}

function clipOf(p: Project, id: string): Clip | undefined { return p.clips.find((c) => c.id === id); }

// An edit time as output time, or null when it falls in a cut.
export function editToOutput(p: Project, t: number): number | null {
  for (const g of p.segments) {
    const c = clipOf(p, g.clip);
    if (!c) continue;
    const src = c.in + (t - c.editStart);
    if (t >= c.editStart && t < c.editEnd && src >= g.in - 1e-6 && src < g.out) return g.outStart + (src - g.in);
  }
  return null;
}

// An edit time as output time, a time inside a cut taken to where the reel goes on after it: for drawing in Final view.
export function outputOf(p: Project, t: number): number {
  for (const g of p.segments) {
    const c = clipOf(p, g.clip);
    if (!c) continue;
    const e0 = c.editStart + (g.in - c.in), e1 = e0 + (g.out - g.in);
    if (t < e0) return g.outStart;
    if (t < e1) return g.outStart + (t - e0);
  }
  return p.duration;
}

// An output time as edit time.
export function outputToEdit(p: Project, out: number): number {
  const g = segmentAt(p, out);
  if (!g) return 0;
  const c = clipOf(p, g.clip);
  const src = g.in + (Math.min(out, g.outEnd) - g.outStart);
  return c ? c.editStart + (src - c.in) : src;
}
