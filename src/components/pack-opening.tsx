"use client";

// Otevírání balíčků ve stylu FC Mobile:
//  • velký balíček (> 6 karet): bez animace, jen 5 nejlepších + „+N“
//  • běžná karta: krátký, ale „šťavnatý“ odhal se zvukem a haptikou (každá edice má vlastní barvy a efekty)
//  • lepší karta (poslední / jediná): „walkout“ – tunel světel → vlajka → pozice → klub → úder karty
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import confetti from "canvas-confetti";
import Card3D from "@/components/Card3D";
import { hapticLight, hapticMedium, hapticHeavy } from "@/lib/haptics";
import { useLanguage } from "@/lib/i18n-context";
import { useClubs } from "@/lib/clubs";
import { packSparkle, packStep, packWhoosh, packShimmer, packSwell, packImpact, packWhipSound, packCharge, packReveal, packMusic, packEditionHit } from "@/lib/ui-sounds";


type Theme = { name: string; a: string; b: string; glow: string; confetti: string[]; flake?: string; base: number };
const THEMES: Record<string, Theme> = {
  default: { name: "BAZANT", a: "#ffd400", b: "#5a4700", glow: "#ffe566", confetti: ["#ffd400", "#ffffff", "#ffb400", "#fff3b0"], base: 1 },
  basic: { name: "BASIC", a: "#d9c7a8", b: "#5b4a38", glow: "#e6d5b5", confetti: ["#d9c7a8", "#ffffff", "#9b8467"], base: 0.9 },
  bronz: { name: "BRONZ", a: "#ffb066", b: "#7a3f12", glow: "#ff9a4a", confetti: ["#ffb066", "#ff7a2a", "#ffe0c0"], base: 0.95 },
  silver: { name: "SILVER", a: "#eef5ff", b: "#6f7c8c", glow: "#cfe6ff", confetti: ["#eef5ff", "#aecbe8", "#ffffff"], base: 1.05 },
  gold: { name: "GOLD", a: "#ffe27a", b: "#a8700f", glow: "#ffd34d", confetti: ["#ffe27a", "#ffb400", "#ffffff", "#fff3b0"], base: 1.15 },
  advent: { name: "ADVENT", a: "#ff5a68", b: "#0f6b38", glow: "#ff6b6b", confetti: ["#ff5a68", "#1fbf5a", "#ffe27a", "#ffffff"], flake: "🎄", base: 1.1 },
  winter_chronicle: { name: "WINTER", a: "#a9e7ff", b: "#1f5fa8", glow: "#7fd8ff", confetti: ["#a9e7ff", "#ffffff", "#5fb8ff"], flake: "❄", base: 1.2 },
};
const themeOf = (c: any): Theme => THEMES[c?.edition || "basic"] || THEMES.basic;
const tierOf = (c: any): number => {
  const o = c?.overall || 0, ed = c?.edition || "basic";
  let t = 0;
  if (ed === "bronz" || ed === "silver" || o >= 12) t = 1;
  if (ed === "gold" || ed === "advent" || ed === "winter_chronicle" || o >= 18) t = 2;
  if (o >= 24) t = 3;
  return t;
};
const POS_LABEL: Record<string, string> = { GK: "BRANKÁŘ", CB: "STOPER", LB: "LEVÝ OBRÁNCE", RB: "PRAVÝ OBRÁNCE", LWB: "LEVÝ KRAJNÍ OBRÁNCE", RWB: "PRAVÝ KRAJNÍ OBRÁNCE", CDM: "DEFENZIVNÍ ZÁLOŽNÍK", CM: "STŘEDNÍ ZÁLOŽNÍK", CAM: "OFENZIVNÍ ZÁLOŽNÍK", LM: "LEVÝ ZÁLOŽNÍK", RM: "PRAVÝ ZÁLOŽNÍK", LW: "LEVÉ KŘÍDLO", RW: "PRAVÉ KŘÍDLO", LF: "LEVÝ ÚTOČNÍK", RF: "PRAVÝ ÚTOČNÍK", CF: "SPOJKA", ST: "ÚTOČNÍK" };
const countryName = (cc?: string) => { try { return cc ? (new Intl.DisplayNames(["cs"], { type: "region" }).of(cc.toUpperCase()) || cc.toUpperCase()) : ""; } catch { return (cc || "").toUpperCase(); } };
const safe = (fn: () => void) => { try { fn(); } catch { /* haptika/zvuk nesmí zablokovat otevření */ } };

function burstConfetti(th: Theme, tier: number) {
  safe(() => {
    const n = 50 + tier * 60;
    confetti({ particleCount: n, spread: 85 + tier * 10, startVelocity: 42, origin: { y: 0.55 }, colors: th.confetti, ticks: 160 });
    if (tier >= 2) { confetti({ particleCount: 40, angle: 60, spread: 60, origin: { x: 0, y: 0.7 }, colors: th.confetti }); confetti({ particleCount: 40, angle: 120, spread: 60, origin: { x: 1, y: 0.7 }, colors: th.confetti }); }
    if (th.flake && (confetti as any).shapeFromText) {
      const shape = (confetti as any).shapeFromText({ text: th.flake, scalar: 2 });
      confetti({ particleCount: 26, spread: 120, startVelocity: 22, gravity: 0.45, origin: { y: 0.2 }, shapes: [shape], scalar: 2, ticks: 260 });
    }
  });
}

function Pack({ th, glow = 0 }: { th: Theme; glow?: number }) {
  return (
    <div className="relative w-[15vh] aspect-[0.62] rounded-[0.9vh] overflow-hidden"
      style={{ background: `linear-gradient(160deg,${th.b} 0%,#0a1a22 60%,#050d12 100%)`, border: `0.28vh solid ${th.a}`,
        boxShadow: `0 0 ${2 + glow * 7}vh ${th.glow}${glow ? "" : "66"}, inset 0 0 2vh rgba(0,0,0,0.5)` }}>
      <div className="absolute inset-x-0 top-0 h-[7%] bg-gradient-to-b from-white/50 to-white/5" />
      <div className="absolute -left-[10%] top-[18%] w-[130%] h-[9%] -rotate-[28deg] opacity-90" style={{ background: `linear-gradient(90deg,${th.a},${th.glow})` }} />
      <div className="absolute -left-[10%] top-[34%] w-[130%] h-[3%] -rotate-[28deg] bg-white/70" />
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="w-[48%] aspect-square rounded-full bg-white/90 flex items-center justify-center shadow-[0_0_2vh_rgba(255,255,255,0.6)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" className="w-[78%] h-[78%] object-contain" />
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-[6%] text-center fc-head text-[1.7vh] tracking-widest" style={{ color: th.a }}>{th.name === "BAZANT" ? "BS" : th.name}</div>
      <div className="absolute inset-x-0 bottom-0 h-[20%] bg-gradient-to-t from-black/50 to-transparent" />
    </div>
  );
}

