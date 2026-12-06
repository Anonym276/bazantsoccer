
'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Coins, Package, Star, TrendingUp, Calendar, CheckCircle2 } from 'lucide-react';
import { useFirestore, useAuth } from '@/firebase';
import { doc, getDoc, setDoc, collection, query, where, getDocs, limit, orderBy } from 'firebase/firestore';
import type { PlayerData, DailyReward, Card as CardType } from '@/lib/definitions';
import { useToast } from '@/hooks/use-toast';
import Image from 'next/image';
import { cn } from '@/lib/utils';
import { useLanguage } from '@/lib/i18n-context';

const DATE_LOCALES: Record<string, string> = { cs: 'cs-CZ', en: 'en-US', es: 'es-ES', de: 'de-DE' };

interface DailyRewardModalProps {
  playerData: PlayerData;
  onClaim: (updatedData: PlayerData) => void;
  allCards: Record<string, CardType>;
  isOpen?: boolean;
  onClose?: () => void;
}

export default function DailyRewardModal({ playerData, onClaim, allCards, isOpen: manualIsOpen, onClose }: DailyRewardModalProps) {
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const [viewedDate, setViewedDate] = useState(new Date().toISOString().split('T')[0]);
  const [rewardForViewedDate, setRewardForViewedDate] = useState<DailyReward | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [showRewardAnimation, setShowRewardAnimation] = useState(false);
  const firestore = useFirestore();
  const auth = useAuth();
  const { toast } = useToast();
  const { t, lang } = useLanguage();

  const isOpen = manualIsOpen !== undefined ? manualIsOpen : internalIsOpen;
  const today = new Date().toISOString().split('T')[0];
  const isViewingToday = viewedDate === today;

  useEffect(() => {
    const checkDailyReward = async () => {
      if (!firestore || !auth?.currentUser || manualIsOpen !== undefined) return;

      // Automatically open if not claimed today
      if (playerData.lastDailyClaim === today) {
        return;
      }

      setInternalIsOpen(true);
    };

    checkDailyReward();
  }, [firestore, auth, playerData.lastDailyClaim, today, manualIsOpen]);

  useEffect(() => {
    const fetchReward = async () => {
      if (!firestore || !isOpen) return;

      try {
        const rewardRef = doc(firestore, 'daily_rewards', viewedDate);
        const rewardSnap = await getDoc(rewardRef);

        if (rewardSnap.exists()) {
          setRewardForViewedDate(rewardSnap.data() as DailyReward);
        } else {
          setRewardForViewedDate(null);
        }
      } catch (error) {
        console.error("Error fetching reward for date:", viewedDate, error);
        setRewardForViewedDate(null);
      }
    };

    fetchReward();
  }, [firestore, viewedDate, isOpen]);

  const handleClaim = async () => {
    if (!firestore || !auth?.currentUser || claiming || !isViewingToday) return;
    if (playerData.lastDailyClaim === today) return;

    setClaiming(true);
    try {
      const updatedData = { ...playerData };
      const reward = rewardForViewedDate?.reward;

      // Apply reward if it exists
      if (reward) {
        if (reward.type === 'coins' && reward.amount) {
          updatedData.coins += reward.amount;
        } else if (reward.type === 'card' && reward.cardId) {
          updatedData.ownedCards.push(reward.cardId);
        } else if (reward.type === 'pack') {
          updatedData.coins += 500; // Placeholder for pack
        }
      }

      // Update streak (streak works even if reward is missing)
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = yesterday.toISOString().split('T')[0];

      if (playerData.lastDailyClaim === yesterdayStr) {
        updatedData.dailyStreak = (playerData.dailyStreak || 0) + 1;
      } else {
        updatedData.dailyStreak = 1;
      }

      updatedData.lastDailyClaim = today;

      // Save to Firestore
      await setDoc(doc(firestore, 'users', auth.currentUser.uid), updatedData);
      
      setShowRewardAnimation(true);
      setTimeout(() => {
        onClaim(updatedData);
        setShowRewardAnimation(false);
        if (onClose) {
           onClose();
        } else {
           setInternalIsOpen(false);
        }
        setClaiming(false);
        toast({
          title: t('dailyReward.claimedTitle'),
          description: reward
            ? t('dailyReward.claimedWithReward', { n: updatedData.dailyStreak })
            : t('dailyReward.claimedStreakOnly', { n: updatedData.dailyStreak }),
        });
      }, 3000);

    } catch (error) {
      console.error("Error claiming daily reward:", error);
      toast({
        variant: "destructive",
        title: t('dailyReward.claimFailTitle'),
        description: t('dailyReward.claimFailDesc'),
      });
      setClaiming(false);
    }
  };

  if (!isOpen) return null;

  const streakDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (3 - i));
    return d.toISOString().split('T')[0];
  });

  const isAlreadyClaimedDaily = playerData.lastDailyClaim === today;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <motion.div
        initial={{ scale: 0.9, opacity: 0, y: 20 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        className="w-full max-w-2xl"
      >
        <Card className="bg-card/95 border-primary/50 shadow-2xl shadow-primary/20 overflow-hidden">
          <CardContent className="p-0">
            <div className="bg-primary p-6 text-primary-foreground text-center relative overflow-hidden">
              <motion.div 
                animate={{ rotate: 360 }}
                transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
                className="absolute -top-24 -right-24 w-64 h-64 bg-white/10 rounded-full blur-3xl"
              />
              <motion.div 
                animate={{ rotate: -360 }}
                transition={{ duration: 15, repeat: Infinity, ease: "linear" }}
                className="absolute -bottom-24 -left-24 w-64 h-64 bg-white/10 rounded-full blur-3xl"
              />
              
              <h2 className="text-3xl font-headline mb-2 relative z-10">{t('dailyReward.title')}</h2>
              <div className="flex items-center justify-between gap-2 text-primary-foreground/80 relative z-10">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-5 w-5" />
                  <span className="font-bold">{t('dailyReward.yourStreak', { n: playerData.dailyStreak || 0 })}</span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-white hover:bg-white/10"
                  onClick={() => onClose ? onClose() : setInternalIsOpen(false)}
                >
                  {t('common.close')}
                </Button>
              </div>
            </div>

            <div className="p-8 space-y-8">
              {/* Streak Calendar View */}
              <div className="grid grid-cols-7 gap-2">
                {streakDays.map((dateStr, idx) => {
                  const dayDate = new Date(dateStr);
                  const isTodayStr = dateStr === today;
                  const isPast = dateStr < today;
                  const isClaimed = isPast ? true : (isTodayStr && isAlreadyClaimedDaily);
                  const isSelected = dateStr === viewedDate;
                  
                  return (
                    <button 
                      key={dateStr} 
                      onClick={() => setViewedDate(dateStr)}
                      className="flex flex-col items-center gap-2 outline-none group"
                    >
                      <div className={cn(
                        "w-full aspect-square rounded-xl border-2 flex flex-col items-center justify-center relative overflow-hidden transition-all duration-300",
                        isTodayStr ? "border-primary bg-primary/10 shadow-lg shadow-primary/20 scale-110 z-10" : 
                        isSelected ? "border-white/50 bg-white/10" :
                        isClaimed ? "border-green-500/50 bg-green-500/5 opacity-60" : "border-muted bg-muted/30 opacity-40"
                      )}>
                        <span className="text-[10px] font-bold uppercase opacity-60">
                          {dayDate.toLocaleDateString(DATE_LOCALES[lang] || 'cs-CZ', { weekday: 'short' })}
                        </span>
                        <span className="text-lg font-bold">
                          {dayDate.getDate()}
                        </span>
                        {isClaimed && (
                          <CheckCircle2 className="absolute top-1 right-1 h-3 w-3 text-green-500" />
                        )}
                        {isSelected && !isTodayStr && (
                          <div className="absolute inset-0 bg-primary/5 border border-primary/30" />
                        )}
                        {isTodayStr && (
                          <motion.div 
                            animate={{ scale: [1, 1.2, 1] }}
                            transition={{ duration: 2, repeat: Infinity }}
                            className="absolute -bottom-1 w-full h-1 bg-primary"
                          />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Viewed Reward Card */}
              <div className="flex flex-col items-center justify-center py-4">
                <AnimatePresence mode="wait">
                  {!showRewardAnimation ? (
                    <motion.div
                      key={`reward-preview-${viewedDate}`}
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 1.2 }}
                      className="text-center space-y-4"
                    >
                      <div className="w-32 h-32 bg-primary/10 rounded-full flex items-center justify-center border-4 border-primary/20 relative">
                        {rewardForViewedDate?.imageUrl ? (
                          <div className="w-full h-full relative rounded-full overflow-hidden">
                            <Image
                              src={rewardForViewedDate.imageUrl}
                              alt={t('dailyReward.title')}
                              layout="fill"
                              className="object-cover"
                              referrerPolicy="no-referrer"
                            />
                          </div>
                        ) : (
                          <motion.div
                            animate={{ rotate: [0, 10, -10, 0] }}
                            transition={{ duration: 4, repeat: Infinity }}
                          >
                            {rewardForViewedDate?.reward.type === 'coins' && <Coins className="h-16 w-16 text-yellow-500" />}
                            {rewardForViewedDate?.reward.type === 'card' && <Star className="h-16 w-16 text-blue-500" />}
                            {rewardForViewedDate?.reward.type === 'pack' && <Package className="h-16 w-16 text-purple-500" />}
                            {!rewardForViewedDate && <Calendar className="h-16 w-16 text-muted-foreground opacity-30" />}
                          </motion.div>
                        )}
                        
                        <div className={cn(
                          "absolute -bottom-2 px-3 py-1 rounded-full text-sm font-bold shadow-lg z-10 uppercase",
                          isViewingToday ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                        )}>
                          {isViewingToday ? t('dailyReward.todayReward') : t('dailyReward.rewardForDate', { day: new Date(viewedDate).getDate(), month: new Date(viewedDate).getMonth() + 1 })}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <h3 className="text-2xl font-bold">
                          {rewardForViewedDate ? (
                            <>
                              {rewardForViewedDate.reward.type === 'coins' && t('dailyReward.coinsAmount', { amount: rewardForViewedDate.reward.amount ?? 0 })}
                              {rewardForViewedDate.reward.type === 'card' && t('dailyReward.cardReward')}
                              {rewardForViewedDate.reward.type === 'pack' && t('dailyReward.packReward')}
                            </>
                          ) : (
                            isViewingToday ? t('dailyReward.streakOnly') : t('dailyReward.noReward')
                          )}
                        </h3>
                        {isViewingToday && !isAlreadyClaimedDaily && (
                          <p className="text-muted-foreground">{t('dailyReward.clickToClaimStreak')}</p>
                        )}
                        {isAlreadyClaimedDaily && isViewingToday && (
                          <p className="text-green-500 font-bold flex items-center gap-1 justify-center">
                            <CheckCircle2 className="h-4 w-4" /> {t('dailyReward.alreadyClaimedToday')}
                          </p>
                        )}
                      </div>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="reward-claimed"
                      initial={{ opacity: 0, scale: 0.5 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="text-center space-y-4"
                    >
                      <motion.div
                        animate={{ 
                          scale: [1, 1.5, 1],
                          rotate: [0, 360],
                        }}
                        transition={{ duration: 1 }}
                        className="text-6xl"
                      >
                        🎉
                      </motion.div>
                      <h3 className="text-3xl font-headline text-primary">{t('dailyReward.claimed')}</h3>
                      <div className="flex items-center justify-center gap-2 text-xl font-bold">
                        <TrendingUp className="h-6 w-6 text-green-500" />
                        <span>{t('dailyReward.streakLabel', { n: (playerData.dailyStreak || 0) + 1 })}</span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {isViewingToday && (
                <Button 
                  onClick={handleClaim} 
                  disabled={claiming || showRewardAnimation || isAlreadyClaimedDaily}
                  className="w-full h-16 text-xl font-headline shadow-xl shadow-primary/20"
                >
                  {isAlreadyClaimedDaily ? t('dailyReward.alreadyClaimedButton') : claiming ? t('dailyReward.processingButton') : t('dailyReward.claimButton')}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </div>
  );
}
