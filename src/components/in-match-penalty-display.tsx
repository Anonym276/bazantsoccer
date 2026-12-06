import type { InMatchPenaltyState, PenaltyChoice } from "@/lib/definitions";
import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "./ui/button";
import { Dribbble } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAudio } from "./audio-provider";
import { useToast } from "@/hooks/use-toast";
import { getAIPenaltyChoice, simulatePenaltyOutcome } from "@/lib/game-logic";
import { useLanguage } from "@/lib/i18n-context";

interface InMatchPenaltyDisplayProps {
  inMatchPenaltyState: InMatchPenaltyState;
  opponentName: string;
  onPenaltyResolved: (isSuccess: boolean) => void;
}

const PlayerFigure = ({
  isPlayer,
  className,
  isKeeper,
  isHighlighted,
}: {
  isPlayer: boolean;
  className?: string;
  isKeeper?: boolean;
  isHighlighted?: boolean;
}) => (
  <div className={cn("relative w-[2.5rem] h-[3.75rem]", className)}>
    <div
      className={cn(
        "rounded-t-full flex flex-col items-center pt-2 transition-transform duration-300 relative w-full h-full border-4",
        isHighlighted ? "border-yellow-400" : "border-transparent",
        isPlayer ? "bg-blue-600" : "bg-red-600"
      )}
    >
      <div className="w-[1rem] h-[1rem] rounded-full bg-white/50"></div>
      <span className="font-bold text-white text-md mt-1">{isPlayer ? (isKeeper ? '🧤' : '⚽') : (isKeeper ? '🧤' : '⚽')}</span>
    </div>
  </div>
);

