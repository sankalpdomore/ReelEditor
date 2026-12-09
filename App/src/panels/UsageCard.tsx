// Usage, as Canvas Studio's chat shows it (DesignApp/MacApp/src/claude/UsageCard.tsx and AccountSwitcher.tsx): a
// nested card on the shell around the message box. The head has the title, the open chat's account as a button, this
// chat's share when closed, refresh and a caret; open, it has four bars: this chat, all Reel Editor chats, the
// account's 5 hour limit and the weekly limit, then a note on how the share is worked out.
// The account button opens the switcher (Sankalp, 9 Dec 2026: "the same here" as DesignApp): every Claude account
// signed in on this Mac (the default ~/.claude and each ~/.claude-<name> folder), each with its own 5 hour and weekly
// bars, a tick on the one this chat runs on; picking one moves only the open chat tab, from its next message.
// The figures come from the server (/api/usage, server/usage.ts): real readings of each account's limits, and the
// share measured around this app's own chat turns. Only emails and percentages reach the page.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Gauge, ArrowsClockwise, CaretDown, Info, Check } from '@phosphor-icons/react';
import type { ClaudeAccount } from '../lib/api';
import { AnimatePresence, motion } from 'motion/react';
import { AgentLogo } from '../ui/AgentLogos';

type Color = 'orange' | 'peach' | 'blue' | 'green';
type PlanWindow = { used: number; resetsAt: string | null };
type Usage = { ok: boolean; error?: string; fiveHour?: PlanWindow | null; weekly?: PlanWindow | null;
  app?: { chatUsed: number; appUsed: number; chatTokens: number; requests: number } };

