// A caption style's tile on the Captions card (Sankalp, 7 Dec 2026): a short sample line, "this is the best library", said
// word by word in the style itself, drawn with the same renderer as the caption over the video (CaptionArt.tsx) from the
// preset's own settings as the engine gives them (list_caption_presets), so the tile looks like what export renders. It
// plays while the pointer is on it and rests on the moment "best" is said otherwise, and it stays still when the system
// asks for reduced motion. The styles that put a word behind the speaker draw a head between the giant word and the line.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CaptionArt, type CapStyle, type CapWord } from './CaptionArt';

const SAMPLE = ['this', 'is', 'the', 'best', 'library'];
const EM = 3; // "best" is the highlighted word, so the styles with a word behind you have one
const STEP = 0.36, LEAD = 0.3, HOLD = 0.9;
/** The tile's frame is this many style pixels wide: a close crop of the 1080 wide reel, so the words read at tile size. */
const V = 760;

const WORDS: CapWord[] = SAMPLE.map((w, i) => ({ w, s: LEAD + i * STEP, e: LEAD + i * STEP + STEP - 0.04, em: i === EM }));
const CYCLE = WORDS[WORDS.length - 1].e + HOLD;

/** The sample's lines as the engine breaks them: at the style's word limit, or before the line would run past its width. */
function sampleLines(s: CapStyle): CapWord[][] {
  const most = Math.max(1, s.maxWords ?? 3), width = Math.min(s.maxWidth ?? 900, V - 80), size = s.size ?? 95;
  const wide = (ws: CapWord[]) => ws.reduce((n, w) => n + w.w.length * size * 0.56, 0) + size * 0.28 * Math.max(0, ws.length - 1);
  const out: CapWord[][] = [];
  let cur: CapWord[] = [];
  for (const w of WORDS) {
    if (cur.length && wide([...cur, w]) > width) { out.push(cur); cur = []; }
    cur.push(w);
    if (cur.length >= most) { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  return out;
}

/** A head and shoulders, the speaker the giant word stands behind. */
function Head({ w, h }: { w: number; h: number }) {
  const r = h * 0.2;
  return (
    <svg className="cap-head" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', left: 0, top: 0 }} aria-hidden>
      <circle cx={w / 2} cy={h * 0.5} r={r} fill="#4a525e" />
      <path d={`M ${w / 2 - r * 2.6} ${h} Q ${w / 2 - r * 2.4} ${h * 0.72} ${w / 2} ${h * 0.72} Q ${w / 2 + r * 2.4} ${h * 0.72} ${w / 2 + r * 2.6} ${h} Z`} fill="#4a525e" />
    </svg>
  );
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function CaptionTile({ style, behind, playing, label }: { style: CapStyle; behind: boolean; playing: boolean; label: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // the still frame: just after "best" is said, with the line already in
  const rest = WORDS[EM].s + 0.3;
  const [t, setT] = useState(rest);
  useEffect(() => {
    if (!playing || reduced()) { setT(rest); return; }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => { setT(((now - t0) / 1000) % CYCLE); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, rest]);

  let art: ReactNode = label;
  if (size && size.w > 0) {
    const k = size.w / V, vh = size.h / k;
    // the giant word fitted to the tile: no wider than most of it, no taller than most of its height
    const s: CapStyle = { ...style, maxWidth: Math.min(style.maxWidth ?? 900, V - 80),
      ...(behind ? { behindWidth: V * 0.8, behindMaxSize: Math.min(style.behindMaxSize ?? 500, vh * 0.62) } : {}) };
    const lines = sampleLines(s);
    // the line under way: the last one that has come in by t (the first before any has)
    const line = [...lines].reverse().find((l) => l[0].s <= t) ?? lines[0];
    const lineY = behind ? size.h * 0.8 : size.h / 2;
    art = (
      <CaptionArt style={s} words={line} t={t} start={line[0].s} k={k} frameW={V}
        at={{ x: size.w / 2, y: lineY }} behindAt={{ x: size.w / 2, y: size.h * 0.4 }}
        figure={behind ? <Head w={size.w} h={size.h} /> : undefined} />
    );
  }
  return <span ref={ref} className={'lc-preset-pic' + (behind ? ' k-behind' : '')}>{art}</span>;
}
