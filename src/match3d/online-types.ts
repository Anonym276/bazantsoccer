// Typy pro ONLINE PvP (real-time multiplayer přes Firebase Realtime Database).
//
// Tyto typy popisují síťový protokol mezi HOSTEM (hráč, který zápas vyzval — jeho
// zařízení běží plnou 3D fyzikální simulaci v match3d/engine.ts, přesně jako dosud
// v single-player módu) a HOSTEM (hráč, který výzvu přijal — jeho zařízení NEběží
// žádnou fyziku, jen odesílá vstupy a vykresluje snapshoty přijaté od hosta).
//
// Souřadnicová konvence: `PvpSnapshot`/`PvpInputMessage.move` jsou vždy v ABSOLUTNÍCH
// world-space souřadnicích hřiště engine.ts (H útočí na +X, A útočí na -X — viz
// `baseWorld()` v engine.ts). Guest klient je zodpovědný za převod svého (zrcadleného)
// pohledu kamery na tyto world-space souřadnice PŘED odesláním — engine.ts na hostovi
// s nimi pak pracuje přímo, beze změny.

export type PvpInviteStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';

/** `/pvp_invites/{toUserId}/{inviteId}` — výzva čekající na reakci konkrétního uživatele. */
export interface PvpInvite {
  id: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  status: PvpInviteStatus;
  roomId: string;
  createdAt: number;
}

export interface PvpRoomPlayerInfo {
  name: string;
  overall: number;
}

/**
 * `/pvp_rooms/{roomId}` — sdílená zápasová místnost. Host ji vytvoří ihned při odeslání
 * výzvy (status:'lobby') se svými i soupeřovými reálnými soupiskami (aby guest nemusel nic
 * dotahovat z Firestore), po přijetí přejde na 'live', po konci zápasu na 'ended'.
 */
export interface PvpRoom {
  id: string;
  hostId: string;
  hostName: string;
  guestId: string;
  guestName: string;
  status: 'lobby' | 'live' | 'ended';
  formation: string;
  homeTeamName: string;
  awayTeamName: string;
  /** 11 hráčů, index zarovnaný s pořadím enginového gridu (GK/DEF×4/MID×3/FWD×3). */
  homePlayers: PvpRoomPlayerInfo[];
  awayPlayers: PvpRoomPlayerInfo[];
  createdAt: number;
  result?: {
    homeGoals: number;
    awayGoals: number;
  };
  /** Nastaveno na true, jakmile dané zařízení dokončí načtení bohaté 3D scény stadionu
   *  (viz match-3d-view.tsx po vyřešení `startMatch3D()`) -- výkop/countdown v engine.ts
   *  (viz `onlineReadyToKickoff()`) se spustí, až jsou OBĚ true, ať jeden hráč nezačne
   *  hrát dřív, než se druhý stihne připojit a donačíst scénu (viz project memory
   *  [[online_pvp_multiplayer]], "Synchronizace startovního časovače"). */
  hostSceneReady?: boolean;
  guestSceneReady?: boolean;
  /** Presence -- udržováno přes `.info/connected` + `onDisconnect()`, viz
   *  `attachPresence()` v lib/pvp-online.ts. `connected` na `false` zapíše Firebase SERVER
   *  SÁM v okamžiku, kdy RTDB detekuje ztrátu socketu (Wi-Fi výpadek, zavření appky) --
   *  nezávisí na tom, jestli odpojující se zařízení stihne ještě něco odeslat. Používá se
   *  jen pro UI zpětnou vazbu ("Připojování soupeře…") -- krátký výpadek NIKDY sám o sobě
   *  zápas neukončí, viz match-3d-view.tsx. */
  hostPresence?: { connected: boolean; lastSeen: number | object };
  guestPresence?: { connected: boolean; lastSeen: number | object };
  /** Livesport-style poločasové okno (45') -- ONLINE PvP: dokud OBA tyhle flagy nejsou
   *  true, hra na OBOU zařízeních čeká na poločasové obrazovce místo automatického
   *  pokračování (viz project memory, kolo "halftime/slide/replay netcode overhaul").
   *  Každá strana zapisuje jen o SOBĚ (ackHalftimeContinue v lib/pvp-online.ts), čte se
   *  přes existující listenToRoom() na obou stranách. */
  hostHalftimeReady?: boolean;
  guestHalftimeReady?: boolean;
}

