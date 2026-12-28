/** What words about style mean in numbers, so that "cinematic" is an edit and not just an adjective. */
export const TASTE: Record<string, string> = {
  'fast, energetic': 'shots of 1 to 2 s, a jump cut on every breath, punch in to 110 to 120% every 3 to 4 s, cuts on the beat, a whoosh or pop when text appears',
  cinematic: 'cuts every 3 to 6 s, ambient or orchestral music, warm highlights and cool shadows, slightly lower contrast, very little text, smooth fades or sound that runs over the cut',
  'clean, minimal': 'hard cuts only, one font, two colours at most, no emojis, music without lyrics, empty space around text',
  'premium, luxury': 'slow fades, soft music, a thin elegant font, muted colours, slow subtle zooms, no flashy transitions and no camera shake',
  viral: 'the hook in the first second, text on screen from 0:00, captions word by word, something changes every 3 to 5 s, an ending that loops into the start',
  educational: 'zoom to what is being shown, numbered steps, a 0.3 s pause after key points, a recap at the end',
  documentary: 'B-roll over the voice, name tags in the lower third, low room sound, music that builds slowly, a pause before the key line',
  'podcast clip': 'punch in when something is emphasised, large captions, a progress bar, pauses over 0.4 s cut, end on the strongest sentence',
  'warm, friendly': 'slightly warmer and more saturated, natural skin, soft contrast, bright, a rounded font',
  'dark, moody': 'lower exposure, deep blacks, desaturated except for one accent, slow music, few captions',
};
export const tasteText = Object.entries(TASTE).map(([k, v]) => `- ${k}: ${v}`).join('\n');
/** Kinds of video and what makes each of them work. */
export const KINDS = `- Product advert or showcase: show the product in use within 2 s, one benefit per shot, close-ups between wide shots, price or offer once, end on product and logo.
- Fashion and streetwear: movement and texture, speed ramps on turns and steps, cuts on the beat, bold type, very little explanation.
- Brand introduction and corporate: who, what, why in that order, steady pace, people's faces, restrained type, logo at the end.
- Logo reveal: build up 1 to 2 s, one clear reveal with a sound on it, hold the finished logo still for at least 1.5 s. Never stretch, recolour or crop the logo.
- Reel, Short, social advert: the strongest picture or claim first, readable without sound, one idea, call to action before people leave.
- Documentary and storytelling: a question at the start, rising tension, the answer late, quiet moments left alone.
- Talking head and podcast: cut pauses and hesitations, change the framing every few sentences, captions, cover jumps with B-roll.
- Before and after: the same framing for both, the reveal on a clear sound or beat, hold the result longer than the start.`;
