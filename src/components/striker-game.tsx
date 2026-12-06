'use client';

import { translatePhrase } from '@/lib/dom-translate';
import type { PlayerData, User, StrikerStats } from '@/lib/definitions';
import { useState, useEffect, useRef } from 'react';
import { Button } from './ui/button';
import { useToast } from '@/hooks/use-toast';
import { Heart } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFirestore } from '@/firebase';
import { doc, runTransaction } from 'firebase/firestore';
import { useAudio } from './audio-provider';
import confetti from 'canvas-confetti';
import { useLanguage } from '@/lib/i18n-context';
import { Stage3D } from './striker-3d';

/**
 * ÚTOČNÍK — přímé kopy. Za míčem je zeď hráčů, brankář v bráně.
 * Prstem táhneš od míče k cíli v bráně; oblouk tahu = zakroucení (ofuk kolem zdi). Náhled letu se ukazuje při tahu.
 */
interface StrikerGameProps {
  playerData: PlayerData;
  user: User;
  onGameEnd: () => void;
  setIsLoading: (loading: boolean) => void;
  mode?: 'classic' | 'targets' | 'lob' | 'curve' | 'practice';
  onFinish?: (score: number) => void;
  /** konec hry hned po dosažení tohoto počtu gólů (Road to Victory) */
  goalTarget?: number;
  /** celkový limit času v sekundách (Road to Victory – terče na čas) */
  totalTime?: number;
}

const ND = 2.2, BR = 0.11, PR = 0.06;   // hloubka sítě, poloměr míče, poloměr tyče
const GOAL_W = 7.32, GOAL_H = 2.44, CAM_H = 1.9, ZC = 8, WALL_Z = 9.15;
let T_FLIGHT = 0.95;            // doba letu míče – závisí na rychlosti nakreslené čáry
let dragStartT = 0;
const KEEPER_REACT = 0.36;       // reakce brankáře (s) po proletění míče zdí
const KEEPER_MOVE = 0.48;       // jak dlouho trvá skok
type Shot = { tx: number; ty: number; curve: number; L: number; D: number };
const traj = (u: number, s: Shot) => ({ x: s.tx * u + s.curve * Math.sin(Math.PI * u), y: s.ty * u + s.L * 4 * u * (1 - u), z: s.D * u });
const gauss = () => { let a = 0, b = 0; while (!a) a = Math.random(); while (!b) b = Math.random(); return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b); };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

type Phase = 'aim' | 'kick' | 'flight' | 'result' | 'over';
type Result = '' | 'goal' | 'save' | 'wall' | 'miss' | 'post';
interface G {
  phase: Phase; kickT?: number; level: number; D: number; gx: number; wallX: number[]; wallH: number; sigma: number;
  shot: Shot | null; t: number; kTarget: number; kStart: number; kT0: number; result: Result; resultT: number; ballFreeze: { x: number; y: number; z: number } | null;
  drag: { x: number; y: number }[] | null; W: number; H: number; wallHit: boolean; phys: any;
  aimT: number; aimLimit: number; wallClock: number; wallAmp: number; wallSpeed: number; saveR: number; overWall: boolean; kJump: boolean;
}

