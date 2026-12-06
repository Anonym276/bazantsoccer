# Stadion Tycoon (Bažantí Údolí: Stadion Tycoon) — architektura a herní mechaniky

> Tento dokument nahrazuje původní zadání na Swift/SwiftUI. Důvod je vysvětlený v kapitole 0 —
> shrnutě: **aplikace bazant-soccer je Next.js/React/TypeScript projekt balený přes Capacitor**
> pro iOS *i* Android, nikoli nativní iOS app. Nativní Swift kód by se do ní nedal zapojit
> (jiné vykreslování, jiný state, žádné sdílení navigace/Firebase/lokalizace, a přišel by o Android
> verzi úplně). Návrh a kód níže proto místo Swift/SwiftUI datových modelů a UI popisuje
> TypeScript ekvivalent a skutečnou, již nasazenou implementaci v repozitáři.

## 0) Zjištěný stav projektu a rozhodnutí o technologii

Při průzkumu repozitáře (`bazant-soccer`) se ukázalo, že architektura pro Stadion Tycoon už byla
z části připravená v dřívější iteraci vývoje:

| Soubor | Účel | Stav před touto session |
|---|---|---|
| `src/components/screens/stadium-tycoon.tsx` | React wrapper obrazovky — načte hru do `<iframe>` přes blob URL (stejný origin ⇒ sdílený `localStorage`), naslouchá `postMessage({type:'EXIT'})` a vrací uživatele do menu. | Hotovo, funkční. |
| `src/stadium-tycoon/StadiumEngine.ts` | Tenká TS bridge vrstva — čtení/zápis uloženého stavu, hrubý odhad offline výdělku, `postMessage` most. | Hotovo (API hooky), zatím nikde nepoužito. |
| `src/components/game-client.tsx` | Router obrazovek hlavní hry — routa `'stadium'` už existuje a vykresluje `StadiumTycoonScreen`. | Hotovo. |
| `src/components/screens/main-menu.tsx` | Tlačítko „Stadion" ve spodním menu. | Bylo záměrně **vypnuté** — otevíralo jen modal „ve výstavbě". |
| `public/stadium_tycoon.html` | Samotná hra (HTML/CSS/JS, izolovaná od Next.js buildu). | Obsahoval jen text `PLACEHOLDER`. |

Chybělo tedy jediné, ale zásadní: **samotná hra**. Tuto session jsem:

1. Napsal kompletní hru do `public/stadium_tycoon.html` (vanilla JS, Canvas 2D, žádné externí
   závislosti) podle mechanik popsaných níže.
2. Zapnul tlačítko „Stadion" v `main-menu.tsx` (`onClick={() => setCurrentScreen('stadium')}`),
   odstranil mrtvý „coming soon" modal a stav `stadiumModalOpen`.
3. Ověřil, že překladové klíče `stadium.tycoonLoading` / `tycoonErrorDesc1` / `tycoonErrorDesc2`
   používané v `stadium-tycoon.tsx` už v `translations.ts` existují pro cs/en/es/de.

### Proč vanilla JS/Canvas a ne Three.js

`package.json` už má `three` jako závislost pro `match3d/engine.ts` (3D zápasy), ale Stadion Tycoon
běží jako **samostatný statický HTML soubor** v `public/`, mimo Next.js bundler — nemůže si tedy
"půjčit" balíček z `node_modules` bez vlastního bundlování nebo CDN scriptu. CDN závislost by ale
byla riziková: hra musí fungovat i offline (to je ostatně jeden z hlavních požadavků — offline
výdělky), a Capacitor WebView bez připojení by na CDN nedosáhl, čímž by se hra nenačetla vůbec.
Proto je celá vizualizace čistý Canvas 2D s ručně kresleným izometrickým promítáním (poměr
dlaždice 2:1) — funguje 100% offline, je lehká a odpovídá zadání „izometrický 3D nebo 2.5D pohled".

## 1) Spuštění hry a navigace

