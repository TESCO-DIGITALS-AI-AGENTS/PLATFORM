---
name: check-delivery
description: Quality control before a video is handed over - duration, resolution, sound sync, transitions, black frames, render errors, text and logo. Use after every final render and whenever someone asks whether a video is ready or reports a fault in an export.
---

# Check before delivery

`./ve render` measures the finished file and only moves it to `06 Final Video` when nothing failed. The list is kept in `04 Project Files/checks`. It covers size, shape, frame rate, duration, missing frames, a full decode, black and frozen parts, transitions, colour between shots, text inside safe areas, logo, ending, sound start and end, whether speech is still in time with the footage, loudness, peaks, source detail and untouched originals.

Then do what a machine cannot:

1. Open the `whole` picture. Is the story clear without sound? Is the first frame strong? Is anything cut off, covered or misspelled?
2. Open the `transitions` picture. Each row is one change between shots. Look for flashes of a wrong frame, jumps and leftovers of the shot before.
3. Look closer where something is odd, with a frame from the finished file.
4. Compare with the brief: length, must keep, must leave out, call to action, exact spelling of names and prices.
5. For `LOOK` lines decide: a choice, or a fault to fix. Tell the client about the ones that remain.
6. `./ve verify` compares the original footage completely with its fingerprint. Run it before the project is closed.

You cannot hear the result. Say that sound was measured, not listened to, and ask the client to listen once.

Report: the file, length, size, shape, what was checked, what is left to decide. If it did not pass, say it is not finished and what failed.
