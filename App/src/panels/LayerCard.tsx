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
  Sparkle, Aperture, Equalizer, TextT, CaretUp, CaretDown, UserFocus, SealCheck, Waves, CircleNotch } from '@phosphor-icons/react';
import { useStore } from '../lib/store';
import { AgentLogo } from '../ui/AgentLogos';
import { askClaude, layerRef } from '../lib/context';
import { tool } from '../lib/api';
import { timecode, editToOutput } from '../lib/time';
import { clipName } from '../lib/clipName';
import { seek, pause } from '../lib/player';
import { Switch } from '../ui/Switch';
import { Seg } from '../ui/Seg';
import { Inset } from '../ui/Inset';
import { Dropdown } from '../ui/Dropdown';
import { overlayLength, type Clip, type AudioOverlay } from '../lib/types';
import { selectedWords } from '../lib/words';
import { voiceLayers, captionSourceLabel } from '../lib/captions';

export type LayerCardAt = { kind: 'clip' | 'overlay' | 'voice' | 'captions'; id?: string; x: number; y: number };

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const short = (t: number) => timecode(t).split('.')[0];

export function LayerCard({ at, onClose, onRecord }: { at: LayerCardAt; onClose: () => void; onRecord: () => void }) {
  const { project, takeWaiting, claudeWorking, sim } = useStore();
  const box = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  // Escape puts it away, unless a menu inside it is open (Escape closes that first); so does a click anywhere but the
  // card or another layer (which opens its own card)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !box.current?.querySelector('.dd-menu')) onClose(); };
    const away = (e: PointerEvent) => { const t = e.target as HTMLElement; if (!box.current?.contains(t) && !t.closest('[data-layer]')) onClose(); };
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

  const width = at.kind === 'captions' ? 420 : 380;
  const left = Math.min(Math.max(16, at.x - width / 2), window.innerWidth - width - 16);
  const room = Math.max(160, at.y - 24);
  // above the click as in the Mac app; at most 60% of the window high, its controls scrolling past that
  const maxHeight = Math.min(room, window.innerHeight * 0.6);
  const clip = at.kind === 'clip' ? project.clips.find((c) => c.id === at.id) : undefined;
  const ov = at.kind === 'overlay' ? project.audioOverlays?.find((o) => o.id === at.id) : undefined;
  const title: [string, ReactNode] =
    at.kind === 'clip' ? [clip ? `Clip ${clip.id.replace(/^c/, '')}, ${clipName(clip)}` : 'Clip', <FilmStrip size={16} weight="bold" />]
    : at.kind === 'overlay' ? [ov ? `${ov.replaces ? 'New audio' : ov.sound ? 'Sound' : 'Voice over'}, ${ov.replaces ? 'over the video' : ov.label}` : 'Layer', ov?.replaces ? <Waveform size={16} weight="bold" /> : <Microphone size={16} weight="bold" />]
    : at.kind === 'voice' ? ['Voice', <SpeakerHigh size={16} weight="bold" />]
    : ['Captions', <ClosedCaptioning size={16} weight="bold" />];
  // while Claude edits, a new take is transcribed or a simulation runs, the edits wait: the controls show, greyed
  const locked = !!takeWaiting || claudeWorking || !!sim;

  return (
    <div ref={box} className="card layer-card" role="dialog" aria-label={title[0]}
      style={{ left, width, top: Math.max(16, at.y - 12 - (h || 0)), visibility: h ? 'visible' : 'hidden' }}>
      <div className="lc-head">{title[1]}<span className="lc-title">{title[0]}</span>
        {/* this block in the message box, for Claude to work on (Sankalp, 6 Dec 2026) */}
        <button className="btn ghost sm ask-btn" onClick={() => { askClaude(layerRef(project, at.kind, at.id)); onClose(); }} title="Put this in the message box, for Claude to work on"><AgentLogo id="claude" size={12} />Ask Claude</button>
        <button className="btn ghost icon sm" onClick={onClose} title="Close (Escape)"><X size={14} weight="bold" /></button>
      </div>
      <fieldset className="lc-body" disabled={locked} style={{ maxHeight: maxHeight - 49 }}>
        {locked && <p className="note">Your edits wait while {claudeWorking ? 'Claude edits this reel' : sim ? 'the simulation runs' : "the new take's words are transcribed"}.</p>}
        {at.kind === 'clip' && (clip ? <ClipCard c={clip} onClose={onClose} onRecord={onRecord} /> : <p className="note">This clip is gone.</p>)}
        {at.kind === 'overlay' && (ov ? <OverlayCard o={ov} onClose={onClose} /> : <p className="note">This layer is gone.</p>)}
        {at.kind === 'voice' && <VoiceCardBody />}
        {at.kind === 'captions' && <CaptionsCard />}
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
        <ValueSlider label="Volume" min={0} max={10} step={0.05} value={o.gain} format={pct} onCommit={gain} />
        <Steps values={[0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]} value={o.gain} onPick={gain} />
        {o.gain > 1 && <p className="note">Above 100% a limiter holds the peaks, so it gets louder without crackling. The browser preview plays it at 100% at most.</p>}
        <button type="button" className="btn xs lc-wide" onClick={() => run('match_overlay_volume', { id: o.id })} title="Sets its volume so its speech is as loud as the video's own voice around it">
          <Equalizer size={12} weight="bold" />Match the voice around it</button>
      </div>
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

// ------------------------------------------------------------------------------------------------ Captions

type Style = Record<string, any>;
type Preset = { id: string; kind: string; name: string; looks: string };
const WEIGHTS = [['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold'], ['900', 'Black']] as const;
let presetsCache: Preset[] | null = null, fontsCache: string[] | null = null;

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
              <button type="button" key={p.id} className="lc-preset" title={p.looks} onClick={() => set({ preset: p.id })}>
                <span className={'lc-preset-pic k-' + p.kind}><span>{p.name}</span></span>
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

