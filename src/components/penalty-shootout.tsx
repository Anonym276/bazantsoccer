'use client';

import type { PenaltyShootoutMatch, PenaltyChoice } from '@/lib/definitions';
import { useState, useEffect } from 'react';
import { useFirestore } from '@/firebase';
import { doc, updateDoc, deleteDoc } from 'firebase/firestore';
import { Button } from './ui/button';
import { useToast } from '@/hooks/use-toast';
import { Dribbble } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAudio } from './audio-provider';
import confetti from 'canvas-confetti';
import { useLanguage } from '@/lib/i18n-context';

const PlayerFigure = ({
  isHost,
  className,
  isKeeper,
  isHighlighted,
}: {
  isHost: boolean;
  className?: string;
  isKeeper?: boolean;
  isHighlighted?: boolean;
}) => (
  <div className={cn("relative w-[2.5rem] h-[3.75rem]", className)}>
    <div
      className={cn(
        'rounded-t-full flex flex-col items-center pt-2 transition-transform duration-300 relative w-full h-full border-4',
        isHighlighted ? "border-yellow-400" : "border-transparent",
        isHost ? 'bg-blue-600' : 'bg-red-600'
      )}
    >
      <div className="w-[1rem] h-[1rem] rounded-full bg-white/50"></div>
      <span className="font-bold text-white text-md mt-1">{isHost ? 1 : 2}</span>
    </div>
  </div>
);



