'use client';

// ONLINE PvP — tenká servisní vrstva nad Firebase Realtime Database.
//
// Realtime Database (ne Firestore!) — zvolena záměrně pro vysokofrekvenční
// pozice-hráčů/míče stream (viz [[ovr_bonus_ui]] / project memory pro historii
// rozhodnutí). Vyžaduje, aby uživatel v konzoli Firebase projektu měl založenou
// Realtime Database a v `firebase-applet-config.json` doplněné `databaseURL` —
// bez toho `getDatabase()` v src/firebase/index.ts spadne (viz try/catch tam a
// toast v UI, který na to upozorní).
//
// Datový model (viz match3d/online-types.ts pro přesné typy):
//   /pvp_invites/{toUserId}/{inviteId}   — příchozí výzvy pro konkrétního uživatele
//   /pvp_rooms/{roomId}                  — lobby + živý stav zápasu
//   /pvp_rooms/{roomId}/snapshot          — throttled stav od hosta (~15×/s)
//   /pvp_rooms/{roomId}/input             — poslední vstup od guesta
//   /pvp_rooms/{roomId}/match_events      — okamžitá gólová/kartová událost (viz online-types.ts)
//   /pvp_rooms/{roomId}/emotes/{pushId}   — rychlé smajlíky (auto-expirují)

import {
  Database,
  ref,
  set,
  update,
  remove,
  onValue,
  onChildAdded,
  onDisconnect,
  serverTimestamp,
  push,
  off,
  get,
} from 'firebase/database';
import type {
  PvpInvite,
  PvpRoom,
  PvpSnapshot,
  PvpInputMessage,
  PvpEmote,
  PvpMatchEvent,
  PvpReplayState,
  HeadPvpRoom,
  HeadPvpSnapshot,
  HeadPvpInputMessage,
  PenaltyPvpRoom,
  PenaltyPvpSnapshot,
  PenaltyPvpInputMessage,
} from '@/match3d/online-types';

