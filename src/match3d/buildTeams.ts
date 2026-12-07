import { ownedSkillIds } from '@/lib/skill-moves';
import { WC_KITS } from './kits';
import { wcPlayerImage, wcShortName } from './wc-cards';
import type { Card, GameConfig, PlayerData, Squad } from '@/lib/definitions';
import { FORMATIONS } from '@/lib/definitions';
import { skillStarsOf, weakFootOf, footOf, getCardStats, applyProgress, deriveOverall, deriveAttack, deriveDefense, posCategory, clampOvr, STAT_TO_OVR, STAT_KEYS } from '@/lib/card-model';
import type { CardProgress } from '@/lib/card-model';
import type { Match3DEngineConfig, Match3DPlayer } from './types';
import type { WCTeam } from '@/lib/world-cup-data';
import type { PvpRoomPlayerInfo } from './online-types';
import { translate, getSavedLang } from '@/lib/i18n-context';
import { crestDataUrl, botCrestDataUrl } from '@/lib/crest-svg';

function L(path: string, vars?: Record<string, string | number>): string {
  return translate(getSavedLang(), path, vars);
}

const FORM_ROLES = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'FWD'] as const;
// FORM_ROLES slouží pro emergency fallback (zachovat pořad GK/DEF/MID/FWD)

const DEF_POS = new Set(['LB', 'CB', 'RB', 'LWB', 'RWB']);
const MID_POS = new Set(['LM', 'CM', 'RM', 'CDM', 'CAM']);
const FWD_POS = new Set(['LW', 'ST', 'RW', 'LF', 'RF', 'LAM', 'RAM']);

const AI_SURNAMES = [
  'Novák', 'Svoboda', 'Horák', 'Marek', 'Dvořák', 'Procházka', 'Kučera', 'Veselý',
  'Silva', 'Costa', 'Santos', 'Pereira', 'Gomes', 'Ribeiro', 'Martins', 'Fernandes',
];

function safeStat(value: unknown, fallback = 65): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(99, Math.round(n)));
}

/** Jméno z karty — v DB nemusí být `name`, pak použijeme id nebo fallback. */
function safePlayerName(card: Pick<Card, 'id' | 'name'> | null | undefined, slotIndex?: number): string {
  const fallback = slotIndex != null ? `${L('common.player')} ${slotIndex + 1}` : L('common.player');
  if (!card) return fallback.toUpperCase();
  const raw = card.name ?? card.id ?? fallback;
  return String(raw).toUpperCase();
}

let _skillBoost: Record<string, number> = {};
export function setSkillSlotsGlobal(pd: any) {
  try { (globalThis as any).__bzSkillSlots = (pd && pd.skillSlots) || {}; (globalThis as any).__bzSkillOwned = ownedSkillIds(pd); } catch {}
}
export function setSkillBoost(b?: Record<string, number>) { _skillBoost = b || {}; }
export function resolveCard(
  cardId: string | null,
  cards: Record<string, Card>,
  improved?: { attack: number; defense: number; score: number },
  progress?: CardProgress
): Card | null {
  if (!cardId || !cards[cardId]) return null;
  try {
    const base = cards[cardId];
    const imp = improved || { attack: 0, defense: 0, score: 0 };
    // Nová karta s detailními staty: OVR/ATK/DEF se dopočítají ze statů (+ trénink/rank). Stará karta zůstává beze změny.
    if (base.stats) {
      const st = applyProgress(getCardStats(base as any), progress);
      // OVR: trénink se promítne přes staty, každý rank up = přesně +1 OVR (staty rank zvedá jen vizuálně)
      const stNoRank = applyProgress(getCardStats(base as any), progress ? { ...progress, rank: 0 } : progress);
      const rk = Math.max(0, Math.min(5, progress?.rank || 0));
      const cat = posCategory(base.position, base.isGoalkeeper);
      const baseOvr = base.ovrLocked
        ? clampOvr(base.overall + Math.round((STAT_KEYS.reduce((acc, k) => acc + (stNoRank[k] - getCardStats(base as any)[k]), 0) / STAT_KEYS.length) * STAT_TO_OVR))
        : deriveOverall(stNoRank, cat);
      return {
        ...base,
        id: base.id || cardId,
        name: base.name ?? base.id ?? cardId,
        stats: st,
        attack: deriveAttack(st) + safeStat(imp.attack, 0),
        defense: deriveDefense(st) + safeStat(imp.defense, 0),
        overall: clampOvr(baseOvr + rk) + safeStat(imp.score, 0),
        rankApplied: true,
      } as any;
    }
    return {
      ...base,
      id: base.id || cardId,
      name: base.name ?? base.id ?? cardId,
      attack: safeStat(base.attack, 65) + safeStat(imp.attack, 0),
      defense: safeStat(base.defense, 65) + safeStat(imp.defense, 0),
      overall: safeStat(base.overall, 65) + safeStat(imp.score, 0),
    };
  } catch {
    return null;
  }
}

