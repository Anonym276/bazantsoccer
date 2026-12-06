
"use client";

import type { GameConfig, PlayerData, Tournament, User, Bracket, PlayerTournamentData } from "@/lib/definitions";
import type { Match3DResult } from "@/match3d/types";
import { buildMatch3DConfig } from "@/match3d/buildTeams";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { calculateRawSquadRating } from "@/lib/game-logic";
import { useState } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "../ui/alert-dialog";
import { Crown, Swords, Globe } from "lucide-react";
import { useFirestore } from "@/firebase";
import { doc, setDoc } from "firebase/firestore";
import Image from "next/image";
import PenaltyShootoutAI from "../penalty-shootout-ai";
import HeadSoccer from "../head-soccer";
import WorldCupScreen from "./world-cup";
import { useLanguage } from "@/lib/i18n-context";
import { FcBackground, FcButton, FcPanel, FcScreenHeader } from "@/components/fc-ui";

interface TournamentsScreenProps {
    playerData: PlayerData;
    gameConfig: GameConfig;
    setPlayerData: (data: PlayerData) => void;
    setCurrentScreen: (screen: any) => void;
    setIsLoading: (loading: boolean) => void;
    setMatch3DState: (state: { config: import('@/match3d/types').Match3DEngineConfig; onComplete: (result: Match3DResult) => void | Promise<void> } | null) => void;
    user: User;
}