export interface PvpSnapshotPlayer {
  x: number;
  z: number;
  /** rotace kolem Y osy (natočení modelu), radiány */
  ry: number;
  /** Zbývající doba (s) hráčova skluzu (viz `slideT`/`startSlide()` v engine.ts), 0 =
   *  neskluzuje. Guest si podle tohohle pole PŘEHRAJE STEJNOU skluzovou animaci
   *  (tělo/nohy), ne jen posun pozice -- viz `syncSide()` v engine.ts. */
  sl?: number;
}

/** `/pvp_rooms/{roomId}/snapshot` — periodicky (throttled) přepisovaný stav zápasu od hosta. */
export interface PvpSnapshot {
  seq: number;
  /** čas zápasu v ms (matchClock hosta), pro guest-side interpolaci */
  t: number;
  ball: { x: number; y: number; z: number };
  home: PvpSnapshotPlayer[];
  away: PvpSnapshotPlayer[];
  score: { home: number; away: number };
  clockLabel: string;
  ended?: boolean;
  /** Který tým (pokud kterýkoli) má aktuálně míč na hostově straně (viz `possTeam` v
   *  engine.ts) -- guest si to zrcadlí (`applyOnlineGuestFrame`), aby jeho SHOOT tlačítko
   *  vědělo, jestli má poslat 'shoot' nebo 'slide' (viz `guestHasBall()`), stejně jako to
   *  hostovo nativní SHOOT tlačítko rozlišuje pro tým H (`userHasBall()`). */
  poss?: 'H' | 'A' | null;
  /** Mimořádný (netrottlovaný) snapshot mimo běžný ~15Hz rytmus -- viz `scoreGoal()`/
   *  `endGoalSequence()` v engine.ts a `applyOnlineGuestFrame()`'s "goal/kickoff" větev.
   *  'goal': odešle se OKAMŽITĚ v momentě gólu (host jinak přes celý `freeze` úsek žádné
   *  pozice neposílá) -- guest si podle toho hned přepne skóre a spustí svou vlastní
   *  krátkou gólovou pauzu/toast, místo aby 6.5s tiše "zamrzl" beze zpětné vazby.
   *  'kickoff': odešle se OKAMŽITĚ po `kickoffPositions()` na konci gólové pauzy -- guest
   *  si podle toho tenhle JEDEN snapshot aplikuje TVRDĚ (bez plynulého lerpu), aby
   *  22 hráčů "neproklouzlo" přes celé hřiště, ale rovnou se objevilo na výkopu. */
  event?: 'goal' | 'kickoff' | 'halftime' | 'fulltime';
  /** Jen pro event 'goal' -- který tým skóroval (H/A). Guest tím pozná, jestli je on
   *  sám (tým A) "střelec" pro účely řízení gólového 3D replaye (viz PvpReplayState
   *  níže a `startInstantReplay()`/`applyOnlineGuestFrame()` v engine.ts). */
  team?: 'H' | 'A';
  /** Jen pro event 'halftime'/'fulltime' -- Livesport-style souhrn statistik (střely/
   *  zákroky/auty/rohy/přihrávky za oba týmy), viz buildStatsPayload() v engine.ts. Guest
   *  sám žádné staty nesbírá (frame()'s guest větev nikdy neprochází doShoot/doPass/…),
   *  takže mu je host musí poslat přímo v tomhle mimořádném snapshotu. */
  statsPayload?: {
    shotsH: number; shotsA: number;
    savesH: number; savesA: number;
    throwInsH: number; throwInsA: number;
    cornersH: number; cornersA: number;
    passesH: number; passesA: number;
  };
  /** Jen pro event 'halftime'/'fulltime' -- kopie hostovy scorersHistory (jméno/minuta/tým),
   *  aby guestovo poločasové/pozápasové okno zobrazilo stejný seznam střelců jako host. */
  scorers?: { name: string; minute: number; team: 'H' | 'A' }[];
}

