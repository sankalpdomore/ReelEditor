// The frames of a clip on the Video lane, as the Mac app draws its filmstrip (Sankalp, 6 Dec 2026: the timeline showed
// plain blocks with names, no picture). Each frame is as tall as the lane and as wide as the video is for that height,
// laid from the block's left edge; each shows the video where the middle of the frame falls in the clip's own part of
// it (its in to its out), so the frames follow trims, reorder and Final view by themselves. Zoomed in, each frame covers
// less time, so more of them differ; the times are rounded to a step (a power of two of seconds, 1/8 s at the finest)
// that is never longer than one frame's time, so a frame made at one zoom is used again at the next.
// Lazy: only the frames in view, and a screen to either side, are asked for (/api/thumb, which makes each once with
// ffmpeg and keeps it in the reel's cache). A still image added as a clip is one picture, so it asks for one frame.
import { useEffect, useSyncExternalStore, type RefObject } from 'react';

// What part of the canvas is in view, in canvas x (0 is 0:00): set by the timeline's scroll, read by every strip, so a
// scroll redraws the strips and not the whole timeline. Rounded to 64 px so a slow scroll does not redraw on each pixel.
let view: [number, number] = [0, 2000];
const subs = new Set<() => void>();
const viewStore = { get: () => view, sub: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; } };

/** Keeps the view up to date from the timeline's scroller; lead is the room before 0:00, and shown changes when the
 *  scroller comes and goes (no reel open, no scroller). */
export function useFilmstripView(scroller: RefObject<HTMLDivElement | null>, lead: number, shown: unknown) {
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      const a = Math.floor((el.scrollLeft - lead) / 64) * 64, b = Math.ceil((el.scrollLeft - lead + el.clientWidth) / 64) * 64;
      if (a === view[0] && b === view[1]) return;
      view = [a, b];
      subs.forEach((f) => f());
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    el.addEventListener('scroll', on, { passive: true });
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => { el.removeEventListener('scroll', on); ro.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, [scroller, lead, shown]);
}

type Props = {
  project: string;
  file: string;
  from: number; // the part of the video the block plays, in the video's own seconds
  to: number;
  left: number; // where the block is on the canvas, and how wide and tall its strip is
  w: number;
  h: number;
  aspect: number; // the video's width over its height
};

export function Filmstrip({ project, file, from, to, left, w, h, aspect }: Props) {
  const [v0, v1] = useSyncExternalStore(viewStore.sub, viewStore.get);
  if (w < 4 || to <= from || !/\.(mp4|mov|m4v)$/i.test(file)) return null;
  const tw = Math.max(16, Math.round(h * (aspect > 0 ? aspect : 16 / 9)));
  const per = ((to - from) * tw) / w; // the video's seconds under one frame
  const step = Math.max(0.125, 2 ** Math.floor(Math.log2(Math.max(per, 1e-3))));
  const still = file.includes('/_stills/');
  const margin = v1 - v0;
  const first = Math.max(0, Math.floor((v0 - margin - left) / tw)), last = Math.min(Math.ceil(w / tw) - 1, Math.floor((v1 + margin - left) / tw));
  const frames: { k: number; t: number }[] = [];
  for (let k = first; k <= last; k++) {
    const mid = from + ((k + 0.5) * tw / w) * (to - from);
    const t = still ? from : Math.min(Math.max(from, Math.round(mid / step) * step), Math.max(from, to - 0.05));
    frames.push({ k, t: Math.round(t * 1000) / 1000 });
  }
  return (
    <div className="filmstrip" aria-hidden>
      {frames.map(({ k, t }) => (
        <img key={k} className="film-frame" draggable={false} alt="" decoding="async"
          src={`/api/thumb?${new URLSearchParams({ project, path: file, t: String(t) })}`}
          style={{ left: k * tw, width: tw, height: h }}
          onLoad={(e) => { e.currentTarget.style.visibility = ''; e.currentTarget.classList.add('in'); }}
          onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
      ))}
    </div>
  );
}
