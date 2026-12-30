/** Checks and clean-up that need no AI, so they give the same answer every time. */
export const LIMITS = { post: 3000, comment: 1250, reply: 1250, headline: 220, about: 2600 } as const;
export type Kind = 'post' | 'comment' | 'reply';

const AI_PHRASES = ['delve', 'game-changer', 'game changer', "in today's fast-paced", "in today's digital", 'ever-evolving', 'ever-changing landscape', 'unlock the power', 'unlock your potential', 'unleash', 'harness the power', 'supercharge', 'revolutionize', 'revolutionise', 'cutting-edge', 'seamless', 'seamlessly', 'tapestry', 'a testament to', 'let that sink in', 'in conclusion', 'moreover', 'furthermore', "it's important to note", 'it is important to note', 'at the end of the day', "here's the thing", "let's dive in", 'dive deep', 'deep dive', 'navigate the complexities', 'elevate your', 'take it to the next level', 'paradigm shift', 'synergy', 'holistic approach', 'robust solution', 'not just a'];
const plain = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'");
const words = (s: string) => plain(s).match(/[\p{L}\p{M}\p{N}'-]+/gu) ?? [];
const SMALL = new Set('a an the and or but of to in on for with is are was were be it its this that i you we they he she my your our as at by from not do so if have has'.split(' '));

/** Phrases of three words or more that come back. Phrases made of small words only are normal language. */
export function repeated(text: string) {
  const w = words(text), seen = new Map<string, number>();
  for (let i = 0; i + 3 <= w.length; i++) { const g = w.slice(i, i + 3); if (g.filter((x) => !SMALL.has(x)).length >= 2) { const k = g.join(' '); seen.set(k, (seen.get(k) ?? 0) + 1); } }
  return [...seen].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([phrase, times]) => ({ phrase, times }));
}
const syllables = (w: string) => Math.max(1, (w.replace(/e$/, '').match(/[aeiouy]+/g) ?? []).length);
export function measure(text: string) {
  const w = words(text), sentences = text.split(/[.!?।]+(?=\s|$)|\n+/).filter((s) => /[\p{L}\p{N}]/u.test(s)), low = plain(text), letters = text.match(/\p{L}/gu) ?? [];
  const english = letters.length > 0 && letters.filter((c) => /[a-z]/i.test(c)).length / letters.length > 0.9, perSentence = sentences.length ? w.length / sentences.length : 0;
  return {
    characters: text.length, words: w.length, sentenceLength: Math.round(perSentence * 10) / 10,
    // Flesch reading ease is defined for English only.
    readingEase: english && w.length >= 20 ? Math.max(0, Math.min(100, Math.round(206.835 - 1.015 * perSentence - 84.6 * (w.reduce((n, x) => n + syllables(x), 0) / w.length)))) : null,
    longestParagraph: Math.max(0, ...text.split(/\n\s*\n/).map((p) => words(p).length)), emDashes: (text.match(/—/g) ?? []).length,
    hashtags: (text.match(/(?<![\p{L}\p{N}&])#[\p{L}\p{M}\p{N}_]+/gu) ?? []).length, aiPhrases: AI_PHRASES.filter((p) => new RegExp(`(?<![a-z])${p.replace(/[-']/g, '\\$&')}(?![a-z])`).test(low)), repeated: repeated(text),
  };
}
export type Measures = ReturnType<typeof measure>;

export const noDashes = (s: string) => s.replace(/(\d)\s*—\s*(\d)/g, '$1-$2').replace(/^[ \t]*—[ \t]*/gm, '- ').replace(/[ \t]*—[ \t]*$/gm, '').replace(/([,.;:!?])\s*—\s*/g, '$1 ').replace(/[ \t]*—[ \t]*/g, ', ');
/** LinkedIn shows Markdown signs as they are, so they are taken out. Words are never changed. */
export const format = (s: string) => s.replace(/\r\n?/g, '\n').replace(/^#{1,6}[ \t]+/gm, '').replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/^[ \t]*\*[ \t]+/gm, '• ').replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1: $2').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

const EMPTY_PRAISE = /\b(great|nice|awesome|amazing|excellent|fantastic|wonderful|brilliant|good|superb|lovely|insightful|inspiring|valuable|helpful|useful|interesting|love|loved|well said|well done|well put|so true|very true|totally|absolutely|completely|agree|agreed|spot on|thanks|thank you|congrats|congratulations|keep it up|keep going|sharing|share|shared|post|read|insights?|points?|content|work|job|information|thoughts?|perspective|article|this|for|the|a|an|your|you|such|very|really|so|it|and|with|i|100|couldn't|more|is|what|much|on|of)\b/g;
/** "Great post!" and its relatives: nothing is left once the praise is taken away. */
export function generic(s: string) { const rest = words(plain(s).replace(EMPTY_PRAISE, ' ')); return rest.length < (/^[\x00-\x7f\u2000-\u2bff\u{1f000}-\u{1faff}\ufe0f]*$/u.test(s) ? 5 : 3); }

/** What has to be put right before this can be approved. */
export function blockers(kind: Kind, text: string) {
  const out: string[] = [], n = text.length, hole = /\[[^\]\n]{2,80}\]/.exec(text)?.[0];
  if (!text.trim()) out.push('There is no text yet.');
  if (n > LIMITS[kind]) out.push(`It has ${n} characters. LinkedIn allows ${LIMITS[kind]}.`);
  if (hole) out.push(`Fill in ${hole} with your own facts, or remove the square brackets.`);
  if (kind === 'comment' && text.trim() && generic(text)) out.push('This comment says nothing specific about the post. Add a point, an example or a question.');
  return out;
}
/** LinkedIn's post format gives these signs a meaning. Without a backslash LinkedIn cuts the post off or refuses it. Real hashtags stay as they are. */
export const escape = (s: string) => s.replace(/(?<![\p{L}\p{N}])#(?=[\p{L}\p{N}])|[\\|{}@[\]()<>#*_~]/gu, (c, at: number) => (c === '#' && /[\p{L}\p{N}]/u.test(s[at + 1] ?? '') && !/[\p{L}\p{N}]/u.test(s[at - 1] ?? '') ? '#' : `\\${c}`));
