'use client';
import { useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import { Star, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Lock } from 'lucide-react';
import { useFirestore } from '@/firebase';
import { SKILL_CATALOG, SKILL_DIRS, DIR_LABEL, skillById, ownedSkillIds, type SkillDir } from '@/lib/skill-moves';
import { hapticLight } from '@/lib/haptics';
import type { PlayerData } from '@/lib/definitions';

const ICON = { up: ArrowUp, down: ArrowDown, left: ArrowLeft, right: ArrowRight } as const;
const POS: Record<SkillDir, string> = { up: 'col-start-2 row-start-1', left: 'col-start-1 row-start-2', right: 'col-start-3 row-start-2', down: 'col-start-2 row-start-3' };

export function SkillSlotsPanel({ playerData, userId, stars, setPlayerData }: { playerData: PlayerData; userId?: string; stars: number; setPlayerData?: (d: PlayerData) => void }) {
  const firestore = useFirestore();
  const [dir, setDir] = useState<SkillDir>('up');
  const slots: Record<string, string> = ((playerData as any).skillSlots) || {};
  const owned = ownedSkillIds(playerData);
  const assign = async (id: string | null) => {
    hapticLight();
    const next: Record<string, string> = { ...slots };
    if (id) { for (const k of Object.keys(next)) if (next[k] === id) delete next[k]; next[dir] = id; } else delete next[dir];
    setPlayerData?.({ ...playerData, ...({ skillSlots: next } as any) });
    try { (globalThis as any).__bzSkillSlots = next; } catch { /* */ }
    if (firestore && userId) { try { await setDoc(doc(firestore, 'users', userId), { skillSlots: next }, { merge: true }); } catch { /* offline */ } }
  };
  return (
    <div className="flex-1 overflow-y-auto touch-pan-y p-2 text-white">
      <div className="text-white/60 text-[1.6vh] mb-1.5">{stars >= 5 ? 'Vyber směr swipe a přiřaď kličku (platí pro všechny hráče).' : `Hráč umí kličky do ${stars}★. Vyber směr swipe a přiřaď kličku.`}</div>
      <div className="grid grid-cols-3 grid-rows-3 gap-1.5 mx-auto w-[26vh] mb-2">
        {SKILL_DIRS.map(d => {
          const I = ICON[d]; const sk = skillById(slots[d]);
          const can = !sk || sk.stars <= stars;
          return (
            <button key={d} onClick={() => { hapticLight(); setDir(d); }} className={`${POS[d]} h-[8vh] flex flex-col items-center justify-center border-2 ${dir === d ? 'border-[#00ff85] bg-[#00ff85]/15' : 'border-white/20 bg-black/40'}`}>
              <I className="w-[2.4vh] h-[2.4vh]" />
              <span className={`text-[1.2vh] leading-tight text-center px-0.5 ${can ? 'text-white/80' : 'text-red-300'}`}>{sk ? sk.name : '—'}</span>
            </button>
          );
        })}
        <div className="col-start-2 row-start-2 flex items-center justify-center text-white/40 fc-head text-[1.4vh]">SWIPE</div>
      </div>
      <div className="fc-head text-[1.8vh] mb-1">{DIR_LABEL[dir]}</div>
      <div className="flex flex-col gap-1">
        {SKILL_CATALOG.map(s => {
          const have = owned.includes(s.id); const can = s.stars <= stars; const sel = slots[dir] === s.id;
          return (
            <button key={s.id} disabled={!have} onClick={() => assign(s.id)} className={`flex items-center gap-2 px-2 py-1.5 border ${sel ? 'border-[#00ff85] bg-[#00ff85]/15' : 'border-white/15 bg-black/40'} ${have ? '' : 'opacity-40'}`}>
              <div className="flex-1 text-left min-w-0">
                <div className="fc-head text-[1.8vh] truncate">{s.name}</div>
                <div className="flex gap-0.5">{Array.from({ length: s.stars }).map((_, i) => <Star key={i} className="w-[1.5vh] h-[1.5vh] text-[#ffd34d] fill-[#ffd34d]" />)}</div>
              </div>
              {!have ? <Lock className="w-[2vh] h-[2vh]" /> : !can ? <span className="text-red-300 text-[1.3vh]">chybí ★</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
