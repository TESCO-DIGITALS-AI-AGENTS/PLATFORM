export type AssetKind = 'video' | 'audio' | 'image';

export interface Scene {
  index: number; start: number; end: number; thumb: string;
  motion: number; sharpness: number; brightness: number; loudness: number;
  score: number;
  /** Why the scene is weak footage, empty when it is usable. */
  flags: ('black' | 'dark' | 'overexposed' | 'blurry' | 'static' | 'shaky' | 'too_short')[];
  highlight: boolean;
  focusX: number; focusY: number;
  description?: string; tags?: string[];
  people?: string[]; objects?: string[]; actions?: string[]; setting?: string;
  /** Why the picture itself is not worth using, such as a finger over the lens. */
  unwanted?: string;
  /** Picture fingerprints, used to spot repeated shots. */
  sig?: string[];
}
export interface Analysis {
  scenes: Scene[];
  samples: { t: number; motion: number; sharpness: number; brightness: number; score: number }[];
  peaks: number[];
  loudness: { integrated: number; peak: number; silent: boolean } | null;
  silences: [number, number][];
  beats: number[]; bpm: number;
  /** Seconds in which someone is speaking. Missing on files analysed before this was added. */
  speech?: [number, number][];
  sprite: { url: string; count: number; width: number; height: number } | null;
}
export interface Transcript { language: string; segments: { start: number; end: number; text: string; words: { t: string; s: number; e: number }[] }[] }

export interface Asset {
  id: string; name: string; kind: AssetKind; role: 'footage' | 'music' | 'sfx' | 'voiceover' | 'logo' | 'image' | 'reference';
  status: 'processing' | 'ready' | 'failed'; error?: string; stage?: string; progress?: number;
  duration: number; width: number; height: number; fps: number; hasAudio: boolean; codec: string; size: number;
  url: string; proxyUrl: string; thumbUrl: string;
  analysis: Analysis | null; transcript: Transcript | null; described: boolean; /** The style guide written from this reference video. */ guideId?: string | null;
  tags: string[]; license: string; builtin: boolean; projectId: string | null; createdAt: string;
}
export interface BrandKit { name: string; tagline: string; primary: string; accent: string; background: string; font: string; logoAssetId: string | null; cardStyle: string }
export const DEFAULT_BRAND: BrandKit = { name: '', tagline: '', primary: '#ffffff', accent: '#d4af37', background: '#0a0a0a', font: 'Montserrat', logoAssetId: null, cardStyle: 'cinematic_reveal' };
