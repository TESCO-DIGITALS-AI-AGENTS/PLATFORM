import { z } from 'zod';

export const TRANSITIONS = ['cut', 'crossfade', 'dip_black', 'dip_white', 'slide_left', 'slide_right', 'slide_up', 'wipe', 'zoom', 'circle', 'blur', 'whip_left', 'whip_right', 'whip_up', 'spin', 'zoom_through', 'glitch', 'flash', 'light_leak', 'clock'] as const;
export const MOTIONS = ['none', 'zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'pan_up', 'pan_down', 'punch_in'] as const;
export const RAMPS = ['none', 'dip', 'ramp_up', 'ramp_down', 'hero', 'bullet', 'custom'] as const;
export const GRADES = ['none', 'cinematic', 'teal_orange', 'luxury_gold', 'fashion_matte', 'street_contrast', 'clean_bright', 'documentary', 'vibrant', 'corporate_cool', 'golden_hour', 'neon_night', 'noir'] as const;
export const FONTS = ['Inter', 'Montserrat', 'Poppins', 'Space Grotesk', 'Oswald', 'Bebas Neue', 'Anton', 'Playfair Display', 'Cinzel', 'Dancing Script'] as const;
export const TEXT_ANIMATIONS = ['none', 'fade', 'slide_up', 'slide_left', 'typewriter', 'word_pop', 'letter_spread', 'mask_reveal', 'scale_in', 'blur_in', 'bounce', 'glitch', 'neon', 'wave', 'zoom_out'] as const;
export const CARD_STYLES = ['cinematic_reveal', 'luxury_gold', 'glitch', 'minimal', 'bold_slam'] as const;
export const SUBTITLE_STYLES = ['classic', 'boxed', 'karaoke', 'bold_pop'] as const;
export const OVERLAY_ANIMATIONS = ['none', 'fade', 'slide_up', 'slide_left', 'scale_in', 'spin_in', 'pulse', 'bounce', 'drop', 'zoom_blur', 'wipe', 'flip'] as const;
export const BLENDS = ['normal', 'screen', 'multiply', 'overlay', 'add'] as const;
export const SHAPES = ['rectangle', 'ellipse'] as const;
export const EASES = ['linear', 'ease', 'ease_in', 'ease_out', 'hold'] as const;
/** What keyframes can animate. Positions, scale, rotation, opacity and blur are for pictures and text; volume is for sound. */
/** areaX, areaY and areaSize move and grow the shape of a blur, so that it can follow something. */
export const KEY_PROPS = ['x', 'y', 'scale', 'rotation', 'opacity', 'blur', 'volume', 'areaX', 'areaY', 'areaSize'] as const;
export type KeyProp = (typeof KEY_PROPS)[number];
export const KEY_RANGE: Record<KeyProp, [number, number]> = { x: [-2, 3], y: [-2, 3], scale: [0, 10], rotation: [-3600, 3600], opacity: [0, 1], blur: [0, 1], volume: [0, 3], areaX: [-1, 2], areaY: [-1, 2], areaSize: [0.05, 10] };

/** t is seconds from the start of the item on the timeline. The ease shapes the way to the next keyframe. */
export const zKey = z.object({ t: z.number().min(0), v: z.number(), ease: z.enum(EASES).default('ease') });
export type Key = z.infer<typeof zKey>;
export const zKeys = z.partialRecord(z.enum(KEY_PROPS), z.array(zKey).max(200));
export type Keys = z.infer<typeof zKeys>;

/** Green screen. Nothing is keyed while enabled is false. */
export const zChroma = z.object({ enabled: z.boolean().default(false), color: z.string().default('#00b140'), tolerance: z.number().min(0).max(1).default(0.5), softness: z.number().min(0).max(1).default(0.25), spill: z.number().min(0).max(1).default(0.6) });
export type Chroma = z.infer<typeof zChroma>;
const area = { shape: z.enum(SHAPES).default('ellipse'), x: z.number().min(-1).max(2).default(0.5), y: z.number().min(-1).max(2).default(0.5), w: z.number().min(0.01).max(3).default(0.4), h: z.number().min(0.01).max(3).default(0.4), feather: z.number().min(0).max(1).default(0.2) };
/** Blur everything, or only inside or outside a shape. Positions and sizes are fractions of the picture. */
export const zBlur = z.object({ amount: z.number().min(0).max(1).default(0), where: z.enum(['all', 'inside', 'outside']).default('all'), ...area });
export type Blur = z.infer<typeof zBlur>;
/** Show the picture only inside (or, inverted, outside) a shape. */
export const zMask = z.object({ enabled: z.boolean().default(false), invert: z.boolean().default(false), ...area });
export type Mask = z.infer<typeof zMask>;
/** Effects shared by clips on the main track and by layers. Every default means "no change", so older projects look the same. */
const picture = {
  rotation: z.number().min(-3600).max(3600).default(0),
  flipX: z.boolean().default(false),
  flipY: z.boolean().default(false),
  opacity: z.number().min(0).max(1).default(1),
  reverse: z.boolean().default(false),
  /** Smooths out handheld movement. 0 is off. */
  stabilize: z.number().min(0).max(1).default(0),
  motionBlur: z.number().min(0).max(1).default(0),
  shake: z.object({ amount: z.number().min(0).max(1).default(0), speed: z.number().min(0.1).max(4).default(1) }).default({ amount: 0, speed: 1 }),
  chroma: zChroma.default(zChroma.parse({})),
  blur: zBlur.default(zBlur.parse({})),
  mask: zMask.default(zMask.parse({})),
  keys: zKeys.default({}),
};

export const zGrade = z.object({
  preset: z.enum(GRADES).default('none'),
  intensity: z.number().min(0).max(1).default(1),
  brightness: z.number().min(-1).max(1).default(0),
  contrast: z.number().min(-1).max(1).default(0),
  saturation: z.number().min(-1).max(1).default(0),
  temperature: z.number().min(-1).max(1).default(0),
  vignette: z.number().min(0).max(1).default(0),
  grain: z.number().min(0).max(1).default(0),
});
export type Grade = z.infer<typeof zGrade>;

export const zCard = z.object({
  title: z.string().max(80),
  tagline: z.string().max(140).default(''),
  style: z.enum(CARD_STYLES).default('cinematic_reveal'),
  background: z.string().default('#0a0a0a'),
  color: z.string().default('#ffffff'),
  accent: z.string().default('#d4af37'),
  font: z.enum(FONTS).default('Montserrat'),
  logoAssetId: z.string().nullable().default(null),
});
export type Card = z.infer<typeof zCard>;

export const zClip = z.object({
  id: z.string(),
  kind: z.enum(['video', 'image', 'card']),
  assetId: z.string().nullable(),
  /** Source in/out points in seconds. For images and cards start is 0 and end is the on-screen length. */
  start: z.number().min(0),
  end: z.number().min(0),
  speed: z.number().min(0.1).max(8).default(1),
  ramp: z.enum(RAMPS).default('none'),
  volume: z.number().min(0).max(3).default(1),
  fadeIn: z.number().min(0).default(0),
  fadeOut: z.number().min(0).default(0),
  denoise: z.boolean().default(false),
  fit: z.enum(['cover', 'contain', 'blur']).default('cover'),
  focusX: z.number().min(0).max(1).default(0.5),
  focusY: z.number().min(0).max(1).default(0.5),
  motion: z.object({ type: z.enum(MOTIONS), amount: z.number().min(0).max(1) }).default({ type: 'none', amount: 0.3 }),
  grade: zGrade,
  transition: z.object({ type: z.enum(TRANSITIONS), duration: z.number().min(0).max(3) }).default({ type: 'cut', duration: 0 }),
  background: z.object({ mode: z.enum(['keep', 'color', 'blur', 'image']), color: z.string(), imageAssetId: z.string().nullable() })
    .default({ mode: 'keep', color: '#101014', imageAssetId: null }),
  card: zCard.nullable().default(null),
  /** Moves and sizes the finished picture in the frame. x and y are offsets from the centre as fractions of the frame. */
  x: z.number().min(-2).max(3).default(0),
  y: z.number().min(-2).max(3).default(0),
  scale: z.number().min(0).max(10).default(1),
  ...picture,
  /** Custom speed curve: [place in the clip 0..1, speed]. Used when ramp is "custom". */
  curve: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0.1).max(8)])).max(24).default([]),
  enhance: z.boolean().default(false),
  /** An approved shot. Nothing changes it until it is unlocked. */
  locked: z.boolean().default(false),
  label: z.string().default(''),
});
export type Clip = z.infer<typeof zClip>;

