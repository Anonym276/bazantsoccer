"use client";

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';
import { useLanguage } from '@/lib/i18n-context';

interface PenaltyAnimationProps {
  isShooting: boolean;
  onComplete: (success: boolean) => void;
}

export default function PenaltyAnimation({ isShooting, onComplete }: PenaltyAnimationProps) {
  const { t } = useLanguage();
  const [step, setStep] = useState<'aiming' | 'result'>('aiming');
  const [outcome, setOutcome] = useState<'goal' | 'save' | null>(null);
  const [playerChoice, setPlayerChoice] = useState<'left' | 'middle' | 'right' | null>(null);

  const handleSelect = (choice: 'left' | 'middle' | 'right') => {
    if (step !== 'aiming') return;

    setPlayerChoice(choice);
    const success = Math.random() > 0.3; // 70% chance of success
    setOutcome(success ? 'goal' : 'save');
    setStep('result');

    setTimeout(() => {
      onComplete(success);
    }, 2500);
  };

  return (
    <div className="fixed inset-0 z-[1000] flex flex-col items-center justify-center bg-black/90 backdrop-blur-sm text-white">
      <AnimatePresence>
        {step === 'aiming' && (
          <motion.div
            key="aiming"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="text-center"
          >
            <h2 className="text-4xl font-black uppercase tracking-wider mb-2">
              {isShooting ? t('match.penalty.shootingPenalty') : t('match.penalty.catchingPenalty')}
            </h2>
            <p className="text-white/60 mb-8">{isShooting ? t('match.penalty.pickYourShot') : t('match.penalty.pickYourDive')}</p>
            <div className="flex gap-4">
              <Button onClick={() => handleSelect('left')} className="w-32 h-16 text-lg">{t('match.penalty.directionLeft')}</Button>
              <Button onClick={() => handleSelect('middle')} className="w-32 h-16 text-lg">{t('match.penalty.directionMiddle')}</Button>
              <Button onClick={() => handleSelect('right')} className="w-32 h-16 text-lg">{t('match.penalty.directionRight')}</Button>
            </div>
          </motion.div>
        )}

        {step === 'result' && outcome && (
          <motion.div
            key="result"
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1 }}
            className="text-center"
          >
            <h2 className={cn("text-8xl font-black uppercase tracking-wider", outcome === 'goal' ? 'text-green-500' : 'text-red-500')}>
              {outcome === 'goal' ? t('match.penalty.goal') : t('match.penalty.caught')}
            </h2>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
