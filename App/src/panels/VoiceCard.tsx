// Add layer, Voice layer (Sankalp, 5 Dec 2026): records a voice from the chosen microphone and lays it on the reel at the
// playhead, on the Voice lane. The card has the look of Record new audio (RetakeCard.tsx): pick a microphone and see its
// level, Record counts three and records (MediaRecorder), Stop ends it, then Listen plays it back to check, with Record
// again, Discard and Save. Save turns the recording into a WAV here (the engine reads WAV as it is, so the Mac version
// needs no converter), sends it to the server, which writes it beside the reel in _voice, and lays it with
// add_audio_overlay as Voice 1, Voice 2 and so on, so the chat's agent can find it by name and move it. Undo takes it off.
// The engine transcribes it in the background; the Voice lane and the transcript show that until its words are in.
import { useEffect, useRef, useState } from 'react';
import { Microphone, X, Record, Stop, SpeakerHigh, ArrowCounterClockwise, Check, Trash, Pause } from '@phosphor-icons/react';
import { useStore } from '../lib/store';
import { outputToEdit, timecode } from '../lib/time';

type Stage = 'ready' | 'count' | 'recording' | 'recorded' | 'saving';
const BARS = 24;

// The next free Voice N among the reel's layers
export function nextVoiceLabel(labels: string[]): string {
  const used = labels.map((l) => /^Voice (\d+)$/.exec(l)?.[1]).filter(Boolean).map(Number);
  return `Voice ${used.length ? Math.max(...used) + 1 : 1}`;
}

// 16 bit mono WAV of the recording, at its own sample rate
async function toWav(blob: Blob): Promise<Blob> {
  const ctx = new AudioContext();
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const n = buf.length, rate = buf.sampleRate;
    const mono = new Float32Array(n);
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels; }
    const out = new DataView(new ArrayBuffer(44 + n * 2));
    const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, rate, true);
    out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, mono[i])); out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
    return new Blob([out.buffer], { type: 'audio/wav' });
  } finally { void ctx.close(); }
}