export const zText = z.object({
  id: z.string(),
  text: z.string().max(400),
  start: z.number().min(0),
  duration: z.number().min(0.1),
  x: z.number().min(-2).max(3).default(0.5),
  y: z.number().min(-2).max(3).default(0.5),
  font: z.enum(FONTS).default('Montserrat'),
  /** Fraction of the frame's shorter side. */
  size: z.number().min(0.01).max(0.5).default(0.08),
  weight: z.number().min(100).max(900).default(700),
  color: z.string().default('#ffffff'),
  background: z.string().nullable().default(null),
  align: z.enum(['left', 'center', 'right']).default('center'),
  animation: z.enum(TEXT_ANIMATIONS).default('fade'),
  shadow: z.boolean().default(true),
  uppercase: z.boolean().default(false),
  letterSpacing: z.number().min(-0.1).max(1).default(0),
  track: z.number().int().min(0).max(9).default(0),
  rotation: z.number().min(-3600).max(3600).default(0),
  opacity: z.number().min(0).max(1).default(1),
  outline: z.string().nullable().default(null),
  hidden: z.boolean().default(false),
  locked: z.boolean().default(false),
  keys: zKeys.default({}),
});
export type TextItem = z.infer<typeof zText>;

export const zOverlay = z.object({
  id: z.string(),
  kind: z.enum(['image', 'video']),
  assetId: z.string(),
  start: z.number().min(0),
  duration: z.number().min(0.1),
  offset: z.number().min(0).default(0),
  x: z.number().min(-2).max(3).default(0.5),
  y: z.number().min(-2).max(3).default(0.5),
  /** Width as a fraction of the frame width. */
  width: z.number().min(0.02).max(4).default(0.25),
  /** Height as a fraction of the frame height. null keeps the picture's own shape; a value crops to fill the box. */
  height: z.number().min(0.02).max(4).nullable().default(null),
  focusX: z.number().min(0).max(1).default(0.5),
  focusY: z.number().min(0).max(1).default(0.5),
  animation: z.enum(OVERLAY_ANIMATIONS).default('fade'),
  /** Higher tracks are drawn on top. */
  track: z.number().int().min(0).max(9).default(0),
  ...picture,
  speed: z.number().min(0.1).max(8).default(1),
  volume: z.number().min(0).max(3).default(0),
  denoise: z.boolean().default(false),
  enhance: z.boolean().default(false),
  /** Cut the main subject out of its background. */
  cutout: z.boolean().default(false),
  blend: z.enum(BLENDS).default('normal'),
  grade: zGrade.default(zGrade.parse({})),
  hidden: z.boolean().default(false),
  locked: z.boolean().default(false),
});
export type Overlay = z.infer<typeof zOverlay>;

