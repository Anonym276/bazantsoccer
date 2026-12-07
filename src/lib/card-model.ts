/**
 * Model karet ve stylu FC Mobile (fáze 1).
 * - 7 statů (každý 1–50, klidně špičková střelba a slabá obrana),
 * - OVR (1–30, jako dosud v enginu) a attack/defense se z nich dopočítávají podle pozice,
 * - staré karty (jen attack/defense/overall + obrázek) fungují dál: staty se z nich dopočítají.
 * Nová data jsou na Card volitelná → žádná migrace Firestore není nutná.
 */

export const STAT_KEYS = ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'stamina', 'strength'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type CardStats = Record<StatKey, number>;

export const STAT_MIN = 1;
export const STAT_CAP = 50;  // maximum jednoho statu
export const OVR_CAP = 30;   // maximum OVR / attack / defense (škála enginu)
export const STAT_TO_OVR = OVR_CAP / STAT_CAP; // 0.6: průměr statů 50 → OVR 30

export const STAT_LABEL: Record<StatKey, string> = {
  pace: 'Rychlost',
  shooting: 'Střelba',
  passing: 'Přihrávky',
  dribbling: 'Driblink',
  defending: 'Obrana',
  stamina: 'Výdrž',
  strength: 'Síla v soubojích',
};
/** Brankáři mají stejných 7 statů, ale s brankářskými názvy (z tabulky: hodnoty v závorce). */
export const GK_STAT_LABEL: Record<StatKey, string> = {
  pace: 'Diving', shooting: 'Positioning', passing: 'Handling', dribbling: 'Reflexes', defending: 'Kicking', stamina: 'Výdrž', strength: 'Síla v soubojích',
};
export const statLabelOf = (k: StatKey, card?: { position?: string; isGoalkeeper?: boolean } | null): string =>
  (card && (card.isGoalkeeper || card.position === 'GK')) ? GK_STAT_LABEL[k] : STAT_LABEL[k];
export const STAT_SHORT: Record<StatKey, string> = {
  pace: 'RYC', shooting: 'STŘ', passing: 'PŘI', dribbling: 'DRI', defending: 'OBR', stamina: 'VÝD', strength: 'SÍL',
};

export type PosCategory = 'GK' | 'DEF' | 'MID' | 'FWD';
export type Foot = 'L' | 'R';
export type Stars = 1 | 2 | 3 | 4 | 5;

/** Volitelná data karty navíc oproti starému formátu. */
export interface CardExtras {
  /** Id šablony (designu) karty — když je vyplněné, karta se kreslí generátorem (components/fc-card.tsx). */
  templateId?: string;
  /** Fotka hráče pro generátor (čistá fotka bez rámečku). Starší karty mají jen imageUrl. */
  photoUrl?: string;
  /** Akční fotka (střelba…) pro edice s `actionPhoto`. */
  actionPhotoUrl?: string;
  /** jméno / příjmení (velké na kartě) / doplněk za příjmením, např. „T.“ — `name` = příjmení + doplněk */
  firstName?: string;
  lastName?: string;
  nameSuffix?: string;
  /** id klubu z game/config.clubs (na kartě jen logo) */
  clubId?: string;
  /** posun/zoom/rotace fotky na kartě (editor v adminu) */
  photoTf?: { x: number; y: number; s: number; r: number };
  /** 'whole' = celá fotka se vejde do okna (nic se neořízne), 'fill' = vyplní okno a přebytek se ořízne */
  photoFit?: 'whole' | 'fill';
  actionTf?: { x: number; y: number; s: number; r: number };
  /** OVR zadané ručně — nepřepočítává se ze statů. */
  ovrLocked?: boolean;
  clubName?: string;        // název klubu (zobrazí se, když není logo)
  countryName?: string;
  stats?: CardStats;
  position?: string;        // LW, ST, CM, CB, GK…
  foot?: Foot;              // preferovaná noha
  weakFoot?: Stars;         // odvozeno: síla slabší nohy (1–5)
  leftFoot?: Stars;         // síla levé nohy (1–5)
  rightFoot?: Stars;        // síla pravé nohy (1–5)
  skillMoves?: Stars;       // počet hvězd kliček (1–5)
  nationality?: string;     // ISO-2 kód (cz, de…)
  club?: string;            // id/název klubu pro erb na kartě
  age?: number;
  heightCm?: number;
  weightKg?: number;
  note?: string;           // poznámka (např. starter karta)
}

