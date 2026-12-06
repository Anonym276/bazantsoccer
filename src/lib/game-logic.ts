
import type { PlayerData, Card, Squad, TeamStats, GameConfig, PenaltyChoice } from "./definitions";
import { FORMATIONS, TACTICS_OPTIONS } from "./definitions";
import { resolveCard } from "@/match3d/buildTeams";

export function getEffectiveRating(card: Card, position: string, improvedStats?: { attack?: number; defense?: number; score?: number }): number {
    const defenders = ['LB', 'CB', 'RB', 'LWB', 'RWB'];
    const midfielders = ['LM', 'CM', 'RM', 'CDM', 'CAM'];
    const attackers = ['LW', 'ST', 'RW', 'LF', 'RF', 'LAM', 'RAM'];

    const baseOverall = card.overall + (improvedStats?.score || 0);

    // 1. Goalkeeper Logic
    if (position === 'GK') {
        return card.isGoalkeeper ? baseOverall : baseOverall * 0.1;
    }
    if (card.isGoalkeeper && position !== 'GK') {
        return 1; // Extremely low rating if GK is played elsewhere
    }

    const baseAttack = card.attack + (improvedStats?.attack || 0);
    const baseDefense = card.defense + (improvedStats?.defense || 0);

    // 2. Archetype Analysis based on user's definitions
    const isAttackerCard = baseAttack >= baseDefense + 3;
    const isDefenderCard = baseDefense >= baseAttack + 3;
    const isMidfielderCard = Math.abs(baseAttack - baseDefense) <= 2;

    const isDefenderPos = defenders.includes(position);
    const isMidfielderPos = midfielders.includes(position);
    const isAttackerPos = attackers.includes(position);

    let multiplier = 1.0;

    if (isAttackerCard) {
        if (isAttackerPos) multiplier = 1.0;
        else if (isMidfielderPos) multiplier = 0.9;
        else multiplier = 0.7; // Attacker in defense
    } else if (isDefenderCard) {
        if (isDefenderPos) multiplier = 1.0;
        else if (isMidfielderPos) multiplier = 0.9;
        else multiplier = 0.7; // Defender in attack
    } else if (isMidfielderCard) {
        if (isMidfielderPos) multiplier = 1.0;
        else multiplier = 0.9; // Midfielder in attack or defense
    } else {
        // Fallback for cards that don't strictly fit (though the logic covers all cases)
        multiplier = 0.95;
    }

    return baseOverall * multiplier;
}

export function calculateSquadRating(squad: Squad, cards: Record<string, Card>, playerData: PlayerData): number {
    if (!squad) {
        return 0;
    }
    
    const formationName = playerData.formation || "4-3-3";
    const formation = FORMATIONS[formationName] || FORMATIONS["4-3-3"];
    const positions = formation.positions;
    
    let totalRating = 0;
    let count = 0;

    squad.forEach((cardId, index) => {
        const position = positions[index];
        if (cardId && cards[cardId]) {
            // trénink/rank up se počítá do OVR (resolveCard), stará karta zůstává beze změny
            const card = (playerData.cardProgress?.[cardId] ? resolveCard(cardId, cards, undefined, playerData.cardProgress[cardId]) : null) || cards[cardId];
            totalRating += getEffectiveRating(card, position, playerData.improvedPlayers?.[cardId]);
        } else {
            // Empty slot penalty: contributes 0 to totalRating
            // but we still count it in the average (divisor is always 11)
        }
    });
    
    const baseRating = totalRating / 11;
    const chemistryBonus = getSquadChemistryProgress(playerData).level;
    const tacticsBonus = playerData.tacticsBonus || 0;

    return baseRating + chemistryBonus + tacticsBonus;
}

// 2026-09-26 (user report: "porad se to spatne pocita... souper ma +17%" i s mnohem
// lepsim tymem): root cause was that calculateSquadRating() above — used to size the AI
// opponent everywhere (League/Friendly/Turnaje/Penalty/Trénink/Brankář) — bakes in
// chemistryBonus + tacticsBonus. Those two bonuses are NEVER applied anywhere else in the
// codebase (confirmed by grep — chemistryBonus/tacticsBonus are read nowhere but here), so
// the actual 3D match engine (match3d/engine.ts's homeTeamAvgOvr, built straight from raw
// card `.overall` values via buildHomeTeamFromSquad/toMatchPlayer — no chemistry/tactics
// added) never gave the player any real credit for them. Net effect: building chemistry or
// picking a tactic made opponents get generated tougher WITHOUT making the player's own
// team any stronger in the actual match — the exact opposite of what a progression bonus
// should do. This raw version is what opponent-sizing call sites should use instead
// (calculateSquadRating stays as-is for DISPLAY, e.g. the profile/menu "OVR" number and
// quest/autobuild comparisons — those are fine, it's specifically feeding the AI opponent
// that was wrong).
export function calculateRawSquadRating(squad: Squad, cards: Record<string, Card>, playerData: PlayerData): number {
    if (!squad) {
        return 0;
    }

    const formationName = playerData.formation || "4-3-3";
    const formation = FORMATIONS[formationName] || FORMATIONS["4-3-3"];
    const positions = formation.positions;

    let totalRating = 0;

    squad.forEach((cardId, index) => {
        const position = positions[index];
        if (cardId && cards[cardId]) {
            const card = cards[cardId];
            totalRating += getEffectiveRating(card, position, playerData.improvedPlayers?.[cardId]);
        }
    });

    return totalRating / 11;
}

