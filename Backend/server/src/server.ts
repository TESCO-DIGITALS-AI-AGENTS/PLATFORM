import path from 'node:path';
import dotenv from 'dotenv';
import { ROOT, startAll, stopAll } from './agents';
import { platform } from './app';
// Read on its own and not into process.env, so that nothing here leaks into the agents.
const env = { ...(dotenv.config({ path: path.join(ROOT, '.env'), quiet: true, processEnv: {} }).parsed ?? {}), ...process.env }, port = Number(env.PLATFORM_PORT) || 4500;
const server = platform(port).listen(port, '127.0.0.1', () => { console.log(`TESCO DIGITALS AI AGENTS is running at http://localhost:${port}\nKeep this window open. Closing it stops the agents.`); void startAll(env.START_AGENTS !== 'false'); });
server.on('error', (e: NodeJS.ErrnoException) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. The platform may already be running at http://localhost:${port}.` : e); process.exit(1); });
const stop = () => { stopAll(); server.close(); setTimeout(() => process.exit(0), 300); };
process.on('SIGINT', stop); process.on('SIGTERM', stop); process.on('SIGHUP', stop); process.on('exit', stopAll);
