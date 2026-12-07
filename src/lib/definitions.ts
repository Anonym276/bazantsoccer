
export interface User {
  id: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
}

export interface GoalkeeperStats {
  highestScore: number;
  totalSaves: number;
  gamesPlayed: number;
}

export interface StrikerStats {
  highestScore: number;
  totalGoals: number;
  gamesPlayed: number;
}

export interface PenaltyStats {
  wins: number;
  losses: number;
  draws: number;
  goalsScored: number;
  saves: number;
  gamesPlayed: number;
}

// Minihra "Trénink" (Skill Games) — souhrnné staty přes všechna 3 cvičení
// (Trojúhelníkové přihrávky / Trestné kopy / VS Attack), viz screens/training.tsx.
export interface TrainingStats {
  sessionsPlayed: number;
  sessionsCompleted: number; // úspěšně dokončená cvičení (viz Match3DResult.trainingSuccess)
  vsAttackBestScore: number; // nejvíc gólů za jednu 45s sérii VS Attack
}

export interface PlayerStats {
  matchesPlayed: number;
  matchesWon: number;
  leaguesCompleted: number;
  packsOpened?: number; // Added to track pack openings for quests
  level: number;
  penaltyStats?: PenaltyStats;
  goalkeeperStats?: GoalkeeperStats;
  strikerStats?: StrikerStats;
  trainingStats?: TrainingStats;
  friendlyMatchesPlayed?: number;
  tutorialCompleted?: boolean;
}

export interface PlayerLeague {
  active: boolean;
  level: number; // 0 (Liga 1) to 5 (Bažantí Liga)
  matchesPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  goalsScored: number;
  goalsConceded: number;
  fouls: number;
  corners: number;
  opponents: string[]; // The 42 opponents for the current season
  homeMatches?: boolean[]; // true = domácí zápas, false = venkovní (50/50 v sezóně)
  status: 'active' | 'completed';
  v2Reset?: boolean; // Flag to ensure everyone starts in Liga 1 once
}

export interface PlayerProfile {
  displayName: string;
  email?: string;
  teamLogoUrl?: string;
}

export type Squad = (string | null)[]; // Array of 11 cardIds or nulls

export interface TeamStats {
  totalAttack: number;
  totalDefense: number;
  averageOverall: number;
  midfieldOverall: number;
  attackers: Card[];
  defenders: Card[];
  midfielders: Card[];
  allPlayers: Card[];
}

export interface Formation {
  name: string;
  positions: string[]; // 11 position names
  rows: string[][]; // Array of rows, each row is an array of position names (must total 11 including GK)
}

