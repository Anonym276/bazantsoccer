'use client';

import { useOnboarding } from '@/hooks/use-onboarding';
import { useEffect, useState, useRef } from 'react';
import Image from 'next/image';
import { X } from 'lucide-react';
import { useLanguage } from '@/lib/i18n-context';

export default function OnboardingGuide() {
  const { isOnboardingActive, currentStepIndex, steps, nextStep, prevStep, skipOnboarding } = useOnboarding();
  const { t } = useLanguage();
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const speechBubbleRef = useRef<HTMLDivElement>(null);
  const [bubblePosition, setBubblePosition] = useState({ top: 0, left: 0 });

  const currentStepData = steps[currentStepIndex];

  // This effect tracks the target element's position, updating on scroll and resize.
  useEffect(() => {
    if (!isOnboardingActive || !currentStepData) {
      setTargetRect(null);
      return;
    }

    const updatePosition = () => {
      if (currentStepData.targetId) {
        const targetElement = document.querySelector(`[data-tutorial-id="${currentStepData.targetId}"]`);
        if (targetElement) {
          setTargetRect(targetElement.getBoundingClientRect());
        } else {
          setTargetRect(null); // Target not found on this screen
        }
      } else {
        setTargetRect(null); // No target for this step
      }
    };

    // Listen for scroll and resize to keep the guide position accurate
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition, true);
    
    updatePosition(); // Initial position update

    // Use a MutationObserver to watch for DOM changes that might affect layout
    const observer = new MutationObserver(updatePosition);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });


    // Cleanup listeners
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition, true);
      observer.disconnect();
    };
  }, [isOnboardingActive, currentStepData]);
  
  // This effect calculates the bubble's position based on the target element and desired orientation.
  useEffect(() => {
    if(speechBubbleRef.current && currentStepData) {
        const bubbleRect = speechBubbleRef.current.getBoundingClientRect();
        const position = currentStepData.position || 'bottom';

        let top = 0;
        let left = 0;

        if (targetRect) {
            switch (position) {
                case 'right':
                    top = targetRect.top + targetRect.height / 2 - bubbleRect.height / 2;
                    left = targetRect.right + 20;
                    break;
                case 'left':
                    top = targetRect.top + targetRect.height / 2 - bubbleRect.height / 2;
                    left = targetRect.left - bubbleRect.width - 20;
                    break;
                case 'top':
                    top = targetRect.top - bubbleRect.height - 20;
                    left = targetRect.left + targetRect.width / 2 - bubbleRect.width / 2;
                    break;
                case 'bottom':
                default:
                    top = targetRect.bottom + 20;
                    left = targetRect.left + targetRect.width / 2 - bubbleRect.width / 2;
                    break;
            }
        } else {
             // Center the bubble if there's no target
             top = window.innerHeight / 2 - 150;
             left = window.innerWidth / 2 - bubbleRect.width / 2;
        }
        
        // boundary checks to keep the bubble on screen
        if (left < 10) left = 10;
        if (left + bubbleRect.width > window.innerWidth - 10) left = window.innerWidth - bubbleRect.width - 10;
        if (top < 10) top = 10;
        if (top + bubbleRect.height > window.innerHeight - 10) top = window.innerHeight - bubbleRect.height - 10;


        setBubblePosition({top, left});
    }
  }, [targetRect, currentStepData]);


  if (!isOnboardingActive || !currentStepData) {
    return null;
  }

  const handleInteraction = () => {
    if (!currentStepData.isInteractive) { nextStep(); return; }
    const targetElement = document.querySelector(`[data-tutorial-id="${currentStepData.targetId}"]`) as HTMLElement;
    if (targetElement) targetElement.click();
    nextStep();
  };

  const stepText = currentStepData.text.startsWith('tutorial.') ? t(currentStepData.text) : currentStepData.text;
  const isLast = currentStepIndex >= steps.length - 1;
  const total = steps.length;
  const pct = ((currentStepIndex + 1) / total) * 100;
  const pad = 8;

  return (
    <div className="fixed inset-0 z-[3000] pointer-events-none">
      {/* ztmavení s „světlem" kolem cíle; klepání mimo cíl se blokuje */}
      {targetRect ? (
        <>
          <div className="absolute inset-0 pointer-events-auto" onClick={e => e.stopPropagation()} />
          <div
            className="absolute rounded-xl border-2 border-[#19e08a] transition-all duration-300 z-10 pointer-events-auto animate-pulse"
            style={{
              top: targetRect.top - pad, left: targetRect.left - pad, width: targetRect.width + pad * 2, height: targetRect.height + pad * 2,
              boxShadow: '0 0 0 9999px rgba(3,8,22,0.74), 0 0 24px 4px rgba(25,224,138,0.55)',
              cursor: currentStepData.isInteractive ? 'pointer' : 'default',
            }}
            onClick={currentStepData.isInteractive ? handleInteraction : undefined}
          />
        </>
      ) : (
        <div className="absolute inset-0 bg-[#030816]/75 pointer-events-auto" />
      )}

      <div ref={speechBubbleRef} className="absolute z-20 pointer-events-auto transition-all duration-300 flex items-end gap-3" style={{ top: bubblePosition.top, left: bubblePosition.left, width: 'min(520px, 92vw)' }}>
        <div className="relative hidden sm:block h-[22vh] w-[18vh] shrink-0 -mb-[1vh]">
          <Image src="/bazant.png" alt={t('tutorial.guideName')} width={256} height={256} className="h-full w-full object-contain drop-shadow-[0_8px_16px_rgba(0,0,0,0.6)]" unoptimized />
        </div>
        <div className="relative flex-1 overflow-hidden rounded-xl border border-[#19e08a]/60 bg-[#0a1226]/95 text-white shadow-[0_12px_40px_rgba(0,0,0,0.6)] backdrop-blur-md">
          <div className="h-1 w-full bg-white/10"><div className="h-full bg-gradient-to-r from-[#19e08a] to-[#19d9d0] transition-all duration-300" style={{ width: `${pct}%` }} /></div>
          <div className="p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-[#19e08a]">
                <span>{t('tutorial.guideName')}</span><span className="text-white/40">·</span><span className="text-white/60">{t('tutorial.stepOf', { current: currentStepIndex + 1, total })}</span>
              </div>
              <button onClick={skipOnboarding} aria-label={t('tutorial.skip')} className="rounded-full p-1 text-white/50 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <p className="mb-4 text-[15px] leading-snug text-white/95">{stepText}</p>
            <div className="flex items-center justify-between gap-2">
              <button onClick={skipOnboarding} className="text-xs font-semibold text-white/50 hover:text-white">{t('tutorial.skip')}</button>
              <div className="flex items-center gap-2">
                {currentStepIndex > 0 && <button onClick={prevStep} className="h-9 rounded-full border border-white/25 px-4 text-sm font-semibold text-white/85 hover:bg-white/10">{t('tutorial.back')}</button>}
                {!currentStepData.isInteractive
                  ? <button onClick={nextStep} className="h-9 rounded-full bg-[#19e08a] px-5 text-sm font-black uppercase tracking-wide text-black hover:brightness-110">{isLast ? t('tutorial.finish') : t('tutorial.next')}</button>
                  : <span className="text-xs text-white/60">{t('tutorial.clickHighlighted')}</span>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
