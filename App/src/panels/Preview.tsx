// The video column: the reel playing with its cuts skipped (lib/player.ts), the caption line under way, and the
// transport: the time over the trimmed length, a frame back, play, a frame on, and the original length. A click on the
// caption opens the Captions card (Sankalp, 7 Dec 2026), the same card as the Captions lane's.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SkipBack, SkipForward, Play, Pause } from '@phosphor-icons/react';
import { useStore, lockReason } from '../lib/store';
import { attach, toggle, step, mainPicture, windowPicture } from '../lib/player';
import { drawWindows } from '../lib/frames';
import { outputToEdit, timecode } from '../lib/time';
import { tool } from '../lib/api';
import { CaptionArt, type CapStyle, type CapWord } from '../ui/CaptionArt';
import { TextLayerArt } from '../ui/TextLayerArt';
import { frameOf, isTextLayer, landscapeOf, textLook } from '../lib/textLayers';
import { InstagramMask, InstagramMaskToggle } from '../ui/InstagramMask';

type CapLine = { start: number; end: number; text: string; y?: number; words?: CapWord[] };

export function Preview({ style }: { style?: React.CSSProperties }) {
  const { project, playhead, playing } = useStore();
  // Instagram's Reels interface over a vertical preview, to see what the app covers (Sankalp, 9 Dec 2026), remembered on this computer
  const [igMask, setIgMask] = useState(() => localStorage.getItem('igMask') === '1');
  const toggleIgMask = () => setIgMask((v) => { localStorage.setItem('igMask', v ? '0' : '1'); return !v; });
  // The caption as the export draws it (ui/CaptionArt.tsx, Sankalp, 7 Dec 2026): the engine's own lines for this reel
  // (get_caption_style lines: its line breaks, each word's time and its highlighted words) in the reel's caption style,
  // read again after every change, so a change on the Captions card shows here at once.
  const [cap, setCap] = useState<{ style: CapStyle; lines: CapLine[]; landscape: boolean } | null>(null);
  const front = project?.project, rev = project?.rev, on = !!project?.captions;
  useEffect(() => {
    if (!front || !on) { setCap(null); return; }
    let live = true;
    void tool('get_caption_style', { project: front, lines: true }).then((d) => {
      if (!live) return;
      // auto colours are the accent the engine picked from the footage (fit palette), as the export draws them
      const accent: string | undefined = d.fit?.palette?.accent, style = { ...d.style };
      for (const key of ['highlight', 'spoken', 'emphasisColor', 'behindColor']) if (style[key] === 'auto') style[key] = accent ?? 'none';
      setCap({ style, lines: d.lines ?? [], landscape: !!d.landscape });
    }).catch(() => {});
    return () => { live = false; };
  }, [front, rev, on]);
  // where the video is drawn in the stage, so the caption sits on the picture at its scale
  const vid = useRef<HTMLVideoElement | null>(null);
  // one ref for the life of the video, so the player is attached once and not again on every render
  const videoRef = useCallback((el: HTMLVideoElement | null) => { vid.current = el; attach(el); }, []);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = vid.current;
    if (!el) return;
    const measure = () => setBox(el.offsetWidth ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // the stage too: a wider column moves the video to stay centred without changing its size, and what is drawn over it
    // (the text layers, the Instagram mask) has to move with it (Sankalp, 9 Dec 2026: "see how this breaks on resizing")
    if (el.parentElement) ro.observe(el.parentElement);
    el.addEventListener('loadedmetadata', measure);
    return () => { ro.disconnect(); el.removeEventListener('loadedmetadata', measure); };
  }, [!!project]);
  // Split screens, corner and floating windows (lib/frames.ts, Sankalp, 7 Dec 2026): drawn on a canvas over the video
  // every frame while the reel has any, the reel's own picture under a split drawn into its half there too.
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const hasWindows = !!project?.audioOverlays?.some((o) => o.window);
  useEffect(() => {
    if (!hasWindows || !box) return;
    let raf = 0;
    const paint = () => {
      const c = canvas.current, p = useStore.getState().project;
      if (c && p) {
        const dpr = window.devicePixelRatio || 1, W = box.w, H = box.h;
        if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
        const ctx = c.getContext('2d');
        if (ctx) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawWindows(ctx, W, H, p, useStore.getState().playhead, mainPicture(), windowPicture); }
      }
      raf = requestAnimationFrame(paint);
    };
    raf = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(raf);
  }, [hasWindows, box?.w, box?.h]);
  // Dragging the caption (Sankalp, 7 Dec 2026): it moves the captions for the whole reel (set_caption_position, one undo
  // step) and snaps to the frame's middle across and down and to its edges, with a guide line where it snapped. A press
  // that does not move is still a click and opens the Captions card; Escape mid-drag cancels it.
  const [drag, setDrag] = useState<{ x: number; y: number; snapX: number | null; snapY: number | null; rev?: number } | null>(null);
  const dragged = useRef(false);
  useEffect(() => { if (drag?.rev !== undefined && rev !== drag.rev) setDrag(null); }, [rev]);
  const startDrag = (e: React.PointerEvent, k: number, frameW: number, frameH: number, x0: number, y0: number) => {
    if (e.button !== 0 || !front || lockReason(useStore.getState())) return;
    const art = (e.target as HTMLElement).closest('.cap-art') as HTMLElement | null;
    if (!art) return;
    const r = art.getBoundingClientRect(), hw = r.width / 2 / k, hh = r.height / 2 / k;
    const sx = e.clientX, sy = e.clientY, near = 10 / k;
    const xs = [0, -frameW / 2 + hw, frameW / 2 - hw], ys = [frameH / 2, hh, frameH - hh];
    const snap = (v: number, to: number[]) => { let best: number | null = null; for (const c of to) if (Math.abs(v - c) <= near && (best === null || Math.abs(v - c) < Math.abs(v - best))) best = c; return best; };
    let cur: { x: number; y: number } | null = null;
    dragged.current = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!dragged.current && Math.hypot(dx, dy) < 4) return;
      dragged.current = true;
      let x = x0 + dx / k, y = y0 + dy / k;
      x = Math.max(-frameW / 2 + hw, Math.min(frameW / 2 - hw, x)); y = Math.max(hh, Math.min(frameH - hh, y));
      const snapX = snap(x, xs), snapY = snap(y, ys);
      cur = { x: snapX ?? x, y: snapY ?? y };
      setDrag({ ...cur, snapX, snapY });
    };
    const done = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('keydown', esc); };
    // Escape puts the caption back where it was and saves nothing
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { done(); cur = null; setDrag(null); } };
    const up = () => {
      done();
      if (!cur) return;
      const at = { x: Math.round(cur.x), y: Math.round(cur.y) };
      setDrag({ ...at, snapX: null, snapY: null, rev });
      void useStore.getState().run('set_caption_position', { project: front, ...at }).catch(() => setDrag(null));
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('keydown', esc);
  };
  // Text layers (lib/textLayers.ts, Sankalp, 9 Dec 2026): drawn over the picture, under the caption as the export draws
  // them. A click opens the text layer's card; a drag moves it (update_text_layer x and y, one undo step), snapping to
  // the frame's middle across and down, with a guide where it snapped.
  const [textDrag, setTextDrag] = useState<{ id: string; x: number; y: number; snapX: boolean; snapY: boolean; rev?: number } | null>(null);
  useEffect(() => { if (textDrag?.rev !== undefined && rev !== textDrag.rev) setTextDrag(null); }, [rev]);
  const selectedText = useStore((s) => (s.layer?.kind === 'text' ? s.layer.id : null));
  // the text layer being typed in where it is, and where it was clicked (Sankalp, 9 Dec 2026)
  const [typing, setTyping] = useState<{ id: string; x: number; y: number } | null>(null);
  const startTextDrag = (e: React.PointerEvent<HTMLDivElement>, id: string, k: number, frameH: number, x0: number, y0: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const el = e.currentTarget, sx = e.clientX, sy = e.clientY, near = 10 / k;
    const locked = !!lockReason(useStore.getState());
    let moved = false, cur: { x: number; y: number } | null = null;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (locked || (!moved && Math.hypot(dx, dy) < 4)) return;
      moved = true;
      let x = x0 + dx / k, y = y0 + dy / k;
      const snapX = Math.abs(x) <= near, snapY = Math.abs(y - frameH / 2) <= near;
      if (snapX) x = 0; if (snapY) y = frameH / 2;
      cur = { x, y };
      setTextDrag({ id, x, y, snapX, snapY });
    };
    const done = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('keydown', esc); };
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { done(); setTextDrag(null); } };
    const up = () => {
      done();
      if (!moved || !cur) {
        // a click: its card, beside the video, and typing in it where it was clicked (not while the reel's edits are off)
        const stage = el.closest('.stage')!.getBoundingClientRect(), zone = el.closest('.zone')?.getBoundingClientRect() ?? stage;
        window.dispatchEvent(new CustomEvent('open-layer-card', { detail: { kind: 'text', id, x: Math.max(226, stage.left - 218), y: zone.bottom } }));
        if (!locked) { if (useStore.getState().playing) toggle(); setTyping({ id, x: sx, y: sy }); }
        return;
      }
      const at = { x: Math.round(cur.x), y: Math.round(cur.y) };
      setTextDrag({ id, ...at, snapX: false, snapY: false, rev });
      void useStore.getState().run('update_text_layer', { id, ...at }).catch(() => setTextDrag(null));
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('keydown', esc);
  };
  if (!project) return null;
  const speed = project.speed || 1;
  const texts = (project.animations ?? []).filter(isTextLayer);
  const instagramShape = !landscapeOf(project) && !!box && Math.abs(box.h / box.w - 16 / 9) < 0.03;
  return (
    <div className="zone preview" style={style}>
      <div className="stage">
        <video ref={videoRef} onClick={toggle} playsInline preload="auto" />
        {hasWindows && box && <canvas ref={canvas} className="window-stage" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
        {texts.length > 0 && box && (() => {
          const land = landscapeOf(project), f = frameOf(land), k = box.w / f.w, t = outputToEdit(project, playhead);
          const dragged = texts.find((a) => a.id === textDrag?.id);
          return (
            <div className="text-stage" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
              {texts.map((a) => (
                <TextLayerArt key={a.id} a={a} t={t} k={k} frameW={f.w} landscape={land} width={box.w} selected={selectedText === a.id}
                  still={!playing} // paused, each is drawn whole where it sits (its entrance at 0:00 would show it tiny or clear); playing, it moves in and out
                  at={textDrag?.id === a.id ? textDrag : undefined}
                  editing={typing?.id === a.id ? typing : null} onCancel={() => setTyping(null)}
                  onSave={(text) => { setTyping(null); const was = (a.text ?? '').trim(); if (text.trim() && text !== was) void useStore.getState().run('update_text_layer', { id: a.id, text }); }}
                  onPointerDown={(e) => { const s = textLook(a, land); startTextDrag(e, a.id, k, f.h, s.x ?? 0, s.y ?? f.h / 2); }} />
              ))}
              {dragged && textDrag?.snapX && <div className="cap-guide v" style={{ left: box.w / 2 }} />}
              {dragged && textDrag?.snapY && <div className="cap-guide h" style={{ top: box.h / 2 }} />}
            </div>
          );
        })()}
        {/* a click on the caption opens the Captions card (style, font, size, colour, position, highlight and where its words
            come from) beside the video, so the caption stays in sight; it never plays or pauses */}
        {cap && box && project && (() => {
          const t = outputToEdit(project, playhead);
          const line = cap.lines.find((l) => t >= l.start && t < l.end);
          if (!line) return null;
          const frameW = cap.landscape ? 1920 : 1080, k = box.w / frameW;
          const words = line.words?.length ? line.words : [{ w: line.text, s: line.start, e: line.end }];
          const frameH = cap.landscape ? 1080 : 1920;
          const baseX = cap.style.x ?? 0, baseY = line.y ?? cap.style.y ?? 960;
          const x = drag ? drag.x : baseX, y = drag ? drag.y : baseY;
          return (
            <div className="caption-stage" data-layer="captions" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
              title="Caption settings: style, font, size, colour, position and where its words come from"
              onPointerDown={(e) => startDrag(e, k, frameW, frameH, baseX, baseY)}
              onClick={(e) => {
                if (dragged.current) { dragged.current = false; e.stopPropagation(); return; }
                // only the line takes the pointer (styles.css), so a click elsewhere on the video still plays or pauses
                e.stopPropagation();
                const stage = e.currentTarget.closest('.stage')!.getBoundingClientRect();
                const zone = e.currentTarget.closest('.zone')?.getBoundingClientRect() ?? stage;
                window.dispatchEvent(new CustomEvent('open-layer-card', { detail: { kind: 'captions', x: Math.max(226, stage.left - 218), y: zone.bottom } }));
              }}>
              <CaptionArt style={cap.style} words={words} t={t} start={line.start} k={k} frameW={frameW}
                at={{ x: box.w / 2 + x * k, y: y * k }} behindAt={{ x: box.w / 2, y: (cap.style.behindY ?? 460) * k }} />
              {drag?.snapX != null && <div className="cap-guide v" style={{ left: Math.min(box.w - 1, Math.max(1, box.w / 2 + (drag.snapX === 0 ? 0 : drag.snapX < 0 ? -frameW / 2 : frameW / 2) * k)) }} />}
              {drag?.snapY != null && <div className="cap-guide h" style={{ top: Math.min(box.h - 1, Math.max(1, (Math.abs(drag.snapY - frameH / 2) < 1 ? frameH / 2 : drag.snapY < frameH / 2 ? 0 : frameH) * k)) }} />}
            </div>
          );
        })()}
        {/* only on Instagram's 9:16 shape, never on YouTube's 16:9 or a square or 4:5 picture (Sankalp, 9 Dec 2026) */}
        {igMask && box && instagramShape && <InstagramMask box={box} />}
        {instagramShape && <InstagramMaskToggle on={igMask} onToggle={toggleIgMask} />}
      </div>
      {/* the times stack, each on one line, when the column is narrow (a container query on .transport), so the buttons
          keep their size (Sankalp, 9 Dec 2026: "the timing should arrange vertically stacked and play button is squeezing") */}
      <div className="transport">
        <div className="transport-row">
        <span className="time"><span className="now">{timecode(playhead / speed)}</span> <span className="total">/ {timecode(project.duration / speed)}</span></span>
        <button className="btn ghost icon" onClick={() => step(-1 / 30)} title="Back a frame (Left arrow)"><SkipBack size={18} weight="bold" /></button>
        <button className="play-big" onClick={toggle} title="Play or pause (Space)">{playing ? <Pause size={22} weight="fill" /> : <Play size={22} weight="fill" />}</button>
        <button className="btn ghost icon" onClick={() => step(1 / 30)} title="Forward a frame (Right arrow)"><SkipForward size={18} weight="bold" /></button>
        <span className="orig"><span>Original</span> <span>{timecode(project.editDuration)}</span></span>
        </div>
      </div>
    </div>
  );
}
