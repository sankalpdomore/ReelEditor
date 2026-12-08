// Every word of the reel's script in one list, as the Mac app's EditorModel keeps them (Sankalp, 7 Dec 2026: a word in
// a clip from another video could not be selected). A word of the reel's own video is known by its index in
// project.words; the words of the other videos (get_words, edit seconds) follow them, numbered on from the last of them
// in the order their paragraphs play. A selection holds these ids. Words of the other videos have no index for
// delete_words, so a selection with any of them is cut and brought back by its times (cut_range, restore_range), as in
// the Mac app's cutSelection and restoreSelection. Mute silences the selected words' sound without cutting them
// (mute_range, by their times, any video's words alike); a muted word is one whose middle is in a muted stretch.
// The voice over's words (Sankalp, 7 Dec 2026) show inside the clip they play over (voicePieces) and are script words
// too, known by VOICE_BASE plus their place in project.extraWords: selected, cut and brought back by their times like
// the other videos' words, while Mute silences the voice layer itself over them (muteVoice), not the clip's sound.
import { overlayLength, type AudioOverlay, type Paragraph, type Project } from './types';
import { editToOutput } from './time';

export type AnyWord = { id: number; w: string; s: number; e: number; cut: boolean; muted: boolean; extra: boolean; pos: number; voice?: string };

/** A voice over word's id is this plus its place in project.extraWords, so it stays the same whatever shows around it. */
export const VOICE_BASE = 1_000_000;
export type VoiceWord = { id: number; w: string; s: number; e: number; from: string };
/** One voice layer's words heard over one clip: a sub-paragraph of that clip in the transcript. */
export type VoicePiece = { key: string; label: string; layers: string[]; words: VoiceWord[] };

/** The voice layers whose words the transcript shows: not a new take (shown in the line it says again), not a sound. */
export function voiceLayer(p: Project, id: string): AudioOverlay | undefined {
  return (p.audioOverlays ?? []).find((o) => o.id === id && !o.replaces && !o.sound);
}

const pieceMemo = new WeakMap<Project, { byClip: Map<string, VoicePiece[]>; after: VoicePiece[] }>();
/** The voice over's words by where they play: under the clip whose stretch of the timeline holds the middle of each
 *  (one piece per voice layer name, so a layer split in two still reads as one), and the ones past the end of the video,
 *  which do not play, apart. Moving or splitting a layer moves its words, as the engine gives them in edit seconds. */
export function voicePieces(p: Project): { byClip: Map<string, VoicePiece[]>; after: VoicePiece[] } {
  const hit = pieceMemo.get(p);
  if (hit) return hit;
  const byClip = new Map<string, VoicePiece[]>(), after: VoicePiece[] = [];
  const end = p.clips.length ? Math.max(...p.clips.map((c) => c.editEnd)) : p.editDuration;
  (p.extraWords ?? []).forEach((x, k) => {
    const o = voiceLayer(p, x.from);
    if (!o) return;
    const mid = (x.s + x.e) / 2;
    const clip = mid < end ? p.clips.find((c) => mid >= c.editStart && mid < c.editEnd) ?? (p.clips.length ? undefined : null) : undefined;
    const into = clip === undefined ? after : byClip.get(clip?.id ?? '') ?? (byClip.set(clip?.id ?? '', []), byClip.get(clip?.id ?? '')!);
    let piece = into.find((q) => q.label === o.label);
    if (!piece) { piece = { key: `${clip?.id ?? 'after'}:${o.label}`, label: o.label, layers: [], words: [] }; into.push(piece); }
    if (!piece.layers.includes(o.id)) piece.layers.push(o.id);
    piece.words.push({ id: VOICE_BASE + k, w: x.w, s: x.s, e: x.e, from: x.from });
  });
  const order = (ps: VoicePiece[]) => { ps.forEach((q) => q.words.sort((a, b) => a.s - b.s)); ps.sort((a, b) => a.words[0].s - b.words[0].s); };
  byClip.forEach(order); order(after);
  const out = { byClip, after };
  pieceMemo.set(p, out);
  return out;
}

/** Whether a voice over word is muted: the part of its layer it is in plays at no volume (muteVoice). */
function voiceMuted(p: Project, from: string): boolean { return (p.audioOverlays ?? []).find((o) => o.id === from)?.gain === 0; }
export type WordList = { list: AnyWord[]; byId: Map<number, AnyWord>; extraStart: Map<number, number>; mainCount: number };

