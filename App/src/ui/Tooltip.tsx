// The tooltip from NextDoor Company's site (NextDoorCompanyCode/components/tooltip), brought here: a black bubble with
// white text, 12px corners and a small arrow, drawn in a portal on the page so no panel's overflow clips it.
//
// Two ways to use it:
// - <Tooltip content="..."> around one element, as on NextDoor's site.
// - TipLayer, mounted once, which gives every element with a title (every button here has one) this tooltip on hover
//   in place of the browser's plain one: it moves the title aside while the pointer is over it and puts it back after.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';

type Side = 'top' | 'bottom';
const GAP = 8; // space between the element and the tooltip
const DELAY = 0; // it shows as soon as the pointer is over (Sankalp, 9 Dec 2026: "come immediately")

const EDGE = 8; // the closest the bubble comes to the window's edge

// The bubble goes above the element, centred on it, or below when there is no room above. It is then slid left or
// right so it never leaves the window, and its arrow stays pointing at the element.
// A wide element (a clip or a layer on the timeline, wider than WIDE) has its tooltip at the pointer, moving with it along
// the element, not at its middle, which may be far off screen (Sankalp, 9 Dec 2026: "I hover here but the tooltip comes on right")
const WIDE = 160;
function Bubble({ text, rect, side, x }: { text: string; rect: DOMRect; side: Side; x?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => { if (ref.current) setW(ref.current.offsetWidth); }, [text]);
  const s: Side = side === 'top' && rect.top < 48 ? 'bottom' : side;
  const centre = x !== undefined && rect.width > WIDE ? x : rect.left + rect.width / 2;
  const left = Math.max(EDGE, Math.min(centre - w / 2, window.innerWidth - w - EDGE));
  const arrow = Math.max(12, Math.min(centre - left, w - 12));
  const style: CSSProperties = s === 'top'
    ? { top: rect.top - GAP, left, transform: 'translateY(-100%)', visibility: w ? 'visible' : 'hidden' }
    : { top: rect.bottom + GAP, left, visibility: w ? 'visible' : 'hidden' };
  // in and out with a spring (Sankalp, 9 Dec 2026: "use framer motion to animate in and out"): a fade with a small rise
  // and scale from the arrow's side; out, the same in reverse (TipLayer and Tooltip hold it in AnimatePresence)
  const from = { opacity: 0, scale: 0.92, y: s === 'top' ? 4 : -4 };
  return createPortal(
    <div ref={ref} className="tip" style={style} role="tooltip">
      <motion.div style={{ transformOrigin: `${arrow}px ${s === 'top' ? '100%' : '0%'}` }} initial={from} animate={{ opacity: 1, scale: 1, y: 0 }} exit={from}
        transition={{ type: 'spring', stiffness: 520, damping: 32, mass: 0.6 }}>
        <div className="tip-content">{text}</div>
        <div className={'tip-arrow tip-arrow-' + s} style={{ left: arrow }} />
      </motion.div>
    </div>,
    document.body,
  );
}

/** One element with a tooltip, as NextDoor's Tooltip component. */
export function Tooltip({ children, content, position = 'top' }: { children: ReactNode; content: string; position?: Side }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const timer = useRef<number>(0);
  return (
    <>
      <span ref={ref} style={{ display: 'inline-flex' }}
        onMouseEnter={() => { timer.current = window.setTimeout(() => ref.current && setRect(ref.current.getBoundingClientRect()), DELAY); }}
        onMouseLeave={() => { clearTimeout(timer.current); setRect(null); }}>
        {children}
      </span>
      <AnimatePresence>{rect && <Bubble key={content} text={content} rect={rect} side={position} />}</AnimatePresence>
    </>
  );
}

/** Every titled element in the app gets the tooltip on hover. Mount once. */
export function TipLayer() {
  const [tip, setTip] = useState<{ text: string; rect: DOMRect; n: number; x: number } | null>(null);
  const count = useRef(0); // each showing its own key, so moving between buttons animates one out and the next in
  useEffect(() => {
    let el: HTMLElement | null = null;
    let timer = 0;
    // put the element's own title back, so the app's code and screen readers always see it
    const release = () => {
      clearTimeout(timer);
      if (el?.dataset.tip !== undefined) { el.title = el.dataset.tip; delete el.dataset.tip; }
      el = null;
      setTip(null);
    };
    const over = (e: MouseEvent) => {
      const t = (e.target as HTMLElement | null)?.closest<HTMLElement>('[title], [data-tip]');
      if (t === el) return;
      release();
      if (!t || !(t.title || t.dataset.tip)) return;
      el = t;
      t.dataset.tip = t.title; // the browser's own tooltip would show too, so the title steps aside while hovered
      t.removeAttribute('title');
      timer = window.setTimeout(() => { if (el === t && t.isConnected) setTip({ text: t.dataset.tip ?? '', rect: t.getBoundingClientRect(), n: ++count.current, x: e.clientX }); }, DELAY);
    };
    const hide = () => release();
    // along a wide element the tooltip follows the pointer
    const move = (e: MouseEvent) => { if (el && el.getBoundingClientRect().width > WIDE) setTip((v) => (v ? { ...v, x: e.clientX } : v)); };
    document.addEventListener('mouseover', over);
    document.addEventListener('mousemove', move);
    document.addEventListener('pointerdown', hide, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      release();
      document.removeEventListener('mouseover', over);
      document.removeEventListener('mousemove', move);
      document.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);
  return <AnimatePresence>{tip && <Bubble key={tip.n} text={tip.text} rect={tip.rect} x={tip.x} side="top" />}</AnimatePresence>;
}
