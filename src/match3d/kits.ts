// 2026-11-23 — real-looking national kits (pattern + secondary color + trim) for the 48 World Cup
// teams. Base shirt/pants colors still come from lib/world-cup-data.ts; this adds what makes a kit
// recognizable (Argentina stripes, Croatia checkers, Brazil green collar...). Applied as a tiny
// shader patch on the shirt material in player-assets.ts (no UVs needed).
export type KitPattern = 'plain' | 'stripes' | 'hoops' | 'checker' | 'sash' | 'halves' | 'shoulders' | 'pinstripes' | 'gradient' | 'chevron' | 'shoulderstripes' | 'diagonal' | 'band';
export type KitCollar = 'v' | 'crew' | 'polo';
export interface KitSpec { pattern: KitPattern; c2: string; trim?: string; sleeve?: string; tone?: number; collar?: KitCollar; }

const W = '#f5f5f5', R = '#cc1111', B = '#1144cc', N = '#001166', K = '#1a1a1a', Y = '#ffdd00',
      G = '#1a7a1a', GD = '#006633', O = '#ff6600', LB = '#6eb4db';
const k = (pattern: KitPattern, c2: string, trim?: string, o: { sleeve?: string; tone?: number; collar?: KitCollar } = {}): KitSpec => ({ pattern, c2, trim, ...o });

export const WC_KITS: Record<string, KitSpec> = {
  // tone: 1 = jemné diagonální žebrování, 2 = kosočtverce, 3 = vlnitý/geometrický vzor (tón v tónu jako na reálných dresech)
  mex: k('plain', GD, W, { tone: 3, collar: 'crew' }), rsa: k('plain', GD, GD, { sleeve: GD, tone: 1, collar: 'v' }), kor: k('plain', K, K, { tone: 1, collar: 'crew' }),
  cze: k('plain', B, B, { tone: 2, collar: 'polo' }), can: k('plain', W, W, { tone: 2, collar: 'crew' }), sui: k('plain', W, W, { tone: 1, collar: 'polo' }),
  qat: k('plain', W, W, { tone: 1, collar: 'crew' }), bih: k('plain', Y, Y, { tone: 2, collar: 'v' }),
  bra: k('plain', G, G, { tone: 1, collar: 'v' }), mar: k('plain', GD, GD, { tone: 3, collar: 'crew' }), hai: k('plain', R, R, { tone: 1, collar: 'crew' }), sco: k('plain', W, W, { tone: 2, collar: 'polo' }),
  usa: k('sash', '#cc1111', N, { tone: 2, collar: 'crew' }), par: k('stripes', W, R, { collar: 'v' }), aus: k('plain', GD, GD, { tone: 1, collar: 'v' }), tur: k('plain', W, W, { tone: 3, collar: 'crew' }),
  ger: k('shoulderstripes', K, K, { tone: 1, collar: 'polo' }), cuw: k('plain', Y, Y, { tone: 1, collar: 'crew' }), civ: k('plain', GD, GD, { tone: 2, collar: 'v' }), ecu: k('plain', B, B, { tone: 1, collar: 'v' }),
  ned: k('plain', K, K, { tone: 3, collar: 'v' }), jpn: k('plain', '#0a2a7a', W, { tone: 3, collar: 'crew' }), tun: k('plain', R, R, { tone: 1, collar: 'crew' }), swe: k('plain', B, B, { tone: 1, collar: 'v' }),
  bel: k('plain', K, Y, { tone: 3, collar: 'crew' }), egy: k('plain', K, K, { tone: 1, collar: 'crew' }), irn: k('plain', R, R, { tone: 1, collar: 'crew' }), nzl: k('plain', K, K, { tone: 1, collar: 'v' }),
  esp: k('plain', Y, Y, { tone: 2, collar: 'v' }), cpv: k('plain', R, R, { tone: 1, collar: 'crew' }), ksa: k('plain', W, W, { tone: 1, collar: 'polo' }), uru: k('plain', K, K, { tone: 1, collar: 'polo' }),
  fra: k('plain', R, R, { tone: 2, collar: 'polo' }), sen: k('plain', GD, GD, { tone: 3, collar: 'crew' }), nor: k('plain', N, W, { tone: 1, collar: 'v' }), irq: k('plain', GD, GD, { tone: 1, collar: 'crew' }),
  arg: k('stripes', W, N, { tone: 1, collar: 'polo' }), alg: k('plain', GD, GD, { tone: 3, collar: 'crew' }), aut: k('plain', W, W, { tone: 2, collar: 'v' }), jor: k('plain', R, R, { tone: 1, collar: 'crew' }),
  por: k('plain', GD, GD, { tone: 3, collar: 'polo' }), uzb: k('plain', B, B, { tone: 3, collar: 'crew' }), col: k('plain', B, R, { tone: 1, collar: 'v' }), cod: k('plain', Y, Y, { tone: 2, collar: 'crew' }),
  eng: k('plain', N, R, { tone: 2, collar: 'polo' }), cro: k('checker', W, N, { collar: 'crew' }), gha: k('plain', Y, K, { tone: 3, collar: 'crew' }), pan: k('plain', B, B, { tone: 1, collar: 'v' }),
};

// Presets the "Můj tým" customization offers for the player's own club kit.
export const KIT_PATTERNS: { id: KitPattern; label: string }[] = [
  { id: 'plain', label: 'Jednobarevný' },
  { id: 'stripes', label: 'Svislé pruhy' },
  { id: 'hoops', label: 'Vodorovné pruhy' },
  { id: 'checker', label: 'Kostky' },
  { id: 'sash', label: 'Šerpa' },
  { id: 'halves', label: 'Půlený' },
  { id: 'shoulders', label: 'Ramena' },
  { id: 'pinstripes', label: 'Žíhání' },
  { id: 'gradient', label: 'Přechod' },
  { id: 'chevron', label: 'Šípy' },
  { id: 'shoulderstripes', label: 'Pruhy na ramenou' },
  { id: 'diagonal', label: 'Diagonála' },
  { id: 'band', label: 'Pás na hrudi' },
];
