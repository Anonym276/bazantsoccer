/**
 * Šablony vzhledu karet (FC Mobile styl). Šablona = čistá data → dají se ukládat do Firestore
 * (kolekce `cardTemplates`) a vytvářet/upravovat z admin panelu bez nového buildu aplikace.
 * Vestavěné šablony níže jsou výchozí; šablona z Firestore se stejným id je přepíše.
 */
export type CardShape = 'classic' | 'rounded';
export type CardPattern = 'none' | 'rays' | 'diagonal' | 'hex' | 'dots' | 'waves' | 'sparkle' | 'snow' | 'bats'
  | 'galaxy' | 'split' | 'pitch' | 'splash' | 'globe' | 'speed' | 'silk' | 'marble' | 'slashes' | 'shards' | 'flagwave' | 'glass';
/** starší pole, nahrazuje ho `frame` (zůstává kvůli šablonám už uloženým ve Firestore) */
export type CardOrnament = 'none' | 'wings' | 'stars' | 'flames' | 'crown';
/** ozdobný rám kolem karty (kreslí se i mimo siluetu) */
export type CardFrame = 'plain' | 'ornate' | 'wings' | 'crystal' | 'laurel' | 'flames' | 'tech' | 'ice' | 'gilded' | 'blades';
/** animované efekty */
export type CardFx = 'shimmer' | 'twinkle' | 'pulse' | 'rays' | 'embers' | 'snow' | 'lightning' | 'holoshift' | 'aurora' | 'speed';
export type CardTier = 'bronze' | 'silver' | 'gold' | 'special' | 'icon' | 'event';

export const CARD_FRAMES: CardFrame[] = ['plain', 'ornate', 'wings', 'crystal', 'laurel', 'flames', 'tech', 'ice', 'gilded', 'blades'];
export const CARD_FX: CardFx[] = ['shimmer', 'twinkle', 'pulse', 'rays', 'embers', 'snow', 'lightning', 'holoshift', 'aurora', 'speed'];
export const CARD_PATTERNS: CardPattern[] = ['none', 'rays', 'diagonal', 'hex', 'dots', 'waves', 'sparkle', 'snow', 'bats', 'galaxy', 'split', 'pitch', 'splash', 'globe', 'speed', 'silk', 'marble', 'slashes', 'shards', 'flagwave', 'glass'];

