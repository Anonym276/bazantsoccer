'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Trophy, Timer, ArrowLeft, Play, RotateCcw } from 'lucide-react';
import confetti from 'canvas-confetti';
import { useAudio } from './audio-provider';
import { useDatabase } from '@/firebase';
import {
  listenToHeadInput,
  listenToHeadSnapshot,
  publishHeadSnapshot,
  publishHeadInput,
  endHeadRoom,
} from '@/lib/pvp-online';
import type { HeadPvpSnapshot, HeadPvpInputMessage, HeadPvpRoomAbilityState } from '@/match3d/online-types';
import { useLanguage } from '@/lib/i18n-context';

/**
 * ONLINE HEAD SOCCER PvP (2026-08-24) — když je vyplněné, hra běží 1v1 real-time přes
 * Firebase Realtime Database (dedikovaná místnost `head_pvp_rooms/{roomId}`, viz
 * hooks/use-online-head-pvp.tsx + lib/pvp-online.ts) MÍSTO lokálního AI. Architektura je
 * záměrně analogická 3D Match3D PvP (viz [[online_pvp_multiplayer]] v project memory):
 * HOST počítá STEJNOU fyziku/kolize jako v singleplayeru výše (žádné zjednodušení), jen
 * větev AI je nahrazená vstupem přijatým od guesta a výsledný stav ~20×/s streamuje do
 * RTDB. GUEST žádnou fyziku nepočítá, jen odesílá svůj vstup a "loutkuje" podle
 * přijatých snapshotů. Žádná OVR/stat výhoda — obě strany používají STEJNÉ
 * PLAYER_SPEED/JUMP_FORCE/PLAYER_RADIUS konstanty, žádné škálování podle hodnocení.
 */
export interface HeadSoccerOnlineConfig {
  /** true = tohle zařízení počítá plnou fyziku (zdroj pravdy). false = GUEST — jen
   *  vykresluje snapshoty od hosta a odesílá svůj vstup. */
  isHost: boolean;
  /** RTDB místnost tohoto zápasu (viz head_pvp_rooms/{roomId} v online-types.ts). */
  roomId: string;
  /** Voláno OBĚMA stranami po skončení zápasu, výsledek relativně k LOKÁLNÍMU hráči
   *  (na guestově zařízení tedy "player" == guestova vlastní postava, ne playerRef). */
  onComplete?: (result: { playerWins: boolean; playerScore: number; opponentScore: number }) => void;
}

interface HeadSoccerProps {
  onBack: () => void;
  teamName?: string;
  opponentName?: string;
  initialDifficulty?: Difficulty;
  initialGameState?: 'menu' | 'playing';
  onComplete?: (result: { playerWins: boolean; playerScore: number; opponentScore: number }) => void;
  online?: HeadSoccerOnlineConfig | null;
}

type Difficulty = 'easy' | 'medium' | 'hard';

