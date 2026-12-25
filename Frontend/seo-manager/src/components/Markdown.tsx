import type { ReactNode } from 'react';
/** Shows the small part of Markdown Claude uses. Everything becomes React elements, so no HTML from a model can run. */
const inline = (s: string): ReactNode[] => s.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g).map((p, i) => { const a = /^\[([^\]]+)\]\((https?:[^)\s]+)\)$/.exec(p); return a ? <a key={i} href={a[2]} target="_blank" rel="noreferrer" className="text-accent underline">{a[1]}</a> : p.startsWith('**') && p.endsWith('**') && p.length > 4 ? <b key={i} className="font-semibold">{p.slice(2, -2)}</b> : p.startsWith('`') && p.endsWith('`') && p.length > 2 ? <code key={i} className="bg-sunk rounded px-1">{p.slice(1, -1)}</code> : p; });
const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
export function Markdown({ text }: { text: string }) {
  const out: ReactNode[] = [], lines = text.split('\n'); let i = 0;
  while (i < lines.length) {
    const l = lines[i], k = out.length;
    if (!l.trim()) { i++; continue; }
    if (/^#{1,4}\s/.test(l)) { out.push(<h3 key={k}>{inline(l.replace(/^#+\s/, ''))}</h3>); i++; continue; }
    if (l.trim().startsWith('|') && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? '') && lines[i + 1].includes('-')) { const head = cells(l), rows: string[][] = []; i += 2; while (lines[i]?.trim().startsWith('|')) rows.push(cells(lines[i++])); out.push(<div key={k} className="overflow-x-auto"><table className="text-[13px] border-collapse"><thead><tr>{head.map((h, j) => <th key={j} className="text-left font-semibold px-2 py-1.5 border-b border-line whitespace-nowrap">{inline(h)}</th>)}</tr></thead><tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, j) => <td key={j} className="px-2 py-1.5 border-b border-line">{inline(c)}</td>)}</tr>)}</tbody></table></div>); continue; }
    const list = /^\s*([-*]|\d+[.)])\s+/;
    if (list.test(l)) { const n = /^\s*\d/.test(l), items: string[] = []; while (i < lines.length && list.test(lines[i])) items.push(lines[i++].replace(list, '')); const T = n ? 'ol' : 'ul'; out.push(<T key={k} className={`${n ? 'list-decimal' : 'list-disc'} pl-5 space-y-1`}>{items.map((x, j) => <li key={j}>{inline(x)}</li>)}</T>); continue; }
    const para: string[] = [l]; i++; while (i < lines.length && lines[i].trim() && !list.test(lines[i]) && !/^#{1,4}\s/.test(lines[i]) && !lines[i].trim().startsWith('|')) para.push(lines[i++]); out.push(<p key={k}>{para.map((x, j) => <span key={j}>{j > 0 && <br />}{inline(x)}</span>)}</p>);
  }
  return <div className="space-y-2.5 break-words">{out}</div>;
}
