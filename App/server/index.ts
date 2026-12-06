// The browser copy's server, on 127.0.0.1:4600 (Canvas Studio keeps 4545, 4560 and 4570), run by npm run dev:web
// beside Vite on 5180. What it serves is in server.ts, which the Electron app starts too, on a port of its own.
// Beside the real list it shows the test reels, marked Test: Dummy project, kept in the repo in App/dev with its small
// media in App/dev/media, and any other reel in the test folder; the Electron app shows only the real list.
import path from 'node:path';
import { startServer, TEST_HOME } from './server';

const srv = await startServer({ port: Number(process.env.REEL_WEB_PORT ?? 4600), testHome: TEST_HOME, devDir: path.join(import.meta.dirname, '../dev') });
const stop = () => { srv.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
