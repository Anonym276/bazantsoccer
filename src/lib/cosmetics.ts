/** Odemykatelná kosmetika (míče, kopačky, dresy, stadiony, emotes…) — ukládá se lokálně. Získává se z eventů, Star Passu, adventu. */
const UNLOCK_KEY = 'bazant.unlocks.v1';
const EVT_KEY = 'bazant.winterChronicle.v1';
import { catalogOf, COLORS_BASIC, COLORS_EARN, CREST_SYMBOLS, type Rarity } from '@/lib/catalog';
export type ItemKind = 'ball' | 'boots' | 'kit' | 'stadium' | 'emote' | 'bg' | 'color' | 'icon' | 'coins' | 'xp';
export type Reward = { kind: ItemKind; id?: string; n?: number; label: string; icon: string };

/** co hráč má od začátku zdarma */
const FREE = new Set(['kit:Pinstripe', 'kit:Chevron', 'kit:Gradient', 'kit:ShoulderStripes', 'kit:Diagonal', 'kit:Navy', 'kit:Amber', 'ball:classic', 'boots:classic-black', 'kit:Classic', 'kit:wc_cze', 'stadium:0', 'emote:😀', 'bg:bg_default', 'bg:bg_pitch', 'ball:bx_0_0', 'ball:bx_1_1', 'boots:bt_0_0', 'boots:bt_1_1', 'kit:kt_0_1', 'kit:kt_1_2']);
export function readUnlocks(): string[] { try { return JSON.parse(localStorage.getItem(UNLOCK_KEY) || '[]'); } catch { return []; } }
export const PRO_FREE = new Set(['pro_red_white', 'pro_white_red', 'pro_sky_white', 'pro_r_red_wave', 'pro_r_white_diamond', 'pro_r_sky_hoops']);
export function isUnlocked(kind: ItemKind, id: string | number): boolean {
  const k = `${kind}:${id}`; if (FREE.has(k)) return true;
  if (kind === 'boots' && String(id).startsWith('bt_pro_')) return true; // nové kopačky zdarma
  if (kind === 'kit' && PRO_FREE.has(String(id))) return true; // jen pár základních profi dresů zdarma, zbytek ze Star Passu / H2H / eventů
  if (kind === 'color' && COLORS_BASIC.includes(String(id))) return true;
  if (kind === 'icon' && CREST_SYMBOLS.find(x => x.id === id)?.free) return true;
  if (typeof window === 'undefined') return true;
  return readUnlocks().includes(k);
}
export function grantUnlock(kind: ItemKind, id: string | number) {
  try { const a = readUnlocks(); const k = `${kind}:${id}`; if (!a.includes(k)) localStorage.setItem(UNLOCK_KEY, JSON.stringify([...a, k])); } catch { /* */ }
}

/** ---- WINTER CHRONICLE (event ve stylu Star Passu): kredit za zápasy a tréninky ---- */
export const EVT_TIERS = 20, EVT_PER_TIER = 150;
export const WINTER_TRACK: Reward[] = [
  { kind: 'coins', n: 500, label: '500', icon: '🪙' },
  { kind: 'ball', id: 'euro_2024', label: 'EURO BALL', icon: '⚽' },
  { kind: 'coins', n: 800, label: '800', icon: '🪙' },
  { kind: 'stadium', id: '1', label: 'STADIUM', icon: '🏟️' },
  { kind: 'boots', id: 'speed-neon', label: 'NEON BOOTS', icon: '👟' },
  { kind: 'coins', n: 1000, label: '1,000', icon: '🪙' },
  { kind: 'kit', id: 'Sky', label: 'SKY KIT', icon: '👕' },
  { kind: 'emote', id: '🔥', label: 'EMOTE', icon: '🔥' },
  { kind: 'coins', n: 1500, label: '1,500', icon: '🪙' },
  { kind: 'ball', id: 'champions', label: 'CHAMPIONS BALL', icon: '⚽' },
  { kind: 'stadium', id: '2', label: 'STADIUM', icon: '🏟️' },
  { kind: 'boots', id: 'ocean-blue', label: 'OCEAN BOOTS', icon: '👟' },
  { kind: 'coins', n: 2000, label: '2,000', icon: '🪙' },
  { kind: 'kit', id: 'Midnight', label: 'MIDNIGHT KIT', icon: '👕' },
  { kind: 'emote', id: '👑', label: 'EMOTE', icon: '👑' },
  { kind: 'stadium', id: '3', label: 'STADIUM', icon: '🏟️' },
  { kind: 'ball', id: 'neon_winter', label: 'NEON WINTER BALL', icon: '⚽' },
  { kind: 'coins', n: 3000, label: '3,000', icon: '🪙' },
  { kind: 'boots', id: 'fire-gold', label: 'GOLD BOOTS', icon: '👟' },
  { kind: 'ball', id: 'fire_ball', label: 'FIRE BALL (PREMIUM)', icon: '🔥' },
];
export type EvtState = { credit: number; claimed: number[] };
export function readEvt(key = EVT_KEY): EvtState { try { const r = JSON.parse(localStorage.getItem(key) || 'null'); if (r) return { credit: r.credit || 0, claimed: r.claimed || [] }; } catch { /* */ } return { credit: 0, claimed: [] }; }
export function writeEvt(s: EvtState, key = EVT_KEY) { try { localStorage.setItem(key, JSON.stringify(s)); } catch { /* */ } }
export function addEventCredit(n: number) { if (typeof window === 'undefined') return; const s = readEvt(); writeEvt({ ...s, credit: Math.min(EVT_TIERS * EVT_PER_TIER, s.credit + Math.max(0, n)) }); }

