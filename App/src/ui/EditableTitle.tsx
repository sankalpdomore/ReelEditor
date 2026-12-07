// A title that is edited where it is (Sankalp, 5 Dec 2026): double click it, type, and Return or a click away saves it;
// Escape puts it back. By default it renames the reel through rename_project (which renames the reel's file to match),
// as the top bar, the transcript's big title and the reel's tab use it; onSave saves something else instead, as the
// transcript's clip heads rename their clip through rename_clip.
import { useEffect, useRef, useState } from 'react';
import { useStore, useLock } from '../lib/store';

export function EditableTitle({ value, className, name, onSave }: { value: string; className?: string; name?: string; onSave?: (text: string) => void }) {
  const rename = useStore((s) => s.rename);
  const lock = useLock(); // no renaming while the reel's edits are off
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!editing) setText(value); }, [value, editing]);
  useEffect(() => { if (editing) { input.current?.focus(); input.current?.select(); } }, [editing]);
  const save = () => {
    setEditing(false);
    const t = text.trim();
    if (t && t !== value) { if (onSave) onSave(t); else void rename(t, name); }
    else setText(value);
  };
  if (editing) return (
    <input ref={input} className={'title-edit ' + (className ?? '')} value={text} size={Math.max(4, text.length + 1)}
      onChange={(e) => setText(e.target.value)} onBlur={save} onClick={(e) => e.stopPropagation()}
      // a press in the field places the caret, and never starts a drag of what the field sits in (a clip head, a tab)
      onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') save(); if (e.key === 'Escape') { setText(value); setEditing(false); } }} />
  );
  return <span className={className} title={lock ?? 'Double click to rename'} onDoubleClick={(e) => { e.stopPropagation(); if (!lock) setEditing(true); }}>{value}</span>;
}
