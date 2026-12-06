// Audit looks (Sankalp, 6 Dec 2026): a dev page, not part of the editor, that plays one audit on a few paragraphs of
// Dummy project in several looks side by side, so one can be chosen before the editor changes. Every card runs on the
// same clock: Claude reads paragraph 1, then 2 (3 not reached yet), audits the sound of the whole reel, listens again
// to a few words, reads paragraph 3, and is done; then it loops. "Now" is the look the editor has today, drawn with the
// editor's own classes; A to E are the new ideas. Served by Vite at /dev/audit-looks.html.
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CircleNotch, Clock, CheckCircle, ArrowCounterClockwise, Sun, Moon, Pause, Play } from '@phosphor-icons/react';
import { AgentLogo } from '../ui/AgentLogos';
import '../styles.css';
import './auditLooks.css';

const PARAS = [
  { t: '0:00.05', text: 'So here is the thing about job leads. Most people never follow up, and that is where the real offers hide.' },
  { t: '0:21.32', text: 'Five turned into calls. One line is enough. Say what you applied for, say why you care, and ask one simple question.' },
  { t: '0:41.14', text: 'I loved how your team rebuilt onboarding. Is there anything else I can share?' },
].map((p) => ({ ...p, words: p.text.split(' ') }));

type Step = { kind: 'read' | 'wide' | 'spot' | 'done'; para?: number; from?: number; to?: number; label: string; ms: number };
const STEPS: Step[] = [
  { kind: 'read', para: 0, label: 'Reading paragraph 1 of 3', ms: 3000 },
  { kind: 'read', para: 1, label: 'Reading paragraph 2 of 3', ms: 3000 },
  { kind: 'wide', label: 'Auditing the sound', ms: 3400 },
  { kind: 'spot', para: 1, from: 4, to: 7, label: 'Listening again to a spot', ms: 3400 },
  { kind: 'read', para: 2, label: 'Reading paragraph 3 of 3', ms: 2400 },
  { kind: 'done', label: 'Audit done, 1 spot to check', ms: 3200 },
];
const TOTAL = STEPS.reduce((a, s) => a + s.ms, 0);
const SHORT = ['Read 1', 'Read 2', 'Whole reel', 'Spot', 'Read 3', 'Done'];

type ParaState = 'reading' | 'spot' | 'read' | 'waiting' | 'plain';
/** Where the loop is: the step, how far through it (0 to 1), and each paragraph's state. */
function at(t: number) {
  let k = 0, left = t % TOTAL;
  while (left >= STEPS[k].ms) { left -= STEPS[k].ms; k++; }
  const step = STEPS[k], p = left / step.ms;
  const readBy = (n: number) => STEPS.findIndex((s) => s.kind === 'read' && s.para === n);
  const states: ParaState[] = PARAS.map((_, n) => {
    if (step.kind === 'done') return 'plain';
    if (step.kind === 'read' && step.para === n) return 'reading';
    if (step.kind === 'spot' && step.para === n) return 'spot';
    return readBy(n) < k ? 'read' : 'waiting';
  });
  return { k, step, p, states };
}

type Opt = { key: string; title: string; name: string; desc: string };
const OPTS: Opt[] = [
  { key: 'now', title: 'Now', name: 'In the app today', desc: 'Blue box that breathes, shimmering words, a tag above; pale yellow for paragraphs not reached.' },
  { key: 'a', title: 'Option A', name: 'Caret and scan line', desc: 'A blue caret moves word by word, the words ahead of it waiting in grey; a scan line sweeps the reel for the sound.' },
  { key: 'b', title: 'Option B', name: 'Karaoke', desc: 'Each word lights up as Claude reaches it; a ripple runs through the script for the sound; a small wave beside the spot.' },
  { key: 'c', title: 'Option C', name: 'Travelling glow', desc: 'A soft light drifts along the words being read, with no box; it slides down the whole script for the sound.' },
  { key: 'd', title: 'Option D', name: 'Margin rail', desc: 'The words stay still; the line by the times fills in blue as Claude reads, its mark riding it; dashed where not reached.' },
  { key: 'e', title: 'Option E', name: 'Claude cursor', desc: 'Claude as a collaborator: its caret and name flag move through the text and select the spot it listens to again.' },
];

