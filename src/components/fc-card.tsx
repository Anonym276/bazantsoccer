"use client";

import { MAX_RANK } from '@/lib/card-model';
import React, { useId } from 'react';
import type { Card } from '@/lib/definitions';
import { STAT_KEYS, STAT_SHORT, getCardStats } from '@/lib/card-model';
import { useClubs } from '@/lib/clubs';
import { applyDynamic } from '@/lib/card-dynamic';
import { resolveTemplate, useCustomTemplates, type CardTemplate, type CardFrame, type CardFx, type LayoutKey, type CardElement, shapePath } from '@/lib/card-templates';

/**
 * Karta ve stylu FC Mobile, celá kreslená z dat (SVG). Vzhled určuje šablona (lib/card-templates.ts),
 * takže nové edice/designy jdou přidat z admin panelu bez nového buildu aplikace.
 * viewBox 200×280 — škáluje se na šířku rodiče (aspect 5:7). Rám a záře se kreslí i mimo siluetu (overflow: visible).
 */
const SHAPES = {
  classic: 'M22 6H178L196 24V232L100 276L4 232V24Z',
  rounded: 'M16 4H184Q196 4 196 16V244Q196 256 184 262L100 276L16 262Q4 256 4 244V16Q4 4 16 4Z',
} as const;
const FONT = "'Oswald','Bebas Neue','Barlow Condensed','Arial Narrow',Impact,sans-serif";
const RANK_COLORS = ['#d9a52e', '#1fbf5a', '#2f7bff', '#a24bff', '#e5252f', '#ff8a1f', '#ff4f8f'];

export interface FcCardProps {
  card: Pick<Card, 'id' | 'name' | 'overall' | 'imageUrl'> & Partial<Card>;
  template?: CardTemplate;
  templates?: Record<string, CardTemplate>;
  /** mini = jen OVR/pozice/foto/jméno/vlajka/klub; full = + 7 statů přímo na kartě */
  variant?: 'mini' | 'full';
  /** úroveň tréninku (0–30) v odznaku dole; při 30 odznak září = čeká rank up */
  level?: number;
  /** rank up (0–5) — určuje barvu odznaku */
  rank?: number;
  animated?: boolean;
  owned?: boolean;
  className?: string;
}

const tf = (t?: { x: number; y: number; s: number; r: number }) => t ? `translate(${t.x} ${t.y}) translate(120 90) rotate(${t.r}) scale(${t.s}) translate(-120 -90)` : undefined;
const rad = (d: number) => (d * Math.PI) / 180;
const leaf = (L: number, w: number) => `M0 0C${w} ${-L * 0.3} ${w * 0.8} ${-L * 0.8} 0 ${-L}C${-w * 0.8} ${-L * 0.8} ${-w} ${-L * 0.3} 0 0Z`;
const star4 = (x: number, y: number, s: number) =>
  `M${x} ${y - s * 2.4}L${x + s * 0.6} ${y - s * 0.6}L${x + s * 2.4} ${y}L${x + s * 0.6} ${y + s * 0.6}L${x} ${y + s * 2.4}L${x - s * 0.6} ${y + s * 0.6}L${x - s * 2.4} ${y}L${x - s * 0.6} ${y - s * 0.6}Z`;
const N = (n: number) => Array.from({ length: n }, (_, i) => i);

/* ============ RÁM (kreslí se za kartou, přesahuje siluetu) ============ */
function FrameBack({ frame, t, id, anim }: { frame: CardFrame; t: CardTemplate; id: string; anim: boolean }) {
  const acc = t.accent || t.border[0];
  const mirror = (g: React.ReactNode) => <><g>{g}</g><g transform="translate(200 0) scale(-1 1)">{g}</g></>;
  switch (frame) {
    case 'wings': {
      const wing = <>
        {N(8).map(i => <path key={`a${i}`} d={leaf(92 - i * 6, 13)} transform={`translate(10 ${204 - i * 17}) rotate(${-38 - i * 9})`} fill={`url(#${id}-wing)`} stroke={t.border[1]} strokeWidth=".6" />)}
        {N(6).map(i => <path key={`b${i}`} d={leaf(60 - i * 5, 9)} transform={`translate(14 ${196 - i * 17}) rotate(${-26 - i * 10})`} fill={acc} opacity=".55" />)}
      </>;
      return mirror(wing);
    }
    case 'gilded': {
      const spikes = N(11).map(i => {
        const y = 224 - i * 17, up = 20 + (i % 3) * 7, out = 9 + (i % 2) * 5 + (i > 6 ? 5 : 0);
        return <polygon key={i} points={`6,${y} ${-out},${y - up} 4,${y - 9}`} fill={`url(#${id}-wing)`} stroke={t.border[1]} strokeWidth=".5" />;
      });
      const tops = <><polygon points="8,40 -16,-4 4,22 14,6 18,30" fill={`url(#${id}-wing)`} stroke={t.border[1]} strokeWidth=".6" /><polygon points="4,70 -20,34 2,50" fill={acc} opacity=".7" /></>;
      return mirror(<>{spikes}{tops}</>);
    }
    case 'blades': {
      const bl = [[[8, 150], [-26, 70], [-8, 50], [12, 118]], [[8, 190], [-30, 118], [-10, 100], [12, 160]], [[8, 228], [-24, 168], [-8, 150], [12, 200]], [[10, 110], [-12, 34], [6, 16], [16, 84]]];
      return mirror(<>{bl.map((pts, i) => <polygon key={i} points={pts.map(q => q.join(',')).join(' ')} fill={`url(#${id}-wing)`} stroke={t.border[1]} strokeWidth=".6" opacity={1 - i * 0.05} />)}</>);
    }
    case 'crystal':
    case 'ice': {
      const sh = [[14, 22, 30], [8, 18, 22], [12, 28, 26], [6, 16, 34], [10, 24, 24], [8, 20, 32], [12, 26, 22], [6, 18, 28], [10, 22, 24]];
      const g = <>
        {sh.map(([w, l, h], i) => {
          const y = 36 + i * 24; const x = 6;
          return <polygon key={i} points={`${x},${y + w} ${x - l},${y - 4 - (i % 3) * 4} ${x + 1},${y - w}`} fill={`url(#${id}-cry)`} stroke="#fff" strokeOpacity=".55" strokeWidth=".7" />;
        })}
        {[[26, 8, -10], [60, 4, -16], [92, 2, -20]].map(([x, y, h], i) => <polygon key={`t${i}`} points={`${x - 9},${y + 8} ${x - 3},${y + h} ${x + 9},${y + 8}`} fill={`url(#${id}-cry)`} stroke="#fff" strokeOpacity=".5" strokeWidth=".7" />)}
      </>;
      return mirror(g);
    }
    case 'laurel': {
      const row = (n: number, k: number, sc: number, dx: number, fill: string, op: number) => N(n).map(i => {
        const tt = i / (n - 1); const x = 8 - Math.sin(tt * Math.PI) * 11 + dx; const y = 252 - tt * 178;
        return <path key={`${k}${i}`} d={leaf((30 - tt * 8) * sc, 8.5 * sc)} transform={`translate(${x} ${y}) rotate(${-50 - tt * 36 + k * 14})`} fill={fill} stroke={t.border[1]} strokeWidth=".55" opacity={op} />;
      });
      return mirror(<>
        {row(20, 0, 1, 4, `url(#${id}-bd)`, 1)}
        {row(20, 1, .72, 9, t.border[0], .75)}
        {row(20, 2, .42, 12, '#fff', .35)}
        {N(7).map(i => <circle key={`b${i}`} cx={9 - Math.sin((i / 6) * Math.PI) * 11} cy={246 - i * 25} r="2.1" fill={t.border[0]} stroke={t.border[1]} strokeWidth=".5" />)}
      </>);
    }
    case 'flames': {
      const fl = (x: number, h: number, d: number, i: number) => (
        <g key={i} transform={`translate(${x} 250)`}>
          <path d={`M0 0C-10 -${h * 0.3} -8 -${h * 0.6} 0 -${h}C6 -${h * 0.6} 12 -${h * 0.3} 0 0Z`} fill={`url(#${id}-fire)`}>
            {anim && <animateTransform attributeName="transform" type="scale" values="1 1;1.08 1.22;0.95 0.9;1 1" dur={`${1.1 + d}s`} repeatCount="indefinite" additive="sum" />}
          </path>
        </g>);
      return mirror(<>{[[6, 70, 0], [16, 96, 0.2], [26, 60, 0.4], [34, 80, 0.15]].map(([x, h, d], i) => fl(x, h, d, i))}</>);
    }
    default: return null;
  }
}

