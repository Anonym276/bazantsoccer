/** Ceny karet v obchodě — podle tabulky "ceny karet": cena za hodnocení (OVR) + příplatek za edici. */
const OVR_PRICE: Record<number, number> = {
  6: 20, 7: 30, 8: 40, 9: 50, 10: 70, 11: 80, 12: 100, 13: 150, 14: 225, 15: 275, 16: 350, 17: 450, 18: 500, 19: 600,
  20: 700, 21: 850, 22: 1000, 23: 1200, 24: 1400, 25: 1600, 26: 1800, 27: 2000, 28: 2100, 29: 2200, 30: 2300,
};

/** Příplatek za edici (list "Cenny edic"). Neuvedené edice = 0 (cenu lze v adminu ručně upravit). */
const EDITION_PRICE: Record<string, number> = {
  basic: 0, bronz: 50, silver: 100, gold: 250, training: 100, TOTY: 1000,
  halloween: 200, advent: 200, winter_chronicle: 200, snow: 200, christmas: 200, silvestr: 200, velikonoce: 200, easter: 200,
};

export function ratingPrice(overall: number): number {
  const o = Math.round(Number(overall) || 0);
  if (o <= 6) return OVR_PRICE[6];
  if (o >= 30) return OVR_PRICE[30];
  return OVR_PRICE[o];
}

export function editionPrice(edition?: string): number { return EDITION_PRICE[edition || 'basic'] ?? 0; }

export function suggestedCardPrice(card: { overall?: number; edition?: string }): number {
  return ratingPrice(card.overall || 0) + editionPrice(card.edition);
}
