import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

export const models = () => ({ primary: process.env.AI_PRIMARY_MODEL || 'claude-opus-5-6', fast: process.env.AI_FAST_MODEL || 'claude-sonnet-5-6' });
export const aiConfigured = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

let client: Anthropic | null = null;
const api = () => {
  if (!aiConfigured()) throw new AIError('The AI assistant needs an Anthropic API key. Add ANTHROPIC_API_KEY to the .env file and restart the app.');
  return (client ??= new Anthropic({ maxRetries: 3, timeout: 5 * 60_000 }));
};
/** Carries a message that can be shown to the person using the app. */
export class AIError extends Error { constructor(m: string, readonly detail = '') { super(m); this.name = 'AIError'; } }

export function friendly(e: unknown): Error {
  if (e instanceof AIError || (e as Error)?.name === 'CancelledError') return e as Error;
  const d = e instanceof Error ? e.message : String(e);
  if (e instanceof Anthropic.APIUserAbortError) return Object.assign(new Error('Cancelled'), { name: 'CancelledError' });
  if (e instanceof Anthropic.AuthenticationError) return new AIError('Anthropic did not accept the API key. Check ANTHROPIC_API_KEY in the .env file.', d);
  if (e instanceof Anthropic.PermissionDeniedError) return new AIError('This API key is not allowed to use the selected model.', d);
  if (e instanceof Anthropic.NotFoundError) return new AIError('The AI model named in the .env file is not available to this account.', d);
  if (e instanceof Anthropic.RateLimitError) return new AIError('The AI service is limiting requests right now. Wait a minute and try again.', d);
  if (e instanceof Anthropic.APIConnectionError) return new AIError('The AI service could not be reached. Check the internet connection.', d);
  if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(d)) return new AIError('The Anthropic account has run out of credit. Add credit in the Claude Console.', d);
  if (e instanceof Anthropic.InternalServerError) return new AIError('The AI service is busy. Try again in a moment.', d);
  return new AIError('The AI assistant could not finish this request.', d);
}

type Effort = 'low' | 'medium' | 'high';
interface Common { model: string; system: string; effort: Effort; signal?: AbortSignal; onUsage?: (u: Usage) => void }
export interface Usage { model: string; input: number; output: number; cached: number }
// If a safety classifier declines a harmless edit, the API retries it on a suitable model by itself.
const safety = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as const;

const note = (o: Common, m: Anthropic.Beta.Messages.BetaMessage) => o.onUsage?.({ model: m.model, input: m.usage.input_tokens + (m.usage.cache_creation_input_tokens ?? 0), output: m.usage.output_tokens, cached: m.usage.cache_read_input_tokens ?? 0 });
function stopped(reason: string | null): never {
  if (reason === 'refusal') throw new AIError('The AI assistant declined this request. Try wording it differently.');
  if (reason === 'max_tokens') throw new AIError('The answer was too long to finish. Try a smaller request.');
  throw new AIError('The AI assistant stopped before finishing. Try again.', `stop_reason ${reason}`);
}

/** One request whose answer must match `schema`. */
export async function structured<S extends z.ZodType>(o: Common & { schema: S; content: Anthropic.Beta.Messages.BetaContentBlockParam[] | string }): Promise<z.infer<S>> {
  for (let attempt = 0; ; attempt++) {
    try {
      const m = await api().beta.messages.stream({ model: o.model, max_tokens: 16000, system: o.system, messages: [{ role: 'user', content: o.content }], output_config: { effort: o.effort, format: zodOutputFormat(o.schema) as any }, ...safety } as any, { signal: o.signal }).finalMessage();
      note(o, m);
      if (m.stop_reason !== 'end_turn') { if ((m.stop_reason as string) === 'schema_enforcement_failed' && attempt < 2) continue; stopped(m.stop_reason); }
      const text = m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
      const parsed = o.schema.safeParse(JSON.parse(text));
      if (parsed.success) return parsed.data;
      if (attempt >= 2) throw new AIError('The AI assistant gave an unusable answer. Try again.', parsed.error.message);
    } catch (e) {
      if (e instanceof SyntaxError && attempt < 2) continue;
      throw friendly(e);
    }
  }
}

export interface Tool { name: string; description: string; schema: z.ZodType; run: (input: unknown) => Promise<string> | string }
/** Let the model work with tools until it has finished. Returns its closing words. */
export async function toolLoop(o: Common & { prompt: string; tools: Tool[]; maxTurns?: number }): Promise<string> {
  const tools = o.tools.map((t) => { const { $schema: _s, ...input_schema } = z.toJSONSchema(t.schema, { io: 'input' }) as any; return { name: t.name, description: t.description, input_schema }; });
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{ role: 'user', content: o.prompt }];
  try {
    for (let turn = 0; turn < (o.maxTurns ?? 16); turn++) {
      const m = await api().beta.messages.stream({ model: o.model, max_tokens: 16000, system: o.system, tools, messages, cache_control: { type: 'ephemeral' }, output_config: { effort: o.effort }, ...safety } as any, { signal: o.signal }).finalMessage();
      note(o, m);
      messages.push({ role: 'assistant', content: m.content as any });
      if (m.stop_reason === 'end_turn') return m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();
      if (m.stop_reason !== 'tool_use') stopped(m.stop_reason);
      const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
      // In order, one at a time: each edit builds on the one before.
      for (const b of m.content) {
        if (b.type !== 'tool_use') continue;
        const t = o.tools.find((x) => x.name === b.name);
        try { if (!t) throw new Error(`There is no tool named ${b.name}.`); results.push({ type: 'tool_result', tool_use_id: b.id, content: await t.run(b.input) }); }
        catch (e) { if ((e as Error).name === 'CancelledError') throw e; results.push({ type: 'tool_result', tool_use_id: b.id, is_error: true, content: (e as Error).message }); }
      }
      messages.push({ role: 'user', content: results });
    }
    return '';
  } catch (e) { throw friendly(e); }
}
