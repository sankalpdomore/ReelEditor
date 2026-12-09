// Chat tabs, as Canvas Studio has them (DesignApp/MacApp/src/claude/tabStore.ts; Sankalp, 6 Dec 2026): each tab is one
// conversation, with the Claude account it runs on, and the open tabs and the selected one last between launches
// (localStorage). New chat opens an empty one. Closing a tab drops its conversation; closing the last one leaves a new,
// empty chat. A reel's chat from the Mac app (<name>-chat-history.json) can be opened in a tab of its own. A message
// runs a turn of Claude's (lib/agent.ts, server/chat.ts), its reply and steps added to the tab it was sent from.
// Every chat belongs to one project (Sankalp, 9 Dec 2026: "the chat should be associated with the project, another
// project can't run on same chat or it'll confuse the agent"): the chat panel shows the chats of the project in front
// only, and the one last open for it; a project with none starts a new, empty one; a new chat (the plus) is for the
// same project. Its turns always run on its project, whatever is in front (server/chat.ts keeps it to that project).
// The chats of the Open a reel screen (project null) are for finding and starting a reel; chats from before chats had a
// project (the Sample chat) stay there, a Mac app chat goes with its reel.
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
  project?: string | null; // the project it belongs to, null for the Open a reel screen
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
  tabs: ChatTab[]; // every chat, of every project
  activeId: string; // the open chat, one of scope's
  scope: string | null; // the project whose chats the panel shows: the one in front (lib/agent.ts keeps it so)
  activeBy: Record<string, string>; // the chat last open for each project ('' for the Open a reel screen)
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

const scopeKey = (p: string | null | undefined) => p ?? '';
/** The project a chat belongs to. A chat from before chats had one goes with its Mac app reel, or with the reel all its
 *  messages were sent on (each message carries what was on screen, the project in front among it); one sent on more
 *  than one reel, or on none (the Sample chat), stays on the Open a reel screen. */
export const projectOf = (t: ChatTab): string | null => (t.project !== undefined ? t.project : t.from ?? usedOn(t));
function usedOn(t: ChatTab): string | null {
  const seen = new Set<string | null>();
  for (const r of t.rows) {
    if (r.kind !== 'you' || !r.sent?.startsWith('[On screen: ')) continue;
    try { seen.add(JSON.parse(r.sent.slice(12, r.sent.indexOf('}]\n') + 1)).project ?? null); } catch { /* not readable */ }
  }
  return seen.size === 1 ? [...seen][0] : null;
}

function load(): Pick<State, 'tabs' | 'activeId' | 'activeBy'> {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && Array.isArray(s.tabs) && s.tabs.length) {
      // a chat with no project yet (or saved without one before this check) is checked again against its messages
      const tabs: ChatTab[] = s.tabs.map((t: ChatTab) => ({ ...t, project: t.project ?? projectOf({ ...t, project: undefined }) }));
      return { tabs, activeId: tabs.some((t) => t.id === s.activeId) ? s.activeId : tabs[0].id, activeBy: s.activeBy && typeof s.activeBy === 'object' ? s.activeBy : {} };
    }
  } catch { /* start again */ }
  const first: ChatTab = { id: newId(), name: 'Sample chat', accountId: null, rows: SAMPLE, project: null };
  return { tabs: [first], activeId: first.id, activeBy: {} };
}

export const useChats = create<State>(() => ({ ...load(), scope: null, fresh: 0, busy: null, queue: loadQueue() }));
useChats.subscribe((s, prev) => {
  if (s.queue !== prev.queue) try { localStorage.setItem(QKEY, JSON.stringify(s.queue)); } catch { /* full */ }
  if (s.tabs === prev.tabs && s.activeId === prev.activeId && s.activeBy === prev.activeBy) return;
  try { localStorage.setItem(KEY, JSON.stringify({ tabs: s.tabs, activeId: s.activeId, activeBy: s.activeBy })); } catch { /* full */ }
});

/** The open chat: one of the chats of the project in front. */
export const activeChat = (s: State) => s.tabs.find((t) => t.id === s.activeId) ?? s.tabs.find((t) => projectOf(t) === s.scope) ?? s.tabs[0];
/** The chats of one project, in the order they were opened. */
export const chatsOf = (s: State, project: string | null) => s.tabs.filter((t) => projectOf(t) === project);

/** The project in front changed: the panel shows its chats, the one last open for it, or a new, empty one when it has
 *  none. Called by lib/agent.ts whenever the reel in front changes. */
