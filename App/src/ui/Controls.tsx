// The compact property controls, brought over from DesignApp's properties bar (DesignApp/MacApp/src/panels/controls.tsx)
// and restyled to the Reel Editor's look (Sankalp, 9 Dec 2026): a number field with step counters, a segmented control,
// a compact select, a section with its title, a labelled row, and a colour as a swatch plus its hex (and opacity), the
// swatch opening a colour picker.
//
// A number can be typed (maths too, like 72+8), nudged with the arrows beside it or the arrow keys (Shift for bigger
// steps), or scrubbed by dragging its label. While it moves, onPreview shows it live; it is saved once, with onCommit:
// when the drag ends, when the arrows stop for a moment, or on Return or clicking away. So a run of presses or one drag
// is one undo step.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CaretUp, CaretDown, Eyedropper } from '@phosphor-icons/react';
import { Dropdown, type DropdownOption } from './Dropdown';

/** Simple maths like "100/2+4", worked out safely (digits and + - * / ( ) % only). */
export function evalMath(s: string): number | null {
  if (!/^[\d\s.+\-*/()%]+$/.test(s)) return null;
  try {
    // eslint-disable-next-line no-new-func
    const v = Function(`"use strict";return (${s})`)();
    return typeof v === 'number' && isFinite(v) ? v : null;
  } catch { return null; }
}

const fmtNum = (v: number, precision: number) => String(Math.round(v * 10 ** precision) / 10 ** precision);
const SETTLE_MS = 600; // arrows and step counters save once they have stopped this long

