// The window's close, minimise and full screen buttons, drawn by the app at 16 by 16 instead of macOS's own, which
// cannot be resized and read as squeezed on macOS 27 (Sankalp, 5 Dec 2026). A copy of Canvas Studio's
// (DesignApp/MacApp/src/framer/WindowLights.tsx) and of the Swift app's (MacApp/Sources/ReelEditor/WindowLights.swift):
// three circles 8 apart, the first 16 in from the window's left edge and centred on the top bar; the marks show inside
// all three while the pointer is over the group, the green one shows a plus while Option is held; in the background
// all three turn grey until the pointer is over them; in full screen the yellow one is greyed out and the green one
// shows the exit arrows. In the Electron app red closes through the window's normal close path, yellow minimises and
// green toggles full screen (Option-click zooms instead), and macOS's own buttons are hidden (electron/main.ts). In the
// browser copy there is no window to control: the same buttons are drawn and do nothing.
import { useEffect, useState } from 'react';
import { native, type WindowState } from '../native';

const GLYPH = { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': true } as const;

export function WindowLights() {
  const [st, setSt] = useState<WindowState>(() => ({ focused: document.hasFocus(), full: false }));
  const [alt, setAlt] = useState(false);

  // the window's focus and full screen state: from the main process in the app, from the page's own focus in a browser
  useEffect(() => {
    if (native) {
      void native.windowState().then((s) => s && setSt(s));
      return native.onWindowState(setSt);
    }
    const on = () => setSt((s) => ({ ...s, focused: document.hasFocus() }));
    window.addEventListener('focus', on); window.addEventListener('blur', on);
    return () => { window.removeEventListener('focus', on); window.removeEventListener('blur', on); };
  }, []);

  // Option turns the full screen arrows into a plus (zoom), as on macOS
  useEffect(() => {
    const k = (e: KeyboardEvent) => setAlt(e.altKey);
    const off = () => setAlt(false);
    window.addEventListener('keydown', k); window.addEventListener('keyup', k); window.addEventListener('blur', off);
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('keyup', k); window.removeEventListener('blur', off); };
  }, []);

  const act = (a: 'close' | 'minimize' | 'zoom', e: React.MouseEvent) => native?.windowControl(a, e.altKey);
  // a press never takes the keyboard from the editor, and never starts a window drag (no-drag in styles.css)
  const keep = (e: React.MouseEvent) => e.preventDefault();

  return (
    <span className={'window-lights' + (st.focused ? '' : ' blurred')}>
      <button type="button" tabIndex={-1} className="window-light close" aria-label="Close" onMouseDown={keep} onClick={(e) => act('close', e)}>
        <svg {...GLYPH}><path d="M5.2 5.2l5.6 5.6M10.8 5.2l-5.6 5.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
      </button>
      <button type="button" tabIndex={-1} className="window-light min" aria-label="Minimise" disabled={st.full} onMouseDown={keep} onClick={(e) => act('minimize', e)}>
        <svg {...GLYPH}><path d="M4.6 8h6.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
      </button>
      <button type="button" tabIndex={-1} className="window-light zoom" aria-label={st.full ? 'Exit full screen' : 'Enter full screen'} onMouseDown={keep} onClick={(e) => act('zoom', e)}>
        {alt && !st.full
          ? <svg {...GLYPH}><path d="M8 4.6v6.8M4.6 8h6.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
          : st.full
            ? <svg {...GLYPH}><path d="M8.4 3.9v3.7h3.7zM7.6 12.1V8.4H3.9z" fill="currentColor" /></svg>
            : <svg {...GLYPH}><path d="M5 5h4.2L5 9.2zM11 11H6.8L11 6.8z" fill="currentColor" /></svg>}
      </button>
    </span>
  );
}
