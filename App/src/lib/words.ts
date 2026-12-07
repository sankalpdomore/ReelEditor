// Every word of the reel's script in one list, as the Mac app's EditorModel keeps them (Sankalp, 7 Dec 2026: a word in
// a clip from another video could not be selected). A word of the reel's own video is known by its index in
// project.words; the words of the other videos (get_words, edit seconds) follow them, numbered on from the last of them
// in the order their paragraphs play. A selection holds these ids. Words of the other videos have no index for
// delete_words, so a selection with any of them is cut and brought back by its times (cut_range, restore_range), as in
// the Mac app's cutSelection and restoreSelection. Mute silences the selected words' sound without cutting them
// (mute_range, by their times, any video's words alike); a muted word is one whose middle is in a muted stretch.
import type { Paragraph, Project } from './types';
import { editToOutput } from './time';

export type AnyWord = { id: number; w: string; s: number; e: number; cut: boolean; muted: boolean; extra: boolean; pos: number };
export type WordList = { list: AnyWord[]; byId: Map<number, AnyWord>; extraStart: Map<number, number>; mainCount: number };

const memo = new WeakMap<Project, { paragraphs: Paragraph[]; out: WordList }>();

/** The script's words in the order they show, with the id each other video's word goes by. */
export function allWords(p: Project, paragraphs: Paragraph[]): WordList {
  const hit = memo.get(p);
  if (hit && hit.paragraphs === paragraphs) return hit.out;
  const main = p.words ?? [], list: AnyWord[] = [], extraStart = new Map<number, number>(), seen = new Set<number>();
  let next = main.length;
  const add = (w: Omit<AnyWord, 'pos' | 'muted'>) => list.push({ ...w, muted: !w.cut && isMuted(p, w.s, w.e), pos: list.length });
  for (const g of paragraphs) {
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
  }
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
type Run = (tool: string, args: Record<string, unknown>) => Promise<unknown>;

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
  // and their sound, when it was muted (Shift Delete unmutes as it uncuts)
  if (ws.some((w) => w.muted)) await run('mute_range', { start: r3(span[0]), end: r3(span[1]), muted: false });
}

/** Mutes the selected words' sound without cutting them, or brings it back (muted false): one mute_range over their span. */
export async function muteWords(run: Run, p: Project, paragraphs: Paragraph[], ids: number[], muted: boolean) {
  const span = wordsSpan(selectedWords(p, paragraphs, ids));
  if (span) await run('mute_range', { start: r3(span[0]), end: r3(span[1]), muted });
}
