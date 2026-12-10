// A layer's settings, opened by a click on it on the timeline (Phase 4, Sankalp, 6 Dec 2026), as the Mac app's floating
// cards (Floating.swift, CaptionsCard.swift): a card just above where it was clicked, its title and a close button, then
// its controls, each wired to the engine tool the Mac app uses, so every change is one undo step.
//   Clip (a clip on the Video or Audio lane): its name, its own sound, the title over it, its look and placement, a
//     voice over on it, split and delete; and the reel's filter and speed, which cover every clip.
//   Overlay (a block on the Voice lane, a voice over or a new take): its name, volume to 1000% with steps, matched to the
//     voice around it, voice or sound effect, its echo reduced (Off, Gentle, Strong), its bass and treble, its words,
//     split, remove and a comment for Claude.
//   Voice (the Audio lane's name): all the voices' volume to 1000% and their bass and treble.
//   Captions (the Captions lane's name or its words): burned in or not, where its words come from (Auto, Clips or Voice
//     over), where they are hidden, the style gallery and the style's controls.
// Escape, the close button, or a click anywhere but the card or another layer puts it away.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { X, FilmStrip, Waveform, Microphone, SpeakerHigh, ClosedCaptioning, ArrowsSplit, Trash, ChatText, ChatCircleDots, Crosshair,
  Eye, EyeSlash, ArrowCounterClockwise, BookmarkSimple, TextAa, Palette, Rectangle, ArrowsOutCardinal, SlidersHorizontal, Swatches,
  Sparkle, Aperture, Equalizer, TextT, CaretUp, CaretDown, UserFocus, SealCheck, Waves, CircleNotch, MagicWand, Clock, SignIn, SignOut, ChatCircleText,
  TextItalic, ArrowsHorizontal, ArrowsVertical, CornersOut, TextAlignLeft, TextAlignCenter, TextAlignRight, FileAudio } from '@phosphor-icons/react';
import { ENTERS, EXITS, MOTION_NAME, EXIT_NAME, animName, frameOf, isTextLayer, landscapeOf, textLook } from '../lib/textLayers';
import { isExporting, lockReason, useStore } from '../lib/store';
import { askClaude, layerRef } from '../lib/context';
import { pick, tool } from '../lib/api';
import { timecode, editToOutput, outputToEdit } from '../lib/time';
import { clipName } from '../lib/clipName';
import { seek, pause } from '../lib/player';
import { Switch } from '../ui/Switch';
import { Seg } from '../ui/Seg';
import { Inset } from '../ui/Inset';
import { Dropdown } from '../ui/Dropdown';
import { NumberField, Segmented, Select, Section, PropRow, ColorField } from '../ui/Controls';
import { overlayLength, type Clip, type AudioOverlay } from '../lib/types';
import { selectedWords } from '../lib/words';
import { voiceLayers, captionSourceLabel } from '../lib/captions';
import { CaptionTile } from '../ui/CaptionTile';
import { voiceLayerGroups, volumeOf } from '../lib/layers';
import { KIND_NAME, windowKind, type CropFocus, type WindowKind } from '../lib/frames';
import { SquareSplitVertical, PictureInPicture, Square } from '@phosphor-icons/react';

// voices: the Voice lane's name, every voice layer's volume at once; pieces: overlays picked with Cmd or Shift click (ids)
export type LayerCardAt = { kind: 'clip' | 'overlay' | 'voice' | 'captions' | 'voices' | 'pieces' | 'text'; id?: string; ids?: string[]; x: number; y: number };

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const short = (t: number) => timecode(t).split('.')[0];

export function LayerCard({ at, onClose, onRecord }: { at: LayerCardAt; onClose: () => void; onRecord: () => void }) {
  const { project, takeWaiting, claudeWorking, sim, job } = useStore();
  const box = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  // Escape puts it away, unless a menu inside it is open (Escape closes that first); so does a click anywhere but the
  // card or another layer (which opens its own card)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !box.current?.querySelector('.dd-menu')) onClose(); };
    const away = (e: PointerEvent) => { const t = e.target as HTMLElement; if (!box.current?.contains(t) && !t.closest('[data-layer], .pf-popover')) onClose(); };
    window.addEventListener('keydown', esc);
    document.addEventListener('pointerdown', away, true);
    return () => { window.removeEventListener('keydown', esc); document.removeEventListener('pointerdown', away, true); };
  }, [onClose]);
  // its height, measured again whenever its content grows or shrinks (the captions' style comes in after it opens), so it
  // always sits just above the click
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setH(el.offsetHeight);
    const ro = new ResizeObserver(() => setH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (!project) return null;

  const width = at.kind === 'captions' || at.kind === 'text' ? 420 : 380;
  const left = Math.min(Math.max(16, at.x - width / 2), window.innerWidth - width - 16);
  // Above the timeline, never over it (Sankalp, 10 Dec 2026: "the layer option modal should come above it and not cover
  // it"): its bottom 8px above the top of the timeline's panel, its toolbar row included, or of what was clicked when
  // that is higher (the caption on the video), so the block stays in sight to drag; as high as the room there, its
  // controls scrolling past that. With the timeline at the top of the window and little room above it, it goes above
  // what was clicked.
  const body = document.querySelector('.tl-body');
  const tl = (body?.closest('.zone') ?? body)?.getBoundingClientRect().top ?? at.y;
  const above = tl - 16 >= 240 ? Math.min(at.y, tl) : at.y;
  const bottom = Math.max(16 + 160, above - 8);
  const maxHeight = Math.min(bottom - 16, window.innerHeight * 0.8);
  const clip = at.kind === 'clip' ? project.clips.find((c) => c.id === at.id) : undefined;
  const ov = at.kind === 'overlay' ? project.audioOverlays?.find((o) => o.id === at.id) : undefined;
  const wk = ov ? windowKind(ov) : null;
  const anim = at.kind === 'text' ? project.animations?.find((a) => a.id === at.id) : undefined;
  const title: [string, ReactNode] =
    at.kind === 'text' ? [anim ? `${isTextLayer(anim) ? 'Text layer' : 'Animation'}, ${animName(anim)}` : 'Text layer', anim && !isTextLayer(anim) ? <MagicWand size={16} weight="bold" /> : <TextT size={16} weight="bold" />] :
    wk && ov ? [`${KIND_NAME[wk]}, ${ov.label}`, wk === 'split' ? <SquareSplitVertical size={16} weight="bold" /> : wk === 'pip' ? <PictureInPicture size={16} weight="bold" /> : <Square size={16} weight="bold" />]
    : at.kind === 'clip' ? [clip ? `Clip ${clip.id.replace(/^c/, '')}, ${clipName(clip)}` : 'Clip', <FilmStrip size={16} weight="bold" />]
    : at.kind === 'overlay' ? [ov ? `${ov.replaces ? 'New audio' : ov.sound ? 'Sound' : 'Voice over'}, ${ov.replaces ? 'over the video' : ov.label}` : 'Layer', ov?.replaces ? <Waveform size={16} weight="bold" /> : <Microphone size={16} weight="bold" />]
    : at.kind === 'voice' ? ['Voice', <SpeakerHigh size={16} weight="bold" />]
    : at.kind === 'voices' ? [voiceLayerGroups(project).length === 1 ? voiceLayerGroups(project)[0].label : 'Voice layers', <Microphone size={16} weight="bold" />]
    : at.kind === 'pieces' ? [`${at.ids?.length ?? 0} voice pieces`, <Microphone size={16} weight="bold" />]
    : ['Captions', <ClosedCaptioning size={16} weight="bold" />];
  // while Claude edits, a new take is transcribed or a simulation runs, the edits wait: the controls show, greyed
  const locked = !!takeWaiting || claudeWorking || !!sim || isExporting({ job });

  return (
    <div ref={box} className="card layer-card" role="dialog" aria-label={title[0]}
      style={{ left, width, top: Math.max(16, bottom - (h || 0)), maxHeight, visibility: h ? 'visible' : 'hidden' }}>
      <div className="lc-head">{title[1]}<span className="lc-title">{title[0]}</span>
        {/* this block in the message box, for Claude to work on (Sankalp, 6 Dec 2026) */}
        <button className="btn ghost sm ask-btn" onClick={() => { askClaude(layerRef(project, at.kind, at.id, undefined, at.ids)); onClose(); }} title="Put this in the message box, for the agent to work on"><ChatCircleText size={12} weight="bold" />Ask agent</button>
        <button className="btn ghost icon sm" onClick={onClose} title="Close (Escape)"><X size={14} weight="bold" /></button>
      </div>
      <fieldset className="lc-body" disabled={locked} title={locked ? lockReason({ claudeWorking, sim, takeWaiting, job }) ?? undefined : undefined} style={{ maxHeight: maxHeight - 49 }}>
        {locked && <p className="note lc-locked">{lockReason({ claudeWorking, sim, takeWaiting, job })}.</p>}
        {at.kind === 'clip' && (clip ? <ClipCard c={clip} onClose={onClose} onRecord={onRecord} /> : <p className="note">This clip is gone.</p>)}
        {at.kind === 'overlay' && (ov ? (wk ? <WindowCard o={ov} kind={wk} onClose={onClose} /> : <OverlayCard o={ov} onClose={onClose} />) : <p className="note">This layer is gone.</p>)}
        {at.kind === 'voice' && <VoiceCardBody />}
        {at.kind === 'voices' && <LayerVolumeCard onRecord={() => { onClose(); onRecord(); }} />}
        {at.kind === 'pieces' && <LayerVolumeCard ids={at.ids ?? []} />}
        {at.kind === 'captions' && <CaptionsCard />}
        {at.kind === 'text' && (anim ? <TextLayerCard id={anim.id} onClose={onClose} /> : <p className="note">This layer is gone.</p>)}
      </fieldset>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ the parts of a card

/** A label above its control (a div, not a label: a label would pass a click on any of its buttons to its first). */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="lc-field"><span className="lc-label">{label}</span>{children}</div>;
}

/** A label with its switch at the end of the row; the whole row switches it. */
function SwitchRow({ label, on, onChange, note }: { label: string; on: boolean; onChange: (v: boolean) => void; note?: string }) {
  return (
    <button type="button" className="lc-row lc-switch" role="switch" aria-checked={on} onClick={() => onChange(!on)} title={note}>
      <span>{label}</span><Switch on={on} />
    </button>
  );
}

/** A slider with its label and value, as the Mac app's ValueSlider: it moves freely and is saved once, when let go. */
function ValueSlider({ label, min, max, step = 1, value, format, onCommit }: { label: string; min: number; max: number; step?: number; value: number; format: (v: number) => string; onCommit: (v: number) => void }) {
  const [v, setV] = useState(value);
  const held = useRef(false);
  const keys = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => { if (!held.current) setV(value); }, [value]);
  const commit = () => { held.current = false; if (Math.abs(v - value) > 1e-9) onCommit(v); };
  // the arrow keys save once they stop, so a run of presses is one undo step
  const keyUp = () => { held.current = true; clearTimeout(keys.current); keys.current = setTimeout(commitRef.current, 500); };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  return (
    <div className="lc-slider">
      <div className="lc-row"><span className="lc-label">{label}</span><span className="lc-value">{format(v)}</span></div>
      <input type="range" min={min} max={max} step={step} value={v} style={{ ['--fill' as string]: `${((v - min) / (max - min)) * 100}%` }}
        onPointerDown={() => { held.current = true; }} onChange={(e) => setV(Number(e.target.value))} onPointerUp={commit} onKeyUp={keyUp} onBlur={() => { if (held.current) commit(); }} />
    </div>
  );
}

