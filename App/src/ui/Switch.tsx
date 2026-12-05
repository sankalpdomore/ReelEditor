// A small on and off switch, as the Mac app's pill switch: a track with a knob that slides across (Sankalp, 5 Dec 2026).
export function Switch({ on }: { on: boolean }) {
  return <span className={'switch' + (on ? ' on' : '')} aria-hidden="true"><i /></span>;
}
