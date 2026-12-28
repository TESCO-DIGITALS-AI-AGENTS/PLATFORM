import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { FFPROBE } from './env';
import { MediaError } from './run';

const run = promisify(execFile);
export interface Probe { kind: 'video' | 'audio' | 'image'; duration: number; width: number; height: number; fps: number; hasAudio: boolean; codec: string; audioCodec: string; hdr: boolean; /** Colour matrix, in FFmpeg's scale filter spelling. */ matrix: string; format: string; size: number; frames: number | null; /** When picture and sound begin and how long each lasts. */ streams: { videoStart: number; audioStart: number; videoLength: number; audioLength: number } }

export async function probe(file: string, countFrames = false): Promise<Probe> {
  let data: any;
  try {
    const { stdout } = await run(FFPROBE, ['-v', 'error', ...(countFrames ? ['-count_packets'] : []), '-show_format', '-show_streams', '-of', 'json', file], { maxBuffer: 32e6, windowsHide: true });
    data = JSON.parse(stdout);
  } catch (e) { throw new MediaError('This file could not be read. It may be damaged or not a media file.', String((e as any).stderr ?? e)); }
  const streams: any[] = data.streams ?? [];
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic), a = streams.find((s) => s.codec_type === 'audio');
  if (!v && !a) throw new MediaError('This file has no video or audio in it.');
  const ratio = (r?: string) => { const [n, d] = (r ?? '0/1').split('/').map(Number); return d ? n / d : 0; };
  const rot = Math.abs(Number(v?.side_data_list?.find((x: any) => x.rotation !== undefined)?.rotation ?? v?.tags?.rotate ?? 0)) % 180;
  const [sn, sd] = String(v?.sample_aspect_ratio ?? '1:1').split(':').map(Number);
  const sar = sn > 0 && sd > 0 ? sn / sd : 1;
  const w = Math.round((v?.width ?? 0) * sar), h = v?.height ?? 0;
  const fmt = String(data.format?.format_name ?? '');
  const still = !!v && !a && (/image2|_pipe|png|webp/.test(fmt) && !/mp4|matroska|avi/.test(fmt));
  const seconds = (s: any) => { const m = /^(\d+):(\d+):([\d.]+)/.exec(String(s?.tags?.DURATION ?? '')); return Number(s?.duration) || (m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0); };
  const fps = ratio(v?.avg_frame_rate) || ratio(v?.r_frame_rate);
  return {
    kind: still ? 'image' : v ? 'video' : 'audio', duration: still ? 0 : Number(data.format?.duration ?? v?.duration ?? a?.duration ?? 0),
    width: rot === 90 ? h : w, height: rot === 90 ? w : h, fps: still ? 0 : fps, hasAudio: !!a, codec: v?.codec_name ?? a?.codec_name ?? '', audioCodec: a?.codec_name ?? '',
    matrix: { bt709: 'bt709', smpte170m: 'smpte170m', bt470bg: 'bt470bg', bt2020nc: 'bt2020', bt2020c: 'bt2020' }[String(v?.color_space)] ?? (Math.min(w, h) >= 700 ? 'bt709' : 'smpte170m'),
    streams: { videoStart: Number(v?.start_time ?? 0) || 0, audioStart: Number(a?.start_time ?? 0) || 0, videoLength: seconds(v), audioLength: seconds(a) },
    hdr: ['arib-std-b67', 'smpte2084'].includes(v?.color_transfer), format: fmt, size: Number(data.format?.size ?? 0), frames: v?.nb_read_packets ? Number(v.nb_read_packets) : v?.nb_frames ? Number(v.nb_frames) : null,
  };
}
