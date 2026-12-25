import type { NextFunction, Request, Response } from 'express';
import { config } from '../config';

/** Vercel gives up on a forwarded request that stays silent for two minutes, and writing with Claude can take longer.
 *  After 20 seconds this sends spaces, which JSON allows before the answer, and puts the real status in the body. */
export function patient(req: Request, res: Response, next: NextFunction) {
  if (!config.hosted || ['GET', 'HEAD', 'OPTIONS'].includes(req.method) || /^\/chats\/[^/]+\/messages$/.test(req.path)) return next();
  let beat: NodeJS.Timeout | undefined; const plain = res.json.bind(res);
  const first = setTimeout(() => {
    if (res.headersSent || res.destroyed) return; res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); res.locals.waiting = true; res.write(' ');
    beat = setInterval(() => res.write(' '), 15e3);
  }, config.patience);
  const stop = () => { clearTimeout(first); clearInterval(beat); }; res.on('close', stop);
  res.json = (body) => { stop(); if (!res.locals.waiting) return plain(body); res.end(JSON.stringify({ late: true, status: res.statusCode, body })); return res; };
  next();
}
