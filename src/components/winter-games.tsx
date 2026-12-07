'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { hapticLight, hapticMedium } from '@/lib/haptics';
import { uiSuccess, uiError } from '@/lib/ui-sounds';

/** Zimní hry: Penalty Showdown, Sáňky (sběr dárků), Zimní pexeso, Fotbalový kvíz. Odměna = ❄ (vyplácí rodič). */
const KEY = 'fc_winter_games_v2';
const DAILY = 3;
const today = () => new Date().toISOString().slice(0, 10);
type Store = { day: string; plays: Record<string, number>; best: Record<string, number> };
const load = (): Store => { try { const s = JSON.parse(localStorage.getItem(KEY) || ''); if (s?.day === today()) return s; return { day: today(), plays: {}, best: s?.best || {} }; } catch { return { day: today(), plays: {}, best: {} }; } };
const save = (s: Store) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* */ } };

type Done = (flakes: number, score: number, label: string) => void;
const Panel = ({ title, onExit, children, right }: { title: string; onExit: () => void; children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="rounded-[0.8vh] border border-white/25 bg-black/45 p-[1.4vh]">
    <div className="mb-[1vh] flex items-center gap-[1.4vh]">
      <button onClick={onExit} className="h-[5vh] w-[5vh] rounded-full bg-white/15 text-[3vh] leading-none">‹</button>
      <div className="fc-head text-[2.6vh]">{title}</div>
      <div className="ml-auto fc-head text-[2.2vh] text-[#ffe27a]">{right}</div>
    </div>
    {children}
  </div>
);
const End = ({ flakes, text, onClose }: { flakes: number; text: string; onClose: () => void }) => (
  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-[1vh] bg-black/65">
    <div className="fc-title text-[4.4vh]">KONEC HRY</div>
    <div className="fc-head text-[2.6vh]">{text}</div>
    <div className="fc-head text-[3.4vh] text-[#19e08a]">+{flakes} ❄</div>
    <button onClick={onClose} className="mt-[1vh] h-[6vh] bg-[#19e08a] px-[4vh] fc-head text-[2.4vh] text-black">POKRAČOVAT</button>
  </div>
);

/* ---------------- Penalty Showdown ---------------- */
function Penalty({ done, exit }: { done: Done; exit: () => void }) {
  const [shot, setShot] = useState(0);
  const [zone, setZone] = useState<number | null>(null);
  const [power, setPower] = useState(0);
  const [stage, setStage] = useState<'aim' | 'power' | 'res'>('aim');
  const [res, setRes] = useState<{ ok: boolean; t: string; keeper: number } | null>(null);
  const [goals, setGoals] = useState(0);
  const [fin, setFin] = useState<null | { f: number }>(null);
  const raf = useRef(0); const t0 = useRef(0);
  useEffect(() => {
    if (stage !== 'power') return;
    t0.current = performance.now();
    const loop = (t: number) => { const p = ((t - t0.current) / 700) % 2; setPower(p < 1 ? p : 2 - p); raf.current = requestAnimationFrame(loop); };
    raf.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf.current);
  }, [stage]);
  const shoot = () => {
    cancelAnimationFrame(raf.current); hapticMedium();
    const z = zone ?? 0; const keeper = Math.floor(Math.random() * 6);
    let ok = true, t = 'GÓL!';
    if (power < 0.45) { ok = false; t = 'Slabá střela — chyceno'; }
    else if (power > 0.93) { ok = false; t = 'Přes břevno!'; }
    else if (keeper === z && power < 0.8) { ok = false; t = 'Brankář chytil!'; }
    setRes({ ok, t, keeper }); setStage('res');
    if (ok) { setGoals(g => g + 1); uiSuccess(); } else uiError();
    setTimeout(() => {
      if (shot >= 4) { const g = goals + (ok ? 1 : 0); setFin({ f: g * 45 + (g === 5 ? 75 : 0) }); }
      else { setShot(s => s + 1); setZone(null); setRes(null); setStage('aim'); }
    }, 1300);
  };
  const cell = (i: number) => {
    const x = (i % 3), y = Math.floor(i / 3);
    return { left: `${6 + x * 31}%`, top: `${12 + y * 38}%` };
  };
  return (
    <Panel title="PENALTY SHOWDOWN" onExit={exit} right={`${goals} gólů · střela ${Math.min(5, shot + 1)}/5`}>
      <div className="relative h-[44vh] overflow-hidden rounded-[0.8vh] border border-white/30" style={{ background: 'linear-gradient(180deg,#13305a 0%,#13305a 40%,#1d6b34 40%,#0f4a22 100%)' }}>
        <div className="absolute left-[14%] right-[14%] top-[8%] h-[46%] border-[0.6vh] border-b-0 border-white/85" style={{ background: 'repeating-linear-gradient(90deg,#ffffff14 0 2%,transparent 2% 4%)' }}>
          {Array.from({ length: 6 }).map((_, i) => (
            <button key={i} disabled={stage !== 'aim'} onClick={() => { setZone(i); setStage('power'); hapticLight(); }} className="absolute h-[40%] w-[29%] rounded-[0.6vh] border-2 border-dashed" style={{ ...cell(i), borderColor: zone === i ? '#19e08a' : '#ffffff55', background: zone === i ? '#19e08a33' : 'transparent' }} />
          ))}
          <motion.div className="absolute bottom-0 text-[8vh] leading-none" animate={{ left: res ? `${6 + (res.keeper % 3) * 31 + 4}%` : '38%', y: res && res.keeper < 3 ? '-8vh' : 0, rotate: res ? (res.keeper % 3 - 1) * 35 : 0 }} transition={{ duration: 0.3 }}>🧤</motion.div>
        </div>
        <motion.div className="absolute text-[4.6vh]" animate={res ? { left: `${14 + 5 + (zone ?? 0) % 3 * 24}%`, top: res.t.startsWith('Přes') ? '-8%' : `${14 + Math.floor((zone ?? 0) / 3) * 18}%`, scale: 0.6 } : { left: '47%', top: '82%', scale: 1 }} transition={{ duration: 0.35 }}>⚽</motion.div>
        {stage === 'aim' && <div className="absolute bottom-[2vh] inset-x-0 text-center fc-head text-[2.2vh]">Vyber, kam vystřelíš</div>}
        {stage === 'power' && (
          <div className="absolute bottom-[1.6vh] inset-x-[14%]">
            <div className="relative h-[3.4vh] overflow-hidden rounded-full border border-white/50" style={{ background: 'linear-gradient(90deg,#d33 0 45%,#ec3 45% 60%,#19e08a 60% 93%,#d33 93%)' }}>
              <div className="absolute inset-y-0 w-[1vh] bg-white" style={{ left: `${power * 100}%`, boxShadow: '0 0 1vh #fff' }} />
            </div>
            <button onClick={shoot} className="mx-auto mt-[1vh] block h-[6vh] bg-[#19e08a] px-[5vh] fc-head text-[2.6vh] text-black">STŘELA!</button>
          </div>
        )}
        {res && <div className="absolute inset-x-0 top-[2vh] text-center fc-title text-[4.4vh]" style={{ color: res.ok ? '#19e08a' : '#ff6b6b' }}>{res.t}</div>}
        {fin && <End flakes={fin.f} text={`${goals} / 5 gólů`} onClose={() => done(fin.f, goals, 'Penalty')} />}
      </div>
    </Panel>
  );
}

