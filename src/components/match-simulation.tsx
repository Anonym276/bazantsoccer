"use client";

import type { PlayerData, GameConfig, MatchResult, Card as CardType, Situation, InMatchPenaltyState, PenaltyChoice, PenaltyShootoutMatch } from "@/lib/definitions";
import { calculateWinProbability, applyLowScoreSituation, getAIPenaltyChoice, simulatePenaltyOutcome } from "@/lib/game-logic";
import InMatchPenaltyDisplay from "./in-match-penalty-display";

import { FORMATIONS, TACTICS_OPTIONS } from "@/lib/definitions";
import { useState, useEffect, useRef } from "react";
import { Brain, Dribbble } from "lucide-react";
import Image from "next/image";
import { PlaceHolderImages } from "@/lib/placeholder-images";
import { Button } from "./ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAudio } from './audio-provider';
import { useFirestore } from "@/firebase";
import { doc, setDoc } from "firebase/firestore";
import confetti from "canvas-confetti";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n-context";

interface MatchSimulationProps {
    playerData: PlayerData;
    gameConfig: GameConfig;
    playerRating: number;
    opponent: { name: string, rating: number };
    onMatchComplete: () => void;
    onExternalComplete?: (result: MatchResult) => void;
    isFriendly?: boolean;
    userId: string;
}

