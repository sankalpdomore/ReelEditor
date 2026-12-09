import { createRoot } from 'react-dom/client';
import './styles.css';
import './captionFonts.css';
import { App } from './App';
import { TipLayer } from './ui/Tooltip';

// A pinch (a wheel with Ctrl, as the trackpad sends it) never zooms the page, anywhere (Sankalp, 9 Dec 2026: "disable zoom
// in to pinch in the app other than the timeline"). Only this listener can stop it, as React's wheel listeners may not;
// the timeline still gets the pinch and zooms itself (Timeline.tsx onWheel).
window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
// Safari's own pinch events, for the browser copy opened there
for (const g of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(g, (e) => e.preventDefault(), { passive: false });

createRoot(document.getElementById('root')!).render(<><App /><TipLayer /></>);