function positionCategory(pos: string): 'GK' | 'DEF' | 'MID' | 'FWD' {
  if (pos === 'GK') return 'GK';
  if (DEF_POS.has(pos)) return 'DEF';
  if (MID_POS.has(pos)) return 'MID';
  if (FWD_POS.has(pos)) return 'FWD';
  return 'MID';
}

function toMatchPlayer(card: Card, index: number): Match3DPlayer {
  return {
    id: card.id || `p${index}`,
    name: safePlayerName(card, index),
    attack: safeStat(card.attack, 65),
    defense: safeStat(card.defense, 65),
    overall: safeStat(card.overall, 65),
    imageUrl: card.imageUrl || undefined,
    position: card.position,
    stats: card.stats,
    foot: footOf(card as any),
    weakFoot: weakFootOf(card as any),
    skillMoves: Math.max(skillStarsOf(card as any), Math.min(5, _skillBoost[card.id] || 0)),
    card,
  };
}

// ── Mapování posCode → kanonická skupina rolí ─────────────────────
// Pro každý posCode v engine gridu víme z které skupiny brát kartu
const POS_CATEGORY: Record<string, 'GK'|'DEF'|'MID'|'FWD'> = {
  GK:'GK',
  CB:'DEF',LB:'DEF',RB:'DEF',LWB:'DEF',RWB:'DEF',
  CDM:'MID',CM:'MID',CAM:'MID',LM:'MID',RM:'MID',LAM:'MID',RAM:'MID',
  LW:'FWD',RW:'FWD',ST:'FWD',CF:'FWD',LF:'FWD',RF:'FWD',
};

// Engine grid posCode pořadí (GK / DEF×4 / MID×3 / FWD×3) pro každou formaci.
// KLÍČOVÁ PODMÍNKA: každý posCode musí existovat v FORMATIONS[formation].positions
// → jinak posSlotsMap[posCode] je prázdný a slot dostane ghost nebo špatnou kartu!
//
// Ověřeno vůči definitions.ts FORMATIONS.positions pro každou formaci.
const ENGINE_SLOT_POS: Record<string, string[]> = {
  // 4 obránci
  '4-3-3':     ['GK','RB','CB','CB','LB',  'CM','CM','CM',     'RW','ST','LW'],
  '4-4-2':     ['GK','RB','CB','CB','LB',  'RM','CM','CM','LM', 'ST','ST'],
  '4-5-1':     ['GK','RB','CB','CB','LB',  'RM','CM','CM',     'CM','LM','ST'],    // CAM→CM
  '4-2-3-1':   ['GK','RB','CB','CB','LB',  'CDM','CDM','RAM',  'CAM','LAM','ST'],  // OK (v FORMATIONS)
  '4-3-2-1':   ['GK','RB','CB','CB','LB',  'CM','CM','CM',     'RF','LF','ST'],
  '4-1-2-1-2': ['GK','RB','CB','CB','LB',  'CDM','RM','LM',    'CAM','ST','ST'],   // OK
  '4-2-4':     ['GK','RB','CB','CB','LB',  'CM','CM','RW',     'ST','ST','LW'],    // CDM×2→CM×2
  // 5 obránců
  '5-4-1':     ['GK','RWB','CB','CB','CB', 'LWB','RM','CM',    'CM','LM','ST'],    // CAM→CM
  '5-3-2':     ['GK','RWB','CB','CB','CB', 'LWB','CM','CM',    'CM','ST','ST'],    // fix LWB slot
  // 3 obránci
  '3-4-3':     ['GK','CB','CB','CB','RM',  'CM','CM','LM',     'RW','ST','LW'],    // RWB→RM
  '3-5-2':     ['GK','CB','CB','CB','RM',  'CM','CM','LM',     'CM','ST','ST'],    // RWB→RM
};

