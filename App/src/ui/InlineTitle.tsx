// The transcript's big title, edited as it looks (Sankalp, 9 Dec 2026: "make it wysiwyg so on hover shows a bg and
// clicking just starts editing"): a hover tints it, a click puts the caret where it was clicked, in the same font and
// wrapping, and Return or a click away renames the reel through rename_project; Escape puts it back. The tab, the top
// bar and the clip heads keep EditableTitle's double click, since a click there selects or drags.
import { useEffect, useRef } from 'react';
import { useStore, useLock } from '../lib/store';

export function InlineTitle({ value }: { value: string }) {
  const rename = useStore((s) => s.rename);
  const lock = useLock(); // no renaming while the reel's edits are off
  const el = useRef<HTMLSpanElement>(null);
  // the shown text follows the reel's title whenever it is not being typed in
  useEffect(() => { if (el.current && document.activeElement !== el.current) el.current.textContent = value; }, [value]);
  const save = () => {
    const t = (el.current?.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (t && t !== value) void rename(t);
    else if (el.current) el.current.textContent = value;
  };
  return (
    <span ref={el} className={'inline-title' + (lock ? ' locked' : '')} contentEditable={lock ? false : 'plaintext-only'}
      spellCheck={false} role="textbox" aria-label="Reel title" title={lock ?? 'Click to rename'}
      onBlur={save}
      onKeyDown={(e) => {
        e.stopPropagation(); // typing here never reaches the editor's shortcuts
        if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
        if (e.key === 'Escape') { e.preventDefault(); e.currentTarget.textContent = value; e.currentTarget.blur(); }
      }} />
  );
}
