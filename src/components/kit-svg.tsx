'use client';
import { useId } from 'react';
import { WC_TEAMS } from '@/lib/world-cup-data';
import { WC_KITS } from '@/match3d/kits';

/** Realistický dres (SVG, viewBox 0 0 200 270): střih s límcem a manžetami, látková textura, švy,
 *  vzory (pruhy, obruče, kostky, šerpa, půlení, sedlo, žíhání, přechod, šíp, pruhy na ramenou, diagonála),
 *  kraťasy s bočním pruhem a štulpny. Používá se v šatně, kosmetice i odměnách. */
export type KitSvgProps = {
  shirt: string; pants?: string; pattern?: string; c2?: string; trim?: string; socks?: string;
  showShorts?: boolean; number?: string; className?: string; compact?: boolean;
  sleeve?: string; tone?: number; collar?: 'v' | 'crew' | 'polo'; crest?: 'shield' | 'lion';
};

export const SHIRT_PATH = 'M62 18 L36 28 Q20 34 12 52 L30 94 Q36 98 42 94 L54 86 L54 186 Q100 194 146 186 L146 86 L158 94 Q164 98 170 94 L188 52 Q180 34 164 28 L138 18 Q100 44 62 18 Z';

export function KitSvg({ shirt, pants = '#ffffff', pattern = 'plain', c2 = '#ffffff', trim, socks, showShorts = true, number, className, compact, sleeve, tone = 0, collar = 'v', crest = 'shield' }: KitSvgProps) {
  const u = useId().replace(/:/g, '');
  const edge = trim || c2 || '#ffffff';
  const sock = socks || (trim || pants);
  return (
    <svg viewBox={compact ? '0 8 200 192' : '0 0 200 270'} className={className} aria-hidden>
      <defs>
        <pattern id={`t1${u}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><rect width="2.4" height="6" fill="#fff" opacity=".10" /></pattern>
        <pattern id={`t2${u}`} width="12" height="12" patternUnits="userSpaceOnUse"><path d="M6 0 L12 6 L6 12 L0 6 Z" fill="none" stroke="#fff" strokeOpacity=".13" strokeWidth="1.4" /></pattern>
        <pattern id={`t3${u}`} width="20" height="10" patternUnits="userSpaceOnUse"><path d="M0 5 Q5 0 10 5 T20 5" fill="none" stroke="#fff" strokeOpacity=".14" strokeWidth="1.8" /></pattern>
        <clipPath id={`c${u}`}><path d={SHIRT_PATH} /></clipPath>
        <pattern id={`w${u}`} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="3" fill="none" /><rect width="1.1" height="3" fill="#000" opacity=".07" /></pattern>
        <linearGradient id={`g${u}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={shirt} /><stop offset=".25" stopColor={shirt} /><stop offset="1" stopColor={c2} /></linearGradient>
        <linearGradient id={`sh${u}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#000" stopOpacity=".34" /><stop offset=".22" stopColor="#000" stopOpacity=".02" />
          <stop offset=".45" stopColor="#fff" stopOpacity=".16" /><stop offset=".78" stopColor="#000" stopOpacity=".05" /><stop offset="1" stopColor="#000" stopOpacity=".38" />
        </linearGradient>
        <linearGradient id={`hm${u}`} x1="0" y1="0" x2="0" y2="1"><stop offset=".78" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".28" /></linearGradient>
        <radialGradient id={`gl${u}`} cx=".42" cy=".28" r=".7"><stop offset="0" stopColor="#fff" stopOpacity=".22" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
      </defs>

      {showShorts && <g>
        {/* štulpny */}
        <rect x="64" y="232" width="30" height="34" rx="5" fill={sock} />
        <rect x="106" y="232" width="30" height="34" rx="5" fill={sock} />
        <rect x="64" y="238" width="30" height="4" fill={edge} opacity=".9" />
        <rect x="106" y="238" width="30" height="4" fill={edge} opacity=".9" />
        {/* kraťasy */}
        <path d="M54 184 L146 184 L150 232 L104 232 L100 206 L96 232 L50 232 Z" fill={pants} />
        <path d="M54 184 L146 184 L150 232 L104 232 L100 206 L96 232 L50 232 Z" fill={`url(#sh${u})`} />
        <path d="M54 190 L146 190" stroke="#000" strokeOpacity=".25" strokeWidth="1.2" />
        <path d="M52 200 L50 232 M148 200 L150 232" stroke={edge} strokeWidth="4" strokeLinecap="round" opacity=".95" />
        <path d="M100 206 L100 188" stroke="#000" strokeOpacity=".3" strokeWidth="1.4" />
      </g>}

      <g clipPath={`url(#c${u})`}>
        <rect x="0" y="0" width="200" height="200" fill={shirt} />
        {pattern === 'stripes' && [0, 1, 2, 3, 4, 5, 6].map(i => <rect key={i} x={12 + i * 28} y="0" width="14" height="200" fill={c2} />)}
        {pattern === 'hoops' && [0, 1, 2, 3, 4, 5, 6].map(i => <rect key={i} x="0" y={14 + i * 28} width="200" height="14" fill={c2} />)}
        {pattern === 'checker' && Array.from({ length: 15 * 15 }).map((_, n) => { const x = n % 15, y = Math.floor(n / 15); return (x + y) % 2 ? <rect key={n} x={x * 13.4} y={y * 13.4} width="13.4" height="13.4" fill={c2} /> : null; })}
        {pattern === 'sash' && <g><polygon points="40,30 76,30 176,176 140,196" fill={c2} /><polygon points="40,30 76,30 176,176 140,196" fill="none" stroke={edge} strokeWidth="2" opacity=".8" /></g>}
        {pattern === 'halves' && <rect x="100" y="0" width="100" height="200" fill={c2} />}
        {pattern === 'shoulders' && <><rect x="0" y="0" width="200" height="56" fill={c2} /><path d="M0 56 L200 56" stroke={edge} strokeWidth="1.5" opacity=".7" /></>}
        {pattern === 'pinstripes' && Array.from({ length: 28 }).map((_, i) => <rect key={i} x={4 + i * 7} y="0" width="1.4" height="200" fill={c2} opacity=".85" />)}
        {pattern === 'gradient' && <rect x="0" y="0" width="200" height="200" fill={`url(#g${u})`} />}
        {pattern === 'chevron' && <>
          <polyline points="54,92 100,128 146,92" fill="none" stroke={c2} strokeWidth="14" strokeLinejoin="miter" />
          <polyline points="54,122 100,158 146,122" fill="none" stroke={c2} strokeWidth="6" strokeLinejoin="miter" opacity=".9" />
        </>}
        {pattern === 'band' && <><rect x="0" y="92" width="200" height="26" fill={c2} /><rect x="0" y="92" width="200" height="2" fill={edge} opacity=".7" /><rect x="0" y="116" width="200" height="2" fill={edge} opacity=".7" /></>}
        {pattern === 'shoulderstripes' && [0, 1, 2].map(i => <g key={i}><path d={`M${60 - i * 6} ${16 + i * 3} L${14 - i * 1} ${52 + i * 5}`} stroke={c2} strokeWidth="4" strokeLinecap="round" /><path d={`M${140 + i * 6} ${16 + i * 3} L${186 + i * 1} ${52 + i * 5}`} stroke={c2} strokeWidth="4" strokeLinecap="round" /></g>)}
        {pattern === 'diagonal' && Array.from({ length: 10 }).map((_, i) => <polygon key={i} points={`${-40 + i * 34},200 ${-20 + i * 34},200 ${60 + i * 34},0 ${40 + i * 34},0`} fill={c2} />)}
        {sleeve && <><polygon points="62,18 36,28 20,34 12,52 30,94 54,86 54,40" fill={sleeve} /><polygon points="138,18 164,28 180,34 188,52 170,94 146,86 146,40" fill={sleeve} /></>}
        {tone > 0 && <rect width="200" height="200" fill={`url(#t${Math.min(3, tone)}${u})`} />}
        {/* manžety rukávů */}
        <polygon points="12,52 30,94 42,88 24,46" fill={edge} /><polygon points="188,52 170,94 158,88 176,46" fill={edge} />
        <path d="M17 62 L36 90 M183 62 L164 90" stroke="#000" strokeOpacity=".18" strokeWidth="1" />
        {/* látka + stínování */}
        <rect width="200" height="200" fill={`url(#w${u})`} />
        <rect width="200" height="200" fill={`url(#sh${u})`} />
        <rect width="200" height="200" fill={`url(#gl${u})`} />
        <rect width="200" height="200" fill={`url(#hm${u})`} />
        {/* švy */}
        <path d="M54 86 L54 186 M146 86 L146 186" stroke="#000" strokeOpacity=".22" strokeWidth="1.2" />
        <path d="M54 86 L42 94 M146 86 L158 94" stroke="#000" strokeOpacity=".3" strokeWidth="1.2" />
        <path d="M56 178 Q100 186 144 178" stroke="#fff" strokeOpacity=".22" strokeWidth="1" strokeDasharray="3 2" fill="none" />
        {/* vlny / záhyby */}
        <path d="M70 120 Q100 128 130 118" stroke="#000" strokeOpacity=".08" strokeWidth="6" fill="none" />
        <path d="M66 150 Q100 160 134 148" stroke="#fff" strokeOpacity=".07" strokeWidth="6" fill="none" />
        {/* boční panely, lem a lemování ramen */}
        <path d="M54 90 L70 90 L72 186 L54 186 Z M146 90 L130 90 L128 186 L146 186 Z" fill="#000" opacity=".10" />
        <rect x="40" y="178" width="120" height="10" fill={edge} opacity=".9" />
        <path d="M62 19 L36 29 M138 19 L164 29" stroke={edge} strokeWidth="2.4" strokeLinecap="round" opacity=".9" />
        {/* odznak a značka */}
        {crest === 'lion' ? <g>
          <path d="M116 63 h18 v12 q0 9 -9 13 q-9 -4 -9 -13 z" fill="#fff" stroke="#11326e" strokeWidth="1.4" />
          <path d="M118.5 66 h13 v9 q0 6.5 -6.5 9.6 q-6.5 -3.1 -6.5 -9.6 z" fill="#d7141a" />
          <circle cx="125" cy="73" r="4.6" fill="#fff" /><circle cx="125" cy="73.6" r="2.7" fill="#d7141a" />
          <path d="M121.6 69.6 l1.6 2 M128.4 69.6 l-1.6 2" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M125 76 q-1.6 1.6 -3 .6 M125 76 q1.6 1.6 3 .6" stroke="#fff" strokeWidth="1.1" fill="none" strokeLinecap="round" />
          <path d="M120 80 q5 3.5 10 0" stroke="#fff" strokeWidth="1.2" fill="none" />
        </g> : (() => {
          let hh = 7; for (const ch of String(c2 || '') + String(trim || '') + String(pattern || '')) hh = (hh * 31 + ch.charCodeAt(0)) >>> 0;
          const v = hh % 6; const clip = 'kc' + v + Math.abs(hh % 997);
          return <g>
            <defs><clipPath id={clip}><path d="M119.5 67.5 h11 v8.5 q0 6 -5.5 8.5 q-5.5 -2.5 -5.5 -8.5 z" /></clipPath></defs>
            <path d="M118 66 h14 v10 q0 8 -7 11 q-7 -3 -7 -11 z" fill={edge} stroke="#000" strokeOpacity=".35" strokeWidth=".8" />
            <g clipPath={`url(#${clip})`}>
              <rect x="117" y="66" width="16" height="22" fill={c2 && c2 !== shirt ? c2 : '#143d86'} />
              {v === 0 && <rect x="125" y="66" width="8" height="22" fill={edge} />}
              {v === 1 && <rect x="117" y="73" width="16" height="5.5" fill={edge} />}
              {v === 2 && <path d="M117 82 L133 66 L133 72 L117 88 Z" fill={edge} />}
              {v === 3 && <path d="M117 74 L125 80 L133 74 L133 79 L125 85 L117 79 Z" fill={edge} />}
              {v === 4 && <circle cx="125" cy="76" r="4.2" fill={edge} />}
              {v === 5 && <path d="M120 66 h2.6 v22 h-2.6 Z M127.4 66 h2.6 v22 h-2.6 Z" fill={edge} />}
            </g>
          </g>;
        })()}
        {number && <text x="100" y="146" textAnchor="middle" fontSize="40" fontWeight="900" fontFamily="Oswald,Impact,Arial Black,sans-serif" fill={edge} opacity=".92">{number}</text>}
      </g>

      {/* límec */}
      {collar === 'v' && <>
        <path d="M72 19 Q100 54 128 19 Q100 36 72 19 Z" fill="#12161c" opacity=".78" />
        <path d="M64 18 Q100 56 136 18" fill="none" stroke={edge} strokeWidth="6.5" strokeLinecap="round" />
      </>}
      {collar === 'crew' && <>
        <path d="M70 19 Q100 40 130 19 Q100 32 70 19 Z" fill="#12161c" opacity=".7" />
        <path d="M64 18 Q100 44 136 18" fill="none" stroke={edge} strokeWidth="7" strokeLinecap="round" />
        <path d="M66 20 Q100 46 134 20" fill="none" stroke="#000" strokeOpacity=".2" strokeWidth="1" />
      </>}
      {collar === 'polo' && <>
        <path d="M72 19 Q100 40 128 19 L116 46 L100 36 L84 46 Z" fill="#12161c" opacity=".7" />
        <path d="M62 17 L86 46 L100 34 L114 46 L138 17 Q100 30 62 17 Z" fill={edge} stroke="#000" strokeOpacity=".35" strokeWidth="1" strokeLinejoin="round" />
        <path d="M100 34 L100 62" stroke="#000" strokeOpacity=".35" strokeWidth="1.6" />
        <circle cx="100" cy="46" r="1.6" fill="#000" opacity=".5" /><circle cx="100" cy="55" r="1.6" fill="#000" opacity=".5" />
      </>}
      <path d={SHIRT_PATH} fill="none" stroke="#000" strokeOpacity=".55" strokeWidth="1.6" strokeLinejoin="round" />
      <path d={SHIRT_PATH} fill="none" stroke="#fff" strokeOpacity=".18" strokeWidth=".8" transform="translate(-.6 -.6)" />
    </svg>
  );
}

/** Profesionální dres národního týmu (barvy z world-cup-data + vzor z kits.ts). */
export function NationalKit({ id, number, className, showShorts = true, compact }: { id: string; number?: string; className?: string; showShorts?: boolean; compact?: boolean }) {
  const t = WC_TEAMS.find(x => x.id === id);
  if (!t) return null;
  const k = WC_KITS[id];
  return <KitSvg shirt={t.shirtColor} pants={t.pantsColor} pattern={k?.pattern || 'plain'} c2={k?.c2 || '#ffffff'} trim={k?.trim} sleeve={k?.sleeve} tone={k?.tone} collar={k?.collar} crest={id === 'cze' ? 'lion' : 'shield'} number={number} showShorts={showShorts} compact={compact} className={className} />;
}