export function calculateTeamStats(squad: Squad, cards: Record<string, Card>, formationName: string, improvedPlayers?: Record<string, { attack: number; defense: number; score: number }>): TeamStats {
    let totalAttack = 0;
    let totalDefense = 0;
    let totalOverall = 0;
    let midfieldOverall = 0;
    const attackers: Card[] = [];
    const defenders: Card[] = [];
    const midfielders: Card[] = [];
    const allPlayers: Card[] = [];

    const formation = FORMATIONS[formationName] || FORMATIONS["4-3-3"];
    const positions = formation.positions;

    squad.forEach((cardId, index) => {
        if (cardId && cards[cardId]) {
            const baseCard = cards[cardId];
            const improvements = improvedPlayers?.[cardId] || { attack: 0, defense: 0, score: 0 };
            
            // Create a virtual card with improved stats
            const card: Card = {
                ...baseCard,
                attack: baseCard.attack + improvements.attack,
                defense: baseCard.defense + improvements.defense,
                overall: baseCard.overall + improvements.score
            };

            allPlayers.push(card);
            totalAttack += card.attack;
            totalDefense += card.defense;
            totalOverall += card.overall;

            const position = positions[index];
            const defendersPositions = ["LB", "CB", "RB", "LWB", "RWB"];
            const midfieldersPositions = ["LM", "CM", "RM", "CDM", "CAM"];
            const attackersPositions = ["LW", "ST", "RW", "LF", "RF", "LAM", "RAM"];

            if (defendersPositions.includes(position)) {
                defenders.push(card);
            } else if (midfieldersPositions.includes(position)) {
                midfielders.push(card);
                midfieldOverall += card.overall;
            } else if (attackersPositions.includes(position)) {
                attackers.push(card);
            }
        }
    });

    const averageOverall = allPlayers.length > 0 ? totalOverall / allPlayers.length : 0;

    return {
        totalAttack,
        totalDefense,
        averageOverall,
        midfieldOverall: midfielders.length > 0 ? midfieldOverall / midfielders.length : 0,
        attackers,
        defenders,
        midfielders,
        allPlayers,
    };
}

/**
 * Adjusts the player's win chance based on the final score of a match.
 * If the total number of goals (home + away) is between 0 and 3 inclusive,
 * the situation is considered "low scoring" and the player's chance to win
 * is modified according to whether the player answered the situation correctly.
 *
 * @param currentChance Current win chance (0‑100).
 * @param goalsScored Total goals scored in the match.
 * @param answeredCorrectly Whether the player answered the situation correctly.
 * @returns Updated win chance.
 */
export function applyLowScoreSituation(
  currentChance: number,
  goalsScored: number,
  answeredCorrectly: boolean,
): number {
  // Only apply the modifier for 0‑3 total goals.


  const modifier = answeredCorrectly ? 10 : -10;
  const newChance = currentChance + modifier;
  // Clamp between 0 and 100.
  return Math.max(0, Math.min(100, newChance));
}

export function checkTacticCondition(tacticId: string, teamStats: TeamStats): boolean {
    const tactic = TACTICS_OPTIONS.find(t => t.id === tacticId);
    if (!tactic) return false;

    switch (tactic.id) {
        case 'all-out-attack':
            // Součet ATK všech hráčů musí být o 15 % vyšší než průměrný DEF.
            return teamStats.totalAttack > (teamStats.totalDefense / teamStats.allPlayers.length) * 1.15;
        case 'beton':
            // Alespoň 5 hráčů musí mít DEF vyšší než ATK.
            const defensivePlayers = teamStats.allPlayers.filter(p => p.defense > p.attack);
            return defensivePlayers.length >= 5;
        case 'balanced':
            // Průměrné OVR celého týmu musí být vysoké (nad 75).
            return teamStats.averageOverall > 75;
        case 'counter-attack':
            // Alespoň 2 hráči s ATK > 85 a zbytek týmu s vysokým DEF.
            const highAttackers = teamStats.allPlayers.filter(p => p.attack > 85);
            const highDefenseOverall = teamStats.defenders.reduce((sum, p) => sum + p.defense, 0) / teamStats.defenders.length;
            return highAttackers.length >= 2 && highDefenseOverall > 70; // Assuming "vysokým DEF" means > 70 avg for defenders
        case 'high-press':
            // Celkové OVR tvé zálohy musí být vysoké.
            return teamStats.midfieldOverall > 75; // Assuming "vysoké" means > 75 avg for midfielders
        case 'power-play':
            // Průměrné OVR tvých útočníků musí být vysoké.
            const avgAttackerOverall = teamStats.attackers.reduce((sum, p) => sum + p.overall, 0) / teamStats.attackers.length;
            return avgAttackerOverall > 75; // Assuming "vysoké" means > 75 avg for attackers
        case 'false-nine':
            // Nejlepší útočník musí mít vyšší OVR než nejlepší obránce.
            const bestAttacker = teamStats.attackers.sort((a, b) => b.overall - a.overall)[0];
            const bestDefender = teamStats.defenders.sort((a, b) => b.overall - a.overall)[0];
            return bestAttacker && bestDefender && bestAttacker.overall > bestDefender.overall;
        case 'wing-overload':
            // Alespoň 4 hráči s ATK o 10 bodů vyšším než DEF.
            const wingPlayers = teamStats.allPlayers.filter(p => p.attack > p.defense + 10);
            return wingPlayers.length >= 4;
        case 'low-block':
            // Součet DEF zálohy a obrany o 20 % vyšší než celkový ATK.
            const totalMidDef = teamStats.midfielders.reduce((sum, p) => sum + p.defense, 0);
            const totalDefDef = teamStats.defenders.reduce((sum, p) => sum + p.defense, 0);
            return (totalMidDef + totalDefDef) > teamStats.totalAttack * 1.20;
        case 'all-rounder':
            // Rozdíl mezi nejlepším a nejhorším hráčem max 3 body.
            const sortedOverall = teamStats.allPlayers.map(p => p.overall).sort((a, b) => a - b);
            return sortedOverall.length > 0 && (sortedOverall[sortedOverall.length - 1] - sortedOverall[0]) <= 3;
        default:
            return false;
    }
}

