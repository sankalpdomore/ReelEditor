// A message to the chat's Claude and its turn (Phase 5; server/chat.ts runs Claude): what Claude says goes into the chat
// tab it was sent from as its reply, each tool it calls as a step row (Read paragraph 3, Cut range 0:12 to 0:14 and the
// rest, named as the Mac app's chat names them), and while it works the transcript shows what it is on (agentFocus,
// claudeWorking: the Karaoke look) and the chat its working line. Stop interrupts the turn and keeps the conversation.
import { useStore } from './store';
import { addRowsTo, useChats, timeNow, projectOf, showChatsFor, type ChatRow, type ToolIcon } from './chats';
import { timecode } from './time';

const tc = (x: number) => timecode(x).split('.')[0];
const timecodeShort = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const num = (i: Record<string, unknown>, k: string) => (typeof i[k] === 'number' ? (i[k] as number) : undefined);

/** A tool call as a step: its name in words, its icon and what it worked on (DirectChat.detail in the Mac app). */
export function toolStep(tool: string, i: Record<string, unknown>): { icon: ToolIcon; name: string; detail?: string } {
  const named: Record<string, [ToolIcon, string]> = {
    get_words: ['read', 'Read words'], get_paragraphs: ['read', 'Read paragraphs'], get_project: ['read', 'Read the reel'], get_timeline: ['read', 'Read the timeline'],
    get_rules: ['rules', 'Read rule books'], check_rules: ['rules', 'Check the rules'], audit_audio: ['audit', 'Audit the sound'],
    cut_range: ['cut', 'Cut'], delete_words: ['cut', 'Cut words'], restore_range: ['cut', 'Bring back'], restore_words: ['cut', 'Bring back words'],
    approve_cuts: ['approve', 'Approve cuts'], set_caption_style: ['caption', 'Caption style'], edit_caption: ['caption', 'Edit caption'],
    highlight_caption_words: ['caption', 'Highlight words'], set_focus: ['step', 'Working on'], reduce_echo: ['audit', 'Reduce echo'], mute_range: ['cut', 'Mute'], set_caption_source: ['caption', 'Caption source'], set_layer_volume: ['audit', 'Layer volume'],
    set_split_screen: ['step', 'Split screen'], update_split_screen: ['step', 'Change the split'], remove_split_screen: ['step', 'Remove the split'], add_floating_window: ['step', 'Floating window'],
    update_floating_window: ['step', 'Change the window'], remove_floating_window: ['step', 'Remove the window'], convert_window_layout: ['step', 'Change the layout'], list_windows: ['read', 'Read the windows'],
  };
  const [icon, name] = named[tool] ?? ['step', tool.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())];
  let detail: string | undefined;
  if (tool === 'cut_range' || tool === 'restore_range') {
    const r = Array.isArray(i.ranges) ? (i.ranges as { start?: number; end?: number }[]) : null;
    if (r?.length) detail = `${r.length} ${r.length === 1 ? 'cut' : 'cuts'}, ${tc(Math.min(...r.map((x) => x.start ?? 0)))} to ${tc(Math.max(...r.map((x) => x.end ?? 0)))}`;
    else if (num(i, 'start') !== undefined && num(i, 'end') !== undefined) detail = `${tc(num(i, 'start')!)} to ${tc(num(i, 'end')!)}`;
  } else if (tool === 'delete_words' || tool === 'restore_words') {
    const ix = Array.isArray(i.indexes) ? (i.indexes as number[]) : null;
    if (ix?.length) detail = ix.length === 1 ? `word ${ix[0]}` : `${ix.length} words, ${ix[0]} to ${ix[ix.length - 1]}`;
  } else if (tool === 'get_words') {
    if (num(i, 'paragraph') !== undefined) return { icon, name: `Read paragraph ${num(i, 'paragraph')! + 1}` };
    if (typeof i.overlay === 'string') detail = `voice layer ${i.overlay}`;
    else if (num(i, 'from') !== undefined) detail = `from ${tc(num(i, 'from')!)}`;
  } else if (tool === 'audit_audio') detail = num(i, 'from') !== undefined || num(i, 'to') !== undefined ? `${tc(num(i, 'from') ?? 0)} to ${num(i, 'to') !== undefined ? tc(num(i, 'to')!) : 'the end'}` : 'the whole reel';
  else if (tool === 'set_focus' && typeof i.action === 'string') detail = i.action;
  else if (tool === 'mute_range' && num(i, 'start') !== undefined) detail = `${i.muted === false ? 'unmute ' : ''}${tc(num(i, 'start')!)} to ${tc(num(i, 'end') ?? 0)}`;
  else if (tool === 'set_caption_source' && typeof i.mode === 'string') detail = i.layer ? `${i.mode}, ${i.layer}` : i.mode;
  else if (tool === 'set_split_screen' || tool === 'add_floating_window') detail = `${typeof i.start === 'number' ? timecodeShort(i.start) : '0:00'} to ${typeof i.end === 'number' ? timecodeShort(i.end) : 'its end'}`;
  else if (tool === 'convert_window_layout') detail = String(i.to ?? '');
  else if (tool === 'set_layer_volume') detail = `${typeof i.layer === 'string' ? i.layer : i.all ? 'all voice layers' : Array.isArray(i.ids) ? `${i.ids.length} pieces` : ''}${typeof i.gain === 'number' ? ` to ${Math.round(i.gain * 100)}%` : typeof i.scale === 'number' ? ` times ${i.scale}` : ''}`;
  else if (tool === 'reduce_echo' && typeof i.id === 'string') detail = `${i.level ?? ''} on voice layer ${i.id}`;
  else if (typeof i.text === 'string') detail = `"${i.text.slice(0, 40)}"`;
  return { icon, name, detail };
}

