import type { CardStats, Foot } from '@/lib/card-model';
import { TeamRoles, SkillMapping } from "@/lib/definitions";
import type { PvpInputMessage, PvpSnapshot, PvpMatchEvent, PenaltyPvpInputMessage, PenaltyPvpSnapshot, PvpReplayState } from './online-types';

export interface Match3DPlayer {
  id: string;
  name: string;
  attack: number;
  defense: number;
  overall: number;
  imageUrl?: string;   // URL fotky hráče pro gólové okno
  position?: string;   // textová pozice (ST, CB, …)
  /** Detailní staty karty (fáze 4: engine je začne používat). Chybí u botů a starých karet bez dopočtu. */
  stats?: CardStats;
  foot?: Foot;
  weakFoot?: number;
  skillMoves?: number;
  /** celá karta (pro kartu při gólu ve stylu FC Mobile) */
  card?: any;
}

export interface Match3DEngineConfig {
  homeTeamName: string;
  awayTeamName: string;
  homeTeamShort?: string; awayTeamShort?: string; homeFlagCc?: string; awayFlagCc?: string;
  /** Klubové logo hráče/bota pro VS kartu po nástupu — chybí-li, engine spadne na /logo.png (Bažant Soccer). */
  homeLogoUrl?: string;
  awayLogoUrl?: string;
  homePlayers: Match3DPlayer[];
  awayPlayers: Match3DPlayer[];
  /** Lavička hráče (střídání v zápase). */
  homeBench?: Match3DPlayer[];
  /** Styl hry: normal | attack | ultra_attack | defense | ultra_defense */
  playStyle?: string;
  gamePlans?: { id: string; name: string; style: string; tactic: string }[];
  gamePlanId?: string;
  formation?: string;       // nastavená formace hráče (např. "4-3-3", "5-3-2")
  isPlayoff?: boolean;      // playoff zápas → prodloužení + penaltový rozstřel při remíze
  /**
   * Samostatná minihra "Penalty" spouštěná z menu / sekce Minihry (MIMO Ligu/Přátelák/
   * Turnaje/World Cup). TRUE = po nástupové znělce engine PŘESKOČÍ normální zápas (žádných
   * 90 minut, žádný výkop) a jde ROVNOU do STEJNÉHO 3D penaltového rozstřelu, jaký běží na
   * konci hraných play-off zápasů (viz startPenaltyShootout() v engine.ts) — identická
   * fyzika, kolize, kamera i UI. Po skončení rozstřelu onComplete dostane obvyklý
   * Match3DResult (penaltyWinner/homePenalties/awayPenalties); volající vrstva
   * (screens/penalty.tsx) podle toho vyplatí odměnu za minihru a NIKDY ho neposílá do
   * ligy/World Cupu.
   */
  skipToPenalties?: boolean;
  /**
   * Minihra "Brankář" (Goalkeeper) z menu / Minihry. VŽDY nastaveno spolu se
   * `skipToPenalties: true`. Hráč hraje PO CELOU DOBU výhradně za brankáře (nikdy
   * nestřílí) -- AI/bot pálí 5 náhodných ran po celé (zvětšené) bráně, se stejnou
   * 10-15% šancí na vyložené minutí jako standardní AI penalty logika (viz
   * _firePenaltyShot() v engine.ts), a s obtížností (rychlost střely + reakční čas
   * před ní) rostoucí s každým dalším pokusem. Engine reuse-uje 100 % existující
   * penaltový handler (stejná fyzika/kolize/kamera/UI) -- jen po celou dobu drží
   * `_penaltyTeam==='A'` místo běžného střídání H/A. Po odchytání série dostane
   * onComplete Match3DResult navíc s `goalkeeperSaves`/`goalkeeperShotsTotal`;
   * volající vrstva (screens/goalkeeper.tsx) podle úspěšnosti vyplatí Coiny a vrátí
   * hráče do menu Miniher -- nikdy neběží ligu/World Cup/žádný jiný mód.
   */
  goalkeeperMinigame?: boolean;
  /**
   * Minihra "Trénink" (Skill Games, 2026-09-23) z menu / Minihry — vybírá JEDNO ze 3
   * interaktivních 3D cvičení, náhodně zvolené volající vrstvou (screens/training.tsx):
   *  - 'triangle' — Trojúhelníkové přihrávky: 3 náhodní hráči v rozích svítícího
   *    trojúhelníku, cíl je odehrát určený počet přihrávek v časovém limitu.
   *  - 'freekick' — Trestné kopy: reálná 3D fyzika/kolize jako u penalty, jen míč posunutý
   *    za vápno pod náhodným úhlem/vzdáleností + zeď 3-4 obránců; hráč kreslí gestem
   *    křivku letu (zakřivení kolem zdi).
   *  - 'vsattack' — VS Attack: opakované náhodné útočné vlny (3v1/2v1/1v1/2v2) proti
   *    brankáři, časový limit, počítadlo gólů.
   * Engine.ts vždy reuse-uje existující fyziku/AI/kolize/kamer (100 % stejnou jako Liga/
   * Přátelák/Turnaje/World Cup/online PvP/ostatní minihry) -- jen s dočasně zúženými
   * homePlayers/awayPlayers/players poli na hráče aktuální vlny (ostatní jsou skryti).
   * Nikdy nastaveno spolu se skipToPenalties/goalkeeperMinigame.
   */
  trainingMinigame?: 'triangle' | 'freekick' | 'vsattack';
  activeSkill?: string;
  skillMapping?: SkillMapping;
  teamRoles?: TeamRoles;
  cosmetics?: {
    shirtColor: string;
    pantsColor: string;
    sleeveLength: 'short' | 'long';
    sponsorText: string;
    sponsorLogoUrl?: string;
    selectedBall: string;
    selectedBoots?: string;
    kit?: { pattern: string; c2: string; trim?: string };
    kitPattern?: string; kitColor2?: string; kitTrim?: string; kitSleeve?: string; kitTone?: number; kitCollar?: string;
  };
  /** Barvy dresu soupeře (away tým) — pro WC zápasy z PDF databáze */
  awayCosmetics?: {
    shirtColor: string;
    pantsColor: string;
    kit?: { pattern: string; c2: string; trim?: string };
    kitPattern?: string; kitColor2?: string; kitTrim?: string; kitSleeve?: string; kitTone?: number; kitCollar?: string;
  };
  /**
   * Příznak World Cup zápasu.
   * TRUE = match-3d-view NESMÍ přepsat cosmetics/homePlayers ligovými daty z Firebase.
   * Barvy dresů a hráči jsou striktně z PDF databáze.
   */
  wcMatch?: boolean;
  /**
   * ONLINE PvP (real-time multiplayer, Firebase Realtime Database) — VÝHRADNĚ pro zápas
   * spuštěný z "Vyzvat" v sekci Kamarádi po přijetí výzvy. Kdykoli je `online` undefined
   * (Liga/Přátelák/Turnaje/World Cup i lokální kamarádský zápas), engine.ts se chová
   * naprosto identicky jako předtím — tenhle blok nic z existujícího chování nemění.
   */
  online?: {
    /** true = tohle zařízení běží plnou fyzikální simulaci a je zdrojem pravdy (host).
     *  false = GUEST — engine.ts pořád vykresluje TOTOŽNOU bohatou scénu (stadion/dav/
     *  textury/kompletní soupisky), ale NEBĚŽÍ žádnou fyziku ani AI — každý snímek jen
     *  "loutkuje" (interpoluje) pozice všech 22 hráčů + míče podle posledního přijatého
     *  snapshotu, viz applyRemoteSnapshot() v Match3DInstance a frame()'s guest větev. */
    isHost: boolean;
    /** RTDB místnost tohoto zápasu — match-3d-view.tsx si podle ní sama napojí
     *  poslech vstupu guesta (sendRemoteInput) i smajlíky, engine.ts sám roomId nezná. */
    roomId: string;
    /** Zavoláno ~15×/s s aktuálním stavem zápasu — host to posílá do RTDB pro guesta. */
    onLocalSnapshot?: (snapshot: PvpSnapshot) => void;
    /** HOST-side only: zavoláno OKAMŽITĚ (mimo throttle) při gólu (se střelcem/foto/staty)
     *  nebo kartě -- samostatná lehká RTDB větev (match_events, viz PvpMatchEvent), aby
     *  guest viděl identickou gólovou tabulku/kartu jako host, i když jeho vlastní kopie
     *  soupisky nemá foto/staty (viz buildTeamFromRoomPlayers). */
    onLocalEvent?: (event: PvpMatchEvent) => void;
    /** Zavoláno jednou při konci zápasu (stejná data jako onComplete), pro zápis do RTDB. */
    onMatchEnd?: (result: Match3DResult) => void;
    /** GUEST-side only: zavoláno enginem (~11×/s + na každou diskrétní akci) s guestovým
     *  vlastním vstupem (joystick/tlačítka, viz engine.ts touchBtn registrace a
     *  guestSendInput()) -- match-3d-view.tsx/use-online-pvp.tsx to posílá do RTDB pro
     *  hosta (publishInput). Beze smyslu na hostově straně (guest větev frame() se tam
     *  nikdy nespustí). Guest teď ovládá zápas přes STEJNÝ nativní #joyZone/#btnZone HUD
     *  jako host, žádný samostatný React overlay navíc. */
    onLocalInput?: (input: PvpInputMessage) => void;
    /** Voláno na OBOU stranách (host i guest), okamžitě jakmile TENHLE hráč klikne na
     *  vlastní [Pokračovat v zápase] v Livesport poločasovém okně (45') -- zapisuje se
     *  jako `{host|guest}HalftimeReady` do PvpRoom (viz `ackHalftimeContinue` v
     *  lib/pvp-online.ts). 2. poločas se rozehraje teprve, až jsou OBĚ strany ready
     *  (viz `setPeerHalftimeReady` níže) -- žádné jednostranné "zamrznutí" druhé
     *  strany. Konec zápasu (90') zůstává beze změny -- jedno kliknutí stačí. */
    onHalftimeContinue?: () => void;
    /** Voláno VÝHRADNĚ tím zařízením, které je právě "střelcem" (kdo dal gól) -- viz
     *  PvpReplayState/[[goal replay sync]]. Když skóruje tým H, volá ho host; když tým
     *  A, volá ho GUEST (jeho vlastní gól) -- tenhle kanál je proto OBOUSMĚRNÝ, na
     *  rozdíl od onLocalSnapshot/onLocalEvent výše. Druhá strana (nestřelec) svůj
     *  replay jen zrcadlí přes `applyRemoteReplay` níže, nikdy sama nevolá. */
    onLocalReplay?: (state: PvpReplayState) => void;
    /** ONLINE PENALTY PvP (2026-08-26) — VÝHRADNĚ když je zároveň `skipToPenalties:true`
     *  (viz [[online_penalty_pvp]] project memory). HOST-side: zavoláno throttled (~20×/s)
     *  + na každou změnu kola/výsledku s aktuálním stavem rozstřelu -- use-online-penalty-
     *  pvp.tsx to posílá do RTDB (publishPenaltySnapshot) pro guesta. Beze smyslu, pokud
     *  `skipToPenalties` není nastaveno (engine.ts penalty-online větev se tam nikdy
     *  nespustí) -- normální zápas i lokální minihra "Penalty" se chovají beze změny. */
    onLocalPenaltySnapshot?: (snapshot: PenaltyPvpSnapshot) => void;
    /** ONLINE PENALTY PvP: GUEST-side only, analogie onLocalInput výše, ale pro rozstřel --
     *  zavoláno při odeslání swipe-to-shoot zaměření (když je guest na tahu jako střelec,
     *  tým A) nebo GK šipky (když guest brání jako brankář proti kopu hosta, tým H). */
    onLocalPenaltyInput?: (input: PenaltyPvpInputMessage) => void;
  };
}

