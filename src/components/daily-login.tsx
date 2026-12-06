'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { FcIcon } from '@/components/fc-ui';
import type { FcIconName } from '@/lib/fc-icons';
import RewardReveal from '@/components/reward-reveal';
import { addPassXp } from '@/lib/star-pass';
import { hapticLight } from '@/lib/haptics';
import { uiBack, uiOpen, uiSuccess, uiError } from '@/lib/ui-sounds';
import { cn } from '@/lib/utils';

/** DAILY LOGIN REWARDS — 28denní kalendář na trávníku (podle FC Mobile), milníky 2/3/5/10/15 přihlášení v měsíci. */
const FONT = { fontFamily: "'Poppins','Inter',system-ui,sans-serif" } as const;
const KEY = 'fc_daily_login_v1';
const month = () => new Date().toISOString().slice(0, 7);
const today = () => new Date().toISOString().slice(0, 10);

function Coin({ x = 0, y = 0, r = 9, id }: { x?: number; y?: number; r?: number; id: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx="0" cy={r * 0.32} rx={r} ry={r * 0.95} fill="#8a5a00" />
      <circle r={r} fill={`url(#cg${id})`} stroke="#9a6a00" strokeWidth="0.9" />
      <circle r={r * 0.72} fill="none" stroke="#fff3b0" strokeWidth="0.9" opacity=".85" />
      <text y={r * 0.34} textAnchor="middle" fontSize={r * 0.95} fontWeight="900" fill="#a46c00" fontFamily="Arial Black,sans-serif">C</text>
      <path d={`M${-r * 0.7} ${-r * 0.35} A${r * 0.8} ${r * 0.8} 0 0 1 ${r * 0.1} ${-r * 0.78}`} stroke="#fff" strokeWidth="1.3" fill="none" strokeLinecap="round" opacity=".8" />
    </g>
  );
}
/** Mince: 1–3 mincí podle výše odměny (plastičtější než ikonka z game-icons). */
export function CoinStack({ coins, className }: { coins: number; className?: string }) {
  const n = coins >= 1500 ? 3 : coins >= 800 ? 2 : 1;
  const id = String(coins);
  return (
    <svg viewBox="0 0 48 40" className={className}>
      <defs><radialGradient id={`cg${id}`} cx="35%" cy="30%"><stop offset="0" stopColor="#fff4a8" /><stop offset=".55" stopColor="#ffc928" /><stop offset="1" stopColor="#d98f00" /></radialGradient></defs>
      {n === 1 && <Coin x={24} y={20} r={13} id={id} />}
      {n === 2 && <><Coin x={17} y={23} r={11} id={id} /><Coin x={29} y={17} r={11} id={id} /></>}
      {n === 3 && <><Coin x={14} y={25} r={10} id={id} /><Coin x={34} y={25} r={10} id={id} /><Coin x={24} y={14} r={11} id={id} /></>}
    </svg>
  );
}

const dayReward = (i: number): { coins: number; icon: FcIconName; label: string } => {
  const n = i + 1;
  if (n % 7 === 0) return { coins: 5000, icon: 'open-treasure-chest', label: '5 000' };
  if (n % 3 === 0) return { coins: 1500, icon: 'coins', label: '1 500' };
  return { coins: 500 + (n % 5) * 100, icon: 'coins', label: String(500 + (n % 5) * 100) };
};
const MILES = [{ at: 2, coins: 1000 }, { at: 3, coins: 1500 }, { at: 5, coins: 3000 }, { at: 10, coins: 6000 }, { at: 15, coins: 12000 }];

