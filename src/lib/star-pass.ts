/** Star Pass — postup se ukládá lokálně (zatím bez serveru). Kredit: 250 na level, max 30 levelů. */
const KEY = 'fc_star_pass_v1';
export const PASS_LEVELS = 30;
export const PASS_PER_LEVEL = 150;
export type PassState = { credit: number; claimed: number[]; day: string; dayCredit: number };
const today = () => new Date().toISOString().slice(0, 10);
export const DAY_LIMIT = 2000;
export function readPass(): PassState {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (r) return { credit: r.credit || 0, claimed: r.claimed || [], day: r.day || '', dayCredit: r.day === today() ? r.dayCredit || 0 : 0 };
  } catch {}
  return { credit: 0, claimed: [], day: '', dayCredit: 0 };
}
export function writePass(s: PassState) { try { localStorage.setItem(KEY, JSON.stringify({ ...s, day: today() })); } catch {} }
/** Přidá kredit (respektuje denní limit). Vrací skutečně přidaný kredit. */
export function addPassXp(n: number): number {
  const s = readPass();
  const add = Math.max(0, Math.min(n, DAY_LIMIT - s.dayCredit, PASS_LEVELS * PASS_PER_LEVEL - s.credit));
  if (add > 0) writePass({ ...s, credit: s.credit + add, dayCredit: s.dayCredit + add });
  try { import('@/lib/cosmetics').then(m => m.addEventCredit(Math.max(n, 0))); } catch { /* */ }
  return add;
}
