import { InstagramItem, log, type InstagramItemDoc, type Uid } from '../db';
import { sha } from '../lib/crypto';
import { bad, HttpError, missing } from '../lib/http';
import { blockers, type Kind } from './tools';

/** This app has no way to post to Instagram. "Posted" only records what the person did by hand. */
const label = (i: InstagramItemDoc) => `Instagram ${i.kind} "${(i.topic || i.text).replace(/\s+/g, ' ').slice(0, 60)}"`;
export async function itemOf(user: Uid, id: string) { const i = await InstagramItem.findOne({ _id: id, user }); if (!i) throw missing('That Instagram item no longer exists.'); return i; }
/** A write that only succeeds while the item is still as it was read, so two open tabs cannot undo each other. */
async function move(i: InstagramItemDoc, from: string[], set: object, unset: Record<string, 1> = {}) {
  const where: any = { _id: i._id, user: i.user, status: { $in: from }, text: i.text };
  const r = await InstagramItem.findOneAndUpdate(where, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: 'after' });
  if (!r) throw new HttpError(409, 'This item changed in the meantime. Load the page again.'); return r;
}
const NO_APPROVAL = { approvedHash: 1, approvedAt: 1 } as const;
/** A changed text always goes back to draft and loses its approval. Moving it to another day keeps it. */
export function edit(i: InstagramItemDoc, d: { text?: string; [k: string]: unknown }) {
  if (i.status === 'posted') throw bad('This is already posted, so its text is fixed here.');
  const { text, ...rest } = d; if (text === undefined || text === i.text) return move(i, [i.status], rest);
  return move(i, [i.status], { ...rest, text, status: text.trim() ? 'draft' : 'idea' }, NO_APPROVAL);
}
export async function submitItem(i: InstagramItemDoc) { const b = blockers(i.kind as Kind, i.text); if (b.length) throw bad(b.join(' ')); return move(i, ['idea', 'draft', 'ready'], { status: 'ready' }); }
/** Only ever called from a person's click. "seen" is the text that was on their screen. */
export async function approveItem(i: InstagramItemDoc, seen: string) {
  if (i.status !== 'ready') throw bad('Send it for approval first.'); if (seen !== i.text) throw new HttpError(409, 'The text changed after you opened it. Read it again before you approve it.');
  const b = blockers(i.kind as Kind, i.text); if (b.length) throw bad(b.join(' '));
  const r = await move(i, ['ready'], { status: 'approved', approvedHash: sha(i.text), approvedAt: new Date() }); await log(i.user, 'user', 'instagram', `Approved ${label(i)}`); return r;
}
export async function returnItem(i: InstagramItemDoc) { const r = await move(i, ['ready', 'approved'], { status: 'draft' }, NO_APPROVAL); await log(i.user, 'user', 'instagram', `Sent ${label(i)} back to draft`); return r; }
export async function markPosted(i: InstagramItemDoc, url?: string) {
  if (i.status !== 'approved' || i.approvedHash !== sha(i.text)) throw bad('Approve this exact text first.');
  const r = await move(i, ['approved'], { status: 'posted', postedAt: new Date(), ...(url ? { url } : {}) }); await log(i.user, 'user', 'instagram', `Marked ${label(i)} as posted`); return r;
}
export async function removeItem(i: InstagramItemDoc) { await InstagramItem.deleteOne({ _id: i._id }); await log(i.user, 'user', 'instagram', `Deleted ${label(i)} from this app`); }
export const waitingInstagram = (user: Uid) => InstagramItem.countDocuments({ user, status: 'ready' });