/** ---- SEASON JOURNEY (Chronicle s úkoly): počítadla aktivit + milníky ---- */
const STAT_KEY = 'bazant.journeyStats.v1';
const JOURNEY_KEY = 'bazant.journeyClaimed.v1';
export type JStat = 'matches' | 'wins' | 'goals' | 'training' | 'daily' | 'minigames';
export function readStats(): Record<JStat, number> { try { return { matches: 0, wins: 0, goals: 0, training: 0, daily: 0, minigames: 0, ...JSON.parse(localStorage.getItem(STAT_KEY) || '{}') }; } catch { return { matches: 0, wins: 0, goals: 0, training: 0, daily: 0, minigames: 0 }; } }
export function bumpStat(k: JStat, n = 1) { if (typeof window === 'undefined') return; try { const s = readStats(); s[k] += n; localStorage.setItem(STAT_KEY, JSON.stringify(s)); } catch { /* */ } }
export type Mission = { id: string; stat: JStat; goal: number; title: string; reward: Reward };
export const JOURNEY: Mission[] = [
  { id: 'm1', stat: 'matches', goal: 3, title: 'Play 3 matches', reward: { kind: 'coins', n: 400, label: '400', icon: '🪙' } },
  { id: 'm2', stat: 'wins', goal: 3, title: 'Win 3 matches', reward: { kind: 'ball', id: 'euro_2024', label: 'EURO BALL', icon: '⚽' } },
  { id: 'm3', stat: 'goals', goal: 10, title: 'Score 10 goals', reward: { kind: 'boots', id: 'fire-gold', label: 'GOLD BOOTS', icon: '👟' } },
  { id: 'm4', stat: 'training', goal: 5, title: 'Finish 5 trainings', reward: { kind: 'emote', id: '💪', label: 'EMOTE', icon: '💪' } },
  { id: 'm5', stat: 'daily', goal: 5, title: 'Log in on 5 days', reward: { kind: 'kit', id: 'Checker', label: 'CHECKER KIT', icon: '👕' } },
  { id: 'm6', stat: 'minigames', goal: 5, title: 'Play 5 minigames', reward: { kind: 'stadium', id: '5', label: 'STADIUM', icon: '🏟️' } },
  { id: 'm7', stat: 'wins', goal: 10, title: 'Win 10 matches', reward: { kind: 'coins', n: 3000, label: '3,000', icon: '🪙' } },
  { id: 'm8', stat: 'goals', goal: 30, title: 'Score 30 goals', reward: { kind: 'ball', id: 'retro_leather', label: 'RETRO BALL', icon: '⚽' } },
  { id: 'm9', stat: 'matches', goal: 25, title: 'Play 25 matches', reward: { kind: 'kit', id: 'Sash', label: 'SASH KIT', icon: '👕' } },
  { id: 'm10', stat: 'wins', goal: 25, title: 'Win 25 matches', reward: { kind: 'xp', n: 800, label: '800 XP', icon: '⭐' } },
];
export function readJourney(): string[] { try { return JSON.parse(localStorage.getItem(JOURNEY_KEY) || '[]'); } catch { return []; } }
export function writeJourney(a: string[]) { try { localStorage.setItem(JOURNEY_KEY, JSON.stringify(a)); } catch { /* */ } }

