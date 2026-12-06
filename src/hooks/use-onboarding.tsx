'use client';

import { createContext, useContext, useState, ReactNode, useCallback, useRef } from 'react';

export type OnboardingStep = {
  id: string;
  text: string;
  targetId: string;
  isInteractive?: boolean;
  position?: 'top' | 'bottom' | 'left' | 'right';
};

type OnboardingContextType = {
  isOnboardingActive: boolean;
  currentStepIndex: number;
  steps: OnboardingStep[];
  startOnboarding: (steps: OnboardingStep[], onFinish: () => void) => void;
  nextStep: () => void;
  prevStep: () => void;
  skipOnboarding: () => void;
};

const OnboardingContext = createContext<OnboardingContextType | null>(null);

export const useOnboarding = () => {
  const context = useContext(OnboardingContext);
  if (!context) {
    throw new Error('useOnboarding must be used within an OnboardingProvider');
  }
  return context;
};

export const OnboardingProvider = ({ children }: { children: ReactNode }) => {
  const [isOnboardingActive, setIsOnboardingActive] = useState(false);
  const [steps, setSteps] = useState<OnboardingStep[]>([]);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const onFinishRef = useRef<(() => void) | null>(null);

  const startOnboarding = useCallback((onboardingSteps: OnboardingStep[], onFinish: () => void) => {
    setSteps(onboardingSteps);
    setCurrentStepIndex(0);
    onFinishRef.current = onFinish;
    setIsOnboardingActive(true);
  }, []);

  const finish = useCallback(() => {
    setIsOnboardingActive(false);
    if (onFinishRef.current) {
      onFinishRef.current();
    }
  }, []);

  const nextStep = useCallback(() => {
    if (currentStepIndex < steps.length - 1) {
      setCurrentStepIndex(prev => prev + 1);
    } else {
      finish();
    }
  }, [currentStepIndex, steps.length, finish]);

  const prevStep = useCallback(() => { setCurrentStepIndex(prev => Math.max(0, prev - 1)); }, []);

  const skipOnboarding = useCallback(() => {
    finish();
  }, [finish]);

  const value = {
    isOnboardingActive,
    currentStepIndex,
    steps,
    startOnboarding,
    nextStep,
    prevStep,
    skipOnboarding,
  };

  return (
    <OnboardingContext.Provider value={value}>
      {children}
    </OnboardingContext.Provider>
  );
};
