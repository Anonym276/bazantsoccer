import type { CardTemplate } from './card-templates';

/** Hlavní barvy vlajek (primární, sekundární) pro národní karty. */
export const FLAG_COLORS: Record<string, [string, string]> = {
  cz: ['#11457e', '#d7141a'], sk: ['#0b4ea2', '#ee1c25'], pl: ['#dc143c', '#f4f4f4'], de: ['#1a1a1a', '#dd0000'], at: ['#ed2939', '#f4f4f4'],
  hu: ['#477050', '#cd2a3e'], fr: ['#0055a4', '#ef4135'], es: ['#aa151b', '#f1bf00'], it: ['#009246', '#ce2b37'], pt: ['#006600', '#ff0000'],
  gb: ['#012169', '#c8102e'], 'gb-eng': ['#f4f4f4', '#c8102e'], ie: ['#169b62', '#ff883e'], nl: ['#ae1c28', '#21468b'], be: ['#1a1a1a', '#fae042'],
  hr: ['#c8102e', '#171796'], rs: ['#c6363c', '#0c4076'], si: ['#005da4', '#ed1c24'], ua: ['#0057b7', '#ffd700'], ru: ['#0039a6', '#d52b1e'],
  br: ['#009c3b', '#ffdf00'], ar: ['#74acdf', '#f6b40e'], uy: ['#5eb6e4', '#1a1a1a'], co: ['#fcd116', '#003893'], mx: ['#006847', '#ce1126'],
  us: ['#3c3b6e', '#b22234'], ca: ['#d52b1e', '#f4f4f4'], jp: ['#bc002d', '#f4f4f4'], kr: ['#cd2e3a', '#0047a0'], cn: ['#de2910', '#ffde00'],
  se: ['#006aa7', '#fecc00'], no: ['#ba0c2f', '#00205b'], dk: ['#c8102e', '#f4f4f4'], fi: ['#003580', '#f4f4f4'], ch: ['#d52b1e', '#f4f4f4'],
  tr: ['#e30a17', '#f4f4f4'], gr: ['#0d5eaf', '#f4f4f4'], ro: ['#002b7f', '#fcd116'], bg: ['#00966e', '#d62612'], ma: ['#c1272d', '#006233'],
  eg: ['#ce1126', '#1a1a1a'], ng: ['#008751', '#f4f4f4'], sn: ['#00853f', '#fdef42'], gh: ['#ce1126', '#fcd116'], au: ['#012169', '#e4002b'],
};

const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
function rgb(h: string): [number, number, number] {
  const m = h.replace('#', ''); const f = m.length === 3 ? m.split('').map(c => c + c).join('') : m;
  return [parseInt(f.slice(0, 2), 16) || 0, parseInt(f.slice(2, 4), 16) || 0, parseInt(f.slice(4, 6), 16) || 0];
}
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a), y = rgb(b);
  return '#' + [0, 1, 2].map(i => clamp(x[i] + (y[i] - x[i]) * t).toString(16).padStart(2, '0')).join('');
}
const lum = (h: string) => { const [r, g, b] = rgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

/** Přebarví šablonu podle země (national) nebo klubu (club). Ostatní šablony vrací beze změny. */
export function applyDynamic(t: CardTemplate, nationality?: string, clubColors?: [string, string]): CardTemplate {
  if (!t.dynamic) return t;
  const cc = (nationality || '').toLowerCase();
  const [c1, c2] = t.dynamic === 'club' ? (clubColors || ['#0a7a3a', '#ffd23d']) : (FLAG_COLORS[cc] || ['#3a4a5a', '#c8d4e0']);
  // světlá primární barva → text tmavý
  const dark = lum(mix(c1, '#000000', 0.2)) > 0.62;
  return {
    ...t,
    bg: [mix(c1, '#000000', 0.5), c1, mix(c2, '#000000', 0.5)],
    border: [mix(c2, '#ffffff', 0.45), mix(c1, '#000000', 0.45)],
    patternColor: c2, accent: c2, glow: c1,
    text: dark ? '#10161e' : '#ffffff', subText: dark ? '#26323f' : mix(c2, '#ffffff', 0.7),
  };
}
