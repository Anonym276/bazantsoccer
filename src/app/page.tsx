
'use client';

import type { User, PlayerData, GameConfig, Card, Squad } from '@/lib/definitions';
import { useState, useEffect, useMemo, useRef } from 'react';
import { AnimatePresence } from 'motion/react';
import AuthForm from '@/components/auth-form';
import GameClient from '@/components/game-client';
import LoadingOverlay from '@/components/loading-overlay';
import { useUser, useFirestore, errorEmitter, FirestorePermissionError, useAuth } from '@/firebase';
import { doc, onSnapshot, getDoc, setDoc, collection } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { signOut } from 'firebase/auth';
import { useLanguage, translate, getSavedLang } from '@/lib/i18n-context';
import { setCustomTemplates, setEditionNames, type CardTemplate } from '@/lib/card-templates';
import { setClubs } from '@/lib/clubs';

function getDefaultGameConfig(): GameConfig {
    const lang = getSavedLang();
    const L = (path: string) => translate(lang, path);
    return {
        cards: {},
        shopOffers: [],
        starterPack: { cardIds: [], coins: 100 },
        settings: {
            leagueMatchCount: 50,
            matchRewardCoins: 50,
            leagueWinRewardCoins: 500,
            aiRatingRange: 5,
            stadiumExchangeRate: 1,
        },
        giftCodes: {},
        tournaments: {},
        quests: {},
        leagues: {
            'league_0': { id: 'league_0', name: 'Tigers Liga', baseRating: 10, useBaseRating: true, ratingRange: 5, rewardCoins: 200, matchCount: 42, promoteWins: 25, relegateWins: 17 },
            'league_1': { id: 'league_1', name: L('league.bronzeLeague'), baseRating: 25, useBaseRating: true, ratingRange: 5, rewardCoins: 400, matchCount: 42, promoteWins: 25, relegateWins: 17 },
            'league_2': { id: 'league_2', name: L('league.silverLeague'), baseRating: 40, useBaseRating: true, ratingRange: 5, rewardCoins: 600, matchCount: 42, promoteWins: 25, relegateWins: 17 },
            'league_3': { id: 'league_3', name: L('league.goldLeague'), baseRating: 60, useBaseRating: true, ratingRange: 5, rewardCoins: 1000, matchCount: 42, promoteWins: 25, relegateWins: 17 },
            'league_4': { id: 'league_4', name: L('league.diamondLeague'), baseRating: 80, useBaseRating: true, ratingRange: 5, rewardCoins: 2000, matchCount: 42, promoteWins: 25, relegateWins: 17 },
            'league_5': { id: 'league_5', name: L('league.bazantLeague'), baseRating: 95, useBaseRating: true, ratingRange: 5, rewardCoins: 5000, matchCount: 42, promoteWins: 25, relegateWins: 17 },
        },
    };
}

function getDefaultPlayerData(user: any, gameConfig?: GameConfig | null): PlayerData {
    // NULL-CHECK: gameConfig can legitimately be null/undefined here (e.g. offline
    // cold start before the Firestore config listener has ever resolved). Never
    // dereference it directly — fall back to safe empty defaults instead of crashing.
    const starterPackCards = gameConfig?.starterPack?.cardIds || [];
    const initialSquad: Squad = starterPackCards.slice(0, 11).concat(Array(Math.max(0, 11 - starterPackCards.length)).fill(null));
    return {
        coins: gameConfig?.starterPack?.coins ?? 100,
        ownedCards: starterPackCards,
        squad: initialSquad,
        formation: '4-4-2', // Changed to 4-4-2 as per AuthForm initialization
        dailyStreak: 0,
        streak: 0,
        stats: {
            matchesPlayed: 0,
            matchesWon: 0,
            leaguesCompleted: 0,
            level: 1,
            penaltyStats: { wins: 0, losses: 0, draws: 0, goalsScored: 0, saves: 0, gamesPlayed: 0 },
            goalkeeperStats: { highestScore: 0, totalSaves: 0, gamesPlayed: 0 },
            strikerStats: { highestScore: 0, totalGoals: 0, gamesPlayed: 0 },
            friendlyMatchesPlayed: 0,
            tutorialCompleted: false
        },
        league: {
            active: true,
            level: 5,
            matchesPlayed: 0,
            wins: 0,
            losses: 0,
            draws: 0,
            goalsScored: 0,
            goalsConceded: 0,
            fouls: 0,
            corners: 0,
            opponents: [],
            status: 'active'
        },
        profile: {
            displayName: user?.displayName || translate(getSavedLang(), 'common.player'),
            email: user?.email || ''
        },
        chemistry: {
            points: [],
            matchesPlayed: 0,
            lastSquad: Array(11).fill(null) as Squad,
        },
        tournaments: {},
        giftCodesRedeemed: [],
        completedQuests: [],
        questProgress: {}
    };
}


