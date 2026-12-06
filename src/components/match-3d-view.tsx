"use client";

import { useEffect, useRef, useState } from 'react';
import type { Match3DEngineConfig, Match3DResult, Match3DInstance } from '@/match3d/types';
import { startMatch3D } from '@/match3d/Match3D';
import '@/match3d/match3d.css';
import { useFirestore, useDatabase } from '@/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { goOffline, goOnline } from 'firebase/database';
import type { PlayerData } from '@/lib/definitions';
import { useAudio } from '@/components/audio-provider';
import { PVP_QUICK_EMOJIS } from '@/match3d/online-types';
import type { PvpRoom, PenaltyPvpRoom } from '@/match3d/online-types';
import {
  listenToInput,
  listenToSnapshot,
  listenToMatchEvent,
  listenToRoom,
  sendEmote,
  listenToEmotes,
  attachPresence,
  setSceneReady,
  listenToPenaltyInput,
  listenToPenaltySnapshot,
  listenToPenaltyRoom,
  setPenaltySceneReady,
  listenToReplayState,
} from '@/lib/pvp-online';
import { useLanguage } from '@/lib/i18n-context';

interface Match3DViewProps {
  config: Match3DEngineConfig;
  userId?: string;
  onComplete: (result: Match3DResult) => void;
  onExit?: () => void;
}

