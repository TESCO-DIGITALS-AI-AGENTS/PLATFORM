# Implementation plan and architecture

## Starting point
The folder was empty, so everything here was built from scratch. The computer already had Node.js, npm and a MongoDB service. FFmpeg, Python, Whisper and the other tools are installed inside this folder.

## The central idea
A project is a **timeline**: one JSON document listing clips, texts, overlays, audio, subtitles and finishing settings. Every change is a named **edit operation** such as `trim_clip` or `set_grade`.

- Buttons and sliders send operations. The AI agents use the same operations as tools. The AI cannot do anything you could not also do or undo by hand.
- Each change saves a new revision, which gives undo, redo and history.
- The live preview and the renderer read the same timeline and share the same title, card, subtitle and colour code.
- Uploaded originals are stored read-only and never edited.

## Folders
| Folder | Contents |
|---|---|
| `shared` | Timeline format, edit operations, 12 styles, templates, colour looks |
| `graphics` | Titles, brand cards, subtitles and the live preview (React and Remotion) |
| `video-engine` | FFmpeg and FFprobe: file reading, analysis copies, rendering, quality check |
| `python` | Scene detection, beat detection, Whisper speech to text, background removal |
| `agents` | Claude agents and the orchestrator |
| `backend` | Express API, MongoDB data, uploads, queues, WebSocket progress |
| `frontend` | React and Tailwind interface |
| `library` | Built-in music and sound effects, synthesised for this project |
| `storage` | Your uploads and exports |
| `tests` | Automated tests |

## Agents
| Agent | Job | Runs on |
|---|---|---|
| Orchestrator | Sorts each request into a routine edit, creative work or a question | Claude Sonnet 5.6 |
| AI Editing Director | Plans creative edits and reviews the result | Claude Opus 5.6 |
| Video Analysis | Finds scenes, weak footage and highlights, and describes what shots show | FFmpeg, OpenCV, Whisper, Claude Sonnet 5.6 |
| Scene Selection, Audio, Text | Carry out the plan with edit operations | Claude Sonnet 5.6 |
| Rendering | Renders the finished video | FFmpeg and Remotion |
| Quality Check | Checks size, length, sound, black frames and frozen frames after rendering | FFmpeg and FFprobe |

## Workflow
Upload, analyse, instruct, AI plan, preview the proposal, apply or discard, export, quality check, watch, then download or keep editing.

## Build order
1. Timeline and operations, with tests
2. Analysis and rendering engine, with tests on real files
3. Agents, run against the real API
4. Backend, tested over HTTP and WebSocket
5. Interface, tested in a browser

# Upgrade to a professional editor

## Audit (23 December 2026)
What was already real and is kept: one timeline document changed only through edit operations, undo and history, FFmpeg rendering, a live preview, scene and beat detection, Whisper, subtitles, titles and brand cards, music with ducking, background exports with progress, and Claude agents that use the same operations as the buttons.

| Area | Gap found |
|---|---|
| Video tools | No reverse, camera shake, motion blur, green screen, stabilisation, blur areas or masks. Clips could not be scaled, moved, rotated or made transparent |
| Layers | Overlays had a fixed place, no order control, no sound, no effects, and no way to hide or lock them |
| Keyframes | None |
| Timeline | No copy and paste, multiple selection, track dragging or frame-level zoom |
| Transitions | Eleven basic ones. Preview and export drew them with different code, so they could look slightly different |
| Audio | No voice enhancement, volume keyframes or sync of a separate recording. Ducking worked differently in preview and export. Noise reduction could not be heard before exporting |
| Analysis | People, objects and actions were only looked at when a chat request needed it. Repeated shots were not detected |
| Assistant | It planned and edited in one go. You could approve the result, but not see or change the plan first |
| Styles | No presets for long YouTube videos, event highlights, brand introductions or social media promotion |
| Export | No custom bitrate and no audio-only export |

## Design
1. **One picture engine.** `shared/src/fx.ts` works out where every picture sits, how it is blurred, masked and faded for each frame. The browser preview applies those numbers with CSS. `python/compose.py` applies the same numbers to full-quality frames when exporting. Transitions use the same rule.
2. **Prepared previews.** Reversing, stabilising and cutting out a person cannot run live in a browser. A background job makes a small preview copy, and the preview switches to it when it is ready. Cleaned-up sound works the same way.
3. **Old projects.** Every new field has a default that means "no change", so saved projects open and behave as before.
4. **Plan first.** For creative work the assistant shows an editing plan. You can change it, approve it or reject it. Then the agents carry it out.

## Modules, in build order
1. Timeline format and picture maths
2. Compositor, transitions, effects and stabilisation
3. Audio: enhancement, volume keyframes, matching ducking, syncing recordings, sound design
4. Analysis: people, objects, actions, repeats, unwanted footage
5. Agents: editing plan, approval, new tools, stated limits
6. Timeline interface: tracks, keyframes, copy and paste, on-screen handles
7. Styles and export options
8. Tests on real footage, including frame-by-frame comparison of preview and export

# Upgrade to a professional director and editor

Asked for on 28 December 2026, with the guide "Edit Videos Your Way with Claude" as a reference.

| Asked for | How it works |
|---|---|
| Understand the brief, ask when something is missing | `shared/src/brief.ts` holds the brief. The agent fills it from the chat, asks at most five questions before a whole new video, and never asks the same thing twice |
| Learn from a reference video | `python/study_reference.py` measures shot lengths, transitions, camera movement, colour, text and cuts on the beat. The AI turns this and sample frames into a written style guide that can be edited and used again |
| Three creative directions | Safe and professional, bold and creative, experimental and cinematic. The chosen one becomes the plan |
| Timecoded plan | Creative direction, story, opening lines to choose from, and a table of every part with picture, text and sound |
| Precise revisions | A request about one moment limits the change to it. Clips outside it and approved clips are protected in `applyOp` itself, so no agent can change them |
| Motion tracking | `python/track_object.py` follows what was pointed at and stops at a shot change. The path is stored as normal keyframes |
| Particle and light effects | Thirteen kinds drawn by `graphics/src/EffectView.tsx`, the same in preview and export |
| Safe areas | `shared/src/safe.ts` knows where each platform puts its buttons. The agent repairs text that lands there |
| Final checks | Measured checks for size, shape, frame rate, sync, transitions, captions, logo, colour, ending and file integrity, then the AI looks at frames of the finished file |
| Other programs | Cut list, EDL, SRT and written instructions from `shared/src/deliver.ts` |

Left out: cutting one long video into several separate clips in one step, and direct control of After Effects, CapCut or Premiere Pro.
