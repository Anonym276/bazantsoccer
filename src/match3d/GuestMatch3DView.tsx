'use client';

// ONLINE PvP — GUEST strana. NENÍ to match3d/engine.ts (žádná fyzika ani AI tady neběží) --
// jen tenký Three.js přehrávač: interpoluje snapshoty přijaté od hosta (viz engine.ts
// config.online.onLocalSnapshot) a odesílá zpátky vlastní vstup (joystick + akce) přes
// Firebase Realtime Database (viz lib/pvp-online.ts). Host engine.ts si tenhle vstup čte
// v match3d/engine.ts::controlRemote() a aplikuje na tým A přesně stejnou fyzikou/OVR
// bonusem jako na lokálního hráče.
//
// Vědomé zjednodušení oproti plnému enginu (dokumentováno, ne bug): žádný plný stadion/dav,
// žádné jmenovky nad hráči, dresy jsou výchozí barvy (JERSEY_PRESETS) místo přesné kosmetiky
// soupeře -- gameplay (pozice, OVR bonus, góly, skóre) je plně synchronizovaná, vizuální
// věrnost hostova enginu ne.

import { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import type { Database } from 'firebase/database';
import type { PvpRoom, PvpSnapshot, PvpInputMessage, PvpAction } from './online-types';
import { PVP_QUICK_EMOJIS } from './online-types';
import { createPlayerMesh } from './player-assets';
import { loadMixamoAssets } from './mixamo-loader';
import { listenToRoom, listenToSnapshot, publishInput, sendEmote, listenToEmotes } from '@/lib/pvp-online';
import { useLanguage } from '@/lib/i18n-context';

interface GuestMatch3DViewProps {
  database: Database;
  roomId: string;
  room: PvpRoom;
  onComplete: (result: { homeGoals: number; awayGoals: number }) => void | Promise<void>;
  onExit?: () => void;
}

const FIXED_ROLES: Array<'GK' | 'DEF' | 'MID' | 'FWD'> = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'FWD'];
const PITCH_HX = 34; // poloviční délka hřiště (world X) -- přibližná, jen pro vykreslení
const PITCH_HZ = 20; // poloviční šířka hřiště (world Z)

