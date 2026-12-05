// The tooltip from NextDoor Company's site (NextDoorCompanyCode/components/tooltip), brought here: a black bubble with
// white text, 12px corners and a small arrow, drawn in a portal on the page so no panel's overflow clips it.
//
// Two ways to use it:
// - <Tooltip content="..."> around one element, as on NextDoor's site.
// - TipLayer, mounted once, which gives every element with a title (every button here has one) this tooltip on hover
//   in place of the browser's plain one: it moves the title aside while the pointer is over it and puts it back after.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

type Side = 'top' | 'bottom';
const GAP = 8; // space between the element and the tooltip
const DELAY = 350; // how long the pointer rests before it shows

const EDGE = 8; // the closest the bubble comes to the window's edge

// The bubble goes above the element, centred on it, or below when there is no room above. It is then slid left or
// right so it never leaves the window, and its arrow stays pointing at the element.
function Bubble({ text, rect, side }: { text: string; rect: DOMRect; side: Side }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => { if (ref.current) setW(ref.current.offsetWidth); }, [text]);
  const s: Side = side === 'top' && rect.top < 48 ? 'bottom' : side;
  const centre = rect.left + rect.width / 2;
  const left = Math.max(EDGE, Math.min(centre - w / 2, window.innerWidth - w - EDGE));
  const arrow = Math.max(12, Math.min(centre - left, w - 12));
  const style: CSSProperties = s === 'top'
    ? { top: rect.top - GAP, left, transform: 'translateY(-100%)', visibility: w ? 'visible' : 'hidden' }
    : { top: rect.bottom + GAP, left, visibility: w ? 'visible' : 'hidden' };
  return createPortal(
    <div ref={ref} className="tip" style={style} role="tooltip">
      <div className="tip-content">{text}</div>
      <div className={'tip-arrow tip-arrow-' + s} style={{ left: arrow }} />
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
      {rect && <Bubble text={content} rect={rect} side={position} />}
    </>
  );
}

/** Every titled element in the app gets the tooltip on hover. Mount once. */
export function TipLayer() {
  const [tip, setTip] = useState<{ text: string; rect: DOMRect } | null>(null);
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
      timer = window.setTimeout(() => { if (el === t && t.isConnected) setTip({ text: t.dataset.tip ?? '', rect: t.getBoundingClientRect() }); }, DELAY);
    };
    const hide = () => release();
    document.addEventListener('mouseover', over);
    document.addEventListener('pointerdown', hide, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      release();
      document.removeEventListener('mouseover', over);
      document.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);
  return tip ? <Bubble text={tip.text} rect={tip.rect} side="top" /> : null;
}