/**
 * POZIČNÍ SYSTÉM S POJISTKOU DUPLIKÁTŮ
 *
 * Pravidla:
 * 1. Každá Firebase karta (card.id) smí stát na hřišti NEJVÝŠE JEDNOU — Set spawnedIds.
 * 2. Mapu posCode → karty stavíme jen z unikátních karet (druhý výskyt téhož ID skipneme).
 * 3. Pro každý engine slot vybereme kartu z přiřazené pozice; pokud chybí, zkusíme
 *    stejnou roli (GK/DEF/MID/FWD); pokud ani ta nejde, vrátíme ghost s neutrálními statsty.
 * 4. usedSlots brání tomu, aby dva engine sloty braly kartu ze stejného squad slotu.
 */
export function buildHomeTeamFromSquad(
  squad: Squad,
  cards: Record<string, Card>,
  playerData: PlayerData
): Match3DPlayer[] {
  try {
    setSkillBoost((playerData as any).skillBoost); setSkillSlotsGlobal(playerData);
    const formationName = playerData.formation || '4-3-3';
    const formation = FORMATIONS[formationName] || FORMATIONS['4-3-3'];
    const formPositions: string[] = Array.isArray(formation.positions) ? formation.positions : [];

    // ── Krok 1: Resolve karet ze sestavy — STRICT dedup ─────────────────────
    // spawnedIds: Set → žádná Firebase karta se nesmí vyrenderovat 2×
    const spawnedIds = new Set<string>();
    const resolvedSquad: (Match3DPlayer | null)[] = (squad || []).map((cardId, slotIdx) => {
      if (!cardId) return null;
      const card = resolveCard(cardId, cards, playerData.improvedPlayers?.[cardId], playerData.cardProgress?.[cardId]);
      if (!card) return null;
      const uid = card.id || cardId;
      if (spawnedIds.has(uid)) return null;   // ← BLOKACE DUPLIKÁTU
      spawnedIds.add(uid);
      return toMatchPlayer(card, slotIdx);
    });

    // ── Krok 2: Mapa posCode → [squad slot indexy] z FORMATIONS ─────────────
    const posSlotsMap: Record<string, number[]> = {};
    formPositions.forEach((posCode, idx) => {
      if (!posSlotsMap[posCode]) posSlotsMap[posCode] = [];
      posSlotsMap[posCode].push(idx);
    });

    // ── Krok 3: Přiřaď karty na engine sloty ────────────────────────────────
    const engineSlots = ENGINE_SLOT_POS[formationName] || ENGINE_SLOT_POS['4-3-3'];
    const posPickIdx: Record<string, number> = {};   // kolikrát jsme brali z daného posCode
    const usedSlots = new Set<number>();              // použité squad sloty (žádný 2×)

    const result: Match3DPlayer[] = engineSlots.map((posCode, engineIdx) => {
      const n = posPickIdx[posCode] ?? 0;
      posPickIdx[posCode] = n + 1;

      // Primární: nth squad slot pro tento posCode
      const slots = posSlotsMap[posCode] || [];
      for (let i = n; i < slots.length; i++) {
        const si = slots[i];
        if (!usedSlots.has(si) && resolvedSquad[si]) {
          usedSlots.add(si);
          return resolvedSquad[si]!;
        }
      }

      // Fallback: karta stejné role, která ještě nebyla použita
      const role = POS_CATEGORY[posCode] || 'MID';
      for (let si = 0; si < resolvedSquad.length; si++) {
        if (usedSlots.has(si) || !resolvedSquad[si]) continue;
        const slotPos = formPositions[si] || 'CM';
        if ((POS_CATEGORY[slotPos] || 'MID') === role) {
          usedSlots.add(si);
          return resolvedSquad[si]!;
        }
      }

      // Ghost: pozice v sestavě prázdná nebo obsazena jinak
      return {
        id: `ghost-${posCode}-${engineIdx}`,
        name: posCode,
        attack: 60,
        defense: 60,
        overall: 60,
      } as Match3DPlayer;
    });

    return result;
  } catch (err) {
    console.error('[Match3D] buildHomeTeamFromSquad selhalo:', err);
    return FORM_ROLES.map((role, i) => ({
      id: `emergency-${role}-${i}`,
      name: role,
      attack: 60,
      defense: 60,
      overall: 60,
    }));
  }
}