function Pill({ children, onClick, pulse }: { children: React.ReactNode; onClick: () => void; pulse?: boolean }) {
  return (
    <motion.button onClick={(e) => { e.stopPropagation(); onClick(); }}
      animate={pulse ? { scale: [1, 1.06, 1] } : undefined}
      transition={pulse ? { duration: 1.1, repeat: Infinity, ease: "easeInOut" } : undefined}
      whileTap={{ scale: 0.94 }}
      className="px-[5vh] h-[6.2vh] text-[2.4vh] font-bold uppercase tracking-wider rounded-full"
      style={{ background: "linear-gradient(90deg,#00ff85,#19d3d6)", color: "#04281a" }}>
      {children}
    </motion.button>
  );
}

/* ───────────────────────── v2: kinematografie podle FC Mobile ───────────────────────── */
type Prop = "ball" | "medal" | "bauble" | "ice";
const PROP_OF: Record<string, Prop> = { default: "medal", basic: "ball", bronz: "medal", silver: "medal", gold: "medal", advent: "bauble", winter_chronicle: "ice" };
const CINE_MIN = 15; // od tohoto OVR (včetně) se hraje plná animace
const HEX = "polygon(25% 3%,75% 3%,98% 50%,75% 97%,25% 97%,2% 50%)";

/** Kotouč / předmět edice (míč, medaile, vánoční koule, ledový krystal) — dovnitř jde vlajka / pozice / klub */
function Disc({ th, ed, size = "34vh", children }: { th: Theme; ed?: string; size?: string; children?: React.ReactNode }) {
  const p = PROP_OF[ed || "basic"] || "ball";
  const inner = (inset: string, clip?: string) => (
    <div className="absolute flex items-center justify-center overflow-hidden" style={{ inset, borderRadius: clip ? 0 : "50%", clipPath: clip }}>{children}</div>
  );
  return (
    <div className="relative" style={{ width: size, height: size }}>
      {p === "ball" && (<>
        <div className="absolute inset-0 rounded-full" style={{ background: "radial-gradient(circle at 35% 30%,#fff 0%,#e9e9e9 45%,#8d8d8d 100%)", boxShadow: `0 0 6vh ${th.glow}88` }} />
        <svg viewBox="0 0 100 100" className="absolute inset-0"><g fill="#16181c" opacity=".9">
          {[0, 72, 144, 216, 288].map(a => <polygon key={a} transform={`rotate(${a} 50 50)`} points="50,2 58,12 50,20 42,12" />)}
          {[36, 108, 180, 252, 324].map(a => <polygon key={a} transform={`rotate(${a} 50 50)`} points="50,86 58,96 50,102 42,96" />)}
        </g></svg>
        {inner("14%")}
      </>)}
      {p === "medal" && (<>
        <div className="absolute inset-0 rounded-full" style={{ background: `conic-gradient(from 20deg,${th.a},${th.b},${th.glow},${th.b},${th.a},${th.glow},${th.b},${th.a})`, boxShadow: `0 0 7vh ${th.glow}99, inset 0 0 2vh #0008` }} />
        <div className="absolute rounded-full" style={{ inset: "7%", border: "0.5vh solid #0006", background: "radial-gradient(circle at 40% 35%,#ffffff55,#0000 60%)" }} />
        <div className="absolute rounded-full" style={{ inset: "13%", background: "radial-gradient(circle,#10202a,#04090d)", boxShadow: "inset 0 0 3vh #000" }} />
        {inner("16%")}
      </>)}
      {p === "bauble" && (<>
        <div className="absolute left-1/2 -translate-x-1/2 -top-[7%] w-[16%] h-[11%] rounded-[0.5vh]" style={{ background: "linear-gradient(90deg,#9a6a14,#ffe27a,#9a6a14)" }} />
        <div className="absolute left-1/2 -translate-x-1/2 -top-[13%] w-[9%] h-[9%] rounded-full border-[0.4vh] border-[#ffe27a]" />
        <div className="absolute inset-0 rounded-full" style={{ background: `radial-gradient(circle at 33% 28%,#fff 0%,${th.glow} 12%,${th.a} 42%,${th.b} 100%)`, boxShadow: `0 0 7vh ${th.glow}99` }} />
        <div className="absolute inset-[6%] rounded-full border-[0.4vh] border-white/30" />
        {inner("19%")}
      </>)}
      {p === "ice" && (<>
        <div className="absolute inset-0" style={{ clipPath: HEX, background: `linear-gradient(135deg,#f2fdff,${th.a} 38%,${th.glow} 60%,${th.b})`, filter: `drop-shadow(0 0 3vh ${th.glow})` }} />
        <div className="absolute inset-0 opacity-50" style={{ clipPath: HEX, background: "repeating-linear-gradient(60deg,transparent 0 9%,#ffffff88 9% 9.6%)" }} />
        <div className="absolute inset-[12%] opacity-70" style={{ clipPath: HEX, background: "linear-gradient(200deg,#ffffffaa,#1f5fa855)" }} />
        {inner("20%", HEX)}
      </>)}
    </div>
  );
}

/** Rotující paprsky */
function Rays({ color, opacity = 0.35, dur = 28 }: { color: string; opacity?: number; dur?: number }) {
  return (
    <motion.div className="absolute left-1/2 top-1/2 pointer-events-none" style={{ width: "230vh", height: "230vh", marginLeft: "-115vh", marginTop: "-115vh", opacity,
      background: `repeating-conic-gradient(from 0deg,${color} 0deg 5deg,transparent 5deg 16deg)`, WebkitMaskImage: "radial-gradient(circle,#000 0%,transparent 62%)", maskImage: "radial-gradient(circle,#000 0%,transparent 62%)" }}
      animate={{ rotate: 360 }} transition={{ duration: dur, repeat: Infinity, ease: "linear" }} />
  );
}
/** Rozbíhající se vlny (jako ve FC Mobile za kotoučem) */
function Ripples({ color, n = 5 }: { color: string; n?: number }) {
  return (
    <>{Array.from({ length: n }).map((_, i) => (
      <motion.div key={i} className="absolute left-1/2 top-1/2 rounded-full pointer-events-none" style={{ border: `0.35vh solid ${color}`, translateX: "-50%", translateY: "-50%" }}
        initial={{ width: "30vh", height: "30vh", opacity: 0.7 }} animate={{ width: "150vh", height: "150vh", opacity: 0 }} transition={{ duration: 2.4, delay: i * 0.48, repeat: Infinity, ease: "easeOut" }} />
    ))}</>
  );
}
/** Jiskry stoupající vzhůru */
function Sparks({ color, n = 26 }: { color: string; n?: number }) {
  return (
    <>{Array.from({ length: n }).map((_, i) => (
      <motion.span key={i} className="absolute rounded-full pointer-events-none" style={{ left: `${(i * 37 + 11) % 100}%`, bottom: "-2vh", width: `${0.5 + (i % 3) * 0.35}vh`, height: `${0.5 + (i % 3) * 0.35}vh`, background: color, boxShadow: `0 0 1vh ${color}` }}
        animate={{ y: ["0vh", `-${55 + (i % 5) * 14}vh`], opacity: [0, 1, 0] }} transition={{ duration: 2.2 + (i % 4) * 0.5, delay: (i % 9) * 0.28, repeat: Infinity, ease: "easeOut" }} />
    ))}</>
  );
}

