'use client';

// ONLINE PvP — hook žijící na ROOT úrovni GameClientu (ne uvnitř FriendsScreen!), protože
// FriendsScreen se při odchodu na jinou obrazovku kompletně odmountuje (game-client.tsx
// renderuje jen `screens[currentScreen]`) — kdyby posluchače výzev žily tam, host by o
// přijetí výzvy nikdy nezjistil, pokud by mezitím odešel z obrazovky Kamarádi.
//
// Zodpovídá za OBĚ strany -- OBĚ teď jedou přes STEJNOU <Match3DView> (setMatch3DState),
// tedy přes plný, bohatý match3d/engine.ts (stadion/dav/textury/kompletní soupisky), NE
// přes zjednodušený samostatný přehrávač (starší match3d/GuestMatch3DView.tsx je od
// 2026-08-24 nepoužívaný -- engine.ts teď má vlastní "guest větev" ve frame(), viz tam):
//  - HOST (kdo klikl "Vyzvat"): sendChallenge() postaví reálné soupisky obou týmů (stejná
//    logika jako dosavadní lokální kamarádský zápas, viz match3d/buildTeams.ts), vytvoří
//    RTDB místnost + výzvu, a po přijetí spustí <Match3DView> s `config.online.isHost=true`
//    -- engine.ts pak žene zápas jako doposud, jen navíc streamuje snapshoty a přijímá
//    vstup soupeře.
//  - GUEST (kdo výzvu přijal): respondToIncoming(true) přepne místnost na 'live', postaví
//    Match3DEngineConfig ze zjednodušených soupisek uložených v místnosti (jen {name,
//    overall}, viz buildTeamFromRoomPlayers) a spustí TOTOŽNOU <Match3DView> s
//    `config.online.isHost=false` -- engine.ts vykreslí stejnou bohatou scénu, ale žádnou
//    fyziku/AI lokálně nepočítá, jen "loutkuje" podle snapshotů přijatých od hosta.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Database } from 'firebase/database';
import type { Firestore } from 'firebase/firestore';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import type { GameConfig, PlayerData, User } from '@/lib/definitions';
import type { Match3DEngineConfig, Match3DResult } from '@/match3d/types';
import type { PvpInvite, PvpInputMessage, PvpRoom, PvpRoomPlayerInfo } from '@/match3d/online-types';
import { buildMatch3DConfig, buildTeamFromRoomPlayers } from '@/match3d/buildTeams';
import { calculateSquadRating } from '@/lib/game-logic';
import { isRealtimeDbConfigured } from '@/firebase';
import {
  newRoomId,
  newInviteId,
  sendPvpInvite,
  listenForIncomingInvites,
  respondToInvite as respondToInviteRtdb,
  cancelInvite as cancelInviteRtdb,
  listenToRoom,
  publishSnapshot,
  publishInput,
  publishMatchEvent,
  ackHalftimeContinue,
  publishReplayState,
  endRoom,
  leaveRoom,
} from '@/lib/pvp-online';
import { useToast } from '@/hooks/use-toast';
import { useLanguage } from '@/lib/i18n-context';

interface UseOnlinePvpArgs {
  firestore: Firestore;
  database: Database | null;
  user: User;
  playerData: PlayerData;
  gameConfig: GameConfig;
  setMatch3DState: (
    state: { config: Match3DEngineConfig; onComplete: (result: Match3DResult) => void | Promise<void> } | null
  ) => void;
}

