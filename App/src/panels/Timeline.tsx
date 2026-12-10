// The timeline, in edit time as in the Mac app: the clips end to end with the cuts drawn over them in red (amber while
// they wait for approval), the words under them, and the playhead. Its toolbar cuts or restores the selected words or
// range, splits at the playhead, takes out the clip under it and plays; then the times, the speed, the zoom and Follow.
// Drag across the lanes to select a range; click to move the playhead. In Final view (the transcript head's toggle) it
// runs in the final reel's time instead, as in the Mac app: the cuts closed up and not drawn, the cut words left out.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Scissors, ArrowUUpLeft, ArrowsSplit, Trash, Play, Pause, Minus, Plus, Gauge, MagnifyingGlass, NavigationArrow,
  FilmStrip, Waveform, ClosedCaptioning, Microphone, PlayCircle, ArrowCounterClockwise, LockSimple, CircleNotch, CheckCircle, SpeakerHigh, SpeakerSlash,
  SquareSplitVertical, PictureInPicture, Square, MagicWand, TextT, ChatCircleText } from '@phosphor-icons/react';
import { animName, isTextLayer } from '../lib/textLayers';
import { lockReason, useStore, transcribingOverlay, focusLabel, paragraphIds, isWide, readStep } from '../lib/store';
import { ListenWave } from './Transcript';
import { LayerCard, type LayerCardAt } from './LayerCard';
import { isVoicePiece } from '../lib/layers';
import { KIND_NAME, windowKind } from '../lib/frames';
import { stopSimulation } from '../lib/simulate';
import { stopTurn, turnRunning } from '../lib/agent';
import { clipName } from '../lib/clipName';
import { editToOutput, outputOf, outputToEdit, timecode } from '../lib/time';
import { captionKeeps, captionSourceLabel } from '../lib/captions';
import { clipColour } from '../lib/clipColour';
import { seek, toggle, pause } from '../lib/player';
import { VoiceCard } from './VoiceCard';
import { usePeaks, PEAKS_PER_SECOND } from '../lib/peaks';
import { overlayLength, type AudioOverlay, type Project } from '../lib/types';
import { askClaude, layerRef } from '../lib/context';
import { addFiles, kindOf, pathsOf } from '../lib/drops';
import { Filmstrip, useFilmstripView } from './Filmstrip';
import { cutWords, restoreWords, isMuted } from '../lib/words';

const RULER = 32;
// the room the band of what Claude works on leaves around the lanes it covers, on every side (Sankalp, 7 Dec 2026)
const BAND_PAD = 8;
// The Voice lane has a row for each layer that plays at the same time as another (Sankalp, 6 Dec 2026: two takes
// recorded at one place were drawn over each other): it grows to fit them, and the lanes under it move down.
const ROW = 28, ROW_GAP = 4;
// Split screens, corner and floating windows are videos (Sankalp, 7 Dec 2026: "it should be in the same video timeline,
// not in Windows ... stack one over another highlighting that they are overlapping"): the Video lane grows a row of
// frames above the reel's own for each that plays at the same time as another, and the reel's row is marked where one
// plays over it. VIDEO_TOP is where the reel's own row starts.
const WROW = 48, MAIN_H = 72;
// At the top, as in the Mac app: the Text lane, a bar for each text layer (Sankalp, 9 Dec 2026: "text layer should have
// been added as a text layer"), then the Animation lane, a bar for each of the Mac app's other animations ("animation
// layer should only bring something there once it animates"). Each has a row for each that plays at the same time as
// another, and shows only when the reel has one. LANES[4] is Animation, LANES[5] Text.
function lanesFor(voiceRows: number, windowRows = 0, animRows = 0, textRows = 0, captions = true) {
  const voiceH = voiceRows * ROW + (voiceRows - 1) * ROW_GAP;
  const winH = windowRows ? windowRows * WROW + windowRows * ROW_GAP : 0;
  const rowsH = (n: number) => (n ? n * ROW + (n - 1) * ROW_GAP : 0);
  const textTop = RULER + 8, textH = rowsH(textRows);
  const animTop = textTop + (textH ? textH + 8 : 0), animH = rowsH(animRows);
  const videoTop = animTop + (animH ? animH + 8 : 0);
  const voiceTop = videoTop + winH + MAIN_H + 8, audioTop = voiceTop + voiceH + 8;
  return [
    { key: 'video', label: 'Video', icon: <FilmStrip size={16} weight="bold" />, top: videoTop, h: winH + MAIN_H },
    { key: 'audio', label: 'Audio', icon: <Waveform size={16} weight="bold" />, top: audioTop, h: 36 }, // under Voice: the sound taken from the videos
    { key: 'voice', label: 'Voice', icon: <Microphone size={16} weight="bold" />, top: voiceTop, h: voiceH }, // above Audio: what is recorded and laid over it (Sankalp, 5 Dec 2026)
    { key: 'words', label: 'Captions', icon: <ClosedCaptioning size={16} weight="bold" />, top: audioTop + 36 + 8, h: captions ? 28 : 0 }, // no words to caption yet: no Captions lane (Sankalp, 9 Dec 2026)
    { key: 'anim', label: 'Animation', icon: <MagicWand size={16} weight="bold" />, top: animTop, h: animH },
    { key: 'text', label: 'Text', icon: <TextT size={16} weight="bold" />, top: textTop, h: textH },
  ];
}
const mainTop = (lanes: ReturnType<typeof lanesFor>) => lanes[0].top + lanes[0].h - MAIN_H;

/** Each layer's row on the Voice lane: in the order they start, each in the first row where it overlaps nothing. The
 *  one being dragged goes last, into the first row free where it is now, so the others never move under it. */
function packRows(items: { id: string; s: number; e: number }[], moving?: string): Map<string, number> {
  const rows: { s: number; e: number }[][] = [];
  const out = new Map<string, number>();
  const put = (it: { id: string; s: number; e: number }) => {
    let r = rows.findIndex((row) => row.every((x) => it.e <= x.s + 0.001 || it.s >= x.e - 0.001));
    if (r < 0) { r = rows.length; rows.push([]); }
    rows[r].push(it);
    out.set(it.id, r);
  };
  [...items].filter((x) => x.id !== moving).sort((a, b) => a.s - b.s || a.id.localeCompare(b.id)).forEach(put);
  const m = items.find((x) => x.id === moving);
  if (m) put(m);
  return out;
}

/** A layer's own sound across its block: the file's loudness as thin bars, the part of the file that plays, scaled to
 *  its loudest moment so a quiet recording still shows; the drawn stand in while the file is read. */
function OverlayWave({ o, w, h }: { o: AudioOverlay; w: number; h: number }) {
  const peaks = usePeaks(o.file);
  if (!peaks) return <VoiceWave w={w} h={h} />;
  const from = (o.in ?? 0) * PEAKS_PER_SECOND, to = (o.out ?? (o.in ?? 0) + o.duration) * PEAKS_PER_SECOND;
  let max = 1e-4;
  for (let k = Math.floor(from); k < Math.min(peaks.length, to); k++) max = Math.max(max, peaks[k]);
  const cols = Math.max(1, Math.floor(w / 2)), mid = h / 2, d: string[] = [];
  for (let c = 0; c < cols; c++) {
    const a = from + (c / cols) * (to - from), b = from + ((c + 1) / cols) * (to - from);
    let m = 0;
    for (let k = Math.floor(a); k < Math.max(Math.floor(a) + 1, Math.ceil(b)) && k < peaks.length; k++) m = Math.max(m, peaks[k]);
    const amp = Math.max(0.5, (m / max) * (mid - 3));
    d.push(`M${c * 2 + 1} ${(mid - amp).toFixed(1)}V${(mid + amp).toFixed(1)}`);
  }
  return <svg className="voice-wave real" width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none"><path d={d.join('')} /></svg>;
}

