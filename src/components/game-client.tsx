"use client";

import { addPassXp } from '@/lib/star-pass';
import { bumpStat } from '@/lib/cosmetics';
import type {
  User,
  PlayerData,
  GameConfig,
  MatchResult,
  PenaltyShootoutMatch,
  LiveMatch,
} from '@/lib/definitions';
import { useState, useEffect, useCallback } from 'react';
import { signOut } from 'firebase/auth';
import { useAuth, useFirestore, useDatabase, useUser, FirestorePermissionError, errorEmitter } from '@/firebase';
import { Button } from '@/components/ui/button';
import LoadingOverlay from './loading-overlay';
import MainMenuScreen from './screens/main-menu';
import SquadScreen from './screens/squad';
import LeagueScreen from './screens/league';
import ShopScreen from './screens/shop';
import ProfileScreen from './screens/profile';
import AdminScreen from './screens/admin';
import FriendlyScreen from './screens/friendly';
import TournamentsScreen from './screens/tournaments';
import WorldCupScreen from './screens/world-cup';
import QuestsScreen from './screens/quests';
import HelpScreen from './screens/help';
import FriendsScreen from './screens/friends';
import MinigamesScreen from './screens/minigames';
import SituationsScreen from './screens/road-to-victory';
import CosmeticsScreen from './screens/cosmetics';

import MatchSimulation from './match-simulation';
import LiveMatchSimulation from './live-match-simulation';
import Match3DView from './match-3d-view';
import PenaltyShootout from './penalty-shootout';
import HeadSoccer from './head-soccer';
import StadiumTycoonScreen from './screens/stadium-tycoon';
import DailyRewardModal from './daily-reward-modal';
import { useAudio } from './audio-provider';
import { doc, onSnapshot, query, collection, where, limit, setDoc, addDoc, getDocs, deleteDoc } from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';

import { useToast } from '@/hooks/use-toast';
import { useOnboarding, type OnboardingStep } from '@/hooks/use-onboarding';
import { useOnlinePvp } from '@/hooks/use-online-pvp';
import { useOnlineHeadPvp } from '@/hooks/use-online-head-pvp';
import { useOnlinePenaltyPvp } from '@/hooks/use-online-penalty-pvp';
import { PushNotifications } from '@capacitor/push-notifications';
import type { Match3DEngineConfig, Match3DResult } from '@/match3d/types';
import { preloadMatch3DAssets } from '@/match3d/Match3D';
import { useLanguage } from '@/lib/i18n-context';

export type Screen =
  | 'menu'
  | 'squad'
  | 'league'
  | 'friendly'
  | 'tournaments'
  | 'shop'
  | 'quests'
  | 'profile'
  | 'admin'
  | 'help'
  | 'friends'
  | 'minigames'
  | 'goalkeeper'
  | 'striker'
  | 'penalty'
  | 'head-soccer'
  | 'situations'
  | 'training'
  | 'cosmetics'
  | 'world-cup'
  | 'stadium';

interface GameClientProps {
  user: User;
  initialPlayerData: PlayerData;
  gameConfig: GameConfig;
  onLogout: () => void;
  isOffline?: boolean;
}

