import nodemailer from 'nodemailer';
import { config } from '../config';
import { HttpError } from '../lib/http';

export const mailReady = () => Boolean(config.mail.host && config.mail.from);
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Plain text on purpose: alerts quote titles from other websites. */
export async function sendMail(to: string, subject: string, text: string) {
  if (!mailReady()) throw new HttpError(503, 'No email account is set up on the server yet.', 'MAIL_NOT_READY');
  const { host, port, user, pass, from } = config.mail, t = nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: !config.testing && port !== 465, ...(user ? { auth: { user, pass } } : {}), connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 });
  try { await t.sendMail({ from, to, subject: flat(subject).slice(0, 180), text }); }
  catch (e) {
    const c = (e as any).code; console.error('[mail]', c, (e as Error).message);
    throw new HttpError(502, c === 'EAUTH' ? 'The email account refused the sign-in. Check SMTP_USER and SMTP_PASS.' : ['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'EDNS', 'ECONNREFUSED'].includes(c) ? 'The email server could not be reached. Check SMTP_HOST and SMTP_PORT. Free services on Render cannot send over ports 465 and 587.' : 'The email server did not accept the message.', 'MAIL_FAILED');
  } finally { t.close(); }
}
