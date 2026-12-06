// Builds the Swift engine reel-mcp in release mode (swift build -c release in MacApp) and copies it to
// build/engine/reel-mcp, from where electron-builder puts it in the app's Resources (extraResources in package.json).
// The Swift app in ~/Applications is not touched: this builds only, it never installs.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, chmodSync } from 'node:fs';
import path from 'node:path';

const mac = path.resolve('MacApp');
execFileSync('swift', ['build', '-c', 'release', '--product', 'reel-mcp'], { cwd: mac, stdio: 'inherit' });
const bin = execFileSync('swift', ['build', '-c', 'release', '--show-bin-path'], { cwd: mac }).toString().trim();
mkdirSync('build/engine', { recursive: true });
copyFileSync(path.join(bin, 'reel-mcp'), 'build/engine/reel-mcp');
chmodSync('build/engine/reel-mcp', 0o755);
console.log('engine: build/engine/reel-mcp');