interface GameObject {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

interface Player extends GameObject {
  score: number;
  isJumping: boolean;
  color: string;
  name: string;
  teamColor: string;
  isFrozen: boolean;
  isGiant: boolean;
}

const GAME_WIDTH = 640;
const GAME_HEIGHT = 320;
const GRAVITY = 0.45;
const FRICTION = 0.98;
const PLAYER_SPEED = 4.5;
const JUMP_FORCE = -11;
const BALL_RADIUS = 12;
const PLAYER_RADIUS = 25;
const GIANT_RADIUS = 40;
const GOAL_WIDTH = 50;
const GOAL_HEIGHT = 100;
const MATCH_DURATION = 60;

const DEFAULT_ABILITIES: HeadPvpRoomAbilityState = {
  freeze: { available: true, active: false },
  giant: { available: true, active: false },
};

export default function HeadSoccer({
  onBack,
  teamName = 'Hráč',
  opponentName = 'AI',
  initialDifficulty = 'medium',
  initialGameState = 'menu',
  onComplete,
  online = null,
}: HeadSoccerProps) {
  const { t } = useLanguage();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isOnlineHost = !!online?.isHost;
  const isOnlineGuest = !!online && online.isHost === false;
  const [gameState, setGameState] = useState<'menu' | 'playing' | 'finished'>(online ? 'playing' : initialGameState);
  const [difficulty, setDifficulty] = useState<Difficulty>(initialDifficulty);
  const [timeLeft, setTimeLeft] = useState(MATCH_DURATION);
  const [scores, setScores] = useState({ player: 0, ai: 0 });
  const [winner, setWinner] = useState<string | null>(null);
  const [lastScorer, setLastScorer] = useState<string | null>(null);
  const [abilities, setAbilities] = useState({
    freeze: { available: true, active: false },
    giant: { available: true, active: false }
  });
  // GUEST-only: zrcadlo guestových vlastních ability (freeze/giant) -- autoritativně je
  // vyhodnocuje a časuje HOST (viz guestAbilitiesRef níže), guest z toho jen renderuje
  // svoje tlačítka available/active (viz applyRemoteSnapshotToRefs).
  const [guestAbilitiesDisplay, setGuestAbilitiesDisplay] = useState<HeadPvpRoomAbilityState>(DEFAULT_ABILITIES);
  const { playMatchMusic, stopMatchMusic, playSoundEffect } = useAudio();
  const database = useDatabase();

  const requestRef = useRef<number | null>(null);
  const playerRef = useRef<Player>({
    x: 150,
    y: GAME_HEIGHT - PLAYER_RADIUS,
    vx: 0,
    vy: 0,
    radius: PLAYER_RADIUS,
    score: 0,
    isJumping: false,
    color: '#3b82f6',
    name: 'Hráč',
    teamColor: '#3b82f6',
    isFrozen: false,
    isGiant: false
  });

  // playerRef VŽDY reprezentuje HOSTOVU (vyzyvatelovu) postavu a aiRef VŽDY GUESTOVU
  // postavu -- viz komentáře u update() ("Local Player Movement"/"AI Movement"),
  // applyRemoteSnapshotToRefs ("host = levá/modrá postava" / "guest = pravá/červená
  // postava") a "gameState==='finished'" bloku výše, který už s tímhle předpokladem
  // počítá (myName = isOnlineGuest ? aiRef.current.name : playerRef.current.name).
  //
  // `teamName`/`opponentName` z game-client.tsx ale vždy znamenají "moje vlastní jméno" /
  // "jméno soupeře" Z POHLEDU LOKÁLNÍHO HRÁČE (game-client.tsx posílá teamName=user.
  // displayName na OBOU zařízeních). Pro hosta se role shodují 1:1 (moje jméno = host =
  // playerRef). Pro guesta je to přesně OBRÁCENĚ (moje jméno = guest = aiRef, jméno
  // soupeře = host = playerRef) -- bez tohohle swapu guest doslova viděl svoje vlastní
  // jméno v "H"/vyzyvatelově slotu vlevo a jméno vyzyvatele ve "svém" slotu vpravo
  // (přesně nahlášený bug "vidí sám sebe jako vyzyvatele").
  useEffect(() => {
    if (isOnlineGuest) {
      if (opponentName) playerRef.current.name = opponentName;
      if (teamName) aiRef.current.name = teamName;
    } else {
      if (teamName) playerRef.current.name = teamName;
      if (opponentName) aiRef.current.name = opponentName;
    }
  }, [teamName, opponentName, isOnlineGuest]);

  const aiRef = useRef<Player>({
    x: GAME_WIDTH - 150,
    y: GAME_HEIGHT - PLAYER_RADIUS,
    vx: 0,
    vy: 0,
    radius: PLAYER_RADIUS,
    score: 0,
    isJumping: false,
    color: '#ef4444',
    name: 'AI',
    teamColor: '#ef4444',
    isFrozen: false,
    isGiant: false
  });
  const ballRef = useRef<GameObject & { rotation: number }>({
    x: GAME_WIDTH / 2,
    y: GAME_HEIGHT / 2,
    vx: 0,
    vy: 0,
    radius: BALL_RADIUS,
    rotation: 0
  });

  const keys = useRef<Record<string, boolean>>({});
  const targetX = useRef<number | null>(null);

  // ── ONLINE HEAD PVP: refy pro síťový stav (viz komentář u HeadSoccerOnlineConfig) ─────
  // HOST: poslední přijatý vstup od guesta + edge-detekce diskrétních akcí (shoot/freeze/giant).
  const remoteInputRef = useRef<HeadPvpInputMessage>({ moveX: 0, jump: false, shootSeq: 0, freezeSeq: 0, giantSeq: 0 });
  const processedGuestSeqRef = useRef({ shoot: 0, freeze: 0, giant: 0 });
  // HOST: autoritativní stav GUESTOVÝCH vlastních ability (dostupnost/cooldown) -- host je
  // časuje stejně jako svoje vlastní (viz applyGuestFreezeRequest/applyGuestGiantRequest),
  // a publikuje je ve snapshotu, aby guest věděl, jestli může znovu zmáčknout tlačítko.
  const guestAbilitiesRef = useRef<HeadPvpRoomAbilityState>({
    freeze: { available: true, active: false },
    giant: { available: true, active: false },
  });
  // HOST: ref-zrcadla React stavu, aby publish (volaný nezávisle na update()'s early-returny,
  // viz loop() níže) vždy odrážel AKTUÁLNÍ stav i uprostřed post-gólové 2s pauzy.
  const scoreRef = useRef({ player: 0, ai: 0 });
  const timeLeftRef = useRef(MATCH_DURATION);
  const lastScorerSideRef = useRef<'host' | 'guest' | null>(null);
  const gameStateRef = useRef(gameState);
  const snapshotSeqRef = useRef(0);
  const lastSnapshotPublishRef = useRef(0);
  // GUEST: poslední přijatý snapshot + throttle/edge-detekce pro odchozí vstup.
  const lastRemoteSnapshotRef = useRef<HeadPvpSnapshot | null>(null);
  const localInputPublishRef = useRef(0);
  const localShootSeqRef = useRef(0);
  const localFreezeSeqRef = useRef(0);
  const localGiantSeqRef = useRef(0);
  const guestPrevKeysRef = useRef({ q: false, e: false });
  const guestAbilitiesDisplayRef = useRef<HeadPvpRoomAbilityState>(DEFAULT_ABILITIES);
  const appliedScoreRef = useRef({ player: -1, ai: -1 });
  const appliedTimeRef = useRef(-1);
  const appliedScorerRef = useRef<'host' | 'guest' | null | undefined>(undefined);
  const appliedStatusRef = useRef<'playing' | 'finished' | undefined>(undefined);

  useEffect(() => { gameStateRef.current = gameState; }, [gameState]);

  // ONLINE HOST: jednorázová inicializace při naběhnutí zápasu (žádná obtížnost -- AI se
  // v hostově režimu nepoužívá, viz AI Movement větev v update() níže).
  useEffect(() => {
    if (online && isOnlineHost) {
      setScores({ player: 0, ai: 0 });
      scoreRef.current = { player: 0, ai: 0 };
      setTimeLeft(MATCH_DURATION);
      timeLeftRef.current = MATCH_DURATION;
      setWinner(null);
      setLastScorer(null);
      lastScorerSideRef.current = null;
      setAbilities({ freeze: { available: true, active: false }, giant: { available: true, active: false } });
      guestAbilitiesRef.current = { freeze: { available: true, active: false }, giant: { available: true, active: false } };
      resetBall(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ONLINE HOST: poslouchej vstup od guesta.
  useEffect(() => {
    if (!isOnlineHost || !database || !online) return;
    return listenToHeadInput(database, online.roomId, (input) => {
      remoteInputRef.current = input;
    });
  }, [isOnlineHost, database, online]);

  // ONLINE GUEST: poslouchej stav zápasu od hosta (jen uloží do refu -- aplikace do
  // playerRef/aiRef/ballRef probíhá plynule každý frame v loop(), viz applyRemoteSnapshotToRefs).
  useEffect(() => {
    if (!isOnlineGuest || !database || !online) return;
    return listenToHeadSnapshot(database, online.roomId, (snap) => {
      lastRemoteSnapshotRef.current = snap;
    });
  }, [isOnlineGuest, database, online]);

  const handlePointerMove = useCallback((e: PointerEvent) => {
    if (gameState !== 'playing') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (GAME_WIDTH / rect.width);
    targetX.current = x;
  }, [gameState]);

  const handlePointerUp = useCallback(() => {
    targetX.current = null;
  }, []);

  const handleShoot = useCallback(() => {
    if (gameState !== 'playing') return;
    const p = playerRef.current;
    const b = ballRef.current;
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance < p.radius + b.radius + 40) {
      playSoundEffect('kick');
      const angle = Math.atan2(dy, dx);
      const power = 15;
      b.vx = Math.cos(angle) * power + p.vx * 0.8;
      b.vy = Math.sin(angle) * power - 5;
    }
  }, [gameState, playSoundEffect]);

  // ONLINE GUEST: guest nemá lokální fyziku, takže "Střela" jen odešle hostovi žádost
  // (edge-detect přes shootSeq) -- host aplikuje STEJNOU kick logiku jako handleShoot výše,
  // jen cílenou na aiRef (guestova postava), viz guestAttemptShoot.
  const handleShootTap = useCallback(() => {
    if (isOnlineGuest) {
      localShootSeqRef.current += 1;
      localInputPublishRef.current = 0; // vynutí odeslání v příštím framu, ne až po throttle
      return;
    }
    handleShoot();
  }, [isOnlineGuest, handleShoot]);

  const resetBall = useCallback((toPlayer: boolean) => {
    ballRef.current = {
      x: GAME_WIDTH / 2,
      y: GAME_HEIGHT / 2 - 100,
      vx: toPlayer ? -3 : 3,
      vy: -2,
      radius: BALL_RADIUS,
      rotation: 0
    };
    playerRef.current.x = 150;
    playerRef.current.y = GAME_HEIGHT - playerRef.current.radius;
    playerRef.current.vx = 0;
    playerRef.current.vy = 0;
    aiRef.current.x = GAME_WIDTH - 150;
    aiRef.current.y = GAME_HEIGHT - aiRef.current.radius;
    aiRef.current.vx = 0;
    aiRef.current.vy = 0;

    setTimeout(() => {
      setLastScorer(null);
      lastScorerSideRef.current = null;
    }, 2000);
  }, []);

  // Hostovo vlastní Freeze -- mrazí opponenta (aiRef). Beze změny: v online módu je aiRef
  // guestova postava, takže sémantika "zmraz soupeře" zůstává 100% správná i online.
  const activateFreeze = useCallback(() => {
    if (!abilities.freeze.available || gameState !== 'playing') return;
    setAbilities(prev => ({ ...prev, freeze: { available: false, active: true } }));
    aiRef.current.isFrozen = true;
    playSoundEffect('freeze');
    setTimeout(() => {
      aiRef.current.isFrozen = false;
      setAbilities(prev => ({ ...prev, freeze: { ...prev.freeze, active: false } }));
    }, 3000);
  }, [abilities.freeze.available, gameState, playSoundEffect]);

  // Hostovo vlastní Giant -- zvětší SEBE (playerRef). Beze změny, funguje stejně online i offline.
  const activateGiant = useCallback(() => {
    if (!abilities.giant.available || gameState !== 'playing') return;
    setAbilities(prev => ({ ...prev, giant: { available: false, active: true } }));
    playerRef.current.isGiant = true;
    playSoundEffect('giant');

    // Animation for growth
    const startTime = Date.now();
    const duration = 1000;
    const startRadius = PLAYER_RADIUS;
    const targetRadius = GIANT_RADIUS;

    const animateGrowth = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      playerRef.current.radius = startRadius + (targetRadius - startRadius) * progress;

      if (progress < 1) {
        requestAnimationFrame(animateGrowth);
      }
    };
    animateGrowth();

    setTimeout(() => {
      playerRef.current.isGiant = false;

      // Animation for shrinking back
      const shrinkStartTime = Date.now();
      const shrinkAnimate = () => {
        const elapsed = Date.now() - shrinkStartTime;
        const progress = Math.min(elapsed / 500, 1);
        playerRef.current.radius = targetRadius - (targetRadius - startRadius) * progress;
        if (progress < 1) {
          requestAnimationFrame(shrinkAnimate);
        }
      };
      shrinkAnimate();

      setAbilities(prev => ({ ...prev, giant: { ...prev.giant, active: false } }));
    }, 5000);
  }, [abilities.giant.available, gameState, playSoundEffect]);

  // HOST: aplikace vzdálené (guestovy) žádosti o Freeze -- mrazí HOSTA (playerRef), protože
  // z guestova pohledu je "soupeř" právě host. Vlastní cooldown/timing v guestAbilitiesRef,
  // NEZÁVISLE na hostově vlastní `abilities` state (jsou to dvě oddělené sady schopností).
  const applyGuestFreezeRequest = useCallback(() => {
    if (!guestAbilitiesRef.current.freeze.available || gameStateRef.current !== 'playing') return;
    guestAbilitiesRef.current = { ...guestAbilitiesRef.current, freeze: { available: false, active: true } };
    playerRef.current.isFrozen = true;
    playSoundEffect('freeze');
    setTimeout(() => {
      playerRef.current.isFrozen = false;
      guestAbilitiesRef.current = { ...guestAbilitiesRef.current, freeze: { ...guestAbilitiesRef.current.freeze, active: false } };
    }, 3000);
  }, [playSoundEffect]);

  // HOST: aplikace vzdálené (guestovy) žádosti o Giant -- zvětší GUESTA (aiRef).
  const applyGuestGiantRequest = useCallback(() => {
    if (!guestAbilitiesRef.current.giant.available || gameStateRef.current !== 'playing') return;
    guestAbilitiesRef.current = { ...guestAbilitiesRef.current, giant: { available: false, active: true } };
    aiRef.current.isGiant = true;
    playSoundEffect('giant');

    const startTime = Date.now();
    const duration = 1000;
    const startRadius = PLAYER_RADIUS;
    const targetRadius = GIANT_RADIUS;
    const animateGrowth = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      aiRef.current.radius = startRadius + (targetRadius - startRadius) * progress;
      if (progress < 1) requestAnimationFrame(animateGrowth);
    };
    animateGrowth();

    setTimeout(() => {
      aiRef.current.isGiant = false;
      const shrinkStartTime = Date.now();
      const shrinkAnimate = () => {
        const elapsed = Date.now() - shrinkStartTime;
        const progress = Math.min(elapsed / 500, 1);
        aiRef.current.radius = targetRadius - (targetRadius - startRadius) * progress;
        if (progress < 1) requestAnimationFrame(shrinkAnimate);
      };
      shrinkAnimate();
      guestAbilitiesRef.current = { ...guestAbilitiesRef.current, giant: { ...guestAbilitiesRef.current.giant, active: false } };
    }, 5000);
  }, [playSoundEffect]);

  // HOST: stejná kick logika jako handleShoot, jen cílená na aiRef (guestova postava) --
  // zaručuje guestovi identickou "shoot boost" výhodu, jakou má lokálně host (fér 1:1).
  const guestAttemptShoot = useCallback(() => {
    const p = aiRef.current;
    const b = ballRef.current;
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance < p.radius + b.radius + 40) {
      playSoundEffect('kick');
      const angle = Math.atan2(dy, dx);
      const power = 15;
      b.vx = Math.cos(angle) * power + p.vx * 0.8;
      b.vy = Math.sin(angle) * power - 5;
    }
  }, [playSoundEffect]);

  // GUEST: klik na Freeze/Giant jen odešle žádost hostovi (edge-detect přes seq) --
  // dostupnost/aktivní stav se řídí guestAbilitiesDisplay (zrcadlo z hostova snapshotu).
  const handleFreezeClick = useCallback(() => {
    if (isOnlineGuest) {
      localFreezeSeqRef.current += 1;
      localInputPublishRef.current = 0;
      return;
    }
    activateFreeze();
  }, [isOnlineGuest, activateFreeze]);

  const handleGiantClick = useCallback(() => {
    if (isOnlineGuest) {
      localGiantSeqRef.current += 1;
      localInputPublishRef.current = 0;
      return;
    }
    activateGiant();
  }, [isOnlineGuest, activateGiant]);

  const startGame = (diff: Difficulty) => {
    setDifficulty(diff);
    setScores({ player: 0, ai: 0 });
    setTimeLeft(MATCH_DURATION);
    setGameState('playing');
    setWinner(null);
    setLastScorer(null);
    setAbilities({
      freeze: { available: true, active: false },
      giant: { available: true, active: false }
    });
    resetBall(true);
  };

  const update = useCallback(() => {
    if (gameState !== 'playing' || lastScorer) return;

    // Local Player Movement
    const p = playerRef.current;
    if (!p.isFrozen) {
      if (targetX.current !== null) {
        const diff = targetX.current - p.x;
        if (Math.abs(diff) > 5) {
          p.vx = Math.sign(diff) * PLAYER_SPEED;
        } else {
          p.vx *= 0.8;
        }
      } else if (keys.current['ArrowLeft'] || keys.current['a']) {
        p.vx = -PLAYER_SPEED;
      } else if (keys.current['ArrowRight'] || keys.current['d']) {
        p.vx = PLAYER_SPEED;
      } else {
        p.vx *= 0.8;
      }

      if ((keys.current['ArrowUp'] || keys.current['w'] || keys.current[' ']) && !p.isJumping) {
        p.vy = JUMP_FORCE;
        p.isJumping = true;
      }
    }

    if (keys.current['q']) activateFreeze();
    if (keys.current['e']) activateGiant();

    p.vy += GRAVITY;
    p.x += p.vx;
    p.y += p.vy;

    if (p.x < p.radius) p.x = p.radius;
    if (p.x > GAME_WIDTH - p.radius) p.x = GAME_WIDTH - p.radius;
    if (p.y > GAME_HEIGHT - p.radius) {
      p.y = GAME_HEIGHT - p.radius;
      p.vy = 0;
      p.isJumping = false;
    }

    // AI Movement (ONLINE HEAD PVP: v hostově režimu je tahle větev nahrazená vstupem od
    // guesta -- žádná lokální AI se nepočítá. Guestovo hnutí používá STEJNÉ PLAYER_SPEED/
    // JUMP_FORCE konstanty jako host -- žádná OVR/stat výhoda, viz HeadSoccerOnlineConfig.)
    const ai = aiRef.current;
    if (isOnlineHost) {
      const remote = remoteInputRef.current;
      if (remote.shootSeq !== processedGuestSeqRef.current.shoot) {
        processedGuestSeqRef.current.shoot = remote.shootSeq;
        guestAttemptShoot();
      }
      if (remote.freezeSeq !== processedGuestSeqRef.current.freeze) {
        processedGuestSeqRef.current.freeze = remote.freezeSeq;
        applyGuestFreezeRequest();
      }
      if (remote.giantSeq !== processedGuestSeqRef.current.giant) {
        processedGuestSeqRef.current.giant = remote.giantSeq;
        applyGuestGiantRequest();
      }
      if (!ai.isFrozen) {
        ai.vx = remote.moveX * PLAYER_SPEED;
        if (remote.jump && !ai.isJumping) {
          ai.vy = JUMP_FORCE;
          ai.isJumping = true;
        }
      } else {
        ai.vx = 0;
      }
    } else if (!ai.isFrozen) {
      const ball = ballRef.current;
      let aiMaxSpeed = 3;
      let reactionChance = 0.8;

      if (difficulty === 'easy') { aiMaxSpeed = 2.5; reactionChance = 0.4; }
      if (difficulty === 'hard') { aiMaxSpeed = 5.5; reactionChance = 0.98; }

      if (Math.random() < reactionChance) {
        let targetX = ball.x + 35;
        if (ball.y < GAME_HEIGHT - 160) targetX = ball.x;
        if (ball.x > ai.x) targetX = ball.x + 20;

        if (ai.x < targetX - 5) ai.vx = aiMaxSpeed;
        else if (ai.x > targetX + 5) ai.vx = -aiMaxSpeed;
        else ai.vx *= 0.8;

        const horizontalDist = ai.x - ball.x;
        if (!ai.isJumping && ball.y < ai.y && ball.y > ai.y - 120) {
          if ((horizontalDist > 0 && horizontalDist < 70) || (Math.abs(horizontalDist) < 20 && ball.y < ai.y - 40)) {
            ai.vy = JUMP_FORCE;
            ai.isJumping = true;
          }
        }
      }
    } else {
      ai.vx = 0;
    }

    ai.vy += GRAVITY;
    ai.x += ai.vx;
    ai.y += ai.vy;

    if (ai.x > GAME_WIDTH - ai.radius) ai.x = GAME_WIDTH - ai.radius;
    if (ai.x < ai.radius) ai.x = ai.radius;
    if (ai.y > GAME_HEIGHT - ai.radius) {
      ai.y = GAME_HEIGHT - ai.radius;
      ai.vy = 0;
      ai.isJumping = false;
    }

    // Ball Physics
    const b = ballRef.current;
    b.vy += GRAVITY * 0.4;
    b.x += b.vx;
    b.y += b.vy;
    b.rotation += b.vx * 0.1;
    b.vx *= 0.99;

    // Wall Collisions
    if (b.x < b.radius) {
      if (b.y > GAME_HEIGHT - GOAL_HEIGHT) {
        setScores(s => ({ ...s, ai: s.ai + 1 }));
        scoreRef.current = { ...scoreRef.current, ai: scoreRef.current.ai + 1 };
        setLastScorer(aiRef.current.name);
        lastScorerSideRef.current = 'guest';
        playSoundEffect('crowd');
        resetBall(true);
        return;
      }
      b.x = b.radius;
      b.vx *= -0.7;
    }
    if (b.x > GAME_WIDTH - b.radius) {
      if (b.y > GAME_HEIGHT - GOAL_HEIGHT) {
        setScores(s => ({ ...s, player: s.player + 1 }));
        scoreRef.current = { ...scoreRef.current, player: scoreRef.current.player + 1 };
        setLastScorer(playerRef.current.name);
        lastScorerSideRef.current = 'host';
        playSoundEffect('horn');
        resetBall(false);
        return;
      }
      b.x = GAME_WIDTH - b.radius;
      b.vx *= -0.7;
    }
    if (b.y < b.radius) {
      b.y = b.radius;
      b.vy *= -0.7;
    }
    if (b.y > GAME_HEIGHT - b.radius) {
      b.y = GAME_HEIGHT - b.radius;
      b.vy *= -0.5;
      b.vx *= FRICTION;
    }

    // Collisions
    const checkCollision = (obj1: Player, obj2: GameObject & { rotation: number }) => {
      const dx = obj2.x - obj1.x;
      const dy = obj2.y - obj1.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance < obj1.radius + obj2.radius) {
        playSoundEffect('kick');
        const angle = Math.atan2(dy, dx);
        const power = 12;
        const overlap = (obj1.radius + obj2.radius) - distance;
        obj2.x += Math.cos(angle) * overlap;
        obj2.y += Math.sin(angle) * overlap;
        obj2.vx = Math.cos(angle) * power + obj1.vx * 0.6;
        obj2.vy = Math.sin(angle) * power + obj1.vy * 0.6;
      }
    };

    checkCollision(playerRef.current, b);
    checkCollision(aiRef.current, b);

  }, [gameState, difficulty, resetBall, lastScorer, playSoundEffect, isOnlineHost, guestAttemptShoot, applyGuestFreezeRequest, applyGuestGiantRequest, activateFreeze, activateGiant]);

