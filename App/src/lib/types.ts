// The shapes the engine's get_project and list_projects return, as far as the interface reads them.
export type Word = { i: number; w: string; s: number; e: number; cut: boolean };
export type Clip = { id: string; source: string; file: string; label: string; in: number; out: number; editStart: number; editEnd: number; length: number; muteAudio: boolean };
export type Segment = { clip: string; source: string; in: number; out: number; outStart: number; outEnd: number; mute?: boolean }; // mute: the clip's own sound is silent here
export type Source = { id: string; file: string; duration: number; width: number; height: number; label: string };
export type Range = { s: number; e: number };
// A sound laid over the reel: a voice over, or a new take (replaces true) that says some words again over the video's own.
// words: how many words its transcription has (0 until it is transcribed); sound: music or an effect, never transcribed.
export type AudioOverlay = { id: string; label: string; file: string; start: number; duration: number; gain: number; replaces?: boolean; take?: string; words?: number; sound?: boolean;
  in?: number; out?: number; // the part of the file that plays
  speed?: number; // how fast it plays, its pitch kept (Sankalp, 8 Dec 2026): 1.5 takes two thirds of the time; none is 1x
  origin?: string; // the recording as it was added; with echo set, file is reduce_echo's cleaned copy of it
  echo?: 'gentle' | 'strong'; echoBoost?: number; // reduce_echo's level, and what it raised the gain by to keep the loudness
  pieces?: { fileIn: number; fileOut: number; outStart: number }[]; // where each part of it plays in the reel (output time), the cuts taken out
  window?: import('./frames').FaceWindow; // a video shown with the reel: a split screen, a corner or floating window, or a face window (lib/frames.ts)
  kind?: import('./frames').WindowKind; // which of them, as the engine names it
};
export type Project = {
  project: string; projectTitle: string; status: 'draft' | 'live'; rev: number; canUndo: boolean; canRedo: boolean;
  clips: Clip[]; segments: Segment[]; sources: Source[]; words?: Word[]; keep: Range[]; cuts: Range[]; rangeCuts: Range[];
  pendingWords: number[]; waitingCuts: number; mutes?: Range[]; /* muted stretches of the clips' own sound, edit seconds (mute_range) */ duration: number; editDuration: number; speed: number; size: [number, number];
  captions: boolean; captionSource?: import('./captions').CaptionSource; video: string; files: { project: string; exports: string }; audioOverlays?: AudioOverlay[];
  extraWords?: { w: string; s: number; e: number; from: string }[]; // the words of added videos (s1) and audio overlays (o1), in edit time
  animations?: Anim[]; // the Animation layer: text layers and the Mac app's other animations, edit seconds
};
// One animation on the Animation layer (get_project animations). A text layer (kind text) is free words placed over the
// picture in its own style (lib/textLayers.ts); the other kinds come from the Mac app's Add layer menu.
export type Anim = { id: string; kind: string; start: number; end: number; outStart?: number; outEnd?: number; text?: string;
  style?: Record<string, any>; enter?: string; exit?: string; side?: string; position?: string };
// What runs on a project (get_status): a transcription or an export, with what it is doing now.
export type JobStatus = { state: 'ready' | 'transcribing' | 'exporting' | 'error' | string; kind?: string; message?: string; progress?: number };
// A paragraph of the project's own video points at its words by index; one of another video carries its words itself
// (extra, edit seconds), read with get_words.
export type ExtraWord = { w: string; s: number; e: number };
export type Paragraph = { n: number; firstWord: number; lastWord: number; start: number; end: number; clip: string; source?: string; title?: string; video?: string; extra?: ExtraWord[] };
export type ProjectSummary = { name: string; title: string; duration: number; editDuration: number; reelStatus: string; status: string; clips: number; cuts: number; hasWords: boolean; file: string; video: string | null; draft?: boolean; openedAt?: number | null; test?: boolean };
/** How long an overlay plays: the part of its file between in and out (duration is the whole file's length, so a layer
 *  split or trimmed would be drawn too long by it). */
export function overlayLength(o: Pick<AudioOverlay, 'duration' | 'in' | 'out' | 'speed'>): number { return ((o.out ?? o.duration) - (o.in ?? 0)) / (o.speed || 1); }
