/** The editing engine is the one the platform uses. There is only one copy of it, in Backend/video-editing. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export * from '../../Backend/video-editing/shared/src/index';
export * from '../../Backend/video-editing/video-engine/src/index';
export { imageData } from '../../Backend/video-editing/video-engine/src/graphics';

export const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENGINE = path.resolve(HOME, '../Backend/video-editing');
export const CACHE = path.join(HOME, '.cache');
export const PROJECTS = process.env.VE_PROJECTS ? path.resolve(process.env.VE_PROJECTS) : path.join(HOME, 'projects');
export const SKILLS = process.env.VE_SKILLS ? path.resolve(process.env.VE_SKILLS) : path.join(HOME, '.claude/skills');
export class UserError extends Error {}
export const stop = (m: string): never => { throw new UserError(m); };
export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'item';
