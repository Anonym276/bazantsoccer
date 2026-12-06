'use client';

/**
 * Tenká, bezpečná obálka nad @capacitor/haptics.
 *
 * ÚČEL: čistě kosmetická/hmatová vrstva pro nový FC-Mobile-styl UI.
 * Nikdy nesmí ovlivnit herní logiku ani vyhodit chybu, která by shodila
 * kliknutí — na webu (i bez Capacitoru běžícího nativně) prostě potichu
 * neudělá nic.
 *
 * Použití:
 *   import { hapticLight, hapticHeavy, hapticVibrate } from '@/lib/haptics';
 *   onClick={() => { hapticLight(); doTheRealThing(); }}
 */

import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { uiClick } from '@/lib/ui-sounds';

// Capacitor.isNativePlatform() by vyžadoval import celého @capacitor/core
// Capacitor objektu jen kvůli jedné podmínce navíc — místo toho se spoléháme
// na to, že @capacitor/haptics na webu (bez nativního mostu) buď tiše no-opne,
// nebo vyhodí chybu, kterou tady vždy polykáme. Funkčně identické, o jeden
// import méně v hot-path kliknutí.

async function safeImpact(style: ImpactStyle) {
  try {
    await Haptics.impact({ style });
  } catch {
    // Web / simulátor / plugin nedostupný — ticho, nic se nestalo.
  }
}

/** Lehký "ťuk" — běžné kliknutí na tlačítko, dlaždici, navigaci, PvP výzvu. */
export function hapticLight() {
  uiClick();
  void safeImpact(ImpactStyle.Light);
}

/** Střední ráz — potvrzení akce, přepnutí důležitého přepínače. */
export function hapticMedium() {
  void safeImpact(ImpactStyle.Medium);
}

/** Těžký ráz — kritické momenty: otevření balíčku v obchodě, výhra v zápase. */
export function hapticHeavy() {
  void safeImpact(ImpactStyle.Heavy);
}

/** Notifikační vibrace (delší/výraznější) pro velké odměny / výhry. */
export function hapticVibrate() {
  (async () => {
    try {
      await Haptics.vibrate();
    } catch {
      // no-op na webu
    }
  })();
}