/**
 * Sestaví AWAY tým (soupeř v online PvP zápase s kamarádem) z jeho REÁLNÉ sestavy —
 * jména, pozice i OVR jeho karet, žádní generovaní boti.
 *
 * Bezpečnostní poznámka: engine.ts pozicuje H i A tým na hřišti podle STEJNÉ mřížky
 * `buildFormationGrid(config.formation)` (viz `spawnTeam()`) — pro KAŽDOU formaci v
 * `ENGINE_SLOT_POS` má výsledných 11 slotů vždy stejnou strukturu GK/DEF×4/MID×3/FWD×3,
 * takže `buildHomeTeamFromSquad` (které tuto strukturu vždy dodrží podle formace
 * uložené v předaných datech) je bezpečné použít i pro soupeřův tým — nezávisle na
 * tom, jakou formaci si kamarád sám nastavil.
 */
export function buildAwayTeamFromSquad(
  friendData: PlayerData,
  cards: Record<string, Card>
): Match3DPlayer[] {
  return buildHomeTeamFromSquad(friendData.squad || [], cards, friendData);
}

/** Soupeř (bot) poskládaný z náhodných reálných karet hry: OVR blízko ratingu, role podle atk/def (GK = brankářské karty). */
export function buildAwayTeamFromCards(rating: number, cards: Record<string, Card>, fallbackName: string, seed = 0): Match3DPlayer[] {
  const all = Object.values(cards || {}).filter(c => c && c.id && c.imageUrl);
  const gks = all.filter(c => (c as any).isGoalkeeper);
  const field = all.filter(c => !(c as any).isGoalkeeper);
  if (gks.length < 1 || field.length < 10) return buildAwayTeamFromRating(fallbackName, rating, seed);
  const used = new Set<string>();
  const pick = (pool: Card[], target: number, fit: (c: Card) => number): Card | null => {
    const scored = pool.filter(c => !used.has(c.id))
      .map(c => ({ c, s: Math.abs((c.overall || 0) - target) + fit(c) }))
      .sort((a, b) => a.s - b.s).slice(0, 6);
    if (!scored.length) return null;
    const ch = scored[Math.floor(Math.random() * scored.length)].c; used.add(ch.id); return ch;
  };
  const out: Match3DPlayer[] = [];
  const base = Math.max(1, Math.round(rating));
  for (let i = 0; i < 11; i++) {
    const role = FORM_ROLES[i];
    const target = base + (Math.random() * 4 - 2);
    const fit = role === 'DEF' ? (c: Card) => Math.max(0, (c.attack || 0) - (c.defense || 0)) * 0.8
      : role === 'FWD' ? (c: Card) => Math.max(0, (c.defense || 0) - (c.attack || 0)) * 0.8
      : role === 'MID' ? (c: Card) => Math.abs((c.attack || 0) - (c.defense || 0)) * 0.5
      : () => 0;
    const card = pick(role === 'GK' ? gks : field, target, fit);
    if (!card) return buildAwayTeamFromRating(fallbackName, rating, seed);
    out.push(toMatchPlayer(card, i));
  }
  return out;
}