export interface Match3DResult {
  homeGoals: number;
  awayGoals: number;
  fouls: number;
  corners: number;
  penaltyWinner?: 'H' | 'A'; // vítěz penaltového rozstřelu (pouze playoff)
  homePenalties?: number;    // počet proměněných penalty (H)
  awayPenalties?: number;    // počet proměněných penalty (A)
  goalkeeperSaves?: number;      // minihra "Brankář": počet úspěšných zákroků (chyceno NEBO mimo) z odchytané série
  goalkeeperShotsTotal?: number; // minihra "Brankář": celkový počet ran v sérii
  trainingSuccess?: boolean;     // minihra "Trénink": true = cvičení úspěšně dokončeno (viz trainingMinigame)
  trainingScore?: number;        // minihra "Trénink" (jen 'vsattack'): počet vstřelených gólů za celou vlnu
}

export interface Match3DInstance {
  destroy: () => void;
  setMentality: (mentality: 'DEFEND' | 'MEDIUM' | 'ATTACK') => void;
  setAutoplay: (isAutoplay: boolean) => void;
  triggerSkill: (direction?: 'up' | 'down' | 'left' | 'right') => void;
  setSprinting: (sprint: boolean) => void;
  hasBallPossession: () => boolean;
  triggerTackle: () => void;
  triggerSlide: () => void;
  triggerClearance: () => void;
  isOnOwnHalf: () => boolean;
  unlockAndStartIntroMusic: () => void;
  /** ONLINE PvP only: pošle poslední přijatý vstup guesta do enginu (host-side). Bez
   *  {config.online.isHost:true} nemá žádný efekt (remotePlayer zůstává null). */
  sendRemoteInput?: (input: PvpInputMessage) => void;
  /** ONLINE PvP only: pošle poslední přijatý snapshot stavu zápasu do enginu (guest-side).
   *  Bez {config.online.isHost:false} nemá žádný efekt (guest větev frame() se nikdy
   *  nespustí, protože se pro ni nikdy nekontroluje `isHost===false`). */
  applyRemoteSnapshot?: (snapshot: PvpSnapshot) => void;
  /** ONLINE PvP only (guest-side): match-3d-view.tsx sem předává poslední přijatou herní
   *  událost (gól se střelcem / karta, viz match_events RTDB větev a PvpMatchEvent) --
   *  engine.ts si podle `type` zobrazí buď stejnou TV gólovou kartu, nebo kartové
   *  oznámení, jaké má host. Beze smyslu na hostově straně (host si tyhle overlaye
   *  spouští přímo lokálně, viz scoreGoal()/showCard() v engine.ts). */
  applyRemoteMatchEvent?: (event: PvpMatchEvent) => void;
  /** ONLINE PvP only ("Synchronizace startovního časovače"): match-3d-view.tsx sem
   *  předává, jestli DRUHÁ strana (host<->guest) už potvrdila dokončené načtení své 3D
   *  scény (viz PvpRoom.hostSceneReady/guestSceneReady). Dokud `false`, engine.ts po
   *  doběhnutí tunelové znělky (introT<=0) NEODKOPNE -- podrží se na místě, ať jeden hráč
   *  nezačne dřív, než se druhý stihne připojit. Beze smyslu pro zápas, kde config.online
   *  je undefined (výkop tam nikdy nečeká). */
  setOnlinePeerReady?: (ready: boolean) => void;
  /** ONLINE PvP only: true, pokud engine právě čeká na `setOnlinePeerReady(true)` od
   *  druhé strany (viz výše) -- match-3d-view.tsx podle toho zobrazí "Čeká se na
   *  soupeře…" překryv. Vždy false pro zápas, kde config.online je undefined. */
  isWaitingForOpponent?: () => boolean;
  /** ONLINE PvP only (Livesport poločas): match-3d-view.tsx sem předává, jestli DRUHÁ
   *  strana (host<->guest) už klikla na vlastní [Pokračovat v zápase] v poločasovém
   *  okně (viz PvpRoom.hostHalftimeReady/guestHalftimeReady). Engine (jen na hostovi)
   *  podle toho, spolu s vlastním kliknutím, rozhodne, kdy skutečně rozehrát 2.
   *  poločas -- viz onHalftimeContinue výše. Beze smyslu pro zápas, kde config.online
   *  je undefined. */
  setPeerHalftimeReady?: (ready: boolean) => void;
  /** ONLINE PvP only (gólový 3D replay): match-3d-view.tsx sem předává poslední přijatý
   *  PvpReplayState -- na straně, která NENÍ "střelec" (viz PvpReplayState), engine
   *  podle něj zrcadlí kameru replaye a ukončí ho ve stejný moment jako střelec. Na
   *  straně střelce (controller) je no-op. */
  applyRemoteReplay?: (state: PvpReplayState) => void;
  /** ONLINE PENALTY PvP only (host-side): pošle poslední přijatý vstup guesta (shot aim /
   *  GK dive) do enginu -- viz [[online_penalty_pvp]]. Bez `{skipToPenalties:true,
   *  online:{isHost:true}}` nemá žádný efekt. */
  sendRemotePenaltyInput?: (input: PenaltyPvpInputMessage) => void;
  /** ONLINE PENALTY PvP only (guest-side): pošle poslední přijatý stav rozstřelu od hosta
   *  do enginu -- guest podle toho "loutkuje" míč/brankáře/kolo, žádnou fyziku sám nepočítá. */
  applyRemotePenaltySnapshot?: (snapshot: PenaltyPvpSnapshot) => void;
}
