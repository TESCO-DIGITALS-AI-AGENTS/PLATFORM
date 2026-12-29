import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { type Asset, type OpContext, FORMATS, OPS, STYLES, UserError, applyOp, closeGraphics, emptyTimeline, layout, matchSound, needsCutout, stamp, stop, styleById, timelineTable, trackObject, zBrief } from './engine';
import { doctor } from './doctor';
import { type Role, analyseNew, copyIn, fileOf, library, look, need, note, proxyOf, register, report, saveStyle, speak, study, voices, write } from './media';
import { renderMotion, sourceOfMotion, templates } from './motion';
import { type Quality, handoff, layoutNotes, preview, render, table } from './output';
import { type Step, FOLDERS, assetsOf, change, context, create, dirOf, list, load, mediaDir, originalsIntact, runSteps, shown, undo, writeSafe } from './project';

process.stdout.on('error', () => {}); // the reader stopped early, as with "| head"
const HELP = `ve <command> [project] ...      The video editing agent's tools.

Start
  doctor                                   what is installed and what is missing
  new <project> [--format reel|post|youtube|shorts|facebook] [--fps 30] [--size WxH]
  list                                     all projects
  add <project> <files...> [--reference] [--role footage|music|sfx|voiceover|logo|image]
  analyse <project>                        analyse files put in the footage and reference folders
  brief <project> [json]                   show or fill in the brief
  brand <project> [json]                   show or fill in name, tagline, colours, font, logoAssetId

Understand the footage
  media <project>                          everything found: scenes, weak shots, speech, beats
  look <project> <media> [--at 1.2,3.4] [--every 0.5]   a picture of the scenes to look at
  note <project> <media> <json>            save what the scenes show: [{index, description, tags, unwanted}]
  transcribe <project> <media> [--language ta]
  study <project> <reference>              measure how a reference video is edited
  save-style <json> [--source name] [--replace]         keep a style as a skill

Edit
  ops [name]                               every editing operation, or the details of one
  styles                                   built-in styles
  suggest <project> --style id --seconds n   recommended shots and order, without changing the edit
  edit <project> <json> [--label text] [--dry]           run steps: [{op, input, as}]
  show <project>                           the edit as a table, with ids
  undo <project>
  track <project> --clip #2 --at seconds --box x,y,w,h --use blur|spotlight|attach|camera [--item id] [--offset x,y] [--zoom 1.3] [--grow]
  sync <project> --clip #1 --audio media   line up a separate sound recording
  voice <project> <text> [--voice name] [--rate -2..3] [--start seconds]     make a voiceover ("voices" lists them)
  motion [project template --start s --seconds s --props json]   animated graphic on top of the picture
  motion <project> <template> --seconds s --props json --clip    the same as a full-screen shot in the media list
  motion <project> --remove id

Finish
  preview <project>                        small fast version, with pictures to check
  render <project> [--formats reel,youtube,post] [--4k] [--fps 30] [--quality standard|high|max] [--codec h264|hevc|prores] [--bitrate kbps]
  verify <project>                         compare the original footage with its fingerprint
  handoff <project>                        EDL, cut list, captions and notes for Premiere Pro, DaVinci Resolve or CapCut

json can be text, @file.json, or - to read it from standard input.`;

