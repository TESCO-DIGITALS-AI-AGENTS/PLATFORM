/** Checks that need no AI, so they give the same answer every time. Ported from the MIT-licensed instagram-agent-skill, see data/LICENSE.txt. */
import { format, generic, noDashes } from '../linkedin/text';
import hookData from './data/hooks.json';
import rubricData from './data/rubric.json';
import slop from './data/slop.json';

export const KINDS = ['reel', 'caption', 'carousel', 'story', 'comment', 'reply', 'dm'] as const;
export type Kind = (typeof KINDS)[number];
/** Caption and hashtag limits are Instagram's. The DM limit is what users report. Scripts and slides have none, so theirs only guard the database. */
export const LIMITS: Record<Kind, number> = { reel: 10000, caption: 2200, carousel: 10000, story: 10000, comment: 2200, reply: 2200, dm: 1000 };
export const HASHTAGS = 5, BIO = 150, NAME = 30, VISIBLE = 125;
export const HOOKS = hookData.hooks.map(({ id, name, template, example, on_screen, best_for, trap }) => ({ id, name, template, example, onScreen: on_screen, bestFor: best_for, trap }));
export const HOOK_IDS = HOOKS.map((h) => h.id);
export const hookName = (id: number) => HOOKS.find((h) => h.id === id)?.name ?? 'Own hook';
export const RUBRIC = rubricData.items;

