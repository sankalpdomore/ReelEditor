// The transcript column: the head with what the edit has saved, the reel's title big and bold, then the words by
// paragraph with each paragraph's time. Click a word to put the playhead on it; drag across words, or Shift click, to
// select them, then Cut (or Delete) and Uncut (Shift Delete) them through the engine's delete_words and restore_words;
// the words of clips from other videos too, cut and brought back by their times (lib/words.ts), as in the Mac app.
// Mute silences the selected words' sound without cutting them (mute_range): they are struck through like a cut, with a
// speaker-off mark at the start of each muted run (Sankalp, 7 Dec 2026), and Unmute or Shift Delete brings their sound back.
// Final view (the head's toggle, as in the Mac app) shows only what plays: no cut words, no words a new take says over,
// and no paragraph left with nothing in it that plays. Off, the trimmed words show struck through, to bring back.
// The voice over's words show inside the clip they play over (Sankalp, 7 Dec 2026): under the clip's own words, as a
// paragraph of their own with the layer's name and their time, selected, cut, muted and read by Claude as the clip's are;
// the ones past the end of the video, which do not play, stay in a part at the end.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TextAlignLeft, Scissors, ArrowCounterClockwise, Check, CheckCircle, Microphone, Eye, EyeSlash, FilmStrip, FilmSlate, DotsSixVertical, Clock, Palette, CircleNotch, Waveform, SpeakerSlash, SpeakerHigh } from '@phosphor-icons/react';
import { RetakeCard } from './RetakeCard';
import { EditableTitle } from '../ui/EditableTitle';
import { InlineTitle } from '../ui/InlineTitle';
import { clipColour } from '../lib/clipColour';
import { Switch } from '../ui/Switch';
import { clipName } from '../lib/clipName';
import { useStore, useLock, transcribingOverlay, paragraphIds, isWide, focusLabel, readStep } from '../lib/store';
import { askClaude, wordsRef } from '../lib/context';
import { AgentLogo } from '../ui/AgentLogos';
import { editToOutput, timecode } from '../lib/time';
import { seek, pause } from '../lib/player';
import { overlayLength } from '../lib/types';
import { rewriteMap, shownWord } from '../lib/rewrites';
import { allWords, cutWords, restoreWords, muteWords, selectedWords, wordRange, voicePieces, type AnyWord, type VoicePiece } from '../lib/words';

