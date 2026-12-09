// The interface's link to the server: every engine tool by its MCP name, the app's settings and the stream of changes.
import type { ProjectSummary } from './types';

export async function tool<T = any>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch(`/api/tool/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const j = await r.json();
  if (!j.ok) throw new Error(typeof j.data === 'string' ? j.data : JSON.stringify(j.data));
  return j.data as T;
}

/** The Claude account signed in on this Mac: its email and plan, or nulls when there is none. */
export async function getAccount(): Promise<{ email: string | null; plan: string | null }> {
  try { return await (await fetch('/api/account')).json(); } catch { return { email: null, plan: null }; }
}

/** Every Claude account on this Mac, by its config folder: email, organisation and plan only. */
export type ClaudeAccount = { id: string; dir: string; email: string; org: string | null; plan: string | null };
export async function getAccounts(): Promise<ClaudeAccount[]> {
  try { return (await (await fetch('/api/accounts')).json()).accounts ?? []; } catch { return []; }
}

/** A reel's chat from the Mac app: who wrote each message, its text and its time (seconds from 2001). */
export async function getChatHistory(project: string): Promise<{ role: string; text: string; t: number }[]> {
  try { const j = await (await fetch(`/api/chat-history?project=${encodeURIComponent(project)}`)).json(); return j.ok ? j.data.messages : []; } catch { return []; }
}

export async function getSettings(): Promise<Record<string, any>> {
  return (await fetch('/api/settings')).json();
}

export async function saveSettings(patch: Record<string, unknown>): Promise<void> {
  await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
}

/** The projects on the list, with where each is saved and when it was last opened. */
export async function getProjects(): Promise<{ root: string; userHome: string; projects: ProjectSummary[] }> {
  const j = await (await fetch('/api/projects')).json();
  if (!j.ok) throw new Error(String(j.data));
  return j.data;
}

/** A Finder window: a project file, videos, or where to save a new project. Cancelled, it gives none. */
export async function pick(req: { kind: 'project' | 'videos' | 'sound' } | { kind: 'save'; name: string; folder?: string }): Promise<string[]> {
  const r = await fetch('/api/pick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req) });
  const j = await r.json();
  if (!j.ok) throw new Error(String(j.data));
  return j.data.paths;
}

export function mediaUrl(file: string): string {
  return `/api/media?path=${encodeURIComponent(file)}`;
}

// Calls back with a project's name each time its file changes on disk, from anywhere; status is true when only its job
// status changed (an export or a transcription moving on).
export function onProjectChange(cb: (project: string, status: boolean) => void): () => void {
  const es = new EventSource('/api/events');
  es.onmessage = (e) => { try { const d = JSON.parse(e.data); cb(d.project, !!d.status); } catch { /* a keepalive */ } };
  return () => es.close();
}
