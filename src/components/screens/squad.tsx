"use client";

import FcCard from "@/components/fc-card";
import { FcBackground, FcScreenHeader } from "@/components/fc-ui";
import type { Card as CardType, GameConfig, PlayerData, User, Squad, Formation, TeamRoles } from "@/lib/definitions";
import { FORMATIONS, TACTICS_OPTIONS, CARD_EDITIONS } from "@/lib/definitions";
import { editionLabel, useCustomTemplates } from "@/lib/card-templates";
import { useState, useMemo, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardFooter, CardDescription } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { getEffectiveRating, calculateSquadRating, getSquadChemistryProgress, calculateTeamStats, checkTacticCondition } from "@/lib/game-logic";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Coins, Wrench, Layout, Users, RefreshCw, Brain, Swords, ArrowUpDown, ChevronLeft, ChevronRight, Palette, ShieldCheck, X } from "lucide-react";
import { useFirestore } from "@/firebase";
import { doc, setDoc } from "firebase/firestore";
import Card3D from "../Card3D";
import TrainingScreen from './training';
import CosmeticsScreen from './cosmetics';
import { Label } from "../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from '@/lib/i18n-context';
import { SkillSlotsPanel } from '@/components/skill-slots-panel';

interface SquadScreenProps {
    playerData: PlayerData;
    gameConfig: GameConfig;
    setPlayerData: (data: PlayerData) => void;
    setCurrentScreen: (screen: any) => void;
    setIsLoading: (loading: boolean) => void;
    user: User;
}

