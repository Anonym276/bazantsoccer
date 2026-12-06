import { WC_TEAMS } from './world-cup-data';
import { WC_KITS } from '../match3d/kits';
/** Procedurálně generovaný katalog kosmetiky: stovky míčů, kopaček a dresů (+ pozadí a erby klubu).
 *  Id jsou stabilní (generují se deterministicky), takže se dají ukládat/odemykat. Vlastnictví řeší lib/cosmetics.ts. */
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export const RARITY_COLOR: Record<Rarity, string> = { common: '#9aa7b8', rare: '#3aa0ff', epic: '#b06cff', legendary: '#ffc83d' };

const PAL: [string, string, string][] = [ // [název, hlavní, doplňková]
  ['Crimson', '#d4182d', '#ffffff'], ['Azure', '#1f6fe0', '#ffffff'], ['Emerald', '#0f9a54', '#f4f4f4'], ['Sunny', '#ffd21f', '#14202e'],
  ['Violet', '#7b3fe0', '#ffe27a'], ['Onyx', '#16181d', '#ffc83d'], ['Pearl', '#f2f4f8', '#1f4fd8'], ['Coral', '#ff6b4a', '#14202e'],
  ['Teal', '#12a6a0', '#ffffff'], ['Navy', '#0b2a6b', '#ffd21f'], ['Orange', '#ff8a1f', '#14181f'], ['Pink', '#ff4fa3', '#ffffff'],
  ['Lime', '#9be21c', '#14181f'], ['Maroon', '#7a1230', '#f2c200'], ['Sky', '#6eb4db', '#ffffff'], ['Graphite', '#3a3f48', '#19d9d0'],
  ['Gold', '#e8b630', '#2a1a00'], ['Mint', '#4fe0b0', '#0b2a3a'], ['Sand', '#d9c08a', '#5a3a1a'], ['Ice', '#bfefff', '#0a5a8a'],
  ['Lava', '#ff3b1f', '#1a0a00'], ['Plum', '#5a1f5e', '#ffb3f0'], ['Forest', '#0d5a2e', '#e8ffe0'], ['Steel', '#8c97a8', '#101820'],
];
const BALL_PAT = ['panels', 'stripes', 'swirl', 'dots', 'stars', 'checker', 'waves', 'hex'] as const;
export type BallPattern = typeof BALL_PAT[number];
const BOOT_FIN = ['Matte', 'Gloss', 'Metallic', 'Neon'] as const;
const KIT_PAT = ['plain', 'stripes', 'hoops', 'checker', 'sash', 'halves', 'shoulders'] as const;
const KIT_NAME: Record<string, string> = { plain: 'Solid', stripes: 'Stripes', hoops: 'Hoops', checker: 'Checker', sash: 'Sash', halves: 'Halves', shoulders: 'Yoke', pinstripes: 'Pinstripe', gradient: 'Fade', chevron: 'Chevron', shoulderstripes: 'Three Stripes', diagonal: 'Diagonal', band: 'Chest Band' };

const rar = (i: number): Rarity => (i % 17 === 0 ? 'legendary' : i % 7 === 0 ? 'epic' : i % 3 === 0 ? 'rare' : 'common');

/* ---------------- MÍČE ---------------- */
export type BallItem = { id: string; name: string; base: string; accent: string; pattern: BallPattern | 'legacy'; rarity: Rarity; glow?: number };
const LEGACY_BALLS: BallItem[] = [
  { id: 'classic', name: 'Classic', base: '#ffffff', accent: '#14181f', pattern: 'legacy', rarity: 'common' },
  { id: 'euro_2024', name: 'Euro', base: '#eef0ff', accent: '#2a4bd8', pattern: 'legacy', rarity: 'rare' },
  { id: 'champions', name: 'Champions', base: '#cfd8ff', accent: '#16206b', pattern: 'legacy', rarity: 'epic', glow: 0.15 },
  { id: 'neon_winter', name: 'Neon Winter', base: '#b9fdff', accent: '#0a8fa0', pattern: 'legacy', rarity: 'epic', glow: 0.35 },
  { id: 'retro_leather', name: 'Retro', base: '#d9b98a', accent: '#5a3a1a', pattern: 'legacy', rarity: 'rare' },
  { id: 'fire_ball', name: 'Fire', base: '#ffb066', accent: '#8a1d00', pattern: 'legacy', rarity: 'legendary', glow: 0.4 },
];
export const BALLS: BallItem[] = [...LEGACY_BALLS];
PAL.forEach(([n, a, b], pi) => BALL_PAT.forEach((p, qi) => {
  const i = pi * BALL_PAT.length + qi + 1;
  BALLS.push({ id: `bx_${pi}_${qi}`, name: `${n} ${p[0].toUpperCase()}${p.slice(1)}`, base: pi % 2 ? a : b, accent: pi % 2 ? b : a, pattern: p, rarity: rar(i), glow: rar(i) === 'legendary' ? 0.3 : 0 });
}));
const BALL_MAP = new Map(BALLS.map(b => [b.id, b]));
export const ballItem = (id?: string): BallItem => BALL_MAP.get(id || 'classic') || BALLS[0];

