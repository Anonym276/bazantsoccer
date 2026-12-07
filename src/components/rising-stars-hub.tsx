'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import type { LiveEvent, Card } from '@/lib/definitions';
import { FcIcon } from '@/components/fc-ui';
import { SpIcon } from '@/components/sp-icon';
import { hapticLight, hapticMedium } from '@/lib/haptics';
import { uiBack, uiOpen, uiSuccess, uiError, uiPick } from '@/lib/ui-sounds';
import RewardReveal from '@/components/reward-reveal';
import { cn } from '@/lib/utils';

/**
 * RISING STARS — event s novou mechanikou: za zápasy sbíráš Star Points a utrácíš je v "Star Scout" losování.
 * Pity: každé 10. losování bez karty = zaručená karta. Sběr 5 různých Rising Star karet dá bonus.
 */
type Props = {
  event: LiveEvent; coins?: number; signingPoints?: number; cards: Card[]; ownedCards: string[];
  onGrant: (coins: number, cardIds: string[], extra?: { power?: number; rankPoints?: number; signingPoints?: number }) => void;
  onClose: () => void; onGo: (screen: string) => void;
};
type Prize = { kind: 'coin' | 'card' | 'rank' | 'sp' | 'power' | 'jackpot'; coins?: number; rank?: number; sp?: number; power?: number; card?: Card; label: string };

const FONT = { fontFamily: "'Poppins','Inter',system-ui,sans-serif" } as const;
const day = () => new Date().toISOString().slice(0, 10);
const COST = 100;
const PITY = 10;
const GOLD = '#ffd34d';
const PANEL = 'relative flex-shrink-0 h-[72vh] rounded-[0.8vh] border-[0.35vh] border-[#ffd34d]/80 overflow-hidden flex flex-col';
const PANEL_BG = { background: 'linear-gradient(180deg,#14305f 0%,#0d2146 55%,#081631 100%)' } as const;
const Head = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="h-[6.4vh] flex items-center justify-between px-[2vh] font-extrabold text-[3.3vh] text-[#2a1c00]" style={{ background: 'linear-gradient(180deg,#ffe58a,#e8b630)' }}>{children}{right}</div>
);
const Star = ({ s = '3vh', on = true }: { s?: string; on?: boolean }) => <span style={{ fontSize: s, color: on ? GOLD : 'rgba(255,255,255,.2)', textShadow: on ? '0 0 1vh rgba(255,211,77,.7)' : 'none' }}>★</span>;