/** Kabina / hala (úvodní scéna, kamera jede dopředu a vzadu zazáří světlo) */
function Hall({ th }: { th: Theme }) {
  return (
    <motion.div className="absolute inset-0" initial={{ scale: 1 }} animate={{ scale: 1.7 }} transition={{ duration: 1.7, ease: "easeIn" }}>
      <svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 w-full h-full">
        <defs>
          <radialGradient id="hallBg" cx="50%" cy="52%" r="70%"><stop offset="0" stopColor={th.b} /><stop offset="1" stopColor="#02060a" /></radialGradient>
          <radialGradient id="hallSpot" cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor={th.glow} stopOpacity="0" /></radialGradient>
        </defs>
        <rect width="160" height="90" fill="url(#hallBg)" />
        <ellipse cx="80" cy="6" rx="42" ry="9" fill="none" stroke={th.a} strokeWidth="1.2" opacity=".8" />
        <ellipse cx="80" cy="6" rx="30" ry="6" fill="none" stroke={th.glow} strokeWidth=".6" opacity=".7" />
        {Array.from({ length: 13 }).map((_, i) => {
          const x = 8 + i * 11.2; const d = Math.abs(i - 6) / 6;
          return (<g key={i} opacity={0.45 + (1 - d) * 0.55}>
            <rect x={x} y={30 + d * 3} width="9" height={24 - d * 4} fill="#06121c" stroke={th.glow} strokeWidth=".4" />
            <path d={`M${x + 1.5} ${33 + d * 3} l2 -1.6 h3 l2 1.6 l1.4 2.6 l-1.8 1 v6 h-6.4 v-6 l-1.8 -1z`} fill={th.a} opacity=".75" />
          </g>);
        })}
        <polygon points="0,90 160,90 160,60 0,60" fill="#04101a" opacity=".85" />
        {Array.from({ length: 15 }).map((_, i) => <line key={i} x1="80" y1="58" x2={-40 + i * 17} y2="90" stroke={th.glow} strokeWidth=".25" opacity=".45" />)}
        {[62, 68, 76, 86].map(y => <line key={y} x1="0" y1={y} x2="160" y2={y} stroke={th.glow} strokeWidth=".2" opacity=".35" />)}
        <motion.circle cx="80" cy="46" r="10" fill="url(#hallSpot)" animate={{ r: [4, 24], opacity: [0.2, 1, 1] }} transition={{ duration: 1.5, delay: 0.5 }} />
      </svg>
    </motion.div>
  );
}