  // HOST: throttled publish (~20×/s) aktuálního stavu do RTDB. Volané NEZÁVISLE na update()
  // (viz loop() níže), aby zápis fungoval i uprostřed 2s post-gólové pauzy, kdy update()
  // samo o sobě early-returnuje kvůli `lastScorer` a nikdy by se k publikaci nedostalo.
  const publishHostSnapshotThrottled = useCallback(() => {
    if (!database || !online) return;
    if (gameStateRef.current !== 'playing') return;
    const now = Date.now();
    if (now - lastSnapshotPublishRef.current < 50) return;
    lastSnapshotPublishRef.current = now;
    snapshotSeqRef.current += 1;
    const snap: HeadPvpSnapshot = {
      seq: snapshotSeqRef.current,
      timeLeft: timeLeftRef.current,
      ball: { x: ballRef.current.x, y: ballRef.current.y, rotation: ballRef.current.rotation },
      host: {
        x: playerRef.current.x, y: playerRef.current.y, radius: playerRef.current.radius,
        isFrozen: playerRef.current.isFrozen, isGiant: playerRef.current.isGiant,
      },
      guest: {
        x: aiRef.current.x, y: aiRef.current.y, radius: aiRef.current.radius,
        isFrozen: aiRef.current.isFrozen, isGiant: aiRef.current.isGiant,
      },
      score: { host: scoreRef.current.player, guest: scoreRef.current.ai },
      lastScorer: lastScorerSideRef.current,
      status: 'playing',
      guestAbilities: guestAbilitiesRef.current,
    };
    publishHeadSnapshot(database, online.roomId, snap);
  }, [database, online]);