const memo = new WeakMap<Project, { paragraphs: Paragraph[]; out: WordList }>();

/** The script's words in the order they show, with the id each other video's word goes by. */
export function allWords(p: Project, paragraphs: Paragraph[]): WordList {
  const hit = memo.get(p);
  if (hit && hit.paragraphs === paragraphs) return hit.out;
  const main = p.words ?? [], list: AnyWord[] = [], extraStart = new Map<number, number>(), seen = new Set<number>();
  let next = main.length;
  const add = (w: Omit<AnyWord, 'pos' | 'muted'>) => list.push({ ...w, muted: !w.cut && isMuted(p, w.s, w.e), pos: list.length });
  const walk = (g: Paragraph) => {
    if (g.extra) {
      extraStart.set(g.n, next);
      // a word of another video is cut when the middle of it does not play
      for (const w of g.extra) add({ id: next++, w: w.w, s: w.s, e: w.e, cut: editToOutput(p, (w.s + w.e) / 2) === null, extra: true });
    } else {
      for (let i = g.firstWord; i <= g.lastWord; i++) {
        const w = main[i];
        if (w && !seen.has(i)) { seen.add(i); add({ id: i, w: w.w, s: w.s, e: w.e, cut: !!w.cut, extra: false }); }
      }
    }
  };
  // a voice over word is cut when its middle does not play, and muted when its part of the layer is silenced
  const voice = (q: VoicePiece) => q.words.forEach((w) => list.push({ id: w.id, w: w.w, s: w.s, e: w.e, cut: editToOutput(p, (w.s + w.e) / 2) === null,
    muted: voiceMuted(p, w.from), extra: true, voice: w.from, pos: list.length }));
  // in the order the transcript shows them: clip by clip, each clip's paragraphs and then the voice over heard over it,
  // then the voice over past the end of the video
  const pieces = voicePieces(p), done = new Set<number>();
  for (const c of p.clips.length > 1 ? p.clips : [p.clips[0] ?? null]) {
    for (const g of paragraphs) if (!done.has(g.n) && (!c || p.clips.length <= 1 || g.clip === c.id)) { done.add(g.n); walk(g); }
    (pieces.byClip.get(c?.id ?? '') ?? []).forEach(voice);
  }
  for (const g of paragraphs) if (!done.has(g.n)) walk(g);
  pieces.after.forEach(voice);
  for (const w of main) if (!seen.has(w.i)) add({ id: w.i, w: w.w, s: w.s, e: w.e, cut: !!w.cut, extra: false }); // no paragraphs yet
  const out = { list, byId: new Map(list.map((w) => [w.id, w])), extraStart, mainCount: main.length };
  memo.set(p, { paragraphs, out });
  return out;
}

/** Whether a word's sound is muted (not cut): its middle is in one of the reel's muted stretches, edit seconds. */
export function isMuted(p: Project, s: number, e: number): boolean {
  const mid = (s + e) / 2;
  return (p.mutes ?? []).some((m) => mid >= m.s && mid < m.e);
}

/** The selected words, in the order they show. */
export function selectedWords(p: Project, paragraphs: Paragraph[], ids: number[]): AnyWord[] {
  const { byId } = allWords(p, paragraphs);
  return ids.map((i) => byId.get(i)).filter((w): w is AnyWord => !!w).sort((a, b) => a.pos - b.pos);
}

/** The ids from one word to another as they show, either way round; skip leaves out words that cannot be selected. */
export function wordRange(p: Project, paragraphs: Paragraph[], a: number, b: number, skip?: (w: AnyWord) => boolean): number[] {
  const { list, byId } = allWords(p, paragraphs);
  const wa = byId.get(a), wb = byId.get(b);
  if (!wa || !wb) return wa ? [a] : [];
  const [x, y] = wa.pos <= wb.pos ? [wa.pos, wb.pos] : [wb.pos, wa.pos];
  return list.slice(x, y + 1).filter((w) => !skip?.(w)).map((w) => w.id);
}