export default function PenaltyShootout({
  match: initialMatch,
  userId,
  onMatchComplete,
}: {
  match: PenaltyShootoutMatch;
  userId: string;
  onMatchComplete: () => void;
}) {
  const [match, setMatch] = useState<PenaltyShootoutMatch>(initialMatch);
  const [isProcessing, setIsProcessing] = useState(false);
  const [shotAnimation, setShotAnimation] = useState<string | null>(null);
  const [keeperAnimation, setKeeperAnimation] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [finalResult, setFinalResult] = useState<'win' | 'lose' | 'draw' | null>(null);

  const firestore = useFirestore();
  const { toast } = useToast();
  const { playSoundEffect, playPenaltyMusic, stopPenaltyMusic } = useAudio();
  const { t } = useLanguage();

  const isHost = userId === initialMatch.host.id;
  const matchRef = firestore && initialMatch.id ? doc(firestore, 'penalty_shootouts', initialMatch.id) : null;
  
  useEffect(() => {
    if (initialMatch.status === 'playing') {
      playPenaltyMusic();
    }
    return () => {
      stopPenaltyMusic();
    };
  }, [initialMatch.status, playPenaltyMusic, stopPenaltyMusic]);

  useEffect(() => {
    const prevMatch = match;
    setMatch(initialMatch);

    // If starting a new turn/round, whistle
    if (prevMatch.round !== initialMatch.round || (prevMatch.turn !== initialMatch.turn && initialMatch.status === 'playing')) {
        if(initialMatch.host.choice === null && initialMatch.guest.choice === null) {
            playSoundEffect('whistle');
        }
    }
    
    if(initialMatch.status === 'playing' && (isHost ? initialMatch.host.choice : initialMatch.guest.choice) === null && isProcessing) {
      setIsProcessing(false);
    } 

    const shooterIsHostNow = initialMatch.turn === 'host';
    const shooterChoice = shooterIsHostNow ? initialMatch.host.choice : initialMatch.guest.choice;
    const keeperChoice = shooterIsHostNow ? initialMatch.guest.choice : initialMatch.host.choice;

    // This block triggers the animations when both choices are made
    if (initialMatch.status === 'playing' && shooterChoice && keeperChoice && !shotAnimation) {
        const isGoal = shooterChoice !== keeperChoice;
        let shotAnimClass = isGoal ? `animate-shot-${shooterChoice}` : `animate-shot-saved-${shooterChoice}`;

        if (!isGoal) {
          setIsSaved(true);
        }
        
        setShotAnimation(shotAnimClass);
        setKeeperAnimation(`animate-keeper-${keeperChoice}`);
        
        setTimeout(() => {
          if (isGoal) {
            const shooterIsMe = (isHost && shooterIsHostNow) || (!isHost && !shooterIsHostNow);
            playSoundEffect(shooterIsMe ? 'horn' : 'crowd');
          }
        }, 500); // Show result after animation starts
    }

    // This block resets the animations for a new round
    if (initialMatch.status === 'playing' && !shooterChoice && !keeperChoice && shotAnimation) {
        setShotAnimation(null);
        setKeeperAnimation(null);
        setIsSaved(false);
    }

    if (initialMatch.status === 'finished' && !finalResult) {
        const myScore = isHost ? initialMatch.host.score : initialMatch.guest.score;
        const theirScore = isHost ? initialMatch.guest.score : initialMatch.host.score;
        if (myScore > theirScore) {
            setFinalResult('win');
            confetti({
                particleCount: 150,
                spread: 70,
                origin: { y: 0.6 },
                colors: ['#22c55e', '#ffffff', '#fbbf24']
            });
        }
        else if (myScore < theirScore) setFinalResult('lose');
        else setFinalResult('draw');
    }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMatch, isHost, isProcessing, shotAnimation, playSoundEffect]);
  
  const handleAcceptChallenge = async () => {
      if (!matchRef) return;
      setIsProcessing(true);
      try {
          await updateDoc(matchRef, { status: 'playing', message: t('match.penalty.gameStartingHostFirst') });
      } catch (error) {
          console.error("Error accepting challenge:", error);
          toast({ variant: 'destructive', title: t('friends.genericError'), description: t('match.penalty.failedToAccept') });
          setIsProcessing(false);
      }
  };

  const handleCancelMatch = async () => {
    if (!matchRef) return;
    toast({ title: t('match.penalty.challengeCancelled'), description: t('match.penalty.returningToMenu') });
    try {
      await deleteDoc(matchRef);
    } catch(e) { console.error("Failed to cancel match", e); }
    onMatchComplete();
  };

  const handleChoice = async (choice: PenaltyChoice) => {
    if (!matchRef || isProcessing || match.status !== 'playing' || (isHost ? match.host.choice : match.guest.choice)) return;

    setIsProcessing(true);

    const choiceField = isHost ? 'host.choice' : 'guest.choice';
    try {
        await updateDoc(matchRef, { [choiceField]: choice, message: t('match.penalty.playerMadeChoice', { name: isHost ? match.host.displayName : match.guest.displayName }) });
    } catch(e) { 
        console.error("Failed to make a choice", e); 
        setIsProcessing(false);
    }
  }
  
  // This effect is for the HOST only, to process the round result
  useEffect(() => {
    // Only the host should process the logic to avoid race conditions
    if (!isHost || match.status !== 'playing' || !match.host.choice || !match.guest.choice) {
        return;
    }

    const processRound = async () => {
        if (!matchRef) return;
        
        // This timeout gives players time to see the animation
        const processTimeout = setTimeout(async () => {
            let newHostScore = match.host.score;
            let newGuestScore = match.guest.score;
            let roundMessage = '';
            
            const shooterIsHost = match.turn === 'host';
            const shooterChoice = shooterIsHost ? match.host.choice : match.guest.choice;
            const keeperChoice = shooterIsHost ? match.guest.choice : match.host.choice;

            const isGoal = shooterChoice !== keeperChoice;
            if(isGoal) {
                if(shooterIsHost) newHostScore++;
                else newGuestScore++;
            }
            roundMessage = isGoal ? t('match.penalty.goal') : t('match.penalty.caught');

            const nextTurn = match.turn === 'host' ? 'guest' : 'host';
            const newRound = nextTurn === 'host' ? match.round + 1 : match.round;

            let newStatus: PenaltyShootoutMatch['status'] = 'playing';
            let finalMessage = t('match.penalty.roundTurn', { round: newRound, name: nextTurn === 'host' ? match.host.displayName : match.guest.displayName });

            const remainingHostShots = 5 - (shooterIsHost ? newRound -1 : newRound -1);
            const remainingGuestShots = 5 - (!shooterIsHost ? newRound : newRound -1);

            if (newRound > 5 && newHostScore !== newGuestScore) {
                 newStatus = 'finished';
                 finalMessage = t('match.penalty.gameOverWinner', { name: newHostScore > newGuestScore ? match.host.displayName : match.guest.displayName });
            } else if (newRound <= 5) {
                 if (newHostScore > newGuestScore + remainingGuestShots) {
                     newStatus = 'finished';
                     finalMessage = t('match.penalty.gameOverWinner', { name: match.host.displayName });
                 } else if (newGuestScore > newHostScore + remainingHostShots) {
                     newStatus = 'finished';
                     finalMessage = t('match.penalty.gameOverWinner', { name: match.guest.displayName });
                 }
            }

            if (newRound > 5 && newHostScore === newGuestScore && newStatus !== 'finished' && nextTurn === 'host') {
                 finalMessage = t('match.penalty.suddenDeathContinues');
            }

            // Show the result message briefly
            await updateDoc(matchRef, { status: 'round_end', message: roundMessage, 'host.score': newHostScore, 'guest.score': newGuestScore });

            // After a delay, move to the next round or finish the game
            setTimeout(async () => {
                if (newStatus === 'finished') {
                    await updateDoc(matchRef, { status: 'finished', message: finalMessage, 'host.score': newHostScore, 'guest.score': newGuestScore });
                    // Give time for players to see the final message
                    setTimeout(() => {
                       onMatchComplete();
                       // Host cleans up the match document
                       if (isHost && matchRef) deleteDoc(matchRef);
                    }, 4000);
                } else {
                    // Reset for next round
                    await updateDoc(matchRef, {
                        status: 'playing',
                        turn: nextTurn,
                        round: newRound,
                        'host.choice': null,
                        'guest.choice': null,
                        'host.score': newHostScore,
                        'guest.score': newGuestScore,
                        message: finalMessage
                    });
                }
            }, 2000); // 2 second pause to show round result

        }, 1500); // 1.5 second pause after animation for logic processing

        return () => clearTimeout(processTimeout);
    };

    processRound();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.host.choice, match.guest.choice, isHost]);


  if (match.status === 'pending' && !isHost) {
      return (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/90 p-4 text-white">
              <div className="text-center">
                  <h2 className="text-3xl font-bold mb-4">{match.message}</h2>
                  <div className="space-x-4">
                      <Button size="lg" className="btn-game" onClick={handleAcceptChallenge} disabled={isProcessing}>
                          {isProcessing ? t('match.penalty.accepting') : t('match.penalty.accept')}
                      </Button>
                      <Button size="lg" variant="destructive" className="btn-game" onClick={handleCancelMatch} disabled={isProcessing}>
                          {t('onlinePvp.decline')}
                      </Button>
                  </div>
              </div>
          </div>
      );
  }

  if (match.status === 'pending' && isHost) {
      return (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/90 p-4 text-white">
          <div className="text-center">
            <h2 className="text-3xl font-bold mb-4 animate-pulse">{t('onlinePvp.waitingForAccept', { name: match.guest.displayName })}</h2>
            <Button variant="destructive" className="w-full mt-4" onClick={handleCancelMatch}>
              {t('onlinePvp.cancel')}
            </Button>
          </div>
        </div>
      )
  }

  const myChoice = isHost ? match.host.choice : match.guest.choice;
  const myRoleIsShooter = (isHost && match.turn === 'host') || (!isHost && match.turn === 'guest');

  const resultColors: Record<'win' | 'lose' | 'draw', string> = { win: 'text-green-400', lose: 'text-red-500', draw: 'text-yellow-400' };
  
  return (
    <div className="screen text-white relative">
        {/* Grass Background */}
        <div className="absolute inset-0 z-0 bg-[#1a472a]"></div>
        <div className="absolute inset-0 bg-black/50 z-10"></div>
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
            <h2 className="text-2xl font-bold">{t('match.penalty.headerVs', { home: match.host.displayName, away: match.guest.displayName })}</h2>
            <div className="text-2xl font-mono">
                {isHost ? (
                    <>
                        <span className="text-yellow-400">{match.host.score}</span> - {match.guest.score}
                    </>
                ) : (
                    <>
                        {match.host.score} - <span className="text-yellow-400">{match.guest.score}</span>
                    </>
                )}
            </div>
        </div>
        <div className="screen-content flex flex-col items-center justify-between p-4 relative z-10">
            
            <div className="text-center min-h-[6rem]">
                <p className="text-lg">{t('match.penalty.roundLabel', { round: Math.min(5, match.round) })}{match.round > 5 ? t('match.penalty.suddenDeath') : ''}</p>
                <p className="text-4xl font-bold text-yellow-400 drop-shadow-lg">
                    {myRoleIsShooter ? t('match.penalty.shooting') : t('match.penalty.catching')}
                </p>
                <p className="text-muted-foreground min-h-[1.5rem]">{match.message}</p>
            </div>
            
            <div className="w-full flex-1 relative flex flex-col justify-end">
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[20rem] h-[10rem]">
                    <svg viewBox="0 0 160 80" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
                        <path d="M 0 80 L 0 5 L 160 5 L 160 80" fill="none" stroke="white" strokeWidth="4" />
                    </svg>
                    {/* Goalkeeper */}
                    <div className={cn("absolute bottom-0 left-1/2 -translate-x-1/2 z-10", keeperAnimation)}>
                        <PlayerFigure isHost={match.turn !== 'host'} isKeeper={true} isHighlighted={!myRoleIsShooter}/>
                    </div>
                </div>

                {/* Shooter */}
                <div className="relative z-20 mx-auto">
                     <PlayerFigure isHost={match.turn === 'host'} isHighlighted={myRoleIsShooter} />
                </div>
                
                {/* Ball */}
                <div className={cn("ball-container absolute z-30 bottom-[1.5rem] left-1/2 -ml-2", shotAnimation)}>
                    <Dribbble className={cn("w-4 h-4", isSaved ? "text-red-500" : "text-white")} />
                </div>

                {match.status === 'round_end' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 animate-in fade-in">
                        {match.message && (
                            <h3 className={cn("text-6xl font-bold", match.message === t('match.penalty.goal') ? 'text-green-400' : 'text-red-400' )}>
                                {match.message}
                            </h3>
                        )}
                        <p className="text-7xl font-black mt-4">
                            <span className={isHost ? "text-yellow-400" : ""}>{match.host.score}</span> : <span className={!isHost ? "text-yellow-400" : ""}>{match.guest.score}</span>
                        </p>
                    </div>
                )}
                 
                 {match.status === 'finished' && finalResult && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/70 animate-in fade-in">
                        <h3 className={cn("text-8xl font-black drop-shadow-lg", resultColors[finalResult])}>
                            {finalResult === 'win' ? t('match.penalty.win') : finalResult === 'lose' ? t('match.penalty.lose') : t('match.penalty.draw')}
                        </h3>
                    </div>
                 )}
            </div>

            <div className="w-full max-w-md pt-4">
                {myChoice || match.status !== 'playing' || isProcessing ? (
                     <div className="text-center p-4 bg-white/10 rounded-lg min-h-[112px] flex items-center justify-center">
                        <p className="text-lg animate-pulse">{myChoice ? t('match.penalty.waitingForSecondPlayer') : match.status === 'round_end' ? t('match.penalty.evaluating') : t('match.penalty.gameStarting')}</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-3 gap-4">
                        <Button className="h-24 text-xl btn-game" onClick={() => handleChoice('left')}>{t('match.penalty.directionLeft')}</Button>
                        <Button className="h-24 text-xl btn-game" onClick={() => handleChoice('middle')}>{t('match.penalty.directionMiddle')}</Button>
                        <Button className="h-24 text-xl btn-game" onClick={() => handleChoice('right')}>{t('match.penalty.directionRight')}</Button>
                    </div>
                )}
            </div>
        </div>
    </div>
  );
}