/** The steps for a volume, the one it is at ticked. */
function Steps({ values, value, onPick, format = pct }: { values: number[]; value: number; onPick: (v: number) => void; format?: (v: number) => string }) {
  return (
    <div className="lc-steps">
      {values.map((g) => {
        const on = Math.abs(value - g) < 0.001;
        return <button type="button" key={g} className={'btn xs' + (on ? ' primary' : '')} onClick={() => onPick(g)}>{on && <SealCheck size={12} weight="fill" />}{format(g)}</button>;
      })}
    </div>
  );
}

/** A name field with Save once it has changed (Return saves too). */
function NameField({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [name, setName] = useState(value);
  useEffect(() => setName(value), [value]);
  const save = () => { const t = name.trim(); if (t && t !== value) onSave(t); };
  return (
    <Field label="Name">
      <div className="lc-inline">
        <input className="lc-input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setName(value); }} />
        {name.trim() && name.trim() !== value && <button type="button" className="btn xs primary" onClick={save}>Save</button>}
      </div>
    </Field>
  );
}

/** A colour, from the system's colour picker. */
function Colour({ label, value, onChange }: { label: string; value?: string | null; onChange: (hex: string) => void }) {
  const hex = /^#[0-9a-f]{6}$/i.test(value ?? '') ? value! : '#ffffff';
  return (
    <label className="lc-row lc-colour"><span>{label}</span>
      <span className="lc-swatch" style={{ background: hex }}><input type="color" value={hex} onChange={(e) => onChange(e.target.value)} /></span>
    </label>
  );
}

// ------------------------------------------------------------------------------------------------ Clip

const FILTERS_NONE = 'none';
type Look = { name: string };
type ClipMore = Clip & { hideLook?: boolean; hideTitle?: boolean; look?: { name?: string } | null; place?: { zoom?: number; x?: number; y?: number } | null };

function ClipCard({ c, onClose, onRecord }: { c: ClipMore; onClose: () => void; onRecord: () => void }) {
  const { project, playhead, run } = useStore();
  const [looks, setLooks] = useState<Look[]>([]);
  const [filters, setFilters] = useState<{ id: string; name: string; does: string }[]>([]);
  useEffect(() => {
    void tool('list_video_looks', { project: useStore.getState().front }).then((d) => setLooks(d.looks ?? [])).catch(() => {});
    void tool('list_video_filters', { project: useStore.getState().front }).then((d) => setFilters(d.filters ?? [])).catch(() => {});
  }, []);
  if (!project) return null;
  const p = project as typeof project & { filter?: { id: string; strength?: number } | null };
  const edit = playheadEdit(project, playhead);
  const inside = edit > c.editStart + 0.01 && edit < c.editEnd - 0.01;
  const look = c.hideLook ? 'off' : c.look?.name ? 'look:' + c.look.name : 'reel';
  const zoom = c.place?.zoom ?? 1;
  const f = p.filter ?? null;
  return (
    <>
      <p className="note">{short(c.editStart)} to {short(c.editEnd)}, {short(c.length)} long, from {c.file.split('/').pop()}</p>
      <NameField value={clipName(c)} onSave={(label) => run('rename_clip', { clip: c.id, label })} />
      <div className="lc-group">
        <SwitchRow label="Its own sound" on={!c.muteAudio} onChange={(on) => run('mute_clip_audio', { clip: c.id, muted: !on })} />
        <SwitchRow label="The title over it" on={!c.hideTitle} onChange={(on) => run('set_clip_title', { clip: c.id, visible: on })} />
      </div>
      <Field label="Look">
        <Dropdown icon={<Palette size={14} weight="bold" />} value={look}
          options={[{ value: 'reel', label: "The reel's look" }, { value: 'off', label: 'No look, as recorded' }, ...looks.map((l) => ({ value: 'look:' + l.name, label: l.name }))]}
          onChange={(v) => run('set_clip_look', v === 'reel' ? { clip: c.id, reel_look: true } : v === 'off' ? { clip: c.id, off: true } : { clip: c.id, look: v.slice(5) })} />
      </Field>
      <Field label="Placement">
        <Seg full items={[1, 1.25, 1.5, 2].map((z) => ({ value: String(z), label: pct(z) }))} value={String([1, 1.25, 1.5, 2].find((z) => Math.abs(z - zoom) < 0.001) ?? '')}
          onChange={(v) => {
            const z = Number(v), x = c.place?.x ?? 0, y = c.place?.y ?? 0;
            void run('set_clip_placement', z === 1 && x === 0 && y === 0 ? { clip: c.id, reset: true } : { clip: c.id, zoom: z, x, y });
          }} />
      </Field>
      <div className="lc-actions">
        <button type="button" className="btn xs" onClick={() => { pause(); seek(editToOutput(project, c.editStart) ?? 0); onClose(); onRecord(); }} title="Record a voice over from the start of this clip"><Microphone size={12} weight="bold" />Voice over</button>
        <button type="button" className="btn xs" disabled={!inside} onClick={() => run('split_clip', { at: r3(edit) })} title={inside ? 'Split the clip at the playhead' : 'Put the playhead inside this clip to split it there'}><ArrowsSplit size={12} weight="bold" />Split</button>
        <span className="grow" />
        <button type="button" className="btn xs" disabled={project.clips.length < 2} onClick={async () => { await run('delete_clip', { clip: c.id }); onClose(); }} title={project.clips.length < 2 ? 'The last clip cannot be deleted' : 'Take this clip out, with the cuts in it'}><Trash size={12} weight="bold" />Delete</button>
      </div>
      {/* the filter and the speed cover the whole reel; in the Mac app the filter opens from the Filter lane */}
      <Inset title="The whole reel" icon={<Aperture size={14} weight="bold" />}>
        <Field label="Filter">
          <Dropdown icon={<Aperture size={14} weight="bold" />} value={f?.id ?? FILTERS_NONE}
            options={[{ value: FILTERS_NONE, label: 'None' }, ...filters.map((k) => ({ value: k.id, label: k.name, note: k.does }))]}
            onChange={(v) => run('set_video_filter', { filter: v })} />
        </Field>
        {f && <ValueSlider label="Strength" min={1} max={100} value={f.strength ?? 100} format={(v) => `${Math.round(v)}%`} onCommit={(v) => run('set_video_filter', { strength: Math.max(1, Math.round(v)) })} />}
        <ValueSlider label="Speed" min={0.5} max={2} step={0.1} value={project.speed || 1} format={(v) => `${v.toFixed(1)}x`} onCommit={(v) => run('set_speed', { speed: Math.round(v * 10) / 10 })} />
      </Inset>
    </>
  );
}

/** The playhead in edit time (the player keeps it in output time). */
function playheadEdit(project: NonNullable<ReturnType<typeof useStore.getState>['project']>, playhead: number): number {
  // the first edit second that plays at the playhead: the segment it falls in
  const s = project.segments.find((g) => playhead >= g.outStart && playhead < g.outEnd) ?? project.segments[project.segments.length - 1];
  if (!s) return 0;
  const clip = project.clips.find((c) => c.id === s.clip);
  return clip ? clip.editStart + (s.in - clip.in) + (Math.min(playhead, s.outEnd) - s.outStart) : 0;
}

// ------------------------------------------------------------------------------------------------ Overlay

type OverlayMore = AudioOverlay & { eq?: { bass?: number; treble?: number } | null };

function OverlayCard({ o, onClose }: { o: OverlayMore; onClose: () => void }) {
  const { project, playhead, run, watchJob } = useStore();
  const [commenting, setCommenting] = useState(false);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  if (!project) return null;
  const end = o.start + overlayLength(o);
  const edit = playheadEdit(project, playhead);
  const inside = edit > o.start + 0.01 && edit < end - 0.01;
  const gain = (g: number) => run('update_audio_overlay', { id: o.id, gain: r2(g) });
  const layer = voiceLayerGroups(project).find((l) => l.pieces.some((x) => x.id === o.id));
  const send = async () => {
    const t = note.trim();
    if (!t) return;
    await run('add_comment', { start: r3(o.start), end: r3(end), comment: `${t} (on ${o.replaces ? 'the new take' : o.sound ? 'the sound' : 'the voice over'} ${o.label}, overlay ${o.id})` });
    setCommenting(false); setNote(''); setSent(true);
  };
  return (
    <>
      <p className="note">{short(o.start)} to {short(end)}, from {o.file.split('/').pop()}</p>
      <NameField value={o.label} onSave={(label) => run('update_audio_overlay', { id: o.id, label })} />
      {/* up to 1000% with the Voice card's steps, its own volume on top of all the voices' */}
      <div className="lc-stack">
        <ValueSlider label="Volume" min={0} max={20} step={0.05} value={o.gain} format={pct} onCommit={gain} />
        <Steps values={LAYER_STEPS} value={o.gain} onPick={gain} />
        {/* a piece of a layer split in many: the whole layer's volume too, every piece of it at once */}
        {layer && layer.pieces.length > 1 && (
          <ValueSlider label={`Whole layer, ${layer.pieces.length} pieces`} min={0} max={20} step={0.05} value={layer.volume} format={pct}
            onCommit={(v) => run('set_layer_volume', { ids: layer.pieces.map((x) => x.id), gain: r2(v) })} />
        )}
        {o.gain > 1 && <p className="note">Above 100% a limiter holds the peaks, so it gets louder without crackling, in the preview and the export alike.</p>}
        <button type="button" className="btn xs lc-wide" onClick={() => run('match_overlay_volume', { id: o.id })} title="Sets its volume so its speech is as loud as the video's own voice around it">
          <Equalizer size={12} weight="bold" />Match the voice around it</button>
      </div>
      {/* its own speed, apart from the reel's (Sankalp, 8 Dec 2026): the whole layer at once, every piece of it, its pitch
          kept; a new take stays at the pace it was recorded to match */}
      {!o.replaces && (() => {
        const ids = layer ? layer.pieces.map((x) => x.id) : [o.id];
        const speed = (v: number) => run('set_layer_speed', { ids, speed: r2(v) });
        const fx = (v: number) => `${Number(v.toFixed(2))}x`;
        return (
          <div className="lc-stack">
            <ValueSlider label={ids.length > 1 ? `Speed, all ${ids.length} pieces` : 'Speed'} min={0.5} max={2} step={0.05} value={o.speed || 1} format={fx} onCommit={speed} />
            <Steps values={[0.5, 0.75, 1, 1.1, 1.25, 1.5, 1.75, 2]} value={o.speed || 1} onPick={speed} format={fx} />
            <p className="note">Its pitch stays the same. The reel's own speed ({fx(project.speed || 1)}) applies on top.</p>
          </div>
        );
      })()}
      {/* a new take is a voice that says words again over the video's own: made a sound effect, the engine would stop it
          being a take, so it has no switch */}
      {o.replaces
        ? <p className="note">A new take: the video's own sound is off under it, so only the new audio plays there.</p>
        : <div className="lc-group"><SwitchRow label="A voice (raised with the voice volume)" on={!o.sound} onChange={(on) => run('update_audio_overlay', { id: o.id, sound: !on })} /></div>}
      <EchoSwitch o={o} />
      <Inset title="Tone" icon={<SlidersHorizontal size={14} weight="bold" />}>
        <ValueSlider label="Bass" min={-12} max={12} value={o.eq?.bass ?? 0} format={(v) => `${Math.round(v)} dB`} onCommit={(v) => run('update_audio_overlay', { id: o.id, bass: Math.round(v) })} />
        <ValueSlider label="Treble" min={-12} max={12} value={o.eq?.treble ?? 0} format={(v) => `${Math.round(v)} dB`} onCommit={(v) => run('update_audio_overlay', { id: o.id, treble: Math.round(v) })} />
      </Inset>
      {commenting ? (
        <div className="lc-stack">
          <textarea className="lc-input lc-note" rows={3} autoFocus value={note} placeholder="Your note for Claude on this, like match its volume to the rest of the voice"
            onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && e.metaKey) void send(); if (e.key === 'Escape') { e.stopPropagation(); setCommenting(false); } }} />
          <div className="lc-actions"><span className="grow" />
            <button type="button" className="btn xs ghost" onClick={() => setCommenting(false)}>Cancel</button>
            <button type="button" className="btn xs primary" disabled={!note.trim()} onClick={() => void send()}>Leave for Claude</button>
          </div>
        </div>
      ) : (
        <div className="lc-stack">
          <div className="lc-actions">
            <button type="button" className="btn xs" onClick={async () => { await run('transcribe_source', { overlay: o.id }); watchJob(5000); }} title="Transcribe its words, for the captions and the transcript"><ChatText size={12} weight="bold" />Its words</button>
            <button type="button" className="btn xs" disabled={!inside} onClick={() => run('split_overlay', { id: o.id, at: r3(edit) })} title={inside ? 'Split it at the playhead' : 'Put the playhead inside it to split it there'}><ArrowsSplit size={12} weight="bold" />Split</button>
            <span className="grow" />
            <button type="button" className="btn xs" onClick={async () => { await run('delete_audio_overlay', { id: o.id }); onClose(); }} title="Take it off the reel. The file is kept, and Undo brings it back"><Trash size={12} weight="bold" />Remove</button>
          </div>
          <button type="button" className="btn xs lc-wide" onClick={() => { setNote(''); setSent(false); setCommenting(true); }}
            title={`Leave Claude a note on this ${o.replaces ? 'new take' : 'layer'}, such as to match its volume to the rest of the voice. It is saved on the reel as a comment on its stretch`}>
            <ChatCircleDots size={12} weight="bold" />{sent ? 'Left for Claude. Another comment' : 'Comment for Claude'}</button>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ Window

// A split screen, corner window (picture in picture) or floating window (Sankalp, 7 Dec 2026): what it is (convert
// between them), the one sound heard while it shows, its layout or its shape, size, place and motion, its crop, and split
// and remove. Each change is one undo step through the engine's tools (Frames.swift).
const SOUNDS = [{ value: 'reel', label: 'Reel' }, { value: 'video', label: 'This video' }, { value: 'voice', label: 'Voice only' }, { value: 'none', label: 'None' }];
const SHAPES = [{ value: '1:1', label: '1:1' }, { value: '4:5', label: '4:5' }, { value: '16:9', label: '16:9' }, { value: '9:16', label: '9:16' }, { value: 'video', label: 'Video' }];
const SHAPE_RATIO: Record<string, number> = { '1:1': 1, '4:5': 1.25, '16:9': 0.5625, '9:16': 1.778 };
const MOTIONS = [['none', 'Still'], ['drift', 'Drift'], ['corners', 'Corners'], ['slide_in', 'Slide in'], ['slide_out', 'Slide out'], ['slide_in_out', 'In and out']] as const;

function CropControls({ focus, onCommit }: { focus?: CropFocus; onCommit: (f: CropFocus) => void }) {
  const f = focus ?? { x: 0.5, y: 0.5, zoom: 1 };
  return (
    <>
      <ValueSlider label="Across" min={0} max={1} step={0.01} value={f.x} format={pct} onCommit={(x) => onCommit({ ...f, x: r2(x) })} />
      <ValueSlider label="Down" min={0} max={1} step={0.01} value={f.y} format={pct} onCommit={(y) => onCommit({ ...f, y: r2(y) })} />
      <ValueSlider label="Zoom" min={1} max={4} step={0.05} value={f.zoom} format={pct} onCommit={(zoom) => onCommit({ ...f, zoom: r2(zoom) })} />
    </>
  );
}

function WindowCard({ o, kind, onClose }: { o: OverlayMore; kind: WindowKind; onClose: () => void }) {
  const { project, playhead, run } = useStore();
  if (!project || !o.window) return null;
  const w = o.window, sp = w.split;
  const end = o.start + overlayLength(o);
  const edit = playheadEdit(project, playhead);
  const inside = edit > o.start + 0.01 && edit < end - 0.01;
  const set = (args: Record<string, unknown>) => run(kind === 'split' ? 'update_split_screen' : 'update_floating_window', { id: o.id, ...args });
  const shape = w.ratio === undefined ? 'video' : Object.entries(SHAPE_RATIO).find(([, r]) => Math.abs(r - w.ratio!) < 0.002)?.[0] ?? 'free';
  const motion = w.motion ?? 'none';
  return (
    <>
      <p className="note">{short(o.start)} to {short(end)}, from {o.file.split('/').pop()}</p>
      <NameField value={o.label} onSave={(label) => set({ label })} />
      <Field label="Show it as">
        <Seg full items={[{ value: 'split', label: 'Split screen' }, { value: 'pip', label: 'Corner' }, { value: 'float', label: 'Floating' }]} value={kind === 'face' ? '' : kind}
          onChange={(to) => run('convert_window_layout', { id: o.id, to })} />
      </Field>
      <Field label="Sound while it shows">
        <Seg full items={SOUNDS} value={w.sound ?? ''} onChange={(sound) => set({ sound })} />
      </Field>
      <p className="note">{w.sound === 'video' ? "This video's sound plays; the clips' own sound is off under it." : w.sound === 'voice' ? 'Only the voice layers play; both videos are silent.' : w.sound === 'none' ? 'Silent, the voice layers too.' : w.sound === 'reel' ? "The reel's own sound plays on; this video is silent." : 'Its sound plays over the clips\' own.'}</p>
      {kind === 'split' && sp ? (
        <>
          <Field label="Layout">
            <Seg full items={[{ value: 'stack', label: 'Top and bottom' }, { value: 'side', label: 'Side by side' }]} value={sp.layout} onChange={(layout) => set({ layout })} />
          </Field>
          <Field label="This video">
            <Seg full items={(sp.layout === 'side' ? ['left', 'right'] : ['top', 'bottom']).map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))} value={sp.at} onChange={(at) => set({ at })} />
          </Field>
          <ValueSlider label={sp.layout === 'side' ? 'Left share' : 'Top share'} min={0.2} max={0.8} step={0.05} value={sp.ratio} format={pct} onCommit={(ratio) => set({ ratio: r2(ratio) })} />
          <Steps values={[0.4, 0.5, 0.6]} value={sp.ratio} onPick={(ratio) => set({ ratio })} />
          <ValueSlider label="Line between them" min={0} max={60} step={2} value={sp.gap ?? 0} format={(v) => (v ? `${Math.round(v)} px` : 'None')} onCommit={(gap) => set({ gap: Math.round(gap) })} />
          {(sp.gap ?? 0) > 0 && <Colour label="Line colour" value={sp.line ?? '#000000'} onChange={(line) => set({ line })} />}
          <Field label="Captions">
            <Seg full items={[{ value: 'keep', label: 'As styled' }, { value: 'seam', label: 'On the line' }, { value: 'bottom', label: 'Bottom' }]} value={sp.captions ?? 'keep'} onChange={(captions) => set({ captions })} />
          </Field>
          <Inset title="This video's crop" icon={<Crosshair size={14} weight="bold" />}><CropControls focus={w.focus} onCommit={(focus) => set({ focus })} /></Inset>
          <Inset title="The reel's picture crop" icon={<Crosshair size={14} weight="bold" />}><CropControls focus={sp.main} onCommit={(main_focus) => set({ main_focus })} /></Inset>
        </>
      ) : (
        <>
          <Field label="Shape">
            <Seg full items={SHAPES} value={shape} onChange={(v) => set({ shape: v })} />
          </Field>
          <ValueSlider label="Size" min={0.1} max={1} step={0.01} value={w.w} format={pct} onCommit={(size) => set({ size: r2(size) })} />
          <Field label="Corner">
            <Seg full items={[{ value: 'tl', label: 'Top left' }, { value: 'tr', label: 'Top right' }, { value: 'bl', label: 'Bottom left' }, { value: 'br', label: 'Bottom right' }]} value={w.corner ?? ''} onChange={(corner) => set({ corner })} />
          </Field>
          <Field label="Motion">
            <Dropdown value={motion === 'path' ? 'path' : motion} onChange={(v: string) => set({ motion: v })}
              options={[...MOTIONS.map(([value, label]) => ({ value, label })), ...(motion === 'path' ? [{ value: 'path', label: `Keyframes, ${w.moves?.length ?? 0} moves` }] : [])]} />
          </Field>
          {(w.moves?.length ?? 0) > 0 && (
            <Field label="Easing">
              <Seg full items={[{ value: 'smooth', label: 'Smooth' }, { value: 'linear', label: 'Linear' }, { value: 'in', label: 'In' }, { value: 'out', label: 'Out' }]}
                value={w.moves?.[0]?.ease ?? 'smooth'} onChange={(ease) => set(motion === 'path'
                  ? { keyframes: keyframesOf(w, overlayLength(o)).map((k) => ({ ...k, ease })) } : { ease })} />
            </Field>
          )}
          <ValueSlider label="Corners" min={0} max={200} step={2} value={w.radius ?? 40} format={(v) => `${Math.round(v)} px`} onCommit={(radius) => set({ radius: Math.round(radius) })} />
          <div className="lc-group">
            <SwitchRow label="Border" on={w.border !== false} onChange={(border) => set({ border })} />
            <SwitchRow label="Shadow" on={w.shadow !== false} onChange={(shadow) => set({ shadow })} />
          </div>
          <Inset title="Crop" icon={<Crosshair size={14} weight="bold" />}><CropControls focus={w.focus} onCommit={(focus) => set({ focus })} /></Inset>
        </>
      )}
      <div className="lc-actions">
        <button type="button" className="btn xs" disabled={!inside} onClick={() => run('split_overlay', { id: o.id, at: r3(edit) })} title={inside ? 'Split it at the playhead' : 'Put the playhead inside it to split it there'}><ArrowsSplit size={12} weight="bold" />Split</button>
        <span className="grow" />
        <button type="button" className="btn xs" onClick={async () => { await run('remove_split_screen', { id: o.id }); onClose(); }} title="Take it off the reel. Undo brings it back"><Trash size={12} weight="bold" />Remove</button>
      </div>
    </>
  );
}

