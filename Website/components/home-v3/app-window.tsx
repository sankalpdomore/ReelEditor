import Image from "next/image"
import "./app-window.css"

// Version 3's hero picture (Sankalp, 23 Nov 2026): the Mac app's editor drawn in HTML and CSS instead of a screenshot, and
// simplified to what it shows: the transcript with Claude's cuts, the timeline and the video with its caption. The app's
// buttons around them (Approve, Project, Chat, Export, the layouts and settings) are left out.

type Word = { w: string; cut?: boolean; dim?: boolean; on?: boolean }

const words = (text: string, mark: Partial<Word> = {}): Word[] => text.split(" ").map((w) => ({ w, ...mark }))

const paragraphs: { time: string; tone: "blue" | "amber"; parts: (Word | { fix: string; was: string })[] }[] = [
  {
    time: "0:00",
    tone: "blue",
    parts: [
      ...words("Here are"), { w: "three", on: true }, ...words("remote jobs hiring this week."),
      ...words("Um,", { cut: true }),
      ...words("first, a product designer at a fintech in Berlin, open across Europe."),
      ...words("Second, a backend engineer at a climate startup, you know, open to anyone in Asia.", { cut: true }),
      ...words("Second, a backend engineer at a climate startup, open to anyone in Asia."),
    ],
  },
  {
    time: "0:21",
    tone: "amber",
    parts: [
      ...words("And third, a growth marketer at a design tool."),
      { fix: "Links in my bio.", was: "The links are in my bio." },
      ...words("Follow for more every week."),
    ],
  },
]

// The timeline: cuts as edit seconds over a 31 second clip, and the words' blocks on the captions lane.
const LENGTH = 31
const cuts: [number, number][] = [[3.9, 4.2], [9.5, 15.5]]
const wordBlocks = Array.from({ length: 58 }, (_, i) => {
  const s = 0.4 + i * 0.5
  return [s, s + 0.36 + ((i * 7) % 5) * 0.02] as [number, number]
}).filter(([s]) => s < 29.6)
const pct = (t: number) => `${(t / LENGTH) * 100}%`

export function AppWindow() {
  return (
    <div className="v3-app" id="app" aria-label="The Reel Editor app: a transcript with Claude's cuts, the timeline and the video">
      <div className="v3-app-bar">
        <span className="v3-app-bar-lights" aria-hidden><i /><i /><i /></span>
        <span className="v3-app-bar-brand">
          <Image src="/images/app-icon.png" alt="" width={20} height={20} className="v3-app-bar-brand-icon" />
          Reel editor
        </span>
        <span className="v3-app-bar-title">Remote jobs this week</span>
        <span className="v3-app-bar-spacer" />
      </div>

      <div className="v3-app-body">
        <div className="v3-app-main">
          <section className="v3-app-transcript">
            <div className="v3-app-head">
              <i className="ph-bold ph-text-align-left" aria-hidden />
              <span className="v3-app-head-label">Transcript</span>
              <span className="v3-app-head-note"><i className="ph-bold ph-scissors" aria-hidden />2 cuts, 7 s saved</span>
            </div>
            <h3 className="v3-app-transcript-title">Remote jobs this week</h3>
            {paragraphs.map((p) => (
              <div key={p.time} className="v3-app-paragraph">
                <span className="v3-app-paragraph-time">{p.time}</span>
                <p className={`v3-app-paragraph-text v3-app-paragraph-text--${p.tone}`}>
                  {p.tone === "blue" && (
                    <span className="v3-app-claude">
                      <span className="v3-app-claude-spinner" aria-hidden />
                      <i className="ph-fill ph-asterisk v3-app-claude-mark" aria-hidden />
                      Claude is applying trims, 0:09 to 0:15
                    </span>
                  )}
                  {p.parts.map((x, i) =>
                    "fix" in x ? (
                      <span key={i}>
                        <span className="v3-word v3-word--was">{x.was}</span>{" "}
                        <span className="v3-word v3-word--fix"><i className="ph-bold ph-pencil-simple" aria-hidden />{x.fix}</span>{" "}
                      </span>
                    ) : (
                      <span key={i}>
                        <span className={`v3-word${x.cut ? " v3-word--cut" : ""}${x.on ? " v3-word--on" : ""}`}>{x.w}</span>{" "}
                      </span>
                    ),
                  )}
                </p>
              </div>
            ))}
          </section>

          <section className="v3-app-timeline">
            <div className="v3-app-timeline-bar">
              <i className="ph-fill ph-play v3-app-timeline-bar-play" aria-hidden />
              <span className="v3-app-timeline-bar-lock"><i className="ph-bold ph-lock-simple" aria-hidden />Claude is editing, your edits wait</span>
              <span className="v3-app-timeline-bar-spacer" />
              <span className="v3-app-timeline-bar-time"><i className="ph-bold ph-play-circle" aria-hidden />0:01.20</span>
              <span className="v3-app-timeline-bar-time v3-app-timeline-bar-time--trimmed"><i className="ph-bold ph-scissors" aria-hidden />0:24.39</span>
            </div>
            <div className="v3-app-lanes">
              <div className="v3-app-lanes-names">
                <span><i className="ph-bold ph-magic-wand" aria-hidden />Animation</span>
                <span className="v3-app-lanes-names-tall"><i className="ph-bold ph-film-strip" aria-hidden />Video</span>
                <span><i className="ph-bold ph-waveform" aria-hidden />Audio</span>
                <span><i className="ph-bold ph-closed-captioning" aria-hidden />Captions</span>
              </div>
              <div className="v3-app-lanes-track">
                <div className="v3-app-ruler" aria-hidden>
                  {[0, 5, 10, 15, 20, 25, 30].map((t) => (
                    <span key={t} style={{ left: pct(t) }}>0:{String(t).padStart(2, "0")}</span>
                  ))}
                </div>
                <div className="v3-app-lane v3-app-lane--anim">
                  <span className="v3-app-focus" style={{ left: pct(9.5), width: pct(6) }} />
                </div>
                <div className="v3-app-lane v3-app-lane--video">
                  <span className="v3-app-clip"><span className="v3-app-clip-label">Clip 1, main</span></span>
                </div>
                <div className="v3-app-lane v3-app-lane--audio">
                  <span className="v3-app-wave" />
                </div>
                <div className="v3-app-lane v3-app-lane--captions">
                  {wordBlocks.map(([s, e]) => (
                    <span key={s} className="v3-app-word-block" style={{ left: pct(s), width: pct(e - s) }} />
                  ))}
                </div>
                {cuts.map(([s, e]) => (
                  <span key={s} className="v3-app-cut" style={{ left: pct(s), width: pct(e - s) }} aria-hidden />
                ))}
                <span className="v3-app-playhead" style={{ left: pct(1.2) }} aria-hidden />
              </div>
            </div>
          </section>
        </div>

        <aside className="v3-app-preview">
          <div className="v3-app-video">
            <span className="v3-app-video-caption">
              <span>Here are</span> <span className="v3-app-video-caption-on">three</span>
            </span>
          </div>
          <div className="v3-app-player">
            <span className="v3-app-player-time">0:01.20<small>0:24.39</small></span>
            <i className="ph-bold ph-skip-back" aria-hidden />
            <span className="v3-app-player-play"><i className="ph-fill ph-play" aria-hidden /></span>
            <i className="ph-bold ph-skip-forward" aria-hidden />
          </div>
        </aside>
      </div>
    </div>
  )
}