function useLoop() {
  const [t, setT] = useState(0);
  const [paused, setPaused] = useState(false);
  const base = useRef(performance.now());
  const held = useRef(0);
  useEffect(() => {
    if (paused) { held.current = t; return; }
    base.current = performance.now() - held.current;
    let raf = 0;
    const tick = () => { setT(performance.now() - base.current); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paused]); // eslint-disable-line react-hooks/exhaustive-deps
  const replay = () => { held.current = 0; base.current = performance.now(); setT(0); };
  return { t, paused, setPaused, replay };
}

function FocusTag({ text }: { text: string }) {
  return <span className="focus-tag"><CircleNotch size={12} weight="bold" className="spin" /><AgentLogo id="claude" size={12} /><span>{text}</span></span>;
}

/** The look the editor has today, with the editor's own classes (styles.css). */
function NowCard({ s }: { s: ReturnType<typeof at> }) {
  const { step, states } = s;
  const label = step.kind === 'spot' ? 'Claude is listening again to a spot the transcript may have missed' : 'Claude is ' + step.label.charAt(0).toLowerCase() + step.label.slice(1);
  return (
    <div className="al-zone now">
      <div className="al-top-now">{step.kind === 'wide' && <FocusTag text="Claude is auditing the sound, 0:00 to 2:38" />}</div>
      {PARAS.map((g, n) => {
        const st = states[n], lit = st === 'reading' || st === 'spot';
        return (
          <div key={n} className={'para' + (lit ? ' focus' : st === 'waiting' ? ' waiting' : '')}>
            <div className="para-time"><span className="para-time-label"><Clock size={12} weight="bold" />{g.t}</span></div>
            <div className="para-body">
              {lit && <FocusTag text={label} />}
              <div className={'words' + (lit || step.kind === 'wide' ? ' working' : '')}>{g.words.map((w, i) => <span key={i}><span className="word">{w}</span>{' '}</span>)}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A new look: the same paragraphs with hooks for its styles (auditLooks.css): the card says the step (data-kind), each
 *  paragraph its state and how far it is read (--p), each word whether Claude has passed it, is on it or has yet to
 *  reach it, and its place in the script (--i) for ripples. */
function LookCard({ o, s }: { o: Opt; s: ReturnType<typeof at> }) {
  const { step, p, states } = s;
  let i = 0;
  const top = step.kind === 'done'
    ? <><CheckCircle size={14} weight="bold" className="al-ok" /><span>{step.label}</span></>
    : <>{o.key === 'e' ? <span className="al-flag-dot" /> : <CircleNotch size={12} weight="bold" className="spin" />}{o.key === 'e' && <b>Claude</b>}<span>{step.label}</span></>;
  return (
    <div className="al-zone" data-kind={step.kind}>
      <div className="al-top">{top}</div>
      {PARAS.map((g, n) => {
        const st = states[n];
        const cur = st === 'reading' ? Math.min(g.words.length - 1, Math.floor(p * g.words.length)) : -1;
        const progress = st === 'reading' ? Math.min(1, (cur + 1) / g.words.length) : st === 'read' ? 1 : 0;
        return (
          <div key={n} className="para" data-state={st} style={{ ['--p' as string]: `${progress * 100}%` }}>
            <div className="para-time">
              <span className="para-time-label"><Clock size={12} weight="bold" />{g.t}</span>
              {o.key === 'd' && (st === 'reading' || st === 'spot') && <span className="al-rider" style={{ top: `calc(28px + (100% - 40px) * ${st === 'spot' ? 0.5 : progress})` }}><AgentLogo id="claude" size={12} /></span>}
            </div>
            <div className="para-body">
              <div className="words">
                {g.words.map((w, k) => {
                  const idx = i++;
                  const spot = st === 'spot' && k >= step.from! && k <= step.to!;
                  const cls = ['word', cur >= 0 ? (k < cur ? 'past' : k === cur ? 'cur' : 'ahead') : '', spot ? 'spot' : '', spot && k === step.from ? 'spot-first' : '', spot && k === step.to ? 'spot-last' : ''].join(' ');
                  const flag = o.key === 'e' && (k === cur || (spot && k === step.from));
                  return (
                    <span key={k}>
                      <span className={cls} style={{ ['--i' as string]: idx }}>
                        {flag && <span className="al-cursor"><span className="al-flag"><AgentLogo id="claude" size={10} />{spot ? 'Claude, listening again' : 'Claude'}</span></span>}
                        {w}
                      </span>
                      {o.key === 'b' && spot && k === step.to && <span className="al-wave" aria-hidden><i /><i /><i /><i /><i /></span>}
                      {' '}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Page() {
  const { t, paused, setPaused, replay } = useLoop();
  const [dark, setDark] = useState(false);
  useEffect(() => { document.documentElement.dataset.scheme = dark ? 'dark' : 'light'; }, [dark]);
  const s = at(t);
  return (
    <div className="al-page">
      <header className="al-head">
        <div>
          <h1>Audit looks</h1>
          <p>How the transcript could show Claude auditing a reel. Every card plays the same audit on Dummy project, in a loop.</p>
        </div>
        <span className="grow" />
        <button className="btn md" onClick={replay}><ArrowCounterClockwise size={16} weight="bold" />Replay</button>
        <button className="btn md" onClick={() => setPaused(!paused)}>{paused ? <Play size={16} weight="fill" /> : <Pause size={16} weight="fill" />}{paused ? 'Play' : 'Pause'}</button>
        <button className="btn md" onClick={() => setDark(!dark)}>{dark ? <Sun size={16} weight="bold" /> : <Moon size={16} weight="bold" />}{dark ? 'Light' : 'Dark'}</button>
      </header>
      <div className="al-steps">
        {STEPS.map((st, k) => (
          <div key={k} className={'al-step' + (k === s.k ? ' on' : k < s.k ? ' past' : '')}>
            <span className="al-step-bar"><i style={{ width: k === s.k ? `${s.p * 100}%` : k < s.k ? '100%' : 0 }} /></span>
            <span className="al-step-name">{SHORT[k]}</span>
            <span className="al-step-label">{st.label}</span>
          </div>
        ))}
      </div>
      <div className="al-grid">
        {OPTS.map((o) => (
          <section key={o.key} className={'al-card opt-' + o.key}>
            <div className="al-card-head"><span className="al-letter">{o.title}</span><span className="al-name">{o.name}</span></div>
            <p className="al-desc">{o.desc}</p>
            {o.key === 'now' ? <NowCard s={s} /> : <LookCard o={o} s={s} />}
          </section>
        ))}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Page /></StrictMode>);