export default function MatchSimulation({ playerData, gameConfig, playerRating, opponent, onMatchComplete, onExternalComplete, isFriendly = false, userId }: MatchSimulationProps) {
    const { t, tr } = useLanguage();
    const playerGoalComments: string[] = tr('matchSim.playerGoalComments');
    const opponentGoalComments: string[] = tr('matchSim.opponentGoalComments');
    const playerChanceComments: string[] = tr('matchSim.playerChanceComments');
    const opponentChanceComments: string[] = tr('matchSim.opponentChanceComments');
    const [minute, setMinute] = useState(0);
    const [playerScore, setPlayerScore] = useState(0);
    const [opponentScore, setOpponentScore] = useState(0);
    const [fouls, setFouls] = useState(0);
    const [corners, setCorners] = useState(0);
    const [commentary, setCommentary] = useState(t('matchSim.matchStarting'));
    const [isFinished, setIsFinished] = useState(false);
  const [result, setResult] = useState<{ status: 'win' | 'loss' | 'draw', text: string, details: string } | null>(null);
  const [winChance, setWinChance] = useState<number>(0);
  const winChanceRef = useRef(winChance);
    const [manOfTheMatch, setManOfTheMatch] = useState<{ card: CardType, stats: { goals: number, rating: string } } | null>(null);
    const [situationsPlayedCount, setSituationsPlayedCount] = useState(0);
    const situationTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const [inMatchSituation, setInMatchSituation] = useState<{ situation: Situation, onComplete: (isCorrect: boolean) => void } | null>(null);
    const [inMatchPenaltyState, setInMatchPenaltyState] = useState<InMatchPenaltyState | null>(null);
    const [penaltiesGiven, setPenaltiesGiven] = useState(0); // To track 0-2 penalties per match

    
    const { toast } = useToast();
    const { playSoundEffect, stopMatchMusic } = useAudio();

    // Keep winChanceRef always updated with the latest winChance state
    useEffect(() => {
        winChanceRef.current = winChance;
    }, [winChance]);

    useEffect(() => {
        playSoundEffect('whistle');
        const initialWinChance = calculateWinProbability(playerRating, opponent.rating);
        setWinChance(initialWinChance);
        
        const matchInterval = setInterval(() => {
            if (inMatchPenaltyState && inMatchPenaltyState.isActive || inMatchSituation) { // Pause interval for penalty or situation
                clearInterval(matchInterval);
                return;
            }

            setMinute(prev => {
                console.log('DEBUG: MatchSimulation - Current minute:', prev);
                const newMinute = prev + 1;
                if (newMinute > 90) {
                    clearInterval(matchInterval);
                    setIsFinished(true);
                    return 90;
                }

                const randomEvent = Math.random();
                // Random event trigger: penalty or simplified situation
                // Penalty Event (0-2 times per match, between minute 10 and 80)
                if (penaltiesGiven < 1 && !inMatchSituation && randomEvent < 0.05 && newMinute > 10 && newMinute < 80) {
                    const isPlayerShooting = Math.random() < 0.5;
                    setInMatchPenaltyState({
                        isActive: true,
                        isShooter: isPlayerShooting,
                        playerChoice: null,
                        opponentChoice: null,
                        outcome: null,
                        resolved: false,
                    });
                    setPenaltiesGiven(prev => prev + 1);
                    setCommentary(t('matchSim.penaltyEventCommentary', { minute: newMinute, role: isPlayerShooting ? t('matchSim.roleShooter') : t('matchSim.roleGoalkeeper') }));
                }
                // Situation Event (existing logic)
                else if (situationsPlayedCount < 1 && !inMatchSituation && !inMatchPenaltyState && randomEvent < 0.15 && newMinute > 15 && newMinute < 80) {
                    if (gameConfig.situationsPool && gameConfig.situationsPool.length > 0) {
                        const situationIndex = Math.floor(Math.random() * gameConfig.situationsPool.length);
                        const selectedSituation = gameConfig.situationsPool[situationIndex];

                        setInMatchSituation({
                            situation: selectedSituation,
                            onComplete: (isCorrect: boolean) => {
                                if (situationTimeoutRef.current) {
                                    clearTimeout(situationTimeoutRef.current);
                                    situationTimeoutRef.current = null;
                                }
                                setWinChance(prev => applyLowScoreSituation(prev, playerScore + opponentScore, isCorrect));
                                setCommentary(t('matchSim.situationResultCommentary', { minute: newMinute, situation: selectedSituation.situation, answer: isCorrect ? t('matchSim.answerCorrect') : t('matchSim.answerWrong'), pct: winChanceRef.current.toFixed(0) }));
                                setSituationsPlayedCount(prev => prev + 1);
                                setInMatchSituation(null);
                            }
                        });

                        // Start 20-second timer for auto-answer
                        situationTimeoutRef.current = setTimeout(() => {
                            // Check if the situation is still active before auto-answering
                            setInMatchSituation(prev => {
                                if (prev) {
                                    const answeredCorrectly = Math.random() < 0.5;
                                    console.log("Auto-answering situation!");
                                    prev.onComplete(answeredCorrectly);
                                }
                                return null; // Clear the situation regardless
                            });
                        }, 20000); // 20 seconds
                    }
                }
                // Goal scoring chance (existing logic)
                else if (randomEvent < 0.03) { 
                    if (Math.random() * 100 < winChanceRef.current) {
                        setPlayerScore(s => s + 1);
                        setCommentary(`${newMinute}' - ${playerGoalComments[Math.floor(Math.random() * playerGoalComments.length)]}`);
                    } else {
                        setOpponentScore(s => s + 1);
                        setCommentary(`${newMinute}' - ${opponentGoalComments[Math.floor(Math.random() * opponentGoalComments.length)]}`);
                    }
                } else if (randomEvent < 0.15) { // General chance / commentary
                    if (Math.random() * 100 < winChanceRef.current) {
                        setCommentary(`${newMinute}' - ${playerChanceComments[Math.floor(Math.random() * playerChanceComments.length)]}`);
                    } else {
                        setCommentary(`${newMinute}' - ${opponentChanceComments[Math.floor(Math.random() * opponentChanceComments.length)]}`);
                    }
                }
                return newMinute;
            });
        }, 275);

        return () => clearInterval(matchInterval);
    }, [playerRating, opponent.rating, inMatchPenaltyState, inMatchSituation]); // Restart interval when penalty or situation is resolved

    useEffect(() => {
        if (isFinished) {
            playSoundEffect('whistle');
            stopMatchMusic();

            const playerWins = playerScore > opponentScore;
            const isDraw = playerScore === opponentScore;
            // Apply low-score situation adjustment (0-3 total goals)
            const totalGoals = playerScore + opponentScore;
            const adjustedChance = applyLowScoreSituation(winChance, totalGoals, true); // Assume always correct for simplicity in final calculation
            setWinChance(adjustedChance);

            if (onExternalComplete) {
                console.log('DEBUG: MatchSimulation - Calling onExternalComplete with result:', { playerScore, opponentScore, fouls, corners, playerWins, isDraw, playerWinChance: winChance });
                onExternalComplete({ playerScore, opponentScore, fouls, corners, playerWins, isDraw, playerWinChance: winChance });
            }
            setTimeout(onMatchComplete, 4000);
        }
    }, [isFinished]);

   return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/90 p-4 text-white">
        {/* Display current win chance for debugging */}
        <div className="absolute top-2 left-2 text-sm bg-black/60 px-2 py-1 rounded">{t('matchSim.chanceDebugLabel')} {winChance.toFixed(0)}%</div>
        {inMatchPenaltyState && inMatchPenaltyState.isActive && (
            <InMatchPenaltyDisplay
                inMatchPenaltyState={inMatchPenaltyState}
                opponentName={opponent.name}
                onPenaltyResolved={(isSuccess) => {
                    setWinChance(prev => Math.max(0, Math.min(100, prev + (isSuccess ? 10 : -10))));
                    setCommentary(isSuccess
                        ? t('matchSim.winChanceIncreased', { pct: winChanceRef.current.toFixed(0) })
                        : t('matchSim.winChanceDecreased', { pct: winChanceRef.current.toFixed(0) }));
                    setInMatchPenaltyState(null);
                }}
            />
        )}

            {inMatchSituation && (
                <div className="absolute inset-0 bg-black/90 flex items-center justify-center p-4 z-[1001]">
                    <div className="bg-background text-foreground p-6 rounded-lg w-full max-w-md text-center border border-yellow-500 shadow-lg animate-in fade-in zoom-in-95">
                        <h3 className="text-xl font-bold mb-4 text-yellow-400">{t('matchSim.situationOccurredTitle')}</h3>
                        <p className="text-lg mb-6 leading-relaxed">{inMatchSituation.situation.situation}</p>
                        <div className="grid grid-cols-1 gap-4">
                            {inMatchSituation.situation.options.map((option, index) => (
                                <Button
                                    key={index}
                                    variant="outline"
                                    className="w-full justify-start text-left h-auto py-3 px-4 text-base"
                                    onClick={() => inMatchSituation.onComplete(index === inMatchSituation.situation.correctOptionIndex)}
                                >
                                    {option}
                                </Button>
                            ))}
                        </div>
                        <p className="text-sm text-muted-foreground mt-6 animate-pulse">{t('matchSim.timeToAnswer')}</p>
                    </div>
                </div>
            )}

            
            {/* Main Match View */}
            <div className="flex flex-row gap-4 items-center max-w-4xl mx-auto w-full">
                <div className="w-7/12 aspect-video relative">
                    <Image src="/match_field.png" alt="Match Field" layout="fill" className="object-contain rounded-lg"/>
                </div>
                <div className="w-5/12 text-center space-y-2">
                    <div className="text-4xl font-bold font-mono">{minute}'</div>
                    <div className="text-3xl font-bold my-2">{playerScore} - {opponentScore}</div>
                    <div className="text-sm text-muted-foreground">{playerData?.profile?.displayName} vs {opponent.name}</div>
                    <div className="bg-white/10 p-2 rounded-lg w-full text-center min-h-[60px] flex items-center justify-center">
                        <p className="text-sm">{commentary}</p>
                    </div>
                </div>
            </div>
            {isFinished && (
                 <div className="absolute inset-0 bg-black/80 flex items-center justify-center animate-in fade-in zoom-in-95">
                     <div className="bg-background text-foreground p-6 rounded-lg w-full max-w-md text-center">
                         <h2 className="text-4xl font-bold mb-2">{playerScore > opponentScore ? t('match.penalty.win') : playerScore < opponentScore ? t('match.penalty.lose') : t('match.penalty.draw')}</h2>
                         <p className="text-muted-foreground mb-4">{t('matchSim.finalScore', { score: `${playerScore} - ${opponentScore}` })}</p>
                         <p className="text-sm text-muted-foreground animate-pulse">{t('matchSim.returningToMenuEllipsis')}</p>
                     </div>
                 </div>
            )}
        </div>
    );
}