/** The conversation's one ongoing turn, so Stop can end it. */
let running: { tab: string; abort: AbortController } | null = null;
export const turnRunning = () => running;

/** Sends a message from a chat tab and follows Claude's turn to its end. */
export async function runTurn(tab: string, sent: string, opts: { account: string | null; model: string; effort: string }) {
  // the chat's own project, whatever is in front now (a message scheduled before he changed tabs stays with its chat)
  const project = (() => { const c = useChats.getState().tabs.find((t) => t.id === tab); return c ? projectOf(c) : useStore.getState().front; })();
  const abort = new AbortController();
  running = { tab, abort };
  useStore.setState({ claudeWorking: true, workingChat: tab, reviewed: [], reviewStarted: false });
  useChats.setState({ busy: tab });
  let reply: { id: string | null; at: number } | null = null; // the parts of one answer join into one bubble
  const add = (r: ChatRow) => addRowsTo(tab, [r]);
  // While Claude works the transcript always shows the audit look: what the engine's tools say they are on when they
  // say it (get_words, audit_audio, cuts), else the whole reel under what Claude did last, so a turn that only reads the
  // reel or thinks still shows it working (Sankalp, 7 Dec 2026)
  let lastStep = 'Reading the reel';
  // open_in_app from the chat opens the reel in a tab here once the turn ends (the engine itself opens nothing in the chat,
  // REEL_EDITOR_NO_OPEN; Sankalp, 9 Dec 2026)
  let openAfter: string | null = null;
  const whole = () => {
    const p = useStore.getState().project;
    if (p && p.project === project) useStore.getState().setFocus({ action: lastStep, start: 0, end: p.editDuration });
  };
  whole();
  try {
    const res = await fetch('/api/chat/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: abort.signal,
      body: JSON.stringify({ tab, text: sent, project, ...opts }) });
    if (!res.ok || !res.body) throw new Error(`The chat answered ${res.status}`);
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        let o: any;
        try { o = JSON.parse(line); } catch { continue; }
        if (o.type === 'text') {
          const rows = useChats.getState().tabs.find((t) => t.id === tab)?.rows ?? [];
          if (reply && o.id && reply.id === o.id && rows.length - 1 === reply.at && rows[reply.at]?.kind === 'claude') {
            useChats.setState((s) => ({ tabs: s.tabs.map((t) => (t.id === tab ? { ...t, rows: t.rows.map((r, k) => (k === reply!.at && r.kind === 'claude' ? { ...r, text: r.text + '\n\n' + o.text } : r)) } : t)) }));
          } else {
            add({ kind: 'claude', text: o.text, t: timeNow() });
            reply = { id: o.id ?? null, at: rows.length };
          }
        } else if (o.type === 'tool') {
          if (o.tool === 'open_in_app') {
            const i = o.input ?? {};
            const name = typeof i.project === 'string' && i.project ? i.project : typeof i.path === 'string' ? (i.path.split('/').pop() ?? '').replace(/\.reel\.json$/, '') : '';
            if (name) openAfter = name;
          }
          const step = toolStep(o.tool, o.input ?? {});
          add({ kind: 'tool', ...step, t: timeNow() });
          reply = null;
          lastStep = step.name.startsWith('Read') ? 'Reading the reel' : step.name;
          if (!useStore.getState().agentFocus || useStore.getState().agentFocus?.end === useStore.getState().project?.editDuration) whole();
        } else if (o.type === 'focus') {
          if (useStore.getState().project?.project === project) { if (o.focus) useStore.getState().setFocus(o.focus); else whole(); }
        } else if (o.type === 'done') {
          const secs = ((o.ms ?? 0) / 1000).toFixed(1), steps = `${o.steps ?? 0} ${o.steps === 1 ? 'step' : 'steps'}`;
          if (o.stopped) add({ kind: 'done', text: `Stopped by you after ${secs}s · ${steps}`, t: timeNow() });
          else if (o.ok) add({ kind: 'done', text: `Done in ${secs}s · ${steps}`, t: timeNow() });
          if (o.error && !(o.stopped && o.ok)) add({ kind: 'claude', text: o.error, t: timeNow() });
        }
      }
    }
  } catch (e) {
    if ((e as Error).name !== 'AbortError') add({ kind: 'claude', text: `The chat could not reach Claude: ${(e as Error).message}`, t: timeNow() });
  } finally {
    if (running?.abort === abort) running = null;
    useStore.setState({ claudeWorking: false, workingChat: null, agentFocus: null });
    if (openAfter && useStore.getState().front !== openAfter) void useStore.getState().open(openAfter);
    useChats.setState({ busy: null });
  }
}