const args: string[] = [], opt: Record<string, string | true> = {}, FLAGS = new Set(['reference', 'dry', '4k', 'skip-preview', 'replace', 'clip-only', 'grow', 'help', 'light']);
{ const a = process.argv.slice(2); for (let i = 0; i < a.length; i++) { const m = /^--([a-z0-9-]+)(?:=([\s\S]*))?$/.exec(a[i]); if (!m) args.push(a[i]); else { const next = a[i + 1]; opt[m[1]] = m[2] ?? (FLAGS.has(m[1]) || next === undefined || next.startsWith('--') ? true : a[++i]); } } }
const [cmd, name, ...rest] = args, say = (s: string) => console.log(s);
const num = (k: string, d?: number): number => { const v = opt[k]; if (v === undefined) return d ?? stop(`--${k} is missing.`); const n = Number(v); return v === true || !Number.isFinite(n) ? stop(`--${k} needs a number.`) : n; };
const str = (k: string) => (typeof opt[k] === 'string' ? (opt[k] as string) : undefined);
const text = (v: string | undefined) => (v === undefined ? stop('Something is missing at the end of that command. Run "ve help".') : v === '-' ? fs.readFileSync(0, 'utf8') : v.startsWith('@') ? fs.readFileSync(v.slice(1), 'utf8') : v);
const json = <T>(v: string | undefined): T => { const s = text(v).replace(/^\ufeff/, ''); try { return JSON.parse(s) as T; } catch (e) { return stop(`That is not valid JSON: ${(e as Error).message}`); } };
const known = <T extends object>(o: unknown, keys: string[], what: string): T => { if (!o || typeof o !== 'object' || Array.isArray(o)) return stop(`The ${what} must be a JSON object.`); const bad = Object.keys(o).filter((k) => !keys.includes(k)); return bad.length ? stop(`The ${what} has no ${bad.join(', ')}. It has ${keys.join(', ')}.`) : (o as T); };
const full = async (n: string) => { const p = load(n); return { p, ctx: context(p, await library(say)) }; };
const clipId = (n: string, v: string | undefined) => { const p = load(n), m = /^#(\d+)$/.exec(v ?? ''); return (m ? p.timeline.clips[+m[1] - 1] : p.timeline.clips.find((c) => c.id === v)) ?? stop(`Say which shot with --clip #1 to #${p.timeline.clips.length}.`); };

function show(n: string, ctx: OpContext) {
  const p = load(n), t = p.timeline, rows = timelineTable(t, ctx.assets);
  say(`${p.name}: ${layout(t).duration.toFixed(2)}s, ${t.width}x${t.height}, ${t.fps} fps, ${t.clips.length} shots${t.styleId ? `, style ${t.styleId}` : ''}, edit ${p.revision}\n`);
  rows.forEach((r, i) => say(`#${i + 1} ${t.clips[i].id}  ${stamp(r.start)}-${stamp(r.end)}  ${r.source}${r.visual ? `\n     ${r.visual}` : ''}${t.clips[i].locked ? '\n     approved' : ''}`));
  const line = (k: string, l: { id: string; start: number; duration: number }[], f: (x: any) => string) => l.length && say(`\n${k}\n${l.map((x) => `  ${x.id}  ${stamp(x.start)}-${stamp(x.start + x.duration)}  ${f(x)}`).join('\n')}`), named = (id: string) => ctx.assets.find((a) => a.id === id)?.name ?? id;
  line('Text', t.texts, (x) => `"${x.text.replace(/\n/g, ' / ')}" ${x.animation}`); line('Layers', t.overlays, (x) => named(x.assetId)); line('Light and particles', t.effects, (x) => x.type);
  line('Sound', t.audio, (x) => `${x.kind} ${x.label || named(x.assetId)} at ${Math.round(x.volume * 100)}%`); line('Motion graphics', p.motion, (x) => `${x.template} ${JSON.stringify(x.props)}`);
  if (t.subtitles.enabled) say(`\nCaptions on: ${t.subtitles.style}, ${t.subtitles.cues.length} lines`);
  const notes = layoutNotes(p, ctx); if (notes.length) say(`\nTo look at\n${notes.join('\n')}`);
}
const commands: Record<string, () => Promise<unknown> | unknown> = {
  help: () => say(HELP),
  doctor: () => { const d = doctor(); say(d.text); if (!d.ok) process.exitCode = 1; },
  list: () => say(list().join('\n') || 'No projects yet.'),
  new: () => {
    const size = /^(\d+)x(\d+)$/.exec(str('size') ?? ''); if (opt.size && !size) stop('--size looks like 1920x1080.');
    const p = create(name ?? stop('Give the project a name.'), { format: str('format'), fps: opt.fps ? num('fps') : undefined, ...(size ? { width: +size[1], height: +size[2] } : {}) });
    say(`Made ${shown(dirOf(name))}\n${Object.values(FOLDERS).map((f) => `  ${f}`).join('\n')}\n${p.timeline.width}x${p.timeline.height}, ${p.timeline.fps} fps`);
  },
  add: async () => {
    const p = load(name); if (!rest.length) stop('Say which files to add.');
    const files = copyIn(p, rest, opt.reference ? 'reference' : 'footage'), role = str('role') as Role | undefined; if (role && !['footage', 'music', 'sfx', 'voiceover', 'logo', 'image', 'reference'].includes(role)) stop(`Unknown role "${role}".`);
    const got = await analyseNew(name, say, role ? Object.fromEntries(files.map((f) => [path.basename(f), role])) : {}); say(`Ready: ${got.map((a) => `${a.id} (${a.role})`).join(', ') || 'nothing new'}`);
  },
  analyse: async () => { const got = await analyseNew(name, say); say(got.length ? `Ready: ${got.map((a) => `${a.id} (${a.role})`).join(', ')}` : 'Nothing new to analyse.'); },
  media: () => say(report(load(name))),
  look: async () => say(shown(await look(name, rest[0] ?? stop('Say which media.'), { at: str('at')?.split(',').map(Number), every: opt.every ? num('every') : undefined }))),
  note: () => say(`Saved notes for ${note(name, rest[0], json(rest[1]))} scenes`),
  transcribe: async () => { const a = await write(name, rest[0] ?? stop('Say which media.'), str('language'), say); say(a.transcript!.segments.map((s) => `  ${s.start.toFixed(1)}-${s.end.toFixed(1)}s ${s.text}`).join('\n')); },
  brief: () => { if (rest[0]) { const b = known<object>(json(rest[0]), Object.keys(zBrief.shape), 'brief'); change(name, (p) => { p.brief = zBrief.parse({ ...p.brief, ...b }); }); } say(JSON.stringify(load(name).brief, null, 1)); },
  brand: () => { const p = load(name); if (rest[0]) { const b = known<any>(json(rest[0]), Object.keys(p.brand), 'brand'); if (b.logoAssetId) need(p, b.logoAssetId); change(name, (q) => { Object.assign(q.brand, b); }); } say(JSON.stringify(load(name).brand, null, 1)); },
  study: async () => {
    const { study: s, pictures } = await study(name, rest[0] ?? stop('Say which reference.'), say), L = s.shotLength;
    say(`${s.seconds.toFixed(1)}s, ${s.width}x${s.height}, ${s.fps.toFixed(2)} fps, ${s.shots.length} shots\nShot length: ${L.average.toFixed(2)}s average, ${L.shortest.toFixed(2)} to ${L.longest.toFixed(2)}, opening ${L.opening.toFixed(2)}`);
    say(`Changes between shots: ${Object.entries(s.shots.slice(1).reduce<Record<string, number>>((n, x) => ({ ...n, [x.into]: (n[x.into] ?? 0) + 1 }), {})).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}`);
    say(`Colour: ${JSON.stringify(s.colour)}\nMusic: ${s.music ? `${s.music.bpm} bpm, ${Math.round(s.music.onBeat * 100)}% of cuts on a beat (chance alone ${Math.round(s.music.chance * 100)}%)` : 'no clear beat'}\nSudden sound on ${Math.round(s.soundOnCuts * 100)}% of cuts, speech ${Math.round(s.speech * 100)}% of the time`);
    s.shots.slice(0, 40).forEach((x, i) => say(`  shot ${i + 1}: ${x.start.toFixed(2)}-${x.end.toFixed(2)}s  ${x.into}  zoom ${(x.zoom * 100).toFixed(1)}%/s  pan ${(x.panX * 100).toFixed(1)},${(x.panY * 100).toFixed(1)}%/s  shake ${x.shake.toFixed(2)}`)); say(`\nPictures to look at:\n${pictures.map((f) => `  ${shown(f)}`).join('\n')}`);
  },
  'save-style': () => say(`Saved ${shown(saveStyle(json(name), str('source') ?? '', !!opt.replace))}`),
  styles: () => STYLES.forEach((s) => say(`${s.id.padEnd(13)} ${s.name}: ${s.description} Shots of about ${s.pace}s, ${s.transitions.join(', ')}.`)),
  ops: () => {
    const all = Object.entries(OPS as Record<string, { description: string; schema: z.ZodType; scope: string; ui?: boolean }>).filter(([, o]) => !o.ui);
    if (!name) return all.forEach(([k, o]) => say(`${k} (${Object.keys((o.schema as any).shape ?? {}).join(', ')})\n    ${o.description}`));
    const o = all.find(([k]) => k === name)?.[1] ?? stop(`There is no operation "${name}".`); say(o.description); say(JSON.stringify(z.toJSONSchema(o.schema, { io: 'input' }), null, 1));
  },
  suggest: async () => {
    const { p, ctx } = await full(name), id = str('style') ?? stop(`--style is missing. Use ${STYLES.map((s) => s.id).join(', ')}.`), s = styleById(id) ?? stop(`Unknown style "${id}".`), blank = { ...emptyTimeline(p.timeline.width, p.timeline.height, p.timeline.fps), audio: p.timeline.audio.filter((a) => a.kind === 'music') };
    const t = applyOp(blank, 'auto_edit', { styleId: id, seconds: num('seconds', 30) }, ctx).timeline; say(`${s.name}, ${layout(t).duration.toFixed(1)}s. A starting point; the edit has not been changed.\n`);
    timelineTable(t, ctx.assets).forEach((r, i) => { const c = t.clips[i], sc = ctx.assets.find((a) => a.id === c.assetId)?.analysis?.scenes.find((x) => (c.start + c.end) / 2 >= x.start && (c.start + c.end) / 2 < x.end); say(`${stamp(r.start)}-${stamp(r.end)}  ${c.assetId} ${c.start.toFixed(2)}-${c.end.toFixed(2)}s  ${sc ? `scene ${sc.index}, score ${sc.score.toFixed(2)}${sc.highlight ? ', highlight' : ''}${sc.description ? `: ${sc.description}` : ''}` : ''}\n    ${r.visual}`); });
    const used = new Set(t.clips.map((c) => c.assetId)), un = assetsOf(p).filter((a) => a.role === 'footage' && !used.has(a.id)); if (un.length) say(`\nNot used: ${un.map((a) => a.id).join(', ')}`);
  },
  edit: async () => {
    const { p, ctx } = await full(name), steps = json<Step[]>(rest[0]); if (!Array.isArray(steps)) stop('Steps must be a list: [{"op": "...", "input": {...}}].');
    const r = runSteps(p.timeline, steps, ctx); r.log.forEach((l, i) => say(`${i + 1}. ${l}`));
    if (opt.dry) return say(`\nTried only, nothing saved. It would be ${layout(r.timeline).duration.toFixed(2)}s long.`);
    change(name, (q) => { q.timeline = r.timeline; }, str('label') ?? steps.map((s) => s.op).join(', ').slice(0, 120)); say(''); show(name, ctx);
  },
  show: async () => show(name, (await full(name)).ctx),
  undo: () => say(`Undid: ${undo(name)}`),
  track: async () => {
    const { p, ctx } = await full(name), c = clipId(name, str('clip')), box = (str('box') ?? stop('--box is missing: centre x, centre y, width, height, each 0 to 1.')).split(',').map(Number), use = str('use') ?? 'blur', at = num('at'); if (c.kind !== 'video') stop('Only a video shot can be tracked.');
    if (box.length !== 4 || box.some((v) => !(v > 0 && v <= 1))) stop('--box needs four numbers between 0 and 1.'); if (at < c.start || at > c.end) stop(`--at is a time in the source footage, ${c.start.toFixed(2)} to ${c.end.toFixed(2)} for this shot.`);
    const tr = await trackObject(proxyOf(p, c.assetId!), { start: c.start, end: c.end }, at, { x: box[0], y: box[1], w: box[2], h: box[3] }), off = str('offset')?.split(',').map(Number);
    const r = applyOp(p.timeline, 'follow_track', { clipId: c.id, use, points: tr.points, itemId: str('item'), offsetX: off?.[0], offsetY: off?.[1], grow: !!opt.grow, zoom: opt.zoom ? num('zoom') : undefined, amount: opt.amount ? num('amount') : undefined }, ctx);
    change(name, (q) => { q.timeline = r.timeline; }, 'track'); say(`${r.message}. Found in ${Math.round(tr.held * 100)}% of the frames${tr.lost.length ? `, lost at ${tr.lost.map(([a, b]) => `${a.toFixed(1)}-${b.toFixed(1)}s`).join(', ')}` : ''}.`);
  },
  sync: async () => {
    const { p, ctx } = await full(name), c = clipId(name, str('clip')), id = str('audio') ?? stop('--audio is missing.'); need(p, id); const offset = await matchSound(fileOf(p, c.assetId!), fileOf(p, id), path.join(mediaDir(name, id), 'tmp'));
    const r = applyOp(p.timeline, 'attach_recording', { clipId: c.id, assetId: id, offset }, ctx); change(name, (q) => { q.timeline = r.timeline; }, 'sync'); say(`${r.message}. The recording is ${offset.toFixed(3)}s apart from the footage.`);
  },
  voices: () => say(voices().join('\n')),
  voice: async () => {
    const a = await speak(name, text(rest[0]), { voice: str('voice'), rate: opt.rate ? num('rate') : undefined }, say); say(`Made ${a.id}, ${a.duration.toFixed(2)}s`);
    if (opt.start !== undefined) { const { p, ctx } = await full(name), r = applyOp(p.timeline, 'add_audio', { assetId: a.id, kind: 'voiceover', start: num('start') }, ctx); change(name, (q) => { q.timeline = r.timeline; }, 'voice'); say(r.message); }
  },
  motion: async () => {
    if (!name) return templates().forEach((t) => say(`${t.id}\n    ${t.about}`));
    const p = load(name); if (opt.remove) { if (!p.motion.some((m) => m.id === opt.remove)) stop('There is no such motion graphic.'); change(name, (q) => { q.motion = q.motion.filter((m) => m.id !== opt.remove); }, 'remove motion'); return say('Removed'); }
    const template = rest[0] ?? stop('Say which animation.'), props = opt.props ? json<Record<string, unknown>>(str('props')) : {}, seconds = num('seconds'); if (seconds <= 0 || seconds > 120) stop('--seconds must be between 0 and 120.'); sourceOfMotion(p, template);
    if (opt.clip) { const f = await renderMotion(p, template, props, p.timeline, seconds, false), a: Asset = await register(name, f, 'footage', say); writeSafe(`${f}.json`, JSON.stringify({ template, props, seconds })); return say(`Made ${a.id}, ${a.duration.toFixed(2)}s. Put it in the edit with add_clip.`); }
    const start = num('start'), end = layout(p.timeline).duration; if (start < 0 || start >= end) stop(`--start must be inside the video, which is ${end.toFixed(1)}s long.`);
    await renderMotion(p, template, props, { width: Math.round(p.timeline.width / 4) * 2, height: Math.round(p.timeline.height / 4) * 2, fps: p.timeline.fps }, Math.min(1, seconds), true); // finds mistakes now, not during the final render
    const id = `mot_${Math.random().toString(36).slice(2, 8)}`; change(name, (q) => { q.motion.push({ id, template, props, start, duration: Math.min(seconds, end - start) }); }, `motion ${template}`); say(`Added ${template} as ${id}`);
  },
  preview: async () => { const r = await preview(name, say); say(`\nPreview: ${shown(r.file)}\n${table(r.checks)}\n\nPictures to look at:\n${r.pictures.map((f) => `  ${shown(f)}`).join('\n')}`); },
  render: async () => {
    const formats = str('formats')?.split(',').map((s) => s.trim()) ?? []; for (const f of formats) if (!(f in FORMATS)) stop(`Unknown format "${f}". Use ${Object.keys(FORMATS).join(', ')}.`);
    const q = str('quality') ?? 'high', codec = str('codec') ?? 'h264'; if (!['draft', 'standard', 'high', 'max'].includes(q)) stop('--quality is standard, high or max.'); if (!['h264', 'hevc', 'prores'].includes(codec)) stop('--codec is h264, hevc or prores.');
    const t = load(name).timeline; if (t.clips.some((c) => needsCutout(c))) say('Background removal is slow. This can take a while.');
    const made = await render(name, { formats, scale: opt['4k'] ? 2160 / Math.min(t.width, t.height) : 1, fps: opt.fps ? num('fps') : undefined, quality: q as Quality, container: codec === 'h264' ? 'mp4' : codec === 'prores' ? 'mov' : 'hevc', bitrate: opt.bitrate ? num('bitrate') : undefined, skipPreview: !!opt['skip-preview'] }, say);
    for (const m of made) { say(`\n${m.passed ? 'FINISHED' : 'NOT PASSED, kept out of the final folder'}: ${shown(m.file)}  ${(fs.statSync(m.file).size / 1e6).toFixed(1)} MB\n${table(m.checks)}\nPictures to look at:\n${m.pictures.map((f) => `  ${shown(f)}`).join('\n')}`); if (!m.passed) process.exitCode = 1; }
  },
  verify: async () => { const p = load(name), bad = await originalsIntact(p, true); say(bad.length ? bad.join('\n') : `All ${Object.values(p.media).filter((m) => m.original).length} original files are exactly as they came in.`); if (bad.length) process.exitCode = 1; },
  handoff: async () => say((await handoff(name, say)).join('\n')),
};
try { await (commands[opt.help || !cmd ? 'help' : cmd] ?? (() => stop(`Unknown command "${cmd}". Run "ve help".`)))(); }
catch (e) { const x = e as Error & { detail?: string }; console.error(x instanceof UserError || x.name === 'OpError' ? `Not done: ${x.message}` : `Failed: ${x.message}${x.detail ? `\n${x.detail.slice(-1500)}` : x.name === 'MediaError' ? '' : `\n${x.stack}`}`); process.exitCode = 1; }
finally { await closeGraphics(); }
