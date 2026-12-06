// Files dropped on the timeline, or on Open a reel (Sankalp, 6 Dec 2026: "All I do is drop in the videos and some images
// in the timeline"): several at once go in together, in the order they were dropped. Videos become clips (add_clip),
// images still clips of 3 s (add_image), audio a layer on the Voice lane (add_audio_overlay); each is one undo step.
// Where they are: the Electron app knows each file's path (webUtils.getPathForFile). A browser tab is never told, so it
// sends each file to the server (/api/upload), which writes it beside the reel in _dropped/<reel>/ and gives its path:
// a copy, where Electron reads the file where it is.
import { native } from '../native';
import { tool } from './api';

export const VIDEO = /\.(mp4|mov|m4v)$/i;
export const IMAGE = /\.(png|jpe?g|heic|heif|webp|gif|tiff?|bmp)$/i;
export const AUDIO = /\.(mp3|wav|m4a|aac|aiff?|caf|flac)$/i;
export const PROJECT = /\.json$/i;
export type Kind = 'video' | 'image' | 'audio' | 'project' | null;
export const kindOf = (name: string): Kind => (VIDEO.test(name) ? 'video' : IMAGE.test(name) ? 'image' : AUDIO.test(name) ? 'audio' : PROJECT.test(name) ? 'project' : null);

/** The paths of dropped files on this Mac, in drop order: read in Electron, uploaded from a browser tab. Files of a kind
 *  the app does not take are left out. */
export async function pathsOf(files: File[], project: string | null, onStep?: (text: string) => void): Promise<string[]> {
  const usable = files.filter((f) => kindOf(f.name));
  if (native) return usable.map((f) => native!.pathForFile(f)).filter(Boolean);
  const out: string[] = [];
  for (const [k, f] of usable.entries()) {
    if (kindOf(f.name) === 'project') continue; // a project file is opened where it is saved, never copied
    onStep?.(usable.length > 1 ? `Copying ${f.name} (${k + 1} of ${usable.length})` : `Copying ${f.name}`);
    const q = new URLSearchParams({ name: f.name, ...(project ? { project } : {}) });
    const r = await fetch(`/api/upload?${q}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f });
    const j = await r.json();
    if (!j.ok) throw new Error(`${f.name}: ${j.data}`);
    out.push(j.data.path);
  }
  return out;
}

/** Where dropped files go: before or after a clip (videos and images), and the edit time the audio starts at. */
export type Place = { before?: string; after?: string; at: number };

/** Adds the files to the reel in order: each video or image goes after the one before it, each sound starts where the one
 *  before it ends. Gives what was made, one line each, and stops at the first file that fails. */
export async function addFiles(project: string, paths: string[], place: Place, onStep?: (text: string) => void): Promise<string[]> {
  const made: string[] = [];
  let where: { before?: string; after?: string } = place.before ? { before: place.before } : place.after ? { after: place.after } : {};
  let at = place.at;
  for (const [k, p] of paths.entries()) {
    const name = p.split('/').pop()!, kind = kindOf(name);
    onStep?.(paths.length > 1 ? `Adding ${name} (${k + 1} of ${paths.length})` : `Adding ${name}`);
    if (kind === 'video' || kind === 'image') {
      const r = await tool<{ created: string }>(kind === 'video' ? 'add_clip' : 'add_image', { project, path: p, ...where });
      where = { after: r.created };
      made.push(`${kind === 'video' ? 'Clip' : 'Image'} ${r.created}, ${name}`);
    } else if (kind === 'audio') {
      const r = await tool<{ created: string }>('add_audio_overlay', { project, path: p, start: at });
      const pr = await tool<{ audioOverlays?: { id: string; start: number; in?: number; out?: number; duration: number }[] }>('get_project', { project, words: false });
      const o = pr.audioOverlays?.find((x) => x.id === r.created);
      if (o) at = o.start + ((o.out ?? o.duration) - (o.in ?? 0));
      made.push(`Sound ${r.created}, ${name}`);
    }
  }
  return made;
}