/* ============ RÁM (kreslí se přes kartu: ozdoby, rohy, techno linky) ============ */
function FrameFront({ frame, t, anim, id }: { frame: CardFrame; t: CardTemplate; anim: boolean; id: string }) {
  const acc = t.accent || t.border[0];
  switch (frame) {
    case 'ornate': return (
      <g fill="none" stroke={acc} strokeLinecap="round">
        <path d="M30 14H170" strokeWidth=".8" opacity=".5" />
        <g strokeWidth="1.6">
          <path d="M14 40Q14 18 36 16M36 16Q26 22 26 30" /><path d="M186 40Q186 18 164 16M164 16Q174 22 174 30" />
          <path d="M12 220Q14 236 30 242M30 242Q24 234 26 226" /><path d="M188 220Q186 236 170 242M170 242Q176 234 174 226" />
        </g>
        <g fill={acc} stroke="none"><circle cx="36" cy="16" r="2" /><circle cx="164" cy="16" r="2" /><circle cx="30" cy="242" r="1.8" /><circle cx="170" cy="242" r="1.8" />
          <path d="M100 6L106 12L100 18L94 12Z" /></g>
      </g>);
    case 'tech': return (
      <g fill="none" stroke={acc} strokeWidth="1.8" strokeLinecap="square">
        <path d="M10 48V22L24 10H48" /><path d="M190 48V22L176 10H152" />
        <path d="M8 200V228L40 252" /><path d="M192 200V228L160 252" />
        <path d="M60 272L100 268L140 272" strokeWidth="1.2" />
        {anim && t.fx?.includes('pulse') ? <animate attributeName="opacity" values=".55;1;.55" dur="2.2s" repeatCount="indefinite" /> : null}
      </g>);
    case 'laurel': return (
      <g opacity=".95"><circle cx="100" cy="269" r="7" fill={t.border[0]} stroke={t.border[1]} strokeWidth="1.2" /><circle cx="100" cy="269" r="4.2" fill="none" stroke={t.border[1]} strokeWidth=".8" /><path d={star4(100, 269, 3)} fill={t.border[1]} /></g>);
    case 'crystal':
    case 'ice': return <g fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth=".9"><path d="M100 12L108 24L100 36L92 24Z" /></g>;
    default: return null;
  }
}


/* ============ ZÁSTUPNÝ HRÁČ (když karta nemá fotku) ============ */
const SKINS = ['#f3cfae', '#e2b088', '#c68a5c', '#9a6040', '#6e4430'];
const HAIRS = ['#1c1410', '#3a2414', '#6a4524', '#b88a3a', '#8a2a1a', '#d8d0c0'];
const KITS: [string, string][] = [['#d62828', '#fff'], ['#1d4ed8', '#fff'], ['#f4f4f4', '#1d4ed8'], ['#111827', '#f59e0b'], ['#15803d', '#fde047'], ['#7c2d92', '#fff'], ['#f97316', '#111827'], ['#0ea5e9', '#fff']];
function Placeholder({ seed, h }: { seed: string; h: number }) {
  const n = [...seed].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const skin = SKINS[n % SKINS.length], hair = HAIRS[(n >>> 3) % HAIRS.length], [k1, k2] = KITS[(n >>> 5) % KITS.length];
  const style = (n >>> 8) % 4, stripes = (n >>> 10) % 3;
  const cx = 120, top = 18;
  const dark = 'url(#ph-shade)';
  return <g>
    <defs>
      <linearGradient id="ph-shade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#000" stopOpacity=".28" /><stop offset=".45" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".22" /></linearGradient>
    </defs>
    {/* tělo / dres */}
    <path d={`M${cx - 66} ${h + 20}C${cx - 62} ${top + 112} ${cx - 40} ${top + 98} ${cx - 16} ${top + 92}L${cx + 16} ${top + 92}C${cx + 40} ${top + 98} ${cx + 62} ${top + 112} ${cx + 66} ${h + 20}Z`} fill={k1} />
    {stripes === 1 && N(4).map(i => <rect key={i} x={cx - 56 + i * 28} y={top + 96} width="12" height={h} fill={k2} opacity=".9" transform={`skewX(0)`} />)}
    {stripes === 2 && <path d={`M${cx - 70} ${top + 128}H${cx + 70}V${top + 142}H${cx - 70}Z`} fill={k2} />}
    <path d={`M${cx - 66} ${h + 20}C${cx - 62} ${top + 112} ${cx - 40} ${top + 98} ${cx - 16} ${top + 92}L${cx + 16} ${top + 92}C${cx + 40} ${top + 98} ${cx + 62} ${top + 112} ${cx + 66} ${h + 20}Z`} fill={dark} />
    {/* krk */}
    <path d={`M${cx - 13} ${top + 70}H${cx + 13}V${top + 96}Q${cx} ${top + 108} ${cx - 13} ${top + 96}Z`} fill={skin} />
    <path d={`M${cx - 13} ${top + 70}H${cx + 13}V${top + 84}Q${cx} ${top + 92} ${cx - 13} ${top + 84}Z`} fill="#000" opacity=".22" />
    {/* límec dresu */}
    <path d={`M${cx - 20} ${top + 92}Q${cx} ${top + 116} ${cx + 20} ${top + 92}L${cx + 16} ${top + 88}Q${cx} ${top + 104} ${cx - 16} ${top + 88}Z`} fill={k2} />
    {/* uši + hlava */}
    <ellipse cx={cx - 27} cy={top + 52} rx="5" ry="9" fill={skin} /><ellipse cx={cx + 27} cy={top + 52} rx="5" ry="9" fill={skin} />
    <path d={`M${cx - 26} ${top + 36}C${cx - 26} ${top + 4} ${cx + 26} ${top + 4} ${cx + 26} ${top + 36}L${cx + 25} ${top + 58}C${cx + 22} ${top + 78} ${cx + 8} ${top + 84} ${cx} ${top + 84}C${cx - 8} ${top + 84} ${cx - 22} ${top + 78} ${cx - 25} ${top + 58}Z`} fill={skin} />
    <path d={`M${cx - 26} ${top + 36}C${cx - 26} ${top + 4} ${cx + 26} ${top + 4} ${cx + 26} ${top + 36}L${cx + 25} ${top + 58}C${cx + 22} ${top + 78} ${cx + 8} ${top + 84} ${cx} ${top + 84}C${cx - 8} ${top + 84} ${cx - 22} ${top + 78} ${cx - 25} ${top + 58}Z`} fill={dark} />
    {/* obličej */}
    <path d={`M${cx - 15} ${top + 40}Q${cx - 9} ${top + 37} ${cx - 4} ${top + 40}`} stroke="#000" strokeOpacity=".55" strokeWidth="2" fill="none" strokeLinecap="round" />
    <path d={`M${cx + 4} ${top + 40}Q${cx + 9} ${top + 37} ${cx + 15} ${top + 40}`} stroke="#000" strokeOpacity=".55" strokeWidth="2" fill="none" strokeLinecap="round" />
    <ellipse cx={cx - 9} cy={top + 46} rx="3" ry="2.2" fill="#1a1410" /><ellipse cx={cx + 9} cy={top + 46} rx="3" ry="2.2" fill="#1a1410" />
    <path d={`M${cx} ${top + 48}L${cx - 3} ${top + 60}H${cx + 3}`} stroke="#000" strokeOpacity=".25" strokeWidth="1.4" fill="none" />
    <path d={`M${cx - 8} ${top + 69}Q${cx} ${top + 74} ${cx + 8} ${top + 69}`} stroke="#7a2a2a" strokeWidth="2" fill="none" strokeLinecap="round" />
    {/* vlasy */}
    {style === 0 && <path d={`M${cx - 28} ${top + 38}C${cx - 32} ${top - 2} ${cx + 32} ${top - 2} ${cx + 28} ${top + 38}C${cx + 24} ${top + 20} ${cx - 24} ${top + 20} ${cx - 28} ${top + 38}Z`} fill={hair} />}
    {style === 1 && <g fill={hair}>{N(9).map(i => <circle key={i} cx={cx - 24 + i * 6} cy={top + 14 + Math.abs(i - 4) * 2.2} r="8" />)}<path d={`M${cx - 27} ${top + 36}C${cx - 24} ${top + 22} ${cx + 24} ${top + 22} ${cx + 27} ${top + 36}L${cx + 22} ${top + 24}H${cx - 22}Z`} /></g>}
    {style === 2 && <path d={`M${cx - 27} ${top + 32}C${cx - 28} ${top + 4} ${cx + 28} ${top + 4} ${cx + 27} ${top + 32}C${cx + 20} ${top + 18} ${cx - 20} ${top + 18} ${cx - 27} ${top + 32}Z`} fill={hair} opacity=".85" />}
    {style === 3 && <g fill={hair}><path d={`M${cx - 28} ${top + 40}C${cx - 34} ${top - 4} ${cx + 34} ${top - 4} ${cx + 28} ${top + 40}C${cx + 24} ${top + 18} ${cx - 24} ${top + 18} ${cx - 28} ${top + 40}Z`} /><circle cx={cx} cy={top - 4} r="9" /></g>}
    {/* odlesk */}
    <ellipse cx={cx - 12} cy={top + 22} rx="10" ry="5" fill="#fff" opacity=".12" />
  </g>;
}