export const FORMATIONS: Record<string, Formation> = {
  "4-4-2": {
    name: "4-4-2",
    positions: ["ST", "ST", "LM", "CM", "CM", "RM", "LB", "CB", "CB", "RB", "GK"],
    rows: [["ST", "ST"], ["LM", "CM", "CM", "RM"], ["LB", "CB", "CB", "RB"], ["GK"]]
  },
  "4-3-3": {
    name: "4-3-3",
    positions: ["LW", "ST", "RW", "CM", "CM", "CM", "LB", "CB", "CB", "RB", "GK"],
    rows: [["LW", "ST", "RW"], ["CM", "CM", "CM"], ["LB", "CB", "CB", "RB"], ["GK"]]
  },
  "5-4-1": {
    name: "5-4-1",
    positions: ["ST", "LM", "CM", "CM", "RM", "LWB", "CB", "CB", "CB", "RWB", "GK"],
    rows: [["ST"], ["LM", "CM", "CM", "RM"], ["LWB", "CB", "CB", "CB", "RWB"], ["GK"]]
  },
  "4-5-1": {
    name: "4-5-1",
    positions: ["ST", "LM", "CM", "CM", "CM", "RM", "LB", "CB", "CB", "RB", "GK"],
    rows: [["ST"], ["LM", "CM", "CM", "CM", "RM"], ["LB", "CB", "CB", "RB"], ["GK"]]
  },
  "5-3-2": {
    name: "5-3-2",
    positions: ["ST", "ST", "CM", "CM", "CM", "LWB", "CB", "CB", "CB", "RWB", "GK"],
    rows: [["ST", "ST"], ["CM", "CM", "CM"], ["LWB", "CB", "CB", "CB", "RWB"], ["GK"]]
  },
  "3-4-3": {
    name: "3-4-3",
    positions: ["LW", "ST", "RW", "LM", "CM", "CM", "RM", "CB", "CB", "CB", "GK"],
    rows: [["LW", "ST", "RW"], ["LM", "CM", "CM", "RM"], ["CB", "CB", "CB"], ["GK"]]
  },
  "4-2-4": {
    name: "4-2-4",
    positions: ["LW", "ST", "ST", "RW", "CM", "CM", "LB", "CB", "CB", "RB", "GK"],
    rows: [["LW", "ST", "ST", "RW"], ["CM", "CM"], ["LB", "CB", "CB", "RB"], ["GK"]]
  },
  "3-5-2": {
    name: "3-5-2",
    positions: ["ST", "ST", "LM", "CM", "CM", "CM", "RM", "CB", "CB", "CB", "GK"],
    rows: [["ST", "ST"], ["LM", "CM", "CM", "CM", "RM"], ["CB", "CB", "CB"], ["GK"]]
  },
  "4-1-2-1-2": {
    name: "4-1-2-1-2",
    positions: ["ST", "ST", "CAM", "LM", "RM", "CDM", "LB", "CB", "CB", "RB", "GK"],
    rows: [["ST", "ST"], ["CAM"], ["LM", "RM"], ["CDM"], ["LB", "CB", "CB", "RB"], ["GK"]]
  },
  "4-2-3-1": {
    name: "4-2-3-1",
    positions: ["ST", "LAM", "CAM", "RAM", "CDM", "CDM", "LB", "CB", "CB", "RB", "GK"],
    rows: [["ST"], ["LAM", "CAM", "RAM"], ["CDM", "CDM"], ["LB", "CB", "CB", "RB"], ["GK"]]
  },
  "4-3-2-1": {
    name: "4-3-2-1",
    positions: ["ST", "LF", "RF", "CM", "CM", "CM", "LB", "CB", "CB", "RB", "GK"],
    rows: [["ST"], ["LF", "RF"], ["CM", "CM", "CM"], ["LB", "CB", "CB", "RB"], ["GK"]]
  }
};

export interface ChemistryPoint {
  acquiredAt: number; // Unix timestamp (milliseconds) when this single chemistry point was acquired
}

import { PlayerTrainingStatus, IndividualTrainingExercise } from './training';

export interface PlayerChemistry {
  points: ChemistryPoint[]; // Array of individual chemistry points
  matchesPlayed: number; // Still track for overall stats or quests
  lastSquad: Squad; // Still track for overall stats or quests
}

export interface Player {
  id: string;
  name: string;
  attack: number;
  defense: number;
  score: number;
  position: 'attacker' | 'defender' | 'midfielder' | 'goalkeeper'; // Added position
}

export interface Team {
  id: string;
  name: string;
  players: Player[];
  // Potentially other team-wide stats needed for conditions
}

export interface PlayerTournamentData {
  tournamentId: string;
  enteredAt: number;
  bracket: Bracket;
  currentRound: number; // 1, 2, or 3
  wins: number;
  completed: boolean; // Player finished all matches (win or lose final)
  isWinner: boolean; // Player won the final
}


export interface FriendRequest {
  id: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  status: 'pending';
  createdAt: number;
}

export interface LiveMatchPlayer {
  id: string;
  displayName: string;
  rating: number;
  score: number;
  tactics?: string | null;
}

export interface LiveMatch {
  id: string;
  hostId: string;
  player1: LiveMatchPlayer; // Host
  player2: LiveMatchPlayer; // Guest
  playerIds: string[];
  status: 'pending' | 'active' | 'finished';
  minute: number;
  commentary: string;
  startTime?: number;
  penaltyTaker?: string | null;
}

export type PenaltyChoice = 'left' | 'middle' | 'right' | null;