export function NumberField({ value, onCommit, onPreview, label, icon, suffix, min, max, step = 1, bigStep, precision = 0, title, width }: {
  value: number; onCommit: (v: number) => unknown; onPreview?: (v: number) => void;
  label?: string; icon?: ReactNode; suffix?: string; min?: number; max?: number; step?: number;
  /** the step with Shift held (ten steps if not given) */ bigStep?: number;
  precision?: number; title?: string; width?: number | string;
}) {
  const box = useRef<HTMLLabelElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<number | null>(null); // a value moving, not yet saved
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef<number | null>(null);
  const pending = useRef<number | null>(null); // a value being saved, so a blur right after does not save it again
  const skipBlur = useRef(false);
  // the saved value when a move began: the live preview changes the project in memory, so by the time it is saved the
  // value passed in already shows the new number, and the change is measured from this instead
  const base = useRef<number | null>(null);
  const shown = draft ?? value;
  const display = fmtNum(shown, precision);
  const clamp = (v: number) => Math.max(min ?? -Infinity, Math.min(max ?? Infinity, Math.round(v * 10 ** precision) / 10 ** precision));
  const off = () => !!box.current?.matches(':disabled, fieldset:disabled *');

  const move = (v: number) => { if (base.current == null) base.current = value; latest.current = v; setDraft(v); onPreview?.(v); };
  // saves the moving value (or a typed one), then lets the field follow the project again once it has been read back
  const commit = (v: number | null = latest.current) => {
    clearTimeout(timer.current);
    latest.current = null;
    const from = base.current ?? value;
    base.current = null;
    if (v == null || v === pending.current) return;
    if (Math.abs(v - from) < 1e-9) { setDraft(null); onPreview?.(from); return; }
    setDraft(v);
    pending.current = v;
    void Promise.resolve(onCommit(v)).finally(() => { pending.current = null; setDraft(null); });
  };
  const settle = () => { clearTimeout(timer.current); timer.current = setTimeout(() => commit(), SETTLE_MS); };
  const cancel = () => { clearTimeout(timer.current); const from = base.current; latest.current = null; base.current = null; setDraft(null); if (from != null) onPreview?.(from); };
  useEffect(() => () => clearTimeout(timer.current), []);

  const nudge = (dir: 1 | -1, big: boolean) => {
    const v = clamp((latest.current ?? value) + dir * (big ? bigStep ?? step * 10 : step));
    move(v);
    setText(fmtNum(v, precision));
    settle();
  };

  // dragging the label left or right scrubs the value (a step a pixel; Shift ten, Option a tenth), saved when let go
  const scrub = (e: React.PointerEvent) => {
    if (off() || e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX, start = value;
    let moved = false;
    const go = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!moved && Math.abs(dx) < 2) return;
      if (!moved) document.body.classList.add('pf-scrubbing');
      moved = true;
      move(clamp(start + dx * step * (ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1)));
    };
    const up = () => {
      window.removeEventListener('pointermove', go); window.removeEventListener('pointerup', up);
      document.body.classList.remove('pf-scrubbing');
      if (moved) commit(); else input.current?.focus();
    };
    window.addEventListener('pointermove', go); window.addEventListener('pointerup', up);
  };

  // a step counter held down repeats, as a held arrow key does
  const hold = (dir: 1 | -1) => (e: React.PointerEvent) => {
    if (off() || e.button !== 0) return;
    e.preventDefault();
    const big = e.shiftKey;
    nudge(dir, big);
    let rep: ReturnType<typeof setInterval> | undefined;
    const wait = setTimeout(() => { rep = setInterval(() => nudge(dir, big), 60); }, 400);
    const up = () => { clearTimeout(wait); clearInterval(rep); window.removeEventListener('pointerup', up); settle(); };
    window.addEventListener('pointerup', up);
  };

  return (
    <label ref={box} className="pf-field" title={title} style={width ? { width, flex: 'none' } : undefined}>
      {(label || icon) && <span className="pf-field-label" onPointerDown={scrub} title={title ?? 'Drag to change'}>{icon ?? label}</span>}
      <input ref={input} inputMode="decimal" spellCheck={false}
        value={focused ? text : display}
        onFocus={(e) => { setFocused(true); setText(display); const el = e.target; requestAnimationFrame(() => el.select()); }}
        onBlur={() => {
          setFocused(false);
          if (skipBlur.current) { skipBlur.current = false; return; }
          if (latest.current != null) { commit(); return; }
          const v = evalMath(text.replace(suffix ?? '', '').trim());
          if (v != null) commit(clamp(v));
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation(); // the arrows and Escape belong to the field here, not the playhead or the card
          if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
          else if (e.key === 'Escape') { e.preventDefault(); cancel(); skipBlur.current = true; (e.target as HTMLInputElement).blur(); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey); }
        }} />
      {suffix && <span className="pf-field-suffix">{suffix}</span>}
      <span className="pf-steppers" aria-hidden>
        <button type="button" tabIndex={-1} onPointerDown={hold(1)} title="Up (Shift for more)"><CaretUp size={8} weight="bold" /></button>
        <button type="button" tabIndex={-1} onPointerDown={hold(-1)} title="Down (Shift for more)"><CaretDown size={8} weight="bold" /></button>
      </span>
    </label>
  );
}

/** A row of choices, an icon or a short word each, the picked one raised. */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; icon?: ReactNode; label?: string; title?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="pf-seg" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} title={o.title ?? o.label} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.icon}{o.label && <span>{o.label}</span>}
        </button>
      ))}
    </div>
  );
}

/** The app's dropdown, at the compact height of the other fields. */
export function Select<T extends string>({ value, options, onChange, icon, title }: { value: T; options: DropdownOption<T>[]; onChange: (v: T) => void; icon?: ReactNode; title?: string }) {
  return <div className="pf-select"><Dropdown icon={icon} value={value} options={options} onChange={onChange} title={title} /></div>;
}

/** A section of a properties list: its title (and any buttons on the right), then its rows. */
export function Section({ title, icon, actions, children }: { title: string; icon?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className="pf-section">
      <div className="pf-section-head">{icon}<span className="pf-section-title">{title}</span><span className="pf-section-actions">{actions}</span></div>
      <div className="pf-section-body">{children}</div>
    </div>
  );
}