/* ============ VZORY POZADÍ ============ */
function Pattern({ t, id }: { t: CardTemplate; id: string }) {
  const c = t.patternColor, o = t.patternOpacity;
  switch (t.pattern) {
    case 'rays': return <g opacity={o} fill={c}>{N(10).map(i => {
      const a0 = -90 + (i - 5) * 18, a1 = a0 + 7, r = 340;
      return <polygon key={i} points={`100,70 ${100 + r * Math.cos(rad(a0))},${70 + r * Math.sin(rad(a0))} ${100 + r * Math.cos(rad(a1))},${70 + r * Math.sin(rad(a1))}`} />; })}</g>;
    case 'diagonal': return <rect width="200" height="280" fill={`url(#${id}-diag)`} opacity={o} />;
    case 'hex': return <rect width="200" height="280" fill={`url(#${id}-hex)`} opacity={o} />;
    case 'dots': return <g opacity={o} fill={c}>{N(70).map(i => <circle key={i} cx={(i * 37) % 200} cy={(i * 53) % 280} r={1.6 + (i % 3)} />)}</g>;
    case 'waves': return <g opacity={o} fill="none" stroke={c} strokeWidth="3">{[40, 80, 120, 160, 200, 240].map(y => <path key={y} d={`M-10 ${y}Q25 ${y - 18} 60 ${y}T130 ${y}T210 ${y}`} />)}</g>;
    case 'sparkle': return <g opacity={o} fill={c}>{N(26).map(i => <path key={i} d={star4((i * 71) % 190 + 5, (i * 47) % 270 + 5, 1.2 + (i % 4) * 0.9)} />)}</g>;
    case 'snow': return <g opacity={o} fill={c}>{N(34).map(i => <circle key={i} cx={(i * 61) % 200} cy={(i * 43) % 280} r={0.9 + (i % 4) * 0.8} />)}</g>;
    case 'bats': return <g opacity={o} fill={c}>{[[34, 40, 1], [158, 60, 0.8], [120, 24, 0.6], [24, 150, 0.7], [172, 168, 0.9]].map(([x, y, s], i) =>
      <path key={i} transform={`translate(${x} ${y}) scale(${s})`} d="M0 0C-6-6-14-6-20 0C-16-1-12 1-10 5C-7 2-4 2 0 6C4 2 7 2 10 5C12 1 16-1 20 0C14-6 6-6 0 0Z" />)}</g>;
    case 'silk': { // saténové stuhy – dvě barvy, záhyby, lesk
      const a = t.accent || c, b = t.bg[2];
      return <g>
        <path d="M-10 250C40 180 60 120 130 80S210 -10 220 -20L220 40C170 70 150 130 90 200S20 270 -10 300Z" fill={a} opacity={o} />
        <path d="M-10 300C30 250 70 210 120 190S190 130 220 60L220 130C180 190 130 230 80 270S20 300 -10 330Z" fill={b} opacity={o * 0.9} />
        <path d="M-10 250C40 180 60 120 130 80S210 -10 220 -20" fill="none" stroke="#fff" strokeOpacity={o * 0.9} strokeWidth="1.6" />
        <path d="M20 270C60 210 100 160 150 120S200 50 220 20" fill="none" stroke={c} strokeOpacity={o * 0.8} strokeWidth="5" />
        <path d="M-10 200C40 150 70 110 120 70S190 0 220 -30" fill="none" stroke="#fff" strokeOpacity={o * 0.35} strokeWidth="10" />
        <path d="M230 120C170 150 140 200 90 240S10 290 -20 300" fill="none" stroke="#000" strokeOpacity=".18" strokeWidth="14" />
      </g>; }
    case 'marble': { // mramor se zlatými žilkami
      const v = (d: string, w: number, k: number) => <path key={k} d={d} fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" opacity={o} />;
      return <g>
        <rect width="200" height="280" fill="#fff" opacity=".08" />
        {v('M-10 40C30 60 50 20 90 50S150 90 210 60', 1.8, 1)}{v('M60 -10C70 40 40 80 70 120S130 150 120 210S160 260 150 300', 1.4, 2)}
        {v('M-10 180C40 160 70 200 110 170S170 150 210 190', 1.2, 3)}{v('M20 300C40 240 20 200 50 160', 1, 4)}
        {v('M150 -10C140 30 170 70 150 110S190 170 215 160', 1, 5)}{v('M90 50C100 70 120 70 130 95', .8, 6)}{v('M70 120C50 130 30 125 10 140', .8, 7)}
        <g opacity={o * 0.35} stroke={c} fill="none" strokeWidth="5" filter="none"><path d="M-10 40C30 60 50 20 90 50S150 90 210 60" /></g>
      </g>; }
    case 'slashes': { // lesklé šikmé pruhy
      const a = t.accent || c;
      return <g>
        <polygon points="-10,300 90,-10 130,-10 30,300" fill={c} opacity={o} />
        <polygon points="70,300 170,-10 190,-10 90,300" fill={a} opacity={o * 0.8} />
        <polygon points="150,300 250,-10 280,-10 180,300" fill="#fff" opacity={o * 0.5} />
        <polygon points="-10,300 90,-10 96,-10 -4,300" fill="#fff" opacity={o * 1.2} />
        <polygon points="70,300 170,-10 174,-10 74,300" fill="#fff" opacity={o * 1.1} />
        <polygon points="0,0 200,0 200,70 0,170" fill="#fff" opacity=".07" />
      </g>; }
    case 'shards': { // krystalové střepy
      const P = [[0,0,70,20,40,90],[70,20,140,0,110,80],[140,0,200,0,200,70],[0,90,40,90,20,170],[40,90,110,80,90,160],[110,80,200,70,160,150],[20,170,90,160,50,260],[90,160,160,150,130,250],[160,150,200,140,200,240],[0,170,20,170,0,230],[50,260,130,250,100,290]];
      return <g>{P.map(([a,b,c2,d,e,f], i) => <polygon key={i} points={`${a},${b} ${c2},${d} ${e},${f}`} fill={i % 3 === 0 ? c : '#000'} opacity={o * (i % 3 === 0 ? 0.7 : 0.18)} stroke="#fff" strokeOpacity={o * 0.8} strokeWidth=".7" />)}</g>; }
    case 'flagwave': { // vlající vlajka (barvy z vlajky: bg[0], bílá, bg[2])
      const cols = [t.bg[0], '#ffffff', t.bg[2]];
      return <g opacity={Math.min(1, o * 2.6)}>
        {cols.map((col, k) => <path key={k} d={`M-10 ${k * 94 - 10}Q50 ${k * 94 - 40} 100 ${k * 94 - 10}T210 ${k * 94 - 10}L210 ${k * 94 + 90}Q150 ${k * 94 + 120} 100 ${k * 94 + 90}T-10 ${k * 94 + 90}Z`} fill={col} />)}
        <path d="M-10 0Q50 -30 100 0T210 0L210 280L-10 280Z" fill="url(#none)" opacity="0" />
        {[0, 1, 2, 3].map(k => <path key={`h${k}`} d={`M-10 ${40 + k * 70}Q50 ${10 + k * 70} 100 ${40 + k * 70}T210 ${40 + k * 70}`} fill="none" stroke="#fff" strokeOpacity=".18" strokeWidth="14" />)}
        <rect width="200" height="280" fill="#000" opacity=".18" />
      </g>; }
    case 'glass': { // rozbité sklo – paprsky + praskliny
      const cx = 140, cy = 90;
      return <g fill="none" stroke={c} opacity={o} strokeLinecap="round">
        {N(14).map(i => { const a = i * 25.7, r = 150 + (i % 3) * 60; return <path key={i} d={`M${cx} ${cy}L${cx + r * Math.cos(rad(a))} ${cy + r * Math.sin(rad(a))}`} strokeWidth={i % 2 ? 0.7 : 1.4} />; })}
        {[22, 44, 70].map((r, k) => <polygon key={k} points={N(10).map(i => { const a = i * 36 + k * 9, rr = r * (0.8 + ((i * 7 + k) % 4) * 0.12); return `${cx + rr * Math.cos(rad(a))},${cy + rr * Math.sin(rad(a))}`; }).join(' ')} strokeWidth=".8" />)}
        <circle cx={cx} cy={cy} r="3" fill={c} />
      </g>; }
    case 'galaxy': return <g>
      <ellipse cx="150" cy="70" rx="90" ry="55" fill="#7a4aff" opacity={o * 0.35} /><ellipse cx="40" cy="190" rx="80" ry="50" fill="#00e0ff" opacity={o * 0.3} />
      <g fill={c} opacity={o}>{N(46).map(i => <circle key={i} cx={(i * 73) % 200} cy={(i * 41) % 280} r={0.5 + (i % 5) * 0.35} />)}</g></g>;
    case 'split': return <g><polygon points="0,0 120,0 70,280 0,280" fill={c} opacity={o} /><polygon points="120,0 200,0 200,280 70,280" fill="#ffffff" opacity={o * 0.08} /></g>;
    case 'pitch': return <g opacity={o} fill={c}>{N(8).map(i => i % 2 ? null : <rect key={i} x={i * 25} y="0" width="25" height="280" />)}
      <circle cx="100" cy="150" r="46" fill="none" stroke={c} strokeWidth="1.5" /></g>;
    case 'splash': return <g fill={c} opacity={o}>
      {[[24, 64, 22], [170, 40, 16], [150, 160, 26], [34, 200, 18], [96, 250, 20]].map(([x, y, r], i) => <path key={i} d={`M${x} ${y - r}C${x + r} ${y - r} ${x + r * 1.1} ${y} ${x + r * 0.5} ${y + r * 0.7}C${x} ${y + r * 1.2} ${x - r * 1.1} ${y + r * 0.4} ${x - r * 0.9} ${y - r * 0.3}C${x - r * 0.7} ${y - r} ${x - r * 0.3} ${y - r} ${x} ${y - r}Z`} />)}
      {N(18).map(i => <circle key={`d${i}`} cx={(i * 59) % 200} cy={(i * 83) % 280} r={1 + (i % 3)} />)}</g>;
    case 'globe': return <g opacity={o} fill="none" stroke={c} strokeWidth="1.2"><circle cx="150" cy="90" r="70" /><ellipse cx="150" cy="90" rx="30" ry="70" /><ellipse cx="150" cy="90" rx="70" ry="26" /><path d="M80 90H220" /></g>;
    case 'speed': return <g opacity={o} fill={c}>{N(14).map(i => <rect key={i} x={-40 + i * 24} y="-20" width={2 + (i % 3)} height="340" transform="rotate(24 100 140)" />)}</g>;
    default: return null;
  }
}

