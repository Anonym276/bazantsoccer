'use client';

// ONLINE HEAD SOCCER PvP (2026-08-24) — žije na ROOT úrovni GameClientu, ne uvnitř
// FriendsScreen, ze STEJNÉHO důvodu jako hooks/use-online-pvp.tsx (3D zápas): FriendsScreen
// se při odchodu na jinou obrazovku kompletně odmountuje (game-client.tsx renderuje jen
// `screens[currentScreen]`), takže posluchač příchozích výzev/přijetí by tam umřel.
//
// Architektura je záměrně 1:1 analogická 3D PvP (viz [[online_pvp_multiplayer]] v project
// memory pro plnou historii): host-authoritative, real-time přes Firebase Realtime
// Database, vlastní dedikovaná místnost `head_pvp_rooms/{roomId}` (viz
// match3d/online-types.ts), a stejný "poslouchej pvp_rooms, ne pvp_invites, pro detekci
// přijetí" fix použitý rovnou od začátku (asymetrická RTDB read pravidla by jinak nechala
// odesílatele výzvy navždy viset na "Čeká se, až ... přijme výzvu...").
//
// Na rozdíl od 3D PvP tu NENÍ potřeba stavět soupisky/formace — Head Soccer je nezávislá
// 2D canvas minihra (components/head-soccer.tsx) bez OVR/statů, takže `sendHeadChallenge`
// jen vytvoří místnost + výzvu, žádný `buildMatch3DConfig`-ekvivalent není potřeba.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Database } from 'firebase/database';
import type { User } from '@/lib/definitions';
import type { PvpInvite, HeadPvpRoom } from '@/match3d/online-types';
import { isRealtimeDbConfigured } from '@/firebase';
import {
  newHeadRoomId,
  newInviteId,
  sendHeadPvpInvite,
  listenForIncomingHeadInvites,
  respondToHeadInvite as respondToHeadInviteRtdb,
  cancelHeadInvite as cancelHeadInviteRtdb,
  listenToHeadRoom,
  leaveHeadRoom,
} from '@/lib/pvp-online';
import { useToast } from '@/hooks/use-toast';
import { useLanguage } from '@/lib/i18n-context';

interface UseOnlineHeadPvpArgs {
  database: Database | null;
  user: User;
}

export interface HeadSoccerMatchResult {
  playerWins: boolean;
  playerScore: number;
  opponentScore: number;
}

export interface HeadPvpMatchState {
  roomId: string;
  isHost: boolean;
  opponentName: string;
  onComplete: (result: HeadSoccerMatchResult) => void | Promise<void>;
}