/** 3D kovová chodba (CSS perspektiva): zlaté panely, žebra, světelné pruhy v podlaze, jízda dopředu */
function Tunnel({ th, speed = 1, lit = 3, ed = "default" }: { th: Theme; speed?: number; lit?: number; ed?: string }) {
  const W = 190, H = 104, L = 520, P = 22; // vh — chodba přes celou obrazovku
  const dur = 1.1 / speed;
  const plane = (tf: string, w: number, h: number, children: any, extra: any = {}) => (
    <div className="absolute left-1/2 top-1/2" style={{ width: `${w}vh`, height: `${h}vh`, marginLeft: `-${w / 2}vh`, marginTop: `-${h / 2}vh`, transform: tf, overflow: "hidden", ...extra }}>{children}</div>
  );
  const wallBase = `linear-gradient(180deg,#14110a 0%,${th.b} 22%,${th.a}66 50%,${th.b} 78%,#0b0905 100%)`;
  const ribs = `linear-gradient(90deg,#050403 0 6%,#2b2410 6% 9%,transparent 9% 100%)`;
  const diag = ed === "bronz" ? `repeating-linear-gradient(90deg,transparent 0 4vh,${th.glow}44 4vh 4.6vh,transparent 4.6vh 8vh)`
    : ed === "silver" ? `repeating-linear-gradient(62deg,transparent 0 5vh,${th.glow}55 5vh 5.5vh,transparent 5.5vh 11vh),repeating-linear-gradient(-62deg,transparent 0 5vh,${th.glow}33 5vh 5.4vh,transparent 5.4vh 11vh)`
    : ed === "gold" ? `repeating-linear-gradient(62deg,transparent 0 2.6vh,${th.glow}66 2.6vh 3vh,transparent 3vh 6vh)`
    : `repeating-linear-gradient(62deg,transparent 0 5vh,${th.glow}55 5vh 5.5vh,transparent 5.5vh 11vh)`;
  const wall = (rot: string, x: number) => plane(`translate3d(${x}vh,0,-${L / 2}vh) rotateY(${rot})`, L, H, (
    <>
      <div className="absolute inset-0" style={{ background: wallBase }} />
      <motion.div className="absolute top-0 bottom-0 left-0" style={{ width: `${L + P}vh`, willChange: "transform", backgroundImage: `${ribs},${diag}`, backgroundSize: `${P}vh 100%,${P}vh 100%,${P}vh 100%` }} animate={{ x: ["0vh", `-${P}vh`] }} transition={{ duration: dur, repeat: Infinity, ease: "linear" }} />
      <div className="absolute inset-x-0 top-0 h-[16%]" style={{ background: "linear-gradient(#000c,transparent)" }} />
      <div className="absolute inset-x-0 bottom-0 h-[14%]" style={{ background: "linear-gradient(transparent,#000c)" }} />
    </>
  ));
  const strip = (side: "l" | "r") => (
    <motion.div className="absolute bottom-0" style={{ top: `-${P / 2}vh`, willChange: "transform", [side === "l" ? "left" : "right"]: "3%", width: "1.2%", backgroundImage: `linear-gradient(180deg,${th.glow} 0 38%,transparent 38% 100%)`, backgroundSize: `100% ${P / 2}vh`, boxShadow: `0 0 1.2vh ${th.glow}` } as any} animate={{ y: ["0vh", `${P / 2}vh`] }} transition={{ duration: dur / 2, repeat: Infinity, ease: "linear" }} />
  );
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none" style={{ background: "#030302" }}>
      <div className="absolute inset-0" style={{ perspective: "70vh", perspectiveOrigin: "50% 50%" }}>
        <div className="absolute inset-0" style={{ transformStyle: "preserve-3d" }}>
          {plane(`translate3d(0,${H / 2}vh,-${L / 2}vh) rotateX(90deg)`, W, L, (
            <>
              <div className="absolute inset-0" style={{ background: "linear-gradient(90deg,#050403,#1a160c 30%,#26200f 50%,#1a160c 70%,#050403)" }} />
              <motion.div className="absolute inset-x-0" style={{ top: `-${P}vh`, height: `${L + P}vh`, willChange: "transform", backgroundImage: `linear-gradient(180deg,#000 0 4%,transparent 4% 100%)`, backgroundSize: `100% ${P}vh` }} animate={{ y: ["0vh", `${P}vh`] }} transition={{ duration: dur, repeat: Infinity, ease: "linear" }} />
              {strip("l")}{strip("r")}
              <div className="absolute inset-y-0 left-1/2 w-[0.5%] -ml-[0.25%]" style={{ background: `${th.a}55` }} />
            </>
          ))}
          {plane(`translate3d(0,-${H / 2}vh,-${L / 2}vh) rotateX(-90deg)`, W, L, (
            <>
              <div className="absolute inset-0" style={{ background: `linear-gradient(90deg,#050403,${th.b},#050403)` }} />
              <motion.div className="absolute inset-x-0 top-0" style={{ height: `${L + P}vh`, willChange: "transform", backgroundImage: `linear-gradient(180deg,#000 0 6%,transparent 6% 100%)`, backgroundSize: `100% ${P}vh` }} animate={{ y: ["0vh", `-${P}vh`] }} transition={{ duration: dur, repeat: Infinity, ease: "linear" }} />
              <div className="absolute inset-y-0 left-[42%] w-[16%]" style={{ background: `linear-gradient(90deg,transparent,${th.glow}aa,transparent)` }} />
            </>
          ))}
          {wall("90deg", -W / 2)}
          {wall("90deg", W / 2)}
        </div>
      </div>
      {/* světlo na konci chodby + mlha */}
      <motion.div className="absolute left-1/2 top-[50%] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ width: "34vh", height: "22vh", background: `radial-gradient(ellipse,#fff 0%,${th.glow}cc 25%,transparent 68%)`, filter: "blur(1vh)" }} animate={{ opacity: [0.55, 1, 0.55], scale: [0.9, 1.12, 0.9] }} transition={{ duration: 1.6, repeat: Infinity }} />
      <div className="absolute inset-0" style={{ background: "radial-gradient(ellipse at 50% 50%,transparent 38%,#000d 100%)" }} />
      {/* postupné rozsvěcení: díra ve tmě roste směrem k nám */}
      <motion.div className="absolute left-1/2 top-1/2" style={{ width: "260vh", height: "260vh", marginLeft: "-130vh", marginTop: "-130vh", background: "radial-gradient(circle,transparent 0%,transparent 14%,#000f 36%,#000 52%)", willChange: "transform" }} initial={false} animate={{ scale: lit, opacity: lit >= 2.6 ? 0 : 1 }} transition={{ duration: 1.1, ease: "easeInOut" }} />
      <Sparks color={th.glow} n={14} />
    </div>
  );
}
/** Padající emoji (vánoční dárky / sníh) */
function Rain({ items, n = 24 }: { items: string[]; n?: number }) {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      {Array.from({ length: n }).map((_, i) => (
        <motion.span key={i} className="absolute" style={{ left: `${(i * 41 + 7) % 100}%`, top: "-9vh", fontSize: `${3 + (i % 4) * 1.4}vh`, opacity: 0.9 }}
          animate={{ y: ["0vh", "118vh"], rotate: [0, (i % 2 ? 1 : -1) * 220] }} transition={{ duration: 5 + (i % 5) * 1.3, delay: -(i % 9) * 0.9, repeat: Infinity, ease: "linear" }}>{items[i % items.length]}</motion.span>
      ))}
    </div>
  );
}
/** Úvodní scéna podle edice: advent = padající dárky, winter = sněžení + led, ostatní = chodba světla v barvě edice */
function Intro({ th, ed }: { th: Theme; ed: string }) {
  if (ed === "advent") return (<div className="absolute inset-0 overflow-hidden"><div className="absolute inset-0" style={{ background: "radial-gradient(120% 100% at 50% 40%,#7a1020 0%,#0a2a14 60%,#02060a 100%)" }} /><Rays color="#ffe27a44" opacity={0.5} dur={36} /><Ripples color="#ff6b6baa" n={4} /><Rain items={["🎁", "🎄", "🔔", "⭐", "🎀"]} /></div>);
  if (ed === "winter_chronicle") return (<div className="absolute inset-0 overflow-hidden"><div className="absolute inset-0" style={{ background: "radial-gradient(120% 100% at 50% 40%,#2a78c8 0%,#0b2a58 55%,#02060a 100%)" }} /><Rays color="#cfefff55" opacity={0.55} dur={44} /><Ripples color="#a9e7ffaa" n={4} /><Rain items={["❄", "❅", "❆", "✦"]} n={34} /></div>);
  return <Tunnel th={th} speed={ed === "gold" ? 1.4 : 1} ed={ed} />;
}

/** Pozadí kroků: gradient edice + paprsky + jiskry */
function StepBg({ th, ripples = true }: { th: Theme; ripples?: boolean }) {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      <div className="absolute inset-0" style={{ background: `radial-gradient(120% 100% at 50% 40%,${th.b} 0%,#05121a 78%)` }} />
      <div className="absolute inset-x-0 bottom-0 h-[40%]" style={{ background: `linear-gradient(to top,${th.a}33,transparent)` }} />
      <Rays color={`${th.a}55`} opacity={0.5} />
      {ripples && <Ripples color={`${th.a}aa`} />}
      <Sparks color={th.a} n={20} />
    </div>
  );
}

