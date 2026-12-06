'use client';

import { MinigameShell } from "@/components/minigame-shell";
import type { PlayerData, User } from '@/lib/definitions';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { BarChart, Goal, Star } from 'lucide-react';
import { useState } from 'react';
import StrikerGame from '../striker-game';
import { useLanguage } from '@/lib/i18n-context';

interface StrikerScreenProps {
  playerData: PlayerData;
  setCurrentScreen: (screen: any) => void;
  setIsLoading: (loading: boolean) => void;
  user: User;
}

const StatGridItem = ({ label, value, icon: Icon }: { label: string; value: any; icon: React.ElementType }) => (
  <div className="flex flex-col items-center justify-center p-2 bg-muted/50 rounded-lg text-center">
    <Icon className="h-6 w-6 text-primary mb-1" />
    <div className="text-xl font-bold">{value}</div>
    <div className="text-xs text-muted-foreground">{label}</div>
  </div>
);

export default function StrikerScreen({ playerData, setCurrentScreen, setIsLoading, user }: StrikerScreenProps) {
  const { t } = useLanguage();
  const [isPlaying, setIsPlaying] = useState(false);

  const strikerStats = playerData.stats?.strikerStats || {
    highestScore: 0,
    totalGoals: 0,
    gamesPlayed: 0,
  };

  if (isPlaying) {
    return (
      <StrikerGame
        playerData={playerData}
        user={user}
        onGameEnd={() => setIsPlaying(false)}
        setIsLoading={setIsLoading}
      />
    );
  }

  return (
    <MinigameShell
      title={t('minigames.strikerMode').toUpperCase()} tag="MINIGAME · GOALS" img="/minigames/striker.jpg" accent="#ffb347" statsId="striker-stats"
      stats={[{ label: 'Best score', value: strikerStats.highestScore, icon: 'star-medal' }, { label: 'Total goals', value: strikerStats.totalGoals, icon: 'soccer-ball' }, { label: 'Games', value: strikerStats.gamesPlayed, icon: 'whistle' }]}
      howto={['Přímé kopy: před míčem stojí zeď hráčů a brankář.', 'Táhni prstem od míče do bráně a vyber místo, kam má míč letět.', 'Zakřiv tah a míč obletí zeď. Nízké střely zeď zastaví, vysoké ji přeletí.']}
      playLabel={t('minigames.strikerPlayButton')} onPlay={() => setIsPlaying(true)} onBack={() => setCurrentScreen('menu')}
    />
  );
}