export function useOnlineHeadPvp({ database, user }: UseOnlineHeadPvpArgs) {
  const { toast } = useToast();
  const { t } = useLanguage();
  const [incomingHeadInvites, setIncomingHeadInvites] = useState<PvpInvite[]>([]);
  const [pendingSentHeadInvite, setPendingSentHeadInvite] = useState<PvpInvite | null>(null);
  const [headMatchState, setHeadMatchState] = useState<HeadPvpMatchState | null>(null);

  const pendingFriendRef = useRef<{ id: string; displayName: string } | null>(null);
  // Nastaveno TĚSNĚ před vlastním zrušením výzvy — odliší "já jsem to sám zrušil" od
  // "kamarád odmítl" v listeneru níže (viz stejný vzor v hooks/use-online-pvp.tsx).
  const cancelledRef = useRef(false);

  const incomingHeadInvite = incomingHeadInvites[0] || null;

  // -- Poslouchej PŘÍCHOZÍ výzvy pro mě, odkudkoli v appce --
  useEffect(() => {
    if (!database || !user?.id) return;
    return listenForIncomingHeadInvites(database, user.id, setIncomingHeadInvites);
  }, [database, user?.id]);

  // -- Poslouchej stav výzvy, kterou jsem JÁ odeslal jako host --
  useEffect(() => {
    if (!database || !pendingSentHeadInvite) return;
    let resolved = false;
    const unsub = listenToHeadRoom(database, pendingSentHeadInvite.roomId, (room: HeadPvpRoom | null) => {
      if (resolved) return;
      if (!room) {
        resolved = true;
        setPendingSentHeadInvite(null);
        if (cancelledRef.current) { cancelledRef.current = false; return; }
        toast({ title: t('onlinePvp.challengeDeclinedTitle'), description: t('onlinePvp.headChallengeDeclinedDesc') });
        return;
      }
      if (room.status === 'live' || room.status === 'ended') {
        resolved = true;
        const friend = pendingFriendRef.current;
        setPendingSentHeadInvite(null);
        setHeadMatchState({
          roomId: room.id,
          isHost: true,
          opponentName: friend?.displayName || room.guestName,
          onComplete: (result) => {
            toast({
              title: result.playerWins ? t('onlinePvp.winTitle') : t('onlinePvp.headMatchEndTitle'),
              description: t('onlinePvp.headVsLabel', {
                name: room.guestName,
                result: `${result.playerScore}:${result.opponentScore}`,
              }),
            });
          },
        });
      }
    });
    return unsub;
  }, [database, pendingSentHeadInvite, toast, t]);

  // -- HOST: odeslání výzvy --
  const sendHeadChallenge = useCallback(
    async (friend: { id: string; displayName: string }) => {
      if (!isRealtimeDbConfigured() || !database) {
        toast({
          variant: 'destructive',
          title: t('onlinePvp.notConfiguredTitle'),
          description: t('onlinePvp.notConfiguredDesc'),
        });
        return;
      }

      try {
        cancelledRef.current = false;
        const roomId = newHeadRoomId();
        const inviteId = newInviteId();

        const room: HeadPvpRoom = {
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

        await sendHeadPvpInvite(database, invite, room);

        pendingFriendRef.current = friend;
        setPendingSentHeadInvite(invite);
      } catch (e) {
        console.error('Error sending Head Soccer PvP invite:', e);
        toast({ variant: 'destructive', title: t('friends.genericError'), description: t('onlinePvp.headSendChallengeFail') });
      }
    },
    [database, user, toast, t]
  );

  const cancelSentHeadInvite = useCallback(async () => {
    if (!database || !pendingSentHeadInvite) return;
    cancelledRef.current = true;
    try {
      await cancelHeadInviteRtdb(database, pendingSentHeadInvite.toUserId, pendingSentHeadInvite.id, pendingSentHeadInvite.roomId);
    } finally {
      setPendingSentHeadInvite(null);
      pendingFriendRef.current = null;
    }
  }, [database, pendingSentHeadInvite]);

  // -- GUEST: reakce na příchozí výzvu --
  const respondToHeadIncoming = useCallback(
    async (accept: boolean) => {
      if (!database || !incomingHeadInvite) return;
      const invite = incomingHeadInvite;
      try {
        await respondToHeadInviteRtdb(database, invite, accept);
      } catch (e) {
        console.error('Error responding to Head Soccer PvP invite:', e);
        toast({ variant: 'destructive', title: t('friends.genericError'), description: t('onlinePvp.respondFail') });
        return;
      }
      setIncomingHeadInvites((prev) => prev.filter((i) => i.id !== invite.id));
      if (accept) {
        setHeadMatchState({
          roomId: invite.roomId,
          isHost: false,
          opponentName: invite.fromUserName,
          onComplete: (result) => {
            toast({
              title: result.playerWins ? t('onlinePvp.winTitle') : t('onlinePvp.headMatchEndTitle'),
              description: t('onlinePvp.headVsLabel', {
                name: invite.fromUserName,
                result: `${result.playerScore}:${result.opponentScore}`,
              }),
            });
          },
        });
      }
    },
    [database, incomingHeadInvite, toast, t]
  );

  // Friend Match: výzva od hráče z mojí lobby (window.__fcMmPartner) se přijme automaticky.
  useEffect(() => {
    if (!incomingHeadInvite) return;
    if (typeof window !== 'undefined' && (window as any).__fcMmPartner === incomingHeadInvite.fromUserId) {
      (window as any).__fcMmPartner = null;
      respondToHeadIncoming(true);
    }
  }, [incomingHeadInvite, respondToHeadIncoming]);

  // -- Opuštění probíhajícího/skončeného zápasu (tlačítko "Do menu" v head-soccer.tsx) --
  const exitHeadMatch = useCallback(() => {
    if (database && headMatchState) {
      leaveHeadRoom(database, headMatchState.roomId).catch(() => {});
    }
    setHeadMatchState(null);
  }, [database, headMatchState]);

  return {
    incomingHeadInvite,
    respondToHeadIncoming,
    pendingSentHeadInvite,
    cancelSentHeadInvite,
    sendHeadChallenge,
    headMatchState,
    exitHeadMatch,
  };
}
