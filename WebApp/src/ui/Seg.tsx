// The segmented tabs: the grey bar with a white active tab (Classic), or Framer's softer, smaller one. The active
// tab's background is one piece (the thumb) that slides to the option picked, instead of jumping there.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

export type SegItem<T extends string> = { value: T; label: string; icon?: ReactNode };

export function Seg<T extends string>({ items, value, onChange, full, iconOnly }: { items: SegItem<T>[]; value: T; onChange: (v: T) => void; full?: boolean; iconOnly?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<CSSProperties | null>(null);
  const first = useRef(true);

  // Measure the picked option and move the thumb under it; the first placement does not animate, so the control
  // does not slide in from the corner when it appears.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () => {
      const on = el.querySelector<HTMLElement>('button.on');
      if (!on) { setThumb(null); return; }
      setThumb({ left: on.offsetLeft, top: on.offsetTop, width: on.offsetWidth, height: on.offsetHeight, transition: first.current ? 'none' : undefined });
      first.current = false;
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, items.length]);

  return (
    <div ref={box} className={'seg' + (full ? ' full' : '') + (thumb ? ' has-thumb' : '')}>
      {thumb && <span className="seg-thumb" style={thumb} aria-hidden />}
      {items.map((it) => (
        // a label that shows its own name needs no tooltip; an icon on its own does
        <button key={it.value} className={it.value === value ? 'on' : ''} title={iconOnly && it.icon ? it.label : undefined} onClick={() => onChange(it.value)}>
          {it.icon}{(!iconOnly || !it.icon) && <span>{it.label}</span>}
        </button>
      ))}
    </div>
  );
}