/** A window's moves as keyframes again (its middle and width at times into it), to change their easing together. */
function keyframesOf(w: NonNullable<OverlayMore['window']>, len: number): { at: number; x: number; y: number; size: number }[] {
  const keys = [{ at: 0, x: r3(w.x + w.w / 2), y: w.y, size: w.w }];
  let cw = w.w;
  for (const m of w.moves ?? []) { cw = m.w ?? cw; keys.push({ at: r3(Math.min(len, m.at + m.dur)), x: r3(m.x + cw / 2), y: m.y, size: cw }); }
  return keys;
}

type EchoLevel = 'off' | 'gentle' | 'strong';
const ECHO: Record<EchoLevel, string> = {
  off: 'The recording as it was.',
  gentle: 'Up to 18 dB less room: the voice stays natural, with a little of the hall left.',
  strong: 'All of the room taken out. It can sound a little dry between sentences.',
};

/** The echo of a voice recorded in a hall (reduce_echo, DeepFilterNet): Off, Gentle or Strong. The engine makes a cleaned
 *  copy beside the recording, once, and raises the volume by what the cleaning took off, so it sounds as loud as before. */
function EchoSwitch({ o }: { o: OverlayMore }) {
  const run = useStore((s) => s.run);
  const [working, setWorking] = useState<EchoLevel | null>(null);
  const [matched, setMatched] = useState<{ id: string; level: EchoLevel; from: number; to: number } | null>(null);
  const level: EchoLevel = o.echo ?? 'off';
  const pick = async (l: EchoLevel) => {
    if (working || l === level) return;
    setWorking(l); setMatched(null);
    try {
      const r = await run('reduce_echo', { id: o.id, level: l });
      if (r && typeof r.gain === 'number') setMatched({ id: o.id, level: l, from: r.gainBefore, to: r.gain });
    } finally { setWorking(null); }
  };
  const shown = matched && matched.id === o.id && matched.level === level ? matched : null;
  return (
    <Inset title="Echo" icon={<Waves size={14} weight="bold" />}>
      <Seg<EchoLevel> full value={working ?? level} onChange={(l) => void pick(l)}
        items={[{ value: 'off', label: 'Off' }, { value: 'gentle', label: 'Gentle' }, { value: 'strong', label: 'Strong' }]} />
      {working
        ? <div className="transcribing-row"><CircleNotch size={12} weight="bold" className="spin" /><span className="shimmer-text">{working === 'off' ? 'Putting the recording back' : 'Reducing the echo, about a tenth of its length'}</span></div>
        : <p className="note">{ECHO[level]}{shown && shown.to !== shown.from ? ` Volume matched: ${pct(shown.from)} to ${pct(shown.to)}.` : level !== 'off' && o.echoBoost && o.echoBoost !== 1 ? ` Its volume is raised by ${Math.round((o.echoBoost - 1) * 100)}% to keep it as loud.` : ''}</p>}
    </Inset>
  );
}

