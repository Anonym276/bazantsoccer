'use client';

import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/lib/i18n-context';
import { useAudio } from '../audio-provider';
import { hapticLight, hapticMedium, hapticHeavy, hapticVibrate } from '@/lib/haptics';

interface StadiumTycoonScreenProps {
  onExit: () => void;
  playerCoins?: number;
  /**
   * Voláno, když hráč ve Stadion Tycoonu potvrdí směnu coinů z hlavní hry
   * za eura stadionu. Rodič (game-client.tsx) odečte coiny ze skutečných
   * dat hráče (Firestore) — stadion sám o sobě reálné coiny nespravuje,
   * jen si je zrcadlí přes postMessage.
   */
  onExchangeCoins?: (amount: number) => void;
  /**
   * Aktuální kurz směnárny (kolik eur dostane hráč za 1 coin), nastavený
   * v admin panelu (gameConfig.settings.stadiumExchangeRate). Posílá se do
   * iframu přes postMessage, takže se dá kdykoliv změnit bez hardcodování.
   */
  exchangeRate?: number;
  /**
   * Poslední uložený stav Stadion Tycoonu z Firestore (users/{uid}.stadiumTycoon),
   * pokud existuje — např. hráč hrál naposledy na jiném zařízení/prohlížeči.
   * Pošle se do iframu hned po jeho načtení (BOOT), ať se hra může sama
   * rozhodnout, jestli je novější než ta v jejím localStorage.
   */
  remoteSave?: unknown;
  /**
   * Voláno, když hra pošle CLOUD_SYNC (throttlovaně, viz stadium-tycoon-game.js
   * cloudSync()) — rodič (game-client.tsx) tenhle stav nenápadně zapíše do
   * Firestore, ať progres ve Stadion Tycoonu přežije i smazání dat prohlížeče
   * / přechod na jiné zařízení, ne jen restart dev serveru.
   */
  onCloudSync?: (state: unknown) => void;
}

/**
 * StadiumTycoonScreen — SPA-style overlay, žádné URL přesměrování.
 *
 * Hra běží v přímém same-origin iframu (src="/stadium_tycoon.html"),
 * takže localStorage je spolehlivě sdílený a trvalý na všech platformách
 * (web, Android, iOS/Capacitor). DOMContentLoaded v iframu proběhne
 * normálně. URL stránky se nemění — jsme stále na hlavní cestě.
 *
 * Požadavek: public/stadium_tycoon.html (podtržítko, ne pomlčka).
 */
