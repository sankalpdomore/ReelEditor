// Record new audio, as the Mac app's card shows it (RetakeCard.swift): pick a microphone and see its level, Record
// counts three and records while the words' picture plays with no sound, Stop ends it, and the card then says what was
// matched, with Listen, Record again and Done. In the browser copy the steps are shown for reviewing the interface:
// nothing is recorded yet, and Done lays nothing on the reel.
import { useEffect, useState } from 'react';
import { Microphone, X, Record, Stop, SpeakerHigh, ArrowCounterClockwise, Check, Laptop, Headphones, DeviceMobile } from '@phosphor-icons/react';

const MICS = [
  { id: 'mac', name: 'MacBook Pro Microphone', icon: <Laptop size={14} weight="bold" /> },
  { id: 'airpods', name: 'AirPods Pro', icon: <Headphones size={14} weight="bold" /> },
  { id: 'iphone', name: 'iPhone Microphone', icon: <DeviceMobile size={14} weight="bold" /> },
];

type Stage = 'ready' | 'count' | 'recording' | 'matched';

export function RetakeCard({ words, onClose }: { words: string; onClose: () => void }) {
  const [mic, setMic] = useState('mac');
  const [stage, setStage] = useState<Stage>('ready');
  const [count, setCount] = useState(3);
  const [secs, setSecs] = useState(0);

  // the count of three before recording, then a running clock while it records
  useEffect(() => {
    if (stage === 'count') {
      if (count === 0) { setStage('recording'); setSecs(0); return; }
      const id = setTimeout(() => setCount((c) => c - 1), 700);
      return () => clearTimeout(id);
    }
    if (stage === 'recording') {
      const id = setInterval(() => setSecs((s) => s + 0.1), 100);
      return () => clearInterval(id);
    }
  }, [stage, count]);

  const start = () => { setCount(3); setStage('count'); };

  return (
    <div className="retake-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="card retake-card">
        <div className="retake-head">
          <span className="retake-title"><Microphone size={16} weight="bold" />Record new audio</span>
          <button className="btn ghost icon sm" onClick={onClose} title="Close"><X size={14} weight="bold" /></button>
        </div>
        <p className="retake-sub">Say these words again, following your lips in the video:</p>
        <div className="retake-words">{words}</div>

        {stage === 'ready' && (
          <>
            <div className="retake-label">Microphone</div>
            <div className="retake-mics">
              {MICS.map((m) => (
                <button key={m.id} className={'retake-mic' + (mic === m.id ? ' on' : '')} onClick={() => setMic(m.id)}>
                  {m.icon}<span>{m.name}</span>{mic === m.id && <Check size={14} weight="bold" className="retake-tick" />}
                </button>
              ))}
            </div>
            <div className="retake-meter" aria-hidden>{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 6) * 0.12}s` }} className={i < 14 ? 'lit' : ''} />)}</div>
            <div className="retake-actions">
              <button className="btn md" onClick={onClose}>Cancel</button>
              <button className="btn md primary" onClick={start}><Record size={14} weight="fill" />Record</button>
            </div>
          </>
        )}

        {stage === 'count' && <div className="retake-count">{count || 'Go'}</div>}

        {stage === 'recording' && (
          <>
            <div className="retake-rec"><span className="retake-dot" />Recording<span className="retake-time">{secs.toFixed(1)} s</span></div>
            <div className="retake-meter live" aria-hidden>{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 6) * 0.12}s` }} className="lit" />)}</div>
            <div className="retake-actions">
              <button className="btn md primary" onClick={() => setStage('matched')}><Stop size={14} weight="fill" />Stop</button>
            </div>
          </>
        )}

        {stage === 'matched' && (
          <>
            <div className="retake-matched">
              <div><b>Matched to your voice around the words</b></div>
              <div>Loudness lowered 7.6 dB, tone matched in 18 bands, kept at its own pace.</div>
            </div>
            <div className="retake-actions">
              <button className="btn md"><SpeakerHigh size={14} weight="bold" />Listen</button>
              <button className="btn md" onClick={start}><ArrowCounterClockwise size={14} weight="bold" />Record again</button>
              <button className="btn md primary" onClick={onClose}><Check size={14} weight="bold" />Done</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