const whip = {
  initial: { x: "55vw", opacity: 0, filter: "blur(16px)", scale: 1.15 },
  animate: { x: 0, opacity: 1, filter: "blur(0px)", scale: 1 },
  exit: { x: "-55vw", opacity: 0, filter: "blur(16px)", scale: 0.9 },
  transition: { duration: 0.32, ease: [0.2, 0.9, 0.25, 1] as any },
};

function Pitch({ th }: { th: Theme }) { return <div className="absolute inset-x-0 bottom-0 h-[22%] pointer-events-none" style={{ background: `linear-gradient(to top,${th.glow}55,transparent)` }} />; }

/** Pyro fontány + světelné sloupy za kartou */
function Pyro({ th }: { th: Theme }) {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      {[-34, -22, -11, 11, 22, 34].map((a, i) => (
        <motion.div key={a} className="absolute bottom-0 origin-bottom" style={{ left: "50%", width: "10vh", height: "100vh", marginLeft: "-5vh", rotate: a, background: `linear-gradient(to top,${th.glow}aa,transparent 85%)`, filter: "blur(1.2vh)" }}
          animate={{ opacity: [0.1, 0.55, 0.1] }} transition={{ duration: 2.4, delay: i * 0.3, repeat: Infinity }} />
      ))}
      {[8, 18, 28, 72, 82, 92].map((x, i) => (
        <motion.div key={x} className="absolute origin-bottom" style={{ left: `${x}%`, bottom: "6vh", width: "1.1vh", height: "46vh", background: "linear-gradient(to top,#fff,#ffe9a6 30%,transparent)", boxShadow: `0 0 2vh ${th.glow}`, borderRadius: "1vh" }}
          initial={{ scaleY: 0, opacity: 0 }} animate={{ scaleY: [0, 1, 0.6, 0], opacity: [0, 1, 0.8, 0] }} transition={{ duration: 1.6, delay: 0.25 + (i % 3) * 0.35, repeat: Infinity, repeatDelay: 1.1 + (i % 2) * 0.4, ease: "easeOut" }} />
      ))}
      <Sparks color="#fff3b0" n={30} />
    </div>
  );
}

function CountUp({ to, color }: { to: number; color: string }) {
  const [v, setV] = useState(0);
  useEffect(() => { let r = 0; const t0 = performance.now(); const tick = (t: number) => { const p = Math.min(1, (t - t0) / 700); setV(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) r = requestAnimationFrame(tick); }; r = requestAnimationFrame(tick); return () => cancelAnimationFrame(r); }, [to]);
  return <span style={{ color }}>{v}</span>;
}

type Stage2 = "pack" | "burst" | "cine" | "quick" | "summary";
const STEP_MS = [1500, 1700, 1700, 1900, 2600];