export default function StadiumTycoonScreen({
  onExit,
  playerCoins = 0,
  onExchangeCoins,
  exchangeRate = 1,
  remoteSave,
  onCloudSync,
}: StadiumTycoonScreenProps) {
  const { t } = useLanguage();
  const { stopBackgroundMusic, playBackgroundMusic } = useAudio();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  // Naslouchej postMessage ze stadium iframu — EXIT (opustit stadion) a
  // EXCHANGE_COINS (hráč ve směnárně potvrdil směnu coinů za eura).
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (e.data?.type === 'EXIT') onExit();
      if (e.data?.type === 'CLOUD_SYNC') {
        onCloudSync?.(e.data?.payload);
      }
      if (e.data?.type === 'EXCHANGE_COINS') {
        const amount = Number(e.data?.payload?.amount);
        if (Number.isFinite(amount) && amount > 0) {
          onExchangeCoins?.(Math.floor(amount));
        }
      }
      // Haptický most (bod 3 zadání) — Stadium Tycoon běží v izolovaném
      // same-origin iframu bez přímého přístupu k @capacitor/haptics, tak
      // posílá postMessage (viz hapticBridge ve stadium-tycoon-game.js) a
      // tady zavoláme skutečnou nativní haptiku za něj.
      if (e.data?.type === 'HAPTIC') {
        const style = e.data?.payload?.style;
        if (style === 'heavy') hapticHeavy();
        else if (style === 'medium') hapticMedium();
        else if (style === 'vibrate') hapticVibrate();
        else hapticLight();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onExit, onExchangeCoins, onCloudSync]);

  // Dokud je Stadium Tycoon otevřený, hraje jeho vlastní chillová hudba
  // (generovaná přímo v iframu přes Web Audio API, viz AudioSys v
  // stadium-tycoon-game.js) — hudba hlavní hry "Bažant Soccer" se na tu
  // dobu úplně vypne a po opuštění stadionu (unmount této obrazovky) se
  // zase obnoví (bod 2 zadání).
  useEffect(() => {
    stopBackgroundMusic();
    return () => {
      playBackgroundMusic();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Drž coiny v iframu synchronizované se skutečným zůstatkem hráče —
  // při startu i po každé změně (např. po výhře zápasu v hlavní hře).
  useEffect(() => {
    if (status !== 'ready') return;
    try {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'SYNC_COINS', payload: { coins: playerCoins } },
        '*'
      );
    } catch {
      // Iframe odpojen nebo cross-origin — tiché selhání.
    }
  }, [status, playerCoins]);

  // Drž kurz směnárny v iframu synchronizovaný s hodnotou z admin panelu —
  // při startu i po každé změně, aby šel kurz kdykoliv upravit bez buildu.
  useEffect(() => {
    if (status !== 'ready') return;
    try {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'SYNC_EXCHANGE_RATE', payload: { rate: exchangeRate } },
        '*'
      );
    } catch {
      // Iframe odpojen nebo cross-origin — tiché selhání.
    }
  }, [status, exchangeRate]);

  useEffect(() => {
    // PŘÍMÝ same-origin iframe src — ŽÁDNÝ blob: URL.
    //
    // Dřív se HTML fetchovalo a vkládalo do Blob → URL.createObjectURL a to
    // se nastavilo jako src iframu (s <base> injektovanou pro jistotu).
    // V teorii měl blob: URL zdědit origin stránky, která ho vytvořila, ale
    // v praxi (hlavně WebKit/Capacitor WebView na iOS) se dokumenty
    // načtené z blob: URL v iframu chovají jako izolovaný/efemérní origin
    // pro účely úložiště — localStorage uvnitř iframu se tak nikdy spolehlivě
    // nepersistoval a po refreshi/restartu aplikace zmizel celý postup hráče.
    //
    // /stadium_tycoon.html je normální statický soubor (Next.js `public/`),
    // takže nastavení iframe.src přímo na něj běží ve SKUTEČNĚM stejném
    // originu jako hlavní aplikace na všech platformách (web, Android,
    // iOS) a localStorage je tam spolehlivý a trvalý. Soubor si sám nese
    // <base href="/"> pro absolutní odkazy na /stadium-tycoon-game.js a
    // /three.module.min.js, takže žádná dodatečná úprava HTML není potřeba.
    if (iframeRef.current) {
      iframeRef.current.src = '/stadium_tycoon.html';
    }
  }, []);

  const handleLoad = () => {
    setStatus('ready');
    // BOOT — pošli případný uložený stav z Firestore hned, jak je iframe
    // připravený naslouchat (viz window.addEventListener('message', ...)
    // v stadium-tycoon-game.js). Hra sama porovná časová razítka a použije,
    // co je novější — takže tohle nikdy nepřepíše čerstvější lokální postup.
    try {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'BOOT', payload: { remoteState: remoteSave ?? null } },
        '*'
      );
    } catch {
      // Iframe odpojen nebo cross-origin — tiché selhání.
    }
  };
  const handleError = () => setStatus('error');

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: '#10141a',
        overflow: 'hidden',
      }}
    >
      {/* Loading spinner */}
      {status === 'loading' && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
            zIndex: 1999,
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              width: 46,
              height: 46,
              border: '5px solid #243349',
              borderTopColor: '#2bb673',
              borderRadius: '50%',
              animation: 'st-spin 1s linear infinite',
            }}
          />
          <p style={{ color: '#8aa0bd', fontSize: 13 }}>{t('stadium.tycoonLoading')}</p>
          <style>{`@keyframes st-spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      )}

      {/* Chybový stav — soubor nenalezen */}
      {status === 'error' && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 24,
            textAlign: 'center',
            zIndex: 1999,
          }}
        >
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#ffd35a" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 15c0-4.2 4-7.5 9-7.5s9 3.3 9 7.5-4 4.5-9 4.5-9-.3-9-4.5z" />
            <path d="M3 15v2.6c0 1.3 4 2.4 9 2.4s9-1.1 9-2.4V15" />
          </svg>
          <h2 style={{ color: '#ffd35a', fontSize: 20, fontWeight: 800 }}>Stadium Tycoon</h2>
          <p style={{ color: '#8aa0bd', fontSize: 14, maxWidth: 340, lineHeight: 1.6 }}>
            {t('stadium.tycoonErrorDesc1')}{' '}
            <code style={{ color: '#7ef0ac', fontSize: 12 }}>
              public/stadium_tycoon.html
            </code>{' '}
            {t('stadium.tycoonErrorDesc2')}
          </p>
          <button
            onClick={onExit}
            style={{
              marginTop: 8,
              padding: '12px 24px',
              background: '#2bb673',
              color: '#04130b',
              border: 'none',
              borderRadius: 12,
              fontWeight: 800,
              fontSize: 15,
              cursor: 'pointer',
            }}
          >
            {t('stadium.backToMenu')}
          </button>
        </div>
      )}

      {/*
        Přímý same-origin iframe — vlastní document context, DOMContentLoaded proběhne normálně.
        src se nastavuje přímo přes useEffect na /stadium_tycoon.html (žádný blob).
        URL hlavní stránky se NEMĚNÍ — čistý SPA styl.
      */}
      <iframe
        ref={iframeRef}
        onLoad={handleLoad}
        onError={handleError}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          border: 'none',
          opacity: status === 'ready' ? 1 : 0,
          transition: 'opacity 0.3s',
        }}
        title="Stadium Tycoon"
        allow="accelerometer; autoplay"
        sandbox="allow-scripts allow-same-origin"
      />
    </div>
  );
}