export interface InMatchPenaltyState {
  isActive: boolean;
  isShooter: boolean; // true if player is shooting, false if player is goalkeeper
  playerChoice: PenaltyChoice;
  opponentChoice: PenaltyChoice;
  outcome?: 'goal' | 'saved' | 'miss' | null;
  resolved: boolean;
}

export interface PenaltyShootoutMatch {
  id: string;
  host: { id: string; displayName: string; score: number; choice: PenaltyChoice };
  guest: { id: string; displayName: string; score: number; choice: PenaltyChoice };
  playerIds: string[];
  round: number;
  turn: 'host' | 'guest'; // Who is currently shooting
  status: 'pending' | 'playing' | 'round_end' | 'finished';
  message: string;
  lastWinner?: 'host' | 'guest' | 'draw';
}

export interface DailyReward {
  date: string; // YYYY-MM-DD
  timestamp?: any; // Firebase Timestamp
  imageUrl?: string | null;
  reward: {
    type: 'coins' | 'card' | 'pack';
    amount?: number;
    cardId?: string;
    packType?: string;
  };
}

export interface ActiveIndividualTraining {
  playerId: string;
  exerciseIds: string[];
  startTime: number; // timestamp
  endTime: number; // timestamp
  isCompleted: boolean;
}

export interface PlayerCosmetics {
  shirtColor: string;
  pantsColor: string;
  sleeveLength: 'short' | 'long';
  sponsorText: string;
  sponsorLogoUrl?: string;
  selectedBall: string;
  selectedBoots: string;
  kitPattern?: string;
  kitColor2?: string;
  kitTrim?: string;
  kitSleeve?: string;
  kitTone?: number;
  kitCollar?: string;
  kitId?: string;
  stadiumIdx?: number;
  crestShape?: 'round' | 'shield' | 'diamond';
  crestColor?: string;
  crestIcon?: string;
  crestColor2?: string;
  crestPattern?: string;
  crestIconColor?: string;
  crestOutline?: string;
  clubBg?: string;
  clubName?: string;
  jerseyNumber?: string;
  jerseyFit?: string;
}

export interface SkillMove {
  id: string;
  name: string;
  stars: number;
  price: number;
  description: string;
}

export const SKILL_MOVES: SkillMove[] = [
  { id: 'open_up_fake_shot', name: 'Open Up Fake Shot', stars: 1, price: 100, description: 'Základní oklamání soupeře.' },
  { id: 'knock_on', name: 'Knock-On', stars: 1, price: 120, description: 'Prudké posunutí míče vpřed s boostem rychlosti.' },
  { id: 'stepover_exit', name: 'Stepover and Exit', stars: 2, price: 200, description: 'Překračovačka s bleskovým únikem.' },
  { id: 'fake_shot', name: 'Fake Shot', stars: 2, price: 220, description: 'Klasická střela naprázdno.' },
  { id: 'roulette', name: 'Roulette (Maradona)', stars: 3, price: 350, description: 'Otočka o 360 stupňů s míčem u nohy.' },
  { id: 'heel_chop', name: 'Heel Chop', stars: 3, price: 380, description: 'Změna směru seknutím patou.' },
  { id: 'lateral_heel_to_heel', name: 'Lateral Heel to Heel', stars: 3, price: 400, description: 'Přehození míče mezi patami do strany.' },
  { id: 'lane_change', name: 'Lane Change (Kroketka)', stars: 4, price: 500, description: 'Bleskové přehození z nohy na nohu.' },
  { id: 'heel_to_heel_flick', name: 'Heel to Heel Flick', stars: 4, price: 520, description: 'Klasické prohození patami vpřed.' },
  { id: 'rainbow', name: 'Rainbow', stars: 4, price: 550, description: 'Přehození míče obloukem přes hlavu.' },
  { id: 'drag_back_spin', name: 'Drag Back Spin', stars: 4, price: 580, description: 'Stáhnutí míče s následnou otočkou.' },
  { id: 'scoop_turn', name: 'Scoop Turn', stars: 4, price: 600, description: 'Naberání míče do otočky.' },
  { id: 'elastico', name: 'Elastico', stars: 5, price: 700, description: 'Bleskový kmit nohou ven a dovnitř.' },
  { id: 'reverse_elastico', name: 'Reverse Elastico', stars: 5, price: 710, description: 'Opačné elastico pro zmatení obránce.' },
  { id: 'advanced_rainbow', name: 'Advanced Rainbow', stars: 5, price: 730, description: 'Pokročilá duha s vyšším obloukem.' },
  { id: 'flair_rainbow', name: 'Flair Rainbow', stars: 5, price: 750, description: 'Absolutní vrchol s patičkou a stylem!' },
];

