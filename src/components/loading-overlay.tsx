'use client';

/**
 * Úvodní animace + loading obrazovka (styl EA SPORTS FC Mobile) — 2026-11-22.
 *
 * Plná varianta (bez `minimal`):
 *   1) BRAND INTRO (jen při startu appky, jednou za běh): tma → světelné paprsky se rozmítnou
 *      přes modrou scénu → logo se vynoří z bloomu → bílý záblesk (+ haptika) → střih.
 *   2) KEY-ART LOADING: animované diagonální pruhy, obří kurzívní název, černý loading bar
 *      s procenty a tipem dole vlevo (jako na načítací obrazovce FC Mobile).
 * `minimal` varianta (přechody uvnitř hry): logo s blikajícím odleskem na tmavém pozadí.
 *
 * API je beze změny: { onComplete, minimal, progress }.
 */
import { motion, AnimatePresence } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { useLanguage } from '@/lib/i18n-context';
import { hapticHeavy, hapticMedium, hapticLight } from '@/lib/haptics';
import { playIntroReveal } from '@/lib/ui-sounds';

// Brand intro se přehraje jen jednou za spuštění appky (další mounty ho přeskočí).
let brandIntroPlayed = false;
const BRAND_MS = 3200;
const BOOM = 0.34; // logo dosáhne plné velikosti zhruba s hlavním úderem znělky

const BEAMS = [
  { left: '6%',  w: '16%', delay: 0.0, dur: 2.6, tilt: -8 },
  { left: '24%', w: '12%', delay: 0.2, dur: 2.2, tilt: 6 },
  { left: '42%', w: '18%', delay: 0.1, dur: 2.8, tilt: -4 },
  { left: '62%', w: '12%', delay: 0.3, dur: 2.3, tilt: 9 },
  { left: '78%', w: '16%', delay: 0.15, dur: 2.7, tilt: -7 },
];

function BrandIntro({ onDone }: { onDone: () => void }) {
  const [go, setGo] = useState(false);
  useEffect(() => { playIntroReveal(() => setGo(true)); }, []);
  useEffect(() => {
    if (!go) return;
    const h = setTimeout(() => hapticHeavy(), BRAND_MS * BOOM);
    const e = setTimeout(onDone, BRAND_MS);
    return () => { clearTimeout(h); clearTimeout(e); };
  }, [go]); // eslint-disable-line
  const D = BRAND_MS / 1000;
  return (
    <motion.div
      key="brand"
      className="absolute inset-0 overflow-hidden"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.18 } }}
      style={{ background: 'radial-gradient(ellipse at 50% 40%, #0a3cff 0%, #04106e 55%, #01020f 100%)' }}
    >
      {go && <>
        {/* paprsky reflektorů se rozmítnou přes modrou scénu */}
        {BEAMS.map((b, i) => (
          <motion.div
            key={i}
            className="absolute top-[-10%] h-[130%] mix-blend-screen"
            style={{ left: b.left, width: b.w, transform: `skewX(${b.tilt}deg)`, background: 'linear-gradient(180deg, rgba(120,220,255,0) 0%, rgba(120,220,255,0.55) 45%, rgba(255,255,255,0.85) 100%)', filter: 'blur(6px)' }}
            initial={{ opacity: 0, x: '-30%' }}
            animate={{ opacity: [0, 0.9, 0.9, 0.4, 0], x: ['-30%', '-5%', '5%', '15%', '30%'] }}
            transition={{ duration: D * 0.85, delay: b.delay * 0.3, ease: 'easeInOut' }}
          />
        ))}
        <div className="absolute bottom-0 left-0 right-0 h-[28%]" style={{ background: 'linear-gradient(0deg, rgba(120,200,255,0.55), transparent)' }} />
        {/* logo se vynoří z bloomu */}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <motion.div
            className="relative w-44 h-44 md:w-56 md:h-56 rounded-full bg-white flex items-center justify-center shadow-[0_0_80px_rgba(120,200,255,0.9)]"
            initial={{ scale: 0.4, opacity: 0, filter: 'blur(18px)' }}
            animate={{ scale: [0.4, 1.12, 1, 1, 22], opacity: [0, 1, 1, 1, 1], filter: ['blur(18px)', 'blur(0px)', 'blur(0px)', 'blur(0px)', 'blur(2px)'] }}
            transition={{ duration: D, times: [0, 0.34, 0.44, 0.84, 1], ease: 'easeOut' }}
          >
            <Image src="/logo.png" alt="Bazant Soccer" width={160} height={160} priority className="object-contain w-[72%] h-[72%]" />
          </motion.div>
          <motion.div className="fc-title text-white text-3xl md:text-4xl tracking-[0.2em] mt-8"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: [0, 0, 1, 1, 0], y: [14, 14, 0, 0, 0] }}
            transition={{ duration: D, times: [0, 0.36, 0.5, 0.8, 0.9] }}>
            BAZANT SOCCER
          </motion.div>
        </div>
        {/* bílý záblesk na konci */}
        <motion.div className="absolute inset-0 bg-white pointer-events-none" initial={{ opacity: 0 }}
          animate={{ opacity: [0, 0, 1] }} transition={{ duration: D, times: [0, 0.86, 1] }} />
      </>}
    </motion.div>
  );
}

