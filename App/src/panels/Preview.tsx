// The video column: the reel playing with its cuts skipped (lib/player.ts), the caption line under way, and the
// transport: the time over the trimmed length, a frame back, play, a frame on, and the original length. A click on the
// caption opens the Captions card (Sankalp, 7 Dec 2026), the same card as the Captions lane's.
import { useMemo } from 'react';
import { SkipBack, SkipForward, Play, Pause } from '@phosphor-icons/react';
import { useStore } from '../lib/store';
import { attach, toggle, step } from '../lib/player';
import { editToOutput, timecode } from '../lib/time';
import { captionWords } from '../lib/captions';

export function Preview({ style }: { style?: React.CSSProperties }) {
  const { project, playhead, playing } = useStore();
  // The words around the playhead as a simple caption line; the real caption styles are drawn in the export.
  const caption = useMemo(() => {
    if (!project?.captions) return '';
    // the caption source's words (lib/captions.ts): the voice over's alone, or the clips', muted and cut ones left out
    const kept = captionWords(project).filter((w) => editToOutput(project, (w.s + w.e) / 2) !== null);
    const i = kept.findIndex((w) => { const o = editToOutput(project, w.s); return o !== null && o > playhead; });
    const at = i < 0 ? kept.length : i;
    const from = Math.max(0, at - 3);
    return kept.slice(from, from + 5).map((w) => w.w).join(' ');
  }, [project, playhead]);
  if (!project) return null;
  const speed = project.speed || 1;
  return (
    <div className="zone preview" style={style}>
      <div className="stage">
        <video ref={attach} onClick={toggle} playsInline preload="auto" />
        {/* a click on the caption opens the Captions card (style, font, size, colour, position, highlight and where its words
            come from) beside the video, so the caption stays in sight; it never plays or pauses */}
        {caption && <div className="caption-line" data-layer="captions" title="Caption settings: style, font, size, colour, position and where its words come from"
          onClick={(e) => {
            e.stopPropagation();
            const stage = e.currentTarget.parentElement!.getBoundingClientRect();
            const zone = e.currentTarget.closest('.zone')?.getBoundingClientRect() ?? stage;
            window.dispatchEvent(new CustomEvent('open-layer-card', { detail: { kind: 'captions', x: Math.max(226, stage.left - 218), y: zone.bottom } }));
          }}>{caption}</div>}
      </div>
      <div className="transport">
        <span className="time">{timecode(playhead / speed)} <span className="total">/ {timecode(project.duration / speed)}</span></span>
        <button className="btn ghost icon" onClick={() => step(-1 / 30)} title="Back a frame (Left arrow)"><SkipBack size={18} weight="bold" /></button>
        <button className="play-big" onClick={toggle} title="Play or pause (Space)">{playing ? <Pause size={22} weight="fill" /> : <Play size={22} weight="fill" />}</button>
        <button className="btn ghost icon" onClick={() => step(1 / 30)} title="Forward a frame (Right arrow)"><SkipForward size={18} weight="bold" /></button>
        <span className="orig">Original {timecode(project.editDuration)}</span>
      </div>
    </div>
  );
}