export type PvpAction =
  | 'shoot'
  | 'pass'
  | 'through'
  | 'throughLob'
  | 'skill'
  | 'tackle'
  | 'slide'
  | 'clear'
  /** guest zapnutí/vypnutí GK RUSH (vybíhání brankáře) v obranném režimu, viz
   *  `match.hud.gkRunLabel`/`gkBackLabel` -- analogie hostova `toggleGKRun()`. */
  | 'gkToggle'
  | null;

/** `/pvp_rooms/{roomId}/input` — poslední vstup od guesta, který host konzumuje. */
export interface PvpInputMessage {
  /** normalizovaný pohybový vektor v ABSOLUTNÍM world-space (viz komentář nahoře) */
  move: { x: number; z: number };
  sprint: boolean;
  /** drženo = true (stejná průběžná konvence jako `sprint`, ne edge-detect) — "2 DEF"
   *  komandovaný pressing pro tým A, analogie hostovy klávesy X / `input.help`. */
  help?: boolean;
  action: PvpAction;
  /** typ střely (jen pro action:'shoot') */
  shotType?: 'standard' | 'power' | 'finesse' | 'chip' | 'driven' | 'trivela';
  /** síla 0–1 (pro shoot/pass), guest si nabíjení (press&hold) počítá lokálně sám */
  power?: number;
  /** inkrementuje se JEN při nové diskrétní akci — host tím pozná hranu (edge-detect), aby
   *  se jeden odeslaný packet neprovedl vícekrát než jednou */
  actionSeq: number;
  /** Date.now() v okamžiku odeslání -- diagnostický/latenční údaj (round-trip odhad),
   *  nepoužívá se (zatím) pro žádné odmítání "starého" vstupu. */
  t?: number;
}

/** `/pvp_rooms/{roomId}/emotes/{pushId}` — rychlé smajlíky během zápasu (FC Mobile styl). */
export interface PvpEmote {
  from: 'host' | 'guest';
  emoji: string;
  t: number;
}

/** `/pvp_rooms/{roomId}/match_events` — lehká, samostatná větev pro OKAMŽITÉ (mimo běžný
 *  ~15Hz pozicní snapshot výše) herní události: gólová tabulka se střelcem a kartové
 *  oznámení. `PvpSnapshot.event` řeší jen POZICE kolem gólu/výkopu -- tahle větev nese
 *  VIZUÁLNÍ data (jméno hráče, foto, staty, barva karty), která guest jinak nemá k
 *  dispozici lokálně (guestova kopie soupisky má jen {name, overall}, viz
 *  buildTeamFromRoomPlayers v use-online-pvp.tsx) -- host je proto vkládá přímo do
 *  zprávy. Guest edge-detektuje nové události přes `seq`, stejná konvence jako
 *  `PvpSnapshot.seq`. Viz engine.ts::publishOnlineMatchEvent/applyRemoteMatchEvent. */
/** `/pvp_rooms/{roomId}/replay` -- řízení 5s filmového gólového replaye (kamery +
   *  ukončení) mezi hostem a guestem. NA ROZDÍL od ostatních kanálů výše (které jsou
   *  vždy jednosměrné host->guest) je tenhle kanál OBOUSMĚRNÝ: zapisuje ho VŽDY jen
   *  "střelec" (tým, který dal gól) -- pokud skóroval tým H, píše host; pokud tým A,
   *  píše GUEST (je to jeho vlastní gól) -- viz zadání "replay ovládá vždy a pouze ten,
   *  kdo dal gól". Druhá strana (nestřelec) na stejnou cestu jen POSLOUCHÁ a zrcadlí
   *  `camIdx`/`active`, nikdy sama nepíše. Viz engine.ts::startInstantReplay/
   *  updateReplay/endInstantReplay/applyRemoteReplay a `onLocalReplay` v types.ts. */
