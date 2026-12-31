import { z } from 'zod';
import { bad } from './http';

export const parse = <S extends z.ZodType>(s: S, v: unknown): z.infer<S> => { const r = s.safeParse(v); if (!r.success) throw bad(r.error.issues.map((i) => `${i.path.join('.') || 'Request'}: ${i.message}`).join('; ')); return r.data; };
export const address = (raw: string) => (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