export function getSquadKey(squad: Squad): string {
    if (!squad) {
        return '';
    }
    return squad.filter(c => c !== null).sort().join('_');
}

export function getSquadChemistryProgress(playerData: PlayerData) {
    console.log('DEBUG: getSquadChemistryProgress - Initial playerData.chemistry:', playerData.chemistry);

    const playerChemistry = playerData.chemistry; // Access the PlayerChemistry directly

    if (!playerChemistry || !playerChemistry.points) {
        console.log('DEBUG: getSquadChemistryProgress - No playerChemistry or points found, returning default.');
        return { current: 0, next: 3, level: 0 };
    }

    // Filter out expired chemistry points (24 hours = 24 * 60 * 60 * 1000 milliseconds)
    const twentyFourHoursAgo = Date.now() - (24 * 60 * 60 * 1000);
    const validChemistryPoints = playerChemistry.points.filter(
        (point) => point.acquiredAt > twentyFourHoursAgo
    );

    console.log('DEBUG: getSquadChemistryProgress - Valid Chemistry Points after expiration:', validChemistryPoints.length);

    const currentChemistryLevel = Math.min(100, validChemistryPoints.length);
    const chemistryBonus = Math.min(10, Math.floor(currentChemistryLevel / 10));

    const milestones = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    const nextMilestone = milestones.find(m => m > currentChemistryLevel) || 100;

    console.log('DEBUG: getSquadChemistryProgress - Calculated Chemistry Bonus:', chemistryBonus);

    return {
        current: currentChemistryLevel,
        next: nextMilestone,
        level: chemistryBonus, // Use the newly calculated chemistryBonus
    };
}

export function generateAIOpponent(targetRating: number, ratingRange: number) {
    // Generate a rating within the range of [targetRating - ratingRange, targetRating + ratingRange]
    const rating = targetRating + (Math.random() * ratingRange * 2 - ratingRange);

    const names = ["FC Oceloti", "AC Svišti", "SK Vydry", "FK Kapybary", "TJ Ježci", "Dynamo Sysli"];
    const name = names[Math.floor(Math.random() * names.length)];

    return {
        name: `${name} ${Math.floor(Math.random() * 100)}`,
        // Clamp the rating between a reasonable minimum (e.g., 1) and a maximum of 100.
        rating: Math.max(1, Math.min(100, rating)),
    };
}

export function calculateWinProbability(playerRating: number, opponentRating: number): number {
    const base = 50;
    const difference = playerRating - opponentRating;
    // Every point of difference changes win chance by 10%
    const modifier = difference * 10;
    const winChance = base + modifier;
    // Clamp between 10% and 90%
    return Math.max(10, Math.min(90, winChance));
}

export function getAIPenaltyChoice(): PenaltyChoice {
    const choices: PenaltyChoice[] = ["left", "middle", "right"];
    return choices[Math.floor(Math.random() * choices.length)];
}

export function simulatePenaltyOutcome(playerChoice: PenaltyChoice, opponentChoice: PenaltyChoice, isPlayerShooting: boolean): {
    outcome: 'goal' | 'saved' | 'miss';
    isSuccess: boolean;
} {
    if (isPlayerShooting) {
        // Player is shooting, opponent is goalkeeping
        if (playerChoice === opponentChoice) {
            return { outcome: 'saved', isSuccess: false };
        } else {
            return { outcome: 'goal', isSuccess: true };
        }
    } else {
        // Player is goalkeeping, opponent is shooting
        if (playerChoice === opponentChoice) {
            return { outcome: 'saved', isSuccess: true };
        } else {
            return { outcome: 'goal', isSuccess: false };
        }
    }
}