/* ---------------- Sáňky ---------------- */
function Sleigh({ done, exit }: { done: Done; exit: () => void }) {
  const [x, setX] = useState(50);
  const [items, setItems] = useState<{ id: number; x: number; y: number; k: 'gift' | 'gold' | 'coal'; v: number }[]>([]);
  const [score, setScore] = useState(0); const [lives, setLives] = useState(3); const [left, setLeft] = useState(30);
  const [fin, setFin] = useState<null | { f: number }>(null);
  const S = useRef({ x: 50, items: [] as any[], score: 0, lives: 3, id: 0, t0: performance.now(), last: performance.now(), sp: 0, over: false });
  const box = useRef<HTMLDivElement>(null);
  const move = (cx: number) => { const r = box.current?.getBoundingClientRect(); if (!r) return; const p = Math.max(6, Math.min(94, ((cx - r.left) / r.width) * 100)); S.current.x = p; setX(p); };
  useEffect(() => {
    let raf = 0; let acc = 0;
    const loop = (t: number) => {
      const s = S.current; if (s.over) return;
      const dt = Math.min(0.05, (t - s.last) / 1000); s.last = t;
      const el = (t - s.t0) / 1000; const rem = Math.max(0, 30 - el);
      s.sp += dt;
      if (s.sp > Math.max(0.28, 0.6 - el * 0.01)) { s.sp = 0; const r = Math.random(); s.items.push({ id: ++s.id, x: 6 + Math.random() * 88, y: -6, k: r < 0.1 ? 'gold' : r < 0.3 ? 'coal' : 'gift', v: 28 + Math.random() * 14 + el }); }
      for (const i of s.items) i.y += i.v * dt;
      s.items = s.items.filter((i: any) => {
        if (i.y > 76 && i.y < 92 && Math.abs(i.x - s.x) < 11) {
          if (i.k === 'coal') { s.lives -= 1; uiError(); } else { s.score += i.k === 'gold' ? 5 : 1; hapticLight(); }
          return false;
        }
        return i.y < 104;
      });
      acc += dt;
      if (acc > 0.033) { acc = 0; setItems(s.items.slice()); setScore(s.score); setLives(s.lives); setLeft(Math.ceil(rem)); }
      if (rem <= 0 || s.lives <= 0) { s.over = true; setFin({ f: Math.min(400, s.score * 12) }); uiSuccess(); return; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); S.current.over = true; };
  }, []);
  return (
    <Panel title="SÁŇKY — SBÍREJ DÁRKY" onExit={exit} right={`${score} b. · ${'❤'.repeat(Math.max(0, lives))} · ${left}s`}>
      <div ref={box} className="relative h-[44vh] touch-none overflow-hidden rounded-[0.8vh] border border-white/30 select-none" style={{ background: 'linear-gradient(180deg,#0b2347,#2d6aa8)' }}
        onPointerMove={e => move(e.clientX)} onPointerDown={e => move(e.clientX)}>
        {items.map(i => <div key={i.id} className="absolute -translate-x-1/2 text-[5vh] leading-none" style={{ left: `${i.x}%`, top: `${i.y}%` }}>{i.k === 'gold' ? '🌟' : i.k === 'coal' ? '🪨' : '🎁'}</div>)}
        <div className="absolute bottom-[3vh] -translate-x-1/2 text-[8vh] leading-none" style={{ left: `${x}%` }}>🛷</div>
        <div className="absolute inset-x-0 bottom-0 h-[3vh] bg-white/85" />
        {fin && <End flakes={fin.f} text={`${score} bodů`} onClose={() => done(fin.f, score, 'Sáňky')} />}
      </div>
      <div className="mt-[0.8vh] text-center text-[1.6vh] text-white/60">Táhni prstem / myší · 🎁 +1 · 🌟 +5 · 🪨 = ztráta života</div>
    </Panel>
  );
}

