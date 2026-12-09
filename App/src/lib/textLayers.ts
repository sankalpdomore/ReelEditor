// Text layers (Sankalp, 9 Dec 2026: "add text layer and edit text properties"): free words he places over the picture,
// on the Animation layer, each in its own style. Not the captions (the burned-in speech, from the transcript) and not the
// title. As the engine draws them (MacApp/Sources/ReelCore/Captions.swift textLayer and textBuiltIn): the caption font,
// larger, in the middle of the frame, no box, coming in with enter and going out with exit. Sizes and places are frame
// pixels: 1080 wide (1920 tall) for a tall reel, 1920 wide (1080 tall) for a wide one.
import type { Anim, Project } from './types';

export type TextLook = Record<string, any>;

export const isTextLayer = (a: Anim) => a.kind === 'text';
export const landscapeOf = (p: Pick<Project, 'size'>) => !!p.size && p.size[0] > p.size[1];
export const frameOf = (landscape: boolean) => (landscape ? { w: 1920, h: 1080 } : { w: 1080, h: 1920 });

/** A text layer's look before its own fields: the engine's textBuiltIn. */
export function textBuiltIn(landscape: boolean): TextLook {
  return {
    font: 'Advercase', weight: 700, italic: false, size: landscape ? 80 : 90, letterSpacing: 0, lineHeight: 1.1, uppercase: false,
    color: '#ffffff', strokeWidth: 6, strokeColor: '#000000', shadow: 0, shadowColor: '#000000',
    box: 'none', boxColor: '#000000', boxOpacity: 0.8, boxPadX: 16, boxPadY: 10, boxRadius: 18,
    x: 0, y: landscape ? 540 : 960, maxWidth: landscape ? 1600 : 900, align: 'center',
  };
}
export const textLook = (a: Anim, landscape: boolean): TextLook => ({ ...textBuiltIn(landscape), ...(a.style ?? {}) });

export const ENTERS = ['fade', 'pop', 'rise', 'drop', 'slide-left', 'slide-right', 'typewriter', 'none'] as const;
export const EXITS = ['fade', 'pop', 'rise', 'drop', 'slide-left', 'slide-right', 'none'] as const;
export const MOTION_NAME: Record<string, string> = { fade: 'Fade', pop: 'Pop', rise: 'Rise', drop: 'Drop', 'slide-left': 'Slide from the left', 'slide-right': 'Slide from the right', typewriter: 'Typed, letter by letter', none: 'At once' };
export const EXIT_NAME: Record<string, string> = { ...MOTION_NAME, 'slide-left': 'Slide out left', 'slide-right': 'Slide out right' };

const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** Between keyframes (t, value), straight lines as Core Animation draws them. */
function along(keys: [number, number][], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [t0, v0] = keys[i - 1], [t1, v1] = keys[i]; return v0 + (v1 - v0) * ((t - t0) / Math.max(1e-6, t1 - t0)); }
  return keys[keys.length - 1][1];
}

/** How a text layer is drawn t edit seconds into the reel: hidden (null), or its opacity, scale, its move from its place
 *  (frame px, down is plus) and, typed in, how many of its letters show. The engine's enter and exit, its times too. */
export function motion(a: Anim, t: number, frameW: number): { opacity: number; scale: number; dx: number; dy: number; letters: number | null } | null {
  if (t < a.start || t >= a.end) return null;
  const len = a.end - a.start, u = t - a.start;
  const inDur = Math.min(0.45, len / 3), outDur = Math.min(0.4, len / 3);
  const enter = a.enter ?? 'fade', exit = a.exit ?? 'fade';
  let opacity = 1, scale = 1, dx = 0, dy = 0, letters: number | null = null;
  const p = clamp(u / Math.max(1e-6, inDur));
  if (enter === 'fade') opacity = p;
  else if (enter === 'pop') scale = along([[0, 0.4], [inDur * 0.6, 1.1], [inDur, 1]], u);
  else if (enter === 'rise') { opacity = p; dy = 60 * (1 - p); } // up from below
  else if (enter === 'drop') { opacity = p; dy = -60 * (1 - p); } // down from above
  else if (enter === 'slide-left') dx = -frameW * (1 - p);
  else if (enter === 'slide-right') dx = frameW * (1 - p);
  else if (enter === 'typewriter') {
    const n = [...(a.text ?? '')].length, steps = Math.min(n, 40), over = Math.min(1.5, len * 0.4);
    const step = Math.min(steps, Math.floor((u / Math.max(1e-6, over)) * steps) + 1);
    letters = steps ? Math.min(n, Math.ceil((n * step) / steps)) : 0;
  }
  const q = clamp((u - (len - outDur)) / Math.max(1e-6, outDur));
  if (q > 0) {
    if (['fade', 'pop', 'rise', 'drop'].includes(exit)) opacity *= 1 - q;
    if (exit === 'pop') scale *= along([[0, 1], [0.4, 1.08], [1, 0.3]], q);
    else if (exit === 'rise') dy -= 60 * q;
    else if (exit === 'drop') dy += 60 * q;
    else if (exit === 'slide-left') dx -= frameW * q;
    else if (exit === 'slide-right') dx += frameW * q;
  }
  return { opacity, scale, dx, dy, letters };
}

/** What a layer is called on the lane and its card: its words, short. */
export function animName(a: Anim): string {
  if (isTextLayer(a)) return (a.text ?? '').replace(/\s+/g, ' ').trim() || 'Text';
  return a.kind.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()) + (a.text ? `: ${a.text.replace(/\s+/g, ' ')}` : '');
}
