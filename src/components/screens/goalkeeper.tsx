'use client';

import { MinigameShell } from "@/components/minigame-shell";
import type { GameConfig, PlayerData, User } from '@/lib/definitions';
import type { Match3DResult } from '@/match3d/types';
import { buildMatch3DConfig } from '@/match3d/buildTeams';
import { calculateRawSquadRating, generateAIOpponent } from '@/lib/game-logic';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { BarChart, Hand, Star } from 'lucide-react';
import { useMemo } from 'react';
import { useLanguage } from '@/lib/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { useFirestore } from '@/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';

interface GoalkeeperScreenProps {
  playerData: PlayerData;
  gameConfig: GameConfig;
  setCurrentScreen: (screen: any) => void;
  setIsLoading: (loading: boolean) => void;
  user: User;
  setMatch3DState: (state: { config: import('@/match3d/types').Match3DEngineConfig; onComplete: (result: Match3DResult) => void | Promise<void> } | null) => void;
}

const StatGridItem = ({ label, value, icon: Icon }: { label: string; value: any; icon: React.ElementType }) => (
  <div className="flex flex-col items-center justify-center p-2 bg-muted/50 rounded-lg text-center">
    <Icon className="h-6 w-6 text-primary mb-1" />
    <div className="text-xl font-bold">{value}</div>
    <div className="text-xs text-muted-foreground">{label}</div>
  </div>
);

export default function GoalkeeperScreen({ playerData, gameConfig, setCurrentScreen, setIsLoading, user, setMatch3DState }: GoalkeeperScreenProps) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const firestore = useFirestore();

  const goalkeeperStats = playerData.stats?.goalkeeperStats || {
    highestScore: 0,
    totalSaves: 0,
    gamesPlayed: 0,
  };

  const squadRating = useMemo(
    () => calculateRawSquadRating(playerData.squad || [], gameConfig.cards || {}, playerData),
    [playerData, gameConfig.cards]
  );

  // Spustí STEJNÝ 3D Match3D engine jako Liga/Přátelák/World Cup/minihra "Penalty", jen
  // s příznaky `skipToPenalties: true` (přeskočí normální zápas rovnou do penaltového
  // rozstřelu) + `goalkeeperMinigame: true` (hráč po celou dobu VÝHRADNĚ brání -- nikdy
  // nestřílí; AI pálí 5 ran po celé bráně se stejnou 10-15% šancí na minutí jako
  // standardní AI penalty logika, s rostoucí obtížností). Žádný starý/samostatný kód —
  // 100% reuse stejné fyziky/kolize/kamery/UI jako u ostatních 3D módů. Viz engine.ts.
  const handlePlayGoalkeeper = () => {
    if (!playerData.squad || playerData.squad.filter(c => c !== null).length < 6) {
      toast({ variant: 'destructive', title: t('league.incompleteSquad'), description: t('league.needAtLeast6') });
      return;
    }
    try {
      const opponent = generateAIOpponent(squadRating, gameConfig.settings.aiRatingRange);
      const config = buildMatch3DConfig(playerData, gameConfig, opponent, playerData.profile?.displayName);
      (config as any).skipToPenalties = true;
      (config as any).goalkeeperMinigame = true;
      setMatch3DState({
        config,
        onComplete: async (result: Match3DResult) => {
          setIsLoading(true);
          try {
            if (!firestore) return;
            const saves = result.goalkeeperSaves || 0;
            const shotsTotal = result.goalkeeperShotsTotal || 5;

            const playerDocRef = doc(firestore, 'users', user.id);
            const snap = await getDoc(playerDocRef);
            const currentStats: any = (snap.exists() ? snap.data().stats : playerData.stats) || {};
            const currentCoins: number = (snap.exists() ? snap.data().coins : playerData.coins) || 0;
            const stats = { ...currentStats };
            const gkStats = { ...(stats.goalkeeperStats || { highestScore: 0, totalSaves: 0, gamesPlayed: 0 }) };

            gkStats.highestScore = Math.max(gkStats.highestScore || 0, saves);
            gkStats.totalSaves = (gkStats.totalSaves || 0) + saves;
            gkStats.gamesPlayed = (gkStats.gamesPlayed || 0) + 1;
            stats.goalkeeperStats = gkStats;

            // Coiny podle úspěšnosti zákroků (poměrná odměna, stejná konvence jako u
            // ostatních minihre — žádný samostatný XP systém v datovém modelu neexistuje).
            const coinsWon = Math.round(gameConfig.settings.matchRewardCoins * (saves / shotsTotal));

            await setDoc(playerDocRef, {
              stats,
              coins: currentCoins + coinsWon,
            }, { merge: true });

            toast({
              title: t('match.arcade.gameOverTitle'),
              description: coinsWon > 0
                ? `${t('match.arcade.yourScoreSaves', { score: saves })} · ${t('match.penalty.wonCoinsPrefix')} ${coinsWon}`
                : t('match.arcade.yourScoreSaves', { score: saves }),
            });
          } catch (e) {
            console.error('Goalkeeper minigame result save error:', e);
          } finally {
            setIsLoading(false);
          }
        }
      });
    } catch (e) {
      console.error('Goalkeeper 3D minigame start error:', e);
      toast({ variant: 'destructive', title: t('common.error'), description: t('league.failedToStartMatch') });
    }
  };

  return (
    <MinigameShell
      title={t('minigames.goalkeeperMode').toUpperCase()} tag="MINIGAME · SAVES" img="/minigames/goalkeeper.jpg" accent="#37a0ff" statsId="goalkeeper-stats"
      stats={[{ label: 'Best score', value: goalkeeperStats.highestScore, icon: 'star-medal' }, { label: 'Total saves', value: goalkeeperStats.totalSaves, icon: 'goal-keeper' }, { label: 'Games', value: goalkeeperStats.gamesPlayed, icon: 'whistle' }]}
      howto={['Swipe toward the corner to dive and stop the shot.', 'Every save adds to your streak and score.', 'Let in too many goals and the game is over – coins for the best streaks.']}
      playLabel={t('minigames.goalkeeperPlayButton')} onPlay={handlePlayGoalkeeper} onBack={() => setCurrentScreen('menu')}
    />
  );
}
