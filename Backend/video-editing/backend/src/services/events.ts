import type { Server } from 'node:http';
import type { ServerEvent } from '@ave/shared';
import { WebSocket, WebSocketServer } from 'ws';
import crypto from 'node:crypto';
import { config } from '../config';
import { COOKIE, userFor } from '../http';
import { User } from '../models';

const sockets = new Map<string, Set<WebSocket>>();
export function send(userId: unknown, e: ServerEvent) { const text = JSON.stringify(e); for (const s of sockets.get(String(userId)) ?? []) if (s.readyState === WebSocket.OPEN) s.send(text); }

const tickets = new Map<string, { user: string; until: number }>();
/** Vercel does not pass live connections on, so the page opens this one straight to Render. The sign-in cookie does not go there; a ticket that works once, for 30 seconds, does. */
export function ticketFor(userId: unknown) { for (const [k, t] of tickets) if (t.until < Date.now()) tickets.delete(k); const k = crypto.randomBytes(32).toString('base64url'); tickets.set(k, { user: String(userId), until: Date.now() + 30_000 }); return k; }
async function byTicket(url: string) { const k = new URL(url, 'http://x').searchParams.get('ticket'); if (!k) return null; const t = tickets.get(k); tickets.delete(k); return t && t.until > Date.now() ? User.findById(t.user) : null; }

/** Live progress. Uses the same sign-in cookie as the API and refuses other websites. */
export function attachSockets(server: Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  server.on('upgrade', async (req, socket, head) => {
    try {
      if (!req.url?.startsWith('/ws')) return socket.destroy();
      const origin = req.headers.origin; if (origin && origin !== config.site && new URL(origin).host !== req.headers.host) return socket.destroy();
      const token = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.cookie ?? '')?.[1]; const user = (await userFor(token)) ?? (await byTicket(req.url));
      if (!user) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return socket.destroy(); }
      wss.handleUpgrade(req, socket, head, (ws) => {
        const key = String(user._id), set = sockets.get(key) ?? new Set(); set.add(ws); sockets.set(key, set);
        const beat = setInterval(() => ws.ping(), 30_000);
        ws.on('close', () => { clearInterval(beat); set.delete(ws); if (!set.size) sockets.delete(key); }); ws.on('error', () => ws.close());
      });
    } catch { socket.destroy(); }
  });
}