const pct = (v: number) => `${v < 10 && v % 1 ? v.toFixed(1) : Math.round(v)}%`;
const fmtTokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
function resets(iso: string | null | undefined): string {
  if (!iso) return '';
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'resets now';
  const m = Math.round(ms / 60000);
  if (m < 60) return `resets in ${m}m`;
  if (m < 24 * 60) return `resets in ${Math.floor(m / 60)}h ${m % 60}m`;
  const d = new Date(iso);
  return `resets ${d.toLocaleDateString([], { weekday: 'short' })} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

async function fetchUsage(account: string, tab: string, fresh = false): Promise<Usage> {
  try {
    const q = new URLSearchParams({ account, tab, ...(fresh ? { fresh: '1' } : {}) });
    return await (await fetch(`/api/usage?${q}`)).json();
  } catch { return { ok: false, error: 'The server did not answer' }; }
}

function Bar({ label, value, color, sub, title }: { label: string; value: number; color: Color; sub?: string; title?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="uc-row" title={title}>
      <div className="uc-line"><span className="uc-label"><span className={'uc-dot ' + color} />{label}</span><span className="uc-num">{pct(v)}</span></div>
      <div className="uc-bar"><span className={'uc-fill ' + color} style={{ width: `${v}%` }} /></div>
      {sub && <div className="uc-sub">{sub}</div>}
    </div>
  );
}

/** A small bar with its figure, for an account's row in the switcher. */
function Meter({ value, color }: { value: number; color: Color }) {
  const v = Math.max(0, Math.min(100, value));
  return <span className="as-meter"><span className="as-meter-bar"><span className={'uc-fill ' + color} style={{ width: `${v}%` }} /></span><span className="as-meter-num">{pct(v)}</span></span>;
}

function AccountSwitcher({ accounts, account, setAccount, busy }: { accounts: ClaudeAccount[]; account: ClaudeAccount | null; setAccount: (id: string) => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [usage, setUsage] = useState<Record<string, Usage>>({});
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('pointerdown', away, true); window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', esc, true); };
  }, [open]);
  const toggle = () => {
    // each account read once the menu opens; a reading under a minute old is reused by the server
    if (!open) for (const a of accounts) void fetchUsage(a.id, '').then((u) => setUsage((m) => ({ ...m, [a.id]: u })));
    setOpen(!open);
  };
  const email = account?.email ?? 'Not signed in';
  return (
    <div className="as-wrap" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button type="button" className="as-btn" title={accounts.length ? `${email}. Switch this chat's account` : email} onClick={toggle} disabled={!accounts.length}>
        <span className="as-email">{email}</span>{accounts.length > 0 && <CaretDown size={11} weight="bold" />}
      </button>
      {open && (
        <div className="as-menu" role="menu">
          <div className="me-head">Run this chat on</div>
          {accounts.map((a) => {
            const u = usage[a.id], on = a.id === account?.id;
            return (
              <button type="button" key={a.id} role="menuitemradio" aria-checked={on} className={'as-item' + (on ? ' on' : '')}
                title={on ? 'This chat runs here' : busy ? 'Applies from the next message. The running one keeps its account.' : `Run this chat on ${a.email}`}
                onClick={() => { if (!on) setAccount(a.id); setOpen(false); }}>
                <AgentLogo id="claude" size={20} />
                <span className="as-text">
                  <span className="as-line"><span className="as-mail">{a.email}</span>{a.plan && <span className="as-plan">{a.plan}</span>}</span>
                  {u?.ok && (u.fiveHour || u.weekly)
                    ? <span className="as-usage">
                        {u.fiveHour && <span className="as-u">5h <Meter value={u.fiveHour.used} color="blue" /></span>}
                        {u.weekly && <span className="as-u">Week <Meter value={u.weekly.used} color="green" /></span>}
                      </span>
                    : <span className="as-note">{u ? u.error ?? 'Usage unavailable' : 'Checking usage...'}</span>}
                </span>
                <span className="as-tick">{on && <Check size={13} weight="bold" />}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** accounts: every Claude account on this Mac; account: the one the open chat tab runs on (picked here or in the
 *  message box's agent menu); tab: the open chat tab, whose share is shown; busy: a turn runs (read again when it ends). */
export function UsageCard({ accounts, account, setAccount, tab, busy }: { accounts: ClaudeAccount[]; account: ClaudeAccount | null; setAccount: (id: string) => void; tab: string; busy: boolean }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('usageOpen') !== '0'; } catch { return true; } });
  const [usage, setUsage] = useState<Usage | null>(null);
  const id = account?.id ?? null;
  const load = useCallback((fresh = false) => { if (id) void fetchUsage(id, tab, fresh).then(setUsage); }, [id, tab]);
  useEffect(() => { setUsage(null); load(); const t = setInterval(() => load(), 120_000); return () => clearInterval(t); }, [load]);
  // a turn just ended: its share is measured a few seconds later (the limit read again), so the card reads again then
  const wasBusy = useRef(busy);
  useEffect(() => {
    const ended = wasBusy.current && !busy;
    wasBusy.current = busy;
    if (!ended) return;
    const t = setTimeout(() => load(true), 6000);
    return () => clearTimeout(t);
  }, [busy, load]);
  const toggle = () => { setOpen(!open); try { localStorage.setItem('usageOpen', open ? '0' : '1'); } catch { /* private window */ } };
  const five = usage?.fiveHour, week = usage?.weekly, app = usage?.app;
  const how = app && app.requests > 0
    ? `Measured: how the 5 hour limit moved during ${app.requests} Reel Editor request${app.requests === 1 ? '' : 's'} in this window.`
    : 'Measured from the next Reel Editor request: the 5 hour limit is read before and after each one.';
  return (
    <div className="usage-card">
      <div className="uc-head" onClick={toggle}>
        <Gauge size={13} weight="bold" className="uc-icon" />
        <span className="uc-title">Usage</span>
        <AccountSwitcher accounts={accounts} account={account} setAccount={setAccount} busy={busy} />
        <span style={{ flex: 1 }} />
        {!open && app && <span className="uc-num uc-mini" title="This chat's share of your 5 hour limit"><span className="uc-dot orange" />{pct(app.chatUsed)}<span className="uc-mini-of">this chat</span></span>}
        {open && <button className="uc-btn" title="Refresh usage" onClick={(e) => { e.stopPropagation(); load(true); }}><ArrowsClockwise size={11} weight="bold" /></button>}
        <motion.span className="uc-faint" style={{ display: 'inline-flex' }} animate={{ rotate: open ? 180 : 0 }} transition={{ type: 'spring', stiffness: 380, damping: 28 }}><CaretDown size={12} weight="bold" /></motion.span>
      </div>
      {/* opens and folds with a spring, its height from 0 to what it holds, the rows easing in (Sankalp, 9 Dec 2026: "animate
          opening closing like using framer motion") */}
      <AnimatePresence initial={false}>
      {open && (
        <motion.div key="uc" className="uc-reveal" style={{ overflow: 'hidden' }}
          initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
          transition={{ height: { type: 'spring', stiffness: 380, damping: 34 }, opacity: { duration: 0.18 } }}>
        <motion.div className="uc-inner" initial={{ y: -6 }} animate={{ y: 0 }} exit={{ y: -6 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }}>
          {usage?.ok ? <>
            {app && five && <Bar label="This chat" value={app.chatUsed} color="orange" sub={`${fmtTokens(app.chatTokens)} tokens · of the 5 hour limit`} title={how} />}
            {app && five && <Bar label="Reel Editor" value={app.appUsed} color="peach" sub="all chats in this 5 hour window" title={how} />}
            {five && <Bar label="5 hour limit" value={five.used} color="blue" sub={`whole account · ${resets(five.resetsAt)}`} />}
            {week && <Bar label="Weekly limit" value={week.used} color="green" sub={resets(week.resetsAt)} />}
          </> : <div className="uc-sub">{!account ? 'No Claude account is signed in on this Mac' : usage ? usage.error ?? 'Usage unavailable' : 'Checking usage...'}</div>}
          {usage?.ok && <div className="uc-note"><Info size={10} weight="bold" /> {how} Other work on the same account at the same time counts too.</div>}
        </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
