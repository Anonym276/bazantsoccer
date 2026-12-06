"use client";

import type { PlayerData, User, GoalkeeperStats } from '@/lib/definitions';
import { useState, useEffect, useRef, useCallback } from 'react';
import { Button } from './ui/button';
import { useToast } from '@/hooks/use-toast';
import { Dribbble, Heart, Shield } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFirestore } from '@/firebase';
import { doc, runTransaction } from 'firebase/firestore';
import { Progress } from './ui/progress';
import { useAudio } from './audio-provider';
import confetti from 'canvas-confetti';
import { useLanguage } from '@/lib/i18n-context';

interface GoalkeeperGameProps {
  playerData: PlayerData;
  user: User;
  onGameEnd: () => void;
  setIsLoading: (loading: boolean) => void;
}

const choices: ('left' | 'middle' | 'right')[] = ['left', 'middle', 'right'];

const GoalkeeperGlove = ({ side }: { side: 'left' | 'right' }) => (
    <div className="w-[8rem] h-[11rem] text-white">
        <svg viewBox="0 0 100 100" className={cn("fill-current", side === 'left' && "transform -scale-x-100")}>
            <path d="M 80 60 C 80 40 70 30 50 30 C 30 30 20 40 20 60 C 20 80 30 90 50 90 C 70 90 80 80 80 60 Z" />
            <rect x="45" y="90" width="10" height="10" />
        </svg>
    </div>
);


