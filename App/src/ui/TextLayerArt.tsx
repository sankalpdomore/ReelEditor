// A text layer drawn over the video as the engine draws it in the export (lib/textLayers.ts): its words on one line or
// more, no wider than its widest line, in its font, weight, size, case and spacing, with its outline, shadow and box,
// its middle at its x and y, moving in and out as its enter and exit say. k: page pixels for one frame pixel.
import { useEffect, useRef, type CSSProperties } from 'react';
import type { Anim } from '../lib/types';
import { motion, textLook } from '../lib/textLayers';

function rgba(hex: string, a: number): string {
  const h = hex.replace('#', ''), n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  return `rgba(${parseInt(n.slice(0, 2), 16)}, ${parseInt(n.slice(2, 4), 16)}, ${parseInt(n.slice(4, 6), 16)}, ${a})`;
}

export function TextLayerArt({ a, t, k, frameW, landscape, width, at, selected, still, onPointerDown, editing, onSave, onCancel }: {
  a: Anim; t: number; k: number; frameW: number; landscape: boolean; width: number;
  at?: { x: number; y: number }; // while dragged, where it is now (frame px)
  selected?: boolean; still?: boolean; // still: drawn whole wherever it is in its span, not moving (its card open, paused)
  onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  // typed in where it is (Sankalp, 9 Dec 2026: "I can directly click here and start editing"): the caret goes where it was
  // clicked, Return makes a new line, a click away saves (onSave with the new words) and Escape puts the words back
  editing?: { x: number; y: number } | null; onSave?: (text: string) => void; onCancel?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const editingNow = !!editing;
  useEffect(() => {
    const el = box.current;
    if (!editingNow || !el) return;
    el.textContent = (a.text ?? '').trim();
    el.focus();
    // the caret where the click was, or at the end
    const sel = getSelection(), at = editing && document.caretRangeFromPoint?.(editing.x, editing.y);
    const r = at && el.contains(at.startContainer) ? at : (() => { const x = document.createRange(); x.selectNodeContents(el); x.collapse(false); return x; })();
    sel?.removeAllRanges(); sel?.addRange(r);
  }, [editingNow]); // eslint-disable-line react-hooks/exhaustive-deps
  const m0 = motion(a, t, frameW);
  const m = m0 && (still || editing) ? { opacity: 1, scale: 1, dx: 0, dy: 0, letters: null } : m0;
  if (!m) return null;
  const s = textLook(a, landscape);
  const text = (a.text ?? '').trim();
  if (!text && !editing) return null;
  const words = s.uppercase ? text.toUpperCase() : text;
  const stroke = (s.strokeWidth ?? 0) * k, shadow = (s.shadow ?? 0) * k;
  const x = at?.x ?? s.x ?? 0, y = at?.y ?? s.y ?? 960;
  const boxed = (s.box ?? 'none') !== 'none';
  const look: CSSProperties = {
    position: 'absolute', left: width / 2 + x * k, top: y * k,
    transform: `translate(-50%, -50%) translate(${m.dx * k}px, ${m.dy * k}px) scale(${m.scale})`, opacity: m.opacity,
    width: 'max-content', maxWidth: (s.maxWidth ?? 900) * k + (boxed ? (s.boxPadX ?? 16) * 2 * k : 0),
    whiteSpace: 'pre-wrap', overflowWrap: 'break-word', textAlign: s.align ?? 'center',
    fontFamily: `'${s.font ?? 'Advercase'}', Inter, system-ui, sans-serif`, fontWeight: s.weight ?? 700, fontStyle: s.italic ? 'italic' : 'normal',
    fontSize: (s.size ?? 90) * k, lineHeight: s.lineHeight ?? 1.1, letterSpacing: (s.letterSpacing ?? 0) * k, color: s.color ?? '#ffffff',
    // the engine strokes twice the width centred on the letters, then fills over it: the outline shows outside only
    ...(stroke > 0 ? { WebkitTextStroke: `${stroke * 2}px ${s.strokeColor ?? '#000000'}`, paintOrder: 'stroke fill' } : {}),
    ...(shadow > 0 ? { textShadow: `0 0 ${shadow}px ${rgba(s.shadowColor ?? '#000000', 0.9)}` } : {}),
    ...(boxed ? { background: rgba(s.boxColor ?? '#000000', s.boxOpacity ?? 0.8), padding: `${(s.boxPadY ?? 10) * k}px ${(s.boxPadX ?? 16) * k}px`, borderRadius: (s.boxRadius ?? 18) * k } : {}),
  };
  // typed in: the letters still to come keep their room, so the text grows from where it ends up
  const chars = [...words];
  if (editing) return (
    // the words as typed, their case shown by the style (so typing keeps what was written), the same look as drawn
    <div ref={box} className="text-layer-art selected editing" data-layer="text" data-id={a.id} contentEditable="plaintext-only" spellCheck={false}
      style={{ ...look, textTransform: s.uppercase ? 'uppercase' : undefined, minWidth: 8 }}
      onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation(); // typing never reaches the editor's shortcuts (Space plays, Delete cuts)
        if (e.key === 'Escape') { e.preventDefault(); e.currentTarget.textContent = (a.text ?? '').trim(); onCancel?.(); } // the words put back first, so a blur on the way out saves nothing
      }}
      onBlur={(e) => { const t = (e.currentTarget.innerText ?? '').replace(/\u00a0/g, ' ').replace(/\n+$/, ''); onSave?.(t); }} />
  );
  return (
    <div className={'text-layer-art' + (selected ? ' selected' : '')} data-layer="text" data-id={a.id} style={look} onPointerDown={onPointerDown}
      title="Text layer: click to type in it and see its settings, drag to move it">
      {m.letters === null ? words : <>{chars.slice(0, m.letters).join('')}<span style={{ opacity: 0 }}>{chars.slice(m.letters).join('')}</span></>}
    </div>
  );
}
