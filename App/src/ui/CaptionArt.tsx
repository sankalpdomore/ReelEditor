// One caption line drawn in the page the way the engine draws it in the export (MacApp/Sources/ReelCore/Captions.swift,
// lineImage and entrance), from the caption style's own fields: its font, weight, italic, size, case and letter spacing
// in the engine's fonts (captionFonts.css), the text, outline and shadow colours, the box behind the line or behind the
// word being spoken, the spoken word's colour and scale, the words still to come and the ones already said, the
// highlighted words in their own font, colour and scale, the giant word behind the speaker, and the line's entrance.
// The preview's caption over the video and the style tiles of the Captions card both draw with it (Sankalp, 7 Dec 2026),
// so what they show is what the export renders. Sizes are the style's frame pixels (1080 wide, or 1920 on a landscape
// frame) times k, the pixels of the box it is drawn in for one of them.
import type { CSSProperties, ReactNode } from 'react';

export type CapStyle = Record<string, any>;
export type CapWord = { w: string; s: number; e: number; em?: boolean };

const pick = (v?: string | null) => (v && v !== 'none' && v !== 'auto' ? v : null);

/** How a line looks t seconds after it came in, as the engine's entrance: its opacity, scale and how far it still rises. */
export function entrance(kind: string | undefined, t: number): { opacity: number; scale: number; rise: number } {
  const d = 0.18;
  if (t >= d * 1.6) return { opacity: 1, scale: 1, rise: 0 };
  const p = Math.max(0, Math.min(1, t / d));
  if (kind === 'fade') return { opacity: p, scale: 1, rise: 0 };
  if (kind === 'pop') return { opacity: Math.min(1, p * 2), scale: t < d ? 0.6 + 0.5 * p : 1.1 - 0.1 * Math.min(1, (t - d) / (d * 0.6)), rise: 0 };
  if (kind === 'rise') return { opacity: p, scale: 1, rise: (1 - p) * 30 };
  return { opacity: 1, scale: 1, rise: 0 };
}

function cased(s: CapStyle, w: string): string { return s.uppercase ? w.toUpperCase() : s.lowercase ? w.toLowerCase() : w; }

