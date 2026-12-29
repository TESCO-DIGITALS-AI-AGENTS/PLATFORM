---
name: edit-video
description: Edit a video from raw footage to a finished, checked file with the ve commands. Use for any request to edit, cut, trim, combine, caption, grade, add music or voiceover to, or export a video, and for changes to an existing edit.
---

# Edit a video

Run everything from the VIDEO EDITING AGENT folder. JSON is easiest to pass as a file: `./ve edit "Name" @steps.json`.

## 1. Set up

```
./ve doctor
./ve new "Summer Launch" --format reel --fps 30
./ve add "Summer Launch" "C:/path/clip1.mp4" "C:/path/song.mp3" "C:/path/logo.png"
./ve add "Summer Launch" "C:/path/inspiration.mp4" --reference
```

Formats: reel and shorts 1080x1920, youtube 1920x1080, post 1080x1080, facebook 1080x1350, or `--size WxH`. Use the frame rate most of the footage has. If the client put files into the folders by hand, run `./ve analyse`. The role is guessed from the file name; set it with `--role` when the guess is wrong.

Save the request with `./ve brief` and the brand with `./ve brand`. Ask about goal, platform, shape, length or audience only when unknown and important.

## 2. Understand the footage

1. `./ve media` lists every scene with scores, weak shots, repeats, speech and beats.
2. `./ve look <project> <media>` draws the scenes. Open the picture. For a closer look use `--at 3.2,4.1` or `--every 0.5`.
3. Save what you saw: `./ve note <project> <media> '[{"index":0,"description":"woman turns, coat swings, medium shot","tags":["person"],"unwanted":""}]'`. Fill `unwanted` for shots nobody should use.
4. If people speak, `./ve transcribe` it (add `--language ta` when you know the language) and read what is said. Correct names later with `update_cue`.

## 3. Plan

`./ve suggest <project> --style <id> --seconds 30` gives a measured starting order. Improve it with what you saw: it does not know the story. Read edit-styles for the kind of video.

Write `03 Editing Instructions/plan.md`: the idea in two sentences, the hook, a table with time, shot (media and source seconds), picture treatment, text and sound, and what cannot be done. For an open brief offer three directions: safe, bold and experimental. Show the plan before a big edit.

## 4. Edit

`./ve ops` lists every operation, `./ve ops <name>` its exact fields. Steps are all or nothing, and `./ve undo` takes back the last list.

```json
[
  {"op": "set_sequence", "input": {"shots": [{"assetId": "clip1", "start": 4.2, "end": 6.0}, {"assetId": "clip2", "start": 0.5, "end": 3.1}]}},
  {"op": "set_speed", "input": {"clips": ["#2"], "speed": 0.45, "ramp": "hero"}},
  {"op": "set_transition", "input": {"clips": ["#2"], "type": "whip_left", "duration": 0.3}},
  {"op": "set_grade", "input": {"clips": "all", "preset": "teal_orange", "intensity": 0.6}},
  {"op": "add_audio", "input": {"assetId": "song", "kind": "music"}},
  {"op": "sync_to_beats", "input": {"every": 2}},
  {"op": "add_text", "input": {"text": "New drop", "start": 0.2, "duration": 1.6, "y": 0.3}, "as": "hook"},
  {"op": "set_keyframes", "input": {"id": "$hook", "property": "scale", "keys": [{"t": 0, "v": 1}, {"t": 1.6, "v": 1.08}]}}
]
```

`#2` is the second shot at that moment, `#-1` the last, `$hook` is what an earlier step named with `as`.

Work in this order, because later steps depend on earlier ones: sequence, trims, speed, transitions, beat sync, then framing, stabilising and grade, then sound, then text, captions and graphics.

| Need | Use |
| --- | --- |
| Remove weak shots, pauses, "um" | `remove_unwanted` |
| Slow motion, speed ramp | `set_speed` with `ramp` hero, dip, bullet or a `curve` |
| Movement in still shots | `set_motion`, `set_keyframes` |
| Steady, blur, mask, green screen, cut-out | `set_stabilize`, `set_blur`, `set_mask`, `set_chroma_key`, `set_background` |
| Follow a face, product or plate | `./ve track --use blur, spotlight, attach or camera`. `--at` is source time. Read the box from `./ve look --at` |
| Picture in picture, B-roll over speech | `add_overlay`, `clip_to_layer` |
| Built-in music and effects | `auto_music`, `add_sound_effects`, or `add_audio` with `lib-...` ids: music `lib-rising-horizon` (cinematic), `lib-silk-and-gold` (elegant), `lib-runway-122` (house), `lib-concrete-140` (street), `lib-late-window` (lofi), `lib-bright-side` (upbeat), `lib-clear-signal` (corporate) |
| Voiceover | `./ve voice <project> "text" --start 2`. Windows voices are plain; ask for a recording when quality matters |
| Separate microphone | `./ve sync --clip "#1" --audio recorder` |
| Levels | `balance_levels` after all sound is in place |
| Captions | transcribe, then `set_subtitles` |
| Titles, logo, name tags | motion-graphics skill |
| Shots the client likes | `approve_shots`, so that nothing changes them |

## 5. Preview, look, fix

`./ve preview` makes a small version and two pictures. Open both. Check the hook, whether every shot earns its place, each change between shots, text against the picture, and the end. `LOOK` in the list means judge it yourself: a tint difference can be a choice or a mistake. Fix and preview again. Show the client the preview and wait for a yes on bigger work.

## 6. Finish

```
./ve render "Summer Launch"                             # the project's own shape
./ve render "Summer Launch" --formats reel,youtube,post # more shapes, reframed
./ve render "Summer Launch" --4k                        # only when the footage is that large
```

Then follow check-delivery. `./ve handoff` writes files for Premiere Pro, DaVinci Resolve and CapCut: cuts, dissolves and constant speeds travel, effects are listed as notes.

## Limits to be honest about

- The agent cannot invent footage. For generated shots an AI video service has to be connected and paid for; show the price and get a yes before each generation, then `ve add` the result.
- It cannot operate Premiere Pro, After Effects, DaVinci Resolve or CapCut.
- Tracking follows position and size, not 3D camera movement or perspective.
- Slow motion below half speed from 30 fps footage blends frames and looks soft. Say so, and prefer 60 fps or faster footage for it.
- Animations added with `ve motion` lie above captions and are not affected by the final fade. End them before it.