/** A clip's own sound on the Audio lane, drawn like a voice layer's: the video's real loudness from in to out as thin bars
 *  (Sankalp, 7 Dec 2026); the drawn stand in while it is read. */
function ClipWave({ project, file, from, to, w, h }: { project: string; file: string; from: number; to: number; w: number; h: number }) {
  const peaks = usePeaks(file, project);
  if (!peaks) return <VoiceWave w={w} h={h} />;
  const a0 = from * PEAKS_PER_SECOND, b0 = to * PEAKS_PER_SECOND;
  let max = 1e-4;
  for (let k = Math.floor(a0); k < Math.min(peaks.length, b0); k++) max = Math.max(max, peaks[k]);
  const cols = Math.max(1, Math.floor(w / 2)), mid = h / 2, d: string[] = [];
  for (let c = 0; c < cols; c++) {
    const a = a0 + (c / cols) * (b0 - a0), b = a0 + ((c + 1) / cols) * (b0 - a0);
    let m = 0;
    for (let k = Math.floor(a); k < Math.max(Math.floor(a) + 1, Math.ceil(b)) && k < peaks.length; k++) m = Math.max(m, peaks[k]);
    const amp = Math.max(0.5, (m / max) * (mid - 3));
    d.push(`M${c * 2 + 1} ${(mid - amp).toFixed(1)}V${(mid + amp).toFixed(1)}`);
  }
  return <svg className="voice-wave real" width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none"><path d={d.join('')} /></svg>;
}

// Empty room before time zero, so a click there always lands on the very start (Sankalp, 5 Dec 2026).
const LEAD = 40;

/** A voice over's sound drawn as a wave across its block: a sine whose height swells and falls like speech, a stand in
 *  until the real waveform is read from the file (Sankalp, 5 Dec 2026). */
function VoiceWave({ w, h }: { w: number; h: number }) {
  const mid = h / 2, n = Math.max(2, Math.round(w / 2));
  const pts = Array.from({ length: n + 1 }, (_, k) => {
    const x = (k / n) * w;
    const swell = 0.35 + 0.65 * Math.abs(Math.sin(x / 37) * Math.cos(x / 13));
    return `${x.toFixed(1)},${(mid + Math.sin(x / 2.2) * swell * (mid - 3)).toFixed(1)}`;
  });
  return <svg className="voice-wave" width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none"><polyline points={pts.join(' ')} /></svg>;
}