/** A labelled row: the name on the left, its controls side by side. */
export function PropRow({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return <div className="pf-row"><span className="pf-row-label" title={title}>{label}</span><div className="pf-row-controls">{children}</div></div>;
}

// ------------------------------------------------------------------------------------------------ colour

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
export function rgbToHex(r: number, g: number, b: number) {
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}
function rgbToHsv(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}
function hsvToRgb(h: number, s: number, v: number) {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}
/** "f00", "FF0000", "#ff0000" or "8" (grey) to "#ff0000"; anything else to null. */
export function normalizeHex(s: string): string | null {
  let h = s.trim().replace('#', '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((c) => c + c).join('');
  if (/^[0-9a-f]{1,2}$/i.test(h)) h = h.repeat(6 / h.length);
  return /^[0-9a-f]{6}$/i.test(h) ? '#' + h.toLowerCase() : null;
}

/** A floating card by its anchor, to the left of the layer card when there is room. Escape or a click outside closes it. */
function Popover({ anchor, onClose, children, width = 240 }: { anchor: HTMLElement | null; onClose: () => void; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const r = anchor.getBoundingClientRect(), h = ref.current.offsetHeight;
    const card = anchor.closest('.layer-card')?.getBoundingClientRect() ?? r;
    let left = card.left - width - 8;
    if (left < 8) left = card.right + 8;
    if (left + width > window.innerWidth - 8) left = Math.max(8, r.left);
    const top = Math.max(8, Math.min(r.top - 8, window.innerHeight - h - 8));
    setPos({ left, top });
  }, [anchor, width]);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !anchor?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); };
  }, [anchor, onClose]);
  return createPortal(
    <div ref={ref} className="pf-popover" style={{ width, left: pos?.left ?? -9999, top: pos?.top ?? 0 }} onKeyDown={(e) => e.stopPropagation()}>{children}</div>,
    document.body,
  );
}

/** Saturation and brightness, hue, and opacity when there is one; it moves live with onChange and is saved with
 *  onCommit when let go. */
export function ColorPicker({ color, opacity, onChange, onCommit }: { color: string; opacity?: number; onChange: (c: string, o?: number) => void; onCommit: (c: string, o?: number) => void }) {
  const [hsv, setHsv] = useState(() => { const c = hexToRgb(color); return rgbToHsv(c.r, c.g, c.b); });
  const last = useRef({ c: color, o: opacity });
  const lastHex = useRef(color);
  useEffect(() => {
    if (color.toLowerCase() !== lastHex.current.toLowerCase()) { const c = hexToRgb(color); setHsv(rgbToHsv(c.r, c.g, c.b)); lastHex.current = color; }
  }, [color]);
  const emit = (h: number, s: number, v: number) => {
    setHsv({ h, s, v });
    const c = hsvToRgb(h, s, v), hex = rgbToHex(c.r, c.g, c.b);
    lastHex.current = hex;
    last.current = { c: hex, o: last.current.o };
    onChange(hex, last.current.o);
  };
  const drag = (e: React.PointerEvent, fn: (x: number, y: number) => void) => {
    e.preventDefault();
    last.current = { c: lastHex.current, o: opacity };
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const go = (ev: { clientX: number; clientY: number }) => fn(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)));
    go(e);
    const move = (ev: PointerEvent) => go(ev);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); onCommit(last.current.c, last.current.o); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const hue = (() => { const c = hsvToRgb(hsv.h, 1, 1); return rgbToHex(c.r, c.g, c.b); })();
  return (
    <div className="pf-picker">
      <div className="cp-sv" style={{ background: hue }} onPointerDown={(e) => drag(e, (x, y) => emit(hsv.h, x, 1 - y))}>
        <div className="cp-sv-white" /><div className="cp-sv-black" />
        <div className="cp-knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: color }} />
      </div>
      <div className="cp-hue" onPointerDown={(e) => drag(e, (x) => emit(x * 359.9, hsv.s, hsv.v))}>
        <div className="cp-slider-knob" style={{ left: `calc(8px + (100% - 16px) * ${hsv.h / 360})` }} />
      </div>
      {opacity != null && (
        <div className="cp-alpha" style={{ ['--c' as string]: color }} onPointerDown={(e) => drag(e, (x) => { last.current = { c: last.current.c, o: Math.round(x * 100) / 100 }; onChange(last.current.c, last.current.o); })}>
          <div className="cp-slider-knob" style={{ left: `calc(8px + (100% - 16px) * ${opacity})` }} />
        </div>
      )}
      {'EyeDropper' in window && (
        <button type="button" className="btn xs ghost lc-wide" onClick={async () => {
          try { const r = await new (window as any).EyeDropper().open(); const h = normalizeHex(r.sRGBHex); if (h) onCommit(h, opacity); } catch { /* cancelled */ }
        }}><Eyedropper size={12} weight="bold" />Pick a colour from the screen</button>
      )}
    </div>
  );
}

