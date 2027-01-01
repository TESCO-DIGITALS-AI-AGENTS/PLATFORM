import { WandSparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Card, Field, Input, Loading, Note, Page, Problem, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/app';
import { useHome, type Voice as V } from '../../lib/instagram';

type F = [keyof V, string, string, boolean, string?];
const GROUPS: [string, string, F[]][] = [
  ['How you sound', 'Every draft copies this.', [['sound', 'How you sound', 'Calm and dry, short sentences', true], ['language', 'Language', 'English, Tamil, Tanglish', false], ['use', 'Words you use', '', true], ['avoid', 'Words you would never say', 'amazing, hustle, guys', true, 'Separate them with commas. The app warns you when one slips in.'], ['emoji', 'Emoji', 'Rarely, one at most', false], ['pace', 'Words a minute on camera', '165', false, 'Used to time your scripts. Most people speak 150 to 200.']]],
  ['Who you are', '', [['name', 'Name', '', false], ['handle', 'Instagram handle', '@yourname', false], ['does', 'What you do', 'One sentence', true], ['audience', 'Who you talk to', 'Factory owners in Tamil Nadu planning a new shed', true], ['sells', 'What you sell', '', true], ['positions', 'What you believe that others in your field may not', 'One on each line', true]]],
  ['Facts and limits', 'The skills never invent facts. Without a number from you, they leave {{your number}} for you to fill in.', [['proof', 'Real numbers and stories you may use', 'Cut quoting time from 5 hours to 20 minutes', true], ['offLimits', 'Never mention', 'Client names, prices, competitors', true]]],
  ['Your call to action', '', [['keyword', 'Keyword people can comment', 'QUOTE', false], ['link', 'Where your bio link goes', '', false], ['keywordSends', 'What the keyword sends them', 'The checklist as a PDF', true]]],
];
export default function Voice() {
  const h = useHome(), { say, fail } = useApp(), [f, set] = useState<V | null>(null), [busy, setBusy] = useState(''), [read, setRead] = useState(false);
  useEffect(() => { if (h.data) set((x) => x ?? h.data!.voice); }, [h.data]);
  if (h.error) return <Page title="Your Voice"><Problem error={h.error} retry={h.reload} /></Page>; if (!f) return <Page title="Your Voice"><Loading /></Page>;
  // Only empty fields are filled, so nothing the person typed is lost.
  const learn = async () => { setBusy('read'); try { const r = await api<Partial<V>>('/instagram/voice/read', { body: { samples: f.samples } }); set({ ...f, ...Object.fromEntries(Object.entries(r).filter(([k, v]) => v && !f[k as keyof V]?.trim())) }); setRead(true); } catch (e) { fail(e); } finally { setBusy(''); } };
  return <Page title="Your Voice" note="All thirteen skills read this before they write."><form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); setBusy('save'); try { set(await api('/instagram/voice', { method: 'PUT', body: f })); setRead(false); say('Saved. Every skill uses it from now on.'); } catch (x) { fail(x); } finally { setBusy(''); } }}>
    <Card title="Start with your own words" note="Paste two or three captions or scripts you wrote yourself. The skills copy the tone, not the content."><div className="space-y-3"><Textarea aria-label="Your own captions or scripts" rows={8} maxLength={12000} value={f.samples} onChange={(e) => set({ ...f, samples: e.target.value })} /><Button type="button" busy={busy === 'read'} disabled={f.samples.trim().length < 80} onClick={learn}><WandSparkles size={15} />Fill in my voice from these</Button>{read && <Note tone="good">The empty fields below are filled in. Read them, change what is wrong, then save.</Note>}</div></Card>
    {GROUPS.map(([title, note, fields]) => <Card key={title} title={title} note={note || undefined}><div className="grid md:grid-cols-2 gap-4">{fields.map(([k, label, ph, big, hint]) => <Field key={k} label={label} hint={hint}>{big ? <Textarea value={f[k]} placeholder={ph} onChange={(e) => set({ ...f, [k]: e.target.value })} /> : <Input value={f[k]} placeholder={ph} onChange={(e) => set({ ...f, [k]: e.target.value })} />}</Field>)}</div></Card>)}
    <Button type="submit" kind="primary" busy={busy === 'save'}>Save my voice</Button></form>
    <Card title="What this app will not do"><ul className="list-disc pl-5 space-y-1"><li>Post, comment, follow or send messages on Instagram. You copy approved texts and post them yourself.</li><li>Ask for your Instagram password, or collect other people's posts from Instagram.</li><li>Promise views. The scores find weak drafts, they cannot predict what goes viral.</li></ul></Card>
  </Page>;
}
