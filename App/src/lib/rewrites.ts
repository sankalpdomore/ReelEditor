// The transcript says what the captions say (Sankalp, 8 Dec 2026): a caption rewrite (edit_caption, a stretch whose
// captions say other words, the sound untouched) shows in the transcript too, so its capitals, punctuation and fixed
// words read the same on the left as on the video. As the engine lays a rewrite in (EDL.swift rewritten), the caption
// words whose middle is inside its stretch give way to its text: word for word when the counts match, else the text's
// words share the stretch by their length. Each shows on the spoken word playing at its time; a spoken word with none
// shows as nothing.
import type { Project } from './types';
import { captionWords } from './captions';

export type CaptionRewrite = { id: string; start: number; end: number; text: string };

const keyOf = (w: { w: string; s: number }) => `${Math.round(w.s * 1000)}:${w.w}`;

/** What each caption word reads as after the rewrites, by its time and word; words no rewrite covers are left out. */
export function rewriteMap(p: Project): Map<string, string> {
  const map = new Map<string, string>();
  const list = ((p as Project & { captionRewrites?: CaptionRewrite[] }).captionRewrites ?? []).slice().sort((a, b) => a.start - b.start);
  if (!list.length) return map;
  const words = captionWords(p);
  for (const r of list) {
    const inside = words.filter((w) => { const m = (w.s + w.e) / 2; return m >= r.start && m < r.end; });
    const tokens = r.text.split(/\s+/).filter(Boolean);
    if (!inside.length || !tokens.length) continue;
    const shown: string[] = inside.map(() => '');
    if (tokens.length === inside.length) tokens.forEach((t, k) => { shown[k] = t; });
    else {
      // as the engine times them: the text's words share the stretch from the first spoken word's start to the last
      // one's end, each by its length; each goes with the spoken word playing at its middle, so the words sit where
      // the captions show them
      const s0 = inside[0].s, e0 = inside[inside.length - 1].e;
      const total = tokens.reduce((n, t) => n + Math.max(1, t.length), 0);
      let t = s0;
      for (const tok of tokens) {
        const d = ((e0 - s0) * Math.max(1, tok.length)) / Math.max(1, total), mid = t + d / 2;
        t += d;
        let i = inside.findIndex((w) => mid >= w.s && mid < w.e);
        if (i < 0) { // in a pause between words: the nearest one
          let best = Infinity;
          inside.forEach((w, k) => { const gap = Math.min(Math.abs(mid - w.s), Math.abs(mid - w.e)); if (gap < best) { best = gap; i = k; } });
        }
        shown[i] = shown[i] ? `${shown[i]} ${tok}` : tok;
      }
    }
    inside.forEach((w, k) => map.set(keyOf(w), shown[k]));
  }
  return map;
}

/** A word as the captions read it: the rewrite's text for it, or the word as spoken. */
export function shownWord(map: Map<string, string>, w: { w: string; s: number }): string {
  const v = map.get(keyOf(w));
  return v === undefined ? w.w : v;
}
