  "use client";

import type { LiveMatch, PlayerData, GameConfig } from '@/lib/definitions';
import { TACTICS_OPTIONS } from '@/lib/definitions';
import { useState, useEffect, useRef, useCallback } from 'react';
import { Brain } from 'lucide-react';
import Image from 'next/image';
import { PlaceHolderImages } from '@/lib/placeholder-images';
import { useFirestore, FirestorePermissionError, errorEmitter, safeStringify } from '@/firebase';
import { doc, setDoc, deleteDoc, getDoc, updateDoc, runTransaction } from 'firebase/firestore';
import { calculateSquadRating, calculateWinProbability } from '@/lib/game-logic';
import { Button } from './ui/button';
import { useToast } from '@/hooks/use-toast';
import LoadingOverlay from './loading-overlay';
import { useAudio } from './audio-provider';
import { useLanguage } from '@/lib/i18n-context';

// ... (comments for goals and chances)

const MultiplayerPenalty = ({ match, userId, onComplete }: { match: LiveMatch, userId: string, onComplete: (won: boolean) => void }) => {
    const { t } = useLanguage();
    const [result, setResult] = useState<string | null>(null);
    const isShooter = userId === match.penaltyTaker;

    const handleAction = (choice: 'left' | 'middle' | 'right') => {
        const outcomes = [t('match.penalty.goal'), t('match.penalty.caught')];
        const outcome = outcomes[Math.floor(Math.random() * outcomes.length)];
        setResult(outcome);
        setTimeout(() => {
            onComplete(outcome === t('match.penalty.goal'));
        }, 2000);
    };

    return (
        <div className="absolute inset-0 bg-black/90 flex flex-col items-center justify-center z-50">
            <h2 className="text-3xl font-bold mb-4">{isShooter ? t('match.penalty.shootingPenalty') : t('match.penalty.catchingPenalty')}</h2>
            {result ? (
                <p className="text-2xl font-bold">{result}</p>
            ) : (
                isShooter ? (
                    <div className="flex gap-4">
                        <Button onClick={() => handleAction('left')}>{t('match.penalty.directionLeft')}</Button>
                        <Button onClick={() => handleAction('middle')}>{t('match.penalty.directionMiddle')}</Button>
                        <Button onClick={() => handleAction('right')}>{t('match.penalty.directionRight')}</Button>
                    </div>
                ) : <p className="text-xl">{t('matchSim.waitingForOpponent')}</p>
            )}
        </div>
    );
};


import PenaltyAnimation from './PenaltyAnimation';

interface LiveMatchSimulationProps {
    match: LiveMatch;
    userId: string;
    onMatchComplete: () => void;
    playerData: PlayerData;
    gameConfig: GameConfig;
}

