// The engine: the Swift app's own reel-mcp, run as a child process and spoken to over stdio (JSON-RPC, as any MCP
// client does). Every edit, every read and the export go through it, so the browser copy edits the same <name>.reel.json
// files with the same 111 tools, the same undo history and the same AVFoundation export as the Mac app, with nothing
// written twice. REEL_ENGINE names the binary; by default it is the build of the Mac app inside this folder, MacApp/.build.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { existsSync } from 'node:fs';

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void };

export class Engine {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private nextId = 0;
  private pending = new Map<number, Pending>();
  private ready: Promise<void> | null = null;

  constructor(private bin: string, private home: string) {}

  static findBinary(): string {
    const env = process.env.REEL_ENGINE;
    if (env) return env;
    const macApp = path.resolve(import.meta.dirname, '../MacApp/.build');
    const found = ['release/reel-mcp', 'debug/reel-mcp'].map((p) => path.join(macApp, p)).find((p) => existsSync(p));
    if (!found) throw new Error('reel-mcp not found: run swift build in ReelEditor/App/MacApp, or set REEL_ENGINE');
    return found;
  }

  // Starts the engine once and says hello; a crash starts it again on the next call.
  private start(): Promise<void> {
    if (this.ready) return this.ready;
    const proc = spawn(this.bin, [], {
      env: { ...process.env, REEL_EDITOR_HOME: this.home, REEL_EDITOR_NO_OPEN: '1', REEL_MCP_SESSION_NAME: 'Reel Editor web' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc = proc;
    createInterface({ input: proc.stdout }).on('line', (line) => {
      let msg: any;
      try { msg = JSON.parse(line); } catch { return; }
      const p = typeof msg.id === 'number' ? this.pending.get(msg.id) : undefined;
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message ?? 'engine error'));
      else p.resolve(msg.result);
    });
    proc.stderr.on('data', () => {});
    proc.on('exit', (code) => {
      for (const p of this.pending.values()) p.reject(new Error(`engine stopped (${code})`));
      this.pending.clear();
      this.proc = null;
      this.ready = null;
    });
    this.ready = this.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Reel Editor web', version: '0.1.0' } })
      .then(() => { this.notify('notifications/initialized'); });
    return this.ready;
  }

  private rpc(method: string, params: unknown): Promise<any> {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.proc!.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  private notify(method: string) {
    this.proc?.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n');
  }

  // Calls a tool by its MCP name. Returns { ok, data } where data is the tool's structured result, or its error text.
  async call(name: string, args: Record<string, unknown> = {}): Promise<{ ok: boolean; data: any }> {
    await this.start();
    const r = await this.rpc('tools/call', { name, arguments: args });
    const text = r?.content?.[0]?.text ?? '';
    if (r?.isError) return { ok: false, data: text };
    let data = r?.structuredContent;
    if (data === undefined) { try { data = JSON.parse(text); } catch { data = text; } }
    return { ok: true, data };
  }

  async tools(): Promise<any[]> {
    await this.start();
    return (await this.rpc('tools/list', {}))?.tools ?? [];
  }

  stop() { this.proc?.kill(); }
}