// ------------------------------------------------------------------------------------------------ Voice

function VoiceCardBody() {
  const { project, run } = useStore();
  if (!project) return null;
  const p = project as typeof project & { voiceGain?: number; voiceEq?: { bass?: number; treble?: number } | null };
  const gain = p.voiceGain ?? 1;
  const set = (g: number) => run('set_voice_gain', { gain: r2(g) });
  return (
    <>
      <Inset title="Volume" icon={<SpeakerHigh size={14} weight="bold" />}>
        <ValueSlider label="All the voices" min={0} max={10} step={0.05} value={gain} format={pct} onCommit={set} />
        <Steps values={[1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 10]} value={gain} onPick={set} />
        <p className="note">Above 100% a limiter holds the peaks, so the voice gets louder without crackling. The music and sound effects keep their own volume.</p>
      </Inset>
      <Inset title="Tone" icon={<SlidersHorizontal size={14} weight="bold" />}>
        <ValueSlider label="Bass" min={-12} max={12} value={p.voiceEq?.bass ?? 0} format={(v) => `${Math.round(v)} dB`} onCommit={(v) => run('set_voice_eq', { bass: Math.round(v) })} />
        <ValueSlider label="Treble" min={-12} max={12} value={p.voiceEq?.treble ?? 0} format={(v) => `${Math.round(v)} dB`} onCommit={(v) => run('set_voice_eq', { treble: Math.round(v) })} />
      </Inset>
    </>
  );
}