/* ---------------- Pexeso ---------------- */
const SYMS = ['⛄', '🎄', '🎁', '⭐', '🦌', '🧣', '🔔', '🍪'];
function Memory({ done, exit }: { done: Done; exit: () => void }) {
  const deck = useMemo(() => [...SYMS, ...SYMS].map((s, i) => ({ s, i })).sort(() => Math.random() - 0.5), []);
  const [open, setOpen] = useState<number[]>([]); const [got, setGot] = useState<number[]>([]); const [moves, setMoves] = useState(0);
  const [fin, setFin] = useState<null | { f: number }>(null);
  const tap = (k: number) => {
    if (open.length === 2 || open.includes(k) || got.includes(k)) return;
    hapticLight();
    const o = [...open, k]; setOpen(o);
    if (o.length === 2) {
      setMoves(m => m + 1);
      setTimeout(() => {
        if (deck[o[0]].s === deck[o[1]].s) {
          const g = [...got, ...o]; setGot(g); uiSuccess();
          if (g.length === 16) { const m = moves + 1; setFin({ f: m <= 12 ? 300 : m <= 16 ? 200 : m <= 22 ? 120 : 60 }); }
        } else uiError();
        setOpen([]);
      }, 650);
    }
  };
  return (
    <Panel title="ZIMNÍ PEXESO" onExit={exit} right={`tahů ${moves}`}>
      <div className="relative mx-auto grid h-[44vh] w-[60vh] max-w-full grid-cols-4 gap-[1vh]">
        {deck.map((c, k) => {
          const up = open.includes(k) || got.includes(k);
          return (
            <motion.button key={k} onClick={() => tap(k)} animate={{ rotateY: up ? 180 : 0 }} transition={{ duration: 0.3 }} className="relative rounded-[0.8vh] border border-white/40" style={{ transformStyle: 'preserve-3d', background: 'linear-gradient(135deg,#1f6fb8,#0e3a6a)' }}>
              <div className="absolute inset-0 flex items-center justify-center text-[4vh]" style={{ backfaceVisibility: 'hidden' }}>❄</div>
              <div className="absolute inset-0 flex items-center justify-center rounded-[0.8vh] bg-white text-[6vh]" style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)', opacity: got.includes(k) ? 0.55 : 1 }}>{c.s}</div>
            </motion.button>
          );
        })}
        {fin && <End flakes={fin.f} text={`Hotovo za ${moves} tahů`} onClose={() => done(fin.f, Math.max(0, 40 - moves), 'Pexeso')} />}
      </div>
    </Panel>
  );
}

