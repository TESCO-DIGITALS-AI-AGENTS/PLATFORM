import net from 'node:net';
import tls from 'node:tls';
import { publicUrl } from './crawler';

export type Certificate = { validFrom: string; validTo: string; issuer: string; error: string | null };
/** Reads the certificate a site shows, also when it is expired. Nothing is sent over this connection. Null when the site has no HTTPS or does not answer. */
export async function certificate(raw: string): Promise<Certificate | null> {
  const u = await publicUrl(raw); if (u.protocol !== 'https:') return null; const host = u.hostname.replace(/^\[|\]$/g, '');
  // Servers sometimes drop a connection, so one refusal is not taken as an answer.
  for (let i = 0; i < 3; i++) { const c = await ask(host, Number(u.port) || 443); if (c) return c; } return null;
}
const ask = (host: string, port: number) =>
  new Promise<Certificate | null>((done) => {
    const s = tls.connect({ host, port, servername: net.isIP(host) ? undefined : host, rejectUnauthorized: false }), end = (c: Certificate | null) => { s.destroy(); done(c); };
    s.setTimeout(10_000, () => end(null)); s.on('error', () => end(null));
    s.on('secureConnect', () => { const c = s.getPeerCertificate(); if (!c?.valid_to) return end(null); end({ validFrom: new Date(c.valid_from).toISOString(), validTo: new Date(c.valid_to).toISOString(), issuer: String(c.issuer?.O ?? c.issuer?.CN ?? ''), error: s.authorized ? null : String((s.authorizationError as any)?.code ?? s.authorizationError ?? 'unknown') }); });
  });
