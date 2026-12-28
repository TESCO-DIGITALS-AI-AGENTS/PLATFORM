import { aiConfigured, describePlan, runAgents, settlePlan } from '@ave/agents';
import { BRIEF_FIELDS, type ChatMessage, DIRECTIONS, type EditPlan, type Timeline, approvalOf, zTimeline } from '@ave/shared';
import { grabFrame, matchSound, trackObject } from '@ave/video-engine';
import { HttpError, missing } from '../http';
import { AssetModel, type AssetDoc, Chat, type ChatDoc, type Doc, Project, type ProjectDoc, Revision, type UserDoc, User } from '../models';
import { describeAsset, isLooking, originalPath, recordUsage, transcribeAsset } from './assets';
import { stayAwake } from './awake';
import { send } from './events';
import { prepare } from './prepared';
import { commit, contextFor, current, locked, ownProject } from './projects';
import { briefOf, guidesOf, learn, proxyPath, studyAsset, unstudied } from './references';
import { local } from './storage';

export const toChat = (c: Doc<ChatDoc>): ChatMessage => ({ id: String(c._id), role: c.role, text: c.text, plan: c.plan, request: c.state === 'choosing' || c.state === 'asking' ? c.request : undefined, questions: c.questions?.length ? c.questions : undefined, directions: c.directions?.length ? c.directions : undefined, draft: c.state === 'proposed' && c.draft ? zTimeline.parse((c as any).toObject().draft) : null, state: c.state, model: (c as any).get('model') as string, createdAt: c.createdAt.toISOString() });
const running = new Map<string, AbortController>();

interface Work { instruction: string; answer: Doc<ChatDoc>; base: Timeline; past: { role: 'user' | 'assistant'; text: string }[]; approved?: EditPlan; mustPlan?: boolean; /** Ask nothing first: it has been asked, or there is nobody to ask. */ noQuestions?: boolean; stop: AbortController }
/** Run the agents in the background and store what they propose. */
function start(user: Doc<UserDoc>, p: Doc<ProjectDoc>, w: Work) {
  const projectId = String(p._id), rest = stayAwake(), { answer, stop } = w, tell = () => send(user._id, { type: 'chat', projectId, message: toChat(answer) }); tell();
  void (async () => {
    try {
      const set = (await User.findById(user._id))?.settings, mode = approvalOf(set); let ctx = await contextFor(p), job = (await Project.findById(projectId)) ?? p, guides = await guidesOf(user._id);
      const refresh = async () => { job = (await Project.findById(projectId)) ?? job; guides = await guidesOf(user._id); ctx = await contextFor(p); }, small = async (id: string) => proxyPath((await AssetModel.findById(id))!);
      const file = async (id: string) => originalPath((await AssetModel.findById(id))!);
      const r = await runAgents({
        instruction: w.instruction, timeline: w.base, history: w.past, signal: stop.signal, approved: w.approved, mustPlan: w.mustPlan, askFirst: !w.noQuestions && set?.askFirst !== false, planFirst: mode !== 'never' || w.mustPlan, onPlan: (plan) => { answer.plan = plan; tell(); },
        host: {
          brand: ctx.brand, assets: () => ctx.assets,
          describe: async (id, signal) => { await describeAsset(id, signal); ctx = await contextFor(p); },
          transcribe: async (id, signal) => { await transcribeAsset(id, undefined, signal); ctx = await contextFor(p); },
          brief: () => briefOf(job), learn: async (facts) => { await learn(p._id, facts); await refresh(); }, guide: () => guides.find((g) => g.id === job.guideId) ?? null,
          unstudied: () => unstudied(ctx.assets, projectId), study: async (id, signal) => { await studyAsset(id, signal); await refresh(); },
          frame: async (id, at, box) => grabFrame(await small(id), at, { size: 1024, box, signal: stop.signal }), track: async (id, range, at, box, signal) => trackObject(await small(id), range, at, box, { signal }),
          matchSound: async (v, a, signal) => matchSound(await file(v), await file(a), local('tmp/sync'), signal),
        },
      });
      await recordUsage(user._id, r.usage);
      answer.text = r.reply; answer.plan = r.plan ?? undefined; answer.set('model', r.model); answer.draft = r.timeline; answer.request = w.instruction; answer.questions = r.questions; answer.directions = r.directions; answer.state = r.questions?.length ? 'asking' : r.directions?.length ? 'choosing' : r.planned ? 'planned' : r.timeline ? 'proposed' : 'answered';
      answer.markModified('plan'); await answer.save();
      if (r.timeline) for (const [k, copy] of Object.entries(await prepare(user._id, r.timeline, ctx.assets))) { const [assetId, key] = k.split('/'); send(user._id, { type: 'prepared', assetId, key, copy }); }
      tell();
      // An approved plan and small edits go straight onto the timeline; Undo takes them back.
      if (r.timeline && mode !== 'always') await decide(user._id, projectId, String(answer._id), true).catch((e) => console.error('[chat] apply', e.message));
    } catch (e) {
      const cancelled = (e as Error).name === 'CancelledError' || stop.signal.aborted, own = ['AIError', 'MediaError', 'OpError'].includes((e as Error).name);
      if (!cancelled) console.error('[chat]', (e as any).detail || e);
      answer.state = 'failed'; answer.text = cancelled ? 'Stopped. Nothing was changed.' : own ? (e as Error).message : 'Something went wrong while editing. Nothing was changed.'; answer.detail = (e as any).detail;
      if (answer.plan) { for (const s of answer.plan.steps) if (s.status === 'running') s.status = 'failed'; answer.markModified('plan'); }
      await answer.save().catch(() => {}); tell();
    } finally { rest(); running.delete(projectId); }
  })();
}
const claim = (projectId: string) => { if (running.has(projectId)) throw new HttpError(409, 'The assistant is still working on your last request.'); const stop = new AbortController(); running.set(projectId, stop); return stop; };
const conversation = async (projectId: string, before?: Date) => (await Chat.find({ projectId, ...(before ? { createdAt: { $lt: before } } : {}) }).sort({ createdAt: -1 }).limit(10)).reverse().filter((c) => c.text).map((c) => ({ role: c.role, text: c.state === 'discarded' ? `${c.text} (the user rejected this change)` : c.questions?.length ? `${c.text}\n${c.questions.map((q) => q.text).join('\n')}` : c.directions?.length ? `${c.text}\n${c.directions.map((d) => `${DIRECTIONS[d.kind]}: "${d.title}". ${d.idea}`).join('\n')}` : c.state === 'planned' && c.plan ? `I suggested this plan and the user has not approved it yet:\n${describePlan(c.plan)}` : c.text }));