export function showChatsFor(project: string | null) {
  const s = useChats.getState();
  if (s.scope === project && s.tabs.some((t) => t.id === s.activeId && projectOf(t) === project)) return;
  const mine = chatsOf(s, project);
  const remembered = s.activeBy[scopeKey(project)];
  const pick = mine.find((t) => t.id === remembered) ?? mine[mine.length - 1];
  if (pick) { useChats.setState({ scope: project, activeId: pick.id, activeBy: { ...s.activeBy, [scopeKey(project)]: pick.id } }); return; }
  const t: ChatTab = { id: newId(), name: null, accountId: activeChat(s)?.accountId ?? null, rows: [], project };
  useChats.setState({ scope: project, tabs: [...s.tabs, t], activeId: t.id, activeBy: { ...s.activeBy, [scopeKey(project)]: t.id } });
}

/** A tab's name: the one given, else its first message, else New chat. */
export function chatLabel(t: ChatTab): string {
  if (t.name) return t.name;
  const first = t.rows.find((r) => r.kind === 'you');
  return first ? first.text.slice(0, 40) : 'New chat';
}

/** New chat: an empty conversation in a new tab, on the account of the tab open now. */
export function newChat() {
  const s = useChats.getState();
  const t: ChatTab = { id: newId(), name: null, accountId: activeChat(s)?.accountId ?? null, rows: [], project: s.scope };
  useChats.setState({ tabs: [...s.tabs, t], activeId: t.id, activeBy: { ...s.activeBy, [scopeKey(s.scope)]: t.id }, fresh: s.fresh + 1 });
}

/** Opens one of the project's own chats (a chat of another project is never opened here). */
export function switchChat(id: string) {
  const s = useChats.getState();
  if (!s.tabs.some((t) => t.id === id && projectOf(t) === s.scope)) return;
  useChats.setState({ activeId: id, activeBy: { ...s.activeBy, [scopeKey(s.scope)]: id } });
}

export function closeChat(id: string) {
  const s = useChats.getState();
  const k = s.tabs.findIndex((t) => t.id === id);
  if (k < 0) return;
  // its Claude ends with it (server/chat.ts)
  void fetch('/api/chat/close', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tab: id }) }).catch(() => null);
  const tabs = s.tabs.filter((t) => t.id !== id);
  // and what was scheduled in it
  if (s.queue.some((q) => q.tabId === id)) useChats.setState({ queue: s.queue.filter((q) => q.tabId !== id) });
  // the project's next chat opens, or a new one when that was its last
  const project = projectOf(s.tabs[k]);
  if (s.activeId !== id) { useChats.setState({ tabs }); return; }
  const mine = s.tabs.filter((t) => projectOf(t) === project);
  const at = mine.findIndex((t) => t.id === id);
  const rest = mine.filter((t) => t.id !== id);
  if (!rest.length) {
    const t: ChatTab = { id: newId(), name: null, accountId: s.tabs[k].accountId, rows: [], project };
    useChats.setState({ tabs: [...tabs, t], activeId: t.id, activeBy: { ...s.activeBy, [scopeKey(project)]: t.id }, fresh: s.fresh + 1 });
    return;
  }
  const next = rest[Math.min(at, rest.length - 1)].id;
  useChats.setState({ tabs, activeId: next, activeBy: { ...s.activeBy, [scopeKey(project)]: next } });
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
  const there = s.tabs.find((t) => t.name === name && projectOf(t) === s.scope);
  if (there) { useChats.setState({ tabs: s.tabs.map((t) => (t.id === there.id ? { ...t, rows: [] } : t)), activeId: there.id }); return there.id; }
  const t: ChatTab = { id: newId(), name, accountId: activeChat(s)?.accountId ?? null, rows: [], project: s.scope };
  useChats.setState({ tabs: [...s.tabs, t], activeId: t.id });
  return t.id;
}

/** A reel's chat from the Mac app, in a tab of its own (or the tab it is already in). Its times count from 2001, as
 *  Swift's do. Claude's tool steps show as steps, the rule books sent with a request as a quiet line. */
export function openMacChat(project: string, title: string, messages: { role: string; text: string; t: number }[]) {
  const s = useChats.getState();
  const there = s.tabs.find((t) => t.from === project);
  if (there) { switchChat(there.id); return; }
  const at = (t: number) => timeNow(new Date((t + 978307200) * 1000));
  const rows: ChatRow[] = messages.filter((m) => m.text).map((m): ChatRow => {
    if (m.role === 'you') return { kind: 'you', text: m.text, t: at(m.t) };
    if (m.role === 'activity') return { kind: 'tool', icon: 'step', name: m.text.replace(/^\w/, (c) => c.toUpperCase()), t: at(m.t) };
    if (m.role === 'rules') return { kind: 'done', text: m.text, t: at(m.t) };
    return { kind: 'claude', text: m.text, t: at(m.t) };
  });
  const t: ChatTab = { id: newId(), name: `${title}, Mac app`, accountId: activeChat(s)?.accountId ?? null, rows, from: project, project };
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