export interface TeamRoles {
  captain: string | null;
  penaltyTaker: string | null;
  leftCorner: string | null;
  rightCorner: string | null;
  shortFreeKick: string | null;
  longFreeKick: string | null;
}

export interface SkillMapping {
  up: string;
  down: string;
  left: string;
  right: string;
}

export interface PlayerData {
  coins: number;
  ownedCards: string[];
  unlockedSkills?: string[];
  activeSkill?: string;
  skillMapping?: SkillMapping;
  teamRoles?: TeamRoles;
  squad: Squad;
  formation: string;
  stats: PlayerStats;
  league: PlayerLeague;
  profile: PlayerProfile;
  cosmetics?: PlayerCosmetics;
  friendIds?: string[];
  chemistry: PlayerChemistry;
  trainingStatus?: PlayerTrainingStatus; // New field for training status
  activeIndividualTrainings?: ActiveIndividualTraining[]; // Track active individual trainings
  improvedPlayers?: Record<string, { attack: number; defense: number; score: number }>; // Track permanently improved stats per card instance
  /** Trénink (0–30) a rank up (0–5) u jednotlivých karet — klíč = cardId (fáze 3). */
  cardProgress?: Record<string, import('./card-model').CardProgress>;
  /** Síla (energie na tréninky karet) a rank-up body — nové měny. */
  power?: number;
  /** Síla zvlášť pro každou kartu (id → body); získává se hraním s kartou v sestavě. */
  cardPower?: Record<string, number>;
  /** Koupené skill-move hvězdy (cardId → 1–5), v obchodě v sekci Skill Moves. */
  skillBoost?: Record<string, number>;
  ownedSkills?: string[];
  skillSlots?: Partial<Record<'up' | 'down' | 'left' | 'right', string>>;
  rankPoints?: number;
  /** Signing Points — měna pro nákup/prodej hráčů na trhu */
  signingPoints?: number;
  /** počty nákupů v obchodě (pro limity) */
  shopPurchases?: Record<string, { count: number; since: number }>;
  /** otevřená advent dvířka podle roku */
  adventOpened?: Record<string, number[]>;
  /** postup Ledové výpravy (Winter Chronicle) */
  winterExp?: any;
  /** Probíhající tréninky karet (klíč = cardId); karta je po dobu tréninku mimo sestavu. */
  cardTrainings?: Record<string, import('./card-training').CardTraining>;
  tournaments: Record<string, PlayerTournamentData>;
  giftCodesRedeemed: string[];
  completedQuests: string[];
  questProgress: Record<string, { count: number }>;
  tactics?: string;
  tacticsBonus?: number;
  /** Styl hry: normal | attack | ultra_attack | defense | ultra_defense */
  playStyle?: string;
  /** Herní plány (styl útoku + taktika, bez formace) a výchozí plán. */
  gamePlans?: { id: string; name: string; style: string; tactic: string }[];
  defaultGamePlanId?: string;
  /** Kolikrát hráč využil jednotlivé Exchange nabídky (id → počet). */
  exchangeClaims?: Record<string, number>;
  /** Postup v Challenge Mode (id → dokončená kola, využité pokusy). */
  challengeProgress?: Record<string, { round: number; used: number }>;
  dailyStreak: number;
  streak: number;
  lastDailyClaim?: string; // YYYY-MM-DD
  situationsProgress?: Record<number, number>; // level -> stars
  /**
   * Uložená hra Stadion Tycoonu (localStorage save-blob z public/stadium-tycoon-game.js),
   * zrcadlená do Firestore, ať progres přežije smazání dat prohlížeče / restart
   * dev serveru / přechod na jiné zařízení, ne jen lokální localStorage.
   * Tvar odpovídá vnitřnímu `state` objektu hry — Stadion Tycoon si ho sám
   * validuje a migruje (viz migrateState), takže tu záměrně není přesně typovaný.
   */
  stadiumTycoon?: Record<string, unknown>;
}

