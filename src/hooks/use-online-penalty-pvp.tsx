'use client';

// ONLINE PENALTY PvP (2026-08-26) — real-time role-swap (střelec ↔ brankář) penaltový
// rozstřel z Kamarádi → [Penalty], přes Firebase Realtime Database + STEJNÝ 3D
// match3d/engine.ts (skipToPenalties), viz project memory [[online_penalty_pvp]] pro plnou
// architekturu. Žije na ROOT úrovni GameClientu (ne uvnitř FriendsScreen), ze STEJNÉHO
// důvodu jako hooks/use-online-pvp.tsx a hooks/use-online-head-pvp.tsx: FriendsScreen se
// při odchodu na jinou obrazovku kompletně odmountuje, takže posluchač příchozích
// výzev/přijetí by tam umřel.
//
// Zodpovídá za OBĚ strany, OBĚ jedou přes STEJNOU <Match3DView> (setMatch3DState) jako
// běžný online 3D zápas, jen s `skipToPenalties:true` navíc:
//  - HOST (Vyzyvatel, engine tým H): sendPenaltyChallenge() postaví reálné soupisky obou
//    stran (stejná logika jako use-online-pvp.tsx), vytvoří RTDB místnost + výzvu, a po
//    přijetí spustí <Match3DView> s `config.online.isHost=true` -- engine.ts pak běží
//    AUTORITATIVNÍ fyziku identickou se single-playerovým rozstřelem, jen obě dřív-RNG
//    "AI" větve (náhodná střela týmu A / náhodný skok away brankáře) nahradí SKUTEČNÝM
//    vstupem od guesta.
//  - GUEST (Host v češtině zadání = invited player, engine tým A): respondToIncoming(true)
//    přepne místnost na 'live' a spustí TOTOŽNOU <Match3DView> s `config.online.isHost=false`
//    -- engine.ts vůbec neběží lokální fyziku (`isPenaltyShootoutGuestView`), jen zrcadlí
//    stav podle PenaltyPvpSnapshot a odesílá vlastní vstup (swipe-to-shoot / GK šipky).

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Database } from 'firebase/database';
import type { Firestore } from 'firebase/firestore';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import type { GameConfig, PlayerData, User } from '@/lib/definitions';
import type { Match3DEngineConfig, Match3DResult } from '@/match3d/types';
import type { PvpInvite, PenaltyPvpRoom } from '@/match3d/online-types';
import { buildMatch3DConfig, buildTeamFromRoomPlayers } from '@/match3d/buildTeams';
import { calculateSquadRating } from '@/lib/game-logic';
import { isRealtimeDbConfigured } from '@/firebase';
import {
  newPenaltyRoomId,
  newInviteId,
  sendPenaltyPvpInvite,
  listenForIncomingPenaltyInvites,
  respondToPenaltyInvite as respondToPenaltyInviteRtdb,
  cancelPenaltyInvite as cancelPenaltyInviteRtdb,
  listenToPenaltyRoom,
  publishPenaltySnapshot,
  publishPenaltyInput,
  endPenaltyRoom,
  leavePenaltyRoom,
} from '@/lib/pvp-online';
import { useToast } from '@/hooks/use-toast';
import { useLanguage } from '@/lib/i18n-context';

interface UseOnlinePenaltyPvpArgs {
  firestore: Firestore;
  database: Database | null;
  user: User;
  playerData: PlayerData;
  gameConfig: GameConfig;
  setMatch3DState: (
    state: { config: Match3DEngineConfig; onComplete: (result: Match3DResult) => void | Promise<void> } | null
  ) => void;
}

const EMPTY_PENALTY_STATS = { wins: 0, losses: 0, draws: 0, goalsScored: 0, saves: 0, gamesPlayed: 0 };