export default function StrikerGame({ playerData, user, onGameEnd, setIsLoading, mode = 'classic', onFinish, goalTarget, totalTime: totalTimeProp }: StrikerGameProps) {
  const totalTime = totalTimeProp ?? (mode === 'targets' ? 20 : undefined);
  const MAXL = mode === 'classic' ? 3 : (mode === 'practice' || mode === 'targets') ? 99 : 5;
  const targetsRef = useRef<{ x: number; y: number }[]>([]);
  const [lives, setLives] = useState(MAXL);
  const [score, setScore] = useState(0);
  const [over, setOver] = useState(false);
  const [resultText, setResultText] = useState('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const uiRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<Stage3D | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const livesRef = useRef(MAXL);
  const scoreRef = useRef(0);
  const kickIdRef = useRef(0);
  const noteRef = useRef('');   // vysvětlení, proč se gól neuznal (lob/ofuk)
  const g = useRef<G>({ phase: 'aim', level: 0, D: 20, gx: 0, wallX: [], wallH: 1.8, sigma: 2, shot: null, t: 0, kTarget: 0, kStart: 0, kT0: 0.5, result: '', resultT: 0, ballFreeze: null, drag: null, W: 800, H: 400, wallHit: false, phys: null, aimT: 0, aimLimit: 0, wallClock: 0, wallAmp: 0, wallSpeed: 1.2, saveR: 0.95, overWall: false, kJump: false });
  const [timeLeft, setTimeLeft] = useState(totalTime || 0);
  const startRef = useRef(0);
  const crowd = useRef<{ x: number; y: number; c: string }[]>([]);
  const rafRef = useRef<number | undefined>(undefined);
  const scoreSaveInProgress = useRef(false);

  const { toast } = useToast();
  const { t, lang } = useLanguage();
  const langRef = useRef(lang); langRef.current = lang;
  const firestore = useFirestore();
  const { playSoundEffect, playAttackerMusic, stopAttackerMusic } = useAudio();

  const newRound = () => {
    const s = g.current;
    const lvl = scoreRef.current;
    s.level = lvl;
    s.D = 17 + Math.random() * (6 + Math.min(lvl, 6));
    const bx = (Math.random() * 2 - 1) * 7;
    s.gx = -bx;
    const n = Math.min(5, 3 + Math.floor(lvl / 4));
    const cx = s.gx * (WALL_Z / s.D);
    s.wallX = Array.from({ length: n }, (_, i) => cx + (i - (n - 1) / 2) * 0.58);
    s.wallH = 1.8 + (lvl > 6 ? 0.12 : 0);
    if (mode === 'lob') { s.wallX = Array.from({ length: 4 }, (_, i) => cx + (i - 1.5) * 0.58); s.wallH = 2.0; }
    if (mode === 'curve') { s.wallX = Array.from({ length: 5 }, (_, i) => cx + (i - 2) * 0.58); s.wallH = 2.05; }
    if (mode === 'targets') { s.wallX = []; targetsRef.current = [-1, 0, 1].map(i => ({ x: s.gx + i * 2.2 + (Math.random() - 0.5) * 0.5, y: 0.55 + Math.random() * 1.5 })); }
    else targetsRef.current = [];
    // obtížnost roste s počtem gólů: 1) limit času na střelu, 2) lepší brankář, 3) pohyblivá zeď
    s.sigma = mode === 'targets' ? 0 : Math.max(0.6, 2.4 - lvl * 0.1);
    s.saveR = 0.82 + Math.min(0.25, lvl * 0.015); // menší kolizní tělo brankáře (dřív 1.15)
    s.aimLimit = mode === 'practice' || mode === 'targets' ? 0 : lvl >= 5 ? Math.max(3.5, 9 - (lvl - 5) * 0.4) : 0;
    s.aimT = 0;
    s.wallAmp = mode !== 'targets' && mode !== 'practice' && lvl >= 9 ? Math.min(1.2, 0.4 + (lvl - 9) * 0.1) : 0;
    s.wallSpeed = 1.1 + Math.min(1.6, Math.max(0, lvl - 6) * 0.12);
    s.shot = null; s.t = 0; s.result = ''; s.ballFreeze = null; s.phys = null; s.drag = null; s.wallHit = false; s.overWall = false; s.kJump = false;
    s.kStart = s.gx; s.kTarget = s.gx;
    s.phase = 'aim';
    setResultText(''); noteRef.current = '';
  };

  useEffect(() => {
    playAttackerMusic();
    // fixní „diváci“ za bránou
    crowd.current = Array.from({ length: 700 }, () => ({ x: Math.random(), y: Math.random(), c: ['#2b3a67', '#7a1f2b', '#d8d8e8', '#1c2a44', '#c9a227', '#3b8a5a'][Math.floor(Math.random() * 6)] }));
    newRound();
    return () => { stopAttackerMusic(); if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finishRound = (res: Result) => {
    const s = g.current;
    s.result = res; s.phase = 'result'; s.resultT = 0;
    if (res === 'goal') {
      // bonusy: velká křivka (až +2) a roh pod víko (+1), celkem max +3
      let bonus = 0; let label = '';
      if (s.shot) {
        const c = Math.abs(s.shot.curve);
        const corner = s.shot.ty >= 1.9 && Math.abs(s.shot.tx - s.gx) >= 2.9 && mode !== 'targets';
        const cb = c >= 2.3 ? 2 : c >= 1.9 ? 1 : 0;
        bonus = Math.min(3, cb + (corner ? 1 : 0));
        label = bonus >= 3 ? 'WORLD CLASS! +3' : cb ? `BRILLIANT! +${bonus}` : corner ? 'TOP CORNER! +1' : '';
      }
      scoreRef.current += 1 + bonus; setScore(scoreRef.current);
      playSoundEffect('catch');
      setResultText(label || t('match.arcade.goal'));
    } else {
      if (mode !== 'practice' && mode !== 'targets') { livesRef.current -= 1; setLives(livesRef.current); }
      if (res === 'save') { playSoundEffect('crowd'); setResultText('ZACHRÁNĚNO'); }
      else if (res === 'wall') setResultText('ZEĎ');
      else if (res === 'post') setResultText('TYČ!');
      else setResultText('MIMO');
    }
  };

  const shoot = (pts: { x: number; y: number }[]) => {
    const s = g.current;
    const { W, H } = s; const F = W * 0.95, HOR = H * 0.36;
    const p0 = pts[0], p1 = pts[pts.length - 1];
    const dx = p1.x - p0.x, dy = p1.y - p0.y; const len = Math.hypot(dx, dy);
    if (len < H * 0.12 || dy > 0) return;
    let devMax = 0;
    for (const p of pts) { const dev = ((p.x - p0.x) * dy - (p.y - p0.y) * dx) / len; if (Math.abs(dev) > Math.abs(devMax)) devMax = dev; }
    const curve = clamp(-devMax / (W * 0.2), -1, 1) * 2.5;
    const tx = (p1.x - W / 2) * (s.D + ZC) / F;
    const ty = clamp(CAM_H - (p1.y - HOR) * (s.D + ZC) / F, 0.1, 2.9);
    s.shot = { tx, ty, curve, L: 0.3 + ty * 0.7, D: s.D };
    // rychlejší tah prstu = rychlejší střela
    const dur = Math.max(60, performance.now() - dragStartT) / 1000;
    const vSwipe = (len / H) / dur;
    T_FLIGHT = clamp(1.25 - 0.3 * vSwipe, 0.58, 1.25);
    s.kStart = s.gx;
    // brankář NEVÍ kam střela míří: začne reagovat až po proletění zdí a odhadne cíl z tehdejšího směru míče (zatáčející střela ho splete)
    s.kT0 = (WALL_Z / s.shot!.D) * T_FLIGHT + KEEPER_REACT;
    {
      const sh = s.shot!; const ur = clamp(s.kT0 / T_FLIGHT, 0, 0.95);
      const a = traj(ur, sh), b = traj(Math.min(1, ur + 0.03), sh);
      const vx = (b.x - a.x) / 0.03; const pred = a.x + vx * (1 - ur);
      // brankář se zcela upne na směr, který vidí v okamžiku reakce → zatočená střela ho splete (jde tam, kam to vypadá, a míč se pak stočí jinam)
      { const yA = traj(ur, sh).y, yB = traj(Math.min(1, ur + 0.03), sh).y; const seenY = yA + ((yB - yA) / 0.03) * (1 - ur); s.kJump = seenY > 1.55; }   // brankář vyskočí, jen když VIDÍ vysoký míč (může se splést)
      s.kTarget = clamp(pred * 0.98 + s.gx * 0.02 + gauss() * s.sigma * 0.35, s.gx - 4.2, s.gx + 4.2);
    }
    s.t = 0; s.phase = 'kick'; s.kickT = 0; s.drag = null; kickIdRef.current += 1;
  };

  // hlavní smyčka
  useEffect(() => {
    const cv = canvasRef.current, wrap = wrapRef.current;
    if (!cv || !wrap) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    const uc = uiRef.current; if (!uc) return;
    const u = uc.getContext('2d'); if (!u) return;
    const stage = new Stage3D(CAM_H, ZC, (playerData as any)?.cosmetics); stageRef.current = stage;
    stage.canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none';
    wrap.insertBefore(stage.canvas, uc);
    stage.init(5).catch(e => console.error('[striker3d]', e));
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = wrap.clientWidth, h = wrap.clientHeight;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      uc.width = Math.round(w * dpr); uc.height = Math.round(h * dpr); uc.style.width = w + 'px'; uc.style.height = h + 'px'; u.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.current.W = w; g.current.H = h;
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(wrap);
    let last = performance.now();

    const wOff = () => { const s = g.current; return s.wallAmp ? Math.sin(s.wallClock * s.wallSpeed) * s.wallAmp : 0; };
    const proj = (x: number, y: number, z: number) => {
      const { W, H } = g.current; const F = W * 0.95, HOR = H * 0.36; const k = F / (z + ZC);
      return { sx: W / 2 + x * k, sy: HOR + (CAM_H - y) * k, k };
    };
    const person = (x: number, z: number, shirt: string, shorts: string, hOverride = 1.82, rot = 0, lift = 0) => {
      const b = proj(x, lift, z); const k = b.k;
      ctx.save(); ctx.translate(b.sx, b.sy); ctx.rotate(rot);
      ctx.fillStyle = '#1b1b24'; ctx.fillRect(-0.2 * k, -0.9 * k, 0.16 * k, 0.9 * k); ctx.fillRect(0.04 * k, -0.9 * k, 0.16 * k, 0.9 * k);
      ctx.fillStyle = shorts; ctx.fillRect(-0.22 * k, -1.0 * k, 0.44 * k, 0.28 * k);
      ctx.fillStyle = shirt; ctx.fillRect(-0.26 * k, -1.5 * k, 0.52 * k, 0.6 * k);
      ctx.fillRect(-0.36 * k, -1.48 * k, 0.1 * k, 0.5 * k); ctx.fillRect(0.26 * k, -1.48 * k, 0.1 * k, 0.5 * k);
      ctx.fillStyle = '#e0ac82'; ctx.beginPath(); ctx.arc(0, -(hOverride - 0.14) * k, 0.14 * k, 0, 7); ctx.fill();
      ctx.fillStyle = '#2a1a10'; ctx.beginPath(); ctx.arc(0, -(hOverride - 0.17) * k, 0.14 * k, Math.PI, 0); ctx.fill();
      ctx.restore();
    };
    const ball = (x: number, y: number, z: number) => {
      const p = proj(x, y, z); const r = Math.max(2.5, 0.12 * p.k);
      const sh = proj(x, 0, z);
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(sh.sx, sh.sy, r * 0.9, r * 0.3, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p.sx, p.sy, r, 0, 7); ctx.fill();
      ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(1, r * 0.08); ctx.stroke();
      ctx.fillStyle = '#15181f'; ctx.beginPath();
      for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * 1.2566; const px = p.sx + Math.cos(a) * r * 0.42, py = p.sy + Math.sin(a) * r * 0.42; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
      ctx.fill();
    };

    const drawUI = () => {
      const s = g.current; const { W, H } = s; const F = W * 0.95, HOR = H * 0.36;
      u.clearRect(0, 0, W, H);
      // aim — stopa tahu + náhled
      if (s.phase === 'aim' && s.drag && s.drag.length > 1) {
        const pts = s.drag; const p0 = pts[0], p1 = pts[pts.length - 1];
        u.strokeStyle = 'rgba(255,255,255,.7)'; u.lineWidth = 3; u.beginPath(); u.moveTo(pts[0].x, pts[0].y); pts.forEach(p => u.lineTo(p.x, p.y)); u.stroke();
        const dx = p1.x - p0.x, dy = p1.y - p0.y, len = Math.hypot(dx, dy) || 1;
        let devMax = 0; for (const p of pts) { const dev = ((p.x - p0.x) * dy - (p.y - p0.y) * dx) / len; if (Math.abs(dev) > Math.abs(devMax)) devMax = dev; }
        const curve = clamp(-devMax / (W * 0.2), -1, 1) * 2.5;
        const tx = (p1.x - W / 2) * (s.D + ZC) / F; const ty = clamp(CAM_H - (p1.y - HOR) * (s.D + ZC) / F, 0.1, 2.9);
        const prev: Shot = { tx, ty, curve, L: 0.3 + ty * 0.7, D: s.D };
        for (let i = 1; i <= 26; i++) { const uu = i / 26; const q = traj(uu, prev); const pp = proj(q.x, q.y, q.z); u.fillStyle = `rgba(255,226,122,${0.9 - uu * 0.4})`; u.beginPath(); u.arc(pp.sx, pp.sy, Math.max(2, 0.07 * pp.k), 0, 7); u.fill(); }
        u.strokeStyle = '#ff3b4d'; u.lineWidth = 3; u.beginPath(); u.arc(p1.x, p1.y, 14, 0, 7); u.stroke(); u.beginPath(); u.arc(p1.x, p1.y, 4, 0, 7); u.fillStyle = '#ff3b4d'; u.fill();
      }
      // limit času na střelu
      if (s.phase === 'aim' && s.aimLimit > 0) {
        const f = clamp(1 - s.aimT / s.aimLimit, 0, 1);
        u.fillStyle = 'rgba(0,0,0,.45)'; u.fillRect(W * 0.3, H * 0.1, W * 0.4, 8);
        u.fillStyle = f > 0.35 ? '#37e88a' : '#ff5468'; u.fillRect(W * 0.3, H * 0.1, W * 0.4 * f, 8);
      }
      // výsledek
      if (s.phase === 'result') {
        const txt0 = s.result === 'goal' ? t('match.arcade.goal') : s.result === 'save' ? 'ZACHRÁNĚNO' : s.result === 'wall' ? 'ZEĎ' : s.result === 'post' ? 'TYČ!' : 'MIMO';
        const txt = translatePhrase(txt0, langRef.current) ?? txt0;
        u.font = `900 ${Math.round(H * 0.14)}px sans-serif`; u.textAlign = 'center'; u.lineWidth = 8; u.strokeStyle = 'rgba(0,0,0,.6)';
        u.strokeText(txt, W / 2, H * 0.5); u.fillStyle = s.result === 'goal' ? '#37e88a' : '#ff5468'; u.fillText(txt, W / 2, H * 0.5);
        if (noteRef.current && s.result !== 'goal') { const nt = translatePhrase(noteRef.current, langRef.current) ?? noteRef.current; u.font = `800 ${Math.round(H * 0.045)}px sans-serif`; u.lineWidth = 5; u.strokeStyle = 'rgba(0,0,0,.7)'; u.strokeText(nt, W / 2, H * 0.58); u.fillStyle = '#ffe27a'; u.fillText(nt, W / 2, H * 0.58); }
      }
    };
    const draw = () => {
      const ready3d = !!stageRef.current?.ready;
      const s = g.current; const { W, H } = s; const F = W * 0.95, HOR = H * 0.36;
      // obloha + tribuny
      const sky = ctx.createLinearGradient(0, 0, 0, HOR); sky.addColorStop(0, '#0a1230'); sky.addColorStop(1, '#1b2c58');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, HOR);
      for (const d of crowd.current) { ctx.fillStyle = d.c; ctx.fillRect(d.x * W, HOR * 0.2 + d.y * HOR * 0.8, 3, 3); }
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, HOR * 0.88, W, HOR * 0.12);
      // trávník — pruhy (nejdřív celý podklad, aby po předchozích kolech nezůstávaly „duchové“ bran)
      ctx.fillStyle = '#1f7a38'; ctx.fillRect(0, HOR, W, H - HOR);
      for (let k = 0; k < 20; k++) {
        const z0 = -7.9 + k * 3.2, z1 = z0 + 3.2;
        const y0 = HOR + CAM_H * F / (z1 + ZC), y1 = HOR + CAM_H * F / (z0 + ZC);
        ctx.fillStyle = k % 2 ? '#1f7a38' : '#25893f'; ctx.fillRect(0, y0, W, Math.min(H, y1) - y0 + 1);
      }
      // čára brány
      const gl = proj(0, 0, s.D);
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(0, gl.sy - 1, W, Math.max(2, gl.k * 0.12));
      // brána + síť
      const sc = gl.k, L = W / 2 + (s.gx - GOAL_W / 2) * sc, R = W / 2 + (s.gx + GOAL_W / 2) * sc, top = HOR + (CAM_H - GOAL_H) * sc, bot = gl.sy;
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(L, top, R - L, bot - top);
      ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1;
      for (let i = 1; i < 14; i++) { const x = L + (R - L) * i / 14; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bot); ctx.stroke(); }
      for (let i = 1; i < 8; i++) { const y = top + (bot - top) * i / 8; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke(); }
      for (const tg of targetsRef.current) {
        const tp = proj(tg.x, tg.y, s.D);
        [0.55, 0.36, 0.17].forEach((rr, i) => { ctx.fillStyle = i % 2 ? '#fff' : '#e8243c'; ctx.beginPath(); ctx.arc(tp.sx, tp.sy, rr * tp.k, 0, 7); ctx.fill(); });
      }
      // brankář
      const kt = s.phase === 'flight' || s.phase === 'result' ? clamp((s.t - s.kT0) / KEEPER_MOVE, 0, 1) : 0;
      const ke = 1 - Math.pow(1 - kt, 3);
      const kx = s.kStart + (s.kTarget - s.kStart) * ke;
      if (!ready3d && mode !== 'targets') person(kx, s.D, '#f2c200', '#222', 1.88, (s.kTarget - s.kStart) * ke * 0.09, 0);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(3, sc * 0.11); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(L, bot); ctx.lineTo(L, top); ctx.lineTo(R, top); ctx.lineTo(R, bot); ctx.stroke();
      // zeď
      if (!ready3d) s.wallX.forEach((wx, i) => person(wx + wOff(), WALL_Z, i % 2 ? '#c8102e' : '#d6213d', '#f4f4f4', s.wallH + 0.02, 0, 0));
      // míč
      const sh = s.shot;
      if (ready3d) { /* míč kreslí 3D vrstva */ }
      else if (s.phase === 'aim' || s.phase === 'kick' || !sh) { ball(0, 0.0, 0); }
      else {
        let bp = s.phys || traj(clamp(s.t / T_FLIGHT, 0, 1), sh);
        ball(bp.x, Math.max(0, bp.y), bp.z);
      }
    };

    const keeperXNow = () => { const s = g.current; const kt = clamp((s.t - s.kT0) / KEEPER_MOVE, 0, 1); return s.kStart + (s.kTarget - s.kStart) * (1 - Math.pow(1 - kt, 3)); };
    const startPhys = (u: number, deflect: boolean, hold: boolean) => {
      const s = g.current; const sh = s.shot!; const p = traj(u, sh);
      const b: any = { x: p.x, y: Math.max(BR, p.y), z: p.z,
        vx: (sh.tx + sh.curve * Math.PI * Math.cos(Math.PI * u)) / T_FLIGHT, vy: (sh.ty + sh.L * 4 * (1 - 2 * u)) / T_FLIGHT, vz: sh.D / T_FLIGHT,
        hit: false, crossed: deflect, t: 0, net: { amp: 0, x: 0, y: 0, wob: 0 }, hold: null };
      if (deflect) { b.vz = -Math.abs(b.vz) * 0.25; b.vx = b.vx * 0.4 + (Math.random() - 0.5) * 3; b.vy = Math.abs(b.vy) * 0.3 + 1.2; b.z -= 0.15; }
      if (hold) b.hold = { t: 0, fx: b.x, fy: b.y, fz: b.z, ex: sh.tx, ey: sh.ty };
      s.phys = b;
    };
    const stepPhys = (dt: number) => {
      const s = g.current; const b = s.phys; if (!b) return;
      b.t += dt;
      b.net.wob += dt; b.net.amp *= Math.exp(-2.2 * dt);
      if (b.hold) {
        b.hold.t += dt; const k = clamp(b.hold.t / 0.12, 0, 1); const kx = keeperXNow();
        const hx = kx + clamp(b.hold.ex - kx, -0.45, 0.45), hy = clamp(b.hold.ey, 0.5, 1.9), hz = s.D - 0.3;
        b.x = b.hold.fx + (hx - b.hold.fx) * k; b.y = b.hold.fy + (hy - b.hold.fy) * k; b.z = b.hold.fz + (hz - b.hold.fz) * k;
        if (b.hold.t >= 0.1 && s.phase === 'flight') finishRound('save');
        return;
      }
      const D = s.D, gx = s.gx, hw = GOAL_W / 2;
      const n = Math.max(1, Math.ceil(dt / 0.004)); const h = dt / n;
      for (let i = 0; i < n; i++) {
        b.vy -= 9.8 * h; const air = 1 - 0.08 * h; b.vx *= air; b.vz *= air;
        b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
        const inNet = b.z > D + 0.2;
        if (b.y < BR) {
          b.y = BR; if (b.vy < 0) { b.vy = -b.vy * 0.55; if (Math.abs(b.vy) < 0.9) b.vy = 0; }
          const f = Math.max(0, 1 - (inNet ? 3 : 1.3) * h); b.vx *= f; b.vz *= f;
        }
        // tyče a břevno (válce) – odraz jako v realitě
        const bounce = (nx: number, ny: number, nz: number, d: number, cx: number, cy: number, cz: number) => {
          const vn = b.vx * nx + b.vy * ny + b.vz * nz;
          if (vn < 0) { b.vx -= 1.7 * vn * nx; b.vy -= 1.7 * vn * ny; b.vz -= 1.7 * vn * nz; if (!b.hit) { b.hit = true; playSoundEffect('kick'); } }
          b.x = cx + nx * (BR + PR); b.y = cy + ny * (BR + PR); b.z = cz + nz * (BR + PR);
        };
        for (const px of [gx - hw, gx + hw]) {
          if (b.y < GOAL_H + PR) {
            const dx = b.x - px, dz = b.z - D, d = Math.hypot(dx, dz);
            if (d < BR + PR && d > 1e-6) bounce(dx / d, 0, dz / d, d, px, b.y, D);
          }
        }
        if (Math.abs(b.x - gx) < hw) {
          const dy = b.y - GOAL_H, dz = b.z - D, d = Math.hypot(dy, dz);
          if (d < BR + PR && d > 1e-6) bounce(0, dy / d, dz / d, d, b.x, GOAL_H, D);
        }
        // síť (pružina s tlumením): záda, boky, strop
        if (inNet && Math.abs(b.x - gx) < hw + 0.2) {
          const zn = D + ND - 0.15;
          if (b.z > zn) { const pen = b.z - zn; b.vz -= pen * 220 * h; b.vz *= 1 - 10 * h; if (pen + 0.06 > b.net.amp) { b.net.amp = pen + 0.06; b.net.x = b.x - gx; b.net.y = b.y; b.net.wob = 0; } }
          const lim = hw - 0.12, ax = Math.abs(b.x - gx);
          if (ax > lim) { const sg = Math.sign(b.x - gx), pen = ax - lim; b.vx -= sg * pen * 220 * h; b.vx *= 1 - 8 * h; }
          if (b.y > GOAL_H - 0.15) { const pen = b.y - (GOAL_H - 0.15); b.vy -= pen * 220 * h; b.vy *= 1 - 8 * h; }
        }
        if (s.phase === 'flight') {
          if (!b.crossed && b.z >= D) {
            b.crossed = true;
            const inside = Math.abs(b.x - gx) < hw && b.y < GOAL_H;
            if (!inside) finishRound(b.hit ? 'post' : 'miss');
            else if (mode === 'targets') finishRound(targetsRef.current.some(tg => Math.hypot(tg.x - b.x, tg.y - b.y) < 0.55) ? 'goal' : 'miss');
            else if (mode === 'lob' && !s.overWall) { finishRound('miss'); noteRef.current = 'Neplatí: musí to být lob PŘES zeď'; setResultText(noteRef.current); }
            else if (mode === 'curve' && s.shot && (Math.abs(s.shot.curve) < 1.0 || s.overWall)) { finishRound('miss'); noteRef.current = s.overWall ? 'Neplatí: musí to být ofuk KOLEM zdi, ne lob' : 'Neplatí: míč musí být zakroucený kolem zdi'; setResultText(noteRef.current); }
            else finishRound('goal');
          } else if (!b.crossed && b.hit && b.vz < 0 && b.z < D - 1.2) finishRound('post');
          else if (!b.crossed && b.t > (b.hit ? 2.2 : 1.2)) finishRound(b.hit ? 'post' : 'miss');
        }
      }
    };
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const s = g.current;
      s.wallClock += dt;
      if (s.phase === 'aim' && s.aimLimit > 0) { s.aimT += dt; if (s.aimT >= s.aimLimit) { s.drag = null; s.shot = null; s.t = 0; s.ballFreeze = null; finishRound('miss'); setResultText('ČAS!'); } }
      if (totalTime && s.phase !== 'over' && !over) {
        if (!startRef.current) startRef.current = now;
        const left = Math.max(0, totalTime - (now - startRef.current) / 1000);
        setTimeLeft(prev => (Math.ceil(prev) !== Math.ceil(left) ? left : prev));
        if (left <= 0 && s.phase !== 'result') { s.phase = 'over'; setOver(true); }
      }
      if (s.phase === 'kick') {
        s.kickT = (s.kickT || 0) + dt;
        if (s.kickT >= 0.42) { s.phase = 'flight'; s.t = 0; playSoundEffect('kick'); }
      }
      if (s.phase === 'flight' && s.shot && !s.phys) {
        s.t += dt; const u = s.t / T_FLIGHT; const sh = s.shot;
        if (!s.wallHit && u >= WALL_Z / sh.D) {
          const p = traj(WALL_Z / sh.D, sh);
          s.wallHit = true; s.overWall = p.y >= s.wallH + 0.05;
          if (p.y < s.wallH + 0.05 && s.wallX.some(wx => Math.abs(p.x - (wx + wOff())) < 0.4)) { startPhys(WALL_Z / sh.D, true, false); playSoundEffect('kick'); finishRound('wall'); }
        }
        if (s.phase === 'flight' && !s.phys && u >= 1 - 0.55 / sh.D) {
          const inGoal = Math.abs(sh.tx - s.gx) <= GOAL_W / 2 - 0.1 && sh.ty <= GOAL_H - 0.1;
          const canSave = mode !== 'targets' && !(mode === 'curve' && Math.abs(sh.curve) < 1.0) && inGoal
            && Math.abs(sh.tx - (s.kStart + (s.kTarget - s.kStart) * (1 - Math.pow(1 - clamp((s.t - s.kT0) / KEEPER_MOVE, 0, 1), 3)))) < (s.kJump ? s.saveR - 0.1 : s.saveR + (sh.ty < 1 ? 0.15 : 0))
            && (s.kJump ? sh.ty >= 0.85 : sh.ty <= 2.0); // kolizní tělo skáče s ním: ve výskoku míč pod ním propadne, na zemi mu míč nad hlavou proletí
          startPhys(1 - 0.55 / sh.D, false, canSave);
        }
      } else if (s.phase === 'flight') { s.t += dt;
      } else if (s.phase === 'result') {
        s.resultT += dt; s.t += dt;
        if (s.resultT > (mode === 'targets' ? 0.55 : s.result === 'goal' ? 2.1 : 1.6)) {
          if (livesRef.current <= 0 || (goalTarget && scoreRef.current >= goalTarget)) { s.phase = 'over'; setOver(true); } else newRound();
        }
      }
      if (s.phys && s.phase !== 'aim' && s.phase !== 'kick') stepPhys(dt);
      draw(); drawUI();
      const st = stageRef.current;
      if (st && st.ready) {
        const sh2 = s.shot; const kt2 = s.phase === 'flight' || s.phase === 'result' ? clamp((s.t - 0.12) / 0.5, 0, 1) : 0;
        const ke2 = 1 - Math.pow(1 - kt2, 3); const dxk = (s.kTarget - s.kStart) * ke2;
        const bp = (s.phase === 'aim' || s.phase === 'kick' || !sh2) ? { x: 0, y: 0.11, z: 0 } : (s.phys || traj(clamp(s.t / T_FLIGHT, 0, 1), sh2));
        st.update(dt, { W: s.W, H: s.H, F: s.W * 0.95, HOR: s.H * 0.36, wallX: s.wallX.map(x => x + wOff()), wallZ: WALL_Z, wallH: s.wallH, goalZ: s.D, goalX: s.gx, net: s.phys ? s.phys.net : null,
          hideKeeper: mode === 'targets', keeperX: s.kStart + dxk, keeperLean: clamp(dxk * 0.28, -1.2, 1.2) * Math.sin(Math.PI * Math.min(1, kt2)) * (s.phase === 'result' ? Math.max(0, 1 - (s.resultT || 0) * 2) : 1), keeperLift: (Math.min(0.3, Math.abs(dxk) * 0.07) + (s.phys && s.phys.hold ? clamp(s.phys.hold.ey - 0.6, 0, 1.2) * 0.35 : 0) + (s.kJump ? 0.75 : 0)) * Math.sin(Math.PI * Math.min(1, kt2)),
          keeperAct: (s.phys && s.phys.hold) || (s.phase === 'result' && s.result === 'save') ? (Math.abs(s.kTarget - s.kStart) > 0.6 ? (s.kTarget > s.kStart ? 'dive' : 'dive2') : 'catch') : ((s.phase === 'flight' || s.phase === 'result') && s.t >= s.kT0 - 0.04 && Math.abs(s.kTarget - s.kStart) > 0.6 ? (s.kTarget > s.kStart ? 'dive' : 'dive2') : ''),
          ball: bp, ballSpin: (s.phase === 'aim' || s.phase === 'kick') ? 0 : s.t, kickId: kickIdRef.current });
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => { ro.disconnect(); if (rafRef.current) cancelAnimationFrame(rafRef.current); stage.dispose(); stageRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pos = (e: React.PointerEvent) => { const r = uiRef.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const onDown = (e: React.PointerEvent) => { if (g.current.phase !== 'aim') return; (e.target as Element).setPointerCapture?.(e.pointerId); g.current.drag = [pos(e)]; dragStartT = performance.now(); };
  const onMove = (e: React.PointerEvent) => { const d = g.current.drag; if (d && g.current.phase === 'aim') d.push(pos(e)); };
  const onUp = () => { const d = g.current.drag; if (d && g.current.phase === 'aim') { if (d.length > 1) shoot(d); g.current.drag = null; } };

  const resetGame = () => {
    livesRef.current = MAXL; scoreRef.current = 0; setLives(MAXL); setScore(0); setOver(false); scoreSaveInProgress.current = false; newRound(); playAttackerMusic();
  };

  // uložení skóre
  useEffect(() => {
    if (!over || !firestore || !user || scoreSaveInProgress.current) return;
    scoreSaveInProgress.current = true;
    const finalScore = scoreRef.current;
    if (onFinish) { onFinish(finalScore); return; }
    const playerDocRef = doc(firestore, 'users', user.id);
    runTransaction(firestore, async (transaction) => {
      const playerDoc = await transaction.get(playerDocRef);
      if (!playerDoc.exists()) throw "Player document not found";
      const oldData = playerDoc.data() as PlayerData;
      const old = oldData.stats?.strikerStats || { highestScore: 0, totalGoals: 0, gamesPlayed: 0 };
      const newStats: StrikerStats = { highestScore: Math.max(old.highestScore, finalScore), totalGoals: (old.totalGoals || 0) + finalScore, gamesPlayed: (old.gamesPlayed || 0) + 1 };
      transaction.update(playerDocRef, { stats: { ...oldData.stats, strikerStats: newStats } });
    }).then(() => {
      toast({ title: t('match.arcade.gameOverTitle'), description: t('match.arcade.yourScoreGoals', { score: finalScore }) });
      if (finalScore > (playerData.stats?.strikerStats?.highestScore || 0)) confetti({ particleCount: 150, spread: 70, origin: { y: 0.6 }, colors: ['#22c55e', '#ffffff', '#fbbf24'] });
    }).catch(err => {
      console.error('Failed to save striker stats', err);
      toast({ variant: 'destructive', title: t('match.arcade.savingErrorTitle'), description: t('match.arcade.failedToSaveScore') });
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over]);

  return (
    <div className="fixed inset-0 z-40 bg-[#0a1230] text-white overflow-hidden select-none">
      <div ref={wrapRef} className="absolute inset-0">
        <canvas ref={canvasRef} className="absolute left-0 top-0 block" />
        <canvas ref={uiRef} className="absolute left-0 top-0 block touch-none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
      </div>
      <div className="absolute top-0 inset-x-0 px-3 py-2 flex justify-between items-center bg-gradient-to-b from-black/70 to-transparent pointer-events-none">
        <button className="pointer-events-auto w-9 h-9 rounded-full bg-black/50 text-xl" onClick={onGameEnd}>‹</button>
        <div className="flex flex-col items-center">
          <div className="fc-title text-[3.6vh]">{t('match.arcade.scoreLabel', { score })}</div>
          {(goalTarget || totalTime) ? <div className="fc-head text-[2.2vh] text-[#ffe27a]">{goalTarget ? `CÍL ${score}/${goalTarget}` : ''}{goalTarget && totalTime ? ' · ' : ''}{totalTime ? `${Math.ceil(timeLeft)} s` : ''}</div> : null}
        </div>
        <div className="flex items-center gap-1.5">
          {mode === 'practice' ? <span className="text-sm text-white/70">TRÉNINK</span> : mode === 'targets' ? <span className="fc-head text-[2.6vh] text-[#ffe27a]">20 s</span> : Array.from({ length: MAXL }).map((_, i) => <Heart key={i} className={cn('h-6 w-6', i < lives ? 'text-red-500 fill-current' : 'text-white/30')} />)}
        </div>
      </div>
      {!over && <div className="absolute bottom-3 inset-x-0 text-center text-[2vh] text-white/80 pointer-events-none px-6">{mode === 'targets' ? 'Trefuj co nejvíc červených terčů za 20 sekund.' : mode === 'lob' ? 'Vysoká zeď: pošli míč obloukem NAD ni a pod břevno. Gól kolem zdi se neuznává.' : mode === 'curve' ? 'Zeď pokrývá střed: míč musí obletět zeď zakroucený (zakřiv tah). Lob přes zeď se neuznává.' : mode === 'practice' ? 'Volný trénink: střílej bez omezení.' : 'Táhni prstem od míče k místu v bráně. Zakřiv tah a míč obletí zeď. Nízké střely zeď zastaví, vysoké ji přeletí.'}</div>}
      {over && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 z-30 animate-in fade-in">
          <div className="text-center">
            <h2 className="fc-title text-[9vh]">{t('match.arcade.gameOverHeading')}</h2>
            <p className="text-3xl mt-2">{t('match.arcade.yourScoreSimple', { score })}</p>
            <div className="flex gap-4 mt-6 justify-center">
              <Button className="btn-game" onClick={resetGame}>{t('match.arcade.playAgain')}</Button>
              <Button variant="secondary" className="btn-game" onClick={onGameEnd}>{t('match.arcade.home')}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
