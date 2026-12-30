import { LinkedInItem, log, type LinkedInItemDoc, type Uid } from '../db';
import { sha } from '../lib/crypto';
import { bad, HttpError, missing } from '../lib/http';
import { postToLinkedIn, readyToPost, Unsure } from './client';
import { blockers, type Kind } from './text';

const FIXED = ['publishing', 'unsure', 'published'], label = (i: LinkedInItemDoc) => `LinkedIn ${i.kind} "${(i.topic || i.text).replace(/\s+/g, ' ').slice(0, 60)}"`;
export async function itemOf(user: Uid, id: string) { const i = await LinkedInItem.findOne({ _id: id, user }); if (!i) throw missing('That LinkedIn item no longer exists.'); return i; }
/** A write that only succeeds while the item is still as it was read, so two open tabs cannot undo each other. */
async function move(i: LinkedInItemDoc, from: string[], set: object, unset: Record<string, 1> = {}) {
  const where: any = { _id: i._id, user: i.user, status: { $in: from }, text: i.text };
  const r = await LinkedInItem.findOneAndUpdate(where, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: 'after' });
  if (!r) throw new HttpError(409, 'This item changed in the meantime. Load the page again.'); return r;
}
const NO_APPROVAL = { approvedHash: 1, approvedAt: 1 } as const;
/** A changed text always goes back to draft and loses its approval. Moving it to another day keeps it. */
export function edit(i: LinkedInItemDoc, d: { text?: string; [k: string]: unknown }) {
  if (FIXED.includes(i.status)) throw bad('This is already on LinkedIn, or on its way, so its text is fixed here.');
  const { text, ...rest } = d;
  if (text === undefined || text === i.text) return move(i, [i.status], rest);
  return move(i, [i.status], { ...rest, text, status: text.trim() ? 'draft' : 'idea' }, { ...NO_APPROVAL, checks: 1, error: 1 });
}
/** What the Publishing Assistant made of a post. It only reaches the approval list when nothing is missing, and never keeps an old approval. */
export function saveChecked(i: LinkedInItemDoc, text: string, checks: object) {
  if (FIXED.includes(i.status)) throw bad('This is already on LinkedIn, or on its way.');
  return move(i, [i.status], { text, checks, status: blockers('post', text).length ? 'draft' : 'ready' }, { ...NO_APPROVAL, error: 1 });
}
export async function submitItem(i: LinkedInItemDoc) {
  const b = blockers(i.kind as Kind, i.text); if (b.length) throw bad(b.join(' ')); return move(i, ['idea', 'draft', 'ready'], { status: 'ready' }, { error: 1 });
}
/** Only ever called from a person's click. "seen" is the text that was on their screen. */
export async function approveItem(i: LinkedInItemDoc, seen: string) {
  if (i.status !== 'ready') throw bad('Send it for approval first.'); if (seen !== i.text) throw new HttpError(409, 'The text changed after you opened it. Read it again before you approve it.');
  const b = blockers(i.kind as Kind, i.text); if (b.length) throw bad(b.join(' '));
  const r = await move(i, ['ready'], { status: 'approved', approvedHash: sha(i.text), approvedAt: new Date() }); await log(i.user, 'user', 'linkedin', `Approved ${label(i)}`); return r;
}
export async function returnItem(i: LinkedInItemDoc) { const r = await move(i, ['ready', 'approved'], { status: 'draft' }, NO_APPROVAL); await log(i.user, 'user', 'linkedin', `Sent ${label(i)} back to draft`); return r; }
const mustBeApproved = (i: LinkedInItemDoc) => { if (i.status !== 'approved' || i.approvedHash !== sha(i.text)) throw bad('Approve this exact text first.'); };

/** The only place that posts to LinkedIn. No timer, worker or AI calls it. */
export async function publishItem(i: LinkedInItemDoc) {
  if (i.kind !== 'post') throw bad('Comments and replies are posted by you on LinkedIn. Copy the text and open the post there.');
  mustBeApproved(i); const c = await readyToPost(i.user), locked = await move(i, ['approved'], { status: 'publishing' }, { error: 1 });
  let out: { urn: string; url: string };
  try { out = await postToLinkedIn(c, locked.text); }
  catch (e) {
    const unsure = e instanceof Unsure || !(e instanceof HttpError), message = unsure ? 'LinkedIn did not confirm the post. Look at your LinkedIn profile, then say here whether it is there.' : (e as Error).message;
    if (!(e instanceof Unsure) && !(e instanceof HttpError)) console.error('[linkedin]', e);
    await LinkedInItem.updateOne({ _id: i._id, status: 'publishing' }, { status: unsure ? 'unsure' : 'approved', error: message });
    await log(i.user, 'user', 'linkedin', `${unsure ? 'Could not confirm' : 'LinkedIn did not take'} ${label(i)}`, { ok: false, detail: { reason: message } });
    throw unsure ? new HttpError(502, message, 'LINKEDIN_UNSURE') : e;
  }
  const r = await LinkedInItem.findOneAndUpdate({ _id: i._id }, { status: 'published', publishedAt: new Date(), via: 'api', ...out }, { returnDocument: 'after' });
  await log(i.user, 'user', 'linkedin', `Published ${label(i)}`); return r!;
}
/** For what the person posted by hand. */
export async function markPosted(i: LinkedInItemDoc, url?: string) {
  if (i.status !== 'unsure') mustBeApproved(i);
  const r = await move(i, ['approved', 'unsure'], { status: 'published', publishedAt: new Date(), via: 'manual', ...(url ? { url } : {}) }, { error: 1 }); await log(i.user, 'user', 'linkedin', `Marked ${label(i)} as posted`); return r;
}
export async function notPosted(i: LinkedInItemDoc) { return move(i, ['unsure'], { status: 'approved' }, { error: 1 }); }
export async function removeItem(i: LinkedInItemDoc) {
  if (i.status === 'publishing') throw bad('Wait until posting has finished.');
  await LinkedInItem.deleteOne({ _id: i._id, status: i.status }); await log(i.user, 'user', 'linkedin', `Deleted ${label(i)} from this app`);
}
/** A restart in the middle of posting leaves the answer unknown. */
export const recoverLinkedIn = () => LinkedInItem.updateMany({ status: 'publishing' }, { status: 'unsure', error: 'The app stopped while posting. Look at your LinkedIn profile, then say here whether it is there.' });
export const waitingLinkedIn = (user: Uid) => LinkedInItem.countDocuments({ user, status: 'ready' });
