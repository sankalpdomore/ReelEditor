// Chat with Claude, the panel on the right as the Mac app has it (ChatPanel.swift): the account, model and effort, the
// project's rule books, the conversation with Claude's tool steps, what this chat has used, and the message box.
// In the browser copy it is laid out for reviewing the interface: it holds a sample conversation, and a message sent
// here is added to it with a short note, since the chat is not connected to Claude yet (phase 5 of the web app plan).
import { useEffect, useRef, useState } from 'react';
import { ChatCircleText, X, CaretDown, BookOpenText, ArrowsClockwise, FolderOpen, Paperclip,
  ArrowUp, Scissors, MagnifyingGlass, Check, SealCheck, User, CheckCircle, TextAa } from '@phosphor-icons/react';
import { useStore } from '../lib/store';
import { UsageCard } from './UsageCard';
import { getAccount } from '../lib/api';
import { AGENTS, AgentLogo, type AgentId } from '../ui/AgentLogos';

// The conversation as Canvas Studio's chat timeline draws it (DesignApp/MacApp/src/claude/Timeline.tsx): your
// messages as bubbles on the right with your icon, then each of Claude's steps as a row on a rail (icon, name, detail,
// time), Claude's reply in a bordered bubble with its mark, and a Done row.
type Row =
  | { kind: 'you'; text: string; t: string }
  | { kind: 'tool'; icon: React.ReactNode; name: string; detail?: string; t: string }
  | { kind: 'claude'; text: string; t: string }
  | { kind: 'done'; text: string; t: string };

const SAMPLE: Row[] = [
  { kind: 'you', text: 'Tighten the hook: cut the filler at the start and keep it under three seconds.', t: '10:42 AM' },
  { kind: 'tool', icon: <MagnifyingGlass size={12} weight="bold" />, name: 'Read paragraph', detail: 'So here is the thing about job leads', t: '10:42 AM' },
  { kind: 'tool', icon: <Scissors size={12} weight="bold" />, name: 'Cut words', detail: 'So here is the', t: '10:42 AM' },
  { kind: 'tool', icon: <Check size={12} weight="bold" />, name: 'Approve cuts', detail: '1 cut, 0.9 s', t: '10:42 AM' },
  { kind: 'claude', text: 'The hook now opens on "thing about job leads", 0.9 s shorter. The next sentence still runs on, so I left it for you to decide.', t: '10:43 AM' },
  { kind: 'done', text: 'Done in 14.2s \u00b7 3 steps', t: '10:43 AM' },
  { kind: 'you', text: 'Good. Make the captions bigger in the hook only.', t: '10:44 AM' },
  { kind: 'tool', icon: <TextAa size={12} weight="bold" />, name: 'Caption style', detail: 'size 120% from 0:00 to 0:03', t: '10:44 AM' },
  { kind: 'claude', text: 'The captions in the first three seconds are now 20% bigger. The rest of the reel keeps its size.', t: '10:44 AM' },
  { kind: 'done', text: 'Done in 6.8s \u00b7 1 step', t: '10:44 AM' },
];

const now = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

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
const EFFORTS = [{ value: 'low', label: 'Low', level: 1 }, { value: 'default', label: 'Default', level: 2 }, { value: 'high', label: 'High', level: 3 }, { value: 'max', label: 'Max', level: 4 }];

/** How hard Claude thinks as four bars rising left to right, as many filled as the effort's level. */
function EffortBars({ level }: { level: number }) {
  return <span className="effort-bars" aria-hidden="true">{[1, 2, 3, 4].map((k) => <i key={k} className={k <= level ? 'on' : ''} style={{ height: 3 + k * 2 }} />)}</span>;
}

/** The agent, the model and the effort in one button in the message box, the agent's logo then "Sonnet / Default",
 *  opening a menu with all three lists, as Canvas Studio's chat box has it (DesignApp ChatPanel.tsx, ModelEffortMenu;
 *  Sankalp, 5 Dec 2026). Claude shows the account signed in on this Mac; agents still to come are not listed. */