type St = { month: string; days: number[]; last: string; miles: number[] };
export default function DailyLogin({ onClose, onGrant }: { onClose: () => void; onGrant: (coins: number) => void }) {
  const [mounted, setMounted] = useState(false);
  const [st, setSt] = useState<St>({ month: month(), days: [], last: '', miles: [] });
  const [reveal, setReveal] = useState<null | { label: string; kind: 'coin'; title?: string }>(null);
  useEffect(() => {
    setMounted(true);
    try {
      const r = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (r && r.month === month()) setSt(r);
    } catch {}
    uiOpen();
  }, []);
  const save = (n: St) => { setSt(n); try { localStorage.setItem(KEY, JSON.stringify(n)); } catch {} };
  const total = st.days.length;
  const nextCell = total; // další nevybraná buňka
  const canClaim = st.last !== today() && total < 28;
  const claim = () => {
    if (!canClaim) { uiError(); return; }
    const r = dayReward(nextCell); uiSuccess(); hapticLight();
    onGrant(r.coins); try { addPassXp(60); import('@/lib/cosmetics').then(m => m.bumpStat('daily')); } catch {} save({ ...st, days: [...st.days, nextCell], last: today() });
    setReveal({ kind: 'coin', label: `Coins ×${r.coins}`, title: `Day ${nextCell + 1}` });
  };
  const claimMile = (m: { at: number; coins: number }) => {
    if (total < m.at || st.miles.includes(m.at)) { uiError(); return; }
    uiSuccess(); onGrant(m.coins); save({ ...st, miles: [...st.miles, m.at] });
    setReveal({ kind: 'coin', label: `Coins ×${m.coins}`, title: `${m.at} logins` });
  };
  if (!mounted) return null;
  return createPortal(
    <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} className="fixed inset-0 z-[310] overflow-hidden text-white" style={{ ...FONT, background: '#06140c' }}>
      <div className="absolute inset-0" style={{ background: 'repeating-linear-gradient(90deg,#1c7a34 0 8vh,#1f8a3a 8vh 16vh)' }} />
      <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg,rgba(2,24,12,.55) 0%,rgba(2,24,12,.05) 60%,rgba(2,24,12,.45) 100%)' }} />
      <div className="absolute left-0 right-0 top-0 flex items-center gap-[2vh] px-[max(2vh,env(safe-area-inset-left))] pt-[2vh]">
        <button onClick={() => { uiBack(); onClose(); }} className="w-[7vh] h-[7vh] rounded-full bg-black/50 text-[4.6vh] leading-none flex items-center justify-center pb-[0.5vh]">‹</button>
        <div className="font-extrabold text-[4.2vh] tracking-wide">DAILY LOGIN REWARDS</div>
      </div>
      <div className="absolute top-[11vh] left-[max(2vh,env(safe-area-inset-left))] text-[2vh] text-white drop-shadow">Přihlas se každý den a získej mince a bonusy!</div>
      <div className="absolute top-[16vh] bottom-[19vh] left-[max(2vh,env(safe-area-inset-left))] right-[max(2vh,env(safe-area-inset-right))] grid grid-cols-7 grid-rows-4 gap-[0.8vh]">
        {Array.from({ length: 28 }).map((_, i) => {
          const done = st.days.includes(i), cur = i === nextCell && canClaim, r = dayReward(i);
          return (
            <button key={i} onClick={cur ? claim : undefined} className={cn('relative rounded-[0.6vh] flex items-center justify-center border', done ? 'bg-white/35 border-white/40' : cur ? 'bg-[#e9ffe9] border-[#00ff85] border-2 animate-pulse text-[#0a3b1e]' : 'bg-white/85 border-white text-[#10321c]')}>
              <span className="absolute top-[0.3vh] left-[0.8vh] text-[1.5vh] opacity-60">{i + 1}</span>
              {r.icon === 'coins' ? <CoinStack coins={r.coins} className={cn('w-[7.4vh] h-[6vh]', done && 'opacity-30 grayscale')} /> : <FcIcon name={r.icon} className={cn('w-[6vh] h-[6vh]', done ? 'text-black/25' : 'text-[#d99a00]')} />}
              <span className="absolute bottom-[0.3vh] inset-x-0 text-center text-[1.6vh] font-bold">{r.label}</span>
              {done && <span className="absolute inset-0 flex items-center justify-center text-[#0aa84f] text-[4.4vh] bg-white/30">✓</span>}
            </button>
          );
        })}
      </div>
      <div className="absolute bottom-[2vh] left-[max(2vh,env(safe-area-inset-left))] right-[max(2vh,env(safe-area-inset-right))] h-[14vh] bg-white/85 text-[#10321c] rounded-[1vh] px-[2.4vh] flex items-center gap-[3vh]">
        <div className="text-center leading-tight"><div className="text-[1.8vh] opacity-70">TOTAL</div><div className="text-[4.4vh] font-extrabold">{total}<span className="opacity-50 text-[2.6vh]">/15</span></div></div>
        <div className="flex-1 flex items-center">
          {MILES.map((m, i) => {
            const ok = total >= m.at, got = st.miles.includes(m.at);
            return (
              <div key={m.at} className="flex-1 flex items-center">
                <div className={cn('flex-1 h-[0.7vh]', i === 0 ? 'opacity-0' : ok ? 'bg-[#f0b400]' : 'bg-black/20')} />
                <button onClick={() => claimMile(m)} className="flex flex-col items-center gap-[0.4vh]">
                  <span className={cn('w-[6.4vh] h-[6.4vh] rounded-full flex items-center justify-center text-[2.6vh] font-black border-[0.4vh]', got ? 'bg-black/15 border-black/10 text-black/30' : ok ? 'bg-[#ffd34d] border-white text-black animate-pulse' : 'bg-white border-black/20 text-black/50')}>{got ? '✓' : m.at}</span>
                  <span className="text-[1.5vh] opacity-70">{(m.coins / 1000)}k</span>
                </button>
              </div>
            );
          })}
        </div>
        <button onClick={claim} disabled={!canClaim} className={cn('h-[8vh] px-[4vh] rounded-full font-extrabold text-[2.6vh]', canClaim ? 'bg-[#00d46a] text-white' : 'bg-black/10 text-black/40')}>{canClaim ? 'CLAIM' : total >= 28 ? 'DONE' : 'TOMORROW'}</button>
      </div>
      {reveal && <RewardReveal reward={reveal} onDone={() => setReveal(null)} />}
    </motion.div>,
    document.body
  );
}