  // HOST: jakmile zápas skončí (timeLeft==0), update() se už nikdy nezavolá (early-return na
  // gameState!=='playing') -- takže finální stav (skóre, status:'finished') publikujeme tady,
  // v samostatném efektu, a zapíšeme výsledek do RTDB, aby guest zápas taky ukončil.
  useEffect(() => {
    if (!isOnlineHost || !database || !online) return;
    if (gameState !== 'finished') return;
    snapshotSeqRef.current += 1;
    const snap: HeadPvpSnapshot = {
      seq: snapshotSeqRef.current,
      timeLeft: 0,
      ball: { x: ballRef.current.x, y: ballRef.current.y, rotation: ballRef.current.rotation },
      host: {
        x: playerRef.current.x, y: playerRef.current.y, radius: playerRef.current.radius,
        isFrozen: playerRef.current.isFrozen, isGiant: playerRef.current.isGiant,
      },
      guest: {
        x: aiRef.current.x, y: aiRef.current.y, radius: aiRef.current.radius,
        isFrozen: aiRef.current.isFrozen, isGiant: aiRef.current.isGiant,
      },
      score: { host: scoreRef.current.player, guest: scoreRef.current.ai },
      lastScorer: lastScorerSideRef.current,
      status: 'finished',
      guestAbilities: guestAbilitiesRef.current,
    };
    publishHeadSnapshot(database, online.roomId, snap);
    endHeadRoom(database, online.roomId, { hostScore: scoreRef.current.player, guestScore: scoreRef.current.ai }).catch(() => {});
  }, [gameState, isOnlineHost, database, online]);

