// The one dropdown every picker uses (the Mac app's Dropdown in Design.swift): a button with an icon, the value and
// a caret, opening a menu of options right under it, the picked one ticked. Escape or a click outside closes it.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CaretDown, Check } from '@phosphor-icons/react';

export type DropdownOption<T extends string> = { value: T; label: string; note?: string; icon?: ReactNode; disabled?: boolean };

export function Dropdown<T extends string>({ icon, value, options, onChange, title }: {
  icon?: ReactNode; value: T; options: DropdownOption<T>[]; onChange: (v: T) => void; title?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const picked = options.find((o) => o.value === value);
  return (
    <div className="dd" ref={box}>
      <button className={'dd-button' + (open ? ' open' : '')} title={title} onClick={() => setOpen(!open)}>
        {picked?.icon ?? icon}<span className="dd-value">{picked?.label ?? value}</span><CaretDown size={12} weight="bold" className="dd-caret" />
      </button>
      {open && (
        <div className="dd-menu" role="menu">
          {options.map((o) => (
            <button key={o.value} role="menuitem" disabled={o.disabled} className={'dd-item' + (o.value === value ? ' on' : '')} onClick={() => { onChange(o.value); setOpen(false); }}>
              {o.icon}<span className="dd-item-text"><span>{o.label}</span>{o.note && <span className="dd-note">{o.note}</span>}</span>
              {o.value === value && <Check size={14} weight="bold" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
