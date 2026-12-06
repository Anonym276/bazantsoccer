'use client';
import { KitSvg } from '@/components/kit-svg';
import { useId } from 'react';
import { STADIUMS, type Reward } from '@/lib/cosmetics';
import { ballItem, bootItem, kitItem, bgItem, crestSymbol } from '@/lib/catalog';

/** Vizuály odměn: skutečný míč / kopačky / dres v přesné barvě, fotka stadionu, mince — ne ikonky. */
const pent = (cx: number, cy: number, r: number, rot: number) =>
  Array.from({ length: 5 }).map((_, i) => { const t = ((i * 72 + rot) * Math.PI) / 180; return `${(cx + r * Math.sin(t)).toFixed(1)},${(cy - r * Math.cos(t)).toFixed(1)}`; }).join(' ');

export function BallArt({ id = 'classic', className }: { id?: string; className?: string }) {
  const u = useId().replace(/:/g, ''); const st = ballItem(id);
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <defs>
        <radialGradient id={`b${u}`} cx=".35" cy=".3" r=".85"><stop offset="0" stopColor="#fff" /><stop offset=".5" stopColor={st.base} /><stop offset="1" stopColor="#6d7480" /></radialGradient>
        <radialGradient id={`h${u}`} cx=".3" cy=".25" r=".3"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        <clipPath id={`c${u}`}><circle cx="50" cy="50" r="46" /></clipPath>
      </defs>
      <ellipse cx="52" cy="95" rx="34" ry="4" fill="#000" opacity=".35" />
      <circle cx="50" cy="50" r="46" fill={`url(#b${u})`} />
      <g clipPath={`url(#c${u})`} fill={st.accent} stroke={st.accent} strokeWidth="1.2" strokeLinejoin="round">
        <polygon points={pent(50, 50, 13, 0)} /><polygon points={pent(50, 4, 12, 36)} /><polygon points={pent(96, 38, 12, 72)} /><polygon points={pent(78, 94, 12, 0)} /><polygon points={pent(22, 94, 12, 0)} /><polygon points={pent(4, 38, 12, 72)} />
        <g fill="none" strokeWidth="1.1" opacity=".7"><path d="M50 37 L50 16 M61 44 L84 38 M57 62 L70 84 M43 62 L30 84 M39 44 L16 38" /></g>
      </g>
      <circle cx="50" cy="50" r="46" fill="none" stroke="#000" strokeOpacity=".25" strokeWidth="1.5" />
      <circle cx="50" cy="50" r="46" fill={`url(#h${u})`} />
    </svg>
  );
}

