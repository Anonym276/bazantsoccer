"use client";

import React, { useRef, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import type { Card } from "@/lib/definitions";
import FcCard from "@/components/fc-card";
import { MAX_RANK, RANK_POINT_COSTS, type CardProgress } from "@/lib/card-model";
import { packCharge, packImpact, packReveal, packShimmer } from "@/lib/ui-sounds";
import { hapticLight, hapticMedium, hapticHeavy } from "@/lib/haptics";

const RANK_COLORS = ["#7d8794", "#1fbf5a", "#2f7bff", "#a24bff", "#ff8a1f", "#ffd23d"];
const safe = (f: () => void) => { try { f(); } catch { /* audio může být zamčené */ } };

function Gem({ color, size = 8, spin = false }: { color: string; size?: number; spin?: boolean }) {
  return (
    <motion.svg viewBox="0 0 40 46" style={{ width: `${size}vh`, height: `${size * 1.15}vh`, filter: `drop-shadow(0 0 ${size * 0.35}vh ${color})` }} animate={spin ? { rotateY: [0, 360] } : undefined} transition={spin ? { duration: 1.4, repeat: Infinity, ease: "linear" } : undefined}>
      <polygon points="20,1 38,12 38,34 20,45 2,34 2,12" fill={color} stroke="#fff" strokeOpacity=".7" strokeWidth="1.2" />
      <polygon points="20,1 38,12 20,22 2,12" fill="#fff" opacity=".38" />
      <polygon points="20,22 38,12 38,34 20,45" fill="#000" opacity=".22" />
    </motion.svg>
  );
}

/** Obrazovka Rank Up podle FC Mobile: karta na hřišti, panel s ovr a cenou, světelný paprsek + krystal + odhalení. */
export default function RankUpScreen({ card, ovr, progress, rankPoints, onRankUp, onClose }: {
  card: Card; ovr: number; progress?: CardProgress; rankPoints: number;
  onRankUp: () => void; onClose: () => void;
}) {
  const before = useRef(progress?.rank || 0).current;
  const ovrBefore = useRef(ovr).current;
  const [phase, setPhase] = useState<"idle" | "beam" | "gem" | "done">("idle");
  const rank = phase === "done" ? Math.min(MAX_RANK, before + 1) : before;
  const shownOvr = phase === "done" ? ovrBefore + 1 : ovrBefore;
  const pCost = RANK_POINT_COSTS[Math.min(before, RANK_POINT_COSTS.length - 1)];
  const canP = before < MAX_RANK && rankPoints >= pCost;
  const newColor = RANK_COLORS[Math.min(5, before + 1)];

  const go = () => {
    if (phase !== "idle") return;
    setPhase("beam");
    safe(() => { packShimmer(1); packCharge(1.4, 1); hapticLight(); });
    setTimeout(() => { setPhase("gem"); safe(() => { packImpact(1, 1); hapticMedium(); }); }, 1300);
    setTimeout(() => { onRankUp(); setPhase("done"); safe(() => { packReveal(2, 1); hapticHeavy(); }); }, 2900);
  };

  const cardEl = (
    <FcCard card={{ ...card, imageUrl: card.photoUrl || card.imageUrl, overall: shownOvr, rankApplied: true } as any} variant="mini" level={0} rank={rank} animated />
  );

  return (
    <div className="fixed inset-0 z-[120] flex flex-col text-white overflow-hidden" style={{ background: "radial-gradient(120% 90% at 50% 30%,#14264a 0%,#060b18 70%)" }}>
      {/* stadion */}
      <div className="absolute inset-x-0 top-0 h-[58%] opacity-70" style={{ background: "repeating-linear-gradient(90deg,#1b2f66 0 7vh,#0e1a3a 7vh 8.2vh)", maskImage: "linear-gradient(180deg,#000 30%,transparent)", WebkitMaskImage: "linear-gradient(180deg,#000 30%,transparent)" }} />
      <div className="absolute inset-x-0 bottom-0 h-[44%]" style={{ background: "linear-gradient(180deg,#0b2a1a,#0f4a24 40%,#0a2e18)" }} />
      <div className="absolute inset-x-0 bottom-0 h-[44%] opacity-40" style={{ background: "repeating-linear-gradient(0deg,transparent 0 7vh,#ffffff14 7vh 14vh)" }} />

      <div className="relative z-10 flex items-center gap-3 px-[3vw] pt-[2.4vh]">
        <button onClick={onClose} className="h-[6.4vh] w-[6.4vh] rounded-full bg-black/50 text-[3.4vh] leading-none">‹</button>
        <div className="fc-title text-[5vh] tracking-wide">RANK UP</div>
        <div className="ml-auto flex items-center gap-4 text-[2.4vh] fc-head">
          <span className="flex items-center gap-2"><Gem color="#2f7bff" size={3} />{rankPoints}</span>
        </div>
      </div>

      <div className="relative z-10 flex flex-1 min-h-0 flex-col items-center">
        {/* karta */}
        <div className="relative mt-[1.5vh]" style={{ width: "28vh" }}>
          <motion.div animate={phase === "beam" ? { filter: ["brightness(1)", "brightness(2.6)"] } : phase === "gem" ? { opacity: 0 } : { opacity: 1, filter: "brightness(1)" }} transition={{ duration: phase === "beam" ? 1.2 : 0.2 }}>{cardEl}</motion.div>
          <AnimatePresence>
            {phase === "done" && (
              <motion.div key="burst" className="pointer-events-none absolute inset-[-30%] rounded-full" style={{ background: `radial-gradient(circle,${newColor}aa,transparent 62%)` }} initial={{ opacity: 1, scale: 0.4 }} animate={{ opacity: 0, scale: 1.6 }} transition={{ duration: 1.2 }} />
            )}
          </AnimatePresence>
        </div>

        {/* panel */}
        <div className="mt-[2.2vh] w-[46vh] max-w-[90vw] rounded-2xl border-2 border-[#6a4aff]/70 bg-[#070b1c]/90 px-[2.4vh] py-[1.8vh] text-[2.3vh]">
          <div className="flex items-center justify-between">
            <span className="text-white/85">Rank Up Level</span>
            <span className="flex gap-[0.6vh]">{Array.from({ length: MAX_RANK }, (_, i) => <Gem key={i} color={i < rank ? RANK_COLORS[i + 1] : "#2a303c"} size={2.8} />)}</span>
          </div>
          <div className="mt-[1.4vh] flex items-center justify-between"><span className="text-white/85">OVR</span>
            <span className="flex items-center gap-3"><span className="text-white/60">{ovrBefore}</span><span>▸</span><span className={phase === "done" ? "text-[#2cff8a] fc-head" : "fc-head"}>{before < MAX_RANK ? ovrBefore + 1 : ovrBefore}</span></span></div>
          {before >= MAX_RANK && <div className="mt-[1.6vh] text-center text-[#ffd34d] fc-head">MAX RANK</div>}
        </div>

        {/* tlačítka */}
        <div className="mt-[2.2vh] flex w-[46vh] max-w-[90vw] flex-col gap-[1.2vh]">
          {phase === "done" ? (
            <button onClick={onClose} className="h-[7vh] rounded-full bg-[#19e08a] text-black fc-head text-[2.8vh]">CONTINUE</button>
          ) : (<>
            <button disabled={!canP || phase !== "idle"} onClick={go} className="flex h-[7vh] items-center overflow-hidden rounded-full text-black fc-head text-[2.6vh] disabled:opacity-40" style={{ background: "linear-gradient(90deg,#9cff3d,#ffe23d)" }}>
              <span className="flex-1">RANK UP</span><span className="flex h-full items-center gap-2 border-l border-black/30 px-[3vh]"><Gem color="#2f7bff" size={3} />{pCost}</span>
            </button>
          </>)}
        </div>
      </div>

      {/* animace: paprsek, krystal, záblesk */}
      <AnimatePresence>
        {phase === "beam" && (
          <motion.div key="beam" className="pointer-events-none absolute inset-0 z-20" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div className="absolute left-1/2 top-0 -translate-x-1/2" style={{ width: "26vh", background: "linear-gradient(180deg,#fff,rgba(255,255,255,.55) 60%,transparent)", filter: "blur(0.6vh)" }} initial={{ height: "0vh" }} animate={{ height: "62vh" }} transition={{ duration: 1.1, ease: "easeIn" }} />
          </motion.div>
        )}
        {phase === "gem" && (
          <motion.div key="gem" className="absolute inset-0 z-20 flex items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0" style={{ background: `radial-gradient(circle at 50% 42%,${newColor}66,transparent 55%)` }} />
            <motion.div className="absolute left-1/2 top-0 -translate-x-1/2" style={{ width: "5vh", background: `linear-gradient(180deg,#fff,${newColor}99,transparent)`, height: "46vh" }} animate={{ opacity: [1, 0.6, 1] }} transition={{ duration: 0.4, repeat: Infinity }} />
            <motion.div style={{ position: "absolute", top: "30%" }} initial={{ y: "-30vh", scale: 0.4, opacity: 0 }} animate={{ y: 0, scale: [0.4, 1.4, 1.2], opacity: 1 }} transition={{ duration: 1.5, ease: "easeOut" }}><Gem color={newColor} size={16} spin /></motion.div>
          </motion.div>
        )}
        {phase === "done" && (
          <motion.div key="flash" className="pointer-events-none absolute inset-0 z-30 bg-white" initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.7 }} />
        )}
      </AnimatePresence>
    </div>
  );
}
