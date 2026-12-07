'use client';
import { RewardVisual } from '@/components/reward-visual';
import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import confetti from 'canvas-confetti';
import { ADVENT, decemberDay, grantUnlock, readAdvent, writeAdvent, type Reward } from '@/lib/cosmetics';
import { addPassXp } from '@/lib/star-pass';
import { hapticLight } from '@/lib/haptics';
import { uiBack, uiSuccess, uiError } from '@/lib/ui-sounds';
import { rollPackCards } from '@/lib/pack-roll';

/** ADVENTNÍ KALENDÁŘ — live event 1.–24. prosince, každý den jedny dvířka. */
export function applyReward(r: Reward, onGrant: (coins: number) => void) {
  if (r.kind === 'coins') onGrant(r.n || 0);
  else if (r.kind === 'xp') addPassXp(r.n || 0);
  else if (r.id !== undefined) grantUnlock(r.kind, r.id);
}
export default function AdventCalendar({ onClose, onGrant, cards, onPack, saved, onSave }: { onClose: () => void; onGrant: (coins: number) => void; cards?: Record<string, any>; onPack?: (ids: string[], title: string) => void; saved?: number[]; onSave?: (opened: number[]) => void }) {
  const [pendingPack, setPendingPack] = useState<string[]>([]);
  const [opened, setOpened] = useState<number[]>([]);
  const [msg, setMsg] = useState('');
  const [popup, setPopup] = useState<Reward | null>(null);
  const [justOpened, setJustOpened] = useState<number | null>(null);
  const day = decemberDay();
  // stav z Firestore (saved) + lokální záloha
  useEffect(() => { setOpened(Array.from(new Set([...(saved || []), ...readAdvent()]))); }, [saved]);
  const daysToStart = day ? 0 : (() => { const n = new Date(); const t = new Date(n.getFullYear(), 11, 1); if (t < n) t.setFullYear(t.getFullYear() + 1); return Math.ceil((+t - +n) / 86400000); })();
  const open = (d: number) => {
    if (opened.includes(d)) { setMsg('Tyhle dvířka už jsou otevřená.'); uiError(); return; }
    if (d > day) { setMsg(day ? `Dvířka ${d} se otevřou ${d}. prosince.` : `Kalendář začíná 1. prosince (za ${daysToStart} dní).`); uiError(); return; }
    hapticLight(); uiSuccess();
    const r = ADVENT[d - 1]; applyReward(r, onGrant);
    // každý den navíc balíček z advent edice (speciální dny 2–3 karty); bez advent karet se losuje ze všech aktivních edic
    const cnt = d === 24 ? 3 : [6, 12, 18].includes(d) ? 2 : 1;
    let ids = rollPackCards(cards || {}, ['advent'], cnt);
    if (!ids.length) ids = rollPackCards(cards || {}, undefined, cnt);
    setPendingPack(ids);
    const next = [...opened, d]; setOpened(next); writeAdvent(next); onSave?.(next); setJustOpened(d); setMsg('');
    try { confetti({ particleCount: 70, spread: 75, origin: { y: 0.55 }, colors: ['#ffd36a', '#ff6a3d', '#19e08a', '#ffffff'], zIndex: 3500 }); } catch { /* */ }
    setTimeout(() => { setPopup(r); setJustOpened(null); }, 750);
  };
  const BULBS = ['#ff4d5a', '#ffd36a', '#4dd2ff', '#19e08a'];
  return (
    <div className="absolute inset-0 z-[90] overflow-hidden text-white" style={{ background: 'radial-gradient(120% 100% at 50% 0%,#24305f 0%,#0f1b3d 50%,#060b1c 100%)' }}>
      <style>{`@keyframes advSnow{0%{transform:translateY(-6vh)}100%{transform:translateY(110vh)}}@keyframes advBulb{0%,100%{opacity:1;filter:brightness(1.4)}50%{opacity:.35;filter:brightness(.8)}}@keyframes advTwinkle{0%,100%{opacity:.2}50%{opacity:1}}@keyframes advBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-.6vh)}}`}</style>
      {/* hvězdy */}
      {Array.from({ length: 40 }).map((_, i) => <span key={'s' + i} className="absolute rounded-full bg-white pointer-events-none" style={{ left: `${(i * 23) % 100}%`, top: `${(i * 17) % 55}%`, width: 2, height: 2, animation: `advTwinkle ${2 + (i % 4)}s ease-in-out ${(i % 7) * 0.4}s infinite` }} />)}
      {/* měsíc */}
      <div className="absolute right-[6%] top-[9vh] w-[9vh] h-[9vh] rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle at 35% 35%,#fffbe6,#f3e3a8 60%,#d9c27a)', boxShadow: '0 0 5vh rgba(255,244,190,.55)' }} />
      {/* siluety stromů */}
      <svg className="absolute bottom-0 left-0 w-full h-[26vh] pointer-events-none" viewBox="0 0 800 200" preserveAspectRatio="none" aria-hidden>
        {Array.from({ length: 16 }).map((_, i) => { const x = i * 52 + (i % 3) * 8, h = 90 + (i * 37) % 80; return <polygon key={i} points={`${x},200 ${x + 26},${200 - h} ${x + 52},200`} fill={i % 2 ? '#0a2a22' : '#0d3a2d'} opacity=".9" />; })}
        <rect x="0" y="188" width="800" height="12" fill="#e9f3ff" opacity=".85" />
      </svg>
      {/* sníh */}
      {Array.from({ length: 44 }).map((_, i) => <span key={i} className="absolute rounded-full bg-white/80 pointer-events-none" style={{ left: `${(i * 37) % 100}%`, top: 0, width: 3 + (i % 3), height: 3 + (i % 3), opacity: 0.3 + (i % 5) / 10, animation: `advSnow ${8 + (i % 7)}s linear ${-((i * 53) % 100) / 10}s infinite` }} />)}
      {/* girlanda světýlek */}
      <div className="absolute left-0 right-0 top-[6.2vh] h-[3vh] flex justify-between px-[2%] pointer-events-none">
        {Array.from({ length: 32 }).map((_, i) => <span key={i} className="w-[1.3vh] h-[1.8vh] rounded-b-full" style={{ background: BULBS[i % 4], boxShadow: `0 0 1.2vh ${BULBS[i % 4]}`, marginTop: i % 2 ? '.6vh' : 0, animation: `advBulb ${1.2 + (i % 4) * 0.3}s ease-in-out ${(i % 5) * 0.2}s infinite` }} />)}
      </div>
      <div className="absolute left-0 right-0 top-0 h-[7vh] flex items-center gap-3 px-3 z-10">
        <button onClick={() => { uiBack(); onClose(); }} className="w-[5vh] h-[5vh] rounded-full bg-black/40 text-[3vh]">‹</button>
        <div className="fc-title text-[3.8vh] drop-shadow-[0_0_1.2vh_rgba(255,200,100,.7)]">ADVENT CALENDAR</div>
        <div className="ml-auto fc-head text-[2vh] bg-black/40 px-3 py-1">{day ? `DEN ${Math.min(day, 24)} / 24 · ${opened.length} OTEVŘENO` : `START ZA ${daysToStart} DNÍ`}</div>
      </div>
      <div className="absolute inset-x-[3%] top-[12vh] bottom-[8vh] grid grid-cols-8 gap-[1.2vh] content-center" style={{ perspective: '90vh' }}>
        {ADVENT.map((r, i) => {
          const d = i + 1, done = opened.includes(d), today = d === day && !done, lock = d > day;
          const col = d % 3 === 0 ? ['#2a6fb8', '#164a82'] : d % 2 ? ['#c02842', '#7d1426'] : ['#1f8a55', '#145a39'];
          const swing = done || justOpened === d;
          return (
            <motion.button key={d} onClick={() => open(d)} whileTap={{ scale: 0.94 }} className="relative" style={{ aspectRatio: '1', animation: today ? 'advBob 1.4s ease-in-out infinite' : undefined }}>
              {/* to, co je za dvířky */}
              <div className="absolute inset-0 flex flex-col items-center justify-center border border-[#ffd36a]/50" style={{ background: 'radial-gradient(circle at 50% 40%,#fff2b8,#f0b840 55%,#9a6a14)', boxShadow: swing ? '0 0 2vh rgba(255,210,100,.55) inset' : 'none' }}>
                {swing && <><RewardVisual r={r} className="w-[5.2vh] h-[5.2vh]" /><span className="fc-head text-[1.25vh] text-black/80 leading-none mt-0.5 px-0.5 text-center">{r.label}</span></>}
              </div>
              {/* dvířka — otevírají se kolem levé hrany */}
              <motion.div className="absolute inset-0 flex items-center justify-center border" style={{ transformOrigin: 'left center', background: `linear-gradient(135deg,${col[0]},${col[1]})`, borderColor: today ? '#fff' : 'rgba(255,255,255,.35)', boxShadow: today ? '0 0 2.6vh rgba(255,200,90,.9)' : '0 .4vh .8vh rgba(0,0,0,.45)', backfaceVisibility: 'hidden' }}
                animate={{ rotateY: swing ? -118 : 0 }} transition={{ type: 'spring', stiffness: 70, damping: 13 }}>
                <span className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[14%] bg-[#e8c35a]/75" /><span className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-[14%] bg-[#e8c35a]/75" />
                <span className="relative fc-title text-[4.6vh] leading-none rounded-full bg-black/35 w-[6.4vh] h-[6.4vh] flex items-center justify-center drop-shadow-[0_2px_3px_rgba(0,0,0,.8)]">{d}</span>
                {lock && <span className="absolute bottom-0.5 right-1 text-[1.6vh]">🔒</span>}
              </motion.div>
              {done && <span className="absolute -top-[0.6vh] -right-[0.6vh] w-[2.6vh] h-[2.6vh] rounded-full bg-[#19e08a] text-black text-[1.8vh] flex items-center justify-center z-[2]">✓</span>}
            </motion.button>
          );
        })}
      </div>
      <div className="absolute inset-x-[3%] bottom-[1.6vh] text-center fc-head text-[1.9vh] text-white/85 drop-shadow">{msg || 'Každý den od 1. do 24. prosince si vyzvedni odměnu + advent balíček.'}</div>
      {popup && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 z-10 bg-black/75 flex items-center justify-center" onClick={() => { setPopup(null); if (pendingPack.length && onPack) { onPack(pendingPack, 'ADVENT PACK'); } setPendingPack([]); }}>
          <motion.div initial={{ scale: 0.4, rotate: -6 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 160, damping: 12 }} className="bg-gradient-to-b from-[#ffd36a] to-[#ff7a3d] px-[8vh] py-[5vh] text-center text-black border-2 border-white shadow-[0_0_6vh_rgba(255,200,100,.7)]">
            <div className="flex justify-center"><RewardVisual r={popup} className="w-[18vh] h-[18vh]" /></div>
            <div className="fc-title text-[4vh] mt-2">{popup.label}</div>
            <div className="fc-head text-[2vh] mt-1">ODMĚNA VYZVEDNUTA{pendingPack.length ? ` + ADVENT BALÍČEK (${pendingPack.length})` : ''} — klepni</div>
          </motion.div>
        </motion.div>
      )}
    </div>
  );
}
