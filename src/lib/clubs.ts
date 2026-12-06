"use client";
import { useSyncExternalStore } from 'react';

/** Klub (bažantí tým) — jen název a logo; na kartě se zobrazuje samotné logo. Ukládá se do game/config.clubs. */
export interface Club { id: string; name: string; logo: string; /** hlavní + vedlejší barva klubu (pro klubové karty) */ colors?: [string, string] }

let clubs: Record<string, Club> = {};
const subs = new Set<() => void>();
export function setClubs(map: Record<string, Club> | undefined) { clubs = map || {}; subs.forEach(f => f()); }
export function getClubs() { return clubs; }
export function useClubs(): Record<string, Club> {
  return useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb); }; }, () => clubs, () => clubs);
}