export function Timeline({ height }: { height: number }) {
  const { project, playhead, playing, selected, range, zoom, follow, setSetting, set, run, busy: working, finalView, paragraphs, colourCode, job, takeWaiting, agentFocus, claudeWorking, claudeDone, notice, sim } = useStore();
  // while a new take's words are transcribed, or Claude edits, the edits wait, as in the Mac app; play, read and select
  // still work
  const busy = working || !!takeWaiting || claudeWorking || !!sim;
  const lock = lockReason({ claudeWorking, sim, takeWaiting, job }); // why the edit controls are off, shown on hover (Sankalp, 7 Dec 2026)
  const transcribing = job?.state === 'transcribing';
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const edit = project ? outputToEdit(project, playhead) : 0;
  const fin = finalView, sp = project?.speed || 1;
  const now = fin ? playhead / sp : edit; // the playhead in the timeline's own time
  useFilmstripView(scroller, LEAD, project?.project);
  // The trims on the timeline, as the Mac app's cut lane (Sankalp, 5 Dec 2026): a click selects a cut, which gets a red
  // box with a handle at each end to drag it longer or shorter (resize_cut) and a menu above it to Uncut it.
  const [picked, setPicked] = useState<{ s: number; e: number } | null>(null);
  const [cutDrag, setCutDrag] = useState<{ edge: 0 | 1; to: number } | null>(null);
  // A layer dragged along the Voice lane (Sankalp, 6 Dec 2026): where it started and where it is now (edit seconds), the
  // edge it snaps to (the timeline's own seconds) for the guide line, and whether it has moved yet (a press that never
  // moves is a click, which moves the playhead as anywhere else). Let go, it goes to update_audio_overlay.
  // A bar dragged on the Animation lane: moved whole, or by an end to trim it (edit seconds), let go it goes to
  // update_text_layer (update_animation for the Mac app's other kinds). A press that never moves is a click: its card.
  const [anDrag, setAnDrag] = useState<{ id: string; mode: 'move' | 'start' | 'end'; x0: number; s: number; e: number; snap: number | null; moved: boolean; saving?: boolean } | null>(null);
  const [ovDrag, setOvDrag] = useState<{ id: string; x0: number; from: number; start: number; snap: number | null; moved: boolean; saving?: boolean } | null>(null);
  // Add layer, at the top of the lane names as in the Mac app; for now its menu has one choice, Voice layer, which
  // records a voice onto the Voice lane (Sankalp, 5 Dec 2026). The other layers wait for his say.
  const [adding, setAdding] = useState(false);
  const [voice, setVoice] = useState(false);
  // A layer's settings (Phase 4, Sankalp, 6 Dec 2026): a click on a block that does not move opens its card above it,
  // as in the Mac app, and the block is outlined while it is open. The click still moves the playhead, and a drag still
  // selects a range or moves a voice layer, so neither opens a card.
  const [card, setCard] = useState<LayerCardAt | null>(null);
  // a card asked for from outside the timeline: the caption on the video opens the Captions card (Preview.tsx), a click
  // on it again puts it away
  useEffect(() => {
    const open = (e: Event) => { const at = (e as CustomEvent<LayerCardAt>).detail; setCard((c) => (c?.kind === at.kind && c.id === at.id ? null : at)); };
    window.addEventListener('open-layer-card', open);
    return () => window.removeEventListener('open-layer-card', open);
  }, []);
  const pressAt = useRef<{ x: number; y: number } | null>(null);
  // Slip (Sankalp, 10 Dec 2026: "can I slip the content here ... so I can move the video to a desired place in that
  // timeframe"): a drag on a clip in the Video lane keeps the clip where it is and as long as it is, and moves which part
  // of its video plays there, the frames following the hand. The filmstrip, its sound and the preview follow as it moves
  // (the project in the store patched for the moment); let go, it is one trim_clip with in and out moved alike. A long
  // video moves faster than the hand so all of it is within reach (at most 600px end to end), Shift moves it with the
  // hand; Escape puts it back. A press that never moves is still a click, and Option and drag still makes a range. In
  // Final view each piece of the clip moves with it.
  const slip = useRef<{ clip: string; x: number; in0: number; len: number; dur: number; to: number; base: Project; moved: boolean } | null>(null);
  const [slipView, setSlipView] = useState<{ clip: string; from: number; dur: number } | null>(null);
  const slipTo = (to: number) => {
    const sl = slip.current;
    if (!sl) return;
    sl.to = to;
    const p = sl.base, d = to - sl.in0;
    useStore.setState({ project: { ...p, clips: p.clips.map((c) => (c.id === sl.clip ? { ...c, in: to, out: to + sl.len } : c)), segments: p.segments.map((g) => (g.clip === sl.clip ? { ...g, in: g.in + d, out: g.out + d } : g)) } });
    seek(useStore.getState().playhead);
    setSlipView({ clip: sl.clip, from: to, dur: sl.dur });
  };
  const endSlip = async (keep: boolean) => {
    const sl = slip.current;
    slip.current = null; setSlipView(null); document.body.classList.remove('slipping');
    if (!sl?.moved) return;
    const inn = Math.round(sl.to * 1000) / 1000;
    if (!keep || Math.abs(inn - sl.in0) < 0.001) { useStore.setState({ project: sl.base }); seek(useStore.getState().playhead); return; }
    const r = await run('trim_clip', { clip: sl.clip, in: inn, out: Math.round((inn + sl.len) * 1000) / 1000 });
    if (!r) { useStore.setState({ project: sl.base }); seek(useStore.getState().playhead); }
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && slip.current) { e.stopPropagation(); void endSlip(false); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  });
  // the block whose card is open is what is selected on the timeline, for get_app_state and Ask Claude
  useEffect(() => { set({ layer: card ? { kind: card.kind, ...(card.id ? { id: card.id } : card.ids ? { id: card.ids.join(',') } : {}) } : null }); }, [card, set]);
  // Files dragged over the lanes (Sankalp, 6 Dec 2026): where they would go, shown as a line, and the step running once
  // they are dropped. They go in at the clip edge nearest the drop, in the order they were dropped (lib/drops.ts).
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [adding2, setAdding2] = useState<string | null>(null);
  const addBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!adding) return;
    const away = (e: PointerEvent) => { if (!addBox.current?.contains(e.target as Node)) setAdding(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAdding(false); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [adding]);
  // A cut that changed under the selection (a resize, an undo, Claude) stays selected as the cut over most of it.
  useEffect(() => {
    if (!picked || !project) return;
    if (project.cuts.some((c) => c.s === picked.s && c.e === picked.e)) return;
    const over = project.cuts.map((c) => [c, Math.min(c.e, picked.e) - Math.max(c.s, picked.s)] as const).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1])[0];
    setPicked(over ? { s: over[0].s, e: over[0].e } : null);
  }, [project, picked]);
  useEffect(() => { if (finalView) setPicked(null); }, [finalView]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setPicked(null); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);

  // The part Claude works on comes into view on the timeline too, unless the video is playing.
  useEffect(() => {
    const el = scroller.current, p = useStore.getState().project;
    if (!el || !agentFocus || !p || useStore.getState().playing) return;
    const a = LEAD + (finalView ? outputOf(p, agentFocus.start) / (p.speed || 1) : agentFocus.start) * zoom;
    if (a < el.scrollLeft || a > el.scrollLeft + el.clientWidth - 80) el.scrollTo({ left: Math.max(0, a - 120), behavior: 'smooth' });
  }, [agentFocus, zoom, finalView]);
  // A job's end note stays a few seconds.
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => useStore.setState({ notice: null }), 4000);
    return () => clearTimeout(id);
  }, [notice]);

  // Follow keeps the playhead in view while playing.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !follow || !playing) return;
    const x = LEAD + now * zoom;
    if (x < el.scrollLeft + 40 || x > el.scrollLeft + el.clientWidth - 80) el.scrollLeft = Math.max(0, x - 120);
  }, [now, zoom, follow, playing]);

  const ticks = useMemo(() => {
    if (!project) return [];
    const every = zoom > 120 ? 1 : zoom > 40 ? 5 : zoom > 12 ? 15 : 30;
    const total = fin ? project.duration / sp : project.editDuration;
    return Array.from({ length: Math.ceil(total / every) + 1 }, (_, i) => i * every);
  }, [project, zoom, fin, sp]);

  if (!project) return null;
  // a clip's own sound that plays silent: muted on its own, or every voice at 0 on the Voice card
  const clipSilent = (c?: { muteAudio?: boolean }) => !!c && (!!c.muteAudio || ((project as { voiceGain?: number }).voiceGain ?? 1) <= 0);
  const total = fin ? project.duration / sp : project.editDuration;
  const width = Math.max(total * zoom + 200, 400);
  // An edit time as x on the canvas: as it is, or in Final view where it plays in the final reel.
  const X = (t: number) => (fin ? outputOf(project, t) / sp : t) * zoom;
  const capKeep = captionKeeps(project);
  const shownAt = (clientX: number) => {
    const el = scroller.current!;
    return Math.max(0, Math.min(total, (clientX - el.getBoundingClientRect().left + el.scrollLeft - LEAD) / zoom));
  };
  const toEdit = (s: number) => (fin ? outputToEdit(project, s * sp) : s);
  const toOutput = (s: number) => (fin ? s * sp : editToOutput(project, s));
  const takes = (project.audioOverlays ?? []).filter((o) => o.replaces);
  const overlays = project.audioOverlays ?? [];
  const startOf = (o: AudioOverlay) => (ovDrag?.id === o.id ? ovDrag.start : o.start);
  const span = (o: AudioOverlay) => ({ id: o.id, s: startOf(o), e: startOf(o) + overlayLength(o) });
  const rowOf = packRows(overlays.filter((o) => !o.window).map(span), ovDrag?.moved ? ovDrag.id : undefined);
  const winRowOf = packRows(overlays.filter((o) => o.window).map(span), ovDrag?.moved ? ovDrag.id : undefined);
  const anims = project.animations ?? [];
  const animSpan = (a: { id: string; start: number; end: number }) => (anDrag?.id === a.id ? { id: a.id, s: anDrag.s, e: anDrag.e } : { id: a.id, s: a.start, e: a.end });
  // text layers and the other animations packed in their own lanes
  const animRowOf = packRows(anims.filter((a) => !isTextLayer(a)).map(animSpan), anDrag?.moved ? anDrag.id : undefined);
  const textRowOf = packRows(anims.filter(isTextLayer).map(animSpan), anDrag?.moved ? anDrag.id : undefined);
  const rowsIn = (m: Map<string, number>) => (m.size ? Math.max(...[...m.values()].map((r) => r + 1)) : 0);
  const hasCaptions = (capKeep.clips && ((project.words?.length ?? 0) > 0 || paragraphs.some((g) => (g.extra?.length ?? 0) > 0)))
    || (project.extraWords ?? []).some((w) => w.from.startsWith('o') && capKeep.layer(w.from));
  const LANES = lanesFor(Math.max(1, ...[...rowOf.values()].map((r) => r + 1)), rowsIn(winRowOf), rowsIn(animRowOf), rowsIn(textRowOf), hasCaptions);
  const contentH = (LANES[3].h ? LANES[3].top + LANES[3].h : LANES[1].top + LANES[1].h) + 16;
  // The clips, or in Final view each kept piece of them end to end: drawn on the Video lane, and on the Voice lane as the
  // video's own voice.
  const blocks = fin
    ? project.segments.map((g, k) => ({ key: 's' + k, left: (g.outStart / sp) * zoom, w: ((g.outEnd - g.outStart) / sp) * zoom, clip: g.clip, first: k === 0 || project.segments[k - 1].clip !== g.clip, from: g.in, to: g.out }))
    : project.clips.map((c) => ({ key: c.id, left: c.editStart * zoom, w: (c.editEnd - c.editStart) * zoom, clip: c.id, first: true, from: c.in, to: c.out }));
  // a clip that slips by a drag (see slip above): not while edits wait, and only when its video is longer than it
  const slips = (id?: string) => {
    const c = id && !busy && !lock ? project.clips.find((x) => x.id === id) : undefined;
    const dur = c ? project.sources.find((x) => x.id === c.source)?.duration ?? 0 : 0;
    return c && !c.file.includes('/_stills/') && dur - (c.out - c.in) > 0.05 ? c : undefined;
  };
  const underTake = (s: number, e: number) => takes.some((o) => s >= o.start - 0.05 && e <= o.start + overlayLength(o) + 0.05);
  const hasSel = selected.length > 0 || range !== null;
  const cutSel = async () => {
    if (selected.length) await cutWords(run, project, paragraphs, selected); // the other videos' words by their times
    else if (range) await run('cut_range', { start: range[0], end: range[1], approved: true });
    set({ selected: [], range: null });
  };
  const restoreSel = async () => {
    if (selected.length) await restoreWords(run, project, paragraphs, selected);
    else if (range) await run('restore_range', { start: range[0], end: range[1] });
    else if (picked) { await run('restore_range', { start: picked.s, end: picked.e }); setPicked(null); }
    set({ selected: [], range: null });
  };
  const clipAt = project.clips.find((c) => edit >= c.editStart && edit < c.editEnd);
  const speed = project.speed || 1;
  const setSpeed = (v: number) => run('set_speed', { speed: Math.round(Math.min(2, Math.max(0.5, v)) * 10) / 10 });
  // The clip edge nearest an edit time: before the clip there when in its first half, after it in its second.
  const dropEdge = (t: number): { x: number; before?: string; after?: string } => {
    const c = project.clips.find((x) => t >= x.editStart && t < x.editEnd);
    if (!c) return { x: project.editDuration };
    return t < (c.editStart + c.editEnd) / 2 ? { x: c.editStart, before: c.id } : { x: c.editEnd, after: c.id };
  };
  const dropFiles = async (files: File[], t: number) => {
    const st = useStore.getState();
    if (busy) { set({ error: st.claudeWorking ? 'Claude is editing this reel: drop the files once it is done.' : 'The edits wait just now: drop the files again in a moment.' }); return; }
    if (!files.some((f) => kindOf(f.name) && kindOf(f.name) !== 'project')) { set({ error: 'Drop videos (mp4, mov, m4v), images (png, jpg, heic) or audio (mp3, wav, m4a).' }); return; }
    const { x: _x, ...where } = dropEdge(t);
    set({ busy: true });
    try {
      const paths = await pathsOf(files.filter((f) => kindOf(f.name) !== 'project'), project.project, setAdding2);
      const made = await addFiles(project.project, paths, { ...where, at: t }, setAdding2);
      set({ notice: made.length === 1 ? `Added ${made[0]}` : `Added ${made.length} files` });
      setTimeout(() => { if (useStore.getState().notice?.startsWith('Added')) set({ notice: null }); }, 4000);
    } catch (err) {
      set({ error: (err as Error).message });
    } finally {
      setAdding2(null); set({ busy: false });
      await useStore.getState().refresh();
      useStore.getState().watchJob(3000); // an added video's words come in the background
    }
  };

  return (
    <div className="zone" style={{ height, flexShrink: 0 }}>
      <div className="tl-bar">
        <button className="btn ghost icon" disabled={!hasSel || busy} onClick={cutSel} title={lock ?? 'Cut the selected range or words (Delete)'}><Scissors size={16} weight="bold" /></button>
        <button className="btn ghost icon" disabled={(!hasSel && !picked) || busy} onClick={restoreSel} title={lock ?? 'Bring the selection back (Shift Delete)'}><ArrowUUpLeft size={16} weight="bold" /></button>
        <button className="btn ghost icon" disabled={busy} onClick={() => run('split_clip', { at: edit })} title={lock ?? 'Split the clip at the playhead (S)'}><ArrowsSplit size={16} weight="bold" /></button>
        <button className="btn ghost icon" disabled={project.clips.length < 2 || !clipAt || busy} onClick={() => clipAt && run('delete_clip', { clip: clipAt.id })} title={lock ?? 'Take out the clip under the playhead'}><Trash size={16} weight="bold" /></button>
        <button className="btn ghost icon" onClick={toggle} title="Play or pause (Space)">{playing ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}</button>
        {/* the edits wait while a new take's words are transcribed; Stop lets them go, the take kept */}
        {/* Claude edits this reel: the edits wait, and Stop ends its turn (or the simulation, when one runs) */}
        {claudeWorking && (
          <span className="tl-pill lock" title="While Claude edits this reel your own edits are held, so neither undoes the other. Play, read, select and comment as you like.">
            <LockSimple size={12} weight="bold" /><span>{job?.state === 'auditing' || job?.state === 'transcribing' ? 'Claude is editing' : 'Claude is editing, your edits wait'}</span>
            <button onClick={() => { if (turnRunning()) void stopTurn(); else stopSimulation(); }} title="Stop Claude">Stop</button>
          </span>
        )}
        {takeWaiting && (
          <span className="tl-pill lock" title="Your edits wait while the new take's words are transcribed, so nothing moves under it. Play and read as you like.">
            <LockSimple size={12} weight="bold" /><span>Transcribing the new take, your edits wait</span>
            <button onClick={() => set({ takeWaiting: null })} title="Let your edits go now. The take stays.">Stop</button>
          </span>
        )}
        {/* what runs on the reel: a transcription says which file and how far it is, an export too */}
        {job && (job.state === 'transcribing' || job.state === 'exporting' || job.state === 'auditing') && job.message && (
          <span className="tl-pill job" title={job.message}><CircleNotch size={12} weight="bold" className="spin" /><span>{job.message}</span></span>
        )}
        {adding2 && <span className="tl-pill job" title={adding2}><CircleNotch size={12} weight="bold" className="spin" /><span>{adding2}</span></span>}
        {/* a job just ended: the Mac app sends a notification, here it shows a few seconds in the bar */}
        {notice && !(job && (job.state === 'transcribing' || job.state === 'auditing')) && (
          <span className="tl-pill done" title={notice}><CheckCircle size={12} weight="bold" /><span>{notice}</span></span>
        )}
        <span className="grow" />
        <span className="meta meta-time"><PlayCircle size={12} weight="bold" />Current: {timecode(playhead / speed)}</span>
        <span className="meta" style={{ color: 'var(--ghost)' }}>/</span>
        <span className="meta"><Scissors size={12} weight="bold" />Trimmed: {timecode(project.duration / speed)}</span>
        <span className="meta" style={{ color: 'var(--ghost)' }}>/</span>
        <span className="meta" style={{ marginRight: 8 }}><FilmStrip size={12} weight="bold" />Original {timecode(project.editDuration)}</span>
        {/* the speed is an edit of the reel: off while editing goes on, so nothing changes it during a turn */}
        <span className={'stepper' + (lock ? ' locked' : '')} title={lock ?? 'Playback and export speed'}>
          <button disabled={!!lock || busy} onClick={() => setSpeed(speed - 0.1)}><Minus size={14} weight="bold" /></button>
          <span className="val"><Gauge size={14} weight="bold" />{speed.toFixed(1)}x</span>
          <button disabled={!!lock || busy} onClick={() => setSpeed(speed + 0.1)}><Plus size={14} weight="bold" /></button>
        </span>
        <span className="stepper" title="Zoom the timeline">
          <button onClick={() => setSetting({ zoom: Math.max(4, zoom / 1.25) })}><Minus size={14} weight="bold" /></button>
          <span className="val"><MagnifyingGlass size={14} weight="bold" />{Math.round((zoom / 80) * 100)}%</span>
          <button onClick={() => setSetting({ zoom: Math.min(800, zoom * 1.25) })}><Plus size={14} weight="bold" /></button>
        </span>
        {/* Follow is one button of its own, not a button inside the grey stepper box */}
        <button className={'toggle solo' + (follow ? ' on' : '')} onClick={() => setSetting({ follow: !follow })} title="Follow: while playing, the timeline keeps the playhead in view">
          <NavigationArrow size={14} weight={follow ? 'fill' : 'bold'} />Follow
        </button>
      </div>
      <div className="tl-body">
        <div className="lane-names" style={{ position: 'relative', minHeight: contentH }}>
          <div className="add-layer" ref={addBox} style={{ height: RULER }}>
            <button className={'add-layer-button' + (adding ? ' open' : '')} disabled={busy} onClick={() => setAdding(!adding)} title={lock ?? 'Add a layer to the reel'}>
              <Plus size={14} weight="bold" />Add layer
            </button>
            {adding && (
              <div className="dd-menu add-layer-menu" role="menu">
                <button role="menuitem" className="dd-item" onClick={async (e) => {
                  // a text layer at the playhead for three seconds, its card open to write its words (Sankalp, 9 Dec 2026)
                  setAdding(false); pause();
                  const y = e.currentTarget.getBoundingClientRect().top;
                  const at = Math.max(0, Math.min(edit, project.editDuration - 0.5));
                  // its start rounded down, so it starts at or before the playhead and shows there
                  const r = await run('add_text_layer', { text: 'Your text here', start: Math.floor(at * 100) / 100, end: Math.round(Math.min(project.editDuration, at + 3) * 100) / 100 });
                  if (r?.created) setCard({ kind: 'text', id: r.created, x: e.clientX + 200, y });
                }}>
                  <TextT size={14} weight="bold" /><span className="dd-item-text"><span>Text layer</span><span className="dd-note">Words over the picture at the playhead, in their own font and place</span></span>
                </button>
                <button role="menuitem" className="dd-item" onClick={() => { setAdding(false); pause(); setVoice(true); }}>
                  <Microphone size={14} weight="bold" /><span className="dd-item-text"><span>Voice layer</span><span className="dd-note">Record a voice at the playhead</span></span>
                </button>
              </div>
            )}
          </div>
          {LANES.filter((l) => l.h > 0).map((l) => {
            // the Audio name opens the Voice card (all the voices' volume and tone), the Captions name the Captions card
            // and the Voice name the card of the voice layers, every piece of them selected (Sankalp, 7 Dec 2026)
            const opens = l.key === 'audio' ? 'voice' : l.key === 'words' ? 'captions' : l.key === 'voice' ? 'voices' : null;
            const style = { position: 'absolute' as const, top: l.top, height: l.key === 'voice' ? ROW : l.h };
            return opens ? (
              <button key={l.key} data-layer={opens} className={'lane-name opens' + (card?.kind === opens ? ' selected' : '')} style={style}
                title={opens === 'voice' ? 'Voice volume, up to 1000%, and its bass and treble' : opens === 'voices' ? "Select every piece of the voice layers and set each whole layer's volume, up to 1000%" : 'Caption style, and where the captions are hidden'}
                onClick={(e) => setCard(card?.kind === opens ? null : { kind: opens, x: e.clientX, y: e.currentTarget.getBoundingClientRect().top })}>{l.icon}{l.label}
                {opens === 'captions' && project && <span className="lane-src" title="Where the captions' words come from: change it on the Captions card">{captionSourceLabel(project)}</span>}</button>
            ) : <div key={l.key} className="lane-name" style={style}>{l.icon}{l.label}</div>;
          })}
        </div>
        <div className="tl-scroll" ref={scroller} style={{ minHeight: contentH }}
          // A click on the ruler or the lanes moves the playhead there: playing, it plays on from the new place, paused,
          // it stays paused (Sankalp, 5 Dec 2026). A drag that becomes a range pauses, so the playhead holds still while
          // the range is chosen.
          onPointerDown={(e) => {
            pressAt.current = { x: e.clientX, y: e.clientY }; const s = shownAt(e.clientX); drag.current = s; set({ range: null, selected: [] }); const o = toOutput(s); if (o !== null) seek(o); (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            // a press on a clip that can slip: its video longer than the clip, not a still picture
            const c = slips((e.target as HTMLElement).closest<HTMLElement>('.clip-block')?.dataset.id);
            const dur = c ? project.sources.find((x) => x.id === c.source)?.duration ?? 0 : 0;
            slip.current = c && !e.altKey ? { clip: c.id, x: e.clientX, in0: c.in, len: c.out - c.in, dur, to: c.in, base: project, moved: false } : null;
          }}
          onPointerMove={(e) => {
            const sl = slip.current;
            if (sl && e.buttons === 1) {
              if (!sl.moved && Math.abs(e.clientX - pressAt.current!.x) <= 4) return;
              if (!sl.moved) { sl.moved = true; sl.x = e.clientX; if (useStore.getState().playing) pause(); document.body.classList.add('slipping'); }
              const per = e.shiftKey ? 1 / zoom : Math.max(1 / zoom, (sl.dur - sl.len) / 600);
              const to = Math.min(Math.max(0, sl.to - (e.clientX - sl.x) * per), sl.dur - sl.len);
              sl.x = e.clientX;
              if (to !== sl.to) slipTo(to);
              return;
            }
            if (drag.current === null || e.buttons !== 1) return;
            const s = shownAt(e.clientX);
            if (Math.abs(s - drag.current) * zoom > 4) {
              if (useStore.getState().playing) pause();
              set({ range: [toEdit(Math.min(s, drag.current)), toEdit(Math.max(s, drag.current))] });
            }
          }}
          onPointerUp={(e) => {
            drag.current = null;
            if (slip.current) void endSlip(true);
            // a click that did not move, on a clip or the captions, opens its card above where it was clicked
            const p = pressAt.current; pressAt.current = null;
            const el = (e.target as HTMLElement).closest<HTMLElement>('[data-layer]');
            if (!p || !el || Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 4) return;
            const kind = el.dataset.layer as LayerCardAt['kind'];
            setCard({ kind, id: el.dataset.id, x: e.clientX, y: el.getBoundingClientRect().top });
          }}
          onDragOver={(e) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDropAt(dropEdge(toEdit(shownAt(e.clientX))).x); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt(null); }}
          onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setDropAt(null); void dropFiles(Array.from(e.dataTransfer.files), toEdit(shownAt(e.clientX))); }}
          onWheel={(e) => { if (e.metaKey || e.ctrlKey) { e.preventDefault(); setSetting({ zoom: Math.max(4, Math.min(800, zoom * (e.deltaY < 0 ? 1.1 : 0.9))) }); } }}
        >
          <div className="tl-canvas" style={{ width, marginLeft: LEAD }}>
            <div className="ruler">
              {ticks.map((t) => (<span key={t} style={{ left: t * zoom }}>{timecode(t).replace(/\.\d\d$/, '')}</span>))}
              {ticks.map((t) => (<i key={'i' + t} style={{ left: t * zoom }} />))}
            </div>
            {/* the clips, or in Final view each kept piece of them end to end, each piece named with its clip (Sankalp, 7 Dec 2026: a piece after a cut had no name) */}
            {blocks.map((b) => {
              const c = project.clips.find((x) => x.id === b.clip);
              return (
                <div key={b.key}>
                  <div data-layer="clip" data-id={b.clip} className={'clip-block' + (slips(c?.id) ? ' slips' : '') + (c && colourCode ? ' coded' : '') + (c && c.source !== 'main' ? ' other' : '') + (card?.kind === 'clip' && card.id === b.clip ? ' selected' : '')}
                    title={c ? `Clip ${c.id.replace(/^c/, '')}: ${clipName(c)}. Click for its settings` + (slips(c.id) ? '; drag to choose which part of its video plays here (slip), hold Shift to move it slowly, Escape puts it back, hold Option to select a stretch instead' : '') : ''}
                    style={{ left: b.left, width: Math.max(1, b.w - 2), top: mainTop(LANES), height: MAIN_H, ...(c && colourCode ? { borderColor: clipColour(project.clips.indexOf(c)) } : {}) }}>
                    {/* its frames, then its name over them on a tag, as in the Mac app */}
                    {c && <Filmstrip project={project.project} file={c.file} from={b.from} to={b.to} left={b.left} w={Math.max(1, b.w - 2)} h={MAIN_H}
                      aspect={(() => { const s = project.sources.find((x) => x.id === c.source); return s && s.height ? s.width / s.height : 16 / 9; })()} />}
                    {c && b.w > 24 ? <span className="clip-tag"><FilmStrip size={12} weight="bold" /><span>{`Clip ${c.id.replace(/^c/, '')}, ${clipName(c)}`}</span></span> : null}
                    {/* while it slips: where in its video the clip now plays, as a bar of the whole video and in time */}
                    {c && slipView?.clip === c.id && (
                      <span className="slip-info">
                        <span className="slip-map"><i style={{ left: `${(slipView.from / slipView.dur) * 100}%`, width: `${((c.out - c.in) / slipView.dur) * 100}%` }} /></span>
                        <span className="slip-time">{`${timecode(slipView.from)} to ${timecode(slipView.from + c.out - c.in)} of ${timecode(slipView.dur).replace(/\.\d\d$/, '')}`}</span>
                      </span>
                    )}
                  </div>
                  {(() => {
                    // drawn like a voice layer (Sankalp, 7 Dec 2026): a solid block in the clip's colour, its real sound as
                    // light bars, the clip's name at the start
                    const c = project.clips.find((x) => x.id === b.clip), w = Math.max(1, b.w - 2), ci = project.clips.findIndex((x) => x.id === b.clip);
                    return (
                      // its sound off (mute_clip_audio, or every voice at 0 with set_voice_gain): grey with the mute icon (Sankalp, 8 Dec 2026)
                      <div data-layer="clip" data-id={b.clip} className={'wave clip-audio' + (clipSilent(c) ? ' muted' : '') + (card?.kind === 'clip' && card.id === b.clip ? ' selected' : '')}
                        style={{ left: b.left, width: w, top: LANES[1].top + (LANES[1].h - ROW) / 2, height: ROW, ...(w < 24 ? { padding: 0 } : {}), ...(colourCode && ci >= 0 ? { ['--wave-c' as string]: clipColour(ci) } : {}) }}
                        title={c ? `${c.label}'s own sound` + (clipSilent(c) ? ', muted' : '') : undefined}>
                        {c ? <ClipWave project={project.project} file={c.file} from={b.from} to={b.to} w={w} h={ROW} /> : <VoiceWave w={w} h={ROW} />}
                        {c && w > 60 ? <span className="clip-audio-name">{clipSilent(c) ? <SpeakerSlash size={11} weight="fill" /> : <SpeakerHigh size={11} weight="fill" />}{c.label}</span>
                          : c && clipSilent(c) && w > 16 ? <span className="clip-audio-name"><SpeakerSlash size={11} weight="fill" /></span> : null}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
            {/* the muted stretches (mute_range): the clips' own sound greyed and flat there, the picture above untouched */}
            {(project.mutes ?? []).map((m) => {
              const l = X(m.s), w = X(m.e) - l;
              return w < 1 ? null : (
                <div key={`m${m.s}`} className="mute-span" title={`Muted ${timecode(m.s).split('.')[0]} to ${timecode(m.e).split('.')[0]}: the clip's sound is silent, the picture plays`}
                  style={{ left: l, width: w, top: LANES[1].top + (LANES[1].h - ROW) / 2, height: ROW }}>{w > 24 && <SpeakerSlash size={11} weight="fill" />}</div>
              );
            })}
            {/* only the caption source's words (lib/captions.ts): with the voice over as the source, the clips' own speech
                under it is not on the lane; a muted word shows as a cut one, as it leaves the captions */}
            {(capKeep.clips ? project.words ?? [] : []).filter((w) => !fin || (!w.cut && !underTake(w.s, w.e) && !isMuted(project, w.s, w.e))).map((w) => (
              <div key={w.i} data-layer="captions" className={'word-block' + (w.cut || isMuted(project, w.s, w.e) ? ' cut' : '') + (card?.kind === 'captions' ? ' selected' : '')} style={{ left: X(w.s), width: Math.max(2, X(w.e) - X(w.s) - 1), top: LANES[3].top }}>{w.w}</div>
            ))}
            {/* the cuts over the clip, sound, voice and caption lanes; Final view closes them up, so there are none */}
            {/* the other videos' words on the Captions lane too */}
            {(capKeep.clips ? paragraphs.flatMap((g) => g.extra ?? []) : []).filter((w) => !fin || editToOutput(project, (w.s + w.e) / 2) !== null).map((w, k) => (
              <div key={'x' + k} data-layer="captions" className={'word-block' + (card?.kind === 'captions' ? ' selected' : '')} style={{ left: X(w.s), width: Math.max(2, X(w.e) - X(w.s) - 1), top: LANES[3].top }}>{w.w}</div>
            ))}
            {/* and the words of the voice layers and new takes, once they are transcribed */}
            {(project.extraWords ?? []).filter((w) => w.from.startsWith('o') && capKeep.layer(w.from) && (!fin || editToOutput(project, (w.s + w.e) / 2) !== null)).map((w, k) => (
              <div key={'o' + k} data-layer="captions" className={'word-block voice' + (card?.kind === 'captions' ? ' selected' : '')} style={{ left: X(w.s), width: Math.max(2, X(w.e) - X(w.s) - 1), top: LANES[3].top }}>{w.w}</div>
            ))}
            {!fin && project.cuts.map((c, i) => {
              const w = Math.max(6, (c.e - c.s) * zoom);
              return (
                <div key={i} className="cut-block" title={`A cut, ${timecode(c.s)} to ${timecode(c.e)}. Click it for handles that make it longer or shorter`}
                  style={{ left: c.s * zoom - (w - (c.e - c.s) * zoom) / 2, width: w, top: LANES[0].top, height: LANES[3].top + LANES[3].h - LANES[0].top }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => { set({ selected: [], range: null }); setPicked(picked && picked.s === c.s && picked.e === c.e ? null : { s: c.s, e: c.e }); }}>
                  <span className="cut-chip"><Scissors size={10} weight="bold" />{(c.e - c.s).toFixed(1)}s</span>
                </div>
              );
            })}
            {!fin && picked && (() => {
              const s = cutDrag?.edge === 0 ? cutDrag.to : picked.s, e = cutDrag?.edge === 1 ? cutDrag.to : picked.e;
              const top = LANES[0].top, h = LANES[3].top + LANES[3].h - LANES[0].top;
              // Where a handle is dragged to: inside the reel, and a cut stays at least 0.05 s long.
              const to = (clientX: number, other: number) => { const x = shownAt(clientX); return x < other ? Math.min(x, other - 0.05) : Math.max(x, other + 0.05); };
              const handle = (edge: 0 | 1, at: number, other: number) => (
                <div className={'cut-handle'} title={edge === 0 ? 'Drag to move where the cut starts' : 'Drag to move where the cut ends'}
                  style={{ left: at * zoom - 6, top: top + (h - 40) / 2 }}
                  onPointerDown={(ev) => { ev.stopPropagation(); if (busy) return; (ev.target as HTMLElement).setPointerCapture(ev.pointerId); setCutDrag({ edge, to: at }); }}
                  onPointerMove={(ev) => { if (cutDrag?.edge === edge) setCutDrag({ edge, to: to(ev.clientX, other) }); }}
                  onPointerUp={async (ev) => {
                    if (cutDrag?.edge !== edge) return;
                    const x = to(ev.clientX, other);
                    const ns = edge === 0 ? x : picked.s, ne = edge === 1 ? x : picked.e;
                    setCutDrag(null);
                    setPicked({ s: Math.round(ns * 1000) / 1000, e: Math.round(ne * 1000) / 1000 });
                    await run('resize_cut', { at: (picked.s + picked.e) / 2, start: ns, end: ne });
                  }}><i /><i /><i /></div>
              );
              return (
                <>
                  <div className="cut-sel" style={{ left: s * zoom, width: Math.max(2, (e - s) * zoom), top, height: h }} />
                  {handle(0, s, e)}
                  {handle(1, e, s)}
                  {!cutDrag && (
                    <div className="cut-menu" style={{ left: Math.max(0, s * zoom), top: top - 40 }} onPointerDown={(ev) => ev.stopPropagation()}>
                      <button className="btn" disabled={busy} onClick={async () => { await run('restore_range', { start: picked.s, end: picked.e }); setPicked(null); }}>
                        <ArrowCounterClockwise size={14} weight="bold" />Uncut
                      </button>
                    </div>
                  )}
                </>
              );
            })()}
            {/* the Voice lane, above Audio: each part recorded and laid over the video's sound, a new take or a voice over, in green */}
            {/* the Text lane, each text layer as a bar, and the Animation lane, each of the Mac app's other animations; drag
                to move, the ends to trim */}
            {anims.map((a) => {
              const sp2 = animSpan(a), l = X(sp2.s), w = Math.max(6, X(sp2.e) - l - 1);
              const text = isTextLayer(a);
              const top = text ? LANES[5].top + (textRowOf.get(a.id) ?? 0) * (ROW + ROW_GAP) : LANES[4].top + (animRowOf.get(a.id) ?? 0) * (ROW + ROW_GAP);
              const sec = (clientX: number) => (clientX - (anDrag?.x0 ?? clientX)) / zoom;
              const press = (mode: 'move' | 'start' | 'end') => (e: React.PointerEvent<HTMLElement>) => {
                if (e.button !== 0 || anDrag) return;
                e.stopPropagation();
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                setAnDrag({ id: a.id, mode, x0: e.clientX, s: a.start, e: a.end, snap: null, moved: false });
              };
              const moveTo = (e: React.PointerEvent<HTMLElement>) => {
                const d = anDrag;
                if (!d || d.id !== a.id || d.saving) return;
                if (!d.moved && Math.abs(e.clientX - d.x0) < 3) return;
                if (busy) return;
                if (useStore.getState().playing) pause();
                // in the timeline's own seconds, snapped to the playhead, the clips' edges and the other bars' ends
                const s0 = X(a.start) / zoom, e0 = X(a.end) / zoom, dx = sec(e.clientX);
                let ns = d.mode === 'end' ? s0 : Math.max(0, s0 + dx), ne = d.mode === 'start' ? e0 : Math.min(total, e0 + dx);
                if (d.mode === 'move') { const len = e0 - s0; if (ns + len > total) ns = total - len; ne = ns + len; }
                let snap: number | null = null;
                if (!e.altKey) {
                  const edges = [0, now, total, ...blocks.flatMap((b) => [b.left / zoom, (b.left + b.w) / zoom]), ...anims.filter((x) => x.id !== a.id).flatMap((x) => [X(x.start) / zoom, X(x.end) / zoom])];
                  let best = 8 / zoom, shift = 0;
                  const ends = d.mode === 'move' ? [ns, ne] : d.mode === 'start' ? [ns] : [ne];
                  for (const t of edges) for (const v of ends) if (Math.abs(t - v) < best) { best = Math.abs(t - v); shift = t - v; snap = t; }
                  if (d.mode !== 'end') ns += shift; if (d.mode !== 'start') ne += shift;
                }
                if (d.mode === 'start') ns = Math.min(ns, ne - 0.5);
                if (d.mode === 'end') ne = Math.max(ne, ns + 0.5);
                setAnDrag({ ...d, s: Math.max(0, toEdit(Math.max(0, ns))), e: toEdit(Math.max(0, ne)), snap, moved: true });
              };
              const letGo = async (e: React.PointerEvent<HTMLElement>) => {
                const d = anDrag;
                if (!d || d.id !== a.id || d.saving) return;
                if (!d.moved) {
                  setAnDrag(null);
                  const out = toOutput(shownAt(e.clientX)); if (out !== null) seek(out);
                  setCard({ kind: 'text', id: a.id, x: e.clientX, y: (e.currentTarget as HTMLElement).closest('.anim-block')!.getBoundingClientRect().top });
                  return;
                }
                if (Math.abs(d.s - a.start) < 0.0005 && Math.abs(d.e - a.end) < 0.0005) { setAnDrag(null); return; }
                setAnDrag({ ...d, snap: null, saving: true });
                await run(text ? 'update_text_layer' : 'update_animation', { id: a.id, start: Math.round(d.s * 1000) / 1000, end: Math.round(Math.max(d.e, d.s + 0.5) * 1000) / 1000 });
                setAnDrag(null);
              };
              const handlers = { onPointerMove: moveTo, onPointerUp: letGo, onPointerCancel: () => setAnDrag(null) };
              return (
                <div key={a.id} data-layer="text" data-id={a.id}
                  className={'anim-block' + (text ? ' text' : '') + (anDrag?.id === a.id && anDrag.moved ? ' dragging' : '') + (busy ? '' : ' movable') + (card?.kind === 'text' && card.id === a.id ? ' selected' : '')}
                  title={`${text ? 'Text layer' : 'Animation'}: ${animName(a)}, ${timecode(a.start).split('.')[0]} to ${timecode(a.end).split('.')[0]}. Click for its settings` + (busy ? (lock ? `. ${lock}` : '') : '; drag to move it, drag an end to make it longer or shorter, hold Option to move it freely')}
                  style={{ left: l, width: w, top, height: ROW }} onPointerDown={press('move')} {...handlers}>
                  {w > 24 && <span className="anim-name">{text ? <TextT size={12} weight="bold" /> : <MagicWand size={12} weight="bold" />}<span>{animName(a)}</span></span>}
                  {!busy && w > 16 && <>
                    <span className="anim-edge start" onPointerDown={press('start')} />
                    <span className="anim-edge end" onPointerDown={press('end')} />
                  </>}
                </div>
              );
            })}
            {anDrag?.snap != null && <div className="snap-guide" style={{ left: anDrag.snap * zoom }} />}
            {overlays.map((o) => {
              const at = startOf(o);
              const w = Math.max(1, X(at + overlayLength(o)) - X(at) - 1); // never wider than its time, so short pieces never overlap (7 Dec 2026)
              // still being transcribed: its words are not in yet and a transcription runs (music and effects never are)
              const listening = transcribingOverlay(project, job, o);
              const dragging = ovDrag?.id === o.id && ovDrag.moved;
              // a split screen, corner or floating window: on the Windows lane, its keyframes as dots (lib/frames.ts)
              const kind = windowKind(o);
              // a window's row is counted up from the reel's own, so the first sits just above it
              const winRows = winRowOf.size ? Math.max(...[...winRowOf.values()]) + 1 : 0;
              const top = kind ? LANES[0].top + (winRows - 1 - (winRowOf.get(o.id) ?? 0)) * (WROW + ROW_GAP) : LANES[2].top + (rowOf.get(o.id) ?? 0) * (ROW + ROW_GAP);
              const winClip = kind ? project.clips.find((c) => c.file === o.file) : undefined;
              const winCi = winClip ? project.clips.indexOf(winClip) : -1;
              return (
                <Fragment key={o.id}>
                {kind && <div className="win-over" aria-hidden style={{ left: X(at), width: w, top: mainTop(LANES), height: MAIN_H }} />}
                <div data-layer="overlay" data-id={o.id}
                  className={'overlay-block ' + (kind ? 'window-block' : 'take') + (!kind && o.gain <= 0 ? ' muted' : '') + (listening && !kind ? ' transcribing' : '') + (dragging ? ' dragging' : '') + (busy ? '' : ' movable') + ((card?.kind === 'overlay' && card.id === o.id) || (card?.kind === 'voices' && isVoicePiece(o)) || (card?.kind === 'pieces' && card.ids?.includes(o.id)) ? ' selected' : '')}
                  title={(kind ? `${KIND_NAME[kind]}, ${o.label}` : o.replaces ? 'New audio recorded over the video' : o.label) + (!kind && o.gain <= 0 ? ', muted' : '') + (listening && !kind ? '. Transcribing its words' : '') + '. Click for its settings' + (busy ? (lock ? `. ${lock}` : '') : '; drag to move it, it snaps to the edges near it, hold Option to move it freely')}
                  style={{ left: X(at), width: w, top, height: kind ? WROW : ROW, ...(w < 24 ? { padding: 0 } : {}), ...(kind && winCi >= 0 && colourCode ? { borderColor: clipColour(winCi) } : {}) }}
                  onPointerDown={(e) => {
                    // while the edits wait, a press only moves the playhead, and a click that does not move opens its card
                    if (e.button !== 0 || busy || ovDrag) return;
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setOvDrag({ id: o.id, x0: e.clientX, from: o.start, start: o.start, snap: null, moved: false });
                  }}
                  onPointerMove={(e) => {
                    const d = ovDrag;
                    if (!d || d.id !== o.id || d.saving) return;
                    const dx = e.clientX - d.x0;
                    if (!d.moved && Math.abs(dx) < 3) return;
                    if (useStore.getState().playing) pause();
                    // in the timeline's own seconds: where its start would be, and how wide it is
                    let s = Math.max(0, X(d.from) / zoom + dx / zoom);
                    const len = (X(o.start + overlayLength(o)) - X(o.start)) / zoom;
                    let snap: number | null = null;
                    if (!e.altKey) {
                      // the edges near it: the other layers', the clips', the cuts', the playhead and the start
                      const edges = [0, now, ...blocks.flatMap((b) => [b.left / zoom, (b.left + b.w) / zoom]),
                        ...(fin ? [] : project.cuts.flatMap((c) => [c.s, c.e])),
                        ...overlays.filter((x) => x.id !== o.id).flatMap((x) => [X(x.start) / zoom, X(x.start + overlayLength(x)) / zoom])];
                      let best = 8 / zoom, shift = 0;
                      for (const t of edges) for (const gap of [t - s, t - (s + len)]) if (Math.abs(gap) < best) { best = Math.abs(gap); shift = gap; snap = t; }
                      s = Math.max(0, s + shift);
                    }
                    setOvDrag({ ...d, start: Math.max(0, toEdit(s)), snap, moved: true });
                  }}
                  onPointerUp={async (e) => {
                    const d = ovDrag;
                    if (!d || d.id !== o.id || d.saving) return;
                    if (!d.moved) {
                      setOvDrag(null);
                      // Cmd or Shift click adds the piece to the ones picked, or takes it out, for their volume together
                      if (e.metaKey || e.shiftKey) {
                        const had = card?.kind === 'pieces' ? card.ids ?? [] : card?.kind === 'overlay' && card.id ? [card.id] : card?.kind === 'voices' ? overlays.filter(isVoicePiece).map((x) => x.id) : [];
                        const next = had.includes(o.id) ? had.filter((x) => x !== o.id) : [...had, o.id];
                        // the card stays where it is while pieces are added or taken out, so it does not jump over them
                        const x = card ? card.x : e.clientX, y = card ? card.y : e.currentTarget.getBoundingClientRect().top;
                        setCard(!next.length ? null : next.length === 1 ? { kind: 'overlay', id: next[0], x, y } : { kind: 'pieces', ids: next, x, y });
                        return;
                      }
                      const out = toOutput(shownAt(e.clientX)); if (out !== null) seek(out);
                      setCard({ kind: 'overlay', id: o.id, x: e.clientX, y: e.currentTarget.getBoundingClientRect().top });
                      return;
                    }
                    if (Math.abs(d.start - d.from) < 0.0005) { setOvDrag(null); return; }
                    setOvDrag({ ...d, snap: null, saving: true }); // held where it was let go until the reel is read again
                    await run('update_audio_overlay', { id: o.id, start: Math.round(d.start * 1000) / 1000 });
                    setOvDrag(null);
                  }}
                  onPointerCancel={() => setOvDrag(null)}>
                  {kind ? (
                    <>
                      <Filmstrip project={project.project} file={o.file} from={o.in ?? 0} to={(o.in ?? 0) + overlayLength(o)} left={X(at)} w={w} h={WROW}
                        aspect={(() => { const s = project.sources.find((x) => x.file === o.file); return s && s.height ? s.width / s.height : 9 / 16; })()} />
                      {w > 24 && <span className="clip-tag win-tag">{kind === 'split' ? <SquareSplitVertical size={12} weight="bold" /> : kind === 'pip' ? <PictureInPicture size={12} weight="bold" /> : <Square size={12} weight="bold" />}
                        <span>{winClip ? `Clip ${winClip.id.replace(/^c/, '')}, ${KIND_NAME[kind].toLowerCase()}` : o.label}</span></span>}
                      {(o.window?.moves ?? []).flatMap((m) => [m.at, m.at + m.dur]).filter((t, i, a) => a.indexOf(t) === i && t > 0.01 && t < overlayLength(o) - 0.01).map((t) => (
                        <i key={t} className="kf-dot" style={{ left: X(at + t) - X(at) - 3 }} title={`Keyframe at ${timecode(t).split('.')[0]} into it`} />
                      ))}
                    </>
                  ) : (
                    <>
                      <OverlayWave o={o} w={w} h={ROW} />
                      {o.gain <= 0 ? <SpeakerSlash size={12} weight="fill" /> : o.replaces ? <Waveform size={12} weight="bold" /> : <Microphone size={12} weight="bold" />}<span>{o.replaces ? 'New audio' : o.label}</span>
                      {/* played faster or slower than recorded: its speed on the block (Sankalp, 8 Dec 2026) */}
                      {(o.speed || 1) !== 1 && <span className="ov-speed">{Number((o.speed || 1).toFixed(2))}x</span>}
                      {listening && <span className="ov-note">Transcribing</span>}
                    </>
                  )}
                </div>
                </Fragment>
              );
            })}
            {/* what Claude works on, a band over the lanes in the transcript's look (Option B): it fills as Claude reads the
                paragraph, in the time the transcript's words take to light; ripples over the whole reel; carries the wave
                at a spot Claude listens to again; and flashes green over the reel when Claude is done */}
            {agentFocus && (() => {
              const ids = paragraphIds(paragraphs, agentFocus);
              const kind = isWide(ids, paragraphs.length, agentFocus, project.editDuration) ? 'wide' : agentFocus.action.startsWith('Listening') ? 'listen' : 'read';
              const sweep = Math.max(0, ...paragraphs.filter((g) => ids.includes(g.n)).map((g) => {
                const n = g.extra ? g.extra.length : g.lastWord - g.firstWord + 1;
                return readStep(n) * (n + 4); // the last word lights, then fades over four more steps
              }));
              return (
                <div key={agentFocus.action + agentFocus.start} className="focus-band" data-kind={kind} title={focusLabel(agentFocus, true).replace('Claude is ', 'Claude is editing this part: ')}
                  style={{ left: X(agentFocus.start) - BAND_PAD, width: Math.max(2, X(agentFocus.end) - X(agentFocus.start)) + BAND_PAD * 2, top: LANES[0].top - BAND_PAD, height: LANES[3].top + LANES[3].h - LANES[0].top + BAND_PAD * 2,
                    ['--sweep' as string]: `${sweep || 1800}ms` }}>
                  {kind === 'listen' && <ListenWave />}
                </div>
              );
            })()}
            {claudeDone && !agentFocus && (
              <div className="focus-band" data-kind="done" style={{ left: X(0), width: X(project.editDuration) - X(0), top: LANES[0].top - 4, height: LANES[3].top + LANES[3].h + 4 - (LANES[0].top - 4) }} />
            )}
            {ovDrag?.snap != null && <div className="snap-guide" style={{ left: ovDrag.snap * zoom }} />}
            {dropAt != null && <div className="snap-guide drop-guide" style={{ left: X(dropAt) }} />}
            {range && <div className="range-sel" style={{ left: X(range[0]), width: Math.max(1, X(range[1]) - X(range[0])) }} />}
            {/* Ask agent sits right above the selection, centred on it over the ruler, and moves with it (Sankalp, 9 Dec 2026) */}
            {range && <button className="btn ghost sm ask-btn range-ask" style={{ left: (X(range[0]) + X(range[1])) / 2 }}
              onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); askClaude(layerRef(project, 'range', undefined, range)); }}
              title="Put this range in the message box, for the agent to work on"><ChatCircleText size={12} weight="bold" />Ask agent</button>}
            <div className="playhead" style={{ left: now * zoom }} />
          </div>
        </div>
      </div>
      {voice && <VoiceCard onClose={() => setVoice(false)} />}
      {card && <LayerCard key={card.kind + (card.id ?? '')} at={card} onClose={() => setCard(null)} onRecord={() => setVoice(true)} />}
    </div>
  );
}
