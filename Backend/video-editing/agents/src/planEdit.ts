import { type Asset, type Clip, type EditPlan, type PlanShot, STYLES } from '@ave/shared';

const key = (s: PlanShot) => `${s.assetId}/${s.start.toFixed(2)}/${s.end.toFixed(2)}`;

/**
 * What the user changed in a plan before approving it. The steps are prose and may still describe the plan as it was,
 * so the changes are passed on in words that outrank them.
 */
export function settlePlan(before: EditPlan, after: EditPlan, assets: Asset[] = []): EditPlan {
  const was = before.shots ?? [], now = after.shots ?? [], kept = new Set(now.map(key)), leftOut = was.filter((s) => !kept.has(key(s)));
  const name = (s: PlanShot) => `"${assets.find((a) => a.id === s.assetId)?.name ?? s.assetId}" ${s.start.toFixed(1)}-${s.end.toFixed(1)}s (${s.why})`;
  const order = now.map(key).join(), changes: string[] = [];
  if (leftOut.length) changes.push(`Leave out ${leftOut.map(name).join(' and ')}. ${leftOut.length === 1 ? 'It' : 'They'} must not appear anywhere. The video now has ${now.length} planned ${now.length === 1 ? 'shot' : 'shots'}.`);
  if (was.filter((s) => kept.has(key(s))).map(key).join() !== order) changes.push(`Use the shots in exactly the order listed: ${now.map((s, i) => `${i + 1}. ${name(s)}`).join(', ')}.`);
  if ((before.styleId ?? null) !== (after.styleId ?? null)) changes.push(after.styleId ? `Use the ${STYLES.find((s) => s.id === after.styleId)?.name ?? after.styleId} style.` : 'Do not apply a style preset.');
  if ((before.seconds ?? null) !== (after.seconds ?? null)) changes.push(after.seconds ? `The finished video must be ${after.seconds} seconds long.` : 'The length is free.');
  const hook = after.hooks?.[0]; if (hook && hook !== before.hooks?.[0]) changes.push(`Open with this line on screen: "${hook}".`);
  const agents = new Set(after.steps.map((s) => s.agent)), dropped = before.steps.filter((s) => s.agent !== 'analysis' && !agents.has(s.agent));
  if (dropped.length) changes.push(`The user removed this work, so do not do it: ${dropped.map((s) => s.task).join(' ')}`);
  // The table describes the plan as it was, so it no longer holds once shots, order or length changed.
  const table = leftOut.length || changes.length ? [] : before.table;
  return { ...after, direction: before.direction, story: before.story, hooks: after.hooks?.length ? after.hooks : before.hooks, scope: before.scope, table, leftOut, changes };
}

/** Clips that show footage the user took out of the plan. */
export function strayClips(clips: Clip[], plan: EditPlan): string[] {
  const shared = (c: Clip, s: PlanShot) => (c.assetId !== s.assetId ? 0 : c.kind === 'image' ? 1 : Math.max(0, Math.min(c.end, s.end) - Math.max(c.start, s.start)) / Math.max(0.01, c.end - c.start));
  const most = (c: Clip, l: PlanShot[] = []) => Math.max(0, ...l.map((s) => shared(c, s)));
  const stray = clips.filter((c) => c.kind !== 'card' && most(c, plan.leftOut) > 0.4 && most(c, plan.leftOut) > most(c, plan.shots)).map((c) => c.id);
  return stray.length < clips.length ? stray : [];
}