export default function GuestMatch3DView({ database, roomId, room, onComplete, onExit }: GuestMatch3DViewProps) {
  const { t } = useLanguage();
  const rootRef = useRef<HTMLDivElement>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const endedRef = useRef(false);

  const [score, setScore] = useState({ home: 0, away: 0 });
  const [clockLabel, setClockLabel] = useState("00'");
  const [emotes, setEmotes] = useState<Array<{ id: string; emoji: string; from: 'host' | 'guest' }>>([]);

  // ── Joystick / akce stav (React state jen pro UI, samotný vstup jde přímo do refs) ──
  const moveRef = useRef({ x: 0, z: 0 });
  const sprintRef = useRef(false);
  const actionSeqRef = useRef(0);
  const pendingActionRef = useRef<{ action: PvpAction; power?: number; shotType?: PvpInputMessage['shotType'] } | null>(null);
  const [joyKnob, setJoyKnob] = useState<{ x: number; y: number } | null>(null);
  const joyActiveRef = useRef(false);
  const joyOriginRef = useRef({ x: 0, y: 0 });

  // ── konec zápasu (host ho zapíše do room.status/result) ──
  useEffect(() => {
    const unsub = listenToRoom(database, roomId, (r) => {
      if (r && r.status === 'ended' && r.result && !endedRef.current) {
        endedRef.current = true;
        onCompleteRef.current({ homeGoals: r.result.homeGoals, awayGoals: r.result.awayGoals });
      }
    });
    return unsub;
  }, [database, roomId]);

  // ── smajlíky ──
  useEffect(() => {
    const unsub = listenToEmotes(database, roomId, (id, e) => {
      setEmotes((prev) => [...prev, { id, emoji: e.emoji, from: e.from }]);
      setTimeout(() => setEmotes((prev) => prev.filter((x) => x.id !== id)), 2600);
    });
    return unsub;
  }, [database, roomId]);

  const handleEmoji = useCallback(
    (emoji: string) => {
      sendEmote(database, roomId, { from: 'guest', emoji, t: Date.now() });
    },
    [database, roomId]
  );

  // ── odesílání vstupu hostovi (throttled) ──
  const sendCurrentInput = useCallback(() => {
    const pending = pendingActionRef.current;
    pendingActionRef.current = null;
    const msg: PvpInputMessage = {
      move: { x: moveRef.current.x, z: moveRef.current.z },
      sprint: sprintRef.current,
      action: pending ? pending.action : null,
      shotType: pending?.shotType,
      power: pending?.power,
      actionSeq: pending ? ++actionSeqRef.current : actionSeqRef.current,
    };
    publishInput(database, roomId, msg);
  }, [database, roomId]);

  useEffect(() => {
    const interval = setInterval(sendCurrentInput, 90); // ~11×/s -- pohyb; diskrétní akce jedou hned přes pendingActionRef
    return () => clearInterval(interval);
  }, [sendCurrentInput]);

  const triggerAction = useCallback(
    (action: PvpAction, extra?: { power?: number; shotType?: PvpInputMessage['shotType'] }) => {
      pendingActionRef.current = { action, ...extra };
      sendCurrentInput();
    },
    [sendCurrentInput]
  );

  // ── Three.js scéna ──
  useEffect(() => {
    const container = rootRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a2b12);
    scene.fog = new THREE.Fog(0x0a2b12, 60, 140);

    const camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 0.5, 300);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x224411, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(30, 60, 20);
    scene.add(sun);

    // Hřiště -- jednoduchá zelená plocha + obvodová čára + středový kruh
    const pitchGeo = new THREE.PlaneGeometry(PITCH_HX * 2 + 6, PITCH_HZ * 2 + 6);
    const pitchMat = new THREE.MeshStandardMaterial({ color: 0x1f7a2e, roughness: 1 });
    const pitch = new THREE.Mesh(pitchGeo, pitchMat);
    pitch.rotation.x = -Math.PI / 2;
    scene.add(pitch);

    const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });
    const boundary = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-PITCH_HX, 0.02, -PITCH_HZ),
        new THREE.Vector3(PITCH_HX, 0.02, -PITCH_HZ),
        new THREE.Vector3(PITCH_HX, 0.02, PITCH_HZ),
        new THREE.Vector3(-PITCH_HX, 0.02, PITCH_HZ),
      ]),
      lineMat
    );
    scene.add(boundary);
    const circlePts: THREE.Vector3[] = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      circlePts.push(new THREE.Vector3(Math.cos(a) * 6, 0.02, Math.sin(a) * 6));
    }
    scene.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(circlePts), lineMat));

    // Branky -- jednoduché bílé rámy
    function makeGoal(x: number) {
      const g = new THREE.Group();
      const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
      const postGeo = new THREE.CylinderGeometry(0.12, 0.12, 2.4, 8);
      const p1 = new THREE.Mesh(postGeo, postMat); p1.position.set(0, 1.2, -3.6);
      const p2 = new THREE.Mesh(postGeo, postMat); p2.position.set(0, 1.2, 3.6);
      const crossGeo = new THREE.CylinderGeometry(0.1, 0.1, 7.2, 8);
      const bar = new THREE.Mesh(crossGeo, postMat);
      bar.rotation.z = Math.PI / 2; bar.position.set(0, 2.4, 0);
      g.add(p1, p2, bar);
      g.position.x = x;
      return g;
    }
    scene.add(makeGoal(-PITCH_HX));
    scene.add(makeGoal(PITCH_HX));

    // Míč
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 16, 16),
      new THREE.MeshStandardMaterial({ color: 0xffffff })
    );
    ball.position.set(0, 0.35, 0);
    scene.add(ball);

    // Hráči -- fixní role sekvence GK/DEF×4/MID×3/FWD×3 (stejná jako engine.ts grid),
    // stejná pole indexů jako v room.homePlayers / room.awayPlayers a v PvpSnapshot.home/away.
    // createPlayerMesh() potřebuje předem načtený sdílený Mixamo model (loadMixamoAssets()),
    // takže hráče stavíme až po dokončení tohoto (jednorázového, cache-ovaného) loadu.
    let disposed = false;
    let raf = 0;
    let unsubSnapshot = () => {};
    let onResize = () => {};

    loadMixamoAssets().then(() => {
      if (disposed) return;

      const homeMeshes = FIXED_ROLES.map((role, i) =>
        createPlayerMesh({ team: 'H', isGK: i === 0, role, scene, isRef: false, data: { id: 'home' + i }, cosmetics: undefined, awayCosmetics: undefined })
      );
      const awayMeshes = FIXED_ROLES.map((role, i) =>
        createPlayerMesh({ team: 'A', isGK: i === 0, role, scene, isRef: false, data: { id: 'away' + i }, cosmetics: undefined, awayCosmetics: undefined })
      );

      // Cílové (poslední přijaté) a vyhlazované pozice pro plynulou interpolaci mezi snapshoty
      const targets = {
        ball: { x: 0, y: 0.35, z: 0 },
        home: FIXED_ROLES.map(() => ({ x: 0, z: 0, ry: 0 })),
        away: FIXED_ROLES.map(() => ({ x: 0, z: 0, ry: 0 })),
      };

      unsubSnapshot = listenToSnapshot(database, roomId, (snap: PvpSnapshot) => {
        targets.ball.x = snap.ball.x; targets.ball.y = Math.max(0.35, snap.ball.y); targets.ball.z = snap.ball.z;
        snap.home.forEach((p, i) => { if (targets.home[i]) targets.home[i] = p; });
        snap.away.forEach((p, i) => { if (targets.away[i]) targets.away[i] = p; });
        setScore(snap.score);
        setClockLabel(snap.clockLabel || '');
      });

      let last = performance.now();
      const smoothPos = (mesh: THREE.Group, t: { x: number; z: number; ry: number }, k: number) => {
        mesh.position.x += (t.x - mesh.position.x) * k;
        mesh.position.z += (t.z - mesh.position.z) * k;
        let dr = t.ry - mesh.rotation.y;
        dr = Math.atan2(Math.sin(dr), Math.cos(dr));
        mesh.rotation.y += dr * k;
      };

      function animate() {
        raf = requestAnimationFrame(animate);
        const now = performance.now();
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        const k = 1 - Math.exp(-dt * 10); // exponenciální vyhlazení k poslednímu snapshotu

        ball.position.x += (targets.ball.x - ball.position.x) * k;
        ball.position.z += (targets.ball.z - ball.position.z) * k;
        ball.position.y += (targets.ball.y - ball.position.y) * k;

        homeMeshes.forEach((m, i) => { smoothPos(m.group, targets.home[i], k); m.anim?.update(dt); });
        awayMeshes.forEach((m, i) => { smoothPos(m.group, targets.away[i], k); m.anim?.update(dt); });

        // Kamera -- zrcadlený "chase" pohled: guest (tým A) je blízko kamery a útočí od ní pryč
        // (A útočí na -X), takže kamera sedí na +X straně míče a dívá se směrem k -X.
        const bx = ball.position.x, bz = ball.position.z;
        camera.position.set(bx + 22, 15, bz + Math.max(-8, Math.min(8, (bz) * 0.3)) + 6);
        camera.lookAt(bx - 8, 0, bz);

        renderer.render(scene, camera);
      }
      animate();

      onResize = () => {
        if (!container) return;
        camera.aspect = container.clientWidth / container.clientHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(container.clientWidth, container.clientHeight);
      };
      window.addEventListener('resize', onResize);

      // ── vstup: joystick -> world-space vektor odvozený z AKTUÁLNÍ orientace kamery ──
      function joystickToWorld(jx: number, jy: number) {
        const forward = new THREE.Vector3();
        camera.getWorldDirection(forward);
        forward.y = 0; forward.normalize();
        const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
        const world = new THREE.Vector3().addScaledVector(forward, jy).addScaledVector(right, jx);
        return { x: world.x, z: world.z };
      }
      (container as any)._joystickToWorld = joystickToWorld;
    });

    // Statický render, dokud se model nenačte (prázdné hřiště), ať obrazovka nezůstane černá.
    renderer.render(scene, camera);
    camera.position.set(22, 15, 6);
    camera.lookAt(-8, 0, 0);
    renderer.render(scene, camera);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      unsubSnapshot();
      renderer.dispose();
      if (renderer.domElement.parentElement) renderer.domElement.parentElement.removeChild(renderer.domElement);
    };
  }, [database, roomId]);

  // ── touch/mouse joystick handlery (levá polovina obrazovky) ──
  const JOY_R = 46;
  const onJoyStart = (clientX: number, clientY: number) => {
    joyActiveRef.current = true;
    joyOriginRef.current = { x: clientX, y: clientY };
    setJoyKnob({ x: 0, y: 0 });
  };
  const onJoyMove = (clientX: number, clientY: number) => {
    if (!joyActiveRef.current) return;
    let dx = clientX - joyOriginRef.current.x;
    let dy = clientY - joyOriginRef.current.y;
    const len = Math.hypot(dx, dy);
    if (len > JOY_R) { dx = (dx / len) * JOY_R; dy = (dy / len) * JOY_R; }
    setJoyKnob({ x: dx, y: dy });
    const jx = dx / JOY_R, jy = -dy / JOY_R; // screen up = kladné jy
    const toWorld = (rootRef.current as any)?._joystickToWorld;
    const w = toWorld ? toWorld(jx, jy) : { x: jx, z: -jy };
    moveRef.current = w;
  };
  const onJoyEnd = () => {
    joyActiveRef.current = false;
    setJoyKnob(null);
    moveRef.current = { x: 0, z: 0 };
  };

  return (
    <div className="match-3d-root fixed inset-0 z-[1100] bg-[#0a0e14]">
      <div ref={rootRef} className="absolute inset-0" aria-label={t('match.hud.guestMatchTitle')} />

      {/* Skóre / hodiny */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[1200] bg-black/60 rounded-full px-4 py-1.5 flex items-center gap-3 text-white text-sm font-bold">
        <span>{room.homeTeamName}</span>
        <span className="text-lg">{score.home} : {score.away}</span>
        <span>{room.awayTeamName}</span>
        <span className="text-white/60 text-xs ml-1">{clockLabel}</span>
      </div>
      <div className="absolute top-14 left-1/2 -translate-x-1/2 z-[1200] text-white/50 text-[10px]">
        {t('match.hud.playingAsOnline', { name: room.awayTeamName })}
      </div>

      {/* Joystick -- levá spodní čtvrtina */}
      <div
        className="absolute left-0 bottom-0 w-1/2 h-[45vh] z-[1150]"
        style={{ touchAction: 'none' }}
        onMouseDown={(e) => onJoyStart(e.clientX, e.clientY)}
        onMouseMove={(e) => onJoyMove(e.clientX, e.clientY)}
        onMouseUp={onJoyEnd}
        onMouseLeave={onJoyEnd}
        onTouchStart={(e) => { const t = e.touches[0]; onJoyStart(t.clientX, t.clientY); }}
        onTouchMove={(e) => { const t = e.touches[0]; onJoyMove(t.clientX, t.clientY); }}
        onTouchEnd={onJoyEnd}
      >
        {joyKnob && (
          <div
            className="absolute w-[92px] h-[92px] rounded-full border-2 border-white/30 bg-white/10"
            style={{ left: joyOriginRef.current.x - 46, top: joyOriginRef.current.y - 46 }}
          >
            <div
              className="absolute w-[44px] h-[44px] rounded-full bg-white/70"
              style={{ left: 46 - 22 + joyKnob.x, top: 46 - 22 + joyKnob.y }}
            />
          </div>
        )}
      </div>

      {/* Akční tlačítka -- pravá spodní čtvrtina */}
      <div className="absolute right-4 bottom-[4vh] z-[1200] flex flex-col items-end gap-2">
        <div className="flex gap-2">
          <button
            data-noengine="true"
            onClick={() => triggerAction('tackle')}
            className="w-14 h-14 rounded-full bg-red-600/85 border-2 border-red-300/50 text-white font-black text-[10px] active:scale-90"
          >{t('match.hud.tackle')}</button>
          <button
            data-noengine="true"
            onClick={() => triggerAction('pass', { power: 0.5 })}
            className="w-14 h-14 rounded-full bg-blue-600/85 border-2 border-blue-300/50 text-white font-black text-[10px] active:scale-90"
          >{t('match.hud.pass')}</button>
        </div>
        <button
          data-noengine="true"
          onClick={() => triggerAction('shoot', { power: 0.8, shotType: 'standard' })}
          className="w-[70px] h-[70px] rounded-full bg-gradient-to-br from-green-600/90 to-green-800/90 border-4 border-green-400/50 text-white font-black text-[11px] active:scale-90"
        >{t('match.hud.shoot')}</button>
        <button
          data-noengine="true"
          onMouseDown={() => { sprintRef.current = true; }}
          onMouseUp={() => { sprintRef.current = false; }}
          onTouchStart={() => { sprintRef.current = true; }}
          onTouchEnd={() => { sprintRef.current = false; }}
          className="w-14 h-14 rounded-full bg-yellow-600/85 border-2 border-yellow-300/50 text-white font-black text-[9px] active:scale-90"
        >{t('match.hud.sprint')}</button>
      </div>

      {/* Rychlé smajlíky (FC Mobile styl quick-chat) */}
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
            style={{
              left: e.from === 'guest' ? '20%' : '75%',
              bottom: `${18 + (idx % 4) * 8}%`,
              animationDuration: '2.4s',
            }}
          >
            {e.emoji}
          </div>
        ))}
      </div>

      {onExit && (
        <button
          data-noengine="true"
          onClick={onExit}
          className="absolute top-4 right-4 z-[1200] w-9 h-9 rounded-full bg-black/50 text-white/80 text-sm font-bold border border-white/20"
        >✕</button>
      )}
    </div>
  );
}
