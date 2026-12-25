# AI Video Editor

Upload footage, say what you want in plain language, preview the edit, and export the finished video.

## Start
Needs Windows, Node.js 22 or newer, and MongoDB running on this computer.

```
npm run setup     # first time only: installs packages, Python tools and speech models
npm run build     # after setup, and after changing the interface
npm start
```
Open http://localhost:4501 and create an account. For development, `npm run dev` runs with live reload at http://127.0.0.1:5173.

## Settings
Everything is in `.env`, explained in `.env.example`. The AI chat needs `ANTHROPIC_API_KEY`. Keep this file private.

By default the app only answers on this computer. Before letting other people reach it, put it behind HTTPS, set `SECURE_COOKIES=true`, and give MongoDB a password.

## Using it
1. **New Project**: add videos, photos or music. Pick a style or template for an automatic first cut, or start by hand. Once new footage has been looked at, the AI suggests a first editing plan.
2. **AI editor** (right): "Create a 30-second Instagram Reel", "Remove unnecessary parts", "Make the transitions faster". Bigger edits show a plan first. Reorder or remove shots, change the wording, then choose **Approve and edit** or **Not this**. Small edits happen at once. Undo takes back any of them. Settings has the choice to approve everything, or nothing.
3. **Tools** (left): media and what was found in it, styles, clip adjustments, effects, text, audio, subtitles and layers.
4. **Timeline**: drag items to move them, also between tracks. Drag a clip up to turn it into a layer, or a layer down to make it a clip. Drag edges to trim. Ctrl+wheel zooms down to single frames.
5. **Keyframes**: press the diamond beside a setting, move the playhead, change the value. Diamonds on the timeline can be dragged.
6. **Preview**: drag the selected item to move it, its corners to resize it, the top handle to turn it.
7. **Quick render** makes a small version. **Export** makes the final file, or only the sound, and checks its quality.

| Key | Action |
|---|---|
| Space | Play or pause |
| S | Split at the playhead |
| Q, W | Trim the start or end to the playhead |
| D, Ctrl+D | Duplicate |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut, paste at the playhead |
| Ctrl+A, Shift+click | Select everything, or several items |
| Delete | Remove selection |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Left, Right | One frame (with Shift, one second) |

## Good to know
- Reverse, stabilising, person cut-outs and sound clean-up need a prepared preview copy. The preview says when one is being made.
- Motion blur, film grain and volume above 100% show in rendered video, not in the live preview. Quick render shows them.
- Background removal is slow and works best with one clear subject.
- 4K at 60 fps takes far longer than 1080p at 30 fps.
- The AI cannot create new footage, replace faces or clothes, or make translated voices. It says so when asked.
- Looking at new footage uses a little Anthropic credit for each upload. It can be turned off in Settings.
- The app holds off automatic sleep while it is exporting or processing. Closing the lid still puts the computer to sleep, and Windows may do so on battery. Work carries on when it wakes.
- Exports run one at a time. If the app closes during one, it starts again next time.
- Upload only music you have the rights to use. The built-in tracks were synthesised for this app.
- Remotion, used for titles, is free for individuals and small companies. Larger companies need a licence: https://www.remotion.dev/license
- To keep copies in S3-compatible cloud storage, fill in the `S3_` settings.

## Tests
`npm run typecheck` and `npm test`. The tests use their own database and folders. `tests/match.test.ts` compares the live preview with the exported video, frame by frame. `tests/agents.live.ts` calls the real AI and uses credit.