```
MainMenuScreen (bottom nav, tlačítko "Stadion")
  └─ onClick: setCurrentScreen('stadium')
       └─ GameClient router vykreslí <StadiumTycoonScreen onExit={() => setCurrentScreen('menu')} />
            └─ fetch('/stadium_tycoon.html') → Blob → blob: URL → <iframe src={blobUrl}>
                 (blob URL má stejný origin jako hlavní app ⇒ localStorage je sdílený,
                  ale JS kontext hry je plně izolovaný od React stromu)
                 └─ hra běží samostatně, komunikuje jen přes postMessage
```

Uvnitř hry je vlevo nahoře vždy viditelné kulaté tlačítko **⏸ Pauza**. Klik otevře modal se třemi
akcemi: *Pokračovat* (zavře modal, hra běží dál), *O hře* (odkaz na fcbazanti.cz) a
**Exit / Opustit**, který uloží stav a pošle `window.parent.postMessage({type:'EXIT'}, '*')`.
`StadiumTycoonScreen.tsx` na to už reaguje (`if (e.data?.type === 'EXIT') onExit()`) a vrátí hráče
do hlavního menu — tenhle kontrakt jsem záměrně nezměnil, jen jsem ho naplnil obsahem.

## 2) Datový model (TypeScript)

```ts
/** Uloženo v localStorage pod klíčem 'stadium_tycoon_save_v3' — MUSÍ sedět
 *  s StadiumState v src/stadium-tycoon/StadiumEngine.ts. */
interface StadiumSaveState {
  club: string;                 // název stadionu, zadaný při onboardingu
  title: string;                // zobrazovaný titul (zatím = club)
  level: number;                // aktuální úroveň 1..N
  xp: number;                   // XP v rámci aktuální úrovně
  money: number;                // aktuální zůstatek v € — MŮŽE BÝT ZÁPORNÝ (dluh)
  coins: number;                // rezervováno pro budoucí propojení s hlavní hrou (playerData.coins)
  totalEarned: number;          // kumulativní hrubý výdělek za celou dobu
  buildingsBuilt: number;       // počet zakoupených instancí vylepšení
  exchangeRate: number;         // rezervováno (kdyby se řešil převod € ↔ coins)
  lastSaved: number;            // epoch ms — základ pro výpočet offline výdělku
  createdAt: number;
  purchases: Record<string, number>; // itemId -> počet kusů
  satisfaction: number;         // 0-100, plynule se blíží k "cílové" hodnotě
  attendanceTotal: number;      // kumulativní odhad návštěvnosti
  lastSponsorAt: number;        // cooldown pro sponzorskou smlouvu
  lastBrigadeAt: number;        // cooldown pro nouzovou brigádu
  subsidyUntil: number;         // do kdy běží dočasná dotace (0 = neaktivní)
  subsidyEndedAt: number;       // kdy naposled dotace skončila (cooldown na další žádost)
  onboarded: boolean;           // false = zobrazit onboarding (zadání názvu)
}

interface ShopItem {
  id: string;
  cat: 'pitch' | 'facility' | 'commerce';
  icon: string;                 // emoji, žádná externí obrázková aktiva nejsou potřeba
  name: string;
  desc: string;
  minLevel: number;             // od jaké úrovně je položka odemčená
  baseCost: number;
  costGrowth: number;           // cena n-té koupě = baseCost * costGrowth^n
  max: number | null;           // null = bez limitu (v praxi omezeno smysluplným počtem)
  effects: {
    income?: number;            // trvalý příspěvek k příjmu €/h
    capacity?: number;          // trvalý příspěvek ke kapacitě diváků
    satisfaction?: number;      // trvalý posun "cílové" spokojenosti fanoušků
  };
}

interface DerivedStats {
  incomePerHour: number;
  capacity: number;
  satTarget: number;
  clubValue: number;
}
```

Datový model i logika žijí přímo v `public/stadium_tycoon.html` (jde o samostatný, nebundlovaný
skript), typy výše popisují jeho tvar pro dokumentační účely a pro budoucí TS port, pokud by se
engine časem přesunul do `src/stadium-tycoon/`.

## 3) Progresivní vývoj stadionu (3 vizuální tiery)