/* ---------------- Kvíz ---------------- */
const QS: [string, string[], number][] = [
  ['Kdo vyhrál mistrovství světa 2022?', ['Francie', 'Argentina', 'Chorvatsko', 'Brazílie'], 1],
  ['Kolik hráčů jednoho týmu je na hřišti?', ['10', '11', '12', '9'], 1],
  ['Kolik minut trvá základní hrací doba?', ['80', '100', '90', '120'], 2],
  ['Který klub hraje na stadionu Camp Nou?', ['Real Madrid', 'FC Barcelona', 'Atlético', 'Valencia'], 1],
  ['Kolik bodů se dává za výhru v lize?', ['2', '3', '4', '1'], 1],
  ['Kdo vyhrál EURO 2016?', ['Francie', 'Německo', 'Portugalsko', 'Itálie'], 2],
  ['Kde se konalo MS 2018?', ['Katar', 'Brazílie', 'Rusko', 'Německo'], 2],
  ['Z jaké země je Pavel Nedvěd?', ['Slovensko', 'Česko', 'Polsko', 'Rakousko'], 1],
  ['Kolik Zlatých míčů má Lionel Messi (do roku 2023)?', ['6', '7', '8', '5'], 2],
  ['Jak se nazývá trest za faul v pokutovém území?', ['Přímý kop', 'Penalta', 'Rohový kop', 'Aut'], 1],
];
function Quiz({ done, exit }: { done: Done; exit: () => void }) {
  const qs = useMemo(() => [...QS].sort(() => Math.random() - 0.5).slice(0, 6), []);
  const [i, setI] = useState(0); const [ok, setOk] = useState(0); const [pick, setPick] = useState<number | null>(null); const [t, setT] = useState(12);
  const [fin, setFin] = useState<null | { f: number }>(null);
  useEffect(() => {
    if (fin || pick !== null) return;
    setT(12); const iv = setInterval(() => setT(v => { if (v <= 1) { clearInterval(iv); answer(-1); return 0; } return v - 1; }), 1000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, fin]);
  const answer = (a: number) => {
    if (pick !== null) return;
    setPick(a); const good = a === qs[i][2]; if (good) { setOk(o => o + 1); uiSuccess(); } else uiError();
    setTimeout(() => { if (i >= qs.length - 1) { const o = ok + (good ? 1 : 0); setFin({ f: o * 50 + (o === qs.length ? 100 : 0) }); } else { setI(i + 1); setPick(null); } }, 900);
  };
  const q = qs[i];
  return (
    <Panel title="FOTBALOVÝ KVÍZ" onExit={exit} right={`${ok} správně · ${i + 1}/${qs.length} · ${t}s`}>
      <div className="relative flex h-[44vh] flex-col gap-[1.2vh] rounded-[0.8vh] border border-white/30 bg-gradient-to-b from-[#0b2347] to-[#174a82] p-[2vh]">
        <div className="fc-head text-[3vh] text-center">{q[0]}</div>
        <div className="grid flex-1 grid-cols-2 gap-[1.2vh]">
          {q[1].map((a, k) => (
            <button key={k} onClick={() => answer(k)} className="fc-head text-[2.6vh] rounded-[0.8vh] border-2" style={{ borderColor: pick === null ? '#ffffff55' : k === q[2] ? '#19e08a' : pick === k ? '#ff6b6b' : '#ffffff22', background: pick !== null && k === q[2] ? '#19e08a44' : '#ffffff12' }}>{a}</button>
          ))}
        </div>
        {fin && <End flakes={fin.f} text={`${ok} / ${qs.length} správně`} onClose={() => done(fin.f, ok, 'Kvíz')} />}
      </div>
    </Panel>
  );
}

const GAMES: { id: string; icon: string; name: string; desc: string; Comp: (p: { done: Done; exit: () => void }) => any; max: string }[] = [
  { id: 'pen', icon: '⚽', name: 'Penalty Showdown', desc: 'Zamiř, načasuj sílu a překonej brankáře. 5 střel.', Comp: Penalty, max: 'až 300 ❄' },
  { id: 'sleigh', icon: '🛷', name: 'Sáňky', desc: 'Sbírej dárky, vyhýbej se uhlí. 30 s.', Comp: Sleigh, max: 'až 400 ❄' },
  { id: 'mem', icon: '🧠', name: 'Zimní pexeso', desc: 'Najdi všechny páry na co nejméně tahů.', Comp: Memory, max: 'až 300 ❄' },
  { id: 'quiz', icon: '❓', name: 'Fotbalový kvíz', desc: '6 otázek, 12 s na odpověď.', Comp: Quiz, max: 'až 400 ❄' },
];

export default function WinterGames({ onFlakes }: { onFlakes: (flakes: number, game: string, score: number) => void }) {
  const [st, setSt] = useState<Store>({ day: today(), plays: {}, best: {} });
  const [cur, setCur] = useState<string | null>(null);
  useEffect(() => setSt(load()), []);
  const g = GAMES.find(x => x.id === cur);
  const finish: Done = (flakes, score) => {
    if (!g) return;
    const n: Store = { day: today(), plays: { ...st.plays, [g.id]: (st.plays[g.id] || 0) + 1 }, best: { ...st.best, [g.id]: Math.max(st.best[g.id] || 0, score) } };
    setSt(n); save(n); onFlakes(flakes, g.id, score); setCur(null);
  };
  if (g) return <AnimatePresence mode="wait"><motion.div key={g.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }}><g.Comp done={finish} exit={() => setCur(null)} /></motion.div></AnimatePresence>;
  return (
    <div className="grid grid-cols-2 gap-[1.4vh]">
      {GAMES.map(x => {
        const left = DAILY - (st.plays[x.id] || 0);
        return (
          <button key={x.id} disabled={left <= 0} onClick={() => { hapticLight(); setCur(x.id); }} className="flex items-center gap-[1.6vh] rounded-[0.8vh] border border-white/30 bg-gradient-to-br from-[#1f6fb8] to-[#0e3a6a] p-[1.6vh] text-left disabled:opacity-45 active:scale-[0.98] transition">
            <span className="text-[7vh] leading-none">{x.icon}</span>
            <span className="min-w-0 flex-1">
              <div className="fc-head text-[2.6vh] text-white">{x.name}</div>
              <div className="text-[1.6vh] text-white/75">{x.desc}</div>
              <div className="mt-[0.6vh] text-[1.5vh] text-[#ffe27a]">{x.max} · zbývá dnes {Math.max(0, left)}/{DAILY}{st.best[x.id] ? ` · rekord ${st.best[x.id]}` : ''}</div>
            </span>
            <span className="fc-head text-[2.2vh] text-[#19e08a]">{left > 0 ? 'HRÁT ›' : '✓'}</span>
          </button>
        );
      })}
    </div>
  );
}