export default function Home() {
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();
  const auth = useAuth();
  const { toast } = useToast();
  const { t } = useLanguage();
  const [localUser, setLocalUser] = useState<User | null>(null);
  const [playerData, setPlayerData] = useState<PlayerData | null>(null);
  const [gameConfig, setGameConfig] = useState<GameConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [isOverlayFinished, setIsOverlayFinished] = useState(false);
  const [videoHasFinished, setVideoHasFinished] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);

  const dataIsReady = !isUserLoading && (!user || (gameConfig && playerData));

  // Simulate loading progress
  useEffect(() => {
    if (!dataIsReady) {
      const interval = setInterval(() => {
        setLoadingProgress(prev => {
          if (prev >= 90) return prev;
          return prev + Math.random() * 10;
        });
      }, 200);
      return () => clearInterval(interval);
    } else {
      setLoadingProgress(100);
    }
  }, [dataIsReady]);

  // Close overlay only when BOTH data is ready AND video has finished at least once
  useEffect(() => {
    if (dataIsReady && videoHasFinished) {
      setIsOverlayFinished(true);
    }
  }, [dataIsReady, videoHasFinished]);

  // Ref mirrors `isOffline` so effects that don't depend on it (and therefore don't
  // re-run when it changes) can still read the *current* value instead of a stale
  // one captured at the last time their own dependencies changed.
  const isOfflineRef = useRef(false);

  useEffect(() => {
    const handleOnline = () => { isOfflineRef.current = false; setIsOffline(false); };
    const handleOffline = () => { isOfflineRef.current = true; setIsOffline(true); };

    if (typeof window !== 'undefined') {
      const offlineNow = !navigator.onLine;
      isOfflineRef.current = offlineNow;
      setIsOffline(offlineNow);
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
    };
  }, []);

  useEffect(() => {
    if (isUserLoading) {
      return; // Wait for Firebase Auth to confirm user state
    }

    // Everything below touches Firestore, LocalStorage-backed persistence and
    // cached auth state — all of which can behave unexpectedly offline. Wrap it
    // so a single unexpected error degrades to a visible error screen instead of
    // a full white-screen crash.
    try {
      if (!firestore) {
          if (!isOfflineRef.current) {
              setError(t('auth.dbConnectFail'));
          } else {
              // If offline and no firestore, we can't do much but we'll try to use defaults if we have a user
              if (user && !gameConfig) setGameConfig(getDefaultGameConfig());
              if (user && !playerData) setPlayerData(getDefaultPlayerData(user, gameConfig)); // gameConfig may still be null on this render; getDefaultPlayerData handles that safely
          }
          return;
      }

      // If offline, we might want to set defaults early if cache is empty
      if (isOfflineRef.current) {
          if (!gameConfig) setGameConfig(getDefaultGameConfig());
          if (user && !playerData) {
              // gameConfig may still be null in this render's closure (setGameConfig above
              // hasn't committed yet) — getDefaultPlayerData tolerates that safely.
              const defaultPd = getDefaultPlayerData(user, gameConfig);
              setPlayerData(defaultPd);
              setLocalUser({
                  id: user.uid,
                  email: user.email ?? '',
                  displayName: defaultPd.profile?.displayName || t('common.player'),
                  isAdmin: user.email === 'tpriklenk@gmail.com' || user.email === 'buk113.buukk1@gmail.com' || user.email === 'admin44@admin.cz',
              });
          }
      }

      // Kluby: kolekce `clubs` (jeden malý dokument na klub) + starší záznamy z game/config
      let legacyClubs: Record<string, any> = {}; let collClubs: Record<string, any> = {};
      const pushClubs = () => setClubs({ ...legacyClubs, ...collClubs } as any);
      const unsubscribeClubs = onSnapshot(collection(firestore, 'clubs'),
        (snap) => { const m: Record<string, any> = {}; snap.forEach(d => { m[d.id] = { ...(d.data() as any), id: d.id }; }); collClubs = m; pushClubs(); },
        (err) => { console.warn('clubs listener:', err); });

      // Listener for the main game config (everything EXCEPT cards)
      const configDocRef = doc(firestore, 'game', 'config');
    const unsubscribeConfig = onSnapshot(configDocRef, 
        (docSnap) => {
            if (docSnap.exists()) {
                 const configData = docSnap.data() as Omit<GameConfig, 'cards'>;
                 legacyClubs = (configData as any).clubs || {}; pushClubs();
                 setEditionNames((configData as any).editionNames);
                 setGameConfig(prevConfig => ({
                    ...(prevConfig || getDefaultGameConfig()),
                    ...configData,
                 }));
                 // Only clear error if we have the config
                 setError(prev => (prev === t('auth.configMissing') ? null : prev));
            } else {
                console.error("CRITICAL: Game config document ('/game/config') does not exist.");
                setError(t('auth.configMissing'));
            }
        },
        (err) => {
            console.error("Firestore onSnapshot error (GameConfig):", err);
            const contextualError = new FirestorePermissionError({
                operation: 'get',
                path: configDocRef.path,
            });
            errorEmitter.emit('permission-error', contextualError);
            setError(t('auth.permErrorGame'));
        }
    );

    // Listener for the 'cards' collection
    const cardsCollectionRef = collection(firestore, 'cards');
    const unsubscribeCards = onSnapshot(cardsCollectionRef, 
        (snapshot) => {
            const cardsData: Record<string, Card> = {};
            snapshot.forEach(doc => {
                cardsData[doc.id] = doc.data() as Card;
            });
            setGameConfig(prevConfig => ({
                ...(prevConfig || getDefaultGameConfig()),
                cards: cardsData,
            }));
        },
        (err) => {
            console.error("Firestore onSnapshot error (Cards):", err);
             setError(t('auth.cardsLoadError'));
        }
    );

    // Listener pro vlastní šablony vzhledu karet (admin → Karty → Šablony)
    const unsubscribeTemplates = onSnapshot(collection(firestore, 'cardTemplates'),
        (snapshot) => {
            const map: Record<string, CardTemplate> = {};
            snapshot.forEach(d => { map[d.id] = { ...(d.data() as CardTemplate), id: d.id }; });
            setCustomTemplates(map);
        },
        (err) => { console.warn('cardTemplates listener:', err); }
    );

    // Determine if we need to set up a player data listener
    let unsubscribePlayer: (() => void) | undefined;

    if (user) {
      const playerDocRef = doc(firestore, 'users', user.uid);

      unsubscribePlayer = onSnapshot(playerDocRef,
        (docSnap) => {
          if (docSnap.exists()) {
            const pd = docSnap.data() as PlayerData;

            // This is a good place for data migrations for existing users
            let needsUpdate = false;
            if (!pd.profile) {
                pd.profile = { displayName: t('common.player'), email: user.email || '' };
                needsUpdate = true;
            }
            if (!pd.stats?.penaltyStats) {
                if(!pd.stats) pd.stats = { matchesPlayed: 0, matchesWon: 0, leaguesCompleted: 0, level: 0 };
                pd.stats.penaltyStats = { wins: 0, losses: 0, draws: 0, goalsScored: 0, saves: 0, gamesPlayed: 0 };
                needsUpdate = true;
            }
             if (!pd.stats?.goalkeeperStats) { 
                 if(!pd.stats) pd.stats = { matchesPlayed: 0, matchesWon: 0, leaguesCompleted: 0, level: 0 };
                 pd.stats.goalkeeperStats = { highestScore: 0, totalSaves: 0, gamesPlayed: 0 };
                 needsUpdate = true;
            }
            if (!pd.stats?.strikerStats) {
                if(!pd.stats) pd.stats = { matchesPlayed: 0, matchesWon: 0, leaguesCompleted: 0, level: 0 };
                pd.stats.strikerStats = { highestScore: 0, totalGoals: 0, gamesPlayed: 0 };
                needsUpdate = true;
            }
            if (typeof pd.stats?.friendlyMatchesPlayed === 'undefined') {
                if(!pd.stats) pd.stats = { matchesPlayed: 0, matchesWon: 0, leaguesCompleted: 0, level: 0 };
                pd.stats.friendlyMatchesPlayed = 0;
                needsUpdate = true;
            }
            if (typeof pd.stats?.tutorialCompleted === 'undefined') {
                if(!pd.stats) pd.stats = { matchesPlayed: 0, matchesWon: 0, leaguesCompleted: 0, level: 0 };
                pd.stats.tutorialCompleted = false;
                needsUpdate = true;
            }

            // Migration for 11 players and formations
            if (!pd.squad || pd.squad.length < 11) {
                const newSquad = Array(11).fill(null);
                if (pd.squad) {
                    // Try to preserve existing players (up to 6)
                    pd.squad.forEach((id, i) => {
                        if (i < 11) newSquad[i] = id;
                    });
                }
                pd.squad = newSquad;
                needsUpdate = true;
            }
            if (!pd.formation) {
                pd.formation = '4-3-3';
                needsUpdate = true;
            }
            
            setPlayerData(pd);

            if(needsUpdate && !isOfflineRef.current) {
                setDoc(playerDocRef, { stats: pd.stats, profile: pd.profile, squad: pd.squad, formation: pd.formation }, { merge: true });
            }

            const adminRoleRef = doc(firestore, 'roles_admin', user.uid);
            getDoc(adminRoleRef).then(adminRoleSnap => {
              setLocalUser({
                id: user.uid,
                email: user.email ?? '',
                displayName: pd.profile?.displayName || t('common.player'),
                isAdmin: adminRoleSnap.exists() || user.email === 'tpriklenk@gmail.com' || user.email === 'buk113.buukk1@gmail.com' || user.email === 'admin44@admin.cz',
              });
              setError(prev => (prev === t('auth.permErrorPlayer') ? null : prev));
            }).catch(err => {
                console.error("Error checking admin role:", err);
                // Fallback to non-admin if check fails (e.g. offline)
                setLocalUser({
                    id: user.uid,
                    email: user.email ?? '',
                    displayName: pd.profile?.displayName || t('common.player'),
                    isAdmin: user.email === 'tpriklenk@gmail.com' || user.email === 'buk113.buukk1@gmail.com' || user.email === 'admin44@admin.cz',
                });
                setError(prev => (prev === t('auth.permErrorPlayer') ? null : prev));
            });
          } else {
            // Document doesn't exist - initialize it for the logged in user
            console.log("Player data document missing, initializing for user:", user.uid);
            const defaultPd = getDefaultPlayerData(user, gameConfig);
            setPlayerData(defaultPd);

            if (!isOfflineRef.current) {
                setDoc(playerDocRef, defaultPd).catch(err => console.error("Failed to initialize player data:", err));
            }

            setLocalUser({
                id: user.uid,
                email: user.email ?? '',
                displayName: defaultPd.profile?.displayName || t('common.player'),
                isAdmin: user.email === 'tpriklenk@gmail.com' || user.email === 'buk113.buukk1@gmail.com' || user.email === 'admin44@admin.cz',
            });
            setError(prev => (prev === t('auth.permErrorPlayer') ? null : prev));
          }
        },
        (err) => {
          console.error("Firestore onSnapshot error (PlayerData):", err);
          const contextualError = new FirestorePermissionError({
            operation: 'get',
            path: playerDocRef.path,
          });
          errorEmitter.emit('permission-error', contextualError);
          setError(t('auth.permErrorPlayer'));
        }
      );

    } else {
      setLocalUser(null);
      setPlayerData(null);
    }

      return () => {
          unsubscribeConfig();
          unsubscribeCards();
          unsubscribeTemplates();
          unsubscribeClubs();
          if (unsubscribePlayer) {
              unsubscribePlayer();
          }
      };
    } catch (e) {
      // Anything above (LocalStorage/IndexedDB access via the Firestore SDK,
      // JSON parsing of cached data, etc.) throwing must never crash the app —
      // show a recoverable error screen instead of a blank "client-side exception" page.
      console.error('Home: unexpected error while initializing app state', e);
      setError(t('auth.unexpectedError'));
      return undefined;
    }
  }, [user, isUserLoading, firestore, toast]);

  const handleAuthSuccess = (loggedInUser: User, userPlayerData: PlayerData) => {
    setLocalUser(loggedInUser);
    setPlayerData(userPlayerData);
  };

  const handleLogout = () => {
    setLocalUser(null);
    setPlayerData(null);
  };
  
  const shouldShowLoading = !isOverlayFinished || !dataIsReady;

  if (shouldShowLoading) {
    if (error) {
       return (
        <div className="flex flex-col items-center justify-center h-screen bg-background text-foreground p-8 text-center">
            <h2 className="text-2xl font-bold mb-4">{t('auth.loadError')}</h2>
            <p className="mb-8">{error}</p>
            <Button onClick={() => window.location.reload()}>{t('common.tryAgain')}</Button>
            {user && (
              <Button variant="ghost" className="mt-4" onClick={() => signOut(auth)}>{t('auth.signOut')}</Button>
            )}
        </div>
       );
    }
    
    return (
      <AnimatePresence>
        {shouldShowLoading && (
          <>
            <LoadingOverlay 
              key="loading" 
              onComplete={() => setVideoHasFinished(true)} 
              progress={loadingProgress}
            />
          </>
        )}
      </AnimatePresence>
    );
  }
  
  if (error) {
      return (
        <div className="flex items-center justify-center h-screen bg-destructive text-destructive-foreground p-8 text-center">
            {error}
        </div>
      );
  }

  return (
    <main className="game-container">
      {user && localUser && playerData && gameConfig ? (
        <GameClient
          user={localUser}
          initialPlayerData={playerData}
          gameConfig={gameConfig}
          onLogout={handleLogout}
          isOffline={isOffline}
        />
      ) : (
        <AuthForm onAuthSuccess={handleAuthSuccess} />
      )}
    </main>
  );
}