| Tier | Levely | Vzhled |
|---|---|---|
| **Louka** | 1–3 | Tráva, provizorní branky, pár laviček — žádné stálé tribuny. |
| **Budování zázemí** | 4–8 | Klubovna, pokladny, reflektory, stánky s občerstvením, dřevěné/plastové tribuny, parkoviště — postupně přibývají podle nákupů v obchodě. |
| **Velkoaréna** | 9+ | Noční scéna, hlavní tribuna, VIP lóže, VAR, sponzorský branding — vizuál typu moderního velkoklubu. |

Budovy se nevykreslují jako volné umístění (drag & drop) — každá položka obchodu má pevný slot na
izometrické mřížce 8×6 (`SLOT_MAP` v kódu), takže stadion "roste" automaticky a předvídatelně s
nákupy. Volné umisťování buildingů je zmíněno jako možné rozšíření v kapitole 8.

Level-up: XP se získává při každém nákupu (`~cena/25`, min. 8 XP). Potřebné XP na další úroveň:
`xpToNext(level) = round(60 · level^1.55) + 40`. Při level-upu naskočí toast a přepočítá se
tier (což změní oblohu, barvu trávníku a případně noční osvětlení).

## 4) Ekonomika, peníze a offline výdělky

**Tik ekonomiky** běží v `requestAnimationFrame` smyčce s reálným časovým rozdílem (ne pevný
`setInterval`, aby nedocházelo k driftu):

```
income€/h = base(level) + Σ(effects.income × počet_kusů)
efektivní_příjem = income€/h × satMultiplier × (dotace ? 1.5 : 1) × (dluh ? 0.85 : 1)
satMultiplier = 0.55 + (spokojenost/100) × 0.8     // 0.55x až 1.35x
```

**Offline výdělek** — při načtení hry:

```
offMs = min(now - lastSaved, 48 h)     // cap shodný s komentářem v StadiumEngine.ts
euros = round(incomePerHour × (offMs / 3600000))
```

Pokud `euros > 0`, zobrazí se modal:
> **Vítej zpět!** Zatímco jsi byl(a) pryč, tvůj stadion vydělal: **+XXX €**

Pod 30 sekund offline se nic nepočítá (shodně s existující logikou v `StadiumEngine.ts`).
Autosave běží každých 10 s a navíc při: nákupu, pauze, `visibilitychange`, `beforeunload`,
`pagehide`.

## 5) Dluh a zotavení

Hráč se může dostat do mínusu, pokud si koupí vylepšení, na které nemá dost peněz, ale je v
rozumném limitu dluhu: `debtLimit(level) = 2200 + level × 850`. V takovém případě se tlačítko
nákupu v obchodě změní na červenou variantu „na dluh ⚠" — žádné skryté mechaniky, hráč vidí, do
čeho jde.

Dokud je `money < 0`, zobrazuje se v HUD banner **„Finanční tíseň"** se třemi nástroji na
zotavení (přesně dle zadání — sponzorské smlouvy, brigády, dotace):

| Nástroj | Efekt | Cooldown |
|---|---|---|
| 📋 Krátkodobá sponzorská smlouva | +€ (500 + level×260) okamžitě | 6 hodin |
| 💪 Nouzová brigáda | +€ (90 + level×35) okamžitě | 15 minut |
| 🏛️ Žádost o dotaci | +50 % příjmu/h po dobu 2 hodin | dostupné jen při hlubším dluhu (> level×500 €); 24 h cooldown po skončení |

Kombinace rychlého (brigáda), středního (sponzor) a "pasivního" (dotace) nástroje umožňuje se z
mínusu dostat poměrně snadno i aktivně hrajícímu, i příležitostnému hráči.

## 6) Obchod — kategorie a katalog (29 položek)

**Hřiště a trávník** (9): Nové sítě, Lepší drenáž, Automatické zavlažování, Elektronická tabule,
Ozvučení hřiště, Reflektory na hřiště, Vyhřívání trávníku, Prémiový travní koberec, VAR kamerový
systém.

**Zázemí a tribuny** (10): Klubovna FC Bažanti, Pokladny, Šatny hráčů, Dřevěná tribuna, Plastové
sedačky, Turnikety, Střecha nad tribunou, Moderní šatny, VIP lóže, Velká hlavní tribuna.

