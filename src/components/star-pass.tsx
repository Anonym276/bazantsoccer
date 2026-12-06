'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import type { Card } from '@/lib/definitions';
import { FcIcon } from '@/components/fc-ui';
import RewardReveal from '@/components/reward-reveal';
import { readPass, writePass, PASS_LEVELS, PASS_PER_LEVEL, DAY_LIMIT, type PassState } from '@/lib/star-pass';
import { hapticLight } from '@/lib/haptics';
import { rollPackCards } from '@/lib/pack-roll';
import { uiBack, uiOpen, uiSuccess, uiError } from '@/lib/ui-sounds';
import { cn } from '@/lib/utils';
import { RewardVisual } from '@/components/reward-visual';
import { grantUnlock, PRO_FREE } from '@/lib/cosmetics';
import { KITS, ballItem, kitItem, bootItem, bgItem, COLORS_EARN, CREST_SYMBOLS } from '@/lib/catalog';

/** STAR PASS (bez placené části) — žebříček 30 levelů; kredit za zápasy a denní odměny. Rozvržení podle FC Mobile. */
const FONT = { fontFamily: "'Poppins','Inter',system-ui,sans-serif" } as const;
type Rw = { coins: number; card: boolean; bonus: boolean; label: string; kind: 'coins' | 'ball' | 'boots' | 'kit' | 'bg' | 'color' | 'icon'; id?: string };
const BONUS_BG: Record<number, string> = { 5: 'bg_ice', 15: 'bg_neon', 25: 'bg_aurora' };
const PASS_KITS = KITS.filter(k => k.id.startsWith('pro_') && !PRO_FREE.has(k.id));
const reward = (lvl: number): Rw => {
  if (lvl % 10 === 0) return { coins: 3000, card: true, bonus: true, label: 'Player Card + 3 000', kind: 'coins' };
  if (lvl % 5 === 0) { const id = BONUS_BG[lvl]; return { coins: 1500, card: false, bonus: true, label: `${bgItem(id).name} Club BG + 1 500`, kind: 'bg', id }; }
  const m = lvl % 5;
  if (m === 2) { const id = `bx_${(lvl * 5) % 24}_${lvl % 8}`; return { coins: 0, card: false, bonus: false, label: ballItem(id).name, kind: 'ball', id }; }
  if (m === 3) { const id = PASS_KITS.length && lvl % 2 === 1 ? PASS_KITS[(lvl * 3) % PASS_KITS.length].id : `kt_${(lvl * 5) % 24}_${lvl % 7}`; return { coins: 0, card: false, bonus: false, label: kitItem(id).name + ' Kit', kind: 'kit', id }; }
  if (m === 4) { const id = `bt_${(lvl * 7) % 24}_${lvl % 4}`; return { coins: 0, card: false, bonus: false, label: bootItem(id).name + ' Boots', kind: 'boots', id }; }
  if (lvl % 10 === 1) { const cl = COLORS_EARN[(lvl * 3) % COLORS_EARN.length]; return { coins: 0, card: false, bonus: false, label: cl.name + ' Color', kind: 'color', id: cl.id }; }
  if (lvl % 10 === 6) { const ics = CREST_SYMBOLS.filter(x => !x.free); const sy = ics[(lvl * 2) % ics.length]; return { coins: 0, card: false, bonus: false, label: sy.name + ' Badge Symbol', kind: 'icon', id: sy.id }; }
  const c = 500 + (lvl % 5) * 150 + lvl * 20; return { coins: c, card: false, bonus: false, label: `Coins ×${c.toLocaleString()}`, kind: 'coins' };
};
const prettify = (id: string) => id.replace(/[-_]+/g, ' ').replace(/\b\w/g, m => m.toUpperCase());
const cardName = (c: Card) => c.name || prettify(c.id);