// ── Slot na hřišti — tap-to-select, žádný drag-and-drop ──────────────────────
const PositionSlot = ({ position, card, onClick, rating, isTraining, improvedStats, isSelected }: {
    position: string; card: CardType | null; onClick: () => void; rating: number;
    isTraining?: boolean; improvedStats?: { attack: number; defense: number; score: number };
    isSelected?: boolean;
}) => {
    const { t } = useLanguage();
    const getRatingColor = () => {
        if (isSelected) return "border-orange-400";
        if (!card) return "border-muted-foreground";
        if (isTraining) return "border-gray-500";
        if (card.isGoalkeeper) return position === 'GK' ? "border-green-500" : "border-red-500";
        if (position === 'GK') return "border-red-500";
        const effectiveAttack = card.attack + (improvedStats?.attack || 0);
        const effectiveDefense = card.defense + (improvedStats?.defense || 0);
        const isAttacker = effectiveAttack >= effectiveDefense + 3;
        const isDefender = effectiveDefense >= effectiveAttack + 3;
        const attackPos = ['ST', 'LW', 'RW', 'LF', 'RF', 'CF', 'LAM', 'RAM'];
        const midfieldPos = ['CM', 'CAM', 'CDM', 'LM', 'RM'];
        const defensePos = ['CB', 'LB', 'RB', 'LWB', 'RWB'];
        if (isAttacker && attackPos.includes(position)) return "border-green-500";
        if (isDefender && defensePos.includes(position)) return "border-green-500";
        if (!isAttacker && !isDefender && midfieldPos.includes(position)) return "border-green-500";
        return "border-yellow-500";
    };

    return (
        <div
            className={cn(
                "relative cursor-pointer transition-all duration-200 select-none",
                isSelected && "scale-110 drop-shadow-[0_0_12px_rgba(251,146,60,0.8)]"
            )}
            onClick={isTraining ? undefined : onClick}
            style={{ touchAction: 'manipulation' }}
        >
            <Card3D card={card} improvedStats={improvedStats} className={cn(
                "border-2",
                getRatingColor(),
                isTraining ? "cursor-not-allowed grayscale" : "cursor-pointer",
                isSelected && "ring-2 ring-orange-400 ring-offset-1 ring-offset-black"
            )}>
                <div className="absolute top-1 left-1 bg-black/80 text-white px-2 py-0.5 rounded text-[10px] font-black z-10 uppercase">{position}</div>
                {card && <div className="absolute bottom-1 right-1 bg-primary text-white px-2 py-0.5 rounded text-sm font-black z-10">{Math.round(rating)}</div>}
                {isTraining && <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-20 font-bold text-white tracking-widest uppercase">{t('team.training')}</div>}
                {isSelected && <div className="absolute inset-0 bg-orange-400/10 rounded pointer-events-none animate-pulse" />}
            </Card3D>
        </div>
    );
};

export default function SquadScreen({ playerData, gameConfig, setPlayerData, setCurrentScreen, setIsLoading, user }: SquadScreenProps) {
    const { t } = useLanguage();
    const { current: currentChemistryCount, level: currentChemistryBonus } = getSquadChemistryProgress(playerData);
    const [currentSquadView, setCurrentSquadView] = useState<
        | "menu"
        | "builder"
        | "training"
        | "cosmetics"
    >("menu");
    const [isPlayersMenuOpen, setIsPlayersMenuOpen] = useState(false);
    const [isCollectionOpen, setIsCollectionOpen] = useState(false);
    const [isTacticsMenuOpen, setIsTacticsMenuOpen] = useState(false);
    const fromMyTeamRef = useRef(false);
    const [editTab, setEditTab] = useState<'ROLES' | 'SKILL MOVES'>('ROLES');
    const [isRolesMenuOpen, setIsRolesMenuOpen] = useState(() => {
        // TEAM EDITING z My Team rovnou otevře menu rolí / skill moves
        try { if (typeof window !== 'undefined' && sessionStorage.getItem('fc_open_roles')) { sessionStorage.removeItem('fc_open_roles'); fromMyTeamRef.current = true; return true; } } catch {}
        return false;
    });
    
    // Local state for Role assignment
    const [localRoles, setLocalRoles] = useState<TeamRoles>(playerData.teamRoles || {
        captain: null,
        penaltyTaker: null,
        leftCorner: null,
        rightCorner: null,
        shortFreeKick: null,
        longFreeKick: null,
    });

    const [viewingCardId, setViewingCardId] = useState<string | null>(null);
    // Tap-to-swap: index vybraného slotu na trávníku (null = nic nevybráno)
    const [selectedSlotIndex, setSelectedSlotIndex] = useState<number | null>(null);

    const [rolePick, setRolePick] = useState<keyof TeamRoles | null>(null);
    // Sync local roles when modal opens
    useEffect(() => {
        if (isRolesMenuOpen) {
            setLocalRoles(playerData.teamRoles || {
                captain: null,
                penaltyTaker: null,
                leftCorner: null,
                rightCorner: null,
                shortFreeKick: null,
                longFreeKick: null,
            });
        }
    }, [isRolesMenuOpen, playerData.teamRoles]);
    const [sortOrder, setSortOrder] = useState<string>("ovr-desc");
    const [ratingFilter, setRatingFilter] = useState<string>("");
    const [positionFilter, setPositionFilter] = useState<string>("all");
    const [editionFilter, setEditionFilter] = useState<string>("all");
    const { toast } = useToast();
    const firestore = useFirestore();

    const tplMap = useCustomTemplates();

    const availableEditions = useMemo(() => Array.from(new Set([...CARD_EDITIONS, ...(gameConfig.customEditions || [])])).filter(e => !((gameConfig as any).hiddenEditions || []).includes(e)), [gameConfig.customEditions]);

    const currentSquad = playerData.squad || Array(11).fill(null);
    const currentFormationName = playerData.formation || "4-3-3";
    const currentFormation = FORMATIONS[currentFormationName] || FORMATIONS["4-3-3"];
    const positions = currentFormation.positions;

    const squadRating = calculateSquadRating(currentSquad, gameConfig.cards, playerData);

    const sortedOwnedCards = useMemo(() => {
        const owned = (playerData.ownedCards || []).filter(id => !playerData.cardTrainings?.[id]).map(id => gameConfig.cards[id]).filter(Boolean);
        return owned.sort((a, b) => {
            if (sortOrder === "ovr-desc") return b.overall - a.overall;
            if (sortOrder === "ovr-asc") return a.overall - b.overall;
            if (sortOrder === "price-desc") return b.price - a.price;
            if (sortOrder === "price-asc") return a.price - b.price;
            return 0;
        });
    }, [playerData.ownedCards, gameConfig.cards, sortOrder]);

    const sortedUnassignedCards = useMemo(() => {
        return sortedOwnedCards.filter(c => !currentSquad.includes(c.id));
    }, [sortedOwnedCards, currentSquad]);

    const teamStats = useMemo(() => {
        return calculateTeamStats(currentSquad, gameConfig.cards, currentFormationName, playerData.improvedPlayers);
    }, [currentSquad, gameConfig.cards, currentFormationName, playerData.improvedPlayers]);

    const activeTrainingPlayerIds = useMemo(() => {
        return (playerData.activeIndividualTrainings || []).filter(t => !t.isCompleted).map(t => t.playerId);
    }, [playerData.activeIndividualTrainings]);

    const applyFilters = (card: CardType) => {
        if (ratingFilter && ratingFilter.trim() !== '') {
            const rating = parseInt(ratingFilter);
            if (!isNaN(rating) && card.overall !== rating) return false;
        }
        if (positionFilter !== 'all') {
            const attack = card.attack;
            const defense = card.defense;
            if (positionFilter === 'attacker') {
                if (!(attack > defense + 2 && !card.isGoalkeeper)) return false;
            } else if (positionFilter === 'midfielder') {
                if (!(Math.abs(attack - defense) <= 2 && !card.isGoalkeeper)) return false;
            } else if (positionFilter === 'defender') {
                if (!(defense > attack + 2 && !card.isGoalkeeper)) return false;
            } else if (positionFilter === 'goalkeeper') {
                if (!card.isGoalkeeper) return false;
            }
        }
        if (editionFilter !== 'all') {
            if ((card.edition || 'basic') !== editionFilter) return false;
        }
        return true;
    };

    const filteredUnassignedCards = useMemo(() => {
        return sortedUnassignedCards.filter(applyFilters);
    }, [sortedUnassignedCards, ratingFilter, positionFilter, editionFilter]);

    const filteredOwnedCards = useMemo(() => {
        return sortedOwnedCards.filter(applyFilters);
    }, [sortedOwnedCards, ratingFilter, positionFilter, editionFilter]);

    const validTactics = useMemo(() => {
        return TACTICS_OPTIONS.map(tactic => ({
            ...tactic,
            isValid: checkTacticCondition(tactic.id, teamStats),
        }));
    }, [teamStats]);

    const saveSquad = async (newSquad: Squad, newFormation?: string) => {
        setIsLoading(true);
        try {
            const playerDocRef = doc(firestore, 'users', user.id);
            const updateData: any = { squad: newSquad };
            if (newFormation) updateData.formation = newFormation;
            await setDoc(playerDocRef, updateData, { merge: true });
            return true;
        } catch (error) {
            toast({ variant: "destructive", title: t('common.error'), description: t('team.saveFail') });
            return false;
        } finally {
            setIsLoading(false);
        }
    };

    const handleFormationChange = async (newFormation: string) => await saveSquad(currentSquad, newFormation);

    // ── Tap-to-Swap: 1. klik = vybere slot, 2. klik = prohodí ─────────────────
    const handleSlotClick = (idx: number) => {
        if (selectedSlotIndex !== null && selectedSlotIndex !== idx) {
            // 2. klik na jiný slot → prohodit hráče na trávníku
            const newSquad = [...currentSquad];
            const tmp = newSquad[selectedSlotIndex];
            newSquad[selectedSlotIndex] = newSquad[idx];
            newSquad[idx] = tmp;
            saveSquad(newSquad);
            setSelectedSlotIndex(null);
        } else {
            // 1. klik → vybrat tento slot a otevřít panel
            setSelectedSlotIndex(idx);
            setIsPlayersMenuOpen(true);
        }
    };

    // Klik na kartu v panelu → umístit do vybraného slotu, nebo zobrazit detail
    const handlePanelCardClick = async (cardId: string) => {
        if (selectedSlotIndex !== null) {
            const newSquad = [...currentSquad];
            // Pokud je karta už jinde v sestavě → prohodit
            const existingIdx = newSquad.indexOf(cardId);
            if (existingIdx !== -1) {
                newSquad[existingIdx] = newSquad[selectedSlotIndex];
            }
            newSquad[selectedSlotIndex] = cardId;
            await saveSquad(newSquad);
            setSelectedSlotIndex(null);
            setIsPlayersMenuOpen(false);
        } else {
            // Žádný slot nevybrán → zobrazit detail karty
            setViewingCardId(cardId);
        }
    };

    const handleClosePanelX = () => {
        setIsPlayersMenuOpen(false);
        setSelectedSlotIndex(null);
    };

    const handleSellCard = async () => {
        if (!viewingCardId) return;
        const card = gameConfig.cards[viewingCardId];
        const sellPrice = Math.floor(card.price * 0.75);
        setIsLoading(true);
        try {
            const playerDocRef = doc(firestore, 'users', user.id);
            await setDoc(playerDocRef, {
                coins: playerData.coins + sellPrice,
                ownedCards: playerData.ownedCards.filter(c => c !== viewingCardId),
                squad: currentSquad.map(c => c === viewingCardId ? null : c)
            }, { merge: true });
            toast({ title: t('team.soldSuccess'), description: t('team.soldForAmount', { amount: sellPrice }) });
            setViewingCardId(null);
        } catch(e) {
            toast({ variant: 'destructive', title: t('common.error'), description: t('team.sellFail') });
        } finally {
            setIsLoading(false);
        }
    };

    const getBestPlayerForPosition = (availablePlayers: CardType[], targetPosition: string, improvedPlayers?: PlayerData["improvedPlayers"]) => {
        let bestPlayer: CardType | null = null;
        let bestRating = -1;

        for (const player of availablePlayers) {
            const rating = getEffectiveRating(player, targetPosition, improvedPlayers?.[player.id]);
            if (rating > bestRating) {
                bestRating = rating;
                bestPlayer = player;
            }
        }
        return bestPlayer;
    };

    const handleAutobuild = async (formationToUse?: Formation, playersToUse?: CardType[]) => {
        const formation = formationToUse || currentFormation;
        const allOwnedCards = playersToUse || sortedOwnedCards; // sortedOwnedCards is already CardType[]
        const availableForAutobuild = allOwnedCards
            .filter(c => !activeTrainingPlayerIds.includes(c.id)); // No need for .map(id => gameConfig.cards[id]).filter(Boolean) if already CardType[]

        const newSquad: (string | null)[] = Array(11).fill(null);
        const usedPlayerIds = new Set<string>();
        const usedPositionIndices = new Set<number>();
        const tempAvailablePlayers = [...availableForAutobuild];

        // 1. Place the best Goalkeeper first
        const gkPositionIndex = formation.positions.indexOf("GK");
        if (gkPositionIndex !== -1) {
            let bestGK: CardType | null = null;
            let bestGKOverall = -1;

            for (const player of tempAvailablePlayers) {
                if (player.isGoalkeeper) {
                    const effectiveGKRating = getEffectiveRating(player, "GK", playerData.improvedPlayers?.[player.id]);
                    if (effectiveGKRating > bestGKOverall) {
                        bestGKOverall = effectiveGKRating;
                        bestGK = player;
                    }
                }
            }

            if (bestGK) {
                newSquad[gkPositionIndex] = bestGK.id;
                usedPlayerIds.add(bestGK.id);
                usedPositionIndices.add(gkPositionIndex);
            }
        }

        // 2. Generate all possible player-position scores for remaining players and positions
        interface Assignment { playerId: string; positionIndex: number; rating: number; }
        const potentialAssignments: Assignment[] = [];

        for (const player of tempAvailablePlayers) {
            if (usedPlayerIds.has(player.id)) continue; // Skip already assigned GK

            for (let i = 0; i < formation.positions.length; i++) {
                if (usedPositionIndices.has(i)) continue; // Skip already filled GK position
                
                const position = formation.positions[i];
                const rating = getEffectiveRating(player, position, playerData.improvedPlayers?.[player.id]);
                potentialAssignments.push({ playerId: player.id, positionIndex: i, rating });
            }
        }

        // 3. Sort assignments by rating (descending)
        potentialAssignments.sort((a, b) => b.rating - a.rating);

        // 4. Assign players greedily from the sorted list
        for (const assignment of potentialAssignments) {
            const { playerId, positionIndex } = assignment;

            if (!usedPlayerIds.has(playerId) && !usedPositionIndices.has(positionIndex)) {
                newSquad[positionIndex] = playerId;
                usedPlayerIds.add(playerId);
                usedPositionIndices.add(positionIndex);
            }
        }

        // If called from handleAutobuild button, save the squad and update player data
        if (!formationToUse && !playersToUse) {
            await saveSquad(newSquad);
            toast({ title: t('common.done'), description: t('team.squadBuilt') });
        }
        
        return newSquad; // Return the new squad for internal use (e.g., recommend formation)
    };

    const handleRecommendFormation = async () => {
        setIsLoading(true);
        let bestFormationName = currentFormationName;
        let highestSquadRating = -Infinity; // Initialize with negative infinity to ensure any valid rating is higher

        // Calculate rating for current formation as baseline
        const currentAutobuildSquad = await handleAutobuild(currentFormation, sortedOwnedCards);
        highestSquadRating = calculateSquadRating(currentAutobuildSquad, gameConfig.cards, playerData);

        for (const fName in FORMATIONS) {
            const formation = FORMATIONS[fName];
            // Generate a hypothetical squad for this formation using the intelligent autobuild logic
            const hypotheticalSquad = await handleAutobuild(formation, sortedOwnedCards);
            const hypotheticalRating = calculateSquadRating(hypotheticalSquad, gameConfig.cards, playerData);

            if (hypotheticalRating > highestSquadRating) {
                highestSquadRating = hypotheticalRating;
                bestFormationName = fName;
            }
        }
        setIsLoading(false);

        if (bestFormationName === currentFormationName) {
            toast({ title: t('team.recommendation'), description: t('team.formOptimal') });
        } else {
            toast({
                title: t('team.recommendedForm'),
                description: t('team.recommendedFormationDetail', { formation: bestFormationName, rating: Math.round(highestSquadRating) }), // Assuming calculateSquadRating returns a number
                action: (
                    <Button variant="outline" className="border-white/20 text-white" onClick={async () => {
                        await saveSquad(await handleAutobuild(FORMATIONS[bestFormationName], sortedOwnedCards), bestFormationName);
                        toast({ title: t('team.formationChanged'), description: t('team.formationSetDetail', { formation: bestFormationName }) });
                    }}>
                        {t('team.useFormationBtn')}
                    </Button>
                ),
            });
        }
    };

    // Map of tactic IDs to their bonuses (positive = attack bonus, negative = defense bonus)
    const TACTICS_BONUSES: Record<string, number> = {
        'all-out-attack': 4,      // +20% goal chance, +10% receive goal (net +4)
        'beton': -3,              // -30% opponent goals, -25% own goals (net -3)
        'balanced': 1,           // +5% ATK and DEF (net +1)
        'counter-attack': 3,     // +15% attack when pressed
        'high-press': 2,          // Reduces opponent ATK by 10%
        'power-play': 3,          // +15% attack in set pieces
        'false-nine': 2,          // Reduces opponent DEF by 10%
        'wing-overload': 2,       // +12% chance against narrow formations
        'low-block': -2,          // -15% opponent efficiency, -20% own attack
        'all-rounder': 2          // +8% total team score
    };

    const handleSelectTactic = async (id: string) => {
        const bonus = TACTICS_BONUSES[id] ?? 1;
        setIsLoading(true);
        try {
            await setDoc(doc(firestore, 'users', user.id), { tactics: id, tacticsBonus: bonus }, { merge: true });
            setIsTacticsMenuOpen(false);
            const tactic = TACTICS_OPTIONS.find(tc => tc.id === id);
            toast({ title: t('team.tacticsSaved'), description: tactic ? `${tactic.name}: ${tactic.effect}` : undefined });
        } catch(e) {
            toast({ variant: "destructive", title: t('common.error') });
        } finally {
            setIsLoading(false);
        }
    };

    const handleSaveRoles = async (newRoles: TeamRoles) => {
        setIsLoading(true);
        try {
            await setDoc(doc(firestore, 'users', user.id), { teamRoles: newRoles }, { merge: true });
            setPlayerData({ ...playerData, teamRoles: newRoles });
            toast({ title: t('team.rolesSaved'), description: t('team.rolesAndSkills') });
        } catch (e) {
            toast({ variant: "destructive", title: t('common.error'), description: t('team.rolesFail') });
        } finally {
            setIsLoading(false);
        }
    };

    const handleConfirmRoles = async () => {
        setIsLoading(true);
        try {
            await setDoc(doc(firestore, 'users', user.id), {
                teamRoles: localRoles,
            }, { merge: true });
            setPlayerData({
                ...playerData,
                teamRoles: localRoles,
            });
            toast({ title: t('team.rolesSaved'), description: t('team.rolesAndSkills') });
            setIsRolesMenuOpen(false);
            if (fromMyTeamRef.current) setCurrentScreen('menu');
        } catch (e) {
            toast({ variant: "destructive", title: t('common.error'), description: t('team.settingsSaveFail') });
        } finally {
            setIsLoading(false);
        }
    };

    const viewingCard = viewingCardId ? gameConfig.cards[viewingCardId] : null;
    const isViewingCardInTraining = viewingCardId ? activeTrainingPlayerIds.includes(viewingCardId) : false;
    const sellPrice = viewingCard ? Math.floor(viewingCard.price * 0.75) : 0;

    return (
        <div className="screen overflow-hidden h-screen flex flex-col relative">
            <FcBackground />
            
            <div className="relative z-10 flex flex-col h-full">
                {/* Header */}
                <FcScreenHeader title="MY TEAM" subtitle={t('common.team')} onBack={() => setCurrentScreen('menu')} right={
                    <div className="bg-black/40 backdrop-blur-md px-4 py-2 rounded-full border border-white/10 flex items-center gap-2">
                        <div className="w-5 h-5 rounded-full bg-yellow-500 flex items-center justify-center text-black font-black text-[10px]">C</div>
                        <span className="fc-title text-lg text-[#ffc83d]">{playerData.coins.toLocaleString()}</span>
                    </div>
                } />

                {currentSquadView === "menu" ? (
                    /* Mini Menu KLUB */
                    <div className="flex-1 flex flex-col items-center justify-center p-8 gap-6 relative">
                        <Button 
                            onClick={() => setCurrentSquadView("cosmetics")}
                            className="absolute top-0 right-4 bg-white/5 hover:bg-white/10 border border-white/10 text-white gap-2 rounded-2xl px-4 py-2 z-20"
                        >
                            <Palette className="h-5 w-5 text-pink-400" />
                            <span className="font-bold uppercase tracking-widest text-xs">{t('team.cosmeticsBtn')}</span>
                        </Button>
                        <div className="grid grid-cols-2 gap-6 w-full max-w-5xl h-[65vh]">
                            <div className="flex flex-col gap-6">
                                <Button 
                                    className="flex-1 fc-panel fc-panel-accent rounded-none italic text-white text-2xl font-black uppercase tracking-tighter hover:scale-[1.02] transition-all shadow-2xl group"
                                    onClick={() => setCurrentScreen('friendly')}
                                >
                                    <div className="flex flex-col items-center">
                                        <Swords className="h-12 w-12 mb-4 text-red-400 group-hover:scale-110 transition-transform" />
                                        <span>{t('team.friendlies')}</span>
                                    </div>
                                </Button>
                            </div>
                            
                            <div className="flex flex-col gap-6">
                                <Button 
                                    className="flex-1 fc-panel fc-panel-accent rounded-none italic text-white text-2xl font-black uppercase tracking-tighter hover:scale-[1.02] transition-all shadow-2xl group"
                                    onClick={() => setIsCollectionOpen(true)}
                                >
                                    <div className="flex flex-col items-center">
                                        <Layout className="h-12 w-12 mb-4 text-yellow-400 group-hover:rotate-6 transition-transform" />
                                        <span>{t('team.collection')}</span>
                                    </div>
                                </Button>

                                <div 
                                    data-tutorial-id="squad-builder-entry"
                                    className="flex-[1.5] relative bg-gradient-to-br from-[#0a6a52] to-[#06161e] border border-[#00ff85]/30 rounded-none shadow-2xl overflow-hidden cursor-pointer hover:brightness-110 transition-all group p-6 flex flex-col justify-between"
                                    onClick={() => setCurrentSquadView("builder")}
                                >
                                    <div className="absolute inset-0 bg-cover opacity-20 group-hover:scale-110 transition-transform duration-1000" style={{backgroundImage: "url('/field.png')"}}></div>
                                    <div className="absolute inset-0 flex flex-col justify-center items-center gap-2 z-0 scale-[0.15] -translate-y-4">
                                        {currentFormation.rows.map((row, rIdx) => (
                                            <div key={rIdx} className="flex justify-center gap-4">
                                                {row.map((pos, pIdx) => {
                                                    let startIdx = 0;
                                                    for(let i=0; i<rIdx; i++) startIdx += currentFormation.rows[i].length;
                                                    const cardId = currentSquad[startIdx + pIdx];
                                                    return <div key={pIdx} className="w-24 h-36 bg-blue-900/50 rounded-lg flex items-center justify-center border-2 border-blue-400/50">{cardId && <Image src={gameConfig.cards[cardId].imageUrl} alt="player" width={80} height={112} className="object-contain" />}</div>
                                                })}
                                            </div>
                                        ))}
                                    </div>
                                    <div className="z-10 flex flex-col">
                                        <span className="text-white/50 font-black text-sm tracking-widest uppercase">{t('team.mySquad')}</span>
                                        <span className="text-white font-black text-4xl uppercase tracking-tighter mt-1">{t('common.team')}</span>
                                    </div>
                                    <div className="z-10 flex items-end justify-between">
                                        <div className="bg-black/30 backdrop-blur-md px-4 py-2 rounded-2xl border border-white/10 flex flex-col">
                                            <span className="text-[10px] font-black text-white/50 uppercase">OVR</span>
                                            <span className="text-2xl font-black text-white">{Math.round(squadRating)}</span>
                                        </div>
                                        <div data-tutorial-id="squad-chemistry" className="bg-black/30 backdrop-blur-md px-4 py-2 rounded-2xl border border-white/10 flex flex-col">
                                            <span className="text-[10px] font-black text-white/50 uppercase">{t('team.chemistry')}</span>
                                            <span className="text-2xl font-black text-white">{currentChemistryCount} <span className="text-base text-white/60">{t('team.chemistryBonusSuffix', { bonus: currentChemistryBonus })}</span></span>
                                        </div>
                                        <div className="w-16 h-16 bg-white/10 rounded-2xl flex items-center justify-center backdrop-blur-sm border border-white/10 group-hover:rotate-12 transition-transform">
                                            <Layout className="text-white h-8 w-8" />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                ) : currentSquadView === "builder" ? (
                    /* Main Squad Builder View — Tap-to-Swap, bez Drag-and-Drop */
                    <>
                    <div className="flex-1 relative flex">
                            {/* Left Side Controls */}
                            <div className="w-[25%] p-6 flex flex-col gap-4 z-20">
                                <div className="fc-panel fc-panel-accent p-4 rounded-none border border-white/10 flex items-center gap-4 mb-4">
                                    <div className="w-14 h-14 rounded-full overflow-hidden border-2 border-[#00ff85] shrink-0 shadow-lg">
                                        <Image src="/logo.png" alt="Logo" width={56} height={56} className="object-cover" />
                                    </div>
                                    <div className="flex flex-col">
                                        <span className="text-white font-black text-xl uppercase tracking-tight truncate w-32">{user.displayName}</span>
                                        <span className="text-[#00ff85] font-black text-sm uppercase">OVR {Math.round(squadRating)}</span>
                                    </div>
                                </div>

                                <Button data-tutorial-id="squad-autobuild-button" onClick={() => handleAutobuild()} className="h-14 bg-white/5 hover:bg-white/10 border-white/10 rounded-none font-black uppercase tracking-widest gap-3">
                                    <RefreshCw className="h-5 w-5" /> {t('team.autoBuild')}
                                </Button>
                                <Button data-tutorial-id="squad-unassigned-players" onClick={() => setIsPlayersMenuOpen(true)} className="h-14 bg-[#00ff85] hover:bg-[#2bffa0] text-black italic rounded-none font-black uppercase tracking-widest gap-3 shadow-lg">
                                    <Users className="h-5 w-5" /> {t('team.playersBtn')}
                                </Button>

                                <div data-tutorial-id="squad-formation" className="fc-panel p-4 flex flex-col gap-2">
                                    <span className="text-[10px] font-black text-white/40 uppercase tracking-[0.2em]">{t('team.formation')}</span>
                                    <Select value={currentFormationName} onValueChange={handleFormationChange}>
                                        <SelectTrigger className="h-10 bg-transparent border-none text-white font-black text-lg p-0">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent className="bg-zinc-900 border-white/10 text-white font-bold">
                                            {Object.keys(FORMATIONS).map(f => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                    <Button onClick={handleRecommendFormation} variant="ghost" className="h-8 text-[10px] font-black text-[#00ff85] hover:text-[#7dffc0] p-0 justify-start">
                                        {t('team.recommendFormationBtn')}
                                    </Button>
                                </div>

                                <Button
                                    onClick={() => setIsRolesMenuOpen(true)}
                                    className="h-14 bg-[#ffc83d] hover:bg-[#ffd666] text-black italic border border-[#ffc83d] rounded-none font-black uppercase tracking-widest gap-3 shadow-lg"
                                >
                                    <ShieldCheck className="h-6 w-6" /> {t('team.rolesBtn')}
                                </Button>

                                <Button data-tutorial-id="squad-tactics-button" onClick={() => setIsTacticsMenuOpen(true)} className="h-14 bg-red-500/80 hover:bg-red-600 rounded-none font-black uppercase tracking-widest gap-3 shadow-lg mt-auto">
                                    <Brain className="h-5 w-5" /> {t('team.tacticsBtn')}
                                </Button>
                            </div>

                            {/* Pitch Area */}
                            <div data-tutorial-id="squad-pitch" className="flex-1 relative flex items-center justify-center pr-12" style={{ backgroundImage: "linear-gradient(180deg, rgba(4,40,28,.55), rgba(3,16,12,.85)), url('/field.png')", backgroundSize: "cover", backgroundPosition: "center", clipPath: "polygon(0 0, 100% 0, 100% 100%, 3% 100%)" }}>
                                <div className="w-full h-full max-h-[85vh] flex flex-col justify-center gap-4 py-8">
                                    {currentFormation.rows.map((row, rIdx) => {
                                        let startIdx = 0;
                                        for(let i=0; i<rIdx; i++) startIdx += currentFormation.rows[i].length;
                                        return (
                                            <div key={rIdx} className="flex justify-center gap-8">
                                                {row.map((pos, pIdx) => {
                                                    const idx = startIdx + pIdx;
                                                    const cardId = currentSquad[idx];
                                                    const isTraining = cardId ? activeTrainingPlayerIds.includes(cardId) : false;
                                                    return (
                                                        <div key={idx} className="w-24 lg:w-28 xl:w-32">
                                                            <PositionSlot
                                                                position={pos} card={cardId ? gameConfig.cards[cardId] : null}
                                                                onClick={() => handleSlotClick(idx)}
                                                                rating={cardId ? getEffectiveRating(gameConfig.cards[cardId], pos, playerData.improvedPlayers?.[cardId]) : 0}
                                                                isTraining={isTraining}
                                                                improvedStats={cardId ? playerData.improvedPlayers?.[cardId] : undefined}
                                                                isSelected={selectedSlotIndex === idx}
                                                            />
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>

                        {/* ── Panel hráčů — tap-to-place, nativní scroll, zavírá jen X ── */}
                        <div className={cn(
                            "fixed top-0 right-0 bottom-0 w-96 bg-[#1a1a1a] border-l border-white/10 z-[100] transform transition-transform duration-300 flex flex-col shadow-2xl",
                            isPlayersMenuOpen ? "translate-x-0" : "translate-x-full"
                        )}>
                            {/* Header panelu */}
                            <div className="p-4 border-b border-white/5 flex flex-col gap-3 shrink-0">
                                <div className="flex justify-between items-center">
                                    <h3 className="font-black text-white uppercase tracking-widest text-lg">
                                        {selectedSlotIndex !== null ? t('team.selectPlayer') : t('team.bench')}
                                    </h3>
                                    {/* Zavírá se VÝHRADNĚ tímto X tlačítkem — scroll nespustí zavření */}
                                    <button
                                        onClick={handleClosePanelX}
                                        className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
                                        style={{ touchAction: 'manipulation' }}
                                    >
                                        <X className="h-5 w-5" />
                                    </button>
                                </div>

                                {/* Hint: vybraný slot */}
                                {selectedSlotIndex !== null && (
                                    <div className="bg-orange-500/20 border border-orange-400/40 rounded-xl px-3 py-2 text-orange-300 text-xs font-bold uppercase tracking-widest animate-pulse">
                                        {t('team.selectSlotHint')}
                                    </div>
                                )}

                                {/* Filtry */}
                                <div className="flex flex-col gap-2">
                                    <Input
                                        placeholder={t('team.ratingPlaceholder')}
                                        value={ratingFilter}
                                        onChange={(e: any) => setRatingFilter(e.target.value)}
                                        className="bg-white/5 border-white/10 text-white placeholder:text-white/30"
                                    />
                                    <Select value={positionFilter} onValueChange={setPositionFilter}>
                                        <SelectTrigger className="bg-white/5 border-white/10 text-white">
                                            <SelectValue placeholder={t('team.allPositions')} />
                                        </SelectTrigger>
                                        <SelectContent className="bg-zinc-900 border-white/10 text-white">
                                            <SelectItem value="all">{t('team.allPositions')}</SelectItem>
                                            <SelectItem value="attacker">{t('team.forward')}</SelectItem>
                                            <SelectItem value="midfielder">{t('team.midfielder')}</SelectItem>
                                            <SelectItem value="defender">{t('team.defender')}</SelectItem>
                                            <SelectItem value="goalkeeper">{t('team.goalkeeper')}</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <Select value={editionFilter} onValueChange={setEditionFilter}>
                                        <SelectTrigger className="bg-white/5 border-white/10 text-white">
                                            <SelectValue placeholder={t('team.allEditions')} />
                                        </SelectTrigger>
                                        <SelectContent className="bg-zinc-900 border-white/10 text-white">
                                            <SelectItem value="all">{t('team.allEditions')}</SelectItem>
                                            {availableEditions.map(ed => (
                                                <SelectItem key={ed} value={ed}>{editionLabel(ed, tplMap)}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>

                            {/* Scrollovatelný seznam karet — touch-action: pan-y zabraňuje zavírání panelu při skrolování */}
                            <div
                                className="flex-1 p-4 overflow-y-auto"
                                style={{ touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' }}
                            >
                                <div className="grid grid-cols-2 gap-3">
                                    {filteredUnassignedCards.map(c => {
                                        const isTraining = activeTrainingPlayerIds.includes(c.id);
                                        return (
                                            <div
                                                key={c.id}
                                                className={cn(
                                                    "relative w-full aspect-[2.5/3.5] rounded-lg overflow-hidden select-none",
                                                    isTraining ? "cursor-not-allowed" : "cursor-pointer active:scale-95 transition-transform"
                                                )}
                                                onClick={isTraining ? undefined : () => handlePanelCardClick(c.id)}
                                                style={{ touchAction: 'manipulation' }}
                                            >
                                                <Card3D card={c} improvedStats={playerData.improvedPlayers?.[c.id]} className={isTraining ? "grayscale" : undefined} />
                                                {isTraining && (
                                                    <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-20 font-bold text-white tracking-widest uppercase rounded-lg">{t('team.training')}</div>
                                                )}
                                                {/* Zelené zvýraznění při hoveru, když je slot vybrán */}
                                                {selectedSlotIndex !== null && !isTraining && (
                                                    <div className="absolute inset-0 bg-orange-400/0 hover:bg-orange-400/15 transition-colors rounded-lg pointer-events-none" />
                                                )}
                                            </div>
                                        );
                                    })}
                                    {filteredUnassignedCards.length === 0 && (
                                        <p className="col-span-2 text-center text-white/30 text-sm font-bold py-8 uppercase tracking-widest">{t('team.emptyBench')}</p>
                                    )}
                                </div>
                            </div>
                        </div>
                    </>
                ) : currentSquadView === "training" ? (
                    /* Training Screen */
                    <TrainingScreen
                        user={user}
                        playerData={playerData}
                        gameConfig={gameConfig}
                        setPlayerData={setPlayerData}
                        setCurrentScreen={setCurrentSquadView} // Pass internal state setter for back navigation
                        setIsLoading={setIsLoading}
                    />
                ) : currentSquadView === "cosmetics" ? (
                    /* Cosmetics Screen */
                    <CosmeticsScreen
                        user={user}
                        playerData={playerData}
                        setPlayerData={setPlayerData}
                        setIsLoading={setIsLoading}
                        setCurrentScreen={setCurrentSquadView} // Use the same internal navigation
                    />
                ) : null}
            </div>

            {/* Collection Overlay */}
            {isCollectionOpen && (
                <div className="fixed inset-0 z-[120] bg-black/95 flex flex-col p-8 animate-in fade-in duration-300">
                    <div className="flex justify-between items-center mb-8">
                        <div className="flex flex-col">
                            <h2 className="text-4xl font-black text-white uppercase tracking-tighter">{t('team.collection')}</h2>
                            <p className="text-white/40 font-bold uppercase tracking-widest text-xs mt-1">{t('team.totalCards', { count: sortedOwnedCards.length })}</p>
                        </div>
                        <div className="flex items-center gap-4">
                            <Input
                                placeholder={t('team.ratingEllipsis')}
                                value={ratingFilter}
                                onChange={(e: any) => setRatingFilter(e.target.value)}
                                className="w-32 bg-white/5 border-white/10 text-white placeholder:text-white/30 h-12 rounded-2xl"
                            />
                            <Select value={positionFilter} onValueChange={setPositionFilter}>
                                <SelectTrigger className="w-40 bg-white/5 border-white/10 text-white h-12 rounded-2xl uppercase text-xs font-black">
                                    <SelectValue placeholder={t('shop.positionPlaceholder')} />
                                </SelectTrigger>
                                <SelectContent className="bg-zinc-900 border-white/10 text-white font-bold">
                                    <SelectItem value="all">{t('common.all')}</SelectItem>
                                    <SelectItem value="attacker">{t('team.forward')}</SelectItem>
                                    <SelectItem value="midfielder">{t('team.midfielder')}</SelectItem>
                                    <SelectItem value="defender">{t('team.defender')}</SelectItem>
                                    <SelectItem value="goalkeeper">{t('team.goalkeeper')}</SelectItem>
                                </SelectContent>
                            </Select>
                            <Select value={editionFilter} onValueChange={setEditionFilter}>
                                <SelectTrigger className="w-40 bg-white/5 border-white/10 text-white h-12 rounded-2xl uppercase text-xs font-black">
                                    <SelectValue placeholder={t('team.editionPlaceholder')} />
                                </SelectTrigger>
                                <SelectContent className="bg-zinc-900 border-white/10 text-white font-bold">
                                    <SelectItem value="all">{t('team.allEditions')}</SelectItem>
                                    {availableEditions.map(ed => (
                                        <SelectItem key={ed} value={ed}>{editionLabel(ed, tplMap).toUpperCase()}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Select value={sortOrder} onValueChange={setSortOrder}>
                                <SelectTrigger className="w-48 bg-white/5 border-white/10 text-white rounded-2xl h-12 font-black uppercase text-xs">
                                    <ArrowUpDown className="mr-2 h-4 w-4" /> <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-zinc-900 border-white/10 text-white font-bold">
                                    <SelectItem value="ovr-desc">{t('team.sortByOvrDesc')}</SelectItem>
                                    <SelectItem value="ovr-asc">{t('team.sortByOvr')}</SelectItem>
                                    <SelectItem value="price-desc">{t('team.sortByPriceDesc')}</SelectItem>
                                    <SelectItem value="price-asc">{t('team.sortByPrice')}</SelectItem>
                                </SelectContent>
                            </Select>
                            <Button variant="ghost" size="icon" onClick={() => setIsCollectionOpen(false)} className="h-14 w-14 rounded-full bg-white/5 hover:bg-white/10 text-white border border-white/10"><ChevronRight className="h-8 w-8" /></Button>
                        </div>
                    </div>
                    <ScrollArea className="flex-1">
                        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-6 pb-12">
                            {filteredOwnedCards.map(c => {
                                const isTraining = activeTrainingPlayerIds.includes(c.id);
                                return (
                                    <div key={c.id} className="relative group cursor-pointer" onClick={() => setViewingCardId(c.id)}>
                                        <div className={cn(isTraining && "grayscale")}>
                                            <Card3D card={c} improvedStats={playerData.improvedPlayers?.[c.id]} />
                                            {isTraining && <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-20 font-bold text-white tracking-widest uppercase rounded-lg">{t('team.training')}</div>}
                                        </div>
                                        <div className="absolute inset-0 bg-blue-500/0 group-hover:bg-blue-500/10 transition-colors rounded-xl"></div>
                                    </div>
                                );
                            })}
                        </div>
                    </ScrollArea>
                </div>
            )}

            {/* Player Detail Slide-out */}
            {viewingCardId && (
                <div className="fixed inset-0 z-[150] flex justify-end bg-black/80 backdrop-blur-md animate-in fade-in duration-300" onClick={() => setViewingCardId(null)}>
                    <div className="w-full max-w-md h-full bg-[#151c28] border-l border-white/10 flex flex-col shadow-2xl p-8 slide-in-from-right duration-500" onClick={e => e.stopPropagation()}>
                        <div className="flex justify-between items-center mb-12">
                            <h3 className="text-2xl font-black text-white uppercase tracking-widest">{t('team.cardInfo')}</h3>
                            <Button variant="ghost" size="icon" onClick={() => setViewingCardId(null)} className="rounded-full hover:bg-white/10 text-white"><ChevronRight className="h-6 w-6" /></Button>
                        </div>
                        <div className="flex-1 flex flex-col items-center">
                            <div className="w-64 h-96 mb-12 shadow-[0_0_50px_rgba(37,99,235,0.2)]">
                                <Card3D card={viewingCard!} interactive={true} improvedStats={viewingCardId ? playerData.improvedPlayers?.[viewingCardId] : undefined} />
                            </div>
                            <div className="w-full space-y-4 mt-auto">
                                {isViewingCardInTraining ? (
                                    <Button disabled className="w-full h-16 bg-gray-600 text-white font-black text-lg uppercase tracking-widest rounded-2xl shadow-xl">{t('team.inTraining')}</Button>
                                ) : (
                                    <Button className="w-full h-16 bg-red-600 hover:bg-red-700 text-white font-black text-lg uppercase tracking-widest rounded-2xl shadow-xl" onClick={handleSellCard}>{t('team.sellForPrice', { amount: sellPrice })}</Button>
                                )}
                                <Button className="w-full h-16 bg-white/5 hover:bg-white/10 text-white font-black text-lg uppercase tracking-widest rounded-2xl border border-white/10" onClick={() => setViewingCardId(null)}>{t('common.close')}</Button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            
            {/* Tactics Modal - existing logic simplified */}
            {isTacticsMenuOpen && (
                <div className="fixed inset-0 z-[200] bg-black/90 p-8 flex items-center justify-center animate-in fade-in">
                    <Card className="w-full max-w-4xl bg-zinc-900 border-white/10 text-white rounded-3xl overflow-hidden shadow-2xl">
                        <CardHeader className="p-8 border-b border-white/5 flex flex-row justify-between items-center">
                            <CardTitle className="text-3xl font-black uppercase italic tracking-tighter">{t('team.tactics')}</CardTitle>
                            <Button data-tutorial-id="tactics-close" variant="ghost" onClick={() => setIsTacticsMenuOpen(false)} className="text-white hover:bg-white/5 h-12 w-12 rounded-full"><ChevronRight className="h-8 w-8" /></Button>
                        </CardHeader>
                        <CardContent className="p-4 md:p-8 grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-6 max-h-[70vh] overflow-y-auto">
                            {validTactics.map(tc => (
                                <div
                                    key={tc.id}
                                    onClick={() => tc.isValid && handleSelectTactic(tc.id)}
                                    className={cn(
                                        "p-6 bg-white/5 rounded-2xl border border-white/10 transition-all group",
                                        tc.isValid ? "cursor-pointer hover:bg-white/10 hover:border-primary/50" : "opacity-50 cursor-not-allowed"
                                    )}
                                >
                                    <h4 className={cn("text-xl font-black uppercase mb-2", tc.isValid ? "group-hover:text-primary" : "text-white/30 transition-colors")}>{tc.name}</h4>
                                    <p className="text-xs text-white/40 uppercase font-bold tracking-widest mb-2">{tc.description}</p>
                                    <p className={cn("text-xs font-bold tracking-widest", tc.isValid ? "text-green-400" : "text-red-400")}>{t('team.tacticsCondition')} {tc.condition}</p>
                                    <p className="text-xs text-white/60 font-bold tracking-widest">{t('team.tacticsEffect')} {tc.effect}</p>
                                    <p className="text-xs text-white/30 font-bold tracking-widest mt-1">{t('team.tacticsRecommended')} {tc.recommended}</p>
                                </div>
                            ))}
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Role Modal — exekutoři standardních situací */}
            {isRolesMenuOpen && (() => {
                const roleDefs: { label: string; key: keyof TeamRoles }[] = [
                    { label: t('team.captain'), key: 'captain' },
                    { label: t('team.shortFreeKick'), key: 'shortFreeKick' },
                    { label: t('team.leftCorner'), key: 'leftCorner' },
                    { label: t('team.rightCorner'), key: 'rightCorner' },
                    { label: t('team.longFreeKick'), key: 'longFreeKick' },
                    { label: t('team.penaltyTaker'), key: 'penaltyTaker' },
                ];
                                const squadIds = (currentSquad as (string | null)[]).filter((id): id is string => !!id && !!gameConfig.cards[id]);
                const cardOf = (id: string | null | undefined) => (id ? gameConfig.cards[id] : null);
                return (
                <div className="fixed inset-0 z-[200] flex flex-col text-white" style={{ background: 'linear-gradient(160deg,#04141c 0%,#0a2a36 55%,#0b1a3a 100%)' }}>
                    <div className="px-3 pt-2 flex items-center gap-2" style={{ paddingLeft: 'max(0.75rem,env(safe-area-inset-left))' }}>
                        <button onClick={() => { setIsRolesMenuOpen(false); if (fromMyTeamRef.current) setCurrentScreen('menu'); }} className="w-8 h-8 rounded-full bg-white/10 text-white text-lg">‹</button>
                        <div className="fc-title text-[4.4vh]">TEAM EDITING</div>
                        <button onClick={handleConfirmRoles} className="ml-auto mr-3 h-[6vh] px-[4vh] bg-[#19e08a] text-black fc-head text-[2.6vh]" style={{ clipPath: 'polygon(0 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%)' }}>CONFIRM</button>
                    </div>
                    <div className="flex-1 min-h-0 flex gap-3 px-3 pb-3" style={{ paddingLeft: 'max(0.75rem,env(safe-area-inset-left))', paddingRight: 'max(0.75rem,env(safe-area-inset-right))' }}>
                        <div className="w-[14vh] flex flex-col gap-2 shrink-0">
                            {['ROLES', 'SKILL MOVES'].map((tb, i) => (
                                <div key={tb} onClick={() => setEditTab(tb as any)} className={"cursor-pointer flex-1 max-h-[12vh] border flex items-center justify-center text-center fc-head text-[1.9vh] " + (tb === editTab ? 'bg-[#19e08a] text-black border-[#19e08a]' : 'bg-black/45 border-white/15 text-white/50')}>{tb}</div>
                            ))}
                        </div>
                        {editTab === 'SKILL MOVES' && (
                          <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-black/45 border border-white/15">
                            <SkillSlotsPanel playerData={playerData} userId={(user as any)?.id} stars={5} setPlayerData={setPlayerData} />
                          </div>)}
                        {editTab === 'ROLES' && <div className="flex-1 min-w-0 grid grid-cols-3 gap-3 content-start overflow-y-auto">
                            {roleDefs.map(r => {
                                const c: any = cardOf(localRoles[r.key] as any);
                                const open = rolePick === r.key;
                                return (
                                    <button key={r.key} onClick={() => setRolePick(open ? null : r.key)} className={"relative flex items-center gap-3 border p-2 text-left " + (open ? 'border-[#19e08a] bg-[#19e08a]/10' : 'border-white/20 bg-black/45')} style={{ minHeight: '20vh' }}>
                                        <div className="w-[13.5vh] h-[17.5vh] shrink-0 flex items-center justify-center overflow-hidden pointer-events-none">
                                            {c && (c.templateId || c.stats) ? <div className="w-full h-full"><FcCard card={c} variant="mini" animated={false} /></div> : c?.imageUrl ? <img src={c.imageUrl} alt="" className="w-full h-full object-cover object-top" referrerPolicy="no-referrer" /> : <span className="text-[5vh] text-white/25">+</span>}
                                        </div>
                                        <div className="min-w-0">
                                            <div className="fc-head text-[2.2vh] text-[#19d9d0] leading-tight">{r.label}</div>
                                            <div className="text-[2vh] truncate">{c ? (c.name || c.id) : '—'}</div>
                                            {c?.overall != null && <div className="fc-title text-[3.2vh] text-[#ffe27a]">{c.overall}</div>}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>}
                        {editTab === 'ROLES' && rolePick && (
                            <div className="w-[30vw] shrink-0 bg-black/55 border border-white/15 p-2 overflow-y-auto space-y-1">
                                <div className="fc-head text-[2vh] text-[#19d9d0]">{roleDefs.find(r => r.key === rolePick)?.label}</div>
                                {squadIds.map(id => {
                                    const c: any = gameConfig.cards[id];
                                    const on = localRoles[rolePick] === id;
                                    return (
                                        <button key={id} onClick={() => { setLocalRoles(prev => ({ ...prev, [rolePick]: id })); setRolePick(null); }} className={"w-full flex items-center gap-2 border px-2 py-1 text-left " + (on ? 'border-[#19e08a] bg-[#19e08a]/15' : 'border-white/15 bg-black/40')}>
                                            {c.imageUrl && <img src={c.imageUrl} alt="" className="w-[6vh] h-[6vh] rounded-full object-cover object-top" referrerPolicy="no-referrer" />}
                                            <span className="flex-1 truncate text-[2vh]">{c.name || c.id}</span>
                                            <span className="fc-head text-[2vh] text-[#ffe27a]">{c.overall}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
                );
            })()}
        </div>
    );
}
