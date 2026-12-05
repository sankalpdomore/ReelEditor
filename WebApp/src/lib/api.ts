// The interface's link to the server: every engine tool by its MCP name, the app's settings and the stream of changes.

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

export async function getSettings(): Promise<Record<string, any>> {
  return (await fetch('/api/settings')).json();
}

export async function saveSettings(patch: Record<string, unknown>): Promise<void> {
  await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
}

export function mediaUrl(file: string): string {
  return `/api/media?path=${encodeURIComponent(file)}`;
}

// Calls back with a project's name each time its file changes on disk, from anywhere.
export function onProjectChange(cb: (project: string) => void): () => void {
  const es = new EventSource('/api/events');
  es.onmessage = (e) => { try { cb(JSON.parse(e.data).project); } catch { /* a keepalive */ } };
  return () => es.close();
}