export default function InMatchPenaltyDisplay({
  inMatchPenaltyState: initialPenaltyState,
  opponentName,
  onPenaltyResolved,
}: InMatchPenaltyDisplayProps) {
  const [penaltyState, setPenaltyState] = useState(initialPenaltyState);
  const [shotAnimation, setShotAnimation] = useState<string | null>(null);
  const [keeperAnimation, setKeeperAnimation] = useState<string | null>(null);
  const [penaltyOutcomeDisplay, setPenaltyOutcomeDisplay] = useState<
    'goal' | 'saved' | 'miss' | null
  >(null);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const { playSoundEffect } = useAudio();
  const { toast } = useToast();
  const { t } = useLanguage();

  useEffect(() => {
    setPenaltyState(initialPenaltyState);
    if (initialPenaltyState.isActive && !initialPenaltyState.resolved) {
        // Start 15-second timer for player choice
        if (!initialPenaltyState.playerChoice) {
            timeoutRef.current = setTimeout(() => {
                // getAIPenaltyChoice() vrací typ PenaltyChoice ('left' | 'middle' | 'right' | null).
                // V praxi nikdy nevrátí null (viz game-logic.ts), ale TypeScript o tom neví, takže
                // to || '' by na toastu chybu neopravilo — problém byl v `{ choice: autoChoice }`,
                // které jde do t()'s `vars: Record<string, string | number>`. Doplníme fallback zde.
                const autoChoice: 'left' | 'middle' | 'right' = getAIPenaltyChoice() ?? 'middle';

                toast({
                  title: t('match.penalty.timeExpired') || '',
                  description: t('match.penalty.systemChose', { choice: autoChoice }) || '',
                });

                handlePlayerChoice(autoChoice);
            }, 15000);
        }
    } else if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
    }

    // Cleanup on unmount
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, [initialPenaltyState, toast]);

  const handlePlayerChoice = useCallback((choice: PenaltyChoice) => {
    if (penaltyState.resolved || penaltyState.playerChoice) return;
    
    if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
    }

    const aiChoice = getAIPenaltyChoice();
    const { outcome, isSuccess } = simulatePenaltyOutcome(
      choice,
      aiChoice,
      penaltyState.isShooter
    );

    setPenaltyState((prev) => ({
      ...prev,
      playerChoice: choice,
      opponentChoice: aiChoice,
      outcome,
      resolved: true,
    }));

    setPenaltyOutcomeDisplay(outcome);

    // Trigger animations
    const shotAnimClass = isSuccess
      ? `animate-shot-${choice}`
      : `animate-shot-saved-${choice}`;
    setShotAnimation(shotAnimClass);
    setKeeperAnimation(`animate-keeper-${aiChoice}`);

    setTimeout(() => {
      playSoundEffect(isSuccess ? 'horn' : 'crowd');
    }, 500);

    setTimeout(() => {
      onPenaltyResolved(isSuccess);
    }, 3000); // Wait for animation to finish before resolving
  }, [penaltyState, onPenaltyResolved, playSoundEffect, toast]);

  if (!penaltyState.isActive) {
    return null;
  }

  const isPlayerShooter = penaltyState.isShooter;
  const currentShooterChoice = isPlayerShooter ? penaltyState.playerChoice : penaltyState.opponentChoice;
  const currentKeeperChoice = isPlayerShooter ? penaltyState.opponentChoice : penaltyState.playerChoice;
  const isGoal = penaltyState.outcome === 'goal';

  return (
    <div className="fixed inset-0 z-[1001] flex flex-col items-center justify-center bg-black/95 backdrop-blur-sm text-white">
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
        <h2 className="text-2xl font-bold">{t('match.penalty.title')}</h2>
        <div className="text-lg font-mono">
          {isPlayerShooter ? t('match.penalty.shooting') : t('match.penalty.catching')}
        </div>
      </div>

      <div className="screen-content flex flex-col items-center justify-between p-4 relative z-10">
        <div className="text-center min-h-[6rem]">
          <p className="text-4xl font-bold text-yellow-400 drop-shadow-lg">
            {isPlayerShooter ? t('match.penalty.shooting') : t('match.penalty.catching')}
          </p>
          <p className="text-muted-foreground min-h-[1.5rem]">
            {penaltyState.resolved
              ? (isGoal ? t('match.penalty.goal') : t('match.penalty.caught'))
              : (isPlayerShooter ? t('match.penalty.chooseShotSide') : t('match.penalty.chooseDiveSide'))}
          </p>
        </div>

        <div className="w-full flex-1 relative flex flex-col justify-end">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[20rem] h-[10rem]">
            <svg viewBox="0 0 160 80" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
              <path d="M 0 80 L 0 5 L 160 5 L 160 80" fill="none" stroke="white" strokeWidth="4" />
            </svg>
            {/* Goalkeeper */}
            <div className={cn("absolute bottom-0 left-1/2 -translate-x-1/2 z-10 keeper-figure-container", keeperAnimation)}>
              <PlayerFigure isPlayer={!isPlayerShooter} isKeeper={true} isHighlighted={!isPlayerShooter} />
            </div>
          </div>

          {/* Shooter */}
          <div className="relative z-20 mx-auto">
            <PlayerFigure isPlayer={isPlayerShooter} isHighlighted={isPlayerShooter} />
          </div>

          {/* Ball */}
          <div className={cn("ball-container absolute z-30 bottom-[1.5rem] left-1/2 -ml-2", shotAnimation)}>
            <Dribbble className={cn("w-4 h-4", penaltyOutcomeDisplay === 'saved' ? "text-red-500" : "text-white")} />
          </div>

          {penaltyState.resolved && penaltyOutcomeDisplay && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 animate-in fade-in">
              <h3
                className={cn(
                  "text-6xl font-bold",
                  penaltyOutcomeDisplay === 'goal' ? 'text-green-400' : 'text-red-400'
                )}
              >
                {penaltyOutcomeDisplay === 'goal' ? t('match.penalty.goal') : t('match.penalty.caught').toUpperCase()}
              </h3>
            </div>
          )}
        </div>

        <div className="w-full max-w-md pt-4">
          {penaltyState.playerChoice || penaltyState.resolved ? (
            <div className="text-center p-4 bg-white/10 rounded-lg min-h-[112px] flex items-center justify-center">
              <p className="text-lg animate-pulse">{t('match.penalty.waitingForResult')}</p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-4">
              <Button className="h-24 text-xl btn-game" onClick={() => handlePlayerChoice('left')}>
                {t('match.penalty.directionLeft')}
              </Button>
              <Button className="h-24 text-xl btn-game" onClick={() => handlePlayerChoice('middle')}>
                {t('match.penalty.directionMiddle')}
              </Button>
              <Button className="h-24 text-xl btn-game" onClick={() => handlePlayerChoice('right')}>
                {t('match.penalty.directionRight')}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}