"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { doc, setDoc } from "firebase/firestore";
import { useFirestore } from "@/firebase";
import { FORMATIONS } from "@/lib/definitions";
import type { Card as CardType, GameConfig, PlayerData, Squad, User } from "@/lib/definitions";
import { calculateSquadRating, getEffectiveRating } from "@/lib/game-logic";
import { TierBadge, FcIcon } from "@/components/fc-ui";
import type { FcIconName } from "@/lib/fc-icons";
import { hapticLight } from "@/lib/haptics";
import { uiSuccess, uiPick, uiBack } from "@/lib/ui-sounds";
import { cn } from "@/lib/utils";
import PlayerDetail from "@/components/player-detail";
import FcCard from "@/components/fc-card";
import { resolveCard } from "@/match3d/buildTeams";
import PlayerTraining from "@/components/player-training";
import { scheduleTrainingDone } from "@/lib/notify";
import { Zap, ChevronsUp } from "lucide-react";
import { SkillSlotsPanel } from "@/components/skill-slots-panel";
import { skillStarsOf } from "@/lib/card-model";
import { MAX_TRAINING_LEVEL, MAX_RANK, RANK_POINT_COSTS } from "@/lib/card-model";
import { applyTraining, trainingSummary, EXERCISES } from "@/lib/card-training";

interface Props {
  user: User;
  playerData: PlayerData;
  gameConfig: GameConfig;
  setPlayerData?: (pd: PlayerData) => void;
  onClose: () => void;
  onOpenSquad: () => void;
}

type From = { kind: "slot"; idx: number } | { kind: "res"; id: string } | { kind: "bench"; idx: number; id: string };
type Drag = { from: From; x: number; y: number; cardId: string } | null;