export interface PvpReplayState {
  /** inkrementuje se při KAŽDÉ změně (start/cyklus kamery/konec) -- edge-detect na
   *  straně diváka, stejná konvence jako PvpSnapshot.seq / PvpMatchEvent.seq. */
  seq: number;
  /** který tým skóroval -- určuje, kdo je "střelec"/controller tohoto replaye */
  scorer: 'H' | 'A';
  /** false = replay právě skončil (střelec kliknul na [Pokračovat]) -- druhá strana si
   *  podle tohohle přechodu OKAMŽITĚ ukončí i svůj vlastní lokální replay. */
  active: boolean;
  /** index aktuální kamery v REPLAY_CAMERAS (viz engine.ts) -- divák ho jen zrcadlí,
   *  nikdy sám necykluje. */
  camIdx: number;
}

export interface PvpMatchEvent {
  seq: number;
  type: 'goal' | 'card';
  team: 'H' | 'A';
  name: string;
  minute: number;
  /** jen pro type:'goal' — viz Match3DPlayer / goalScorer.data v engine.ts */
  num?: number;
  imageUrl?: string;
  /** zeštíhlená karta střelce (FC Mobile karta při gólu) */
  card?: any;
  attack?: number;
  defense?: number;
  overall?: number;
  scoreHome?: number;
  scoreAway?: number;
  /** jen pro type:'card' */
  cardColor?: 'yellow' | 'red';
}

export const PVP_QUICK_EMOJIS = ['👏', '😂', '😮', '😢', '🔥', '👍'] as const;
export type PvpQuickEmoji = (typeof PVP_QUICK_EMOJIS)[number];

// ── HEAD SOCCER PvP (2026-08-24) — real-time 1v1 hlavičkovaná, dedikovaná RTDB
// místnost oddělená od `pvp_rooms` výše. Architekturně je to schválně "malý bratr" 3D
// PvP: stejný host-authoritative vzor (HOST = kdo klikl [Head] v Kamarádi, jeho zařízení
// běží STEJNOU fyziku/kolize jako singleplayerový components/head-soccer.tsx, jen větev
// AI je nahrazená vstupem od guesta; GUEST žádnou fyziku nepočítá, jen posílá vstup a
// vykresluje snapshoty od hosta), stejná `pvp_rooms`-not-`pvp_invites` fix pro detekci
// přijetí (viz listenToHeadRoom v lib/pvp-online.ts a historie v project memory
// [[online_pvp_multiplayer]]). Žádné OVR/stat škálování — obě strany mají identické
// PLAYER_RADIUS/PLAYER_SPEED/JUMP_FORCE, žádná výhoda podle hodnocení hráče.
//
//   /head_pvp_invites/{toUserId}/{inviteId}   -- příchozí výzva (typ PvpInvite, sdílený)
//   /head_pvp_rooms/{roomId}                  -- lobby ('lobby'->'live'->'ended')
//   /head_pvp_rooms/{roomId}/snapshot          -- host píše ~20×/s, guest poslouchá
//   /head_pvp_rooms/{roomId}/input             -- guest píše, host poslouchá

export interface HeadPvpAbilityState {
  available: boolean;
  active: boolean;
}

export interface HeadPvpRoomAbilityState {
  freeze: HeadPvpAbilityState;
  giant: HeadPvpAbilityState;
}

/** `/head_pvp_rooms/{roomId}` */
export interface HeadPvpRoom {
  id: string;
  hostId: string;
  hostName: string;
  guestId: string;
  guestName: string;
  status: 'lobby' | 'live' | 'ended';
  createdAt: number;
  result?: {
    hostScore: number;
    guestScore: number;
  };
}