const settle = async (user: Doc<UserDoc>, c: Doc<ChatDoc>) => { c.state = 'answered'; await c.save(); send(user._id, { type: 'chat', projectId: String(c.projectId), message: toChat(c) }); };
/** Go on with the first request, now that the user has answered questions or picked a direction. */
async function goOn(user: Doc<UserDoc>, projectId: string, messageId: string, state: 'asking' | 'choosing', use: (c: Doc<ChatDoc>, p: Doc<ProjectDoc>) => Promise<{ said: string; instruction: string; mustPlan?: boolean }>) {
  const p = await ownProject(user._id, projectId), stop = claim(projectId);
  try {
    const c = await Chat.findOne({ _id: messageId, projectId, state }); if (!c) throw missing(state === 'asking' ? 'Those questions' : 'Those directions'); if (!aiConfigured()) throw new HttpError(503, 'The AI assistant needs an Anthropic API key.');
    const { said, instruction, mustPlan } = await use(c, p), past = await conversation(projectId); await settle(user, c);
    const mine = await Chat.create({ projectId, role: 'user', text: said } as any), answer = await Chat.create({ projectId, role: 'assistant', text: '', state: 'working', base: p.head } as any);
    send(user._id, { type: 'chat', projectId, message: toChat(mine) }); start(user, p, { instruction, answer: answer as any, base: await current(p), past, stop, mustPlan, noQuestions: true }); return { ok: true };
  } catch (e) { running.delete(projectId); throw e; }
}
export const answerQuestions = (user: Doc<UserDoc>, projectId: string, messageId: string, answers: Record<string, string>) => goOn(user, projectId, messageId, 'asking', async (c, p) => {
  const given = c.questions!.map((q) => ({ q, a: (answers[q.id] ?? '').trim().slice(0, 1000) })); await learn(p._id, Object.fromEntries(given.map(({ q, a }) => [q.field, a || 'The editor decides'])));
  return { said: given.map(({ q, a }) => `${BRIEF_FIELDS[q.field].label}: ${a || 'you decide'}`).join('\n'), instruction: `${c.request}\n\nAnswers to your questions:\n${given.map(({ q, a }) => `- ${q.text} ${a || 'You decide.'}`).join('\n')}` };
});
export const chooseDirection = (user: Doc<UserDoc>, projectId: string, messageId: string, index: number, note: string) => goOn(user, projectId, messageId, 'choosing', async (c) => {
  const d = c.directions![index]; if (!d) throw missing('That direction');
  return { said: `Let's go with "${d.title}".${note ? ` ${note}` : ''}`, mustPlan: true, instruction: `${c.request}\n\nThe user chose this creative direction, so plan the whole edit in it:\n"${d.title}" (${DIRECTIONS[d.kind]}): ${d.idea}\nOpening: ${d.hook}\nLook: ${d.look}\nSound: ${d.sound}\nStyle: ${d.styleId}${d.seconds ? `\nLength: ${d.seconds} seconds` : ''}${note ? `\nThey added: ${note}` : ''}` };
});
export async function ask(user: Doc<UserDoc>, projectId: string, text: string) {
  const p = await ownProject(user._id, projectId), stop = claim(projectId);
  try {
    // A newer request replaces a proposal that was never applied, but builds on it.
    const open = await Chat.findOne({ projectId, state: 'proposed' }).sort({ createdAt: -1 });
    const base = open && open.base === p.head && open.draft ? zTimeline.parse(open.toObject().draft) : await current(p), past = await conversation(projectId);
    for (const c of await Chat.find({ projectId, state: { $in: ['proposed', 'planned'] } })) { c.state = 'discarded'; c.draft = null; await c.save(); send(user._id, { type: 'chat', projectId, message: toChat(c) }); }
    // Writing instead of using the buttons is an answer too, so nothing is asked twice.
    const waiting = await Chat.find({ projectId, state: { $in: ['asking', 'choosing'] } }); for (const c of waiting) await settle(user, c);
    const mine = await Chat.create({ projectId, role: 'user', text } as any), answer = await Chat.create({ projectId, role: 'assistant', text: '', state: 'working', base: p.head } as any);
    send(user._id, { type: 'chat', projectId, message: toChat(mine) }); start(user, p, { instruction: text, answer: answer as any, base, past, stop, noQuestions: waiting.some((c) => !!c.questions?.length) }); return { ok: true };
  } catch (e) { running.delete(projectId); throw e; }
}
/** Carry out a plan, with whatever the user changed in it, or drop it. */
export async function decidePlan(user: Doc<UserDoc>, projectId: string, messageId: string, approve: boolean, changed?: EditPlan) {
  const p = await ownProject(user._id, projectId), find = () => Chat.findOne({ _id: messageId, projectId, state: 'planned' });
  if (!approve) { const c = await find(); if (!c) throw missing('That plan'); c.state = 'discarded'; await c.save(); send(user._id, { type: 'chat', projectId, message: toChat(c) }); return { ok: true }; }
  const stop = claim(projectId);
  try {
    const c = await find(); if (!c?.plan) throw missing('That plan'); if (!aiConfigured()) throw new HttpError(503, 'The AI assistant needs an Anthropic API key.');
    const { assets } = await contextFor(p), own = new Set(assets.map((a) => a.id)), plan: EditPlan = changed ? settlePlan(c.plan, { ...changed, shots: changed.shots?.filter((s) => own.has(s.assetId) && s.end > s.start) }, assets) : c.plan;
    const past = await conversation(projectId, c.createdAt); c.state = 'working'; c.plan = plan; c.markModified('plan'); c.base = p.head; await c.save();
    start(user, p, { instruction: c.request ?? plan.summary, answer: c, base: await current(p), past, approved: plan, stop }); return { ok: true };
  } catch (e) { running.delete(projectId); throw e; }
}
/** Once all new footage in an untouched project has been watched, suggest how to edit it. */
export async function greet(a: Doc<AssetDoc>) {
  if (!a.projectId || !aiConfigured()) return; const projectId = String(a.projectId), files = await AssetModel.find({ projectId, role: 'footage', kind: { $ne: 'audio' } }).select('status described');
  if (files.some((f) => f.status === 'processing') || isLooking(files.map((f) => String(f._id)).filter((i) => i !== String(a._id))) || !files.some((f) => f.described)) return;
  const p = await Project.findById(projectId), user = await User.findById(a.userId); if (!p || !user || p.recipe || running.has(projectId)) return;
  if ((await Chat.exists({ projectId })) || (await Revision.exists({ projectId, source: { $ne: 'system' } }))) return;
  if (!(await Project.findOneAndUpdate({ _id: projectId, greeted: { $ne: true } }, { greeted: true }))) return;
  const stop = claim(projectId);
  try {
    const answer = await Chat.create({ projectId, role: 'assistant', text: '', state: 'working', base: p.head } as any);
    start(user, p, { instruction: 'I have just uploaded this footage and have not said what I want yet. Look at what is in it, choose the editing style and length that suit it best, and suggest a complete edit: the best shots in the best order, without unnecessary or repeated footage, with fitting transitions, music and colour. Start the summary by saying in a few words what the footage shows.', answer: answer as any, base: await current(p), past: [], mustPlan: true, noQuestions: true, stop });
  } catch (e) { running.delete(projectId); throw e; }
}
export function stopChat(projectId: string) { running.get(projectId)?.abort(); return { ok: true }; }
/** Apply or discard a proposed edit. */
export const decide = (userId: unknown, projectId: string, messageId: string, apply: boolean) => locked(projectId, async () => {
  const p = await ownProject(userId, projectId), c = await Chat.findOne({ _id: messageId, projectId, state: 'proposed' }); if (!c) throw missing('That proposal');
  let result = null;
  if (apply) {
    if (c.base !== p.head) throw new HttpError(409, 'The project has changed since this was proposed. Undo your later change, or ask again.');
    const asked = await Chat.findOne({ projectId, role: 'user', createdAt: { $lte: c.createdAt } }).sort({ createdAt: -1 });
    result = await commit(p, zTimeline.parse(c.toObject().draft), `AI: ${(c.request ?? asked?.text ?? 'suggested edit').split('\n')[0]}`, 'ai');
  }
  c.state = apply ? 'applied' : 'discarded'; c.draft = null; await c.save(); send(userId, { type: 'chat', projectId, message: toChat(c) }); return result ?? { ok: true };
});
export const recoverChats = () => Chat.updateMany({ state: 'working' }, { state: 'failed', text: 'The app was closed before this finished. Nothing was changed.' });
