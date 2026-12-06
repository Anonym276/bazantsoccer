'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { ALL_TRAINING_EXERCISES, INDIVIDUAL_TRAINING_EXERCISES } from '@/lib/training';
import { intervalToDuration } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Card as UICard, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import Card3D from '../Card3D';
import { FcBackground, FcScreenHeader } from '@/components/fc-ui';
import { useFirestore } from '@/firebase';
import { doc, setDoc } from 'firebase/firestore';
import { useLanguage } from '@/lib/i18n-context';
import type { GameConfig, PlayerData, User } from '@/lib/definitions';

interface TrainingScreenProps {
  user: User;
  playerData: PlayerData;
  gameConfig: GameConfig;
  setPlayerData: (data: PlayerData) => void;
  setCurrentScreen: (screen: any) => void;
  setIsLoading: (loading: boolean) => void;
}

const TrainingScreen = ({ user, playerData, gameConfig, setPlayerData, setCurrentScreen, setIsLoading }: TrainingScreenProps) => {
  const firestore = useFirestore();
  const { toast } = useToast();
  const { t } = useLanguage();
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const [activeTraining, setActiveTraining] = useState<any>(null);
  const [isSelectingExercises, setIsSelectingExercises] = useState(false);
  const [isSelectingPlayer, setIsSelectingPlayer] = useState(false);
  const [selectedExerciseIds, setSelectedExerciseIds] = useState<string[]>([]);
  const [trainingMode, setTrainingMode] = useState<'team' | 'individual'>('team');
  const [selectedPlayerForIndividual, setSelectedPlayerForIndividual] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const lastTrainingEndTime: any = playerData.trainingStatus?.lastTrainingEndTime;
  const currentChemistryPoints = playerData.chemistry?.points.length || 0;
  const activeIndividualTrainings: any[] = (playerData as any).activeIndividualTrainings || [];

  // Prune completed individual trainings and update stats
  useEffect(() => {
    if (activeIndividualTrainings.length > 0) {
      const now = Date.now();
      let hasUpdates = false;
      const updatedTrainings = [...activeIndividualTrainings];
      let updatedImprovedPlayers: any = { ...(playerData as any).improvedPlayers || {} };

      activeIndividualTrainings.forEach((training, index) => {
        if (!training.isCompleted && now >= training.endTime) {
          // Training completed
          updatedTrainings[index].isCompleted = true;
          hasUpdates = true;

          // Calculate rewards
          const exercises = INDIVIDUAL_TRAINING_EXERCISES.filter((ex) => training.exerciseIds.includes(ex.id));
          if (!updatedImprovedPlayers[training.playerId]) {
            updatedImprovedPlayers[training.playerId] = { attack: 0, defense: 0, score: 0 };
          }
          exercises.forEach((ex) => {
            updatedImprovedPlayers[training.playerId][ex.statType] += ex.statReward;
          });

          toast({
            title: t('trainingScreen.individualDone') || '',
            description: t('trainingScreen.playerFinished') || '',
          });
        }
      });

      if (hasUpdates) {
        if (firestore && user) {
          setDoc(
            doc(firestore, 'users', user.id),
            {
              activeIndividualTrainings: updatedTrainings.filter((t) => !t.isCompleted),
              improvedPlayers: updatedImprovedPlayers,
            },
            { merge: true }
          ).catch((err) => console.error('Failed to prune trainings', err));
        }
      }
    }
  }, [activeIndividualTrainings, playerData, setPlayerData, toast]);

  useEffect(() => {
    let interval: any;
    const calculateTimes = () => {
      const currentNow = Date.now();
      setNow(currentNow);
      const now = currentNow;

      // Handle Active Team Training completion
      if (playerData.trainingStatus?.activeTraining) {
        const active: any = playerData.trainingStatus.activeTraining;
        const endTime = active.endTime instanceof Date
          ? active.endTime.getTime()
          : active.endTime.toDate
          ? active.endTime.toDate().getTime()
          : new Date(active.endTime).getTime();

        if (now >= endTime) {
          // Training is finished! Award chemistry
          const totalReward = active.totalChemistryGained;
          const newTrainingStatus = {
            ...playerData.trainingStatus,
            activeTraining: null,
            lastTrainingEndTime: new Date(endTime), // Start cooldown from the end of training
          };
          const newChemistry = {
            ...playerData.chemistry,
            points: [
              ...(playerData.chemistry?.points || []),
              ...Array(totalReward).fill(0).map(() => ({ acquiredAt: endTime })),
            ],
          };

          if (firestore && user) {
            setDoc(
              doc(firestore, 'users', user.id),
              { trainingStatus: newTrainingStatus, chemistry: newChemistry },
              { merge: true }
            ).catch((err) => console.error('Failed to complete active team training', err));
          }

          toast({
            title: t('trainingScreen.teamDone') || '',
            description: t('trainingScreen.chemistryGained', { amount: totalReward }) || '',
          });
          setActiveTraining(null);
        } else {
          // Still running
          const parsedActive = {
            ...active,
            startTime: new Date(
              active.startTime instanceof Date
                ? active.startTime.getTime()
                : active.startTime.toDate
                ? active.startTime.toDate().getTime()
                : new Date(active.startTime).getTime()
            ),
            endTime: new Date(endTime),
          };
          setActiveTraining(parsedActive);
        }
      } else {
        setActiveTraining(null);
      }

      // Handle Cooldown
      if (lastTrainingEndTime && !playerData.trainingStatus?.activeTraining) {
        const lastTrainingTimestamp = lastTrainingEndTime instanceof Date
          ? lastTrainingEndTime.getTime()
          : lastTrainingEndTime.toDate
          ? lastTrainingEndTime.toDate().getTime()
          : new Date(lastTrainingEndTime).getTime();
        const oneHourCooldown = lastTrainingTimestamp + 60 * 60 * 1000; // 1 hour cooldown
        if (now < oneHourCooldown) {
          setCooldownRemaining(oneHourCooldown - now);
        } else {
          setCooldownRemaining(0);
        }
      } else {
        setCooldownRemaining(0);
      }
    };

    calculateTimes();
    interval = setInterval(calculateTimes, 1000);
    return () => clearInterval(interval);
  }, [lastTrainingEndTime, playerData.trainingStatus, firestore, user, toast, playerData.chemistry]);

  const formatTimeRemaining = (ms: number): string | null => {
    if (ms <= 0) return null;
    const duration = intervalToDuration({ start: 0, end: ms });
    const parts: string[] = [];
    if (duration.hours) parts.push(`${duration.hours}h`);
    if (duration.minutes) parts.push(`${duration.minutes}m`);
    if (duration.seconds) parts.push(`${duration.seconds}s`);
    return parts.join(' ');
  };

  const isTrainingAvailable = cooldownRemaining <= 0 && !activeTraining;

  const handleExerciseSelection = (exerciseId: string, isChecked: boolean) => {
    setSelectedExerciseIds((prevSelected) => {
      if (isChecked) {
        if (prevSelected.length < 5) {
          return [...prevSelected, exerciseId];
        } else {
          toast({
            title: t('trainingScreen.maxExercises') || '',
            description: t('trainingScreen.maxExercisesDetail') || '',
            variant: 'destructive',
          });
          return prevSelected;
        }
      } else {
        return prevSelected.filter((id) => id !== exerciseId);
      }
    });
  };

  const selectedTeamExercises = useMemo(() => {
    return ALL_TRAINING_EXERCISES.filter((exercise) => selectedExerciseIds.includes(exercise.id));
  }, [selectedExerciseIds]);

  const selectedIndividualExercises = useMemo(() => {
    return INDIVIDUAL_TRAINING_EXERCISES.filter((exercise) => selectedExerciseIds.includes(exercise.id));
  }, [selectedExerciseIds]);

  const totalTrainingTime = useMemo(() => {
    if (trainingMode === 'team') {
      return selectedTeamExercises.reduce((sum, exercise) => sum + exercise.time, 0);
    } else {
      return selectedIndividualExercises.reduce((sum, exercise) => sum + exercise.time, 0);
    }
  }, [selectedTeamExercises, selectedIndividualExercises, trainingMode]);

  const totalChemistryReward = useMemo(() => {
    return selectedTeamExercises.reduce((sum, exercise) => sum + exercise.chemistryReward, 0);
  }, [selectedTeamExercises]);

  const totalIndividualReward = useMemo(() => {
    return selectedIndividualExercises.reduce((acc: any, exercise) => {
      acc[exercise.statType] = (acc[exercise.statType] || 0) + exercise.statReward;
      return acc;
    }, {});
  }, [selectedIndividualExercises]);

  const startTrainingSession = () => {
    if (selectedExerciseIds.length === 0) {
      toast({
        title: t('trainingScreen.noExercisesSelected') || '',
        description: t('trainingScreen.selectAtLeastOne') || '',
        variant: 'destructive',
      });
      return;
    }

    setIsLoading(true);
    const now = Date.now();

    if (trainingMode === 'team') {
      const trainingDurationMs = totalTrainingTime * 60 * 1000; // Convert minutes to milliseconds
      const trainingEndTime = now + trainingDurationMs;
      const newActiveTraining = {
        exercises: selectedTeamExercises.map(({ condition, ...rest }) => rest),
        startTime: new Date(now),
        endTime: new Date(trainingEndTime),
        totalChemistryGained: totalChemistryReward,
      };

      // Set active training in Firestore
      const updatedTrainingStatus = {
        ...playerData.trainingStatus,
        activeTraining: newActiveTraining,
      };

      if (firestore && user) {
        setDoc(doc(firestore, 'users', user.id), { trainingStatus: updatedTrainingStatus }, { merge: true }).catch(
          (err) => console.error('Failed to start team training', err)
        );
      }

      toast({
        title: t('trainingScreen.teamStarted') || '',
        description: t('trainingScreen.trainingWillTake', { duration: formatTimeRemaining(trainingDurationMs) || '' }) || '',
      });
    } else {
      if (!selectedPlayerForIndividual) {
        toast({
          title: t('trainingScreen.noPlayerSelected') || '',
          description: t('trainingScreen.selectPlayerDetail') || '',
          variant: 'destructive',
        });
        setIsLoading(false);
        return;
      }

      const trainingDurationMs = totalTrainingTime * 60 * 1000;
      const trainingEndTime = now + trainingDurationMs;
      const newIndividualTraining = {
        playerId: selectedPlayerForIndividual,
        exerciseIds: selectedExerciseIds,
        startTime: now,
        endTime: trainingEndTime,
        isCompleted: false,
      };

      const updatedPlayerData = {
        ...playerData,
        activeIndividualTrainings: [...((playerData as any).activeIndividualTrainings || []), newIndividualTraining],
      };

      if (firestore && user) {
        setDoc(
          doc(firestore, 'users', user.id),
          { activeIndividualTrainings: (updatedPlayerData as any).activeIndividualTrainings },
          { merge: true }
        ).catch((err) => console.error('Failed to start individual training', err));
      }

      // setPlayerData(updatedPlayerData); // Handled by onSnapshot
      toast({
        title: t('trainingScreen.individualStarted') || '',
        description: t('trainingScreen.playerBenchedDuring', { duration: formatTimeRemaining(trainingDurationMs) || '' }) || '',
      });
    }

    setSelectedExerciseIds([]); // Clear selection after starting
    setSelectedPlayerForIndividual(null);
    setIsSelectingExercises(false); // Go back to the main view
    setIsLoading(false);
  };

  const currentTeam: any = {
    id: playerData.profile.displayName,
    name: playerData.profile.displayName,
    players: Object.values(gameConfig.cards)
      .filter((card: any) => playerData.squad.includes(card.id))
      .map((card: any) => ({
        id: card.id,
        name: card.name || `Player ${card.id.substring(0, 4)}`,
        attack: card.attack,
        defense: card.defense,
        score: card.overall,
        position: card.isGoalkeeper ? 'goalkeeper' : 'attacker', // Simplified, will need proper position logic later
      })),
  };

  // Need to ensure all 11 players are present for team-based conditions.
  if (currentTeam.players.length < 11) {
    // Fill with placeholder players if not enough from squad
    const missingPlayers = 11 - currentTeam.players.length;
    for (let i = 0; i < missingPlayers; i++) {
      currentTeam.players.push({
        id: `placeholder-${i}`,
        name: `Placeholder ${i + 1}`,
        attack: 0,
        defense: 0,
        score: 0,
        position: 'midfielder', // Default to midfielder for placeholders
      });
    }
  }

  // Get owned players that are not currently in training
  const availablePlayersForIndividual = useMemo(() => {
    const activeIds = (((playerData as any).activeIndividualTrainings || []) as any[]).map((t) => t.playerId);
    return (playerData.ownedCards || [])
      .filter((cardId: string) => !activeIds.includes(cardId))
      .map((cardId: string) => gameConfig.cards[cardId])
      .filter(Boolean); // Ensure card exists
  }, [playerData.ownedCards, (playerData as any).activeIndividualTrainings, gameConfig.cards]);

  return (
    <div className="screen relative text-white">
     <FcBackground />
     <FcScreenHeader title={t('trainingScreen.title')} onBack={() => setCurrentScreen('menu')} />
     <div className="screen-content relative z-10 flex flex-col items-center p-2 overflow-y-auto">

      {!isSelectingExercises && (
        <div className="w-full max-w-2xl">
          <Tabs defaultValue="team" onValueChange={(v) => setTrainingMode(v as any)} className="w-full">
            <TabsList className="grid w-full grid-cols-2 mb-4 bg-black/50 border border-white/15">
              <TabsTrigger value="team">{t('trainingScreen.teamTab')}</TabsTrigger>
              <TabsTrigger value="individual">{t('trainingScreen.individualTab')}</TabsTrigger>
            </TabsList>

            <TabsContent value="team" className="flex flex-col items-center">
              <div className="bg-black/50 border border-white/15 p-6 shadow-lg mb-8 text-center w-full max-w-md">
                <p className="text-xl font-semibold mb-2">
                  {t('trainingScreen.currentChemistry', { count: currentChemistryPoints })}
                </p>

                {activeTraining && (
                  <div className="w-full flex flex-col gap-2 mt-4 text-left">
                    <p className="text-lg text-blue-400 font-bold text-center">
                      {t('trainingScreen.activeTrainingEndsIn', {
                        duration: formatTimeRemaining(activeTraining.endTime.getTime() - now) || '',
                      })}
                    </p>
                    <Progress
                      value={Math.min(
                        100,
                        Math.max(
                          0,
                          ((now - activeTraining.startTime.getTime()) /
                            (activeTraining.endTime.getTime() - activeTraining.startTime.getTime())) *
                            100
                        )
                      )}
                      className="h-2 w-full mb-2"
                    />
                    <div>
                      <span className="text-sm text-gray-400 uppercase tracking-wider font-bold mb-1 block text-center">
                        {t('trainingScreen.selectedExercises')}
                      </span>
                      <div className="flex flex-wrap gap-1 justify-center">
                        {activeTraining.exercises.map((ex: any) => (
                          <span
                            key={ex.id}
                            className="text-xs bg-blue-900/50 text-blue-200 px-2 py-1 rounded-md border border-blue-800/50"
                          >
                            {ex.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {!activeTraining && cooldownRemaining > 0 && lastTrainingEndTime && (
                  <div className="w-full flex flex-col gap-2 mt-4">
                    <p className="text-lg text-yellow-400">
                      {t('trainingScreen.nextTrainingAvailableIn', { duration: formatTimeRemaining(cooldownRemaining) || '' })}
                    </p>
                    <Progress
                      value={Math.min(
                        100,
                        Math.max(
                          0,
                          ((now -
                            (lastTrainingEndTime instanceof Date
                              ? lastTrainingEndTime.getTime()
                              : lastTrainingEndTime.toDate
                              ? lastTrainingEndTime.toDate().getTime()
                              : new Date(lastTrainingEndTime).getTime())) /
                            (60 * 60 * 1000)) *
                            100
                        )
                      )}
                      className="h-2 w-full [&>div]:bg-yellow-500"
                    />
                  </div>
                )}

                {!activeTraining && cooldownRemaining <= 0 && (
                  <p className="text-lg text-green-400">{t('trainingScreen.noActiveTeamTraining')}</p>
                )}
              </div>

              <Button
                onClick={() => setIsSelectingExercises(true)}
                disabled={!isTrainingAvailable}
                className={`w-full max-w-full py-4 text-xl fc-head rounded-none transition-all ${
                  isTrainingAvailable ? 'bg-[#19e08a] hover:bg-[#33f0a0] text-black active:scale-95' : 'bg-gray-500 cursor-not-allowed'
                }`}
              >
                {t('trainingScreen.startTeamTraining')}
              </Button>
            </TabsContent>

            <TabsContent value="individual" className="flex flex-col items-center">
              <div className="bg-black/50 border border-white/15 p-6 shadow-lg mb-8 w-full">
                <h3 className="text-xl font-bold mb-4 text-center">{t('trainingScreen.activeIndividualTrainings')}</h3>
                {activeIndividualTrainings.length === 0 ? (
                  <p className="text-center text-gray-400">{t('trainingScreen.noPlayerTrainingNow')}</p>
                ) : (
                  <div className="space-y-4">
                    {activeIndividualTrainings.map((training: any) => {
                      const card: any = gameConfig.cards[training.playerId];
                      const remainingMs = training.endTime - now;
                      const exercises = INDIVIDUAL_TRAINING_EXERCISES.filter((ex) => training.exerciseIds.includes(ex.id));
                      return (
                        <div key={training.playerId} className="flex flex-col bg-black/40 border border-white/10 p-3">
                          <div className="flex justify-between items-center mb-2">
                            <div className="flex items-center gap-3">
                              {card?.imageUrl && (
                                <img src={card.imageUrl} alt={card.name} className="w-10 h-10 rounded-full object-cover" />
                              )}
                              <span className="font-semibold">{card?.name || t('trainingScreen.unknownPlayer')}</span>
                            </div>
                            <div className="text-right flex-1 ml-4">
                              {remainingMs > 0 ? (
                                <div className="flex flex-col items-end gap-2 w-full max-w-[200px] ml-auto">
                                  <span className="text-[#19d9d0] text-sm font-bold">
                                    {t('trainingScreen.endsIn', { duration: formatTimeRemaining(remainingMs) || '' })}
                                  </span>
                                  <Progress
                                    value={Math.min(
                                      100,
                                      Math.max(0, ((now - training.startTime) / (training.endTime - training.startTime)) * 100)
                                    )}
                                    className="h-2 w-full"
                                  />
                                </div>
                              ) : (
                                <span className="text-green-400 text-sm">{t('trainingScreen.completedRefresh')}</span>
                              )}
                            </div>
                          </div>
                          {exercises.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {exercises.map((ex) => (
                                <span
                                  key={ex.id}
                                  className="text-[10px] bg-purple-900/50 text-purple-200 px-1.5 py-0.5 rounded border border-purple-800/50"
                                >
                                  {ex.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <Button
                onClick={() => setIsSelectingPlayer(true)}
                className="w-full max-w-full py-4 text-xl fc-head rounded-none transition-all bg-[#19d9d0] hover:bg-[#3ae8e0] text-black active:scale-95"
              >
                {t('trainingScreen.startIndividualTraining')}
              </Button>
            </TabsContent>
          </Tabs>
        </div>
      )}

      {isSelectingPlayer && (
        <div className="w-full max-w-screen-lg mx-auto px-2 flex flex-col items-center">
          <h2 className="text-3xl font-bold mb-6 text-center">{t('trainingScreen.selectPlayerForTraining')}</h2>
          <ScrollArea className="max-h-[70vh] md:h-[60vh] w-full">
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4 pb-4">
              {availablePlayersForIndividual.map((card: any) => {
                const inSquad = playerData.squad.includes(card.id);
                return (
                  <div
                    key={card.id}
                    className="relative cursor-pointer group"
                    style={{ touchAction: 'manipulation' }}
                    onClick={() => {
                      if (!inSquad) {
                        setSelectedPlayerForIndividual(card.id);
                        setIsSelectingPlayer(false);
                        setIsSelectingExercises(true);
                      }
                    }}
                  >
                    <div className={cn(inSquad && 'grayscale opacity-50 pointer-events-none')}>
                      <Card3D card={card} improvedStats={(playerData as any).improvedPlayers?.[card.id]} />
                      {inSquad && (
                        <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-20 font-bold text-white tracking-widest uppercase rounded-lg text-xs text-center p-2">
                          {t('trainingScreen.inSquad')}
                        </div>
                      )}
                    </div>
                    {!inSquad && (
                      <div className="absolute inset-0 bg-purple-500/0 group-hover:bg-purple-500/20 transition-colors rounded-xl ring-2 ring-transparent group-hover:ring-purple-500" />
                    )}
                  </div>
                );
              })}
            </div>
          </ScrollArea>
          <Button onClick={() => setIsSelectingPlayer(false)} variant="ghost" className="mt-6 text-blue-400 hover:underline">
            {t('common.back')}
          </Button>
        </div>
      )}

      {isSelectingExercises && (
        <div className="w-full max-w-screen-md mx-auto px-2 flex flex-col items-center h-full min-h-0">
          <h2 className="text-3xl font-bold mb-6 text-center">
            {t('trainingScreen.selectExercisesFor', {
              target:
                trainingMode === 'team'
                  ? t('trainingScreen.forTeam')
                  : gameConfig.cards[selectedPlayerForIndividual || '']?.name || t('trainingScreen.forIndividual'),
            })}
          </h2>

          <ScrollArea className="flex-1 w-full pr-4 max-h-[35vh] md:max-h-[50vh]">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {trainingMode === 'team'
                ? ALL_TRAINING_EXERCISES.map((exercise) => {
                    const isSelected = selectedExerciseIds.includes(exercise.id);
                    const isConditionMet = exercise.condition(currentTeam);
                    return (
                      <UICard
                        key={exercise.id}
                        onClick={() => {
                          if (isConditionMet || isSelected) {
                            handleExerciseSelection(exercise.id, !isSelected);
                          }
                        }}
                        className={cn(
                          'bg-gray-800 border-white/10 cursor-pointer',
                          isSelected && 'border-blue-500 ring-2 ring-blue-500',
                          !isConditionMet && 'opacity-50 cursor-not-allowed'
                        )}
                      >
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                          <CardTitle className="text-lg font-bold text-white">{exercise.name}</CardTitle>
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={(checked) => handleExerciseSelection(exercise.id, checked as boolean)}
                            disabled={!isConditionMet && !isSelected}
                            aria-label={t('trainingScreen.selectExerciseAria', { name: exercise.name })}
                            className="data-[state=checked]:bg-blue-500 data-[state=checked]:text-white"
                            onClick={(e) => e.stopPropagation()}
                          />
                        </CardHeader>
                        <CardContent>
                          <p className="text-sm text-gray-300 mb-2">
                            {t('trainingScreen.conditionLabel', { description: exercise.description })}
                          </p>
                          <p className="text-sm text-gray-300">
                            {t('trainingScreen.timeRewardChemistry', { time: exercise.time, reward: exercise.chemistryReward })}
                          </p>
                          {!isConditionMet && (
                            <p className="text-xs text-red-400 mt-1">{t('trainingScreen.conditionNotMet')}</p>
                          )}
                        </CardContent>
                      </UICard>
                    );
                  })
                : INDIVIDUAL_TRAINING_EXERCISES.map((exercise) => {
                    const isSelected = selectedExerciseIds.includes(exercise.id);
                    return (
                      <UICard
                        key={exercise.id}
                        className={cn(
                          'bg-gray-800 border-white/10 cursor-pointer',
                          isSelected && 'border-purple-500 ring-2 ring-purple-500'
                        )}
                        onClick={() => {
                          handleExerciseSelection(exercise.id, !isSelected);
                        }}
                      >
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                          <CardTitle className="text-lg font-bold text-white">{exercise.name}</CardTitle>
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={(checked) => handleExerciseSelection(exercise.id, checked as boolean)}
                            aria-label={t('trainingScreen.selectExerciseAria', { name: exercise.name })}
                            className="data-[state=checked]:bg-purple-500 data-[state=checked]:text-white"
                            onClick={(e) => e.stopPropagation()}
                          />
                        </CardHeader>
                        <CardContent>
                          <p className="text-sm text-gray-300 mb-2">{exercise.description}</p>
                          <p className="text-sm text-gray-300">
                            {t('trainingScreen.individualTimeReward', {
                              time: exercise.time / 60,
                              reward: exercise.statReward,
                              stat:
                                exercise.statType === 'attack'
                                  ? t('trainingScreen.attack')
                                  : exercise.statType === 'defense'
                                  ? t('trainingScreen.defense')
                                  : t('trainingScreen.score'),
                            })}
                          </p>
                        </CardContent>
                      </UICard>
                    );
                  })}
            </div>
          </ScrollArea>

          <div className="bg-gray-800 p-4 rounded-xl shadow-lg mt-8 w-full flex flex-col items-center">
            <p className="text-xl font-semibold mb-2">{t('trainingScreen.selectedCount', { count: selectedExerciseIds.length })}</p>
            <p className="text-xl font-semibold mb-2">
              {t('trainingScreen.totalTimeLabel', {
                time:
                  trainingMode === 'team'
                    ? `${totalTrainingTime} ${t('trainingScreen.minUnit')}`
                    : `${totalTrainingTime / 60} ${t('trainingScreen.hourUnit')}`,
              })}
            </p>
            {trainingMode === 'team' ? (
              <p className="text-xl font-semibold mb-4">
                {t('trainingScreen.totalChemistry', { amount: totalChemistryReward })}
              </p>
            ) : (
              <div className="mb-4 text-center">
                <p className="text-xl font-semibold">{t('trainingScreen.estimatedImprovement')}</p>
                <div className="flex gap-4 justify-center mt-2 text-purple-300">
                  {totalIndividualReward.attack > 0 && (
                    <span>{t('trainingScreen.statGain', { amount: totalIndividualReward.attack, stat: t('trainingScreen.attack') })}</span>
                  )}
                  {totalIndividualReward.defense > 0 && (
                    <span>{t('trainingScreen.statGain', { amount: totalIndividualReward.defense, stat: t('trainingScreen.defense') })}</span>
                  )}
                  {totalIndividualReward.score > 0 && (
                    <span>{t('trainingScreen.statGain', { amount: totalIndividualReward.score, stat: t('trainingScreen.score') })}</span>
                  )}
                  {Object.keys(totalIndividualReward).length === 0 && (
                    <span className="text-gray-500">{t('trainingScreen.noExercisesSelected')}</span>
                  )}
                </div>
              </div>
            )}

            <Button
              onClick={startTrainingSession}
              disabled={
                selectedExerciseIds.length === 0 ||
                (trainingMode === 'individual' && (!selectedPlayerForIndividual || playerData.squad.includes(selectedPlayerForIndividual)))
              }
              className={`w-full py-3 text-lg font-bold rounded-full transition-all ${
                selectedExerciseIds.length > 0 ? 'bg-green-600 hover:bg-green-700 active:scale-95' : 'bg-gray-500 cursor-not-allowed'
              }`}
            >
              {t('trainingScreen.confirmTraining')}
            </Button>
            <Button
              onClick={() => {
                setIsSelectingExercises(false);
                setSelectedExerciseIds([]);
                if (trainingMode === 'individual') {
                  setIsSelectingPlayer(true);
                  setSelectedPlayerForIndividual(null);
                }
              }}
              variant="ghost"
              className="mt-4 text-blue-400 hover:underline"
            >
              {t('common.back')}
            </Button>
          </div>
        </div>
      )}

      {!isSelectingExercises && !isSelectingPlayer && (
        <Button onClick={() => setCurrentScreen('menu')} variant="ghost" className="mt-8 text-blue-400 hover:underline">
          {t('trainingScreen.backToMainMenu')}
        </Button>
      )}
     </div>
    </div>
  );
};

export default TrainingScreen;