**Komerce a služby** (10): Stánek s klobásami, Stánek s pivem, Parkoviště, Reklamní bannery,
Fanshop, Dětský koutek, Merch kiosek, Restaurace, VIP gastro zóna, Sponzorský branding.

Každá položka má `minLevel` (odemčení), cenu s růstovou křivkou pro opakovatelné položky
(`costGrowth^count`) a kombinaci efektů na příjem/kapacitu/spokojenost. Plný katalog s přesnými
čísly je v `SHOP_ITEMS` v `stadium_tycoon.html` — čísla jsou vyladěná jako startovní odhad a dají
se snadno přeladit (jsou to čistá data, žádná logika).

## 7) Statistiky

Panel „Statistiky" zobrazuje: příjem za hodinu, aktuální zůstatek (červeně při dluhu), kapacitu
stadionu, spokojenost fanoušků (%), hodnotu klubu, celkovou návštěvnost, počet postavených
vylepšení, celkem vyděláno a level/titul.

```
clubValue = max(0, money) + totalEarned×0.08 + buildingsBuilt×180 + level×650 + capacity×4
```

## 8) Známá omezení a doporučená rozšíření (v2)

- **Volné umisťování budov** — aktuálně automatický layout podle pevných slotů; drag & drop editor
  (jako na referenčním screenshotu, který jsi poslal) je smysluplné v2 rozšíření, ale je to
  samostatný, netriviální kus práce (kolize, ukládání pozic, UI editoru).
- **Propojení měny s hlavní hrou** — `StadiumEngine.ts` už má hook `syncWithMainGameCoins()` a
  pole `coins`/`exchangeRate` v save modelu jsou připravená, ale zatím nejsou nikde volaná — úmyslně,
  protože zadání popisuje samostatnou ekonomiku stadionu (EUR), ne sdílenou měnu s hlavní hrou.
  Pokud budeš chtít propojit stadionové € s `playerData.coins`, je to malá dodatečná úprava.
- **Zvuk** — hra běží bez zvukových efektů (žádná zvuková aktiva v repozitáři); dá se doplnit přes
  Web Audio API stejně jednoduše jako zbytek (žádná závislost na hlavní app `useAudio`, protože
  iframe běží mimo React strom).
