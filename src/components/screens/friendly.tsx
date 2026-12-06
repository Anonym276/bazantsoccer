"use client";

import type { GameConfig, PlayerData } from "@/lib/definitions";
import type { Match3DResult } from "@/match3d/types";
import { buildMatch3DConfig, buildWCMatch3DConfig, WC_CC_MAP } from "@/match3d/buildTeams";
import { WC_TEAMS } from "@/lib/world-cup-data";
import { LEAGUE_TEAMS } from "@/lib/teams";
import { FcBackground, FcPanel, FcScreenHeader, FcTabs, FcButton } from "@/components/fc-ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { calculateRawSquadRating, generateAIOpponent } from "@/lib/game-logic";
import { useToast } from "@/hooks/use-toast";
import { useFirestore } from "@/firebase";
import { doc, setDoc, getDoc } from "firebase/firestore";
import { useMemo, useState } from "react";
import { Swords } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";

interface FriendlyScreenProps {
    playerData: PlayerData;
    gameConfig: GameConfig;
    setCurrentScreen: (screen: any) => void;
    setMatch3DState: (state: { config: import('@/match3d/types').Match3DEngineConfig; onComplete: (result: Match3DResult) => void | Promise<void> } | null) => void;
    setIsLoading: (loading: boolean) => void;
    user: { id: string; displayName?: string };
    /** ONLINE PvP: vyzvat reálného hráče (stejná funkce jako "Vyzvat" u kamarádů). */
    onChallenge?: (friend: any) => void | Promise<void>;
}

