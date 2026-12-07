// Split screen, picture in picture and floating windows in the browser preview (Sankalp, 7 Dec 2026): the same sums as
// the engine's Frames.swift and Compositor.swift, so the preview draws what the export renders. Each is a video overlay
// whose window has a mode: split divides the frame between the reel's own picture and its video, each cropped to fill
// its half round its focus point; pip and float are windows over the picture (float moves by its keyframes). The old
// face windows (no mode) are drawn here too.
import type { AudioOverlay, Project } from './types';

export type CropFocus = { x: number; y: number; zoom: number };
export type SplitLayout = { layout: 'stack' | 'side'; ratio: number; at: 'top' | 'bottom' | 'left' | 'right'; gap?: number; line?: string; main?: CropFocus; captions?: 'seam' | 'bottom' };
export type WindowMove = { at: number; x: number; y: number; dur: number; w?: number; ease?: 'linear' | 'in' | 'out' };
export type WindowSound = 'reel' | 'video' | 'voice' | 'none';
export type FaceWindow = {
  x: number; y: number; w: number; ratio?: number; radius?: number; place?: { zoom: number; x: number; y: number }; moves?: WindowMove[];
  mode?: 'split' | 'pip' | 'float'; split?: SplitLayout; focus?: CropFocus; border?: boolean; shadow?: boolean; sound?: WindowSound; motion?: string; corner?: 'tl' | 'tr' | 'bl' | 'br';
};
export type WindowKind = 'split' | 'pip' | 'float' | 'face';
type Rect = { x: number; y: number; w: number; h: number };

export function windowKind(o: AudioOverlay): WindowKind | null {
  const w = o.window;
  if (!w) return null;
  return w.mode === 'split' && w.split ? 'split' : w.mode === 'pip' ? 'pip' : w.mode === 'float' ? 'float' : 'face';
}
export const KIND_NAME: Record<WindowKind, string> = { split: 'Split screen', pip: 'Picture in picture', float: 'Floating window', face: 'Face window' };

/** The two regions of a split, top left space, px of a frame W by H: the one its video fills and the reel's own. */
export function splitRects(sp: SplitLayout, W: number, H: number): { video: Rect; main: Rect } {
  const g = ((sp.gap ?? 0) * W) / 1080;
  let a: Rect, b: Rect;
  if (sp.layout === 'side') {
    const cut = Math.round(W * sp.ratio);
    a = { x: 0, y: 0, w: Math.max(2, cut - g / 2), h: H };
    b = { x: cut + g / 2, y: 0, w: Math.max(2, W - cut - g / 2), h: H };
  } else {
    const cut = Math.round(H * sp.ratio);
    a = { x: 0, y: 0, w: W, h: Math.max(2, cut - g / 2) };
    b = { x: 0, y: cut + g / 2, w: W, h: Math.max(2, H - cut - g / 2) };
  }
  const first = sp.at === 'top' || sp.at === 'left';
  return first ? { video: a, main: b } : { video: b, main: a };
}

/** A picture pw by ph cropped to fill a box: where the whole picture goes, round its focus point, times zoom. */
export function cover(pw: number, ph: number, box: Rect, focus?: CropFocus): Rect {
  const f = focus ?? { x: 0.5, y: 0.5, zoom: 1 };
  const s = Math.max(box.w / Math.max(1, pw), box.h / Math.max(1, ph)) * f.zoom;
  const w = pw * s, h = ph * s;
  const x = Math.min(box.x, Math.max(box.x + box.w - w, box.x + box.w / 2 - f.x * w));
  const y = Math.min(box.y, Math.max(box.y + box.h - h, box.y + box.h / 2 - f.y * h));
  return { x, y, w, h };
}

const ease = (name: string | undefined, u: number) => name === 'linear' ? u : name === 'in' ? u * u : name === 'out' ? 1 - (1 - u) * (1 - u) : u * u * (3 - 2 * u);

/** Where a window is (x its left edge, y its middle, shares of the frame) and how wide, at local seconds into it. */
export function windowFrameAt(win: FaceWindow, local: number): { x: number; y: number; w: number } {
  let { x, y, w } = win;
  for (const m of win.moves ?? []) {
    const u = m.dur > 0 ? Math.max(0, Math.min(1, (local - m.at) / m.dur)) : local >= m.at ? 1 : 0;
    const k = ease(m.ease, u);
    x += (m.x - x) * k; y += (m.y - y) * k;
    if (m.w !== undefined) w += (m.w - w) * k;
    if (u < 1) break;
  }
  return { x, y, w };
}

