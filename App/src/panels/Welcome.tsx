// The Open a reel page, as the Mac app's (Sankalp, 5 Dec 2026): a dashed area to drop a video on, with Choose videos,
// Open project and the Transcribe new videos switch, then Recent projects, the most recently opened first, each with
// its Draft or Live pill, when it was opened, whether it is open in a tab, where its file is saved and how long it is.
// The list is the Mac app's own (projects.json in ~/Movies/Reel Editor), so a project opened in either shows in both.
// Open project puts a .reel.json saved anywhere on the list and opens it. Choose videos asks where to save the new
// project, then makes it with create_project. Files dropped on the page (Sankalp, 6 Dec 2026): a project file opens;
// videos, images and audio dropped together make one reel of the videos in drop order, then the images go in after
// them as clips and the audio on the Voice lane from the start (lib/drops.ts). The Electron app reads each file where
// it is; a browser tab is not told where a dropped file is, so it copies the files to the projects folder's _dropped
// first. A project file dropped in a browser tab points to Open project.
import { useState } from 'react';
import { UploadSimple, FolderOpen, FilmStrip, File, CircleNotch, NotePencil, Check } from '@phosphor-icons/react';
import { useStore } from '../lib/store';
import { pick, tool } from '../lib/api';
import { addFiles, kindOf, pathsOf } from '../lib/drops';
import { native } from '../native';
import { Switch } from '../ui/Switch';
import type { ProjectSummary } from '../lib/types';

// A project's name from text, as the Mac app makes one (Store.slug): lowercase letters and digits joined by dashes.
export function slug(s: string): string {
  const out = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return out ? out.slice(0, 80) : 'video';
}

// The name a new project is offered (Store.freeName): today's date, the video's name and the next free version.
export function freeName(video: string, taken: Set<string>): string {
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const base = `${day}-${slug(video.split('/').pop()!.replace(/\.[^.]+$/, ''))}`;
  let v = 1;
  while (taken.has(`${base}-v${v}`)) v++;
  return `${base}-v${v}`;
}

const when = (secs: number) => {
  const d = new Date(secs * 1000);
  const time = d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
  return `${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' })}, ${time}`;
};

export function Welcome() {
  const { projects, home, userHome, tabs, opened, transcribeNew, open, listProjects, setSetting } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  // the most recently opened first, here or in the Mac app
  const last = (p: ProjectSummary) => Math.max(p.openedAt ?? 0, opened[p.name] ?? 0);
  const rows = [...projects].sort((a, b) => last(b) - last(a));

  const openFile = async (path: string) => {
    setError(null);
    try {
      const r = await tool<{ project: string }>('add_project', { path });
      await listProjects();
      await open(r.project);
    } catch (e) { setError((e as Error).message); }
  };

  const create = async (videos: string[], extra: string[] = []) => {
    setError(null);
    try {
      const name = freeName(videos[0], new Set(projects.map((p) => p.name)));
      const [where] = await pick({ kind: 'save', name: name + '.reel.json', folder: home || undefined });
      if (!where) return;
      const file = where.split('/').pop()!.replace(/\.reel\.json$|\.json$/, '');
      const folder = where.slice(0, where.lastIndexOf('/'));
      setBusy('Reading the video');
      const r = await tool<{ project: string }>('create_project', {
        ...(videos.length > 1 ? { videos } : { path: videos[0] }), name: slug(file), folder, transcribe: transcribeNew,
      });
      await listProjects();
      await open(r.project);
      // the images and audio dropped with the videos, in drop order, after the videos
      if (extra.length) await addFiles(r.project, extra, { at: 0 }, setBusy).then(() => useStore.getState().refresh());
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  };

  const chooseVideos = async () => { try { const v = await pick({ kind: 'videos' }); if (v.length) await create(v); } catch (e) { setError((e as Error).message); } };
  const chooseProject = async () => { try { const [f] = await pick({ kind: 'project' }); if (f) await openFile(f); } catch (e) { setError((e as Error).message); } };

  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (!files.length) return;
    setError(null);
    const projectFile = files.find((f) => kindOf(f.name) === 'project');
    if (projectFile) {
      if (native) void openFile(native.pathForFile(projectFile));
      else setError('This browser tab cannot tell where a dropped project file is on your Mac. Use Open project.');
      return;
    }
    if (!files.some((f) => kindOf(f.name) === 'video')) { setError('Drop a video (mp4, mov or m4v), with any images and audio to go with it, or a project file (.reel.json).'); return; }
    void (async () => {
      try {
        const paths = await pathsOf(files, null, setBusy);
        setBusy(null);
        await create(paths.filter((p) => kindOf(p) === 'video'), paths.filter((p) => kindOf(p) !== 'video'));
      } catch (err) { setBusy(null); setError((err as Error).message); }
    })();
  };

  return (
    <div className="welcome">
      <div className="welcome-col">
        <h1>Open a reel</h1>
        <div className={'drop-zone' + (over ? ' over' : '')}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
          <UploadSimple size={32} weight="bold" color="var(--secondary)" />
          <div className="drop-text">Drop videos here, with images and audio if you like: they are transcribed on this Mac with a time on every word</div>
          {busy ? (
            <div className="drop-busy"><CircleNotch size={16} weight="bold" className="spin" />{busy}</div>
          ) : (
            <>
              <div className="drop-actions">
                <button className="btn md primary" onClick={chooseVideos}><FilmStrip size={16} weight="bold" />Choose videos</button>
                <button className="btn md" onClick={chooseProject} title="Open a project file (.reel.json) saved anywhere (Cmd O)"><FolderOpen size={16} weight="bold" />Open project</button>
              </div>
              <button className="drop-switch" onClick={() => setSetting({ transcribeNew: !transcribeNew })}>Transcribe new videos<Switch on={transcribeNew} /></button>
            </>
          )}
        </div>
        {error && <div className="note retake-error">{error}</div>}

        {rows.length > 0 && (
          <>
            <h2>Recent projects</h2>
            <div className="recent-list">
              {rows.map((p) => {
                const t = last(p);
                const live = p.reelStatus === 'live';
                return (
                  <div key={p.name} className={`recent-card recent-card-${p.name}`} onClick={() => open(p.name)} title={p.file}>
                    <div className="recent-main">
                      <div className="recent-title">
                        <span className="recent-name">{p.title || p.name}</span>
                        {p.test && <span className="test-pill" title="A test reel from the test folder, for reviewing the app. It is not on your projects list.">Test</span>}
                        {live ? <span className="status-pill live"><Check size={12} weight="bold" />Live</span> : <span className="status-pill draft"><NotePencil size={12} weight="bold" />Draft</span>}
                      </div>
                      <div className="recent-meta">
                        {t > 0 && <span>Opened {when(t)}</span>}
                        {tabs.includes(p.name) && <><span>·</span><span>Open in a tab</span></>}
                      </div>
                      {p.file && <div className="recent-file"><File size={12} weight="bold" /><span>{userHome && p.file.startsWith(userHome + '/') ? '~' + p.file.slice(userHome.length) : p.file}</span></div>}
                    </div>
                    <span className="recent-length">{p.video ? `${(p.editDuration ?? 0).toFixed(1)} s` : 'No video yet'}</span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
