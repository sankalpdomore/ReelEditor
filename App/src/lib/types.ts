// The shapes the engine's get_project and list_projects return, as far as the interface reads them.
export type Word = { i: number; w: string; s: number; e: number; cut: boolean };
export type Clip = { id: string; source: string; file: string; label: string; in: number; out: number; editStart: number; editEnd: number; length: number; muteAudio: boolean };
export type Segment = { clip: string; source: string; in: number; out: number; outStart: number; outEnd: number };
export type Source = { id: string; file: string; duration: number; width: number; height: number; label: string };
export type Range = { s: number; e: number };
// A sound laid over the reel: a voice over, or a new take (replaces true) that says some words again over the video's own.
export type AudioOverlay = { id: string; label: string; file: string; start: number; duration: number; gain: number; replaces?: boolean; take?: string };
export type Project = {
  project: string; projectTitle: string; status: 'draft' | 'live'; rev: number; canUndo: boolean; canRedo: boolean;
  clips: Clip[]; segments: Segment[]; sources: Source[]; words?: Word[]; keep: Range[]; cuts: Range[]; rangeCuts: Range[];
  pendingWords: number[]; waitingCuts: number; duration: number; editDuration: number; speed: number; size: [number, number];
  captions: boolean; video: string; files: { project: string; exports: string }; audioOverlays?: AudioOverlay[];
};
// A paragraph of the project's own video points at its words by index; one of another video carries its words itself
// (extra, edit seconds), read with get_words.
export type ExtraWord = { w: string; s: number; e: number };
export type Paragraph = { n: number; firstWord: number; lastWord: number; start: number; end: number; clip: string; source?: string; title?: string; extra?: ExtraWord[] };
export type ProjectSummary = { name: string; title: string; duration: number; editDuration: number; reelStatus: string; status: string; clips: number; cuts: number; hasWords: boolean; file: string; video: string };