/* ============ ANIMOVANÉ EFEKTY ============ */
function Fx({ fx, t, id, anim, uid }: { fx: CardFx; t: CardTemplate; id: string; anim: boolean; uid: number }) {
  const acc = t.accent || t.border[0];
  switch (fx) {
    case 'shimmer': return <>
      <rect y="-10" width="46" height="300" fill={`url(#${id}-shine)`} transform="skewX(-18)" opacity=".7">{anim && <animate attributeName="x" values="-120;260" dur="3.8s" repeatCount="indefinite" />}</rect>
      <rect y="-10" width="18" height="300" fill={`url(#${id}-shine)`} transform="skewX(-18)" opacity=".5" x="-60">{anim && <animate attributeName="x" values="-120;260" dur="3.8s" begin=".35s" repeatCount="indefinite" />}</rect></>;
    case 'twinkle': return <g fill="#fff" style={{ filter: 'drop-shadow(0 0 2px #fff)' }}>{N(14).map(i => {
      const x = (i * 67 + uid * 13) % 180 + 10, y = (i * 43) % 250 + 8;
      return <path key={i} d={star4(x, y, 1.8 + (i % 3) * 1.1)} opacity=".9" fill={i % 3 === 0 ? acc : '#fff'}>{anim && <animate attributeName="opacity" values=".1;1;.1" dur={`${1.8 + (i % 5) * 0.55}s`} begin={`${-i * 0.37}s`} repeatCount="indefinite" />}</path>; })}</g>;
    case 'rays': return <g opacity=".16" fill="#fff">{anim && <animateTransform attributeName="transform" type="rotate" from="0 100 80" to="360 100 80" dur="48s" repeatCount="indefinite" />}
      {N(12).map(i => { const a = i * 30, r = 380; return <polygon key={i} points={`100,80 ${100 + r * Math.cos(rad(a))},${80 + r * Math.sin(rad(a))} ${100 + r * Math.cos(rad(a + 9))},${80 + r * Math.sin(rad(a + 9))}`} />; })}</g>;
    case 'embers': return <g fill={acc}>{N(16).map(i => <circle key={i} cx={(i * 47) % 190 + 6} cy={200 + (i % 4) * 20} r={0.8 + (i % 3) * 0.6} opacity=".7">
      {anim && <><animate attributeName="cy" from="290" to="-10" dur={`${3.2 + (i % 5) * 0.9}s`} begin={`${-i * 0.5}s`} repeatCount="indefinite" /><animate attributeName="opacity" values="0;.9;0" dur={`${3.2 + (i % 5) * 0.9}s`} begin={`${-i * 0.5}s`} repeatCount="indefinite" /></>}</circle>)}</g>;
    case 'snow': return <g fill="#fff">{N(22).map(i => <circle key={i} cx={(i * 53) % 196 + 2} cy={(i * 31) % 280} r={0.9 + (i % 4) * 0.55} opacity=".85">
      {anim && <><animate attributeName="cy" from="-8" to="288" dur={`${5 + (i % 6) * 1.1}s`} begin={`${-i * 0.6}s`} repeatCount="indefinite" /><animate attributeName="cx" values={`${(i * 53) % 196 + 2};${(i * 53) % 196 + 10};${(i * 53) % 196 + 2}`} dur={`${3 + (i % 3)}s`} repeatCount="indefinite" /></>}</circle>)}</g>;
    case 'lightning': return <g fill="none" stroke={acc} strokeWidth="1.8" strokeLinejoin="round" opacity="0">
      <path d="M150 0L128 52L146 56L118 124L132 128L104 200" />
      {anim && <animate attributeName="opacity" values="0;0;1;.2;.9;0;0" keyTimes="0;.55;.58;.6;.63;.7;1" dur="3.6s" repeatCount="indefinite" />}</g>;
    case 'holoshift': return <rect width="200" height="280" fill={`url(#${id}-holo2)`} opacity=".3" style={{ mixBlendMode: 'screen' }} />;
    case 'aurora': return <g filter={`url(#${id}-blur)`} opacity=".5">
      <ellipse cx="60" cy="70" rx="70" ry="26" fill={acc}>{anim && <animate attributeName="cx" values="40;150;40" dur="9s" repeatCount="indefinite" />}</ellipse>
      <ellipse cx="140" cy="130" rx="60" ry="22" fill="#9a6cff">{anim && <animate attributeName="cx" values="150;40;150" dur="11s" repeatCount="indefinite" />}</ellipse></g>;
    case 'speed': return <g opacity=".5" fill="#fff">{N(7).map(i => <rect key={i} x={-30 + i * 34} y="-30" width="1.6" height="130" transform="rotate(24 100 140)">
      {anim && <animate attributeName="y" from="-140" to="320" dur={`${1.2 + (i % 3) * 0.4}s`} begin={`${-i * 0.3}s`} repeatCount="indefinite" />}</rect>)}</g>;
    default: return null;
  }
}

