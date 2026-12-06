import type { Card } from '@/lib/definitions';
import { suggestedCardPrice } from '@/lib/card-prices';

/** Aktivní edice hry (zatím): basic, bronz, silver, gold, advent, winter. */
export const ACTIVE_EDITIONS: { id: string; label: string }[] = [
  { id: 'basic', label: 'Basic' }, { id: 'bronz', label: 'Bronz' }, { id: 'silver', label: 'Silver' },
  { id: 'gold', label: 'Gold' }, { id: 'advent', label: 'Advent' }, { id: 'winter_chronicle', label: 'Winter' },
];
export const editionLabel = (id?: string) => ACTIVE_EDITIONS.find(e => e.id === id)?.label || (id ? id : 'Basic');

const isNew = (c: any) => !!(c && (c.templateId || c.stats));

/** Nové karty z vybraných edic (prázdný výběr = všechny aktivní edice). */
export function packPool(cards: Record<string, Card>, editions?: string[]): any[] {
  const eds = editions && editions.length ? editions : ACTIVE_EDITIONS.map(e => e.id);
  return Object.values(cards || {}).filter((c: any) => isNew(c) && eds.includes(c.edition || 'basic'));
}

/** Vylosuje karty z vybraných edic (každá karta stejná šance, duplicity povoleny). */
export function rollPackCards(cards: Record<string, Card>, editions: string[] | undefined, count: number): string[] {
  const pool = packPool(cards, editions);
  if (!pool.length) return [];
  return Array.from({ length: count }, () => pool[Math.floor(Math.random() * pool.length)].id);
}

/** Doporučená cena balíčku = průměrná cena karty podle tabulky × počet × 0,8 (balíček je mírně levnější než koupě jednotlivě). */
export function recommendedPackPrice(cards: Record<string, Card>, editions: string[] | undefined, count: number, factor = 0.8): number {
  const pool = packPool(cards, editions);
  if (!pool.length) return 0;
  const avg = pool.reduce((a, c) => a + suggestedCardPrice(c), 0) / pool.length;
  return Math.max(10, Math.round((avg * count * factor) / 10) * 10);
}