export default function GoalkeeperGame({ playerData, user, onGameEnd, setIsLoading }: GoalkeeperGameProps) {
  const [lives, setLives] = useState(3);
  const [score, setScore] = useState(0);
  const [gameState, setGameState] = useState<'ready' | 'playing' | 'result' | 'gameOver'>('ready');
  const [reactionTime, setReactionTime] = useState(1200); // Start with 1.2s
  const [resultText, setResultText] = useState('');
  
  // Animation states
  const [shotTarget, setShotTarget] = useState<'left' | 'middle' | 'right' | null>(null);
  const [keeperAnim, setKeeperAnim] = useState('');
  const [shooterAnim, setShooterAnim] = useState('');
  const [isSaved, setIsSaved] = useState(false);
  const [isShooting, setIsShooting] = useState(false);
  
  // Timer states
  const [reactionTimer, setReactionTimer] = useState<NodeJS.Timeout | null>(null);
  const [timerProgress, setTimerProgress] = useState(100);

  const { toast } = useToast();
  const { t } = useLanguage();
  const firestore = useFirestore();
  const scoreSaveInProgress = useRef(false);
  const { playSoundEffect, playGoalkeeperMusic, stopGoalkeeperMusic } = useAudio();

  useEffect(() => {
    playGoalkeeperMusic();
    return () => {
      stopGoalkeeperMusic();
    };
  }, [playGoalkeeperMusic, stopGoalkeeperMusic]);

  const resetGame = () => {
      setLives(3);
      setScore(0);
      setReactionTime(1200);
      setResultText('');
      setShotTarget(null);
      setKeeperAnim('');
      setShooterAnim('');
      setIsSaved(false);
      setIsShooting(false);
      setGameState('ready');
      scoreSaveInProgress.current = false;
      playGoalkeeperMusic();
  }

  const handlePlayerChoice = useCallback((playerChoice: 'left' | 'middle' | 'right') => {
    if (reactionTimer) clearTimeout(reactionTimer);
    setReactionTimer(null);

    // Animate keeper dive
    if (playerChoice === 'left') setKeeperAnim('animate-dive-left');
    else if (playerChoice === 'right') setKeeperAnim('animate-dive-right');

    const shot = shotTarget; // The target that was set when the shot was initiated
    if (!shot) return;
    
    setGameState('result');
    
    if (playerChoice === shot) {
      setResultText(t('match.penalty.caught'));
      setIsSaved(true);
      setScore(prev => prev + 1);
      playSoundEffect('catch');
      // Decrease reaction time on success, but not too fast, and with a minimum
      setReactionTime(prev => Math.max(500, prev - 70));
    } else {
      setResultText(t('match.arcade.goal'));
      setIsSaved(false);
      setLives(prev => prev - 1);
      playSoundEffect('crowd');
    }
  }, [reactionTimer, shotTarget, playSoundEffect, t]);

  // This effect reliably triggers a game over when lives hit 0.
  useEffect(() => {
    if (lives <= 0 && gameState !== 'gameOver') {
        stopGoalkeeperMusic();
        setGameState('gameOver');
    }
  }, [lives, gameState, stopGoalkeeperMusic]);

  // Main Game Loop and State Transitions
  useEffect(() => {
    let mainTimer: NodeJS.Timeout | null = null;
    let progressInterval: any = null;
    
    if (gameState === 'ready') {
      mainTimer = setTimeout(() => {
        setIsShooting(true); // Start opponent animation
        const shotTimer = setTimeout(() => {
            setGameState('playing');
        }, 500); // Opponent "winds up"
        return () => clearTimeout(shotTimer);
      }, 2000); // 2s before the first shot
    } else if (gameState === 'playing' && isShooting) {
      const target = choices[Math.floor(Math.random() * choices.length)];
      setShotTarget(target);
      setShooterAnim(`animate-shoot-${target}`);
      playSoundEffect('kick');
      setTimerProgress(100);

      const newReactionTimer = setTimeout(() => {
        setGameState('result');
        setResultText(t('match.arcade.goal'));
        setIsSaved(false);
        setLives(prev => prev - 1);
        playSoundEffect('crowd');
      }, reactionTime);
      setReactionTimer(newReactionTimer);

      progressInterval = setInterval(() => {
         setTimerProgress(p => p > 0 ? p - 100 / (reactionTime / 100) : 0);
      }, 100);
    } else if (gameState === 'result') {
       mainTimer = setTimeout(() => {
            // Only transition back to 'ready' if the game isn't already over
            if (gameState === 'result') {
                 setIsShooting(false);
                 setShotTarget(null);
                 setIsSaved(false);
                 setKeeperAnim('');
                 setShooterAnim('');
                 setTimerProgress(100);
                 setGameState('ready');
            }
       }, 2000);
    } else if (gameState === 'gameOver') {
        if (firestore && user && !scoreSaveInProgress.current) {
            scoreSaveInProgress.current = true; // Prevent re-entry

            const playerDocRef = doc(firestore, 'users', user.id);
            runTransaction(firestore, async (transaction) => {
              const playerDoc = await transaction.get(playerDocRef);
              if (!playerDoc.exists()) {
                throw "Player document not found";
              }
              const oldData = playerDoc.data() as PlayerData;
              const oldGoalkeeperStats = oldData.stats?.goalkeeperStats || { highestScore: 0, totalSaves: 0, gamesPlayed: 0 };
              
              const newStats: GoalkeeperStats = {
                  highestScore: Math.max(oldGoalkeeperStats.highestScore, score),
                  totalSaves: oldGoalkeeperStats.totalSaves + score,
                  gamesPlayed: oldGoalkeeperStats.gamesPlayed + 1,
              };

              const newFullStats = { ...oldData.stats, goalkeeperStats: newStats };
              transaction.update(playerDocRef, { stats: newFullStats });
            }).then(() => {
                toast({
                    title: t('match.arcade.gameOverTitle'),
                    description: t('match.arcade.yourScoreSaves', { score }),
                    duration: 4000
                });
                if (score > (playerData.stats?.goalkeeperStats?.highestScore || 0)) {
                    confetti({
                        particleCount: 150,
                        spread: 70,
                        origin: { y: 0.6 },
                        colors: ['#22c55e', '#ffffff', '#fbbf24']
                    });
                }
            }).catch(err => {
                console.error("Failed to save goalkeeper stats", err);
                toast({
                    variant: "destructive",
                    title: t('match.arcade.savingErrorTitle'),
                    description: t('match.arcade.failedToSaveScore'),
                    duration: 4000
                });
            });
        }
    }
    
    return () => {
        if (mainTimer) clearTimeout(mainTimer);
        if (progressInterval) clearInterval(progressInterval);
        if (reactionTimer) clearTimeout(reactionTimer);
    };

  }, [gameState, isShooting, reactionTime, firestore, score, toast, user, lives, playSoundEffect, t]);


  // Attach keydown listener for keyboard controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
        if(gameState !== 'playing') return;
        if(e.key === 'ArrowLeft') handlePlayerChoice('left');
        if(e.key === 'ArrowDown' || e.key === ' ') handlePlayerChoice('middle');
        if(e.key === 'ArrowRight') handlePlayerChoice('right');
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [gameState, handlePlayerChoice]);

  let shotAnimClass = '';
  if (shotTarget) {
      shotAnimClass = isSaved ? `animate-save-${shotTarget}` : `animate-goal-${shotTarget}`;
  }
  
  return (
    <div className="screen bg-green-900 text-white flex flex-col overflow-hidden">
        <style jsx>{`
            .goalkeeper-pov {
                perspective: 50rem;
            }
            .field {
                transform-style: preserve-3d;
                transform: rotateX(55deg) translateY(-15%);
            }
            .ball-container {
                transform-style: preserve-3d;
                animation-fill-mode: forwards;
                animation-timing-function: ease-out;
            }
            @keyframes goal-left { from { transform: scale(0.3); } to { transform: translate(-9.375rem, 21.875rem) translateZ(18.75rem) scale(3); opacity: 0; } }
            @keyframes goal-middle { from { transform: scale(0.3); } to { transform: translate(0, 23.75rem) translateZ(20rem) scale(3.2); opacity: 0; } }
            @keyframes goal-right { from { transform: scale(0.3); } to { transform: translate(9.375rem, 21.875rem) translateZ(18.75rem) scale(3); opacity: 0; } }

            @keyframes save-left { from { transform: scale(0.3); } 70% { transform: translate(-5.625rem, 18.75rem) translateZ(2.5rem) scale(1); } to { transform: translate(-5rem, 17.5rem) translateZ(3.125rem) scale(0.9) rotate(70deg); } }
            @keyframes save-middle { from { transform: scale(0.3); } 70% { transform: translate(0, 20rem) translateZ(1.875rem) scale(1); } to { transform: translate(0, 18.75rem) translateZ(2.5rem) scale(0.9) rotate(-30deg); } }
            @keyframes save-right { from { transform: scale(0.3); } 70% { transform: translate(5.625rem, 18.75rem) translateZ(2.5rem) scale(1); } to { transform: translate(5rem, 17.5rem) translateZ(3.125rem) scale(0.9) rotate(-70deg); } }

            .animate-goal-left { animation-name: goal-left; animation-duration: 1.5s; }
            .animate-goal-middle { animation-name: goal-middle; animation-duration: 1.5s; }
            .animate-goal-right { animation-name: goal-right; animation-duration: 1.5s; }
            
            .animate-save-left { animation-name: save-left; animation-duration: 0.8s; }
            .animate-save-middle { animation-name: save-middle; animation-duration: 0.8s; }
            .animate-save-right { animation-name: save-right; animation-duration: 0.8s; }

            .shooter-figure {
                animation-duration: 0.3s;
                animation-timing-function: ease-out;
            }
            @keyframes shoot-left { 50% { transform: scale(1.05) translateX(-0.5rem); } }
            @keyframes shoot-right { 50% { transform: scale(1.05) translateX(0.5rem); } }
            @keyframes shoot-middle { 50% { transform: scale(1.05); } }
            .animate-shoot-left { animation-name: shoot-left; }
            .animate-shoot-right { animation-name: shoot-right; }
            .animate-shoot-middle { animation-name: shoot-middle; }


            @keyframes dive-left { to { transform: translateX(-5rem) rotate(-10deg); } }
            @keyframes dive-right { to { transform: translateX(5rem) rotate(10deg); } }
            .animate-dive-left { animation: dive-left 0.2s ease-out forwards; }
            .animate-dive-right { animation: dive-right 0.2s ease-out forwards; }
        `}</style>

      <div className="p-4 flex justify-between items-center bg-black/30 z-20">
        <div className="flex items-center gap-2">
            <Shield className="h-6 w-6 text-blue-400"/>
            <span className="text-2xl font-bold">{score}</span>
        </div>
        <div className="flex items-center gap-2">
            {Array.from({length: 3}).map((_, i) => (
                <Heart key={i} className={cn("h-6 w-6", i < lives ? 'text-red-500 fill-current' : 'text-white/30')}/>
            ))}
        </div>
      </div>

      <div className="flex-1 flex flex-col items-center justify-end overflow-hidden goalkeeper-pov p-4 relative">
        {/* Grass Background */}
        <div className="absolute inset-0 z-0 bg-[#1a472a]"></div>

        {/* Field and Goal */}
        <div className="absolute inset-0 field flex items-center justify-center z-10">
            <div className="relative w-full h-full">
                 {/* Shooter */}
                 <div className={cn("absolute bottom-[120%] left-1/2 -translate-x-1/2 w-8 h-12 bg-red-600 rounded-t-full flex items-center justify-center shooter-figure", isShooting && shooterAnim)}>
                    <div className="w-4 h-4 rounded-full bg-white/50 mt-1"></div>
                 </div>

                 {/* Ball */}
                 <div className={cn("absolute bottom-[100%] left-1/2 -translate-x-1/2 w-8 h-8", shotAnimClass && 'ball-container ' + shotAnimClass)}>
                    <Dribbble className={cn("w-full h-full", isSaved ? "text-red-500" : "text-white")} />
                </div>
            </div>
        </div>

        {/* Keeper's Hands */}
        <div className={cn("absolute bottom-0 left-1/2 -translate-x-1/2 flex items-end justify-center w-[9.375rem]", keeperAnim)}>
          <GoalkeeperGlove side="left" />
          <GoalkeeperGlove side="right" />
        </div>

        {/* Result text */}
        {gameState === 'result' && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50 z-30 animate-in fade-in">
                <h2 className={cn("text-8xl font-black drop-shadow-lg", isSaved ? 'text-green-400' : 'text-red-500')}>
                    {resultText}
                </h2>
            </div>
        )}
        
        {gameState === 'gameOver' && (
             <div className="absolute inset-0 flex items-center justify-center bg-black/80 z-30 animate-in fade-in">
                <div className="text-center">
                    <h2 className="text-8xl font-black drop-shadow-lg">{t('match.arcade.gameOverHeading')}</h2>
                    <p className="text-3xl mt-4">{t('match.arcade.yourScoreSimple', { score })}</p>
                    <div className="flex gap-4 mt-8">
                        <Button className="btn-game" onClick={resetGame}>{t('match.arcade.playAgain')}</Button>
                        <Button variant="secondary" className="btn-game" onClick={onGameEnd}>{t('match.arcade.home')}</Button>
                    </div>
                </div>
            </div>
        )}
      </div>

      {/* UI Controls */}
       <div className="p-4 bg-black/30 z-20">
            {gameState === 'playing' ? (
                <>
                <Progress value={timerProgress} className="w-full h-2 mb-2" />
                <div className="grid grid-cols-3 gap-4">
                    <Button className="h-24 text-xl btn-game" onClick={() => handlePlayerChoice('left')}>{t('match.penalty.directionLeft')}</Button>
                    <Button className="h-24 text-xl btn-game" onClick={() => handlePlayerChoice('middle')}>{t('match.penalty.directionMiddle')}</Button>
                    <Button className="h-24 text-xl btn-game" onClick={() => handlePlayerChoice('right')}>{t('match.penalty.directionRight')}</Button>
                </div>
                </>
            ) : (
                <div className="text-center p-4 rounded-lg min-h-[112px] flex items-center justify-center">
                  <p className="text-lg animate-pulse">
                     {gameState === 'ready' && t('match.arcade.getReady')}
                     {gameState === 'result' && t('match.arcade.nextShot')}
                     {gameState === 'gameOver' && t('match.arcade.savingScore')}
                  </p>
                </div>
            )}
        </div>
    </div>
  );
}
    