- **Mini-preview v hlavním menu** — `StadiumEngine.getSavedState()` už umí přečíst uložený stav
  (level, peníze) z `localStorage`; dalo by se použít pro malý odznak na tlačítku „Stadion"
  v hlavním menu (např. „Lvl 5 · 1 240 €/h").

## 9) Soubory změněné/vytvořené touto session

- `public/stadium_tycoon.html` — **nový**, kompletní hra (bylo: placeholder).
- `src/components/screens/main-menu.tsx` — zapnuté tlačítko „Stadion", odstraněný „coming soon" modal.
- `docs/stadium-tycoon-design.md` — tento dokument.

`src/stadium-tycoon/StadiumEngine.ts`, `src/components/screens/stadium-tycoon.tsx` a routa
`'stadium'` v `game-client.tsx` zůstaly beze změny — už byly hotové a plně funkční.

> **Pozn.:** Mezitím (mimo tuto dokumentovanou session) byla hra plně přepsána z Canvas 2D
> na skutečné **Three.js** vykreslování (`public/stadium-tycoon-game.js`, cca 1900+ řádků) —
> s izometrickou ortho kamerou, procedurálními 3D modely budov, gridovým umísťováním na více
> patrech a odemykáním pater. Popis níže (kapitola 10) navazuje na tento Three.js stav.

## 10) 2026-09-21 — orientace staveb, detailní modely, zamykání pater, bez emoji, směnárna, rozšíření obchodu

Navazující session nad Three.js verzí (`public/stadium-tycoon-game.js`, `public/stadium_tycoon.html`),
podle šesti požadavků:

1. **Automatická orientace staveb** — nová funkce `computeFacingAngle(floorId, gx, gy, w, d)`
   (a pomocná `referenceZone()`) spočítá pro každou umístěnou stavbu úhel natočení tak, aby její
   „přední" strana (podle konvence všech `MODEL_BUILDERS` je to lokální +Z — sedačky, pulty, dveře)
   mířila ke středu hřiště (přízemí) nebo středu patra (ostatní patra). Buňky mimo referenční
   obdélník v obou osách dostanou diagonální (45°) natočení, takže rohové tribuny plynule navazují
   na obě sousední strany. Aplikováno v `rebuildBuildings()` i při náhledu umístění (`updateGhostFromGrid`).
2. **Detailnější 3D modely** — `standTiered` má nově schodiště (`addStairway`), zábradlí
   (`addRailing`), podpůrné sloupy, sedačky s opěradly a jednotlivými fanoušky (`fanFigure`),
   příhradovou střešní konstrukci. `kiosk`/`foodStall`/`restroom`/`securityBooth`/`turnstile`/
   `fence`/`floodlight`/`gate`/`vipBox` dostaly okna, dveře s klikou, servisní okénka, cedule,
   čtečky karet, mřížoví stožárů apod. Přidány nové typy modelů: `securityScanner` (rámový
   detektor + RTG pás), `escalator`, `parkingGarage` (vícepodlažní), `ledPanel` (animovaná LED
   obrazovka). Plovoucí emoji bublina nad každou stavbou (`addIconSprite`/`iconTexture`) byla
   úplně odstraněna — modely musí být čitelné samy o sobě.
3. **Zamykání pater** — `renderFloorSwitcher()` se nevykresluje vůbec, dokud
   `state.unlockedFloors.length <= 1` (jen přízemí). Nákup dalšího patra zůstává dostupný přes
   záložku „Patra" (`renderFloorPanel`); jakmile hráč koupí první rozšíření, objeví se kompaktní
   přepínač pater v pravém horním rohu.
4. **Bez emoji** — kompletně odstraněna emoji z datových struktur (`FLOORS`, `CATS`,
   `SHOP_ITEMS.icon`) i z `stadium_tycoon.html`. Nová vektorová ikonová sada `ICON_PATHS` +
   funkce `svgIcon(name, size)` (cca 30 ikon: peníze, trend, vstupenka, štít, úsměv, hvězda,
   pauza, auto-build, zámek, varování atd.), vykreslovaná jako inline SVG. Kategorie v obchodě
   používají 5 sdílených ikon (`catById(item.cat).svgIcon`) místo 90 unikátních emoji.
5. **Směnárna měn** — klik na peněžní pilulku (`#pillMoney`) otevře modal `#exchangeOverlay`
   se směnou coinů z Bažant Soccer na eura stadionu, kurz 1:1 (`state.exchangeRate`). Stadion
   pošle `postMessage({type:'EXCHANGE_COINS', payload:{amount}})` rodiči; `stadium-tycoon.tsx`
   nově přijímá `onExchangeCoins` a při startu/změně `playerCoins` posílá `SYNC_COINS` do iframu.
   `game-client.tsx` má `handleStadiumExchangeCoins()`, který stejným vzorem jako vstupné do
   turnaje (`tournaments.tsx`) odečte coiny přímo ve Firestore (`setDoc(..., {coins: ...}, {merge:true})`).
6. **Rozšíření obchodu** — 26 nových položek (pizzerie, burger bistro, sushi bar, food truck,
   pekárna, asijský bistro bar, vinný bar, steakhouse, popcorn/cukrovinky, smoothie bar; rodinná
   a bezpečnostní tribuna; eskalátory mezi patry, parkovací dům, tiskové centrum, info stánek,
   šatna; detekční rámy s RTG, skener zavazadel, psovodská hlídka, kybernetická bezpečnost,
   usměrňovací zábrany; LED reklamní panely, nástěnná malba, fotokoutek) — celkem 93 položek
   v `SHOP_ITEMS`.

Změněné soubory: `public/stadium-tycoon-game.js`, `public/stadium_tycoon.html` (a jejich zrcadlo
`ios/App/App/public/`), `src/components/screens/stadium-tycoon.tsx`, `src/components/game-client.tsx`.
