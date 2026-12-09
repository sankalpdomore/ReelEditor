// Chat with Claude, the panel on the right as the Mac app has it (ChatPanel.swift): the account, model and effort, the
// project's rule books, the conversation with Claude's tool steps, what this chat has used, and the message box.
// A message runs a turn of Claude's on the reel in front (lib/agent.ts, server/chat.ts), sent with what is on screen and
// the chips; while it works the send button is Stop, and with words in the box a clock that schedules the message to go
// when Claude finishes (lib/chats.ts queue): the scheduled ones show as cards above the box, each with an X.
import { ChatText } from '../ui/ChatText';
import { useEffect, useRef, useState } from 'react';
import { ChatCircleText, X, CaretDown, BookOpenText, ArrowsClockwise, FolderOpen, Paperclip,
  ArrowUp, Stop, Scissors, MagnifyingGlass, Check, SealCheck, User, CheckCircle, TextAa, Wrench, Waveform, CircleNotch, FilmStrip, ArrowsHorizontal, ClosedCaptioning, Clock, Quotes } from '@phosphor-icons/react';
import { useStore, focusLabel } from '../lib/store';
import { ListenWave } from './Transcript';
import { UsageCard } from './UsageCard';
import { ChatTabs } from './ChatTabs';
import { getAccounts, type ClaudeAccount } from '../lib/api';
import { AgentLogo } from '../ui/AgentLogos';
import { useChats, activeChat, addRows, setChatAccount, timeNow, queueMessage, unqueueMessage, projectOf, type ToolIcon } from '../lib/chats';
import { useAsk, dropRef, withContext, screenContext, askClaude, quoteRef, type ChatRef } from '../lib/context';
import { runTurn, stopTurn } from '../lib/agent';

// The conversation as Canvas Studio's chat timeline draws it (DesignApp/MacApp/src/claude/Timeline.tsx): your
// messages as bubbles on the right with your icon, then each of Claude's steps as a row on a rail (icon, name, detail,
// time), Claude's reply in a bordered bubble with its mark, and a Done row. Each chat tab holds its own (lib/chats.ts).
const ICONS: Record<ToolIcon, React.ReactNode> = {
  read: <MagnifyingGlass size={12} weight="bold" />, cut: <Scissors size={12} weight="bold" />, approve: <Check size={12} weight="bold" />,
  caption: <TextAa size={12} weight="bold" />, step: <Wrench size={12} weight="bold" />,
  audit: <Waveform size={12} weight="bold" />, rules: <BookOpenText size={12} weight="bold" />,
};

/** One row on the rail: the line above and below the icon (not above the first row after a message of yours, not
 *  below the last), the content, and the time on the right. Every first line is 20px tall, as in Canvas Studio. */
function TLRow({ first, last, mark, time, markTop = 0, children }: { first: boolean; last: boolean; mark: React.ReactNode; time?: string; markTop?: number; children: React.ReactNode }) {
  const mid = markTop + 10;
  return (
    <div className="ctl-row">
      <div className="ctl-mark">
        {!first && <span className="ctl-line" style={{ top: 0, height: mid }} />}
        {!last && <span className="ctl-line" style={{ top: mid, bottom: 0 }} />}
        <span className="ctl-icon" style={{ marginTop: markTop }}>{mark}</span>
      </div>
      <div className="ctl-content">{children}</div>
      {time && <span className="ctl-time" style={{ marginTop: markTop }}>{time}</span>}
    </div>
  );
}

// Claude's models by their full names and API ids, the Claude 5 family (Sankalp, 5 Dec 2026: spelled as Anthropic names
// them). Phase 5 passes the id to the agent.
const MODELS = [
  { value: 'claude-fable-5-2', label: 'Fable 5.2' }, { value: 'claude-opus-5-5', label: 'Opus 5.5' },
  { value: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }, { value: 'claude-haiku-5-5', label: 'Haiku 5.5' },
];
// In rising order, each with how many of the four bars it fills (Sankalp, 5 Dec 2026).
const EFFORTS = [{ value: 'low', label: 'Low', level: 1 }, { value: 'medium', label: 'Medium', level: 2 }, { value: 'high', label: 'High', level: 3 }, { value: 'max', label: 'Max', level: 4 }];

