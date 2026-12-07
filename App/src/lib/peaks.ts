// A sound file's loudness over time, for drawing a recorded layer's real waveform on the timeline (Sankalp, 6 Dec
// 2026: a recorded take showed a made up wave). The file is read once through /api/media and decoded in the browser;
// each entry is the loudest sample in 10 ms. Kept for the session, by file.
import { useEffect, useState } from 'react';
import { mediaUrl } from './api';

export const PEAKS_PER_SECOND = 100;
const cache = new Map<string, Float32Array | null>();
const waiting = new Map<string, Promise<Float32Array | null>>();

async function read(file: string, project?: string): Promise<Float32Array | null> {
  try {
    // a video's sound comes from the server, read with ffmpeg, so the whole film is not fetched and decoded here
    if (project && /\.(mp4|mov|m4v)$/i.test(file)) {
      const r = await fetch(`/api/peaks?path=${encodeURIComponent(file)}&project=${encodeURIComponent(project)}`);
      return r.ok ? new Float32Array(await r.arrayBuffer()) : null;
    }
    const data = await (await fetch(mediaUrl(file))).arrayBuffer();
    const buf = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(data);
    const per = Math.max(1, Math.round(buf.sampleRate / PEAKS_PER_SECOND));
    const n = Math.ceil(buf.length / per), out = new Float32Array(n);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let k = 0; k < n; k++) {
        let m = out[k];
        for (let i = k * per, end = Math.min(d.length, i + per); i < end; i++) { const v = Math.abs(d[i]); if (v > m) m = v; }
        out[k] = m;
      }
    }
    return out;
  } catch { return null; } // not a file the browser decodes: the drawn stand in stays
}

/** The peaks of a file, null until they are read (or when it cannot be read). */
export function usePeaks(file: string, project?: string): Float32Array | null {
  const [peaks, setPeaks] = useState<Float32Array | null>(cache.get(file) ?? null);
  useEffect(() => {
    if (cache.has(file)) { setPeaks(cache.get(file) ?? null); return; }
    let on = true;
    let job = waiting.get(file);
    if (!job) { job = read(file, project).then((p) => { cache.set(file, p); waiting.delete(file); return p; }); waiting.set(file, job); }
    void job.then((p) => { if (on) setPeaks(p); });
    return () => { on = false; };
  }, [file, project]);
  return peaks;
}