export default function RisingStarsHub({ event, coins = 0, signingPoints = 0, cards, ownedCards, onGrant, onClose, onGo }: Props) {
  const key = `fc_rs_${event.id}`;
  const [mounted, setMounted] = useState(false);
  const [tab, setTab] = useState<'main' | 'scout'>('main');
  const [st, setSt] = useState({ pts: 0, draws: 0, sinceCard: 0, claimedDay: '', missions: [0, 0, 0], missionDay: '', stars: [] as string[], bonus: false });
  const [reveal, setReveal] = useState<null | { label: string; kind: 'coin' | 'token' | 'card'; imageUrl?: string; title?: string }>(null);
  const [rolling, setRolling] = useState(false);
  const [results, setResults] = useState<Prize[] | null>(null);
  const [toast, setToast] = useState('');

  useEffect(() => {
    setMounted(true);
    try { const r = JSON.parse(localStorage.getItem(key) || '{}'); setSt(s => ({ ...s, ...r })); } catch {}
    uiOpen();
  }, [key]);
  const upd = (patch: Partial<typeof st>) => setSt(s => { const n = { ...s, ...patch }; try { localStorage.setItem(key, JSON.stringify(n)); } catch {} return n; });
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 1800); };

  // Pool: pouze karty z edice rising_star (zatím žádné nejsou — pak se karetní odměny nahradí Signing Points)
  const { pool, top } = useMemo(() => {
    const rs = [...cards].filter(c => (c.edition || '') === 'rising_star' || (c as any).templateId === 'rising_star').sort((a, b) => a.overall - b.overall);
    const n = rs.length;
    return { pool: rs, top: rs.slice(Math.floor(n * 0.8)) };
  }, [cards]);
  const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
  const unowned = (a: Card[]) => { const f = a.filter(c => !ownedCards.includes(c.id)); return f.length ? f : a; };

  const roll = (forceCard: boolean): Prize => {
    const hasPool = pool.length > 0;
    if (forceCard && hasPool) { const c = pick(unowned(pool)); return { kind: 'card', card: c, label: c.name }; }
    const r = Math.random() * 100;
    if (r < 12) { const v = pick([300, 500, 800]); return { kind: 'coin', coins: v, label: `${v} coinů` }; }
    if (r < 18) { const v = pick([1500, 2500]); return { kind: 'coin', coins: v, label: `${v} coinů` }; }
    if (r < 36) { const v = pick([1, 1, 2]); return { kind: 'rank', rank: v, label: `${v}× Rank Up bod` }; }
    if (r < 40) { return { kind: 'rank', rank: 4, label: '4× Rank Up bod' }; }
    if (r < 64) { const v = pick([100, 150, 250]); return { kind: 'sp', sp: v, label: `${v} Signing Points` }; }
    if (r < 72) { const v = pick([500, 800]); return { kind: 'sp', sp: v, label: `${v} Signing Points` }; }
    if (r < 82) { const v = pick([10, 15, 25]); return { kind: 'power', power: v, label: `Síla +${v}` }; }
    if (!hasPool) { const v = pick([400, 600, 1000]); return { kind: 'sp', sp: v, label: `${v} Signing Points` }; }
    if (r >= 98 && top.length) { const c = pick(unowned(top)); return { kind: 'jackpot', card: c, label: c.name }; }
    const c = pick(unowned(pool)); return { kind: 'card', card: c, label: c.name };
  };

  const scout = (n: 1 | 10) => {
    const cost = n === 10 ? COST * 9 : COST;
    if (rolling) return;
    if (st.pts < cost) { uiError(); flash('Nedostatek Star Points'); return; }
    hapticMedium(); uiPick(); setRolling(true);
    let since = st.sinceCard; const got: Prize[] = []; const newStars = [...st.stars];
    for (let i = 0; i < n; i++) {
      const forced = since + 1 >= PITY;
      const p = roll(forced);
      since = p.card ? 0 : since + 1;
      if (p.card && !newStars.includes(p.card.id)) newStars.push(p.card.id);
      got.push(p);
    }
    setTimeout(() => {
      setRolling(false); onGrant(got.reduce((a, p) => a + (p.coins || 0), 0), got.filter(p => p.card).map(p => p.card!.id), { rankPoints: got.reduce((a, p) => a + (p.rank || 0), 0), signingPoints: got.reduce((a, p) => a + (p.sp || 0), 0), power: got.reduce((a, p) => a + (p.power || 0), 0) });
      upd({ pts: st.pts - cost, draws: st.draws + n, sinceCard: since, stars: newStars });
      uiSuccess();
      if (n === 1) {
        const p = got[0];
        setReveal(p.card ? { kind: 'card', label: p.card.name, imageUrl: p.card.imageUrl, title: p.kind === 'jackpot' ? 'JACKPOT!' : 'Rising Star' }
          : p.kind === 'coin' ? { kind: 'coin', label: `Coins ×${p.coins}` } : { kind: 'token', label: p.label });
      } else setResults(got);
    }, 1600);
  };

  const claimDaily = () => { if (st.claimedDay === day()) return; uiSuccess(); upd({ claimedDay: day(), pts: st.pts + 300 }); setReveal({ kind: 'token', label: 'Star Points ×300' }); };
  const mdone = st.missionDay === day() ? st.missions : [0, 0, 0];
  const MIS = [{ n: 'Zahraj zápas (Quick Match)', t: 1, x: 120, s: 'league' }, { n: 'Zahraj Head to Head', t: 1, x: 200, s: 'friendly' }, { n: 'Zahraj 3 zápasy', t: 3, x: 250, s: 'league' }];
  const playMission = (i: number) => {
    const m = [...mdone]; m[i] += 1; if (i < 2) m[2] += 1;
    let gain = 0; MIS.forEach((mm, k) => { if (mdone[k] < mm.t && m[k] >= mm.t) gain += mm.x; });
    upd({ missions: m, missionDay: day(), pts: st.pts + gain });
    onGo(MIS[i].s);
  };
  const collected = st.stars.length;
  const bonusReady = collected >= 5 && !st.bonus;

  if (!mounted) return null;
  const tabBtn = (k: 'main' | 'scout', n: string) => (
    <button key={k} onClick={() => { hapticLight(); setTab(k); }} className={cn('h-[8vh] px-[4vh] text-[2.5vh] font-semibold min-w-[19vh] bg-[#10213f] border-[0.3vh]', tab === k ? 'text-white border-[#ffd34d]' : 'text-white/45 border-transparent')} style={FONT}>{n}</button>
  );

  return createPortal(
    <motion.div initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} className="fixed inset-0 z-[300] overflow-hidden" style={{ background: '#050b1c', ...FONT }}>
      <div className="absolute inset-0" style={{ background: 'linear-gradient(120deg,#07142e 0%,#0e2f63 45%,#0a1a3a 100%)' }} />
      <div className="absolute inset-0 opacity-40" style={{ backgroundImage: 'radial-gradient(rgba(255,211,77,.8) 8%,transparent 9%)', backgroundSize: '3.2vh 3.2vh', backgroundPosition: '1vh 1vh' }} />
      <img src={event.imageUrl} alt="" className="absolute left-0 top-0 h-full w-[56%] object-cover" style={{ objectPosition: '35% 30%', WebkitMaskImage: 'linear-gradient(90deg,#000 50%,transparent 100%)', maskImage: 'linear-gradient(90deg,#000 50%,transparent 100%)', opacity: tab === 'main' ? 0.9 : 0.45 }} />

      <div className="absolute left-0 right-0 top-0 z-20 flex items-center px-[max(2vh,env(safe-area-inset-left))] pt-[2.2vh]">
        <button onClick={() => { uiBack(); onClose(); }} className="w-[8vh] h-[8vh] rounded-full bg-[#1a2b52] text-white text-[5vh] leading-none flex items-center justify-center pb-[0.6vh]">‹</button>
        <div className="ml-[2.5vh] text-[5.2vh] font-extrabold text-white tracking-wide">{event.name}</div>
        <div className="ml-auto flex items-center gap-[2.6vh] text-white text-[2.5vh] font-semibold pr-[max(1vh,env(safe-area-inset-right))]">
          <span className="flex items-center gap-[0.8vh]"><FcIcon name="coins" className="w-[4.2vh] h-[4.2vh] text-[#ffd34d]" />{coins.toLocaleString()}</span>
          <span className="flex items-center gap-[0.8vh]"><SpIcon className="w-[4.2vh] h-[4.2vh]" />{signingPoints.toLocaleString()}</span>
          <span className="flex items-center gap-[0.8vh]"><Star s="4.2vh" />{st.pts}</span>
        </div>
      </div>
      <div className="absolute left-[max(2vh,env(safe-area-inset-left))] top-[12.5vh] z-20 flex gap-[0.6vh]">{tabBtn('main', 'MAIN')}{tabBtn('scout', 'STAR SCOUT')}</div>

      {tab === 'main' && (
        <>
          <div className="absolute z-10 left-[max(5vh,env(safe-area-inset-left))] top-[27vh] max-w-[38%]">
            <div className="text-[2.6vh] font-bold text-[#ffd34d]">{event.subtitle}</div>
            <div className="fc-title text-[11vh] leading-[0.85] text-white" style={{ textShadow: '0 .6vh 0 #e8b630, 0 1.4vh 2vh rgba(0,0,0,.5)' }}>{event.name}</div>
            <div className="mt-[2vh] text-[2.2vh] font-medium text-white/95 bg-black/35 px-[1.4vh] py-[1vh] rounded leading-snug">Plň denní mise, sbírej Star Points a v Star Scoutu losuj mladé hvězdy. Každé {PITY}. losování zaručuje kartu.</div>
            <button onClick={() => { hapticLight(); setTab('scout'); }} className="mt-[2.4vh] h-[7.4vh] px-[5vh] rounded-full text-[#2a1c00] font-extrabold text-[2.8vh] shadow-[0_0.6vh_0_#a67a10]" style={{ background: 'linear-gradient(180deg,#ffe58a,#e8b630)' }}>STAR SCOUT</button>
          </div>
          <div className="absolute z-10 right-[max(2vh,env(safe-area-inset-right))] top-[22vh]">
            <div className={PANEL + ' w-[68vh]'} style={{ ...PANEL_BG, height: '62vh' }}>
              <Head right={<span className="text-[2vh]">DAILY</span>}>Daily Missions</Head>
              <div className="flex-1 flex flex-col gap-[1.2vh] p-[1.4vh]">
                <button onClick={claimDaily} disabled={st.claimedDay === day()} className={cn('h-[9vh] rounded-[1vh] flex items-center gap-[2vh] px-[2vh] text-left', st.claimedDay === day() ? 'bg-white/10 text-white/40' : 'text-[#2a1c00] font-bold')} style={st.claimedDay === day() ? undefined : { background: 'linear-gradient(90deg,#ffe58a,#e8b630)' }}>
                  <Star s="4.6vh" /><span className="text-[2.5vh] flex-1">Denní odměna</span><span className="text-[2.4vh] font-extrabold">{st.claimedDay === day() ? '✓' : '+300 ★'}</span>
                </button>
                {MIS.map((m, i) => (
                  <div key={m.n} className="h-[9vh] rounded-[1vh] bg-[#16305c] flex items-center gap-[1.6vh] px-[2vh]">
                    <div className="flex-1 min-w-0"><div className="text-white text-[2.3vh] font-semibold truncate">{m.n}</div>
                      <div className="mt-[0.6vh] h-[1vh] bg-black/50 rounded-full"><div className="h-full rounded-full bg-[#ffd34d]" style={{ width: `${Math.min(100, (mdone[i] / m.t) * 100)}%` }} /></div></div>
                    <span className="text-[#ffd34d] text-[2.3vh] font-bold w-[8vh] text-right">+{m.x} ★</span>
                    <button onClick={() => playMission(i)} className="h-[5.6vh] px-[2.4vh] rounded-full bg-[#00ff85] text-black font-extrabold text-[2.2vh]">PLAY</button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {tab === 'scout' && (
        <div className="absolute left-0 right-0 top-[24vh] z-10 flex gap-[3vh] overflow-x-auto snap-x px-[18vh] pb-[2vh]" style={{ scrollbarWidth: 'none', scrollPaddingLeft: '18vh' }}>
          <div className={PANEL + ' w-[90vh] snap-start'} style={PANEL_BG}>
            <Head right={<span className="text-[2.2vh]">Pity {st.sinceCard}/{PITY}</span>}>Star Scout</Head>
            <div className="flex-1 flex flex-col items-center justify-center gap-[1.6vh]">
              <motion.div animate={rolling ? { rotate: [0, -8, 8, -8, 8, 0], scale: [1, 1.12, 1, 1.12, 1, 1.25] } : { y: [0, -1.2, 0] }} transition={rolling ? { duration: 1.5 } : { repeat: Infinity, duration: 2.6 }}
                className="relative w-[22vh] h-[22vh] rounded-full flex items-center justify-center" style={{ background: 'radial-gradient(circle,#ffe58a 0%,#e8b630 45%,#7a5410 100%)', boxShadow: rolling ? '0 0 6vh #ffd34d' : '0 0 2.4vh rgba(255,211,77,.6)' }}>
                <span className="text-[13vh] leading-none text-[#2a1c00]">★</span>
              </motion.div>
              <div className="w-[60%] h-[1.4vh] bg-black/50 rounded-full"><div className="h-full rounded-full bg-[#ffd34d]" style={{ width: `${(st.sinceCard / PITY) * 100}%` }} /></div>
              <div className="text-white/80 text-[2vh]">Zaručená karta za {Math.max(0, PITY - st.sinceCard)} losování</div>
              <div className="flex gap-[3vh]">
                <button onClick={() => scout(1)} disabled={rolling} className="h-[9vh] w-[26vh] rounded-full font-extrabold text-[2.6vh] text-[#2a1c00] disabled:opacity-50" style={{ background: 'linear-gradient(180deg,#ffe58a,#e8b630)' }}>SCOUT ×1 · {COST} ★</button>
                <button onClick={() => scout(10)} disabled={rolling} className="h-[9vh] w-[30vh] rounded-full font-extrabold text-[2.6vh] text-black bg-[#00ff85] disabled:opacity-50">SCOUT ×10 · {COST * 9} ★</button>
              </div>
            </div>
          </div>
          <div className={PANEL + ' w-[66vh] snap-start'} style={PANEL_BG}>
            <Head>Prize Pool</Head>
            <div className="flex-1 flex flex-col gap-[1vh] p-[1.4vh] text-white text-[2.2vh]">
              {[['Rank Up body (1–4)', '22 %', 'star-medal'], ['Signing Points (100–800)', '32 %', 'sp'], ['Síla karet +10–25', '10 %', 'coins'], ['Coiny (300–2 500)', '18 %', 'coins'], ['Rising Star karta', '16 %', 'team-idea'], ['JACKPOT karta (top OVR)', '2 %', 'crown']].map(([n, p, ic]) => (
                <div key={n} className="flex-1 rounded-[0.8vh] bg-[#16305c] flex items-center gap-[1.6vh] px-[1.6vh]">{ic === 'sp' ? <SpIcon className="w-[5vh] h-[5vh]" /> : <FcIcon name={ic as 'coins'} className="w-[5vh] h-[5vh] text-[#ffd34d]" />}<span className="flex-1">{n}</span><b className="text-[#ffd34d]">{p}</b></div>
              ))}
              <div className="text-white/60 text-[1.8vh] text-center">Každé {PITY}. losování bez karty = zaručená karta.</div>
            </div>
          </div>
          <div className={PANEL + ' w-[66vh] snap-start'} style={PANEL_BG}>
            <Head right={<span className="text-[2.2vh]">{Math.min(collected, 5)}/5</span>}>Collection</Head>
            <div className="flex-1 flex flex-col p-[1.6vh] gap-[1.4vh]">
              <div className="flex-1 grid grid-cols-5 gap-[1vh]">
                {Array.from({ length: 5 }).map((_, i) => {
                  const c = cards.find(x => x.id === st.stars[i]);
                  return <div key={i} className="rounded-[0.8vh] bg-black/40 border border-white/15 overflow-hidden flex items-center justify-center">{c ? <img src={c.imageUrl} alt="" className="w-full h-full object-cover" /> : <Star s="5vh" on={false} />}</div>;
                })}
              </div>
              <div className="text-white text-[2.1vh] text-center">Získej 5 různých Rising Star karet a odemkni bonus <b className="text-[#ffd34d]">+10 000 mincí</b>.</div>
              <button disabled={!bonusReady} onClick={() => { onGrant(10000, []); upd({ bonus: true }); setReveal({ kind: 'coin', label: 'Coins ×10 000', title: 'Collection Bonus' }); }} className={cn('h-[7vh] rounded-full font-extrabold text-[2.5vh]', bonusReady ? 'bg-[#00ff85] text-black' : 'bg-black/40 text-white/50')}>{st.bonus ? 'CLAIMED' : bonusReady ? 'CLAIM' : 'LOCKED'}</button>
            </div>
          </div>
          <div className="flex-shrink-0 w-[10vh]" />
        </div>
      )}

      <AnimatePresence>
        {results && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-40 bg-black/85 flex flex-col items-center justify-center gap-[2vh]">
            <div className="fc-title text-[6vh] text-[#ffd34d]">SCOUT RESULTS</div>
            <div className="grid grid-cols-5 gap-[1.2vh] w-[80%]">
              {results.map((p, i) => (
                <motion.div key={i} initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: i * 0.08 }} className={cn('h-[15vh] rounded-[0.8vh] border overflow-hidden flex flex-col items-center justify-center text-center text-white text-[1.9vh] px-1', p.kind === 'jackpot' ? 'border-[#ffd34d] bg-[#3a2a00]' : 'border-white/20 bg-[#16305c]')}>
                  {p.card ? <><img src={p.card.imageUrl} alt="" className="h-[10vh] object-cover" /><span className="truncate w-full">{p.card.name}</span></> : p.kind === 'sp' ? <><SpIcon className="w-[6vh] h-[6vh]" /><span>{p.sp} SP</span></> : p.kind === 'rank' ? <><Star s="6vh" /><span>Rank ×{p.rank}</span></> : p.kind === 'power' ? <><span className="text-[5vh]">⚡</span><span>+{p.power}</span></> : <><FcIcon name="coins" className="w-[6vh] h-[6vh] text-[#ffd34d]" /><span>{p.coins}</span></>}
                </motion.div>
              ))}
            </div>
            <button onClick={() => setResults(null)} className="h-[7.4vh] px-[8vh] rounded-full bg-[#00ff85] text-black font-extrabold text-[2.8vh]">CONTINUE</button>
          </motion.div>
        )}
      </AnimatePresence>
      {toast && <div className="absolute z-30 left-1/2 -translate-x-1/2 bottom-[6vh] bg-black/80 text-white text-[2.4vh] px-[3vh] py-[1.4vh] rounded">{toast}</div>}
      {reveal && <RewardReveal reward={reveal} onDone={() => setReveal(null)} />}
    </motion.div>,
    document.body
  );
}
