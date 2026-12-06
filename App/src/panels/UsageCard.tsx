// Usage, as Canvas Studio's chat shows it (DesignApp/MacApp/src/claude/UsageCard.tsx): a nested card on the shell
// around the message box. The head has the title, the account and plan, this chat's share when closed, refresh and a
// caret; open, it has four bars: this chat, all Reel Editor chats, the account's 5 hour limit and the weekly limit, then
// a note on how the share is worked out. The figures here are samples until the chat is connected to Claude.
import { useEffect, useState } from 'react';
import { getAccount } from '../lib/api';
import { Gauge, ArrowsClockwise, CaretDown, CaretUp, Info } from '@phosphor-icons/react';

type Color = 'orange' | 'peach' | 'blue' | 'green';
const pct = (v: number) => `${v < 10 && v % 1 ? v.toFixed(1) : Math.round(v)}%`;

function Bar({ label, value, color, sub }: { label: string; value: number; color: Color; sub?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="uc-row">
      <div className="uc-line"><span className="uc-label"><span className={'uc-dot ' + color} />{label}</span><span className="uc-num">{pct(v)}</span></div>
      <div className="uc-bar"><span className={'uc-fill ' + color} style={{ width: `${v}%` }} /></div>
      {sub && <div className="uc-sub">{sub}</div>}
    </div>
  );
}

/** email: the account the open chat tab runs on, picked in the message box's agent menu; else the Mac's own sign-in. */
export function UsageCard({ email }: { email?: string | null }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('usageOpen') !== '0'; } catch { return true; } });
  const [acct, setAcct] = useState<{ email: string | null; plan: string | null }>({ email: null, plan: null });
  useEffect(() => { getAccount().then(setAcct); }, []);
  const toggle = () => { setOpen(!open); try { localStorage.setItem('usageOpen', open ? '0' : '1'); } catch { /* private window */ } };
  return (
    <div className="usage-card">
      <div className="uc-head" onClick={toggle}>
        <Gauge size={13} weight="bold" className="uc-icon" />
        <span className="uc-title">Usage</span>
        <span className="uc-account" title={email ?? acct.email ?? ''}>{email ?? acct.email ?? 'Not signed in'}</span>
        {/* the plan tag (Team, Max) is hidden for now, Sankalp 5 Dec 2026; the account's plan is still in acct.plan */}
        <span style={{ flex: 1 }} />
        {!open && <span className="uc-num uc-mini" title="This chat's share of your 5 hour limit"><span className="uc-dot orange" />{pct(0.8)}<span className="uc-mini-of">this chat</span></span>}
        <button className="uc-btn" title="Refresh usage" onClick={(e) => e.stopPropagation()}><ArrowsClockwise size={11} weight="bold" /></button>
        {open ? <CaretUp size={12} weight="bold" className="uc-faint" /> : <CaretDown size={12} weight="bold" className="uc-faint" />}
      </div>
      {open && (
        <div className="uc-inner">
          <Bar label="This chat" value={0.8} color="orange" sub="18k tokens · of the 5 hour limit" />
          <Bar label="Reel Editor" value={3.2} color="peach" sub="all chats in this 5 hour window" />
          <Bar label="5 hour limit" value={24} color="blue" sub="whole account · resets in 2h 14m" />
          <Bar label="Weekly limit" value={61} color="green" sub="resets Sun 9:00 PM" />
          <div className="uc-note"><Info size={10} weight="bold" /> Measured: how the 5 hour limit moved during 4 Reel Editor requests.</div>
        </div>
      )}
    </div>
  );
}
