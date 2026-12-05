// Each clip's colour when the timeline is colour coded (Sankalp, 5 Dec 2026): by its place in the reel, so neighbours
// differ, from a set of clear but quiet colours. Red is left out, as it marks cuts.
const COLOURS = ['#3e63dd', '#12a594', '#f76b15', '#8e4ec6', '#d6409f', '#46a758', '#0090ff', '#ab6400'];
export function clipColour(index: number): string { return COLOURS[((index % COLOURS.length) + COLOURS.length) % COLOURS.length]; }