export function BootArt({ id = 'classic-black', className }: { id?: string; className?: string }) {
  const u = useId().replace(/:/g, ''); const st = bootItem(id);
  return (
    <svg viewBox="0 0 160 90" className={className} aria-hidden>
      <defs>
        <linearGradient id={`m${u}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={st.main} /><stop offset="1" stopColor={st.main} stopOpacity=".72" /></linearGradient>
        <linearGradient id={`g${u}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset=".4" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <linearGradient id={`f${u}`} x1="0" y1="0" x2="1" y2="0"><stop offset=".2" stopColor={st.main} /><stop offset="1" stopColor={st.trim} /></linearGradient>
        <clipPath id={`u${u}`}><path d="M14 58 C14 40 26 36 44 36 L60 20 C66 14 74 12 84 14 L100 18 C112 22 124 36 138 42 C150 47 152 58 148 66 L14 66 Z" /></clipPath>
      </defs>
      <ellipse cx="82" cy="82" rx="66" ry="4" fill="#000" opacity=".3" />
      {/* tkanice + svršek */}
      <path d="M14 58 C14 40 26 36 44 36 L60 20 C66 14 74 12 84 14 L100 18 C112 22 124 36 138 42 C150 47 152 58 148 66 L14 66 Z" fill={`url(#m${u})`} stroke="#000" strokeOpacity=".35" strokeWidth="1.5" />
      <path d="M14 58 C14 40 26 36 44 36 L60 20 C66 14 74 12 84 14 L100 18 C112 22 124 36 138 42 C150 47 152 58 148 66 L14 66 Z" fill={`url(#g${u})`} />
      <g clipPath={`url(#u${u})`}>
        {st.pattern === 'stripe' && <rect x="14" y="40" width="140" height="9" fill={st.trim} transform="rotate(-8 80 44)" />}
        {st.pattern === 'twotone' && <rect x="84" y="0" width="80" height="80" fill={st.trim} />}
        {st.pattern === 'gradient' && <rect x="0" y="0" width="160" height="80" fill={`url(#f${u})`} />}
        {st.pattern === 'camo' && [[30,50,10],[52,40,8],[70,56,9],[92,36,10],[112,50,9],[132,44,8],[44,60,6],[104,28,6],[122,60,7]].map(([x,y,r],i)=><ellipse key={i} cx={x} cy={y} rx={r} ry={r*0.65} fill={st.trim} opacity=".85" />)}
        {st.pattern === 'hex' && Array.from({length:40}).map((_,n)=>{const x=(n%10)*15+(Math.floor(n/10)%2)*7.5+10,y=Math.floor(n/10)*13+18;return <polygon key={n} points={`${x},${y-6} ${x+5.2},${y-3} ${x+5.2},${y+3} ${x},${y+6} ${x-5.2},${y+3} ${x-5.2},${y-3}`} fill="none" stroke={st.trim} strokeWidth="1.6" />;})}
        {st.pattern === 'zebra' && [0,1,2,3,4,5,6].map(i=><path key={i} d={`M${24+i*18} 66 Q${34+i*18} 50 ${22+i*18} 34`} stroke={st.trim} strokeWidth="5" fill="none" strokeLinecap="round" />)}
        {st.pattern === 'flame' && <path d="M14 66 Q26 40 40 56 Q50 30 64 52 Q76 28 90 54 Q104 34 116 56 Q130 42 150 66 Z" fill={st.trim} />}
      </g>
      {/* límec / vlnovka */}
      <path d="M60 20 C66 30 72 34 84 34 C96 34 104 28 100 18" fill="none" stroke={st.trim} strokeWidth="3" strokeLinecap="round" />
      <path d="M48 52 C70 44 100 46 132 56" fill="none" stroke={st.trim} strokeWidth="5" strokeLinecap="round" opacity=".9" />
      {/* tkaničky */}
      {[0, 1, 2, 3].map(i => <line key={i} x1={78 + i * 10} y1={24 + i * 3} x2={86 + i * 10} y2={30 + i * 3} stroke={st.lace || "#fff"} strokeWidth="2.2" strokeLinecap="round" opacity=".95" />)}
      {/* podrážka + kolíky */}
      <path d="M10 66 L152 66 L152 72 C152 75 149 76 146 76 L16 76 C12 76 10 74 10 72 Z" fill={st.sole || "#101114"} stroke="#000" strokeOpacity=".35" strokeWidth="1" />
      <path d="M10 66 L152 66" stroke={st.trim} strokeWidth="2" />
      {[22, 40, 58, 100, 118, 136].map(x => <rect key={x} x={x} y="76" width="6" height="6" rx="1.2" fill="#d9dde3" />)}
    </svg>
  );
}

export function KitArt({ name = 'Classic', className }: { name?: string; className?: string }) {
  const p = kitItem(name);
  return <KitSvg shirt={p.shirt} pattern={p.pattern} c2={p.c2} trim={p.trim} sleeve={p.sleeve} tone={p.tone} collar={p.collar} crest={name === 'wc_cze' ? 'lion' : 'shield'} showShorts={false} compact className={className} />;
}

export function CoinArt({ className, n = 1 }: { className?: string; n?: number }) {
  const u = useId().replace(/:/g, '');
  const stack = n >= 5000 ? 3 : n >= 1000 ? 2 : 0;
  const Face = ({ cx, cy, r }: { cx: number; cy: number; r: number }) => (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#a86a00" />
      <circle cx={cx} cy={cy} r={r - 2.5} fill={`url(#c${u})`} stroke="#7a4f00" strokeWidth="1.2" />
      {Array.from({ length: 28 }).map((_, i) => { const t = (i / 28) * Math.PI * 2; return <line key={i} x1={cx + (r - 2.5) * Math.cos(t)} y1={cy + (r - 2.5) * Math.sin(t)} x2={cx + (r - 6) * Math.cos(t)} y2={cy + (r - 6) * Math.sin(t)} stroke="#b67a00" strokeWidth="1.4" opacity=".7" />; })}
      <circle cx={cx} cy={cy} r={r - 9} fill="none" stroke="#9a6200" strokeWidth="1.6" />
      <circle cx={cx} cy={cy} r={r - 11} fill={`url(#d${u})`} />
      <text x={cx} y={cy + r * 0.3} textAnchor="middle" fontSize={r * 0.85} fontWeight="900" fill="#8a5600" stroke="#fff3b0" strokeWidth=".6">B</text>
      <path d={`M${cx - r * 0.7} ${cy - r * 0.45} A${r * 0.8} ${r * 0.8} 0 0 1 ${cx + r * 0.1} ${cy - r * 0.78}`} stroke="#fff" strokeWidth="2.4" fill="none" opacity=".55" strokeLinecap="round" />
    </g>
  );
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <defs>
        <radialGradient id={`c${u}`} cx=".35" cy=".3" r=".9"><stop offset="0" stopColor="#fff6c0" /><stop offset=".5" stopColor="#f6bd10" /><stop offset="1" stopColor="#b07400" /></radialGradient>
        <radialGradient id={`d${u}`} cx=".4" cy=".35" r=".8"><stop offset="0" stopColor="#ffe27a" /><stop offset="1" stopColor="#e0a000" /></radialGradient>
      </defs>
      <ellipse cx="50" cy="94" rx="36" ry="4" fill="#000" opacity=".35" />
      {stack === 0 && <Face cx={50} cy={50} r={40} />}
      {stack >= 2 && <><Face cx={30} cy={66} r={26} /><Face cx={68} cy={62} r={26} /></>}
      {stack >= 3 && <><Face cx={50} cy={78} r={24} /><Face cx={50} cy={38} r={30} /></>}
      {stack === 2 && <Face cx={50} cy={44} r={30} />}
    </svg>
  );
}

