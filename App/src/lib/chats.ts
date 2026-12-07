// Chat tabs, as Canvas Studio has them (DesignApp/MacApp/src/claude/tabStore.ts; Sankalp, 6 Dec 2026): each tab is one
// conversation, with the Claude account it runs on, and the open tabs and the selected one last between launches
// (localStorage). New chat opens an empty one. Closing a tab drops its conversation; closing the last one leaves a new,
// empty chat. A reel's chat from the Mac app (<name>-chat-history.json) can be opened in a tab of its own. A message
// runs a turn of Claude's (lib/agent.ts, server/chat.ts), its reply and steps added to the tab it was sent from.
// A message written while Claude works waits in the queue (Sankalp, 7 Dec 2026, as Canvas Studio's chat): each keeps its
// chips and what was on screen when it was written, and the first one goes when the turn ends or is stopped.
import { create } from 'zustand';

export type ToolIcon = 'read' | 'cut' | 'approve' | 'caption' | 'step' | 'audit' | 'rules';
export type ChatRow =
  | { kind: 'you'; text: string; t: string; refs?: string[]; sent?: string } // refs: the chips' labels; sent: the message with their words, as Claude gets it
  | { kind: 'tool'; icon: ToolIcon; name: string; detail?: string; t: string }
  | { kind: 'claude'; text: string; t: string }
  | { kind: 'done'; text: string; t: string };

export type ChatTab = {
  id: string;
  name: string | null; // given to it, else its first message names it
  accountId: string | null; // the Claude account (a config folder) it runs on; null for the first one on the list
  rows: ChatRow[];
  from?: string; // the reel whose Mac app chat it shows
};

const SAMPLE: ChatRow[] = [
  { kind: 'you', text: 'Tighten the hook: cut the filler at the start and keep it under three seconds.', t: '10:42 AM' },
  { kind: 'tool', icon: 'read', name: 'Read paragraph', detail: 'So here is the thing about job leads', t: '10:42 AM' },
  { kind: 'tool', icon: 'cut', name: 'Cut words', detail: 'So here is the', t: '10:42 AM' },
  { kind: 'tool', icon: 'approve', name: 'Approve cuts', detail: '1 cut, 0.9 s', t: '10:42 AM' },
  { kind: 'claude', text: 'The hook now opens on "thing about job leads", 0.9 s shorter. The next sentence still runs on, so I left it for you to decide.', t: '10:43 AM' },
  { kind: 'done', text: 'Done in 14.2s · 3 steps', t: '10:43 AM' },
  { kind: 'you', text: 'Good. Make the captions bigger in the hook only.', t: '10:44 AM' },
  { kind: 'tool', icon: 'caption', name: 'Caption style', detail: 'size 120% from 0:00 to 0:03', t: '10:44 AM' },
  { kind: 'claude', text: 'The captions in the first three seconds are now 20% bigger. The rest of the reel keeps its size.', t: '10:44 AM' },
  { kind: 'done', text: 'Done in 6.8s · 1 step', t: '10:44 AM' },
];

const KEY = 're.chatTabs';
const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const timeNow = (d = new Date()) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

type State = {
  tabs: ChatTab[];
  activeId: string;
  fresh: number; // goes up on New chat, so the message box takes the keyboard
  busy: string | null; // the tab whose message Claude is working on
  queue: QueuedMessage[]; // the messages scheduled to go when Claude finishes, oldest first, kept across a reload
};

/** A message scheduled while Claude works: its words, its chips' labels, the message as Claude gets it (with what was on
 *  screen and the chips' words) and the account, model and effort it was written with. */
export type QueuedMessage = { id: number; tabId: string; text: string; refs: string[]; sent: string; account: string | null; model: string; effort: string };

const QKEY = 're.chatQueue';
function loadQueue(): QueuedMessage[] {
  try { const q = JSON.parse(localStorage.getItem(QKEY) ?? '[]'); return Array.isArray(q) ? q : []; } catch { return []; }
}

function load(): Pick<State, 'tabs' | 'activeId'> {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && Array.isArray(s.tabs) && s.tabs.length) return { tabs: s.tabs, activeId: s.tabs.some((t: ChatTab) => t.id === s.activeId) ? s.activeId : s.tabs[0].id };
  } catch { /* start again */ }
  const first: ChatTab = { id: newId(), name: 'Sample chat', accountId: null, rows: SAMPLE };
  return { tabs: [first], activeId: first.id };
}

export const useChats = create<State>(() => ({ ...load(), fresh: 0, busy: null, queue: loadQueue() }));
useChats.subscribe((s, prev) => {
  if (s.queue !== prev.queue) try { localStorage.setItem(QKEY, JSON.stringify(s.queue)); } catch { /* full */ }
  if (s.tabs === prev.tabs && s.activeId === prev.activeId) return;
  try { localStorage.setItem(KEY, JSON.stringify({ tabs: s.tabs, activeId: s.activeId })); } catch { /* full */ }
});

