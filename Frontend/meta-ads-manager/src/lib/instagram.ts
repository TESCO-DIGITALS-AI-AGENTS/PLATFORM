import { useApi } from './api';

export const KIND = { reel: 'Reel', caption: 'Caption', carousel: 'Carousel', story: 'Story', comment: 'Comment', reply: 'Reply', dm: 'DM' } as const;
export type Kind = keyof typeof KIND;
export type Status = 'idea' | 'draft' | 'ready' | 'approved' | 'posted';
export type Metrics = { views: number; reach: number | null; likes: number | null; comments: number | null; saves: number | null; shares: number | null; follows: number | null };
export type Item = { _id: string; kind: Kind; status: Status; text: string; topic?: string; hook?: string; type?: string; plannedFor?: string | null; time?: string; context?: string; url?: string; postedAt?: string; updatedAt: string; metrics?: Metrics; plan?: { hookId?: number | null; hook?: string; keyMessage?: string; cta?: string; why?: string; quote?: string } };
export type Voice = Record<'name' | 'handle' | 'does' | 'audience' | 'sells' | 'samples' | 'sound' | 'use' | 'avoid' | 'emoji' | 'positions' | 'offLimits' | 'proof' | 'keyword' | 'keywordSends' | 'link' | 'language' | 'pace', string>;
export type Skill = { key: string; name: string; summary: string };
export type Hook = { id: number; name: string; template: string; example: string; onScreen: string; bestFor: string; trap: string };
export type Connection = { appReady: boolean; redirectUri: string; connected: boolean; live: boolean; username: string | null; followers: number | null; posts: number | null; expiresAt: string | null; syncedAt: string | null; canReadResults: boolean };
export type Home = { voice: Voice; connection: Connection; counts: Partial<Record<Status, number>>; hooks: Hook[]; limits: Record<Kind, number>; skills: Skill[] };
export type Check = { name: string; status: 'pass' | 'warn' | 'fail'; note: string };
export type Rating = { score: number; verdict: 'Strong' | 'OK' | 'Weak'; checks: { name: string; score: number; note: string }[]; weakest: string; flags: string[] } | null;
export type Human = { score: number; verdict: 'Natural' | 'Check it' | 'Sounds like AI'; checks: { name: string; score: number; note: string }[] } | null;
export type Measured = { characters: number; limit: number; human: { score: number; verdict: string } | null; stock: string[]; avoided: string[]; blockers: string[]; checks: Check[] };
export type Review = { numbers: string[]; avoided: string[] } | null;
export const STATE: Record<Status, [string, 'plain' | 'good' | 'warn' | 'accent']> = { idea: ['Idea', 'plain'], draft: ['Draft', 'plain'], ready: ['Needs approval', 'warn'], approved: ['Approved', 'accent'], posted: ['Posted', 'good'] };
export const titleOf = (i: Item) => i.topic || i.hook || i.text.replace(/^SCRIPT\n/, '').split('\n').find((l) => l.trim())?.slice(0, 110) || 'Untitled';
/** What one skill hands to the next one. The names are those of the form fields. */
export type Handover = { idea?: string; about?: string; today?: string; source?: string; text?: string; from?: string; hookId?: string; hook?: string; itemId?: string; kind?: Kind };
/** Which skill writes a planned item, and how it gets the plan. */
export function writeWith(i: Item): [string, Handover] {
  const idea = [i.topic, i.plan?.keyMessage && `Key message: ${i.plan.keyMessage}`, i.plan?.hook && `Hook idea: ${i.plan.hook}`, i.plan?.cta && `Call to action: ${i.plan.cta}`, i.plan?.quote && `From my own words: ${i.plan.quote}`].filter(Boolean).join('\n');
  return i.kind === 'reel' ? ['reel', { idea, hookId: i.plan?.hookId ? String(i.plan.hookId) : undefined, itemId: i._id }] : i.kind === 'carousel' ? ['carousel', { idea, itemId: i._id }] : i.kind === 'story' ? ['story', { today: idea, itemId: i._id }] : ['caption', { about: idea, itemId: i._id }];
}
export const CREATES: Kind[] = ['reel', 'caption', 'carousel', 'story'];
export const NEEDED: (keyof Voice)[] = ['does', 'audience', 'samples', 'sound', 'avoid', 'proof'];
export const useHome = () => useApi<Home>('/instagram');
