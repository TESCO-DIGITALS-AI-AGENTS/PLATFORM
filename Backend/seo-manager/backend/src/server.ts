import mongoose from 'mongoose';
import { app } from './app';
import { config } from './config';
import { Audit } from './db';
import { startMonitor } from './services/monitor';
import { startWorkers } from './services/workers';

try { await mongoose.connect(config.mongo, { serverSelectionTimeoutMS: config.hosted ? 20_000 : 5000 }); }
catch (e) { console.error(`\nMongoDB could not be reached at ${config.mongo.replace(/\/\/.*@/, '//')}.\nStart the MongoDB service, or set MONGODB_URI in the .env file.\n${(e as Error).message}\n`); process.exit(1); }
await Audit.updateMany({ status: 'running' }, { status: 'failed', error: 'The agent was closed during this audit. Start it again.' });
const job = startWorkers(), monitor = startMonitor();
const server = app.listen(config.port, config.host, () => console.log(`SEO Manager Agent is running at ${config.publicUrl}`));
server.on('error', (e: NodeJS.ErrnoException) => { console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Close the other program or change PORT in the .env file.` : e); process.exit(1); });
const stop = async () => { job?.stop(); monitor?.stop(); server.close(); await mongoose.disconnect(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
process.on('unhandledRejection', (e) => console.error('[unhandled]', e));