export function buildAwayTeamFromRating(
  teamName: string,
  rating: number,
  seed = 0
): Match3DPlayer[] {
  // 2026-09-26 (user report, "i proti OVR 12 ma soupeř furt +30% lepší tým"): tohle byl
  // skutečný root cause. Bez ohledu na to, jak slabý soupeř měl reálně být (generateAIOpponent
  // v game-logic.ts / league.tsx anchoruje rating na hráčovo skutečné squadRating správně —
  // viz [[league_opponent_fairness_and_stadium_bonus_fix]]), tahle funkce každý vygenerovaný
  // tým NAFUKOVALA na minimálně 40 OVR. Nízko-úrovňový hráč (např. OVR 28) tak proti nominálně
  // slabšímu soupeři (rating 12) ve skutečnosti hrál proti fyzicky 40 OVR týmu — silnějšímu než
  // on sám — a statSpeedScale/statAttackScale/statDefenseScale (engine.ts) tenhle (falešný)
  // rozdíl pak správně přepočítaly na bonus pro soupeře. Floor/cap teď odpovídá skutečnému
  // rozsahu statů (1–99, stejně jako per-hráčský jitter pár řádků níž), takže i vyloženě slabý
  // soupeř bude na hřišti reálně slabý. Netýká se World Cupu (ten staví týmy jinudy, přímo z
  // WC_TEAMS/WCPlayerState, tuhle funkci vůbec nevolá).
  const base = Math.max(1, Math.min(99, Math.round(rating)));
  const players: Match3DPlayer[] = [];

  for (let i = 0; i < 11; i++) {
    const role = FORM_ROLES[i];
    let atk = base;
    let def = base;
    if (role === 'GK') {
      def = base + 4;
      atk = base - 8;
    } else if (role === 'DEF') {
      def = base + 3;
      atk = base - 4;
    } else if (role === 'FWD') {
      atk = base + 4;
      def = base - 4;
    } else {
      atk = base + 1;
      def = base + 1;
    }
    const jitter = ((i * 7 + seed) % 11) - 5;
    atk = Math.max(1, Math.min(99, atk + jitter));
    def = Math.max(1, Math.min(99, def + ((i * 5 + seed) % 9) - 4));
    const surname = AI_SURNAMES[(i + seed) % AI_SURNAMES.length] || L('common.player');
    const name = String(surname).toUpperCase();
    players.push({
      id: `A${i + 1}`,
      name,
      attack: atk,
      defense: def,
      overall: Math.round((atk + def) / 2),
    });
  }

  return players;
}

/**
 * ONLINE PvP (guest-side): `/pvp_rooms/{roomId}` uchovává jen odlehčené `{name, overall}`
 * pro obě soupisky (viz online-types.ts — RTDB si nemůže dovolit posílat celé karty).
 * Guest zařízení ale teď (na rozdíl od dřívějšího GuestMatch3DView) vykresluje PLNÝ
 * engine.ts se skutečným statSpeedScale/statAttackScale/statDefenseScale enginem — ten
 * potřebuje `attack`/`defense`, ne jen `overall`. Stejný poziční rozklad (GK/DEF/FWD mají
 * jiný poměr atk/def než průměrný hráč) jako `buildAwayTeamFromRating`, ale POUZE z
 * INDIVIDUÁLNÍHO overall každého hráče (ne z jednoho týmového ratingu) — zachová se tak
 * rozptyl kvality v rámci soupisky (hvězda vs. lavička), ne jen plochý průměr.
 */
