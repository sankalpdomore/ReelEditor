// The transcript column: the head with what the edit has saved, the reel's title big and bold, then the words by
// paragraph with each paragraph's time. Click a word to put the playhead on it; drag across words, or Shift click, to
// select them, then Cut (or Delete) and Uncut (Shift Delete) them through the engine's delete_words and restore_words.
// Final view (the head's toggle, as in the Mac app) shows only what plays: no cut words, no words a new take says over,
// and no paragraph left with nothing in it that plays. Off, the trimmed words show struck through, to bring back.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TextAlignLeft, Scissors, ArrowCounterClockwise, Check, Microphone, Eye, EyeSlash, FilmStrip, FilmSlate, DotsSixVertical, Clock, Palette } from '@phosphor-icons/react';
import { RetakeCard } from './RetakeCard';
import { EditableTitle } from '../ui/EditableTitle';
import { clipColour } from '../lib/clipColour';
import { Switch } from '../ui/Switch';
import { clipName } from '../lib/clipName';
import { useStore } from '../lib/store';
import { editToOutput, timecode } from '../lib/time';
import { seek, pause } from '../lib/player';

export function Transcript() {
  const { project, paragraphs, playhead, selected, set, run, busy, finalView, setSetting, colourCode } = useStore();
  const anchor = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [retake, setRetake] = useState<string | null>(null);
  // Clips put in a new order by dragging their heads (Sankalp, 5 Dec 2026): the clip follows the pointer and the others
  // slide out of its way; on letting go the new order goes to reorder_clips.
  const groupEls = useRef<Record<string, HTMLDivElement | null>>({});
  // The selection menu floats just above the first selected word, as in the Mac app (Sankalp, 5 Dec 2026).
  const scroller = useRef<HTMLDivElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const box = scroller.current;
    const first = box?.querySelector('.word.sel') as HTMLElement | null;
    if (!box || !first || !selected.length) { setMenuAt(null); return; }
    const b = box.getBoundingClientRect(), r = first.getBoundingClientRect();
    setMenuAt({ x: Math.max(8, Math.min(r.left - b.left, b.width - 320)), y: r.top - b.top + box.scrollTop - 8 });
  }, [selected, finalView]);
  // A press on a head is only a drag once the pointer has moved 4px (live), so a double click on the clip's name opens
  // its name field and never moves the clip, and a drag never opens the field.
  const [drag, setDrag] = useState<{ id: string; i: number; y0: number; dy: number; t: number; spans: number[]; mids: number[]; live: boolean } | null>(null);
  const live = drag?.live ? drag : null;
  const dragEnded = useRef(0);
  // Moves the dragged head with the pointer: a pending press goes live, and takes the pointer, past 4px (or at once).
  const follow = (e: React.PointerEvent<HTMLElement>, now = false) => {
    if (!drag || !project) return;
    if (!drag.live && !(e.buttons & 1)) { setDrag(null); return; }
    const dy = e.clientY - drag.y0, centre = drag.mids[drag.i] + dy;
    if (!drag.live) {
      if (!now && Math.abs(dy) < 4) return;
      e.currentTarget.setPointerCapture(e.pointerId); // from here the head follows the pointer anywhere
    }
    let t = 0;
    drag.mids.forEach((m, k) => { if (k !== drag.i && m < centre) t++; });
    setDrag({ ...drag, dy, t, live: true });
  };
  const words = project?.words ?? [];
  const pending = useMemo(() => new Set(project?.pendingWords ?? []), [project]);

  // Each word's place in the reel as it plays, null when it is cut.
  const outTimes = useMemo(() => (project ? words.map((w) => editToOutput(project, (w.s + w.e) / 2)) : []), [project, words]);
  const nowWord = useMemo(() => {
    for (let i = 0; i < words.length; i++) {
      const o = outTimes[i];
      if (o === null || !project) continue;
      const startOut = editToOutput(project, words[i].s) ?? o;
      const endOut = editToOutput(project, Math.max(words[i].s, words[i].e - 0.001)) ?? o;
      if (playhead >= startOut - 0.01 && playhead < endOut + 0.01) return i;
    }
    return -1;
  }, [playhead, outTimes, words, project]);

  useEffect(() => {
    const up = () => setDragging(false);
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);

  if (!project) return null;
  const sel = new Set(selected);
  const range = (a: number, b: number) => Array.from({ length: Math.abs(b - a) + 1 }, (_, k) => Math.min(a, b) + k);
  const saved = Math.max(0, project.editDuration - project.duration);
  const anyCut = selected.some((i) => words[i]?.cut);
  const anyKept = selected.some((i) => !words[i]?.cut);
  // New takes: the words a take says again are switched off (grey, never selected), and the take's own words follow
  // them on one green band with a microphone, as in the Mac app.
  const takes = (project.audioOverlays ?? []).filter((o) => o.replaces);
  const takeOf = (i: number) => { const w = words[i]; return w ? takes.find((o) => w.s >= o.start - 0.05 && w.e <= o.start + o.duration + 0.05) : undefined; };
  const underTake = selected.some((i) => takeOf(i));
  const groups = paragraphs.length ? paragraphs : [{ n: 0, firstWord: 0, lastWord: words.length - 1, start: words[0]?.s ?? 0, end: 0, clip: '' }];

  return (
    <div className="zone" style={{ flex: 1 }}>
      <div className="panel-head">
        <span className="panel-label"><TextAlignLeft size={16} weight="bold" />Transcript</span>
        <span className="meta"><Scissors size={12} weight="bold" />{project.cuts.length} {project.cuts.length === 1 ? 'cut' : 'cuts'}, {saved.toFixed(1)} s saved</span>
        <span className="grow" />
        {project.waitingCuts > 0 && (
          <button className="btn xs primary" onClick={() => run('approve_cuts')}><Check size={12} weight="bold" />Approve {project.waitingCuts}</button>
        )}
        <button className="btn xs ghost switch-btn" role="switch" aria-checked={colourCode} onClick={() => setSetting({ colourCode: !colourCode })}
          title={colourCode ? 'Colour code timeline is on: each clip has its own colour. Click to turn it off' : 'Colour code timeline: give each clip its own colour on the timeline and in the transcript'}>
          <Palette size={14} weight="bold" />Colour code timeline<Switch on={colourCode} />
        </button>
        <button className={'btn xs ghost' + (finalView ? ' on' : '')} onClick={() => { setSetting({ finalView: !finalView }); set({ selected: [], range: null }); }}
          title={finalView ? 'Final view is on: only what plays shows, the cuts closed up. Click to show the cuts again' : 'Final view: show only what plays, the transcript without its cut words and the timeline with its cuts closed up'}>
          {finalView ? <Eye size={14} weight="bold" /> : <EyeSlash size={14} weight="bold" />}Final view
        </button>
      </div>
      <div className="transcript" ref={scroller}>
        <div className="reel-title"><EditableTitle value={project.projectTitle} /></div>
        {/* With more than one clip, the reel is read clip by clip, each starting with its video's name and its part, as
            the Mac app's transcript does (ClipHeader); a clip of a video with no words yet says so (Sankalp, 5 Dec 2026). */}
        {(project.clips.length > 1 ? project.clips : [null]).map((clip, ci) => {
          // where this clip is drawn while one is dragged: the dragged one under the pointer, the ones it passes moved aside
          let shift = 0;
          if (live && clip) {
            if (ci === live.i) shift = live.dy;
            else if (ci > live.i && ci <= live.t) shift = -live.spans[live.i];
            else if (ci < live.i && ci >= live.t) shift = live.spans[live.i];
          }
          return (
        <div key={clip?.id ?? 'all'} ref={(el) => { if (clip) groupEls.current[clip.id] = el; }}
          className={'clip-group' + (live?.id === clip?.id ? ' dragging' : live ? ' moving' : '')} style={shift ? { transform: `translateY(${shift}px)` } : undefined}>
        {clip && (
          <div className="clip-head" title="Drag to put the clips in a new order" style={colourCode ? { ['--clip-colour' as string]: clipColour(ci) } : undefined}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              const rects = project.clips.map((c) => groupEls.current[c.id]?.getBoundingClientRect());
              const spans = rects.map((r, k) => (r ? (rects[k + 1] ? rects[k + 1]!.top - r.top : r.height + 40) : 0));
              const mids = rects.map((r) => (r ? r.top + r.height / 2 : 0));
              setDrag({ id: clip.id, i: ci, y0: e.clientY, dy: 0, t: ci, spans, mids, live: false });
            }}
            onPointerMove={(e) => { if (drag?.id === clip.id) follow(e); }}
            // a quick flick can leave the head before it moved 4px over it: the drag starts there; a press let go of
            // outside the head before it ever moved is dropped
            onPointerLeave={(e) => { if (drag?.id === clip.id && !drag.live) { if (e.buttons & 1) follow(e, true); else setDrag(null); } }}
            // a double click straight after a drag does not open the name field
            onDoubleClickCapture={(e) => { if (Date.now() - dragEnded.current < 500) e.stopPropagation(); }}
            onPointerUp={() => {
              if (!drag || drag.id !== clip.id) return;
              if (!drag.live) { setDrag(null); return; } // a press that never moved: a click, not a drag
              const order = project.clips.map((c) => c.id).filter((id) => id !== drag.id);
              order.splice(drag.t, 0, drag.id);
              setDrag(null);
              dragEnded.current = Date.now();
              if (drag.t !== drag.i) void run('reorder_clips', { order });
            }}
            onPointerCancel={() => setDrag(null)}>
            <span className="clip-icon">{clip.source === 'main' ? <FilmStrip size={14} weight="bold" /> : <FilmSlate size={14} weight="bold" />}</span>
            <span className="clip-grip"><DotsSixVertical size={28} weight="bold" /></span>
            <EditableTitle className="clip-head-name" value={clipName(clip)} onSave={(label) => void run('rename_clip', { clip: clip.id, label })} />
            <span className="clip-head-meta">Clip {clip.id.replace(/^c/, '')}, {timecode(clip.in)} to {timecode(clip.out)} of the video, {(clip.out - clip.in).toFixed(1)} s long</span>
          </div>
        )}
        {clip && !groups.some((g) => g.clip === clip.id) && <div className="note clip-empty">No words for this video yet. Transcribing it runs in the Mac app or through the transcribe_source tool.</div>}
        {groups.filter((g) => !clip || g.clip === clip.id).filter((g) => g.extra ? g.extra.length > 0 : !finalView || words.slice(g.firstWord, g.lastWord + 1).some((w) => !w.cut && !takeOf(w.i))
          || takes.some((o) => words.slice(g.firstWord, g.lastWord + 1).some((w) => takeOf(w.i) === o))).map((g) => (
          <div className="para" key={g.n}>
            <div className="para-time"><span className="para-time-label"><Clock size={12} weight="bold" />{timecode(editToOutput(project, g.start) ?? g.start)}</span></div>
            <div className="words">
              {/* another video's words: shown, lit at the playhead and clicked to play from, not selected for cuts here */}
              {g.extra && g.extra.map((w, k) => {
                const o = editToOutput(project, (w.s + w.e) / 2);
                const now = o !== null && playhead >= (editToOutput(project, w.s) ?? o) - 0.01 && playhead < (editToOutput(project, Math.max(w.s, w.e - 0.001)) ?? o) + 0.01;
                if (finalView && o === null) return null;
                return <span key={'x' + k}><span className={'word' + (o === null ? ' cut' : '') + (now ? ' now' : '')} onClick={() => { if (o !== null) { pause(); seek(editToOutput(project, w.s) ?? o); } }}>{w.w}</span>{' '}</span>;
              })}
              {!g.extra && words.slice(g.firstWord, g.lastWord + 1).map((w) => {
                const take = takeOf(w.i);
                if (take) {
                  // the last word under this take carries the take's band after it
                  const last = takeOf(w.i + 1) !== take;
                  const said = words.filter((x) => takeOf(x.i) === take).map((x) => x.w).join(' ');
                  const playing = playhead >= take.start && playhead < take.start + take.duration;
                  return (
                    <span key={w.i}>
                      {!finalView && <><span className="word under-take" title="Said again in the new audio">{w.w}</span>{' '}</>}
                      {last && (<><span className={'take-band' + (playing ? ' now' : '')} title="New audio: click to play from here" onClick={() => { pause(); seek(editToOutput(project, take.start) ?? take.start); }}>
                        <Microphone size={12} weight="fill" />{said.split(' ').map((t, k) => <span key={k}>{k > 0 && ' '}<span className="take-word">{t}</span></span>)}</span>{' '}</>)}
                    </span>
                  );
                }
                if (finalView && w.cut) return null; // Final view: what is cut takes no place
                // a run of selected words is one blue band: the spaces between them blue too, no rounding where they join
                const joinL = sel.has(w.i) && sel.has(w.i - 1), joinR = sel.has(w.i) && sel.has(w.i + 1);
                const cls = ['word', w.cut ? (pending.has(w.i) ? 'pending' : 'cut') : '', sel.has(w.i) ? 'sel' : '', joinL ? 'join-l' : '', joinR ? 'join-r' : '', w.i === nowWord && !sel.has(w.i) ? 'now' : ''].join(' ');
                return (
                  <span key={w.i}>
                    <span className={cls}
                      onPointerDown={(e) => {
                        if (e.shiftKey && anchor.current !== null) { set({ selected: range(anchor.current, w.i) }); return; }
                        anchor.current = w.i; setDragging(true); set({ selected: [] });
                      }}
                      onPointerEnter={() => { if (dragging && anchor.current !== null && anchor.current !== w.i) set({ selected: range(anchor.current, w.i) }); }}
                      onClick={(e) => {
                        if (e.shiftKey || useStore.getState().selected.length) return;
                        const o = outTimes[w.i];
                        if (o !== null) { pause(); seek(editToOutput(project, w.s) ?? o); }
                      }}
                    >{w.w}</span>{joinR ? <span className="sel-gap"> </span> : ' '}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
        </div>
          );
        })}
        {/* the end of the script, and a reminder that more videos can be added (a section, so the clips stay the last divs) */}
        {words.length > 0 && (
          <section className="script-end">
            <span className="script-end-title">End of script</span>
            <span className="script-end-note">You can always drag and drop more videos here</span>
          </section>
        )}
        {words.length === 0 && <div className="note" style={{ padding: 8 }}>No transcript yet. Transcribing runs in the Mac app or through the transcribe tool.</div>}
        {selected.length > 0 && (
          <div className="sel-menu" style={menuAt ? { left: menuAt.x, top: menuAt.y } : { visibility: 'hidden' }}>
            <div className="inner">
              {anyKept && <button className="btn" disabled={busy} onClick={async () => { await run('delete_words', { indexes: selected, approved: true }); set({ selected: [] }); }}><Scissors size={14} weight="bold" />Cut</button>}
              {anyCut && <button className="btn" disabled={busy} onClick={async () => { await run('restore_words', { indexes: selected }); set({ selected: [] }); }}><ArrowCounterClockwise size={14} weight="bold" />Uncut</button>}
              {anyKept && !underTake && <button className="btn" disabled={busy} onClick={() => setRetake(selected.filter((i) => !words[i]?.cut).map((i) => words[i].w).join(' '))}><Microphone size={14} weight="bold" />Record new audio</button>}
            </div>
          </div>
        )}
      </div>
      {retake !== null && <RetakeCard words={retake} onClose={() => { setRetake(null); set({ selected: [] }); }} />}
    </div>
  );
}