const clamp = (n: number) => Math.max(0, Math.min(100, n)), mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length, round = (n: number, d = 0) => Math.round(n * 10 ** d) / 10 ** d;
const straight = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
/** "$18,000" is one word when it is spoken. The rupee sign and Indian languages are added to the original. */
export const words = (s: string) => straight(s).replace(/(?<=\d),(?=\d)/g, '').match(/[\p{L}\p{M}\p{N}$₹%'-]*[\p{L}\p{N}][\p{L}\p{M}\p{N}$₹%'-]*/gu) ?? [];
/** The word lists are English, so a score for another script would mean nothing. */
export const english = (s: string) => { const l = s.match(/\p{L}/gu) ?? []; return l.length > 0 && l.filter((c) => /[a-z]/i.test(c)).length / l.length > 0.9; };
export const median = (l: number[]) => { if (!l.length) return 0; const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** The person's own facts that are still missing. */
export const holes = (s: string) => [...new Set(s.match(/\{\{[^{}\n]{1,80}\}\}/g) ?? [])];

// ---- Hook score
const NUMBER = /(?:[$₹]|\brs\.?)\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?/gi, PROPER = /(?<!^)\b[A-Z][a-z]{2,}\b/g;
const set = (s: string) => new Set(s.split(' '));
const SPOKEN = set('zero two three four five six seven eight nine ten eleven twelve fifteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion lakh lakhs crore crores dozen half twice triple dollars dollar rupees rupee bucks grand percent cents millionaire billionaire revenue profit salary rent');
const STAKES = set("stop never wrong mistake mistakes lost lose losing cost costs broke broken failed failure fail nobody no not don't dont doesn't didn't can't won't quit quitting fired deleted delete killed kills kill replaced replaces cut beat free paid charged hired saved first banned illegal worst hate hated wasted waste scam lie lied lying truth secret hidden stole stolen before until instead but except unless problem risk danger warning regret wish should shouldn't still already only without versus vs actually");
const WEAK = ['i wanted', 'i want', 'one of', 'have you', 'did you', 'do you', 'are you', 'in this', 'in today', 'the thing', 'a lot', 'there is', 'there are', 'this is', 'it is', 'as a', 'when it', "if you've", 'you know', 'so', 'ok', 'okay', 'hey', 'hi', 'hello', 'guys', 'yo', 'alright', 'welcome', 'today', 'basically', 'honestly', 'look', 'listen', 'um', 'just', 'let', 'lets', "let's"];
const COMMANDS = set("stop steal copy delete try watch read save use build make write send take start quit never always don't dont do put run check");
const BREAKERS: [RegExp, string][] = [
  [/^\s*(?:stop scrolling|don'?t scroll)/i, 'It opens with "stop scrolling". Say the claim itself.'], [/\b(?:in (?:this|today'?s) (?:video|reel)|i'?m going to show you|i'?ll show you how)\b/i, 'It announces the video. Start with the payoff.'],
  [/^\s*(?:hey|hi|hello|what'?s up|welcome)\b/i, 'It opens with a greeting.'], [/(?:^|\s)#[\p{L}\p{N}_]+/u, 'It has a hashtag. Those belong at the end of the caption.'], [/\p{Extended_Pictographic}/u, 'It has an emoji. Keep the hook to words.'],
];
export type HookScore = { score: number; verdict: 'Strong' | 'OK' | 'Weak'; checks: { name: string; score: number; note: string }[]; weakest: string; flags: string[] };
/** Finds weak hooks well. It cannot tell which of two good hooks will travel. Null for text that is not English. */
export function scoreHook(raw: string): HookScore | null {
  const text = straight(raw).trim(), w = words(text), low = w.map((x) => x.toLowerCase().replace(/^'+|'+$/g, '')), n = w.length; if (!n || !english(text)) return null;
  const nums = text.match(NUMBER) ?? [], names = [...new Set(text.match(PROPER) ?? [])], spoken = low.filter((x) => SPOKEN.has(x)), hits = nums.length + names.length + spoken.length;
  const stakes = [...new Set(low.filter((x) => STAKES.has(x)))]; if (/[$₹]\s?\d/.test(text)) stakes.push('a price');
  const weak = WEAK.find((x) => (x.includes(' ') ? low.slice(0, 2).join(' ') === x : low[0] === x)), at = low.findIndex((x, i) => STAKES.has(x) || SPOKEN.has(x) || /^[$₹]?\d/.test(w[i]) || (i > 0 && /^[A-Z][a-z]{2,}/.test(w[i])));
  const checks = [
    { name: 'Length', score: clamp((n >= 5 && n <= 12 ? 100 : n < 5 ? 100 - (5 - n) * 20 : Math.max(0, 100 - (n - 12) * 11)) - (text.length > 60 ? 12 : 0)), note: `${n} words, about ${(n / 2.75).toFixed(1)} seconds. Aim for 5 to 12 words.` },
    { name: 'Concrete detail', score: hits ? clamp(45 + hits * 30) : 15, note: hits ? `Found: ${[...nums.slice(0, 2), ...names.slice(0, 2), ...spoken.slice(0, 2)].map((x) => x.trim()).join(', ')}` : 'No number, price or name.' },
    { name: 'Stakes', score: [20, 70][stakes.length] ?? 100, note: stakes.length ? `Found: ${stakes.slice(0, 4).join(', ')}` : 'Nothing to lose or gain in this line.' },
    { name: 'Point comes early', score: clamp((at < 0 ? 30 : at <= 3 ? 100 : at <= 6 ? 70 : 40) - (weak ? 30 : 0)), note: `${at < 0 ? 'No strong word in the line' : `The strong word is number ${at + 1}`}${weak ? `, and it opens with "${weak}"` : ''}.` },
    { name: 'Speaks to someone', score: /\b(?:you|your|you're|youre|yourself)\b/i.test(text) ? 100 : COMMANDS.has(low[0]) ? 90 : /\b(?:i|my|me|we|our)\b/i.test(text) ? 70 : 35, note: 'Best when it talks to one viewer.' },
  ];
  const flags = BREAKERS.filter(([r]) => r.test(text)).map(([, m]) => m), all = checks.map((c) => c.score), min = Math.min(...all), score = clamp(mean(all) * 0.6 + min * 0.4 - flags.length * 15);
  return { score: Math.round(score), verdict: score >= 70 && min >= 55 && !flags.length ? 'Strong' : score >= 50 ? 'OK' : 'Weak', checks, weakest: checks.find((c) => c.score === min)!.name, flags };
}
const MATCH = hookData.classify_order.map((id) => ({ id, re: new RegExp(hookData.hooks.find((h) => h.id === id)!.match, 'i') }));
/** Which of the 26 formulas a hook found in the wild uses. */
export const classify = (hook: string) => MATCH.find((m) => m.re.test(straight(hook)))?.id ?? null;

// ---- Beat sheet
const HOOK_WINDOW = 3, MAX_BEAT = 4, SMALL = set('the a an and or but if of to in on for with that this it is are was were be been you your i my me we our they them he she so just not no do did does have has had will can at as by from out up off one all');
const concrete = (s: string) => new RegExp(NUMBER.source, 'i').test(s) || new RegExp(PROPER.source).test(s);
export function beatSheet(lines: string[], target: number, wpm = 165) {
  let clock = 0; const rows = lines.filter((l) => l.trim()).map((text) => { const seconds = words(text).length / (wpm / 60), start = clock; clock += seconds; return { text, start: round(start, 1), seconds: round(seconds, 1) }; }), must: string[] = [], tips: string[] = [];
  if (!rows.length) return { rows, total: 0, must, tips };
  if (rows[0].seconds > HOOK_WINDOW) must.push(`The hook takes ${rows[0].seconds} seconds. Keep it under ${HOOK_WINDOW}, which is about ${Math.floor(HOOK_WINDOW * (wpm / 60))} words.`);
  const long = rows.flatMap((r, i) => (i && r.seconds > MAX_BEAT ? [i + 1] : [])); if (long.length) must.push(`Line ${long.join(', ')} runs past ${MAX_BEAT} seconds. Split it, or change the picture halfway.`);
  if (clock > target * 1.15) must.push(`It is ${Math.round(clock - target)} seconds over the ${target} second target.`); else if (clock < target * 0.6) tips.push(`It is much shorter than ${target} seconds. Short is often fine.`);
  if (english(lines.join(' '))) {
    for (let i = 0; i + 3 <= rows.length; i++) if (rows.slice(i, i + 3).every((r) => !concrete(r.text))) { tips.push(`Lines ${i + 1} to ${i + 3} have no number, name or price.`); break; }
    const key = (s: string) => words(s).map((x) => x.toLowerCase()).filter((x) => !SMALL.has(x)), last = new Set(key(rows.at(-1)!.text)); if (!key(rows[0].text).some((x) => last.has(x))) tips.push('The last line shares no word with the hook. Repeating one makes a second watch feel natural.');
  }
  return { rows, total: round(clock, 1), must, tips };
}

// ---- Caption check
const ASKS: [RegExp, string][] = [[/\b[Cc]omment (?:the word )?["']?[A-Z0-9]{2,}\b/, 'comment a keyword'], [/\b(?:dm|message) (?:me|us)\b/i, 'send a DM'], [/\bsave (?:this|it)\b/i, 'save'], [/\bshare (?:this|it)\b/i, 'share'], [/\bfollow (?:me|us|for)\b/i, 'follow'], [/\blink in (?:my |our |the )?bio\b/i, 'link in bio'], [/\b(?:swipe|tap) (?:through|left|right|for|to)\b/i, 'swipe or tap'], [/\btell (?:me|us)\b|\bwhat would you\b|\bwhich one\b/i, 'answer a question']];
const EMPTY_TAGS = set('#viral #fyp #explore #explorepage #foryou #foryoupage #trending #instagood #love #follow #like4like #reels #reelsinstagram #viralreels #instadaily');
export const hashtags = (s: string) => [...s.matchAll(/(?<![\p{L}\p{N}&/])#[\p{L}\p{M}\p{N}_]+/gu)].map((m) => m[0]);
export type Check = { name: string; status: 'pass' | 'warn' | 'fail'; note: string };
export function checkCaption(raw: string, keywords: string[] = []) {
  const text = raw.trim(), chars = text.length, first = text.split('\n')[0].trim(), tags = hashtags(text), seen = text.slice(0, VISIBLE), asks = ASKS.filter(([r]) => r.test(text)).map(([, n]) => n), generics = tags.filter((t) => EMPTY_TAGS.has(t.toLowerCase())), links = text.match(/https?:\/\/\S+|\bwww\.\S+/gi) ?? [], emoji = (text.match(/\p{Extended_Pictographic}/gu) ?? []).length, checks: Check[] = [];
  const add = (name: string, status: Check['status'], note: string) => checks.push({ name, status, note });
  add('Length', chars > LIMITS.caption ? 'fail' : 'pass', `${chars} of ${LIMITS.caption} characters`);
  if (/^[#@]/.test(first)) add('First line', 'fail', 'It opens with a hashtag or a mention.'); else if (first.length > VISIBLE) add('First line', 'warn', `It is cut off after about ${VISIBLE} characters.`); else add('First line', 'pass', 'It fits before "more".');
  if (tags.length > HASHTAGS) add('Hashtags', 'fail', `${tags.length} hashtags. Instagram allows ${HASHTAGS}.`); else if (generics.length) add('Hashtags', 'warn', `${generics.join(', ')} says nothing about the topic.`); else add('Hashtags', 'pass', tags.length ? tags.join(' ') : 'None, which is fine.');
  if (links.length) add('Links', 'warn', 'Links in captions cannot be tapped. Use the bio or a DM.');
  if (english(text)) add('Call to action', asks.length === 1 ? 'pass' : 'warn', asks.length === 1 ? `One: ${asks[0]}.` : asks.length ? `${asks.length} different ones: ${asks.join(', ')}. Keep one.` : 'None found.');
  if ((emoji * 100) / Math.max(chars, 1) > 4) add('Emoji', 'warn', 'So many that they read as decoration.');
  const missing = keywords.filter((k) => !text.toLowerCase().includes(k.toLowerCase())); if (keywords.length) add('Search words', missing.length ? 'warn' : 'pass', missing.length ? `Missing: ${missing.join(', ')}` : 'All are in the text.');
  return { checks, visible: seen, cut: chars > VISIBLE };
}

// ---- Humanizer
/** The joiners are part of family emoji and of Indian and Arabic spelling, so there they have to stay. */
const JOINERS = /(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\p{Script=Devanagari}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Bengali}\p{Script=Gujarati}\p{Script=Gurmukhi}\p{Script=Oriya}\p{Script=Sinhala}\p{Script=Arabic}])[\u200C\u200D]/gu;
const INVISIBLE = /(?![\u200C\u200D])\p{Cf}/gu, SPACES = /[\u00A0\u202F\u2000-\u200A]/g;
/** Signs that no phone keyboard types. Words are never changed here. */
export const clean = (s: string) => noDashes(format(straight(s.replace(JOINERS, '').replace(INVISIBLE, '').replace(SPACES, ' ')))).replace(/(\d)\s*–\s*(\d)/g, '$1-$2').replace(/\s+–\s+/g, ', ').replace(/–/g, '-').replace(/…/g, '...');
const STOCK = [...slop.phrases, ...slop.words].map((e) => ({ find: e.find, re: new RegExp(`(?<![\\p{L}\\p{N}])${e.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}])`, 'giu') }));
/** Python patterns: the flags stand in front, and \U0001F680 is one sign. */
const SHAPES = slop.structures.map((x) => { const flags = /^\(\?([a-z]+)\)/.exec(x.regex), body = x.regex.replace(/^\(\?[a-z]+\)/, '').replace(/\\U([0-9A-Fa-f]{8})/g, (_, h) => `\\u{${h.replace(/^0+/, '')}}`); return { name: x.name, fix: x.id === 'hashtag-wall' ? `Use at most ${HASHTAGS} specific hashtags.` : x.fix, re: new RegExp(body, `gm${flags?.[1].includes('i') ? 'i' : ''}${/\\u\{/.test(body) ? 'u' : ''}`) }; });
export const stock = (s: string) => STOCK.filter((e) => new RegExp(e.re.source, 'iu').test(straight(s))).map((e) => e.find);
export const shapes = (s: string) => SHAPES.filter((x) => new RegExp(x.re.source, x.re.flags.replace('g', '')).test(straight(s))).map(({ name, fix }) => ({ name, fix }));
const scale = (v: number, human: number, machine: number) => clamp(((v - machine) / (human - machine)) * 100);
export type HumanScore = { score: number; verdict: 'Natural' | 'Check it' | 'Sounds like AI'; checks: { name: string; score: number; note: string }[]; weakest: string; stock: string[]; shapes: { name: string; fix: string }[] };
/** Five signals that AI detectors also look at. It is no detector itself and cannot promise their answer. Null for text that is not English. */
/** The part of a draft that people hear or read as sentences. A plan of slides or frames has none to score. */
export const prose = (kind: Kind, text: string) => (kind === 'reel' ? text.replace(/^SCRIPT\n/, '').split(/\n\s*ON SCREEN\n/)[0] : ['carousel', 'story'].includes(kind) ? '' : text);
export function humanScore(raw: string): HumanScore | null {
  const text = straight(raw), w = text.match(/[A-Za-z']+/g) ?? []; if (w.length < 25 || !english(text)) return null;
  const per = 100 / w.length, lens = (text.match(/[^.!?\n]+[.!?]*/g) ?? []).map((x) => x.trim().split(/\s+/).length).filter((n) => n > 2), avg = lens.length ? mean(lens) : 0, cv = lens.length >= 4 ? Math.sqrt(mean(lens.map((n) => (n - avg) ** 2))) / avg : null;
  const facts = (text.match(/\b\d[\d,.]*%?/g) ?? []).length + new Set(text.match(/(?<![.!?]\s)(?<!^)\b[A-Z][a-z]{2,}\b/gm) ?? []).size, found = STOCK.flatMap((e) => { const n = (text.match(e.re) ?? []).length; return n ? [{ find: e.find, n }] : []; }), hits = found.reduce((n, x) => n + x.n, 0);
  const odd = (raw.match(INVISIBLE) ?? []).length * 4 + (raw.match(/—/g) ?? []).length * 2 + (raw.match(/[‘’“”…]/g) ?? []).length + (raw.match(SPACES) ?? []).length, tells = shapes(text), short = (text.match(/\b\w+'(?:s|t|re|ve|ll|d|m)\b/gi) ?? []).length * per, person = (text.match(/\b(?:i|me|my|mine|we|us|our|you|your)\b/gi) ?? []).length * per;
  const checks = [
    { name: 'Sentence rhythm', score: cv === null ? 50 : scale(cv, 0.7, 0.22), note: cv === null ? 'Too few sentences to judge.' : cv >= 0.5 ? 'Short and long sentences are mixed.' : 'The sentences are all about the same length.' },
    { name: 'Concrete detail', score: scale(facts * per, 6, 0.5), note: `${facts} numbers or names.` }, { name: 'Stock phrases', score: scale(hits * per, 0, 4), note: hits ? found.slice(0, 5).map((x) => x.find).join(', ') : 'None found.' },
    { name: 'Typed signs', score: scale((odd * 1000) / Math.max(raw.length, 1), 0, 12), note: odd ? 'It has long dashes, curly quotes or invisible signs.' : 'Nothing a phone would not type.' },
    { name: 'Personal voice', score: clamp(scale(short, 3, 0) * 0.35 + scale(person, 8, 1) * 0.35 + clamp(100 - tells.length * 22) * 0.3), note: tells.length ? tells.map((x) => x.name).slice(0, 3).join('; ') : 'Based on contractions and words such as I, we and you.' },
  ].map((c) => ({ ...c, score: Math.round(c.score) }));
  const all = checks.map((c) => c.score), min = Math.min(...all), score = mean(all) * 0.6 + min * 0.4;
  return { score: Math.round(score), verdict: score >= 70 && min >= 55 ? 'Natural' : score >= 50 ? 'Check it' : 'Sounds like AI', checks, weakest: checks.find((c) => c.score === min)!.name, stock: found.map((x) => x.find), shapes: tells };
}

// ---- What has to be put right before a text can be approved
export function blockers(kind: Kind, text: string) {
  const out: string[] = [], n = text.length, open = holes(text), tags = hashtags(text).length;
  if (!text.trim()) return ['There is no text yet.'];
  if (n > LIMITS[kind]) out.push(`It has ${n} characters. The limit is ${LIMITS[kind]}.`);
  if (open.length) out.push(`Fill in ${open.join(', ')} with your own facts.`);
  if (kind === 'caption' && tags > HASHTAGS) out.push(`It has ${tags} hashtags. Instagram allows ${HASHTAGS}.`);
  if (kind === 'comment' && generic(text)) out.push('This comment would fit under any post. Add a point, an example or a question.');
  return out;
}

// ---- Numbers the person pasted
const COLUMNS: Record<string, string[]> = { title: ['title', 'post', 'hook', 'caption', 'name', 'first line'], account: ['account', 'handle', 'creator', 'username'], format: ['format', 'type'], date: ['date', 'posted', 'published'], followers: ['followers'], median: ['median', 'usual views', 'typical views'], views: ['views', 'plays'], reach: ['reach', 'accounts reached'], likes: ['likes'], comments: ['comments'], saves: ['saves', 'saved'], shares: ['shares', 'sends'], follows: ['follows', 'new followers'] };
const NUMERIC = new Set(['followers', 'median', 'views', 'reach', 'likes', 'comments', 'saves', 'shares', 'follows']);
/** Reads 12,300 and 12.3K, 1.2M, 3 lakh. Null when it is no number. */
export function count(s: string) { const m = /^([\d,]*\.?\d+)\s*(k|m|b|l|lakh|cr|crore)?$/i.exec(s.trim()); if (!m) return null; return Math.round(parseFloat(m[1].replace(/,/g, '')) * ({ k: 1e3, m: 1e6, b: 1e9, l: 1e5, lakh: 1e5, cr: 1e7, crore: 1e7 }[(m[2] ?? '').toLowerCase()] ?? 1)); }
function cells(line: string, sep: string) { if (sep !== ',') return line.split(sep).map((x) => x.trim().replace(/^"(.*)"$/, '$1')); const out: string[] = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; } else if (c === ',' && !q) { out.push(cur.trim()); cur = ''; } else cur += c; } return [...out, cur.trim()]; }
export type Row = { [k: string]: string | number | null | undefined };
/** A table copied from a sheet. The first line names the columns. Lines that cannot be read are reported, never guessed. */
export function readTable(raw: string, needed: string[]) {
  const lines = raw.split(/\r?\n/).filter((l) => l.trim()), sep = lines[0]?.includes('\t') ? '\t' : lines[0]?.includes('|') ? '|' : ',', trim = (l: string) => (sep === '|' ? l.trim().replace(/^\||\|$/g, '') : l);
  const cols = lines.length ? cells(trim(lines[0]), sep).map((h) => Object.keys(COLUMNS).find((k) => COLUMNS[k].includes(h.toLowerCase())) ?? null) : [], missing = needed.filter((k) => !cols.includes(k)); if (missing.length) return { rows: [] as Row[], skipped: [] as string[], missing };
  const rows: Row[] = [], skipped: string[] = [];
  for (const l of lines.slice(1)) { if (sep === '|' && /^[\s|:-]+$/.test(l)) continue; const c = cells(trim(l), sep), r: Row = {}; cols.forEach((k, i) => { if (k) r[k] = NUMERIC.has(k) ? count(c[i] ?? '') : c[i] ?? ''; }); if (c.length > cols.length || needed.some((k) => r[k] === null || r[k] === '' || r[k] === undefined)) skipped.push(l.slice(0, 120)); else rows.push(r); }
  return { rows, skipped, missing };
}
/** Views against the account's own normal views, because a big account's quiet day still looks big. */
export function rankReels(rows: Row[]) {
  const reels = rows.map((r) => { const hook = String(r.title), base = Number(r.median) || null, id = classify(hook); return { account: String(r.account ?? ''), hook, views: Number(r.views), median: base, followers: Number(r.followers) || null, times: base ? round(Number(r.views) / base, 1) : null, formulaId: id, formula: id ? hookName(id) : null, hookScore: scoreHook(hook)?.score ?? null, words: words(hook).length }; }).sort((a, b) => (b.times ?? -1) - (a.times ?? -1) || b.views - a.views);
  const known = reels.filter((r) => r.times !== null), third = Math.max(1, Math.floor(known.length / 3)), top = known.slice(0, third), low = known.length > third ? known.slice(-third) : [], tally = new Map<string, number>(); for (const r of top) if (r.formula) tally.set(r.formula, (tally.get(r.formula) ?? 0) + 1);
  return { reels, accounts: new Set(reels.map((r) => r.account.toLowerCase()).filter(Boolean)).size, topFormulas: [...tally].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })), topWords: top.length ? median(top.map((r) => r.words)) : null, lowWords: low.length ? median(low.map((r) => r.words)) : null, enough: known.length >= 30 && new Set(known.map((r) => r.account.toLowerCase())).size >= 5 };
}
export type PostNumbers = { title: string; format: string; date: string | null; views: number; reach: number | null; likes: number | null; comments: number | null; saves: number | null; shares: number | null; follows: number | null };
const per = (a: number | null, b: number | null) => (a !== null && b ? round((a / b) * 100, 2) : null);
export function rankPosts(posts: PostNumbers[]) {
  const mid = median(posts.map((p) => p.views)), rows = posts.map((p) => { const id = classify(p.title); return { ...p, times: mid ? round(p.views / mid, 1) : null, sendsPerReach: per(p.shares, p.reach), savesPerReach: per(p.saves, p.reach), followsPerReach: per(p.follows, p.reach), formula: id ? hookName(id) : null }; }).sort((a, b) => b.views - a.views);
  const group = (key: 'format' | 'formula') => [...new Set(rows.map((r) => r[key]).filter((x): x is string => Boolean(x)))].map((name) => { const l = rows.filter((r) => r[key] === name); return { name, posts: l.length, medianViews: median(l.map((r) => r.views)) }; }).sort((a, b) => b.medianViews - a.medianViews);
  return { medianViews: mid, posts: rows, byFormat: group('format'), byFormula: group('formula'), enough: rows.length >= 20 };
}