  // GUEST: throttled publish (~11×/s, stejná kadence jako u 3D PvP) vlastního vstupu.
  // Diskrétní akce (shoot/freeze/giant) obcházejí throttle skrze localInputPublishRef=0
  // (viz handleShootTap/handleFreezeClick/handleGiantClick) -- příští frame je hned odešle.
  const publishGuestInputThrottled = useCallback(() => {
    if (!database || !online) return;
    const now = Date.now();
    if (now - localInputPublishRef.current < 90) return;
    localInputPublishRef.current = now;

    // Klávesové zkratky Q/E pro Freeze/Giant -- edge-detekce (jen na NOVÝ stisk), protože
    // update() (kde se normálně `if (keys.current['q']) activateFreeze()` volá) se pro
    // guesta nikdy nespouští.
    const qPressed = !!keys.current['q'];
    if (qPressed && !guestPrevKeysRef.current.q) {
      localFreezeSeqRef.current += 1;
    }
    guestPrevKeysRef.current.q = qPressed;
    const ePressed = !!keys.current['e'];
    if (ePressed && !guestPrevKeysRef.current.e) {
      localGiantSeqRef.current += 1;
    }
    guestPrevKeysRef.current.e = ePressed;

    let moveX: -1 | 0 | 1 = 0;
    if (targetX.current !== null) {
      const diff = targetX.current - aiRef.current.x;
      moveX = diff > 5 ? 1 : diff < -5 ? -1 : 0;
    } else if (keys.current['ArrowLeft'] || keys.current['a']) {
      moveX = -1;
    } else if (keys.current['ArrowRight'] || keys.current['d']) {
      moveX = 1;
    }
    const jump = !!(keys.current['ArrowUp'] || keys.current['w'] || keys.current[' ']);

    const input: HeadPvpInputMessage = {
      moveX,
      jump,
      shootSeq: localShootSeqRef.current,
      freezeSeq: localFreezeSeqRef.current,
      giantSeq: localGiantSeqRef.current,
    };
    publishHeadInput(database, online.roomId, input);
  }, [database, online]);