export default function LiveMatchSimulation({
  match: initialMatch,
  userId,
  onMatchComplete,
  playerData,
  gameConfig,
}: LiveMatchSimulationProps) {
  const [match, setMatch] = useState<LiveMatch>(initialMatch);
  const [isProcessing, setIsProcessing] = useState(false); // New state for processing
  const [result, setResult] = useState<{ status: 'win' | 'loss' | 'draw'; text: string; details: string; } | null>(null);
  const [penaltyEvent, setPenaltyEvent] = useState<boolean>(false);
  
  const firestore = useFirestore();
  const { toast } = useToast();
  const { playSoundEffect } = useAudio();
  const { t } = useLanguage();
  
  const isHost = userId === initialMatch.hostId;
  const matchRef = firestore && initialMatch.id ? doc(firestore, 'matches', initialMatch.id) : null;
  
  useEffect(() => {
    if (safeStringify(initialMatch) !== safeStringify(match)) {
        setMatch(initialMatch);
    }
  }, [initialMatch, match]);

  const prevMatchStatusRef = useRef(initialMatch.status);

  useEffect(() => {
    // Play whistle sound when match becomes active (for both players)
    if (initialMatch.status === 'active' && prevMatchStatusRef.current === 'pending') {
        playSoundEffect('whistle');

        // Host specific notification
        if (isHost) {
            toast({
                title: t('matchSim.challengeAcceptedTitle'),
                description: t('matchSim.challengeAcceptedDesc', { name: match.player2.displayName }),
                duration: 5000,
            });
        }
    }

    if (match.penaltyTaker && !penaltyEvent) {
        setPenaltyEvent(true);
    }

    prevMatchStatusRef.current = initialMatch.status; // Update ref for next render
  }, [initialMatch, match, playSoundEffect, penaltyEvent, isHost, toast]);

  // Effect for HOST ONLY to run the simulation timer
  useEffect(() => {
    if (!isHost || match.status !== 'active' || !matchRef || penaltyEvent) {
      return;
    }
    
    let winChance = calculateWinProbability(match.player1.rating, match.player2.rating);

    const simulationInterval = setInterval(() => {
      getDoc(matchRef).then(docSnap => {
          if (!docSnap.exists()) {
              clearInterval(simulationInterval);
              return;
          }
          const currentMatch = docSnap.data() as LiveMatch;
          
          if (currentMatch.minute >= 90) {
              clearInterval(simulationInterval);
              updateDoc(matchRef, { status: 'finished', minute: 90 });
              return;
          }

          const newMinute = currentMatch.minute + 1;
          const randomEvent = Math.random();

          if (randomEvent < 0.05 && (newMinute === 30 || newMinute === 60)) {
              const shooterId = Math.random() < 0.5 ? match.player1.id : match.player2.id;
              updateDoc(matchRef, { penaltyTaker: shooterId });
              clearInterval(simulationInterval);
              return;
          }
          
          let newCommentary = currentMatch.commentary;
          let newP1Score = currentMatch.player1.score;
          let newP2Score = currentMatch.player2.score;

          if (randomEvent < 0.04) {
            const p1GoalProb = winChance;
            const p2GoalProb = 100 - winChance;
            const totalProb = p1GoalProb + p2GoalProb;

            if (Math.random() * totalProb < p1GoalProb) {
              newP1Score++;
              newCommentary = `${newMinute}' - ${t('matchSim.liveGoalCommentaryP1', { name: match.player1.displayName })}`;
            } else {
              newP2Score++;
              newCommentary = `${newMinute}' - ${t('matchSim.liveGoalCommentaryP2', { name: match.player2.displayName })}`;
            }
          }

          updateDoc(matchRef, {
            minute: newMinute,
            'player1.score': newP1Score,
            'player2.score': newP2Score,
            commentary: newCommentary,
          });
      });
    }, 275); 

    return () => clearInterval(simulationInterval);
  }, [isHost, match.status, matchRef, penaltyEvent, match.player1.id, match.player1.rating, match.player2.id, match.player2.rating]);

  const handlePenaltyComplete = async (won: boolean) => {
    if (isHost && matchRef) {
        let winChance = calculateWinProbability(match.player1.rating, match.player2.rating);
        winChance = Math.max(0, Math.min(100, winChance + (won ? 10 : -10)));
        // This is a simplified way to adjust win chance. A better way would be to store it in Firestore.
        toast({ title: t('matchSim.penaltyResolvedTitle'), description: t('matchSim.winChanceChangedGeneric') });
        await updateDoc(matchRef, { penaltyTaker: null });
    }
    setPenaltyEvent(false);
  };

  const handleAcceptChallenge = async () => { // New function
    if (!matchRef) return;
    setIsProcessing(true);
    try {
        await updateDoc(matchRef, { status: 'active', startTime: Date.now() });
    } catch (error) {
        console.error("Error accepting live match challenge:", error);
        toast({ variant: 'destructive', title: t('common.error'), description: t('match.penalty.failedToAccept') });
    } finally {
        setIsProcessing(false);
    }
  };

  const handleCancelMatch = async () => { // New function
    if (!matchRef) return;
    toast({ title: t('match.penalty.challengeCancelled'), description: t('match.penalty.returningToMenu') });
    try {
      await deleteDoc(matchRef);
    } catch(e) { console.error("Failed to cancel live match", e); }
    onMatchComplete();
  };
  
  if (!match || !match.id || !match.player1 || !match.player2) {
    return <LoadingOverlay />;
  }

  // Conditional rendering for pending match state
  if (match.status === 'pending' && !isHost) {
    console.log("LiveMatchSimulation: Rendering pending UI for challenged player.");
      return (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/90 p-4 text-white">
              <div className="text-center">
                  <h2 className="text-3xl font-bold mb-4">{t('matchSim.challengeFromName', { name: match.player1.displayName })}</h2>
                  <div className="space-x-4">
                      <Button size="lg" className="btn-game" onClick={handleAcceptChallenge} disabled={isProcessing}>
                          {isProcessing ? t('match.penalty.accepting') : t('match.penalty.accept')}
                      </Button>
                      <Button size="lg" variant="destructive" className="btn-game" onClick={handleCancelMatch} disabled={isProcessing}>
                          {t('friends.decline')}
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
            <h2 className="text-3xl font-bold mb-4 animate-pulse">{t('matchSim.waitingForAcceptGeneric')}</h2>
            <Button variant="destructive" className="w-full mt-4" onClick={handleCancelMatch}>
              {t('matchSim.cancelChallenge')}
            </Button>
          </div>
        </div>
      )
  }

  if (penaltyEvent) {
    return <PenaltyAnimation isShooting={userId === match.penaltyTaker} onComplete={handlePenaltyComplete} />;
  }
  
  return (
    <div className="match-simulation-screen w-full h-full relative flex flex-col">
      {match.status === 'finished' && result && (
        <div className="match-result-overlay">
          {/* ... Result display ... */}
        </div>
      )}

      <div className="absolute inset-0 z-0">
        <Image src="/match_field.png" alt="Football Field" layout="fill" objectFit="cover" />
      </div>

      {/* Scoreboard */}
      <div className="relative z-10 p-4 flex justify-between items-center text-white text-3xl font-bold bg-black/50">
        <span>{match.player1.displayName} {match.player1.score}</span>
        <span>{match.minute}'</span>
        <span>{match.player2.score} {match.player2.displayName}</span>
      </div>

      {/* Commentary */}
      <div className="relative z-10 p-2 text-white bg-black/40 text-center text-lg">
        {match.commentary}
      </div>
      
      {/* Tactics Display for Host */} 
      {isHost && (
          <div className="relative z-10 p-2 text-white bg-black/40 text-center text-sm flex items-center justify-center gap-2">
              <Brain className="h-4 w-4" />
              {t('matchSim.tacticsLabel')} {TACTICS_OPTIONS.find(opt => opt.id === match.player1.tactics)?.name || t('matchSim.notSet')}
          </div>
      )}

      {/* Loading or Waiting for Guest */}
      {!isHost && match.status === 'pending' && (
        <LoadingOverlay minimal={true} />
      )}

      {/* Conditional Rendering for match in progress */}
      {match.status === 'active' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center">
              {/* Additional match elements could go here, e.g., animations of players */}
              <p className="text-white text-xl">{t('matchSim.matchInProgress')}</p>
          </div>
      )}

      <Button
          onClick={() => {
              if (match.status === 'finished') {
                  onMatchComplete();
              } else {
                  // Implement a way for host to force end match or guest to leave
                  toast({ title: t('matchSim.matchInProgressTitle'), description: t('matchSim.cannotLeaveBeforeEnd') });
              }
          }}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20"
      >
          {match.status === 'finished' ? t('match.headSoccer.backToMenu') : t('match.headSoccer.leaveMatch')}
      </Button>
    </div>
  );
}
