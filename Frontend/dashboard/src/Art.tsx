/** Drawings of what each agent works on. They hold no figures, so nothing here can be taken for a real result.
 *  Yellow marks the one spot where the agent is working. */
const W = (o: number) => ({ fill: '#fff', fillOpacity: o }), YELLOW = '#f5b301';
const WAVE = [7, 12, 20, 14, 26, 18, 9, 15, 24, 30, 19, 11, 16, 27, 21, 10, 6, 13, 22, 28, 17, 12, 25, 19, 8, 14, 23, 29, 16, 11, 20, 26, 13, 7, 18, 24, 15, 9, 21, 27, 12];

const Video = () => <>
  <rect x="136" y="22" width="128" height="74" rx="6" {...W(0.14)} /><path d="M136 82l34-26 24 18 22-14 48 30v0a6 6 0 0 1-6 6H142a6 6 0 0 1-6-6z" {...W(0.2)} /><path d="M193 48.5v21l17-10.5z" fill="#fff" />
  <g stroke="#fff" strokeOpacity=".35">{Array.from({ length: 27 }, (_, i) => <path key={i} d={`M${i * 16 - 8} 112v${i % 4 ? 4 : 8}`} />)}</g>
  <rect x="-10" y="126" width="112" height="26" rx="5" {...W(0.34)} /><rect x="106" y="126" width="74" height="26" rx="5" {...W(0.5)} /><rect x="184" y="126" width="132" height="26" rx="5" {...W(0.34)} /><rect x="320" y="126" width="100" height="26" rx="5" {...W(0.22)} />
  <rect x="52" y="158" width="66" height="14" rx="4" {...W(0.8)} /><rect x="124" y="158" width="46" height="14" rx="4" {...W(0.8)} /><rect x="212" y="158" width="84" height="14" rx="4" {...W(0.8)} />
  <g {...W(0.45)}>{WAVE.map((h, i) => <rect key={i} x={i * 10 - 2} y={194 - h / 2} width="4" height={h} rx="2" />)}</g>
  <g className="art-play"><path d="M200 108v104" stroke={YELLOW} strokeWidth="2.5" /><path d="M193 104h14v7l-7 7-7-7z" fill={YELLOW} /></g>
</>;
const Ad = ({ x, y, tall }: { x: number; y: number; tall?: boolean }) => <g transform={`translate(${x} ${y})`}><rect width="62" height={tall ? 82 : 66} rx="6" fill="#fff" /><rect x="5" y="5" width="52" height={tall ? 46 : 32} rx="3" fill="#1d4ed8" fillOpacity=".24" /><path d={tall ? 'M5 44l16-14 12 9 9-6 15 12v3a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z' : 'M5 31l14-11 13 8 9-5 16 9v2a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z'} fill="#1d4ed8" fillOpacity=".5" /><rect x="5" y={tall ? 57 : 43} width="38" height="5" rx="2.5" fill="#1d4ed8" fillOpacity=".55" /><rect x="5" y={tall ? 67 : 53} width="24" height="5" rx="2.5" fill="#1d4ed8" fillOpacity=".28" /></g>;
const Ads = () => <>
  <g fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth="1.5"><path d="M116 105h16a10 10 0 0 0 10-10V68a10 10 0 0 1 10-10h14M132 105a10 10 0 0 1 10 10v27a10 10 0 0 0 10 10h14M238 58h30M238 152h30M330 58h20M330 152h20" /></g>
  <rect x="28" y="82" width="88" height="46" rx="8" {...W(0.92)} /><rect x="40" y="96" width="50" height="6" rx="3" fill="#1d4ed8" /><rect x="40" y="109" width="32" height="5" rx="2.5" fill="#1d4ed8" fillOpacity=".4" />
  {[40, 134].map((y) => <g key={y}><rect x="166" y={y} width="72" height="36" rx="7" {...W(0.26)} /><rect x="176" y={y + 11} width="42" height="5" rx="2.5" {...W(0.95)} /><rect x="176" y={y + 21} width="26" height="4" rx="2" {...W(0.55)} /></g>)}
  <Ad x={268} y={17} tall /><Ad x={268} y={119} /><g opacity=".55"><Ad x={350} y={25} /><Ad x={350} y={111} tall /></g>
  <g className="art-ok"><circle cx="330" cy="20" r="13" fill={YELLOW} stroke="#1d4ed8" strokeWidth="3" /><path d="M324.5 20.5l4 4 7-8" fill="none" stroke="#14171f" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></g>
</>;
const Seo = () => <>
  <rect x="44" y="24" width="312" height="34" rx="17" fill="#fff" /><g fill="none" stroke="#0f766e" strokeWidth="2.5" strokeLinecap="round"><circle cx="64" cy="40" r="6" /><path d="M68.5 44.5l4.5 4.5" /></g><rect x="84" y="38" width="112" height="6" rx="3" fill="#0f766e" fillOpacity=".55" /><path d="M202 33v16" stroke="#14171f" strokeWidth="1.5" />
  <g className="art-rank"><rect x="44" y="72" width="312" height="50" rx="8" fill="#fff" fillOpacity=".2" /><circle cx="66" cy="97" r="7" fill={YELLOW} /><rect x="86" y="83" width="58" height="4" rx="2" {...W(0.6)} /><rect x="86" y="93" width="154" height="7" rx="3.5" fill="#fff" /><rect x="86" y="107" width="226" height="4" rx="2" {...W(0.6)} /></g>
  {[136, 180].map((y, i) => <g key={y} opacity={i ? 0.6 : 0.85}><circle cx="66" cy={y + 13} r="4.5" {...W(0.45)} /><rect x="86" y={y} width={i ? 72 : 46} height="4" rx="2" {...W(0.35)} /><rect x="86" y={y + 10} width={i ? 118 : 176} height="6" rx="3" {...W(0.6)} /><rect x="86" y={y + 23} width={i ? 246 : 204} height="4" rx="2" {...W(0.35)} /></g>)}
</>;
const DRAW: Record<string, () => React.JSX.Element> = { 'video-editing': Video, 'meta-ads-manager': Ads, 'seo-manager': Seo };
export const Art = ({ id, className }: { id: string; className?: string }) => { const D = DRAW[id]; return <svg viewBox="0 0 400 210" preserveAspectRatio={`${{ 'meta-ads-manager': 'xMax', 'seo-manager': 'xMin' }[id] ?? 'xMid'}YMid slice`} aria-hidden="true" className={className}><D /></svg>; };
