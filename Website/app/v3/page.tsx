import type { Metadata } from "next"
import { SiteNav } from "@/components/site-nav/site-nav"
import { Button } from "@/components/ui/button/button"
import { AppWindow } from "@/components/home-v3/app-window"
import "@/components/home/home-sections.css"

export const metadata: Metadata = {
  title: "Reel Editor: talking-head reels, edited by the words you said",
  description: "A Mac app that turns a raw talking-head take into a tight reel. Cut by the transcript, let Claude make the first pass, and keep every file on your Mac.",
}

// Version 3 of the landing (Sankalp, 23 Nov 2026): version A's header, headline, subtitle and buttons over the app drawn in
// HTML and CSS instead of its screenshot, simplified to the transcript, timeline and video. Only the part above the fold
// for now; the sections after it come back as it improves. The home page and /v2 are left as they are.
export default function LandingV3() {
  return (
    <>
      <SiteNav active="home" />
      <main>
        <section className="home-hero">
          <span className="home-hero-badge"><i className="ph-bold ph-sparkle" aria-hidden />Private beta for Mac</span>
          <h1 className="home-hero-title">Talking-head reels, edited by the words you said</h1>
          <p className="home-hero-subtitle">
            Drop in your raw takes. The app transcribes them on your Mac, Claude makes the first pass, and you approve every cut by reading, not scrubbing.
          </p>
          <div className="home-hero-actions">
            <Button href="/pricing#beta" size="lg"><i className="ph-bold ph-apple-logo" aria-hidden />Get the beta</Button>
            <Button href="#app" size="lg" variant="secondary-gradient"><i className="ph-bold ph-play-circle" aria-hidden />See how it works</Button>
          </div>
          <p className="home-hero-note">For macOS 26 on Apple silicon</p>
          <AppWindow />
        </section>
      </main>
    </>
  )
}
