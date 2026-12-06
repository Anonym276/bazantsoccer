import { Player, Team } from './definitions';


export interface TrainingExercise {
  id: string;
  name: string;
  condition: (team: Team) => boolean; // Function to evaluate if the team meets the condition
  time: number; // Duration in minutes
  chemistryReward: number; // Chemistry points awarded
  description: string; // Original description from the prompt
}

export interface IndividualTrainingExercise {
  id: string;
  name: string;
  time: number; // Duration in minutes
  statType: 'attack' | 'defense' | 'score';
  statReward: number;
  description: string;
}

export interface ActiveTraining {
  exercises: TrainingExercise[];
  startTime: Date;
  endTime: Date;
  totalChemistryGained: number;
}

export interface PlayerTrainingStatus {
  lastTrainingEndTime: Date | null;
  currentChemistry: number; // This might be better managed at a global player/team level
  activeTraining?: ActiveTraining | null;
}

// Placeholder for all training exercises
export const ALL_TRAINING_EXERCISES: TrainingExercise[] = [
  {
    id: 'rozbehani',
    name: 'Rozběhání',
    condition: (team: Team) => {
      const weakestScore = Math.min(...team.players.map(p => p.score));
      return weakestScore >= 8;
    },
    time: 1,
    chemistryReward: 4,
    description: 'Nejslabší hráč má skóre aspoň 8.',
  },
  {
    id: 'strelba-na-branu',
    name: 'Střelba na bránu',
    condition: (team: Team) => {
      const attackers = team.players.filter(p => p.position === 'attacker');
      const defenders = team.players.filter(p => p.position === 'defender');
      if (attackers.length === 0 || defenders.length === 0) return false;
      const bestAttacker = Math.max(...attackers.map(p => p.attack));
      const bestDefender = Math.max(...defenders.map(p => p.defense));
      return bestAttacker >= bestDefender + 2;
    },
    time: 2,
    chemistryReward: 6,
    description: 'Nejlepší útočník má útok o 2 vyšší než obránce.',
  },
  {
    id: 'bago',
    name: 'Bago',
    condition: (team: Team) => {
      const avgAttack = team.players.reduce((sum, p) => sum + p.attack, 0) / team.players.length;
      return avgAttack >= 11;
    },
    time: 2,
    chemistryReward: 8,
    description: 'Průměrný útok týmu je alespoň 11.',
  },
  {
    id: 'bloky',
    name: 'Bloky',
    condition: (team: Team) => {
      const avgDefense = team.players.reduce((sum, p) => sum + p.defense, 0) / team.players.length;
      return avgDefense >= 11;
    },
    time: 3,
    chemistryReward: 10,
    description: 'Průměrná obrana týmu je alespoň 11.',
  },
  {
    id: 'utocna-trojka',
    name: 'Útočná trojka',
    condition: (team: Team) => {
      const attackers = team.players.filter(p => p.position === 'attacker');
      if (attackers.length < 3) return false;
      const top3 = attackers.sort((a, b) => b.attack - a.attack).slice(0, 3);
      const sum = top3.reduce((s, p) => s + p.attack, 0);
      return sum >= 45;
    },
    time: 4,
    chemistryReward: 15,
    description: '3 nejlepší útočníci mají součet útoku 45+.',
  },
  {
    id: 'obranny-val',
    name: 'Obranný val',
    condition: (team: Team) => {
      const defenders = team.players.filter(p => p.position === 'defender');
      if (defenders.length < 3) return false;
      const top3 = defenders.sort((a, b) => b.defense - a.defense).slice(0, 3);
      const sum = top3.reduce((s, p) => s + p.defense, 0);
      return sum >= 45;
    },
    time: 4,
    chemistryReward: 15,
    description: '3 nejlepší obránci mají součet obrany 45+.',
  },
  {
    id: 'tymova-desitka',
    name: 'Týmová desítka',
    condition: (team: Team) => team.players.every(p => p.score >= 10),
    time: 5,
    chemistryReward: 20,
    description: 'Všech 11 hráčů má skóre 10+.',
  },
  {
    id: 'hvezdna-osa',
    name: 'Hvězdná osa',
    condition: (team: Team) => {
      const bestScore = Math.max(...team.players.map(p => p.score));
      return bestScore >= 20;
    },
    time: 6,
    chemistryReward: 25,
    description: 'Tvůj nejlepší hráč má skóre 20+.',
  },
  {
    id: 'souhra',
    name: 'Souhra',
    condition: (team: Team) => {
      const totalAttack = team.players.reduce((s, p) => s + p.attack, 0);
      const totalDefense = team.players.reduce((s, p) => s + p.defense, 0);
      return Math.abs(totalAttack - totalDefense) <= 3;
    },
    time: 8,
    chemistryReward: 30,
    description: 'Rozdíl mezi útokem a obranou týmu je max 3 body.',
  },
  {
    id: 'takticka-porada',
    name: 'Taktická porada',
    condition: (team: Team) => {
      const avgScore = team.players.reduce((s, p) => s + p.score, 0) / team.players.length;
      return avgScore >= 15;
    },
    time: 10,
    chemistryReward: 40,
    description: 'Celý tým má průměrné skóre 15+.',
  },
  {
    id: 'zelezna-kazen',
    name: 'Železná kázeň',
    condition: (team: Team) => team.players.every(p => p.attack >= 12 && p.defense >= 12),
    time: 12,
    chemistryReward: 50,
    description: 'Každý hráč má útok i obranu alespoň 12.',
  },
  {
    id: 'elitni-vyber',
    name: 'Elitní výběr',
    condition: (team: Team) => {
      const total = team.players.reduce((s, p) => s + p.score, 0);
      return total >= 180;
    },
    time: 15,
    chemistryReward: 65,
    description: 'Součet skóre celého týmu je 180+.',
  },
  {
    id: 'vysoke-tempo',
    name: 'Vysoké tempo',
    condition: (team: Team) => team.players.every(p => p.attack >= 15),
    time: 18,
    chemistryReward: 80,
    description: 'Všech 11 hráčů má útok 15+.',
  },
  {
    id: 'neprustrelni',
    name: 'Neprůstřelní',
    condition: (team: Team) => team.players.every(p => p.defense >= 15),
    time: 18,
    chemistryReward: 80,
    description: 'Všech 11 hráčů má obranu 15+.',
  },
  {
    id: 'mistrovsky-kemp',
    name: 'Mistrovský kemp',
    condition: (team: Team) => team.players.some(p => p.score >= 25),
    time: 20,
    chemistryReward: 100,
    description: 'Alespoň jeden hráč má skóre 25.',
  },
];