/** How hard Claude thinks as four bars rising left to right, as many filled as the effort's level. */
function EffortBars({ level }: { level: number }) {
  return <span className="effort-bars" aria-hidden="true">{[1, 2, 3, 4].map((k) => <i key={k} className={k <= level ? 'on' : ''} style={{ height: 3 + k * 2 }} />)}</span>;
}

/** The agent, the model and the effort in one button in the message box, the agent's logo then "Sonnet 5.5 / Medium",
 *  opening a menu with all three lists, as Canvas Studio's chat box has it (DesignApp ChatPanel.tsx, ModelEffortMenu;
 *  Sankalp, 5 Dec 2026). Agent lists Claude once for each account signed in on this Mac (6 Dec 2026), with its plan,
 *  and the one this chat tab runs on ticked; agents still to come are not listed. */
function ModelEffortMenu({ accounts, account, setAccount, model, effort, setModel, setEffort }: { accounts: ClaudeAccount[]; account: ClaudeAccount | null;
  setAccount: (id: string) => void; model: string; effort: string; setModel: (v: string) => void; setEffort: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('pointerdown', away, true); window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', esc, true); };
  }, [open]);
  const m = MODELS.find((x) => x.value === model)?.label ?? 'Sonnet 5.5', ef = EFFORTS.find((x) => x.value === effort)?.label ?? 'Medium';
  return (
    <div className="me-wrap" ref={ref}>
      <button className={'me-btn' + (open ? ' on' : '')} onClick={() => setOpen(!open)} title={`${account ? `Claude on ${account.email}` : 'Claude'}: its model and how hard it thinks`}><AgentLogo id="claude" size={12} />{m} / <EffortBars level={EFFORTS.find((x) => x.value === effort)?.level ?? 2} />{ef}<CaretDown size={11} weight="bold" /></button>
      {open && (
        <div className="me-menu">
          <div className="me-head">Agent</div>
          {accounts.length === 0 && <div className="me-item" aria-disabled="true"><span className="me-label"><AgentLogo id="claude" size={14} /><span className="me-agent">Claude, not signed in on this Mac</span></span></div>}
          {accounts.map((a) => ( /* only Claude for now; Codex, Gemini and Cursor come later */
            <button key={a.id} className={'me-item' + (a.id === account?.id ? ' on' : '')} onClick={() => { setAccount(a.id); setOpen(false); }}
              title={`Claude on ${a.email}${a.org ? `, ${a.org}` : ''}, signed in in ${a.dir}`}>
              <span className="me-label"><AgentLogo id="claude" size={14} /><span className="me-agent">{a.email}</span>{a.plan && <span className="me-plan">{a.plan}</span>}</span>
              {a.id === account?.id && <SealCheck size={14} weight="fill" />}
            </button>
          ))}
          <div className="me-sep" />
          <div className="me-head">Model</div>
          {MODELS.map((x) => <button key={x.value} className={'me-item' + (x.value === model ? ' on' : '')} onClick={() => setModel(x.value)}>{x.label}{x.value === model && <SealCheck size={14} weight="fill" />}</button>)}
          <div className="me-sep" />
          <div className="me-head">Effort</div>
          {EFFORTS.map((x) => (
            <button key={x.value} className={'me-item' + (x.value === effort ? ' on' : '')} onClick={() => setEffort(x.value)}>
              <span className="me-label"><EffortBars level={x.level} />{x.label}</span>{x.value === effort && <SealCheck size={14} weight="fill" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A selection put in the message box by Ask Claude: what it is, and a cross to take it out. */
function AskChip({ r }: { r: ChatRef }) {
  const Icon = r.kind === 'words' ? TextAa : r.kind === 'clip' ? FilmStrip : r.kind === 'range' ? ArrowsHorizontal : r.kind === 'captions' ? ClosedCaptioning : r.kind === 'quote' ? Quotes : Waveform;
  return (
    <span className="ask-chip" title={'Claude gets: ' + r.text}><Icon size={12} weight="bold" /><span className="ask-chip-label">{r.label}</span>
      <button onClick={() => dropRef(r.key)} title="Take it out"><X size={10} weight="bold" /></button>
    </span>
  );
}

export function Chat() {
  const { setSetting } = useStore();
  const inReel = useStore((s) => !!s.front); // on Open a reel there is no reel yet: the agent is asked to find one
  const tab = useChats(activeChat);
  const fresh = useChats((s) => s.fresh);
  const chatProject = projectOf(tab);
  const chatProjectTitle = useStore((s) => (chatProject && s.project?.project === chatProject ? s.project.projectTitle || chatProject : chatProject ?? 'Open a reel'));
  const msgs = tab.rows;
  const [draft, setDraft] = useState('');
  const [accounts, setAccounts] = useState<ClaudeAccount[]>([]);
  useEffect(() => { void getAccounts().then(setAccounts); }, []);
  const account = accounts.find((a) => a.id === tab.accountId) ?? accounts[0] ?? null;
  // the model and effort picked last, kept for the next launch
  const [model, setModelState] = useState(() => localStorage.getItem('chatModel') ?? 'claude-sonnet-5-5');
  const [effort, setEffortState] = useState(() => localStorage.getItem('chatEffort') ?? 'medium');
  const setModel = (v: string) => { setModelState(v); localStorage.setItem('chatModel', v); };
  const setEffort = (v: string) => { setEffortState(v); localStorage.setItem('chatEffort', v); };
  const busy = useChats((s) => s.busy); // a turn runs, from this tab or another
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // Text selected anywhere in the chat gets an Ask agent button just above it, which quotes it in the message box with
  // the message it is from (Sankalp, 9 Dec 2026). Drawn fixed at the selection, and kept with it as the list scrolls.
  const [quote, setQuote] = useState<{ text: string; x: number; y: number; from: 'agent' | 'you' | null; whole: string | null } | null>(null);
  useEffect(() => {
    const read = () => {
      const s = getSelection(), el = list.current;
      if (!s || s.isCollapsed || !s.rangeCount || !el) { setQuote(null); return; }
      const r = s.getRangeAt(0), text = s.toString().trim();
      const at = (n: Node | null) => (n instanceof Element ? n : n?.parentElement) ?? null;
      if (!text || !el.contains(r.commonAncestorContainer)) { setQuote(null); return; }
      const bubble = at(r.startContainer)?.closest('.ctl-bubble, .ctl-you-bubble') ?? null;
      const rect = r.getBoundingClientRect(), box = el.getBoundingClientRect();
      if (rect.bottom < box.top || rect.top > box.bottom) { setQuote(null); return; } // scrolled out of sight
      setQuote({ text, x: rect.left + rect.width / 2, y: Math.max(rect.top, box.top), from: bubble ? (bubble.classList.contains('ctl-you-bubble') ? 'you' : 'agent') : null, whole: (bubble as HTMLElement | null)?.innerText ?? null });
    };
    const el = list.current;
    document.addEventListener('selectionchange', read);
    el?.addEventListener('scroll', read);
    return () => { document.removeEventListener('selectionchange', read); el?.removeEventListener('scroll', read); };
  }, [tab.id]);
  // While Claude works from this chat, a last row with a spinner says what it is on, as the Mac app's chat does
  const working = useStore((s) => s.claudeWorking && s.workingChat === tab.id);
  const focus = useStore((s) => s.agentFocus);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [msgs, tab.id, working, focus]);
  // New chat: the message box is ready to type in
  useEffect(() => { if (fresh) box.current?.focus(); }, [fresh]);
  // What Ask Claude put in the message box (lib/context.ts): a chip each, sent with the message
  const refs = useAsk((s) => s.refs);
  useEffect(() => {
    const focus = () => setTimeout(() => box.current?.focus(), 0);
    window.addEventListener('ask-claude', focus);
    return () => window.removeEventListener('ask-claude', focus);
  }, []);

  // this tab's scheduled messages, oldest first
  const allQueue = useChats((s) => s.queue);
  const queue = allQueue.filter((q) => q.tabId === tab.id);
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    // what Claude gets: what is on screen, then the chips' words in front of the message
    const sent = `[On screen: ${screenContext()}]\n` + withContext(text, refs);
    const opts = { account: account?.id ?? null, model, effort };
    // while Claude works (here or in another chat), or with messages already waiting, it waits its turn
    if (busy || allQueue.length) queueMessage({ tabId: tab.id, text, refs: refs.map((r) => r.label), sent, ...opts });
    else {
      addRows([{ kind: 'you', text, refs: refs.map((r) => r.label), sent, t: timeNow() }]);
      void runTurn(tab.id, sent, opts);
    }
    setDraft('');
    useAsk.setState({ refs: [] });
  };

  return (
    <div className="zone chat">
      <div className="panel-head">
        <span className="panel-label"><ChatCircleText size={16} weight="bold" />Chat with agent</span>
        <span className="grow" />
        <span className="chat-status"><i />Connected</span>
        <button className="btn ghost icon sm" onClick={() => setSetting({ chat: false })} title="Close the chat"><X size={14} weight="bold" /></button>
      </div>

      {/* the project this chat belongs to: its chats are for this reel only (lib/chats.ts, Sankalp, 9 Dec 2026) */}
      <div className="chat-for" title={chatProject ? `These chats are for ${chatProject} only` : 'These chats are for finding and starting a reel'}>
        <FilmStrip size={12} weight="bold" /><span>{chatProject ? 'For' : 'On'}</span><b>{chatProjectTitle}</b>
      </div>
      <div className="chat-rules">
        {/* the rule books, a button beside them to pick another folder, and Open folder on the right (Sankalp, 5 Dec 2026) */}
        <span className="chat-rules-count"><BookOpenText size={14} weight="bold" />2 rule books</span>
        <button className="btn ghost icon sm" title="Change folder: pick another folder of rule books"><ArrowsClockwise size={14} weight="bold" /></button>
        <span className="grow" />
        <button className="btn ghost xs" title="Open the rule books folder in Finder"><FolderOpen size={14} weight="bold" />Open folder</button>
      </div>

      <ChatTabs />

      {quote && (
        <button className="btn sm ask-btn quote-ask" style={{ left: quote.x, top: quote.y }}
          onMouseDown={(e) => e.preventDefault()} // the selection stays while the button is pressed
          onClick={() => { askClaude(quoteRef(quote.text, quote.from, quote.whole)); getSelection()?.removeAllRanges(); setQuote(null); }}
          title="Quote this in the message box, with the message it is from, for the agent to work on"><ChatCircleText size={12} weight="bold" />Ask agent</button>
      )}
      <div className="chat-list" ref={list}>
        {msgs.length === 0 && (
          <div className="chat-empty">
            <ChatCircleText size={24} weight="bold" />
            <span>{inReel ? 'A new chat. Ask Claude to cut, trim, caption or check this reel.' : 'A new chat. Ask Claude to find a reel and open it, or to start one from a video.'}</span>
          </div>
        )}
        <div className="ctl">
          {msgs.map((r, k) => {
            const first = k === 0 || msgs[k - 1].kind === 'you';
            const last = k === msgs.length - 1 ? !working : msgs[k + 1].kind === 'you';
            if (r.kind === 'you') return (
              <div key={k} className="ctl-row">
                <div className="ctl-you">
                  <div className="ctl-you-line"><div className="ctl-you-bubble">{r.refs?.length ? <span className="ctl-you-refs">{r.refs.map((l, j) => <span key={j} className="ask-chip sent">{l}</span>)}</span> : null}{r.text}</div><span className="ctl-icon ctl-you-icon"><User size={12} weight="bold" /></span></div>
                  <span className="ctl-time ctl-under">{r.t}</span>
                </div>
              </div>
            );
            if (r.kind === 'tool') return (
              <TLRow key={k} first={first} last={last} time={r.t} mark={ICONS[r.icon] ?? ICONS.step}>
                <span className="ctl-tool"><span className="ctl-tool-name">{r.name}</span>{r.detail && <span className="ctl-faint ctl-detail">{r.detail}</span>}</span>
              </TLRow>
            );
            if (r.kind === 'claude') return (
              <TLRow key={k} first={first} last={last} markTop={8} mark={<AgentLogo id="claude" size={14} />} /* the agent that wrote the reply, by its logo */>
                <div className="ctl-claude"><div className="ctl-bubble"><ChatText text={r.text} /></div><span className="ctl-time ctl-under-left">{r.t}</span></div>
              </TLRow>
            );
            return (
              <TLRow key={k} first={first} last={last} time={r.t} mark={<CheckCircle size={12} weight="bold" className="ctl-done-mark" />}>
                <span className="ctl-faint ctl-one">{r.text}</span>
              </TLRow>
            );
          })}
          {working && (
            // the working line in the transcript's look (Option B): blue, its mark the spot's wave while Claude listens again
            <TLRow first={!msgs.length || msgs[msgs.length - 1].kind === 'you'} last
              mark={focus?.action.startsWith('Listening') ? <ListenWave /> : <CircleNotch size={12} weight="bold" className="spin ctl-working-mark" />}>
              <span className="ctl-faint ctl-working">{focus ? focusLabel(focus, true) : 'Claude is working'}</span>
            </TLRow>
          )}
        </div>
      </div>

      {/* the scheduled messages, as Canvas Studio's chat-queue: the first goes when Claude finishes, then the next */}
      {queue.length > 0 && (
        <div className="chat-queue">
          {queue.map((q, i) => (
            <div key={q.id} className="cq-item">
              <Clock size={12} weight="bold" className="cq-icon" />
              <div className="cq-text">
                <div className="cq-label">{i === 0 && allQueue[0]?.id === q.id ? 'Scheduled · sends when Claude finishes' : `Scheduled · ${allQueue.findIndex((x) => x.id === q.id) + 1} in line`}</div>
                <div className="cq-msg">{q.refs.length > 0 && <span className="cq-refs">{q.refs.map((l, j) => <span key={j} className="ask-chip sent">{l}</span>)}</span>}{q.text}</div>
              </div>
              <button className="btn ghost icon sm" title="Take it off the queue" onClick={() => unqueueMessage(q.id)}><X size={12} weight="bold" /></button>
            </div>
          ))}
        </div>
      )}
      {/* the usage card and the message box share one shell, as in Canvas Studio's chat */}
      <div className="composer-shell">
        <UsageCard accounts={accounts} account={account} setAccount={setChatAccount} tab={tab.id} busy={!!busy} />
        <div className="chat-composer">
          {refs.length > 0 && (
            <div className="ask-chips">
              {refs.map((r) => <AskChip key={r.key} r={r} />)}
            </div>
          )}
          <textarea ref={box} rows={3} value={draft} placeholder={inReel ? 'Ask Claude to edit this reel...' : 'Ask Claude to find a reel and open it...'} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <div className="composer-bar">
            <button className="uc-btn composer-attach" title="Attach images, PDFs, audio or video"><Paperclip size={14} weight="bold" /></button>
            <ModelEffortMenu accounts={accounts} account={account} setAccount={setChatAccount} model={model} effort={effort} setModel={setModel} setEffort={setEffort} />
            {busy && draft.trim()
              ? <button className="send-btn queue" onClick={send} title={busy === tab.id ? 'Send when Claude finishes (Enter)' : 'Claude is working in another chat: send when it finishes (Enter)'}><Clock size={14} weight="bold" /></button>
              : busy === tab.id
                ? <button className="send-btn" onClick={() => void stopTurn()} title={queue.length ? 'Stop Claude: it stops what it is doing, and the next scheduled message goes' : 'Stop Claude: it stops what it is doing and keeps the conversation'}><Stop size={14} weight="fill" /></button>
                : <button className="send-btn" disabled={!draft.trim()} onClick={send} title={busy ? 'Claude is working in another chat' : 'Send (Enter)'}><ArrowUp size={14} weight="bold" /></button>}
          </div>
        </div>
      </div>
    </div>
  );
}