/** The hex of a colour, typed: all of it is picked on focus, so typing replaces it; Return or clicking away saves. */
export function HexField({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const [t, setT] = useState(value.replace('#', '').toUpperCase());
  useEffect(() => setT(value.replace('#', '').toUpperCase()), [value]);
  return (
    <input className="pf-hex" value={t} spellCheck={false} maxLength={7} onChange={(e) => setT(e.target.value)}
      onFocus={(e) => { const el = e.target; requestAnimationFrame(() => el.select()); }}
      onBlur={() => { const h = normalizeHex(t); if (h && h !== value.toLowerCase()) onChange(h); else setT(value.replace('#', '').toUpperCase()); }}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setT(value.replace('#', '').toUpperCase()); (e.target as HTMLInputElement).blur(); } }} />
  );
}

/** A square of a colour, over a checker so a see-through one shows. */
export function Swatch({ color, opacity = 1, onClick, size = 16 }: { color: string; opacity?: number; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void; size?: number }) {
  return (
    <button type="button" className="pf-swatch" style={{ width: size, height: size }} onClick={onClick} title="Pick a colour">
      <span className="pf-swatch-checker" />
      <span className="pf-swatch-fill" style={{ background: color, opacity }} />
    </button>
  );
}

/** A colour as DesignApp's paint row: its swatch (opening the picker), its hex and, when given, its opacity. A drag in
 *  the picker shows live with onPreview and is saved once with onCommit. */
export function ColorField({ value, opacity, onCommit, onPreview, title }: {
  value?: string | null; opacity?: number;
  onCommit: (hex: string, opacity?: number) => unknown; onPreview?: (hex: string, opacity?: number) => void; title?: string;
}) {
  const hex = normalizeHex(value ?? '') ?? '#ffffff';
  const [open, setOpen] = useState<HTMLElement | null>(null);
  const [live, setLive] = useState<{ c: string; o?: number } | null>(null);
  // the saved colour when a drag in the picker began (the live preview has changed the one passed in by then)
  const base = useRef<{ c: string; o?: number } | null>(null);
  const c = live?.c ?? hex, o = live?.o ?? opacity;
  const save = (nc: string, no?: number) => {
    const from = base.current ?? { c: hex, o: opacity };
    base.current = null;
    const changed = nc !== from.c || (no != null && from.o != null && Math.abs(no - from.o) > 1e-9);
    if (!changed) { setLive(null); return; }
    setLive({ c: nc, o: no });
    void Promise.resolve(onCommit(nc, no)).finally(() => setLive(null));
  };
  return (
    <div className="pf-color" title={title}>
      <Swatch color={c} opacity={o ?? 1} onClick={(e) => { const el = e.currentTarget; if (!el.matches(':disabled')) setOpen(open ? null : el); }} />
      <HexField value={c} onChange={(h) => save(h, o)} />
      {opacity != null && (
        <NumberField value={Math.round((o ?? 1) * 100)} suffix="%" min={0} max={100} width={64}
          onPreview={(v) => { if (!base.current) base.current = { c: hex, o: opacity }; onPreview?.(c, v / 100); }} onCommit={(v) => save(c, v / 100)} title="Opacity" />
      )}
      {open && (
        <Popover anchor={open} onClose={() => setOpen(null)}>
          <ColorPicker color={c} opacity={o}
            onChange={(nc, no) => { if (!base.current) base.current = { c: hex, o: opacity }; setLive({ c: nc, o: no }); onPreview?.(nc, no); }}
            onCommit={(nc, no) => save(nc, no)} />
        </Popover>
      )}
    </div>
  );
}