function ModelEffortMenu({ agent, setAgent, email, model, effort, setModel, setEffort }: { agent: AgentId; setAgent: (v: AgentId) => void; email: string | null;
  model: string; effort: string; setModel: (v: string) => void; setEffort: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('pointerdown', away, true); window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', esc, true); };
  }, [open]);
  const m = MODELS.find((x) => x.value === model)?.label ?? 'Sonnet 5.5', ef = EFFORTS.find((x) => x.value === effort)?.label ?? 'Default';
  return (
    <div className="me-wrap" ref={ref}>
      <button className={'me-btn' + (open ? ' on' : '')} onClick={() => setOpen(!open)} title="The agent, its model and how hard it thinks"><AgentLogo id={agent} size={12} />{m} / <EffortBars level={EFFORTS.find((x) => x.value === effort)?.level ?? 2} />{ef}<CaretDown size={11} weight="bold" /></button>
      {open && (
        <div className="me-menu">
          <div className="me-head">Agent</div>
          {AGENTS.filter((a) => a.id === 'claude').map((a) => ( /* only the agents that work; Codex, Gemini and Cursor come later */
            <button key={a.id} className={'me-item' + (a.id === agent ? ' on' : '')} disabled={a.id !== 'claude'} onClick={() => setAgent(a.id)}
              title={a.id === 'claude' ? 'Claude by Anthropic, signed in on this Mac' : `${a.name} by ${a.by}, coming soon`}>
              <span className="me-label"><AgentLogo id={a.id} size={14} /><span className="me-agent">{a.id === 'claude' ? (email ?? 'Claude, not signed in') : a.name}</span></span>
              {a.id === agent ? <SealCheck size={14} weight="fill" /> : a.id !== 'claude' && <span className="me-soon">Soon</span>}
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

export function Chat() {
  const { setSetting } = useStore();
  const [msgs, setMsgs] = useState<Row[]>(SAMPLE);
  const [draft, setDraft] = useState('');
  const [agent, setAgent] = useState<AgentId>('claude');
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => { getAccount().then((a) => setEmail(a.email)); }, []);
  const [model, setModel] = useState('claude-sonnet-5-5');
  const [effort, setEffort] = useState('default');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [msgs]);

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setMsgs((m) => [...m, { kind: 'you', text, t: now() }, { kind: 'claude', text: 'The chat is not connected to Claude in the browser copy yet, so this one stays here.', t: now() }]);
    setDraft('');
  };

  return (
    <div className="zone chat">
      <div className="panel-head">
        <span className="panel-label"><ChatCircleText size={16} weight="bold" />Chat with agent</span>
        <span className="grow" />
        <span className="chat-status"><i />Session open</span>
        <button className="btn ghost icon sm" onClick={() => setSetting({ chat: false })} title="Close the chat"><X size={14} weight="bold" /></button>
      </div>

      <div className="chat-rules">
        {/* the rule books, a button beside them to pick another folder, and Open folder on the right (Sankalp, 5 Dec 2026) */}
        <span className="chat-rules-count"><BookOpenText size={14} weight="bold" />2 rule books</span>
        <button className="btn ghost icon sm" title="Change folder: pick another folder of rule books"><ArrowsClockwise size={14} weight="bold" /></button>
        <span className="grow" />
        <button className="btn ghost xs" title="Open the rule books folder in Finder"><FolderOpen size={14} weight="bold" />Open folder</button>
      </div>

      <div className="chat-list" ref={list}>
        <div className="ctl">
          {msgs.map((r, k) => {
            const first = k === 0 || msgs[k - 1].kind === 'you';
            const last = k === msgs.length - 1 || msgs[k + 1].kind === 'you';
            if (r.kind === 'you') return (
              <div key={k} className="ctl-row">
                <div className="ctl-you">
                  <div className="ctl-you-line"><div className="ctl-you-bubble">{r.text}</div><span className="ctl-icon ctl-you-icon"><User size={12} weight="bold" /></span></div>
                  <span className="ctl-time ctl-under">{r.t}</span>
                </div>
              </div>
            );
            if (r.kind === 'tool') return (
              <TLRow key={k} first={first} last={last} time={r.t} mark={r.icon}>
                <span className="ctl-tool"><span className="ctl-tool-name">{r.name}</span>{r.detail && <span className="ctl-faint ctl-detail">{r.detail}</span>}</span>
              </TLRow>
            );
            if (r.kind === 'claude') return (
              <TLRow key={k} first={first} last={last} markTop={8} mark={<AgentLogo id={agent} size={14} />} /* the agent that wrote the reply, by its logo */>
                <div className="ctl-claude"><div className="ctl-bubble">{r.text}</div><span className="ctl-time ctl-under-left">{r.t}</span></div>
              </TLRow>
            );
            return (
              <TLRow key={k} first={first} last={last} time={r.t} mark={<CheckCircle size={12} weight="bold" />}>
                <span className="ctl-faint ctl-one">{r.text}</span>
              </TLRow>
            );
          })}
        </div>
      </div>

      {/* the usage card and the message box share one shell, as in Canvas Studio's chat */}
      <div className="composer-shell">
        <UsageCard />
        <div className="chat-composer">
          <textarea rows={3} value={draft} placeholder="Ask Claude to edit this reel..." onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <div className="composer-bar">
            <button className="uc-btn composer-attach" title="Attach images, PDFs, audio or video"><Paperclip size={14} weight="bold" /></button>
            <ModelEffortMenu agent={agent} setAgent={setAgent} email={email} model={model} effort={effort} setModel={setModel} setEffort={setEffort} />
            <button className="send-btn" disabled={!draft.trim()} onClick={send} title="Send (Enter)"><ArrowUp size={14} weight="bold" /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
