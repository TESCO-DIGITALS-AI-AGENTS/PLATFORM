export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); this.name = 'HttpError'; }
}
export const bad = (m: string, code?: string) => new HttpError(400, m, code);
export const missing = (m = 'Not found.') => new HttpError(404, m);
