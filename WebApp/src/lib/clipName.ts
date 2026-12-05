// The name a clip is shown by in the transcript's clip head and on the timeline (Sankalp, 5 Dec 2026).
// get_project gives every clip a label, but most labels are defaults the engine filled in, not names someone chose:
// the main video's label is its file name when imported (and goes stale when the main video is swapped, as the demo's
// first clip says test.mp4 over demo backdrop.mp4), a clip added from a file gets humanClipLabel of that file, and a
// clip of another video with no label falls back to its source id (s2). So the label counts as the clip's own name
// only when it is none of these: not a file name (ending in a video or audio extension), not the source id and not the
// readable default of the clip's own file. Otherwise the clip is shown by its file's base name. A name typed through
// rename_clip that happens to match one of these defaults shows the file name instead, which reads the same.
import type { Clip } from './types';

export const fileBase = (file: string) => file.split('/').pop() ?? file;

const MEDIA_FILE = /\.(mp4|mov|m4v|webm|mkv|avi|wav|mp3|m4a|aac)$/i;

// A port of ReelCore's humanClipLabel (EDL.swift): the base name without its extension, build tokens at the end dropped,
// dashes and underscores made spaces, "part2" split to "part 2", the first letter capital.
export function humanClipLabel(file: string): string {
  const last = fileBase(file);
  const base = last.replace(/\.[A-Za-z0-9]{2,4}$/, '');
  const tokens = base.split(/[-_ ]/).filter(Boolean);
  const build = /^(voiced|v\d+|pip|captioned|original|heygen|\d+(\.\d+)?x)$/i;
  while (tokens.length > 1 && build.test(tokens[tokens.length - 1])) tokens.pop();
  const words = tokens.flatMap((t) => { const m = /^([A-Za-z]+)(\d+)$/.exec(t); return m ? [m[1], m[2]] : [t]; });
  const text = words.join(' ').trim();
  return text ? text[0].toUpperCase() + text.slice(1) : last;
}

// The clip's own name, or null when its label is only a default.
export function ownClipName(clip: Clip): string | null {
  const label = (clip.label ?? '').trim();
  if (!label || MEDIA_FILE.test(label) || label === clip.source || label === humanClipLabel(clip.file)) return null;
  return label;
}

export const clipName = (clip: Clip) => ownClipName(clip) ?? fileBase(clip.file);
