import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import { config } from '../config';
import { HttpError } from '../lib/http';

export type B = Anthropic.Beta.Messages.BetaMessageParam;
export type Params = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
let client: Anthropic | null = null;
export const aiReady = () => Boolean(config.claude.key);
export function claude() {
  if (!aiReady()) throw new HttpError(503, 'The Claude API key is not set. Add ANTHROPIC_API_KEY to .env and restart the app.', 'AI_NOT_READY');
  return (client ??= new Anthropic({ apiKey: config.claude.key, baseURL: config.claude.base || 'https://api.anthropic.com' }));
}
export function aiError(e: unknown, model = config.claude.model): Error {
  if (e instanceof HttpError) return e;
  if (e instanceof Anthropic.AuthenticationError) return new HttpError(502, 'Claude did not accept the API key. Check ANTHROPIC_API_KEY in .env.', 'AI_KEY');
  if (e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.NotFoundError) return new HttpError(502, `This Claude API key cannot use the model "${model}". Check ${model === config.claude.model ? 'CLAUDE_MODEL' : 'LINKEDIN_REVIEW_MODELS'} in .env.`, 'AI_MODEL');
  if (e instanceof Anthropic.RateLimitError) return new HttpError(429, 'Claude is receiving too many requests right now. Wait a minute and try again.', 'AI_RATE');
  if (e instanceof Anthropic.APIConnectionError) return new HttpError(502, 'Claude could not be reached. Check the internet connection.', 'AI_NETWORK');
  if (e instanceof Anthropic.APIError) return new HttpError(502, `Claude could not answer: ${(e.error as any)?.error?.message ?? e.message}`, 'AI_ERROR');
  console.error('[ai]', e); return new HttpError(502, 'Claude\'s answer could not be read. Try again.', 'AI_ERROR');
}
/** Settings shared by every request. If a safety check declines one, the API retries it on another Claude model. */
export const base = () => ({ model: config.claude.model, betas: ['server-side-fallback-2026-07-01'] as string[], fallbacks: 'default' as const });
type Content = string | Anthropic.Beta.Messages.BetaContentBlockParam[];
type Effort = 'low' | 'medium' | 'high';

export async function structured<S extends z.ZodType>(schema: S, o: { system: string; content: Content; effort?: Effort; model?: string }): Promise<z.infer<S>> {
  // Only the schema is passed on. With the SDK's own parser attached, a cut-off answer throws before stop_reason can be checked.
  const f = betaZodOutputFormat(schema), format = { type: f.type, schema: f.schema };
  try {
    for (let attempt = 0; ; attempt++) {
      const r = await claude().beta.messages.stream({ ...base(), ...(o.model ? { model: o.model } : {}), max_tokens: 32_000, system: o.system, messages: [{ role: 'user', content: o.content }], output_config: { effort: o.effort ?? 'medium', format } }).finalMessage();
      if (r.stop_reason === 'refusal') throw new HttpError(422, 'Claude declined this request. Try describing it differently.', 'AI_REFUSED');
      // The API can end a turn without matching the schema. That answer must not be used, but asking again can work.
      const text = r.content.flatMap((b) => (b.type === 'text' ? b.text : [])).join('');
      let json: unknown; try { json = JSON.parse(text); } catch { json = undefined; }
      const ok = r.stop_reason === 'end_turn' ? schema.safeParse(json) : null;
      if (ok?.success) return ok.data;
      if (attempt >= 1) throw new HttpError(502, r.stop_reason === 'max_tokens' ? 'The answer was too long. Ask for less at once.' : 'Claude\'s answer was incomplete. Try again.', 'AI_ERROR');
    }
  } catch (e) { throw aiError(e, o.model); }
}
/** Lets Claude search the public web and returns what it wrote, with the pages it used. */
export async function research(o: { system: string; prompt: string; searches?: number; keep?: number }) {
  try {
    const messages: B[] = [{ role: 'user', content: o.prompt }], sources = new Map<string, string>(); let text = '';
    for (let i = 0; i < 5; i++) {
      const r = await claude().beta.messages.stream({ ...base(), max_tokens: 32_000, system: o.system, messages, output_config: { effort: 'medium' }, tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: o.searches ?? 6 }] }).finalMessage();
      for (const b of r.content) {
        if (b.type === 'text') { text += b.text; for (const c of b.citations ?? []) if (c.type === 'web_search_result_location') sources.set(c.url, c.title ?? c.url); }
        if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const s of b.content) if (sources.size < (o.keep ?? 12)) sources.set(s.url, s.title);
      }
      if (r.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: r.content as any }); continue; }
      if (r.stop_reason === 'refusal') throw new HttpError(422, 'Claude declined this request. Try describing it differently.', 'AI_REFUSED');
      break;
    }
    return { text, sources: [...sources].filter(([u]) => /^https?:/.test(u)).map(([url, title]) => ({ url, title })) };
  } catch (e) { throw aiError(e); }
}
