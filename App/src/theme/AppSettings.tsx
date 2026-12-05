// App settings, dropping from its button at the right of the top bar: the appearance (light, dark or the system's) and
// the interface style, Classic (the Mac app's own look) or Framer (Canvas Studio's), as Canvas Studio's ThemeMenu lets
// both be picked. Both are saved on the server, so the choice comes back after a reload or a relaunch.
import { PaintBrush, Layout, Browser, SquaresFour, X, Gear, Sun, Moon, Desktop } from '@phosphor-icons/react';
import { useStore, type Scheme, type UiStyle } from '../lib/store';
import { Seg } from '../ui/Seg';
import { Inset } from '../ui/Inset';

export function AppSettings() {
  const { ui, scheme, setSetting, set } = useStore();
  const close = () => set({ settingsOpen: false });
  return (
    <div className="popover-layer" onPointerDown={close}>
      <div className="card settings-card" onPointerDown={(e) => e.stopPropagation()}>
        <div className="card-head">
          <Gear size={16} weight="bold" color="var(--muted)" /> App settings <span className="grow" />
          <button className="btn ghost icon sm" onClick={close} title="Close (Escape)"><X size={14} weight="bold" /></button>
        </div>
        <Inset title="Appearance" icon={<PaintBrush size={14} weight="bold" />}>
          <Seg<Scheme> full value={scheme} onChange={(v) => setSetting({ scheme: v })} items={[
            { value: 'light', label: 'Light', icon: <Sun size={14} weight="bold" /> },
            { value: 'dark', label: 'Dark', icon: <Moon size={14} weight="bold" /> },
            { value: 'system', label: 'System', icon: <Desktop size={14} weight="bold" /> },
          ]} />
        </Inset>
        <Inset title="Interface style" icon={<Layout size={14} weight="bold" />}>
          <Seg<UiStyle> full value={ui} onChange={(v) => setSetting({ ui: v })} items={[
            { value: 'classic', label: 'Classic', icon: <Browser size={14} weight="bold" /> },
            { value: 'framer', label: 'Framer', icon: <SquaresFour size={14} weight="bold" /> },
          ]} />
          <div className="note">Framer puts each part of the window on its own rounded card, with softer fields and blue highlights. Classic is the Mac app's own look.</div>
        </Inset>
      </div>
    </div>
  );
}