export function useOnlinePvp({ firestore, database, user, playerData, gameConfig, setMatch3DState }: UseOnlinePvpArgs) {
  const { toast } = useToast();
  const { t } = useLanguage();
  const [incomingInvites, setIncomingInvites] = useState<PvpInvite[]>([]);
  const [pendingSentInvite, setPendingSentInvite] = useState<PvpInvite | null>(null);

  const pendingConfigRef = useRef<Match3DEngineConfig | null>(null);
  const pendingFriendRef = useRef<{ id: string; displayName: string } | null>(null);
  const playerDataRef = useRef(playerData);
  playerDataRef.current = playerData;
  // Nastaveno TĚSNĚ před vlastním zrušením výzvy (cancelSentInvite) -- odliší "já jsem to
  // sám zrušil" od "kamarád odmítl" v listeneru níže (obě situace končí zmizením místnosti
  // pvp_rooms/{roomId}, ale jen ta druhá si zaslouží toast "Výzva odmítnuta").
  const cancelledRef = useRef(false);

  const incomingInvite = incomingInvites[0] || null;

  // -- Poslouchej PŘÍCHOZÍ výzvy pro mě, odkudkoli v appce --
  useEffect(() => {
    if (!database || !user?.id) return;
    return listenForIncomingInvites(database, user.id, setIncomingInvites);
  }, [database, user?.id]);

  // -- Poslouchej stav výzvy, kterou jsem JÁ odeslal jako host --
  // OPRAVA (2026-08-24): dřív se čekalo na `pvp_invites/{toUserId}/{inviteId}/status` --
  // cestu VLASTNĚNOU PŘÍJEMCEM výzvy (toUserId = kamarádovo uid, ne moje). Vyzyvatel na ni
  // sice mohl WRITE (poslat výzvu), ale typická RTDB bezpečnostní pravidla povolují READ
  // uzlu `pvp_invites/$uid` jen samotnému `$uid` -- vyzyvatelův listener tak dostal tichý
  // "permission denied" a NIKDY se nespustil, i když guest výzvu reálně přijal a jeho
  // zápas naběhl -- proto vyzyvatel visel navždy na "Čeká se, až ... přijme výzvu...".
  // `pvp_rooms/{roomId}` je oproti tomu sdílená cesta, kterou už beztak symetricky čte i
  // zapisuje OBOU stran po celou dobu zápasu (snapshot/input stream) -- spolehneme se na
  // ni i tady pro detekci přijetí (status 'live') i odmítnutí (místnost zmizí).
  useEffect(() => {
    if (!database || !pendingSentInvite) return;
    let resolved = false;
    const unsub = listenToRoom(database, pendingSentInvite.roomId, (room) => {
      if (resolved) return;
      if (!room) {
        // Místnost zmizela dřív, než se zápas rozjel -- buď kamarád výzvu odmítl
        // (respondToInvite v tom případě místnost smaže), nebo jsem ji zrušil sám
        // (cancelSentInvite níže) -- ten případ cancelledRef odliší od skutečného odmítnutí.
        resolved = true;
        setPendingSentInvite(null);
        if (cancelledRef.current) { cancelledRef.current = false; return; }
        toast({ title: t('onlinePvp.challengeDeclinedTitle'), description: t('onlinePvp.challengeDeclinedDesc') });
        return;
      }
      if (room.status === 'live' || room.status === 'ended') {
        resolved = true;
        const cfg = pendingConfigRef.current;
        const friend = pendingFriendRef.current;
        setPendingSentInvite(null);
        if (!cfg) return;
        setMatch3DState({
          config: cfg,
          onComplete: async (result: Match3DResult) => {
            try {
              const win = result.homeGoals > result.awayGoals;
              const draw = result.homeGoals === result.awayGoals;
              const msg = draw
                ? t('onlinePvp.resultDrawTemplate', { a: result.homeGoals, b: result.awayGoals })
                : win
                  ? t('onlinePvp.resultWinTemplate', { a: result.homeGoals, b: result.awayGoals })
                  : t('onlinePvp.resultLoseTemplate', { a: result.homeGoals, b: result.awayGoals });
              toast({
                title: win ? t('onlinePvp.winTitle') : draw ? t('onlinePvp.drawTitle') : t('onlinePvp.loseTitle'),
                description: friend ? t('onlinePvp.vsLabel', { name: friend.displayName, result: msg }) : msg,
              });
              const pd = playerDataRef.current;
              const playerDocRef = doc(firestore, 'users', user.id);
              const stats = {
                ...(pd.stats || {}),
                friendlyMatchesPlayed: ((pd.stats as any)?.friendlyMatchesPlayed || 0) + 1,
              };
              await setDoc(playerDocRef, { stats }, { merge: true });
            } catch (e) {
              console.error('Error saving online PvP result (host):', e);
            }
          },
        });
      }
    });
    return unsub;
  }, [database, pendingSentInvite, setMatch3DState, toast, firestore, user, t]);

  // -- HOST: odeslání výzvy --
  const sendChallenge = useCallback(
    async (friend: { id: string; displayName: string }) => {
      if (!isRealtimeDbConfigured() || !database) {
        toast({
          variant: 'destructive',
          title: t('onlinePvp.notConfiguredTitle'),
          description: t('onlinePvp.notConfiguredDesc'),
        });
        return;
      }
      if (!playerData.squad || playerData.squad.filter((c) => c !== null).length < 6) {
        toast({ variant: 'destructive', title: t('friends.genericError'), description: t('onlinePvp.needFullSquad') });
        return;
      }

      try {
        const friendSnap = await getDoc(doc(firestore, 'users', friend.id));
        const friendData = friendSnap.exists() ? (friendSnap.data() as PlayerData) : null;
        const friendSquadSize = friendData?.squad ? friendData.squad.filter((c) => c !== null).length : 0;
        const friendRating = friendData ? calculateSquadRating(friendData.squad, gameConfig.cards, friendData) : 65;

        if (friendSquadSize < 6) {
          toast({
            title: t('onlinePvp.friendIncompleteSquadTitle'),
            description: t('onlinePvp.friendIncompleteSquadDesc', { name: friend.displayName }),
          });
          return;
        }

        const baseConfig = buildMatch3DConfig(
          playerData,
          gameConfig,
          { name: friend.displayName, rating: friendRating, data: friendData },
          playerData.profile?.displayName
        );

        cancelledRef.current = false;
        const roomId = newRoomId();
        const inviteId = newInviteId();
        const toRoomPlayers = (players: Match3DEngineConfig['homePlayers']): PvpRoomPlayerInfo[] =>
          players.map((p) => ({ name: p.name, overall: p.overall }));

        const room: PvpRoom = {
          id: roomId,
          hostId: user.id,
          hostName: user.displayName,
          guestId: friend.id,
          guestName: friend.displayName,
          status: 'lobby',
          formation: baseConfig.formation || '4-3-3',
          homeTeamName: baseConfig.homeTeamName,
          awayTeamName: baseConfig.awayTeamName,
          homePlayers: toRoomPlayers(baseConfig.homePlayers),
          awayPlayers: toRoomPlayers(baseConfig.awayPlayers),
          createdAt: Date.now(),
        };

        const invite: PvpInvite = {
          id: inviteId,
          fromUserId: user.id,
          fromUserName: user.displayName,
          toUserId: friend.id,
          toUserName: friend.displayName,
          status: 'pending',
          roomId,
          createdAt: Date.now(),
        };

        const onlineConfig: Match3DEngineConfig = {
          ...baseConfig,
          online: {
            isHost: true,
            roomId,
            onLocalSnapshot: (snapshot) => {
              publishSnapshot(database, roomId, snapshot);
            },
            onLocalEvent: (event) => {
              publishMatchEvent(database, roomId, event);
            },
            onMatchEnd: (result) => {
              endRoom(database, roomId, { homeGoals: result.homeGoals, awayGoals: result.awayGoals }).catch(() => {});
            },
            onHalftimeContinue: () => {
              ackHalftimeContinue(database, roomId, 'host').catch(() => {});
            },
            onLocalReplay: (state) => {
              publishReplayState(database, roomId, state);
            },
          },
        };

        await sendPvpInvite(database, invite, room);

        pendingConfigRef.current = onlineConfig;
        pendingFriendRef.current = friend;
        setPendingSentInvite(invite);
      } catch (e) {
        console.error('Error sending PvP invite:', e);
        toast({ variant: 'destructive', title: t('friends.genericError'), description: t('onlinePvp.sendChallengeFail') });
      }
    },
    [database, firestore, playerData, gameConfig, user, toast, t]
  );

  const cancelSentInvite = useCallback(async () => {
    if (!database || !pendingSentInvite) return;
    cancelledRef.current = true;
    try {
      await cancelInviteRtdb(database, pendingSentInvite.toUserId, pendingSentInvite.id, pendingSentInvite.roomId);
    } finally {
      setPendingSentInvite(null);
      pendingConfigRef.current = null;
      pendingFriendRef.current = null;
    }
  }, [database, pendingSentInvite]);

  // -- GUEST: reakce na příchozí výzvu --
  const respondToIncoming = useCallback(
    async (accept: boolean) => {
      if (!database || !incomingInvite) return;
      const invite = incomingInvite;
      try {
        await respondToInviteRtdb(database, invite, accept);
      } catch (e) {
        console.error('Error responding to PvP invite:', e);
        toast({ variant: 'destructive', title: t('friends.genericError'), description: t('onlinePvp.respondFail') });
        return;
      }
      setIncomingInvites((prev) => prev.filter((i) => i.id !== invite.id));
      if (accept) {
        const unsub = listenToRoom(database, invite.roomId, (room: PvpRoom | null) => {
          if (!room) return;
          unsub();
          // GUEST: STEJNÁ bohatá <Match3DView> jako host, jen config.online.isHost=false --
          // engine.ts pak vykreslí plný stadion/dav/textury/soupisky, ale místo lokální
          // fyziky/AI jen "loutkuje" podle snapshotů přijatých od hosta (viz engine.ts
          // frame() guest větev a match-3d-view.tsx).
          const guestConfig: Match3DEngineConfig = {
            homeTeamName: room.homeTeamName,
            awayTeamName: room.awayTeamName,
            homePlayers: buildTeamFromRoomPlayers(room.homePlayers),
            awayPlayers: buildTeamFromRoomPlayers(room.awayPlayers),
            formation: room.formation || '4-3-3',
            online: {
              isHost: false,
              roomId: invite.roomId,
              // GUEST: engine.ts posílá vlastní vstup (joystick/tlačítka -- STEJNÝ nativní
              // #joyZone/#btnZone HUD jako host, viz engine.ts guestSendInput) sem, my ho
              // rovnou pošleme hostovi do RTDB.
              onLocalInput: (input: PvpInputMessage) => publishInput(database, invite.roomId, input),
              onHalftimeContinue: () => {
                ackHalftimeContinue(database, invite.roomId, 'guest').catch(() => {});
              },
              onLocalReplay: (state) => {
                publishReplayState(database, invite.roomId, state);
              },
            },
          };
          setMatch3DState({
            config: guestConfig,
            onComplete: async (result: Match3DResult) => {
              try {
                const win = result.awayGoals > result.homeGoals;
                const draw = result.awayGoals === result.homeGoals;
                const msg = draw
                  ? t('onlinePvp.resultDrawTemplate', { a: result.awayGoals, b: result.homeGoals })
                  : win
                    ? t('onlinePvp.resultWinTemplate', { a: result.awayGoals, b: result.homeGoals })
                    : t('onlinePvp.resultLoseTemplate', { a: result.awayGoals, b: result.homeGoals });
                toast({
                  title: win ? t('onlinePvp.winTitle') : draw ? t('onlinePvp.drawTitle') : t('onlinePvp.loseTitle'),
                  description: t('onlinePvp.vsLabel', { name: room.hostName, result: msg }),
                });
                const pd = playerDataRef.current;
                const playerDocRef = doc(firestore, 'users', user.id);
                const stats = {
                  ...(pd.stats || {}),
                  friendlyMatchesPlayed: ((pd.stats as any)?.friendlyMatchesPlayed || 0) + 1,
                };
                await setDoc(playerDocRef, { stats }, { merge: true });
              } catch (e) {
                console.error('Error saving online PvP result (guest):', e);
              } finally {
                leaveRoom(database, invite.roomId).catch(() => {});
              }
            },
          });
        });
      }
    },
    [database, incomingInvite, toast, firestore, user, setMatch3DState, t]
  );

  // H2H matchmaking: výzva od hráče, se kterým mě spároval front (window.__fcMmPartner), se přijme automaticky.
  useEffect(() => {
    if (!incomingInvite) return;
    if (typeof window !== 'undefined' && (window as any).__fcMmPartner === incomingInvite.fromUserId) {
      (window as any).__fcMmPartner = null;
      respondToIncoming(true);
    }
  }, [incomingInvite, respondToIncoming]);

  return {
    incomingInvite,
    respondToIncoming,
    pendingSentInvite,
    cancelSentInvite,
    sendChallenge,
  };
}