export default function GameClient({
  user,
  initialPlayerData,
  gameConfig,
  onLogout,
  isOffline = false,
}: GameClientProps) {
  const [playerData, setPlayerData] = useState<PlayerData>(initialPlayerData);
  const [currentScreen, setCurrentScreen] = useState<Screen>('menu');
  const [isLoading, setIsLoading] = useState(false);
  const [
    matchState,
    setMatchState,
  ] = useState<{
    playerRating: number;
    opponent: { name: string; rating: number };
    onComplete?: (result: MatchResult) => void;
    isFriendly?: boolean;
  } | null>(null);
  const [matchResult, setMatchResult] = useState<{ h: number; a: number } | null>(null);
  const [match3DState, setMatch3DState] = useState<{
    config: Match3DEngineConfig;
    onComplete: (result: Match3DResult) => void | Promise<void>;
  } | null>(null);
  const [penaltyMatch, setPenaltyMatch] = useState<PenaltyShootoutMatch | null>(null);
  const [liveMatch, setLiveMatch] = useState<LiveMatch | null>(null);

  const [isDailyRewardModalOpen, setIsDailyRewardModalOpen] = useState(false);

  const auth = useAuth();
  const firestore = useFirestore();
  const database = useDatabase();
  const { playBackgroundMusic, stopBackgroundMusic, playMatchMusic, playPenaltyMusic } = useAudio();
  const { toast } = useToast();
  const { t } = useLanguage();
  const { startOnboarding } = useOnboarding();
  const [tutorialTriggered, setTutorialTriggered] = useState(false);

  // 2026-09-29: warm the 3D player model + animations a few seconds after the menu shows, so
  // the first 3D match starts almost instantly (memoized — later matches reuse the same data).
  useEffect(() => {
    const id = setTimeout(() => preloadMatch3DAssets(), 1200);
    return () => clearTimeout(id);
  }, []);

  // ONLINE PvP -- žije tady (root GameClientu), NE uvnitř FriendsScreen, protože
  // FriendsScreen se při přechodu na jinou obrazovku kompletně odmountuje (viz
  // `screens[currentScreen]` níže) a posluchač příchozích výzev/přijetí by tak umřel.
  const onlinePvp = useOnlinePvp({ firestore, database, user, playerData, gameConfig, setMatch3DState });

  // ONLINE HEAD SOCCER PvP -- stejný důvod žít tady jako u onlinePvp výše (viz
  // hooks/use-online-head-pvp.tsx). Vlastní dedikovaná RTDB místnost, nezávislá na 3D PvP.
  const onlineHeadPvp = useOnlineHeadPvp({ database, user });

  // ONLINE PENALTY PvP -- stejný důvod žít tady jako onlinePvp/onlineHeadPvp výše (viz
  // hooks/use-online-penalty-pvp.tsx). Vlastní dedikovaná RTDB místnost, nezávislá na
  // 3D PvP i Head Soccer PvP; nahrazuje starší Firestore penalty_shootouts tahovou hru
  // (penaltyMatch state níže zůstává jen jako orphaned fallback pro už rozjeté staré
  // zápasy, viz project memory [[online_penalty_pvp]]).
  const onlinePenaltyPvp = useOnlinePenaltyPvp({ firestore, database, user, playerData, gameConfig, setMatch3DState });


  const hasLocalTutorialCompleted = useCallback(() => {
      try {
          return typeof window !== 'undefined' && window.localStorage?.getItem('tutorial_completed') === 'true';
      } catch (err) {
          console.error("Failed to read tutorial completion status from localStorage", err);
          return false;
      }
  }, []);

  const handleTutorialFinish = useCallback(() => {
      // LocalStorage je zdroj pravdy pro "průvodce už neukazovat znovu" -- funguje
      // i offline / bez Firestore, takže se tutoriál vždy čistě zavře a hráč může
      // normálně hrát, i když se mu zápis do Firestore nepovede nebo nemá připojení.
      try {
          if (typeof window !== 'undefined' && window.localStorage) {
              window.localStorage.setItem('tutorial_completed', 'true');
          }
      } catch (err) {
          console.error("Failed to save tutorial completion status to localStorage", err);
      }
      if (firestore && user && !playerData.stats?.tutorialCompleted) {
          const playerDocRef = doc(firestore, 'users', user.id);
          setDoc(playerDocRef, { stats: { tutorialCompleted: true } }, { merge: true })
              .catch(err => console.error("Failed to save tutorial completion status", err));
      }
  }, [firestore, user, playerData.stats?.tutorialCompleted]);

  const startTutorial = useCallback(() => {
        const steps: OnboardingStep[] = [
            { id: 'tour-intro', text: 'tutorial.tour-intro', targetId: '' },
            { id: 'tour-menu', text: 'tutorial.tour-menu', targetId: 'main-menu-header' },
            { id: 'tour-profile', text: 'tutorial.tour-profile', targetId: 'main-menu-profile' },
            { id: 'tour-coins', text: 'tutorial.tour-coins', targetId: 'main-menu-coins' },
            { id: 'tour-event', text: 'tutorial.tour-event', targetId: 'main-menu-tournaments' },
            { id: 'tour-club', text: 'tutorial.tour-club', targetId: 'main-menu-squad' },
            { id: 'tour-play', text: 'tutorial.tour-play', targetId: 'main-menu-minigames' },
            { id: 'tour-friends', text: 'tutorial.tour-friends', targetId: 'main-menu-friends' },
            { id: 'tour-cups', text: 'tutorial.tour-cups', targetId: 'main-menu-tournaments-nav' },
            { id: 'tour-training', text: 'tutorial.tour-training', targetId: 'main-menu-training' },
            { id: 'tour-power', text: 'tutorial.tour-power', targetId: 'main-menu-training' },
            { id: 'tour-daily', text: 'tutorial.tour-daily', targetId: 'main-menu-daily' },
            { id: 'tour-pass', text: 'tutorial.tour-pass', targetId: 'main-menu-pass' },
            { id: 'tour-quests', text: 'tutorial.tour-quests', targetId: 'main-menu-quests' },
            { id: 'tour-leagues', text: 'tutorial.tour-leagues', targetId: 'main-menu-league' },
            { id: 'tour-minigames', text: 'tutorial.tour-minigames', targetId: 'main-menu-minigames-nav' },
            { id: 'tour-exchange', text: 'tutorial.tour-exchange', targetId: 'main-menu-exchange' },
            { id: 'tour-store', text: 'tutorial.tour-store', targetId: 'main-menu-shop' },
            { id: 'tour-match', text: 'tutorial.tour-match', targetId: '' },
            { id: 'tour-h2h', text: 'tutorial.tour-h2h', targetId: '' },
            { id: 'tour-striker', text: 'tutorial.tour-striker', targetId: '' },
            { id: 'tour-help', text: 'tutorial.tour-help', targetId: 'main-menu-help' },
            { id: 'tour-end', text: 'tutorial.tour-end', targetId: '' },
        ];
        startOnboarding(steps, handleTutorialFinish);
    }, [startOnboarding, handleTutorialFinish, t]);

  const handleFriendlyMatchComplete = useCallback(async (result: MatchResult) => {
    console.log("DEBUG: Friendly match completed with result:", result);
    if (!user || !firestore) {
      console.warn("DEBUG: No user or firestore available to update player data.");
      setMatchState(null); // Just dismiss the match
      return;
    }

    const playerDocRef = doc(firestore, "users", user.id);
    const now = Date.now();

    const newChemistryPoint = { acquiredAt: now };

    const updatedPlayerData: PlayerData = {
      ...playerData,
      chemistry: {
        ...playerData.chemistry,
        points: [...(playerData.chemistry?.points || []), newChemistryPoint],
        matchesPlayed: (playerData.chemistry?.matchesPlayed || 0) + 1,
        lastSquad: playerData.squad, // Store the squad that played this match
      },
      stats: {
        ...playerData.stats,
        friendlyMatchesPlayed: (playerData.stats?.friendlyMatchesPlayed || 0) + 1,
        matchesPlayed: (playerData.stats?.matchesPlayed || 0) + 1,
        matchesWon: (playerData.stats?.matchesWon || 0) + (result.playerWins ? 1 : 0),
      }
    };

    setPlayerData(updatedPlayerData); // Update local state immediately

    try {
      await setDoc(playerDocRef,
        {
          chemistry: {
            points: updatedPlayerData.chemistry.points,
            matchesPlayed: updatedPlayerData.chemistry.matchesPlayed,
            lastSquad: updatedPlayerData.chemistry.lastSquad,
          },
          stats: {
            friendlyMatchesPlayed: updatedPlayerData.stats?.friendlyMatchesPlayed,
            matchesPlayed: updatedPlayerData.stats?.matchesPlayed,
            matchesWon: updatedPlayerData.stats?.matchesWon,
          }
        },
        { merge: true }
      );
      console.log("DEBUG: Player data updated in Firestore after friendly match.");
    } catch (error) {
      console.error("DEBUG: Failed to update player data in Firestore after friendly match:", error);
      toast({
        variant: "destructive",
        title: t('notifications.friendlyMatchSaveErrorTitle'),
        description: t('notifications.friendlyMatchSaveErrorDesc'),
      });
    }

    setMatchState(null); // Dismiss the match simulation
  }, [user, firestore, playerData, setPlayerData, toast, setMatchState]);

  useEffect(() => {
    if (!playerData || !user || !firestore) return;

    const pruneExpiredChemistry = async () => {
      const twentyFourHoursAgo = Date.now() - (24 * 60 * 60 * 1000);
      // NULL-CHECK: `chemistry`/`points` might be missing on older or partially
      // cached (offline) player documents — never assume the nested shape exists.
      const chemistryPoints = playerData.chemistry?.points ?? [];
      const initialPointsCount = chemistryPoints.length;

      const validChemistryPoints = chemistryPoints.filter(
        (point) => !!point?.acquiredAt && !isNaN(Number(point.acquiredAt)) && Number(point.acquiredAt) > twentyFourHoursAgo
      );

      if (validChemistryPoints.length < initialPointsCount) {
        console.log("DEBUG: Pruning expired chemistry points. Before:", initialPointsCount, "After:", validChemistryPoints.length);

        const updatedPlayerData: PlayerData = {
          ...playerData,
          chemistry: {
            ...playerData.chemistry,
            points: validChemistryPoints,
          },
        };

        setPlayerData(updatedPlayerData); // Update local state

        try {
          const playerDocRef = doc(firestore, 'users', user.id);
          await setDoc(playerDocRef,
            {
              chemistry: {
                points: validChemistryPoints,
                matchesPlayed: updatedPlayerData.chemistry?.matchesPlayed ?? 0,
                lastSquad: updatedPlayerData.chemistry?.lastSquad ?? Array(11).fill(null),
              },
              stats: {
                friendlyMatchesPlayed: updatedPlayerData.stats?.friendlyMatchesPlayed,
                matchesPlayed: updatedPlayerData.stats?.matchesPlayed,
                matchesWon: updatedPlayerData.stats?.matchesWon,
              }
            },
            { merge: true }
          );
          console.log("DEBUG: Expired chemistry points pruned from Firestore.");

          // Notify the user about expired chemistry
          const expiredCount = initialPointsCount - validChemistryPoints.length;
          if (expiredCount > 0) {
            toast({
              title: t('notifications.chemistryExpiredTitle'),
              description: t('notifications.chemistryExpiredDesc', { count: expiredCount }),
              duration: 5000,
            });
            // For actual push notifications, you'd typically send a request to a backend service here
            // e.g., sendPushNotification(user.id, 'Chemistry vypršela!', `Vypršelo ${expiredCount} chemie.`);
          }

        } catch (error) {
          console.error("DEBUG: Failed to prune expired chemistry points from Firestore:", error);
          toast({
            variant: "destructive",
            title: t('common.error'),
            description: t('notifications.chemistryUpdateErrorDesc'),
          });
        }
      }
    };

    // Run pruning on mount and whenever playerData.chemistry.points changes
    // This will handle the case where a player logs in with expired points
    // Also, setting a smaller interval for frequent checks (e.g., every hour)
    pruneExpiredChemistry(); // Run immediately on data load

    const pruneInterval = setInterval(pruneExpiredChemistry, 60 * 60 * 1000); // Check every hour

    return () => clearInterval(pruneInterval); // Cleanup interval
  }, [playerData, user, firestore, setPlayerData, toast]);

  useEffect(() => {
    setPlayerData(initialPlayerData);
  }, [initialPlayerData]);
  
   useEffect(() => {
        if (playerData && !playerData.stats?.tutorialCompleted && !tutorialTriggered && !hasLocalTutorialCompleted()) {
            setTutorialTriggered(true);
            setTimeout(() => {
                startTutorial();
            }, 500);
        }
    }, [playerData, tutorialTriggered, startTutorial, hasLocalTutorialCompleted]);

  useEffect(() => {
    // Stadium Tycoon má vlastní klidnou hudbu generovanou uvnitř iframu —
    // hudba hlavní hry tam nesmí hrát. Dřív se tenhle efekt po prvním
    // kliknutí ve stadionu (změna isInitialized/isMuted → nový
    // playBackgroundMusic callback) spustil znovu a pustil menu hudbu
    // PŘES stadion, takže hrály obě naráz.
    if (currentScreen === 'stadium') {
      stopBackgroundMusic();
      return;
    }
    if (matchState || liveMatch) {
      playMatchMusic();
    } else if (penaltyMatch) {
      playPenaltyMusic();
    } else {
      playBackgroundMusic();
    }
  }, [currentScreen, matchState, liveMatch, penaltyMatch, playBackgroundMusic, stopBackgroundMusic, playMatchMusic, playPenaltyMusic]);


  // Combined listener for incoming and outgoing match state changes
  useEffect(() => {
    console.log("Live match listener useEffect initialized. User:", user, "Firestore:", firestore); // New log
    if (!firestore || !user) {
        console.log("Live match listener skipped: Firestore or user not available.", { user: user, firestore: firestore }); // New log
        return;
    }

    const penaltyQuery = query(
      collection(firestore, "penalty_shootouts"),
      where("playerIds", "array-contains", user.id),
      limit(1)
    );

    const unsubscribePenalties = onSnapshot(penaltyQuery, (snapshot) => {
      if (!snapshot.empty) {
        const matchDoc = snapshot.docs[0];
        const matchData = matchDoc.data() as PenaltyShootoutMatch;
        setPenaltyMatch(prevPenaltyMatch => {
            if (
              matchData.status === 'pending' &&
              matchData.guest.id === user.id &&
              (!prevPenaltyMatch || prevPenaltyMatch.id !== matchData.id)
            ) {
               setTimeout(() => {
                    toast({
                      title: t('notifications.penaltyChallengeTitle'),
                      description: t('notifications.penaltyChallengeMessage', { name: matchData.host.displayName }),
                      duration: 10000,
                    });
                  }, 0);
            }
            return { ...matchData, id: matchDoc.id };
        });
      } else {
        setPenaltyMatch(null);
      }
    }, (error) => {
       console.error("Error listening to penalty shootouts:", error);
       setPenaltyMatch(null);
    });

    const liveMatchQuery = query(
        collection(firestore, "matches"),
        where("playerIds", "array-contains", user.id),

    );

    const unsubscribeLiveMatches = onSnapshot(liveMatchQuery, (snapshot) => {
        if (!snapshot.empty) {
            const matchDoc = snapshot.docs[0];
            const matchData = { ...matchDoc.data() as LiveMatch, id: matchDoc.id }; // Include ID
            console.log("Live match snapshot received:", matchData.id, matchData.status);

            // Set liveMatch if it's pending or active
            if (matchData.status === 'pending' || matchData.status === 'active') {
                setLiveMatch(matchData);
            } else {
                // If status is 'finished' or any other non-active state, clear the match
                setLiveMatch(null);
            }
        } else {
            setLiveMatch(null);
        }
    }, (error) => {
        console.error("Error listening to live matches:", error);
        setLiveMatch(null);
    });

    return () => {
      unsubscribePenalties();
      unsubscribeLiveMatches();
    };
  
  }, [firestore, user, toast]);


  const handleLogout = async () => {
    if (auth) {
      await signOut(auth);
    }
    onLogout();
  };

  const updatePlayerData = (newPlayerData: PlayerData) => {
    setPlayerData(newPlayerData);
  };

  // Stadion Tycoon — směnárna měn: hráč ve stadionu potvrdil směnu coinů
  // z hlavní hry za eura (kurz je nastavitelný v admin panelu —
  // gameConfig.settings.stadiumExchangeRate). Coiny se odečtou přímo ze
  // skutečných dat hráče ve Firestore (stejný vzor jako vstupné do turnaje
  // výše) — Stadion Tycoon sám o sobě reálné coiny nespravuje.
  const handleStadiumExchangeCoins = async (amount: number) => {
    if (!firestore || !user || !playerData) return;
    const available = playerData.coins ?? 0;
    const safeAmount = Math.max(0, Math.min(Math.floor(amount), available));
    if (safeAmount <= 0) return;
    try {
      const playerDocRef = doc(firestore, 'users', user.id);
      await setDoc(playerDocRef, { coins: available - safeAmount }, { merge: true });
    } catch (error) {
      console.error('Error exchanging coins in Stadium Tycoon:', error);
    }
  };

  // Stadion Tycoon — databázový sync (bod uživatelova požadavku "zajisti ze
  // se vse spravne uklada" i do naší databáze, ne jen do localStorage v
  // iframu). Hra sama posílá throttlovaný CLOUD_SYNC (viz cloudSync() v
  // public/stadium-tycoon-game.js) — my ho jen nenápadně (non-blocking,
  // stejný vzor jako zbytek hry) zrcadlíme do users/{uid}.stadiumTycoon.
  // Lokální localStorage v iframu zůstává primárním/okamžitým uložením;
  // tohle je záložní kopie, díky které progres přežije i smazání dat
  // prohlížeče nebo přechod na jiné zařízení.
  const handleStadiumSaveState = (remoteState: unknown) => {
    if (!firestore || !user || !remoteState) return;
    const playerDocRef = doc(firestore, 'users', user.id);
    setDoc(playerDocRef, { stadiumTycoon: remoteState }, { merge: true }).catch((error) => {
      console.error('Error syncing Stadium Tycoon state to Firestore:', error);
    });
  };

  const screens: Record<Screen, React.ReactNode> = {
    menu: (
      <MainMenuScreen
        user={user}
        playerData={playerData}
        gameConfig={gameConfig}
        setCurrentScreen={setCurrentScreen}
        isOffline={isOffline}
        setPlayerData={updatePlayerData}
        setMatch3DState={setMatch3DState}
        onChallenge={onlinePvp.sendChallenge}
        onHeadChallenge={onlineHeadPvp.sendHeadChallenge}
        onPenaltyChallenge={onlinePenaltyPvp.sendPenaltyChallenge}
      />
    ),
    squad: (
      <SquadScreen
        playerData={playerData}
        gameConfig={gameConfig}
        setPlayerData={updatePlayerData}
        setCurrentScreen={setCurrentScreen}
        setIsLoading={setIsLoading}
        user={user}
      />
    ),
    league: (
      <LeagueScreen
        playerData={playerData}
        setPlayerData={updatePlayerData}
        gameConfig={gameConfig}
        setCurrentScreen={setCurrentScreen}
        setIsLoading={setIsLoading}
        setMatchState={setMatchState}
        setMatch3DState={setMatch3DState}
        user={user}
      />
    ),
    shop: (
      <ShopScreen
        playerData={playerData}
        gameConfig={gameConfig}
        setPlayerData={updatePlayerData}
        setCurrentScreen={setCurrentScreen}
        setIsLoading={setIsLoading}
        user={user}
      />
    ),
    profile: (
      <ProfileScreen
        user={user}
        playerData={playerData}
        setPlayerData={updatePlayerData}
        onLogout={handleLogout}
        setIsLoading={setIsLoading}
        setCurrentScreen={setCurrentScreen}
      />
    ),
    admin: (
      <AdminScreen
        gameConfig={gameConfig}
        setCurrentScreen={setCurrentScreen}
        setIsLoading={setIsLoading}
        firestore={firestore}
      />
    ),
    friendly: (
      <FriendlyScreen
        playerData={playerData}
        gameConfig={gameConfig}
        setMatch3DState={setMatch3DState}
        setCurrentScreen={setCurrentScreen}
        setIsLoading={setIsLoading}
        user={user}
        onChallenge={onlinePvp.sendChallenge}
      />
    ),
    tournaments: (
      <TournamentsScreen
        playerData={playerData}
        setPlayerData={updatePlayerData}
        gameConfig={gameConfig}
        setCurrentScreen={setCurrentScreen}
        setIsLoading={setIsLoading}
        setMatch3DState={setMatch3DState}
        user={user}
      />
    ),
    'world-cup': (
      <WorldCupScreen
        playerData={playerData}
        gameConfig={gameConfig}
        user={user}
        setCurrentScreen={setCurrentScreen}
        setIsLoading={setIsLoading}
        setMatch3DState={setMatch3DState}
      />
    ),
    stadium: (
      <StadiumTycoonScreen
        onExit={() => setCurrentScreen('menu')}
        playerCoins={playerData?.coins ?? 0}
        onExchangeCoins={handleStadiumExchangeCoins}
        exchangeRate={gameConfig?.settings?.stadiumExchangeRate ?? 1}
        remoteSave={playerData?.stadiumTycoon}
        onCloudSync={handleStadiumSaveState}
      />
    ),
    quests: (
      <QuestsScreen
        playerData={playerData}
        setPlayerData={updatePlayerData}
        gameConfig={gameConfig}
        user={user}
        setCurrentScreen={setCurrentScreen}
        setIsLoading={setIsLoading}
      />
    ),
    situations: (
      <SituationsScreen
        playerData={playerData}
        gameConfig={gameConfig}
        setPlayerData={updatePlayerData}
        setCurrentScreen={setCurrentScreen}
        setIsLoading={setIsLoading}
        setMatch3DState={setMatch3DState}
        user={user}
      />
    ),
    help: <HelpScreen setCurrentScreen={setCurrentScreen} startTutorial={startTutorial} />,
    friends: (
      <FriendsScreen
        user={user}
        playerData={playerData}
        gameConfig={gameConfig}
        setCurrentScreen={setCurrentScreen}
        setIsLoading={setIsLoading}
        onChallenge={onlinePvp.sendChallenge}
        onHeadChallenge={onlineHeadPvp.sendHeadChallenge}
        onPenaltyChallenge={onlinePenaltyPvp.sendPenaltyChallenge}
      />
    ),
    minigames: (
      <MinigamesScreen
        playerData={playerData}
        gameConfig={gameConfig}
        setCurrentScreen={setCurrentScreen}
        setIsLoading={setIsLoading}
        user={user}
        setMatch3DState={setMatch3DState}
      />
    ),
    goalkeeper: (
      <MinigamesScreen
        playerData={playerData}
        gameConfig={gameConfig}
        setCurrentScreen={setCurrentScreen}
        setIsLoading={setIsLoading}
        user={user}
        setMatch3DState={setMatch3DState}
        initialTab="goalkeeper"
      />
    ),
    striker: (
        <MinigamesScreen
            playerData={playerData}
            gameConfig={gameConfig}
            setCurrentScreen={setCurrentScreen}
            setIsLoading={setIsLoading}
            user={user}
            setMatch3DState={setMatch3DState}
            initialTab="striker"
        />
    ),
    penalty: (
        <MinigamesScreen
            playerData={playerData}
            gameConfig={gameConfig}
            setCurrentScreen={setCurrentScreen}
            setIsLoading={setIsLoading}
            user={user}
            setMatch3DState={setMatch3DState}
            initialTab="penalty"
        />
    ),
    "head-soccer": (
        <MinigamesScreen
            playerData={playerData}
            gameConfig={gameConfig}
            setCurrentScreen={setCurrentScreen}
            setIsLoading={setIsLoading}
            user={user}
            setMatch3DState={setMatch3DState}
            initialTab="head-soccer"
        />
    ),
    training: (
        <MinigamesScreen
            playerData={playerData}
            gameConfig={gameConfig}
            setCurrentScreen={setCurrentScreen}
            setIsLoading={setIsLoading}
            user={user}
            setMatch3DState={setMatch3DState}
            initialTab="training"
        />
    ),
    cosmetics: (
      <CosmeticsScreen
        user={user}
        playerData={playerData}
        setPlayerData={updatePlayerData}
        setIsLoading={setIsLoading}
        setCurrentScreen={setCurrentScreen}
      />
    ),
  };
  const handleMatch3DComplete = useCallback(() => {
    setMatch3DState(null);
  }, []);

  const handleMatchComplete = useCallback(() => {
    setMatchState(null);
  }, []);
  
  const handlePenaltyMatchComplete = useCallback(() => {
    setPenaltyMatch(null);
  }, []);

    const handleLiveMatchComplete = useCallback(() => {
        setLiveMatch(null);
    }, []);

    // Prune expired active individual trainings
    useEffect(() => {
      if (playerData && playerData.activeIndividualTrainings && firestore && user) {
          const now = Date.now();
          const activeTrainings = playerData.activeIndividualTrainings;
          
          const completedTrainings = activeTrainings.filter(t => !t.isCompleted && now >= t.endTime);
          
          if (completedTrainings.length > 0) {
              console.log("DEBUG: Pruning completed individual trainings:", completedTrainings.length);
              
              // This is handled visually and partially state-wise in training.tsx, 
              // but we need a global check to ensure they are cleaned up even if the user doesn't visit the training screen.
              // For simplicity and to avoid duplicated logic, we'll let training.tsx handle the actual reward calculation when mounted.
              // If we wanted robust global handling, we'd replicate the reward logic here.
          }
      }
    }, [playerData, firestore, user]);

    useEffect(() => {
        if (user && !isOffline) {
      // Capacitor Push Notifications Initialization
      const setupPush = async () => {
        try {
          let permStatus = await PushNotifications.checkPermissions();

          if (permStatus.receive === 'prompt') {
            permStatus = await PushNotifications.requestPermissions();
          }

          if (permStatus.receive !== 'granted') {
            console.log('Push notification permission not granted');
            return;
          }

          await PushNotifications.register();

          // Listeners
          PushNotifications.addListener('registration', (token) => {
            console.log('Push registration success, token: ' + token.value);
            // Here you would typically save the token to your backend (Firestore)
            if (firestore && user) {
              const tokenRef = doc(firestore, 'users', user.id, 'push_tokens', token.value);
              setDoc(tokenRef, {
                token: token.value,
                platform: 'capacitor',
                createdAt: Date.now()
              }, { merge: true }).catch(err => console.error('Error saving push token:', err));
            }
          });

          PushNotifications.addListener('registrationError', (error) => {
            console.error('Error on registration: ' + JSON.stringify(error));
          });

          PushNotifications.addListener('pushNotificationReceived', (notification) => {
            console.log('Push received: ' + JSON.stringify(notification));
            toast({
              title: notification.title || t('notifications.newNotificationTitle'),
              description: notification.body || '',
            });
          });

          PushNotifications.addListener('pushNotificationActionPerformed', (notification) => {
            console.log('Push action performed: ' + JSON.stringify(notification));
          });

        } catch (e) {
          console.error('Error setting up Capacitor Push Notifications:', e);
        }
      };

      setupPush();
    }
  }, [user, isOffline, firestore, toast]);

  return (
    <>
      {isLoading && <LoadingOverlay minimal={true} />}
      {isOffline && (
        <div className="fixed top-0 left-0 right-0 z-[1000] bg-yellow-500 text-black text-[10px] font-bold py-0.5 px-2 text-center flex items-center justify-center gap-2">
          <span className="animate-pulse">●</span> {t('notifications.offlineModeBanner')}
        </div>
      )}
      {matchResult && !match3DState && (
        <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/70">
          <div className="w-[52vw] max-w-[560px] border border-[#19d9d0]/60 p-4 text-white" style={{ background: 'linear-gradient(160deg,#0a2a36,#05131b)', clipPath: 'polygon(0 0,100% 0,100% calc(100% - 14px),calc(100% - 14px) 100%,0 100%)' }}>
            <div className="fc-title text-[3.6vh] tracking-wide">MATCH RESULTS</div>
            <div className="flex justify-between text-[1.9vh] text-white/60 mt-2"><span>OBJECTIVE:</span><span>RESULT:</span></div>
            <div className="flex justify-between items-center mt-1">
              <span className="text-[2.3vh]">Win the match</span>
              <span className="fc-title text-[4.4vh]">{matchResult.h} : {matchResult.a}</span>
            </div>
            <div className="flex justify-between items-center mt-3">
              <span className={`flex items-center gap-2 fc-head text-[3vh] ${matchResult.h > matchResult.a ? 'text-[#00ff85]' : matchResult.h === matchResult.a ? 'text-[#ffc83d]' : 'text-red-400'}`}>
                {matchResult.h > matchResult.a ? '✓ SUCCESS' : matchResult.h === matchResult.a ? '＝ DRAW' : '✕ FAILED'}
              </span>
              <span className="fc-head text-[2.6vh] text-white/90">{matchResult.h > matchResult.a ? 'YOU WON!' : matchResult.h === matchResult.a ? 'DRAW' : 'YOU LOST'}</span>
            </div>
            <button onClick={() => setMatchResult(null)} className="mt-4 w-full h-[6vh] rounded-sm fc-head text-[2.4vh] text-black" style={{ background: 'linear-gradient(180deg,#2dffb0,#00c98a)' }}>CONTINUE</button>
          </div>
        </div>
      )}
      {match3DState && (
        <Match3DView
          config={match3DState.config}
          userId={user.id}
          onComplete={async (result) => {
            await match3DState.onComplete(result);
            if (result.goalkeeperSaves === undefined && result.trainingSuccess === undefined && !(match3DState.config as any).trainingMinigame && !(match3DState.config as any).skipToPenalties) { setMatchResult({ h: result.homeGoals, a: result.awayGoals }); try { addPassXp(result.homeGoals > result.awayGoals ? 150 : result.homeGoals === result.awayGoals ? 80 : 50); bumpStat('matches'); if (result.homeGoals > result.awayGoals) bumpStat('wins'); bumpStat('goals', result.homeGoals || 0); } catch {} }
            handleMatch3DComplete();
          }}
          onExit={handleMatch3DComplete}
        />
      )}

      {/* ONLINE PvP — GUEST strana teď jede přes STEJNOU <Match3DView> jako host (viz
          match3DState výše) -- use-online-pvp.tsx::respondToIncoming() po přijetí výzvy
          rovnou zavolá setMatch3DState s config.online.isHost=false. Žádná samostatná
          komponenta tu proto není potřeba (starší match3d/GuestMatch3DView.tsx je od
          2026-08-24 nepoužívané). */}

      {/* ONLINE PvP — příchozí výzva od kamaráda (funguje odkudkoli v appce) */}
      {onlinePvp.incomingInvite && (
        <div className="fixed inset-0 z-[1400] bg-black/70 flex items-center justify-center p-4">
          <div className="bg-background rounded-xl p-6 max-w-sm w-full text-center shadow-2xl border border-white/10">
            <p className="text-lg font-bold mb-1">{t('onlinePvp.matchInviteTitle')}</p>
            <p className="text-muted-foreground mb-5">
              {t('onlinePvp.matchInviteDesc', { name: onlinePvp.incomingInvite.fromUserName })}
            </p>
            <div className="flex gap-3 justify-center">
              <Button variant="destructive" onClick={() => onlinePvp.respondToIncoming(false)}>{t('onlinePvp.decline')}</Button>
              <Button className="btn-game" onClick={() => onlinePvp.respondToIncoming(true)}>{t('onlinePvp.accept')}</Button>
            </div>
          </div>
        </div>
      )}

      {/* ONLINE PvP — čekání, až kamarád přijme moji výzvu */}
      {onlinePvp.pendingSentInvite && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[1400] bg-background rounded-full shadow-2xl border border-white/10 px-5 py-2.5 flex items-center gap-3">
          <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          <span className="text-sm font-medium">{t('onlinePvp.waitingForAccept', { name: onlinePvp.pendingSentInvite.toUserName })}</span>
          <Button size="sm" variant="ghost" onClick={() => onlinePvp.cancelSentInvite()}>{t('onlinePvp.cancel')}</Button>
        </div>
      )}

      {/* ONLINE HEAD SOCCER PvP — dedikovaný overlay (viz hooks/use-online-head-pvp.tsx +
          components/head-soccer.tsx). Nezávislé na match3DState/3D PvP výše. */}
      {onlineHeadPvp.headMatchState && (
        <div className="fixed inset-0 z-[1300] bg-background">
          <HeadSoccer
            onBack={onlineHeadPvp.exitHeadMatch}
            teamName={user.displayName}
            opponentName={onlineHeadPvp.headMatchState.opponentName}
            online={{
              isHost: onlineHeadPvp.headMatchState.isHost,
              roomId: onlineHeadPvp.headMatchState.roomId,
              onComplete: onlineHeadPvp.headMatchState.onComplete,
            }}
          />
        </div>
      )}

      {/* ONLINE HEAD SOCCER PvP — příchozí výzva od kamaráda */}
      {onlineHeadPvp.incomingHeadInvite && (
        <div className="fixed inset-0 z-[1400] bg-black/70 flex items-center justify-center p-4">
          <div className="bg-background rounded-xl p-6 max-w-sm w-full text-center shadow-2xl border border-white/10">
            <p className="text-lg font-bold mb-1">{t('onlinePvp.headInviteTitle')}</p>
            <p className="text-muted-foreground mb-5">
              {t('onlinePvp.headInviteDesc', { name: onlineHeadPvp.incomingHeadInvite.fromUserName })}
            </p>
            <div className="flex gap-3 justify-center">
              <Button variant="destructive" onClick={() => onlineHeadPvp.respondToHeadIncoming(false)}>{t('onlinePvp.decline')}</Button>
              <Button className="btn-game" onClick={() => onlineHeadPvp.respondToHeadIncoming(true)}>{t('onlinePvp.accept')}</Button>
            </div>
          </div>
        </div>
      )}

      {/* ONLINE HEAD SOCCER PvP — čekání, až kamarád přijme moji výzvu */}
      {onlineHeadPvp.pendingSentHeadInvite && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[1400] bg-background rounded-full shadow-2xl border border-white/10 px-5 py-2.5 flex items-center gap-3">
          <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          <span className="text-sm font-medium">{t('onlinePvp.waitingForAcceptHead', { name: onlineHeadPvp.pendingSentHeadInvite.toUserName })}</span>
          <Button size="sm" variant="ghost" onClick={() => onlineHeadPvp.cancelSentHeadInvite()}>{t('onlinePvp.cancel')}</Button>
        </div>
      )}

      {/* ONLINE PENALTY PvP — příchozí výzva od kamaráda (funguje odkudkoli v appce) --
          GUEST strana jede přes STEJNOU <Match3DView> jako host, viz match3DState výše
          (use-online-penalty-pvp.tsx::respondToPenaltyIncoming po přijetí zavolá
          setMatch3DState s config.online.isHost=false + config.skipToPenalties=true). */}
      {onlinePenaltyPvp.incomingPenaltyInvite && (
        <div className="fixed inset-0 z-[1400] bg-black/70 flex items-center justify-center p-4">
          <div className="bg-background rounded-xl p-6 max-w-sm w-full text-center shadow-2xl border border-white/10">
            <p className="text-lg font-bold mb-1">{t('onlinePvp.penaltyInviteTitle')}</p>
            <p className="text-muted-foreground mb-5">
              {t('onlinePvp.penaltyInviteDesc', { name: onlinePenaltyPvp.incomingPenaltyInvite.fromUserName })}
            </p>
            <div className="flex gap-3 justify-center">
              <Button variant="destructive" onClick={() => onlinePenaltyPvp.respondToPenaltyIncoming(false)}>{t('onlinePvp.decline')}</Button>
              <Button className="btn-game" onClick={() => onlinePenaltyPvp.respondToPenaltyIncoming(true)}>{t('onlinePvp.accept')}</Button>
            </div>
          </div>
        </div>
      )}

      {/* ONLINE PENALTY PvP — čekání, až kamarád přijme moji výzvu */}
      {onlinePenaltyPvp.pendingSentPenaltyInvite && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[1400] bg-background rounded-full shadow-2xl border border-white/10 px-5 py-2.5 flex items-center gap-3">
          <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          <span className="text-sm font-medium">{t('onlinePvp.waitingForAcceptPenalty', { name: onlinePenaltyPvp.pendingSentPenaltyInvite.toUserName })}</span>
          <Button size="sm" variant="ghost" onClick={() => onlinePenaltyPvp.cancelSentPenaltyInvite()}>{t('onlinePvp.cancel')}</Button>
        </div>
      )}

      {matchState && (
        <MatchSimulation
          playerData={playerData}
          gameConfig={gameConfig}
          playerRating={matchState.playerRating}
          opponent={matchState.opponent}
          onMatchComplete={handleMatchComplete}
          onExternalComplete={matchState.onComplete}
          isFriendly={matchState.isFriendly}
          userId={user.id}
        />
      )}
      
      {penaltyMatch && (
        <PenaltyShootout 
            match={penaltyMatch}
            userId={user.id}
            onMatchComplete={handlePenaltyMatchComplete}
        />
      )}

      {liveMatch && (
        <div className="fixed inset-0 z-[1000]">
          <LiveMatchSimulation
              match={liveMatch}
              userId={user.id}
              onMatchComplete={handleLiveMatchComplete}
              playerData={playerData}
              gameConfig={gameConfig}
          />
        </div>
      )}

      {!matchState && !match3DState && !penaltyMatch && !liveMatch && !onlineHeadPvp.headMatchState && (
        <DailyRewardModal 
          playerData={playerData} 
          onClaim={updatePlayerData} 
          allCards={gameConfig.cards}
          isOpen={isDailyRewardModalOpen}
          onClose={() => setIsDailyRewardModalOpen(false)}
        />
      )}

      <div className={`${matchState || match3DState || penaltyMatch || liveMatch ? 'hidden' : 'block'}`}>
        {/* Plynulé prolnutí + mírný posun při přepnutí sekce (čistě vizuální — žádný vliv na currentScreen/logiku) */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={currentScreen}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -14 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
          >
            {screens[currentScreen]}
          </motion.div>
        </AnimatePresence>
      </div>
    </>
  );
}
