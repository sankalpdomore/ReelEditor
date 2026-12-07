// The loading look of the editor's panels while a reel opens (App.tsx Editor loading). Each one is built from its real
// panel's frame and classes (zone, panel-head, stage, transport, tl-bar, lane-names), with shimmering bars where the
// reel's own text, video and layers will be, so the page is the same to the pixel when the reel arrives
// (Sankalp, 7 Dec 2026).
import type { CSSProperties } from 'react';
import { TextAlignLeft, FilmStrip, Microphone, Waveform, ClosedCaptioning, Plus } from '@phosphor-icons/react';

const Bar = ({ w, h = 12, r = 6, style }: { w: number | string; h?: number; r?: number; style?: CSSProperties }) =>
  <div className="sk" style={{ width: w, height: h, borderRadius: r, ...style }} />;

export function SkTranscript() {
  return (
    <div className="zone" style={{ flex: 1 }} aria-busy="true" aria-label="Opening the reel">
      <div className="panel-head">
        <span className="panel-label"><TextAlignLeft size={16} weight="bold" />Transcript</span>
        <Bar w={110} />
        <span className="grow" />
        <Bar w={150} h={20} r={10} />
        <Bar w={110} h={20} r={10} />
      </div>
      <div className="transcript sk-transcript">
        <div className="reel-title"><Bar w="42%" h={30} r={8} /></div>
        {[['86%', '64%'], ['78%'], ['90%', '82%', '40%']].map((lines, c) => (
          <div key={c}>
            <div className="clip-head"><Bar w={16} h={16} r={4} /><Bar w={110} /><Bar w={230} h={10} /><span className="sk-rule" /></div>
            <div className="sk-para"><Bar w={52} h={10} /><div className="sk-lines">{lines.map((w, i) => <Bar key={i} w={w} h={16} />)}</div></div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SkPreview({ style }: { style?: CSSProperties }) {
  return (
    <div className="zone preview" style={style}>
      <div className="stage"><div className="sk sk-frame" /></div>
      <div className="transport">
        <Bar w={140} h={16} />
        <Bar w={18} h={18} r={4} />
        <div className="sk" style={{ width: 56, height: 56, borderRadius: '50%' }} />
        <Bar w={18} h={18} r={4} />
        <Bar w={130} h={16} />
      </div>
    </div>
  );
}

export function SkTimeline({ height }: { height: number }) {
  const lanes: [React.ReactNode, string, number, string][] = [
    [<FilmStrip size={16} weight="bold" />, 'Video', 72, '64%'],
    [<Microphone size={16} weight="bold" />, 'Voice', 36, '6%'],
    [<Waveform size={16} weight="bold" />, 'Audio', 36, '64%'],
    [<ClosedCaptioning size={16} weight="bold" />, 'Captions', 36, '40%'],
  ];
  return (
    <div className="zone" style={{ height, flexShrink: 0 }}>
      <div className="tl-bar">
        {[0, 1, 2, 3, 4].map((i) => <Bar key={i} w={20} h={20} r={5} style={{ margin: '0 6px' }} />)}
        <span className="grow" />
        <Bar w={360} />
        <Bar w={96} h={28} r={8} style={{ marginLeft: 8 }} />
        <Bar w={96} h={28} r={8} style={{ marginLeft: 8 }} />
        <Bar w={80} h={28} r={8} style={{ marginLeft: 8 }} />
      </div>
      <div className="tl-body">
        <div className="lane-names sk-names">
          <div className="lane-name sk-add"><Plus size={14} weight="bold" />Add layer</div>
          {lanes.map(([icon, name, h]) => <div key={name} className="lane-name" style={{ height: h }}>{icon}{name}</div>)}
        </div>
        <div className="sk-tracks">
          <div className="sk-ruler">{[0, 1, 2, 3, 4].map((i) => <Bar key={i} w={28} h={10} />)}</div>
          {lanes.map(([, name, h, w]) => <div key={name} className="sk-track" style={{ height: h }}><Bar w={w} h={h - 12} r={8} /></div>)}
        </div>
      </div>
    </div>
  );
}