export function Transcript() {
  const { project, paragraphs, playhead, selected, set, run, busy, finalView, setSetting, colourCode, job, watchJob, agentFocus, reviewed, reviewStarted, claudeWorking, claudeDone, justIn, playing, follow: followOn } = useStore();
  // a transcription runs: what has no words yet says it is being transcribed, as in the Mac app
  const transcribing = job?.state === 'transcribing';
  // while editing goes on (Claude's turn, a simulation, a new take transcribed) the word menu, the clip drags and the
  // renames are off, the reason on hover; reading, selecting and playing stay (Sankalp, 7 Dec 2026)
  const lock = useLock();
  const transcribe = async (args: Record<string, unknown>, tool = 'transcribe_source') => { await run(tool, args); watchJob(5000); };
  const anchor = useRef<number | null>(null);
  const downAt = useRef<{ x: number; y: number } | null>(null); // where the press on a word began
  const [dragging, setDragging] = useState(false);
  const [retake, setRetake] = useState<string | null>(null);
  // Clips put in a new order by dragging their heads (Sankalp, 5 Dec 2026): the clip follows the pointer and the others
  // slide out of its way; on letting go the new order goes to reorder_clips.
  const groupEls = useRef<Record<string, HTMLDivElement | null>>({});
  // The selection menu floats just above the first selected word, as in the Mac app (Sankalp, 5 Dec 2026).
  const scroller = useRef<HTMLDivElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number; max: number } | null>(null);
  useLayoutEffect(() => {
    const box = scroller.current;
    const first = box?.querySelector('.word.sel') as HTMLElement | null;
    if (!box || !first || !selected.length) { setMenuAt(null); return; }
    const b = box.getBoundingClientRect(), r = first.getBoundingClientRect();
    // kept inside the column by its own width, which changes with the buttons it has; in a column narrower than all of
    // them the buttons go on two rows
    const max = Math.max(160, b.width - 16), w = Math.min(max, box.querySelector<HTMLElement>('.sel-menu .inner')?.scrollWidth ?? 320);
    setMenuAt({ x: Math.max(8, Math.min(r.left - b.left, b.width - w - 8)), y: r.top - b.top + box.scrollTop - 8, max });
  }, [selected, finalView]);
  // Follows Claude through the reel, as the Mac app's transcript does: the paragraph it works on comes into view, unless
  // the video is playing.
  useEffect(() => {
    const box = scroller.current, el = box?.querySelector('.para.focus') as HTMLElement | null;
    if (!box || !el || useStore.getState().playing) return;
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.top < b.top + 40 || r.bottom > b.bottom - 16) box.scrollTo({ top: r.top - b.top + box.scrollTop - 48, behavior: 'smooth' });
  }, [agentFocus]);
  // Follow, while playing, keeps the word being heard in view, as the timeline keeps the playhead (Sankalp, 9 Dec 2026):
  // the voice over's word first, since the voice over is what is heard over the clips, then the clip's own word.
  useEffect(() => {
    const box = scroller.current;
    if (!box || !playing || !followOn) return;
    const el = (box.querySelector('.voice-words .word.now:not(.muted)') ?? box.querySelector('.word.now:not(.muted)') ?? box.querySelector('.word.now')) as HTMLElement | null;
    if (!el) return;
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.top < b.top + 40 || r.bottom > b.bottom - 40) box.scrollTo({ top: r.top - b.top + box.scrollTop - b.height / 3, behavior: 'smooth' });
  }, [playhead, playing, followOn]);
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
  // the captions' rewrites (edit_caption), so each word reads as it does on the video (Sankalp, 8 Dec 2026)
  const rewrites = useMemo(() => (project ? rewriteMap(project) : new Map<string, string>()), [project]);
  // a word as the captions read it, word by word: several when the rewrite gives this spoken word more, none when it
  // leaves it out; each one selects and plays from the spoken word under it
  const tokensOf = (w: { w: string; s: number }) => shownWord(rewrites, w).split(' ').filter(Boolean);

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
  const saved = Math.max(0, project.editDuration - project.duration);
  // New takes: the words a take says again are switched off (grey, never selected), and the take's own words follow
  // them on one green band with a microphone, as in the Mac app.
  const takes = (project.audioOverlays ?? []).filter((o) => o.replaces);
  const takeOf = (i: number) => { const w = words[i]; return w ? takes.find((o) => w.s >= o.start - 0.05 && w.e <= o.start + overlayLength(o) + 0.05) : undefined; };
  const underTake = selected.some((i) => i < words.length && takeOf(i));
  // Every word of the script can be selected, the other videos' too (lib/words.ts): a drag or a shift click runs from
  // one word to another as they show, across clips, leaving out the words a new take says over and, in Final view, the
  // cut words, which are not shown there.
  const wordList = allWords(project, paragraphs);
  const range = (a: number, b: number) => wordRange(project, paragraphs, a, b, (w: AnyWord) => (!w.extra && !!takeOf(w.id)) || (finalView && w.cut));
  const selWords = selectedWords(project, paragraphs, selected);
  const anyCut = selWords.some((w) => w.cut);
  const anyKept = selWords.some((w) => !w.cut);
  const anyMuted = selWords.some((w) => w.muted), anyLoud = selWords.some((w) => !w.cut && !w.muted);
  // a muted word that starts a run of them (the word before it as they show is not muted) carries the run's one mark
  const runStart = (id: number) => { const w = wordList.byId.get(id); return !!w?.muted && !wordList.list[w.pos - 1]?.muted; };
  // A word's pointer handlers, the reel's own video's and the other videos' alike: a press starts a selection (shift
  // extends it), a drag selects from the word it started on to the one under the pointer, and a click plays from the
  // word and selects it, so its menu comes up (Sankalp, 7 Dec 2026).
  const pick = (id: number, startAt: number | null) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (claudeWorking) return; // nothing is selected while Claude edits, as in the Mac app
      if (e.shiftKey && anchor.current !== null) { set({ selected: range(anchor.current, id) }); return; }
      anchor.current = id; downAt.current = { x: e.clientX, y: e.clientY }; setDragging(true); set({ selected: [] });
    },
    // that word alone when the drag comes back to it; a drag of 4px inside one word selects that word, as in the Mac app
    onPointerEnter: () => { if (dragging && anchor.current !== null) set({ selected: range(anchor.current, id) }); },
    onPointerMove: (e: React.PointerEvent) => {
      const d = downAt.current;
      if (!dragging || anchor.current !== id || !d || useStore.getState().selected.length) return;
      if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) >= 4) set({ selected: [id] });
    },
    onClick: (e: React.MouseEvent) => {
      if (e.shiftKey || useStore.getState().selected.length) return;
      if (startAt !== null) { pause(); seek(startAt); }
      if (!claudeWorking) { anchor.current = id; set({ selected: [id] }); }
    },
  });
  const selClass = (id: number) => (sel.has(id) ? ' sel' : '') + (sel.has(id) && sel.has(id - 1) ? ' join-l' : '') + (sel.has(id) && sel.has(id + 1) ? ' join-r' : '');
  const groups = paragraphs.length ? paragraphs : [{ n: 0, firstWord: 0, lastWord: words.length - 1, start: words[0]?.s ?? 0, end: 0, clip: '' }];
  // a clip of another video whose paragraphs have no words of its own: transcribed, and no speech heard in it
  const silent = (clip: string) => { const mine = paragraphs.filter((g) => g.clip === clip); return mine.length > 0 && mine.every((g) => !!g.extra && g.extra.length === 0); };
  // What Claude works on, in the look Sankalp chose (Option B, karaoke, on dev/audit-looks.html, 6 Dec 2026), from the
  // same focus as the Mac app's TranscriptView: the paragraph it reads lights word by word as it reaches them, with what
  // it is doing in a tag above; work over nearly the whole reel (the audit of its sound) is a ripple through the script
  // with one tag at the top; a spot it listens to again is tinted, with a small moving wave after it; in a pass through
  // the reel the paragraphs it has not reached are greyed; and when it is done a green wash runs down the words.
  const working = new Set(agentFocus ? paragraphIds(paragraphs, agentFocus) : []);
  const wide = isWide([...working], paragraphs.length, agentFocus, project.editDuration);
  const lit = new Set(wide ? [] : [...working].filter((n) => {
    const g = paragraphs.find((x) => x.n === n);
    return !!g && (!!g.extra || words.slice(g.firstWord, g.lastWord + 1).some((w) => !w.cut || pending.has(w.i)));
  }));
  const firstLit = paragraphs.find((g) => lit.has(g.n))?.n;
  const waits = (g: { n: number; firstWord: number; lastWord: number; extra?: unknown[] }) =>
    !!agentFocus && reviewStarted && !reviewed.includes(g.n) && (!!g.extra || words.slice(g.firstWord, g.lastWord + 1).some((w) => !w.cut));
  // listening again: the words inside the span are the spot, the wave after the last of them; when the span falls
  // between words (speech the transcript may have missed), the wave goes after the last word before its end
  const listening = !!agentFocus && !wide && agentFocus.action.startsWith('Listening');
  const spot = new Set<number>();
  let waveAfter = -1;
  if (listening && agentFocus) {
    const inLit = words.filter((w) => paragraphs.some((g) => lit.has(g.n) && !g.extra && w.i >= g.firstWord && w.i <= g.lastWord));
    inLit.forEach((w) => { if (w.s >= agentFocus.start - 0.02 && w.e <= agentFocus.end + 0.02) spot.add(w.i); });
    waveAfter = spot.size ? Math.max(...spot) : inLit.filter((w) => w.s < agentFocus.end).pop()?.i ?? -1;
  }
  // the whole script ripples, or washes green, each word a little after the one before it (its --i)
  const flow = (wide && !!agentFocus) || claudeDone;
  // The voice over heard over a clip, as a paragraph of its own under the clip's words: the mic and the layer's name, its
  // time, and its words, which select, cut, mute and play from as the clip's do and light when Claude reads that stretch.
  // past: its words come after the end of the video, so they do not play.
  const voicePart = (q: VoicePiece, past: boolean) => {
    // Final view leaves out what is not heard: cut, after the video, or muted (a layer at 0 volume) (Sankalp, 8 Dec 2026)
    const shown = q.words.filter((w) => !(finalView && (past || editToOutput(project, (w.s + w.e) / 2) === null || wordList.byId.get(w.id)?.muted)));
    if (!shown.length) return null;
    const startOut = shown.map((w) => editToOutput(project, w.s)).find((x) => x !== null) ?? null;
    const litHere = !!agentFocus && !wide && !past && q.words[0].s < agentFocus.end && q.words[q.words.length - 1].e > agentFocus.start;
    const reading = litHere && !listening;
    return (
      <div key={q.key} className={['para', 'voice-para', litHere ? 'focus' : '', reading ? 'reading' : '', past ? 'not-playing' : ''].join(' ')}>
        <div className="para-time"><span className="para-time-label"><Clock size={12} weight="bold" />{startOut !== null ? timecode(startOut) : 'Off'}</span></div>
        <div className="para-body">
          <div className="voice-head"><Microphone size={14} weight="bold" />{q.label}{past && <span className="voice-off">After the end of the video, not playing</span>}</div>
          <div key={reading ? agentFocus?.action : 'still'} className={'words voice-words' + (wide && agentFocus && !past ? ' ripple' : '')}
            style={reading ? { ['--step' as string]: `${readStep(shown.length)}ms` } : undefined}>
            {shown.map((w, k) => {
              const o = editToOutput(project, (w.s + w.e) / 2), word = wordList.byId.get(w.id);
              const from = o === null ? null : editToOutput(project, w.s) ?? o;
              const now = o !== null && playhead >= (from ?? o) - 0.01 && playhead < (editToOutput(project, Math.max(w.s, w.e - 0.001)) ?? o) + 0.01;
              const joinR = sel.has(w.id) && sel.has(shown[k + 1]?.id ?? -1);
              const cls = 'word' + (past ? ' off' : o === null ? ' cut' : word?.muted ? ' muted' : '') + selClass(w.id) + (now && !sel.has(w.id) ? ' now' : '');
              return <span key={w.id}>{tokensOf(w).map((tk, ti, all) => <Fragment key={ti}><span className={cls} style={{ ['--k' as string]: k, ['--i' as string]: k }} {...pick(w.id, from)}>{ti === 0 && o !== null && runStart(w.id) && <MuteMark />}{tk}</span>{ti < all.length - 1 ? (sel.has(w.id) ? <span className="sel-gap"> </span> : ' ') : joinR ? <span className="sel-gap"> </span> : ' '}</Fragment>)}</span>;
            })}
          </div>
        </div>
      </div>
    );
  };
  const pieces = voicePieces(project);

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
          <Palette size={14} weight="bold" /><span className="btn-label">Colour code timeline</span><Switch on={colourCode} />
        </button>
        <button className="btn xs ghost switch-btn" role="switch" aria-checked={finalView} onClick={() => { setSetting({ finalView: !finalView }); set({ selected: [], range: null }); }}
          title={finalView ? 'Final view is on: only what plays shows, the cuts closed up. Click to show the cuts again' : 'Final view: show only what plays, the transcript without its cut words and the timeline with its cuts closed up'}>
          {finalView ? <Eye size={14} weight="bold" /> : <EyeSlash size={14} weight="bold" />}<span className="btn-label">Final view</span><Switch on={finalView} />
        </button>
      </div>
      <div className={'transcript' + (claudeWorking ? ' claude-editing' : '') + (claudeDone && !agentFocus ? ' claude-done' : '')} ref={scroller}>
        {agentFocus && wide && <div className="focus-top"><FocusTag text={focusLabel(agentFocus, true)} /></div>}
        {claudeDone && !agentFocus && <div className="focus-top"><FocusTag text="Claude is done" done /></div>}
        <div className="reel-title"><InlineTitle value={project.projectTitle} /></div>
        {/* With more than one clip, the reel is read clip by clip, each starting with its video's name and its part, as
            the Mac app's transcript does (ClipHeader); a clip of a video with no words yet says so (Sankalp, 5 Dec 2026). */}
        {/* no words at all: no clip groups, so no empty time and line above No transcript yet (Sankalp, 9 Dec 2026) */}
        {(words.length === 0 ? [] : project.clips.length > 1 ? project.clips : [null]).map((clip, ci) => {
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
          <div className={'clip-head' + (lock ? ' locked' : '')} title={drag ? undefined : lock ?? 'Drag to put the clips in a new order'} style={colourCode ? { ['--clip-colour' as string]: clipColour(ci) } : undefined}
            onPointerDown={(e) => {
              if (e.button !== 0 || lock) return; // no new order while editing goes on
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
        {/* a video with no speech in it says so on a line of its own, at the time its clip starts (Sankalp, 7 Dec 2026) */}
        {clip && silent(clip.id) && !transcribing && (
          <div className="para silent">
            <div className="para-time"><span className="para-time-label"><Clock size={12} weight="bold" />{timecode(editToOutput(project, clip.editStart) ?? clip.editStart)}</span></div>
            <div className="para-body"><div className="note">No speech in this video</div></div>
          </div>
        )}
        {clip && (!groups.some((g) => g.clip === clip.id) || (silent(clip.id) && transcribing)) && (transcribing
          ? <div className="note clip-empty transcribing-row"><CircleNotch size={12} weight="bold" className="spin" /><span className="shimmer-text">No words yet, its video is being transcribed</span></div>
          : <div className="note clip-empty">No words in this clip: its video has no speech, or no transcript yet.
              <button className="btn xs" disabled={busy || !!lock} onClick={() => transcribe(clip.source === 'main' ? {} : { source: clip.source }, clip.source === 'main' ? 'transcribe' : 'transcribe_source')}><Waveform size={12} weight="bold" />Transcribe</button></div>)}
        {groups.filter((g) => !clip || g.clip === clip.id).filter((g) => g.extra ? g.extra.length > 0 && (!finalView || g.extra.some((w, k) => !wordList.byId.get((wordList.extraStart.get(g.n) ?? 0) + k)?.muted && editToOutput(project, (w.s + w.e) / 2) !== null)) : !finalView || words.slice(g.firstWord, g.lastWord + 1).some((w) => !w.cut && !wordList.byId.get(w.i)?.muted && !takeOf(w.i))
          || takes.some((o) => words.slice(g.firstWord, g.lastWord + 1).some((w) => takeOf(w.i) === o))).map((g, k, shown) => (
          <div key={g.n} className={['para', lit.has(g.n) ? 'focus' : waits(g) ? 'waiting' : '', lit.has(g.n) && !listening ? 'reading' : '',
            justIn.includes(g.clip) ? 'arrived' : ''].join(' ')}>
            <div className="para-time"><span className="para-time-label"><Clock size={12} weight="bold" />{timecode(editToOutput(project, g.start) ?? g.start)}</span></div>
            <div className="para-body">
            {agentFocus && g.n === firstLit && <FocusTag text={focusLabel(agentFocus)} />}
            {/* the key starts the reading over when Claude moves on to a new action over the same paragraph */}
            <div key={lit.has(g.n) && !listening ? agentFocus?.action : 'still'} className={'words' + (wide && working.has(g.n) ? ' ripple' : '')}
              style={lit.has(g.n) && !listening ? { ['--step' as string]: `${readStep(g.extra ? g.extra.length : g.lastWord - g.firstWord + 1)}ms` } : undefined}>
              {/* another video's words: lit at the playhead, and selected, cut and played from as the reel's own are; a
                  cut one is struck through, and Final view leaves it out */}
              {g.extra && g.extra.map((w, k) => {
                const id = (wordList.extraStart.get(g.n) ?? 0) + k;
                const o = editToOutput(project, (w.s + w.e) / 2);
                const now = o !== null && playhead >= (editToOutput(project, w.s) ?? o) - 0.01 && playhead < (editToOutput(project, Math.max(w.s, w.e - 0.001)) ?? o) + 0.01;
                if (finalView && (o === null || wordList.byId.get(id)?.muted)) return null;
                const joinR = sel.has(id) && sel.has(id + 1);
                return <span key={'x' + k}>{tokensOf(w).map((tk, ti, all) => <Fragment key={ti}><span className={'word' + (o === null ? ' cut' : wordList.byId.get(id)?.muted ? ' muted' : '') + selClass(id) + (now && !sel.has(id) ? ' now' : '')} style={{ ['--k' as string]: k, ['--i' as string]: k }}
                  {...pick(id, o === null ? null : editToOutput(project, w.s) ?? o)}>{ti === 0 && o !== null && runStart(id) && <MuteMark />}{tk}</span>{ti < all.length - 1 ? (sel.has(id) ? <span className="sel-gap"> </span> : ' ') : joinR ? <span className="sel-gap"> </span> : ' '}</Fragment>)}</span>;
              })}
              {!g.extra && words.slice(g.firstWord, g.lastWord + 1).map((w) => {
                const take = takeOf(w.i);
                if (take) {
                  // the last word under this take carries the take's band after it
                  const last = takeOf(w.i + 1) !== take;
                  // the take's own words once they are transcribed; until then it says it is being transcribed
                  const own = (project.extraWords ?? []).filter((x) => x.from === take.id).map((x) => x.w);
                  const waiting = transcribingOverlay(project, job, take);
                  const said = own.length ? own.join(' ') : words.filter((x) => takeOf(x.i) === take).map((x) => x.w).join(' ');
                  const playing = playhead >= take.start && playhead < take.start + overlayLength(take);
                  return (
                    <span key={w.i}>
                      {!finalView && <><span className="word under-take" title="Said again in the new audio">{w.w}</span>{' '}</>}
                      {last && (<><span className={'take-band' + (playing ? ' now' : '')} title="New audio: click to play from here" onClick={() => { pause(); seek(editToOutput(project, take.start) ?? take.start); }}>
                        <Microphone size={12} weight="fill" />{waiting
                          ? <span className="take-word shimmer-text">Transcribing the new take...</span>
                          : said.split(' ').map((t, k) => <span key={k}>{k > 0 && ' '}<span className="take-word">{t}</span></span>)}</span>{' '}</>)}
                    </span>
                  );
                }
                if (finalView && (w.cut || wordList.byId.get(w.i)?.muted)) return null; // Final view: what is cut or muted takes no place
                // a run of selected words is one blue band: the spaces between them blue too, no rounding where they join
                const joinL = sel.has(w.i) && sel.has(w.i - 1), joinR = sel.has(w.i) && sel.has(w.i + 1);
                const cls = ['word', w.cut ? (pending.has(w.i) ? 'pending' : 'cut') : wordList.byId.get(w.i)?.muted ? 'muted' : '', sel.has(w.i) ? 'sel' : '', joinL ? 'join-l' : '', joinR ? 'join-r' : '', w.i === nowWord && !sel.has(w.i) ? 'now' : '',
                  spot.has(w.i) ? 'listen' : ''].join(' ');
                // its place in the paragraph, for the reading, and in the script, for the ripple and the wash
                const place = lit.has(g.n) || flow ? { ['--k' as string]: w.i - g.firstWord, ['--i' as string]: w.i } : undefined;
                return (
                  <span key={w.i}>
                    {tokensOf(w).map((tk, ti, all) => <Fragment key={ti}><span className={cls} style={place} {...pick(w.i, outTimes[w.i] === null ? null : editToOutput(project, w.s) ?? outTimes[w.i])}>{ti === 0 && !w.cut && runStart(w.i) && <MuteMark />}{tk}</span>{ti < all.length - 1 ? (sel.has(w.i) ? <span className="sel-gap"> </span> : ' ') : <>{w.i === waveAfter && <ListenWave />}{joinR ? <span className="sel-gap"> </span> : ' '}</>}</Fragment>)}
                  </span>
                );
              })}
            </div>
            </div>
          </div>
        ))}
        {(pieces.byClip.get(clip?.id ?? project.clips[0]?.id ?? '') ?? []).map((q) => voicePart(q, false))}
        </div>
          );
        })}
        {/* the voice over's words past the end of the video, which do not play, in a part of their own; and a voice layer
            with no words yet says why, or that it is being transcribed */}
        {pieces.after.length > 0 && <div className="voice-after">{pieces.after.map((q) => voicePart(q, true))}</div>}
        {(project.audioOverlays ?? []).filter((o) => !o.replaces && !o.sound && !(project.extraWords ?? []).some((w) => w.from === o.id))
          .filter((o, k, all) => all.findIndex((x) => x.label === o.label) === k && !(project.extraWords ?? []).some((w) => (project.audioOverlays ?? []).some((x) => x.id === w.from && x.label === o.label)))
          .sort((a, b) => a.start - b.start).map((o) => (
          <section className="voice-part" key={o.id}>
            <div className="para-time"><span className="para-time-label"><Clock size={12} weight="bold" />{timecode(editToOutput(project, o.start) ?? o.start)}</span></div>
            <div className="voice-body">
              <div className="voice-head"><Microphone size={14} weight="bold" />Voice over, {o.label}</div>
              {transcribingOverlay(project, job, o) ? (
                <div className="transcribing-row"><CircleNotch size={12} weight="bold" className="spin" /><span className="shimmer-text">Transcribing{job?.message ? `: ${job.message}` : '...'}</span></div>
              ) : (
                <div className="note">No words yet: no speech in it, or it is not transcribed.
                  <button className="btn xs" disabled={busy || !!lock} onClick={() => transcribe({ overlay: o.id })}><Waveform size={12} weight="bold" />Transcribe</button></div>
              )}
            </div>
          </section>
        ))}
        {/* the end of the script, and a reminder that more videos can be added (a section, so the clips stay the last divs) */}
        {words.length > 0 && (
          <section className="script-end">
            <span className="script-end-title">End of script</span>
            <span className="script-end-note">You can always drag and drop more videos here</span>
          </section>
        )}
        {words.length === 0 && (transcribing
          ? <div className="note transcribing-row" style={{ padding: 8 }}><CircleNotch size={12} weight="bold" className="spin" /><span className="shimmer-text">{job?.message ?? 'Transcribing'}</span></div>
          : <div className="note note-empty"><span className="note-empty-text">No transcript yet.</span><button className="btn md" style={{ marginLeft: 0, width: '100%', justifyContent: 'center' }} disabled={busy || !!lock} onClick={() => transcribe({}, 'transcribe')}><Waveform size={12} weight="bold" />Transcribe</button></div>)}
        {selected.length > 0 && (
          <div className="sel-menu" style={menuAt ? { left: menuAt.x, top: menuAt.y, maxWidth: menuAt.max } : { visibility: 'hidden' }}>
            <div className="inner">
              {anyKept && <button className="btn" disabled={busy || !!lock} onClick={async () => { await cutWords(run, project, paragraphs, selected); set({ selected: [] }); }} title={lock ?? undefined}><Scissors size={14} weight="bold" />Cut</button>}
              {anyCut && <button className="btn" disabled={busy || !!lock} onClick={async () => { await restoreWords(run, project, paragraphs, selected); set({ selected: [] }); }} title={lock ?? undefined}><ArrowCounterClockwise size={14} weight="bold" />Uncut</button>}
              {anyLoud && <button className="btn" disabled={busy || !!lock} onClick={async () => { await muteWords(run, project, paragraphs, selected, true); set({ selected: [] }); }} title={lock ?? 'Silence their sound without cutting them: the picture stays and the reel keeps its length, the voice layers still play'}><SpeakerSlash size={14} weight="bold" />Mute</button>}
              {anyMuted && <button className="btn" disabled={busy || !!lock} onClick={async () => { await muteWords(run, project, paragraphs, selected, false); set({ selected: [] }); }} title={lock ?? 'Bring their sound back (Shift Delete too)'}><SpeakerHigh size={14} weight="bold" />Unmute</button>}
              {anyKept && !underTake && !selWords.some((w) => w.voice) && <button className="btn" disabled={busy || !!lock} onClick={() => setRetake(selWords.filter((w) => !w.cut).map((w) => w.w).join(' '))} title={lock ?? undefined}><Microphone size={14} weight="bold" />Record new audio</button>}
              {project && <button className="btn" onClick={() => { askClaude(wordsRef(project, selected, paragraphs)); set({ selected: [] }); }} title="Put these words in the message box, for Claude to work on"><AgentLogo id="claude" size={14} />Ask Claude</button>}
            </div>
          </div>
        )}
      </div>
      {retake !== null && <RetakeCard words={retake} onClose={() => { setRetake(null); set({ selected: [] }); }} />}
    </div>
  );
}

/** The speaker-off mark before a run of muted words, inline, which tells them apart from cut ones (both are struck through). */
function MuteMark() {
  return <SpeakerSlash className="mute-mark" size={12} weight="fill" aria-label="Muted" />;
}

/** What Claude is doing, in a tinted pill above the paragraph it works on, as the Mac app's FocusTag: a spinner,
 *  Claude's mark and "Claude is reading paragraph 3 of 10"; green with a tick once it is done. */
function FocusTag({ text, done }: { text: string; done?: boolean }) {
  return (
    <span className={'focus-tag' + (done ? ' done' : '')}>
      {done ? <CheckCircle size={14} weight="bold" /> : <CircleNotch size={12} weight="bold" className="spin" />}<AgentLogo id="claude" size={12} /><span>{text}</span>
    </span>
  );
}

/** The small moving sound wave after a spot Claude listens to again. */
export function ListenWave() {
  return <span className="listen-wave" aria-hidden><i /><i /><i /><i /><i /></span>;
}