export const zAudio = z.object({
  id: z.string(),
  assetId: z.string(),
  kind: z.enum(['music', 'voiceover', 'sfx', 'extracted']),
  start: z.number().min(0),
  offset: z.number().min(0).default(0),
  duration: z.number().min(0.05),
  volume: z.number().min(0).max(3).default(1),
  fadeIn: z.number().min(0).default(0),
  fadeOut: z.number().min(0).default(0),
  loop: z.boolean().default(false),
  /** Lower this track automatically while someone is speaking. */
  duck: z.boolean().default(false),
  denoise: z.boolean().default(false),
  /** Voice clean-up: rumble, noise and hiss out, clarity and even level in. */
  enhance: z.boolean().default(false),
  keys: zKeys.default({}),
  locked: z.boolean().default(false),
  label: z.string().default(''),
});
export type AudioItem = z.infer<typeof zAudio>;

export const zCue = z.object({
  id: z.string(),
  /** Source-anchored cues follow their clip when it is moved or trimmed. null = fixed on the timeline. */
  assetId: z.string().nullable(),
  start: z.number().min(0),
  end: z.number().min(0),
  text: z.string().max(300),
  words: z.array(z.object({ t: z.string(), s: z.number(), e: z.number() })).default([]),
});
export type Cue = z.infer<typeof zCue>;