/** Stop: Claude is asked to interrupt its turn; the conversation stays for the next message. */
export async function stopTurn() {
  if (!running) return;
  await fetch('/api/chat/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tab: running.tab }) }).catch(() => null);
}

// The scheduled messages (lib/chats.ts queue, Sankalp, 7 Dec 2026): when no turn runs, the oldest goes, its row added
// to its chat as it goes, so they run one at a time in the order they were written. Stop ends the turn, and the next
// one goes up and runs.
function sendNext() {
  const s = useChats.getState();
  if (s.busy || running) return;
  const q = s.queue.find((x) => s.tabs.some((t) => t.id === x.tabId));
  if (!q) return;
  useChats.setState({ queue: s.queue.filter((x) => x.id !== q.id) });
  addRowsTo(q.tabId, [{ kind: 'you', text: q.text, refs: q.refs.length ? q.refs : undefined, sent: q.sent, t: timeNow() }]);
  void runTurn(q.tabId, q.sent, { account: q.account, model: q.model, effort: q.effort });
}
useChats.subscribe((s, prev) => { if ((!s.busy && prev.busy) || (s.queue !== prev.queue && !s.busy)) setTimeout(sendNext, 0); });
setTimeout(sendNext, 0); // a queue kept from before a reload

// The chat panel follows the project in front: its own chats only (lib/chats.ts showChatsFor).
showChatsFor(useStore.getState().front);
useStore.subscribe((s, prev) => { if (s.front !== prev.front) showChatsFor(s.front); });