export default function FriendlyScreen({ playerData, gameConfig, setCurrentScreen, setMatch3DState, setIsLoading, user, onChallenge }: FriendlyScreenProps) {
    const { toast } = useToast();
    const { t } = useLanguage();
    const firestore = useFirestore();

    const squadRating = calculateRawSquadRating(playerData.squad, gameConfig.cards, playerData);
    const settings = gameConfig.settings;

    // 5 náhodných soupeřů
    const opponents = useMemo(() =>
        Array.from({ length: 5 }, () => generateAIOpponent(squadRating, settings.aiRatingRange)),
    [squadRating, settings.aiRatingRange]);

    const handlePlay = (opponent: { name: string; rating: number }) => {
        if (!playerData.squad || playerData.squad.filter(c => c !== null).length < 6) {
            toast({ variant: "destructive", title: t('common.error'), description: t('friendly.needFullSquad') });
            return;
        }
        try {
            const config = buildMatch3DConfig(playerData, gameConfig, opponent, playerData.profile?.displayName);
            setMatch3DState({
                config,
                onComplete: async (result: Match3DResult) => {
                    setIsLoading(true);
                    try {
                        if (!firestore) return;
                        // Přátelák: +chemistry, žádné coins/liga
                        const chemReward = 1;
                        const playerDocRef = doc(firestore, 'users', user.id);
                        const win = result.homeGoals > result.awayGoals;
                        const draw = result.homeGoals === result.awayGoals;
                        const msg = draw
                            ? t('friendly.drawScore', { a: result.homeGoals, b: result.awayGoals })
                            : win
                                ? t('friendly.winScoreChem', { a: result.homeGoals, b: result.awayGoals, chem: chemReward })
                                : t('friendly.loseScore', { a: result.homeGoals, b: result.awayGoals });
                        toast({ title: win ? t('friendly.winTitle') : draw ? t('friendly.drawTitle') : t('friendly.loseTitle'), description: msg });
                        // Uložení: statistiky + friendlyMatchesPlayed
                        const stats = { ...(playerData.stats || {}), friendlyMatchesPlayed: ((playerData.stats as any)?.friendlyMatchesPlayed || 0) + 1 };
                        await setDoc(playerDocRef, { stats }, { merge: true });
                    } catch (e) {
                        console.error("Friendly result save error:", e);
                    } finally {
                        setIsLoading(false);
                    }
                }
            });
        } catch (e) {
            console.error("Friendly 3D start error:", e);
            toast({ variant: "destructive", title: t('common.error'), description: t('friendly.failedToStart') });
        }
    };

    // ── H2H režim "International": hraješ za národní tým proti náhodnému národnímu týmu ──
    const [mode, setMode] = useState<'online' | 'classic' | 'intl'>('online');
    const [joinId, setJoinId] = useState('');
    const [joining, setJoining] = useState(false);
    const copyId = async () => { try { await navigator.clipboard.writeText(user.id); toast({ title: 'Match ID zkopírováno' }); } catch { toast({ variant: 'destructive', title: 'Nelze zkopírovat', description: user.id }); } };
    const joinMatch = async () => {
        const id = joinId.trim();
        if (!id || !onChallenge) return;
        if (id === user.id) { toast({ variant: 'destructive', title: 'To je tvoje vlastní ID' }); return; }
        setJoining(true);
        try {
            const snap = await getDoc(doc(firestore, 'users', id));
            if (!snap.exists()) { toast({ variant: 'destructive', title: 'Hráč s tímto ID neexistuje' }); return; }
            const d: any = snap.data();
            await onChallenge({ id, email: d.email || '', displayName: d.displayName || 'Hráč', isAdmin: !!d.isAdmin });
        } catch (e) {
            toast({ variant: 'destructive', title: 'Připojení se nezdařilo' });
        } finally { setJoining(false); }
    };
    const sortedTeams = useMemo(() => [...WC_TEAMS].sort((a, b) => b.ovr - a.ovr), []);
    const [myTeamId, setMyTeamId] = useState<string>(sortedTeams[0]?.id);
    const myTeam = sortedTeams.find(tm => tm.id === myTeamId) || sortedTeams[0];
    const intlOpps = useMemo(() => {
        const pool = sortedTeams.filter(tm => tm.id !== myTeamId);
        return [...pool].sort(() => Math.random() - 0.5).slice(0, 5);
    }, [sortedTeams, myTeamId]);
    const flag = (id: string) => `https://flagcdn.com/w80/${(WC_CC_MAP[id] ?? id).toLowerCase()}.png`;

    const [clubQ, setClubQ] = useState('');
    const clubs = useMemo(() => {
        const q = clubQ.trim().toLowerCase();
        return (q ? LEAGUE_TEAMS.filter(c => c.toLowerCase().includes(q)) : LEAGUE_TEAMS).slice(0, 14);
    }, [clubQ]);
    const playClub = (club: string) => handlePlay({ name: club, rating: generateAIOpponent(squadRating, settings.aiRatingRange).rating });

    const handleIntl = (opp: any) => {
        try {
            const config = buildWCMatch3DConfig(myTeam, opp, false);
            setMatch3DState({
                config,
                onComplete: async (result: Match3DResult) => {
                    const win = result.homeGoals > result.awayGoals;
                    const draw = result.homeGoals === result.awayGoals;
                    toast({ title: win ? t('friendly.winTitle') : draw ? t('friendly.drawTitle') : t('friendly.loseTitle'), description: `${result.homeGoals} : ${result.awayGoals}` });
                }
            });
        } catch (e) {
            console.error("H2H international start error:", e);
            toast({ variant: "destructive", title: t('common.error'), description: t('friendly.failedToStart') });
        }
    };

    const tier = (r: number) => r >= 85 ? ['ELITE', '#ffd54a'] : r >= 75 ? ['GOLD', '#e3b341'] : r >= 65 ? ['SILVER', '#c4ccd6'] : ['BRONZE', '#c98a55'];

    return (
        <div className="screen relative">
            <FcBackground />
            <FcScreenHeader title="HEAD TO HEAD" subtitle="Přátelák" onBack={() => setCurrentScreen('menu')} />
            <div className="screen-content relative z-10 px-6 pb-6" style={{ paddingLeft: 'calc(1.5rem + env(safe-area-inset-left))', paddingRight: 'calc(1.5rem + env(safe-area-inset-right))' }}>
                <div className="mb-4"><FcTabs tabs={[{ key: 'online', label: 'QUICK MATCH' }, { key: 'classic', label: 'VS AI · CLASSIC' }, { key: 'intl', label: 'VS AI · INTERNATIONAL' }]} value={mode} onChange={(k) => setMode(k as any)} /></div>

                {mode === 'online' && (
                    <div className="grid gap-4 md:grid-cols-2 mb-5">
                        <FcPanel className="p-4">
                            <div className="fc-title text-xl mb-1">CREATE MATCH</div>
                            <div className="text-sm text-white/70 mb-3">Pošli své Match ID kamarádovi. Když ho zadá do JOIN, přijde ti výzva k zápasu proti skutečnému hráči.</div>
                            <div className="rounded-lg bg-black/40 border border-white/10 px-3 py-2 text-xs break-all mb-3 select-all">{user.id}</div>
                            <FcButton className="w-full" shine onClick={copyId}>ZKOPÍROVAT MATCH ID</FcButton>
                        </FcPanel>
                        <FcPanel className="p-4">
                            <div className="fc-title text-xl mb-1">JOIN</div>
                            <div className="text-sm text-white/70 mb-3">Zadej Match ID soupeře a vyzvi ho.</div>
                            <input value={joinId} onChange={e => setJoinId(e.target.value)} placeholder="Match ID" className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-sm text-white mb-3 outline-none focus:border-[#00ff85]" />
                            <FcButton className="w-full" shine onClick={joinMatch} disabled={joining || !joinId.trim() || !onChallenge}>{joining ? 'PŘIPOJUJI…' : 'ENTER'}</FcButton>
                            <button className="mt-3 w-full text-xs tracking-[0.2em] uppercase text-white/60 underline" onClick={() => setCurrentScreen('friends')}>Nebo vyzvi kamaráda ze seznamu</button>
                        </FcPanel>
                    </div>
                )}

                {mode === 'intl' && (
                    <div className="mb-5">
                        <div className="text-[0.75rem] font-bold tracking-[0.22em] uppercase text-white/55 mb-2">Vyber svůj národní tým</div>
                        <div className="flex gap-2 overflow-x-auto pb-2" style={{ scrollbarWidth: 'none' }}>
                            {sortedTeams.map(tm => (
                                <button key={tm.id} onClick={() => setMyTeamId(tm.id)}
                                    className={`flex-shrink-0 w-[5.2rem] rounded-xl px-2 py-2 text-center border transition ${tm.id === myTeamId ? 'border-[#00ff85] bg-[#00ff85]/15' : 'border-white/10 bg-white/5'}`}>
                                    <img src={flag(tm.id)} alt="" className="w-10 h-7 object-cover mx-auto rounded-sm" />
                                    <div className="fc-title text-sm mt-1 text-white truncate">{tm.name}</div>
                                    <div className="text-[0.7rem] font-bold" style={{ color: tier(tm.ovr)[1] }}>{Math.round(tm.ovr)}</div>
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {mode === 'classic' && (
                    <div className="mb-5">
                        <div className="text-[0.75rem] font-bold tracking-[0.22em] uppercase text-white/55 mb-2">Vyber klub soupeře</div>
                        <input value={clubQ} onChange={e => setClubQ(e.target.value)} placeholder="Hledat klub…" className="w-full mb-2 px-3 py-2 rounded-md bg-black/40 border border-white/15 text-white text-sm outline-none focus:border-[#00ff85]" />
                        <div className="flex gap-2 overflow-x-auto pb-2" style={{ scrollbarWidth: 'none' }}>
                            {clubs.map(c => (
                                <button key={c} onClick={() => playClub(c)} className="flex-shrink-0 px-3 py-2 rounded-md bg-white/5 border border-white/10 text-white text-sm fc-title whitespace-nowrap hover:border-[#00ff85]">{c}</button>
                            ))}
                        </div>
                    </div>
                )}
                {mode !== 'online' && <div className="text-[0.75rem] font-bold tracking-[0.22em] uppercase text-white/55 mb-2">Soupeři (AI)</div>}
                <div className={mode === 'online' ? 'hidden' : 'grid md:grid-cols-2 lg:grid-cols-3 gap-3'}>
                    {mode === 'classic' ? opponents.map((opponent, index) => {
                        const [tn, tc] = tier(opponent.rating);
                        return (
                            <FcPanel key={index} accent className="p-4 flex items-center gap-4">
                                <div className="w-16 h-20 rounded-lg flex flex-col items-center justify-center" style={{ background: `linear-gradient(160deg, ${tc}, #1b2330)` }}>
                                    <div className="fc-title text-3xl leading-none text-black">{Math.round(opponent.rating)}</div>
                                    <div className="text-[0.6rem] font-black tracking-widest text-black/70">{tn}</div>
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="fc-title text-xl text-white truncate">{opponent.name}</div>
                                    <div className="text-xs text-white/50 mb-2">{t('friendly.ratingLabel', { rating: opponent.rating.toFixed(1) })}</div>
                                    <FcButton className="w-full" shine onClick={() => handlePlay(opponent)} data-tutorial-id={index === 0 ? 'challenge-button' : undefined}>{t('friendly.challengeButton')}</FcButton>
                                </div>
                            </FcPanel>
                        );
                    }) : intlOpps.map((tm) => {
                        const [tn, tc] = tier(tm.ovr);
                        return (
                            <FcPanel key={tm.id} accent className="p-4 flex items-center gap-4">
                                <div className="w-16 h-20 rounded-lg flex flex-col items-center justify-center" style={{ background: `linear-gradient(160deg, ${tc}, #1b2330)` }}>
                                    <img src={flag(tm.id)} alt="" className="w-9 h-6 object-cover rounded-sm mb-1" />
                                    <div className="fc-title text-2xl leading-none text-black">{Math.round(tm.ovr)}</div>
                                    <div className="text-[0.55rem] font-black tracking-widest text-black/70">{tn}</div>
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="fc-title text-xl text-white truncate">{tm.name}</div>
                                    <div className="text-xs text-white/50 mb-2">{myTeam.name} vs {tm.name}</div>
                                    <FcButton className="w-full" shine onClick={() => handleIntl(tm)}>{t('friendly.challengeButton')}</FcButton>
                                </div>
                            </FcPanel>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
