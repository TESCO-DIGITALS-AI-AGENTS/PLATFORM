# Video Editing Agent

Claude works as your video editor in this folder. It looks at your footage, plans the edit, cuts and renders it, checks the finished file and keeps every version.

## Use it

Open this folder in Claude Code and say what you want, for example:

- "Edit the clips in C:\Shoots\July into a 30 second Reel. Fast, on the beat, our logo at the end."
- "Study this reference video and edit mine in the same style."
- "Make a logo reveal from logo.png."
- "Shorten the second shot and make the ending slower."

Claude shows a plan and a small preview for bigger edits, then renders the final file.

## Where things are

Each video has a folder in `projects`:

| Folder | Content |
| --- | --- |
| 01 Original Footage | copies of your files, locked against changes |
| 02 Reference Materials | videos and pictures that show the style you want |
| 03 Editing Instructions | plan and reference studies |
| 04 Project Files | the edit, its history, voiceovers, animations, check results |
| 05 Preview Exports | small versions |
| 06 Final Video | finished files that passed the checks |

These folders stay on this computer and are not sent to GitHub. Back up `projects` yourself.

## Good to know

- It uses the same editing engine as the website's video editor, in `Backend\video-editing`. If that folder is moved, this stops working.
- `ve doctor` shows what is installed. `ve help` lists every command.
- 4K works, but only looks better when the footage is 4K.
- Voiceovers use the voices built into Windows, which are English and sound plain. A recording always sounds better.