export const INDIVIDUAL_TRAINING_EXERCISES: IndividualTrainingExercise[] = [
  // Útok
  {
    id: 'strelba-na-prazdnou',
    name: 'Trénink střelby na prázdnou',
    time: 24 * 60, // 24 hours in minutes
    statType: 'attack',
    statReward: 1,
    description: 'Ideální pro nováčky, co se učí trefit bránu.',
  },
  {
    id: 'individualni-technika',
    name: 'Individuální technika s míčem',
    time: 24 * 60,
    statType: 'attack',
    statReward: 1,
    description: 'Drilování kliček a kontroly míče jeden na jednoho.',
  },
  {
    id: 'specialista-na-prime-kopy',
    name: 'Specialista na přímé kopy',
    time: 24 * 60,
    statType: 'attack',
    statReward: 1,
    description: 'Hodiny a hodiny pilování střel přes zeď.',
  },
  {
    id: 'nocni-dril',
    name: 'Noční dril v pokutovém území',
    time: 24 * 60,
    statType: 'attack',
    statReward: 1,
    description: 'Pro hráče, co se potřebují naučit, kde stát, aby dali gól.',
  },
  {
    id: 'instinkt-kanynyra',
    name: 'Instinkt kanonýra',
    time: 24 * 60,
    statType: 'attack',
    statReward: 2,
    description: 'Extrémní trénink zakončení z každé pozice.',
  },
  // Obrana
  {
    id: 'skola-cisteho-skluzu',
    name: 'Škola čistého skluzu',
    time: 24 * 60,
    statType: 'defense',
    statReward: 1,
    description: 'Učí hráče, jak sebrat míč a nedostat červenou kartu.',
  },
  {
    id: 'silovy-trenink',
    name: 'Silový trénink v soubojích',
    time: 24 * 60,
    statType: 'defense',
    statReward: 1,
    description: 'Práce v posilovně a nácvik přetlačování soupeře.',
  },
  {
    id: 'vzdusna-dominance',
    name: 'Vzdušná dominance',
    time: 24 * 60,
    statType: 'defense',
    statReward: 1,
    description: 'Nácvik hlavičkování a načasování výskoku v obraně.',
  },
  {
    id: 'stinovani-utocnika',
    name: 'Stínování útočníka',
    time: 24 * 60,
    statType: 'defense',
    statReward: 1,
    description: 'Hráč se učí, jak se od soupeře nehnout ani na krok.',
  },
  {
    id: 'defenzivni-mozek',
    name: 'Defenzivní mozek',
    time: 24 * 60,
    statType: 'defense',
    statReward: 2,
    description: 'Rozbor videa a učení se, jak správně vykrývat prostor.',
  },
  // Skóre
  {
    id: 'kondicni-kemp',
    name: 'Kondiční kemp u moře',
    time: 24 * 60,
    statType: 'score',
    statReward: 1,
    description: 'Celkové zlepšení fyzičky a vytrvalosti hráče.',
  },
  {
    id: 'lekce-s-legendou',
    name: 'Individuální lekce s legendou',
    time: 24 * 60,
    statType: 'score',
    statReward: 1,
    description: 'Starší mistr předává zkušenosti mladému talentu.',
  },
  {
    id: 'moderni-desetiboj',
    name: 'Moderní desetiboj',
    time: 24 * 60,
    statType: 'score',
    statReward: 1,
    description: 'Mix všech fotbalových dovedností v jednom dni.',
  },
  {
    id: 'psychologicka-priprava',
    name: 'Psychologická příprava',
    time: 24 * 60,
    statType: 'score',
    statReward: 1,
    description: 'Zlepšení soustředění a klidu v klíčových momentech.',
  },
  {
    id: 'priprava-na-kapitana',
    name: 'Příprava na kapitánské céčko',
    time: 24 * 60,
    statType: 'score',
    statReward: 1,
    description: 'Komplexní trénink pro lídra týmu.',
  },
];

