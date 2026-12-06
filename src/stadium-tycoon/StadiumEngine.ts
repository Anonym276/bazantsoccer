// @ts-nocheck
/* eslint-disable */
'use client';

// =============================================================
//  StadiumEngine.ts — TypeScript API vrstva pro Stadium Tycoon
// =============================================================
//  Aktuální verze: API hooks + save/load bridge.
//  Plný port Three.js logiky z HTML prototypu proběhne v dalším
//  kroku (engine běží izolovaně v iframe /stadium-tycoon.html).
// =============================================================

export interface StadiumState {
  club: string;
  level: number;
  xp: number;
  money: number;
  coins: number;
  totalEarned: number;
  buildingsBuilt: number;
  exchangeRate: number;
  lastSaved: number;
  title?: string;
}

export interface StadiumOfflineResult {
  seconds: number;
  euros: number;
}

export type StadiumMessageType =
  | 'SYNC_COINS'
  | 'SYNC_STATE'
  | 'GET_STATE'
  | 'STATE_UPDATE'
  | 'READY'
  | 'EXIT';

export interface StadiumMessage {
  type: StadiumMessageType;
  payload?: unknown;
}

// Klíč pro localStorage — musí odpovídat SAVE_KEY v HTML prototypu
const SAVE_KEY = 'stadium_tycoon_save_v17'; // v37 — bumped for the pre-3-building revert (see stadium-tycoon-game.js), sync s public/stadium-tycoon-game.js/league.tsx (musi se shodovat)

export class StadiumEngine {
  private iframeWindow: Window | null = null;
  private messageHandlers: Map<StadiumMessageType, (payload: unknown) => void> = new Map();

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('message', this.handleMessage.bind(this));
    }
  }

  // ─────────────────────────────────────────────────────────────
  //  API HOOK: Synchronizace coinů z hlavní hry → Stadium Tycoon
  //  TODO (příští krok): Propojit s playerData.coins z Firebase.
  //  Zavolej tuto metodu po každé změně coinů hráče v hlavní hře.
  // ─────────────────────────────────────────────────────────────
  public syncWithMainGameCoins(playerCoins: number): void {
    const state = this.getSavedState();
    if (state) {
      // Aktualizuj coins v localStorage tak, aby je Stadium Tycoon viděl
      // při příštím spuštění
      try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (raw) {
          const data = JSON.parse(raw);
          data.coins = playerCoins;
          localStorage.setItem(SAVE_KEY, JSON.stringify(data));
        }
      } catch {
        // Tiché selhání — offline nebo poškozená data
      }
    }
    // Také pošli zprávu do aktivního iframu (pokud je otevřený)
    this.sendMessage({ type: 'SYNC_COINS', payload: { coins: playerCoins } });
    console.log('[StadiumEngine] syncWithMainGameCoins — připraveno k propojení:', playerCoins);
  }

  // ─────────────────────────────────────────────────────────────
  //  API HOOK: Načtení aktuálního stavu stadionu z localStorage
  //  TODO: Použít pro mini-preview v hlavním menu (level, kasa)
  // ─────────────────────────────────────────────────────────────
  public getSavedState(): StadiumState | null {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const d = JSON.parse(raw) as StadiumState;
      // Základní validace
      if (typeof d.money !== 'number') return null;
      return d;
    } catch {
      return null;
    }
  }

  // ─────────────────────────────────────────────────────────────
  //  Bezpečný výpočet offline výdělku (null-checking timestamps)
  //  Volá se PŘED otevřením iframu — výsledek zobrazíme v React UI
  //  pokud chceme "Vítej zpět!" mimo iframe.
  // ─────────────────────────────────────────────────────────────
  public computeOfflineEarnings(): StadiumOfflineResult | null {
    const state = this.getSavedState();

    // NULL-CHECK: chybějící nebo neplatný timestamp → první spuštění
    if (!state || !state.lastSaved || isNaN(state.lastSaved)) {
      return null;
    }

    const now = Date.now();
    const offSec = (now - state.lastSaved) / 1000;

    // Pod 30 sekund → nepočítáme
    if (offSec < 30) return null;

    // Cap: max 48 hodin offline
    const cappedSec = Math.min(offSec, 60 * 60 * 24 * 2);

    // Zjednodušený odhad — přesný výpočet probíhá přímo v engine modulu
    // (recompute() v HTML) s plnou ekonomikou; zde jen hrubá informace
    return { seconds: Math.round(cappedSec), euros: 0 };
  }

  // ─────────────────────────────────────────────────────────────
  //  Zjisti, zda hráč již Stadium Tycoon má uložený stav
  //  (= hráč byl tu dřív, nebude potřeba onboarding)
  // ─────────────────────────────────────────────────────────────
  public hasSavedGame(): boolean {
    return this.getSavedState() !== null;
  }

  // ─────────────────────────────────────────────────────────────
  //  Propoj iframe window pro postMessage komunikaci
  // ─────────────────────────────────────────────────────────────
  public attachIframe(win: Window): void {
    this.iframeWindow = win;
  }

  public detachIframe(): void {
    this.iframeWindow = null;
  }

  // ─────────────────────────────────────────────────────────────
  //  Registrace handleru na příchozí zprávy z iframu
  // ─────────────────────────────────────────────────────────────
  public onMessage(type: StadiumMessageType, handler: (payload: unknown) => void): void {
    this.messageHandlers.set(type, handler);
  }

  // ─────────────────────────────────────────────────────────────
  //  Cleanup
  // ─────────────────────────────────────────────────────────────
  public destroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('message', this.handleMessage.bind(this));
    }
    this.iframeWindow = null;
    this.messageHandlers.clear();
  }

  // ── Private ───────────────────────────────────────────────────

  private sendMessage(msg: StadiumMessage): void {
    try {
      this.iframeWindow?.postMessage(msg, '*');
    } catch {
      // Iframe odpojen nebo cross-origin
    }
  }

  private handleMessage(event: MessageEvent): void {
    const msg = event.data as StadiumMessage;
    if (!msg?.type) return;
    const handler = this.messageHandlers.get(msg.type);
    if (handler) handler(msg.payload);
  }
}

// Singleton instance dostupná přes celou aplikaci
export const stadiumEngine = new StadiumEngine();