  // GUEST: každý frame plynule interpoluje playerRef/aiRef/ballRef k poslednímu přijatému
  // snapshotu -- draw() pak funguje BEZE ZMĚNY (čte ze stejných refů jako lokální/hostí mód).
  const applyRemoteSnapshotToRefs = useCallback(() => {
    const snap = lastRemoteSnapshotRef.current;
    if (!snap) return;
    const k = 0.35; // rychlá, ale plynulá interpolace (~stejný záměr jako engine.ts guest větev)
    const p = playerRef.current; // host = levá/modrá postava
    const a = aiRef.current;     // guest = pravá/červená postava (JÁ, pokud jsem guest)
    const b = ballRef.current;
    p.x += (snap.host.x - p.x) * k;
    p.y += (snap.host.y - p.y) * k;
    p.radius = snap.host.radius;
    p.isFrozen = snap.host.isFrozen;
    p.isGiant = snap.host.isGiant;
    a.x += (snap.guest.x - a.x) * k;
    a.y += (snap.guest.y - a.y) * k;
    a.radius = snap.guest.radius;
    a.isFrozen = snap.guest.isFrozen;
    a.isGiant = snap.guest.isGiant;
    b.x += (snap.ball.x - b.x) * k;
    b.y += (snap.ball.y - b.y) * k;
    b.rotation = snap.ball.rotation;

    if (appliedScoreRef.current.player !== snap.score.host || appliedScoreRef.current.ai !== snap.score.guest) {
      appliedScoreRef.current = { player: snap.score.host, ai: snap.score.guest };
      setScores({ player: snap.score.host, ai: snap.score.guest });
    }
    if (appliedTimeRef.current !== snap.timeLeft) {
      appliedTimeRef.current = snap.timeLeft;
      setTimeLeft(snap.timeLeft);
    }
    if (appliedScorerRef.current !== snap.lastScorer) {
      appliedScorerRef.current = snap.lastScorer;
      setLastScorer(snap.lastScorer === 'host' ? p.name : snap.lastScorer === 'guest' ? a.name : null);
    }
    if (appliedStatusRef.current !== snap.status) {
      appliedStatusRef.current = snap.status;
      if (snap.status === 'finished') setGameState('finished');
    }
    const ga = snap.guestAbilities;
    const gaPrev = guestAbilitiesDisplayRef.current;
    if (
      gaPrev.freeze.available !== ga.freeze.available || gaPrev.freeze.active !== ga.freeze.active ||
      gaPrev.giant.available !== ga.giant.available || gaPrev.giant.active !== ga.giant.active
    ) {
      guestAbilitiesDisplayRef.current = ga;
      setGuestAbilitiesDisplay(ga);
    }
  }, []);