function KeyArtLoading({ progress, tip }: { progress?: number; tip: string }) {
  const { t } = useLanguage();
  const pct = progress === undefined ? undefined : Math.round(Math.min(100, Math.max(0, progress)));
  return (
    <motion.div
      key="keyart"
      className="absolute inset-0 overflow-hidden"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.35 } }}
    >
      <style>{`
        @keyframes fcStripes { from { background-position: 0 0; } to { background-position: 520px 0; } }
        @keyframes fcFloat { 0%,100% { transform: translateY(0) rotate(-4deg); } 50% { transform: translateY(-1.2rem) rotate(-4deg); } }
      `}</style>
      {/* základ: fotbalové pozadí + barevný přechod */}
      <Image src="/loading.jpg" alt="" fill priority className="object-cover opacity-35" />
      <div className="absolute inset-0" style={{ background: 'linear-gradient(115deg, #03140f 0%, #04332a 38%, #0a4d8c 72%, #1a8cff 100%)', mixBlendMode: 'multiply' }} />
      {/* animované diagonální pruhy */}
      <div
        className="absolute inset-[-20%]"
        style={{
          background: 'repeating-linear-gradient(115deg, rgba(0,255,133,0.20) 0px, rgba(0,255,133,0.20) 60px, transparent 60px, transparent 130px, rgba(26,140,255,0.22) 130px, rgba(26,140,255,0.22) 150px, transparent 150px, transparent 260px)',
          animation: 'fcStripes 6s linear infinite',
        }}
      />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_40%,rgba(0,255,133,0.28),transparent_55%)]" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/50" />

      {/* velký název */}
      <div className="absolute inset-0 flex items-center justify-end pr-[8%]">
        <motion.div
          className="relative flex flex-col items-end"
          initial={{ opacity: 0, x: 80, skewX: -10 }}
          animate={{ opacity: 1, x: 0, skewX: 0 }}
          transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <div className="w-28 h-28 md:w-36 md:h-36 mb-2" style={{ animation: 'fcFloat 3.2s ease-in-out infinite' }}>
            <Image src="/logo.png" alt="Bazant Soccer" width={144} height={144} priority className="object-contain drop-shadow-[0_0_30px_rgba(0,255,133,0.6)]" />
          </div>
          <div className="fc-title text-white leading-[0.85] text-right drop-shadow-[0_6px_0_rgba(0,0,0,0.45)]" style={{ fontSize: 'clamp(3.2rem, 11vw, 7.5rem)' }}>
            BAZANT
          </div>
          <div className="fc-title leading-[0.85] text-right text-[#00ff85] drop-shadow-[0_0_28px_rgba(0,255,133,0.55)]" style={{ fontSize: 'clamp(3.2rem, 11vw, 7.5rem)' }}>
            SOCCER
          </div>
        </motion.div>
      </div>

      {/* loading bar + tip (vlevo dole) */}
      <div className="absolute left-[5%] bottom-[8%] w-[min(26rem,52%)]">
        <div className="flex items-end justify-between mb-2">
          <div className="fc-title text-white/90 text-2xl tracking-wider">{t('common.loading')}</div>
          {pct !== undefined && <div className="fc-title text-[#00ff85] text-3xl tabular-nums leading-none">{pct}%</div>}
        </div>
        <div className="h-2.5 bg-white/15 overflow-hidden" style={{ borderRadius: '2px' }}>
          <motion.div
            className="h-full"
            style={{ background: 'linear-gradient(90deg, #00ff85, #1a8cff)', boxShadow: '0 0 14px rgba(0,255,133,0.8)' }}
            initial={{ width: 0 }}
            animate={{ width: pct !== undefined ? `${pct}%` : '100%' }}
            transition={{ duration: pct !== undefined ? 0.35 : 1.6, ease: 'easeOut' }}
          />
        </div>
        {tip && <div className="mt-3 text-white/55 text-xs leading-snug max-w-[24rem]">{tip}</div>}
      </div>
    </motion.div>
  );
}