export default function FcCard({ card, template, templates, variant = 'mini', level, rank = 0, animated = true, owned = true, className }: FcCardProps) {
  const uid = useId().replace(/[:]/g, '');
  const custom = useCustomTemplates();
  const clubs = useClubs();
  const t0 = template || resolveTemplate(card.templateId || card.edition, templates || custom);
  const t = applyDynamic(t0, card.nationality, (card.clubId && clubs[card.clubId]?.colors) || undefined);
  const anim = animated && owned;
  const shape = SHAPES[t.shape];
  const frame: CardFrame = t.frame ?? (t.ornament === 'wings' ? 'wings' : t.ornament === 'flames' ? 'flames' : 'plain');
  const fxList: CardFx[] = [...(t.fx || [])]; if (t.shine && !fxList.includes('shimmer')) fxList.push('shimmer'); if (t.holo && !fxList.includes('holoshift')) fxList.push('holoshift');
  const acc = t.accent || t.border[0];
  const action = !!t.actionPhoto && !!card.actionPhotoUrl;
  const photo = action ? card.actionPhotoUrl! : (card.photoUrl || card.imageUrl);
  const pos = card.position || (card.isGoalkeeper ? 'GK' : '');
  const showStats = false; // staty se na kartě nikdy nezobrazují (jen v detailu hráče)
  const stats = showStats ? (card.stats || getCardStats({ ...card } as any)) : undefined;
  const cc = (card.nationality || '').toLowerCase();
  const bw = t.borderWidth ?? 4;
  const photoH = showStats ? 140 : 164;
  const name = String(card.name || card.id || '').toUpperCase();
  const nameSize = name.length > 14 ? 13 : name.length > 10 ? 15.5 : 18.5;
  const clubLogo = (card.clubId && clubs[card.clubId]?.logo) || (card.club && /^(data:|https?:|\/)/.test(card.club) ? card.club : '');
  const ready = typeof level === 'number' && level >= 30;
  const ovrShown = (Number(card.overall) || 0) + ((card as any).rankApplied ? 0 : Math.max(0, Math.min(MAX_RANK, rank || 0))); // každý rank up = +1 OVR
  const rankColor = RANK_COLORS[Math.max(0, Math.min(6, rank))];
  const nameY = showStats ? 172 : 190, rowY = showStats ? 0 : 201, badgeY = 241;
  const lay = (k: LayoutKey, ax: number, ay: number) => {
    const l = t.layout?.[k];
    return l ? `translate(${ax + (l.dx || 0)} ${ay + (l.dy || 0)})${l.rot ? ` rotate(${l.rot})` : ''} scale(${(l.s ?? 1) * (l.sx ?? 1)} ${(l.s ?? 1) * (l.sy ?? 1)}) translate(${-ax} ${-ay})` : undefined;
  };
  const lop = (k: LayoutKey) => t.layout?.[k]?.opacity;
  const lcol = (k: LayoutKey) => t.layout?.[k]?.color;
  const hid = (k: LayoutKey) => !!t.layout?.[k]?.hide;
  const els = (layer: 'back' | 'front') => (t.elements || []).filter(e => (e.layer || 'front') === layer).map(e => <ElementView key={e.id} e={e} anim={anim} />);
  const uidn = [...uid].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 50;

  if (t.frameImage) {
    const W = t.frameWindow || { x: 28, y: 25, w: 145, h: 200 };
    const fnSize = name.length > 17 ? 9.5 : name.length > 14 ? 10.8 : name.length > 10 ? 13.5 : 16.5;
    const fRowY = 203;
    const fb = t.frameBadge || { x: 100, y: 240, s: 1 };
    const photoEl = (
      <g mask={`url(#${uid}-fm)`}>
        {photo
          ? <g transform={tf(card.photoTf)}><image href={photo} x={W.x + 4} y={W.y - 2} width={W.w - 8} height={W.h - 22} preserveAspectRatio={card.photoFit === 'whole' ? 'xMidYMid meet' : 'xMidYMin slice'} /></g>
          : <g transform="translate(-22 -6) scale(1 .98)"><Placeholder seed={String(card.id || card.name || '')} h={170} /></g>}
      </g>
    );
    const txt = { fontFamily: FONT, fill: t.text, style: { paintOrder: 'stroke' as const }, stroke: t.bg[2], strokeOpacity: .8, strokeWidth: 2.2, strokeLinejoin: 'round' as const };
    return (
      <svg viewBox="0 0 200 260" className={className} style={{ width: '100%', height: 'auto', display: 'block', filter: owned ? undefined : 'grayscale(1) opacity(.55)', overflow: 'visible' }}
        role="img" aria-label={`${name} ${card.overall}`}>
        <defs>
          <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={t.bg[0]} /><stop offset=".5" stopColor={t.bg[1]} /><stop offset="1" stopColor={t.bg[2]} /></linearGradient>
          <linearGradient id={`${uid}-fband`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor={t.photoAbove ? t.bg[2] : '#000'} stopOpacity={t.photoAbove ? .6 : .55} /></linearGradient>
          <linearGradient id={`${uid}-fmask`} x1="0" y1="0" x2="0" y2="1"><stop offset={t.photoAbove ? .62 : .8} stopColor="#fff" /><stop offset="1" stopColor="#000" /></linearGradient>
          <mask id={`${uid}-fm`} maskUnits="userSpaceOnUse" x={W.x} y={W.y} width={W.w} height={W.h}><rect x={W.x} y={W.y} width={W.w} height={W.h} fill={`url(#${uid}-fmask)`} /></mask>
          <clipPath id={`${uid}-fc`}><rect x={W.x} y={W.y} width={W.w} height={W.h} /></clipPath>
          <filter id={`${uid}-blur`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="9" /></filter>
        </defs>
        {!t.photoAbove && <g clipPath={`url(#${uid}-fc)`}>
          <rect x={W.x} y={W.y} width={W.w} height={W.h} fill={`url(#${uid}-bg)`} />
          {t.bgImage && <image href={t.bgImage} x={W.x} y={W.y} width={W.w} height={W.h} preserveAspectRatio="xMidYMid slice" />}
          {t.crest && clubLogo && <image href={clubLogo} x="46" y="60" width="108" height="108" preserveAspectRatio="xMidYMid meet" opacity=".6" />}
          {photoEl}
          <rect x={W.x} y="160" width={W.w} height="70" fill={`url(#${uid}-fband)`} />
          {els('back')}
        </g>}
        <image href={t.frameImage} x="0" y="0" width="200" height="260" preserveAspectRatio="none" style={{ pointerEvents: 'none' }} />
        {t.photoAbove && <g clipPath={`url(#${uid}-fc)`}>
          {t.crest && clubLogo && <image href={clubLogo} x="46" y="60" width="108" height="108" preserveAspectRatio="xMidYMid meet" opacity=".5" />}
          {photoEl}
          <rect x={W.x} y="150" width={W.w} height="70" fill={`url(#${uid}-fband)`} />
          {els('back')}
        </g>}
        {!hid('ovr') && <g transform={lay('ovr', 51, 66)} opacity={lop('ovr')} textAnchor="middle" {...txt} fill={lcol('ovr') || t.text}>
          <text x="51" y="66" fontSize="31" fontWeight="800">{ovrShown}</text>
          {pos && !hid('pos') && <g transform={lay('pos', 51, 81)} opacity={lop('pos')} fill={lcol('pos') || lcol('ovr') || t.text}><text x="51" y="81" fontSize="12.5" fontWeight="700" letterSpacing=".4">{pos}</text></g>}
        </g>}
        {!hid('name') && <g transform={lay('name', 100, 194)} opacity={lop('name')} textAnchor="middle" {...txt} fill={lcol('name') || t.text}><text x="100" y="194" fontSize={fnSize} fontWeight="800" letterSpacing=".6">{name}</text></g>}
        {!hid('row') && (cc || clubLogo) && (
          <g transform={lay('row', 100, fRowY)} opacity={lop('row')}>
            {cc && <image href={`https://flagcdn.com/w40/${cc}.png`} x={clubLogo ? 75 : 89} y={fRowY} width="18" height="12" preserveAspectRatio="xMidYMid slice" />}
            {cc && clubLogo && <line x1="100" y1={fRowY + 1} x2="100" y2={fRowY + 11} stroke={t.text} strokeOpacity=".5" />}
            {clubLogo && <image href={clubLogo} x={cc ? 107 : 91} y={fRowY - 3} width="18" height="18" preserveAspectRatio="xMidYMid meet" />}
          </g>
        )}
        {typeof level === 'number' && !hid('badge') && (
          <g transform={`${lay('badge', fb.x, fb.y) || ''} translate(${fb.x} ${fb.y}) scale(${fb.s})`} opacity={lop('badge')}>
            <defs>
              <linearGradient id={`${uid}-bgold`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff3c0" /><stop offset=".45" stopColor="#e6b84a" /><stop offset="1" stopColor="#8a5a14" /></linearGradient>
              <linearGradient id={`${uid}-bshade`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".45" /><stop offset=".5" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".4" /></linearGradient>
            </defs>
            {ready && <path d={shapePath(t.badgeShape, 15)} fill={t.badgeFill || rankColor} opacity=".7" filter={`url(#${uid}-blur)`}>{anim && <animate attributeName="opacity" values=".3;.95;.3" dur="1.4s" repeatCount="indefinite" />}</path>}
            <path d={shapePath(t.badgeShape, 12)} fill={t.badgeRing || `url(#${uid}-bgold)`} stroke="#3a0a12" strokeWidth=".8" strokeLinejoin="round" />
            <path d={shapePath(t.badgeShape, 9.2)} fill={t.badgeFill || rankColor} />
            <path d={shapePath(t.badgeShape, 9.2)} fill={`url(#${uid}-bshade)`} />
            <text y={(t.badgeNumSize || 10.5) * .38} textAnchor="middle" fontFamily={FONT} fontSize={t.badgeNumSize || 10.5} fontWeight="800" fill={t.badgeNum || '#fff8e0'} stroke="#2a0610" strokeOpacity=".7" strokeWidth="1.3" strokeLinejoin="round" style={{ paintOrder: 'stroke' }}>{level}</text>
          </g>
        )}
        {els('front')}
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 200 260" className={className} style={{ width: '100%', height: 'auto', display: 'block', filter: owned ? undefined : 'grayscale(1) opacity(.55)', overflow: 'visible' }}
      role="img" aria-label={`${name} ${card.overall}`}>
      <defs>
        <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={t.bg[0]} /><stop offset=".5" stopColor={t.bg[1]} /><stop offset="1" stopColor={t.bg[2]} /></linearGradient>
        <linearGradient id={`${uid}-bd`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset=".1" stopColor={t.border[0]} /><stop offset=".24" stopColor={t.border[1]} /><stop offset=".36" stopColor="#fff" stopOpacity=".98" /><stop offset=".5" stopColor={t.border[0]} /><stop offset=".66" stopColor={t.border[1]} /><stop offset=".8" stopColor="#fff" stopOpacity=".9" /><stop offset=".92" stopColor={t.border[0]} /><stop offset="1" stopColor={t.border[1]} /></linearGradient>
        <radialGradient id={`${uid}-vig`} cx=".5" cy=".42" r=".75"><stop offset=".55" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".5" /></radialGradient>
        <radialGradient id={`${uid}-bloom`} cx=".6" cy=".3" r=".6"><stop offset="0" stopColor={acc} stopOpacity=".75" /><stop offset=".5" stopColor={acc} stopOpacity=".22" /><stop offset="1" stopColor={acc} stopOpacity="0" /></radialGradient>
        <linearGradient id={`${uid}-gloss`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".24" /><stop offset=".6" stopColor="#fff" stopOpacity=".03" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <linearGradient id={`${uid}-streak`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".5" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <linearGradient id={`${uid}-spec`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".30" /><stop offset=".4" stopColor="#fff" stopOpacity="0" /><stop offset=".78" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#fff" stopOpacity=".12" /></linearGradient>
        <linearGradient id={`${uid}-wing`} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor={t.border[1]} /><stop offset=".6" stopColor={t.border[0]} /><stop offset="1" stopColor={acc} /></linearGradient>
        <linearGradient id={`${uid}-cry`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset=".35" stopColor={acc} /><stop offset="1" stopColor={t.border[1]} /></linearGradient>
        <linearGradient id={`${uid}-fire`} x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor={t.border[1]} /><stop offset=".5" stopColor={acc} /><stop offset="1" stopColor="#fff3b0" /></linearGradient>
        <radialGradient id={`${uid}-spot`} cx=".62" cy=".3" r=".55"><stop offset="0" stopColor="#fff" stopOpacity={t.spotlight ?? 0.3} /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        <linearGradient id={`${uid}-band`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#000" stopOpacity="0" /><stop offset=".3" stopColor="#000" stopOpacity=".25" /><stop offset="1" stopColor="#000" stopOpacity=".38" /></linearGradient>
        <linearGradient id={`${uid}-holo`} x1="0" y1="0" x2="1" y2="1">{['#ff5ea8', '#ffd24a', '#5affb0', '#4aa8ff', '#c06cff', '#ff5ea8'].map((c, i) => <stop key={i} offset={i / 5} stopColor={c} />)}</linearGradient>
        <linearGradient id={`${uid}-holo2`} x1="0" y1="0" x2=".7" y2=".7" spreadMethod="reflect">{['#ff5ea8', '#ffd24a', '#5affb0', '#4aa8ff', '#c06cff'].map((c, i) => <stop key={i} offset={i / 4} stopColor={c} />)}
          {anim && <animateTransform attributeName="gradientTransform" type="translate" values="-.7 0;.7 0;-.7 0" dur="7s" repeatCount="indefinite" />}</linearGradient>
        <linearGradient id={`${uid}-shine`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".6" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <pattern id={`${uid}-diag`} width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="5" height="14" fill={t.patternColor} /></pattern>
        <pattern id={`${uid}-hex`} width="26" height="30" patternUnits="userSpaceOnUse"><path d="M13 1L24 7.5V22.5L13 29L2 22.5V7.5Z" fill="none" stroke={t.patternColor} strokeWidth="1.4" /></pattern>
        <radialGradient id={`${uid}-mk`} cx=".5" cy=".42" r=".5"><stop offset=".5" stopColor="#fff" /><stop offset="1" stopColor="#000" /></radialGradient>
        <mask id={`${uid}-photo`} maskUnits="userSpaceOnUse" x="20" y="4" width="180" height={photoH + 20}><rect x={action ? 20 : 44} y={action ? 6 : 12} width={action ? 180 : 152} height={action ? photoH + 16 : photoH} fill={`url(#${uid}-mk)`} /></mask>
        <clipPath id={`${uid}-clip`}><path d={shape} /></clipPath>
        <filter id={`${uid}-blur`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="9" /></filter>
        {t.glow && <filter id={`${uid}-glow`} x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation="6" /></filter>}
      </defs>

      <g transform="scale(1 0.928571)">
      {/* záře + rám za kartou */}
      {t.glow && owned && <path d={shape} fill={t.glow} opacity=".55" filter={`url(#${uid}-glow)`}>{anim && fxList.includes('pulse') && <animate attributeName="opacity" values=".35;.85;.35" dur="2.4s" repeatCount="indefinite" />}</path>}
      <FrameBack frame={frame} t={t} id={uid} anim={anim} />

      <path d={shape} fill={`url(#${uid}-bg)`} />
      <g clipPath={`url(#${uid}-clip)`}>
        {t.bgImage && <image href={t.bgImage} x="0" y="0" width="200" height="280" preserveAspectRatio="xMidYMid slice" />}
        <rect width="200" height="280" fill={`url(#${uid}-spot)`} />
        <rect width="200" height="280" fill={`url(#${uid}-spec)`} />
        <Pattern t={t} id={uid} />
        <ellipse cx="125" cy="90" rx="110" ry="100" fill={`url(#${uid}-bloom)`} style={{ mixBlendMode: 'screen' }} />
        {fxList.includes('aurora') && <Fx fx="aurora" t={t} id={uid} anim={anim} uid={uidn} />}
        {fxList.includes('rays') && <Fx fx="rays" t={t} id={uid} anim={anim} uid={uidn} />}
        {t.holo && !fxList.includes('holoshift') && <rect width="200" height="280" fill={`url(#${uid}-holo)`} opacity=".22" style={{ mixBlendMode: 'screen' }} />}
        {/*CREST*/}{t.crest && clubLogo && <g><ellipse cx="100" cy="92" rx="62" ry="62" fill={acc} opacity=".25" filter={`url(#${uid}-blur)`} /><image href={clubLogo} x="38" y="34" width="124" height="124" preserveAspectRatio="xMidYMid meet" opacity=".95" /></g>}
        {!photo && (
          <g transform="scale(1 1.076923)"><g mask={`url(#${uid}-photo)`}><Placeholder seed={String(card.id || card.name || '')} h={photoH} /></g></g>
        )}
        {photo && (
          <g transform="scale(1 1.076923)">
            <g mask={`url(#${uid}-photo)`}>
              <g transform={tf(action ? card.actionTf : card.photoTf)}>
                {action
                  ? <image href={photo} x="14" y="4" width="186" height={photoH + 20} preserveAspectRatio={card.photoFit === 'whole' ? 'xMidYMid meet' : 'xMidYMin slice'} transform="rotate(-3 100 100)" />
                  : <image href={photo} x="44" y="12" width="152" height={photoH} preserveAspectRatio={card.photoFit === 'whole' ? 'xMidYMid meet' : 'xMidYMin slice'} />}
              </g>
            </g>
          </g>
        )}
        <rect width="200" height="280" fill={`url(#${uid}-vig)`} />
        <path d="M0 0H200V110C150 140 70 112 0 150Z" fill={`url(#${uid}-gloss)`} style={{ mixBlendMode: 'screen' }} />
        <g style={{ mixBlendMode: 'screen' }} transform="skewX(-20)"><rect x="40" y="-10" width="22" height="300" fill={`url(#${uid}-streak)`} opacity=".28" /><rect x="72" y="-10" width="6" height="300" fill={`url(#${uid}-streak)`} opacity=".3" /></g>
        <rect x="0" y={showStats ? 150 : 170} width="200" height="130" fill={`url(#${uid}-band)`} />
        {fxList.filter(f => !['aurora', 'rays'].includes(f)).map(f => <Fx key={f} fx={f} t={t} id={uid} anim={anim} uid={uidn} />)}
        {els('back')}
      </g>

      {/* rámeček + přední ozdoby */}
      <path d={shape} fill="none" stroke="#000" strokeOpacity=".35" strokeWidth={bw + 1.6} strokeLinejoin="round" />
      <path d={shape} fill="none" stroke={`url(#${uid}-bd)`} strokeWidth={bw} strokeLinejoin="round" />
      <path d={shape} fill="none" stroke="#000" strokeOpacity=".28" strokeWidth="1.2" transform="translate(100 140) scale(.968) translate(-100 -140)" />
      <path d={shape} fill="none" stroke={t.border[0]} strokeOpacity=".45" strokeWidth="1" transform="translate(100 140) scale(.935) translate(-100 -140)" />
      <FrameFront frame={frame} t={t} anim={anim} id={uid} />
      </g>

      {/* OVR + pozice */}
      {!hid('ovr') && <g transform={lay('ovr', 30, 54)} fontFamily={FONT} fill={t.text} textAnchor="middle" style={{ paintOrder: 'stroke' }}>
        <text x="30" y="54" fontSize="38" fontWeight="800" stroke={t.bg[2]} strokeOpacity=".25" strokeWidth="1.2">{ovrShown}</text>
        {pos && <text x="30" y="72" fontSize="14" fontWeight="700" letterSpacing=".5">{pos}</text>}
        <line x1="17" y1="78" x2="43" y2="78" stroke={t.text} strokeOpacity=".5" strokeWidth="1" />
      </g>}

      {/* jméno */}
      {!hid('name') && <g transform={lay('name', 100, nameY)} fontFamily={FONT} textAnchor="middle" fill={t.text}>
        <text x="100" y={nameY} fontSize={nameSize} fontWeight="800" letterSpacing=".8" stroke={t.bg[2]} strokeOpacity=".3" strokeWidth="1" style={{ paintOrder: 'stroke' }}>{name}</text>
        <line x1="26" y1={nameY + 5} x2="174" y2={nameY + 5} stroke={t.text} strokeOpacity=".35" strokeWidth="1" />
      </g>}

      {/* vlajka | logo klubu — pod jménem (bez textu) */}
      {!showStats && !hid('row') && (cc || clubLogo) && (
        <g transform={lay('row', 100, rowY)}>
          {cc && <image href={`https://flagcdn.com/w40/${cc}.png`} x={clubLogo ? 70 : 89} y={rowY} width="22" height="15" preserveAspectRatio="xMidYMid slice" />}
          {cc && clubLogo && <line x1="100" y1={rowY + 1} x2="100" y2={rowY + 14} stroke={t.text} strokeOpacity=".4" />}
          {clubLogo && <image href={clubLogo} x={cc ? 108 : 89.5} y={rowY - 3} width="21" height="21" preserveAspectRatio="xMidYMid meet" />}
        </g>
      )}

      {/* vlajka + klub svisle pod OVR (když jsou na kartě staty) */}
      {showStats && !hid('row') && (cc || clubLogo) && (
        <g transform={lay('row', 30, 100)}>
          {cc && <image href={`https://flagcdn.com/w40/${cc}.png`} x="19" y="86" width="22" height="15" preserveAspectRatio="xMidYMid slice" />}
          {clubLogo && <image href={clubLogo} x="19.5" y={cc ? 104 : 88} width="21" height="21" preserveAspectRatio="xMidYMid meet" />}
        </g>
      )}

      {/* staty přímo na kartě (jen když je šablona/varianta chce) */}
      {showStats && stats && (
        <g fontFamily={FONT} textAnchor="middle" fill={t.text}>
          {STAT_KEYS.map((k, i) => { const x = 27 + i * 24.3; return <g key={k}>
            <text x={x} y="196" fontSize="13" fontWeight="800">{Math.round(stats[k])}</text>
            <text x={x} y="207" fontSize="6.6" fontWeight="600" fill={t.subText} letterSpacing=".3">{STAT_SHORT[k]}</text></g>; })}
        </g>
      )}

      {/* odznak: úroveň tréninku (0–30), barva = rank; při 30 září (čeká rank up) */}
      {typeof level === 'number' && !hid('badge') && (
        <g transform={`${lay('badge', 100, badgeY) || ''} translate(100 ${badgeY})`}>
          {ready && <path d={shapePath(t.badgeShape, 17)} fill={t.badgeFill || rankColor} opacity=".6" filter={`url(#${uid}-blur)`}>{anim && <animate attributeName="opacity" values=".3;.9;.3" dur="1.4s" repeatCount="indefinite" />}</path>}
          <path d={shapePath(t.badgeShape, 13)} fill={ready ? (t.badgeFill || rankColor) : '#1b2230'} stroke={t.badgeRing || t.badgeFill || rankColor} strokeWidth="2" />
          <text y="5" textAnchor="middle" fontFamily={FONT} fontSize={t.badgeNumSize || 13} fontWeight="800" fill={t.badgeNum || '#fff'}>{level}</text>
          {ready && <path d="M-4 -17L0 -22L4 -17Z" fill="#fff" />}
        </g>
      )}
      {els('front')}
    </svg>
  );
}

/** vlastní prvek přidaný v editoru šablon (obrázek / text / jiskra) s animací */
export function ElementView({ e, anim }: { e: CardElement; anim?: boolean }) {
  const a = anim ? e.anim : 'none';
  const sz = e.w || 20;
  let body: React.ReactNode;
  if (e.type === 'image') body = e.href ? <image href={e.href} x={-e.w / 2} y={-e.h / 2} width={e.w} height={e.h} preserveAspectRatio="xMidYMid meet" /> : null;
  else if (e.type === 'text') body = <text textAnchor="middle" dominantBaseline="middle" fontFamily={FONT} fontWeight="800" fontSize={sz} fill={e.color || '#fff'} style={{ paintOrder: 'stroke' }} stroke="#000" strokeOpacity=".25" strokeWidth="1">{e.text}</text>;
  else body = <path d={star4(0, 0, sz / 4)} fill={e.color || '#fff'} />;
  return (
    <g transform={`translate(${e.x} ${e.y}) rotate(${e.rot || 0})`} opacity={e.opacity ?? 1} style={{ pointerEvents: 'none' }}>
      <g>
        {body}
        {a === 'pulse' && <animate attributeName="opacity" values="1;.25;1" dur="1.6s" repeatCount="indefinite" />}
        {a === 'twinkle' && <animateTransform attributeName="transform" type="scale" values="0.2;1.15;0.2" dur="1.8s" repeatCount="indefinite" />}
        {a === 'float' && <animateTransform attributeName="transform" type="translate" values="0 0;0 -5;0 0" dur="2.6s" repeatCount="indefinite" />}
        {a === 'spin' && <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="8s" repeatCount="indefinite" />}
        {a === 'shine' && <animate attributeName="opacity" values="0;1;0;0" keyTimes="0;.15;.35;1" dur="3.2s" repeatCount="indefinite" />}
      </g>
    </g>
  );
}