export default function Match3DView({ config, userId, onComplete, onExit }: Match3DViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<Match3DInstance | null>(null);
  const { stopBackgroundMusic, playBackgroundMusic } = useAudio();
  const { t } = useLanguage();
  const [mentality, setMentalityState] = useState<'DEFEND' | 'MEDIUM' | 'ATTACK'>('MEDIUM');
  const [isReady, setIsReady] = useState(false);
  const [isPenalty, setIsPenalty] = useState(false);
  // finalConfig jako ref — změna kosmetiky nesmí restartovat engine
  const finalConfigRef = useRef<Match3DEngineConfig>(config);
  const [finalConfig, setFinalConfig] = useState<Match3DEngineConfig>(config);
  const firestore = useFirestore();
  const database = useDatabase();
  // Callbacky jako ref — nová reference z rodiče nesmí restartovat engine
  const onCompleteRef = useRef(onComplete);
  const onExitRef = useRef(onExit);
  onCompleteRef.current = onComplete;
  onExitRef.current = onExit;

  // ONLINE PvP: config.online je undefined pro každý jiný zápas (Liga/Přátelák/Turnaje/WC/
  // lokální kamarádský zápas) -- veškerý kód níže gatovaný `online &&` se pro ně nikdy
  // nespustí. isHost rozlišuje HOSTA (plná fyzická simulace) od GUESTA (stejná bohatá
  // scéna, ale jen vizuální "loutkování" podle přijatých snapshotů — viz engine.ts).
  const online = config.online;
  const isOnlineHost = !!online && online.isHost === true;
  const isOnlineGuest = !!online && online.isHost === false;
  // ONLINE PENALTY PvP (2026-08-26): stejný config.online, ale s vlastní dedikovanou RTDB
  // místností (penalty_pvp_rooms, ne pvp_rooms) a vlastním snapshot/input tvarem -- viz
  // [[online_penalty_pvp]]. Gatuje níže, které RTDB listenery/room-typ se použijí.
  const isPenaltyOnlineMode = !!config.skipToPenalties && !!online;
  const [emotes, setEmotes] = useState<Array<{ id: string; emoji: string; from: 'host' | 'guest' }>>([]);
  const endedRef = useRef(false);

  // ── ONLINE PvP: robustní síť (různé Wi-Fi/internet) ─────────────────────────────────
  // `peerReadyRef` drží NEJNOVĚJŠÍ známý stav "druhá strana dokončila načtení 3D scény"
  // (viz PvpRoom.hostSceneReady/guestSceneReady) -- potřeba jako ref navíc ke stavu, protože
  // RTDB o tom může poslat zprávu DŘÍV, než `startMatch3D()` vůbec vytvoří `instanceRef`
  // (viz níže), takže hodnotu musíme umět doručit enginu i se zpožděním, hned jak vznikne.
  const peerReadyRef = useRef(false);
  const [waitingForOpponent, setWaitingForOpponent] = useState(false);
  // "Reconnecting…" překryv -- schválně zobrazen až po krátké prodlevě (ne okamžitě), ať
  // běžné 1-2s zakolísání routeru vůbec nevyvolá viditelnou reakci (viz zadání bod 2).
  const [showReconnectBanner, setShowReconnectBanner] = useState(false);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Sleduje, kdy naposledy dorazila JAKÁKOLIV síťová data od soupeře (snapshot na guestovi /
  // input na hostovi) -- používá se jako záložní "je spojení opravdu mrtvé, nebo jen RTDB
  // .info/connected lže" hlídač níže (watchdog efekt), ne pro UI přímo.
  const lastPeerDataAtRef = useRef(Date.now());
  const forceReconnectingRef = useRef(false);

  // ── GUEST (2026-08-24 revize): guest teď posílá vstup hostovi PŘÍMO z enginu -- ovládá
  // zápas přes STEJNÝ nativní #joyZone/#btnZone HUD jako host (viz engine.ts touchBtn
  // registrace + guestSendInput), nikoli přes samostatný React overlay jako dřív. Tahle
  // komponenta jen předá výsledný callback (config.online.onLocalInput, nastavený v
  // hooks/use-online-pvp.tsx) enginu při stavbě configu -- žádný lokální joystick/akce
  // stav tu proto už není potřeba.

  // Vypni menu hudbu ihned při spuštění zápasu, obnov ji po návratu
  useEffect(() => {
    stopBackgroundMusic();
    return () => {
      // Po konci zápasu (unmount) vrátíme menu hudbu s delším zpožděním
      // aby se nejdřív stihla zastavit všechna zápasová audio (fade-out 1200ms)
      setTimeout(() => { try { playBackgroundMusic(); } catch(e){} }, 1400);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sledování penalty stavu (skrývá SPRINT tlačítko během penalt)
  useEffect(() => {
    const interval = setInterval(() => {
      const wrap = document.getElementById('wrap');
      setIsPenalty(wrap?.getAttribute('data-penalty') === '1');
    }, 120);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    async function loadCosmetics() {
      // GUEST: `userId` by tu byl GUESTOVO vlastní ID, ale `config.cosmetics` v enginu
      // vždy barví HOME tým (=host, viz engine.ts createPlayerMesh) -- přepsání by omylem
      // nabarvilo HOSTŮV dres guestovými vlastními barvami. Guest proto tenhle fetch úplně
      // přeskočí a nechá enginu výchozí JERSEY_PRESETS barvy (stejné zjednodušení jako
      // dřív dělal GuestMatch3DView).
      if (!userId || !firestore || isOnlineGuest) {
        setIsReady(true);
        return;
      }

      try {
        const userDoc = await getDoc(doc(firestore, 'users', userId));
        if (userDoc.exists()) {
          const data = userDoc.data() as PlayerData;
          const isWC = finalConfigRef.current.wcMatch === true;
          // Aktualizujeme ref i state — ale engine se inicializuje jen jednou.
          // WC zápas: kosmetiku NEPŘEPISUJEME — barvy dresů jsou striktně z PDF databáze!
          // Zachováme kosmetiku z Firebase (WC zápas dresy přebírá z PDF).
          finalConfigRef.current = {
            ...finalConfigRef.current,
            ...(isWC ? {} : { cosmetics: data.cosmetics }),
            teamRoles: data.teamRoles,
          };
          setFinalConfig(finalConfigRef.current);
        }
      } catch (err) {
        console.error('Error loading cosmetics for 3D match:', err);
      } finally {
        setIsReady(true);
      }
    }

    loadCosmetics();
  }, [userId, firestore, isOnlineGuest]);

  // ONLINE PvP: presence (`.info/connected` + `onDisconnect()`, viz attachPresence v
  // lib/pvp-online.ts) -- udržuje `pvp_rooms/{roomId}/{host|guest}Presence` aktuální po celou
  // dobu zápasu, nezávisle na `isReady`/engine instanci, ať funguje i než se engine stihne
  // vůbec spustit.
  useEffect(() => {
    if (!online || !database || isPenaltyOnlineMode) return;
    return attachPresence(database, online.roomId, isOnlineHost ? 'host' : 'guest');
  }, [online, database, isOnlineHost, isPenaltyOnlineMode]);

  // ONLINE PvP: poslech soupeřovy scene-ready + presence z PvpRoom -- funguje pro OBĚ strany
  // (na rozdíl od dřívějšího guest-only "room ended" poslechu níže), protože OBĚ strany musí
  // čekat, až ta druhá donačte scénu (viz onlineReadyToKickoff() v engine.ts), a OBĚ chtějí
  // vědět, jestli soupeř právě teď má/nemá živé spojení.
  useEffect(() => {
    if (!online || !database || isPenaltyOnlineMode) return;
    const unsub = listenToRoom(database, online.roomId, (room: PvpRoom | null) => {
      if (!room) return;
      const peerReady = isOnlineHost ? !!room.guestSceneReady : !!room.hostSceneReady;
      peerReadyRef.current = peerReady;
      try { instanceRef.current?.setOnlinePeerReady?.(peerReady); } catch(e) {}

      // Livesport poločas (45'): druhá strana může kliknout na [Pokračovat v zápase]
      // kdykoli nezávisle -- přepošleme jí do enginu, který (jen na hostovi) rozhodne,
      // kdy skutečně rozehrát 2. poločas (musí být ready OBĚ strany, viz onHalftimeContinue
      // v types.ts a project memory).
      const peerHalftimeReady = isOnlineHost ? !!room.guestHalftimeReady : !!room.hostHalftimeReady;
      try { instanceRef.current?.setPeerHalftimeReady?.(peerHalftimeReady); } catch(e) {}

      const peerPresence = isOnlineHost ? room.guestPresence : room.hostPresence;
      const peerDisconnected = !!peerPresence && peerPresence.connected === false;
      if (peerDisconnected) {
        // Zobraz "Připojování soupeře…" až po krátké prodlevě -- krátké 1-2s zakolísání
        // routeru nesmí vyvolat žádnou viditelnou reakci (zadání bod 2), zápas mezitím
        // normálně pokračuje (engine.ts guest větev pozice mezitím jemně extrapoluje, viz
        // applyOnlineGuestFrame -- žádný kód tu zápas needná/needukončuje).
        if (!reconnectTimerRef.current) {
          reconnectTimerRef.current = setTimeout(() => setShowReconnectBanner(true), 1500);
        }
      } else {
        if (reconnectTimerRef.current) { clearTimeout(reconnectTimerRef.current); reconnectTimerRef.current = null; }
        setShowReconnectBanner(false);
      }
    });
    return () => {
      unsub();
      if (reconnectTimerRef.current) { clearTimeout(reconnectTimerRef.current); reconnectTimerRef.current = null; }
    };
  }, [online, database, isOnlineHost, isPenaltyOnlineMode]);

  // ONLINE PvP (gólový 3D replay): OBOUSMĚRNÝ kanál -- viz PvpReplayState. Kdo skóroval
  // (host tým H / guest tým A), ten do RTDB PÍŠE (engine.ts volá config.online.onLocalReplay,
  // viz use-online-pvp.tsx), druhá strana na STEJNOU cestu jen POSLOUCHÁ a zrcadlí kameru/
  // konec replaye -- proto je tenhle listener aktivní na OBOU stranách bez ohledu na
  // isOnlineHost (engine si sám interně rozliší, jestli je zrovna "střelec", a případné
  // echo vlastní zprávy v applyRemoteReplay ignoruje).
  useEffect(() => {
    if (!online || !database || isPenaltyOnlineMode || !isReady) return;
    const unsub = listenToReplayState(database, online.roomId, (state) => {
      try { instanceRef.current?.applyRemoteReplay?.(state); } catch (e) {}
    });
    return unsub;
  }, [online, database, isPenaltyOnlineMode, isReady]);

  // ONLINE PENALTY PvP: zjednodušená obdoba efektu výše, jen pro "scéna soupeře je
  // připravená" -- BEZ presence/reconnect-banner hardeningu (mimo rozsah tohoto kola, viz
  // [[online_penalty_pvp]] -- krátký rozstřel na pár desítek vteřin, ne 90minutový zápas).
  useEffect(() => {
    if (!online || !database || !isPenaltyOnlineMode) return;
    const unsub = listenToPenaltyRoom(database, online.roomId, (room: PenaltyPvpRoom | null) => {
      if (!room) return;
      const peerReady = isOnlineHost ? !!room.guestSceneReady : !!room.hostSceneReady;
      peerReadyRef.current = peerReady;
      try { instanceRef.current?.setOnlinePeerReady?.(peerReady); } catch(e) {}
    });
    return unsub;
  }, [online, database, isOnlineHost, isPenaltyOnlineMode]);

  // ONLINE PvP: "Čeká se na soupeře…" -- krátké dotazování enginu (stejný vzor jako
  // isPenalty polling níže), protože isWaitingForOpponent() závisí na engine `time` uvnitř
  // jeho vlastní smyčky, ne na ničem, co bychom jinak dostávali jako React event.
  useEffect(() => {
    if (!online) return;
    const interval = setInterval(() => {
      setWaitingForOpponent(!!instanceRef.current?.isWaitingForOpponent?.());
    }, 200);
    return () => clearInterval(interval);
  }, [online]);

  // ONLINE PvP: záložní "tvrdý reset" spojení -- `.info/connected` občas hlásí `true`, i
  // když reálně žádná data neproudí (zombie socket). Pokud od soupeře nedorazilo VŮBEC nic
  // (snapshot na guestovi / input na hostovi, viz lastPeerDataAtRef aktualizovaný níže) déle
  // než 8s, zkusíme přesně to, co zadání žádá: `goOffline()` a hned po chvilce `goOnline()`,
  // což donutí Firebase SDK zahodit starý socket a navázat úplně nové spojení, místo aby
  // čekalo na vlastní (pomalejší) interní detekci. Cooldown zajistí, že se to nezacyklí.
  useEffect(() => {
    if (!online || !database || isPenaltyOnlineMode) return;
    lastPeerDataAtRef.current = Date.now();
    const interval = setInterval(() => {
      const silentMs = Date.now() - lastPeerDataAtRef.current;
      if (silentMs > 8000 && !forceReconnectingRef.current) {
        forceReconnectingRef.current = true;
        try {
          goOffline(database);
          setTimeout(() => {
            try { goOnline(database); } catch(e) {}
            // Dej novému spojení pár vteřin na naskočení, než dovolíme další pokus.
            setTimeout(() => { forceReconnectingRef.current = false; }, 4000);
          }, 300);
        } catch(e) { forceReconnectingRef.current = false; }
      }
    }, 2000);
    return () => clearInterval(interval);
  }, [online, database, isPenaltyOnlineMode]);

  useEffect(() => {
    if (!isReady) return;
    // Pokud instance už běží, nerestartuji — změna finalConfig po startu se ignoruje
    if (instanceRef.current) return;
    const el = rootRef.current;
    if (!el) return;

    while (el.firstChild) { el.removeChild(el.firstChild); }

    let cancelled = false;

    startMatch3D(el, finalConfigRef.current, (result) => {
      if (!cancelled) onCompleteRef.current(result);
    }).then((instance) => {
      if (cancelled) {
        instance.destroy();
      } else {
        instanceRef.current = instance;
        setTimeout(() => {
          try { instance.unlockAndStartIntroMusic(); } catch(e) {}
        }, 300);
        // ONLINE PvP ("Synchronizace startovního časovače"): naše bohatá 3D scéna právě
        // doběhla (Promise se vyřešil až PO plném načtení stadionu/davu/textur/soupisek) --
        // ohlásíme to přes RTDB (viz PvpRoom.hostSceneReady/guestSceneReady) a zároveň hned
        // předáme enginu poslední ZNÁMOU hodnotu soupeřovy připravenosti, kdyby RTDB zprávu
        // o ní doručila dřív, než tenhle Promise stihl vyřešit (viz peerReadyRef výše).
        const onlineCfg = finalConfigRef.current.online;
        if (onlineCfg && database) {
          if (isPenaltyOnlineMode) {
            setPenaltySceneReady(database, onlineCfg.roomId, onlineCfg.isHost ? 'host' : 'guest').catch(() => {});
          } else {
            setSceneReady(database, onlineCfg.roomId, onlineCfg.isHost ? 'host' : 'guest').catch(() => {});
          }
          try { instance.setOnlinePeerReady?.(peerReadyRef.current); } catch(e) {}
        }
      }
    }).catch((err) => {
      console.error('Match3D failed to start:', err);
      onExitRef.current?.();
    });

    return () => {
      cancelled = true;
      // Záchranné utnutí audio PŘED destroy — zabrání libovolnému onended callbacku
      // spustit další track poté, co engine zaniká
      try {
        const w = window as any;
        if (w._matchAudio) { w._matchAudio.onended = null; w._matchAudio.pause(); w._matchAudio = null; }
        if (w._introAudio) { w._introAudio.onended = null; w._introAudio.pause(); w._introAudio = null; }
        w._audioDestroyed = true;
        w._matchMusicStarted = false;
      } catch(e) {}
      instanceRef.current?.destroy();
      instanceRef.current = null;
    };
  // ZÁMEK: pouze isReady smí spustit engine — callbacky ani config engine nerestartují
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady]);

  // ONLINE PvP (host-side): napoj vstup guesta z RTDB do enginu (sendRemoteInput).
  // Gatováno na isOnlineHost -- pro guesta i pro každý jiný zápas se tenhle efekt nic nedělá.
  useEffect(() => {
    if (!isOnlineHost || !online || !database || !isReady || isPenaltyOnlineMode) return;
    const unsubInput = listenToInput(database, online.roomId, (msg) => {
      lastPeerDataAtRef.current = Date.now();
      instanceRef.current?.sendRemoteInput?.(msg);
    });
    return () => { unsubInput(); };
  }, [isOnlineHost, online, database, isReady, isPenaltyOnlineMode]);

  // ONLINE PvP (guest-side): napoj přijaté snapshoty stavu zápasu od hosta do enginu
  // (applyRemoteSnapshot) -- engine.ts sám žádnou síť neřeší, jen vykresluje, co dostane.
  useEffect(() => {
    if (!isOnlineGuest || !online || !database || !isReady || isPenaltyOnlineMode) return;
    const unsub = listenToSnapshot(database, online.roomId, (snap) => {
      lastPeerDataAtRef.current = Date.now();
      instanceRef.current?.applyRemoteSnapshot?.(snap);
    });
    return () => { unsub(); };
  }, [isOnlineGuest, online, database, isReady, isPenaltyOnlineMode]);

  // ONLINE PvP (guest-side): napoj herní události (gól se střelcem, karty) od hosta do
  // enginu (applyRemoteMatchEvent) -- samostatná lehká větev od snapshot výše (viz
  // match_events, [[online_pvp_multiplayer]]), takže dorazí nezávisle na ~15Hz pozicní
  // synchronizaci a guest vidí IDENTICKOU gólovou tabulku/kartu jako host.
  useEffect(() => {
    if (!isOnlineGuest || !online || !database || !isReady || isPenaltyOnlineMode) return;
    const unsub = listenToMatchEvent(database, online.roomId, (evt) => {
      lastPeerDataAtRef.current = Date.now();
      instanceRef.current?.applyRemoteMatchEvent?.(evt);
    });
    return () => { unsub(); };
  }, [isOnlineGuest, online, database, isReady, isPenaltyOnlineMode]);

  // ONLINE PvP (guest-side): konec zápasu řídí HOST (zapíše room.status='ended' + result
  // do RTDB, viz use-online-pvp.tsx::sendChallenge -> config.online.onMatchEnd -> endRoom).
  // Guest engine.ts nikdy sám nevolá checkFullTime()/endMatch() (viz frame() guest větev),
  // takže tenhle poslech je JEDINÁ cesta, jak se guestovo zařízení dozví, že zápas skončil.
  useEffect(() => {
    if (!isOnlineGuest || !online || !database || isPenaltyOnlineMode) return;
    const unsub = listenToRoom(database, online.roomId, (room: PvpRoom | null) => {
      if (room && room.status === 'ended' && room.result && !endedRef.current) {
        endedRef.current = true;
        onCompleteRef.current({ homeGoals: room.result.homeGoals, awayGoals: room.result.awayGoals, fouls: 0, corners: 0 });
      }
    });
    return unsub;
  }, [isOnlineGuest, online, database, isPenaltyOnlineMode]);

  // ── ONLINE PENALTY PvP (host-side): napoj guestův vstup (shot aim / GK dive) z
  // penalty_pvp_rooms do enginu (sendRemotePenaltyInput). Vlastní dedikovaný RTDB kanál,
  // viz [[online_penalty_pvp]].
  useEffect(() => {
    if (!isOnlineHost || !online || !database || !isReady || !isPenaltyOnlineMode) return;
    const unsub = listenToPenaltyInput(database, online.roomId, (msg) => {
      instanceRef.current?.sendRemotePenaltyInput?.(msg);
    });
    return unsub;
  }, [isOnlineHost, online, database, isReady, isPenaltyOnlineMode]);

  // ── ONLINE PENALTY PvP (guest-side): napoj přijaté PenaltyPvpSnapshot od hosta do
  // enginu (applyRemotePenaltySnapshot) -- engine.ts jen zrcadlí, žádná lokální fyzika.
  useEffect(() => {
    if (!isOnlineGuest || !online || !database || !isReady || !isPenaltyOnlineMode) return;
    const unsub = listenToPenaltySnapshot(database, online.roomId, (snap) => {
      instanceRef.current?.applyRemotePenaltySnapshot?.(snap);
    });
    return unsub;
  }, [isOnlineGuest, online, database, isReady, isPenaltyOnlineMode]);

  // ── ONLINE PENALTY PvP (guest-side): konec rozstřelu řídí HOST (zapíše
  // room.status='ended' + result, viz use-online-penalty-pvp.tsx::sendPenaltyChallenge ->
  // config.online.onMatchEnd -> endPenaltyRoom). Guest engine.ts nikdy sám nevolá
  // endMatch() (isPenaltyShootoutGuestView větev), takže tenhle poslech je JEDINÁ cesta,
  // jak se guestovo zařízení dozví, že rozstřel skončil.
  useEffect(() => {
    if (!isOnlineGuest || !online || !database || !isPenaltyOnlineMode) return;
    const unsub = listenToPenaltyRoom(database, online.roomId, (room: PenaltyPvpRoom | null) => {
      if (room && room.status === 'ended' && room.result && !endedRef.current) {
        endedRef.current = true;
        const iWon = room.result.winner === 'guest';
        onCompleteRef.current({
          homeGoals: 0,
          awayGoals: 0,
          fouls: 0,
          corners: 0,
          penaltyWinner: iWon ? 'A' : 'H',
          homePenalties: room.result.hostScore,
          awayPenalties: room.result.guestScore,
        });
      }
    });
    return unsub;
  }, [isOnlineGuest, online, database, isPenaltyOnlineMode]);

  // Smajlíky (FC Mobile styl quick-chat) -- fungují stejně pro hosta i guesta. Vypnuto
  // pro online penalty (vlastní RTDB strom, emotes by mířily do neexistující pvp_rooms
  // cesty -- mimo rozsah tohoto krátkého rozstřelového kola, viz [[online_penalty_pvp]]).
  useEffect(() => {
    if (!online || !database || isPenaltyOnlineMode) return;
    const unsubEmotes = listenToEmotes(database, online.roomId, (id, e) => {
      setEmotes((prev) => [...prev, { id, emoji: e.emoji, from: e.from }]);
      setTimeout(() => setEmotes((prev) => prev.filter((x) => x.id !== id)), 2600);
    });
    return unsubEmotes;
  }, [online, database, isPenaltyOnlineMode]);

  const handleEmoji = (emoji: string) => {
    if (!online || !database || isPenaltyOnlineMode) return;
    sendEmote(database, online.roomId, { from: isOnlineHost ? 'host' : 'guest', emoji, t: Date.now() });
  };

  const changeMentality = (m: 'DEFEND' | 'MEDIUM' | 'ATTACK') => {
    setMentalityState(m);
    instanceRef.current?.setMentality(m);
  };

  // ── Tlačítko SPRINT — čistý sprint bez kliček ──
  const handleSprintTouchStart = (e: React.TouchEvent | React.MouseEvent) => {
    e.stopPropagation();
    // Okamžitý sprint: míč drží 0.8m před kopačkou, žádné kličky ani triky
    instanceRef.current?.setSprinting(true);
  };

  const handleSprintTouchEnd = (e: React.TouchEvent | React.MouseEvent) => {
    e.stopPropagation();
    instanceRef.current?.setSprinting(false);
  };

  return (
    <div className="match-3d-root fixed inset-0 z-[1100] bg-[#0a0e14]">
      <div ref={rootRef} className="absolute inset-0" aria-label={t('match.hud.matchTitle3d')} />

      {/* Mentality Bar — jen pro fyzicky simulovanou stranu (host/lokální zápas); guest
          nemá žádnou lokální AI, kterou by mentalita ovlivnila. */}
      {false && !isOnlineGuest && (
        <div className="absolute top-4 right-4 z-[1200] flex gap-1.5 scale-75 origin-top-right">
          {(['DEFEND', 'MEDIUM', 'ATTACK'] as const).map((m) => (
            <button
              key={m}
              onClick={() => changeMentality(m)}
              className={`px-3 py-1.5 rounded-full font-bold text-[10px] transition-all duration-200 border-2 ${
                mentality === m
                  ? 'bg-blue-600 border-blue-400 text-white scale-110 shadow-lg'
                  : 'bg-black/50 border-white/20 text-white/70 hover:bg-black/70 hover:border-white/40'
              }`}
            >
              {m === 'DEFEND' ? t('match.hud.defend') : m === 'MEDIUM' ? t('match.hud.medium') : t('match.hud.attack')}
            </button>
          ))}
        </div>
      )}

      {/* Autoplay odstraněn — hráč ovládá vždy jen ručně */}

      {/* Tlačítko SPRINT — skryto jen v průběhu penaltového rozstřelu. Guest ho teď taky
          používá (2026-08-24 revize): setSprinting() jen nastaví enginovo `input.sprint`,
          které engine.ts guest větev periodicky čte a posílá hostovi (viz guestSendInput
          v engine.ts) -- funguje identicky pro hosta i guesta, žádná speciální větev tu
          proto není potřeba. */}
      {/* touch-action: none zakazuje scroll bez e.preventDefault() → žádná "passive listener" chyba */}
      {/* data-noengine="true" říká engine pointerdown handleru aby ignoroval toto tlačítko */}
      {false && !isPenalty && (
        <button
          data-noengine="true"
          onMouseDown={handleSprintTouchStart}
          onMouseUp={handleSprintTouchEnd}
          onMouseLeave={() => instanceRef.current?.setSprinting(false)}
          onTouchStart={handleSprintTouchStart}
          onTouchEnd={handleSprintTouchEnd}
          className="absolute bottom-[4vh] right-[4vw] z-[1200] w-[64px] h-[64px] sm:w-[70px] sm:h-[70px] flex flex-col items-center justify-center text-white font-black shadow-2xl active:scale-90 transition-all select-none border-4 bg-gradient-to-br from-green-600/90 to-green-800/90 border-green-400/50"
          style={{ borderRadius: '50%', touchAction: 'none' }}
        >
          <span className="uppercase tracking-widest text-[11px] sm:text-[13px] font-black">{t('match.hud.sprint')}</span>
        </button>
      )}

      {/* ONLINE PvP (guest-side, 2026-08-24 revize): žádné samostatné provizorní 2D
          tlačítko navíc -- guest ovládá zápas přes STEJNÝ nativní joystick/#btnZone HUD
          jako host (viz engine.ts), jen zůstal tenhle malý informační štítek. */}
      {isOnlineGuest && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-[1200] text-white/60 text-[10px] bg-black/40 rounded-full px-3 py-1">
          {t('match.hud.playingAsOnline', { name: config.awayTeamName })}
        </div>
      )}

      {/* ONLINE PvP ("Synchronizace startovního časovače"): zobrazeno, dokud engine.ts čeká
          na setOnlinePeerReady(true) od druhé strany (viz onlineReadyToKickoff()) -- ať
          hráč vidí PROČ zápas ještě nezačal, místo aby to vypadalo jako zaseknutá hra. */}
      {online && waitingForOpponent && (
        <div className="absolute inset-0 z-[1250] flex items-center justify-center bg-black/55 pointer-events-none">
          <div className="flex flex-col items-center gap-3 text-white">
            <div className="w-10 h-10 rounded-full border-4 border-white/30 border-t-white animate-spin" />
            <div className="text-sm font-semibold tracking-wide">{t('onlinePvp.waitingForOpponentScene')}</div>
          </div>
        </div>
      )}

      {/* ONLINE PvP ("Robustní Reconnection / Keep-Alive"): soupeřovo zařízení právě nemá
          živé RTDB spojení (viz PvpRoom.{host|guest}Presence + attachPresence()) -- zápas
          BĚŽÍ DÁL beze změny (žádný kód ho tu needná/needukončuje), tohle je jen informační
          štítek, zobrazený až po krátké prodlevě, ať běžné 1-2s zakolísání routeru vůbec
          nevyvolá žádnou reakci. */}
      {online && showReconnectBanner && !waitingForOpponent && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[1250] bg-black/70 text-white text-xs font-semibold px-4 py-2 rounded-full flex items-center gap-2 pointer-events-none">
          <span className="w-2 h-2 rounded-full bg-yellow-400 animate-pulse" />
          {t('onlinePvp.opponentReconnecting')}
        </div>
      )}

      {/* ONLINE PvP: rychlé smajlíky (FC Mobile styl quick-chat) — jen pro online zápas,
          vypnuto pro online penalty (viz handleEmoji výše) */}
      {online && !isPenaltyOnlineMode && (
        <>
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-[1200] flex gap-1.5 bg-black/40 rounded-full px-2 py-1">
            {PVP_QUICK_EMOJIS.map((e) => (
              <button key={e} data-noengine="true" onClick={() => handleEmoji(e)} className="text-xl leading-none px-1 active:scale-125 transition-transform">
                {e}
              </button>
            ))}
          </div>
          <div className="pointer-events-none absolute inset-0 z-[1190] overflow-hidden">
            {emotes.map((e, idx) => (
              <div
                key={e.id}
                className="absolute text-4xl animate-bounce"
                style={{ left: e.from === (isOnlineHost ? 'host' : 'guest') ? '20%' : '75%', bottom: `${18 + (idx % 4) * 8}%`, animationDuration: '2.4s' }}
              >
                {e.emoji}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
