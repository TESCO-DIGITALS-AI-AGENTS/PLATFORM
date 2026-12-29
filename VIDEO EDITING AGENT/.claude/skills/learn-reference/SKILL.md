---
name: learn-reference
description: Study a reference or inspiration video - pacing, transitions, camera movement, colour, effects, title animation, sound - and save its editing style as a reusable skill. Use when someone supplies a reference video, says "edit it like this", or wants to keep an editing preference for later.
---

# Learn from a reference video

1. `./ve add "Name" ref.mp4 --reference`, then `./ve study "Name" <id>`. This measures shot length, how shots change, zoom and pan speed, shake, colour, beat and sound on cuts.
2. Open all the pictures it lists: every shot, the first three seconds, and the frames around each change. Use `./ve look "Name" <id> --at 1.0,1.1,1.2,1.3` for the way a title comes in or an effect works.
3. If there is speech, transcribe it to understand the structure, not to reuse the words.
4. Write 8 to 15 rules with numbers. Cover the opening, shot length and rhythm, transitions, camera movement, colour, titles and captions (place, size, weight, how they appear), effects, music and sound, structure, ending. Leave out what you could not see or measure; do not guess.
5. Save it:

```json
{
  "name": "Night runway",
  "when": "Use for fast fashion films with dark footage and hard flashes.",
  "points": ["Open on a detail for 0.8 s, then the widest shot.", "Shots of 0.9 to 1.4 s; every fourth holds for 3 s.", "Hard cuts on every second beat, a flash into each new look."],
  "styleId": "fashion_ad",
  "shotLength": 1.2,
  "steps": [{"op": "set_grade", "input": {"clips": "all", "preset": "neon_night", "intensity": 0.5}}]
}
```

`./ve save-style @style.json --source "ref.mp4"` writes `.claude/skills/style-night-runway/SKILL.md`. Use `--replace` to improve it after feedback.

6. Edit the client's footage with those rules, preview, and compare its pictures with the reference side by side. Name what differs and why, for example because the footage has no camera movement.

Take the method, never the material: no footage, music, logo, name, slogan, face or distinctive artwork from the reference. If the client wants a copy of someone else's branding, explain and offer the style instead.

General preferences the client states ("always captions in yellow", "never use whips") are saved the same way, as a style with a clear `when`.
