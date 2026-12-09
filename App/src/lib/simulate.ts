// Dev only: the Simulate menu in the browser copy (Sankalp, 6 Dec 2026) plays transcribing and an audit on the reel in
// front, so their look can be judged without the transcriber or Claude. Both work on a copy of the reel held in the store:
// nothing is read from or written to its file while one runs (refresh and every edit wait, see store.ts), and when it
// ends the reel is read again as it is. The steps and their words are the Mac app's: the job messages of Jobs.swift
// and Audit.swift, the focus actions of Focus.set ("Reading paragraph 3 of 10", "Auditing the sound", "Checking the
// rules", "Applying trims"), and the chat rows of ChatPanel.swift.
import { useStore, readStep } from './store';
import { addRowsTo, chatNamed, timeNow } from './chats';
import { clipName } from './clipName';
import { timecode } from './time';
import type { Project, Paragraph } from './types';

let run = 0; // the simulation running now; a new one, Stop or another reel ends the one before
class Ended extends Error {}

const later = async (id: number, ms: number) => {
  await new Promise((r) => setTimeout(r, ms));
  if (id !== run || !useStore.getState().sim) throw new Ended();
};

/** Ends the simulation and reads the reel again as it is on disk. */
export function stopSimulation() {
  run++;
  const s = useStore.getState();
  if (!s.sim) return;
  useStore.setState({ sim: null, job: null, agentFocus: null, reviewed: [], reviewStarted: false, claudeWorking: false, workingChat: null, justIn: [], notice: null });
  void s.refresh();
}

/** Transcribing, video by video as WhisperX does it: every clip starts with no words and says it is being transcribed,
 *  the bar under the video says which file and what step, then each video's words come in, the voice layers last, and
 *  a note says it is done. */
export async function simulateTranscribing() {
  const s = useStore.getState();
  if (!s.project) return;
  stopSimulation();
  const id = ++run;
  const real = s.project, paras = s.paragraphs;
  const sourceOf = (g: Paragraph) => real.clips.find((c) => c.id === g.clip)?.source ?? g.source ?? 'main';
  // the videos in the order they first play, each named by its first clip
  const videos: { source: string; name: string; clips: string[] }[] = [];
  for (const c of real.clips) {
    const v = videos.find((x) => x.source === c.source);
    if (v) v.clips.push(c.id); else videos.push({ source: c.source, name: clipName(c), clips: [c.id] });
  }
  const voices = (real.audioOverlays ?? []).filter((o) => !o.sound);
  const arrived = new Set<string>();
  const show = (voicesIn: boolean): { project: Project; paragraphs: Paragraph[] } => ({
    project: {
      ...real,
      words: arrived.has('main') ? real.words : [],
      extraWords: voicesIn ? real.extraWords : [],
      audioOverlays: (real.audioOverlays ?? []).map((o) => (voicesIn || o.sound ? o : { ...o, words: 0 })),
    },
    paragraphs: paras.filter((g) => arrived.has(sourceOf(g))),
  });
  const job = (message: string) => useStore.setState({ job: { state: 'transcribing', kind: 'transcribe', message } });
  useStore.setState({ sim: 'transcribe', selected: [], range: null, notice: null, justIn: [], ...show(false) });
  try {
    for (const [k, v] of videos.entries()) {
      const slow = k === 0 ? 1 : 0.6; // the first video at full length, the rest quicker
      job(`Reading the sound of ${v.name}`);
      await later(id, 1400 * slow);
      job(`Listening to ${v.name}, a minute or two`);
      await later(id, 2400 * slow);
      job(`Lining up each word of ${v.name} with the sound`);
      await later(id, 1000 * slow);
      arrived.add(v.source);
      useStore.setState({ justIn: v.clips, ...show(false) });
      await later(id, 900);
    }
    for (const o of voices) {
      job(`Listening to ${o.label}, a minute or two`);
      await later(id, 1800);
    }
    useStore.setState({ justIn: [], ...show(true), job: { state: 'ready', kind: 'transcribe', message: 'Transcription done' }, notice: 'Transcription done' });
    await later(id, 4000);
    stopSimulation();
  } catch (e) { if (!(e instanceof Ended)) throw e; }
}

/** An audit as Claude makes one when asked: it reads the rule books, reads the reel paragraph by paragraph (each lit in
 *  blue as it reads it, the ones it has not reached in yellow), audits the sound of the whole reel and listens again at
 *  two spots, checks the rules, then cuts what it found, which waits for approval. The chat shows each step and a
 *  working line; the edits wait while it works. */
