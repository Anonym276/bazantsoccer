import type { StatKey, CardStats } from './card-model';
import { MAX_TRAINING_LEVEL } from './card-model';

/** Cvičení pro trénink karty (FC Mobile styl): stojí Sílu, trvá krátce, přidá úrovně tréninku a staty. */
export interface Exercise {
  id: string; name: string; icon: string; desc: string;
  minutes: number;           // doba trvání
  power: number;             // spotřeba Síly
  levels: number;            // + úrovně tréninku (součet max 30)
  gains: Partial<Record<StatKey, number>>; // + body statů
}

export const EXERCISES: Exercise[] = [
  { id: 'sprints', name: 'Sprinty', icon: '⚡', desc: 'Krátké výbušné úseky.', minutes: 10, power: 4, levels: 1, gains: { pace: 0.5 } },
  { id: 'hill_runs', name: 'Běh do kopce', icon: '⛰️', desc: 'Rychlost a výdrž v nohách.', minutes: 20, power: 8, levels: 2, gains: { pace: 0.7, stamina: 0.5 } },
  { id: 'finishing', name: 'Zakončení', icon: '🎯', desc: 'Střelba z různých pozic.', minutes: 15, power: 6, levels: 2, gains: { shooting: 1 } },
  { id: 'long_shots', name: 'Střelba zdálky', icon: '🚀', desc: 'Rány z dálky.', minutes: 25, power: 10, levels: 3, gains: { shooting: 1.4, strength: 0.3 } },
  { id: 'passing', name: 'Přihrávková cvičení', icon: '🎯', desc: 'Přesnost krátkých přihrávek.', minutes: 15, power: 6, levels: 2, gains: { passing: 1 } },
  { id: 'long_balls', name: 'Dlouhé nahrávky', icon: '📡', desc: 'Přesnost a síla dlouhých přihrávek.', minutes: 25, power: 10, levels: 3, gains: { passing: 1.4, strength: 0.3 } },
  { id: 'dribble_cones', name: 'Slalom mezi kužely', icon: '🔶', desc: 'Kontrola míče v pohybu.', minutes: 15, power: 6, levels: 2, gains: { dribbling: 1 } },
  { id: 'skill_school', name: 'Škola kliček', icon: '✨', desc: 'Klička za kličkou.', minutes: 30, power: 12, levels: 3, gains: { dribbling: 1.5, pace: 0.3 } },
  { id: 'tackling', name: 'Odebírání míče', icon: '🛡️', desc: 'Skluzy a čtení hry.', minutes: 15, power: 6, levels: 2, gains: { defending: 1 } },
  { id: 'positioning', name: 'Obranné postavení', icon: '🧱', desc: 'Zavírání prostoru.', minutes: 25, power: 10, levels: 3, gains: { defending: 1.4, passing: 0.3 } },
  { id: 'gym', name: 'Posilovna', icon: '🏋️', desc: 'Síla v soubojích.', minutes: 20, power: 8, levels: 2, gains: { strength: 1 } },
  { id: 'endurance', name: 'Vytrvalostní běh', icon: '🫁', desc: 'Výdrž na celý zápas.', minutes: 20, power: 8, levels: 2, gains: { stamina: 1 } },
  { id: 'circuit', name: 'Kondiční okruh', icon: '🔥', desc: 'Celé tělo — víc statů najednou.', minutes: 40, power: 16, levels: 4, gains: { stamina: 0.8, strength: 0.8, pace: 0.4 } },
  { id: 'match_sim', name: 'Zápas v tréninku', icon: '⚽', desc: 'Komplexní — všechno trochu.', minutes: 45, power: 20, levels: 5, gains: { shooting: 0.5, passing: 0.5, dribbling: 0.5, defending: 0.5, stamina: 0.4, strength: 0.4, pace: 0.4 } },
];

/** Probíhající trénink karty. */
export interface CardTraining {
  exerciseIds: string[];
  startTime: number;
  endTime: number;
  levels: number;
  gains: Partial<Record<StatKey, number>>;
  power: number;
}

export const trainingSummary = (ids: string[]) => {
  const ex = EXERCISES.filter(e => ids.includes(e.id));
  const gains: Partial<Record<StatKey, number>> = {};
  ex.forEach(e => (Object.keys(e.gains) as StatKey[]).forEach(k => { gains[k] = Math.round(((gains[k] || 0) + (e.gains[k] || 0)) * 10) / 10; }));
  return {
    minutes: ex.reduce((s, e) => s + e.minutes, 0),
    power: ex.reduce((s, e) => s + e.power, 0),
    levels: ex.reduce((s, e) => s + e.levels, 0),
    gains,
  };
};

export const maxAddableLevels = (current: number) => Math.max(0, MAX_TRAINING_LEVEL - current);

export const fmtDuration = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(sec).padStart(2, '0')}`;
};

/** Použije hotový trénink do postupu karty. */
export const applyTraining = (prog: { trainingLevel: number; rank: number; statBonus?: Partial<Record<StatKey, number>> } | undefined, t: CardTraining) => {
  const p = prog || { trainingLevel: 0, rank: 0 };
  const statBonus: Partial<Record<StatKey, number>> = { ...(p.statBonus || {}) };
  (Object.keys(t.gains) as StatKey[]).forEach(k => { statBonus[k] = Math.round(((statBonus[k] || 0) + (t.gains[k] || 0)) * 10) / 10; });
  return { ...p, trainingLevel: Math.min(MAX_TRAINING_LEVEL, p.trainingLevel + t.levels), statBonus };
};
export type { CardStats };
