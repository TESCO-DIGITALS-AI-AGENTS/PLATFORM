import { useCallback, useEffect } from 'react';
import { useApi } from './api';

export type Kind = 'post' | 'comment' | 'reply';
export type Status = 'idea' | 'draft' | 'ready' | 'approved' | 'publishing' | 'unsure' | 'published';
export type Metrics = { impressions: number; reactions: number; comments: number; reposts: number };
export type Item = {
  _id: string; kind: Kind; status: Status; text: string; topic?: string; type?: string; plannedFor?: string | null; time?: string; context?: string; error?: string; url?: string; via?: string; publishedAt?: string; updatedAt: string; metrics?: Metrics;
  plan?: { format?: string; hook?: string; keyMessage?: string; cta?: string; why?: string }; checks?: { confirm: string[]; warnings: string[]; firstComment: string | null; visual: string | null };
};
export type Skill = { key: string; name: string; summary: string; template: string; original: string; own: boolean };
export type Profile = Record<'name' | 'background' | 'company' | 'industry' | 'audience' | 'expertise' | 'style' | 'sample' | 'objective' | 'language', string>;
export type Home = {
  profile: Profile; connection: { appReady: boolean; redirectUri: string; connected: boolean; live: boolean; name: string | null; expiresAt: string | null; canPost: boolean };
  counts: Partial<Record<Status, number>>; hooks: { id: string; name: string; use: string; pattern: string }[]; week: { day: string; type: string; goal: string }[]; objectives: string[]; limits: Record<Kind | 'headline' | 'about', number>; skills: Skill[];
};
export type Measures = { characters: number; words: number; sentenceLength: number; readingEase: number | null; longestParagraph: number; emDashes: number; hashtags: number; aiPhrases: string[]; repeated: { phrase: string; times: number }[] };
export const STATE: Record<Status, [string, 'plain' | 'good' | 'warn' | 'bad' | 'accent']> = { idea: ['Idea', 'plain'], draft: ['Draft', 'plain'], ready: ['Needs approval', 'warn'], approved: ['Approved', 'accent'], publishing: ['Posting', 'accent'], unsure: ['Check on LinkedIn', 'bad'], published: ['Published', 'good'] };
export const KIND: Record<Kind, string> = { post: 'Post', comment: 'Comment', reply: 'Reply' };
export const titleOf = (i: Item) => i.topic || i.text.split('\n').find((l) => l.trim())?.slice(0, 110) || 'Untitled';
/** What one skill hands to the next one. */
export type Handover = { text?: string; idea?: string; contentType?: string; itemId?: string };
export const NEEDED: (keyof Profile)[] = ['name', 'company', 'industry', 'audience', 'expertise', 'style', 'objective'];
export function useHome() { return useApi<Home>('/linkedin'); }
/** Local calendar dates. toISOString would move them to the day before in India. */
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const shift = (s: string, n: number) => { const [y, m, d] = s.split('-').map(Number); return iso(new Date(y, m - 1, d + n)); };
export const monday = (d = new Date()) => shift(iso(d), -((d.getDay() + 6) % 7));
/** Runs again when the person comes back from the LinkedIn tab. */
export function useReturn(f: () => void) { const g = useCallback(f, [f]); useEffect(() => { const h = () => { if (!document.hidden) g(); }; document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); }, [g]); }
