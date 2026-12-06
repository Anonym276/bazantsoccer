'use client';

import type { PenaltyChoice, User, PlayerStats, GameConfig } from '@/lib/definitions';
import { useState, useEffect } from 'react';
import { useFirestore } from '@/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { Button } from './ui/button';
import { useToast } from '@/hooks/use-toast';
import { Dribbble, Coins } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAudio } from './audio-provider';
import confetti from 'canvas-confetti';
import { useLanguage } from '@/lib/i18n-context';

const PlayerFigure = ({ isHost, className, isKeeper, isHighlighted }: { isHost: boolean; className?: string; isKeeper?: boolean, isHighlighted?: boolean }) => (
  <div className={cn("relative w-[2.5rem] h-[3.75rem]", className)}>
    <div className={cn(
      'rounded-t-full flex flex-col items-center pt-2 transition-transform duration-300 relative w-full h-full border-4',
      isHighlighted ? "border-yellow-400" : "border-transparent",
      isHost ? 'bg-blue-600' : 'bg-red-600'
    )}>
      <div className="w-[1rem] h-[1rem] rounded-full bg-white/50"></div>
      <span className="font-bold text-white text-md mt-1">{isHost ? 1 : 2}</span>
    </div>
  </div>
);

interface PenaltyShootoutAIProps {
    user: User;
    gameConfig: GameConfig;
    onMatchComplete: (result: { playerWins: boolean }) => void;
    setIsLoading: (loading: boolean) => void;
    opponentName?: string;
}


const choices: PenaltyChoice[] = ['left', 'middle', 'right'];