export async function simulateAudit() {
  const s = useStore.getState();
  if (!s.project) return;
  stopSimulation();
  const id = ++run;
  const real = s.project, paras = s.paragraphs, whole = real.editDuration, words = real.words ?? [];
  const chat = chatNamed('Audit, simulated');
  const row = (r: Parameters<typeof addRowsTo>[1][number]) => addRowsTo(chat, [r]);
  const focus = useStore.getState().setFocus;
  const t = (x: number) => timecode(x).split('.')[0];
  const began = Date.now();
  row({ kind: 'you', text: 'Audit this reel against the rule books.', t: timeNow() });
  useStore.setState({ sim: 'audit', claudeWorking: true, workingChat: chat, selected: [], range: null, notice: null, reviewed: [], reviewStarted: false });
  // two spots in the reel's own words where the audit "heard" more than the transcript has: a few kept words each
  const main = paras.filter((g) => g.firstWord !== undefined && !g.extra && (real.words ?? []).length > g.lastWord);
  const spots = [main[Math.floor(main.length / 3)], main[Math.floor((main.length * 2) / 3)]].filter(Boolean).map((g) => {
    const kept = words.slice(g.firstWord, g.lastWord + 1).filter((w) => !w.cut);
    const ws = kept.slice(4, 7);
    return ws.length ? { g, ws, start: ws[0].s, end: ws[ws.length - 1].e } : null;
  }).filter((x): x is NonNullable<typeof x> => !!x);
  try {
    await later(id, 1200); // the working line in the chat says Claude is working while it reads the rule books
    row({ kind: 'tool', icon: 'rules', name: 'Read rule books', detail: '2 rule books', t: timeNow() });
    for (const [k, g] of paras.entries()) {
      focus({ action: `Reading paragraph ${k + 1} of ${paras.length}`, start: g.start, end: g.end });
      // long enough for its words to light one by one (readStep, the transcript's karaoke), and a moment after
      const n = g.extra ? g.extra.length : g.lastWord - g.firstWord + 1;
      await later(id, Math.max(900, readStep(n) * (n + 4) + 300));
    }
    row({ kind: 'tool', icon: 'read', name: 'Read paragraphs', detail: `1 to ${paras.length} of ${paras.length}`, t: timeNow() });
    focus({ action: 'Auditing the sound', start: 0, end: whole });
    useStore.setState({ job: { state: 'auditing', kind: 'audit', message: 'Reading the sound for the audit' } });
    await later(id, 1800);
    useStore.setState({ job: { state: 'auditing', kind: 'audit', message: 'Listening again where the words and the sound disagree' } });
    await later(id, 1200);
    for (const sp of spots) {
      focus({ action: 'Listening again to a spot the transcript may have missed', start: sp.start, end: sp.end });
      await later(id, 1600);
    }
    if (spots.length) {
      useStore.setState({ job: { state: 'auditing', kind: 'audit', message: `Claude is reading ${spots.length} ${spots.length === 1 ? 'spot' : 'spots'} where more speech was heard than the transcript has` } });
      focus({ action: 'Auditing the sound', start: 0, end: whole });
      await later(id, 1600);
    }
    useStore.setState({ job: null });
    row({ kind: 'tool', icon: 'audit', name: 'Audit audio', detail: spots.map((sp, k) => (k === 0 ? `a phrase said twice at ${t(sp.start)}` : `a restart at ${t(sp.start)}`)).join(', ') || 'nothing found', t: timeNow() });
    focus({ action: 'Checking the rules', start: 0, end: whole });
    await later(id, 1600);
    row({ kind: 'tool', icon: 'step', name: 'Check rules', detail: 'no rule broken', t: timeNow() });
    // what the audit found, cut and waiting for approval: the words go amber in the transcript, Approve shows its count
    if (spots.length) {
      const all = spots.flatMap((sp) => sp.ws.map((w) => w.i));
      focus({ action: 'Applying trims', start: spots[0].start, end: spots[spots.length - 1].end });
      useStore.setState({
        project: { ...real, waitingCuts: spots.length, pendingWords: [...(real.pendingWords ?? []), ...all], words: words.map((w) => (all.includes(w.i) ? { ...w, cut: true } : w)) },
      });
      await later(id, 1600);
      row({ kind: 'tool', icon: 'cut', name: 'Cut words', detail: `${spots.length} ${spots.length === 1 ? 'cut' : 'cuts'}, waiting for your approval`, t: timeNow() });
    }
    useStore.setState({ claudeWorking: false, workingChat: null });
    focus(null);
    row({ kind: 'claude', text: spots.length
      ? `The audit found ${spots.map((sp, k) => (k === 0 ? `a phrase said twice at ${t(sp.start)}` : `a restart at ${t(sp.start)}`)).join(' and ')}. Both are cut and wait for your approval. The rules check found nothing else to fix.`
      : 'The audit found nothing to cut, and the rules check found nothing to fix.', t: timeNow() });
    row({ kind: 'done', text: `Done in ${((Date.now() - began) / 1000).toFixed(1)}s · 5 steps`, t: timeNow() });
    await later(id, 6000);
    stopSimulation();
  } catch (e) { if (!(e instanceof Ended)) throw e; }
}

/** An export, as Jobs.swift reports one (Sankalp, 9 Dec 2026): it builds the composition, renders with its percent
 *  climbing, then says Exported. The reel's editor is locked under its card the whole time (ExportLock); nothing is
 *  written and no MP4 is made. */
export async function simulateExport() {
  const s = useStore.getState();
  if (!s.project) return;
  stopSimulation();
  const id = ++run;
  const job = (progress: number, message: string) => useStore.setState({ job: { state: 'exporting', kind: 'export', progress, message } });
  useStore.setState({ sim: 'export', selected: [], range: null, notice: null });
  try {
    job(0, 'Building the composition');
    await later(id, 1200);
    for (let p = 0; p <= 100; p += 4) {
      job(p / 100, `Rendering ${p}%`);
      await later(id, 240);
    }
    useStore.setState({ job: { state: 'ready', kind: 'export', progress: 1, message: 'Exported' }, notice: 'Exported' });
    await later(id, 3000);
    stopSimulation();
  } catch (e) { if (!(e instanceof Ended)) throw e; }
}