export default function StarPass({ cards, ownedCards, onClose, onGrant, onPackShow }: { onPackShow?: (ids: string[], title: string) => void; cards: Card[]; ownedCards: string[]; onClose: () => void; onGrant: (coins: number, ids: string[], extra?: { power?: number; rankPoints?: number }) => void }) {
  const [mounted, setMounted] = useState(false);
  const [st, setSt] = useState<PassState>({ credit: 0, claimed: [], day: '', dayCredit: 0 });
  const [reveal, setReveal] = useState<null | { label: string; kind: 'coin' | 'card'; imageUrl?: string; title?: string; visual?: { kind: 'ball' | 'boots' | 'kit' | 'bg' | 'color' | 'icon'; id?: string } }>(null);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { setMounted(true); setSt(readPass()); uiOpen(); }, []);
  const level = Math.min(PASS_LEVELS, Math.floor(st.credit / PASS_PER_LEVEL));   // dokončené levely
  const cur = st.credit - level * PASS_PER_LEVEL;
  const top = useMemo(() => [...cards].sort((a, b) => b.overall - a.overall), [cards]);
  const finalCard = top[Math.min(top.length - 1, Math.floor(top.length * 0.1))];

  const claim = (lvl: number) => {
    if (lvl > level || st.claimed.includes(lvl)) { uiError(); return; }
    const r = reward(lvl); hapticLight(); uiSuccess();
    let ids: string[] = []; let card: Card | undefined;
    if (r.card && top.length) {
      const pool = top.slice(Math.floor(top.length * 0.4)); const free = pool.filter(c => !ownedCards.includes(c.id));
      card = (free.length ? free : pool)[Math.floor(Math.random() * (free.length || pool.length))]; if (card) ids = [card.id];
    }
    if (r.kind !== 'coins' && r.id) grantUnlock(r.kind, r.id);
    // balíčky: lichý level 1 karta (basic/bronz), každý 5. level 2 karty (silver/bronz), každý 10. level 3 karty (gold/silver)
    const cmap: Record<string, Card> = Object.fromEntries(cards.map(c => [c.id, c]));
    const packIds = rollPackCards(cmap, lvl % 10 === 0 ? ['gold', 'silver'] : lvl % 5 === 0 ? ['silver', 'bronz'] : lvl % 2 === 1 ? ['basic', 'bronz'] : ['__none__'], lvl % 10 === 0 ? 3 : lvl % 5 === 0 ? 2 : 1);
    onGrant(r.coins, [...ids, ...packIds], { power: 4, rankPoints: lvl % 25 === 0 ? 2 : lvl % 10 === 0 ? 1 : lvl % 5 === 0 ? 1 : 0 });
    if (packIds.length && onPackShow) setTimeout(() => onPackShow(packIds, `STAR PASS · LEVEL ${lvl}`), 1800);
    const n = { ...st, claimed: [...st.claimed, lvl] }; setSt(n); writePass(n);
    setReveal(card ? { kind: 'card', label: cardName(card), imageUrl: card.imageUrl, title: `Level ${lvl}` } : r.kind !== 'coins' ? { kind: 'coin', label: r.label, title: `Level ${lvl}`, visual: { kind: r.kind, id: r.id } } : { kind: 'coin', label: `Coins ×${r.coins.toLocaleString()}`, title: `Level ${lvl}` });
  };
  const claimAll = () => { const l = Array.from({ length: level }, (_, i) => i + 1).find(x => !st.claimed.includes(x)); if (l) claim(l); else uiError(); };
  const scroll = (d: number) => row.current?.scrollBy({ left: d * row.current.clientWidth * 0.7, behavior: 'smooth' });
  if (!mounted) return null;
  const nextLvl = Math.min(PASS_LEVELS, level + 1);

  return createPortal(
    <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} className="fixed inset-0 z-[310] overflow-hidden text-white" style={{ ...FONT, background: '#0a1030' }}>
      <div className="absolute inset-0" style={{ background: 'linear-gradient(115deg,#3a2fd0 0%,#6a3de0 28%,#f08a2a 70%,#ffd23a 100%)' }} />
      <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'linear-gradient(120deg,transparent 40%,rgba(255,255,255,.7) 41% 43%,transparent 44%)' }} />
      <div className="absolute inset-0 opacity-35 mix-blend-overlay" style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,.7) 12%,transparent 13%)', backgroundSize: '1.8vh 1.8vh' }} />
      {/* hlavička */}
      <div className="absolute left-0 right-0 top-0 flex items-center px-[max(2vh,env(safe-area-inset-left))] pt-[2vh]">
        <button onClick={() => { uiBack(); onClose(); }} className="w-[7vh] h-[7vh] rounded-full bg-black/45 text-[4.6vh] leading-none flex items-center justify-center pb-[0.5vh]">‹</button>
        <div className="ml-[2vh] leading-tight"><div className="text-[1.9vh] font-semibold">FREE PASS</div><div className="text-[4.4vh] font-extrabold tracking-wide">STAR PASS</div></div>
        <div className="ml-auto flex items-center gap-[2vh] text-[2.4vh] font-semibold pr-[max(1vh,env(safe-area-inset-right))]"><FcIcon name="star-medal" className="w-[4vh] h-[4vh] text-[#6af0ff]" />{level}</div>
      </div>
      {/* levý popis + showcase */}
      <div className="absolute left-0 top-[22vh] w-[44%] pl-[max(8vh,env(safe-area-inset-left))] py-[2vh] text-right pr-[3vh]" style={{ background: 'linear-gradient(90deg,transparent,rgba(20,20,90,.45))' }}>
        <div className="text-[4.6vh] font-extrabold leading-none">LEVEL {PASS_LEVELS}</div>
        <div className="text-[2vh] mt-[0.6vh]">{finalCard ? `${finalCard.overall} OVR ${cardName(finalCard)}` : 'Top Player Card'}</div>
      </div>
      <div className="absolute left-[44%] top-[11vh] w-[22%] h-[34vh] flex items-center justify-center">
        {finalCard ? <img src={finalCard.imageUrl} alt="" className="h-full object-contain drop-shadow-[0_1vh_2vh_rgba(0,0,0,.5)]" style={{ transform: 'rotate(4deg)' }} /> : <FcIcon name="crown" className="w-[20vh] h-[20vh] text-[#ffd34d]" />}
      </div>
      {/* box levelu vpravo nahoře */}
      <div className="absolute right-[max(3vh,env(safe-area-inset-right))] top-[12vh] w-[36vh] rounded-[0.8vh] border-[0.3vh] border-[#3a8bff] bg-[#0b1f55]/95 px-[2vh] py-[1.4vh]">
        <div className="flex items-center gap-[1.6vh]"><div className="text-[3.4vh] font-extrabold">LEVEL {Math.min(PASS_LEVELS, level + 1)}</div>
          <div className="flex-1 h-[1vh] bg-black/50 rounded-full"><div className="h-full rounded-full bg-[#2dff97]" style={{ width: `${(cur / PASS_PER_LEVEL) * 100}%` }} /></div></div>
        <div className="mt-[0.8vh] border-t border-white/20 pt-[0.8vh] text-[1.9vh] text-white/85 leading-snug">
          <div className="flex justify-between"><span>Current Credit</span><b>{level >= PASS_LEVELS ? 'MAX' : `${cur}/${PASS_PER_LEVEL}`}</b></div>
          <div className="flex justify-between"><span>1-Day Limit</span><b>{st.dayCredit}/{DAY_LIMIT}</b></div>
        </div>
      </div>
      <button onClick={claimAll} className="absolute right-[max(3vh,env(safe-area-inset-right))] top-[31vh] w-[36vh] h-[7vh] rounded-full font-extrabold text-[2.6vh] text-[#1a2a00] shadow-[0_0.5vh_0_#6a8a00]" style={{ background: 'linear-gradient(90deg,#e8ff3a,#7cff5a)' }}>CLAIM REWARDS</button>

      {/* žebříček */}
      <div className="absolute left-0 right-0 top-[47vh] h-[1.1vh] bg-[#2a2f6a]"><div className="h-full bg-[#ffe400]" style={{ width: `${((level + cur / PASS_PER_LEVEL) / PASS_LEVELS) * 100}%` }} /></div>
      <button onClick={() => scroll(-1)} className="absolute left-[1vh] top-[63vh] z-10 text-[5vh] text-white/90">‹</button>
      <button onClick={() => scroll(1)} className="absolute right-[1vh] top-[63vh] z-10 text-[5vh] text-white/90">›</button>
      <div ref={row} className="absolute left-[5vh] right-[5vh] top-[44vh] bottom-[11vh] overflow-x-auto flex gap-[1.4vh] items-start pt-[2.4vh]" style={{ scrollbarWidth: 'none' }}>
        {Array.from({ length: PASS_LEVELS }).map((_, i) => {
          const lvl = i + 1, r = reward(lvl), done = lvl <= level, got = st.claimed.includes(lvl), next = lvl === nextLvl && !done;
          return (
            <div key={lvl} className="flex-shrink-0 flex flex-col items-center" style={{ width: r.bonus ? '30vh' : '20vh' }}>
              <div className={cn('w-[4.4vh] h-[4.4vh] rotate-45 -mt-[1.7vh] flex items-center justify-center text-[1.9vh] font-extrabold border-[0.3vh]', done ? 'bg-[#0a1a4a] border-[#ffe400] text-white' : 'bg-[#4a4f7a] border-transparent text-white/70')}><span className="-rotate-45">{lvl}</span></div>
              <button onClick={() => claim(lvl)} className={cn('mt-[1.4vh] w-full h-[22vh] rounded-[0.8vh] flex flex-col items-center justify-center gap-[1vh] relative overflow-hidden border', r.bonus ? 'border-[#6af0ff]/60' : 'border-white/20', next && 'ring-2 ring-[#ffe400]')} style={{ background: r.bonus ? 'linear-gradient(135deg,#19d9c0,#3a8bff 70%,#2a3fd0)' : 'linear-gradient(180deg,#14183a,#0a0d28)' }}>
                {r.bonus && <span className="absolute top-0 left-0 bg-[#9dff3a] text-[#1a2a00] text-[1.5vh] font-extrabold px-[1vh] py-[0.2vh]">★ BONUS</span>}
                {!done && <span className="absolute top-[0.6vh] right-[0.8vh] text-[2.2vh]">🔒</span>}
                <div className="flex items-center gap-[1.2vh]">
                  {r.kind === 'coins' ? <FcIcon name="coins" className={cn('w-[8vh] h-[8vh]', r.bonus ? 'text-[#ffe58a]' : 'text-[#ffd34d]')} /> : <RewardVisual r={{ kind: r.kind as any, id: r.id, label: r.label, icon: '' }} className="w-[9vh] h-[9vh]" />}
                  {r.card && <FcIcon name="team-idea" className="w-[8vh] h-[8vh] text-white" />}
                </div>
                <div className={cn('text-[2vh] font-semibold px-[0.6vh] text-center leading-tight', done || r.bonus ? 'text-white' : 'text-white/60')}>{r.label}</div>
                {done && <div className={cn('absolute bottom-0 inset-x-0 text-center text-[1.6vh] font-bold py-[0.3vh]', got ? 'bg-black/55 text-white/70' : 'bg-[#00ff85] text-black')}>{got ? '✓ CLAIMED' : 'CLAIM'}</div>}
              </button>
            </div>
          );
        })}
      </div>
      <div className="absolute left-0 right-0 bottom-0 h-[9vh] bg-[#06102e]/90 border-t-[0.3vh] border-[#6af0ff]/60 flex items-center justify-center text-[2.8vh] font-semibold"><span className="text-[#2dff97] mr-[1.4vh]">▼</span>STAR PASS</div>
      {reveal && <RewardReveal reward={reveal} onDone={() => setReveal(null)} />}
    </motion.div>,
    document.body
  );
}