export default function PackOpening({ cards, title, onClose }: { cards: any[]; title?: string; onClose: () => void }) {
  const { t } = useLanguage();
  const clubs = useClubs();
  const tt = (k: string, fb: string) => { const v = (t as any)(k); return !v || v === k ? fb : v; };

  const list = useMemo(() => [...cards].sort((a, b) => (a.overall || 0) - (b.overall || 0)), [cards]); // nejlepší nakonec
  const n = list.length;
  const bulk = n > 6;
  const best = list[n - 1];
  const eds = Array.from(new Set(list.map(c => c.edition || "basic")));
  // balíček jedné konkrétní edice = animace té edice; smíšený / basic balíček = výchozí žlutá chodba
  const sceneEd = eds.length === 1 && eds[0] !== "basic" && THEMES[eds[0]] ? eds[0] : "default";
  const th = THEMES[sceneEd];
  const [stage, setStage] = useState<Stage2>(bulk ? "summary" : "pack");
  const [idx, setIdx] = useState(0);
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState(0); // fáze rozbalení balíčku
  const [flash, setFlash] = useState(false);
  const [shake, setShake] = useState(0);
  const heading = title || tt("shop.packClosedTitle", "PACK");
  const card = list[idx];
  const cth = th;
  const ctier = tierOf(card);
  const club = card?.clubId ? clubs[card.clubId] : undefined;
  const hasClub = !!club;
  const modeOf = (i: number): Stage2 => ((list[i]?.overall || 0) >= CINE_MIN ? "cine" : "quick");
  const fast = !(best && (best.overall || 0) >= CINE_MIN);
  const k = fast ? 0.4 : 1;
  const blink = (ms = 150) => { setFlash(true); setTimeout(() => setFlash(false), ms); };

  useEffect(() => { if (bulk) safe(() => { packWhoosh(); packSparkle(th.base, 6); hapticMedium(); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!cards.length) onClose(); }, [cards.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // rozbalení balíčku: nafouknutí → skleněná vlna → paprsky + zoom → bílý záblesk → první karta
  useEffect(() => {
    if (stage !== "burst") return;
    const T: any[] = [];
    safe(() => { packShimmer(th.base); hapticMedium(); });
    T.push(setTimeout(() => { setPhase(1); safe(() => { packSwell(1.3, th.base); hapticLight(); }); }, 650 * k));
    T.push(setTimeout(() => { setPhase(2); safe(() => { packImpact(0, th.base); packEditionHit(sceneEd, false); hapticHeavy(); }); setShake(s => s + 1); }, 1500 * k));
    T.push(setTimeout(() => { setPhase(3); safe(() => { packWhipSound(); hapticMedium(); }); }, 2300 * k));
    T.push(setTimeout(() => { setFlash(true); }, 2800 * k));
    T.push(setTimeout(() => { setFlash(false); setIdx(0); setStep(0); setStage(modeOf(0)); }, 3150 * k));
    return () => T.forEach(clearTimeout);
  }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps

  // kinematografie: hala → vlajka → pozice → klub → nabíjení → odhalení
  useEffect(() => {
    if (stage !== "cine") return;
    let tm: any;
    const next = (to: number, ms: number) => { tm = setTimeout(() => setStep(to), ms); };
    if (step === 0) { safe(() => { packSwell(1.7, cth.base); hapticLight(); }); next(1, STEP_MS[0]); }
    else if (step === 1) { safe(() => { packImpact(0, cth.base); packWhipSound(); hapticMedium(); }); next(2, STEP_MS[1]); }
    else if (step === 2) { safe(() => { packImpact(1, cth.base); packWhipSound(); hapticMedium(); }); next(hasClub ? 3 : 4, STEP_MS[2]); }
    else if (step === 3) { safe(() => { packImpact(2, cth.base); packWhipSound(); hapticMedium(); }); next(4, STEP_MS[3]); }
    else if (step === 4) { safe(() => { packCharge(1.6, cth.base); hapticLight(); }); setShake(s => s + 1); tm = setTimeout(() => { setFlash(true); setTimeout(() => { setStep(5); setTimeout(() => setFlash(false), 60); }, 220); }, STEP_MS[4]); }
    else if (step === 5) { safe(() => { packReveal(ctier, cth.base); packEditionHit(sceneEd, true); hapticHeavy(); }); burstConfetti(cth, Math.max(2, ctier)); }
    return () => clearTimeout(tm);
  }, [stage, step, idx]); // eslint-disable-line react-hooks/exhaustive-deps

  // běžný odhal (OVR < 15): pomalejší, napínavý — nejdřív nabíjení (světlo + zvuk), pak výbuch a karta
  useEffect(() => {
    if (stage !== "quick") return;
    const T: any[] = [];
    setStep(0);
    safe(() => { packShimmer(cth.base); packCharge(0.6, cth.base); hapticLight(); });
    T.push(setTimeout(() => { setFlash(true); }, 450));
    T.push(setTimeout(() => {
      setStep(1); setFlash(false);
      safe(() => { packImpact(0, cth.base); packEditionHit(sceneEd, ctier >= 1); ctier >= 1 ? hapticMedium() : hapticLight(); });
      burstConfetti(cth, ctier === 0 ? 0 : 1);
    }, 540));
    if (n > 1) T.push(setTimeout(() => advance(), 2300));
    return () => T.forEach(clearTimeout);
  }, [stage, idx]); // eslint-disable-line react-hooks/exhaustive-deps

  // hudba: pozadí aplikace se ztlumí, hraje napínavá smyčka podle edice
  const stopMusic = useRef<null | (() => void)>(null);
  useEffect(() => {
    const want = stage === "burst" || (stage === "cine" && step < 5) || (stage === "quick" && step === 0);
    if (want && !stopMusic.current) stopMusic.current = packMusic(sceneEd, stage === "quick" ? 0.8 : 1);
    if (!want && stopMusic.current) { stopMusic.current(); stopMusic.current = null; }
  }, [stage, step]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    try { window.dispatchEvent(new CustomEvent("bz-duck", { detail: true })); } catch { /* */ }
    return () => { try { window.dispatchEvent(new CustomEvent("bz-duck", { detail: false })); } catch { /* */ } stopMusic.current?.(); stopMusic.current = null; };
  }, []);

  const open = () => { if (stage !== "pack") return; safe(() => hapticMedium()); setPhase(0); setStage("burst"); };
  const advance = () => {
    if (idx < n - 1) { const ni = idx + 1; setIdx(ni); setStep(0); setStage(modeOf(ni)); }
    else if (n === 1) onClose();
    else setStage("summary");
  };
  const skipCine = () => { if (stage === "cine" && step < 5) { blink(140); setStep(5); } };

  if (typeof document === "undefined") return null;
  const flagUrl = (c: any) => `https://flagcdn.com/w320/${(c?.nationality || "cz").toLowerCase()}.png`;

  const ui = (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[3000] pointer-events-auto fc-bg overflow-hidden flex flex-col items-center justify-center select-none"
      style={{ background: "#03141a" }} onClick={skipCine}>
      <motion.div key={shake} className="absolute inset-0 flex items-center justify-center" animate={{ x: [0, -7, 6, -4, 3, 0], y: [0, 4, -5, 3, -2, 0] }} transition={{ duration: 0.4 }}>
        <AnimatePresence mode="wait">
          {(stage === "pack" || stage === "burst") && (
            <motion.div key="pack" className="absolute inset-0 flex flex-col items-center justify-center" exit={{ opacity: 0 }} transition={{ duration: 0.1 }}>
              <div className="absolute inset-0 pointer-events-none">{fast ? <StepBg th={th} ripples={false} /> : <Intro th={th} ed={sceneEd} />}</div>
              {/* polární záře za balíčkem */}
              <motion.div className="absolute pointer-events-none rounded-full" style={{ width: "90vh", height: "70vh", left: "8%", top: "10%", background: `radial-gradient(circle,${th.a}77,transparent 65%)`, filter: "blur(5vh)" }} animate={{ x: [0, 40, 0], opacity: [0.6, 0.9, 0.6] }} transition={{ duration: 6, repeat: Infinity }} />
              <motion.div className="absolute pointer-events-none rounded-full" style={{ width: "80vh", height: "70vh", right: "8%", bottom: "6%", background: `radial-gradient(circle,${th.glow}66,transparent 65%)`, filter: "blur(5vh)" }} animate={{ x: [0, -40, 0], opacity: [0.5, 0.85, 0.5] }} transition={{ duration: 7, repeat: Infinity }} />
              <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: stage === "pack" ? 1 : 0.2, y: 0 }} transition={{ delay: 0.3, duration: 0.4 }} className="relative fc-head text-[2.8vh] text-white mb-[2vh] tracking-widest">{heading}</motion.div>
              <div className="relative flex items-center justify-center">
                {/* paprsky + skleněná rázová vlna */}
                {stage === "burst" && phase >= 2 && (
                  <motion.div className="absolute pointer-events-none" style={{ width: "160vh", height: "160vh", background: `repeating-conic-gradient(from 0deg,#fff 0deg 3deg,transparent 3deg 11deg)`, WebkitMaskImage: "radial-gradient(circle,#000,transparent 65%)", maskImage: "radial-gradient(circle,#000,transparent 65%)" }}
                    initial={{ scale: 0.1, opacity: 1, rotate: 0 }} animate={{ scale: 1.2, opacity: 0, rotate: 30 }} transition={{ duration: 0.9, ease: "easeOut" }} />
                )}
                {stage === "burst" && phase >= 1 && (
                  <motion.div className="absolute rounded-full pointer-events-none" style={{ background: "radial-gradient(circle,transparent 58%,rgba(255,255,255,0.18) 62%,rgba(255,255,255,0.6) 66%,transparent 70%)", border: "0.2vh solid rgba(255,255,255,0.35)" }}
                    initial={{ width: "14vh", height: "14vh", opacity: 0.95 }} animate={{ width: "95vh", height: "95vh", opacity: 0 }} transition={{ duration: 1, ease: "easeOut" }} />
                )}
                <motion.div initial={{ y: "-60vh", scale: 0.8, rotate: -6 }}
                  animate={stage === "pack" ? { y: 0, scale: 1, rotate: 0 }
                    : phase === 0 ? { scale: 1.16, y: 0, rotate: 0 }
                    : phase === 1 ? { scale: 0.88, rotate: [0, -3, 3, -2, 0] }
                    : phase === 2 ? { scale: 1.45, rotate: 0 }
                    : { scale: 2.6, opacity: 0.9 }}
                  transition={stage === "pack" ? { type: "spring", stiffness: 140, damping: 11 } : { duration: phase === 3 ? 0.65 : 0.62, ease: "easeOut" }}>
                  <motion.div animate={stage === "pack" ? { y: [0, -1.1, 0] } : undefined} transition={stage === "pack" ? { duration: 2.6, repeat: Infinity, ease: "easeInOut", delay: 0.8 } : undefined}>
                    <Pack th={th} glow={stage === "burst" ? 1 : 0} />
                  </motion.div>
                </motion.div>
              </div>
              <motion.div className="relative mt-[3vh] h-[6.2vh]" initial={{ opacity: 0, y: 12 }} animate={{ opacity: stage === "pack" ? 1 : 0, y: 0 }} transition={{ delay: 0.6 }}>
                <Pill onClick={open} pulse>{tt("shop.tapToOpen", "TAP TO OPEN")}</Pill>
              </motion.div>
            </motion.div>
          )}

          {stage === "cine" && card && (
            <motion.div key={`cine-${idx}`} className="absolute inset-0 overflow-hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
              {step < 5 && (
                <>
                  <motion.div className="absolute inset-0" animate={{ scale: 1 + step * 0.05 }} transition={{ duration: 1.4, ease: "easeOut" }}>
                    <Tunnel th={cth} ed={sceneEd} speed={1.5} lit={[0.4, 0.75, 1.1, 1.5, 2.8][step]} />
                  </motion.div>
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <AnimatePresence>
                      {step === 1 && (
                        <motion.div key="f" className="absolute" initial={{ scale: 0.1, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 2.6, opacity: 0 }} transition={{ duration: 0.55, ease: [0.2, 0.9, 0.3, 1] }}>
                          <Disc th={cth} ed={sceneEd} size="46vh">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={flagUrl(card)} alt="" className="w-full h-full object-cover" />
                          </Disc>
                        </motion.div>
                      )}
                      {step === 2 && (
                        <motion.div key="p" className="absolute fc-title leading-none" style={{ fontSize: "40vh", color: "#fff", textShadow: `0 0 5vh ${cth.glow}, 0.6vh 0.6vh 0 ${cth.b}` }} initial={{ scale: 0.1, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 2.6, opacity: 0 }} transition={{ duration: 0.55, ease: [0.2, 0.9, 0.3, 1] }}>{card.position || "CM"}</motion.div>
                      )}
                      {step === 3 && club && (
                        <motion.div key="c" className="absolute" initial={{ scale: 0.1, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 2.6, opacity: 0 }} transition={{ duration: 0.55, ease: [0.2, 0.9, 0.3, 1] }}>
                          <Disc th={cth} ed={sceneEd} size="46vh">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={club.logo} alt="" className="w-[92%] h-[92%] object-contain" />
                          </Disc>
                        </motion.div>
                      )}
                      {step === 4 && (
                        <motion.div key="d" className="absolute overflow-hidden" style={{ width: "62vh", height: "52vh", boxShadow: `0 0 6vh ${cth.glow}` }} initial={{ scale: 0.08, opacity: 0 }} animate={{ scale: 1.5, opacity: 1 }} transition={{ duration: 2.1, ease: "easeIn" }}>
                          <div className="absolute inset-0" style={{ background: `radial-gradient(circle,#fff,${cth.glow} 45%,${cth.a})` }} />
                          {[0, 1].map(side => (
                            <motion.div key={side} className="absolute inset-y-0 w-1/2" style={{ [side ? "right" : "left"]: 0, background: `linear-gradient(${side ? 270 : 90}deg,#0b0a06,#1b1608 55%,${cth.b})`, borderRight: side ? undefined : `0.4vh solid ${cth.a}`, borderLeft: side ? `0.4vh solid ${cth.a}` : undefined } as any}
                              initial={{ x: 0 }} animate={{ x: side ? "100%" : "-100%" }} transition={{ delay: 1.5, duration: 0.6, ease: [0.7, 0, 0.2, 1] }} />
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </>
              )}
              <AnimatePresence mode="wait">
                {step >= 5 && (
                  <motion.div key="s5" className="absolute inset-0 flex items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                    <div className="absolute inset-0" style={{ background: `radial-gradient(120% 100% at 50% 35%,${cth.b} 0%,#04101a 70%)` }} />
                    <Rays color={`${cth.a}44`} opacity={0.45} dur={40} />
                    <Pitch th={cth} />
                    <Pyro th={cth} />
                    <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
                      {[0, 1].map(side => (
                        <motion.div key={side} className="absolute inset-y-0 w-1/2" style={{ [side ? "right" : "left"]: 0, background: `linear-gradient(${side ? 270 : 90}deg,#0b0a06 0%,#1b1608 55%,${cth.b} 100%)`, borderLeft: side ? `0.5vh solid ${cth.a}` : undefined, borderRight: side ? undefined : `0.5vh solid ${cth.a}`, boxShadow: `inset 0 0 6vh #000, 0 0 5vh ${cth.glow}` } as any}
                          initial={{ x: 0 }} animate={{ x: side ? "102%" : "-102%" }} transition={{ delay: 0.35, duration: 1.2, ease: [0.7, 0, 0.2, 1] }}>
                          <div className="absolute inset-0" style={{ backgroundImage: `repeating-linear-gradient(0deg,#0006 0 0.4vh,transparent 0.4vh 9vh),repeating-linear-gradient(${side ? 62 : -62}deg,transparent 0 6vh,${cth.glow}33 6vh 6.5vh)` }} />
                        </motion.div>
                      ))}
                      <motion.div className="absolute inset-y-0 left-1/2 w-[2vh] -translate-x-1/2" style={{ background: `linear-gradient(90deg,transparent,#fff,transparent)`, filter: "blur(0.6vh)" }} initial={{ opacity: 1, scaleX: 1 }} animate={{ opacity: 0, scaleX: 12 }} transition={{ delay: 0.35, duration: 1.2 }} />
                    </div>

                    <motion.div className="relative flex flex-col items-center" initial={{ scale: 2.6, opacity: 0, filter: "brightness(4) blur(6px)" }} animate={{ scale: 1, opacity: 1, filter: "brightness(1) blur(0px)" }} transition={{ type: "spring", stiffness: 110, damping: 13 }}>
                      {[0, 1].map(r => <motion.div key={r} className="absolute rounded-full border-4 pointer-events-none" style={{ borderColor: cth.a, top: "30%" }} initial={{ width: "20vh", height: "20vh", opacity: 0.9 }} animate={{ width: "120vh", height: "120vh", opacity: 0 }} transition={{ duration: 1.1, delay: r * 0.25 }} />)}
                      <motion.div className="absolute inset-[-28%] rounded-full pointer-events-none" style={{ background: `radial-gradient(circle,${cth.glow}88,transparent 62%)` }} animate={{ scale: [0.9, 1.15, 1], opacity: [0.5, 1, 0.8] }} transition={{ duration: 1.5, repeat: Infinity, repeatType: "reverse" }} />
                      <div className="relative w-[46vh] overflow-hidden"><Card3D card={card} owned={true} />
                        <motion.div className="absolute inset-y-0 w-[40%] pointer-events-none" style={{ background: "linear-gradient(100deg,transparent,rgba(255,255,255,0.55),transparent)", transform: "skewX(-18deg)" }} initial={{ left: "-60%" }} animate={{ left: "140%" }} transition={{ duration: 0.9, delay: 0.5, repeat: Infinity, repeatDelay: 3 }} />
                      </div>
                      <div className="absolute -bottom-[3vh] w-[44vh] h-[5vh] rounded-full pointer-events-none" style={{ background: `radial-gradient(ellipse,${cth.glow}cc,transparent 70%)`, filter: "blur(0.8vh)" }} />
                      
                      <motion.div className="relative mt-[5vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.6 }}>
                        <Pill onClick={advance}>{idx < n - 1 ? tt("shop.nextCard", "CONTINUE") : tt("common.close", "CONTINUE")}</Pill>
                      </motion.div>
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>
              {step < 5 && <div className="absolute bottom-[3vh] inset-x-0 text-center text-white/40 text-[1.8vh] tracking-widest">TAP = PŘESKOČIT</div>}
            </motion.div>
          )}

          {stage === "quick" && card && (
            <motion.div key={`quick-${idx}`} className="absolute inset-0 flex items-center justify-center overflow-hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
              <div className="absolute inset-0" style={{ background: `radial-gradient(circle at 50% 45%,${cth.b} 0%,#03141a 72%)` }} />
              <Rays color={`${cth.a}44`} opacity={0.5} dur={step === 0 ? 7 : 22} />
              {step === 0 && (
                <>
                  <motion.div className="absolute rounded-full" style={{ background: `radial-gradient(circle,#fff,${cth.glow} 40%,transparent 70%)` }} initial={{ width: "4vh", height: "4vh", opacity: 0.4 }} animate={{ width: "60vh", height: "60vh", opacity: 1 }} transition={{ duration: 0.5, ease: "easeIn" }} />
                  <Sparks color="#fff" n={22} />
                </>
              )}
              {step >= 1 && (
                <>
                  {[0, 1, 2].map(r => <motion.div key={r} className="absolute rounded-full pointer-events-none" style={{ border: `0.4vh solid ${cth.a}`, left: "50%", top: "45%", translateX: "-50%", translateY: "-50%" }} initial={{ width: "18vh", height: "18vh", opacity: 0.85 }} animate={{ width: "100vh", height: "100vh", opacity: 0 }} transition={{ duration: 1.3, delay: 0.1 + r * 0.22, ease: "easeOut" }} />)}
                  <Sparks color={cth.a} n={14} />
                  <motion.div className="relative flex flex-col items-center" initial={{ scale: 2.4, opacity: 0, rotate: -8, filter: "blur(12px)" }} animate={{ scale: 1, opacity: 1, rotate: 0, filter: "blur(0px)" }} transition={{ type: "spring", stiffness: 120, damping: 14 }}>
                    <motion.div className="absolute inset-[-20%] rounded-full pointer-events-none" style={{ background: `radial-gradient(circle,${cth.glow}77,transparent 65%)` }} animate={{ scale: [0.8, 1.2, 1], opacity: [0, 1, 0.75] }} transition={{ duration: 1 }} />
                    <div className="relative w-[40vh] overflow-hidden"><Card3D card={card} owned={true} />
                      <motion.div className="absolute inset-y-0 w-[45%] pointer-events-none" style={{ background: "linear-gradient(100deg,transparent,rgba(255,255,255,0.6),transparent)", transform: "skewX(-18deg)" }} initial={{ left: "-60%" }} animate={{ left: "150%" }} transition={{ duration: 1, delay: 0.5 }} />
                    </div>
                    {n > 1 && <div className="relative text-white/50 text-[1.6vh] mt-[1.2vh]">{idx + 1} / {n}</div>}
                    {n === 1 && <motion.div className="relative mt-[3vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.3 }}><Pill onClick={advance}>{tt("common.close", "CONTINUE")}</Pill></motion.div>}
                  </motion.div>
                </>
              )}
              {n > 1 && step >= 1 && <button className="absolute right-[4vw] bottom-[4vh] text-white/60 text-[2vh] px-4 py-2" onClick={(e) => { e.stopPropagation(); advance(); }}>DÁL ›</button>}
            </motion.div>
          )}

          {stage === "summary" && (
            <motion.div key="summary" className="w-full h-full flex flex-col items-center justify-center px-[4vw]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <div className="fc-head text-[3vh] text-white mb-[2vh]">{tt("shop.cardsObtained", "REWARDS")}</div>
              <div className="flex flex-wrap justify-center items-center gap-[2vh] max-h-[68vh] overflow-y-auto">
                {(bulk ? list.slice(-5).reverse() : [...list].reverse()).map((c, i) => (
                  <motion.div key={`${c.id}-${i}`} className="w-[17vh]" initial={{ opacity: 0, scale: 0.5, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ delay: i * 0.08, type: "spring", stiffness: 180, damping: 14 }}>
                    <Card3D card={c} owned={true} />
                  </motion.div>
                ))}
                {bulk && (
                  <motion.div className="w-[17vh] aspect-[0.77] rounded-[1vh] flex flex-col items-center justify-center border-2" style={{ borderColor: th.a, background: `${th.b}55` }}
                    initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.5, type: "spring" }}>
                    <div className="fc-title text-[8vh] leading-none" style={{ color: th.a }}>+{n - 5}</div>
                    <div className="fc-head text-[2vh] text-white/70">DALŠÍCH KARET</div>
                  </motion.div>
                )}
              </div>
              <div className="mt-[3vh]"><Pill onClick={() => { safe(hapticMedium); onClose(); }}>{tt("common.close", "CONTINUE")}</Pill></div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      <AnimatePresence>
        {flash && <motion.div className="absolute inset-0 bg-white pointer-events-none" initial={{ opacity: 0 }} animate={{ opacity: 0.92 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} />}
      </AnimatePresence>
    </motion.div>
  );
  return createPortal(ui, document.body);
}
