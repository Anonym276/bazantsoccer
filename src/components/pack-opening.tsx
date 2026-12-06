"use client";

// Otevírání balíčků ve stylu FC Mobile:
//  • velký balíček (> 6 karet): bez animace, jen 5 nejlepších + „+N“
//  • běžná karta: krátký, ale „šťavnatý“ odhal se zvukem a haptikou (každá edice má vlastní barvy a efekty)
//  • lepší karta (poslední / jediná): „walkout“ – tunel světel → vlajka → pozice → klub → úder karty
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import confetti from "canvas-confetti";
import Card3D from "@/components/Card3D";
import { hapticLight, hapticMedium, hapticHeavy } from "@/lib/haptics";
import { useLanguage } from "@/lib/i18n-context";
import { useClubs } from "@/lib/clubs";
import { packRiser, packBoom, packSparkle, packStep, packFlip, packWhoosh } from "@/lib/ui-sounds";

type Stage = "pack" | "burst" | "walkout" | "quick" | "summary";

type Theme = { name: string; a: string; b: string; glow: string; confetti: string[]; flake?: string; base: number };
const THEMES: Record<string, Theme> = {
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
      <div className="absolute inset-x-0 bottom-[6%] text-center fc-head text-[1.7vh] tracking-widest" style={{ color: th.a }}>{th.name}</div>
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

/** Tunel světel (walkout) */
function Tunnel({ th }: { th: Theme }) {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      <div className="absolute inset-0" style={{ background: `radial-gradient(circle at 50% 50%,${th.b}cc 0%,#03080c 70%)` }} />
      {Array.from({ length: 18 }).map((_, i) => (
        <motion.div key={i} className="absolute left-1/2 top-1/2 origin-left h-[0.5vh]"
          style={{ width: "70vw", rotate: `${(360 / 18) * i}deg`, background: `linear-gradient(90deg,transparent,${th.a},transparent)` }}
          initial={{ scaleX: 0, opacity: 0 }} animate={{ scaleX: [0, 1, 1], opacity: [0, 0.9, 0.25] }}
          transition={{ duration: 1.3, delay: (i % 6) * 0.07, ease: "easeIn", repeat: Infinity }} />
      ))}
      <motion.div className="absolute left-1/2 top-1/2 rounded-full -translate-x-1/2 -translate-y-1/2" style={{ background: `radial-gradient(circle,#fff,${th.glow} 35%,transparent 70%)` }}
        initial={{ width: "2vh", height: "2vh", opacity: 0.3 }} animate={{ width: "90vh", height: "90vh", opacity: [0.3, 1, 0.6] }} transition={{ duration: 1.3, ease: "easeIn", repeat: Infinity }} />
    </div>
  );
}