export interface HeadPvpSnapshotBody {
  x: number;
  y: number;
  radius: number;
  isFrozen: boolean;
  isGiant: boolean;
}

/** `/head_pvp_rooms/{roomId}/snapshot` — throttled stav zápasu od hosta (~20×/s). */
export interface HeadPvpSnapshot {
  seq: number;
  timeLeft: number;
  ball: { x: number; y: number; rotation: number };
  /** hostova postava (levá/modrá) */
  host: HeadPvpSnapshotBody;
  /** guestova postava (pravá/červená — stejné umístění jako lokální AI slot) */
  guest: HeadPvpSnapshotBody;
  score: { host: number; guest: number };
  lastScorer: 'host' | 'guest' | null;
  status: 'playing' | 'finished';
  /** Guestovy VLASTNÍ ability (freeze/giant) — vyhodnocuje a časuje HOST (je zdroj
   *  pravdy), guest z toho jen vykresluje svoje tlačítka available/active. */
  guestAbilities: HeadPvpRoomAbilityState;
}

/** `/head_pvp_rooms/{roomId}/input` — poslední vstup od guesta, který host konzumuje. */
export interface HeadPvpInputMessage {
  /** -1 = doleva, 1 = doprava, 0 = stůj — stejná konvence jako lokální ArrowLeft/ArrowRight. */
  moveX: -1 | 0 | 1;
  /** drženo = true; host aplikuje STEJNOU hranovou logiku jako lokální klávesa (jen když
   *  `!isJumping`), takže poslat průběžně "held" stav je bezpečné i bez edge-detekce. */
  jump: boolean;
  /** inkrementuje se při každém tapu na "Střela" — host tím pozná hranu (edge-detect). */
  shootSeq: number;
  /** inkrementuje se při každém tapu na "Freeze". */
  freezeSeq: number;
  /** inkrementuje se při každém tapu na "Giant". */
  giantSeq: number;
}

// ── PENALTY PvP (2026-08-26) — real-time ROLE-SWAP (střelec ↔ brankář) penaltový
// rozstřel z Kamarádi → [Penalty], přes STEJNÝ 3D `match3d/engine.ts` (skipToPenalties),
// dedikovaná RTDB místnost oddělená od `pvp_rooms`/`head_pvp_rooms` — viz project memory
// [[online_penalty_pvp]]. Architektura: HOST (Vyzyvatel, engine tým H) běží AUTORITATIVNÍ
// fyziku identickou se single-playerovým rozstřelem (startPenaltyShootout() v engine.ts);
// jediný rozdíl je, že obě dřív-RNG "AI" větve (náhodná střela týmu A / náhodný skok away
// brankáře) jsou teď nahrazené SKUTEČNÝM vstupem od GUESTA (Host = "hostitel" v češtině
// zadání, ale v kódu je to GUEST — invited player, engine tým A), přijatým touhle cestou.
// GUEST neběží žádnou fyziku vůbec (viz `isPenaltyShootoutGuestView` v engine.ts) — jen
// zrcadlí `PenaltyPvpSnapshot` a odesílá vlastní vstup (swipe-to-shoot / GK šipky) sem
// místo aby ho aplikoval lokálně. Kolo 1: H (host) kope, A (guest) chytá. Kolo 2: role se
// automaticky prohodí (`_penaltyTeam` alternace už existovala pro single-player AI).
//
//   /penalty_pvp_invites/{toUserId}/{inviteId}   -- příchozí výzva (typ PvpInvite, sdílený)
//   /penalty_pvp_rooms/{roomId}                  -- lobby ('lobby'->'live'->'ended')
//   /penalty_pvp_rooms/{roomId}/snapshot          -- host píše ~20×/s + eventy, guest čte
//   /penalty_pvp_rooms/{roomId}/input             -- guest píše (shot/dive), host čte

