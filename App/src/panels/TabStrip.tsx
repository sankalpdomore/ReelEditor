// The row of open projects under the top bar, each with its Draft or Live pill and a close button, then New / Open
// project, which goes back to the list of projects.
import { useLayoutEffect, useRef } from 'react';
import { EditableTitle } from '../ui/EditableTitle';
import { Plus, X, NotePencil, Check } from '@phosphor-icons/react';
import { useStore } from '../lib/store';

// The tabs always sit on the first panel (Sankalp, 9 Dec 2026: "the last tab should always be pegged well so it never
// hangs", then "all tabs should be above transcript container"): the panels under the strip are separate cards with
// gaps and round corners between them, and a tab in front that ran across a gap had its foot, and its curves out into
// the page, over nothing. So the strip keeps every tab, and New / Open project, over the flat top of the leftmost panel
// (the transcript), its corner and the front tab's curves (13 px each side in the Framer look) left clear: the strip's
// padding ends where that flat top ends, and the tabs narrow to fit, as they do when the window narrows.
const CURVE = 13;

function seat(strip: HTMLDivElement) {
  strip.style.paddingLeft = ''; strip.style.paddingRight = ''; strip.classList.remove('tight');
  const front = strip.querySelector<HTMLElement>('.tab.on');
  if (front) front.style.flexShrink = '';
  const foot = strip.getBoundingClientRect().bottom;
  const framer = document.documentElement.dataset.ui === 'framer';
  // the panels whose top is the strip's foot, left to right: the flat part of each top edge a tab can sit on
  const first = [...document.querySelectorAll<HTMLElement>('.zone')]
    .map((z) => ({ r: z.getBoundingClientRect(), radius: parseFloat(getComputedStyle(z).borderTopLeftRadius) || 0 }))
    .filter(({ r }) => r.width > 0 && Math.abs(r.top - foot) <= 4)
    .sort((x, y) => x.r.left - y.r.left)[0];
  if (!first) return;
  const pad = first.radius + (framer ? CURVE : 0);
  const sr = strip.getBoundingClientRect();
  const a = first.r.left + pad, b = first.r.right - pad;
  if (sr.left + parseFloat(getComputedStyle(strip).paddingLeft) < a) strip.style.paddingLeft = `${Math.ceil(a - sr.left)}px`;
  strip.style.paddingRight = `${Math.max(0, Math.ceil(sr.right - b))}px`;
  // still too many for the room (a narrow first panel, as in Tall): New / Open project folds to its + alone
  const over = () => (strip.lastElementChild?.getBoundingClientRect().right ?? 0) > b + 0.5;
  if (over()) strip.classList.add('tight');
  // and the others at their narrowest: the tab in front narrows too (down to 100 px)
  const on = strip.querySelector<HTMLElement>('.tab.on');
  if (on) on.style.flexShrink = over() ? '1' : '';
}

export function TabStrip({ titles, live }: { titles: Record<string, string>; live: Set<string> }) {
  const { tabs, front, open, close, set } = useStore();
  const layout = useStore((s) => s.layout);
  const project = useStore((s) => s.project);
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el) return;
    let raf = 0;
    const again = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => seat(el)); };
    seat(el);
    // the panels move when the window, the layout or the chat panel changes size
    const ro = new ResizeObserver(again);
    ro.observe(el);
    const editor = document.querySelector('.editor') ?? document.body;
    ro.observe(editor);
    for (const z of document.querySelectorAll('.zone')) ro.observe(z);
    // panels mounted a moment after a reel opens: seated again once they are there
    const late = [setTimeout(again, 150), setTimeout(again, 600)];
    window.addEventListener('resize', again);
    return () => { ro.disconnect(); late.forEach(clearTimeout); window.removeEventListener('resize', again); cancelAnimationFrame(raf); };
  }, [tabs, front, titles, layout, !!project]);
  return (
    <div className="tabstrip" ref={strip}>
      {tabs.map((t) => (
        <div key={t} className={'tab' + (t === front ? ' on' : '')} onClick={() => open(t)} title={t}>
          {live.has(t) ? <span className="status-pill live"><Check size={12} weight="bold" />Live</span> : <span className="status-pill draft"><NotePencil size={12} weight="bold" />Draft</span>}
          <EditableTitle className="tab-name" value={titles[t] ?? t} name={t} />
          <span className="x" onClick={(e) => { e.stopPropagation(); close(t); }} title="Close tab"><X size={12} weight="bold" /></span>
        </div>
      ))}
      <button className={'tab-new' + (front === null ? ' on' : '')} onClick={() => set({ front: null, project: null })} title="New / Open project"><Plus size={12} weight="bold" /><span className="tab-new-label">New / Open project</span></button>
    </div>
  );
}