export function buildTeamFromRoomPlayers(roomPlayers: PvpRoomPlayerInfo[]): Match3DPlayer[] {
  return FORM_ROLES.map((role, i) => {
    const rp = roomPlayers?.[i];
    // Stejná oprava jako výš v buildAwayTeamFromRating — žádné umělé nafukování slabých hráčů na 40+.
    const base = rp ? Math.max(1, Math.min(99, Math.round(rp.overall))) : 65;
    let atk = base;
    let def = base;
    if (role === 'GK') {
      def = base + 4;
      atk = base - 8;
    } else if (role === 'DEF') {
      def = base + 3;
      atk = base - 4;
    } else if (role === 'FWD') {
      atk = base + 4;
      def = base - 4;
    } else {
      atk = base + 1;
      def = base + 1;
    }
    return {
      id: `room-${i}`,
      name: rp ? String(rp.name).toUpperCase() : role,
      attack: Math.max(1, Math.min(99, atk)),
      defense: Math.max(1, Math.min(99, def)),
      overall: rp ? Math.max(1, Math.min(99, Math.round(rp.overall))) : base,
    };
  });
}

function safeTeamLabel(value: unknown, fallback: string): string {
  const raw = value != null && String(value).trim() !== '' ? String(value) : fallback;
  return raw.slice(0, 16).toUpperCase();
}

// ── WC-specific builders ──────────────────────────────────────────────────────

/**
 * Sestav 11 Match3DPlayer přímo z WCTeam.players (PDF databáze).
 * Používá poziční slotový systém s pojistkou Set proti duplikacím.
 * Formace WC týmů je vždy 4-3-3 (GK/CB×2/LB/RB/CM×3/LW/ST/RW).
 */
export function buildWCTeamPlayers(wcTeam: WCTeam): Match3DPlayer[] {
  const spawnedNames = new Set<string>();

  // Seřaď hráče podle pozice: GK → DEF → MID → FWD
  const order: Record<string, number> = { GK: 0, RB: 1, CB: 2, LB: 3, RM: 4, CM: 5, CAM: 6, LM: 7, RW: 8, ST: 9, LW: 10 };
  const sorted = [...wcTeam.players].sort((a, b) => (order[a.pos] ?? 5) - (order[b.pos] ?? 5));

  const result: Match3DPlayer[] = [];
  for (const p of sorted) {
    if (spawnedNames.has(p.name)) continue; // pojistka duplikátů
    spawnedNames.add(p.name);
    result.push({
      id: `${wcTeam.id}-${p.name}`,
      name: wcShortName(p.name),
      attack: Math.max(1, Math.min(99, p.attack)),
      defense: Math.max(1, Math.min(99, p.defense)),
      overall: Math.max(1, Math.min(99, p.overall)),
      position: p.pos,
      imageUrl: wcPlayerImage(p.name, p.overall, p.pos, wcTeam.id.toUpperCase(), wcTeam.shirtColor, result.length + 1, wcTeam.pantsColor),
    });
    if (result.length === 11) break;
  }

  // Doplň ghosts, pokud má tým méně než 11 hráčů
  while (result.length < 11) {
    const i = result.length;
    result.push({ id: `${wcTeam.id}-ghost-${i}`, name: L('common.player').toUpperCase(), attack: 60, defense: 60, overall: 60 });
  }

  return result;
}

/**
 * Vytvoří Match3DEngineConfig pro WC zápas:
 * - home = hráčův tým (WCTeam s hráči z PDF)
 * - away = soupeř (WCTeam s hráči z PDF)
 * - barvy dresů obou týmů z PDF databáze
 */