/* ---------------- KOPAČKY ---------------- */
export type BootPattern = 'plain' | 'stripe' | 'twotone' | 'gradient' | 'camo' | 'hex' | 'zebra' | 'flame';
export type BootItem = { id: string; name: string; main: string; trim: string; finish: string; rarity: Rarity; shininess: number; emissive: number; pattern?: BootPattern; sole?: string; lace?: string };
const LEGACY_BOOTS: BootItem[] = [
  { id: 'classic-black', name: 'Black', main: '#1d1f24', trim: '#8a8f99', finish: 'Matte', rarity: 'common', shininess: 25, emissive: 0 },
  { id: 'speed-neon', name: 'Neon', main: '#b6ff1a', trim: '#101010', finish: 'Neon', rarity: 'rare', shininess: 60, emissive: 0.25 },
  { id: 'fire-gold', name: 'Gold', main: '#e8b630', trim: '#6b3d00', finish: 'Metallic', rarity: 'epic', shininess: 90, emissive: 0 },
  { id: 'ocean-blue', name: 'Ocean', main: '#2a7bff', trim: '#ffffff', finish: 'Gloss', rarity: 'rare', shininess: 45, emissive: 0 },
  { id: 'bt_pro_0_plain', name: 'Black Solid', main: '#14181f', trim: '#d4a017', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'plain', sole: '#f5f5f5', lace: '#f5f5f5' },
  { id: 'bt_pro_0_stripe', name: 'Black Stripe', main: '#14181f', trim: '#d4a017', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'stripe', sole: '#f5f5f5', lace: '#d4a017' },
  { id: 'bt_pro_0_twotone', name: 'Black Two-Tone', main: '#14181f', trim: '#d4a017', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'twotone', sole: '#14181f', lace: '#d4a017' },
  { id: 'bt_pro_0_gradient', name: 'Black Fade', main: '#14181f', trim: '#d4a017', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'gradient', sole: '#14181f', lace: '#d4a017' },
  { id: 'bt_pro_0_camo', name: 'Black Camo', main: '#14181f', trim: '#d4a017', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'camo', sole: '#14181f', lace: '#d4a017' },
  { id: 'bt_pro_1_hex', name: 'White Hex', main: '#f5f5f5', trim: '#14181f', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'hex', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_1_zebra', name: 'White Zebra', main: '#f5f5f5', trim: '#14181f', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'zebra', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_1_flame', name: 'White Flame', main: '#f5f5f5', trim: '#14181f', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'flame', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_1_stripe', name: 'White Stripe', main: '#f5f5f5', trim: '#14181f', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'stripe', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_1_gradient', name: 'White Fade', main: '#f5f5f5', trim: '#14181f', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'gradient', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_2_plain', name: 'Red Solid', main: '#c8102e', trim: '#14181f', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'plain', sole: '#f5f5f5', lace: '#f5f5f5' },
  { id: 'bt_pro_2_stripe', name: 'Red Stripe', main: '#c8102e', trim: '#14181f', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'stripe', sole: '#f5f5f5', lace: '#14181f' },
  { id: 'bt_pro_2_twotone', name: 'Red Two-Tone', main: '#c8102e', trim: '#14181f', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'twotone', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_2_gradient', name: 'Red Fade', main: '#c8102e', trim: '#14181f', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'gradient', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_2_camo', name: 'Red Camo', main: '#c8102e', trim: '#14181f', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'camo', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_3_hex', name: 'Blue Hex', main: '#1f4fc8', trim: '#f5f5f5', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'hex', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_3_zebra', name: 'Blue Zebra', main: '#1f4fc8', trim: '#f5f5f5', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'zebra', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_3_flame', name: 'Blue Flame', main: '#1f4fc8', trim: '#f5f5f5', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'flame', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_3_stripe', name: 'Blue Stripe', main: '#1f4fc8', trim: '#f5f5f5', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'stripe', sole: '#f5f5f5', lace: '#f5f5f5' },
  { id: 'bt_pro_3_gradient', name: 'Blue Fade', main: '#1f4fc8', trim: '#f5f5f5', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'gradient', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_4_plain', name: 'Neon Solid', main: '#b6ff1a', trim: '#14181f', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0.2, pattern: 'plain', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_4_stripe', name: 'Neon Stripe', main: '#b6ff1a', trim: '#14181f', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0.2, pattern: 'stripe', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_4_twotone', name: 'Neon Two-Tone', main: '#b6ff1a', trim: '#14181f', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0.2, pattern: 'twotone', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_4_gradient', name: 'Neon Fade', main: '#b6ff1a', trim: '#14181f', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0.2, pattern: 'gradient', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_4_camo', name: 'Neon Camo', main: '#b6ff1a', trim: '#14181f', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0.2, pattern: 'camo', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_5_hex', name: 'Orange Hex', main: '#ff7a00', trim: '#14181f', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'hex', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_5_zebra', name: 'Orange Zebra', main: '#ff7a00', trim: '#14181f', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'zebra', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_5_flame', name: 'Orange Flame', main: '#ff7a00', trim: '#14181f', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'flame', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_5_stripe', name: 'Orange Stripe', main: '#ff7a00', trim: '#14181f', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'stripe', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_5_gradient', name: 'Orange Fade', main: '#ff7a00', trim: '#14181f', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'gradient', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_6_plain', name: 'Pink Solid', main: '#ff4fa0', trim: '#14181f', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'plain', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_6_stripe', name: 'Pink Stripe', main: '#ff4fa0', trim: '#14181f', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'stripe', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_6_twotone', name: 'Pink Two-Tone', main: '#ff4fa0', trim: '#14181f', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'twotone', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_6_gradient', name: 'Pink Fade', main: '#ff4fa0', trim: '#14181f', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'gradient', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_6_camo', name: 'Pink Camo', main: '#ff4fa0', trim: '#14181f', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'camo', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_7_hex', name: 'Purple Hex', main: '#6a2cc8', trim: '#b6ff1a', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'hex', sole: '#14181f', lace: '#b6ff1a' },
  { id: 'bt_pro_7_zebra', name: 'Purple Zebra', main: '#6a2cc8', trim: '#b6ff1a', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'zebra', sole: '#14181f', lace: '#b6ff1a' },
  { id: 'bt_pro_7_flame', name: 'Purple Flame', main: '#6a2cc8', trim: '#b6ff1a', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'flame', sole: '#14181f', lace: '#b6ff1a' },
  { id: 'bt_pro_7_stripe', name: 'Purple Stripe', main: '#6a2cc8', trim: '#b6ff1a', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'stripe', sole: '#f5f5f5', lace: '#b6ff1a' },
  { id: 'bt_pro_7_gradient', name: 'Purple Fade', main: '#6a2cc8', trim: '#b6ff1a', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'gradient', sole: '#14181f', lace: '#b6ff1a' },
  { id: 'bt_pro_8_plain', name: 'Gold Solid', main: '#e8b630', trim: '#14181f', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'plain', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_8_stripe', name: 'Gold Stripe', main: '#e8b630', trim: '#14181f', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'stripe', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_8_twotone', name: 'Gold Two-Tone', main: '#e8b630', trim: '#14181f', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'twotone', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_8_gradient', name: 'Gold Fade', main: '#e8b630', trim: '#14181f', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'gradient', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_8_camo', name: 'Gold Camo', main: '#e8b630', trim: '#14181f', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'camo', sole: '#14181f', lace: '#14181f' },
  { id: 'bt_pro_9_hex', name: 'Teal Hex', main: '#0e9a9a', trim: '#f5f5f5', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'hex', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_9_zebra', name: 'Teal Zebra', main: '#0e9a9a', trim: '#f5f5f5', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'zebra', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_9_flame', name: 'Teal Flame', main: '#0e9a9a', trim: '#f5f5f5', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'flame', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_9_stripe', name: 'Teal Stripe', main: '#0e9a9a', trim: '#f5f5f5', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'stripe', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_9_gradient', name: 'Teal Fade', main: '#0e9a9a', trim: '#f5f5f5', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'gradient', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_10_plain', name: 'Silver Solid', main: '#c8ccd4', trim: '#1f4fc8', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'plain', sole: '#14181f', lace: '#f5f5f5' },
  { id: 'bt_pro_10_stripe', name: 'Silver Stripe', main: '#c8ccd4', trim: '#1f4fc8', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'stripe', sole: '#14181f', lace: '#1f4fc8' },
  { id: 'bt_pro_10_twotone', name: 'Silver Two-Tone', main: '#c8ccd4', trim: '#1f4fc8', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'twotone', sole: '#14181f', lace: '#1f4fc8' },
  { id: 'bt_pro_10_gradient', name: 'Silver Fade', main: '#c8ccd4', trim: '#1f4fc8', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'gradient', sole: '#14181f', lace: '#1f4fc8' },
  { id: 'bt_pro_10_camo', name: 'Silver Camo', main: '#c8ccd4', trim: '#1f4fc8', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'camo', sole: '#14181f', lace: '#1f4fc8' },
  { id: 'bt_pro_11_hex', name: 'Green Hex', main: '#0a8f3b', trim: '#f6c400', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'hex', sole: '#14181f', lace: '#f6c400' },
  { id: 'bt_pro_11_zebra', name: 'Green Zebra', main: '#0a8f3b', trim: '#f6c400', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'zebra', sole: '#14181f', lace: '#f6c400' },
  { id: 'bt_pro_11_flame', name: 'Green Flame', main: '#0a8f3b', trim: '#f6c400', finish: 'Gloss', rarity: 'epic', shininess: 55, emissive: 0, pattern: 'flame', sole: '#14181f', lace: '#f6c400' },
  { id: 'bt_pro_11_stripe', name: 'Green Stripe', main: '#0a8f3b', trim: '#f6c400', finish: 'Gloss', rarity: 'common', shininess: 55, emissive: 0, pattern: 'stripe', sole: '#14181f', lace: '#f6c400' },
  { id: 'bt_pro_11_gradient', name: 'Green Fade', main: '#0a8f3b', trim: '#f6c400', finish: 'Gloss', rarity: 'rare', shininess: 55, emissive: 0, pattern: 'gradient', sole: '#14181f', lace: '#f6c400' },
];
export const BOOTS: BootItem[] = [...LEGACY_BOOTS];
PAL.forEach(([n, a, b], pi) => BOOT_FIN.forEach((f, fi) => {
  const i = pi * BOOT_FIN.length + fi + 1;
  BOOTS.push({ id: `bt_${pi}_${fi}`, name: `${n} ${f}`, main: a, trim: b, finish: f, rarity: rar(i), shininess: [20, 70, 110, 55][fi], emissive: f === 'Neon' ? 0.28 : 0 });
  // druhá varianta s prohozenými barvami
  BOOTS.push({ id: `bt_${pi}_${fi}r`, name: `${n} ${f} II`, main: b, trim: a, finish: f, rarity: rar(i + 5), shininess: [20, 70, 110, 55][fi], emissive: f === 'Neon' ? 0.28 : 0 });
}));
const BOOT_MAP = new Map(BOOTS.map(b => [b.id, b]));
export const bootItem = (id?: string): BootItem => BOOT_MAP.get(id || 'classic-black') || BOOTS[0];

/* ---------------- DRESY ---------------- */
export type KitItem = { id: string; name: string; shirt: string; pants: string; pattern: string; c2: string; trim: string; rarity: Rarity; sleeve?: string; tone?: number; collar?: 'v' | 'crew' | 'polo' };
const LEGACY_KITS: KitItem[] = [
  { id: 'Classic', name: 'Classic', shirt: '#cc1111', pants: '#ffffff', pattern: 'plain', c2: '#ffffff', trim: '#ffffff', rarity: 'common' },
  { id: 'Sky', name: 'Sky', shirt: '#6eb4db', pants: '#001166', pattern: 'stripes', c2: '#ffffff', trim: '#001166', rarity: 'rare' },
  { id: 'Checker', name: 'Checker', shirt: '#cc1111', pants: '#ffffff', pattern: 'checker', c2: '#ffffff', trim: '#001166', rarity: 'rare' },
  { id: 'Hoops', name: 'Hoops', shirt: '#1a7a1a', pants: '#ffffff', pattern: 'hoops', c2: '#ffffff', trim: '#1a7a1a', rarity: 'rare' },
  { id: 'Sash', name: 'Sash', shirt: '#f5f5f5', pants: '#001166', pattern: 'sash', c2: '#cc1111', trim: '#001166', rarity: 'epic' },
  { id: 'Midnight', name: 'Midnight', shirt: '#1a1a1a', pants: '#1a1a1a', pattern: 'shoulders', c2: '#ffdd00', trim: '#ffdd00', rarity: 'epic' },
  { id: 'Forest', name: 'Forest', shirt: '#0d5a2e', pants: '#0d5a2e', pattern: 'halves', c2: '#19d9d0', trim: '#ffffff', rarity: 'epic' },
  // Realistické dresy (2026-11-30)
  { id: 'Pinstripe', name: 'Pinstripe', shirt: '#0b2a5e', pants: '#0b2a5e', pattern: 'pinstripes', c2: '#c8d4ee', trim: '#c8d4ee', rarity: 'rare' },
  { id: 'Chevron', name: 'Chevron', shirt: '#14181f', pants: '#14181f', pattern: 'chevron', c2: '#d4a017', trim: '#d4a017', rarity: 'epic' },
  { id: 'Gradient', name: 'Fade', shirt: '#c8102e', pants: '#14181f', pattern: 'gradient', c2: '#5a0a18', trim: '#ffffff', rarity: 'rare' },
  { id: 'ShoulderStripes', name: 'Three Stripes', shirt: '#f5f5f5', pants: '#f5f5f5', pattern: 'shoulderstripes', c2: '#14181f', trim: '#14181f', rarity: 'common' },
  { id: 'Diagonal', name: 'Diagonal', shirt: '#1f3a8a', pants: '#ffffff', pattern: 'diagonal', c2: '#2b4fb8', trim: '#ffffff', rarity: 'rare' },
  { id: 'Navy', name: 'Navy Classic', shirt: '#0b2a5e', pants: '#f5f5f5', pattern: 'plain', c2: '#ffffff', trim: '#c8102e', rarity: 'common' },
  { id: 'Amber', name: 'Amber', shirt: '#f6c400', pants: '#14181f', pattern: 'plain', c2: '#14181f', trim: '#14181f', rarity: 'common' },
  { id: 'pro_red_white', name: 'Home Red', shirt: '#c8102e', pants: '#ffffff', pattern: 'plain', c2: '#ffffff', trim: '#ffffff', rarity: 'common' },
  { id: 'pro_white_red', name: 'Away White', shirt: '#f5f5f5', pants: '#c8102e', pattern: 'plain', c2: '#c8102e', trim: '#c8102e', rarity: 'common' },
  { id: 'pro_sky_white', name: 'Sky Stripes', shirt: '#6eb4db', pants: '#ffffff', pattern: 'stripes', c2: '#ffffff', trim: '#ffffff', rarity: 'rare' },
  { id: 'pro_black_white', name: 'Black & White', shirt: '#f5f5f5', pants: '#14181f', pattern: 'stripes', c2: '#14181f', trim: '#14181f', rarity: 'rare' },
  { id: 'pro_claret_blue', name: 'Claret & Blue', shirt: '#7a1230', pants: '#7ab8e8', pattern: 'halves', c2: '#7ab8e8', trim: '#7ab8e8', rarity: 'rare' },
  { id: 'pro_green_hoops', name: 'Green Hoops', shirt: '#0f9a54', pants: '#ffffff', pattern: 'hoops', c2: '#ffffff', trim: '#ffffff', rarity: 'rare' },
  { id: 'pro_blue_white', name: 'Royal Blue', shirt: '#1f4fc8', pants: '#ffffff', pattern: 'plain', c2: '#ffffff', trim: '#ffffff', rarity: 'common' },
  { id: 'pro_orange', name: 'Tangerine', shirt: '#ff7a1a', pants: '#14181f', pattern: 'plain', c2: '#14181f', trim: '#14181f', rarity: 'common' },
  { id: 'pro_yellow_black', name: 'Yellow & Black', shirt: '#f6c400', pants: '#14181f', pattern: 'shoulders', c2: '#14181f', trim: '#14181f', rarity: 'rare' },
  { id: 'pro_navy_gold', name: 'Navy & Gold', shirt: '#0b2a5e', pants: '#0b2a5e', pattern: 'pinstripes', c2: '#d4a017', trim: '#d4a017', rarity: 'epic' },
  { id: 'pro_black_gold', name: 'Black Gold Fade', shirt: '#14181f', pants: '#14181f', pattern: 'gradient', c2: '#5a4410', trim: '#d4a017', rarity: 'epic' },
  { id: 'pro_purple', name: 'Violet Night', shirt: '#4b2a8a', pants: '#ffffff', pattern: 'plain', c2: '#ffffff', trim: '#ffd21f', rarity: 'rare' },
  { id: 'pro_maroon_chev', name: 'Maroon Chevron', shirt: '#7a1230', pants: '#7a1230', pattern: 'chevron', c2: '#f2c200', trim: '#f2c200', rarity: 'epic' },
  { id: 'pro_white_blue_chev', name: 'White Chevron', shirt: '#f5f5f5', pants: '#1f4fc8', pattern: 'chevron', c2: '#1f4fc8', trim: '#1f4fc8', rarity: 'epic' },
  { id: 'pro_red_black', name: 'Red & Black Hoops', shirt: '#c8102e', pants: '#14181f', pattern: 'hoops', c2: '#14181f', trim: '#14181f', rarity: 'rare' },
  { id: 'pro_teal', name: 'Teal Wave', shirt: '#12a6a0', pants: '#0b2a5e', pattern: 'diagonal', c2: '#0e8a85', trim: '#0b2a5e', rarity: 'rare' },
  { id: 'pro_white_black_3', name: 'Black Stripes', shirt: '#f5f5f5', pants: '#14181f', pattern: 'shoulderstripes', c2: '#14181f', trim: '#14181f', rarity: 'common' },
  { id: 'pro_blue_3', name: 'Blue Three Stripes', shirt: '#1f4fc8', pants: '#ffffff', pattern: 'shoulderstripes', c2: '#ffffff', trim: '#ffffff', rarity: 'common' },
  { id: 'pro_red_3', name: 'Red Three Stripes', shirt: '#c8102e', pants: '#ffffff', pattern: 'shoulderstripes', c2: '#ffffff', trim: '#ffffff', rarity: 'common' },
  { id: 'pro_green_black', name: 'Forest Black', shirt: '#0d5a2e', pants: '#14181f', pattern: 'pinstripes', c2: '#0a4423', trim: '#f5f5f5', rarity: 'rare' },
  { id: 'pro_pink', name: 'Rose', shirt: '#ff6fa8', pants: '#14181f', pattern: 'plain', c2: '#14181f', trim: '#14181f', rarity: 'rare' },
  { id: 'pro_checker_blue', name: 'Blue Checker', shirt: '#1f4fc8', pants: '#ffffff', pattern: 'checker', c2: '#ffffff', trim: '#ffffff', rarity: 'epic' },
  { id: 'pro_sash_black', name: 'Black Sash', shirt: '#14181f', pants: '#14181f', pattern: 'sash', c2: '#f5f5f5', trim: '#f5f5f5', rarity: 'epic' },
  { id: 'pro_gold_black', name: 'Gold Edition', shirt: '#d4a017', pants: '#14181f', pattern: 'diagonal', c2: '#b88a10', trim: '#14181f', rarity: 'legendary' },
  { id: 'pro_r_navy_tone', name: 'Navy Tonal', shirt: '#0b2a5e', pants: '#0b2a5e', pattern: 'plain', c2: '#0b2a5e', trim: '#f5f5f5', rarity: 'common', tone: 2, collar: 'polo' },
  { id: 'pro_r_red_wave', name: 'Red Wave', shirt: '#c8102e', pants: '#c8102e', pattern: 'plain', c2: '#c8102e', trim: '#ffffff', rarity: 'common', tone: 3, collar: 'crew' },
  { id: 'pro_r_white_diamond', name: 'White Diamond', shirt: '#f5f5f5', pants: '#f5f5f5', pattern: 'plain', c2: '#ffffff', trim: '#0b2a5e', rarity: 'common', tone: 2, collar: 'v' },
  { id: 'pro_r_black_ribbed', name: 'Black Ribbed', shirt: '#14181f', pants: '#14181f', pattern: 'plain', c2: '#14181f', trim: '#d4a017', rarity: 'rare', tone: 1, collar: 'polo' },
  { id: 'pro_r_raglan_blue', name: 'Raglan Blue', shirt: '#1f4fc8', pants: '#ffffff', pattern: 'plain', c2: '#ffffff', trim: '#ffffff', rarity: 'rare', sleeve: '#f5f5f5', tone: 1, collar: 'crew' },
  { id: 'pro_r_raglan_red', name: 'Raglan Red', shirt: '#c8102e', pants: '#14181f', pattern: 'plain', c2: '#ffffff', trim: '#ffffff', rarity: 'rare', sleeve: '#14181f', tone: 1, collar: 'v' },
  { id: 'pro_r_raglan_green', name: 'Raglan Green', shirt: '#0a7d3b', pants: '#ffffff', pattern: 'plain', c2: '#ffffff', trim: '#ffffff', rarity: 'rare', sleeve: '#f6c400', tone: 2, collar: 'v' },
  { id: 'pro_r_band_white', name: 'Chest Band White', shirt: '#0b2a5e', pants: '#0b2a5e', pattern: 'band', c2: '#f5f5f5', trim: '#f5f5f5', rarity: 'rare', collar: 'crew' },
  { id: 'pro_r_band_red', name: 'Chest Band Red', shirt: '#f5f5f5', pants: '#14181f', pattern: 'band', c2: '#c8102e', trim: '#c8102e', rarity: 'rare', collar: 'crew' },
  { id: 'pro_r_band_gold', name: 'Chest Band Gold', shirt: '#14181f', pants: '#14181f', pattern: 'band', c2: '#d4a017', trim: '#d4a017', rarity: 'epic', tone: 1, collar: 'polo' },
  { id: 'pro_r_yellow_green', name: 'Canary', shirt: '#f6c400', pants: '#0a7d3b', pattern: 'plain', c2: '#0a7d3b', trim: '#0a7d3b', rarity: 'common', tone: 1, collar: 'v' },
  { id: 'pro_r_orange', name: 'Tangerine', shirt: '#ff7a00', pants: '#14181f', pattern: 'plain', c2: '#14181f', trim: '#14181f', rarity: 'common', tone: 3, collar: 'v' },
  { id: 'pro_r_purple', name: 'Violet Tonal', shirt: '#5b2a9a', pants: '#5b2a9a', pattern: 'plain', c2: '#ffffff', trim: '#ffffff', rarity: 'rare', tone: 2, collar: 'crew' },
  { id: 'pro_r_teal', name: 'Teal Wave', shirt: '#0e8a8a', pants: '#14181f', pattern: 'plain', c2: '#ffffff', trim: '#ffffff', rarity: 'rare', tone: 3, collar: 'crew' },
  { id: 'pro_r_claret_raglan', name: 'Claret Raglan', shirt: '#7a1230', pants: '#7a1230', pattern: 'plain', c2: '#7ab8e8', trim: '#7ab8e8', rarity: 'epic', sleeve: '#7ab8e8', tone: 1, collar: 'polo' },
  { id: 'pro_r_sky_hoops', name: 'Sky Polo', shirt: '#6eb4db', pants: '#ffffff', pattern: 'plain', c2: '#ffffff', trim: '#ffffff', rarity: 'common', tone: 1, collar: 'polo' },
];
export const KITS: KitItem[] = [...LEGACY_KITS];
// Domácí dresy národních týmů (id wc_<tým>) – české je zdarma, ostatní se odemknou vítězstvím na MS za danou zemi
WC_TEAMS.forEach(t => { const w = WC_KITS[t.id]; KITS.push({ id: 'wc_' + t.id, name: `${t.name} Home`, shirt: t.shirtColor, pants: t.pantsColor, pattern: w?.pattern || 'plain', c2: w?.c2 || '#ffffff', trim: w?.trim || w?.c2 || '#ffffff', rarity: 'legendary', sleeve: w?.sleeve, tone: w?.tone, collar: w?.collar }); });
PAL.forEach(([n, a, b], pi) => KIT_PAT.forEach((p, qi) => {
  const i = pi * KIT_PAT.length + qi + 1;
  const pants = pi % 3 === 0 ? b : pi % 3 === 1 ? a : '#14181f';
  KITS.push({ id: `kt_${pi}_${qi}`, name: `${n} ${KIT_NAME[p]}`, shirt: a, pants, pattern: p, c2: b, trim: b, rarity: rar(i) });
  KITS.push({ id: `kt_${pi}_${qi}r`, name: `${n} ${KIT_NAME[p]} Away`, shirt: b === '#ffffff' || b === '#f4f4f4' || b === '#f2f4f8' ? '#f4f4f4' : b, pants: a, pattern: p, c2: a, trim: a, rarity: rar(i + 3) });
}));
const KIT_MAP = new Map(KITS.map(k => [k.id, k]));
export const kitItem = (id?: string): KitItem => KIT_MAP.get(id || 'Classic') || KITS[0];

/* ---------------- POZADÍ / ERBY KLUBU ---------------- */
export type BgItem = { id: string; name: string; a: string; b: string; anim?: 'none' | 'pulse' | 'stripes' | 'sparkle' | 'wave'; rarity: Rarity };
export const BACKGROUNDS: BgItem[] = [
  { id: 'bg_default', name: 'Classic', a: '#1a2c44', b: '#0b1420', anim: 'none', rarity: 'common' },
  { id: 'bg_pitch', name: 'Pitch', a: '#1c7a3a', b: '#0b3a1e', anim: 'stripes', rarity: 'common' },
  { id: 'bg_dusk', name: 'Dusk', a: '#7a3fd0', b: '#ff8a2a', anim: 'none', rarity: 'rare' },
  { id: 'bg_ice', name: 'Ice', a: '#bfefff', b: '#2a7bff', anim: 'sparkle', rarity: 'rare' },
  { id: 'bg_fire', name: 'Inferno', a: '#ff3b1f', b: '#3a0a00', anim: 'pulse', rarity: 'epic' },
  { id: 'bg_gold', name: 'Golden Era', a: '#ffe27a', b: '#8a6a1f', anim: 'sparkle', rarity: 'epic' },
  { id: 'bg_neon', name: 'Neon Night', a: '#19ffd0', b: '#2a0a5a', anim: 'wave', rarity: 'epic' },
  { id: 'bg_aurora', name: 'Aurora', a: '#4fe0b0', b: '#5a1f9e', anim: 'wave', rarity: 'legendary' },
  { id: 'bg_royal', name: 'Royal', a: '#2a3fd0', b: '#ffd21f', anim: 'pulse', rarity: 'legendary' },
  { id: 'bg_carbon', name: 'Carbon', a: '#3a3f48', b: '#0a0c10', anim: 'stripes', rarity: 'rare' },
];
export const bgItem = (id?: string): BgItem => BACKGROUNDS.find(b => b.id === id) || BACKGROUNDS[0];
export const CREST_SHAPES = ['round', 'shield', 'diamond'] as const;
export type CrestShape = typeof CREST_SHAPES[number];
/* ---- BARVY (dresy + odznak): základní zdarma, speciální se získávají v odměnách ---- */
export const COLORS_BASIC: string[] = ['#c8102e', '#1f6fe0', '#0f9a54', '#ffd21f', '#7b3fe0', '#16181d', '#ff8a1f', '#12a6a0', '#ff4fa3', '#f2f4f8'];
export type ColorItem = { id: string; name: string; rarity: Rarity };
export const COLORS_EARN: ColorItem[] = [
  ['#8b0000', 'Burgundy', 'common'], ['#00205b', 'Navy', 'common'], ['#556b2f', 'Olive', 'common'], ['#8a8d91', 'Steel', 'common'], ['#d2b48c', 'Sand', 'common'], ['#40e0d0', 'Turquoise', 'common'],
  ['#ff6f61', 'Coral', 'rare'], ['#9acd32', 'Lime', 'rare'], ['#4b0082', 'Indigo', 'rare'], ['#00bfff', 'Sky Neon', 'rare'], ['#ff1493', 'Hot Pink', 'rare'], ['#b8860b', 'Bronze', 'rare'],
  ['#c0c0c0', 'Silver', 'epic'], ['#39ff14', 'Neon Green', 'epic'], ['#ff3131', 'Neon Red', 'epic'], ['#7df9ff', 'Electric', 'epic'],
  ['#ffd700', 'Gold', 'legendary'], ['#e5e4e2', 'Platinum', 'legendary'], ['#b9f2ff', 'Diamond', 'legendary'], ['#ff00ff', 'Magenta Pulse', 'legendary'],
].map(([id, name, rarity]) => ({ id: id as string, name: name as string, rarity: rarity as Rarity }));
export const colorName = (hex: string) => COLORS_EARN.find(c => c.id === hex)?.name || hex;
export const CREST_COLORS = COLORS_BASIC;
/* ---- SYMBOLY ODZNAKU (herní, SVG; viewBox 0 0 40 40) ---- */
export type CrestSymbol = { id: string; name: string; rarity: Rarity; free?: boolean; svg: string };
export const CREST_SYMBOLS: CrestSymbol[] = [
  { id: 'ball', name: 'Ball', rarity: 'common', free: true, svg: '<circle cx="20" cy="20" r="14" fill="none" stroke="currentColor" stroke-width="3"/><polygon points="20,12 27,17 24,26 16,26 13,17" fill="currentColor"/>' },
  { id: 'star', name: 'Star', rarity: 'common', free: true, svg: '<polygon points="20,4 25,15 37,16 28,24 31,36 20,29 9,36 12,24 3,16 15,15" fill="currentColor"/>' },
  { id: 'boot', name: 'Boot', rarity: 'common', free: true, svg: '<path d="M6 10h10v10c0 3 3 5 7 6l11 3v5H6z" fill="currentColor"/><circle cx="12" cy="35" r="1.8" fill="#000"/><circle cx="20" cy="35" r="1.8" fill="#000"/><circle cx="28" cy="35" r="1.8" fill="#000"/>' },
  { id: 'goal', name: 'Goal', rarity: 'common', svg: '<path d="M5 33V10h30v23" fill="none" stroke="currentColor" stroke-width="3"/><path d="M12 10v23M20 10v23M28 10v23M5 18h30M5 26h30" stroke="currentColor" stroke-width="1.2"/>' },
  { id: 'glove', name: 'Glove', rarity: 'rare', svg: '<path d="M12 36V20l-4-6 3-2 4 5V8h3v10l2-12h3l-1 13 3-9 3 1-3 11v14z" fill="currentColor"/>' },
  { id: 'whistle', name: 'Whistle', rarity: 'rare', svg: '<circle cx="15" cy="24" r="10" fill="currentColor"/><rect x="22" y="12" width="15" height="8" rx="2" fill="currentColor"/><circle cx="15" cy="24" r="3.5" fill="#000"/>' },
  { id: 'bolt', name: 'Bolt', rarity: 'rare', svg: '<polygon points="23,2 8,23 18,23 15,38 32,15 22,15" fill="currentColor"/>' },
  { id: 'cup', name: 'Cup', rarity: 'rare', svg: '<path d="M11 6h18v10a9 9 0 0 1-18 0z" fill="currentColor"/><path d="M11 9H5c0 7 3 10 7 10M29 9h6c0 7-3 10-7 10" fill="none" stroke="currentColor" stroke-width="2.5"/><rect x="18" y="24" width="4" height="7" fill="currentColor"/><rect x="12" y="31" width="16" height="4" rx="1" fill="currentColor"/>' },
  { id: 'wings', name: 'Wings', rarity: 'epic', svg: '<path d="M20 28L3 12c5 0 9 1 12 4-2-5-4-8-6-11 7 1 11 5 11 10zM20 28l17-16c-5 0-9 1-12 4 2-5 4-8 6-11-7 1-11 5-11 10z" fill="currentColor"/>' },
  { id: 'flame', name: 'Flame', rarity: 'epic', svg: '<path d="M20 3c2 8 11 11 11 21a11 11 0 0 1-22 0c0-5 3-7 5-10 1 3 2 4 4 4-1-6 0-10 2-15z" fill="currentColor"/>' },
  { id: 'crown', name: 'Crown', rarity: 'epic', svg: '<path d="M5 30L3 12l9 8 8-14 8 14 9-8-2 18z" fill="currentColor"/><rect x="5" y="32" width="30" height="4" fill="currentColor"/>' },
  { id: 'swords', name: 'Rivals', rarity: 'epic', svg: '<path d="M6 6l22 22M34 6L12 28" stroke="currentColor" stroke-width="4"/><path d="M4 32l4 4M36 32l-4 4M8 28l4 4M32 28l-4 4" stroke="currentColor" stroke-width="3"/>' },
  { id: 'medal', name: 'Medal', rarity: 'legendary', svg: '<path d="M11 3h7l3 9h-7zM29 3h-7l-3 9h7z" fill="currentColor"/><circle cx="20" cy="26" r="10" fill="currentColor"/><polygon points="20,20 22,25 27,25 23,28 25,33 20,30 15,33 17,28 13,25 18,25" fill="#000"/>' },
  { id: 'diamond', name: 'Diamond', rarity: 'legendary', svg: '<polygon points="12,5 28,5 37,16 20,36 3,16" fill="currentColor"/><path d="M3 16h34M12 5l8 31M28 5l-8 31" stroke="#000" stroke-width="1.2" opacity=".5"/>' },
  { id: 'captain', name: 'Captain', rarity: 'legendary', svg: '<rect x="4" y="12" width="32" height="16" rx="3" fill="currentColor"/><text x="20" y="25" text-anchor="middle" font-size="14" font-weight="900" fill="#000">C</text>' },
  { id: 'corner', name: 'Corner', rarity: 'common', svg: '<path d="M10 4v32" stroke="currentColor" stroke-width="3"/><path d="M10 6l20 6-20 7z" fill="currentColor"/><path d="M4 36h30" stroke="currentColor" stroke-width="3"/>' },
];
export const CREST_ICONS = CREST_SYMBOLS.map(s => s.id);
export const crestSymbol = (id?: string) => CREST_SYMBOLS.find(s => s.id === id) || CREST_SYMBOLS[0];
export const CREST_PATTERNS = ['plain', 'split', 'band', 'chevron', 'stripes'] as const;

export type Cat = 'ball' | 'boots' | 'kit' | 'bg';
export const catalogOf = (k: Cat) => (k === 'ball' ? BALLS : k === 'boots' ? BOOTS : k === 'kit' ? KITS : BACKGROUNDS) as { id: string; name: string; rarity: Rarity }[];
