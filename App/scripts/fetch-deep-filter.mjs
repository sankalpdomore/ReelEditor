// Fetches deep-filter, the DeepFilterNet 3 command line tool that reduce_echo runs, into build/engine/deep-filter, from
// where electron-builder puts it beside reel-mcp in the app's Resources (extraResources in package.json). It comes only from
// DeepFilterNet's official GitHub release. The release publishes no checksum, so the size is checked against the release
// and the SHA-256 is pinned here, taken from the first download of v0.5.6 on 7 Dec 2026. A file already in place that
// matches is kept.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync, renameSync } from 'node:fs';

const VERSION = '0.5.6';
const URL = `https://github.com/Rikorose/DeepFilterNet/releases/download/v${VERSION}/deep-filter-${VERSION}-aarch64-apple-darwin`;
const SIZE = 27877081;
const SHA256 = '4601e7f4e4c03e59a4c5b5000216ef3add3e808799cfccd95e14e83ea4611081';
const OUT = 'build/engine/deep-filter';

const ok = (b) => b.length === SIZE && createHash('sha256').update(b).digest('hex') === SHA256;

if (existsSync(OUT) && ok(readFileSync(OUT))) {
  console.log(`deep-filter: ${OUT} (v${VERSION}, checksum matches)`);
} else {
  const res = await fetch(URL, { redirect: 'follow' });
  if (!res.ok) throw new Error(`deep-filter download failed: ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!ok(bytes)) throw new Error('deep-filter download does not match the pinned size and SHA-256; not installed');
  mkdirSync('build/engine', { recursive: true });
  writeFileSync(`${OUT}.part`, bytes);
  chmodSync(`${OUT}.part`, 0o755);
  renameSync(`${OUT}.part`, OUT);
  console.log(`deep-filter: ${OUT} (v${VERSION}, downloaded, checksum matches)`);
}