/** The windows showing at the playhead (output time before the speed, as the segments count it; a piece's outStart is
 *  after the speed), each with its local seconds into it. */
export function windowsAt(p: Project, out: number): { o: AudioOverlay; local: number }[] {
  const sp = p.speed || 1, found: { o: AudioOverlay; local: number }[] = [];
  for (const o of p.audioOverlays ?? []) {
    if (!o.window) continue;
    const pc = (o.pieces ?? []).find((x) => out >= x.outStart * sp && out < x.outStart * sp + (x.fileOut - x.fileIn));
    if (pc) found.push({ o, local: pc.fileIn - (o.in ?? 0) + (out - pc.outStart * sp) });
  }
  return found;
}

/** Whether a window's own sound is heard: the old face window's always is, a new one's only with sound video. */
export const windowHeard = (o: AudioOverlay) => !o.window || !o.window.sound || o.window.sound === 'video';

type Pic = HTMLVideoElement | null | undefined;
const ready = (v: Pic): v is HTMLVideoElement => !!v && v.readyState >= 2 && v.videoWidth > 0;

function round(ctx: CanvasRenderingContext2D, r: Rect, radius: number) {
  const k = Math.max(0, Math.min(radius, r.w / 2, r.h / 2));
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, k);
}

/** Draws the windows showing at `out` on a canvas W by H laid over the video, the reel's own picture (main) under a split.
 *  Returns whether anything was drawn, so the canvas can stay empty (and the video show through) otherwise. */
export function drawWindows(ctx: CanvasRenderingContext2D, W: number, H: number, p: Project, out: number, main: Pic, videoOf: (id: string) => Pic): boolean {
  ctx.clearRect(0, 0, W, H);
  const showing = windowsAt(p, out);
  if (!showing.length) return false;
  const k = W / 1080; // px of a 1080 wide frame, as the compositor sizes the windows' corners, border and shadow
  const split = showing.find((x) => windowKind(x.o) === 'split' && ready(videoOf(x.o.id)));
  if (split?.o.window?.split) {
    const sp = split.o.window.split, r = splitRects(sp, W, H);
    ctx.fillStyle = sp.line ?? '#000000';
    ctx.fillRect(0, 0, W, H);
    for (const [pic, box, focus] of [[main, r.main, sp.main], [videoOf(split.o.id), r.video, split.o.window.focus]] as const) {
      if (!ready(pic)) continue;
      const c = cover(pic.videoWidth, pic.videoHeight, box, focus);
      ctx.save(); ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip();
      ctx.drawImage(pic, c.x, c.y, c.w, c.h);
      ctx.restore();
    }
  }
  for (const { o, local } of showing) {
    const win = o.window!, pic = videoOf(o.id);
    if (windowKind(o) === 'split' || !ready(pic)) continue;
    const at = windowFrameAt(win, local);
    const ww = Math.max(2, at.w * W), wh = Math.max(2, win.ratio ? ww * win.ratio : (ww * pic.videoHeight) / pic.videoWidth);
    const box = { x: at.x * W, y: at.y * H - wh / 2, w: ww, h: wh };
    const radius = (win.radius ?? 40) * k, B = win.border === false ? 0 : Math.max(2, 3 * k);
    ctx.save();
    if (win.shadow !== false) {
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 30 * k / 2; ctx.shadowOffsetY = 6 * k;
      round(ctx, box, radius); ctx.fillStyle = B ? '#333333' : '#000000'; ctx.fill();
    }
    ctx.restore();
    if (B) { ctx.save(); round(ctx, box, radius); ctx.fillStyle = '#333333'; ctx.fill(); ctx.restore(); }
    const inner = { x: box.x + B, y: box.y + B, w: box.w - 2 * B, h: box.h - 2 * B };
    ctx.save(); round(ctx, inner, Math.max(0, radius - B)); ctx.clip();
    let c: Rect;
    if (win.focus || !win.place) c = cover(pic.videoWidth, pic.videoHeight, box, win.focus);
    else {
      // the old face window: cropped to fill round the middle, then zoomed and moved by its place
      const base = cover(pic.videoWidth, pic.videoHeight, box);
      const pl = win.place, cx = box.x + box.w / 2, cy = box.y + box.h / 2;
      c = { x: cx + (base.x - cx) * pl.zoom + pl.x * box.w, y: cy + (base.y - cy) * pl.zoom + pl.y * box.h, w: base.w * pl.zoom, h: base.h * pl.zoom };
    }
    ctx.drawImage(pic, c.x, c.y, c.w, c.h);
    ctx.restore();
  }
  return true;
}
