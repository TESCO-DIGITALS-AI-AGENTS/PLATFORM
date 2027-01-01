import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { InstagramAccount } from '../../components/InstagramAccount';
import { Card, Note, Page } from '../../components/ui';

export default function Setup() {
  const [q, setQ] = useSearchParams(), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { const r = q.get('instagram'); if (r) { setNotice({ ok: r === 'connected', text: r === 'connected' ? 'Instagram is connected. Bring in your posts below.' : q.get('message') ?? 'Connecting Instagram failed.' }); setQ({}, { replace: true }); } }, [q, setQ]);
  return <Page title="Instagram Setup" note="Connect your own account, so the skills can learn from your real results.">
    {notice && <Note tone={notice.ok ? 'good' : 'bad'}>{notice.text}</Note>}
    <InstagramAccount />
    <Card title="What this connection does"><ul className="list-disc pl-5 space-y-1"><li>Reads your latest 50 posts and their views, reach, likes, comments, saves and shares, when you press the button.</li><li>Never posts, comments, follows or sends messages. You copy approved texts and post them yourself.</li><li>Does not include Stories.</li></ul></Card>
  </Page>;
}