const LAYER_STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20]; // up to 2000% (Sankalp, 8 Dec 2026)
/** The volume of whole voice layers (Sankalp, 7 Dec 2026), each one step through set_layer_volume: from the Voice lane's
 *  name, every voice layer with its own volume and, with more than one, all of them together; from pieces picked with
 *  Cmd or Shift click, those pieces. The loudest piece goes to the volume and the others keep their share of it. */
/** With no voice layer yet, the card offers the two ways to make one (Sankalp, 9 Dec 2026): record at the playhead, or
 *  lay a sound file there, a voice recording or a video for its sound (add_audio_overlay, one undo step each). */
function NoVoiceLayer({ onRecord }: { onRecord?: () => void }) {
  const { project, busy } = useStore();
  const lock = useStore((s) => lockReason(s));
  const [adding, setAdding] = useState(false);
  if (!project) return null;
  const at = outputToEdit(project, useStore.getState().playhead);
  const addSound = async () => {
    const paths = await pick({ kind: 'sound' }).catch((e) => { useStore.setState({ error: (e as Error).message }); return [] as string[]; });
    if (!paths.length) return;
    setAdding(true);
    try {
      let t = at;
      for (const p of paths) {
        const r = await tool<{ created: string }>('add_audio_overlay', { project: project.project, path: p, start: t });
        const pr = await tool<{ audioOverlays?: { id: string; start: number; in?: number; out?: number; duration: number }[] }>('get_project', { project: project.project, words: false });
        const o = pr.audioOverlays?.find((x) => x.id === r.created);
        if (o) t = o.start + ((o.out ?? o.duration) - (o.in ?? 0));
      }
      useStore.setState({ notice: paths.length === 1 ? `Added ${paths[0].split('/').pop()} as a voice layer` : `Added ${paths.length} voice layers` });
    } catch (e) {
      useStore.setState({ error: (e as Error).message });
    } finally {
      setAdding(false);
      await useStore.getState().refresh();
      useStore.getState().watchJob(3000); // its words come in the background
    }
  };
  return (
    <>
      <p className="note">No voice layer yet. Record one, or add a voice recording or a video's sound, at the playhead.</p>
      <div className="lc-row" style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn md" style={{ flex: 1, justifyContent: 'center' }} disabled={busy || !!lock || !onRecord} title={lock ?? 'Record a voice at the playhead'} onClick={() => onRecord?.()}>
          <Microphone size={14} weight="bold" />Record
        </button>
        <button type="button" className="btn md" style={{ flex: 1, justifyContent: 'center' }} disabled={busy || adding || !!lock} title={lock ?? 'Choose a voice recording or other sound, or a video to take its sound, and lay it at the playhead'} onClick={() => void addSound()}>
          {adding ? <CircleNotch size={14} weight="bold" className="spin" /> : <FileAudio size={14} weight="bold" />}{adding ? 'Adding' : 'Add from a file'}
        </button>
      </div>
    </>
  );
}

