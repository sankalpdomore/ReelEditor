// Instagram's Reels interface laid over a vertical preview, so what is built can be checked against what the app covers
// (Sankalp, 9 Dec 2026, brought over from ContentApp's components/reel-editor/reel-instagram-overlay.tsx): the status bar
// at the top, the like, comment, repost, share, more and audio column on the right, the account, Follow, music and
// caption lines at the bottom left, the progress bar and the floating nav bar. Every place is a share of the frame
// measured off a real reel on an iPhone (styles.css .ig-mask), so it scales with the preview. It never takes a click and
// is never in the export.
import { Heart, ChatCircle, Repeat, PaperPlaneTilt, List, MusicNotes, House, PlayCircle, MagnifyingGlass, InstagramLogo } from '@phosphor-icons/react';
import signal from '../assets/instagram/signal.svg';
import wifi from '../assets/instagram/wifi.svg';
import battery from '../assets/instagram/battery.svg';
import avatar from '../assets/instagram/avatar.jpg';
import { Switch } from './Switch';

const icon = (src: string): React.CSSProperties => ({ maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")` });

export function InstagramMask({ box }: { box: { x: number; y: number; w: number; h: number } }) {
  return (
    <div className="ig-mask" aria-hidden="true" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
      <div className="ig-status">
        <span className="ig-status-time">9:41</span>
        <span className="ig-status-icons">
          <span className="ig-sb ig-sb-signal" style={icon(signal)} />
          <span className="ig-sb ig-sb-wifi" style={icon(wifi)} />
          <span className="ig-sb ig-sb-battery" style={icon(battery)} />
        </span>
      </div>
      <div className="ig-actions">
        <span className="ig-action"><Heart weight="bold" />11K</span>
        <span className="ig-action"><ChatCircle weight="bold" />1,260</span>
        <span className="ig-action"><Repeat weight="bold" />220</span>
        <span className="ig-action"><PaperPlaneTilt weight="bold" />6,266</span>
        <span className="ig-action"><List weight="bold" /></span>
        <span className="ig-audio" />
      </div>
      <div className="ig-account">
        <span className="ig-avatar"><img src={avatar} alt="" /></span>
        <span className="ig-account-lines">
          <b>sankalpdomore</b>
          <span><MusicNotes weight="fill" />Original audio</span>
        </span>
        <span className="ig-follow">Follow</span>
      </div>
      <div className="ig-caption">"FOLLOW" first and then comment to get this in your DMs...</div>
      <div className="ig-progress"><span /></div>
      <div className="ig-nav">
        <House weight="bold" />
        <span className="ig-nav-current"><PlayCircle weight="fill" /></span>
        <PaperPlaneTilt weight="bold" />
        <MagnifyingGlass weight="bold" />
        <span className="ig-avatar ig-avatar-small"><img src={avatar} alt="" /></span>
      </div>
    </div>
  );
}

// The switch above the preview that turns the mask on and off, its words saying which (Sankalp, 9 Dec 2026: "give toggle
// to turn on and off above it"), remembered on this computer.
export function InstagramMaskToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="btn xs ghost switch-btn ig-toggle" role="switch" aria-checked={on} onClick={onToggle}
      title={on ? 'Instagram mask is on: Instagram’s Reels interface over the video. Click to turn it off' : 'Instagram mask: show what Instagram’s Reels interface covers on the video'}>
      <InstagramLogo size={14} weight="bold" /><span className="btn-label">Instagram mask</span><Switch on={on} />
    </button>
  );
}