export function RewardVisual({ r, className = 'w-[11vh] h-[11vh]' }: { r: Reward; className?: string }) {
  if (r.kind === 'ball') return <BallArt id={r.id} className={className} />;
  if (r.kind === 'boots') return <BootArt id={r.id} className={className} />;
  if (r.kind === 'kit') return <KitArt name={r.id} className={className} />;
  if (r.kind === 'bg') { const b = bgItem(r.id); return <div className={className + ' rounded-md border border-white/40 shrink-0'} style={{ aspectRatio: '1.3', background: `linear-gradient(135deg,${b.a},${b.b})` }} />; }
  if (r.kind === 'color') return <div className={className + ' rounded-full border-2 border-white/80 shrink-0'} style={{ aspectRatio: '1', background: String(r.id) }} />;
  if (r.kind === 'icon') { const sy = crestSymbol(String(r.id)); return <div className={className + ' flex items-center justify-center'}><svg viewBox="0 0 40 40" className="w-full h-full text-white" dangerouslySetInnerHTML={{ __html: sy.svg }} /></div>; }
  if (r.kind === 'coins') return <CoinArt className={className} n={r.n || 1} />;
  if (r.kind === 'stadium') { const st = STADIUMS[Number(r.id) || 0]; return <div className={className + ' relative overflow-hidden border border-white/40 shrink-0'} style={{ aspectRatio: '1.5', height: 'auto', width: '16vh' }}><img src={st?.img} alt="" className="absolute inset-0 w-full h-full object-cover" /></div>; }
  if (r.kind === 'xp') return <div className={className + ' flex items-center justify-center'}><svg viewBox="0 0 100 100" className="w-full h-full"><polygon points="50,6 62,38 96,40 69,60 79,94 50,74 21,94 31,60 4,40 38,38" fill="#ffd33a" stroke="#a66b00" strokeWidth="3" /></svg></div>;
  return <div className={className + ' flex items-center justify-center'} style={{ fontSize: '8vh' }}>{r.icon}</div>;
}
