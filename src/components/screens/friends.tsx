
"use client";
import { FcBackground, FcScreenHeader } from "@/components/fc-ui";

import type {
  GameConfig,
  PlayerData,
  User,
  FriendRequest,
} from '@/lib/definitions';
import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { useFirestore, FirestorePermissionError, errorEmitter } from '@/firebase';
import {
  doc,
  setDoc,
  getDoc,
  collection,
  query,
  where,
  writeBatch,
  onSnapshot,
  deleteDoc,
  getDocs,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import { Trash2, Swords, Target, PersonStanding } from 'lucide-react';
import { useLanguage } from '@/lib/i18n-context';
// Removed AlertDialog imports

interface FriendsScreenProps {
  user: User;
  playerData: PlayerData;
  gameConfig: GameConfig;
  setCurrentScreen: (screen: any) => void;
  setIsLoading: (loading: boolean) => void;
  /** ONLINE PvP: odešle skutečnou výzvu kamarádovi přes Realtime Database (viz
   *  hooks/use-online-pvp.tsx) -- logika žije na úrovni GameClientu, ne tady, protože
   *  po odchodu z téhle obrazovky by se FriendsScreen odmountoval i s posluchačem. */
  onChallenge: (friend: User) => void | Promise<void>;
  /** ONLINE HEAD SOCCER PvP: stejný princip jako onChallenge výše, jen pro dedikovanou
   *  1v1 hlavičkovanou (viz hooks/use-online-head-pvp.tsx + components/head-soccer.tsx). */
  onHeadChallenge: (friend: User) => void | Promise<void>;
  /** ONLINE PENALTY PvP (2026-08-26): stejný princip jako onChallenge/onHeadChallenge výše,
   *  jen pro real-time role-swap penaltový rozstřel (viz hooks/use-online-penalty-pvp.tsx +
   *  match3d/engine.ts skipToPenalties+online). Nahrazuje starší Firestore
   *  `penalty_shootouts`/PenaltyShootoutMatch tahový 2D flow, který zůstává v kódu
   *  orphaned (viz project memory [[online_penalty_pvp]]). */
  onPenaltyChallenge: (friend: User) => void | Promise<void>;
}

export default function FriendsScreen({
  user,
  playerData,
  gameConfig,
  setCurrentScreen,
  setIsLoading,
  onChallenge,
  onHeadChallenge,
  onPenaltyChallenge,
}: FriendsScreenProps) {
  const { toast } = useToast();
  const { t } = useLanguage();
  const firestore = useFirestore();
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<User[]>([]);
  const [friends, setFriends] = useState<User[]>([]);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [sentRequestIds, setSentRequestIds] = useState<Set<string>>(new Set());

  // Fetch friends' data
  useEffect(() => {
    if (!firestore || !playerData.friendIds || playerData.friendIds.length === 0) {
      setFriends([]);
      return;
    }
    const fetchFriends = async () => {
      const friendPromises = playerData.friendIds!.map(id => getDoc(doc(firestore, 'users', id)));
      try {
        const friendDocs = await Promise.all(friendPromises);
        const friendsData = friendDocs
          .filter(docSnap => docSnap.exists())
          .map(docSnap => {
            const data = docSnap.data() as PlayerData;
            return {
              id: docSnap.id,
              displayName: data.profile.displayName,
              email: data.profile.email || '',
              isAdmin: false,
            };
          });
        setFriends(friendsData);
      } catch (error) {
        console.error("Error fetching friends' profiles:", error);
      }
    };
    fetchFriends();
  }, [firestore, playerData.friendIds]);

  // Listen for incoming friend requests
  useEffect(() => {
    if (!firestore) return;
    const requestsQuery = query(collection(firestore, 'friend_requests'), where('toUserId', '==', user.id));
    const unsubscribe = onSnapshot(requestsQuery, snapshot => {
      const reqs = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as FriendRequest));
      setRequests(reqs);
    }, (error) => {
      console.error("Permission error listening to friend requests:", error);
      const contextualError = new FirestorePermissionError({
          path: 'friend_requests',
          operation: 'list'
      });
      errorEmitter.emit('permission-error', contextualError);
    });

    const sentRequestsQuery = query(collection(firestore, 'friend_requests'), where('fromUserId', '==', user.id));
    const unsubscribeSent = onSnapshot(sentRequestsQuery, snapshot => {
        const sentIds = new Set(snapshot.docs.map(d => (d.data() as FriendRequest).toUserId));
        setSentRequestIds(sentIds);
    }, (error) => {
        // This query might also fail depending on rules, handle gracefully.
        console.error("Permission error listening to sent requests:", error);
    });

    return () => {
        unsubscribe();
        unsubscribeSent();
    };
  }, [firestore, user.id]);

  const handleSearch = async () => {
    if (!searchText.trim() || !firestore) return;
    setIsLoading(true);
    try {
      const usersRef = collection(firestore, 'users');
      // Simple case-sensitive search for demo purposes
      const q = query(usersRef, where('profile.displayName', '==', searchText.trim()));
      const querySnapshot = await getDocs(q);

      const allFriendAndRequestIds = new Set([
        user.id,
        ...(playerData.friendIds || []),
        ...requests.map(r => r.fromUserId),
        ...Array.from(sentRequestIds),
      ]);

      const results = querySnapshot.docs
        .filter(doc => !allFriendAndRequestIds.has(doc.id))
        .map(doc => {
            const data = doc.data() as PlayerData;
            return {
              id: doc.id,
              displayName: data.profile.displayName,
              email: data.profile.email || '',
              isAdmin: false,
            };
        });
        
      setSearchResults(results);
      if (results.length === 0) {
        toast({
          title: t('friends.notFoundTitle'),
          description: t('friends.notFoundDesc'),
        });
      }
    } catch (error: any) {
      console.error(error);
      toast({ variant: 'destructive', title: t('friends.searchErrorTitle'), description: t('friends.searchErrorDesc')})
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendRequest = async (toUser: User) => {
    if (!firestore) return;
    const requestId = `${user.id}_${toUser.id}`;
    const requestRef = doc(firestore, 'friend_requests', requestId);

    const newRequest: FriendRequest = {
      id: requestId,
      fromUserId: user.id,
      fromUserName: user.displayName,
      toUserId: toUser.id,
      status: 'pending',
      createdAt: Date.now(),
    };

    try {
      await setDoc(requestRef, newRequest);
      toast({
        title: t('friends.requestSentTitle'),
        description: t('friends.requestSentDesc', { name: toUser.displayName }),
      });
      setSearchResults(prev => prev.filter(u => u.id !== toUser.id));
    } catch (error: any) {
        console.error("Error sending friend request:", error);
        toast({ variant: 'destructive', title: t('friends.genericError'), description: t('friends.requestSendFail')})
    }
  };

  const handleAcceptRequest = async (request: FriendRequest) => {
    if (!firestore) return;
    
    setIsLoading(true);
    const batch = writeBatch(firestore);

    try {
        const currentUserRef = doc(firestore, 'users', user.id);
        const friendUserRef = doc(firestore, 'users', request.fromUserId);
        const requestRef = doc(firestore, 'friend_requests', request.id);

        batch.update(currentUserRef, { friendIds: arrayUnion(request.fromUserId) });
        batch.update(friendUserRef, { friendIds: arrayUnion(user.id) });
        batch.delete(requestRef);
    
        await batch.commit();

        toast({
            title: t('friends.friendAddedTitle'),
            description: t('friends.friendAddedDesc', { name: request.fromUserName }),
        });
    } catch (error: any) {
      console.error("Error accepting friend request:", error);
      toast({ variant: 'destructive', title: t('friends.genericError'), description: t('friends.requestAcceptFail')})
    } finally {
        setIsLoading(false);
    }
  };
  
  const handleDeclineRequest = async (request: FriendRequest) => {
    if (!firestore) return;
    const requestRef = doc(firestore, 'friend_requests', request.id);
    try {
      await deleteDoc(requestRef);
      toast({ title: t('friends.requestDeclinedTitle') });
    } catch (error: any) {
      console.error("Error declining friend request:", error);
      const contextualError = new FirestorePermissionError({
          path: requestRef.path,
          operation: 'delete'
      });
      errorEmitter.emit('permission-error', contextualError);
      toast({ variant: 'destructive', title: t('friends.genericError'), description: t('friends.requestDeclineFail')})
    }
  };

  const handleRemoveFriend = async (friendId: string) => {
      if (!firestore) return;
      setIsLoading(true);
      const batch = writeBatch(firestore);
      try {
          const currentUserRef = doc(firestore, "users", user.id);
          batch.update(currentUserRef, { friendIds: arrayRemove(friendId) });
          
          const friendRef = doc(firestore, "users", friendId);
          batch.update(friendRef, { friendIds: arrayRemove(user.id) });
          
          await batch.commit();
          toast({ title: t('friends.friendRemovedTitle') });
      } catch (error: any) {
          console.error("Error removing friend:", error);
          toast({ variant: 'destructive', title: t('friends.genericError'), description: t('friends.friendRemoveFail')})
      } finally {
          setIsLoading(false);
      }
  };

  // ONLINE PENALTY PvP (2026-08-26): "Penalty" v Kamarádi teď posílá skutečnou real-time
  // výzvu na role-swap penaltový rozstřel přes Realtime Database + STEJNÝ 3D engine, místo
  // starší tahové Firestore hry (viz project memory [[online_penalty_pvp]]). Logika žije na
  // úrovni GameClientu (hooks/use-online-penalty-pvp.tsx), stejně jako handleMatchChallenge/
  // handleHeadChallenge výše -- SCHVÁLNĚ ne tady, protože tahle obrazovka se při přechodu
  // jinam kompletně odmountuje.
  const handlePenaltyChallenge = async (friend: User) => {
    setIsLoading(true);
    try {
      await onPenaltyChallenge(friend);
    } finally {
      setIsLoading(false);
    }
  };

  // ONLINE PvP (2026-08-24): "Vyzvat" už NENÍ lokální zápas proti botovi ani proti statické
  // reprezentaci kamarádovy soupisky -- posílá skutečnou real-time výzvu přes Realtime
  // Database. Veškerá logika (RTDB zápis, čekání na přijetí, spuštění hostova zápasu) žije
  // v hooks/use-online-pvp.tsx na úrovni GameClientu -- SCHVÁLNĚ ne tady, protože tahle
  // obrazovka se při přechodu jinam kompletně odmountuje (viz komentář u onChallenge výše).
  const handleMatchChallenge = async (friend: User) => {
    setIsLoading(true);
    try {
      await onChallenge(friend);
    } finally {
      setIsLoading(false);
    }
  };

  // ONLINE HEAD SOCCER PvP (2026-08-24): stejný vzor jako handleMatchChallenge výše --
  // veškerá RTDB logika žije v hooks/use-online-head-pvp.tsx na úrovni GameClientu.
  const handleHeadChallenge = async (friend: User) => {
    setIsLoading(true);
    try {
      await onHeadChallenge(friend);
    } finally {
      setIsLoading(false);
    }
  };

  const [ftab, setFtab] = useState<'friends' | 'requests' | 'add'>('friends');
  const tabs: { id: 'friends' | 'requests' | 'add'; label: string; n?: number }[] = [
    { id: 'friends', label: 'FRIENDS', n: friends.length }, { id: 'requests', label: 'REQUESTS', n: requests.length }, { id: 'add', label: 'ADD FRIEND' },
  ];
  const Avatar = ({ name }: { name: string }) => (
    <span className="w-[6.4vh] h-[6.4vh] rounded-[0.6vh] bg-gradient-to-br from-[#1b3c8c] to-[#12707c] border border-white/25 flex items-center justify-center text-white font-black text-[3vh] shrink-0">{(name || '?')[0]?.toUpperCase()}</span>
  );
  return (
    <div className="absolute inset-0 flex flex-col text-white" style={{ background: 'linear-gradient(160deg,#04141c 0%,#0a2a36 55%,#0b1a3a 100%)' }}>
      <div className="px-3 pt-2 flex items-center gap-2" style={{ paddingLeft: 'max(0.75rem,env(safe-area-inset-left))' }}>
        <button data-tutorial-id="back-button" onClick={() => setCurrentScreen('menu')} className="w-8 h-8 rounded-full bg-white/10 text-white text-lg">‹</button>
        <div className="fc-title text-[4.6vh]">FRIENDS</div>
        <div data-tutorial-id="friends-tabs" className="ml-4 flex">
          {tabs.map(tb => (
            <button key={tb.id} onClick={() => setFtab(tb.id)} className={'px-[2.4vh] h-[6vh] fc-head text-[2.2vh] border-b-[0.5vh] ' + (ftab === tb.id ? 'text-white border-[#19e08a]' : 'text-white/50 border-transparent')}>
              {tb.label}{tb.n ? <span className="ml-1.5 text-[1.7vh] bg-[#ff3b3b] text-white rounded-full px-1.5">{tb.n}</span> : null}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3" style={{ paddingLeft: 'max(0.75rem,env(safe-area-inset-left))', paddingRight: 'max(0.75rem,env(safe-area-inset-right))' }}>
        {ftab === 'friends' && (
          <div data-tutorial-id="friends-list" className="max-w-3xl mx-auto bg-black/40 border border-white/15">
            {friends.map(friend => (
              <div key={friend.id} className="flex items-center gap-[2vh] px-[2vh] h-[10vh] border-b border-white/10">
                <Avatar name={friend.displayName} />
                <span className="flex-1 truncate text-[2.6vh] font-semibold">{friend.displayName}</span>
                <button onClick={() => handleRemoveFriend(friend.id)} className="h-[5.6vh] px-[2.4vh] border border-white/25 bg-white/5 text-white/80 fc-head text-[2vh] flex items-center gap-1"><Trash2 className="h-4 w-4" />REMOVE</button>
              </div>
            ))}
            {friends.length === 0 && <p className="text-white/55 text-center p-[5vh] text-[2.3vh]">{t('friends.noFriendsYet')}</p>}
            <div className="p-[2vh] text-center text-white/45 text-[1.9vh]">Zápasy s přáteli najdeš v PLAY → FRIEND MATCH.</div>
          </div>
        )}
        {ftab === 'requests' && (
          <div data-tutorial-id="friends-requests" className="max-w-3xl mx-auto bg-black/40 border border-white/15">
            {requests.map(req => (
              <div key={req.id} className="flex items-center gap-[2vh] px-[2vh] h-[10vh] border-b border-white/10">
                <Avatar name={req.fromUserName} />
                <span className="flex-1 truncate text-[2.6vh] font-semibold">{req.fromUserName}</span>
                <button onClick={() => handleAcceptRequest(req)} className="h-[5.6vh] px-[2.6vh] bg-[#19e08a] text-black fc-head text-[2.1vh]">ACCEPT</button>
                <button onClick={() => handleDeclineRequest(req)} className="h-[5.6vh] px-[2.6vh] border border-white/25 text-white/80 fc-head text-[2.1vh]">DECLINE</button>
              </div>
            ))}
            {requests.length === 0 && <p className="text-white/55 text-center p-[5vh] text-[2.3vh]">{t('friends.noNewRequests')}</p>}
          </div>
        )}
        {ftab === 'add' && (
          <div data-tutorial-id="friends-search" className="max-w-3xl mx-auto bg-black/40 border border-white/15 p-[2.4vh]">
            <div className="flex gap-2">
              <Input placeholder={t('friends.teamNamePlaceholder')} value={searchText} onChange={e => setSearchText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSearch()} className="bg-black/50 border-white/25 text-white h-[6vh]" />
              <button onClick={handleSearch} className="h-[6vh] px-[3vh] bg-[#19e08a] text-black fc-head text-[2.3vh]">SEARCH</button>
            </div>
            <div className="mt-3">
              {searchResults.map(u => (
                <div key={u.id} className="flex items-center gap-[2vh] h-[9vh] border-b border-white/10">
                  <Avatar name={u.displayName} />
                  <span className="flex-1 truncate text-[2.5vh] font-semibold">{u.displayName}</span>
                  <button onClick={() => handleSendRequest(u)} className="h-[5.6vh] px-[2.6vh] bg-[#19d9d0]/25 border border-[#19d9d0] text-white fc-head text-[2.1vh]">ADD</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