/** Where the selected words are, in edit seconds: the first one's start to the last one's end. */
export function wordsSpan(ws: AnyWord[]): [number, number] | null {
  return ws.length ? [Math.min(...ws.map((w) => w.s)), Math.max(...ws.map((w) => w.e))] : null;
}

const r3 = (t: number) => Math.round(t * 1000) / 1000;
type Run = (tool: string, args: Record<string, unknown>) => Promise<any>;

/** Cuts the selected words: by index when all are the reel's own video's, else by their times. */
export async function cutWords(run: Run, p: Project, paragraphs: Paragraph[], ids: number[]) {
  const ws = selectedWords(p, paragraphs, ids), span = wordsSpan(ws);
  if (!span) return;
  if (ws.some((w) => w.extra)) await run('cut_range', { start: r3(span[0]), end: r3(span[1]), approved: true });
  else await run('delete_words', { indexes: ws.map((w) => w.id), approved: true });
}

/** Brings the selected words back: the reel's own words by index, and any range cut over them by their times. */
export async function restoreWords(run: Run, p: Project, paragraphs: Paragraph[], ids: number[]) {
  const ws = selectedWords(p, paragraphs, ids), span = wordsSpan(ws);
  if (!span) return;
  const own = ws.filter((w) => !w.extra && w.cut).map((w) => w.id);
  if (own.length) await run('restore_words', { indexes: own });
  // a range cut over them (one made on the timeline, or over another video's words) comes back too
  if (ws.some((w) => w.extra) || (p.rangeCuts ?? []).some((c) => c.e > span[0] && c.s < span[1])) await run('restore_range', { start: r3(span[0]), end: r3(span[1]) });
  // and their sound, when it was muted (Shift Delete unmutes as it uncuts): the clips' by mute_range, the voice over's
  // through its layer
  const loud = wordsSpan(ws.filter((w) => w.muted && !w.voice));
  if (loud) await run('mute_range', { start: r3(loud[0]), end: r3(loud[1]), muted: false });
  if (ws.some((w) => w.muted && w.voice)) await muteVoice(run, p, ws.filter((w) => w.muted && w.voice), false);
}

/** Mutes the selected words' sound without cutting them, or brings it back (muted false): one mute_range over the span
 *  of the clips' words, and the voice over's words through their layer (muteVoice). */
export async function muteWords(run: Run, p: Project, paragraphs: Paragraph[], ids: number[], muted: boolean) {
  const ws = selectedWords(p, paragraphs, ids);
  const span = wordsSpan(ws.filter((w) => !w.voice));
  if (span) await run('mute_range', { start: r3(span[0]), end: r3(span[1]), muted });
  if (ws.some((w) => w.voice)) await muteVoice(run, p, ws.filter((w) => w.voice), muted);
}

const EDGE = 0.12; // a split this close to a layer's end is not made: the whole end goes with it
/** Silences a voice layer over the selected words, or brings it back: the layer is split at the first word's start and
 *  the last word's end (split_overlay) and the part between plays at no volume (update_audio_overlay gain 0); unmuted,
 *  that part plays at the volume of the rest of the layer again. The picture and the clips' sound are untouched. */
export async function muteVoice(run: Run, p: Project, ws: AnyWord[], muted: boolean) {
  const layers = [...new Set(ws.map((w) => w.voice!))];
  for (const id of layers) {
    const o = (p.audioOverlays ?? []).find((x) => x.id === id);
    if (!o) continue;
    if (!muted) {
      if (o.gain !== 0) continue;
      // the volume of the rest of this voice layer (the parts of it with the same name), or as recorded
      const rest = (p.audioOverlays ?? []).find((x) => x.id !== id && x.label === o.label && x.gain > 0);
      await run('update_audio_overlay', { id, gain: rest?.gain ?? 1 });
      continue;
    }
    const mine = ws.filter((w) => w.voice === id), length = overlayLength(o);
    const s = Math.min(...mine.map((w) => w.s)), e = Math.max(...mine.map((w) => w.e)), end = o.start + length;
    let target = id;
    if (e < end - EDGE) await run('split_overlay', { id: target, at: r3(e) }); // the part after the words keeps its sound
    if (s > o.start + EDGE) {
      const r = await run('split_overlay', { id: target, at: r3(s) });
      target = r?.created ?? r?.result?.created ?? target;
    }
    await run('update_audio_overlay', { id: target, gain: 0 });
  }
}