export function useOnlinePenaltyPvp({
  firestore,
  database,
  user,
  playerData,
  gameConfig,
  setMatch3DState,
}: UseOnlinePenaltyPvpArgs) {
  const { toast } = useToast();
  const { t } = useLanguage();
  const [incomingPenaltyInvites, setIncomingPenaltyInvites] = useState<PvpInvite[]>([]);
  const [pendingSentPenaltyInvite, setPendingSentPenaltyInvite] = useState<PvpInvite | null>(null);

  const pendingConfigRef = useRef<Match3DEngineConfig | null>(null);
  const pendingFriendRef = useRef<{ id: string; displayName: string } | null>(null);
  const playerDataRef = useRef(playerData);
  playerDataRef.current = playerData;
  // Nastaveno TĚSNĚ před vlastním zrušením výzvy -- odliší "já jsem to sám zrušil" od
  // "kamarád odmítl" v listeneru níže (stejný vzor jako use-online-pvp.tsx).
  const cancelledRef = useRef(false);

  const incomingPenaltyInvite = incomingPenaltyInvites[0] || null;

  // -- Poslouchej PŘÍCHOZÍ výzvy pro mě, odkudkoli v appce --
  useEffect(() => {
    if (!database || !user?.id) return;
    return listenForIncomingPenaltyInvites(database, user.id, setIncomingPenaltyInvites);
  }, [database, user?.id]);

  // Uloží výsledek penaltového rozstřelu do stats.penaltyStats + vyplatí coiny (stejná
  // logika jako screens/penalty.tsx pro lokální minihru), z pohledu buď hosta (tým H), nebo
  // guesta (tým A).
  const applyPenaltyResult = useCallback(
    async (result: Match3DResult, perspective: 'H' | 'A', opponentName: string) => {
      try {
        if (!firestore) return;
        const playerWins = result.penaltyWinner === perspective;
        const goalsScored = (perspective === 'H' ? result.homePenalties : result.awayPenalties) || 0;

        const playerDocRef = doc(firestore, 'users', user.id);
        const snap = await getDoc(playerDocRef);
        const currentStats: any = (snap.exists() ? snap.data().stats : playerDataRef.current.stats) || {};
        const currentCoins: number = (snap.exists() ? snap.data().coins : playerDataRef.current.coins) || 0;
        const stats = { ...currentStats };
        const pStats = { ...(stats.penaltyStats || EMPTY_PENALTY_STATS) };

        pStats.gamesPlayed = (pStats.gamesPlayed || 0) + 1;
        pStats.goalsScored = (pStats.goalsScored || 0) + goalsScored;

        let coinsWon = 0;
        if (playerWins) {
          pStats.wins = (pStats.wins || 0) + 1;
          coinsWon = gameConfig.settings.matchRewardCoins;
        } else {
          pStats.losses = (pStats.losses || 0) + 1;
        }
        stats.penaltyStats = pStats;

        await setDoc(playerDocRef, { stats, coins: currentCoins + coinsWon }, { merge: true });

        const score = perspective === 'H'
          ? `${result.homePenalties ?? 0}:${result.awayPenalties ?? 0}`
          : `${result.awayPenalties ?? 0}:${result.homePenalties ?? 0}`;
        toast({
          title: playerWins ? t('match.penalty.win') : t('match.penalty.lose'),
          description: t('onlinePvp.penaltyVsLabel', { name: opponentName, result: score }),
        });
      } catch (e) {
        console.error('Error saving online penalty PvP result:', e);
      }
    },
    [firestore, gameConfig, user, toast, t]
  );

  // -- Poslouchej stav výzvy, kterou jsem JÁ odeslal jako host --
  useEffect(() => {
    if (!database || !pendingSentPenaltyInvite) return;
    let resolved = false;
    const unsub = listenToPenaltyRoom(database, pendingSentPenaltyInvite.roomId, (room: PenaltyPvpRoom | null) => {
      if (resolved) return;
      if (!room) {
        resolved = true;
        setPendingSentPenaltyInvite(null);
        if (cancelledRef.current) { cancelledRef.current = false; return; }
        toast({ title: t('onlinePvp.challengeDeclinedTitle'), description: t('onlinePvp.penaltyChallengeDeclinedDesc') });
        return;
      }
      if (room.status === 'live' || room.status === 'ended') {
        resolved = true;
        const cfg = pendingConfigRef.current;
        const friend = pendingFriendRef.current;
        setPendingSentPenaltyInvite(null);
        if (!cfg) return;
        setMatch3DState({
          config: cfg,
          onComplete: async (result: Match3DResult) => {
            await applyPenaltyResult(result, 'H', friend?.displayName || room.guestName);
          },
        });
      }
    });
    return unsub;
  }, [database, pendingSentPenaltyInvite, setMatch3DState, toast, t, applyPenaltyResult]);

  // -- HOST: odeslání výzvy --
  const sendPenaltyChallenge = useCallback(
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
        (baseConfig as any).skipToPenalties = true;

        cancelledRef.current = false;
        const roomId = newPenaltyRoomId();
        const inviteId = newInviteId();

        const room: PenaltyPvpRoom = {
          id: roomId,
          hostId: user.id,
          hostName: user.displayName,
          guestId: friend.id,
          guestName: friend.displayName,
          status: 'lobby',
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
            onLocalPenaltySnapshot: (snapshot) => {
              publishPenaltySnapshot(database, roomId, snapshot);
            },
            onMatchEnd: (result) => {
              const winner = result.penaltyWinner === 'H' ? 'host' : 'guest';
              endPenaltyRoom(database, roomId, {
                winner,
                hostScore: result.homePenalties || 0,
                guestScore: result.awayPenalties || 0,
              }).catch(() => {});
            },
          },
        };

        await sendPenaltyPvpInvite(database, invite, room);

        pendingConfigRef.current = onlineConfig;
        pendingFriendRef.current = friend;
        setPendingSentPenaltyInvite(invite);
      } catch (e) {
        console.error('Error sending penalty PvP invite:', e);
        toast({ variant: 'destructive', title: t('friends.genericError'), description: t('onlinePvp.penaltySendChallengeFail') });
      }
    },
    [database, firestore, playerData, gameConfig, user, toast, t]
  );

  const cancelSentPenaltyInvite = useCallback(async () => {
    if (!database || !pendingSentPenaltyInvite) return;
    cancelledRef.current = true;
    try {
      await cancelPenaltyInviteRtdb(database, pendingSentPenaltyInvite.toUserId, pendingSentPenaltyInvite.id, pendingSentPenaltyInvite.roomId);
    } finally {
      setPendingSentPenaltyInvite(null);
      pendingConfigRef.current = null;
      pendingFriendRef.current = null;
    }
  }, [database, pendingSentPenaltyInvite]);

  // -- GUEST: reakce na příchozí výzvu --
  const respondToPenaltyIncoming = useCallback(
    async (accept: boolean) => {
      if (!database || !incomingPenaltyInvite) return;
      const invite = incomingPenaltyInvite;
      try {
        await respondToPenaltyInviteRtdb(database, invite, accept);
      } catch (e) {
        console.error('Error responding to penalty PvP invite:', e);
        toast({ variant: 'destructive', title: t('friends.genericError'), description: t('onlinePvp.respondFail') });
        return;
      }
      setIncomingPenaltyInvites((prev) => prev.filter((i) => i.id !== invite.id));
      if (accept) {
        const unsub = listenToPenaltyRoom(database, invite.roomId, (room: PenaltyPvpRoom | null) => {
          if (!room) return;
          unsub();
          // GUEST: soupisky se v místnosti neukládají (na rozdíl od pvp_rooms) -- pro
          // rozstřel jen potřebujeme JMÉNA týmů + GK/útočné statistiky, buildTeamFromRoomPlayers
          // vrátí korektní vyváženou výchozí sadu (65 OVR) i s prázdným polem.
          const guestConfig: Match3DEngineConfig = {
            homeTeamName: room.hostName,
            awayTeamName: room.guestName,
            homePlayers: buildTeamFromRoomPlayers([]),
            awayPlayers: buildTeamFromRoomPlayers([]),
            skipToPenalties: true,
            online: {
              isHost: false,
              roomId: invite.roomId,
              onLocalPenaltyInput: (input) => publishPenaltyInput(database, invite.roomId, input),
            },
          };
          setMatch3DState({
            config: guestConfig,
            onComplete: async (result: Match3DResult) => {
              try {
                await applyPenaltyResult(result, 'A', room.hostName);
              } finally {
                leavePenaltyRoom(database, invite.roomId).catch(() => {});
              }
            },
          });
        });
      }
    },
    [database, incomingPenaltyInvite, toast, t, setMatch3DState, applyPenaltyResult]
  );

  // Friend Match: výzva od hráče z mojí lobby (window.__fcMmPartner) se přijme automaticky.
  useEffect(() => {
    if (!incomingPenaltyInvite) return;
    if (typeof window !== 'undefined' && (window as any).__fcMmPartner === incomingPenaltyInvite.fromUserId) {
      (window as any).__fcMmPartner = null;
      respondToPenaltyIncoming(true);
    }
  }, [incomingPenaltyInvite, respondToPenaltyIncoming]);

  return {
    incomingPenaltyInvite,
    respondToPenaltyIncoming,
    pendingSentPenaltyInvite,
    cancelSentPenaltyInvite,
    sendPenaltyChallenge,
  };
}
