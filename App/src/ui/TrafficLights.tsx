// The three macOS window buttons, drawn in the browser copy only so it looks like the Mac window (Sankalp, 5 Dec 2026).
// They are for looks and do nothing. In the Electron app macOS draws the real ones in the same place, so these are left out.
import { native } from '../native';

export function TrafficLights() {
  if (native) return null;
  return (
    <div className="traffic-lights" aria-hidden="true">
      <span style={{ background: '#FF5F57' }} />
      <span style={{ background: '#FEBC2E' }} />
      <span style={{ background: '#28C840' }} />
    </div>
  );
}
