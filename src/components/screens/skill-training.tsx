'use client';

import { FcIcon } from '@/components/fc-ui';
import { MinigameShell } from "@/components/minigame-shell";
import { addPassXp } from "@/lib/star-pass";
import type { GameConfig, PlayerData, User } from '@/lib/definitions';
import type { Match3DResult } from '@/match3d/types';
import { buildMatch3DConfig } from '@/match3d/buildTeams';
import { calculateRawSquadRating, generateAIOpponent } from '@/lib/game-logic';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Dumbbell, Triangle, Wind, Swords, Star, BarChart, CheckCircle2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import StrikerGame from '@/components/striker-game';
import { useLanguage } from '@/lib/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { useFirestore } from '@/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';

interface SkillTrainingScreenProps {
  playerData: PlayerData;
  gameConfig: GameConfig;
  setCurrentScreen: (screen: any) => void;
  setIsLoading: (loading: boolean) => void;
  user: User;
  setMatch3DState: (state: { config: import('@/match3d/types').Match3DEngineConfig; onComplete: (result: Match3DResult) => void | Promise<void> } | null) => void;
}

type TrainingMode = 'triangle' | 'freekick' | 'vsattack';
const TRAINING_MODES: TrainingMode[] = ['triangle', 'vsattack'];

const StatGridItem = ({ label, value, icon: Icon }: { label: string; value: any; icon: React.ElementType }) => (
  <div className="flex flex-col items-center justify-center p-2 bg-muted/50 rounded-lg text-center">
    <Icon className="h-6 w-6 text-primary mb-1" />
    <div className="text-xl font-bold">{value}</div>
    <div className="text-xs text-muted-foreground">{label}</div>
  </div>
);

