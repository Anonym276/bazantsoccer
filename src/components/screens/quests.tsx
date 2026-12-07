"use client";

import type { GameConfig, PlayerData, Quest } from "@/lib/definitions";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Progress } from "../ui/progress";
import { useFirestore } from "@/firebase";
import { doc, setDoc } from "firebase/firestore";
import { calculateSquadRating, getSquadChemistryProgress } from "@/lib/game-logic";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { useLanguage } from "@/lib/i18n-context";
import { FcBackground, FcScreenHeader, FcTabs } from "@/components/fc-ui";
import { CoinStack } from "@/components/daily-login";
import RewardReveal, { type RewardItem } from "@/components/reward-reveal";

interface QuestsScreenProps {
    playerData: PlayerData;
    gameConfig: GameConfig;
    setPlayerData: (data: PlayerData) => void;
    setCurrentScreen: (screen: any) => void;
    setIsLoading: (loading: boolean) => void;
    user: { id: string };
}

export default function QuestsScreen({ playerData, gameConfig, setPlayerData, setCurrentScreen, setIsLoading, user }: QuestsScreenProps) {
    const { toast } = useToast();
    const { t } = useLanguage();
    const firestore = useFirestore();
    const [filter, setFilter] = useState('all');
    const [reveal, setReveal] = useState<RewardItem | null>(null);
    
    const playerLevel = playerData.stats.level || 0;

    const availableQuests = Object.values(gameConfig.quests || {}).filter(q => 
        playerLevel >= q.minLevel && 
        playerLevel <= q.maxLevel &&
        !playerData.completedQuests?.includes(q.id)
    );

    const checkQuestCondition = (quest: Quest) => {
        const condition = quest.condition.trim();
        const parts = condition.split(':');
        const action = (parts[0] || '').trim().toLowerCase();
        
        let target = 0;
        let currentProgress = 0;
        const penaltyStats = playerData.stats?.penaltyStats;
        const goalkeeperStats = playerData.stats?.goalkeeperStats;
        const strikerStats = playerData.stats?.strikerStats;

        try {
            switch(action) {
                case 'play':
                    target = parseInt(parts[1], 10);
                    currentProgress = playerData.stats?.matchesPlayed || 0;
                    break;
                case 'win':
                    target = parseInt(parts[1], 10);
                    currentProgress = playerData.stats?.matchesWon || 0;
                    break;
                case 'friendlymatchesplayed':
                    target = parseInt(parts[1], 10);
                    currentProgress = playerData.stats?.friendlyMatchesPlayed || 0;
                    break;
                case 'leaguescompleted':
                    target = parseInt(parts[1], 10);
                    currentProgress = playerData.stats?.leaguesCompleted || 0;
                    break;
                case 'playerlevel':
                    target = parseInt(parts[1], 10);
                    currentProgress = playerData.stats?.level || 0;
                    break;
                case 'friendscount':
                    target = parseInt(parts[1], 10);
                    currentProgress = playerData.friendIds?.length || 0;
                    break;
                case 'giftsredeemed':
                    target = parseInt(parts[1], 10);
                    currentProgress = playerData.giftCodesRedeemed?.length || 0;
                    break;
                case 'goalkeepersaves':
                    target = parseInt(parts[1], 10);
                    currentProgress = goalkeeperStats?.totalSaves || 0;
                    break;
                case 'strikergoals':
                    target = parseInt(parts[1], 10);
                    currentProgress = strikerStats?.totalGoals || 0;
                    break;
                case 'penaltygoals':
                    target = parseInt(parts[1], 10);
                    currentProgress = penaltyStats?.goalsScored || 0;
                    break;
                case 'penaltysaves':
                    target = parseInt(parts[1], 10);
                    currentProgress = penaltyStats?.saves || 0;
                    break;
                case 'penaltygames':
                    target = parseInt(parts[1], 10);
                    currentProgress = penaltyStats?.gamesPlayed || 0;
                    break;
                case 'get':
                    if (parts[1].toLowerCase() === 'coins') {
                        target = parseInt(parts[2], 10);
                        currentProgress = playerData.coins || 0;
                    } else if (parts[1].toLowerCase() === 'card') {
                        target = 1;
                        currentProgress = playerData.ownedCards.includes(parts[2]) ? 1 : 0;
                    }
                    break;
                case 'open':
                    if (parts[1].toLowerCase() === 'packs') {
                        target = parseInt(parts[2], 10);
                        currentProgress = playerData.stats?.packsOpened || 0;
                    }
                    break;
                case 'chemistry':
                    target = parseInt(parts[1], 10);
                    currentProgress = getSquadChemistryProgress(playerData).level;
                    break;
                case 'teamrating':
                    target = parseInt(parts[1], 10);
                    currentProgress = Math.floor(calculateSquadRating(playerData.squad, gameConfig.cards, playerData));
                    break;
                case 'owncardrating':
                     target = parseInt(parts[1], 10);
                     const ownedCards = playerData.ownedCards.map(id => gameConfig.cards[id]).filter(Boolean);
                     currentProgress = ownedCards.some(card => card.overall >= target) ? target : 0;
                     break;
                default:
                    return { met: false, progress: 0, target: 1 };
            }
        } catch (e) {
             console.error("Error parsing quest condition:", condition, e);
             return { met: false, progress: 0, target: 1 };
        }

        return { met: currentProgress >= target, progress: Math.min(currentProgress, target), target };
    };

    const handleClaimReward = async (quest: Quest) => {
        if (quest.reward.type === 'card' && quest.reward.cardId && playerData.ownedCards.includes(quest.reward.cardId)) {
            toast({ variant: "destructive", title: t('common.error'), description: t('quests.alreadyOwnCard', { id: quest.reward.cardId }) });
            return;
        }

        setIsLoading(true);
        try {
            const updates: Partial<PlayerData> = {};
            const newStats = { ...(playerData.stats || { matchesPlayed: 0, matchesWon: 0, leaguesCompleted: 0, level: 0 }) };
            
            if (quest.reward.type === 'coins' && quest.reward.amount) {
                updates.coins = (playerData.coins || 0) + quest.reward.amount;
                toast({ title: t('quests.rewardClaimedTitle'), description: t('quests.gotCoinsDesc', { amount: quest.reward.amount }) });
            } else if (quest.reward.type === 'power' && quest.reward.amount) {
                (updates as any).power = ((playerData as any).power || 0) + quest.reward.amount;
                toast({ title: t('quests.rewardClaimedTitle'), description: `Síla ×${quest.reward.amount}` });
            } else if (quest.reward.type === 'signingPoints' && quest.reward.amount) {
                (updates as any).signingPoints = ((playerData as any).signingPoints || 0) + quest.reward.amount;
                toast({ title: t('quests.rewardClaimedTitle'), description: `Signing Points ×${quest.reward.amount}` });
            } else if (quest.reward.type === 'rankPoints' && quest.reward.amount) {
                (updates as any).rankPoints = ((playerData as any).rankPoints || 0) + quest.reward.amount;
                toast({ title: t('quests.rewardClaimedTitle'), description: `Rank-up body ×${quest.reward.amount}` });
            } else if (quest.reward.type === 'card' && quest.reward.cardId) {
                updates.ownedCards = [...playerData.ownedCards, quest.reward.cardId];
                toast({ title: t('quests.rewardClaimedTitle'), description: t('quests.gotCardDesc', { id: quest.reward.cardId }) });
            }
            
            newStats.level = (newStats.level || 0) + (quest.rewardLevel || 0);
            updates.stats = newStats;

            updates.completedQuests = [...(playerData.completedQuests || []), quest.id];

            const playerDocRef = doc(firestore, 'users', user.id);
            await setDoc(playerDocRef, updates, { merge: true });
            // No setPlayerData needed
            if (quest.reward.type === 'coins') setReveal({ title: quest.name, label: `Coin ×${(quest.reward.amount ?? 0).toLocaleString()}`, kind: 'coin' });
            else if (quest.reward.type === 'card' && quest.reward.cardId) setReveal({ title: quest.name, label: gameConfig.cards[quest.reward.cardId]?.name || quest.reward.cardId, kind: 'card', imageUrl: gameConfig.cards[quest.reward.cardId]?.imageUrl });

        } catch (error) {
            console.error("Failed to claim reward:", error);
            toast({ variant: "destructive", title: t('common.error'), description: t('quests.claimFail') });
        } finally {
            setIsLoading(false);
        }
    };
    
    const filteredQuests = availableQuests.filter(quest => {
        if (filter === 'all') return true;
        if (filter.startsWith('day')) return quest.day === Number(filter.slice(3));
        
        const action = quest.condition.split(':')[0].toLowerCase();
        
        const questCategories: { [key: string]: string[] } = {
            'matches': ['play', 'win', 'leaguescompleted', 'friendlymatchesplayed'],
            'player': ['playerlevel'],
            'team': ['chemistry', 'teamrating'],
            'cards': ['owncardrating'],
            'minigames': ['penaltygoals', 'penaltysaves', 'penaltygames', 'goalkeepersaves', 'strikergoals'],
            'social': ['friendscount', 'giftsredeemed']
        };

        if (action === 'get') {
             if (quest.condition.split(':')[1].toLowerCase() === 'card') return filter === 'cards';
             if (quest.condition.split(':')[1].toLowerCase() === 'coins') return filter === 'player';
        }
        if (action === 'open' && quest.condition.split(':')[1].toLowerCase() === 'packs') {
             return filter === 'cards';
        }

        return questCategories[filter]?.includes(action);
    });

    return (
        <div className="relative h-dvh w-full overflow-hidden flex flex-col">
            <FcBackground />
            {reveal && <RewardReveal reward={reveal} onDone={() => setReveal(null)} />}
            <div className="relative z-10 flex flex-col h-full">
                <FcScreenHeader title="DAILY TASKS" subtitle={t('quests.title')} onBack={() => setCurrentScreen('menu')} />
                <div className="px-6 pb-3">
                    <FcTabs
                        value={filter}
                        onChange={setFilter}
                        tabs={[
                            { key: 'all', label: t('quests.categoryAll') },
                            ...[1, 2, 3].filter(d => availableQuests.some(q => q.day === d)).map(d => ({ key: 'day' + d, label: 'DAY ' + d })),
                            { key: 'matches', label: t('quests.categoryMatches') },
                            { key: 'player', label: t('quests.categoryPlayer') },
                            { key: 'team', label: t('quests.categoryTeam') },
                            { key: 'cards', label: t('quests.categoryCards') },
                            { key: 'minigames', label: t('quests.categoryMinigames') },
                            { key: 'social', label: t('quests.categorySocial') },
                        ]}
                    />
                </div>
                <div className="flex-1 overflow-y-auto px-6 pb-6">
                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-3" data-tutorial-id="quests-list">
                        {filteredQuests.length > 0 ? filteredQuests.map(quest => {
                            const { met, progress, target } = checkQuestCondition(quest);
                            const pct = target > 0 ? Math.min(100, (progress / target) * 100) : 0;
                            return (
                                <div key={quest.id} className="fc-panel p-3 flex gap-3 items-stretch" style={{ clipPath: 'polygon(0 0,100% 0,100% calc(100% - 14px),calc(100% - 14px) 100%,0 100%)', background: met ? 'linear-gradient(120deg,rgba(0,255,133,.22),rgba(10,40,60,.85))' : undefined }}>
                                    <div className="w-[4.2rem] shrink-0 flex flex-col items-center justify-center rounded-sm bg-black/35 border border-white/10 py-2">
                                        {quest.reward.type === 'coins' ? <CoinStack coins={quest.reward.amount ?? 0} className="w-12 h-10" /> : <span className="text-3xl">🃏</span>}
                                        <div className="fc-head text-[0.8rem] text-[#ffc83d] mt-1">{quest.reward.type === 'coins' ? (quest.reward.amount ?? 0).toLocaleString() : t('quests.cardReward', { id: quest.reward.cardId ?? '' })}</div>
                                    </div>
                                    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                                        <div className="fc-head text-lg leading-tight text-white truncate">{quest.name}</div>
                                        <div className="text-xs text-white/65 leading-snug">{quest.description}</div>
                                        <div className="relative h-5 bg-black/50 border border-white/15 mt-auto">
                                            <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#00ff85] to-[#19d9d0]" style={{ width: pct + '%' }} />
                                            <div className="relative text-center text-[0.7rem] font-black leading-5 text-white">{progress}/{target}</div>
                                        </div>
                                    </div>
                                    <button
                                        disabled={!met}
                                        onClick={() => handleClaimReward(quest)}
                                        className={`fc-btn px-4 self-center min-h-[2.4rem] text-sm ${met ? 'fc-btn-primary' : 'fc-btn-ghost'}`}
                                    >
                                        {met ? t('quests.claim') : t('quests.inProgress')}
                                    </button>
                                </div>
                            );
                        }) : (
                            <div className="col-span-full text-center py-16">
                                <h3 className="fc-title text-3xl text-white">{t('quests.noQuests')}</h3>
                                <p className="text-white/60">{t('quests.noQuestsDesc')}</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