export const zSubtitles = z.object({
  enabled: z.boolean().default(false),
  style: z.enum(SUBTITLE_STYLES).default('classic'),
  font: z.enum(FONTS).default('Inter'),
  size: z.number().min(0.01).max(0.2).default(0.05),
  color: z.string().default('#ffffff'),
  accent: z.string().default('#ffd60a'),
  y: z.number().min(0).max(1).default(0.85),
  uppercase: z.boolean().default(false),
  /** Longest line, in words, when lines are built from speech. */
  maxWords: z.number().int().min(1).max(14).default(7),
  cues: z.array(zCue).default([]),
});
export type Subtitles = z.infer<typeof zSubtitles>;

export const EFFECTS = ['dust', 'snow', 'rain', 'embers', 'sparks', 'confetti', 'bokeh', 'light_leak', 'lens_flare', 'light_sweep', 'glow', 'flash', 'progress_bar'] as const;
/** Drawn particles and light, above the footage and layers and below the titles. */
export const zEffect = z.object({
  id: z.string(),
  type: z.enum(EFFECTS),
  start: z.number().min(0),
  duration: z.number().min(0.1),
  /** How much of it: number of particles, or brightness of light. */
  amount: z.number().min(0).max(1).default(0.5),
  size: z.number().min(0.1).max(3).default(1),
  speed: z.number().min(0.1).max(4).default(1),
  /** null uses the natural colour of the effect. */
  color: z.string().nullable().default(null),
  /** Where it comes from, for sparks, flares and glows; the height of a progress bar. */
  x: z.number().min(-1).max(2).default(0.5),
  y: z.number().min(-1).max(2).default(0.5),
  hidden: z.boolean().default(false),
  locked: z.boolean().default(false),
});
export type EffectItem = z.infer<typeof zEffect>;

export const zTimeline = z.object({
  width: z.number().int().min(64).max(4096),
  height: z.number().int().min(64).max(4096),
  fps: z.number().min(10).max(60),
  clips: z.array(zClip).default([]),
  texts: z.array(zText).default([]),
  overlays: z.array(zOverlay).default([]),
  effects: z.array(zEffect).default([]),
  audio: z.array(zAudio).default([]),
  subtitles: zSubtitles,
  letterbox: z.number().min(0).max(0.3).default(0),
  masterVolume: z.number().min(0).max(2).default(1),
  fadeIn: z.number().min(0).max(5).default(0),
  fadeOut: z.number().min(0).max(5).default(0),
  styleId: z.string().nullable().default(null),
});
export type Timeline = z.infer<typeof zTimeline>;

export const FORMATS = {
  reel: { label: 'Instagram Reel', ratio: '9:16', width: 1080, height: 1920 },
  post: { label: 'Instagram Post', ratio: '1:1', width: 1080, height: 1080 },
  youtube: { label: 'YouTube', ratio: '16:9', width: 1920, height: 1080 },
  shorts: { label: 'YouTube Shorts', ratio: '9:16', width: 1080, height: 1920 },
  facebook: { label: 'Facebook', ratio: '4:5', width: 1080, height: 1350 },
} as const;
export type FormatId = keyof typeof FORMATS;

export const DEFAULT_GRADE: Grade = zGrade.parse({});

export function emptyTimeline(width = 1920, height = 1080, fps = 30): Timeline {
  return zTimeline.parse({ width, height, fps, subtitles: {} });
}
let counter = 0;
export function uid(prefix: string): string {
  counter = (counter + 1) % 1296;
  return `${prefix}_${(Math.random().toString(36) + '00000').slice(2, 7)}${counter.toString(36).padStart(2, '0')}`;
}
export function makeClip(p: Partial<Clip> & Pick<Clip, 'kind' | 'assetId' | 'start' | 'end'>): Clip {
  return zClip.parse({ id: uid('clip'), grade: {}, ...p });
}
