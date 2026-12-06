// ============================================================
//  WORLD CUP DATA — 48 týmů, 12 skupin A–L
//  Zdroj: jmena hracu.pdf (přesné statistiky + barvy dresů)
// ============================================================

export interface WCPlayer {
  pos: string;
  name: string;
  defense: number;
  attack: number;
  overall: number;
}

export interface WCTeam {
  id: string;
  name: string;
  flag: string;
  shirtColor: string;
  pantsColor: string;
  group: string;
  players: WCPlayer[];
  ovr: number;
}

export type WCGroupMatchResult = {
  played: boolean;
  homeGoals: number;
  awayGoals: number;
  won: boolean;
  draw: boolean;
};

export type WCRound = 'r32' | 'r16' | 'qf' | 'sf' | 'final';

/** Jeden zápas v playoff pavouku */
export interface BracketMatch {
  id: string;              // e.g. "r32_0", "r16_3"
  homeId: string | null;  // team ID nebo null = TBD
  awayId: string | null;
  homeGoals?: number;
  awayGoals?: number;
  winnerId?: string;
  played: boolean;
}

/** Playoff pavouk — data pro každé kolo */
export type PlayoffBracket = Partial<Record<WCRound, { matches: BracketMatch[] }>>;

/** Statistiky jednoho týmu v průběhu skupinové fáze (Livesport tabulka) */
export interface TeamGroupStats {
  played: number;
  pts: number;
  gf: number;
  ga: number;
  /** Výsledky zápasů po kolech: 'W'=výhra, 'D'=remíza, 'L'=prohra, null=ještě neodehráno */
  form: (string | null)[];
}

/** Výsledky ve všech 12 skupinách: skupinaKey → teamId → stats */
export type AllGroupsData = Record<string, Record<string, TeamGroupStats>>;

/** Skóre jednoho skupinového zápasu */
export interface GroupMatchScore {
  homeId: string;
  awayId: string;
  homeGoals: number;
  awayGoals: number;
}

/**
 * Skóre všech skupinových zápasů.
 * Struktura: skupinaKey → koloPole (jako string "0","1","2") → zápasy.
 * POZOR: záměrně používáme Record<string, Record<string, ...>> místo Array<Array<...>>
 * protože Firestore nepodporuje vnořená pole (nested arrays)!
 */
export type GroupMatchScores = Record<string, Record<string, GroupMatchScore[]>>;

export interface WCPlayerState {
  teamId: string;
  enteredAt: number;
  coinsDeducted: boolean;
  schedule: [string, string, string];
  matchesPlayed: number;
  groupPoints: number;
  groupGF: number;
  groupGA: number;
  groupRank: number | null;
  groupMatches: {
    m1: WCGroupMatchResult | null;
    m2: WCGroupMatchResult | null;
    m3: WCGroupMatchResult | null;
  };
  qualified: boolean;
  knockoutRound: WCRound | 'eliminated' | 'champion' | null;
  knockoutMatches: Partial<Record<WCRound, WCGroupMatchResult>>;
  coinsEarned: number;
  completed: boolean;
  /** Výsledky všech zápasů ve všech 12 skupinách — pro Livesport tabulky */
  allGroupsData?: AllGroupsData;
  /** Skóre jednotlivých zápasů ve skupinách — pro zobrazení výsledků pod tabulkou */
  groupMatchScores?: GroupMatchScores;
  /** Playoff pavouk se všemi zápasy kolo po kole */
  playoffBracket?: PlayoffBracket;
}

export const WC_REWARDS: Record<string, number> = {
  r32: 50, r16: 100, qf: 250, sf: 500, final: 1000,
};

// ── Barvy (název → hex) ───────────────────────────────────────
const C = {
  bila:     '#f5f5f5',
  cervena:  '#cc1111',
  modra:    '#1144cc',
  tmModra:  '#001166',
  blankyt:  '#6eb4db',
  svetModra:'#5bb4e8',
  zelena:   '#1a7a1a',
  zelenaS:  '#006633',
  zluta:    '#ffdd00',
  cerna:    '#1a1a1a',
  vinova:   '#7a1133',
  oranzova: '#ff6600',
};

function computeOvr(players: WCPlayer[]): number {
  return Math.round(players.reduce((s, p) => s + p.overall, 0) / players.length * 10) / 10;
}

function team(id: string, name: string, flag: string, shirt: string, pants: string, group: string, players: WCPlayer[]): WCTeam {
  return { id, name, flag, shirtColor: shirt, pantsColor: pants, group, players, ovr: computeOvr(players) };
}