/** Postup hráče u konkrétní karty (trénink + rank up), ukládá se do PlayerData.cardProgress. */
export interface CardProgress {
  trainingLevel: number; // 0–30
  rank: number;          // 0–5
  /** trvalé bonusy statů z cvičení (součet) */
  statBonus?: Partial<Record<StatKey, number>>;
}
export const MAX_TRAINING_LEVEL = 30;
export const MAX_RANK = 5;
/** Cena rank upu v rank-up bodech (rank 0→1 = 2 body … 4→5 = 6 bodů). */
export const RANK_POINT_COSTS = [2, 3, 4, 5, 6];
/** Rank Up z duplikátů: kolik EXTRA kopií téže karty je potřeba pro další rank (1., 2., 3. …) */
export const RANK_DUPE_COSTS = [1, 2, 3, 4, 5];

const FWD_POS = new Set(['LW', 'ST', 'RW', 'LF', 'RF', 'LAM', 'RAM', 'CF']);
const DEF_POS = new Set(['LB', 'CB', 'RB', 'LWB', 'RWB']);
const MID_POS = new Set(['LM', 'CM', 'RM', 'CDM', 'CAM']);

export function posCategory(pos?: string, isGoalkeeper?: boolean): PosCategory {
  if (isGoalkeeper || pos === 'GK') return 'GK';
  if (pos && DEF_POS.has(pos)) return 'DEF';
  if (pos && FWD_POS.has(pos)) return 'FWD';
  if (pos && MID_POS.has(pos)) return 'MID';
  return 'MID';
}

// váhy statů pro OVR podle pozice; pořadí = STAT_KEYS; součet každého řádku = 1
const OVR_WEIGHTS: Record<PosCategory, number[]> = {
  //        pace  shoot pass  drib  def   stam  str
  FWD: [0.20, 0.30, 0.10, 0.22, 0.02, 0.06, 0.10],
  MID: [0.12, 0.14, 0.26, 0.20, 0.12, 0.08, 0.08],
  DEF: [0.12, 0.02, 0.10, 0.08, 0.38, 0.10, 0.20],
  GK:  [0.08, 0.04, 0.14, 0.02, 0.50, 0.08, 0.14],
};

export const clampStat = (v: number, cap = STAT_CAP) =>
  Math.max(STAT_MIN, Math.min(cap, Math.round(Number.isFinite(v) ? v : STAT_MIN)));
export const clampOvr = (v: number) => clampStat(v, OVR_CAP);

export function deriveOverall(stats: CardStats, cat: PosCategory): number {
  const w = OVR_WEIGHTS[cat];
  let sum = 0;
  STAT_KEYS.forEach((k, i) => { sum += stats[k] * w[i]; });
  return clampOvr(sum * STAT_TO_OVR);
}

/** Útok / obrana pro stávající engine (týmové taktiky, brankář…). */
export function deriveAttack(s: CardStats): number {
  return clampOvr((0.40 * s.shooting + 0.25 * s.dribbling + 0.20 * s.passing + 0.15 * s.pace) * STAT_TO_OVR);
}
export function deriveDefense(s: CardStats): number {
  return clampOvr((0.55 * s.defending + 0.25 * s.strength + 0.10 * s.stamina + 0.10 * s.pace) * STAT_TO_OVR);
}

// deterministický "šum" podle id, ať dopočítané staty nevypadají u všech karet stejně
function hash01(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 1000) / 1000;
}

interface LegacyLike { id: string; attack?: number; defense?: number; overall?: number; isGoalkeeper?: boolean; position?: string }