export function buildWCMatch3DConfig(
  homeWcTeam: WCTeam,
  awayWcTeam: WCTeam,
  isPlayoff = false,
): Match3DEngineConfig {
  return {
    homeTeamName: `${homeWcTeam.name}`.slice(0, 20).toUpperCase(),
    awayTeamName: `${awayWcTeam.name}`.slice(0, 20).toUpperCase(),
    homeTeamShort: String(homeWcTeam.id).slice(0, 3).toUpperCase(),
    awayTeamShort: String(awayWcTeam.id).slice(0, 3).toUpperCase(),
    homeFlagCc: WC_CC_MAP[homeWcTeam.id] ?? homeWcTeam.id,
    awayFlagCc: WC_CC_MAP[awayWcTeam.id] ?? awayWcTeam.id,
    homePlayers: buildWCTeamPlayers(homeWcTeam),
    awayPlayers: buildWCTeamPlayers(awayWcTeam),
    formation: '4-3-3',
    isPlayoff,
    wcMatch: true,  // ← blokuje přepsání ligovou kosmetikou v match-3d-view.tsx
    // Barvy dresů striktně z PDF databáze — home tým
    cosmetics: {
      shirtColor: homeWcTeam.shirtColor,
      pantsColor: homeWcTeam.pantsColor,
      sleeveLength: 'short',
      sponsorText: '',
      selectedBall: 'classic',
      kit: WC_KITS[homeWcTeam.id],
    },
    // Barvy dresů soupeře striktně z PDF databáze — away tým
    awayCosmetics: {
      shirtColor: awayWcTeam.shirtColor,
      pantsColor: awayWcTeam.pantsColor,
      kit: WC_KITS[awayWcTeam.id],
    },
  };
}

/** Lavička: vlastněné karty mimo základní sestavu, nejlepší první (max 7). Každá karta jen tolikrát, kolikrát ji hráč vlastní. */
export function buildHomeBench(playerData: PlayerData, cards: Record<string, Card>, max = 7): Match3DPlayer[] {
  try {
    setSkillBoost((playerData as any).skillBoost); setSkillSlotsGlobal(playerData);
    const used: Record<string, number> = {};
    (playerData.squad || []).forEach(id => { if (id) used[id] = (used[id] || 0) + 1; });
    const out: Match3DPlayer[] = [];
    const posOf = (c: Card) => (c as any).isGoalkeeper ? 'GK' : undefined;
    const chosen: string[] = ((playerData as any).bench || []).filter((id: any) => id);
    if (chosen.length) {
      chosen.slice(0, max).forEach(id => {
        const card = resolveCard(id, cards, playerData.improvedPlayers?.[id], playerData.cardProgress?.[id]);
        if (card) { const mp = toMatchPlayer(card, out.length); mp.position = posOf(card) || mp.position; out.push(mp); }
      });
      return out;
    }
    (playerData.ownedCards || []).forEach(id => {
      if (used[id]) { used[id]--; return; }
      const card = resolveCard(id, cards, playerData.improvedPlayers?.[id], playerData.cardProgress?.[id]);
      if (card) { const mp = toMatchPlayer(card, out.length); mp.position = posOf(card) || mp.position; out.push(mp); }
    });
    const gk = out.filter(p => p.position === 'GK').sort((a, b) => b.overall - a.overall).slice(0, 1);
    const rest = out.filter(p => p.position !== 'GK').sort((a, b) => b.overall - a.overall).slice(0, max - gk.length);
    return [...rest, ...gk];
  } catch { return []; }
}

