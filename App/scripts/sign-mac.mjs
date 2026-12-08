// Signs the packaged Mac app with this Mac's Apple Development certificate (Sankalp, 8 Dec 2026), so macOS knows it is
// the same app after every rebuild and remembers what it was allowed: the Downloads folder, the microphone. An app with
// only an ad-hoc signature looks new to macOS each time it is built, so it asked for the Downloads folder again on every
// start. With no such certificate it falls back to ad-hoc, as before. No hardened runtime, so Electron needs no
// entitlements; signing for another Mac (Developer ID and notarising) is a later step in the PRD.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = path.join(root, 'release', 'mac-arm64', 'Reel Editor.app');
if (!existsSync(app)) { console.error(`sign-mac: no app at ${app}`); process.exit(1); }

const ids = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
const hash = ids.split('\n').map((l) => l.match(/^\s*\d+\)\s+([0-9A-F]{40})\s+"(Apple Development|Developer ID Application)[^"]*"/)).find(Boolean)?.[1];
const identity = process.env.REEL_SIGN_IDENTITY || hash || '-';
execFileSync('codesign', ['--force', '--deep', '--sign', identity, app], { stdio: 'inherit' });
console.log(`sign-mac: signed with ${identity === '-' ? 'an ad-hoc signature' : 'the Apple Development certificate'}`);