export default function TournamentsScreen({ playerData, gameConfig, setPlayerData, setCurrentScreen, setIsLoading, setMatch3DState, user }: TournamentsScreenProps) {
    const [viewingTournamentId, setViewingTournamentId] = useState<string | null>(null);
    // World Cup — permanentní, bez datového omezení
    const [showWorldCup, setShowWorldCup] = useState(false);

    // Minihrové stavy — nedotčené
    const [penaltyAiMatchState, setPenaltyAiMatchState] = useState<{
        opponentName: string;
        onComplete: (result: { playerWins: boolean }) => void;
    } | null>(null);
    const [headSoccerMatch, setHeadSoccerMatch] = useState<{
        roundKey: keyof Bracket;
        opponentName: string;
        difficulty: 'easy' | 'medium' | 'hard';
    } | null>(null);

    const { toast } = useToast();
    const firestore = useFirestore();
    const { t } = useLanguage();

    const activeTournaments = Object.values(gameConfig.tournaments || {}).filter(tour => tour.active && tour.endDate > Date.now());

    const handleEnterTournament = async (tournament: Tournament) => {
        if (playerData.coins < tournament.entryFee) {
            toast({ variant: "destructive", title: t('common.error'), description: t('tournaments.notEnoughCoins') });
            return;
        }
        if (!playerData.squad || playerData.squad.filter(c => c !== null).length < 6) {
            toast({ variant: "destructive", title: t('common.error'), description: t('tournaments.needFullSquad') });
            return;
        }

        setIsLoading(true);
        try {
            const playerDocRef = doc(firestore, 'users', user.id);

            const initialBracket: Bracket = {
                quarterFinal: { opponent: tournament.opponents.quarterFinal, played: false, won: false },
                semiFinal:    { opponent: tournament.opponents.semiFinal,    played: false, won: false },
                final:        { opponent: tournament.opponents.final,        played: false, won: false },
            };

            const newTournamentData: PlayerTournamentData = {
                tournamentId: tournament.id,
                enteredAt: Date.now(),
                wins: 0,
                currentRound: 1,
                completed: false,
                isWinner: false,
                bracket: initialBracket,
            };

            await setDoc(playerDocRef, {
                coins: playerData.coins - tournament.entryFee,
                tournaments: { ...(playerData.tournaments || {}), [tournament.id]: newTournamentData }
            }, { merge: true });

            setViewingTournamentId(tournament.id);
            toast({ title: t('common.success'), description: t('tournaments.enteredTournament', { name: tournament.name }) });
        } catch (error) {
            console.error("Error entering tournament:", error);
            toast({ variant: "destructive", title: t('common.error'), description: t('tournaments.entryError') });
        } finally {
            setIsLoading(false);
        }
    };

    const handleTournamentMatchComplete = async (tournamentId: string, roundKey: keyof Bracket, result: { playerWins: boolean }) => {
        setIsLoading(true);
        try {
            const playerDocRef = doc(firestore, 'users', user.id);
            const allTournaments = { ...playerData.tournaments };
            const tourneyData = { ...allTournaments[tournamentId] };
            const tournament = gameConfig.tournaments[tournamentId];

            if (!tourneyData || !tournament) throw new Error("Tournament data not found");

            tourneyData.bracket = { ...tourneyData.bracket };
            tourneyData.bracket[roundKey] = { ...tourneyData.bracket[roundKey], played: true, won: result.playerWins };

            if (result.playerWins) {
                tourneyData.wins += 1;

                if (roundKey === 'final') {
                    tourneyData.isWinner = true;
                    tourneyData.completed = true;
                    let newCoins = playerData.coins;
                    let newOwnedCards = [...playerData.ownedCards];

                    if (tournament.reward.type === 'coins' && tournament.reward.amount) {
                        newCoins += tournament.reward.amount;
                    } else if (tournament.reward.type === 'card' && tournament.reward.cardId) {
                        if (!newOwnedCards.includes(tournament.reward.cardId)) {
                            newOwnedCards.push(tournament.reward.cardId);
                        }
                    }
                    await setDoc(playerDocRef, {
                        coins: newCoins,
                        ownedCards: newOwnedCards,
                        tournaments: { ...playerData.tournaments, [tournamentId]: tourneyData }
                    }, { merge: true });
                    toast({ title: t('tournaments.victory'), description: t('tournaments.congratsDetail', { name: tournament.name }) });
                } else {
                    await setDoc(playerDocRef, {
                        tournaments: { ...playerData.tournaments, [tournamentId]: tourneyData }
                    }, { merge: true });
                    toast({ title: t('tournaments.advancedTitle'), description: t('tournaments.advancedToNextRound') });
                }
            } else {
                tourneyData.completed = true;
                await setDoc(playerDocRef, {
                    tournaments: { ...playerData.tournaments, [tournamentId]: tourneyData }
                }, { merge: true });
                toast({ variant: "destructive", title: t('tournaments.lossTitle'), description: t('tournaments.eliminatedFromTournament') });
            }
        } catch (e) {
            console.error("Tournament match completion error:", e);
            toast({ variant: "destructive", title: t('tournaments.savingError') });
        } finally {
            setIsLoading(false);
        }
    };

    // ── WORLD CUP — permanentní mistrovství světa ────────────────────────────
    if (showWorldCup) {
        return (
            <WorldCupScreen
                playerData={playerData}
                gameConfig={gameConfig}
                user={user}
                setCurrentScreen={(s: any) => {
                    // Návrat z WC → zpět do seznamu turnajů
                    if (s === 'menu') { setCurrentScreen('menu'); } else { setShowWorldCup(false); }
                }}
                setIsLoading={setIsLoading}
                setMatch3DState={setMatch3DState}
            />
        );
    }

    // ── PENALTY minihra (zachována beze změny) ──────────────────────────────
    if (penaltyAiMatchState) {
        return (
            <PenaltyShootoutAI
                user={user}
                gameConfig={gameConfig}
                onMatchComplete={(result) => {
                    penaltyAiMatchState.onComplete(result);
                    setPenaltyAiMatchState(null);
                }}
                setIsLoading={setIsLoading}
                opponentName={penaltyAiMatchState.opponentName}
            />
        );
    }

    // ── HEAD SOCCER minihra (zachována beze změny) ──────────────────────────
    if (headSoccerMatch) {
        return (
            <HeadSoccer
                onBack={() => setHeadSoccerMatch(null)}
                teamName={playerData.profile?.displayName || t('tournaments.myTeam')}
                opponentName={headSoccerMatch.opponentName}
                initialDifficulty={headSoccerMatch.difficulty}
                initialGameState="playing"
                onComplete={(result) => {
                    if (viewingTournamentId) {
                        handleTournamentMatchComplete(viewingTournamentId, headSoccerMatch.roundKey, { playerWins: result.playerWins });
                    }
                    setHeadSoccerMatch(null);
                }}
            />
        );
    }

    if (viewingTournamentId) {
        const tournament = gameConfig.tournaments[viewingTournamentId];
        const playerTournamentData = playerData.tournaments?.[viewingTournamentId];

        if (!tournament || !playerTournamentData) {
            setViewingTournamentId(null);
            return null;
        }

        const handlePlayMatch = (roundKey: keyof Bracket) => {
            const match = playerTournamentData.bracket[roundKey];
            if (match.played) return;

            // ── PENALTY turnaj → PenaltyShootoutAI minihra ──────────────────
            if (tournament.matchType === 'penalty') {
                setPenaltyAiMatchState({
                    opponentName: match.opponent.name,
                    onComplete: (result) => handleTournamentMatchComplete(viewingTournamentId!, roundKey, result)
                });
                return;
            }

            // ── HEAD SOCCER turnaj → HeadSoccer minihra ──────────────────────
            if (tournament.matchType === 'match') {
                setHeadSoccerMatch({
                    roundKey,
                    opponentName: match.opponent.name,
                    difficulty: match.opponent.difficulty || 'medium'
                });
                return;
            }

            // ── KLASICKÝ zápasový turnaj → 3D engine ────────────────────────
            if (!playerData.squad || playerData.squad.filter(c => c !== null).length < 6) {
                toast({ variant: "destructive", title: t('common.error'), description: t('tournaments.needFullSquad') });
                return;
            }

            const opponent = {
                name: match.opponent.name,
                rating: match.opponent.rating || calculateRawSquadRating(playerData.squad, gameConfig.cards, playerData)
            };

            try {
                const config = buildMatch3DConfig(playerData, gameConfig, opponent, playerData.profile?.displayName);
                // Turnaj → prodloužení + penalty při remíze
                config.isPlayoff = true;

                setMatch3DState({
                    config,
                    onComplete: async (result: Match3DResult) => {
                        let playerWins: boolean;
                        if (result.homeGoals !== result.awayGoals) {
                            playerWins = result.homeGoals > result.awayGoals;
                        } else if (result.penaltyWinner) {
                            playerWins = result.penaltyWinner === 'H';
                        } else {
                            playerWins = result.homeGoals >= result.awayGoals;
                        }
                        await handleTournamentMatchComplete(viewingTournamentId!, roundKey, { playerWins });
                    }
                });
            } catch (e) {
                console.error("Tournament 3D start error:", e);
                toast({ variant: "destructive", title: t('common.error'), description: t('tournaments.failedToStartMatch') });
            }
        };

        const canPlay = (roundKey: keyof Bracket): boolean => {
            const match = playerTournamentData.bracket[roundKey];
            if (match.played || playerTournamentData.completed) return false;
            if (roundKey === 'quarterFinal') return true;
            if (roundKey === 'semiFinal') return playerTournamentData.bracket.quarterFinal.won;
            if (roundKey === 'final') return playerTournamentData.bracket.semiFinal.won;
            return false;
        };

        const bracketOrder: (keyof Bracket)[] = ['quarterFinal', 'semiFinal', 'final'];
        const roundNames: Record<keyof Bracket, string> = {
            quarterFinal: t('tournaments.quarterfinal'),
            semiFinal: t('tournaments.semifinal'),
            final: t('tournaments.final')
        };

        // Popis herního formátu pro hráče
        const matchTypeLabel: Record<string, string> = {
            penalty: t('tournaments.penaltyShootout'),
            match: t('tournaments.headSoccerMiniGame'),
            classic: t('tournaments.threeDMatch'),
        };

        const curKey = bracketOrder.find(k => canPlay(k)) || null;
        const finished = playerTournamentData.completed;
        return (
            <div className="screen relative">
                <div className="absolute inset-0 z-10 flex flex-col" style={{ background: "linear-gradient(160deg,#04141c 0%,#0a2a36 55%,#0b1a3a 100%)" }}>
                    <div className="px-3 pt-2 flex items-center gap-2" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))" }}>
                        <button onClick={() => setViewingTournamentId(null)} className="w-8 h-8 rounded-full bg-white/10 text-white text-lg">‹</button>
                        <div className="fc-title text-[4.6vh] text-white truncate">{tournament.name}</div>
                    </div>
                    <div className="flex-1 min-h-0 flex gap-3 px-3 pb-3" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))", paddingRight: "max(0.75rem,env(safe-area-inset-right))" }}>
                        <div className="flex-1 min-w-0 flex flex-col gap-2">
                            <div className="relative h-[34%] border border-white/20 overflow-hidden" style={{ background: "linear-gradient(135deg,#6c3bd8,#2f6bf0 40%,#ff7a2a 80%,#ffd33a)" }}>
                                {tournament.imageUrl && <img src={tournament.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" referrerPolicy="no-referrer" />}
                                <div className="absolute inset-0 bg-gradient-to-r from-black/70 to-transparent" />
                                <div className="absolute left-3 bottom-2 text-white">
                                    <div className="fc-title text-[4vh] leading-none">{tournament.name}</div>
                                    <div className="text-[2vh] text-white/80">{matchTypeLabel[tournament.matchType] ?? ''}</div>
                                </div>
                            </div>
                            <div className="flex-1 min-h-0 flex items-center gap-1 overflow-x-auto bg-black/35 border border-white/10 px-2">
                                {bracketOrder.map((roundKey, i) => {
                                    const match = playerTournamentData.bracket[roundKey];
                                    if (!match) return null;
                                    const done = match.played && match.won, lost = match.played && !match.won, cur = curKey === roundKey;
                                    return (
                                        <div key={roundKey} className="flex items-center shrink-0">
                                            <div className={"w-[19vh] border text-center py-2 " + (done ? "border-[#19e08a] bg-[#19e08a]/15" : lost ? "border-red-500/60 bg-red-500/10" : cur ? "border-white bg-white/10" : "border-white/15 bg-black/40 opacity-70")}>
                                                <div className="text-[1.6vh] text-white/60">{roundNames[roundKey]}</div>
                                                <div className="text-[3.6vh]">{done ? "✅" : lost ? "❌" : cur ? "⚽" : "🔒"}</div>
                                                <div className="text-[1.9vh] text-white fc-head truncate px-1">{match.opponent.name}</div>
                                                <div className="text-[1.5vh] text-white/50">{match.opponent.rating ? "OVR " + match.opponent.rating.toFixed(1) : ""}</div>
                                            </div>
                                            {i < bracketOrder.length - 1 && <span className="text-white/40 px-1">▶</span>}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                        <div className="w-[30vw] flex flex-col gap-2">
                            <div className="bg-black/50 border border-white/15 p-3 text-white text-[2vh] flex-1">
                                <div className="fc-head text-[#19d9d0] text-[2.2vh] mb-1">ENTRY CONDITIONS</div>
                                <div className="flex justify-between"><span className="text-white/60">Format</span><b>{matchTypeLabel[tournament.matchType] ?? ''}</b></div>
                                <div className="flex justify-between"><span className="text-white/60">Status</span><b className={playerTournamentData.isWinner ? "text-[#ffe27a]" : finished ? "text-red-400" : "text-[#19e08a]"}>{playerTournamentData.isWinner ? t('tournaments.winner') : finished ? t('tournaments.over') : "IN PROGRESS"}</b></div>
                                {tournament.endDate && <div className="flex justify-between"><span className="text-white/60">Ends in</span><b className="text-[#19e08a]">{(() => { const ms = tournament.endDate - Date.now(); if (ms <= 0) return '—'; const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000); return d > 0 ? d + 'd ' + h + 'h' : h + 'h'; })()}</b></div>}
                            </div>
                            {curKey
                                ? <button onClick={() => handlePlayMatch(curKey)} className="h-[8vh] bg-[#19e08a] text-black fc-head text-[3vh]" style={{ clipPath: "polygon(0 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%)" }}>{playerTournamentData.bracket[curKey].played ? t('tournaments.played') : t('tournaments.play')}</button>
                                : <div className="h-[8vh] bg-white/10 border border-white/25 text-white fc-head text-[2.6vh] flex items-center justify-center">{playerTournamentData.isWinner ? "COMPLETED" : "FINISHED"}</div>}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    const typeLabel: Record<string, string> = {
        penalty: t('tournaments.penaltyTournament'),
        match: t('tournaments.headSoccerTournament'),
        classic: t('tournaments.matchTournament'),
    };
    const fmtLeft = (end: number) => {
        const ms = end - Date.now();
        if (ms <= 0) return '—';
        const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000);
        return d > 0 ? `${d}d ${h}h` : `${h}h ${Math.floor((ms % 3600000) / 60000)}m`;
    };
    const Chip = ({ children }: { children: React.ReactNode }) => (
        <span className="inline-flex items-center gap-1 bg-black/60 border border-white/15 rounded-full px-3 py-1 text-xs font-bold text-white">{children}</span>
    );
    return (
        <div className="screen relative">
            <FcBackground />
            <div className="relative z-10 flex flex-col h-full">
            <FcScreenHeader title={t('tournaments.title')} subtitle={t('mainMenu.career')} onBack={() => setCurrentScreen('menu')} />
            <div className="screen-content overflow-hidden pb-6">
                <div className="flex gap-4 overflow-x-auto snap-x px-4 pb-3 h-full items-stretch" style={{ scrollbarWidth: 'none' }} data-tutorial-id="tournaments-list">
                    {/* WORLD CUP — hlavní karta */}
                    <div className="snap-start shrink-0 w-[min(80vw,26rem)] relative overflow-hidden border-2 border-[#ffc83d]/70 flex flex-col justify-end" style={{ background: 'linear-gradient(160deg,#8a6a1f 0%,#3a2a00 45%,#06161e 100%)' }}>
                        <img src="/events/photos/p7005685.jpg" alt="" className="absolute inset-0 w-full h-full object-cover opacity-60" />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
                        <div className="relative p-4 space-y-2">
                            <span className="inline-block bg-[#ffc83d] text-black text-[0.7rem] font-black px-2 py-0.5 tracking-widest">FEATURED</span>
                            <div className="fc-title text-4xl text-white leading-none flex items-center gap-2"><Globe className="h-7 w-7 text-yellow-400" />{t('tournaments.worldCup.screenTitle')}</div>
                            <div className="text-xs text-white/70">{t('tournaments.worldCup.summaryDescription')}</div>
                            <div className="flex flex-wrap gap-1.5">
                                <Chip>🎟 {t('tournaments.reward', { amount: 100 })}</Chip>
                                <Chip>🏆 {t('tournaments.worldCup.winnerReward', { amount: '1 000' })}</Chip>
                            </div>
                            <Button className="w-full bg-[#ffc83d] hover:bg-[#ffd75e] text-black font-black uppercase italic tracking-wide" onClick={() => setShowWorldCup(true)}>
                                <Globe className="mr-2 h-4 w-4" /> {t('tournaments.worldCup.enterButton')}
                            </Button>
                        </div>
                    </div>

                    {activeTournaments.map(tournament => {
                        const isEntered = !!playerData.tournaments?.[tournament.id];
                        return (
                            <div key={tournament.id} className="snap-start shrink-0 w-[min(68vw,22rem)] relative overflow-hidden border border-white/20 flex flex-col justify-end bg-[#0a1f2c]">
                                {tournament.imageUrl && (
                                    <Image src={tournament.imageUrl} alt={tournament.name} fill sizes="400px" className="object-cover" referrerPolicy="no-referrer" />
                                )}
                                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent" />
                                <span className="absolute top-2 left-2 bg-black/70 text-white text-[0.7rem] font-black px-2 py-0.5 tracking-widest">{typeLabel[tournament.matchType] ?? tournament.matchType}</span>
                                <span className="absolute top-2 right-2 bg-black/70 text-[#00ff85] text-[0.7rem] font-black px-2 py-0.5">⏱ {fmtLeft(tournament.endDate)}</span>
                                <div className="relative p-4 space-y-2">
                                    <div className="fc-title text-3xl text-white leading-tight">{tournament.name}</div>
                                    <div className="flex flex-wrap gap-1.5">
                                        <Chip>🎟 {t('tournaments.reward', { amount: tournament.entryFee })}</Chip>
                                        <Chip>🏆 {tournament.reward.type === 'coins' ? t('tournaments.reward', { amount: tournament.reward.amount ?? 0 }) : t('tournaments.rewardCard', { cardId: tournament.reward.cardId ?? '' })}</Chip>
                                    </div>
                                    {isEntered ? (
                                        <Button className="w-full bg-[#00ff85] hover:bg-[#33ffa0] text-black font-black" onClick={() => setViewingTournamentId(tournament.id)}>{t('tournaments.bracket')}</Button>
                                    ) : (
                                        <AlertDialog>
                                            <AlertDialogTrigger asChild>
                                                <Button className="w-full bg-[#00ff85] hover:bg-[#33ffa0] text-black font-black" disabled={playerData.coins < tournament.entryFee}>{t('tournaments.enter')}</Button>
                                            </AlertDialogTrigger>
                                            <AlertDialogContent>
                                                <AlertDialogHeader>
                                                    <AlertDialogTitle>{t('tournaments.confirmEntryTitle')}</AlertDialogTitle>
                                                    <AlertDialogDescription>
                                                        {t('tournaments.confirmEntryDetail', { fee: tournament.entryFee, name: tournament.name })}
                                                    </AlertDialogDescription>
                                                </AlertDialogHeader>
                                                <AlertDialogFooter>
                                                    <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                                                    <AlertDialogAction onClick={() => handleEnterTournament(tournament)}>{t('tournaments.enter')}</AlertDialogAction>
                                                </AlertDialogFooter>
                                            </AlertDialogContent>
                                        </AlertDialog>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                    {activeTournaments.length === 0 && (
                        <div className="shrink-0 w-[min(60vw,20rem)] flex flex-col items-center justify-center text-center text-white/70 border border-dashed border-white/20 p-6">
                            <h3 className="text-xl font-bold">{t('tournaments.noActiveTitle')}</h3>
                            <p className="text-sm">{t('tournaments.tryLater')}</p>
                        </div>
                    )}
                </div>
            </div>
            </div>
        </div>
    );
}