export type LayoutKey = 'ovr' | 'pos' | 'name' | 'row' | 'badge';
/** posun (dx,dy) a měřítko s prvku oproti výchozí pozici; hide = skrýt */
export interface LayoutItem { dx?: number; dy?: number; s?: number; hide?: boolean; sx?: number; sy?: number; rot?: number; opacity?: number; color?: string }
export type ShapeKind = 'hex' | 'circle' | 'diamond' | 'triangle' | 'tridown' | 'shield' | 'square' | 'star' | 'pentagon';
export const SHAPE_LABEL: Record<ShapeKind, string> = { hex: 'šestiúhelník', circle: 'kruh', diamond: 'kosočtverec', triangle: 'trojúhelník ▲', tridown: 'trojúhelník ▼', shield: 'štít', square: 'čtverec', star: 'hvězda', pentagon: 'pětiúhelník' };
/** cesta tvaru se středem v 0,0 a poloměrem r */
export function shapePath(k: ShapeKind | undefined, r: number): string {
  const f = (n: number) => +n.toFixed(2);
  const poly = (pts: [number, number][]) => 'M' + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L') + 'Z';
  switch (k) {
    case 'circle': return `M${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
    case 'diamond': return poly([[0, -r], [r * .75, 0], [0, r], [-r * .75, 0]]);
    case 'triangle': return poly([[0, -r], [r * .95, r * .75], [-r * .95, r * .75]]);
    case 'tridown': return poly([[0, r], [r * .95, -r * .75], [-r * .95, -r * .75]]);
    case 'square': return poly([[-r * .8, -r * .8], [r * .8, -r * .8], [r * .8, r * .8], [-r * .8, r * .8]]);
    case 'shield': return `M${f(-r * .8)} ${f(-r * .85)}H${f(r * .8)}V${f(r * .1)}Q${f(r * .8)} ${f(r * .7)} 0 ${r}Q${f(-r * .8)} ${f(r * .7)} ${f(-r * .8)} ${f(r * .1)}Z`;
    case 'star': return poly(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r; return [Math.cos(a) * rr, Math.sin(a) * rr] as [number, number]; }));
    case 'pentagon': return poly(Array.from({ length: 5 }, (_, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / 5; return [Math.cos(a) * r, Math.sin(a) * r] as [number, number]; }));
    default: return poly(Array.from({ length: 6 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 3; return [Math.cos(a) * r, Math.sin(a) * r] as [number, number]; }));
  }
}
export type ElementAnim = 'none' | 'pulse' | 'float' | 'spin' | 'twinkle' | 'shine';
export interface CardElement {
  id: string;
  type: 'image' | 'text' | 'spark';
  href?: string;          // obrázek: URL / data URL
  text?: string;
  x: number; y: number;   // střed v prostoru 200×260
  w: number; h: number;   // velikost (obrázek); u textu/jiskry se bere w jako velikost
  rot?: number; opacity?: number; color?: string;
  anim?: ElementAnim;
  layer?: 'back' | 'front'; // back = pod texty a rámečkem, front = úplně nahoře
}

export interface CardTemplate {
  id: string;
  name: string;
  tier: CardTier;
  /** Id edice propojené s touto šablonou (název se mezi nimi synchronizuje). */
  editionId?: string;
  shape: CardShape;
  /** přechod pozadí shora dolů (3 barvy) */
  bg: [string, string, string];
  /** barvy rámečku (světlá, tmavá) */
  border: [string, string];
  borderWidth?: number;     // 2–8
  pattern: CardPattern;
  patternColor: string;
  patternOpacity: number;   // 0–1
  /** ozdobný rám (křídla, krystaly, vavřín…) */
  frame?: CardFrame;
  /** barva ozdob rámu a efektů (jinak světlá barva rámečku) */
  accent?: string;
  fx?: CardFx[];
  ornament?: CardOrnament;
  ornamentColor?: string;
  text: string;             // OVR + pozice + jméno
  subText: string;          // staty, popisky
  glow?: string;            // vnější záře
  holo?: boolean;           // duhový holografický povrch
  shine?: boolean;          // starší pole: animovaný lesk (= fx 'shimmer')
  /** čím víc, tím víc se zesvětlí střed za fotkou */
  spotlight?: number;
  /** staty přímo na kartě (výchozí zapnuto; false = jen v detailu hráče) */
  statsOnCard?: boolean;
  /** karta používá akční fotku (střelba…) a větší, nakloněný výřez */
  actionPhoto?: boolean;
  /** šablona se přebarví podle národnosti karty (nation) nebo barev klubu (club) */
  dynamic?: 'nation' | 'club';
  /** hotový obrázek pozadí (data URL nebo URL) přes celou kartu – kreslí se pod vzorem a efekty */
  bgImage?: string;
  /** hotový celokartový RÁM jako průhledné PNG (kreslí se přes celou kartu; texty a odznak se vykreslují nad ním ze dat karty) */
  frameImage?: string;
  /** okno rámu pro fotku/pozadí v prostoru 200×260 (výchozí x28 y25 w145 h200) */
  /** okno rámu je plná grafika: fotka se kreslí NAD rám a ořízne se do okna (jinak je rám s průhledným oknem nad fotkou) */
  photoAbove?: boolean;
  /** poloha a velikost odznaku levelu (střed v prostoru 200×260, s = měřítko) – srovnané na drahokam rámu */
  frameBadge?: { x: number; y: number; s: number };
  frameWindow?: { x: number; y: number; w: number; h: number };
  /** tvar a barvy odznaku levelu na kartě */
  badgeShape?: ShapeKind; badgeRing?: string; badgeFill?: string; badgeNum?: string; badgeNumSize?: number;
  /** ukazatele v detailu hráče: rank-up značky a trénink */
  rankShape?: ShapeKind; rankColors?: string[]; rankSize?: number;
  trainStyle?: 'bar' | 'segments' | 'dots'; trainColor?: string; trainShape?: ShapeKind;
  /** velké logo klubu karty jako hlavní motiv pozadí */
  crest?: boolean;
  /** úpravy rozložení textů (editor šablon) */
  layout?: Partial<Record<LayoutKey, LayoutItem>>;
  /** vlastní prvky přidané v editoru */
  elements?: CardElement[];
}

type Req = Pick<CardTemplate, 'id' | 'name' | 'tier' | 'bg' | 'border' | 'text' | 'subText'>;
const T = (o: Req & Partial<CardTemplate>): CardTemplate => ({
  shape: 'classic', borderWidth: 4.5, pattern: 'none', patternColor: '#ffffff', patternOpacity: 0.15, frame: 'plain', fx: [], spotlight: 0.35, ...o,
});

export const BUILTIN_TEMPLATES: CardTemplate[] = [
  /* ---------- základní kvality (rámy z ChatGPT) ---------- */
  T({ id: 'common', name: 'Basic', tier: 'bronze', frameImage: '/card-art/frame_basic.png', photoAbove: true, frameBadge: { x: 100, y: 243, s: 1.2 }, frameWindow: { x: 8, y: 24, w: 184, h: 164 }, layout: { ovr: { dx: -22, dy: -6 }, pos: { dx: -22, dy: -6 }, name: { dy: 9 }, row: { dy: 4 } }, bg: ['#d8c7ad', '#c4b194', '#b8a78c'], border: ['#e8dcc6', '#8a7a62'], text: '#3a2c1a', subText: '#5a4a34' }),
  T({ id: 'starter', name: 'Starter', tier: 'bronze', frameImage: '/card-art/frame_basic.png', photoAbove: true, frameBadge: { x: 100, y: 243, s: 1.2 }, frameWindow: { x: 8, y: 24, w: 184, h: 164 }, layout: { ovr: { dx: -22, dy: -6 }, pos: { dx: -22, dy: -6 }, name: { dy: 9 }, row: { dy: 4 } }, bg: ['#d8c7ad', '#c4b194', '#b8a78c'], border: ['#e8dcc6', '#8a7a62'], text: '#3a2c1a', subText: '#5a4a34' }),
  T({ id: 'bronze', name: 'Bronz', tier: 'bronze', frameImage: '/card-art/frame_bronze.png', photoAbove: true, frameBadge: { x: 100, y: 243, s: 1.2 }, frameWindow: { x: 8, y: 24, w: 184, h: 164 }, layout: { ovr: { dx: -22, dy: -6 }, pos: { dx: -22, dy: -6 }, name: { dy: 9 }, row: { dy: 4 } }, bg: ['#d99a6a', '#c07c4c', '#a8683a'], border: ['#f0c08a', '#7a4a22'], text: '#3a1e0a', subText: '#5a3a1c' }),
  T({ id: 'silver', name: 'Silver', tier: 'silver', frameImage: '/card-art/frame_silver.png', photoAbove: true, frameBadge: { x: 100, y: 243, s: 1.2 }, frameWindow: { x: 8, y: 24, w: 184, h: 164 }, layout: { ovr: { dx: -22, dy: -6 }, pos: { dx: -22, dy: -6 }, name: { dy: 9 }, row: { dy: 4 } }, bg: ['#c8d0da', '#aab3bf', '#9aa3ae'], border: ['#ffffff', '#7d8794'], text: '#1b2430', subText: '#2d3a4a' }),
  T({ id: 'gold', name: 'Gold', tier: 'gold', frameImage: '/card-art/frame_gold2.png', photoAbove: true, frameBadge: { x: 100, y: 243, s: 1.2 }, frameWindow: { x: 8, y: 24, w: 184, h: 164 }, layout: { ovr: { dx: -22, dy: -6 }, pos: { dx: -22, dy: -6 }, name: { dy: 9 }, row: { dy: 4 } }, bg: ['#f0cd6a', '#d9ac3c', '#c99a2e'], border: ['#fff3a8', '#8a6408'], text: '#3b2900', subText: '#4d3600' }),
  T({ id: 'uncommon_blue', name: 'Rare Blue', tier: 'silver', frameImage: '/card-art/frame_blue2.png', photoAbove: true, frameBadge: { x: 100, y: 243, s: 1.2 }, frameWindow: { x: 8, y: 24, w: 184, h: 164 }, layout: { ovr: { dx: -22, dy: -6 }, pos: { dx: -22, dy: -6 }, name: { dy: 9 }, row: { dy: 4 } }, bg: ['#0a2a66', '#06265a', '#041a40'], border: ['#7ab8ff', '#1a4a9a'], text: '#eaf4ff', subText: '#a8c8f0' }),
  T({ id: 'uncommon_green', name: 'Training', tier: 'silver', frameImage: '/card-art/frame_green2.png', photoAbove: true, frameBadge: { x: 100, y: 243, s: 1.2 }, frameWindow: { x: 8, y: 24, w: 184, h: 164 }, layout: { ovr: { dx: -22, dy: -6 }, pos: { dx: -22, dy: -6 }, name: { dy: 9 }, row: { dy: 4 } }, bg: ['#0a4a22', '#063a1a', '#032a12'], border: ['#7affa0', '#1a7a3a'], text: '#eaffef', subText: '#a8e0b8' }),

  /* ---------- základní kvality ---------- */
  T({ id: 'elite', frameImage: '/card-art/frame_elite.png', photoAbove: true, frameBadge: { x: 100, y: 224.6, s: 1.1 }, frameWindow: { x: 30, y: 32, w: 140, h: 180 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Elite', tier: 'special', bg: ['#050a24', '#0b1a5a', '#050a24'], border: ['#7aeaff', '#0a5a8a'], borderWidth: 5,
    pattern: 'hex', patternColor: '#4ad8ff', patternOpacity: 0.18, frame: 'tech', accent: '#4ad8ff', fx: ['pulse', 'lightning', 'shimmer'], glow: '#2ab8ff', text: '#ffe9a8', subText: '#cfe0ff', spotlight: 0.4 }),
  T({ id: 'icon', frameImage: '/card-art/frame_icon2.png', photoAbove: true, frameBadge: { x: 100, y: 224, s: 1.12 }, frameWindow: { x: 30, y: 36, w: 140, h: 176 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Icon', tier: 'icon', bg: ['#fff8e8', '#e8e0d0', '#ffffff'], border: ['#ffffff', '#a8873a'],
    pattern: 'hex', patternOpacity: 0.3, frame: 'laurel', accent: '#c9a24a', fx: ['shimmer', 'twinkle'], glow: '#fff1c2', text: '#3a2a08', subText: '#6a5420', spotlight: 0.5 }),
  T({ id: 'hero', name: 'Hero', tier: 'special', frameImage: '/card-art/frame_hero.png', photoAbove: true, frameBadge: { x: 100, y: 224.6, s: 1.15 }, frameWindow: { x: 31, y: 31, w: 140, h: 183 }, bg: ['#0a1a44', '#12306e', '#050c24'], border: ['#e8edf5', '#7a8494'],
    pattern: 'rays', patternColor: '#ffb066', patternOpacity: 0.22, frame: 'blades', accent: '#ffb347', fx: ['embers', 'shimmer'], glow: '#b06cff', text: '#ffffff', subText: '#dbe6ff' }),
  T({ id: 'legend', frameImage: '/card-art/frame_legend.png', photoAbove: true, frameBadge: { x: 100, y: 224, s: 1.12 }, frameWindow: { x: 32, y: 36, w: 136, h: 176 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Legend', tier: 'icon', bg: ['#14062e', '#2a1a78', '#1a0c40'], border: ['#ffffff', '#6a3aff'],
    pattern: 'hex', patternOpacity: 0.2, frame: 'blades', accent: '#ffffff', fx: ['holoshift', 'twinkle', 'shimmer'], glow: '#9a6cff', holo: true, text: '#fff2c8', subText: '#e0d0ff', spotlight: 0.45 }),

  /* ---------- národní a klubové karty (barvy se berou z vlajky / klubu) ---------- */


  /* ---------- bohaté ilustrované edice (inspirace FC Mobile) ---------- */
  T({ id: 'marble_gold_frame', name: 'Gold Marble', tier: 'icon', frameImage: '/card-art/frame_marble.png', photoAbove: true, frameBadge: { x: 100, y: 218.2, s: 1.1 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, frameWindow: { x: 34, y: 31, w: 132, h: 182 },
    bg: ['#f4efe6', '#e6dfd2', '#ffffff'], border: ['#ffe9a0', '#b8862a'], pattern: 'none', accent: '#ffd75a', glow: '#ffe28a', text: '#2b2316', subText: '#5a4a2a', spotlight: 0.1 }),
  T({ id: 'sapphire_frame', name: 'TOTY', tier: 'special', frameImage: '/card-art/frame_blue.png', photoAbove: true, frameBadge: { x: 100, y: 221.8, s: 1.2 }, frameWindow: { x: 35, y: 31, w: 131, h: 183 },
    bg: ['#06123a', '#0b2a8a', '#06123a'], border: ['#ffe9a0', '#b8862a'], pattern: 'none', accent: '#6fb2ff', glow: '#2f7bff', text: '#fff6d6', subText: '#cfe0ff', spotlight: 0.1 }),
  T({ id: 'toxic', name: 'Toxic', tier: 'event', frameImage: '/card-art/frame_toxic.png', photoAbove: true, frameBadge: { x: 100, y: 236, s: 0.95 }, frameWindow: { x: 30, y: 36, w: 140, h: 176 }, layout: { name: { dy: -3 }, row: { dy: -3 } },
    bg: ['#08040f', '#14081f', '#050208'], border: ['#e8edf5', '#7a8494'], pattern: 'none', accent: '#b8f000', glow: '#9be800', text: '#e8ffd0', subText: '#b8f08a', spotlight: 0.1 }),
  T({ id: 'ice_marble', name: 'Ice Marble', tier: 'event', frameImage: '/card-art/frame_icemarble.png', photoAbove: true, frameBadge: { x: 100, y: 238, s: 0.95 }, frameWindow: { x: 34, y: 36, w: 132, h: 176 }, layout: { name: { dy: -3 }, row: { dy: -3 } },
    bg: ['#f4f6fb', '#dde3f0', '#ffffff'], border: ['#e8edf5', '#7a8494'], pattern: 'none', accent: '#e8c860', glow: '#9ad0ff', text: '#1a2a5a', subText: '#3a4a7a', spotlight: 0.1 }),
  T({ id: 'storm', name: 'Storm', tier: 'event', frameImage: '/card-art/frame_storm.png', photoAbove: true, frameBadge: { x: 100, y: 224, s: 0.8 }, frameWindow: { x: 30, y: 36, w: 140, h: 176 }, layout: { name: { dy: -3 }, row: { dy: -3 } },
    bg: ['#1a0a50', '#3a1ab0', '#1a0a50'], border: ['#e8edf5', '#7a8494'], pattern: 'none', accent: '#8a6aff', glow: '#8a6aff', text: '#ffffff', subText: '#d8c8ff', spotlight: 0.1 }),
  T({ id: 'aqua_strike', name: 'Aqua Strike', tier: 'event', frameImage: '/card-art/frame_aqua.png', photoAbove: true, frameBadge: { x: 100, y: 238, s: 0.95 }, frameWindow: { x: 30, y: 36, w: 140, h: 176 }, layout: { name: { dy: -3 }, row: { dy: -3 } },
    bg: ['#03283a', '#0a6a8a', '#03283a'], border: ['#e8edf5', '#7a8494'], pattern: 'none', accent: '#2ae0ff', glow: '#2ae0ff', text: '#ffffff', subText: '#bff0ff', spotlight: 0.1 }),
  T({ id: 'holo_crimson', name: 'Holo Crimson', tier: 'event', frameImage: '/card-art/frame_holored.png', photoAbove: true, frameBadge: { x: 100, y: 238, s: 0.95 }, frameWindow: { x: 30, y: 36, w: 140, h: 176 }, layout: { name: { dy: -3 }, row: { dy: -3 } },
    bg: ['#1a0418', '#4a0a3a', '#2a0618'], border: ['#e8edf5', '#7a8494'], pattern: 'none', accent: '#ff2a6a', glow: '#ff2a6a', text: '#ffffff', subText: '#ffd0f0', spotlight: 0.1 }),
  T({ id: 'neon_arena', name: 'Neon Arena', tier: 'event', frameImage: '/card-art/frame_neonarena.png', photoAbove: true, frameBadge: { x: 100, y: 240, s: 0.95 }, frameWindow: { x: 28, y: 34, w: 144, h: 176 }, layout: { name: { dy: -3 }, row: { dy: -3 } },
    bg: ['#02101a', '#04283a', '#021a2a'], border: ['#e8edf5', '#7a8494'], pattern: 'none', accent: '#2ae0ff', glow: '#2ae0ff', text: '#d8fbff', subText: '#9ae8ff', spotlight: 0.1 }),
  T({ id: 'holo_rivals', name: 'Holo Rivals', tier: 'event', frameImage: '/card-art/frame_holorivals.png', photoAbove: true, frameBadge: { x: 100, y: 238, s: 0.95 }, frameWindow: { x: 30, y: 36, w: 140, h: 176 }, layout: { name: { dy: -3 }, row: { dy: -3 } },
    bg: ['#1a0418', '#3a0a4a', '#2a0618'], border: ['#e8edf5', '#7a8494'], pattern: 'none', accent: '#ffb04a', glow: '#ff2a6a', text: '#fff0d0', subText: '#ffd0f0', spotlight: 0.1 }),
  T({ id: 'neon_striker', name: 'Neon Striker', tier: 'event', frameImage: '/card-art/frame_striker.png', photoAbove: true, frameBadge: { x: 100, y: 226.4, s: 0.9 }, frameWindow: { x: 28, y: 34, w: 144, h: 176 }, layout: { name: { dy: -3 }, row: { dy: -3 } },
    bg: ['#02101a', '#04283a', '#021a2a'], border: ['#e8edf5', '#7a8494'], pattern: 'none', accent: '#2ae0ff', glow: '#2ae0ff', text: '#d8fbff', subText: '#9ae8ff', spotlight: 0.1 }),
  T({ id: 'ruby_frame', name: 'Ruby', tier: 'special', frameImage: '/card-art/frame_red.png', frameBadge: { x: 100, y: 233, s: 1 }, bgImage: '/card-art/champions_red.jpg', bg: ['#2a0610', '#a8102a', '#4a0814'], border: ['#ffe9a0', '#b8862a'],
    pattern: 'none', accent: '#ffd75a', glow: '#ff3a4a', text: '#fff4d0', subText: '#ffe0b0', spotlight: 0.2 }),
  T({ id: 'unbreakable', name: 'Unbreakable', tier: 'special', frameImage: '/card-art/frame_obsidian.png', photoAbove: true, frameBadge: { x: 100, y: 227.2, s: 1.2 }, frameWindow: { x: 29, y: 30, w: 142, h: 184 }, bg: ['#0a0a0c', '#16161a', '#000000'], border: ['#ffe9a0', '#b8862a'], borderWidth: 5,
    pattern: 'glass', patternColor: '#ffffff', patternOpacity: 0.7, frame: 'crystal', accent: '#9ad8ff', fx: ['shimmer', 'lightning'], glow: '#ffc94a', text: '#ffe9a8', subText: '#e8d49a', spotlight: 0.1 }),
  T({ id: 'ballon_dor', frameImage: '/card-art/frame_golden.png', photoAbove: true, frameBadge: { x: 100, y: 227.2, s: 1.15 }, frameWindow: { x: 32, y: 26, w: 136, h: 182 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: "Ballon d'Or", tier: 'icon', bg: ['#0a0804', '#2a1a00', '#000000'], border: ['#fff7c4', '#8a5a00'], borderWidth: 6,
    pattern: 'silk', patternColor: '#fff7c4', patternOpacity: 0.55, frame: 'laurel', accent: '#fff3a8', fx: ['rays', 'shimmer', 'twinkle'], glow: '#ffd21f', text: '#ffe9a8', subText: '#e8d49a', spotlight: 0.5 }),
  T({ id: 'lny_silk', frameImage: '/card-art/frame_lny.png', photoAbove: true, frameBadge: { x: 100, y: 224.8, s: 1.15 }, frameWindow: { x: 26, y: 30, w: 148, h: 182 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Lunar New Year', tier: 'event', bg: ['#3a0408', '#c8101a', '#5a0810'], border: ['#ffe27a', '#a87a1a'], borderWidth: 5.5,
    pattern: 'silk', patternColor: '#ffd23d', patternOpacity: 0.6, frame: 'ornate', accent: '#ffd23d', fx: ['shimmer', 'twinkle', 'embers'], glow: '#ff3a1a', text: '#ffe9a8', subText: '#ffd890', spotlight: 0.35 }),
  T({ id: 'anniversary', frameImage: '/card-art/frame_s1.png', photoAbove: true, frameBadge: { x: 100, y: 232, s: 0.95 }, frameWindow: { x: 38, y: 36, w: 124, h: 166 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Anniversary', tier: 'special', bg: ['#12062e', '#2a1a60', '#12062e'], border: ['#ffe9a0', '#6a3aff'], borderWidth: 5.5,
    pattern: 'silk', patternColor: '#ffe27a', patternOpacity: 0.55, frame: 'gilded', accent: '#ffd75a', fx: ['rays', 'twinkle', 'shimmer'], glow: '#8a4aff', text: '#ffe9a8', subText: '#e0d0ff', spotlight: 0.4 }),

  /* ---------- sezónní ---------- */
  T({ id: 'halloween', frameImage: '/card-art/frame_halloween.png', photoAbove: true, frameBadge: { x: 100, y: 224.4, s: 1.2 }, frameWindow: { x: 29, y: 34, w: 142, h: 178 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Halloween', tier: 'event', bg: ['#120620', '#2a0f4a', '#1a0a2e'], border: ['#ffb04a', '#4a1a7a'],
    pattern: 'bats', patternColor: '#0b0414', patternOpacity: 0.75, frame: 'crystal', accent: '#ff7a1a', fx: ['embers', 'shimmer'], glow: '#ff7a1a', text: '#ffe9c8', subText: '#ffc27a' }),

  /* ---------- live eventy ---------- */
  T({ id: 'road_to_victory', frameImage: '/card-art/frame_roadvic.png', photoAbove: true, frameBadge: { x: 100, y: 224, s: 1.12 }, frameWindow: { x: 30, y: 36, w: 140, h: 176 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Road to Victory', tier: 'event', bg: ['#02140a', '#0a4a30', '#02140a'], border: ['#d8ffd0', '#0a4a22'],
    pattern: 'pitch', patternColor: '#ffffff', patternOpacity: 0.1, frame: 'tech', accent: '#7dff9a', fx: ['speed', 'shimmer'], glow: '#2fe06b', text: '#fff6c8', subText: '#d8f0c0' }),
  T({ id: 'advent', frameImage: '/card-art/frame_advent.png', photoAbove: true, frameBadge: { x: 100, y: 224, s: 1.12 }, frameWindow: { x: 30, y: 36, w: 140, h: 176 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Advent', tier: 'event', bg: ['#1a0408', '#4a0a14', '#2a0206'], border: ['#ffe9a0', '#8a1a24'],
    pattern: 'snow', patternOpacity: 0.7, frame: 'ornate', accent: '#ffd86b', fx: ['snow', 'twinkle', 'shimmer'], glow: '#ff6a4a', text: '#ffe9a8', subText: '#ffd890' }),
  T({ id: 'winter_chronicle', frameImage: '/card-art/frame_s2.png', photoAbove: true, frameBadge: { x: 100, y: 232, s: 0.95 }, frameWindow: { x: 38, y: 36, w: 124, h: 166 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Winter Chronicle', tier: 'event', bg: ['#f4f8ff', '#dfe8f4', '#ffffff'], border: ['#e8faff', '#3a7aaa'], borderWidth: 5,
    pattern: 'snow', patternOpacity: 0.6, frame: 'ice', accent: '#d8f6ff', fx: ['aurora', 'snow', 'shimmer'], glow: '#6ad0ff', text: '#1a2a44', subText: '#3a4a6a', spotlight: 0.45 }),
  T({ id: 'street_stars', frameImage: '/card-art/frame_street.png', photoAbove: true, frameBadge: { x: 100, y: 227.7, s: 1.15 }, frameWindow: { x: 29, y: 32, w: 142, h: 178 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Street Stars', tier: 'event', bg: ['#050505', '#262626', '#0b0b0b'], border: ['#d8ff3a', '#6a8a08'], borderWidth: 5,
    pattern: 'splash', patternColor: '#c8ff00', patternOpacity: 0.85, frame: 'tech', accent: '#c8ff00', fx: ['shimmer', 'pulse'], glow: '#b8f000', text: '#ffffff', subText: '#c8e84a' }),
  T({ id: 'goalkeeper', frameImage: '/card-art/frame_s5.png', photoAbove: true, frameBadge: { x: 100, y: 232, s: 0.95 }, frameWindow: { x: 38, y: 36, w: 124, h: 166 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Goalkeeper', tier: 'event', bg: ['#02140a', '#0a3a1a', '#02140a'], border: ['#e8ff3a', '#5a7a08'], borderWidth: 5,
    pattern: 'hex', patternColor: '#d8ff00', patternOpacity: 0.16, frame: 'tech', accent: '#d8ff00', fx: ['pulse', 'shimmer'], glow: '#c8ff00', text: '#eaffd8', subText: '#c8e8b0' }),
  T({ id: 'challenge', frameImage: '/card-art/frame_s3.png', photoAbove: true, frameBadge: { x: 100, y: 232, s: 0.95 }, frameWindow: { x: 38, y: 36, w: 124, h: 166 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Challenge', tier: 'event', bg: ['#1a0600', '#3a1400', '#1a0600'], border: ['#ffe2a0', '#8a2a05'],
    pattern: 'rays', patternColor: '#ffd080', patternOpacity: 0.2, frame: 'flames', accent: '#ff9a2a', fx: ['embers', 'shimmer'], glow: '#ff7a1a', text: '#ffe2b0', subText: '#ffc88a' }),
  T({ id: 'tournament', frameImage: '/card-art/frame_s0.png', photoAbove: true, frameBadge: { x: 100, y: 232, s: 0.95 }, frameWindow: { x: 38, y: 36, w: 124, h: 166 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Tournament', tier: 'event', bg: ['#04123a', '#0a2a6a', '#04123a'], border: ['#ffe9a0', '#a8873a'], borderWidth: 5,
    pattern: 'rays', patternColor: '#9ac0ff', patternOpacity: 0.2, frame: 'gilded', accent: '#ffd86b', fx: ['rays', 'shimmer'], glow: '#4a8aff', text: '#ffffff', subText: '#cfe0ff' }),

  /* ---------- akční fotky (střelba…) ---------- */

  /* ---------- prémiové edice (v3) ---------- */
  T({ id: 'obsidian', frameImage: '/card-art/frame_crimson.png', photoAbove: true, frameBadge: { x: 100, y: 231, s: 1.15 }, frameWindow: { x: 31, y: 32, w: 138, h: 180 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Obsidian', tier: 'special', bg: ['#050000', '#1a0608', '#1a0000'], border: ['#ffe9a0', '#9a6f12'], borderWidth: 5,
    pattern: 'hex', patternColor: '#d8a93a', patternOpacity: 0.14, frame: 'gilded', accent: '#e8b630', fx: ['shimmer', 'twinkle'], glow: '#e8b630', text: '#ffe3e3', subText: '#ffb0b0', spotlight: 0.35 }),
  T({ id: 'royal', frameImage: '/card-art/frame_royal.png', photoAbove: true, frameBadge: { x: 100, y: 229, s: 0.75 }, frameWindow: { x: 31, y: 38, w: 138, h: 168 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Royal', tier: 'special', bg: ['#10062e', '#2a1a78', '#1a0c40'], border: ['#fff0b0', '#a8791a'], borderWidth: 5,
    pattern: 'rays', patternColor: '#c8a0ff', patternOpacity: 0.2, frame: 'blades', accent: '#ffd86b', fx: ['rays', 'twinkle', 'shimmer'], glow: '#8a4aff', text: '#fff2d8', subText: '#e0d0ff', spotlight: 0.45 }),
  T({ id: 'prism', frameImage: '/card-art/frame_prism.png', photoAbove: true, frameBadge: { x: 100, y: 225, s: 1.15 }, frameWindow: { x: 29, y: 30, w: 142, h: 182 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Prism', tier: 'icon', bg: ['#0a1030', '#1a2a8a', '#071a5a'], border: ['#ffffff', '#7a8aff'], borderWidth: 5,
    pattern: 'diagonal', patternColor: '#ffffff', patternOpacity: 0.1, frame: 'crystal', accent: '#a8f0ff', fx: ['holoshift', 'twinkle', 'shimmer'], glow: '#7a8aff', holo: true, text: '#ffffff', subText: '#cfe0ff', spotlight: 0.5 }),
  T({ id: 'frostbite', frameImage: '/card-art/frame_frost.png', photoAbove: true, frameBadge: { x: 100, y: 225, s: 1.15 }, frameWindow: { x: 30, y: 32, w: 140, h: 180 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Frostbite', tier: 'special', bg: ['#02101f', '#0a3a7a', '#06265a'], border: ['#ffffff', '#5aa8d8'], borderWidth: 5,
    pattern: 'hex', patternColor: '#ffffff', patternOpacity: 0.12, frame: 'ice', accent: '#d8f6ff', fx: ['snow', 'aurora', 'shimmer'], glow: '#7ad0ff', text: '#eaf6ff', subText: '#bfe0ff', spotlight: 0.5 }),
  T({ id: 'emerald', frameImage: '/card-art/frame_emerald.png', photoAbove: true, frameBadge: { x: 100, y: 216.5, s: 0.9 }, frameWindow: { x: 30, y: 34, w: 140, h: 178 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Emerald Crown', tier: 'special', bg: ['#02140c', '#0a8a4a', '#032a18'], border: ['#fff0b0', '#a8791a'], borderWidth: 5,
    pattern: 'sparkle', patternColor: '#a8ffc8', patternOpacity: 0.5, frame: 'laurel', accent: '#ffd86b', fx: ['twinkle', 'shimmer', 'rays'], glow: '#2fe08a', text: '#fff6d0', subText: '#d8f0c0', spotlight: 0.4 }),
  T({ id: 'cyber', frameImage: '/card-art/frame_s4.png', photoAbove: true, frameBadge: { x: 100, y: 232, s: 0.95 }, frameWindow: { x: 38, y: 36, w: 124, h: 166 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Cyber Neon', tier: 'special', bg: ['#03000f', '#1a0a4a', '#10062e'], border: ['#ff5ad8', '#00e0ff'], borderWidth: 5,
    pattern: 'hex', patternColor: '#00e0ff', patternOpacity: 0.2, frame: 'tech', accent: '#ff5ad8', fx: ['pulse', 'lightning', 'speed'], glow: '#ff5ad8', text: '#ffffff', subText: '#d8c8ff', spotlight: 0.4 }),
  T({ id: 'celestial', frameImage: '/card-art/frame_celestial.png', photoAbove: true, frameBadge: { x: 100, y: 228, s: 0.75 }, frameWindow: { x: 36, y: 40, w: 128, h: 164 }, layout: { name: { dy: -3 }, row: { dy: -3 } }, name: 'Celestial', tier: 'icon', bg: ['#10062e', '#2a1a78', '#1a0c40'], border: ['#e8f0ff', '#6a6ad8'], borderWidth: 5,
    pattern: 'galaxy', patternColor: '#ffffff', patternOpacity: 0.9, frame: 'blades', accent: '#c8d8ff', fx: ['twinkle', 'aurora', 'shimmer', 'rays'], glow: '#7a7aff', text: '#fff2c8', subText: '#e0d0ff', spotlight: 0.5 }),
];

/** Edice → šablona. Edice a šablony jsou spojené: každá nová edice má šablonu stejného id a stejného názvu.
 *  Šest ponechaných edic (basic, bronz, silver, gold, training, TOTY) míří na své šablony; staré zrušené edice
 *  míří na nejbližší novou, aby se existující karty nezměnily na „Basic“. */
export const EDITION_TO_TEMPLATE: Record<string, string> = {
  basic: 'common', bronz: 'bronze', silver: 'silver', gold: 'gold', training: 'uncommon_green', TOTY: 'sapphire_frame',
  // zrušené edice → nejbližší nová
  rare: 'gold', golden_boot: 'gold', silvestr: 'anniversary', christmas: 'advent', velikonoce: 'emerald', snow: 'frostbite',
  'bažant_soccer_starter': 'starter', rising_stars: 'uncommon_blue', derby_night: 'storm', world_cup: 'tournament', star_pass: 'cyber',
  penalty: 'goalkeeper', action: 'street_stars', action_gold: 'ballon_dor',
};

/** Šablony, které se do výběru edic nepřidávají samostatně (mají edici basic/bronz/silver/gold/training/TOTY). */
const BASE_TEMPLATE_IDS = ['common', 'starter', 'bronze', 'silver', 'gold', 'sapphire_frame', 'uncommon_green'];
/** Edice navázané na šablony (přidávají se do výběru edic v adminu). */
export const EVENT_EDITIONS: string[] = BUILTIN_TEMPLATES.filter(t => !BASE_TEMPLATE_IDS.includes(t.id)).map(t => t.id);

/** Zobrazovaný název edice: vlastní název z adminu → název propojené šablony → název šablony se stejným id. */
export function editionLabel(ed: string, custom?: Record<string, CardTemplate>): string {
  const own = _edNames[ed];
  if (own) return own;
  const linked = Object.values(custom || _custom).find(t => t.editionId === ed);
  if (linked) return linked.name;
  const key = EDITION_TO_TEMPLATE[ed] || ed;
  const t = custom?.[key] || _custom[key] || BUILTIN_TEMPLATES.find(x => x.id === key);
  return t ? t.name : ed;
}

/** Šablona propojená s danou edicí (admin ji vybral v dropdownu), jinak undefined. */
export function linkedTemplate(ed: string, custom?: Record<string, CardTemplate>): CardTemplate | undefined {
  return Object.values(custom || _custom).find(t => t.editionId === ed);
}

export function resolveTemplate(id: string | undefined, custom?: Record<string, CardTemplate>): CardTemplate {
  const linked = id ? linkedTemplate(id, custom) : undefined;
  if (linked) return linked;
  const key = (id && EDITION_TO_TEMPLATE[id]) || id || 'common';
  return custom?.[key] || BUILTIN_TEMPLATES.find(t => t.id === key) || BUILTIN_TEMPLATES.find(t => t.id === 'common')!;
}

export function allTemplates(custom?: Record<string, CardTemplate>): CardTemplate[] {
  const map = new Map<string, CardTemplate>(BUILTIN_TEMPLATES.map(t => [t.id, t]));
  Object.values(custom || {}).forEach(t => map.set(t.id, t));
  return [...map.values()];
}

export function newBlankTemplate(base?: CardTemplate): CardTemplate {
  const b = base || BUILTIN_TEMPLATES.find(t => t.id === 'gold')!;
  return { ...b, id: `tpl_${Date.now().toString(36)}`, name: `${b.name} kopie` };
}

/* ---- store vlastních šablon z Firestore (plní ho app/page.tsx; čtou ho všechny karty) ---- */
import { useSyncExternalStore } from 'react';
let _custom: Record<string, CardTemplate> = {};
const _subs = new Set<() => void>();
export function setCustomTemplates(map: Record<string, CardTemplate>) { _custom = map; _subs.forEach(f => f()); }
let _edNames: Record<string, string> = {};
export function setEditionNames(map?: Record<string, string>) { _edNames = map || {}; _custom = { ..._custom }; _subs.forEach(f => f()); }
export function getEditionNames() { return _edNames; }
export function getCustomTemplates() { return _custom; }
export function useCustomTemplates(): Record<string, CardTemplate> {
  return useSyncExternalStore(cb => { _subs.add(cb); return () => { _subs.delete(cb); }; }, () => _custom, () => _custom);
}
