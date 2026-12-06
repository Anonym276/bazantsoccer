"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { hapticMedium, hapticLight } from "@/lib/haptics";
import { uiReward } from "@/lib/ui-sounds";
import { RewardVisual, CoinArt } from "@/components/reward-visual";

export interface RewardItem {
  title?: string;        // např. "Rivals Pack" / "Daily Reward"
  label: string;         // např. "Coin ×3,000,000"
  kind?: "coin" | "gem" | "card" | "token";
  imageUrl?: string;     // pro kartu
  visual?: { kind: "ball" | "boots" | "kit" | "stadium" | "bg" | "color" | "icon" | "coins" | "xp"; id?: string; n?: number }; // přesný vzhled odměny
}

/**
 * Sdílená obrazovka odměny jako ve FC Mobile:
 * tmavý scénický panel → balíček (TAP TO OPEN) → kulatá záře s předmětem → CONTINUE.
 */
export default function RewardReveal({ reward, onDone, skipPack = false }: { reward: RewardItem; onDone: () => void; skipPack?: boolean }) {
  const [stage, setStage] = useState<"pack" | "item">(skipPack ? "item" : "pack");
  const title = reward.title || "Reward";

  const open = () => { hapticMedium(); uiReward(); setStage("item"); };

  return (
    <div className="fixed inset-0 z-[120] flex flex-col items-center justify-center text-white" style={{ background: "radial-gradient(ellipse at 50% 40%,#0d3a4a 0%,#041a24 55%,#01060a 100%)" }}>
      {/* diagonální světelné pruhy */}
      <div className="absolute inset-0 pointer-events-none opacity-60" style={{ background: "linear-gradient(115deg,transparent 30%,rgba(25,217,208,.18) 42%,transparent 50%),linear-gradient(115deg,transparent 58%,rgba(0,255,133,.14) 66%,transparent 74%)" }} />
      <div className="fc-title text-[4.4vh] mb-[2vh] relative">{title}</div>

      <AnimatePresence mode="wait">
        {stage === "pack" ? (
          <motion.div key="pack" initial={{ y: 40, opacity: 0, scale: 0.8 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ scale: 1.5, opacity: 0 }} transition={{ type: "spring", stiffness: 160, damping: 16 }} className="relative flex flex-col items-center">
            <motion.button onClick={open} animate={{ rotate: [-1.5, 1.5, -1.5] }} transition={{ repeat: Infinity, duration: 2.4 }} className="relative w-[20vh] h-[30vh] rounded-[10px] overflow-hidden border border-white/70 shadow-[0_12px_30px_rgba(0,0,0,.6)]" style={{ background: "linear-gradient(150deg,#00c46a 0%,#19f0a0 30%,#1a8cff 65%,#0a3d8f 100%)" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png" alt="Bažant Soccer" className="absolute inset-x-[12%] top-1/2 -translate-y-1/2 w-[76%] object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,.5)]" />
              <div className="absolute top-2 inset-x-0 text-center text-[1.8vh] font-black tracking-widest text-black/70">{title.toUpperCase()}</div>
              <motion.span className="absolute inset-y-0 w-1/4 bg-white/60 blur-[3px]" initial={{ x: "-120%", skewX: -20 }} animate={{ x: "420%" }} transition={{ repeat: Infinity, duration: 2.2, repeatDelay: 1.2 }} />
            </motion.button>
            <button onClick={open} className="mt-[3vh] px-10 h-[5.6vh] rounded-full text-[2.2vh] font-black text-black" style={{ background: "linear-gradient(180deg,#2dffb0,#00c98a)" }}>TAP TO OPEN</button>
          </motion.div>
        ) : (
          <motion.div key="item" initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 140, damping: 14 }} className="relative flex flex-col items-center">
            <div className="relative w-[26vh] h-[26vh] rounded-full flex items-center justify-center" style={{ background: "radial-gradient(circle,rgba(255,255,255,.18) 0%,rgba(25,217,208,.12) 55%,transparent 70%)", boxShadow: "0 0 6vh rgba(25,217,208,.45), inset 0 0 4vh rgba(255,255,255,.2)" }}>
              {reward.visual && reward.visual.kind !== "coins" ? (
                <RewardVisual r={{ kind: reward.visual.kind, id: reward.visual.id, n: reward.visual.n, label: reward.label, icon: "" }} className="w-[20vh] h-[20vh]" />
              ) : reward.kind === "card" && reward.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={reward.imageUrl} alt="" className="h-[22vh] w-auto object-contain drop-shadow-xl" />
              ) : reward.kind === "gem" ? (
                <div className="w-[12vh] h-[12vh] rotate-45 rounded-md" style={{ background: "linear-gradient(135deg,#ff8d85,#c8202a,#6e0a14)", boxShadow: "0 0 3vh rgba(255,60,60,.6)" }} />
              ) : (
                <CoinArt className="w-[20vh] h-[20vh] drop-shadow-xl" n={reward.visual?.n ?? (Number((reward.label.match(/[\d,\.\s]+/)?.[0] || "").replace(/[^\d]/g, "")) || 1)} />
              )}
            </div>
            <div className="mt-[2vh] text-[2.6vh] font-bold text-white/90">{reward.label}</div>
            <button onClick={() => { hapticLight(); onDone(); }} className="mt-[3vh] px-12 h-[5.8vh] rounded-full text-[2.4vh] font-black text-black" style={{ background: "linear-gradient(180deg,#2dffb0,#00c98a)" }}>CONTINUE</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