export default function PackOpening({ cards, title, onClose }: { cards: any[]; title?: string; onClose: () => void }) {
  const { t } = useLanguage();
  const clubs = useClubs();
  const tt = (k: string, fb: string) => { const v = (t as any)(k); return !v || v === k ? fb : v; };

  const list = useMemo(() => [...cards].sort((a, b) => (a.overall || 0) - (b.overall || 0)), [cards]); // nejlepší nakonec
  const n = list.length;
  const bulk = n > 6;
  const best = list[n - 1];
  const th = themeOf(best);
  const [stage, setStage] = useState<Stage>(bulk ? "summary" : "pack");
  const [idx, setIdx] = useState(0);
  const [step, setStep] = useState(0);
  const [flash, setFlash] = useState(false);
  const heading = title || tt("shop.packClosedTitle", "PACK");
  const card = list[idx];
  const cth = themeOf(card);
  const ctier = tierOf(card);
  const modeOf = (i: number): Stage => (tierOf(list[i]) >= 2 && i === n - 1 ? "walkout" : "quick");
  const club = card?.clubId ? clubs[card.clubId] : undefined;
  const hasClub = !!club;

  // velký balíček: žádná animace, jen krátký zvuk
  useEffect(() => { if (bulk) safe(() => { packWhoosh(); packSparkle(th.base, 6); hapticMedium(); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!cards.length) onClose(); }, [cards.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // burst → první odhal
  useEffect(() => {
    if (stage !== "burst") return;
    safe(() => { hapticMedium(); packRiser(0.9, th.base); });
    const t1 = setTimeout(() => safe(hapticLight), 300);
    const t2 = setTimeout(() => { safe(hapticHeavy); setFlash(true); }, 850);
    const t3 = setTimeout(() => { setFlash(false); setIdx(0); setStep(0); setStage(modeOf(0)); }, 1050);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps

  // walkout: tunel → vlajka → pozice → klub → karta
  useEffect(() => {
    if (stage !== "walkout") return;
    let tm: any;
    if (step === 0) { safe(() => { packRiser(1.3, cth.base); hapticLight(); }); tm = setTimeout(() => setStep(1), 1400); }
    else if (step === 1) { safe(() => { packStep(0, cth.base); hapticMedium(); }); tm = setTimeout(() => setStep(2), 1000); }
    else if (step === 2) { safe(() => { packStep(1, cth.base); hapticMedium(); }); tm = setTimeout(() => setStep(hasClub ? 3 : 4), 1000); }
    else if (step === 3) { safe(() => { packStep(2, cth.base); hapticMedium(); }); tm = setTimeout(() => setStep(4), 1000); }
    else if (step === 4) { safe(() => { packBoom(ctier, cth.base); hapticHeavy(); }); burstConfetti(cth, ctier); setFlash(true); tm = setTimeout(() => setFlash(false), 160); }
    return () => clearTimeout(tm);
  }, [stage, step, idx]); // eslint-disable-line react-hooks/exhaustive-deps

  // běžný odhal: rychle, ale se zvukem; u více karet jde sám dál
  useEffect(() => {
    if (stage !== "quick") return;
    safe(() => { packFlip(ctier, cth.base); ctier >= 1 ? hapticMedium() : hapticLight(); });
    if (ctier >= 1) burstConfetti(cth, ctier === 1 ? 0 : 1);
    if (n === 1) return;
    const tm = setTimeout(() => advance(), 1250);
    return () => clearTimeout(tm);
  }, [stage, idx]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = () => { if (stage !== "pack") return; safe(() => hapticMedium()); setStage("burst"); };
  const advance = () => {
    if (idx < n - 1) { const ni = idx + 1; setIdx(ni); setStep(0); setStage(modeOf(ni)); }
    else if (n === 1) onClose();
    else setStage("summary");
  };
  const skipWalkout = () => { if (stage === "walkout" && step < 4) setStep(4); };

  if (typeof document === "undefined") return null;
  const ui = (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[3000] pointer-events-auto fc-bg overflow-hidden flex flex-col items-center justify-center select-none"
      style={{ background: "#03141a" }} onClick={skipWalkout}>
      <AnimatePresence mode="wait">
        {(stage === "pack" || stage === "burst") && (
          <motion.div key="pack" className="flex flex-col items-center" exit={{ opacity: 0 }}>
            <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: stage === "pack" ? 1 : 0.2, y: 0 }} transition={{ delay: 0.3, duration: 0.4 }}
              className="fc-head text-[2.8vh] text-white mb-[2vh] tracking-widest">{heading}</motion.div>
            <div className="relative flex items-center justify-center">
              {stage === "burst" && [0, 1, 2].map(r => (
                <motion.div key={r} className="absolute rounded-full border-2" style={{ borderColor: th.a }}
                  initial={{ width: "10vh", height: "10vh", opacity: 0.9 }} animate={{ width: "70vh", height: "70vh", opacity: 0 }}
                  transition={{ duration: 0.8, delay: 0.1 + r * 0.22, ease: "easeOut" }} />
              ))}
              <motion.div initial={{ y: "-60vh", scale: 0.8, rotate: -6 }}
                animate={stage === "pack" ? { y: 0, scale: 1, rotate: 0 } : { scale: [1, 0.92, 1.35, 1.3, 1.3], rotate: [0, 0, -3, 3, -2], y: 0 }}
                transition={stage === "pack" ? { type: "spring", stiffness: 140, damping: 11 } : { duration: 1, times: [0, 0.15, 0.5, 0.75, 1] }}>
                <Pack th={th} glow={stage === "burst" ? 1 : 0} />
              </motion.div>
            </div>
            <motion.div className="mt-[3vh] h-[6.2vh]" initial={{ opacity: 0, y: 12 }} animate={{ opacity: stage === "pack" ? 1 : 0, y: 0 }} transition={{ delay: 0.6 }}>
              <Pill onClick={open} pulse>{tt("shop.tapToOpen", "TAP TO OPEN")}</Pill>
            </motion.div>
          </motion.div>
        )}

        {stage === "walkout" && card && (
          <motion.div key={`walk-${idx}`} className="absolute inset-0 flex items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            {step < 4 && <Tunnel th={cth} />}
            {step >= 4 && <div className="absolute inset-0" style={{ background: `radial-gradient(circle at 50% 45%,${cth.b}dd 0%,#03080c 75%)` }} />}
            <AnimatePresence mode="wait">
              {step === 1 && (
                <motion.div key="flag" className="relative flex flex-col items-center gap-[2vh]" initial={{ scale: 2.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0, scale: 0.7 }} transition={{ type: "spring", stiffness: 220, damping: 18 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`https://flagcdn.com/w320/${(card.nationality || "cz").toLowerCase()}.png`} alt="" className="h-[22vh] rounded-[0.6vh] shadow-[0_0_6vh_rgba(255,255,255,0.35)]" />
                  <div className="fc-title text-[6vh] text-white tracking-widest">{countryName(card.nationality || "cz")}</div>
                </motion.div>
              )}
              {step === 2 && (
                <motion.div key="pos" className="relative flex flex-col items-center" initial={{ scale: 2.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0, scale: 0.7 }} transition={{ type: "spring", stiffness: 240, damping: 16 }}>
                  <div className="fc-title text-[30vh] leading-none" style={{ color: cth.a, textShadow: `0 0 5vh ${cth.glow}` }}>{card.position || "CM"}</div>
                  <div className="fc-head text-[3.4vh] text-white tracking-[0.5vh]">{POS_LABEL[card.position || "CM"] || ""}</div>
                </motion.div>
              )}
              {step === 3 && club && (
                <motion.div key="club" className="relative flex flex-col items-center gap-[2vh]" initial={{ scale: 2.2, opacity: 0, rotate: -8 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} exit={{ opacity: 0, scale: 0.7 }} transition={{ type: "spring", stiffness: 220, damping: 16 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={club.logo} alt="" className="h-[26vh] w-[26vh] object-contain drop-shadow-[0_0_4vh_rgba(255,255,255,0.4)]" />
                  <div className="fc-title text-[5vh] text-white tracking-widest text-center">{club.name}</div>
                </motion.div>
              )}
              {step >= 4 && (
                <motion.div key="card" className="relative flex flex-col items-center" initial={{ scale: 3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 160, damping: 13 }}>
                  {[0, 1].map(r => <motion.div key={r} className="absolute rounded-full border-4 pointer-events-none" style={{ borderColor: cth.a }} initial={{ width: "20vh", height: "20vh", opacity: 0.9 }} animate={{ width: "110vh", height: "110vh", opacity: 0 }} transition={{ duration: 1.1, delay: r * 0.25 }} />)}
                  <motion.div className="absolute inset-[-25%] rounded-full pointer-events-none" style={{ background: `radial-gradient(circle,${cth.glow}77,transparent 65%)` }} animate={{ scale: [0.9, 1.15, 1], opacity: [0.5, 1, 0.8] }} transition={{ duration: 1.2 }} />
                  <div className="relative w-[34vh]"><Card3D card={card} owned={true} /></div>
                  <motion.div className="relative mt-[2vh] text-center" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}>
                    <div className="fc-title text-[5vh] text-white leading-none">{card.name}</div>
                    <div className="fc-head text-[2.4vh] mt-[0.6vh]" style={{ color: cth.a }}>{cth.name} · OVR {card.overall}</div>
                  </motion.div>
                  <motion.div className="relative mt-[2.4vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.1 }}>
                    <Pill onClick={advance}>{idx < n - 1 ? tt("shop.nextCard", "CONTINUE") : n === 1 ? tt("common.close", "CONTINUE") : tt("shop.nextCard", "CONTINUE")}</Pill>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
            {step < 4 && <div className="absolute bottom-[3vh] text-white/40 text-[1.8vh] tracking-widest">TAP = PŘESKOČIT</div>}
          </motion.div>
        )}

        {stage === "quick" && card && (
          <motion.div key={`quick-${idx}`} className="absolute inset-0 flex items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
            <div className="absolute inset-0" style={{ background: `radial-gradient(circle at 50% 50%,${cth.b}aa 0%,#03141a 70%)` }} />
            {ctier >= 1 && [0, 1].map(r => <motion.div key={r} className="absolute rounded-full border-2 pointer-events-none" style={{ borderColor: cth.a }} initial={{ width: "20vh", height: "20vh", opacity: 0.8 }} animate={{ width: "90vh", height: "90vh", opacity: 0 }} transition={{ duration: 0.9, delay: r * 0.2 }} />)}
            <motion.div className="relative flex flex-col items-center" initial={{ scale: 0.3, opacity: 0, rotate: -10, y: 40 }} animate={{ scale: 1, opacity: 1, rotate: 0, y: 0 }} transition={{ type: "spring", stiffness: 260, damping: 15 }}>
              <motion.div className="absolute inset-[-18%] rounded-full pointer-events-none" style={{ background: `radial-gradient(circle,${cth.glow}66,transparent 65%)` }} animate={{ scale: [0.8, 1.15, 1], opacity: [0, 1, 0.7] }} transition={{ duration: 0.6 }} />
              <div className="relative w-[30vh]"><Card3D card={card} owned={true} /></div>
              <div className="relative mt-[1.6vh] text-center">
                <div className="fc-title text-[3.6vh] text-white leading-none">{card.name}</div>
                <div className="fc-head text-[2vh] mt-[0.4vh]" style={{ color: cth.a }}>{cth.name} · OVR {card.overall}</div>
                {n > 1 && <div className="text-white/50 text-[1.6vh] mt-[0.4vh]">{idx + 1} / {n}</div>}
              </div>
              {n === 1 && <div className="relative mt-[2.4vh]"><Pill onClick={advance}>{tt("common.close", "CONTINUE")}</Pill></div>}
            </motion.div>
            {n > 1 && <button className="absolute right-[4vw] bottom-[4vh] text-white/60 text-[2vh] px-4 py-2" onClick={(e) => { e.stopPropagation(); advance(); }}>DÁL ›</button>}
          </motion.div>
        )}

        {stage === "summary" && (
          <motion.div key="summary" className="w-full h-full flex flex-col items-center justify-center px-[4vw]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="fc-head text-[3vh] text-white mb-[2vh]">{tt("shop.cardsObtained", "REWARDS")}</div>
            <div className="flex flex-wrap justify-center items-center gap-[2vh] max-h-[68vh] overflow-y-auto">
              {(bulk ? list.slice(-5).reverse() : [...list].reverse()).map((c, i) => (
                <motion.div key={`${c.id}-${i}`} className="w-[17vh]" initial={{ opacity: 0, scale: 0.5, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ delay: i * 0.08, type: "spring", stiffness: 180, damping: 14 }}>
                  <Card3D card={c} owned={true} />
                  <div className="text-center fc-head text-[1.8vh] mt-[0.6vh]" style={{ color: themeOf(c).a }}>OVR {c.overall}</div>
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

      <AnimatePresence>
        {flash && <motion.div className="absolute inset-0 bg-white pointer-events-none" initial={{ opacity: 0 }} animate={{ opacity: 0.85 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} />}
      </AnimatePresence>
    </motion.div>
  );
  return createPortal(ui, document.body);
}
