---
name: edit-styles
description: How different kinds of video are built and paced - cinematic, fashion, Instagram Reel, YouTube, brand and product adverts, corporate, logo reveal, event highlights, documentary, short and long form. Use when planning an edit or when a style word such as cinematic, premium or energetic has to become real cuts, colour and sound.
---

# Kinds of video

Start from these and adapt to the brief. `./ve styles` lists the built-in styles used with `suggest` and `apply_style`.

| Kind | Built-in style | Structure | Pace | Picture | Sound |
| --- | --- | --- | --- | --- | --- |
| Cinematic | cinematic | wide, medium, detail; let moments finish | 3 to 6 s | crossfade, dip to black, slow push in, bars (`set_finish` letterbox 0.11) | ambient music, sound that runs over the cut |
| Fashion promo | fashion_ad, streetwear | movement first, texture, full look, logo | 1 to 2 s, on the beat | speed ramps on turns, white dips, bold type | house or street, hits on ramps |
| Instagram Reel | reels | strongest picture in the first second, one idea, call to action | 1 to 2 s | punch in, whips, big captions | beat matched, works without sound too |
| YouTube | youtube | promise in 10 s, then parts, recap | 3 to 6 s, new framing every few sentences | clean colour, B-roll over jumps | voice clear, music 18 dB or more below |
| Brand advert | brand_intro | problem or desire, brand, proof, logo | 2 to 3 s | one look, light leaks used once | build up to the logo |
| Product advert | product | in use within 2 s, one benefit per shot, price or offer once, product and logo | about 2 s | close-ups between wide shots, callouts that follow the product | taps, whooshes, a hit on the reveal |
| Corporate | corporate | who, what, why, faces, logo | 3 to 4 s | cool and clean, name tags, wipes used rarely | calm, steady |
| Event highlights | event | three best moments, build up, peak, thank you | 1 to 3 s | flashes, ramps, crowd against detail | loudest musical part under the peak |
| Documentary | documentary | a question, tension, the answer late | 4 to 8 s | natural colour, slow moves, name tags | voice first, room sound, pauses left alone |
| Logo reveal | - | 1 s build up, one reveal, hold still 1.5 s or longer | - | motion-graphics skill | riser, hit or shimmer exactly on the reveal |

## Words into numbers

- **Fast**: 1 to 2 s, cut on the beat, something new every 2 s. **Calm**: 4 s and longer, two kinds of change at most.
- **Premium**: slow fades, thin elegant type, muted colour, no shake, no whips.
- **Dark**: brightness -0.1 to -0.2, contrast +0.15, saturation -0.15, one accent colour.
- **Smooth transitions**: match direction or shape between the two shots before adding any effect. Most cuts should stay plain cuts; one effect for every three to five cuts is plenty.

## Craft

- Cut on movement and into it. Change shot size or angle clearly from one shot to the next.
- Give the best shot the hook or the ending, not the middle.
- Grade last, one look for all. Correct single shots first when they differ.
- Text needs about 0.25 s per word plus half a second. Two fonts at most.
- Long form: edit in parts, check each with a preview, add captions at the end. Rendering time grows with length, so say how long it will take after the first preview.
- Never use every effect that exists. If removing something changes nothing, remove it.
