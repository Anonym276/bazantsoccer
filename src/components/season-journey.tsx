'use client';
import { RewardVisual } from '@/components/reward-visual';
import { useEffect, useState } from 'react';
import { JOURNEY, readJourney, readStats, writeJourney } from '@/lib/cosmetics';
import { applyReward } from '@/components/advent-calendar';
import { hapticLight } from '@/lib/haptics';
import { uiBack, uiSuccess, uiError } from '@/lib/ui-sounds';

/** SEASON JOURNEY — Chronicle s úkoly (jiný princip než Winter Chronicle): splň milníky a vyzvedni odměnu. */
export default function SeasonJourney({ onClose, onGrant }: { onClose: () => void; onGrant: (coins: number) => void }) {
  const [stats, setStats] = useState<any>({}); const [claimed, setClaimed] = useState<string[]>([]); const [msg, setMsg] = useState('');
  useEffect(() => { setStats(readStats()); setClaimed(readJourney()); }, []);
  const claim = (m: typeof JOURNEY[number]) => {
    const v = stats[m.stat] || 0;
    if (claimed.includes(m.id)) { setMsg('Už vyzvednuto.'); uiError(); return; }
    if (v < m.goal) { setMsg(`Ještě ${m.goal - v}× — ${m.title}`); uiError(); return; }
    hapticLight(); uiSuccess(); applyReward(m.reward, onGrant);
    const n = [...claimed, m.id]; setClaimed(n); writeJourney(n); setMsg(`Vyzvednuto: ${m.reward.label}`);
  };
  const done = claimed.length;
  return (
    <div className="absolute inset-0 z-[90] overflow-hidden text-white" style={{ background: 'linear-gradient(160deg,#0a2a24 0%,#0d3b35 45%,#08162a 100%)' }}>
      <div className="absolute left-0 right-0 top-0 h-[7vh] flex items-center gap-3 px-3">
        <button onClick={() => { uiBack(); onClose(); }} className="w-[5vh] h-[5vh] rounded-full bg-black/40 text-[3vh]">‹</button>
        <div className="fc-title text-[3.8vh]">SEASON JOURNEY</div>
        <div className="ml-auto fc-head text-[2vh]">{done} / {JOURNEY.length} COMPLETED</div>
      </div>
      <div className="absolute inset-x-[3%] top-[9vh] bottom-[6vh] grid grid-cols-2 gap-[1.2vh] content-start overflow-y-auto">
        {JOURNEY.map(m => {
          const v = Math.min(stats[m.stat] || 0, m.goal), ok = v >= m.goal, got = claimed.includes(m.id);
          return (
            <button key={m.id} onClick={() => claim(m)} className="flex items-center gap-[1.6vh] border p-[1.4vh] text-left" style={{ background: got ? 'rgba(25,224,138,.12)' : ok ? 'linear-gradient(90deg,#1f9d63,#0f6b45)' : 'rgba(0,0,0,.4)', borderColor: ok && !got ? '#19e08a' : 'rgba(255,255,255,.2)', opacity: got ? 0.55 : 1 }}>
              <span className="w-[9vh] flex justify-center"><RewardVisual r={m.reward} className="w-[8vh] h-[8vh]" /></span>
              <span className="flex-1 min-w-0">
                <span className="block fc-head text-[2.2vh] truncate">{m.title}</span>
                <span className="block h-[1.2vh] bg-black/50 rounded-full overflow-hidden mt-1"><span className="block h-full bg-[#19e08a]" style={{ width: `${(v / m.goal) * 100}%` }} /></span>
                <span className="block text-[1.6vh] text-white/70 mt-0.5">{v} / {m.goal} · {m.reward.label}</span>
              </span>
              <span className="fc-title text-[2.4vh]">{got ? '✓' : ok ? 'CLAIM' : '🔒'}</span>
            </button>
          );
        })}
      </div>
      <div className="absolute inset-x-[3%] bottom-[1.6vh] text-center fc-head text-[1.9vh] text-white/80">{msg || 'Hraj zápasy, trénuj a přihlašuj se — odměny jsou míče, kopačky, dresy a stadiony.'}</div>
    </div>
  );
}