/** ---- ADVENTNÍ KALENDÁŘ 1.–24.12. ---- */
const ADV_KEY = 'bazant.advent.v1';
export const ADVENT: Reward[] = Array.from({ length: 24 }, (_, i) => {
  const d = i + 1;
  const sp: Record<number, Reward> = {
    6: { kind: 'ball', id: 'retro_leather', label: 'RETRO BALL', icon: '⚽' },
    12: { kind: 'boots', id: 'speed-neon', label: 'NEON BOOTS', icon: '👟' },
    18: { kind: 'kit', id: 'Forest', label: 'FOREST KIT', icon: '👕' },
    24: { kind: 'ball', id: 'fire_ball', label: 'FIRE BALL', icon: '🎁' },
    9: { kind: 'emote', id: '🥳', label: 'EMOTE', icon: '🥳' },
    15: { kind: 'stadium', id: '4', label: 'STADIUM', icon: '🏟️' },
    21: { kind: 'kit', id: 'Hoops', label: 'HOOPS KIT', icon: '👕' },
  };
  return sp[d] || (d % 4 === 0 ? { kind: 'xp', n: 300, label: '300 XP', icon: '⭐' } : { kind: 'coins', n: 200 + d * 40, label: String(200 + d * 40), icon: '🪙' });
});
export function readAdvent(): number[] { try { return JSON.parse(localStorage.getItem(ADV_KEY + ':' + new Date().getFullYear()) || '[]'); } catch { return []; } }
export function writeAdvent(a: number[]) { try { localStorage.setItem(ADV_KEY + ':' + new Date().getFullYear(), JSON.stringify(a)); } catch { /* */ } }
/** den v prosinci (1–31) nebo 0 mimo prosinec */
export function decemberDay(d = new Date()): number { return d.getMonth() === 11 ? d.getDate() : 0; }

/** sdílená data pro Locker Room a vizuály odměn */
export const STADIUMS = [
  { name: "Městský stadion – den", img: "/events/photos/p19918607.jpg" },
  { name: "Allianz Arenaa", img: "/events/stadiums/stadium-01.jpg" },
  { name: "Wembley Stadiumm", img: "/events/stadiums/stadium-03.jpg" },
  { name: "San Siroo", img: "/events/stadiums/stadium-04.jpg" },
  { name: "Santiago Bernabéuu", img: "/events/stadiums/stadium-05.jpg" },
  { name: "Maracanaa", img: "/events/stadiums/stadium-06.jpg" },
  { name: "Signal Iduna Parkk", img: "/events/stadiums/stadium-07.jpg" },
  { name: "Johan Cruyff Arenaa", img: "/events/stadiums/stadium-08.jpg" },
  { name: "Sincil Bankk", img: "/events/stadiums/stadium-10.jpg" },
  { name: "Carrow Roadd", img: "/events/stadiums/stadium-12.jpg" },
  { name: "Newport Stadiumm", img: "/events/stadiums/stadium-13.jpg" },
  { name: "Stadion Ludowyy", img: "/events/stadiums/stadium-16.jpg" },
  { name: "Camp Noww", img: "/events/stadiums/stadium-02.jpg" },
  { name: "Anfieldd", img: "/events/stadiums/stadium-09.jpg" },
  { name: "St James' Parkk", img: "/events/stadiums/stadium-17.jpg" },
  { name: "Kadriorg Stadiumm", img: "/events/stadiums/stadium-11.jpg" },
  { name: "Stadion Uniii", img: "/events/stadiums/stadium-14.jpg" },
];
/** Vylosuje náhodnou věc, kterou hráč ještě nemá (váhy podle vzácnosti); vrací Reward nebo null, když už má všechno. */
const RW: Record<Rarity, number> = { common: 60, rare: 28, epic: 9, legendary: 3 };
export function randomUnlock(kind: 'ball' | 'boots' | 'kit' | 'bg' | 'color' | 'icon', minRarity: Rarity = 'common'): Reward | null {
  const order: Rarity[] = ['common', 'rare', 'epic', 'legendary'];
  const base: { id: string; name: string; rarity: Rarity }[] = kind === 'color' ? COLORS_EARN : kind === 'icon' ? CREST_SYMBOLS.filter(x => !x.free) : catalogOf(kind);
  const pool = base.filter(i => !(kind === 'kit' && i.id.startsWith('wc_')) && order.indexOf(i.rarity) >= order.indexOf(minRarity) && !isUnlocked(kind, i.id));
  if (!pool.length) return null;
  const tot = pool.reduce((a, i) => a + RW[i.rarity], 0); let r = Math.random() * tot;
  const it = pool.find(i => (r -= RW[i.rarity]) <= 0) || pool[0];
  const icon = kind === 'ball' ? '⚽' : kind === 'boots' ? '👟' : kind === 'kit' ? '👕' : kind === 'color' ? '🎨' : kind === 'icon' ? '🛡️' : '🖼️';
  return { kind, id: it.id, label: it.name.toUpperCase(), icon };
}
