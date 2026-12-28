import { z } from 'zod';

/** What a professional editor needs to know before starting. The first five decide everything else. */
export const BRIEF_FIELDS = {
  goal: { label: 'Goal', hint: 'What should people feel or do after watching?', key: true },
  platform: { label: 'Platform', hint: 'Instagram, YouTube, Facebook, an advert, a website', key: true },
  format: { label: 'Shape', hint: '9:16, 16:9, 1:1 or 4:5', key: true },
  length: { label: 'Length', hint: 'For example 30 seconds', key: true },
  audience: { label: 'Audience', hint: 'Who is watching, and what do they already know?', key: true },
  story: { label: 'Story', hint: 'Opening hook, main part, call to action', key: false },
  pacing: { label: 'Pace', hint: 'Shot length in seconds, fast or calm', key: false },
  captions: { label: 'Captions and text', hint: 'Language, style, words per line, where on screen', key: false },
  audio: { label: 'Music and sound', hint: 'Mood, voice, sound effects, pauses', key: false },
  look: { label: 'Look', hint: 'Colours, zooms, transitions to use or avoid', key: false },
  brand: { label: 'Brand rules', hint: 'Colours, fonts, logo position, words never to use, disclaimers', key: false },
  keep: { label: 'Must keep', hint: 'Moments or lines that have to stay', key: false },
  cut: { label: 'Must leave out', hint: 'Anything that may not appear', key: false },
  deliver: { label: 'Finished files', hint: 'Quality, versions, tools you use afterwards', key: false },
} as const;
export type BriefField = keyof typeof BRIEF_FIELDS;
export const BRIEF_KEYS = Object.keys(BRIEF_FIELDS) as [BriefField, ...BriefField[]];
export const zBrief = z.object(Object.fromEntries(BRIEF_KEYS.map((k) => [k, z.string().max(1000).default('')])) as { [K in BriefField]: z.ZodDefault<z.ZodString> });
export type Brief = z.infer<typeof zBrief>;
export const emptyBrief = (): Brief => zBrief.parse({});
export const describeBrief = (b: Brief) => BRIEF_KEYS.map((k) => `- ${BRIEF_FIELDS[k].label}: ${b[k] || (BRIEF_FIELDS[k].key ? 'NOT KNOWN' : 'not given')}`).join('\n');

/** Asked before a bigger edit when something important is missing. */
export const zQuestion = z.object({ id: z.string(), field: z.enum(BRIEF_KEYS), text: z.string(), options: z.array(z.string()).max(4) });
export type Question = z.infer<typeof zQuestion>;

/** One of three ways to make the video. */
export const DIRECTIONS = { safe: 'Safe and professional', bold: 'Bold and creative', experimental: 'Experimental and cinematic' } as const;
export interface Direction { kind: keyof typeof DIRECTIONS; title: string; idea: string; hook: string; look: string; sound: string; styleId: string; seconds: number | null }

/** What was measured in a reference video. */
export interface ReferenceStudy {
  seconds: number; width: number; height: number; fps: number;
  shots: { start: number; end: number; /** How this shot begins. */ into: 'start' | 'cut' | 'dissolve' | 'fade' | 'fast'; /** Zoom per second: 0.05 is 5% closer each second. */ zoom: number; panX: number; panY: number; shake: number }[];
  shotLength: { average: number; shortest: number; longest: number; opening: number };
  colour: { brightness: number; contrast: number; saturation: number; warmth: number; shadows: string; highlights: string };
  music: { bpm: number; /** Share of cuts that land on a beat, and what chance alone would give. */ onBeat: number; chance: number } | null;
  /** Share of cuts with a sudden sound on them. */
  soundOnCuts: number; speech: number; loudness: number | null;
}
/** The style of a reference as rules that can be used again. */
export const zStyleGuide = z.object({
  id: z.string(), name: z.string().max(80), sourceName: z.string().max(200).default(''), points: z.array(z.string().max(300)).max(15),
  styleId: z.string().nullable().default(null), shotLength: z.number().nullable().default(null), createdAt: z.string(),
});
export type StyleGuide = z.infer<typeof zStyleGuide>;
export const describeGuide = (g: StyleGuide) => `Style guide "${g.name}"${g.sourceName ? `, taken from the reference video "${g.sourceName}"` : ''}:\n${g.points.map((p, i) => `${i + 1}. ${p}`).join('\n')}`;
