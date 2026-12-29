---
name: motion-graphics
description: Make titles, kinetic type, name tags, logo reveals, intros, outros, end screens and custom animated graphics with Remotion, on top of footage or as full-screen shots. Use for any logo animation, intro, outro, lower third, call-to-action screen or animated text beyond a simple title.
---

# Motion graphics

Simple titles belong in the edit: `add_text` (15 animations), `add_brand_card`, `add_effect`. Use `ve motion` for anything richer.

```
./ve motion                                   # animations and their settings
./ve motion "Name" logo-reveal --seconds 4 --props @logo.json --clip     # full-screen shot, then add_clip
./ve motion "Name" lower-third --start 6 --seconds 4 --props @tag.json   # on top of the footage
./ve motion "Name" --remove mot_abc123
```

`"logo": "asset:logo"` puts project media with the id `logo` into an animation. Animations are drawn again for each output size and shape, so they stay sharp in 4K and nothing is cropped. The checks still cannot judge a design: look at the pictures of every shape.

After adding a `--clip` to the edit, set its grade preset to `none`, so the logo keeps its colours.

- **Intro**: 2 to 4 s. On Reels put the hook first and the logo later.
- **Logo reveal**: the logo appears about a second in. Put `lib-shimmer` or `lib-impact` on that moment and let `lib-riser` end there. Never stretch, recolour or crop the logo.
- **Outro**: logo reveal or `end-screen` with one call to action, never two.

## A new animation

Write `projects/<name>/04 Project Files/motion/<id>.tsx`, or `motion/<id>.tsx` in this folder when it is useful in general. Read `motion/lower-third.tsx` first; it is short.

- Default export, a React component. It gets your props plus `width, height, fps, frames, clear`. `clear` means transparent, so draw no background then.
- `import { useMotion, family, out, inOut, back, type Base } from '@kit'`. `go(from, to, a, b)` moves a value between two times in seconds. `u` is a hundredth of the shorter side; size everything with it so that every shape works.
- Animate only from the time. No CSS animations, no `Math.random()`, no timers: frames are drawn out of order.
- Start the file with a `/** ... */` comment that says what it is and lists its props.
- Have things come in at different times, ease out on the way in, and leave at least 1 s of stillness to read.
- Then look: preview the project and open the pictures.

Remotion is free for individuals and companies of up to three people. Larger companies need a licence: https://www.remotion.dev/license