function hexAlpha(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const r = parseInt(n.slice(0, 2), 16), g = parseInt(n.slice(2, 4), 16), b = parseInt(n.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** The text of a word in the style: its font, outline and shadow, at k. */
function textLook(s: CapStyle, k: number, em: boolean): CSSProperties {
  const font = (em && s.emphasisFont) || s.font || 'Advercase';
  const weight = (em && s.emphasisWeight) || s.weight || 700;
  const italic = em && s.emphasisItalic != null ? s.emphasisItalic : !!s.italic;
  const size = (s.size ?? 95) * k * (em ? s.emphasisScale ?? 1 : 1);
  const stroke = (s.strokeWidth ?? 0) * k, shadow = (s.shadow ?? 0) * k;
  return {
    fontFamily: `'${font}', Inter, system-ui, sans-serif`, fontWeight: weight, fontStyle: italic ? 'italic' : 'normal', fontSize: size,
    letterSpacing: (s.letterSpacing ?? 0) * k, lineHeight: 1.15, whiteSpace: 'pre',
    // the engine strokes twice the width centred on the letters, then fills over it: the outline shows outside only
    ...(stroke > 0 ? { WebkitTextStroke: `${stroke * 2}px ${s.strokeColor ?? '#000000'}`, paintOrder: 'stroke fill' } : {}),
    ...(shadow > 0 ? { textShadow: `0 0 ${shadow}px ${hexAlpha(s.shadowColor ?? '#000000', 0.9)}` } : {}),
  };
}

/** A caption line at time t (the same clock as the words' s and e), in a box k pixels to the style's frame pixel. at: where
 *  the middle of the line sits in that box; behindAt: where the giant word's middle sits. figure: drawn between the giant
 *  word and the line (a speaker, for the styles that put a word behind them). */
export function CaptionArt({ style: s, words, t, start, k, at, behindAt, figure, frameW }: {
  style: CapStyle; words: CapWord[]; t: number; start: number; k: number; at: { x: number; y: number }; behindAt?: { x: number; y: number }; figure?: ReactNode; frameW: number;
}) {
  const letters = s.letters && s.letters !== 'none' ? (s.letters as string) : null;
  const behind = !!s.behind && !s.behindFront;
  // the word being spoken: the last one that has started
  let active = -1;
  words.forEach((w, i) => { if (w.s <= t) active = i; });
  const front = words.map((w, i) => ({ w, i })).filter(({ w }) => !(behind && w.em));
  const giant = behind ? words.find((w) => w.em && w.s <= t) : undefined;
  const ent = entrance(s.animation, Math.max(0, t - start));
  const highlight = pick(s.highlight), upcoming = pick(s.upcoming), spokenColour = pick(s.spoken);
  const upcomingAlpha = Math.max(0, Math.min(1, s.upcomingOpacity ?? 1));
  const box = s.box ?? 'none';
  const boxFill = hexAlpha(s.boxColor ?? '#000000', s.boxOpacity ?? 1);
  const padX = (s.boxPadX ?? 16) * k, padY = (s.boxPadY ?? 10) * k, radius = (s.boxRadius ?? 18) * k;
  const activeScale = Math.max(1, Math.min(1.6, s.activeScale ?? 1));
  const space = (s.size ?? 95) * k * 0.28;

  const wordEls = front.map(({ w, i }) => {
    const later = active >= 0 ? i > active : true, earlier = active >= 0 && i < active;
    if (letters && t < w.s) return null; // its letters have not come yet
    let colour: string = s.color ?? '#ffffff';
    if (earlier && spokenColour) colour = spokenColour;
    if (later && upcoming) colour = upcoming;
    if (w.em && pick(s.emphasisColor)) colour = s.emphasisColor;
    if (i === active && highlight) colour = highlight;
    const alpha = later && !letters ? upcomingAlpha : 1;
    let text = cased(s, w.w);
    // typed: a character at a time from when the word starts, at most 18 a second
    if (letters === 'type') text = text.slice(0, Math.max(0, Math.min(text.length, Math.floor((t - w.s) * 18) + 1)));
    const flip = letters === 'flip' ? Math.max(0, Math.min(1, (t - w.s) / 0.25)) : 1;
    const base = textLook(s, k, !!w.em);
    // the spoken word set in a larger size, as the engine does, so the line makes room for it
    const grow = i === active && activeScale > 1.001 ? activeScale : 1;
    const look: CSSProperties = {
      ...base, fontSize: (base.fontSize as number) * grow, color: colour, opacity: alpha, display: 'inline-block', position: 'relative',
      transform: flip < 1 ? `perspective(${200 * k}px) rotateX(${(1 - flip) * 90}deg)` : undefined,
      ...(box === 'word' && i === active ? { background: boxFill, padding: `${padY}px ${padX}px`, margin: `${-padY}px ${-padX}px`, borderRadius: radius } : {}),
    };
    return <span key={i} style={look}>{text}</span>;
  });
  const cursor = letters === 'type' && active >= 0 ? <span style={{ display: 'inline-block', width: (s.size ?? 95) * k * 0.55, height: (s.size ?? 95) * k * 0.95, marginLeft: space * 0.3, background: highlight ?? s.color ?? '#39ff14', verticalAlign: 'middle', opacity: Math.floor(t * 2.5) % 2 ? 0.25 : 1 }} /> : null;

  // the giant word, fitted to the style's width for it and no larger than its most
  let giantEl: ReactNode = null;
  if (giant && behindAt) {
    const font = s.behindFont ?? s.emphasisFont ?? s.font ?? 'Inter';
    const word = s.uppercase || letters === 'rise' ? giant.w.toUpperCase() : giant.w;
    const width = (s.behindWidth ?? (frameW > 1080 ? 1500 : 950)) * k;
    const size = Math.min(width / Math.max(1, word.length * 0.56), (s.behindMaxSize ?? 500) * k);
    const colour = pick(s.behindColor) ?? pick(s.emphasisColor) ?? '#ffffff';
    const rise = letters === 'rise' ? Math.max(0, Math.min(1, (t - giant.s) / 0.35)) : 1;
    giantEl = (
      <div style={{ position: 'absolute', left: behindAt.x, top: behindAt.y, transform: `translate(-50%, -50%) translateY(${(1 - rise) * size * 0.6}px)`, opacity: rise,
        fontFamily: `'${font}', Inter, serif`, fontWeight: s.behindWeight ?? s.emphasisWeight ?? s.weight ?? 700, fontStyle: (s.behindItalic ?? s.emphasisItalic ?? s.italic) ? 'italic' : 'normal',
        fontSize: size, lineHeight: 1, whiteSpace: 'pre',
        ...(s.behindHollow ? { color: 'transparent', WebkitTextStroke: `${Math.max(1, size * 0.022)}px ${colour}` } : { color: colour }) }}>{word}</div>
    );
  }

  return (
    <>
      {giantEl}
      {figure}
      <div className="cap-art" style={{ position: 'absolute', left: at.x, top: at.y, transform: `translate(-50%, -50%) translateY(${ent.rise * k}px) scale(${ent.scale})`, opacity: ent.opacity,
        fontFamily: `'${s.font ?? 'Advercase'}', Inter, sans-serif`, fontSize: (s.size ?? 95) * k, lineHeight: s.lineHeight ?? 1.2, whiteSpace: 'normal', width: 'max-content',
        maxWidth: (s.maxWidth ?? 900) * k + padX * 2, textAlign: (s.align ?? 'center') as CSSProperties['textAlign'],
        ...(box === 'line' && front.length ? { background: boxFill, padding: `${padY}px ${padX}px`, borderRadius: radius } : {}) }}>
        {wordEls.map((el, j) => <span key={j}>{j > 0 && el ? ' ' : ''}{el}</span>)}{cursor}
      </div>
    </>
  );
}
