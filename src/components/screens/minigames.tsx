'use client';

import type { GameConfig, PlayerData, User } from '@/lib/definitions';
import type { Match3DResult } from '@/match3d/types';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import PenaltyScreen from './penalty';
import GoalkeeperScreen from './goalkeeper';
import StrikerScreen from './striker';
import TrainingScreen from './skill-training';
import HeadSoccer from '../head-soccer';
import { Dribbble, Hand, Goal, Gamepad2, Trophy, ArrowLeft, Building2, Zap, Dumbbell } from 'lucide-react';
import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useLanguage } from '@/lib/i18n-context';

interface MinigamesScreenProps {
  playerData: PlayerData;
  gameConfig: GameConfig;
  setCurrentScreen: (screen: any) => void;
  setIsLoading: (loading: boolean) => void;
  user: User;
  setMatch3DState: (state: { config: import('@/match3d/types').Match3DEngineConfig; onComplete: (result: Match3DResult) => void | Promise<void> } | null) => void;
  initialTab?: MinigameType;
}

type MinigameType = 'selection' | 'penalty' | 'goalkeeper' | 'striker' | 'head-soccer' | 'training';

export default function MinigamesScreen({
  playerData,
  gameConfig,
  setCurrentScreen,
  setIsLoading,
  user,
  setMatch3DState,
  initialTab = 'selection'
}: MinigamesScreenProps) {
  const { t } = useLanguage();
  const [activeGame, setActiveGame] = useState<MinigameType>(initialTab);

  const minigames = [
    {
      id: 'penalty',
      title: t('minigames.penaltyTitle'),
      description: t('minigames.penaltyCardDesc'),
      icon: Dribbble,
      color: 'text-blue-500',
      bgColor: 'bg-blue-500/10'
    },
    {
      id: 'goalkeeper',
      title: t('team.goalkeeper'),
      description: t('minigames.goalkeeperCardDesc'),
      icon: Hand,
      color: 'text-green-500',
      bgColor: 'bg-green-500/10'
    },
    {
      id: 'striker',
      title: t('team.forward'),
      description: t('minigames.strikerCardDesc'),
      icon: Goal,
      color: 'text-red-500',
      bgColor: 'bg-red-500/10'
    },
    {
      id: 'head-soccer',
      title: t('minigames.mgHeadsoccer'),
      description: t('minigames.headSoccerCardDesc'),
      icon: Trophy,
      color: 'text-yellow-500',
      bgColor: 'bg-yellow-500/10'
    }
  ];

  if (activeGame === 'selection') {
    const best = (id: string) =>
      id === 'goalkeeper' ? String(playerData.stats?.goalkeeperStats?.highestScore || 0) :
      id === 'striker' ? String(playerData.stats?.strikerStats?.highestScore || 0) :
      id === 'penalty' ? t('minigames.winsCount', { n: playerData.stats?.penaltyStats?.wins || 0 }) :
      t('minigames.newBadge');
    const imgOf: Record<string, string> = {
      penalty: '/minigames/penalty.jpg', goalkeeper: '/minigames/goalkeeper.jpg', striker: '/minigames/striker.jpg', 'head-soccer': '/minigames/headsoccer.jpg',
    };
    type Poster = { key: string; title: string; sub: string; stat: string; statLabel: string; img: string; tag?: string; tid?: string; onClick: () => void };
    const posters: Poster[] = [
      ...minigames.map(g => ({ key: g.id, title: g.title, sub: g.description, stat: best(g.id), statLabel: t('minigames.personalBest'), img: imgOf[g.id], onClick: () => setActiveGame(g.id as MinigameType) })),
      { key: 'training', title: t('minigames.trainingTitle'), sub: t('minigames.trainingCardDesc'), stat: String(playerData.stats?.trainingStats?.sessionsCompleted || 0), statLabel: t('minigames.trainingScreen.completed'), img: '/events/photos/p13048411.jpg', tid: 'minigames-training', onClick: () => setActiveGame('training') },
      { key: 'situations', title: t('mainMenu.situations'), sub: t('minigames.situationsCardDesc'), stat: String(Object.keys(playerData.situationsProgress || {}).length), statLabel: t('minigames.levelsPlayed'), img: '/events/stadiums/stadium-08.jpg', onClick: () => setCurrentScreen('situations') },
      { key: 'stadium', title: t('minigames.stadiumTycoonTitle'), sub: t('minigames.stadiumTycoonDesc'), stat: t('mainMenu.play'), statLabel: t('minigames.stadiumTycoonFeatures'), img: '/events/stadiums/stadium-03.jpg', tag: 'NEW', onClick: () => setCurrentScreen('stadium') },
    ];
    return (
      <div className="screen relative overflow-hidden">
        <div className="absolute inset-0" style={{ background: '#050b16' }} />
        <div className="relative z-10 flex flex-col h-full">
          <div className="px-3 pt-2 flex items-center gap-2" style={{ paddingLeft: 'max(0.75rem,env(safe-area-inset-left))' }}>
            <button onClick={() => setCurrentScreen('menu')} data-tutorial-id="back-button" className="w-8 h-8 rounded-full bg-white/10 text-white flex items-center justify-center"><svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>
            <div className="fc-title text-[4.6vh] text-white">{t('minigames.title').toUpperCase()}</div>
          </div>
          <div data-tutorial-id="minigames-grid" className="flex-1 min-h-0 flex gap-3 overflow-x-auto snap-x px-3 py-3" style={{ paddingLeft: 'max(0.75rem,env(safe-area-inset-left))', scrollbarWidth: 'none' }}>
            {posters.map(g => (
              <button key={g.key} onClick={g.onClick} data-tutorial-id={g.tid} className="snap-start shrink-0 w-[34vh] h-[74vh] relative overflow-hidden border border-white/20 bg-black text-left">
                <img src={g.img} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ objectPosition: g.key === 'penalty' ? '70% 50%' : '50% 50%' }} />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/10 to-black/40" />
                {g.tag && <span className="absolute top-2 right-2 bg-[#19e08a] text-black text-[1.5vh] fc-head px-2 py-0.5">{g.tag}</span>}
                <div className="absolute top-2 left-2 right-12 fc-title text-[3.2vh] leading-none text-white">{g.title}</div>
                <div className="absolute bottom-2 left-2 right-2 text-white">
                  <div className="text-[1.7vh] text-white/75 line-clamp-2">{g.sub}</div>
                  <div className="flex justify-between items-end mt-1">
                    <div><div className="text-[1.4vh] text-white/55 uppercase">{g.statLabel}</div><div className="fc-head text-[2.4vh] text-[#ffe27a]">{g.stat}</div></div>
                    <span className="bg-[#19e08a] text-black fc-head text-[2vh] px-4 py-1" style={{ clipPath: 'polygon(0 0,100% 0,100% calc(100% - 6px),calc(100% - 6px) 100%,0 100%)' }}>PLAY</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="screen h-full flex flex-col">
      <div className="flex-1 overflow-hidden">
        {activeGame === 'penalty' && (
          <PenaltyScreen 
            playerData={playerData} 
            gameConfig={gameConfig}
            user={user}
            setCurrentScreen={() => setActiveGame('selection')} 
            setIsLoading={setIsLoading}
            setMatch3DState={setMatch3DState}
          />
        )}
        {activeGame === 'goalkeeper' && (
          <GoalkeeperScreen 
            playerData={playerData} 
            gameConfig={gameConfig}
            setCurrentScreen={() => setActiveGame('selection')} 
            setIsLoading={setIsLoading} 
            user={user} 
            setMatch3DState={setMatch3DState}
          />
        )}
        {activeGame === 'striker' && (
          <StrikerScreen 
            playerData={playerData} 
            setCurrentScreen={() => setActiveGame('selection')} 
            setIsLoading={setIsLoading} 
            user={user} 
          />
        )}
        {activeGame === 'head-soccer' && (
          <HeadSoccer
            onBack={() => setActiveGame('selection')}
            teamName={playerData.profile?.displayName || t('minigames.myTeam')}
          />
        )}
        {activeGame === 'training' && (
          <TrainingScreen
            playerData={playerData}
            gameConfig={gameConfig}
            setCurrentScreen={() => setActiveGame('selection')}
            setIsLoading={setIsLoading}
            user={user}
            setMatch3DState={setMatch3DState}
          />
        )}
      </div>
    </div>
  );
}