function LayerVolumeCard({ ids, onRecord }: { ids?: string[]; onRecord?: () => void }) {
  const { project, run } = useStore();
  if (!project) return null;
  const volume = (args: Record<string, unknown>) => (g: number) => run('set_layer_volume', { ...args, gain: r2(g) });
  const keep = <p className="note">The loudest piece goes to this volume and the others keep their share of it, so the differences between them stay; a silenced piece stays silent. Above 100% a limiter holds the peaks; the browser preview plays at most 100%.</p>;
  if (ids) {
    const pieces = (project.audioOverlays ?? []).filter((o) => ids.includes(o.id));
    if (!pieces.length) return <p className="note">These pieces are gone.</p>;
    const set = volume({ ids: pieces.map((o) => o.id) }), v = volumeOf(pieces);
    const names = [...new Set(pieces.map((o) => o.label))].join(', ');
    return (
      <Inset title="Volume" icon={<SpeakerHigh size={14} weight="bold" />}>
        <ValueSlider label={`${pieces.length} pieces of ${names}`} min={0} max={20} step={0.05} value={v} format={pct} onCommit={set} />
        <Steps values={LAYER_STEPS} value={v} onPick={set} />
        {keep}
      </Inset>
    );
  }
  const layers = voiceLayerGroups(project);
  if (!layers.length) return <NoVoiceLayer onRecord={onRecord} />;
  const all = volumeOf(layers.flatMap((l) => l.pieces)), master = volume({ all: true });
  return (
    <>
      {layers.length > 1 && (
        <Inset title="All voice layers" icon={<SpeakerHigh size={14} weight="bold" />}>
          <ValueSlider label="Together" min={0} max={20} step={0.05} value={all} format={pct} onCommit={master} />
          <Steps values={LAYER_STEPS} value={all} onPick={master} />
        </Inset>
      )}
      {layers.map((l) => {
        const set = volume({ ids: l.pieces.map((o) => o.id) });
        return (
          <Inset key={l.label} title={l.label} icon={<Microphone size={14} weight="bold" />}>
            <ValueSlider label={l.pieces.length > 1 ? `Volume, all ${l.pieces.length} pieces` : 'Volume'} min={0} max={20} step={0.05} value={l.volume} format={pct} onCommit={set} />
            <Steps values={LAYER_STEPS} value={l.volume} onPick={set} />
          </Inset>
        );
      })}
      {keep}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ Captions

type Style = Record<string, any>;
type Preset = { id: string; kind: string; name: string; looks: string; style?: Style };
const WEIGHTS = [['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold'], ['900', 'Black']] as const;
let presetsCache: Preset[] | null = null, fontsCache: string[] | null = null;
/** Whether the reel's caption style is still this preset's look (the style keeps no preset name): its font, colours,
 *  box, animation and behind word all the same. Picking a preset then changing its size or place keeps it outlined. */
const LOOK_KEYS = ['font', 'weight', 'italic', 'uppercase', 'color', 'strokeColor', 'highlight', 'spoken', 'upcoming', 'box', 'boxColor', 'animation', 'letters', 'emphasisFont', 'emphasisColor', 'behind', 'behindFont', 'behindHollow'];
function sameLook(a: Style, b: Style): boolean {
  const norm = (v: unknown) => (v === undefined || v === null || v === false || v === 'none' ? null : typeof v === 'string' ? v.toLowerCase() : v);
  return LOOK_KEYS.every((key) => norm(a[key]) === norm(b[key]));
}

/** Where the captions' words come from (set_caption_source): Auto, Clips or Voice over, and which voice layer when there
 *  are more than one. Auto follows the voice over when the voice layers cover at least half of the reel. */
function CaptionSourcePicker() {
  const { project, run } = useStore();
  if (!project) return null;
  const src = project.captionSource;
  const mode = src?.mode ?? 'auto';
  const layers = voiceLayers(project);
  const pct0 = (v: number) => `${Math.round(v * 100)}%`;
  const note = mode === 'auto'
    ? (src?.follows === 'voice' ? `Following the voice over (${captionSourceLabel(project)}): it covers ${pct0(src.cover)} of the reel, so the clips' own speech under it is left out.`
      : layers.length ? `Every word heard: the voice layers cover ${pct0(src?.cover ?? 0)} of the reel, under half.` : 'Every word heard. With a voice over across most of the reel, the captions follow it.')
    : mode === 'clips' ? "The clips' own speech and new takes only, no voice over words."
    : !layers.length ? 'There is no voice layer yet, so there are no captions. Record or add a voice over, or pick Auto.'
    : `The voice over's words only (${captionSourceLabel(project)}), as it is moved, cut or muted. The clips' speech under it is left out.`;
  return (
    <Inset title="Words from" icon={<Microphone size={14} weight="bold" />}>
      <Seg<'auto' | 'clips' | 'voice'> full value={mode} onChange={(m) => { if (m !== mode) void run('set_caption_source', m === 'voice' && layers.length === 1 ? { mode: m, layer: layers[0].id } : { mode: m }); }}
        items={[{ value: 'auto', label: 'Auto' }, { value: 'clips', label: 'Clips' }, { value: 'voice', label: 'Voice over' }]} />
      {mode === 'voice' && layers.length > 1 && (
        <div className="lc-steps">
          {[{ id: null as string | null, label: 'All' }, ...layers.map((o) => ({ id: o.id as string | null, label: o.label }))].map((o) => {
            const on = (src?.layer ?? null) === o.id;
            return <button type="button" key={o.id ?? 'all'} className={'btn xs' + (on ? ' primary' : '')} onClick={() => run('set_caption_source', o.id ? { mode: 'voice', layer: o.id } : { mode: 'voice' })}>{on && <SealCheck size={12} weight="fill" />}{o.label}</button>;
          })}
        </div>
      )}
      <p className="note">{note}</p>
    </Inset>
  );
}

function CaptionsCard() {
  const { project, front, selected, range, playhead, run, paragraphs } = useStore();
  const [cs, setCs] = useState<{ burnIn: boolean; hides: { id: string; start: number; end: number }[]; style: Style; landscape: boolean } | null>(null);
  const [presets, setPresets] = useState<Preset[]>(presetsCache ?? []);
  const [fonts, setFonts] = useState<string[]>(fontsCache ?? []);
  const [kind, setKind] = useState('all');
  const [open, setOpen] = useState(localStorage.getItem('captionPresetsOpen') !== '0');
  const [hover, setHover] = useState<string | null>(null); // the style tile under the pointer plays its sample line
  const rev = project?.rev;
  // the style as the engine resolves it (the project's own, or the default), read again after each change
  useEffect(() => { if (front) void tool('get_caption_style', { project: front }).then(setCs).catch(() => {}); }, [front, rev]);
  useEffect(() => {
    if (!presetsCache) void tool('list_caption_presets').then((d) => { presetsCache = d.presets; setPresets(d.presets); }).catch(() => {});
    if (!fontsCache) void tool('list_fonts').then((d) => { fontsCache = d.families; setFonts(d.families); }).catch(() => {});
  }, []);
  if (!project || !cs) return <p className="note">Reading the captions...</p>;
  const s = cs.style, land = cs.landscape;
  const W = land ? 1920 : 1080, H = land ? 1080 : 1920;
  const set = (args: Style) => run('set_caption_style', args);
  const px = (v: number) => `${Math.round(v)} px`;
  // hides over the selected words or range, or else the clip under the playhead (the Mac app's hideSelection)
  const selWords = selectedWords(project, paragraphs, selected); // the other videos' words too (lib/words.ts)
  const hide = () => {
    if (range) return run('hide_captions', { start: r3(range[0]), end: r3(range[1]) });
    if (selWords.length) return run('hide_captions', { start: r3(Math.min(...selWords.map((w) => w.s))), end: r3(Math.max(...selWords.map((w) => w.e))) });
    const edit = playheadEdit(project, playhead);
    const c = project.clips.find((x) => edit >= x.editStart && edit < x.editEnd);
    if (c) return run('hide_captions', { clip: c.id });
  };
  const spokenOn = !!s.highlight && s.highlight !== 'none';
  const pastOn = !!s.spoken && s.spoken !== 'none';
  const upcoming = (s.upcomingOpacity ?? 1) > 0.7 ? '1' : (s.upcomingOpacity ?? 1) > 0.05 ? '0.4' : '0';
  return (
    <>
      <div className="lc-group">
        <SwitchRow label="Burned into the export" on={cs.burnIn} onChange={(on) => run('set_captions', { enabled: on })} />
      </div>
      <CaptionSourcePicker />
      <Inset title="Hidden" icon={<EyeSlash size={14} weight="bold" />}>
        {cs.hides.length === 0 && <p className="note">Shown over the whole reel. Select words or a range, or put the playhead in a clip, to hide them there.</p>}
        {cs.hides.map((h) => (
          <div key={h.id} className="lc-row">
            <span className="lc-time">{short(h.start)} to {short(h.end)}</span>
            <span className="grow" />
            <button type="button" className="btn ghost icon sm" title="Go there" onClick={() => { pause(); seek(editToOutput(project, h.start) ?? 0); }}><Crosshair size={12} weight="bold" /></button>
            <button type="button" className="btn xs ghost" onClick={() => run('show_captions', { id: h.id })}><Eye size={12} weight="bold" />Show</button>
          </div>
        ))}
        <div className="lc-actions">
          <button type="button" className="btn xs" onClick={() => void hide()}><EyeSlash size={12} weight="bold" />{range || selWords.length ? 'Hide over the selection' : 'Hide over this clip'}</button>
          {cs.hides.length > 0 && <button type="button" className="btn xs ghost" onClick={() => run('show_captions', { all: true })}><Eye size={12} weight="bold" />Show everywhere</button>}
        </div>
      </Inset>
      <Inset title="Styles" icon={<Swatches size={14} weight="bold" />}>
        <div className="lc-row lc-kinds">
          <div className="lc-steps">
            {[['all', 'All'], ['behind', 'Behind you'], ['bold', 'Bold'], ['editorial', 'Editorial'], ['minimal', 'Minimal']].map(([k, l]) => (
              <button type="button" key={k} className={'btn xs' + (kind === k ? ' primary' : '')} onClick={() => setKind(k)}>{l}</button>
            ))}
          </div>
          <button type="button" className="btn ghost icon sm" title={open ? 'Fold the styles away' : 'Show the styles'} onClick={() => { localStorage.setItem('captionPresetsOpen', open ? '0' : '1'); setOpen(!open); }}>
            {open ? <CaretUp size={12} weight="bold" /> : <CaretDown size={12} weight="bold" />}</button>
        </div>
        {open && (
          <div className="lc-presets">
            {presets.filter((p) => kind === 'all' || p.kind === kind).map((p) => (
              <button type="button" key={p.id} className={'lc-preset' + (p.style && sameLook(p.style, s) ? ' on' : '')} title={p.looks} aria-pressed={!!p.style && sameLook(p.style, s)}
                onClick={() => set({ preset: p.id })} onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover((h) => (h === p.id ? null : h))}
                onFocus={() => setHover(p.id)} onBlur={() => setHover((h) => (h === p.id ? null : h))}>
                {p.style ? <CaptionTile style={p.style} behind={p.kind === 'behind'} playing={hover === p.id} label={p.name} />
                  : <span className={'lc-preset-pic k-' + p.kind}><span>{p.name}</span></span>}
                <span className="lc-preset-name">{p.kind === 'behind' && <UserFocus size={10} weight="bold" />}{p.name}</span>
              </button>
            ))}
          </div>
        )}
      </Inset>
      <Inset title="Font" icon={<TextAa size={14} weight="bold" />}>
        <Field label="Family"><Dropdown icon={<TextT size={14} weight="bold" />} value={s.font ?? 'Advercase'} options={(fonts.length ? fonts : [s.font ?? 'Advercase']).map((f) => ({ value: f, label: f }))} onChange={(v) => set({ font: v })} /></Field>
        <Field label="Weight"><Dropdown value={String(Math.round((s.weight ?? 700) / 100) * 100)} options={WEIGHTS.map(([v, l]) => ({ value: v, label: l }))} onChange={(v) => set({ weight: Number(v) })} /></Field>
        <ValueSlider label="Size" min={24} max={240} value={s.size ?? 95} format={px} onCommit={(v) => set({ size: Math.round(v) })} />
        <Field label="Case and style">
          <div className="lc-inline">
            <Seg full items={[{ value: 'normal', label: 'Aa' }, { value: 'upper', label: 'AA' }, { value: 'lower', label: 'aa' }]} value={s.uppercase ? 'upper' : s.lowercase ? 'lower' : 'normal'}
              onChange={(v) => set({ uppercase: v === 'upper', lowercase: v === 'lower' })} />
            <Seg full items={[{ value: 'roman', label: 'Upright' }, { value: 'italic', label: 'Italic' }]} value={s.italic ? 'italic' : 'roman'} onChange={(v) => set({ italic: v === 'italic' })} />
          </div>
        </Field>
        <ValueSlider label="Letter spacing" min={-10} max={40} value={s.letterSpacing ?? 0} format={px} onCommit={(v) => set({ letterSpacing: Math.round(v) })} />
      </Inset>
      <Inset title="Colours" icon={<Palette size={14} weight="bold" />}>
        <Colour label="Text" value={s.color} onChange={(v) => set({ color: v })} />
        <ValueSlider label="Outline" min={0} max={24} value={s.strokeWidth ?? 0} format={px} onCommit={(v) => set({ strokeWidth: Math.round(v) })} />
        <Colour label="Outline colour" value={s.strokeColor} onChange={(v) => set({ strokeColor: v })} />
        <ValueSlider label="Shadow" min={0} max={40} value={s.shadow ?? 0} format={px} onCommit={(v) => set({ shadow: Math.round(v) })} />
        <Colour label="Shadow colour" value={s.shadowColor} onChange={(v) => set({ shadowColor: v })} />
        <SwitchRow label="Spoken word in its own colour" on={spokenOn} onChange={(on) => set({ highlight: on ? '#ffd400' : 'none' })} />
        {spokenOn && <Colour label="Spoken word" value={s.highlight} onChange={(v) => set({ highlight: v })} />}
        <ValueSlider label="Spoken word size" min={1} max={1.5} step={0.02} value={s.activeScale ?? 1} format={pct} onCommit={(v) => set({ activeScale: r2(v) })} />
        <Field label="Words not spoken yet">
          <Seg full items={[{ value: '1', label: 'Shown' }, { value: '0.4', label: 'Dim' }, { value: '0', label: 'Hidden' }]} value={upcoming} onChange={(v) => set({ upcomingOpacity: Number(v) })} />
        </Field>
        <SwitchRow label="Spoken words in their own colour" on={pastOn} onChange={(on) => set({ spoken: on ? '#45f715' : 'none' })} />
        {pastOn && <Colour label="Spoken words" value={s.spoken} onChange={(v) => set({ spoken: v })} />}
      </Inset>
      <Inset title="Highlighted words" icon={<Sparkle size={14} weight="bold" />}>
        <Field label="Picked">
          <Seg full items={[{ value: 'hand', label: 'By hand' }, { value: 'auto', label: 'Auto' }, { value: 'numbers', label: 'Numbers' }, { value: 'off', label: 'Off' }]} value={s.emphasis ?? 'hand'}
            onChange={(v) => set(v === 'hand' ? { clear: ['emphasis'] } : { emphasis: v })} />
        </Field>
        <p className="note">Auto picks numbers, prices and years first, then names, then contrast words, one a line.</p>
        <ValueSlider label="Size" min={0.8} max={3} step={0.05} value={s.emphasisScale ?? 1} format={pct} onCommit={(v) => set({ emphasisScale: r2(v) })} />
        <SwitchRow label="Colour from the video" on={s.emphasisColor === 'auto'} onChange={(on) => set({ emphasisColor: on ? 'auto' : '#ffe066' })} />
        {s.emphasisColor !== 'auto' && <Colour label="Colour" value={s.emphasisColor ?? s.color} onChange={(v) => set({ emphasisColor: v })} />}
        <SwitchRow label="Spoken numbers as figures" on={!!s.numbers} onChange={(on) => set({ numbers: on })} />
      </Inset>
      <Inset title="Behind you and the video" icon={<UserFocus size={14} weight="bold" />}>
        <SwitchRow label="Highlighted word giant behind you" on={!!s.behind} onChange={(on) => set({ behind: on })} />
        <SwitchRow label="Break lines at cuts" on={s.splitAtCuts !== false} onChange={(on) => set({ splitAtCuts: on })} />
        <Field label="Readable on busy footage">
          <Dropdown icon={<Eye size={14} weight="bold" />} value={s.legibility ?? 'auto'} onChange={(v) => set({ legibility: v })}
            options={[['auto', 'Auto'], ['halo', 'Soft shadow'], ['scrim', 'Dark band'], ['stroke', 'Thin outline'], ['plate', 'Darker box'], ['off', 'Off']].map(([v, l]) => ({ value: v, label: l }))} />
        </Field>
        <SwitchRow label="Keep off face and hands" on={!!s.avoidFace} onChange={(on) => set({ avoidFace: on })} />
      </Inset>
      <Inset title="Box" icon={<Rectangle size={14} weight="bold" />}>
        <Seg full items={[{ value: 'none', label: 'None' }, { value: 'line', label: 'Whole line' }, { value: 'word', label: 'Spoken word' }]} value={s.box ?? 'none'} onChange={(v) => set({ box: v })} />
        {(s.box ?? 'none') !== 'none' && (
          <>
            <Colour label="Colour" value={s.boxColor} onChange={(v) => set({ boxColor: v })} />
            <ValueSlider label="Opacity" min={0} max={1} step={0.05} value={s.boxOpacity ?? 1} format={pct} onCommit={(v) => set({ boxOpacity: r2(v) })} />
            <ValueSlider label="Corner" min={0} max={80} value={s.boxRadius ?? 18} format={px} onCommit={(v) => set({ boxRadius: Math.round(v) })} />
          </>
        )}
      </Inset>
      <Inset title="Place" icon={<ArrowsOutCardinal size={14} weight="bold" />}>
        <ValueSlider label="Up and down" min={0} max={H} value={s.y ?? H / 2} format={px} onCommit={(v) => set({ y: Math.round(v) })} />
        <ValueSlider label="Left and right" min={-W / 2} max={W / 2} value={s.x ?? 0} format={px} onCommit={(v) => set({ x: Math.round(v) })} />
        <ValueSlider label="Widest line" min={200} max={W} value={s.maxWidth ?? 900} format={px} onCommit={(v) => set({ maxWidth: Math.round(v) })} />
        <ValueSlider label="Words a line" min={1} max={8} value={s.maxWords ?? 3} format={(v) => String(Math.round(v))} onCommit={(v) => set({ maxWords: Math.round(v) })} />
        <Field label="Each line comes in">
          <Seg full items={[{ value: 'none', label: 'At once' }, { value: 'pop', label: 'Pop' }, { value: 'fade', label: 'Fade' }, { value: 'rise', label: 'Rise' }]} value={s.animation ?? 'none'} onChange={(v) => set({ animation: v })} />
        </Field>
        <Field label="Letters">
          <Seg full items={[{ value: 'none', label: 'Still' }, { value: 'flip', label: 'Flip in' }, { value: 'type', label: 'Typed' }]} value={['flip', 'type'].includes(s.letters) ? s.letters : 'none'} onChange={(v) => set({ letters: v })} />
        </Field>
      </Inset>
      <div className="lc-actions">
        <button type="button" className="btn xs ghost" onClick={() => set({ reset: true })} title="Back to the look new projects start with"><ArrowCounterClockwise size={12} weight="bold" />Reset</button>
        <span className="grow" />
        <button type="button" className="btn xs" onClick={() => set({ saveAsDefault: true })} title="New projects start with this caption look"><BookmarkSimple size={12} weight="bold" />Use for new projects</button>
      </div>
    </>
  );
}


// ------------------------------------------------------------------------------------------------ Text layer

/** A text layer's card (Sankalp, 9 Dec 2026): its words, then its font, colours, box, place and times, how it comes in
 *  and goes out, and Delete. Its numbers are DesignApp's compact number fields (type, maths, arrows, Shift, scrub the
 *  label) and its colours a swatch with its hex (ui/Controls.tsx). A value moving shows on the video at once and is saved
 *  once it settles, as one update_text_layer call (one undo step). A Mac app animation of another kind shows its times
 *  and Delete only. */
function TextLayerCard({ id, onClose }: { id: string; onClose: () => void }) {
  const { project, run } = useStore();
  const [fonts, setFonts] = useState<string[]>(fontsCache ?? []);
  useEffect(() => { if (!fontsCache) void tool('list_fonts').then((d) => { fontsCache = d.families; setFonts(d.families); }).catch(() => {}); }, []);
  const a = project?.animations?.find((x) => x.id === id);
  const [words, setWords] = useState(a?.text ?? '');
  useEffect(() => setWords(a?.text ?? ''), [a?.text]);
  if (!project || !a) return <p className="note">This layer is gone.</p>;
  const text = isTextLayer(a), land = landscapeOf(project), F = frameOf(land), s = textLook(a, land);
  const set = (args: Record<string, unknown>) => run(text ? 'update_text_layer' : 'update_animation', { id, ...args });
  // a value moving (a drag, the arrows) shows on the video straight away, in the project in memory only; the save
  // that follows reads the project back
  const preview = (args: Record<string, unknown>) => useStore.setState((st) => {
    if (!st.project?.animations) return {};
    const { start, end, ...look } = args;
    return { project: { ...st.project, animations: st.project.animations.map((x) => x.id !== id ? x
      : { ...x, ...(start != null ? { start: start as number } : {}), ...(end != null ? { end: end as number } : {}), style: { ...(x.style ?? {}), ...look } }) } };
  });
  const num = (key: string) => ({ onPreview: (v: number) => preview({ [key]: v }), onCommit: (v: number) => set({ [key]: v }) });
  const colour = (key: string) => ({ onPreview: (c: string) => preview({ [key]: c }), onCommit: (c: string) => set({ [key]: c }) });
  const len = project.editDuration;
  const saveWords = () => { const t = words.trim(); if (t && t !== a.text) void set({ text: t }); };
  const remove = async () => { await run('remove_animation', { id }); onClose(); };
  const times = (
    <Section title="Time" icon={<Clock size={14} weight="bold" />}>
      <PropRow label="Shows">
        <NumberField label="From" suffix="s" step={0.1} bigStep={1} precision={2} min={0} max={r2(a.end - 0.5)} value={a.start} title="When it starts, in seconds" {...num('start')} />
        <NumberField label="To" suffix="s" step={0.1} bigStep={1} precision={2} min={r2(a.start + 0.5)} max={len} value={a.end} title="When it ends, in seconds" {...num('end')} />
      </PropRow>
      <div className="lc-actions">
        <button type="button" className="btn xs ghost" title="Go to where it starts" onClick={() => { pause(); seek(editToOutput(project, a.start) ?? 0); }}><Crosshair size={12} weight="bold" />Go to it</button>
        {text && <button type="button" className="btn xs ghost" title="Show it over the whole reel" onClick={() => set({ whole: true })}>Whole reel</button>}
      </div>
    </Section>
  );
  const del = (
    <div className="lc-actions">
      <button type="button" className="btn xs danger" onClick={() => void remove()} title="Take this layer away (Undo brings it back)"><Trash size={12} weight="bold" />Delete</button>
      <span className="grow" />
      {text && <button type="button" className="btn xs ghost" onClick={() => set({ reset: true })} title="Back to the text layer's default look, its words and times kept"><ArrowCounterClockwise size={12} weight="bold" />Reset look</button>}
    </div>
  );
  if (!text) return <div className="pf-props">{<p className="note">A {a.kind.replace(/-/g, ' ')} animation from the Mac app. Its look is set there; here you can move it, trim it or delete it.</p>}{times}{del}</div>;
  const boxed = (s.box ?? 'none') !== 'none';
  return (
    <div className="pf-props">
      <Field label="Words">
        <textarea className="lc-input lc-text" rows={Math.min(5, Math.max(2, words.split('\n').length))} value={words} onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveWords(); if (e.key === 'Escape') { e.stopPropagation(); setWords(a.text ?? ''); } }} onBlur={saveWords}
          placeholder="Words on the video" title="Return starts a new line; Cmd Return or clicking away saves" />
      </Field>
      <Section title="Font" icon={<TextAa size={14} weight="bold" />}>
        <Select icon={<TextT size={14} weight="bold" />} title="Font" value={s.font ?? 'Advercase'} options={(fonts.length ? fonts : [s.font ?? 'Advercase']).map((f) => ({ value: f, label: f }))} onChange={(v) => set({ font: v })} />
        <div className="pf-pair">
          <Select title="Weight" value={String(Math.round((s.weight ?? 700) / 100) * 100)} options={WEIGHTS.map(([v, l]) => ({ value: v, label: l }))} onChange={(v) => set({ weight: Number(v) })} />
          <NumberField label="Size" suffix="px" min={8} max={600} value={s.size ?? 90} title="Size, in frame pixels" {...num('size')} />
        </div>
        <div className="pf-pair">
          <Segmented value={s.uppercase ? 'upper' : 'normal'} onChange={(v) => set({ uppercase: v === 'upper' })}
            options={[{ value: 'normal', label: 'Aa', title: 'As typed' }, { value: 'upper', label: 'AA', title: 'All capitals' }]} />
          <Segmented value={s.italic ? 'italic' : 'roman'} onChange={(v) => set({ italic: v === 'italic' })}
            options={[{ value: 'roman', icon: <TextT size={14} weight="bold" />, title: 'Upright' }, { value: 'italic', icon: <TextItalic size={14} weight="bold" />, title: 'Italic' }]} />
        </div>
        <div className="pf-pair">
          <NumberField icon={<ArrowsHorizontal size={12} weight="bold" />} suffix="px" min={-50} max={200} value={s.letterSpacing ?? 0} title="Letter spacing, in pixels" {...num('letterSpacing')} />
          <NumberField icon={<ArrowsVertical size={12} weight="bold" />} suffix="x" step={0.05} bigStep={0.5} precision={2} min={0.5} max={4} value={s.lineHeight ?? 1.1} title="Line height, times the size" {...num('lineHeight')} />
        </div>
      </Section>
      <Section title="Colours" icon={<Palette size={14} weight="bold" />}>
        <PropRow label="Text"><ColorField value={s.color} title="The words' colour" {...colour('color')} /></PropRow>
        <PropRow label="Outline">
          <ColorField value={s.strokeColor} title="The outline's colour" {...colour('strokeColor')} />
          <NumberField label="Width" suffix="px" min={0} max={60} width={112} value={s.strokeWidth ?? 0} title="Outline width, in pixels (0 for none)" {...num('strokeWidth')} />
        </PropRow>
        <PropRow label="Shadow">
          <ColorField value={s.shadowColor} title="The shadow's colour" {...colour('shadowColor')} />
          <NumberField label="Blur" suffix="px" min={0} max={120} width={112} value={s.shadow ?? 0} title="Shadow blur, in pixels (0 for none)" {...num('shadow')} />
        </PropRow>
      </Section>
      <Section title="Box" icon={<Rectangle size={14} weight="bold" />}>
        <Segmented value={boxed ? 'line' : 'none'} onChange={(v) => set({ box: v })}
          options={[{ value: 'none', label: 'None', title: 'No box' }, { value: 'line', label: 'Behind the text', title: 'A box behind each line' }]} />
        {boxed && (
          <>
            <PropRow label="Fill">
              <ColorField value={s.boxColor} opacity={s.boxOpacity ?? 0.8} title="The box's colour and opacity"
                onPreview={(c, o) => preview({ boxColor: c, ...(o != null ? { boxOpacity: o } : {}) })}
                onCommit={(c, o) => set({ boxColor: c, ...(o != null ? { boxOpacity: r2(o) } : {}) })} />
            </PropRow>
            <PropRow label="Padding">
              <NumberField icon={<ArrowsHorizontal size={12} weight="bold" />} suffix="px" min={0} max={200} value={s.boxPadX ?? 16} title="Padding across, in pixels" {...num('boxPadX')} />
              <NumberField icon={<ArrowsVertical size={12} weight="bold" />} suffix="px" min={0} max={200} value={s.boxPadY ?? 10} title="Padding up and down, in pixels" {...num('boxPadY')} />
            </PropRow>
            <PropRow label="Corner">
              <NumberField icon={<CornersOut size={12} weight="bold" />} suffix="px" min={0} max={200} value={s.boxRadius ?? 18} title="Corner radius, in pixels" {...num('boxRadius')} />
              <span className="pf-spacer" />
            </PropRow>
          </>
        )}
      </Section>
      <Section title="Place" icon={<ArrowsOutCardinal size={14} weight="bold" />} actions={<span className="pf-hint">Or drag it on the video</span>}>
        <PropRow label="Position">
          <NumberField label="X" suffix="px" min={-F.w} max={F.w} value={s.x ?? 0} title="Left and right from the middle, in frame pixels" {...num('x')} />
          <NumberField label="Y" suffix="px" min={0} max={F.h} value={s.y ?? F.h / 2} title="Down from the top, in frame pixels" {...num('y')} />
        </PropRow>
        <PropRow label="Lines">
          <NumberField icon={<ArrowsHorizontal size={12} weight="bold" />} suffix="px" min={100} max={F.w} step={10} bigStep={100} value={s.maxWidth ?? 900} title="The widest a line can be, in frame pixels" {...num('maxWidth')} />
          <Segmented value={(s.align ?? 'center') as string} onChange={(v) => set({ align: v })}
            options={[{ value: 'left', icon: <TextAlignLeft size={14} weight="bold" />, title: 'Lines aligned left' }, { value: 'center', icon: <TextAlignCenter size={14} weight="bold" />, title: 'Lines centred' }, { value: 'right', icon: <TextAlignRight size={14} weight="bold" />, title: 'Lines aligned right' }]} />
        </PropRow>
      </Section>
      {times}
      <Section title="In and out" icon={<Sparkle size={14} weight="bold" />}>
        <div className="pf-pair">
          <Select icon={<SignIn size={14} weight="bold" />} title="How it comes in" value={a.enter ?? 'fade'} options={ENTERS.map((v) => ({ value: v, label: MOTION_NAME[v] }))} onChange={(v) => set({ enter: v })} />
          <Select icon={<SignOut size={14} weight="bold" />} title="How it goes out" value={a.exit ?? 'fade'} options={EXITS.map((v) => ({ value: v, label: EXIT_NAME[v] }))} onChange={(v) => set({ exit: v })} />
        </div>
      </Section>
      {del}
    </div>
  );
}