/** `/penalty_pvp_rooms/{roomId}` */
export interface PenaltyPvpRoom {
  id: string;
  hostId: string;
  hostName: string;
  guestId: string;
  guestName: string;
  status: 'lobby' | 'live' | 'ended';
  createdAt: number;
  /** stejný princip jako PvpRoom.hostSceneReady/guestSceneReady výše — výkop nezačne,
   *  dokud obě strany nedonačtou svou 3D scénu (viz onlineReadyToKickoff() v engine.ts). */
  hostSceneReady?: boolean;
  guestSceneReady?: boolean;
  result?: {
    winner: 'host' | 'guest';
    hostScore: number;
    guestScore: number;
  };
}

/** `/penalty_pvp_rooms/{roomId}/snapshot` — stav rozstřelu od hosta. Publikován throttled
 *  (~20×/s, hustší než běžný zápas, protože let míče trvá jen ~0.25-0.35s) i mimořádně
 *  (event-style) při každé změně kola/výsledku, ať guest nemusí čekat na příští tick. */
export interface PenaltyPvpSnapshot {
  seq: number;
  /** Kdo je NA TAHU (kope) právě teď, v enginových team-termínech — H = host, A = guest. */
  shootingTeam: 'H' | 'A';
  ball: { x: number; y: number; z: number };
  /** Laterální (Z) pozice domácího (hostova) brankáře — viz _penGKZ v engine.ts. */
  homeGkZ: number;
  homeGkDiveZ: number;
  homeGkDiveT: number;
  homeGkDiveTilt: number;
  /** Laterální (Z) pozice/skok hostujícího (guestova) brankáře — viz _penAwayGKDiveZ. */
  awayGkZ: number;
  awayGkDiveZ: number;
  awayGkDiveT: number;
  awayGkDiveTilt: number;
  /** Proměněné penalty (ne pokusy) — H = host, A = guest. */
  score: { host: number; guest: number };
  /** Historie výsledků pro tečky (viz _updatePenaltyDots v engine.ts). */
  results: { team: 'H' | 'A'; scored: boolean }[];
  /** Lokalizovaný stavový text z hostovy strany — NEPOUŽÍVÁ SE přímo guestem pro
   *  "čí je teď tah" (guest si to odvozuje sám z `shootingTeam`, protože hostův text mluví
   *  z HOSTOVY perspektivy "tvůj hráč kope" / "soupeř kope", což by bylo obráceně matoucí
   *  na guestově zařízení) — použije se jen pro doplňkové zprávy (výsledek kola apod.). */
  statusText: string;
  /** Mimořádná (netrottlovaná) gólová/zásahová událost — guest podle `popupSeq` pozná
   *  hranu a zobrazí STEJNÝ "GÓL!"/"CHYCENO!"/"MINUTÍ!" popup ve stejný okamžik jako host. */
  popup?: { scored: boolean; overhit: boolean; popupSeq: number } | null;
  winner?: 'H' | 'A' | null;
  ended?: boolean;
}

/** `/penalty_pvp_rooms/{roomId}/input` — poslední vstup od guesta, který host konzumuje.
 *  Guest je v KAŽDÉM kole buď střelec (posílá `shot`), nebo brankář (posílá `diveDir`) —
 *  obě pole se posílají vždy spolu (to druhé nese starou/nerelevantní hodnotu), host podle
 *  toho, čí je zrovna tah (`_penaltyTeam`), konzumuje jen to pole, které dává smysl, a
 *  hranu pozná přes samostatné `*Seq` čítače (stejná edge-detect konvence jako jinde). */
export interface PenaltyPvpInputMessage {
  shot: { dx: number; dy: number; speed: number };
  shotSeq: number;
  /** -1 = doleva, 0 = uprostřed/nezvoleno, 1 = doprava. */
  diveDir: -1 | 0 | 1;
  diveSeq: number;
}
