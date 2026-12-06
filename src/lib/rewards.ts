/**
 * Obecný balíček odměn — používá ho obchod (vlastní nabídky) i dárkové kódy.
 * Kombinuje pevné odměny a náhodné (resources / karty), vše se dá nastavit v adminu nebo CSV.
 */
export type ResourceKind = 'coins' | 'power' | 'rankPoints';
export const RESOURCE_LABEL: Record<ResourceKind, string> = { coins: 'coinů', power: 'Síly', rankPoints: 'rank-up bodů' };

export interface RewardBundle {
  coins?: number;
  power?: number;
  rankPoints?: number;
  /** konkrétní karty (ID) */
  cardIds?: string[];
  /** N náhodných nových karet, volitelně s rozsahem OVR a edicí */
  randomCards?: { count: number; minOvr?: number; maxOvr?: number; edition?: string };
  /** N náhodných „hodů“ resources: každý hod = náhodný druh z `kinds` a množství min–max */
  randomResources?: { rolls: number; kinds: ResourceKind[]; min: number; max: number };
}

export interface BundleResult { coins: number; power: number; rankPoints: number; cardIds: string[]; summary: string[] }

const ri = (a: number, b: number, rng: () => number) => a + Math.floor(rng() * (Math.max(a, b) - a + 1));

export function bundleSummary(b?: RewardBundle): string {
  if (!b) return '—';
  const p: string[] = [];
  if (b.coins) p.push(`${b.coins} coinů`);
  if (b.power) p.push(`${b.power} Síly`);
  if (b.rankPoints) p.push(`${b.rankPoints} rank-up b.`);
  if (b.cardIds?.length) p.push(`karty: ${b.cardIds.join(', ')}`);
  if (b.randomCards?.count) { const r = b.randomCards; p.push(`${r.count}× náhodná karta${r.minOvr || r.maxOvr ? ` (OVR ${r.minOvr ?? 1}–${r.maxOvr ?? 30})` : ''}${r.edition ? ` [${r.edition}]` : ''}`); }
  if (b.randomResources?.rolls) { const r = b.randomResources; p.push(`${r.rolls}× náhodné resources (${r.kinds.map(k => RESOURCE_LABEL[k]).join('/')}, ${r.min}–${r.max})`); }
  return p.join(' + ') || 'prázdné';
}

/** Vyhodnotí balíček (náhodné části se hodí tady). `owned` = karty, které hráč už má (nové se nevybírají znovu). */
export function rollBundle(b: RewardBundle, cards: Record<string, { overall: number; edition?: string }>, owned: string[], rng: () => number = Math.random): BundleResult {
  const r: BundleResult = { coins: b.coins || 0, power: b.power || 0, rankPoints: b.rankPoints || 0, cardIds: [], summary: [] };
  const have = new Set(owned);
  for (const id of b.cardIds || []) if (cards[id] && !have.has(id)) { r.cardIds.push(id); have.add(id); }
  if (b.randomCards?.count) {
    const { count, minOvr = 0, maxOvr = 999, edition } = b.randomCards;
    const pool = Object.keys(cards).filter(id => !have.has(id) && cards[id].overall >= minOvr && cards[id].overall <= maxOvr && (!edition || cards[id].edition === edition));
    for (let i = 0; i < count && pool.length; i++) { const id = pool.splice(Math.floor(rng() * pool.length), 1)[0]; r.cardIds.push(id); have.add(id); }
  }
  if (b.randomResources?.rolls && b.randomResources.kinds.length) {
    const { rolls, kinds, min, max } = b.randomResources;
    for (let i = 0; i < rolls; i++) { const k = kinds[Math.floor(rng() * kinds.length)]; r[k] += ri(min, max, rng); }
  }
  if (r.coins) r.summary.push(`${r.coins} coinů`);
  if (r.power) r.summary.push(`${r.power} Síly`);
  if (r.rankPoints) r.summary.push(`${r.rankPoints} rank-up bodů`);
  if (r.cardIds.length) r.summary.push(`${r.cardIds.length} ${r.cardIds.length === 1 ? 'karta' : 'karet'}`);
  return r;
}

/**
 * CSV pro hromadné dárkové kódy. Hlavička (pořadí libovolné, vše kromě code volitelné):
 * code,coins,power,rankPoints,cardIds,randomCards,randomMinOvr,randomMaxOvr,randomEdition,randomRolls,randomKinds,randomMin,randomMax
 * cardIds odděluj středníkem (a;b), randomKinds také (coins;power;rankPoints). Oddělovač , nebo ;
 */
export function parseBundleCsv(text: string): { code: string; bundle: RewardBundle }[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const delim = lines[0].includes('\t') ? '\t' : (lines[0].split(',').length >= lines[0].split(';').length ? ',' : ';');
  const head = lines[0].split(delim).map(h => h.trim().toLowerCase());
  const out: { code: string; bundle: RewardBundle }[] = [];
  for (const line of lines.slice(1)) {
    const c = line.split(delim); const g = (k: string) => (c[head.indexOf(k.toLowerCase())] || '').trim(); const n = (k: string) => Number(g(k)) || 0;
    const code = g('code').toUpperCase(); if (!code) continue;
    const b: RewardBundle = {};
    if (n('coins')) b.coins = n('coins');
    if (n('power')) b.power = n('power');
    if (n('rankPoints')) b.rankPoints = n('rankPoints');
    const ids = g('cardIds').split(/[;|]/).map(s => s.trim()).filter(Boolean); if (ids.length) b.cardIds = ids;
    if (n('randomCards')) b.randomCards = { count: n('randomCards'), minOvr: n('randomMinOvr') || undefined, maxOvr: n('randomMaxOvr') || undefined, edition: g('randomEdition') || undefined };
    const kinds = g('randomKinds').split(/[;|]/).map(s => s.trim()).filter(k => k === 'coins' || k === 'power' || k === 'rankPoints') as ResourceKind[];
    if (n('randomRolls') && kinds.length) b.randomResources = { rolls: n('randomRolls'), kinds, min: n('randomMin') || 1, max: n('randomMax') || n('randomMin') || 1 };
    out.push({ code, bundle: b });
  }
  return out;
}