/** Editor sestavy „MY TEAM“ podle FC Mobile: hřiště s kartami, přetahování / swap, lavička, panel s porovnáním. */
export default function MyTeam({ user, playerData, gameConfig, setPlayerData, onClose, onOpenSquad }: Props) {
  let firestore: any = null;
  try { firestore = useFirestore(); } catch { firestore = null; }

  const cards = gameConfig.cards || {};
  const startFormation = playerData.formation && FORMATIONS[playerData.formation] ? playerData.formation : "4-3-3";
  const [squad, setSquad] = useState<Squad>(() => {
    const s = (playerData.squad || []).slice(0, 11);
    while (s.length < 11) s.push(null);
    return s;
  });
  const [formation, setFormation] = useState(startFormation);
  const [selected, setSelected] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [showRes, setShowRes] = useState(false);
  const [bench, setBench] = useState<(string | null)[]>(() => {
    const b = ((playerData as any).bench || []) as (string | null)[];
    return Array.from({ length: 7 }, (_, i) => b[i] || null);
  });
  const [plans, setPlans] = useState(false);
  const [ptab, setPtab] = useState<'swap' | 'training' | 'skills'>('swap');
  const [toast, setToast] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [trainingId, setTrainingId] = useState<string | null>(null);
  const cardTrainings = playerData.cardTrainings || {};
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNowTick(Date.now()), 1000); return () => clearInterval(i); }, []);
  const fmtLeft = (ms: number) => { const t = Math.max(0, Math.ceil(ms / 1000)); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60; return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}:${String(sec).padStart(2, "0")}`; };
  const pressRef = useRef<{ x: number; y: number; started: boolean; from: From; cardId: string } | null>(null);

  const fmt = FORMATIONS[formation] || FORMATIONS["4-3-3"];
  const positions = fmt.positions;
  const improved = playerData.improvedPlayers || {};
  const rate = (c: CardType | null | undefined, pos: string) => (c ? Math.round(getEffectiveRating(c, pos, improved[c.id])) : 0);
  const ovrOf = (sq: Squad) => Math.round(calculateSquadRating(sq, cards, { ...playerData, formation } as PlayerData));
  const teamOvr = ovrOf(squad);

  // Lavička = vlastněné karty mimo základní sestavu (s ohledem na duplicity)
  const reserves = useMemo(() => {
    const used: Record<string, number> = {};
    squad.forEach(id => { if (id) used[id] = (used[id] || 0) + 1; });
    bench.forEach(id => { if (id) used[id] = (used[id] || 0) + 1; });
    const out: string[] = [];
    (playerData.ownedCards || []).forEach(id => {
      if (used[id]) { used[id]--; return; }
      if (cards[id] && !cardTrainings[id]) out.push(id);
    });
    return out.sort((a, b) => (cards[b]?.overall || 0) - (cards[a]?.overall || 0));
  }, [squad, bench, playerData.ownedCards, cards]);

  type GPlan = { id: string; name: string; style: string; tactic: string };
  const gamePlans: GPlan[] = ((playerData as any).gamePlans && (playerData as any).gamePlans.length)
    ? (playerData as any).gamePlans
    : [{ id: "default", name: "Plan 1", style: (playerData as any).playStyle || "normal", tactic: "none" }];
  const defaultPlanId: string = (playerData as any).defaultGamePlanId || gamePlans[0].id;
  const [editPlanId, setEditPlanId] = useState<string>(defaultPlanId);
  const editPlan = gamePlans.find(p => p.id === editPlanId) || gamePlans[0];
  const savePlans = async (plans: GPlan[], defId: string) => {
    const def = plans.find(p => p.id === defId) || plans[0];
    setPlayerData?.({ ...playerData, gamePlans: plans, defaultGamePlanId: def.id, playStyle: def.style } as PlayerData);
    if (firestore && user?.id) { try { await setDoc(doc(firestore, "users", user.id), { gamePlans: plans, defaultGamePlanId: def.id, playStyle: def.style }, { merge: true }); } catch { /* offline */ } }
    hapticLight(); uiSuccess();
  };
  const patchPlan = (patch: Partial<GPlan>) => savePlans(gamePlans.map(p => p.id === editPlan.id ? { ...p, ...patch } : p), defaultPlanId);
  const addPlan = () => {
    if (gamePlans.length >= 8) return;
    const id = "p" + Date.now().toString(36);
    savePlans([...gamePlans, { id, name: "Plan " + (gamePlans.length + 1), style: "normal", tactic: "none" }], defaultPlanId);
    setEditPlanId(id);
  };
  const delPlan = () => {
    if (gamePlans.length <= 1) return;
    const rest = gamePlans.filter(p => p.id !== editPlan.id);
    const nd = defaultPlanId === editPlan.id ? rest[0].id : defaultPlanId;
    savePlans(rest, nd); setEditPlanId(nd);
  };
  const trainCost = (id: string) => 200 * ((improved[id]?.score || 0) + 1);
  const trainCard = async (id: string) => {
    const cost = trainCost(id);
    if ((playerData.coins || 0) < cost) { flash("Nedostatek mincí"); return; }
    if ((improved[id]?.score || 0) >= 5) { flash("Maximální úroveň tréninku"); return; }
    const cur = improved[id] || { attack: 0, defense: 0, score: 0 };
    const nextImp = { ...improved, [id]: { attack: cur.attack + 1, defense: cur.defense + 1, score: cur.score + 1 } };
    const coins = (playerData.coins || 0) - cost;
    setPlayerData?.({ ...playerData, coins, improvedPlayers: nextImp } as PlayerData);
    if (firestore && user?.id) { try { await setDoc(doc(firestore, "users", user.id), { coins, improvedPlayers: nextImp }, { merge: true }); } catch { /* offline */ } }
    hapticLight(); uiSuccess(); flash("Training complete! +1 OVR");
  };
  const saveProgress = async (id: string, prog: { trainingLevel: number; rank: number }, coins: number) => {
    const cardProgress = { ...(playerData.cardProgress || {}), [id]: prog };
    setPlayerData?.({ ...playerData, coins, cardProgress } as PlayerData);
    if (firestore && user?.id) { try { await setDoc(doc(firestore, "users", user.id), { coins, cardProgress }, { merge: true }); } catch { /* offline */ } }
  };
  const persistUser = async (patch: Record<string, unknown>) => {
    setPlayerData?.({ ...playerData, ...patch } as PlayerData);
    if (firestore && user?.id) { try { await setDoc(doc(firestore, "users", user.id), patch, { merge: true }); } catch { /* offline */ } }
  };
  const powerOf = (id: string) => (playerData.cardPower?.[id] ?? (playerData.power || 0));
  const inLineup = (id: string) => squad.includes(id) || bench.includes(id);
  const hasDup = (sq: Squad, bn: (string | null)[]) => { const all = [...sq, ...bn].filter(Boolean) as string[]; return new Set(all).size !== all.length; };
  const dupBlock = () => { hapticLight(); flash("Stejný hráč nemůže být v týmu dvakrát"); };
  const startTraining = (id: string, ids: string[]) => {
    const sum = trainingSummary(ids);
    if (!ids.length || ids.length > 5 || powerOf(id) < sum.power || cardTrainings[id]) return;
    // Karta je v sestavě / na lavičce → automaticky ji nahradí nejlepší dostupná rezerva
    if (inLineup(id)) {
      const used: Record<string, number> = {};
      squad.forEach(x => { if (x) used[x] = (used[x] || 0) + 1; });
      bench.forEach(x => { if (x) used[x] = (used[x] || 0) + 1; });
      used[id] = (used[id] || 0) - 1; // jedna kopie půjde trénovat
      const free: string[] = [];
      (playerData.ownedCards || []).forEach(x => { if (used[x] > 0) { used[x]--; return; } if (x !== id && cards[x] && !cardTrainings[x]) free.push(x); });
      const idx = squad.indexOf(id);
      if (idx >= 0) {
        const pos = positions[idx];
        let bi = -1, br = -1; free.forEach((x, k) => { const r = getEffectiveRating(cards[x], pos, improved[x]); if (r > br) { br = r; bi = k; } });
        const nextSq = squad.slice(); nextSq[idx] = bi >= 0 ? free[bi] : null; persist(nextSq);
      } else {
        const bi2 = bench.indexOf(id);
        let best: string | null = null, br2 = -1; free.forEach(x => { const r = cards[x]?.overall || 0; if (r > br2) { br2 = r; best = x; } });
        saveBench(bench.map((b, i) => (i === bi2 ? best : b)));
      }
    }
    const t = { exerciseIds: ids, startTime: Date.now(), endTime: Date.now() + sum.minutes * 60000, levels: sum.levels, gains: sum.gains, power: sum.power };
    persistUser({ cardPower: { ...(playerData.cardPower || {}), [id]: powerOf(id) - sum.power }, cardTrainings: { ...cardTrainings, [id]: t } });
    scheduleTrainingDone(id, 'Trénink dokončen', `${cards[id]?.name || 'Hráč'} dokončil trénink a je zpět mezi rezervami.`, t.endTime);
    hapticLight(); uiSuccess(); flash("Trénink zahájen");
  };
  // dokončení tréninků (hráč se vrací mezi rezervy s vylepšenými staty)
  useEffect(() => {
    const check = () => {
      const due = Object.entries(playerData.cardTrainings || {}).filter(([, t]) => t.endTime <= Date.now());
      if (!due.length) return;
      const prog = { ...(playerData.cardProgress || {}) }; const rest = { ...(playerData.cardTrainings || {}) };
      due.forEach(([id, t]) => { prog[id] = applyTraining(prog[id], t); delete rest[id]; });
      persistUser({ cardProgress: prog, cardTrainings: rest });
      flash(`Trénink dokončen: ${due.map(([id]) => cards[id]?.name || id).join(", ")}`);
    };
    check(); const i = setInterval(check, 2000); return () => clearInterval(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerData.cardTrainings]);
  const rankUp = (id: string) => {
    const p = playerData.cardProgress?.[id] || { trainingLevel: 0, rank: 0 };
    const cost = RANK_POINT_COSTS[Math.min(p.rank, RANK_POINT_COSTS.length - 1)];
    if (p.rank >= MAX_RANK || (playerData.rankPoints || 0) < cost) return;
    persistUser({ rankPoints: (playerData.rankPoints || 0) - cost, cardProgress: { ...(playerData.cardProgress || {}), [id]: { ...p, trainingLevel: 0, rank: p.rank + 1 } } });
    hapticLight(); uiSuccess(); flash("Rank up!");
  };
  const copiesOf = (id: string) => (playerData.ownedCards || []).filter(x => x === id).length;
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 1800); };

  const persist = async (next: Squad, form = formation) => {
    setSquad(next);
    setPlayerData?.({ ...playerData, squad: next, formation: form } as PlayerData);
    if (firestore && user?.id) {
      try { await setDoc(doc(firestore, "users", user.id), { squad: next, formation: form }, { merge: true }); } catch { /* offline */ }
    }
  };

  const saveBench = async (nb: (string | null)[]) => {
    setBench(nb);
    setPlayerData?.({ ...playerData, bench: nb.filter(Boolean) } as any);
    if (firestore && user?.id) { try { await setDoc(doc(firestore, "users", user.id), { bench: nb.filter(Boolean) }, { merge: true }); } catch { /* offline */ } }
  };
  const benchDrop = (from: From, bIdx: number) => {
    const nb = bench.slice();
    if (from.kind === "res") nb[bIdx] = from.id;
    else if (from.kind === "bench") { [nb[from.idx], nb[bIdx]] = [nb[bIdx], nb[from.idx]]; }
    else { const id = squad[from.idx]; const cur = nb[bIdx]; if (!cur) { flash("Vyber hráče z lavičky"); return; } const sq = squad.slice(); sq[from.idx] = cur; nb[bIdx] = id; persist(sq); }
    if (hasDup(squad, nb)) { dupBlock(); return; }
    saveBench(nb); hapticLight(); uiSuccess(); flash("Substitutes updated");
  };
  const benchAt = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y)?.closest("[data-bench]") as HTMLElement | null;
    return el ? Number(el.dataset.bench) : null;
  };
  const applyMove = (from: From, toIdx: number) => {
    const next = squad.slice();
    if (from.kind === "slot") {
      if (from.idx === toIdx) return;
      [next[from.idx], next[toIdx]] = [next[toIdx], next[from.idx]];
    } else if (from.kind === "bench") {
      const old = next[toIdx];
      next[toIdx] = from.id;
      const nb = bench.map((b, i) => (i === from.idx ? old : b));
      if (hasDup(next, nb)) { dupBlock(); return; }
      saveBench(nb);
    } else {
      next[toIdx] = from.id;
      if (hasDup(next, bench)) { dupBlock(); return; }
    }
    hapticLight();
    persist(next);
    uiSuccess();
    flash("Player swapped successfully!");
  };

  const autoBuild = () => {
    const pool = Array.from(new Set(playerData.ownedCards || [])).filter(id => cards[id] && !cardTrainings[id] && !bench.includes(id));
    const order = positions.map((p, i) => ({ p, i })).sort((a, b) => (a.p === "GK" ? -1 : b.p === "GK" ? 1 : 0));
    const next: Squad = Array(11).fill(null);
    for (const { p, i } of order) {
      let best = -1, bestR = -1;
      pool.forEach((id, k) => { const r = getEffectiveRating(cards[id], p, improved[id]); if (r > bestR) { bestR = r; best = k; } });
      if (best >= 0) { next[i] = pool[best]; pool.splice(best, 1); }
    }
    hapticLight();
    persist(next);
    flash("Auto build complete");
  };

  // ---- Drag & drop přes pointer eventy ----
  const slotAt = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y)?.closest("[data-slot]") as HTMLElement | null;
    return el ? Number(el.dataset.slot) : null;
  };
  const down = (e: React.PointerEvent, from: From, cardId: string) => {
    pressRef.current = { x: e.clientX, y: e.clientY, started: false, from, cardId };
  };
  const move = (e: React.PointerEvent) => {
    const p = pressRef.current;
    if (!p) return;
    if (!p.started && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) { p.started = true; uiPick(); }
    if (p.started) {
      setDrag({ from: p.from, cardId: p.cardId, x: e.clientX, y: e.clientY });
      setOverIdx(slotAt(e.clientX, e.clientY));
    }
  };
  const up = (e: React.PointerEvent) => {
    const p = pressRef.current;
    pressRef.current = null;
    if (!p) return;
    if (p.started) {
      const to = slotAt(e.clientX, e.clientY);
      const bi = to === null ? benchAt(e.clientX, e.clientY) : null;
      if (to !== null) applyMove(p.from, to);
      else if (bi !== null) benchDrop(p.from, bi);
      setDrag(null); setOverIdx(null);
    } else if (p.from.kind === "slot") {
      hapticLight();
      const idx = p.from.idx;
      setSelected(s => (s === idx ? null : idx));
    }
  };

  // Porovnání při tažení: TEAM OVR před → po
  const hypo = useMemo(() => {
    if (!drag || overIdx === null) return null;
    const next = squad.slice();
    if (drag.from.kind === "slot") [next[drag.from.idx], next[overIdx]] = [next[overIdx], next[drag.from.idx]];
    else next[overIdx] = drag.from.id;
    return ovrOf(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag, overIdx, squad]);

  const selCard = selected !== null && squad[selected] ? cards[squad[selected]!] : null;
  const selPos = selected !== null ? positions[selected] : "";
  const swapList = selected !== null
    ? reserves.map(id => cards[id]).filter(Boolean).sort((a, b) => rate(b, selPos) - rate(a, selPos)).slice(0, 40)
    : [];

  // Index řady → pozice ve squad (rows se zplošťují ve stejném pořadí jako positions)
  let counter = 0;
  const rowsIdx = fmt.rows.map(r => r.map(() => counter++));
  // velikost karty na hřišti jako ve FC Mobile: co největší, aby se vešly všechny řady (karty se lehce překrývají mezi řadami)
  const pitchCardVh = Math.round(Math.min(15.5, Math.max(9.5, (84 / fmt.rows.length) * 1.1 / 1.3)) * 10) / 10;

  const cardFace = (id: string | null, pos: string | undefined, size: string, active?: boolean, glow?: boolean) => {
    const c = id ? cards[id] : null;
    const isNew = !!(c && (c.templateId || c.stats));
    const prog = id ? playerData.cardProgress?.[id] : undefined;
    const rc = isNew && id ? (resolveCard(id, cards, playerData.improvedPlayers?.[id], prog) || c) : c;
    return (
      <div className={cn("relative rounded-[6px] transition-transform", active && "ring-2 ring-[#00ff85] scale-105", glow && "ring-2 ring-[#ffe27a] scale-110")} style={{ width: size, aspectRatio: isNew ? "200/260" : "5/7" }}>
        {isNew && rc ? (
          <div className="w-full h-full pointer-events-none select-none drop-shadow-[0_3px_5px_rgba(0,0,0,.7)]"><FcCard card={rc} variant="mini" level={prog?.trainingLevel ?? 0} rank={prog?.rank ?? 0} animated={false} /></div>
        ) : c ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.imageUrl} alt="" draggable={false} className="w-full h-full object-contain pointer-events-none select-none drop-shadow-[0_3px_5px_rgba(0,0,0,.7)]" />
        ) : (
          <div className="w-full h-full rounded-[6px] bg-black/35 border border-white/40 border-dashed flex items-center justify-center text-white/70 text-[2.2vh] font-bold">{pos}</div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[96] flex flex-col select-none touch-none" style={{ background: "#07140c" }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {/* Stadion: tmavé tribuny + hřiště v perspektivě */}
      <div className="absolute inset-0" style={{ background: "linear-gradient(180deg,#050b14 0%,#0b1a2b 28%,#10243a 40%,#0a1a12 41%)" }} />
      <div className="absolute inset-x-0 top-0 h-[34%] opacity-60" style={{ background: "repeating-linear-gradient(90deg,#16304a 0 6px,#0b1a2b 6px 14px)", maskImage: "linear-gradient(180deg,#000,transparent)", WebkitMaskImage: "linear-gradient(180deg,#000,transparent)" }} />
      <div className="absolute left-[24vw] right-0 top-[10vh] bottom-0 overflow-hidden" style={{ perspective: "120vh" }}>
        <div className="absolute inset-x-[-4%] inset-y-0 origin-bottom" style={{ transform: "rotateX(22deg) scale(1.02)", background: "repeating-linear-gradient(0deg,#1d6a33 0 11%,#25803e 11% 22%)", boxShadow: "inset 0 0 12vh rgba(0,0,0,.65)" }}>
          <div className="absolute inset-x-[6%] inset-y-[3%] border-2 border-white/45" />
          <div className="absolute inset-x-[6%] top-1/2 h-0 border-t-2 border-white/40" />
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[20vh] h-[20vh] rounded-full border-2 border-white/40" />
          <div className="absolute left-1/2 -translate-x-1/2 bottom-[3%] w-[34%] h-[16%] border-2 border-white/40" />
          <div className="absolute left-1/2 -translate-x-1/2 top-[3%] w-[34%] h-[16%] border-2 border-white/40" />
        </div>
      </div>

      {/* Hlavička */}
      <div className="relative z-20 flex items-center gap-2 px-[max(0.75rem,env(safe-area-inset-left))] pt-2">
        <button onClick={() => { uiBack(); onClose(); }} className="w-8 h-8 rounded-full bg-black/50 text-white text-lg flex items-center justify-center">‹</button>
        <div className="fc-title text-[4.6vh] text-white drop-shadow">MY TEAM</div>
      </div>

      {/* Levý panel */}
      <div className="absolute z-20 left-[max(0.75rem,env(safe-area-inset-left))] top-[11vh] w-[24vw] flex flex-col gap-[1.2vh] rounded-[2vh] p-[1.2vh]" style={{ background: "linear-gradient(180deg,#0b1428ee,#060b18ee)", border: "0.3vh solid transparent", backgroundClip: "padding-box", boxShadow: "0 0 0 0.3vh #6a5cff99, 0 0 2.4vh #20e0d055" }}>
        {drag && hypo !== null ? (
          <div className="p-2 bg-black/65 border border-[#19d9d0]/50 rounded-md">
            <div className="text-white/70 text-[1.8vh] font-bold">TEAM OVR</div>
            <div className="flex items-baseline gap-2">
              <span className="fc-title text-[5vh] text-white">{teamOvr}</span>
              <span className="text-white/60">→</span>
              <span className={cn("fc-title text-[5vh]", hypo > teamOvr ? "text-[#00ff85]" : hypo < teamOvr ? "text-red-400" : "text-white")}>{hypo}</span>
              <span className={cn("text-[2.4vh] font-black", hypo >= teamOvr ? "text-[#00ff85]" : "text-red-400")}>{hypo >= teamOvr ? "▲" : "▼"}{Math.abs(hypo - teamOvr)}</span>
            </div>
          </div>
        ) : (
          <div className="p-[0.4vh]">
            <select value={formation} onChange={e => { setFormation(e.target.value); persist(squad, e.target.value); }} className="w-full rounded-full border border-[#7a6bff] bg-[#0b1530] px-3 py-[0.8vh] text-white text-[2.2vh]">
              {Object.keys(FORMATIONS).map(f => <option key={f} value={f}>{f}</option>)}
            </select>
            <div className="mt-1 flex items-center justify-between">
              <TierBadge ovr={teamOvr} className="w-[12vh] h-[12.5vh]" />
              <div className="text-right">
                <div className="text-[#ffe27a] fc-head text-[2.4vh]">{(playerData.coins || 0).toLocaleString()}</div>
                <div className="text-[#7be0ff] fc-head text-[1.9vh] flex items-center justify-end gap-[0.6vh]">{selCard ? <><Zap className="h-[2vh] w-[2vh]" fill="currentColor" />{powerOf(selCard.id).toLocaleString()}</> : null}<span className="text-[#ffd24a] flex items-center ml-[1vh]"><ChevronsUp className="h-[2.2vh] w-[2.2vh]" />{playerData.rankPoints || 0}</span></div>
                <div className="text-white/60 text-[1.8vh] font-bold">{formation}</div>
              </div>
            </div>
          </div>
        )}
        {([
          { n: "GAME PLANS", i: "target-arrows", f: () => setPlans(true) },
          { n: "AUTO BUILD", i: "trade", f: autoBuild },
          { n: "RESERVES", i: "team-idea", f: () => setShowRes(s => !s) },
          { n: "TEAM EDITING", i: "whistle", f: onOpenSquad },
        ] as { n: string; i: FcIconName; f: () => void }[]).map(b => (
          <button key={b.n} onClick={() => { hapticLight(); b.f(); }} className="relative h-[6.4vh] flex items-center gap-2 px-4 text-white fc-head text-[2.2vh] tracking-wide rounded-full border-[0.3vh] border-[#2ee6c8] hover:brightness-125 active:scale-[0.98]" style={{ background: "linear-gradient(180deg,#10243f,#0a1630)", boxShadow: "inset 0 0 1.4vh #2ee6c855" }}>
            <FcIcon name={b.i} className="w-[3.6vh] h-[3.6vh] text-[#3ee6dc]" />{b.n}
          </button>
        ))}
      </div>

      {/* Karty na hřišti */}
      <div className="absolute z-10 left-[27vw] right-[3vw] top-[6vh] bottom-[10vh] flex flex-col justify-around">
        {rowsIdx.map((row, ri) => (
          <div key={ri} className="flex justify-around items-center">
            {row.map(idx => (
              <div key={idx} data-slot={idx}
                onPointerDown={e => squad[idx] && down(e, { kind: "slot", idx }, squad[idx]!)}
                className={cn("touch-none cursor-grab", drag?.from.kind === "slot" && drag.from.idx === idx && "opacity-30")}>
                {cardFace(squad[idx], positions[idx], `${pitchCardVh}vh`, selected === idx, drag !== null && overIdx === idx)}
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* Pravý panel: po klepnutí na hráče seznam pro SWAP */}
      {selected !== null && (
        <div className="absolute z-30 right-0 top-[8vh] bottom-[9vh] w-[34vw] bg-[#071722]/95 border-l border-[#19d9d0]/50 flex flex-col pr-[env(safe-area-inset-right)]">
          <div className="flex items-center gap-2 p-2 border-b border-white/10">
            {selCard && cardFace(selCard.id, undefined, "9vh")}
            <div className="flex-1">
              <div className="fc-head text-[2.4vh] text-white leading-tight">{selCard?.name || "Prázdné místo"}</div>
              <div className="text-white/60 text-[1.8vh] font-bold">{selPos}</div>
              {selCard && <button onClick={() => { hapticLight(); setDetailId(selCard.id); }} className="mt-[0.6vh] h-[4.4vh] px-[1.6vh] rounded-full border-2 border-[#19d9d0] bg-[#0b1a4a] text-white fc-head text-[1.9vh]">DETAILS</button>}
            </div>
            <button onClick={() => setSelected(null)} className="text-white/70 text-xl px-2">×</button>
          </div>
          <div className="flex border-b border-white/10">
            {(['swap', 'training', 'skills'] as const).map(k => (
              <button key={k} onClick={() => { hapticLight(); setPtab(k); }} className={cn("flex-1 py-1.5 fc-head text-[1.7vh] tracking-wide border-b-2", ptab === k ? "border-[#00ff85] text-white" : "border-transparent text-white/50")}>{k.toUpperCase()}</button>
            ))}
          </div>
          {ptab === 'training' && (
            <div className="flex-1 overflow-y-auto p-3 text-white flex flex-col gap-2">
              {selCard ? (<>
                <div className="text-[2vh] text-white/70">Trénink hráčů teď funguje přes cvičení za Sílu (úroveň až 30) a rank up za rank-up body. Otevři ho v detailu hráče.</div>
                <button onClick={() => setTrainingId(selCard.id)} className="mt-2 h-[6.4vh] rounded-full bg-[#1dff9a] text-black fc-head text-[2.3vh]">TRÉNINK</button>
              </>) : <div className="text-white/50 text-[2vh]">Vyber hráče</div>}
            </div>
          )}
          {ptab === 'skills' && (selCard
            ? <SkillSlotsPanel playerData={playerData} userId={user?.id} stars={Math.max(skillStarsOf(selCard as any), Math.min(5, (((playerData as any).skillBoost) || {})[selCard.id] || 0))} setPlayerData={setPlayerData} />
            : <div className="p-3 text-white/50 text-[2vh]">Vyber hráče</div>)}
          {ptab === 'swap' && <div className="px-2 py-1 text-white/70 fc-head text-[2vh]">SWAP PLAYER · {swapList.length}</div>}
          <div className={cn("flex-1 overflow-y-auto touch-pan-y p-2 grid grid-cols-4 gap-1.5 content-start", ptab !== 'swap' && "hidden")}>
            {swapList.map(c => {
              const d = rate(c, selPos) - (selCard ? rate(selCard, selPos) : 0);
              return (
                <button key={c.id} onClick={() => { applyMove({ kind: "res", id: c.id }, selected); setSelected(null); }} className="relative">
                  {cardFace(c.id, undefined, "100%")}
                  <div className={cn("absolute top-0 right-0 px-1 rounded text-[1.7vh] font-black bg-black/80", d >= 0 ? "text-[#00ff85]" : "text-red-400")}>{d >= 0 ? "+" : ""}{d}</div>
                </button>
              );
            })}
            {!swapList.length && <div className="col-span-4 text-white/50 text-[2vh]">Žádní hráči na lavičce</div>}
          </div>
        </div>
      )}

      {/* Střídačka — šedá lišta dole (7 náhradníků, střídají se v zápase) */}
      <div className="absolute z-20 left-[27vw] right-[max(3vw,env(safe-area-inset-right))] bottom-[max(1vh,env(safe-area-inset-bottom))] h-[13.5vh] bg-gradient-to-b from-[#3d444d]/90 to-[#2a2f36]/90 border border-white/25 rounded-xl flex items-center gap-[0.8vw] px-2 backdrop-blur-sm">
        <div className="fc-head text-[1.7vh] text-white/70 shrink-0 w-[8vw] leading-tight text-center">STŘÍDAČKA<div className="text-[#00ff85] text-[1.9vh]">{bench.filter(Boolean).length}/7</div></div>
        {bench.map((id, i) => (
          <div key={i} data-bench={i} onPointerDown={e => id && down(e, { kind: "bench", idx: i, id }, id)} className={cn("flex-1 h-[12vh] flex items-center justify-center touch-none rounded border", id ? "border-transparent cursor-grab" : "border-dashed border-white/25", drag && drag.from.kind !== "slot" && "border-[#00ff85]/50")}>
            {id ? cardFace(id, undefined, "9vh") : <span className="text-white/30 text-[2.4vh]">+</span>}
          </div>
        ))}
      </div>

      {/* Pravý vysouvací panel s rezervami */}
      <div className={cn("absolute z-30 right-0 top-[8vh] bottom-[10vh] w-[30vw] bg-[#071722]/95 border-l border-[#19d9d0]/50 flex flex-col pr-[env(safe-area-inset-right)] transition-transform duration-300", showRes && selected === null ? "translate-x-0" : "translate-x-full")}>
        <div className="flex items-center p-2 border-b border-white/10">
          <div className="fc-head text-[2.2vh] text-white flex-1">RESERVES · {reserves.length}</div>
          <button onClick={() => setShowRes(false)} className="text-white/70 text-xl px-2">×</button>
        </div>
        <div className="flex-1 overflow-y-auto touch-pan-y p-2 grid grid-cols-3 gap-1.5 content-start">
          {reserves.map(id => (
            inLineup(id)
              ? <div key={id} onClick={() => flash("Kopie už je v týmu")} style={{ filter: "grayscale(1) brightness(0.55)" }}>{cardFace(id, undefined, "100%")}</div>
              : <div key={id} onPointerDown={e => down(e, { kind: "res", id }, id)} className="touch-none cursor-grab">{cardFace(id, undefined, "100%")}</div>
          ))}
          {Object.entries(cardTrainings).filter(([id]) => cards[id]).map(([id, t]: any) => (
            <div key={"tr" + id} className="relative pointer-events-none">
              <div style={{ filter: "grayscale(1) brightness(0.55)" }}>{cardFace(id, undefined, "100%")}</div>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <div className="fc-head text-[1.5vh] text-white/80 leading-none">TRÉNINK</div>
                <div className="fc-title text-[2.8vh] text-[#19e08a] leading-tight drop-shadow">{fmtLeft((t.endTime || 0) - nowTick)}</div>
              </div>
            </div>
          ))}
          {!reserves.length && !Object.keys(cardTrainings).length && <div className="col-span-3 text-white/50 text-[2vh]">Žádné rezervy</div>}
        </div>
      </div>
      {!showRes && selected === null && (
        <button onClick={() => { hapticLight(); setShowRes(true); }} className="absolute z-30 right-0 top-1/2 -translate-y-1/2 w-[4vh] h-[14vh] bg-[#071722]/95 border border-[#19d9d0]/60 text-[#19d9d0] fc-head text-[2vh]">‹</button>
      )}

      {/* Game plans = styl útoku + taktika (bez formace) */}
      {plans && (
        <div className="absolute inset-0 z-40 bg-black/80 flex flex-col p-4 overflow-y-auto touch-pan-y" onClick={() => setPlans(false)}>
          <div className="fc-title text-[4.6vh] text-white mb-2">GAME PLANS</div>
          <div className="flex gap-2 mb-3 flex-wrap" onClick={e => e.stopPropagation()}>
            {gamePlans.map(p => (
              <button key={p.id} onClick={() => setEditPlanId(p.id)} className={cn("h-[6vh] px-4 border fc-head text-[2vh] rounded-md", p.id === editPlan.id ? "border-[#00ff85] bg-[#00ff85]/20 text-white" : "border-white/25 bg-white/5 text-white/70")}>
                {p.name}{p.id === defaultPlanId ? " ★" : ""}
              </button>
            ))}
            {gamePlans.length < 8 && <button onClick={addPlan} className="h-[6vh] px-4 border border-[#3ee6dc]/60 text-[#3ee6dc] fc-head text-[2vh] rounded-md">+ NEW</button>}
          </div>
          <div className="mb-3" onClick={e => e.stopPropagation()}>
            <div className="text-white/60 fc-head text-[2vh] mb-1">NAME</div>
            <input value={editPlan.name} maxLength={16} onChange={e => patchPlan({ name: e.target.value })} className="w-full h-[6vh] px-3 bg-white/10 border border-white/25 rounded-md text-white fc-head text-[2.2vh]" />
          </div>
          <div className="mb-3" onClick={e => e.stopPropagation()}>
            <div className="text-white/60 fc-head text-[2vh] mb-1">HOW TO ATTACK</div>
            <div className="flex gap-2">
              {([["ultra_defense", "ULTRA DEFENSE"], ["defense", "DEFENSE"], ["normal", "NORMAL"], ["attack", "ATTACK"], ["ultra_attack", "ULTRA ATTACK"]] as const).map(([k, n]) => (
                <button key={k} onClick={() => patchPlan({ style: k })} className={cn("flex-1 h-[7vh] border fc-head text-[2.1vh] rounded-md", editPlan.style === k ? "border-[#00ff85] bg-[#00ff85]/20 text-white" : "border-white/25 bg-white/5 text-white/70")}>{n}</button>
              ))}
            </div>
          </div>
          <div className="mb-3" onClick={e => e.stopPropagation()}>
            <div className="text-white/60 fc-head text-[2vh] mb-1">TACTIC (how AI teammates play)</div>
            <div className="grid grid-cols-4 gap-2">
              {([["none", "NONE"], ["offside_trap", "OFFSIDE TRAP"], ["rushing", "RUSHING"], ["counter", "COUNTER"], ["possession", "POSSESSION"], ["long_ball", "LONG BALL"], ["park_bus", "PARK THE BUS"]] as const).map(([k, n]) => (
                <button key={k} onClick={() => patchPlan({ tactic: k })} className={cn("h-[7vh] border fc-head text-[2vh] rounded-md", editPlan.tactic === k ? "border-[#00ff85] bg-[#00ff85]/20 text-white" : "border-white/25 bg-white/5 text-white/70")}>{n}</button>
              ))}
            </div>
          </div>
          <div className="flex gap-2" onClick={e => e.stopPropagation()}>
            <button onClick={() => savePlans(gamePlans, editPlan.id)} className={cn("flex-1 h-[7vh] border fc-head text-[2.2vh] rounded-md", editPlan.id === defaultPlanId ? "border-[#ffe27a] bg-[#ffe27a]/20 text-[#ffe27a]" : "border-white/25 bg-white/5 text-white")}>{editPlan.id === defaultPlanId ? "★ DEFAULT" : "SET AS DEFAULT"}</button>
            {gamePlans.length > 1 && <button onClick={delPlan} className="h-[7vh] px-5 border border-red-400/60 text-red-300 fc-head text-[2.2vh] rounded-md">DELETE</button>}
            <button onClick={() => setPlans(false)} className="h-[7vh] px-5 border border-[#3ee6dc]/60 text-[#3ee6dc] fc-head text-[2.2vh] rounded-md">DONE</button>
          </div>
        </div>
      )}

      {/* Plovoucí karta při tažení */}
      {drag && (
        <div className="fixed z-50 pointer-events-none" style={{ left: drag.x, top: drag.y, transform: "translate(-50%,-60%) scale(1.15)" }}>
          {cardFace(drag.cardId, undefined, "12vh")}
        </div>
      )}

      {detailId && cards[detailId] && (
        <PlayerDetail card={cards[detailId]} progress={playerData.cardProgress?.[detailId]} rankPoints={playerData.rankPoints || 0} trainingActive={!!cardTrainings[detailId]} onTrain={() => setTrainingId(detailId)} onRankUp={() => rankUp(detailId)} improved={improved[detailId]} onClose={() => setDetailId(null)} />
      )}
      {trainingId && cards[trainingId] && (
        <PlayerTraining card={cards[trainingId]} progress={playerData.cardProgress?.[trainingId]} power={powerOf(trainingId)} active={cardTrainings[trainingId]} inLineup={inLineup(trainingId)} onStart={ids => startTraining(trainingId, ids)} onClose={() => setTrainingId(null)} />
      )}
      {toast && (
        <div className="absolute z-50 left-1/2 top-[14vh] -translate-x-1/2 px-5 py-2 bg-[#071722]/95 border border-[#19d9d0]/60 text-white text-[2.4vh] font-bold rounded-md">{toast}</div>
      )}
    </div>
  );
}