export const TACTICS_OPTIONS = [
    {
        id: 'all-out-attack',
        name: 'Totální ofenzíva',
        description: 'Tým se vrhne dopředu a snaží se soupeře přestřílet. Rizikem je, že vzadu zůstane díra.',
        condition: 'Součet ATK všech hráčů musí být o 15 % vyšší než průměrný DEF.',
        effect: '+20 % šance na gól, +10 % šance na inkasování.',
        recommended: '3-4-3, 4-2-4'
    },
    {
        id: 'beton',
        name: 'Beton (Catenaccio)',
        description: 'Naprosté soustředění na obranu. Cílem je nedostat gól a doufat v náhodný útok.',
        condition: 'Alespoň 5 hráčů musí mít DEF vyšší než ATK.',
        effect: '-30 % šance soupeře na gól, -25 % tvoje šance na gól.',
        recommended: '5-4-1, 5-3-2'
    },
    {
        id: 'balanced',
        name: 'Vyvážený střed',
        description: 'Taktika založená na stabilitě a vysoké kvalitě hráčů ve všech směrech.',
        condition: 'Průměrné OVR celého týmu musí být vysoké (nad 75).',
        effect: '+5 % k ATK i DEF. Bezpečná volba.',
        recommended: '4-4-2'
    },
    {
        id: 'counter-attack',
        name: 'Rychlý brejk',
        description: 'Tým čeká na soupeřův tlak a pak bleskově zaútočí.',
        condition: 'Alespoň 2 hráči s ATK > 85 a zbytek týmu s vysokým DEF.',
        effect: 'Bonus +15 % k útoku, pokud tě soupeř tlačí.',
        recommended: '4-5-1, 5-2-3'
    },
    {
        id: 'high-press',
        name: 'Drsný presink',
        description: 'Tým se snaží ubojovat míč silou a agresivitou už na polovině soupeře.',
        condition: 'Celkové OVR tvé zálohy musí být vysoké.',
        effect: 'Snižuje soupeřův ATK o 10 %.',
        recommended: '4-3-3'
    },
    {
        id: 'power-play',
        name: 'Power Play (Silová hra)',
        description: 'Tým sází na fyzickou převahu a silné hlavičkáře.',
        condition: 'Průměrné OVR tvých útočníků musí být vysoké.',
        effect: '+15 % k ATK při standardních situacích.',
        recommended: '4-4-2'
    },
    {
        id: 'false-nine',
        name: 'Falešná devítka',
        description: 'Útočník se stahuje a pomáhá záloze ovládnout hřiště.',
        condition: 'Nejlepší útočník musí mít vyšší OVR než nejlepší obránce.',
        effect: 'Snižuje soupeřův DEF o 10 %.',
        recommended: '4-3-3, 4-1-4-1'
    },
    {
        id: 'wing-overload',
        name: 'Přečíslení křídel',
        description: 'Hra se soustředí na kraje hřiště s rychlými výpady.',
        condition: 'Alespoň 4 hráči s ATK o 10 bodů vyšším než DEF.',
        effect: '+12 % k šanci na gól proti úzkým formacím.',
        recommended: '3-4-3, 4-3-3'
    },
    {
        id: 'low-block',
        name: 'Zatažená roleta',
        description: 'Tým stojí velmi hluboko a nepouští soupeře do vápna.',
        condition: 'Součet DEF zálohy a obrany o 20 % vyšší než celkový ATK.',
        effect: '-15 % efektivita soupeře, -20 % tvoje šance na útok.',
        recommended: '4-4-1-1, 4-5-1'
    },
    {
        id: 'all-rounder',
        name: 'All-Rounder',
        description: 'Taktika pro vyrovnaný kádr bez výrazných slabin.',
        condition: 'Rozdíl mezi nejlepším a nejhorším hráčem max 3 body.',
        effect: '+8 % k celkovému skóre týmu díky spolupráci.',
        recommended: 'Jakákoliv standardní'
    }
];