/** Staré karty bez `stats` → staty dopočtené z attack/defense/overall (1–30 → 1–50; stabilní, deterministické). */
export function statsFromLegacy(card: LegacyLike): CardStats {
  const up = (v: number) => v / STAT_TO_OVR; // 1–30 → 1–50
  const o = up(Number(card.overall) || 10);
  const a = up(Number(card.attack) || Number(card.overall) || 10);
  const d = up(Number(card.defense) || Number(card.overall) || 10);
  const spread = Math.max(2, Math.round(o * 0.08));
  const j = (k: string) => (hash01(card.id + k) * 2 - 1) * spread;
  const cat = posCategory(card.position, card.isGoalkeeper);
  if (cat === 'GK') {
    return {
      pace: clampStat(o * 0.7 + j('p')), shooting: clampStat(o * 0.5 + j('s')),
      passing: clampStat(o * 0.8 + j('pa')), dribbling: clampStat(o * 0.5 + j('d')),
      defending: clampStat(o + spread), stamina: clampStat(o + j('st')), strength: clampStat(o * 0.9 + j('sr')),
    };
  }
  return {
    pace: clampStat((a + o) / 2 + j('p')),
    shooting: clampStat(a + j('s')),
    passing: clampStat((a + o) / 2 + j('pa')),
    dribbling: clampStat(a - spread * 0.3 + j('d')),
    defending: clampStat(d),
    stamina: clampStat(o + j('st')),
    strength: clampStat((d + o) / 2 + j('sr')),
  };
}

/** Skill-move hvězdy 1–5: vždy hodnota uložená na kartě (nastavuje se v adminu u každé karty zvlášť); bez hodnoty 1. */
export function skillStarsOf(card: { skillMoves?: number; overall?: number }): Stars {
  return Math.max(1, Math.min(5, Math.round(card.skillMoves || 1))) as Stars;
}
const clampStars = (n: number): Stars => Math.max(1, Math.min(5, Math.round(n))) as Stars;
/** Síla obou nohou 1–5. Starší karty (foot + weakFoot) se převedou: silná noha = 5★. */
export function footStarsOf(card: { foot?: string; weakFoot?: number; leftFoot?: number; rightFoot?: number }): { L: Stars; R: Stars } {
  if (card.leftFoot != null || card.rightFoot != null) return { L: clampStars(card.leftFoot ?? 3), R: clampStars(card.rightFoot ?? 3) };
  const weak = clampStars(card.weakFoot ?? 3);
  return card.foot === 'L' ? { L: 5, R: weak } : { L: weak, R: 5 };
}
/** Preferovaná noha = ta s vyšším hodnocením (při shodě pravá). */
export function footOf(card: { foot?: string; weakFoot?: number; leftFoot?: number; rightFoot?: number }): Foot {
  const f = footStarsOf(card); return f.L > f.R ? 'L' : 'R';
}
export const weakFootOf = (card: { foot?: string; weakFoot?: number; leftFoot?: number; rightFoot?: number }): Stars => {
  const f = footStarsOf(card); return Math.min(f.L, f.R) as Stars;
};

/** Základní staty karty: uložené, nebo dopočtené ze starého formátu. */
export function getCardStats(card: LegacyLike & CardExtras): CardStats {
  return card.stats ? { ...card.stats } : statsFromLegacy(card);
}

export const RANK_BONUS = 2; // vizuální bonus ke statům za rank (OVR se zvedá o přesně +1 za rank v resolveCard)

/** Bonus z tréninku a rank upu v jednotkách statu (škála 1–50; fáze 3 ho doladí). */
export function applyProgress(stats: CardStats, p?: CardProgress): CardStats {
  if (!p) return stats;
  const rankBonus = (p.rank || 0) * RANK_BONUS;
  const out = { ...stats } as CardStats;
  STAT_KEYS.forEach(k => { out[k] = Math.min(STAT_CAP, stats[k] + rankBonus + (p.statBonus?.[k] || 0)); });
  return out;
}