/** Minimal varianta: logo s odleskem na tmavém diagonálním pozadí (přechody uvnitř hry). */
function MinimalLoader() {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-[3000] flex items-center justify-center pointer-events-none overflow-hidden"
      style={{ background: 'linear-gradient(160deg, #03080d 0%, #062a2a 55%, #02060a 100%)' }}
    >
      <div className="absolute -left-1/4 top-[58%] w-[150%] h-10 rotate-[-24deg] bg-gradient-to-r from-transparent via-[#00ff85]/50 to-transparent blur-[1px]" />
      <div className="absolute -left-1/4 top-[68%] w-[150%] h-3 rotate-[-24deg] bg-gradient-to-r from-transparent via-[#1a8cff]/60 to-transparent" />
      <motion.div
        className="relative w-16 h-16 overflow-hidden"
        animate={{ scale: [1, 1.06, 1], opacity: [0.75, 1, 0.75] }}
        transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
      >
        <Image src="/logo.png" alt="" fill className="object-contain drop-shadow-[0_0_18px_rgba(0,255,133,0.7)]" />
        <motion.div
          className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/70 to-transparent"
          initial={{ x: '-120%', skewX: -20 }}
          animate={{ x: '380%' }}
          transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
        />
      </motion.div>
    </motion.div>
  );
}

export default function LoadingOverlay({ onComplete, minimal = false, progress }: { onComplete?: () => void; minimal?: boolean; progress?: number }) {
  const { tr } = useLanguage();
  const [mounted, setMounted] = useState(false);
  // brand intro hrajeme jen při bootu appky (progress je definovaný) a jen jednou za běh
  const wantsBrand = !minimal && progress !== undefined && !brandIntroPlayed;
  const [stage, setStage] = useState<'brand' | 'load'>(wantsBrand ? 'brand' : 'load');

  const tip = useMemo(() => {
    const msgs: string[] = tr('minigames.loadingTips') || [];
    return msgs.length > 0 ? msgs[Math.floor(Math.random() * msgs.length)] : '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { setMounted(true); }, []);

  // brand → load
  useEffect(() => {
    if (!mounted || stage !== 'brand') return;
    // jistota: kdyby se BrandIntro nikdy nedokončil, po 6 s pokračuj
    const t = setTimeout(() => { brandIntroPlayed = true; setStage('load'); }, 6000);
    return () => clearTimeout(t);
  }, [mounted, stage]);

  // dokončení
  useEffect(() => {
    if (!mounted || stage !== 'load') return;
    if (progress === undefined) {
      const timer = setTimeout(() => onComplete?.(), minimal ? 1000 : 1800);
      return () => clearTimeout(timer);
    }
    if (progress >= 100) {
      const timer = setTimeout(() => { hapticMedium(); onComplete?.(); }, 700);
      return () => clearTimeout(timer);
    }
  }, [mounted, stage, progress, minimal, onComplete]);

  if (!mounted) return null;
  if (minimal) return <MinimalLoader />;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.4 } }}
      className="fixed inset-0 z-[3000] bg-black overflow-hidden"
    >
      <AnimatePresence mode="sync">
        {stage === 'brand' ? <BrandIntro key="brand" onDone={() => { brandIntroPlayed = true; setStage('load'); }} /> : <KeyArtLoading key="keyart" progress={progress} tip={tip} />}
      </AnimatePresence>
    </motion.div>
  );
}