export function buildMatch3DConfig(
  playerData: PlayerData,
  gameConfig: GameConfig,
  opponent: { name: string; rating: number; data?: PlayerData | null },
  homeTeamName?: string
): Match3DEngineConfig {
  try {
    const homePlayers = buildHomeTeamFromSquad(
      playerData.squad || [],
      gameConfig.cards || {},
      playerData
    );
    const oppName = opponent?.name || L('match.hud.opponent');

    // PvP proti kamarádovi: pokud máme jeho reálná data s kompletní sestavou
    // (≥6 hráčů — stejné pravidlo jako pro vlastní tým), nasadíme JEHO skutečné
    // karty (jména/pozice/OVR). Jinak (žádná data / neúplná sestava) fallback na
    // ratingový bot jako dřív — beze změny pro Přátelák/Ligu/Turnaje/World Cup,
    // které `opponent.data` nikdy nepředávají.
    const friendSquadSize = opponent?.data?.squad
      ? opponent.data.squad.filter(c => c !== null).length
      : 0;
    const awayPlayers = friendSquadSize >= 6
      ? buildAwayTeamFromSquad(opponent.data as PlayerData, gameConfig.cards || {})
      : buildAwayTeamFromCards(opponent?.rating ?? 65, gameConfig.cards || {}, oppName, oppName.length);

    // VS karta po nástupu (2026-09-26): vlastní klubové logo hráče, pokud si ho nastavil
    // v Profilu (playerData.profile.teamLogoUrl), jinak engine spadne na /logo.png. Soupeř
    // dostane své reálné logo JEN pokud jde o kamaráda s vlastní sestavou (opponent.data) a
    // on si logo nastavil -- jinak (bot) žádné neposíláme a engine ukáže Bažant Soccer logo.
    const homeLogoUrl = playerData.profile?.teamLogoUrl || crestDataUrl((playerData as any).cosmetics || {});
    const awayLogoUrl = (friendSquadSize >= 6 ? (opponent?.data?.profile?.teamLogoUrl || crestDataUrl((opponent?.data as any)?.cosmetics || {})) : botCrestDataUrl(oppName));
    const awayClub = friendSquadSize >= 6 ? ((opponent?.data as any)?.clubName || oppName) : oppName;

    return {
      homeTeamName: safeTeamLabel(
        (playerData as any).clubName || "FC Bažanti Bažantnice",
        L('match.hud.home')
      ),
      awayTeamName: safeTeamLabel(awayClub, L('match.hud.opponent')),
      homeLogoUrl,
      awayLogoUrl,
      homePlayers,
      awayPlayers,
      homeBench: buildHomeBench(playerData, gameConfig.cards || {}),
      playStyle: (playerData as any).playStyle || 'normal',
      gamePlans: ((playerData as any).gamePlans && (playerData as any).gamePlans.length) ? (playerData as any).gamePlans : [{ id: 'default', name: 'Plan 1', style: (playerData as any).playStyle || 'normal', tactic: 'none' }],
      gamePlanId: (playerData as any).defaultGamePlanId || undefined,
      formation: playerData.formation || '4-3-3',
    };
  } catch (err) {
    console.error('[Match3D] buildMatch3DConfig selhalo:', err);
    return {
      homeTeamName: L('match.hud.home'),
      awayTeamName: L('match.hud.opponent'),
      homePlayers: buildHomeTeamFromSquad([], {}, playerData),
      awayPlayers: buildAwayTeamFromRating(L('match.hud.opponent'), 65, 0),
    };
  }
}


/** WC team id -> ISO code for flagcdn.com (flags are images, emoji flags don't render in WebView fonts) */
export const WC_CC_MAP: Record<string,string> = {
  mex:'mx', rsa:'za', kor:'kr', cze:'cz', can:'ca', sui:'ch', qat:'qa', bih:'ba',
  bra:'br', mar:'ma', hai:'ht', sco:'gb-sct', usa:'us', par:'py', aus:'au', tur:'tr',
  ger:'de', cuw:'cw', civ:'ci', ecu:'ec', ned:'nl', jpn:'jp', tun:'tn', swe:'se',
  bel:'be', egy:'eg', irn:'ir', nzl:'nz', esp:'es', cpv:'cv', ksa:'sa', uru:'uy',
  fra:'fr', sen:'sn', nor:'no', irq:'iq', arg:'ar', alg:'dz', aut:'at', jor:'jo',
  por:'pt', uzb:'uz', col:'co', cod:'cd', eng:'gb-eng', cro:'hr', gha:'gh', pan:'pa',
};