export interface League {
  id: string;
  name: string;
  baseRating?: number;
  useBaseRating: boolean;
  ratingRange: number;
  rewardCoins: number;
  matchCount: number;
  promoteWins: number;
  relegateWins: number;
}

// Predefined card editions
export const CARD_EDITIONS = [
  'basic', 'bronz', 'silver', 'gold', 'training', 'TOTY', 'bažant_soccer_starter',
  'uncommon_blue', 'elite', 'icon', 'hero', 'legend', 'marble_gold_frame',
  'toxic', 'ice_marble', 'storm', 'aqua_strike', 'holo_crimson', 'neon_arena',
  'holo_rivals', 'neon_striker', 'ruby_frame', 'unbreakable', 'ballon_dor', 'lny_silk',
  'anniversary', 'halloween', 'road_to_victory', 'advent', 'winter_chronicle', 'street_stars',
  'goalkeeper', 'challenge', 'tournament', 'obsidian', 'royal', 'prism',
  'frostbite', 'emerald', 'cyber', 'celestial',
] as const;

export type CardEdition = typeof CARD_EDITIONS[number] | string;

import type { CardExtras } from './card-model';

export interface Card extends CardExtras {
  id: string;
  name: string; // Added name property
  imageUrl: string;
  attack: number;
  defense: number;
  overall: number;
  price: number;
  isGoalkeeper?: boolean;
  edition?: CardEdition; // Edition of the card (optional for backward compatibility)
}

export interface ShopOffer {
  id: string;
  type: 'card' | 'coins' | 'pack' | 'bundle';
  itemId: string;
  /** vlastní nabídka: libovolná kombinace odměn */
  bundle?: import('./rewards').RewardBundle;
  title?: string;
  price: number;
  amount?: number; // for coins
  cardCount?: number; // for packs
  imageUrl?: string | null;
  editions?: CardEdition[]; // optional list of allowed editions for pack offers
  /** šance edic v % (edice → váha); hráč je vidí v obchodě */
  editionOdds?: Record<string, number>;
  /** kategorie v obchodě: 'packs' | 'daily' | 'resources' | 'special' */
  category?: string;
  /** limit nákupů na hráče; period: day | week | once */
  purchaseLimit?: number;
  limitPeriod?: 'day' | 'week' | 'once';
  /** zobrazit jako krátký popis pod názvem */
  description?: string;
}

export interface StarterPack {
  cardIds: string[];
  coins: number;
}

export interface GameSettings {
  leagueMatchCount: number;
  matchRewardCoins: number;
  leagueWinRewardCoins: number;
  aiRatingRange: number;
  /** Kurz směnárny ve Stadion Tycoonu — kolik eur dostane hráč za 1 coin z hlavní hry. */
  stadiumExchangeRate: number;
}

export interface GiftCode {
  code: string;
  reward: {
    type: 'coins' | 'card' | 'power' | 'rankPoints' | 'signingPoints' | 'bundle';
    amount?: number;
    cardId?: string;
    bundle?: import('./rewards').RewardBundle;
  };
  createdAt: number;
  redeemedBy: string[];
}

export interface BracketMatch {
  opponent: TournamentOpponent;
  played: boolean;
  won: boolean;
}

export interface Bracket {
  quarterFinal: BracketMatch;
  semiFinal: BracketMatch;
  final: BracketMatch;
}

export interface TournamentOpponent {
    name: string;
    rating?: number;
    difficulty?: 'easy' | 'medium' | 'hard';
}