  const draw = useCallback((ctx: CanvasRenderingContext2D) => {
    ctx.clearRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    // Background (Stadium)
    ctx.fillStyle = '#14532d'; // Dark green grass
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    // Pitch lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(GAME_WIDTH / 2, 0);
    ctx.lineTo(GAME_WIDTH / 2, GAME_HEIGHT);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(GAME_WIDTH / 2, GAME_HEIGHT / 2, 50, 0, Math.PI * 2);
    ctx.stroke();

    // Goals
    ctx.fillStyle = 'white';
    ctx.fillRect(0, GAME_HEIGHT - GOAL_HEIGHT, 10, GOAL_HEIGHT);
    ctx.fillRect(GAME_WIDTH - 10, GAME_HEIGHT - GOAL_HEIGHT, 10, GOAL_HEIGHT);
    ctx.strokeStyle = '#ccc';
    ctx.strokeRect(0, GAME_HEIGHT - GOAL_HEIGHT, 10, GOAL_HEIGHT);
    ctx.strokeRect(GAME_WIDTH - 10, GAME_HEIGHT - GOAL_HEIGHT, 10, GOAL_HEIGHT);

    // Draw Players
    const drawPlayer = (p: Player) => {
      ctx.save();
      ctx.translate(p.x, p.y);

      if (p.isFrozen) {
        ctx.shadowBlur = 15;
        ctx.shadowColor = '#60a5fa';
      }

      // Body
      ctx.fillStyle = p.isFrozen ? '#60a5fa' : p.teamColor;
      const sizeMult = p.radius / PLAYER_RADIUS;
      ctx.fillRect(-15 * sizeMult, -10 * sizeMult, 30 * sizeMult, 25 * sizeMult);

      // Head
      ctx.fillStyle = p.isFrozen ? '#93c5fd' : '#fde68a'; // Skin tone
      ctx.beginPath();
      ctx.arc(0, -25 * sizeMult, 20 * sizeMult, 0, Math.PI * 2);
      ctx.fill();

      // Eyes
      ctx.fillStyle = 'black';
      ctx.beginPath();
      ctx.arc(-7 * sizeMult, -28 * sizeMult, 2 * sizeMult, 0, Math.PI * 2);
      ctx.arc(7 * sizeMult, -28 * sizeMult, 2 * sizeMult, 0, Math.PI * 2);
      ctx.fill();

      // Hair (simple)
      ctx.fillStyle = '#451a03';
      ctx.beginPath();
      ctx.arc(0, -35 * sizeMult, 15 * sizeMult, Math.PI, 0);
      ctx.fill();

      // Name
      ctx.fillStyle = 'white';
      ctx.font = `bold ${12 * sizeMult}px Arial`;
      ctx.textAlign = 'center';
      ctx.fillText(p.name, 0, -50 * sizeMult);

      ctx.restore();
    };

    drawPlayer(playerRef.current);
    drawPlayer(aiRef.current);

    // Draw Ball
    const b = ballRef.current;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rotation);

    ctx.fillStyle = 'white';
    ctx.beginPath();
    ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'black';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Hexagons on ball
    ctx.fillStyle = 'black';
    for (let i = 0; i < 5; i++) {
        const angle = (i * Math.PI * 2) / 5;
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * 8, Math.sin(angle) * 8, 4, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();

  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => keys.current[e.key] = true;
    const handleKeyUp = (e: KeyboardEvent) => keys.current[e.key] = false;
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [handlePointerMove, handlePointerUp]);

  useEffect(() => {
    if (gameState === 'playing') {
      playMatchMusic();
      playSoundEffect('whistle');
    }
  }, [gameState, playMatchMusic, playSoundEffect]);

  // ONLINE GUEST: timeLeft chodí ze snapshotu (viz applyRemoteSnapshotToRefs) -- lokální
  // odpočet by se snadno rozešel s hostovým, proto tenhle časovač pro guesta úplně vypínáme.
  useEffect(() => {
    if (gameState === 'playing' && !isOnlineGuest) {
      const timer = setInterval(() => {
        setTimeLeft(t => {
          const next = t <= 1 ? 0 : t - 1;
          timeLeftRef.current = next;
          if (t <= 1) {
            setGameState('finished');
            stopMatchMusic();
            playSoundEffect('whistle');
            clearInterval(timer);
          }
          return next;
        });
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [gameState, stopMatchMusic, playSoundEffect, isOnlineGuest]);

  useEffect(() => {
    if (gameState === 'finished') {
      // ONLINE GUEST: "player" v tomhle bloku je odjakživa playerRef/scores.player (=HOST).
      // Guestova vlastní postava je aiRef/scores.ai -- prohodíme perspektivu, aby
      // winner/onComplete odrážely výsledek z pohledu SKUTEČNÉHO lokálního hráče.
      const myScore = isOnlineGuest ? scores.ai : scores.player;
      const oppScore = isOnlineGuest ? scores.player : scores.ai;
      const myName = isOnlineGuest ? aiRef.current.name : playerRef.current.name;
      const oppName = isOnlineGuest ? playerRef.current.name : aiRef.current.name;
      const myWins = myScore > oppScore;

      if (myWins) {
        setWinner(myName);
        confetti({ particleCount: 150, spread: 70, origin: { y: 0.6 } });
      } else if (oppScore > myScore) {
        setWinner(oppName);
      } else {
        setWinner(t('match.headSoccer.draw'));
      }

      const cb = online?.onComplete ?? onComplete;
      if (cb) {
        cb({
          playerWins: myWins,
          playerScore: myScore,
          opponentScore: oppScore
        });
      }
    }
  }, [gameState, scores, onComplete, online, isOnlineGuest, t]);

  const loop = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (isOnlineGuest) {
      applyRemoteSnapshotToRefs();
      publishGuestInputThrottled();
    } else {
      update();
      if (isOnlineHost) publishHostSnapshotThrottled();
    }
    if (ctx) draw(ctx);
    requestRef.current = requestAnimationFrame(loop);
  }, [update, draw, isOnlineGuest, isOnlineHost, applyRemoteSnapshotToRefs, publishGuestInputThrottled, publishHostSnapshotThrottled]);

  useEffect(() => {
    requestRef.current = requestAnimationFrame(loop);
    return () => {
      stopMatchMusic();
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [loop, stopMatchMusic]);

  const displayAbilities = isOnlineGuest ? guestAbilitiesDisplay : abilities;

  return (
    <div className="relative flex flex-col h-full bg-background overflow-hidden">
      {gameState === 'menu' && (
        <div className="fixed inset-0 z-40 overflow-hidden text-white fc-skin" style={{ background: '#050b16' }}>
          <img src="/events/stadiums/stadium-16.jpg" alt="" className="absolute inset-0 w-full h-full object-cover opacity-45" />
          <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg,rgba(5,11,22,.55),rgba(5,11,22,.9))' }} />
          <div className="absolute inset-x-0 top-0 h-[7vh] flex items-center gap-3 px-3">
            <button onClick={() => { stopMatchMusic(); onBack(); }} className="w-[5vh] h-[5vh] rounded-full bg-black/45 text-[3vh]">‹</button>
            <div className="fc-title text-[3.6vh]">{t('match.headSoccer.title').toUpperCase()}</div>
            <div className="ml-auto text-white/70 text-[1.9vh]">{t('match.headSoccer.subtitle')}</div>
          </div>
          <div className="absolute inset-x-[3%] top-[10vh] bottom-[4vh] grid grid-cols-3 gap-[1.6vh]">
            {([['easy', '#19e08a', '1', 'EASY'], ['medium', '#ffb347', '2', 'MEDIUM'], ['hard', '#ff3d4e', '3', 'HARD']] as const).map(([lvl, col, n, nm]) => (
              <button key={lvl} onClick={() => startGame(lvl as any)} className="relative flex flex-col justify-end text-left border border-white/25 overflow-hidden p-[2vh]" style={{ background: `linear-gradient(160deg,${col}55 0%,rgba(5,11,22,.85) 70%)` }}>
                <span className="absolute top-[1vh] right-[2vh] fc-title text-[22vh] leading-none opacity-25" style={{ color: col }}>{n}</span>
                <span className="inline-block self-start px-2 text-[1.8vh] fc-head text-black mb-1" style={{ background: col }}>{t('match.headSoccer.title').toUpperCase()}</span>
                <span className="fc-title text-[6vh] leading-none">{nm}</span>
                <span className="text-[2vh] text-white/80 mt-1">{t(`match.headSoccer.${lvl}Desc`)}</span>
                <span className="mt-[1.6vh] self-stretch text-center fc-title text-[3vh] text-black py-[1vh]" style={{ background: col }}>PLAY</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {gameState === 'playing' && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center px-[2vh] py-[1.5vh] text-white fc-skin overflow-hidden" style={{ background: '#050b16' }}>
          <img src="/events/stadiums/stadium-16.jpg" alt="" className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none" />
          <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(180deg,rgba(5,11,22,.6),rgba(5,11,22,.92))' }} />
          {online && (
            <div className="w-full max-w-2xl flex justify-start mb-1">
              <Button
                size="sm"
                variant="ghost"
                className="text-xs h-7 px-2 text-muted-foreground"
                onClick={() => { stopMatchMusic(); onBack(); }}
              >
                <ArrowLeft className="h-3 w-3 mr-1" /> {t('match.headSoccer.leaveMatch')}
              </Button>
            </div>
          )}
          <div className="relative w-full max-w-[110vh] flex justify-between items-center mb-[1.5vh] bg-black/60 border border-white/25 px-4 py-2">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-blue-500 flex items-center justify-center text-white font-bold">H</div>
              <div>
                <div className="text-xs text-muted-foreground">{playerRef.current.name}</div>
                <div className="text-2xl font-bold">{scores.player}</div>
              </div>
            </div>

            <div className="flex flex-col items-center">
              <div className="flex items-center gap-2 text-primary font-mono text-2xl font-bold">
                <Timer className="h-5 w-5" />
                {timeLeft}s
              </div>
              <div className="text-[10px] uppercase tracking-widest text-muted-foreground">{t('match.headSoccer.remainingTime')}</div>
            </div>

            <div className="flex items-center gap-3 text-right">
              <div>
                <div className="text-xs text-muted-foreground">{aiRef.current.name}{!online ? ` (${t(`match.headSoccer.${difficulty}`)})` : ''}</div>
                <div className="text-2xl font-bold">{scores.ai}</div>
              </div>
              <div className="w-10 h-10 rounded-full bg-red-500 flex items-center justify-center text-white font-bold">A</div>
            </div>
          </div>

          <div className="relative border-2 border-[#19e08a]/70 overflow-hidden shadow-2xl bg-black touch-none" onPointerDown={handleShootTap} aria-label={t('match.headSoccer.shot')}>
            <canvas
              ref={canvasRef}
              width={GAME_WIDTH}
              height={GAME_HEIGHT}
              className="block cursor-crosshair"
              style={{ height: 'min(68vh, 55vw)', width: 'auto', aspectRatio: `${GAME_WIDTH}/${GAME_HEIGHT}`, backgroundImage: "url('/events/stadiums/stadium-16.jpg')", backgroundSize: 'cover' }}
            />

            <div className="absolute top-4 left-1/2 -translate-x-1/2 flex gap-4 z-40">
              <Button
                size="sm"
                variant={displayAbilities.freeze.active ? "destructive" : displayAbilities.freeze.available ? "default" : "secondary"}
                disabled={!displayAbilities.freeze.available || displayAbilities.freeze.active}
                onClick={handleFreezeClick}
                className="h-10 w-20 font-bold uppercase text-[10px]"
                title={t('match.headSoccer.freezeOpponent')}
              >
                {t('match.headSoccer.freezeButton')}
              </Button>
              <Button
                size="sm"
                variant={displayAbilities.giant.active ? "destructive" : displayAbilities.giant.available ? "default" : "secondary"}
                disabled={!displayAbilities.giant.available || displayAbilities.giant.active}
                onClick={handleGiantClick}
                className="h-10 w-20 font-bold uppercase text-[10px]"
              >
                {t('match.headSoccer.giantButton')}
              </Button>
            </div>

            {lastScorer && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-sm z-20">
                <div className="text-6xl font-black text-white animate-bounce drop-shadow-[0_5px_5px_rgba(0,0,0,0.5)]">
                  {t('match.headSoccer.goalWithScorer', { name: lastScorer })}
                </div>
              </div>
            )}

            {/* Mobile Controls Overlay */}
            <div className="absolute inset-0 pointer-events-none flex flex-col justify-end p-4 z-30">
              <div className="flex justify-end items-end w-full">
                {/* Jump Control */}
                <div className="pointer-events-auto">
                  <Button
                    variant="secondary"
                    className="w-24 h-24 rounded-full opacity-60 active:opacity-90 font-bold text-xl shadow-2xl border-4 border-white/30 bg-slate-800/80 text-white select-none flex flex-col items-center justify-center gap-1"
                    onPointerDown={(e) => { e.stopPropagation(); keys.current['ArrowUp'] = true; }}
                    onPointerUp={(e) => { e.stopPropagation(); keys.current['ArrowUp'] = false; }}
                    onPointerLeave={(e) => { e.stopPropagation(); keys.current['ArrowUp'] = false; }}
                  >
                    {t('match.headSoccer.jump')}
                  </Button>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 text-sm text-muted-foreground hidden md:block">
            {t('match.headSoccer.controlsHint', { freeze: t('match.headSoccer.freezeButton'), giant: t('match.headSoccer.giantButton') })}
          </div>
        </div>
      )}

      {gameState === 'finished' && (
        <div className="flex-1 flex flex-col items-center justify-center p-4 space-y-6 relative z-50">
          <Card className="w-full max-w-md bg-card/90 backdrop-blur shadow-2xl">
            <CardHeader className="text-center">
              <CardTitle className="text-3xl flex items-center justify-center gap-2">
                <Trophy className="h-8 w-8 text-yellow-500" />
                {t('match.headSoccer.matchOver')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex justify-between items-center p-4 bg-muted rounded-xl">
                <div className="text-center">
                  <div className="text-sm text-muted-foreground mb-1">{playerRef.current.name}</div>
                  <div className="text-4xl font-bold">{scores.player}</div>
                </div>
                <div className="text-2xl font-bold text-muted-foreground">:</div>
                <div className="text-center">
                  <div className="text-sm text-muted-foreground mb-1">{aiRef.current.name}</div>
                  <div className="text-4xl font-bold">{scores.ai}</div>
                </div>
              </div>

              <div className="text-center">
                <div className="text-lg font-medium mb-1">{t('match.headSoccer.winnerLabel')}</div>
                <div className={`text-3xl font-black uppercase tracking-tighter ${winner === playerRef.current.name ? 'text-green-500' : winner === aiRef.current.name ? 'text-red-500' : 'text-blue-500'}`}>
                  {winner}
                </div>
              </div>

              <div className={online ? "grid grid-cols-1 gap-4" : "grid grid-cols-2 gap-4"}>
                {!online && (
                  <Button
                    onPointerDown={() => setGameState('menu')}
                    variant="outline"
                    className="flex items-center gap-2 h-12"
                  >
                    <RotateCcw className="h-4 w-4" /> {t('match.headSoccer.tryAgain')}
                  </Button>
                )}
                <Button
                  onPointerDown={() => { stopMatchMusic(); onBack(); }}
                  className="flex items-center gap-2 h-12"
                >
                  <ArrowLeft className="h-4 w-4" /> {t('match.headSoccer.toMenu')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