// ── "Trénink" (Skill Games) minihra, 2026-09-23 ──
// Toto NENÍ pasivní tréninkový systém Squad obrazovky (ten žije v
// screens/training.tsx a zůstává 100% nedotčený -- viz squad.tsx).
// Tento soubor spouští STEJNÝ 3D Match3D engine jako Liga/Přátelák/World Cup/
// ostatní minihry -- jen s příznakem `trainingMinigame` na JEDNO ze 3
// interaktivních cvičení, vybrané NÁHODNĚ při každém kliknutí na "Trénink".
// Engine.ts (viz project memory) po nástupové znělce jde rovnou do zvoleného
// cvičení a reuse-uje 100% existující fyziku/AI/kolize/kameru -- žádný
// samostatný/provizorní kód navíc. Liga/Přátelák/Turnaje/World Cup/online PvP/
// ostatní minihry (Penalty/Brankář/Střelec/Hlavičkovaná) i pasivní Squad
// trénink zůstávají 100% nedotčené.
export default function SkillTrainingScreen({ playerData, gameConfig, setCurrentScreen, setIsLoading, user, setMatch3DState }: SkillTrainingScreenProps) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const firestore = useFirestore();
  const [sel, setSel] = useState<string>('triangle');
  const [playing, setPlaying] = useState<string | null>(null);
  const WEB: Record<string, string> = { targets: 'targets', lob: 'lob', curve: 'curve', practice: 'practice' };

  const finishWeb = async (score: number) => {
    try {
      if (firestore && score > 0) {
        const ref = doc(firestore, 'users', user.id);
        const snap = await getDoc(ref);
        const coins: number = (snap.exists() ? snap.data().coins : playerData.coins) || 0;
        const won = Math.min(gameConfig.settings.matchRewardCoins, Math.round(gameConfig.settings.matchRewardCoins * 0.12) * score);
        await setDoc(ref, { coins: coins + won }, { merge: true });
        try { addPassXp(15); } catch { /* */ }
        toast({ title: 'Trénink dokončen', description: `Skóre ${score} · +${won} coinů` });
      }
    } catch (e) { console.error(e); }
    setPlaying(null);
  };

  const trainingStats = playerData.stats?.trainingStats || {
    sessionsPlayed: 0,
    sessionsCompleted: 0,
    vsAttackBestScore: 0,
  };

  const squadRating = useMemo(
    () => calculateRawSquadRating(playerData.squad || [], gameConfig.cards || {}, playerData),
    [playerData, gameConfig.cards]
  );

  const handlePlayTraining = () => {
    if (!playerData.squad || playerData.squad.filter(c => c !== null).length < 6) {
      toast({ variant: 'destructive', title: t('league.incompleteSquad'), description: t('league.needAtLeast6') });
      return;
    }
    try {
      if (WEB[sel]) { setPlaying(sel); return; }
      const mode = (TRAINING_MODES as string[]).includes(sel) ? (sel as TrainingMode) : 'triangle';
      const opponent = generateAIOpponent(squadRating, gameConfig.settings.aiRatingRange);
      const config = buildMatch3DConfig(playerData, gameConfig, opponent, playerData.profile?.displayName);
      (config as any).trainingMinigame = mode;
      setMatch3DState({
        config,
        onComplete: async (result: Match3DResult) => {
          setIsLoading(true);
          try {
            const success = !!result.trainingSuccess;
            const vsAttackScore = result.trainingScore || 0;

            if (firestore) {
              const playerDocRef = doc(firestore, 'users', user.id);
              const snap = await getDoc(playerDocRef);
              const currentStats: any = (snap.exists() ? snap.data().stats : playerData.stats) || {};
              const currentCoins: number = (snap.exists() ? snap.data().coins : playerData.coins) || 0;
              const currentChemistry: any = (snap.exists() ? snap.data().chemistry : playerData.chemistry) || {};
              const stats = { ...currentStats };
              const tStats = { ...(stats.trainingStats || { sessionsPlayed: 0, sessionsCompleted: 0, vsAttackBestScore: 0 }) };

              tStats.sessionsPlayed = (tStats.sessionsPlayed || 0) + 1;
              if (success) tStats.sessionsCompleted = (tStats.sessionsCompleted || 0) + 1;
              if (mode === 'vsattack') tStats.vsAttackBestScore = Math.max(tStats.vsAttackBestScore || 0, vsAttackScore);
              stats.trainingStats = tStats;

              // Coiny za úspěšné dokončení -- poměrná odměna u VS Attacku podle počtu gólů
              // (stejná konvence "coins-only" jako u ostatních minihre, žádný XP systém).
              let coinsWon = 0;
              if (success) {
                coinsWon = mode === 'vsattack'
                  ? Math.min(gameConfig.settings.matchRewardCoins, Math.round(gameConfig.settings.matchRewardCoins * 0.25) * Math.max(1, vsAttackScore))
                  : Math.round(gameConfig.settings.matchRewardCoins * 0.6);
              }

              // Chemie do týmu -- stejný mechanismus jako u Přátelského zápasu
              // (handleFriendlyMatchComplete v game-client.tsx): jeden nový bod chemie za
              // úspěšně dokončené cvičení.
              const chemistryUpdate = success
                ? {
                    ...currentChemistry,
                    points: [...(currentChemistry.points || []), { acquiredAt: Date.now() }],
                    matchesPlayed: (currentChemistry.matchesPlayed || 0) + 1,
                    lastSquad: playerData.squad,
                  }
                : currentChemistry;

              await setDoc(playerDocRef, {
                stats,
                coins: currentCoins + coinsWon,
                ...(success ? { chemistry: chemistryUpdate } : {}),
              }, { merge: true });

              try { addPassXp(success ? 25 : 10); if (success) import('@/lib/cosmetics').then(m => { m.bumpStat('training'); m.bumpStat('minigames'); }); } catch { /* */ }
              toast({
                title: success ? t('training.completeTitle') : t('training.failedTitle'),
                description: success
                  ? `${t('match.penalty.wonCoinsPrefix')} ${coinsWon}${mode === 'vsattack' ? ` · ${vsAttackScore}` : ''}`
                  : (mode === 'vsattack' ? `${vsAttackScore}` : undefined),
              });
            }
          } catch (e) {
            console.error('Training minigame result save error:', e);
          } finally {
            setIsLoading(false);
            setCurrentScreen('minigames');
          }
        }
      });
    } catch (e) {
      console.error('Training 3D minigame start error:', e);
      toast({ variant: 'destructive', title: t('common.error'), description: t('league.failedToStartMatch') });
    }
  };

  if (playing) return <StrikerGame playerData={playerData} user={user} setIsLoading={setIsLoading} mode={WEB[playing] as any} onFinish={playing === 'practice' ? undefined : finishWeb} onGameEnd={() => setPlaying(null)} />;

  return (
    <MinigameShell
      title={t('minigames.trainingTitle').toUpperCase()} tag="MINIGAME · TRAINING" img="/events/photos/p13048411.jpg" accent="#b6ff1a" statsId="training-stats"
      stats={[{ label: 'Played', value: trainingStats.sessionsPlayed, icon: 'whistle' }, { label: 'Completed', value: trainingStats.sessionsCompleted, icon: 'achievement' }, { label: 'VS Attack best', value: trainingStats.vsAttackBestScore, icon: 'star-medal' }]}
      howto={['Vyber cvičení: Trojúhelník, VS Attack, Terče, Lob přes zeď, Ofuk nebo volné přímáky.', 'Complete the drill to earn coins, team chemistry and Chronicle points.', 'Each finished session adds +25 points to Winter Chronicle and Season Journey.']}
      playLabel={t('minigames.trainingPlayButton')} onPlay={handlePlayTraining} onBack={() => setCurrentScreen('menu')}
      extra={<div className="grid grid-cols-4 gap-2 mt-3 text-center">{([['triangle', 'team-idea', t('training.modeTriangle')], ['vsattack', 'crossed-swords', t('training.modeVsattack')], ['targets', 'target-arrows', 'Terče'], ['lob', 'running-shoe', 'Lob přes zeď'], ['curve', 'soccer-kick', 'Ofuk'], ['practice', 'soccer-ball', 'Volné přímáky']] as string[][]).map(([k, ic, nm]) => <button key={k} onClick={() => setSel(k)} className={'py-2 border transition-colors ' + (sel === k ? 'bg-[#b6ff1a]/25 border-[#b6ff1a]' : 'bg-white/8 border-white/15')}><FcIcon name={ic as any} className="w-[3.6vh] h-[3.6vh] mx-auto mb-[0.4vh]" style={{ color: sel === k ? '#b6ff1a' : 'rgba(255,255,255,.75)' }} /><div className="fc-head text-[1.5vh]">{nm}</div></button>)}</div>}
    />
  );
}