export function newRoomId(): string {
  return 'room_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function newInviteId(): string {
  return 'inv_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

// ── Výzvy ────────────────────────────────────────────────────────────────

/** Host: vytvoří lobby místnost (se skutečnými soupiskami obou stran) a pošle výzvu. */
export async function sendPvpInvite(db: Database, invite: PvpInvite, room: PvpRoom): Promise<void> {
  await Promise.all([
    set(ref(db, `pvp_invites/${invite.toUserId}/${invite.id}`), invite),
    set(ref(db, `pvp_rooms/${room.id}`), room),
  ]);
}

/** Poslouchá NEVYŘÍZENÉ (pending) příchozí výzvy pro daného uživatele — připoj kdekoli v appce. */
export function listenForIncomingInvites(
  db: Database,
  myUserId: string,
  onChange: (invites: PvpInvite[]) => void
): () => void {
  const r = ref(db, `pvp_invites/${myUserId}`);
  const handler = (snap: any) => {
    const val = snap.val() || {};
    const list: PvpInvite[] = Object.values(val);
    onChange(list.filter((i) => i && i.status === 'pending'));
  };
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

/** Guest reaguje na výzvu — při přijetí přepne místnost na 'live', při odmítnutí ji uklidí. */
export async function respondToInvite(db: Database, invite: PvpInvite, accept: boolean): Promise<void> {
  await update(ref(db, `pvp_invites/${invite.toUserId}/${invite.id}`), {
    status: accept ? 'accepted' : 'declined',
  });
  if (accept) {
    await update(ref(db, `pvp_rooms/${invite.roomId}`), { status: 'live' });
  } else {
    await remove(ref(db, `pvp_rooms/${invite.roomId}`)).catch(() => {});
  }
}

/** Host poslouchá, dokud guest výzvu nepřijme/nezamítne, aby mohl spustit svůj zápas. */
export function listenToInviteStatus(
  db: Database,
  toUserId: string,
  inviteId: string,
  onStatus: (status: PvpInvite['status'] | null) => void
): () => void {
  const r = ref(db, `pvp_invites/${toUserId}/${inviteId}/status`);
  const handler = (snap: any) => onStatus(snap.val());
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

/** Host zruší nevyřízenou výzvu (např. opustí obrazovku dřív, než guest zareaguje). */
export async function cancelInvite(
  db: Database,
  toUserId: string,
  inviteId: string,
  roomId: string
): Promise<void> {
  await Promise.all([
    remove(ref(db, `pvp_invites/${toUserId}/${inviteId}`)).catch(() => {}),
    remove(ref(db, `pvp_rooms/${roomId}`)).catch(() => {}),
  ]);
}

// ── Místnost / zápas ────────────────────────────────────────────────────

export function listenToRoom(db: Database, roomId: string, onRoom: (room: PvpRoom | null) => void): () => void {
  const r = ref(db, `pvp_rooms/${roomId}`);
  const handler = (snap: any) => onRoom(snap.exists() ? (snap.val() as PvpRoom) : null);
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

// ── Robustní reconnection / keep-alive (různé Wi-Fi sítě, vzdálený multiplayer) ─────────
//
// `.info/connected` je speciální cesta, kterou KAŽDÝ RTDB klient dostává PŘÍMO od Firebase
// serveru (ne z naší databáze) -- hodnota `true`/`false` podle toho, jestli je socket tohoto
// konkrétního zařízení právě teď skutečně živý. Firebase SDK sám o sobě řídí retry/backoff
// při výpadku (odpovídá zadání "použij vestavěné mechanismy Firebase pro udržení stabilního
// spojení") -- naším úkolem je jen na tenhle signál navázat viditelnou presence a spolehlivé
// úklid při reálném odpojení, aby PvpRoom uměla soupeři ukázat "soupeř se odpojil", aniž by
// to sama JAKKOLI ovlivnilo běžící zápas (žádný kód tu zápas needná/needukončuje).
//
// `onDisconnect()` zaregistrujeme PO KAŽDÉM přechodu na connected:true (ne jen jednou při
// mountu) -- Firebase po výpadku socketu spustí registrovaný onDisconnect příkaz a pak ho
// zahodí; když se klient znovu připojí, je potřeba ho zaregistrovat znovu, jinak by DALŠÍ
// výpadek zůstal bez signálu.
export function attachPresence(db: Database, roomId: string, who: 'host' | 'guest'): () => void {
  const presenceRef = ref(db, `pvp_rooms/${roomId}/${who}Presence`);
  const connInfoRef = ref(db, '.info/connected');
  const handler = (snap: any) => {
    if (snap.val() !== true) return; // false/null = tenhle klient teď nemá spojení, není co dělat
    // Až Firebase server detekuje ztrátu tohoto socketu (výpadek Wi-Fi, tvrdé zavření appky),
    // sám za nás zapíše connected:false -- funguje i když zařízení už nestihne nic odeslat.
    onDisconnect(presenceRef).set({ connected: false, lastSeen: serverTimestamp() }).catch(() => {});
    set(presenceRef, { connected: true, lastSeen: serverTimestamp() }).catch(() => {});
  };
  onValue(connInfoRef, handler);
  return () => {
    off(connInfoRef, 'value', handler);
    onDisconnect(presenceRef).cancel().catch(() => {});
  };
}

/** Nastaví se, jakmile tohle zařízení dokončí načtení 3D scény stadionu (viz
 *  match-3d-view.tsx po vyřešení `startMatch3D()`) -- viz PvpRoom.hostSceneReady/
 *  guestSceneReady a engine.ts::onlineReadyToKickoff() ("Synchronizace startovního
 *  časovače" -- výkop nezačne, dokud tohle nenastaví OBĚ strany). */
export async function setSceneReady(db: Database, roomId: string, who: 'host' | 'guest'): Promise<void> {
  const field = who === 'host' ? 'hostSceneReady' : 'guestSceneReady';
  await update(ref(db, `pvp_rooms/${roomId}`), { [field]: true }).catch(() => {});
}

/** Zapíše, že TOHLE zařízení (host nebo guest) právě kliklo na vlastní [Pokračovat v
 *  zápase] v Livesport poločasovém okně (45') -- viz PvpRoom.hostHalftimeReady/
 *  guestHalftimeReady a engine.ts config.online.onHalftimeContinue/setPeerHalftimeReady.
 *  Druhá strana se dozví přes existující listenToRoom() -- 2. poločas se rozehraje
 *  teprve, až jsou OBĚ pole `true`. */
export async function ackHalftimeContinue(db: Database, roomId: string, who: 'host' | 'guest'): Promise<void> {
  const field = who === 'host' ? 'hostHalftimeReady' : 'guestHalftimeReady';
  await update(ref(db, `pvp_rooms/${roomId}`), { [field]: true }).catch(() => {});
}

export async function endRoom(
  db: Database,
  roomId: string,
  result: { homeGoals: number; awayGoals: number }
): Promise<void> {
  await update(ref(db, `pvp_rooms/${roomId}`), { status: 'ended', result }).catch(() => {});
}

/** Best-effort úklid místnosti po odchodu ze zápasu. */
export async function leaveRoom(db: Database, roomId: string): Promise<void> {
  try {
    await remove(ref(db, `pvp_rooms/${roomId}`));
  } catch {
    /* best effort */
  }
}

// ── Živý přenos: snapshot (host → guest) a input (guest → host) ─────────

/** Host: throttled zápis stavu zápasu (~15×/s, viz engine.ts config.online.onLocalSnapshot).
 *  Záměrně "fire and forget" — čekat na Promise v hot-pathu per-frame smyčky by zbytečně
 *  vytvářelo backpressure; RTDB klient si zápisy frontuje sám. */
export function publishSnapshot(db: Database, roomId: string, snapshot: PvpSnapshot): void {
  set(ref(db, `pvp_rooms/${roomId}/snapshot`), stripUndefinedDeep(snapshot)).catch(() => {});
}

export function listenToSnapshot(db: Database, roomId: string, onSnapshot: (s: PvpSnapshot) => void): () => void {
  const r = ref(db, `pvp_rooms/${roomId}/snapshot`);
  const handler = (snap: any) => {
    if (snap.exists()) onSnapshot(snap.val() as PvpSnapshot);
  };
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

/** Odstraní rekurzivně všechny `undefined` hodnoty z objektu — Firebase RTDB `set()`
 *  odmítne zápis, pokud se ve stromu objektu objeví JAKÁKOLIV vlastnost s hodnotou
 *  `undefined` (na rozdíl od Firestore ji sama "neuklidí"). Typicky nastane u
 *  volitelných polí jako `PvpInputMessage.shotType`/`power`, když se pošle
 *  `{ shotType: pending?.shotType }` a `pending` je `null` — klíč pak v objektu
 *  existuje s hodnotou `undefined` místo aby chyběl úplně. */
function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((v) => stripUndefinedDeep(v)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = stripUndefinedDeep(v);
    }
    return out as T;
  }
  return value;
}

/** Guest: odešle svůj aktuální vstup (throttled na volající straně, viz match-3d-view.tsx). */
export function publishInput(db: Database, roomId: string, input: PvpInputMessage): void {
  const safeInput: PvpInputMessage = {
    ...stripUndefinedDeep(input),
    // Firebase set() padá i na `action: undefined` (default nemá TS typ jako optional,
    // ale runtime hodnota přijít může) — explicitně dopojistíme na `null`, což je platná
    // hodnota v `PvpAction`.
    action: input.action ?? null,
  };
  set(ref(db, `pvp_rooms/${roomId}/input`), safeInput).catch(() => {});
}

export function listenToInput(db: Database, roomId: string, onInput: (i: PvpInputMessage) => void): () => void {
  const r = ref(db, `pvp_rooms/${roomId}/input`);
  const handler = (snap: any) => {
    if (snap.exists()) onInput(snap.val() as PvpInputMessage);
  };
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

/** Host: OKAMŽITÉ (mimo ~15Hz throttle) odeslání herní události -- gól se střelcem (jméno/
 *  foto/staty) nebo karta (jméno + barva). Samostatná lehká větev od `snapshot` výše, takže
 *  ji přepisování pozic 15×/s nijak nezahltí ani nezpozdí -- viz PvpMatchEvent. Fire-and-
 *  forget stejně jako publishSnapshot výše. */
export function publishMatchEvent(db: Database, roomId: string, event: PvpMatchEvent): void {
  set(ref(db, `pvp_rooms/${roomId}/match_events`), stripUndefinedDeep(event)).catch(() => {});
}

export function listenToMatchEvent(db: Database, roomId: string, onEvent: (e: PvpMatchEvent) => void): () => void {
  const r = ref(db, `pvp_rooms/${roomId}/match_events`);
  const handler = (snap: any) => {
    if (snap.exists()) onEvent(snap.val() as PvpMatchEvent);
  };
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

// ── Gólový 3D replay: kamery + konec (OBOUSMĚRNÝ -- píše ho vždy střelec, viz
//    online-types.ts::PvpReplayState) ──────────────────────────────────────

/** Zapíše aktuální stav gólového replaye -- voláno VÝHRADNĚ tím zařízením, které je
 *  právě "střelec" (viz PvpReplayState). Fire-and-forget stejně jako publishSnapshot. */
export function publishReplayState(db: Database, roomId: string, state: PvpReplayState): void {
  set(ref(db, `pvp_rooms/${roomId}/replay`), stripUndefinedDeep(state)).catch(() => {});
}

export function listenToReplayState(db: Database, roomId: string, onState: (s: PvpReplayState) => void): () => void {
  const r = ref(db, `pvp_rooms/${roomId}/replay`);
  const handler = (snap: any) => {
    if (snap.exists()) onState(snap.val() as PvpReplayState);
  };
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

// ── Rychlé smajlíky (FC Mobile styl quick-chat) ──────────────────────────

export function sendEmote(db: Database, roomId: string, emote: PvpEmote): void {
  const r = push(ref(db, `pvp_rooms/${roomId}/emotes`));
  set(r, emote).catch(() => {});
  // Auto-expirace — ať seznam smajlíků v RTDB nenarůstá do nekonečna během zápasu.
  setTimeout(() => {
    remove(r).catch(() => {});
  }, 6000);
}

/** child_added (ne 'value') — nový posluchač dostane jen NOVĚ přidané smajlíky, ne celou historii. */
export function listenToEmotes(
  db: Database,
  roomId: string,
  onEmote: (id: string, emote: PvpEmote) => void
): () => void {
  const r = ref(db, `pvp_rooms/${roomId}/emotes`);
  const handler = (snap: any) => {
    if (snap.exists()) onEmote(snap.key as string, snap.val() as PvpEmote);
  };
  onChildAdded(r, handler);
  return () => off(r, 'child_added', handler);
}

// ── HEAD SOCCER PvP ──────────────────────────────────────────────────────
// Dedikovaná RTDB místnost `head_pvp_rooms/{roomId}`, oddělená od `pvp_rooms` (3D
// zápas) — viz match3d/online-types.ts pro architekturu a datový model. Funkce jsou
// záměrně 1:1 analogické těm výše (stejný "poslouchej pvp_rooms, ne pvp_invites, pro
// detekci přijetí" fix použitý rovnou od začátku, viz hooks/use-online-head-pvp.tsx).

export function newHeadRoomId(): string {
  return 'headroom_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

/** Host: vytvoří lobby místnost a pošle výzvu. */
export async function sendHeadPvpInvite(db: Database, invite: PvpInvite, room: HeadPvpRoom): Promise<void> {
  await Promise.all([
    set(ref(db, `head_pvp_invites/${invite.toUserId}/${invite.id}`), invite),
    set(ref(db, `head_pvp_rooms/${room.id}`), room),
  ]);
}

export function listenForIncomingHeadInvites(
  db: Database,
  myUserId: string,
  onChange: (invites: PvpInvite[]) => void
): () => void {
  const r = ref(db, `head_pvp_invites/${myUserId}`);
  const handler = (snap: any) => {
    const val = snap.val() || {};
    const list: PvpInvite[] = Object.values(val);
    onChange(list.filter((i) => i && i.status === 'pending'));
  };
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

/** Guest reaguje na výzvu — při přijetí přepne místnost na 'live', při odmítnutí ji uklidí. */
export async function respondToHeadInvite(db: Database, invite: PvpInvite, accept: boolean): Promise<void> {
  await update(ref(db, `head_pvp_invites/${invite.toUserId}/${invite.id}`), {
    status: accept ? 'accepted' : 'declined',
  });
  if (accept) {
    await update(ref(db, `head_pvp_rooms/${invite.roomId}`), { status: 'live' });
  } else {
    await remove(ref(db, `head_pvp_rooms/${invite.roomId}`)).catch(() => {});
  }
}

/** Host zruší nevyřízenou výzvu (např. opustí obrazovku dřív, než guest zareaguje). */
export async function cancelHeadInvite(
  db: Database,
  toUserId: string,
  inviteId: string,
  roomId: string
): Promise<void> {
  await Promise.all([
    remove(ref(db, `head_pvp_invites/${toUserId}/${inviteId}`)).catch(() => {}),
    remove(ref(db, `head_pvp_rooms/${roomId}`)).catch(() => {}),
  ]);
}

export function listenToHeadRoom(db: Database, roomId: string, onRoom: (room: HeadPvpRoom | null) => void): () => void {
  const r = ref(db, `head_pvp_rooms/${roomId}`);
  const handler = (snap: any) => onRoom(snap.exists() ? (snap.val() as HeadPvpRoom) : null);
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

export async function endHeadRoom(
  db: Database,
  roomId: string,
  result: { hostScore: number; guestScore: number }
): Promise<void> {
  await update(ref(db, `head_pvp_rooms/${roomId}`), { status: 'ended', result }).catch(() => {});
}

/** Best-effort úklid místnosti po odchodu ze zápasu. */
export async function leaveHeadRoom(db: Database, roomId: string): Promise<void> {
  try {
    await remove(ref(db, `head_pvp_rooms/${roomId}`));
  } catch {
    /* best effort */
  }
}

/** Host: throttled zápis stavu zápasu (~20×/s, viz head-soccer.tsx). Fire-and-forget stejně
 *  jako publishSnapshot výše — čekat na Promise v hot-pathu per-frame smyčky by zbytečně
 *  vytvářelo backpressure. */
export function publishHeadSnapshot(db: Database, roomId: string, snapshot: HeadPvpSnapshot): void {
  set(ref(db, `head_pvp_rooms/${roomId}/snapshot`), stripUndefinedDeep(snapshot)).catch(() => {});
}

export function listenToHeadSnapshot(db: Database, roomId: string, onSnapshot: (s: HeadPvpSnapshot) => void): () => void {
  const r = ref(db, `head_pvp_rooms/${roomId}/snapshot`);
  const handler = (snap: any) => {
    if (snap.exists()) onSnapshot(snap.val() as HeadPvpSnapshot);
  };
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

/** Guest: odešle svůj aktuální vstup (throttled na volající straně, viz head-soccer.tsx). */
export function publishHeadInput(db: Database, roomId: string, input: HeadPvpInputMessage): void {
  set(ref(db, `head_pvp_rooms/${roomId}/input`), stripUndefinedDeep(input)).catch(() => {});
}

export function listenToHeadInput(db: Database, roomId: string, onInput: (i: HeadPvpInputMessage) => void): () => void {
  const r = ref(db, `head_pvp_rooms/${roomId}/input`);
  const handler = (snap: any) => {
    if (snap.exists()) onInput(snap.val() as HeadPvpInputMessage);
  };
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

// ── PENALTY PvP (real-time role-swap penaltový rozstřel) ────────────────────────────────
// Dedikovaná RTDB místnost `penalty_pvp_rooms/{roomId}`, oddělená od `pvp_rooms`/
// `head_pvp_rooms` — viz match3d/online-types.ts pro architekturu a datový model. Funkce
// jsou záměrně 1:1 analogické Head Soccer sadě výše (stejný "poslouchej room, ne invite,
// pro detekci přijetí" fix použitý rovnou od začátku).

export function newPenaltyRoomId(): string {
  return 'penroom_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

/** Host: vytvoří lobby místnost a pošle výzvu. */
export async function sendPenaltyPvpInvite(db: Database, invite: PvpInvite, room: PenaltyPvpRoom): Promise<void> {
  await Promise.all([
    set(ref(db, `penalty_pvp_invites/${invite.toUserId}/${invite.id}`), invite),
    set(ref(db, `penalty_pvp_rooms/${room.id}`), room),
  ]);
}

export function listenForIncomingPenaltyInvites(
  db: Database,
  myUserId: string,
  onChange: (invites: PvpInvite[]) => void
): () => void {
  const r = ref(db, `penalty_pvp_invites/${myUserId}`);
  const handler = (snap: any) => {
    const val = snap.val() || {};
    const list: PvpInvite[] = Object.values(val);
    onChange(list.filter((i) => i && i.status === 'pending'));
  };
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

/** Guest reaguje na výzvu — při přijetí přepne místnost na 'live', při odmítnutí ji uklidí. */
export async function respondToPenaltyInvite(db: Database, invite: PvpInvite, accept: boolean): Promise<void> {
  await update(ref(db, `penalty_pvp_invites/${invite.toUserId}/${invite.id}`), {
    status: accept ? 'accepted' : 'declined',
  });
  if (accept) {
    await update(ref(db, `penalty_pvp_rooms/${invite.roomId}`), { status: 'live' });
  } else {
    await remove(ref(db, `penalty_pvp_rooms/${invite.roomId}`)).catch(() => {});
  }
}

/** Host zruší nevyřízenou výzvu (např. opustí obrazovku dřív, než guest zareaguje). */
export async function cancelPenaltyInvite(
  db: Database,
  toUserId: string,
  inviteId: string,
  roomId: string
): Promise<void> {
  await Promise.all([
    remove(ref(db, `penalty_pvp_invites/${toUserId}/${inviteId}`)).catch(() => {}),
    remove(ref(db, `penalty_pvp_rooms/${roomId}`)).catch(() => {}),
  ]);
}

export function listenToPenaltyRoom(
  db: Database,
  roomId: string,
  onRoom: (room: PenaltyPvpRoom | null) => void
): () => void {
  const r = ref(db, `penalty_pvp_rooms/${roomId}`);
  const handler = (snap: any) => onRoom(snap.exists() ? (snap.val() as PenaltyPvpRoom) : null);
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

/** Stejný princip jako setSceneReady() výše (viz PenaltyPvpRoom.hostSceneReady/
 *  guestSceneReady + onlineReadyToKickoff() v engine.ts) — výkop rozstřelu nezačne, dokud
 *  obě strany nedonačtou svou 3D scénu. */
export async function setPenaltySceneReady(db: Database, roomId: string, who: 'host' | 'guest'): Promise<void> {
  const field = who === 'host' ? 'hostSceneReady' : 'guestSceneReady';
  await update(ref(db, `penalty_pvp_rooms/${roomId}`), { [field]: true }).catch(() => {});
}

export async function endPenaltyRoom(
  db: Database,
  roomId: string,
  result: { winner: 'host' | 'guest'; hostScore: number; guestScore: number }
): Promise<void> {
  await update(ref(db, `penalty_pvp_rooms/${roomId}`), { status: 'ended', result }).catch(() => {});
}

/** Best-effort úklid místnosti po odchodu ze zápasu. */
export async function leavePenaltyRoom(db: Database, roomId: string): Promise<void> {
  try {
    await remove(ref(db, `penalty_pvp_rooms/${roomId}`));
  } catch {
    /* best effort */
  }
}

/** Host: throttled + event-style zápis stavu rozstřelu (~20×/s, viz engine.ts
 *  config.online.onLocalPenaltySnapshot). Fire-and-forget stejně jako publishSnapshot výše. */
export function publishPenaltySnapshot(db: Database, roomId: string, snapshot: PenaltyPvpSnapshot): void {
  set(ref(db, `penalty_pvp_rooms/${roomId}/snapshot`), stripUndefinedDeep(snapshot)).catch(() => {});
}

export function listenToPenaltySnapshot(
  db: Database,
  roomId: string,
  onSnapshot: (s: PenaltyPvpSnapshot) => void
): () => void {
  const r = ref(db, `penalty_pvp_rooms/${roomId}/snapshot`);
  const handler = (snap: any) => {
    if (snap.exists()) onSnapshot(snap.val() as PenaltyPvpSnapshot);
  };
  onValue(r, handler);
  return () => off(r, 'value', handler);
}

/** Guest: odešle svůj aktuální vstup (buď shot, nebo diveDir, podle toho, čí je tah —
 *  viz guestSendPenaltyShot/guestSendPenaltyDive v engine.ts). */
export function publishPenaltyInput(db: Database, roomId: string, input: PenaltyPvpInputMessage): void {
  set(ref(db, `penalty_pvp_rooms/${roomId}/input`), stripUndefinedDeep(input)).catch(() => {});
}

export function listenToPenaltyInput(
  db: Database,
  roomId: string,
  onInput: (i: PenaltyPvpInputMessage) => void
): () => void {
  const r = ref(db, `penalty_pvp_rooms/${roomId}/input`);
  const handler = (snap: any) => {
    if (snap.exists()) onInput(snap.val() as PenaltyPvpInputMessage);
  };
  onValue(r, handler);
  return () => off(r, 'value', handler);
}


// ── H2H matchmaking fronta ────────────────────────────────────────────
//   /pvp_queue/{userId} = { id, displayName, ts }  (mizí při odpojení / po spárování)
export interface QueueEntry { id: string; displayName: string; ts: number }

export async function joinQueue(db: Database, me: { id: string; displayName: string }): Promise<void> {
  const r = ref(db, `pvp_queue/${me.id}`);
  try { onDisconnect(r).remove(); } catch { /* ignore */ }
  await set(r, { id: me.id, displayName: me.displayName, ts: Date.now() });
}

export async function leaveQueue(db: Database, myId: string): Promise<void> {
  await remove(ref(db, `pvp_queue/${myId}`)).catch(() => {});
}

/** Vrátí jiného hráče čekajícího ve frontě (čerstvý záznam < 25 s), nebo null. */
export async function findQueuePartner(db: Database, myId: string): Promise<QueueEntry | null> {
  try {
    const snap = await get(ref(db, 'pvp_queue'));
    const v = snap.val() as Record<string, QueueEntry> | null;
    if (!v) return null;
    const now = Date.now();
    const list = Object.values(v).filter(e => e && e.id !== myId && now - (e.ts || 0) < 25000);
    return list.sort((a, b) => a.ts - b.ts)[0] || null;
  } catch { return null; }
}