export interface Tournament {
  id: string;
  name: string;
  endDate: number;
  entryFee: number;
  matchType: 'match' | 'penalty' | 'classic';
  imageUrl?: string | null;
  description: string;
  opponents: {
      quarterFinal: TournamentOpponent;
      semiFinal: TournamentOpponent;
      final: TournamentOpponent;
  };
  reward: {
    type: 'coins' | 'card';
    amount?: number;
    cardId?: string;
  };
  createdAt: number;
  active: boolean;
}


export interface Quest {
  id: string;
  name: string;
  description: string;
  minLevel: number;
  maxLevel: number;
  condition: string;
  reward: {
    type: 'coins' | 'card' | 'power' | 'rankPoints' | 'signingPoints';
    amount?: number;
    cardId?: string;
  };
  rewardLevel: number;
  /** Záložka Day 1/2/3 v úkolech (0 nebo nic = bez dne). */
  day?: number;
  createdAt: number;
}

export interface Situation {
  id: string;
  title: string;
  time: string;
  situation: string;
  options: string[];
  correctOptionIndex: number;
}

export interface SituationLevelReward {
  level: number;
  reward: {
    type: 'coins' | 'card' | 'pack';
    amount?: number;
    cardId?: string;
    packType?: string;
  };
}

export interface LiveEvent {
  id: string;
  name: string;
  subtitle?: string;
  /** Hlavní obrázek (pozadí hlavního menu + banner). */
  imageUrl: string;
  /** Volitelná karta v PLAY hubu (jinak se použije imageUrl). */
  cardImageUrl?: string;
  /** Cílová obrazovka po kliknutí (např. 'tournaments', 'world-cup', 'penalty'). */
  screen: string;
  active: boolean;
  /** Šablona hubu: 'rivals' = přihlašovací odměny + denní výzvy, 'scout' = losování (Rising Stars). */
  template?: 'rivals' | 'scout';
  endDate?: number;
  createdAt?: number;
}

export interface ExchangeOffer {
  id: string;
  name: string;
  description?: string;
  imageUrl?: string;
  /** Kolik hráčů musí hráč odevzdat. */
  requireCount: number;
  minOvr?: number;
  maxOvr?: number;
  rewardType: 'coins' | 'card';
  rewardCoins?: number;
  rewardCardId?: string;
  /** Max. počet výměn na hráče (prázdné = neomezeně). */
  maxClaims?: number;
  active: boolean;
  endDate?: number;
  createdAt?: number;
}

export interface ChallengeRound {
  label: string;
  /** Síla soupeře (OVR bota). */
  opponentOvr: number;
  rewardCoins?: number;
  rewardCardId?: string;
}

/** Challenge Mode (jako ve FC Mobile) — vytváří admin. */
export interface ChallengeMode {
  id: string;
  name: string;
  subtitle?: string;
  imageUrl?: string;
  rounds: ChallengeRound[];
  /** Počet pokusů (proher) než výzva selže. */
  retries?: number;
  active: boolean;
  endDate?: number;
  createdAt?: number;
}

export interface GameConfig {
  challenges?: Record<string, ChallengeMode>;
  liveEvents?: Record<string, LiveEvent>;
  exchangeOffers?: Record<string, ExchangeOffer>;
  cards: Record<string, Card>;
  shopOffers: ShopOffer[];
  starterPack: StarterPack;
  settings: GameSettings;
  giftCodes: Record<string, GiftCode>;
  tournaments: Record<string, Tournament>;
  quests: Record<string, Quest>;
  leagues: Record<string, League>;
  situationsPool?: Situation[];
  totalSituationLevels?: number;
  situationRewards?: Record<number, SituationLevelReward>;
  customEditions?: string[];
  hiddenEditions?: string[];
  /** Vlastní názvy edic (id → název), synchronizované s propojenou šablonou. */
  editionNames?: Record<string, string>;
  clubs?: Record<string, import('./clubs').Club>;
}

export interface MatchResult {
    playerScore: number;
    opponentScore: number;
    fouls: number;
    corners: number;
    playerWins: boolean;
    isDraw: boolean;
    inMatchPenalty?: InMatchPenaltyState;
    playerWinChance: number; // To track the current win chance for the player
}
