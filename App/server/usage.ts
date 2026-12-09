// Usage for the chat's Usage card, as Canvas Studio reads it (DesignApp/MacApp/server/agent.ts planUsage and
// usageShare.ts; Sankalp, 9 Dec 2026: "see how we read local claude files and show the accounts in the designapp ...
// it should be the same here").
//
// The plan's limits: Claude Code is started in the account's own config folder and asked for its usage over the
// control channel (get_usage, as Claude Code's /usage asks), then stopped. No message goes to the model, so a reading
// costs no tokens. Each account's reading is kept for a minute.
//
// The Reel Editor's share: before and after every chat turn the account's 5 hour percentage is read; the rise is that
// turn's share, kept per chat tab for the current 5 hour window. Anything else running on the same account during a
// turn counts in its rise too. Only percentages, times and token counts are kept, in usage-share.json in the app's
// folder; never a token, key or credential, and nothing of Claude Code's own files is copied.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type express from 'express';

export type PlanWindow = { used: number; resetsAt: string | null };
export type PlanUsage = { ok: boolean; plan?: string | null; fiveHour?: PlanWindow | null; weekly?: PlanWindow | null; error?: string; checkedAt: number };
type Turn = { tab: string; rise: number; tokens: number; t: number };
type Shares = Record<string, { window: string | null; turns: Turn[] }>;

// the same window has resets_at a few milliseconds apart from one reading to the next: compared to the minute
const windowKey = (iso: string | null | undefined) => (iso ? new Date(Math.round(new Date(iso).getTime() / 60000) * 60000).toISOString() : null);

export function usageRoutes(app: express.Express, opts: { env: (account: string | null) => NodeJS.ProcessEnv; bin: () => string | null; dir: string }) {
  const cache = new Map<string, PlanUsage>();
  const inflight = new Map<string, Promise<PlanUsage>>();

  /** The account's plan limits, a reading up to maxAge ms old reused. */
  function read(account: string, maxAge = 60_000): Promise<PlanUsage> {
    const hit = cache.get(account);
    if (hit && Date.now() - hit.checkedAt < maxAge) return Promise.resolve(hit);
    const running = inflight.get(account);
    if (running) return running;
    const job = new Promise<PlanUsage>((resolve) => {
      const bin = opts.bin();
      if (!bin) { resolve({ ok: false, error: 'Claude Code is not installed on this Mac', checkedAt: Date.now() }); return; }
      const proc = spawn(bin, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--tools', '', '--setting-sources', '',
        '--strict-mcp-config', '--no-session-persistence'], { cwd: os.homedir(), env: opts.env(account), stdio: ['pipe', 'pipe', 'pipe'] });
      let buf = '', done = false;
      const finish = (u: PlanUsage) => { if (done) return; done = true; clearTimeout(timer); try { proc.kill(); } catch { /* gone */ } resolve(u); };
      const timer = setTimeout(() => finish({ ok: false, error: 'Timed out reading usage', checkedAt: Date.now() }), 20_000);
      proc.on('error', (e) => finish({ ok: false, error: `Could not start Claude Code: ${e.message}`, checkedAt: Date.now() }));
      proc.on('close', () => finish({ ok: false, error: 'Claude Code ended before it answered', checkedAt: Date.now() }));
      proc.stderr.on('data', () => { /* not shown: it is never needed here */ });
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', (d: string) => {
        buf += d;
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
          let m: any;
          try { m = JSON.parse(line); } catch { continue; }
          if (m.type !== 'control_response' || m.response?.request_id !== 'usage') continue;
          if (m.response.subtype !== 'success') { finish({ ok: false, error: String(m.response.error ?? 'Usage unavailable'), checkedAt: Date.now() }); return; }
          const u = m.response.response ?? {};
          const win = (w: any): PlanWindow | null => (w && w.utilization != null ? { used: Number(w.utilization_precise ?? w.utilization), resetsAt: w.resets_at ?? null } : null);
          finish(u.rate_limits_available
            ? { ok: true, plan: u.subscription_type ?? null, fiveHour: win(u.rate_limits?.five_hour), weekly: win(u.rate_limits?.seven_day), checkedAt: Date.now() }
            : { ok: false, plan: u.subscription_type ?? null, error: 'Plan limits are not available for this sign-in', checkedAt: Date.now() });
        }
      });
      proc.stdin.write(JSON.stringify({ type: 'control_request', request_id: 'usage', request: { subtype: 'get_usage', skip_behaviors: true } }) + '\n');
    }).then((u) => { cache.set(account, u); inflight.delete(account); return u; });
    inflight.set(account, job);
    return job;
  }

  const file = path.join(opts.dir, 'usage-share.json');
  let shares: Shares = {};
  try { shares = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  const save = () => { try { fs.mkdirSync(opts.dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(shares)); } catch { /* not kept */ } };

  /** A chat turn starts on an account: the 5 hour percentage is read now, and again when the function returned is
   *  called at its end with the turn's tokens. */
  function begin(tab: string, account: string | null): (tokens: number) => void {
    const key = account ?? 'default';
    const before = read(key, 0);
    let called = false;
    return (tokens) => {
      if (called) return;
      called = true;
      void (async () => {
        const [b, a] = [await before, await read(key, 0)];
        const win = windowKey(a.fiveHour?.resetsAt);
        let rise = 0;
        if (a.ok && a.fiveHour && b.ok && b.fiveHour) rise = windowKey(b.fiveHour.resetsAt) === win ? Math.max(0, a.fiveHour.used - b.fiveHour.used) : a.fiveHour.used;
        const s = shares[key] && shares[key].window === win ? shares[key] : { window: win, turns: [] };
        s.turns.push({ tab, rise, tokens: Math.max(0, Math.round(tokens) || 0), t: Date.now() });
        s.turns = s.turns.slice(-500);
        shares[key] = s;
        save();
      })();
    };
  }

  // GET /api/usage?account=<id>&tab=<chat tab>&fresh=1: the account's limits and the Reel Editor's share of its window
  app.get('/api/usage', async (req, res) => {
    const account = /^(default|claude-[\w-]+)$/.test(String(req.query.account ?? '')) ? String(req.query.account) : 'default';
    const tab = String(req.query.tab ?? '');
    const u = await read(account, req.query.fresh ? 0 : 60_000);
    const s = shares[account];
    const inWindow = s && u.fiveHour && s.window === windowKey(u.fiveHour.resetsAt) ? s.turns : [];
    const mine = inWindow.filter((t) => t.tab === tab);
    const sum = (l: Turn[], k: 'rise' | 'tokens') => l.reduce((n, t) => n + t[k], 0);
    const total = u.fiveHour?.used ?? 0;
    res.json({ ...u, app: { chatUsed: Math.min(total, sum(mine, 'rise')), appUsed: Math.min(total, sum(inWindow, 'rise')), chatTokens: sum(mine, 'tokens'), requests: inWindow.length } });
  });

  return { begin, read };
}
