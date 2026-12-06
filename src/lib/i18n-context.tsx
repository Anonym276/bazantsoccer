'use client';

// ============================================================
//  BAZANT SOCCER — Jazykový kontext (React) + plain-TS pomocníci
//  Zdroj překladů: src/locales/translations.ts (cs/en/es/de)
//  Jazyk se ukládá do localStorage pod klíčem `game_language` a
//  přepnutí okamžitě překreslí celou aplikaci (React context).
// ============================================================

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { startDomTranslate } from '@/lib/dom-translate';
import { translations, Lang, DEFAULT_LANG, STORAGE_KEY, LANGUAGES } from '@/locales/translations';

export type { Lang };
export { LANGUAGES, DEFAULT_LANG, STORAGE_KEY };

// ── Načtení/uložení jazyka — stejně bezpečné jako předchozí i18n.ts:
// localStorage může vyhodit výjimku (Safari private mode, WebView bez
// storage) i když `window` existuje, proto vždy try/catch. ──
export function getSavedLang(): Lang {
  if (typeof window === 'undefined') return DEFAULT_LANG;
  try {
    const saved = localStorage.getItem(STORAGE_KEY) as Lang | null;
    if (saved && (saved === 'cs' || saved === 'en' || saved === 'es' || saved === 'de')) return saved;
    return DEFAULT_LANG;
  } catch (e) {
    console.warn('i18n: localStorage nedostupné, používám výchozí jazyk (cs)', e);
    return DEFAULT_LANG;
  }
}

export function saveLang(lang: Lang): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch (e) {
    console.warn('i18n: nepodařilo se uložit jazyk do localStorage', e);
  }
}

// ── Dot-path resolver + {placeholder} interpolace ──────────────
function resolvePath(obj: any, path: string): any {
  return path.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

function interpolate(str: string, vars?: Record<string, string | number>): string {
  if (!vars) return str;
  return str.replace(/\{(\w+)\}/g, (match, key) => (key in vars ? String(vars[key]) : match));
}

/** Plain (non-React) translator — použitelný i mimo komponenty, např. match3d/engine.ts. */
export function translate(lang: Lang, path: string, vars?: Record<string, string | number>): string {
  const value = resolvePath(translations[lang], path) ?? resolvePath(translations[DEFAULT_LANG], path);
  if (typeof value !== 'string') return path;
  return interpolate(value, vars);
}

/** Vrátí syrovou hodnotu (string, pole, objekt) z aktuálního jazyka podle dot-path. */
export function resolveRaw(lang: Lang, path: string): any {
  return resolvePath(translations[lang], path) ?? resolvePath(translations[DEFAULT_LANG], path);
}

// ── React Context ────────────────────────────────────────────
interface LanguageContextType {
  lang: Lang;
  setLang: (l: Lang) => void;
  /** t('mainMenu.shop') / t('team.soldForAmount', { amount: 500 }) */
  t: (path: string, vars?: Record<string, string | number>) => string;
  /** Syrová hodnota (pole/objekt) — např. tr('help.faq') vrátí pole {question, answer}. */
  tr: (path: string) => any;
  /** Celý přeložený slovník aktuálního jazyka (translations[lang]). */
  dict: (typeof translations)['cs'];
}

const LanguageContext = createContext<LanguageContextType>({
  lang: DEFAULT_LANG,
  setLang: () => {},
  t: (path) => path,
  tr: () => undefined,
  dict: translations[DEFAULT_LANG],
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  // Lazy init přímo z localStorage, aby první render (i na klientu po hydrataci)
  // použil uložený jazyk a UI nenaskočilo na okamžik v češtině a pak "přeblikslo".
  const [lang, setLangState] = useState<Lang>(() => getSavedLang());

  // Po mountu ještě jednou ověříme localStorage (hydration-safe) — u SSR/Next.js
  // initial state musí být deterministický, takže případnou odlišnost klienta
  // dorovnáme v efektu.
  useEffect(() => {
    const saved = getSavedLang();
    if (saved !== lang) setLangState(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setLang = useCallback((l: Lang) => {
    saveLang(l);
    setLangState(l);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = l;
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
      startDomTranslate(lang);   // přeloží zbylé natvrdo psané texty (slovník src/locales/phrases.ts)
    }
  }, [lang]);

  const t = useCallback(
    (path: string, vars?: Record<string, string | number>) => translate(lang, path, vars),
    [lang]
  );
  const tr = useCallback((path: string) => resolveRaw(lang, path), [lang]);
  const dict = useMemo(() => translations[lang], [lang]);

  const value = useMemo(() => ({ lang, setLang, t, tr, dict }), [lang, setLang, t, tr, dict]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}