export const activeChat = (s: State) => s.tabs.find((t) => t.id === s.activeId) ?? s.tabs[0];

/** A tab's name: the one given, else its first message, else New chat. */
export function chatLabel(t: ChatTab): string {
  if (t.name) return t.name;
  const first = t.rows.find((r) => r.kind === 'you');
  return first ? first.text.slice(0, 40) : 'New chat';
}

/** New chat: an empty conversation in a new tab, on the account of the tab open now. */
export function newChat() {
  const s = useChats.getState();
  const t: ChatTab = { id: newId(), name: null, accountId: activeChat(s)?.accountId ?? null, rows: [] };
  useChats.setState({ tabs: [...s.tabs, t], activeId: t.id, fresh: s.fresh + 1 });
}

export function switchChat(id: string) { useChats.setState({ activeId: id }); }

export function closeChat(id: string) {
  const s = useChats.getState();
  const k = s.tabs.findIndex((t) => t.id === id);
  if (k < 0) return;
  // its Claude ends with it (server/chat.ts)
  void fetch('/api/chat/close', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tab: id }) }).catch(() => null);
  const tabs = s.tabs.filter((t) => t.id !== id);
  // and what was scheduled in it
  if (s.queue.some((q) => q.tabId === id)) useChats.setState({ queue: s.queue.filter((q) => q.tabId !== id) });
  if (!tabs.length) {
    const t: ChatTab = { id: newId(), name: null, accountId: s.tabs[k].accountId, rows: [] };
    useChats.setState({ tabs: [t], activeId: t.id, fresh: s.fresh + 1 });
    return;
  }
  const activeId = s.activeId === id ? tabs[Math.min(k, tabs.length - 1)].id : s.activeId;
  useChats.setState({ tabs, activeId });
}

export function setChatAccount(accountId: string) {
  useChats.setState((s) => ({ tabs: s.tabs.map((t) => (t.id === s.activeId ? { ...t, accountId } : t)) }));
}

export function addRows(rows: ChatRow[]) {
  useChats.setState((s) => ({ tabs: s.tabs.map((t) => (t.id === s.activeId ? { ...t, rows: [...t.rows, ...rows] } : t)) }));
}

/** Rows added to one chat tab, whichever is open now (Claude's steps go to the chat it works from). */
export function addRowsTo(id: string, rows: ChatRow[]) {
  useChats.setState((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, rows: [...t.rows, ...rows] } : t)) }));
}

/** A chat tab by name, opened and emptied, or made: the dev simulations write their conversation there, so a run
 *  again starts it over and never adds to a real chat. */
export function chatNamed(name: string): string {
  const s = useChats.getState();
  const there = s.tabs.find((t) => t.name === name);
  if (there) { useChats.setState({ tabs: s.tabs.map((t) => (t.id === there.id ? { ...t, rows: [] } : t)), activeId: there.id }); return there.id; }
  const t: ChatTab = { id: newId(), name, accountId: activeChat(s)?.accountId ?? null, rows: [] };
  useChats.setState({ tabs: [...s.tabs, t], activeId: t.id });
  return t.id;
}

/** A reel's chat from the Mac app, in a tab of its own (or the tab it is already in). Its times count from 2001, as
 *  Swift's do. Claude's tool steps show as steps, the rule books sent with a request as a quiet line. */
export function openMacChat(project: string, title: string, messages: { role: string; text: string; t: number }[]) {
  const s = useChats.getState();
  const there = s.tabs.find((t) => t.from === project);
  if (there) { useChats.setState({ activeId: there.id }); return; }
  const at = (t: number) => timeNow(new Date((t + 978307200) * 1000));
  const rows: ChatRow[] = messages.filter((m) => m.text).map((m): ChatRow => {
    if (m.role === 'you') return { kind: 'you', text: m.text, t: at(m.t) };
    if (m.role === 'activity') return { kind: 'tool', icon: 'step', name: m.text.replace(/^\w/, (c) => c.toUpperCase()), t: at(m.t) };
    if (m.role === 'rules') return { kind: 'done', text: m.text, t: at(m.t) };
    return { kind: 'claude', text: m.text, t: at(m.t) };
  });
  const t: ChatTab = { id: newId(), name: `${title}, Mac app`, accountId: activeChat(s)?.accountId ?? null, rows, from: project };
  useChats.setState({ tabs: [...s.tabs, t], activeId: t.id });
}

/** Schedules a message to go when Claude finishes (lib/agent.ts sends them, one at a time). */
export function queueMessage(q: Omit<QueuedMessage, 'id'>) {
  useChats.setState((s) => ({ queue: [...s.queue, { ...q, id: Date.now() + Math.random() }] }));
}

/** Takes a scheduled message off the queue without sending it. */
export function unqueueMessage(id: number) {
  useChats.setState((s) => ({ queue: s.queue.filter((q) => q.id !== id) }));
}