export function VoiceCard({ onClose }: { onClose: () => void }) {
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [mic, setMic] = useState<string>('');
  const [stage, setStage] = useState<Stage>('ready');
  const [count, setCount] = useState(3);
  const [secs, setSecs] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [clip, setClip] = useState<{ blob: Blob; url: string } | null>(null);
  const [listening, setListening] = useState(false);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const card = useRef<HTMLDivElement>(null);
  // where it goes: the playhead when the card opened, shown as the reel's time and laid in edit time
  const [shown] = useState(() => useStore.getState().playhead);
  const [at] = useState(() => { const s = useStore.getState(); return s.project ? outputToEdit(s.project, s.playhead) : 0; });

  // The chosen microphone, opened for its level and for recording; the list of microphones once the page may use them.
  useEffect(() => {
    let off = false, raf = 0, ctx: AudioContext | null = null;
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: mic ? { deviceId: { exact: mic } } : true });
        if (off) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current?.getTracks().forEach((t) => t.stop());
        stream.current = s;
        setError(null);
        const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
        setMics(list);
        if (!mic) setMic(s.getAudioTracks()[0]?.getSettings().deviceId ?? list[0]?.deviceId ?? '');
        ctx = new AudioContext();
        const an = ctx.createAnalyser(); an.fftSize = 1024;
        ctx.createMediaStreamSource(s).connect(an);
        const data = new Float32Array(an.fftSize);
        const loop = () => { an.getFloatTimeDomainData(data); let peak = 0; for (const v of data) peak = Math.max(peak, Math.abs(v)); setLevel(Math.min(1, peak * 1.6)); raf = requestAnimationFrame(loop); };
        loop();
      } catch (e) {
        setError((e as Error).name === 'NotAllowedError' ? 'Reel Editor may not use the microphone. Allow it in the browser, or in System Settings, Privacy and Security, Microphone.' : `The microphone did not open: ${(e as Error).message}`);
      }
    })();
    return () => { off = true; cancelAnimationFrame(raf); void ctx?.close(); };
  }, [mic]);

  // let go of the microphone and the recording when the card closes
  useEffect(() => () => { stream.current?.getTracks().forEach((t) => t.stop()); recorder.current?.state === 'recording' && recorder.current.stop(); }, []);
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);
  // the card has the keyboard, so Space and Delete do not reach the editor behind it
  useEffect(() => { card.current?.focus(); }, []);

  // the count of three before recording, then a running clock while it records
  useEffect(() => {
    if (stage === 'count') {
      if (count === 0) { begin(); return; }
      const id = setTimeout(() => setCount((c) => c - 1), 700);
      return () => clearTimeout(id);
    }
    if (stage === 'recording') {
      const id = setInterval(() => setSecs((s) => s + 0.1), 100);
      return () => clearInterval(id);
    }
  }, [stage, count]);

  const begin = () => {
    if (!stream.current) return;
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream.current);
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = () => { const blob = new Blob(chunks, { type: r.mimeType }); setClip({ blob, url: URL.createObjectURL(blob) }); setStage('recorded'); };
    recorder.current = r;
    r.start();
    setSecs(0);
    setStage('recording');
  };
  const start = () => { audio.current?.pause(); setListening(false); setClip(null); setCount(3); setStage('count'); };
  const stop = () => recorder.current?.stop();
  const listen = () => {
    const a = audio.current;
    if (!a) return;
    if (listening) { a.pause(); setListening(false); } else { a.currentTime = 0; void a.play(); setListening(true); }
  };

  const save = async () => {
    const st = useStore.getState();
    if (!clip || !st.front || !st.project) return;
    setStage('saving');
    try {
      const wav = await toWav(clip.blob);
      const r = await fetch(`/api/voice?project=${encodeURIComponent(st.front)}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
      const j = await r.json();
      if (!j.ok) throw new Error(j.data);
      const label = nextVoiceLabel((st.project.audioOverlays ?? []).map((o) => o.label));
      const done = await st.run('add_audio_overlay', { path: j.data.path, start: Math.round(at * 1000) / 1000, label });
      if (!done) throw new Error(useStore.getState().error ?? 'The engine did not add it');
      // add_audio_overlay transcribes it in the background: follow that, so its words come in on their own
      useStore.getState().watchJob(5000);
      onClose();
    } catch (e) {
      setError(`It was not saved: ${(e as Error).message}`);
      setStage('recorded');
    }
  };

  const meter = (live: boolean) => (
    <div className="retake-meter level" aria-hidden>{Array.from({ length: BARS }, (_, i) => <i key={i} className={live && i < Math.round(level * BARS) ? 'lit' : ''} />)}</div>
  );

  return (
    <div className="retake-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget && stage !== 'recording' && stage !== 'saving') onClose(); }}>
      <div className="card retake-card voice-card" ref={card} tabIndex={-1}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' && stage !== 'recording' && stage !== 'saving') onClose(); }}>
        <div className="retake-head">
          <span className="retake-title"><Microphone size={16} weight="bold" />Voice layer</span>
          <button className="btn ghost icon sm" onClick={onClose} disabled={stage === 'recording' || stage === 'saving'} title="Close"><X size={14} weight="bold" /></button>
        </div>
        <p className="retake-sub">Record a voice. It goes on the Voice lane at {timecode(shown)}, where the playhead is.</p>
        {error && <div className="note retake-error">{error}</div>}

        {stage === 'ready' && (
          <>
            <div className="retake-label">Microphone</div>
            <div className="retake-mics">
              {mics.length === 0 && !error && <div className="note">Opening the microphone...</div>}
              {mics.map((m, k) => (
                <button key={m.deviceId} className={'retake-mic' + (mic === m.deviceId ? ' on' : '')} onClick={() => setMic(m.deviceId)}>
                  <Microphone size={14} weight="bold" /><span>{m.label || `Microphone ${k + 1}`}</span>{mic === m.deviceId && <Check size={14} weight="bold" className="retake-tick" />}
                </button>
              ))}
            </div>
            {meter(true)}
            <div className="retake-actions">
              <button className="btn md" onClick={onClose}>Cancel</button>
              <button className="btn md primary" onClick={start} disabled={!stream.current || !!error}><Record size={14} weight="fill" />Record</button>
            </div>
          </>
        )}

        {stage === 'count' && <div className="retake-count">{count || 'Go'}</div>}

        {stage === 'recording' && (
          <>
            <div className="retake-rec"><span className="retake-dot" />Recording<span className="retake-time">{secs.toFixed(1)} s</span></div>
            {meter(true)}
            <div className="retake-actions">
              <button className="btn md primary" onClick={stop}><Stop size={14} weight="fill" />Stop</button>
            </div>
          </>
        )}

        {(stage === 'recorded' || stage === 'saving') && clip && (
          <>
            <audio ref={audio} src={clip.url} onEnded={() => setListening(false)} />
            <div className="retake-matched"><div><b>Recorded {secs.toFixed(1)} s</b></div><div>Listen to check it, then save it to the reel.</div></div>
            <div className="retake-actions">
              <button className="btn md" onClick={listen} disabled={stage === 'saving'}>{listening ? <Pause size={14} weight="bold" /> : <SpeakerHigh size={14} weight="bold" />}{listening ? 'Pause' : 'Listen'}</button>
              <button className="btn md" onClick={start} disabled={stage === 'saving'}><ArrowCounterClockwise size={14} weight="bold" />Record again</button>
              <button className="btn md" onClick={onClose} disabled={stage === 'saving'}><Trash size={14} weight="bold" />Discard</button>
              <button className="btn md primary" onClick={save} disabled={stage === 'saving'}><Check size={14} weight="bold" />{stage === 'saving' ? 'Saving...' : 'Save'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