export default function PenaltyShootoutAI({ user, gameConfig, onMatchComplete, setIsLoading, opponentName: opponentNameProp }: PenaltyShootoutAIProps) {
  const { t } = useLanguage();
  const opponentName = opponentNameProp ?? t('match.penalty.computer');
  const [round, setRound] = useState(1);
  const [playerScore, setPlayerScore] = useState(0);
  const [aiScore, setAiScore] = useState(0);
  const [turn, setTurn] = useState<'player' | 'ai'>('player');
  const [status, setStatus] = useState<'playing' | 'round_end' | 'finished'>('playing');
  const [message, setMessage] = useState(t('match.penalty.shootFirst'));
  const [finalResult, setFinalResult] = useState<'win' | 'lose' | 'draw' | null>(null);

  const [shotAnimation, setShotAnimation] = useState<string | null>(null);
  const [keeperAnimation, setKeeperAnimation] = useState<string | null>(null);
  const [roundResultText, setRoundResultText] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  
  // States to accumulate stats for the entire match
  const [matchGoals, setMatchGoals] = useState(0);
  const [matchSaves, setMatchSaves] = useState(0);

  const firestore = useFirestore();
  const { toast } = useToast();
  const { playSoundEffect, playPenaltyMusic, stopPenaltyMusic } = useAudio();
  
  useEffect(() => {
    playSoundEffect('whistle');
    playPenaltyMusic();
    return () => {
      stopPenaltyMusic();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePlayerChoice = (playerChoice: PenaltyChoice) => {
    if (isProcessing || status !== 'playing') return;
    setIsProcessing(true);
    playSoundEffect('whistle');

    const isPlayerShooting = turn === 'player';
    const aiChoice = choices[Math.floor(Math.random() * choices.length)];

    const shooterChoice = isPlayerShooting ? playerChoice : aiChoice;
    const keeperChoice = isPlayerShooting ? aiChoice : playerChoice;
    
    const isGoal = shooterChoice !== keeperChoice;
    let shotAnimClass = isGoal ? `animate-shot-${shooterChoice}` : `animate-shot-saved-${shooterChoice}`;

    if (!isGoal) {
      setIsSaved(true);
    }

    setShotAnimation(shotAnimClass);
    setKeeperAnimation(`animate-keeper-${keeperChoice}`);
    
    setTimeout(() => {
        if (isGoal) {
            playSoundEffect(isPlayerShooting ? 'horn' : 'crowd');
        }
        setRoundResultText(isGoal ? t('match.penalty.goal') : t('match.penalty.caught'));
    
        // Calculate new scores
        let newPlayerScore = playerScore;
        let newAiScore = aiScore;
        if (isGoal) {
            if (isPlayerShooting) {
                newPlayerScore++;
                setMatchGoals(prev => prev + 1);
            } else {
                newAiScore++;
            }
        } else {
            if (!isPlayerShooting) {
                setMatchSaves(prev => prev + 1);
            }
        }

        // Update score and status together to show the correct result
        setPlayerScore(newPlayerScore);
        setAiScore(newAiScore);
        setStatus('round_end');

      setTimeout(() => {
        const nextTurn = turn === 'player' ? 'ai' : 'player';
        const newRound = nextTurn === 'player' ? round + 1 : round;

        let finished = false;
        
        // Sudden death logic
        if (newRound > 5 && newPlayerScore !== newAiScore && nextTurn === 'player') {
            finished = true;
        } 
        // Regular time end conditions
        else if (newRound <= 5) {
            const remainingPlayerShots = 5 - (isPlayerShooting ? newRound : round);
            const remainingAiShots = 5 - (isPlayerShooting ? round - 1 : newRound - 1);
            
            if (newPlayerScore > newAiScore + remainingAiShots) {
                finished = true;
            } else if (newAiScore > newPlayerScore + remainingPlayerShots) {
                finished = true;
            } else if (newRound > 5 && nextTurn === 'player') {
                finished = true;
            }
        }
        
        if (finished) {
          stopPenaltyMusic();
          const playerWins = newPlayerScore > newAiScore;
          let finalMessage = ``;
          if (playerWins) {
            finalMessage += t('match.penalty.youWon');
            setFinalResult('win');
            confetti({
                particleCount: 150,
                spread: 70,
                origin: { y: 0.6 },
                colors: ['#22c55e', '#ffffff', '#fbbf24']
            });
          } else if (newAiScore > newPlayerScore) {
            finalMessage += t('match.penalty.youLost');
            setFinalResult('lose');
          } else {
            finalMessage += t('match.penalty.youDrew');
            setFinalResult('draw');
          }

          setMessage(finalMessage);
          setStatus('finished');
          
          if (firestore && user) {
            const playerDocRef = doc(firestore, 'users', user.id);
            getDoc(playerDocRef).then(docSnap => {
                if (docSnap.exists()) {
                    const playerData = docSnap.data();
                    const currentStats = playerData.stats as PlayerStats;
                    const penaltyStats = currentStats.penaltyStats || { wins: 0, losses: 0, draws: 0, goalsScored: 0, saves: 0, gamesPlayed: 0 };
                    
                    let coinsWon = 0;
                    let newCoinTotal = playerData.coins;
                    
                    penaltyStats.gamesPlayed = (penaltyStats.gamesPlayed || 0) + 1;
                    penaltyStats.goalsScored = (penaltyStats.goalsScored || 0) + matchGoals;
                    penaltyStats.saves = (penaltyStats.saves || 0) + matchSaves;

                    if (playerWins) {
                        penaltyStats.wins = (penaltyStats.wins || 0) + 1;
                        coinsWon = gameConfig.settings.matchRewardCoins;
                        newCoinTotal += coinsWon;
                        toast({
                           title: t('match.penalty.win'),
                           description: (
                               <div className="flex items-center gap-2">
                                   {t('match.penalty.wonCoinsPrefix')} <Coins className="h-4 w-4" /> {coinsWon}
                               </div>
                           )
                        });
                    }
                    else if (newAiScore > newPlayerScore) penaltyStats.losses = (penaltyStats.losses || 0) + 1;
                    else penaltyStats.draws = (penaltyStats.draws || 0) + 1;
                    
                    setDoc(playerDocRef, { 
                        stats: { ...currentStats, penaltyStats },
                        coins: newCoinTotal
                    }, { merge: true });
                }
            });
          }

          setTimeout(() => onMatchComplete({ playerWins }), 4000);
        } else {
          setTurn(nextTurn);
          setRound(newRound);
          
          if (nextTurn === 'player') {
            setMessage(t('match.penalty.roundYourTurn', { round: newRound }));
          } else {
            setMessage(t('match.penalty.roundOpponentShoots', { round: newRound, name: opponentName }));
          }

          setShotAnimation(null);
          setKeeperAnimation(null);
          setRoundResultText(null);
          setIsSaved(false);
          setStatus('playing');
          setIsProcessing(false);
        }
      }, 2000);
    }, 1000);
  };
  
  const myRoleIsShooter = turn === 'player';

  const resultColors: Record<'win' | 'lose' | 'draw', string> = { win: 'text-green-400', lose: 'text-red-500', draw: 'text-yellow-400' };

  return (
    <div className="screen text-white relative bg-green-800">
      <div className="absolute inset-0 bg-black/50 z-0"></div>
      <style jsx>{`
        .ball-container {
            transition: transform 0.5s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .keeper-figure-container {
             transition: transform 0.3s ease-out;
        }
        .animate-shot-left { transform: translate(-8rem, -12rem) scale(0.8); }
        .animate-shot-middle { transform: translate(0, -13rem) scale(0.8); }
        .animate-shot-right { transform: translate(8rem, -12rem) scale(0.8); }

        .animate-shot-saved-left { transform: translate(-9rem, -8rem) rotate(-45deg) scale(0.8); }
        .animate-shot-saved-middle { transform: translateY(-9rem) rotate(20deg) scale(0.8); }
        .animate-shot-saved-right { transform: translate(9rem, -8rem) rotate(45deg) scale(0.8); }
        
        .animate-keeper-left { transform: translateX(-8rem); }
        .animate-keeper-right { transform: translateX(8rem); }
        .animate-keeper-middle { /* No movement for middle */ }
      `}</style>
      <div className="screen-header bg-black/50 relative z-10">
        <h2 className="text-2xl font-bold">{t('match.penalty.headerVs', { home: user.displayName, away: opponentName })}</h2>
        <div className="text-2xl font-mono">
            <span className="text-yellow-400">{playerScore}</span> - {aiScore}
        </div>
      </div>
      <div className="screen-content flex flex-col items-center justify-between p-4 relative z-10">
        <div className="text-center min-h-[6rem]">
          <p className="text-lg">{t('match.penalty.roundLabel', { round: Math.min(5, round) })}{round > 5 ? t('match.penalty.suddenDeath') : ''}</p>
          <p className="text-4xl font-bold text-yellow-400 drop-shadow-lg">{myRoleIsShooter ? t('match.penalty.shooting') : t('match.penalty.catching')}</p>
          <p className="text-muted-foreground min-h-[1.5rem]">{message}</p>
        </div>
        <div className="w-full flex-1 relative flex flex-col justify-end">
           <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[20rem] h-[10rem]">
                <svg viewBox="0 0 160 80" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
                    <path d="M 0 80 L 0 5 L 160 5 L 160 80" fill="none" stroke="white" strokeWidth="4" />
                </svg>
                {/* Keeper */}
                <div className={cn("absolute bottom-0 left-1/2 -translate-x-1/2 z-10", keeperAnimation)}>
                    <PlayerFigure isHost={!myRoleIsShooter} isKeeper={true} isHighlighted={!myRoleIsShooter} />
                </div>
            </div>

            {/* Shooter */}
            <div className="relative z-20 mx-auto">
                <PlayerFigure isHost={myRoleIsShooter} isHighlighted={myRoleIsShooter} />
            </div>
            
            {/* Ball */}
            <div className={cn("ball-container absolute z-30 bottom-[1.5rem] left-1/2 -ml-2", shotAnimation)}>
                <Dribbble className={cn("w-4 h-4", isSaved ? "text-red-500" : "text-white")} />
            </div>

          {status === 'round_end' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 animate-in fade-in">
              {roundResultText && (
                <h3 className={cn("text-6xl font-bold", roundResultText === t('match.penalty.goal') ? 'text-green-400' : 'text-red-400' )}>
                  {roundResultText}
                </h3>
              )}
              <p className="text-7xl font-black mt-4">
                <span className="text-yellow-400">{playerScore}</span> : {aiScore}
              </p>
            </div>
          )}
          
          {status === 'finished' && finalResult && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/70 animate-in fade-in">
                <h3 className={cn("text-8xl font-black drop-shadow-lg", resultColors[finalResult])}>
                    {finalResult === 'win' ? t('match.penalty.win') : finalResult === 'lose' ? t('match.penalty.lose') : t('match.penalty.draw')}
                </h3>
            </div>
          )}
        </div>
        <div className="w-full max-w-md pt-4">
          {status === 'playing' && !isProcessing ? (
            <div className="grid grid-cols-3 gap-4">
              <Button className="h-24 text-xl btn-game" onClick={() => handlePlayerChoice('left')}>{t('match.penalty.directionLeft')}</Button>
              <Button className="h-24 text-xl btn-game" onClick={() => handlePlayerChoice('middle')}>{t('match.penalty.directionMiddle')}</Button>
              <Button className="h-24 text-xl btn-game" onClick={() => handlePlayerChoice('right')}>{t('match.penalty.directionRight')}</Button>
            </div>
          ) : (
            <div className="text-center p-4 bg-white/10 rounded-lg min-h-[112px] flex items-center justify-center">
              <p className="text-lg animate-pulse">
                {status === 'finished' ? t('match.penalty.gameOverShort') : isProcessing ? '...' : t('match.penalty.waitingForAction')}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
