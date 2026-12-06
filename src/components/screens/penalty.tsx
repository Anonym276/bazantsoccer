"use client";

import { MinigameShell } from "@/components/minigame-shell";
import type { GameConfig, PlayerData, User } from "@/lib/definitions";
import type { Match3DResult } from "@/match3d/types";
import { buildMatch3DConfig } from "@/match3d/buildTeams";
import { calculateRawSquadRating, generateAIOpponent } from "@/lib/game-logic";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Trophy, Shield, Goal, CircleOff, Gamepad2, GitCompareArrows } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { useToast } from "@/hooks/use-toast";
import { useFirestore } from "@/firebase";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { useMemo } from "react";

interface PenaltyScreenProps {
    playerData: PlayerData;
    gameConfig: GameConfig;
    user: User;
    setCurrentScreen: (screen: any) => void;
    setIsLoading: (loading: boolean) => void;
    setMatch3DState: (state: { config: import('@/match3d/types').Match3DEngineConfig; onComplete: (result: Match3DResult) => void | Promise<void> } | null) => void;
}

const StatGridItem = ({ label, value, icon: Icon }: { label: string, value: any, icon: React.ElementType }) => (
    <div className="flex flex-col items-center justify-center p-2 bg-muted/50 rounded-lg text-center">
        <Icon className="h-6 w-6 text-primary mb-1" />
        <div className="text-xl font-bold">{value}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
    </div>
);

export default function PenaltyScreen({ playerData, gameConfig, user, setCurrentScreen, setIsLoading, setMatch3DState }: PenaltyScreenProps) {
    const { t } = useLanguage();
    const { toast } = useToast();
    const firestore = useFirestore();

    const penaltyStats = playerData.stats?.penaltyStats || {
        wins: 0,
        losses: 0,
        draws: 0,
        goalsScored: 0,
        saves: 0,
        gamesPlayed: 0
    };

    const squadRating = useMemo(
        () => calculateRawSquadRating(playerData.squad || [], gameConfig.cards || {}, playerData),
        [playerData, gameConfig.cards]
    );

    // Spustí STEJNÝ 3D Match3D engine jako Liga/Přátelák/World Cup, jen s příznakem
    // `skipToPenalties: true` — engine.ts po nástupové znělce přeskočí normální zápas a jde
    // rovnou do stejného penaltového rozstřelu, jaký běží na konci hraných play-off zápasů
    // (viz startPenaltyShootout() v engine.ts). Žádný samostatný/provizorní skript navíc.
    const handlePlayPenalty = () => {
        if (!playerData.squad || playerData.squad.filter(c => c !== null).length < 6) {
            toast({ variant: "destructive", title: t('league.incompleteSquad'), description: t('league.needAtLeast6') });
            return;
        }
        try {
            const opponent = generateAIOpponent(squadRating, gameConfig.settings.aiRatingRange);
            const config = buildMatch3DConfig(playerData, gameConfig, opponent, playerData.profile?.displayName);
            (config as any).skipToPenalties = true;
            setMatch3DState({
                config,
                onComplete: async (result: Match3DResult) => {
                    setIsLoading(true);
                    try {
                        if (!firestore) return;
                        // Rozstřel enginu vždy vrátí vítěze (žádné remízy — stejně jako u
                        // skutečného penaltového rozstřelu na konci play-off zápasu).
                        const playerWins = result.penaltyWinner === 'H';
                        const goalsScored = result.homePenalties || 0;

                        const playerDocRef = doc(firestore, 'users', user.id);
                        const snap = await getDoc(playerDocRef);
                        const currentStats: any = (snap.exists() ? snap.data().stats : playerData.stats) || {};
                        const currentCoins: number = (snap.exists() ? snap.data().coins : playerData.coins) || 0;
                        const stats = { ...currentStats };
                        const pStats = { ...(stats.penaltyStats || { wins: 0, losses: 0, draws: 0, goalsScored: 0, saves: 0, gamesPlayed: 0 }) };

                        pStats.gamesPlayed = (pStats.gamesPlayed || 0) + 1;
                        pStats.goalsScored = (pStats.goalsScored || 0) + goalsScored;

                        let coinsWon = 0;
                        if (playerWins) {
                            pStats.wins = (pStats.wins || 0) + 1;
                            coinsWon = gameConfig.settings.matchRewardCoins;
                        } else {
                            pStats.losses = (pStats.losses || 0) + 1;
                        }
                        stats.penaltyStats = pStats;

                        await setDoc(playerDocRef, {
                            stats,
                            coins: currentCoins + coinsWon,
                        }, { merge: true });

                        const score = `${result.homePenalties ?? 0}:${result.awayPenalties ?? 0}`;
                        toast({
                            title: playerWins ? t('match.penalty.win') : t('match.penalty.lose'),
                            description: playerWins
                                ? `${t('match.penalty.wonCoinsPrefix')} ${coinsWon} · ${score}`
                                : score,
                        });
                    } catch (e) {
                        console.error("Penalty minigame result save error:", e);
                    } finally {
                        setIsLoading(false);
                    }
                }
            });
        } catch (e) {
            console.error("Penalty 3D minigame start error:", e);
            toast({ variant: "destructive", title: t('common.error'), description: t('league.failedToStartMatch') });
        }
    };

  return (
    <MinigameShell
      title={t('minigames.penaltyTitle').toUpperCase()} tag="MINIGAME · VS AI" img="/minigames/penalty.jpg" accent="#19e08a" statsId="penalty-stats"
      stats={[{ label: 'Wins', value: penaltyStats.wins, icon: 'trophy-cup' }, { label: 'Losses', value: penaltyStats.losses, icon: 'shield' }, { label: 'Goals', value: penaltyStats.goalsScored, icon: 'soccer-ball' }, { label: 'Saves', value: penaltyStats.saves, icon: 'goal-keeper' }, { label: 'Draws', value: penaltyStats.draws, icon: 'card-exchange' }, { label: 'Played', value: penaltyStats.gamesPlayed, icon: 'whistle' }]}
      howto={['Swipe on the goal to aim and shoot – the longer the swipe, the harder the shot.', 'When the roles swap, dive with the keeper to save the ball.', 'Five kicks each – sudden death if it is a draw. Winning earns coins.']}
      playLabel={t('minigames.penaltyPlayButton')} onPlay={handlePlayPenalty} onBack={() => setCurrentScreen('menu')}
    />
  );
}
