/** Confirms the API key and both models work, without ever printing the key. */
import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';
const k = process.env.ANTHROPIC_API_KEY ?? '';
console.log('key present:', k.length > 20, '| looks like an API key:', k.startsWith('sk-ant-api'));
try {
  const c = new Anthropic();
  for (const m of [process.env.AI_PRIMARY_MODEL!, process.env.AI_FAST_MODEL!]) console.log((await c.models.retrieve(m)).id, 'available');
  const r = await c.messages.create({ model: process.env.AI_FAST_MODEL!, max_tokens: 1000, output_config: { effort: 'low' }, messages: [{ role: 'user', content: 'Reply with the word ready.' }] });
  console.log('reply:', r.content.map((b) => (b.type === 'text' ? b.text : '')).join(''), r.stop_reason);
} catch (e) { console.log('ERROR', e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : (e as Error).message); }
