'use client';

// ============================================================
//  LanguageFlagMenu — tlačítko s vlajkou aktuálního jazyka v horní
//  liště, po kliknutí rozbalí dropdown se 4 jazyky (cs/en/es/de).
//  Výběr okamžitě přepne `currentLang` přes LanguageProvider, což
//  překreslí celou appku (žádný reload stránky), a uloží volbu do
//  localStorage (`game_language`) pro perzistenci mezi restarty.
//
//  Poznámka k iOS/App Store: emoji vlajek (regional indicator
//  sekvence) se na některých iOS/Safari renderech (a v některých
//  webview kontextech) nevykreslí a zobrazí se jako prázdný
//  obdélník. Proto NEPOUŽÍVÁME textové emoji vlajek vůbec — vlaječky
//  se vykreslují jako skutečné <img> obrázky z flagcdn.com (viz
//  `flagUrl` níže), které fungují spolehlivě na všech zařízeních.
//  Vedle vlaječky navíc VŽDY zobrazujeme i textovou zkratku jazyka
//  (CZ/EN/ES/DE), ať menu zůstane čitelné i kdyby se obrázek
//  nenačetl (offline apod.).
// ============================================================

import { useState, useRef, useEffect } from 'react';
import { useLanguage } from '@/lib/i18n-context';
import { LANGUAGES, type Lang } from '@/locales/translations';
import { cn } from '@/lib/utils';

// Skutečný barevný obrázek vlajky z flagcdn.com (žádné textové emoji).
// w40/w80 = šířka v px zdrojového PNG — bereme rovnou 2x kvůli retina
// displejům, zobrazovaná velikost se řídí Tailwind třídami na <img>.
const flagUrl = (countryCode: string) => `https://flagcdn.com/w80/${countryCode}.png`;

export default function LanguageFlagMenu({ className }: { className?: string }) {
  const { lang, setLang, t } = useLanguage();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const current = LANGUAGES.find((l) => l.code === lang) ?? LANGUAGES[0];

  // Zavřít při kliknutí mimo menu
  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onEscape);
    };
  }, [open]);

  const handleSelect = (code: Lang) => {
    setLang(code);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className={cn('relative', className)} data-tutorial-id="main-menu-language">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t('mainMenu.langSelectAria')}
        aria-haspopup="menu"
        aria-expanded={open}
        title={current.label}
        className="relative h-12 w-12 rounded-full bg-black/40 hover:bg-black/60 border border-white/10 backdrop-blur-md flex items-center justify-center text-2xl transition-all active:scale-95 shadow-xl text-white"
      >
        <img
          src={flagUrl(current.flagCountry)}
          alt=""
          aria-hidden="true"
          width={80}
          height={56}
          className="w-7 h-5 object-cover rounded-sm shadow-sm"
        />
        {/* Textový badge s kódem jazyka — nezávislý na podpoře emoji vlajek,
            takže hlavní tlačítko je vždy čitelné i když se vlajka nevykreslí. */}
        <span
          aria-hidden="true"
          className="absolute -bottom-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-blue-600 border-2 border-[#1a2332] text-white text-[10px] font-extrabold leading-none flex items-center justify-center shadow-md"
        >
          {current.code.toUpperCase()}
        </span>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute top-14 right-0 z-[2001] bg-[#1a2332] border border-white/10 rounded-2xl shadow-2xl p-2 min-w-[200px] flex flex-col gap-1 animate-in fade-in zoom-in-95 duration-150"
        >
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              role="menuitemradio"
              aria-checked={lang === l.code}
              onClick={() => handleSelect(l.code)}
              className={cn(
                'flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all text-left w-full',
                lang === l.code
                  ? 'bg-blue-600/80 text-white font-bold'
                  : 'text-white/70 hover:bg-white/10 hover:text-white'
              )}
            >
              <img
                src={flagUrl(l.flagCountry)}
                alt=""
                aria-hidden="true"
                width={80}
                height={56}
                className="w-5 h-3.5 object-cover rounded-sm inline-block shrink-0"
              />
              {/* Textová zkratka jazyka natvrdo vedle vlajky, ať menu zůstane
                  čitelné i na iOS/App Store buildu, kde se emoji vlajky
                  někdy nevykreslí. */}
              <span
                className={cn(
                  'text-xs font-extrabold tracking-wide px-1.5 py-0.5 rounded-md shrink-0',
                  lang === l.code ? 'bg-white/20 text-white' : 'bg-white/10 text-white/80'
                )}
              >
                {l.code.toUpperCase()}
              </span>
              <span className="text-sm font-semibold truncate">{l.label}</span>
              {lang === l.code && <span className="ml-auto text-blue-300 text-xs shrink-0">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
