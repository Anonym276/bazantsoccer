'use client';
import { RewardVisual } from '@/components/reward-visual';
import { useEffect, useState } from 'react';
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
export default function AdventCalendar({ onClose, onGrant, cards, onPack }: { onClose: () => void; onGrant: (coins: number) => void; cards?: Record<string, any>; onPack?: (ids: string[], title: string) => void }) {
  const [pendingPack, setPendingPack] = useState<string[]>([]);
  const [opened, setOpened] = useState<number[]>([]);
  const [msg, setMsg] = useState('');
  const [popup, setPopup] = useState<Reward | null>(null);
  const day = decemberDay();
  useEffect(() => { setOpened(readAdvent()); }, []);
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
    const next = [...opened, d]; setOpened(next); writeAdvent(next); setPopup(r); setMsg('');
  };
  return (
    <div className="absolute inset-0 z-[90] overflow-hidden text-white" style={{ background: 'radial-gradient(120% 100% at 50% 0%,#1d4f3a 0%,#0c2a24 55%,#06130f 100%)' }}>
      <style>{`@keyframes advSnow{0%{transform:translateY(-6vh)}100%{transform:translateY(110vh)}}`}</style>
      {Array.from({ length: 38 }).map((_, i) => <span key={i} className="absolute rounded-full bg-white/70 pointer-events-none" style={{ left: `${(i * 37) % 100}%`, top: 0, width: 3 + (i % 3), height: 3 + (i % 3), opacity: 0.25 + (i % 5) / 10, animation: `advSnow ${8 + (i % 7)}s linear ${-((i * 53) % 100) / 10}s infinite` }} />)}
      <div className="absolute left-0 right-0 top-0 h-[7vh] flex items-center gap-3 px-3">
        <button onClick={() => { uiBack(); onClose(); }} className="w-[5vh] h-[5vh] rounded-full bg-black/40 text-[3vh]">‹</button>
        <div className="fc-title text-[3.8vh]">ADVENT CALENDAR</div>
        <div className="ml-auto fc-head text-[2vh] text-white/80">{day ? `DEN ${Math.min(day, 24)} / 24` : `START ZA ${daysToStart} DNÍ`}</div>
      </div>
      <div className="absolute inset-x-[3%] top-[9vh] bottom-[8vh] grid grid-cols-8 gap-[1.2vh] content-center">
        {ADVENT.map((r, i) => {
          const d = i + 1, done = opened.includes(d), today = d === day, lock = d > day;
          return (
            <button key={d} onClick={() => open(d)} className="relative flex flex-col items-center justify-center border" style={{ aspectRatio: '1', background: done ? 'rgba(25,224,138,.18)' : today ? 'linear-gradient(135deg,#ffb347,#ff6a3d)' : d % 2 ? 'linear-gradient(135deg,#b3243a,#7d1426)' : 'linear-gradient(135deg,#1f7a4d,#145a39)', borderColor: today ? '#fff' : 'rgba(255,255,255,.3)', boxShadow: today ? '0 0 2.4vh rgba(255,190,80,.7)' : 'none' }}>
              {!done && <><span className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[18%] bg-[#e8c35a]/70 pointer-events-none" /><span className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-[18%] bg-[#e8c35a]/70 pointer-events-none" /></>}
              {done ? (<><RewardVisual r={r} className="w-[5.6vh] h-[5.6vh]" /><span className="fc-head text-[1.3vh] text-white/80">{r.label}</span></>) : (<span className="fc-title text-[5vh] leading-none relative z-[1] drop-shadow-[0_2px_3px_rgba(0,0,0,.8)]">{d}</span>)}
              {lock && !done && <span className="absolute bottom-0.5 right-1 text-[1.6vh]">🔒</span>}
              {done && <span className="absolute top-0 right-1 text-[#19e08a] text-[2vh]">✓</span>}
            </button>
          );
        })}
      </div>
      <div className="absolute inset-x-[3%] bottom-[1.6vh] text-center fc-head text-[1.9vh] text-white/80">{msg || 'Každý den od 1. do 24. prosince si vyzvedni odměnu.'}</div>
      {popup && (
        <div className="absolute inset-0 z-10 bg-black/70 flex items-center justify-center" onClick={() => { setPopup(null); if (pendingPack.length && onPack) { onPack(pendingPack, 'ADVENT PACK'); } setPendingPack([]); }}>
          <div className="bg-gradient-to-b from-[#ffb347] to-[#ff6a3d] px-[8vh] py-[5vh] text-center text-black">
            <div className="flex justify-center"><RewardVisual r={popup} className="w-[18vh] h-[18vh]" /></div>
            <div className="fc-title text-[4vh] mt-2">{popup.label}</div>
            <div className="fc-head text-[2vh] mt-1">ODMĚNA VYZVEDNUTA{pendingPack.length ? ` + ADVENT BALÍČEK (${pendingPack.length})` : ''} — klepni</div>
          </div>
        </div>
      )}
    </div>
  );
}
