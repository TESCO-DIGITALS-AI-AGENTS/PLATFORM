import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describePlan, settlePlan, strayClips } from '@ave/agents';
import type { Clip, EditPlan } from '@ave/shared';

const step = (agent: 'scene' | 'audio', task: string) => ({ agent, task, status: 'pending' as const, ops: [] });
const shot = (assetId: string, start: number, end: number, why: string) => ({ assetId, start, end, why });
const before: EditPlan = { summary: 'Intro', styleId: 'cinematic', seconds: 17, shots: [shot('a', 0, 3, 'sheets'), shot('a', 9, 12, 'glowing rim'), shot('b', 0, 4, 'liquid')], steps: [step('scene', 'Use the three listed shots.'), step('audio', 'Add music.')] };
const clip = (id: string, assetId: string, start: number, end: number, kind = 'video') => ({ id, assetId, start, end, kind }) as Clip;

test('a plan approved as it was carries no changes', () => {
  const p = settlePlan(before, structuredClone(before)); assert.deepEqual([p.changes, p.leftOut], [[], []]);
});
test('changes to a plan outrank the wording of its steps', () => {
  const p = settlePlan(before, { ...before, seconds: 12, styleId: null, shots: [before.shots![2], before.shots![0]], steps: [before.steps[0]] }), text = describePlan(p);
  assert.equal(p.leftOut!.length, 1); assert.match(text, /changes win/); assert.match(text, /Leave out .*glowing rim/); assert.match(text, /exactly the order/); assert.match(text, /12 seconds/); assert.match(text, /Do not apply a style/); assert.match(text, /do not do it: Add music/);
});
test('footage taken out of the plan is found on the timeline, neighbours and cards are not', () => {
  const p = settlePlan(before, { ...before, shots: [before.shots![0], before.shots![2]] });
  assert.deepEqual(strayClips([clip('1', 'a', 0, 3), clip('2', 'a', 9.2, 11.5), clip('3', 'b', 0, 4), clip('4', 'x', 0, 3, 'card'), clip('5', 'a', 3, 9.2)], p), ['2']);
  assert.deepEqual(strayClips([clip('2', 'a', 9, 12)], p), []);
});
