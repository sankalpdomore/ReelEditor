// The transcript column: the head with what the edit has saved, the reel's title big and bold, then the words by
// paragraph with each paragraph's time. Click a word to put the playhead on it; drag across words, or Shift click, to
// select them, then Cut (or Delete) and Uncut (Shift Delete) them through the engine's delete_words and restore_words.
// Final view (the head's toggle, as in the Mac app) shows only what plays: no cut words, no words a new take says over,
// and no paragraph left with nothing in it that plays. Off, the trimmed words show struck through, to bring back.
import { useEffect, useMemo, useRef, useState } from 'react';
import { TextAlignLeft, Scissors, ArrowCounterClockwise, Check, Microphone, Eye, EyeSlash } from '@phosphor-icons/react';
import { RetakeCard } from './RetakeCard';
import { useStore } from '../lib/store';
import { editToOutput, timecode } from '../lib/time';
import { seek, pause } from '../lib/player';

export function Transcript() {
  const { project, paragraphs, playhead, selected, set, run, busy, finalView, setSetting } = useStore();
  const anchor = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [retake, setRetake] = useState<string | null>(null);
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
        <button className={'btn xs ghost' + (finalView ? ' on' : '')} onClick={() => { setSetting({ finalView: !finalView }); set({ selected: [], range: null }); }}
          title={finalView ? 'Final view is on: only what plays shows, the cuts closed up. Click to show the cuts again' : 'Final view: show only what plays, the transcript without its cut words and the timeline with its cuts closed up'}>
          {finalView ? <Eye size={14} weight="bold" /> : <EyeSlash size={14} weight="bold" />}Final view
        </button>
      </div>
      <div className="transcript">
        <div className="reel-title">{project.projectTitle}</div>
        {groups.filter((g) => !finalView || words.slice(g.firstWord, g.lastWord + 1).some((w) => !w.cut && !takeOf(w.i))
          || takes.some((o) => words.slice(g.firstWord, g.lastWord + 1).some((w) => takeOf(w.i) === o))).map((g) => (
          <div className="para" key={g.n}>
            <div className="para-time">{timecode(editToOutput(project, g.start) ?? g.start)}</div>
            <div className="words">
              {words.slice(g.firstWord, g.lastWord + 1).map((w) => {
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
                const cls = ['word', w.cut ? (pending.has(w.i) ? 'pending' : 'cut') : '', sel.has(w.i) ? 'sel' : '', w.i === nowWord && !sel.has(w.i) ? 'now' : ''].join(' ');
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
                    >{w.w}</span>{' '}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
        {words.length === 0 && <div className="note" style={{ padding: 8 }}>No transcript yet. Transcribing runs in the Mac app or through the transcribe tool.</div>}
        {selected.length > 0 && (
          <div className="sel-menu">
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