// ── SKUPINA A ────────────────────────────────────────────────
const MEX = team('mex','Mexiko','🇲🇽',C.zelena,C.bila,'A',[
  {pos:'GK',name:'Ochoaa',defense:20,attack:1,overall:10},
  {pos:'RB',name:'Sanchezz',defense:19,attack:14,overall:16},
  {pos:'CB',name:'Montess',defense:21,attack:5,overall:13},
  {pos:'CB',name:'Vasquezz',defense:20,attack:5,overall:12},
  {pos:'LB',name:'Gallardoo',defense:19,attack:15,overall:17},
  {pos:'CM',name:'Alvarezz',defense:22,attack:18,overall:20},
  {pos:'CM',name:'Chavezz',defense:18,attack:21,overall:19},
  {pos:'RW',name:'Antunaa',defense:11,attack:23,overall:17},
  {pos:'CAM',name:'Pinedaa',defense:12,attack:22,overall:17},
  {pos:'LW',name:'Quinoness',defense:11,attack:25,overall:18},
  {pos:'ST',name:'Gimenezz',defense:9,attack:29,overall:19},
]);
const RSA = team('rsa','Jihoafrická republika','🇿🇦',C.zluta,C.zelenaS,'A',[
  {pos:'GK',name:'Williams s',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Mudauu',defense:18,attack:14,overall:16},
  {pos:'CB',name:'Kekanaa',defense:19,attack:5,overall:12},
  {pos:'CB',name:'Mvalaa',defense:19,attack:5,overall:12},
  {pos:'LB',name:'Modibaa',defense:18,attack:15,overall:16},
  {pos:'CM',name:'Mokoenaa',defense:19,attack:19,overall:19},
  {pos:'CM',name:'Sitholee',defense:19,attack:16,overall:17},
  {pos:'RW',name:'Morenaa',defense:11,attack:22,overall:16},
  {pos:'CAM',name:'Zvanee',defense:12,attack:24,overall:18},
  {pos:'LW',name:'Tauu',defense:11,attack:25,overall:18},
  {pos:'ST',name:'Makgopaa',defense:9,attack:23,overall:16},
]);
const KOR = team('kor','Jižní Korea','🇰🇷',C.cervena,C.cerna,'A',[
  {pos:'GK',name:'Jo o',defense:20,attack:1,overall:10},
  {pos:'RB',name:'Seoll',defense:19,attack:16,overall:17},
  {pos:'CB',name:'Kim CB',defense:28,attack:5,overall:16},
  {pos:'CB',name:'Jung g',defense:19,attack:5,overall:12},
  {pos:'LB',name:'Kim LB',defense:19,attack:15,overall:17},
  {pos:'CM',name:'Hwang CM',defense:22,attack:20,overall:21},
  {pos:'CM',name:'Park k',defense:19,attack:16,overall:17},
  {pos:'RW',name:'Lee e',defense:12,attack:30,overall:21},
  {pos:'CAM',name:'Lebe e',defense:12,attack:25,overall:18},
  {pos:'LW',name:'Son n',defense:12,attack:39,overall:25},
  {pos:'ST',name:'Hwang ST',defense:9,attack:28,overall:18},
]);
const CZE = team('cze','Česko','🇨🇿',C.cervena,C.bila,'A',[
  {pos:'GK',name:'Staněkk',defense:22,attack:1,overall:11},
  {pos:'RB',name:'Coufall',defense:21,attack:18,overall:19},
  {pos:'CB',name:'Holešš',defense:22,attack:6,overall:14},
  {pos:'CB',name:'Hranáčč',defense:22,attack:5,overall:13},
  {pos:'LB',name:'Jurásekk',defense:19,attack:18,overall:18},
  {pos:'CM',name:'Součekk',defense:25,attack:22,overall:23},
  {pos:'CM',name:'Provodd',defense:19,attack:21,overall:20},
  {pos:'RW',name:'Černýý',defense:11,attack:24,overall:17},
  {pos:'CAM',name:'Barákk',defense:13,attack:25,overall:19},
  {pos:'LW',name:'Hložekk',defense:11,attack:26,overall:18},
  {pos:'ST',name:'Schickk',defense:9,attack:30,overall:19},
]);

// ── SKUPINA B ────────────────────────────────────────────────
const CAN = team('can','Kanada','🇨🇦',C.cervena,C.bila,'B',[
  {pos:'GK',name:'Crepauu',defense:17,attack:1,overall:9},
  {pos:'RB',name:'Johnssonn',defense:16,attack:11,overall:14},
  {pos:'CB',name:'Bombitozz',defense:17,attack:6,overall:12},
  {pos:'CB',name:'Millerrr',defense:16,attack:6,overall:11},
  {pos:'LB',name:'Davidss',defense:19,attack:26,overall:23},
  {pos:'CM',name:'Estaquioo',defense:18,attack:18,overall:17},
  {pos:'CM',name:'Koneee',defense:15,attack:18,overall:16},
  {pos:'RW',name:'Buckerr',defense:11,attack:19,overall:15},
  {pos:'CAM',name:'Shaffelburgg',defense:11,attack:18,overall:14},
  {pos:'LW',name:'Millaroo',defense:11,attack:17,overall:14},
  {pos:'ST',name:'Devlinn',defense:9,attack:24,overall:17},
]);
const SUI = team('sui','Švýcarsko','🇨🇭',C.cervena,C.bila,'B',[
  {pos:'GK',name:'Koblerr',defense:22,attack:1,overall:12},
  {pos:'RB',name:'Widmerr',defense:18,attack:12,overall:15},
  {pos:'CB',name:'Akandii',defense:23,attack:7,overall:16},
  {pos:'CB',name:'Elvedii',defense:19,attack:6,overall:13},
  {pos:'LB',name:'Rodriguezz',defense:18,attack:11,overall:15},
  {pos:'CM',name:'Xhokoo',defense:22,attack:21,overall:21},
  {pos:'CM',name:'Freulererr',defense:19,attack:17,overall:18},
  {pos:'RW',name:'Ndoyoo',defense:12,attack:21,overall:16},
  {pos:'CAM',name:'Shaqirrii',defense:10,attack:21,overall:15},
  {pos:'LW',name:'Vargass',defense:11,attack:20,overall:15},
  {pos:'ST',name:'Embalóó',defense:9,attack:22,overall:15},
]);
const QAT = team('qat','Katar','🇶🇦',C.vinova,C.bila,'B',[
  {pos:'GK',name:'Barshamii',defense:16,attack:1,overall:8},
  {pos:'RB',name:'Ro-Roo',defense:15,attack:9,overall:12},
  {pos:'CB',name:'Mendess',defense:16,attack:5,overall:11},
  {pos:'CB',name:'Khouhkii',defense:16,attack:6,overall:11},
  {pos:'LB',name:'Al-Brakee',defense:15,attack:10,overall:12},
  {pos:'CM',name:'Fatahyy',defense:16,attack:14,overall:15},
  {pos:'CM',name:'Jaberr',defense:15,attack:14,overall:14},
  {pos:'RW',name:'Al-Haydosss',defense:10,attack:18,overall:14},
  {pos:'CAM',name:'Hatemm',defense:11,attack:18,overall:14},
  {pos:'LW',name:'Afifii',defense:11,attack:22,overall:16},
  {pos:'ST',name:'Alíí',defense:8,attack:20,overall:14},
]);
const BIH = team('bih','Bosna a Hercegovina','🇧🇦',C.modra,C.bila,'B',[
  {pos:'GK',name:'Vasill',defense:17,attack:1,overall:9},
  {pos:'RB',name:'Dedicc',defense:18,attack:15,overall:16},
  {pos:'CB',name:'Katicc',defense:17,attack:6,overall:12},
  {pos:'CB',name:'Ahmedhodzicc',defense:18,attack:6,overall:12},
  {pos:'LB',name:'Kolasinaa',defense:18,attack:10,overall:14},
  {pos:'CM',name:'Hajradinovicc',defense:15,attack:18,overall:16},
  {pos:'CM',name:'Tahirovicc',defense:16,attack:15,overall:15},
  {pos:'RW',name:'Viscaa',defense:11,attack:19,overall:15},
  {pos:'CAM',name:'Rahmanovicc',defense:12,attack:18,overall:15},
  {pos:'LW',name:'Demiroo',defense:11,attack:22,overall:16},
  {pos:'ST',name:'Džekošš',defense:8,attack:23,overall:16},
]);

// ── SKUPINA C ────────────────────────────────────────────────
const BRA = team('bra','Brazílie','🇧🇷',C.zluta,C.modra,'C',[
  {pos:'GK',name:'Alissonn',defense:29,attack:1,overall:15},
  {pos:'RB',name:'Daniloo',defense:25,attack:18,overall:21},
  {pos:'CB',name:'Marquinhoss',defense:29,attack:6,overall:17},
  {pos:'CB',name:'Gabriel l',defense:29,attack:6,overall:17},
  {pos:'LB',name:'Arannaa',defense:23,attack:20,overall:21},
  {pos:'CM',name:'Guimaraess',defense:26,attack:26,overall:26},
  {pos:'CM',name:'Paquetá',defense:22,attack:30,overall:26},
  {pos:'RW',name:'Rodrygoo',defense:13,attack:36,overall:24},
  {pos:'CAM',name:'Neymar r',defense:12,attack:36,overall:24},
  {pos:'LW',name:'Vinicius s',defense:12,attack:46,overall:29},
  {pos:'ST',name:'Endrikk',defense:10,attack:31,overall:20},
]);
const MAR = team('mar','Maroko','🇲🇦',C.cervena,C.zelenaS,'C',[
  {pos:'GK',name:'Bonoo',defense:26,attack:1,overall:13},
  {pos:'RB',name:'Hakimmí',defense:25,attack:28,overall:26},
  {pos:'CB',name:'Aguerdd',defense:25,attack:5,overall:15},
  {pos:'CB',name:'Saiss s',defense:23,attack:6,overall:14},
  {pos:'LB',name:'Mazraouii',defense:24,attack:19,overall:21},
  {pos:'CM',name:'Amrabatt',defense:26,attack:17,overall:21},
  {pos:'CM',name:'Ounahii',defense:21,attack:26,overall:23},
  {pos:'RW',name:'Ziyechh',defense:11,attack:28,overall:19},
  {pos:'CAM',name:'Diazzo',defense:14,attack:33,overall:23},
  {pos:'LW',name:'Adlii',defense:12,attack:26,overall:19},
  {pos:'ST',name:'En-Nesyrii',defense:9,attack:28,overall:18},
]);
const HAI = team('hai','Haiti','🇭🇹',C.modra,C.cervena,'C',[
  {pos:'GK',name:'Placidee',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Arcuss',defense:19,attack:15,overall:17},
  {pos:'CB',name:'Adee',defense:19,attack:5,overall:12},
  {pos:'CB',name:'Metusalaa',defense:19,attack:5,overall:12},
  {pos:'LB',name:'Christiann',defense:18,attack:15,overall:16},
  {pos:'CM',name:'Alceuss',defense:19,attack:17,overall:18},
  {pos:'CM',name:'Pierre e',defense:19,attack:18,overall:18},
  {pos:'RW',name:'Picaultt',defense:11,attack:23,overall:17},
  {pos:'CAM',name:'Nazonn',defense:11,attack:25,overall:18},
  {pos:'LW',name:'Guerrierr',defense:11,attack:22,overall:16},
  {pos:'ST',name:'Pierrott',defense:9,attack:25,overall:17},
]);
const SCO = team('sco','Skotsko','🏴󠁧󠁢󠁳󠁣󠁴󠁿',C.tmModra,C.bila,'C',[
  {pos:'GK',name:'Gunn n',defense:22,attack:1,overall:11},
  {pos:'RB',name:'Ralstonn',defense:21,attack:16,overall:18},
  {pos:'CB',name:'Hendryy',defense:23,attack:5,overall:14},
  {pos:'CB',name:'Porteouss',defense:22,attack:5,overall:13},
  {pos:'LB',name:'Robertsonn',defense:23,attack:25,overall:24},
  {pos:'CM',name:'McGinn n',defense:21,attack:27,overall:24},
  {pos:'CM',name:'McTominayy',defense:22,attack:28,overall:25},
  {pos:'RW',name:'Forrestt',defense:11,attack:23,overall:17},
  {pos:'CAM',name:'McGregor r',defense:18,attack:24,overall:21},
  {pos:'LW',name:'Christiee',defense:13,attack:25,overall:19},
  {pos:'ST',name:'Shanklandd',defense:9,attack:25,overall:17},
]);

// ── SKUPINA D ────────────────────────────────────────────────
const USA = team('usa','USA','🇺🇸',C.bila,C.modra,'D',[
  {pos:'GK',name:'Turnerr',defense:23,attack:1,overall:12},
  {pos:'RB',name:'Destt',defense:20,attack:23,overall:21},
  {pos:'CB',name:'Richardss',defense:24,attack:5,overall:14},
  {pos:'CB',name:'Ream m',defense:22,attack:5,overall:13},
  {pos:'LB',name:'Robinsonn',defense:23,attack:19,overall:21},
  {pos:'CM',name:'McKenniee',defense:24,attack:24,overall:24},
  {pos:'CM',name:'Adamss',defense:25,attack:17,overall:21},
  {pos:'RW',name:'Weahh',defense:12,attack:27,overall:19},
  {pos:'CAM',name:'Reynaa',defense:12,attack:28,overall:20},
  {pos:'LW',name:'Pulisicc',defense:13,attack:33,overall:23},
  {pos:'ST',name:'Balogunn',defense:10,attack:29,overall:19},
]);
const PAR = team('par','Paraguay','🇵🇾',C.cervena,C.modra,'D',[
  {pos:'GK',name:'Coronell',defense:21,attack:1,overall:11},
  {pos:'RB',name:'Velasquezz',defense:21,attack:17,overall:19},
  {pos:'CB',name:'Gomez z',defense:24,attack:5,overall:14},
  {pos:'CB',name:'Alderette',defense:24,attack:5,overall:14},
  {pos:'LB',name:'Espinozaa',defense:20,attack:16,overall:18},
  {pos:'CM',name:'Cubass',defense:22,attack:17,overall:19},
  {pos:'CM',name:'Villasantii',defense:22,attack:21,overall:21},
  {pos:'RW',name:'Almirónn',defense:12,attack:28,overall:20},
  {pos:'CAM',name:'Encisso',defense:12,attack:27,overall:19},
  {pos:'LW',name:'Sosá',defense:11,attack:25,overall:18},
  {pos:'ST',name:'Sanabriá',defense:9,attack:27,overall:18},
]);
const AUS = team('aus','Austrálie','🇦🇺',C.zluta,C.zelenaS,'D',[
  {pos:'GK',name:'Ryann',defense:22,attack:1,overall:11},
  {pos:'RB',name:'Strainn',defense:19,attack:16,overall:17},
  {pos:'CB',name:'Souttarr',defense:24,attack:6,overall:15},
  {pos:'CB',name:'Rowless',defense:20,attack:5,overall:12},
  {pos:'LB',name:'Behichh',defense:20,attack:15,overall:17},
  {pos:'CM',name:'Irvinee',defense:21,attack:21,overall:21},
  {pos:'CM',name:'Metcalfee',defense:20,attack:19,overall:19},
  {pos:'RW',name:'Boylee',defense:11,attack:23,overall:17},
  {pos:'CAM',name:'McGreee',defense:12,attack:24,overall:18},
  {pos:'LW',name:'Goodwinn',defense:12,attack:24,overall:18},
  {pos:'ST',name:'Dukee',defense:9,attack:23,overall:16},
]);
const TUR = team('tur','Turecko','🇹🇷',C.cervena,C.bila,'D',[
  {pos:'GK',name:'Günokk',defense:23,attack:1,overall:12},
  {pos:'RB',name:'Çelikk',defense:22,attack:18,overall:20},
  {pos:'CB',name:'Demirall',defense:25,attack:5,overall:15},
  {pos:'CB',name:'Bardakcıı',defense:24,attack:6,overall:15},
  {pos:'LB',name:'Kadıoğluu',defense:21,attack:25,overall:23},
  {pos:'CM',name:'Özcann',defense:24,attack:19,overall:21},
  {pos:'CM',name:'Çalhanoğluu',defense:20,attack:32,overall:26},
  {pos:'RW',name:'Yılmazz',defense:12,attack:26,overall:19},
  {pos:'CAM',name:'Güler r',defense:13,attack:33,overall:23},
  {pos:'LW',name:'Yıldızz',defense:11,attack:29,overall:20},
  {pos:'ST',name:'Tosunn',defense:9,attack:26,overall:17},
]);

// ── SKUPINA E ────────────────────────────────────────────────
const GER = team('ger','Německo','🇩🇪',C.bila,C.cerna,'E',[
  {pos:'GK',name:'Ter Stegann',defense:28,attack:1,overall:14},
  {pos:'RB',name:'Kimmichh',defense:25,attack:31,overall:28},
  {pos:'CB',name:'Rüdigerre',defense:33,attack:6,overall:19},
  {pos:'CB',name:'Tahhh',defense:29,attack:5,overall:17},
  {pos:'LB',name:'Mittelstäddt',defense:22,attack:20,overall:21},
  {pos:'CM',name:'Andrichh',defense:26,attack:21,overall:23},
  {pos:'CM',name:'Großšš',defense:23,attack:26,overall:24},
  {pos:'RW',name:'Saneee',defense:12,attack:32,overall:22},
  {pos:'CAM',name:'Musialaa',defense:15,attack:44,overall:29},
  {pos:'LW',name:'Wirtzz',defense:15,attack:44,overall:29},
  {pos:'ST',name:'Füllkrugg',defense:9,attack:31,overall:20},
]);
const CUW = team('cuw','Curaçao','🇨🇼',C.modra,C.zluta,'E',[
  {pos:'GK',name:'Room m',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Gaariii',defense:18,attack:14,overall:16},
  {pos:'CB',name:'Martinuss',defense:19,attack:5,overall:12},
  {pos:'CB',name:'Van Eijmaa',defense:19,attack:5,overall:12},
  {pos:'LB',name:'Floranuss',defense:18,attack:15,overall:16},
  {pos:'CM',name:'Anicetaa',defense:18,attack:17,overall:17},
  {pos:'CM',name:'Roemeratoee',defense:19,attack:18,overall:18},
  {pos:'RW',name:'Margarithaa',defense:11,attack:22,overall:16},
  {pos:'CAM',name:'Bacunaa',defense:13,attack:24,overall:18},
  {pos:'LW',name:'Gorréé',defense:11,attack:23,overall:17},
  {pos:'ST',name:'Jangaá',defense:9,attack:24,overall:16},
]);
const CIV = team('civ','Pobřeží slonoviny','🇨🇮',C.oranzova,C.zelenaS,'E',[
  {pos:'GK',name:'Fofanná GK',defense:21,attack:1,overall:11},
  {pos:'RB',name:'Singoo',defense:23,attack:19,overall:21},
  {pos:'CB',name:'Diomandee',defense:24,attack:5,overall:14},
  {pos:'CB',name:'Ndickaa',defense:25,attack:5,overall:15},
  {pos:'LB',name:'Konann',defense:22,attack:18,overall:20},
  {pos:'CM',name:'Kessiee',defense:25,attack:23,overall:24},
  {pos:'CM',name:'Seri i',defense:21,attack:22,overall:21},
  {pos:'RW',name:'Adingraa',defense:12,attack:28,overall:20},
  {pos:'CAM',name:'Fofanná CAM',defense:15,attack:26,overall:20},
  {pos:'LW',name:'Bogá',defense:11,attack:26,overall:18},
  {pos:'ST',name:'Haller r',defense:9,attack:30,overall:19},
]);
const ECU = team('ecu','Ekvádor','🇪🇨',C.zluta,C.modra,'E',[
  {pos:'GK',name:'Dominguezz',defense:21,attack:1,overall:11},
  {pos:'RB',name:'Preciaddoo',defense:21,attack:19,overall:20},
  {pos:'CB',name:'Hincapiee',defense:27,attack:8,overall:17},
  {pos:'CB',name:'Paccor',defense:23,attack:6,overall:14},
  {pos:'LB',name:'Estupinann',defense:23,attack:23,overall:23},
  {pos:'CM',name:'Caicedoo',defense:29,attack:24,overall:26},
  {pos:'CM',name:'Gruezoo',defense:22,attack:18,overall:20},
  {pos:'RW',name:'Paezz',defense:12,attack:28,overall:20},
  {pos:'CAM',name:'Sarmientoo',defense:12,attack:24,overall:18},
  {pos:'LW',name:'Menna',defense:11,attack:24,overall:17},
  {pos:'ST',name:'Valenncia',defense:9,attack:28,overall:18},
]);

// ── SKUPINA F ────────────────────────────────────────────────
const NED = team('ned','Nizozemsko','🇳🇱',C.oranzova,C.oranzova,'F',[
  {pos:'GK',name:'Verbruggenn',defense:24,attack:1,overall:12},
  {pos:'RB',name:'Dumfriess',defense:24,attack:24,overall:24},
  {pos:'CB',name:'Van Dijkk',defense:33,attack:7,overall:20},
  {pos:'CB',name:'Akee',defense:28,attack:6,overall:17},
  {pos:'LB',name:'Van de Venn',defense:27,attack:18,overall:22},
  {pos:'CM',name:'Schoutenn',defense:25,attack:21,overall:23},
  {pos:'CM',name:'Reijnderss',defense:22,attack:29,overall:25},
  {pos:'RW',name:'Simonss',defense:15,attack:33,overall:24},
  {pos:'CAM',name:'Wijnaldumm',defense:19,attack:24,overall:21},
  {pos:'LW',name:'Gakpoo',defense:13,attack:32,overall:22},
  {pos:'ST',name:'Depayy',defense:9,attack:29,overall:19},
]);
const JPN = team('jpn','Japonsko','🇯🇵',C.modra,C.bila,'F',[
  {pos:'GK',name:'Suzukii',defense:22,attack:1,overall:11},
  {pos:'RB',name:'Sugawaraa',defense:21,attack:21,overall:21},
  {pos:'CB',name:'Tomiyasuu',defense:26,attack:6,overall:16},
  {pos:'CB',name:'Itakurrá',defense:25,attack:6,overall:15},
  {pos:'LB',name:'Itoo',defense:21,attack:18,overall:19},
  {pos:'CM',name:'Endoo',defense:25,attack:19,overall:22},
  {pos:'CM',name:'Moritaa',defense:23,attack:22,overall:22},
  {pos:'RW',name:'Kuboo',defense:12,attack:31,overall:21},
  {pos:'CAM',name:'Kamadaa',defense:14,attack:27,overall:20},
  {pos:'LW',name:'Mitomaa',defense:11,attack:32,overall:21},
  {pos:'ST',name:'Maedaa',defense:10,attack:26,overall:18},
]);
const TUN = team('tun','Tunisko','🇹🇳',C.bila,C.cervena,'F',[
  {pos:'GK',name:'Dahmenn',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Kechridda',defense:18,attack:15,overall:16},
  {pos:'CB',name:'Meriahh',defense:20,attack:5,overall:12},
  {pos:'CB',name:'Talbii',defense:21,attack:5,overall:13},
  {pos:'LB',name:'Maaloull',defense:18,attack:18,overall:18},
  {pos:'CM',name:'Skhrii',defense:22,attack:21,overall:21},
  {pos:'CM',name:'Laidounii',defense:21,attack:20,overall:20},
  {pos:'RW',name:'Slitii',defense:11,attack:23,overall:17},
  {pos:'CAM',name:'Ben Romdhanne',defense:13,attack:22,overall:17},
  {pos:'LW',name:'Msaknnii',defense:11,attack:24,overall:17},
  {pos:'ST',name:'Achourii',defense:10,attack:24,overall:17},
]);
const SWE = team('swe','Švédsko','🇸🇪',C.zluta,C.modra,'F',[
  {pos:'GK',name:'Olssonn',defense:21,attack:1,overall:11},
  {pos:'RB',name:'Holmme',defense:20,attack:18,overall:19},
  {pos:'CB',name:'Hienn',defense:24,attack:5,overall:14},
  {pos:'CB',name:'Lindeloff',defense:23,attack:6,overall:14},
  {pos:'LB',name:'Augustinssonn',defense:21,attack:17,overall:19},
  {pos:'CM',name:'Cajusstee',defense:21,attack:21,overall:21},
  {pos:'CM',name:'Larssonn',defense:21,attack:20,overall:20},
  {pos:'RW',name:'Kulusevskii',defense:14,attack:32,overall:23},
  {pos:'CAM',name:'Forsbergg',defense:12,attack:26,overall:19},
  {pos:'LW',name:'Elangaa',defense:12,attack:27,overall:19},
  {pos:'ST',name:'Gyökerešš',defense:10,attack:42,overall:26},
]);

// ── SKUPINA G ────────────────────────────────────────────────
const BEL = team('bel','Belgie','🇧🇪',C.cervena,C.cerna,'G',[
  {pos:'GK',name:'Casteelss',defense:24,attack:1,overall:12},
  {pos:'RB',name:'Castagnee',defense:22,attack:19,overall:20},
  {pos:'CB',name:'Faess',defense:23,attack:6,overall:14},
  {pos:'CB',name:'Vertonghenn',defense:22,attack:6,overall:14},
  {pos:'LB',name:'Theatte',defense:22,attack:16,overall:19},
  {pos:'CM',name:'Onannaa',defense:26,attack:21,overall:23},
  {pos:'CM',name:'Tielemanss',defense:20,attack:27,overall:23},
  {pos:'RW',name:'Bakayokoo',defense:12,attack:28,overall:20},
  {pos:'CAM',name:'De Bruynne',defense:18,attack:42,overall:30},
  {pos:'LW',name:'Dokuu',defense:11,attack:35,overall:23},
  {pos:'ST',name:'Lukakuu',defense:9,attack:35,overall:22},
]);
const EGY = team('egy','Egypt','🇪🇬',C.cervena,C.bila,'G',[
  {pos:'GK',name:'El Shenawyy',defense:21,attack:1,overall:11},
  {pos:'RB',name:'Hanyy',defense:20,attack:16,overall:18},
  {pos:'CB',name:'Abdelmonemm',defense:24,attack:5,overall:14},
  {pos:'CB',name:'Hegazyy',defense:23,attack:5,overall:14},
  {pos:'LB',name:'Hamdyy',defense:20,attack:16,overall:18},
  {pos:'CM',name:'Elnenyy',defense:22,attack:18,overall:20},
  {pos:'CM',name:'Fathyy',defense:21,attack:19,overall:20},
  {pos:'RW',name:'Salahh',defense:12,attack:40,overall:26},
  {pos:'CAM',name:'Saïdd',defense:13,attack:25,overall:19},
  {pos:'LW',name:'Trezeguett',defense:11,attack:27,overall:19},
  {pos:'ST',name:'Mostafá',defense:9,attack:28,overall:18},
]);
const IRN = team('irn','Írán','🇮🇷',C.bila,C.bila,'G',[
  {pos:'GK',name:'Beiranvandd',defense:21,attack:1,overall:11},
  {pos:'RB',name:'Rezaeiann',defense:20,attack:18,overall:19},
  {pos:'CB',name:'Kanaanii',defense:22,attack:5,overall:13},
  {pos:'CB',name:'Khalilzadehh',defense:21,attack:5,overall:13},
  {pos:'LB',name:'Mohammadii',defense:20,attack:16,overall:18},
  {pos:'CM',name:'Ezatolahii',defense:22,attack:18,overall:20},
  {pos:'CM',name:'Ghoddoss',defense:18,attack:23,overall:20},
  {pos:'RW',name:'Jahanbakhshh',defense:11,attack:26,overall:18},
  {pos:'CAM',name:'Taremii',defense:12,attack:32,overall:22},
  {pos:'LW',name:'Gholizadehh',defense:11,attack:24,overall:17},
  {pos:'ST',name:'Azmounn',defense:9,attack:31,overall:20},
]);
const NZL = team('nzl','Nový Zéland','🇳🇿',C.bila,C.bila,'G',[
  {pos:'GK',name:'Crowcommbe',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Rouxee',defense:18,attack:15,overall:16},
  {pos:'CB',name:'Boxalll',defense:20,attack:5,overall:12},
  {pos:'CB',name:'Bindonn',defense:19,attack:5,overall:12},
  {pos:'LB',name:'Cacacee',defense:19,attack:17,overall:18},
  {pos:'CM',name:'Stamenicc',defense:19,attack:20,overall:19},
  {pos:'CM',name:'Garbettt',defense:18,attack:19,overall:18},
  {pos:'RW',name:'Justt',defense:11,attack:22,overall:16},
  {pos:'CAM',name:'Singgh',defense:12,attack:23,overall:17},
  {pos:'LW',name:'Barbarousess',defense:11,attack:22,overall:16},
  {pos:'ST',name:'Woodd',defense:9,attack:28,overall:18},
]);

// ── SKUPINA H ────────────────────────────────────────────────
const ESP = team('esp','Španělsko','🇪🇸',C.cervena,C.modra,'H',[
  {pos:'GK',name:'Leo Románn',defense:26,attack:1,overall:13},
  {pos:'RB',name:'Carvajall',defense:27,attack:22,overall:24},
  {pos:'CB',name:'Le Normandd',defense:26,attack:5,overall:15},
  {pos:'CB',name:'Laportte',defense:27,attack:6,overall:16},
  {pos:'LB',name:'Cucurellaa',defense:25,attack:20,overall:22},
  {pos:'CM',name:'Rodrii',defense:36,attack:26,overall:31},
  {pos:'CM',name:'Fabian Rodrigezz',defense:24,attack:28,overall:26},
  {pos:'RW',name:'Yamall',defense:13,attack:43,overall:28},
  {pos:'CAM',name:'Olmoo',defense:16,attack:36,overall:26},
  {pos:'LW',name:'Nico Williamss',defense:12,attack:38,overall:25},
  {pos:'ST',name:'Moratta',defense:9,attack:29,overall:19},
]);
const CPV = team('cpv','Kapverdy','🇨🇻',C.modra,C.modra,'H',[
  {pos:'GK',name:'Vozinhha',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Moreirra',defense:20,attack:16,overall:18},
  {pos:'CB',name:'Costaa',defense:21,attack:5,overall:13},
  {pos:'CB',name:'Lopes s',defense:21,attack:5,overall:13},
  {pos:'LB',name:'Fernandess',defense:19,attack:16,overall:17},
  {pos:'CM',name:'Andradde',defense:21,attack:18,overall:19},
  {pos:'CM',name:'Pinna',defense:20,attack:19,overall:19},
  {pos:'RW',name:'Mendes s',defense:11,attack:25,overall:18},
  {pos:'CAM',name:'Monteirro',defense:12,attack:24,overall:18},
  {pos:'LW',name:'Cabrall',defense:11,attack:25,overall:18},
  {pos:'ST',name:'Bebee',defense:9,attack:25,overall:17},
]);
const KSA = team('ksa','Saúdská Arábie','🇸🇦',C.zelenaS,C.bila,'H',[
  {pos:'GK',name:'Al-Awidii',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Al-Ghannamm',defense:19,attack:16,overall:17},
  {pos:'CB',name:'Al-Bulaihii',defense:20,attack:5,overall:12},
  {pos:'CB',name:'Lajamii',defense:20,attack:5,overall:12},
  {pos:'LB',name:'Al-Shahranii',defense:20,attack:15,overall:17},
  {pos:'CM',name:'Al-Khaibarii',defense:20,attack:18,overall:19},
  {pos:'CM',name:'Kanno o',defense:20,attack:20,overall:20},
  {pos:'RW',name:'Al-Muwalladd',defense:11,attack:23,overall:17},
  {pos:'CAM',name:'Al-Dawsarii',defense:13,attack:28,overall:20},
  {pos:'LW',name:'Ghareebb',defense:11,attack:24,overall:17},
  {pos:'ST',name:'Al-Shehrii',defense:9,attack:24,overall:16},
]);
const URU = team('uru','Uruguay','🇺🇾',C.svetModra,C.cerna,'H',[
  {pos:'GK',name:'Rochett',defense:23,attack:1,overall:12},
  {pos:'RB',name:'Nandezz',defense:22,attack:20,overall:21},
  {pos:'CB',name:'Araujoo CB',defense:31,attack:7,overall:19},
  {pos:'CB',name:'Gimenezz URU',defense:26,attack:6,overall:16},
  {pos:'LB',name:'Oliverra',defense:23,attack:19,overall:21},
  {pos:'CM',name:'Valverdee',defense:27,attack:35,overall:31},
  {pos:'CM',name:'Bentancurr',defense:25,attack:25,overall:25},
  {pos:'RW',name:'Pellistrii',defense:12,attack:25,overall:18},
  {pos:'CAM',name:'De Arrascaetta',defense:12,attack:28,overall:20},
  {pos:'LW',name:'Araujoo LW',defense:12,attack:26,overall:19},
  {pos:'ST',name:'Nunezz',defense:10,attack:35,overall:22},
]);

// ── SKUPINA I ────────────────────────────────────────────────
const FRA = team('fra','Francie','🇫🇷',C.modra,C.bila,'I',[
  {pos:'GK',name:'Maignann',defense:29,attack:1,overall:15},
  {pos:'RB',name:'Koundee',defense:28,attack:20,overall:24},
  {pos:'CB',name:'Salibaa',defense:35,attack:6,overall:20},
  {pos:'CB',name:'Upamecannoo',defense:28,attack:6,overall:17},
  {pos:'LB',name:'Hernandezz',defense:25,attack:28,overall:26},
  {pos:'CM',name:'Tchouamenii',defense:30,attack:24,overall:27},
  {pos:'CM',name:'Camavingga',defense:27,attack:27,overall:27},
  {pos:'RW',name:'Dembelee',defense:12,attack:35,overall:23},
  {pos:'CAM',name:'Griezmannn',defense:20,attack:34,overall:27},
  {pos:'LW',name:'Mbappee',defense:13,attack:48,overall:30},
  {pos:'ST',name:'Thuramm',defense:10,attack:32,overall:21},
]);
const SEN = team('sen','Senegal','🇸🇳',C.bila,C.zelenaS,'I',[
  {pos:'GK',name:'Mendyy',defense:23,attack:1,overall:12},
  {pos:'RB',name:'Sabalyy',defense:21,attack:18,overall:19},
  {pos:'CB',name:'Koulibalyy',defense:25,attack:5,overall:15},
  {pos:'CB',name:'Niakhatee',defense:24,attack:5,overall:14},
  {pos:'LB',name:'Jacobss',defense:21,attack:18,overall:19},
  {pos:'CM',name:'Gueyee',defense:24,attack:19,overall:21},
  {pos:'CM',name:'Sarr CM',defense:23,attack:20,overall:21},
  {pos:'RW',name:'Sarr RW',defense:12,attack:26,overall:19},
  {pos:'CAM',name:'Camaraa',defense:16,attack:25,overall:20},
  {pos:'LW',name:'Manee',defense:12,attack:32,overall:22},
  {pos:'ST',name:'Diaa',defense:9,attack:28,overall:18},
]);
const NOR = team('nor','Norsko','🇳🇴',C.cervena,C.bila,'I',[
  {pos:'GK',name:'Nylandd',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Ryerssonn',defense:23,attack:18,overall:20},
  {pos:'CB',name:'Ostigardd',defense:24,attack:6,overall:15},
  {pos:'CB',name:'Ajerri',defense:23,attack:6,overall:14},
  {pos:'LB',name:'Wolfee',defense:19,attack:16,overall:17},
  {pos:'CM',name:'Bergee',defense:24,attack:21,overall:22},
  {pos:'CM',name:'Thorsvedtt',defense:21,attack:22,overall:21},
  {pos:'RW',name:'Bobbb',defense:12,attack:28,overall:20},
  {pos:'CAM',name:'Ödegaardd',defense:20,attack:39,overall:29},
  {pos:'LW',name:'Nusa',defense:11,attack:28,overall:19},
  {pos:'ST',name:'Haalindd',defense:10,attack:50,overall:30},
]);
const IRQ = team('irq','Irák','🇮🇶',C.bila,C.bila,'I',[
  {pos:'GK',name:'Hassann',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Al-Ammarii',defense:19,attack:16,overall:17},
  {pos:'CB',name:'Natiqq',defense:20,attack:5,overall:12},
  {pos:'CB',name:'Sulakaa',defense:20,attack:5,overall:12},
  {pos:'LB',name:'Dosskii',defense:19,attack:16,overall:17},
  {pos:'CM',name:'Rashidd',defense:20,attack:18,overall:19},
  {pos:'CM',name:'Iqballl',defense:17,attack:23,overall:20},
  {pos:'RW',name:'Bayeshh',defense:12,attack:23,overall:17},
  {pos:'CAM',name:'Jasimm',defense:12,attack:24,overall:18},
  {pos:'LW',name:'Resann',defense:11,attack:23,overall:17},
  {pos:'ST',name:'Hussein n',defense:9,attack:28,overall:18},
]);

// ── SKUPINA J ────────────────────────────────────────────────
const ARG = team('arg','Argentina','🇦🇷',C.blankyt,C.bila,'J',[
  {pos:'GK',name:'Martinnezz',defense:28,attack:1,overall:15},
  {pos:'RB',name:'Molinna',defense:24,attack:22,overall:23},
  {pos:'CB',name:'Romerro',defense:31,attack:7,overall:19},
  {pos:'CB',name:'Otamendii',defense:25,attack:6,overall:15},
  {pos:'LB',name:'Tagliaficco',defense:24,attack:18,overall:21},
  {pos:'CM',name:'De Paulll',defense:26,attack:26,overall:26},
  {pos:'CM',name:'Enzoo',defense:25,attack:26,overall:25},
  {pos:'RW',name:'Messii',defense:11,attack:45,overall:28},
  {pos:'CAM',name:'Mac Allisterr',defense:24,attack:32,overall:28},
  {pos:'LW',name:'Alvarezz ARG',defense:15,attack:34,overall:24},
  {pos:'ST',name:'Lautaroo',defense:10,attack:36,overall:23},
]);
const ALG = team('alg','Alžírsko','🇩🇿',C.bila,C.bila,'J',[
  {pos:'GK',name:'Mandreaa',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Atalll',defense:18,attack:20,overall:19},
  {pos:'CB',name:'Mandii',defense:21,attack:5,overall:13},
  {pos:'CB',name:'Bensebainii',defense:24,attack:14,overall:19},
  {pos:'LB',name:'Ait-Nourii',defense:21,attack:21,overall:21},
  {pos:'CM',name:'Bentalebb',defense:21,attack:21,overall:21},
  {pos:'CM',name:'Feghoulii',defense:19,attack:22,overall:20},
  {pos:'RW',name:'Mahrezz',defense:11,attack:30,overall:20},
  {pos:'CAM',name:'Aouarr',defense:13,attack:26,overall:19},
  {pos:'LW',name:'Bouanahh',defense:11,attack:25,overall:18},
  {pos:'ST',name:'Slimannii',defense:9,attack:26,overall:17},
]);
const AUT = team('aut','Rakousko','🇦🇹',C.cervena,C.bila,'J',[
  {pos:'GK',name:'Schlaggerr',defense:23,attack:1,overall:12},
  {pos:'RB',name:'Poschh',defense:23,attack:18,overall:20},
  {pos:'CB',name:'Lienhartt',defense:24,attack:6,overall:15},
  {pos:'CB',name:'Dansoo',defense:24,attack:5,overall:14},
  {pos:'LB',name:'Alabaa',defense:25,attack:24,overall:24},
  {pos:'CM',name:'Seivaldd',defense:24,attack:21,overall:22},
  {pos:'CM',name:'Laimerr',defense:26,attack:23,overall:24},
  {pos:'RW',name:'Wimmerr',defense:12,attack:25,overall:18},
  {pos:'CAM',name:'Baumgartnerr',defense:15,attack:29,overall:22},
  {pos:'LW',name:'Sabitzerr',defense:19,attack:30,overall:24},
  {pos:'ST',name:'Gregoritschh',defense:9,attack:26,overall:17},
]);
const JOR = team('jor','Jordánsko','🇯🇴',C.bila,C.bila,'J',[
  {pos:'GK',name:'Abulailaa',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Haddadd',defense:19,attack:15,overall:17},
  {pos:'CB',name:'Arabb',defense:20,attack:5,overall:12},
  {pos:'CB',name:'Nasibb',defense:20,attack:5,overall:12},
  {pos:'LB',name:'Mardii',defense:18,attack:17,overall:18},
  {pos:'CM',name:'Al-Rawabdehh',defense:20,attack:18,overall:19},
  {pos:'CM',name:'Ayedd',defense:19,attack:18,overall:19},
  {pos:'RW',name:'Al-Taamarii',defense:12,attack:29,overall:21},
  {pos:'CAM',name:'Olwann',defense:11,attack:24,overall:18},
  {pos:'LW',name:'Al-Naimatt',defense:11,attack:26,overall:19},
  {pos:'ST',name:'Al-Dardourr',defense:9,attack:24,overall:16},
]);

// ── SKUPINA K ────────────────────────────────────────────────
const POR = team('por','Portugalsko','🇵🇹',C.cervena,C.zelenaS,'K',[
  {pos:'GK',name:'Diogo Costaa',defense:27,attack:1,overall:14},
  {pos:'RB',name:'Canceloo',defense:22,attack:28,overall:25},
  {pos:'CB',name:'Diass',defense:33,attack:6,overall:19},
  {pos:'CB',name:'Inacioo',defense:26,attack:6,overall:16},
  {pos:'LB',name:'Mendess',defense:25,attack:23,overall:24},
  {pos:'CM',name:'Palhinhha',defense:29,attack:17,overall:23},
  {pos:'CM',name:'Vitinhha',defense:23,attack:30,overall:26},
  {pos:'RW',name:'Bernardo Silvva',defense:20,attack:32,overall:26},
  {pos:'CAM',name:'Bruno Fernanddezz',defense:21,attack:36,overall:28},
  {pos:'LW',name:'Leaoo',defense:12,attack:35,overall:23},
  {pos:'ST',name:'Ronaldoo',defense:9,attack:38,overall:23},
]);
const UZB = team('uzb','Uzbekistán','🇺🇿',C.modra,C.bila,'K',[
  {pos:'GK',name:'Yusupovv',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Alikulovv',defense:18,attack:13,overall:15},
  {pos:'CB',name:'Ashurmatovv',defense:20,attack:5,overall:12},
  {pos:'CB',name:'Khusanovv',defense:20,attack:5,overall:12},
  {pos:'LB',name:'Sayfievv',defense:18,attack:14,overall:16},
  {pos:'CM',name:'Shukurovv',defense:20,attack:20,overall:20},
  {pos:'CM',name:'Khamrobekovv',defense:20,attack:18,overall:19},
  {pos:'RW',name:'Turgunbaevv',defense:11,attack:22,overall:16},
  {pos:'CAM',name:'Masharipovv',defense:12,attack:24,overall:18},
  {pos:'LW',name:'Faizullaevv',defense:12,attack:26,overall:19},
  {pos:'ST',name:'Shomurodovv',defense:9,attack:30,overall:19},
]);
const COL = team('col','Kolumbie','🇨🇴',C.zluta,C.modra,'K',[
  {pos:'GK',name:'Vargass COL',defense:22,attack:1,overall:11},
  {pos:'RB',name:'Muñozz',defense:23,attack:20,overall:21},
  {pos:'CB',name:'Sanchezz COL',defense:24,attack:6,overall:15},
  {pos:'CB',name:'Lucumii',defense:24,attack:5,overall:14},
  {pos:'LB',name:'Mojiccaa',defense:21,attack:18,overall:19},
  {pos:'CM',name:'Lermma',defense:25,attack:19,overall:22},
  {pos:'CM',name:'Ariass',defense:19,attack:25,overall:22},
  {pos:'RW',name:'James Rodrigezz',defense:12,attack:30,overall:21},
  {pos:'CAM',name:'Quinteroo',defense:11,attack:26,overall:18},
  {pos:'LW',name:'Diazzo COL',defense:12,attack:38,overall:25},
  {pos:'ST',name:'Borree',defense:10,attack:27,overall:18},
]);
const COD = team('cod','DR Kongo','🇨🇩',C.modra,C.cervena,'K',[
  {pos:'GK',name:'Mpasii',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Kaluluu',defense:20,attack:15,overall:17},
  {pos:'CB',name:'Mbemmbaa',defense:24,attack:5,overall:14},
  {pos:'CB',name:'Baká',defense:21,attack:5,overall:13},
  {pos:'LB',name:'Masuakuu',defense:20,attack:17,overall:18},
  {pos:'CM',name:'Moutouzammyy',defense:20,attack:18,overall:19},
  {pos:'CM',name:'Pickelll',defense:21,attack:17,overall:19},
  {pos:'RW',name:'Bongondaa',defense:11,attack:25,overall:18},
  {pos:'CAM',name:'Kakutaa',defense:12,attack:25,overall:18},
  {pos:'LW',name:'Wissá',defense:11,attack:26,overall:18},
  {pos:'ST',name:'Banzá',defense:9,attack:26,overall:17},
]);

// ── SKUPINA L ────────────────────────────────────────────────
const ENG = team('eng','Anglie','🏴󠁧󠁢󠁥󠁮󠁧󠁿',C.bila,C.modra,'L',[
  {pos:'GK',name:'Pickfordd',defense:26,attack:1,overall:13},
  {pos:'RB',name:'Walkerr',defense:29,attack:20,overall:24},
  {pos:'CB',name:'Stones s',defense:29,attack:7,overall:18},
  {pos:'CB',name:'Guéhii',defense:27,attack:5,overall:16},
  {pos:'LB',name:'Shaww',defense:25,attack:21,overall:23},
  {pos:'CM',name:'Ricee',defense:31,attack:24,overall:27},
  {pos:'CM',name:'Mainoo',defense:24,attack:25,overall:24},
  {pos:'RW',name:'Sakaa',defense:14,attack:36,overall:25},
  {pos:'CAM',name:'Bellingham m',defense:26,attack:44,overall:35},
  {pos:'LW',name:'Fodenn',defense:14,attack:36,overall:25},
  {pos:'ST',name:'Kainee',defense:10,attack:40,overall:25},
]);
const CRO = team('cro','Chorvatsko','🇭🇷',C.cervena,C.bila,'L',[
  {pos:'GK',name:'Livakovičč',defense:25,attack:1,overall:13},
  {pos:'RB',name:'Stanišičč',defense:23,attack:18,overall:21},
  {pos:'CB',name:'Šutaloo',defense:24,attack:5,overall:15},
  {pos:'CB',name:'Gvardioll',defense:30,attack:12,overall:21},
  {pos:'LB',name:'Sosaa',defense:21,attack:20,overall:21},
  {pos:'CM',name:'Modričč',defense:16,attack:30,overall:23},
  {pos:'CM',name:'Kovačičč',defense:22,attack:25,overall:24},
  {pos:'RW',name:'Pašaličč',defense:18,attack:24,overall:21},
  {pos:'CAM',name:'Majerr',defense:14,attack:26,overall:20},
  {pos:'LW',name:'Kramaričč',defense:11,attack:29,overall:20},
  {pos:'ST',name:'Budimirr',defense:9,attack:27,overall:18},
]);
const GHA = team('gha','Ghana','🇬🇭',C.bila,C.bila,'L',[
  {pos:'GK',name:'Ati-Zigii',defense:20,attack:1,overall:11},
  {pos:'RB',name:'Seiduu',defense:21,attack:16,overall:19},
  {pos:'CB',name:'Salisuu',defense:24,attack:5,overall:15},
  {pos:'CB',name:'Djikuu',defense:23,attack:5,overall:14},
  {pos:'LB',name:'Mensahh',defense:21,attack:16,overall:19},
  {pos:'CM',name:'Sameddd',defense:22,attack:18,overall:20},
  {pos:'CM',name:'Parteyy',defense:25,attack:20,overall:23},
  {pos:'RW',name:'Nuamahh',defense:11,attack:25,overall:18},
  {pos:'CAM',name:'Kuduss',defense:13,attack:32,overall:22},
  {pos:'LW',name:'Jordon Ayeww',defense:11,attack:24,overall:17},
  {pos:'ST',name:'Williams s GHA',defense:9,attack:27,overall:18},
]);
const PAN = team('pan','Panama','🇵🇦',C.cervena,C.cervena,'L',[
  {pos:'GK',name:'Mosqueraa',defense:19,attack:1,overall:10},
  {pos:'RB',name:'Murilloo',defense:20,attack:18,overall:19},
  {pos:'CB',name:'Cordobaa',defense:20,attack:5,overall:12},
  {pos:'CB',name:'Miller r',defense:19,attack:5,overall:12},
  {pos:'LB',name:'Davis s',defense:19,attack:16,overall:17},
  {pos:'CM',name:'Martinezz PAN',defense:21,attack:16,overall:18},
  {pos:'CM',name:'Carrasquillá',defense:19,attack:21,overall:20},
  {pos:'RW',name:'Barcenass',defense:11,attack:23,overall:17},
  {pos:'CAM',name:'Fajardoo',defense:11,attack:24,overall:17},
  {pos:'LW',name:'Rodriguez z',defense:11,attack:23,overall:17},
  {pos:'ST',name:'Guerrerro',defense:9,attack:23,overall:16},
]);

// ── EXPORTY ─────────────────────────────────────────────────
export const WC_TEAMS: WCTeam[] = [
  // A
  MEX, RSA, KOR, CZE,
  // B
  CAN, SUI, QAT, BIH,
  // C
  BRA, MAR, HAI, SCO,
  // D
  USA, PAR, AUS, TUR,
  // E
  GER, CUW, CIV, ECU,
  // F
  NED, JPN, TUN, SWE,
  // G
  BEL, EGY, IRN, NZL,
  // H
  ESP, CPV, KSA, URU,
  // I
  FRA, SEN, NOR, IRQ,
  // J
  ARG, ALG, AUT, JOR,
  // K
  POR, UZB, COL, COD,
  // L
  ENG, CRO, GHA, PAN,
];

export const WC_GROUPS: Record<string, WCTeam[]> = {
  A: [MEX, RSA, KOR, CZE],
  B: [CAN, SUI, QAT, BIH],
  C: [BRA, MAR, HAI, SCO],
  D: [USA, PAR, AUS, TUR],
  E: [GER, CUW, CIV, ECU],
  F: [NED, JPN, TUN, SWE],
  G: [BEL, EGY, IRN, NZL],
  H: [ESP, CPV, KSA, URU],
  I: [FRA, SEN, NOR, IRQ],
  J: [ARG, ALG, AUT, JOR],
  K: [POR, UZB, COL, COD],
  L: [ENG, CRO, GHA, PAN],
};
