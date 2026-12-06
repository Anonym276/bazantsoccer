import { bgItem, CREST_SYMBOLS, crestSymbol, COLORS_BASIC, CREST_SHAPES } from '@/lib/catalog';

const SHAPE_PATH: Record<string, string> = {
  shield: 'M8 6 H92 V52 C92 78 70 92 50 98 C30 92 8 78 8 52 Z',
  round: 'M50 4 A46 46 0 1 1 49.9 4 Z',
  diamond: 'M10 10 H90 L90 56 L50 98 L10 56 Z',
};

/** Statické SVG (data URL) klubového odznaku – pro 3D engine (VS karta, tabule), kde nejde použít React komponentu. */
export function crestDataUrl(c: any = {}): string {
  const shape = c.crestShape || 'shield', color = c.crestColor || '#c8102e', c2 = c.crestColor2 || color;
  const pattern = c.crestPattern || 'plain', outline = c.crestOutline || '#ffffff', iconColor = c.crestIconColor || '#ffffff';
  const b = bgItem(c.clubBg);
  const d = SHAPE_PATH[shape] || SHAPE_PATH.shield;
  const sy = crestSymbol(CREST_SYMBOLS.some(x => x.id === c.crestIcon) ? c.crestIcon : 'ball');
  let pat = '';
  if (pattern === 'split') pat = '<rect x="50" y="0" width="60" height="110"/>';
  else if (pattern === 'band') pat = '<rect x="0" y="40" width="100" height="22"/>';
  else if (pattern === 'chevron') pat = '<path d="M0 30L50 62L100 30V50L50 82L0 50Z"/>';
  else if (pattern === 'stripes') pat = [0, 1, 2].map(i => `<rect x="${14 + i * 30}" y="0" width="14" height="110"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${b.a}"/><stop offset="1" stop-color="${b.b}"/></linearGradient><clipPath id="c"><path d="${d}"/></clipPath></defs><rect width="120" height="120" rx="22" fill="url(#g)"/><g transform="translate(10 8)"><path d="${d}" fill="${color}"/><g clip-path="url(#c)" fill="${c2}">${pat}</g><path d="${d}" fill="none" stroke="${outline}" stroke-width="4"/><g transform="translate(26 24) scale(1.2)" color="${iconColor}" fill="${iconColor}" style="color:${iconColor}">${sy.svg.replace(/currentColor/g, iconColor)}</g></g></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/** Deterministický odznak pro bota podle jména. */
export function botCrestDataUrl(name: string): string {
  let h = 7; for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const pick = <T,>(a: readonly T[], k: number) => a[(h >> k) % a.length];
  return crestDataUrl({
    crestShape: pick(CREST_SHAPES as any, 1), crestColor: pick(COLORS_BASIC, 3), crestColor2: pick(COLORS_BASIC, 6),
    crestPattern: pick(['plain', 'split', 'band', 'chevron', 'stripes'], 9), crestIcon: pick(CREST_SYMBOLS.map(s => s.id), 12),
  });
}
