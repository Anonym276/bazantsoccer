'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import type { LiveEvent } from '@/lib/definitions';
import { FcIcon } from '@/components/fc-ui';
import type { FcIconName } from '@/lib/fc-icons';
import { hapticLight } from '@/lib/haptics';
import { uiBack, uiOpen, uiSuccess, uiPick, uiError } from '@/lib/ui-sounds';
import { buildMatch3DConfig } from '@/match3d/buildTeams';
import type { PlayerData, GameConfig } from '@/lib/definitions';
import { Crest } from '@/components/club-crest';
import RewardReveal from '@/components/reward-reveal';
import { cn } from '@/lib/utils';

/**
 * Live event hub — rozvržení podle FC Mobile "Rivals": celoobrazovkové umělecké pozadí s postavami,
 * záložky MAIN | kapitola, vodorovně posuvné fialové panely s tyrkysovou hlavičkou
 * (Daily Rivals, Achievements, Derby Predictor, For Your Team, Reward).
 */
type Props = { event: LiveEvent; coins?: number; onCoins?: (n: number) => void; onClose: () => void; onGo: (screen: string) => void; playerData?: PlayerData; gameConfig?: GameConfig; startMatch?: (config: any, onComplete: (r: any) => void | Promise<void>) => void; playerName?: string };

type Side = { id: 'a' | 'b'; name: string; short: string; c1: string; c2: string; c3: string };
const SIDES: Record<string, [Side, Side]> = {
  default: [
    { id: 'a', name: 'Bažant Lions', short: 'BLI', c1: '#0d6b3a', c2: '#ffffff', c3: '#f2c200' },
    { id: 'b', name: 'Bažant City', short: 'BCI', c1: '#1b4fd8', c2: '#ffffff', c3: '#14202e' },
  ],
};

const DAYS: { label: string; icon: FcIconName }[] = [
  { label: '500', icon: 'coins' }, { label: '1 000', icon: 'coins' }, { label: 'PACK', icon: 'open-treasure-chest' },
  { label: '1 500', icon: 'coins' }, { label: 'TOKEN', icon: 'star-medal' }, { label: '2 500', icon: 'coins' }, { label: 'PLAYER', icon: 'crown' },
];

const hashN = (str: string) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0); };
const PRED_ROUNDS = ['Derby · 1. kolo', 'Derby · 2. kolo', 'Derby · finále'];
const predResult = (d: string, i: number) => { const h = hashN(d + ':' + i); const a = h % 4, b = (h >> 4) % 4; return { a, b, w: a > b ? 'a' : a < b ? 'b' : 'x' } as { a: number; b: number; w: 'a' | 'b' | 'x' }; };
const ACH = [
  { n: 'Odehraj 15 zápasů Daily Rivals', t: 15, x: 300 }, { n: 'Dej 50 gólů v zápasech', t: 50, x: 300 },
  { n: 'Vyhraj 5× Head to Head', t: 5, x: 400 }, { n: 'Vyhraj 10× VS Attack', t: 10, x: 400 },
];
const GOAL = 3000;
const day = () => new Date().toISOString().slice(0, 10);
const PANEL = 'relative flex-shrink-0 h-[72vh] rounded-[0.8vh] border-[0.35vh] border-white/90 overflow-hidden flex flex-col';
const PANEL_BG = { background: 'linear-gradient(180deg,#4a3ad6 0%,#3a2aa8 55%,#2a1f80 100%)' } as const;
const FONT = { fontFamily: "'Poppins','Inter',system-ui,sans-serif" } as const;

function Token({ side, size = '7vh' }: { side?: Side; size?: string }) {
  const s = side;
  return (
    <span className="relative inline-flex items-center justify-center rounded-full flex-shrink-0" style={{ width: size, height: size, background: 'conic-gradient(#ff5db1,#ffb02e,#35e0a1,#3a9bff,#a35dff,#ff5db1)', padding: `calc(${size} * 0.08)`, boxSizing: 'border-box' }}>
      {s ? <Crest name={s.name} color={s.c1} size="100%" /> : <span className="block w-full h-full rounded-full bg-[#111]" />}
    </span>
  );
}
const Clock = () => <span className="absolute -right-[0.6vh] top-[0.2vh] w-[2.8vh] h-[2.8vh] rounded-full bg-black text-white flex items-center justify-center text-[1.7vh] border border-white/60">◔</span>;
const ModeBtn = ({ icon, label, win, onClick, disabled }: { icon: FcIconName; label: string; win: string; onClick: () => void; disabled?: boolean }) => (
  <button disabled={disabled} onClick={onClick} className="flex flex-col items-center gap-[0.6vh] disabled:opacity-40 active:scale-95 transition">
    <span className="text-[2vh] font-semibold text-white/90 tracking-wide" style={FONT}>{label}</span>
    <span className="relative flex items-center justify-center w-[13vh] h-[13vh] rounded-full" style={{ background: 'radial-gradient(circle,rgba(255,255,255,.12) 55%,rgba(255,255,255,.04) 100%)' }}>
      <span className="relative w-[9.6vh] h-[9.6vh] rounded-full bg-black border-[0.4vh] border-white flex items-center justify-center shadow-[0_0_2vh_rgba(120,255,230,.35)]">
        <FcIcon name={icon} className="w-[6vh] h-[6vh]" style={{ color: '#b6ff4a', filter: 'drop-shadow(0 0 .8vh #19e3c8)' }} />
      </span>
      <Clock />
    </span>
    <span className="flex items-center gap-[0.5vh] text-[2vh] text-white font-semibold" style={FONT}>Win <Token size="2.8vh" /> x{win}</span>
  </button>
);

export default function LiveEventHub({ event, coins = 0, onCoins, onClose, onGo, playerData, gameConfig, startMatch, playerName }: Props) {
  const key = `fc_ev2_${event.id}`;
  const [A, B] = SIDES[event.id] || SIDES.default;
  const [mounted, setMounted] = useState(false);
  const [tab, setTab] = useState<'main' | 'chap'>('main');
  const [st, setSt] = useState<{ signed: number; last: string; team?: 'a' | 'b'; pts: number; ptsA: number; ptsB: number; day: string; energy: number; trivia: number; triviaDay: string; ach: number[]; claimed: boolean }>({ signed: 0, last: '', pts: 0, ptsA: 1510, ptsB: 1490, day: '', energy: 0, trivia: 0, triviaDay: '', ach: [0, 0, 0, 0], claimed: false });
  const [reveal, setReveal] = useState<null | { label: string; kind: 'coin' | 'token' | 'card' | 'gem' }>(null);
  const [toast, setToast] = useState('');

  useEffect(() => {
    setMounted(true);
    try { const r = JSON.parse(localStorage.getItem(key) || '{}'); setSt(s => ({ ...s, ...r })); } catch {}
    uiOpen();
  }, [key]);
  const upd = (patch: Partial<typeof st>) => setSt(s => { const n = { ...s, ...patch }; try { localStorage.setItem(key, JSON.stringify(n)); } catch {} return n; });
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 1800); };

  const energy = st.day === day() ? st.energy : 0;
  const energyClaimed = st.day === day();
  const canSign = st.last !== day() && st.signed < 7;
  const team = st.team ? (st.team === 'a' ? A : B) : undefined;
  const teamPts = st.pts;
  const shareA = useMemo(() => { const a = st.ptsA + (st.team === 'a' ? st.pts : 0), b = st.ptsB + (st.team === 'b' ? st.pts : 0); return Math.round((a / (a + b)) * 1000) / 10; }, [st]);

  const sign = () => { if (!canSign) return; uiSuccess(); hapticLight(); const dc = DAYS[st.signed]; if (dc.icon === 'coins') onCoins?.(parseInt(dc.label.replace(/\s/g, ''), 10)); upd({ signed: st.signed + 1, last: day() }); setReveal({ label: DAYS[st.signed].label === 'PACK' ? 'Event Pack' : DAYS[st.signed].label, kind: DAYS[st.signed].icon === 'coins' ? 'coin' : DAYS[st.signed].icon === 'crown' ? 'card' : 'token' }); };
  const claimEnergy = () => { if (energyClaimed) return; uiSuccess(); upd({ day: day(), energy: 30 }); setReveal({ label: 'Rivals Energy x30', kind: 'token' }); };
  // Předpřipravené zápasy / tréninky: spouští se přímo z eventu a po zápase se hráč vrací do něj
  // (menu zůstává mountnuté pod 3D zápasem, takže tenhle hub zůstane otevřený).
  const play = (mode: 'club' | 'rival' | 'pen', win: number, achIdx: number) => {
    if (!team) { flash('Nejdřív vyber tým'); uiError(); return; }
    if (energy < 10) { flash(energyClaimed ? 'Nedostatek energie' : 'Vyzvedni denní energii'); uiError(); return; }
    if (!playerData || !gameConfig || !startMatch) { flash('Zápas není dostupný'); uiError(); return; }
    if ((playerData.squad || []).filter(Boolean).length < 6) { flash('Potřebuješ aspoň 6 hráčů v sestavě'); uiError(); return; }
    const opp = team.id === 'a' ? B : A;
    const rating = mode === 'club' ? 12 : 18;
    try {
      const config: any = buildMatch3DConfig(playerData, gameConfig, { name: opp.name, rating }, playerName);
      if (mode === 'pen') config.skipToPenalties = true;
      const ach = [...st.ach]; ach[0] += 1; if (achIdx > 0) ach[achIdx] += 1;
      upd({ energy: energy - 10, day: day(), ach });
      startMatch(config, (res: any) => {
        const won = mode === 'pen' ? res?.penaltyWinner === 'H' : (res?.homeGoals ?? 0) > (res?.awayGoals ?? 0);
        setSt(cur => { const tac = (cur as any).tacticDay === day() ? (cur as any).tactic : ''; const mult = tac === 'attack' ? (won ? 1.5 : 0) : tac === 'defend' ? (won ? 1 : 0.5) : 1; const gain = Math.round((won ? win : win / 4) * mult); const n = { ...cur, pts: cur.pts + (tac === 'attack' && !won ? Math.round(win / 4) : gain) }; try { localStorage.setItem(key, JSON.stringify(n)); } catch {} return n; });
        if (won) onCoins?.(win * 5);
      });
    } catch (e) { console.error('event match', e); flash('Zápas se nepodařilo spustit'); uiError(); }
  };
  const triviaIdx = st.triviaDay === day() ? st.trivia : 0;
  const [pickRes, setPickRes] = useState<null | { pick: string; a: number; b: number; w: string }>(null);
  const answer = (pick: 'a' | 'x' | 'b') => {
    if (pickRes || triviaIdx >= 3 || !team) return;
    const r = predResult(day(), triviaIdx); const ok = r.w === pick; ok ? uiSuccess() : uiError();
    setPickRes({ pick, a: r.a, b: r.b, w: r.w });
    setTimeout(() => { setPickRes(null); upd({ trivia: triviaIdx + 1, triviaDay: day(), pts: st.pts + (ok ? 70 : 10) }); }, 1800);
  };
  const tdone = triviaIdx >= 3;
  const chooseTeam = (s: Side) => { uiPick(); hapticLight(); upd({ team: s.id }); setTab('chap'); };

  if (!mounted) return null;
  const tabBtn = (k: 'main' | 'chap', n: string) => (
    <button key={k} onClick={() => { hapticLight(); setTab(k); }} className={cn('h-[8vh] px-[4vh] text-[2.5vh] font-semibold min-w-[19vh] bg-[#2b2b2b] border-[0.3vh]', tab === k ? 'text-white border-white' : 'text-white/45 border-transparent')} style={FONT}>{n}</button>
  );

  return createPortal(
    <motion.div initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} className="fixed inset-0 z-[300] overflow-hidden" style={{ background: '#080b24', ...FONT }}>
      {/* pozadí */}
      <div className="absolute inset-0" style={{ background: tab === 'main'
        ? 'linear-gradient(115deg,#6c3bd8 0%,#2f6bf0 30%,#ff7a2a 70%,#ffd33a 100%)'
        : 'linear-gradient(180deg,#14196b 0%,#1c1a7c 45%,#0c1236 100%)' }} />
      <div className="absolute inset-0 opacity-50 mix-blend-overlay" style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,.55) 12%,transparent 13%)', backgroundSize: '1.8vh 1.8vh' }} />
      <div className="absolute inset-x-0 bottom-0 h-[26vh]" style={{ background: 'linear-gradient(180deg,transparent,#0b3a1e 100%)', opacity: tab === 'chap' ? 0.9 : 0 }} />
      {/* postava vlevo */}
      <img src={event.imageUrl} alt="" className="absolute left-0 top-0 h-full w-[58%] object-cover" style={{ objectPosition: '30% 30%', WebkitMaskImage: 'linear-gradient(90deg,#000 55%,transparent 100%)', maskImage: 'linear-gradient(90deg,#000 55%,transparent 100%)', opacity: tab === 'main' ? 0.95 : 0.55 }} />
      {event.cardImageUrl && <img src={event.cardImageUrl} alt="" className="absolute right-0 top-0 h-full w-[40%] object-cover" style={{ objectPosition: '50% 30%', WebkitMaskImage: 'linear-gradient(270deg,#000 45%,transparent 100%)', maskImage: 'linear-gradient(270deg,#000 45%,transparent 100%)', opacity: tab === 'main' ? 0.9 : 0.35 }} />}

      {/* horní lišta */}
      <div className="absolute left-0 right-0 top-0 z-20 flex items-center px-[max(2vh,env(safe-area-inset-left))] pt-[2.2vh]">
        <button onClick={() => { uiBack(); onClose(); }} className="w-[8vh] h-[8vh] rounded-full bg-[#2b2b3b] text-white text-[5vh] leading-none flex items-center justify-center pb-[0.6vh]">‹</button>
        <div className="ml-[2.5vh] text-[5.2vh] font-extrabold text-white tracking-wide" style={FONT}>{event.name}</div>
        <div className="ml-auto flex items-center gap-[2.6vh] text-white text-[2.5vh] font-semibold pr-[max(1vh,env(safe-area-inset-right))]">
          <span className="flex items-center gap-[0.8vh]"><Token size="4.6vh" />{coins.toLocaleString()}<i className="not-italic text-white/60">⊕</i></span>
          {tab === 'chap' && <span className="flex items-center gap-[0.8vh]"><FcIcon name="soccer-kick" className="w-[4.2vh] h-[4.2vh] text-[#ffd34d]" />{energy}<i className="not-italic text-white/60">⊕</i></span>}
          {tab === 'chap' && team && <span className="flex items-center gap-[0.8vh]"><Token side={team} size="4.6vh" />{teamPts}<i className="not-italic text-white/60">⊕</i></span>}
        </div>
      </div>
      <div className="absolute left-[max(2vh,env(safe-area-inset-left))] top-[12.5vh] z-20 flex gap-[0.6vh]">
        {tabBtn('main', 'MAIN')}{tabBtn('chap', `${A.short} VS. ${B.short}`)}
      </div>

      {/* MAIN */}
      {tab === 'main' && (
        <>
          <div className="absolute z-10 left-[max(5vh,env(safe-area-inset-left))] top-[27vh] max-w-[38%]">
            <div className="text-[2.6vh] font-bold text-white drop-shadow">{event.subtitle || 'LIVE EVENT'}</div>
            <div className="fc-title text-[12vh] leading-[0.85] text-white" style={{ textShadow: '0 .6vh 0 #19e3c8, 0 1.4vh 2vh rgba(0,0,0,.45)' }}>{event.name}</div>
            <div className="mt-[2vh] text-[2.2vh] font-medium text-white/95 bg-black/25 px-[1.4vh] py-[1vh] rounded leading-snug">Dvě města, jeden derby týden. Vyber tým, hraj zápasy a sbírej body pro svůj tým.</div>
            <button onClick={() => { hapticLight(); setTab('chap'); }} className="mt-[2.4vh] h-[7.4vh] px-[5vh] rounded-full bg-[#00ff85] text-black font-extrabold text-[2.8vh] shadow-[0_0.6vh_0_#00a355]">{st.team ? 'PLAY' : 'CHOOSE TEAM'}</button>
          </div>
          <div className="absolute z-10 right-[max(2vh,env(safe-area-inset-right))] top-[22vh]"><div className={PANEL + ' w-[62vh]'} style={{ ...PANEL_BG, height: '60vh' }}>
            <div className="h-[6.4vh] bg-[#6af0ff] flex items-center px-[2vh] text-black font-extrabold text-[3.1vh]">Login Rewards</div>
            <div className="text-center text-white/85 text-[2vh] py-[0.8vh]">Přihlas se 7 dní a získej odměny</div>
            <div className="grid grid-cols-4 gap-[0.9vh] px-[1.4vh]">
              {DAYS.map((d, i) => {
                const done = i < st.signed;
                return (
                  <div key={i} className={cn('relative h-[15vh] rounded-[0.6vh] flex flex-col items-center justify-between py-[0.8vh]', i === 6 && 'col-span-1', done ? 'bg-[#1b1560]' : 'bg-[#2c2290]')}>
                    <div className="text-[1.8vh] font-semibold text-white/70">DAY {i + 1}</div>
                    <FcIcon name={d.icon} className="w-[6vh] h-[6vh] text-[#ffd34d]" />
                    <div className="text-[2vh] font-bold text-white">{d.label}</div>
                    <div className={cn('absolute bottom-0 inset-x-0 text-center text-[1.4vh] font-bold py-[0.2vh]', done ? 'bg-black/50 text-white/60' : 'bg-white/10 text-white/50')}>{done ? 'SIGNED' : 'PENDING'}</div>
                    {done && <div className="absolute top-[0.5vh] right-[0.7vh] w-[2.6vh] h-[2.6vh] rounded-full bg-[#ffd34d] text-black text-[1.9vh] font-black flex items-center justify-center">✓</div>}
                  </div>
                );
              })}
              <button onClick={sign} disabled={!canSign} className={cn('rounded-[0.6vh] font-extrabold text-[2.2vh] leading-tight', canSign ? 'bg-[#00ff85] text-black' : 'bg-white/10 text-white/40')}>{canSign ? 'SIGN IN' : st.signed >= 7 ? 'DONE' : 'TOMORROW'}</button>
            </div>
          </div></div>
        </>
      )}

      {/* KAPITOLA */}
      {tab === 'chap' && !st.team && (
        <div className="absolute inset-x-0 top-[24vh] bottom-0 z-10 flex flex-col items-center text-center text-white">
          <div className="fc-title text-[8vh] leading-none" style={{ textShadow: '0 .5vh 0 #19e3c8' }}>{event.name}</div>
          <div className="mt-[2vh] text-[2.6vh] font-medium bg-white/10 px-[4vh] py-[1.6vh] rounded">Welcome! Choose a team you want to support for Week 1.<br /><b>Your choice will take you to:</b><br /><b>Different Derby Predictor · Different Player Exchange</b></div>
          <div className="mt-auto mb-[7vh] w-full flex justify-center gap-[14vh]">
            {[A, B].map(s => (
              <button key={s.id} onClick={() => chooseTeam(s)} className="flex flex-col items-center gap-[0.6vh] active:scale-95 transition">
                <span className="text-[4vh] font-extrabold text-white drop-shadow">{s.name}</span>
                <span className="relative flex items-center justify-center w-[25vh] h-[15vh] rounded-[1vh] overflow-hidden" style={{ background: `linear-gradient(135deg,${s.c1}55,#0b1420)` }}>
                  <Crest name={s.name} color={s.c1} size="14vh" />
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      {tab === 'chap' && st.team && (
        <div className="absolute left-0 right-0 top-[24vh] z-10 flex gap-[3vh] overflow-x-auto snap-x px-[24vh] pb-[2vh]" style={{ scrollbarWidth: 'none', scrollPaddingLeft: '24vh' }}>
          {/* Daily Rivals */}
          <div className={PANEL + ' w-[81vh] snap-start'} style={PANEL_BG}>
            <div className="h-[6.4vh] bg-[#6af0ff] flex items-center px-[2vh] text-black font-extrabold text-[3.4vh]">Daily Rivals</div>
            <div className="text-center text-white text-[1.9vh] px-[3vh] pt-[0.8vh] leading-tight">Vyzvedni denní energii a zahraj připravený zápas nebo trénink. Každý stojí 10 energie.</div>
            <div className="flex justify-center mt-[0.8vh]">
              <button onClick={claimEnergy} className="relative w-[7vh] h-[7vh] rounded-full bg-black border-[0.4vh] border-white flex items-center justify-center active:scale-95">
                <FcIcon name="open-treasure-chest" className="w-[4.4vh] h-[4.4vh] text-[#b6ff4a]" />{!energyClaimed && <Clock />}
              </button>
            </div>
            <div className="text-center text-white/90 text-[1.8vh] mt-[0.2vh]">{energyClaimed ? `Energie: ${energy}` : 'Tap to claim Rivals Energy x30'}</div>
            <div className="flex-1 flex items-end justify-around pb-[1.2vh]">
              <ModeBtn icon="soccer-ball" label={`${(team?.id === 'a' ? B : A).short} · OVR 12`} win="40" disabled={!energyClaimed} onClick={() => play('club', 40, 0)} />
              <ModeBtn icon="crossed-swords" label={`${(team?.id === 'a' ? B : A).short} · OVR 18`} win="60" disabled={!energyClaimed} onClick={() => play('rival', 60, 3)} />
              <ModeBtn icon="soccer-kick" label="PENALTIES" win="80" disabled={!energyClaimed} onClick={() => play('pen', 80, 2)} />
            </div>
          </div>
          {/* Achievements */}
          <div className={PANEL + ' w-[84vh] snap-start'} style={PANEL_BG}>
            <div className="h-[6.4vh] bg-[#6af0ff] flex items-center px-[2vh] text-black font-extrabold text-[3.4vh]">Achievements</div>
            <div className="flex-1 flex flex-col gap-[1.2vh] p-[1.4vh] overflow-y-auto">
              {ACH.map((a, i) => (
                <div key={a.n} className="relative flex-1 min-h-[12vh] rounded-[1vh] px-[2vh] py-[1vh] flex flex-col justify-center" style={{ background: 'linear-gradient(90deg,#3b2fc4,#6a3fe0)' }}>
                  <div className="flex items-center gap-[1.6vh]"><Token side={team} size="6.6vh" /><div className="text-white text-[2.4vh] font-semibold">{a.n}</div></div>
                  <div className="flex items-center gap-[1.6vh] mt-[0.4vh]"><span className="text-white text-[2.3vh] font-bold w-[8vh]">x{a.x}</span>
                    <div className="flex-1 h-[1.1vh] bg-black/60 rounded-full"><div className="h-full rounded-full bg-[#00ff85]" style={{ width: `${Math.min(100, (st.ach[i] / a.t) * 100)}%` }} /></div>
                    <span className="text-white/80 text-[2vh] w-[8vh] text-right">{Math.min(st.ach[i], a.t)}/{a.t}</span></div>
                </div>
              ))}
            </div>
          </div>
          {/* Derby Predictor */}
          <div className={PANEL + ' w-[70vh] snap-start'} style={PANEL_BG}>
            <div className="h-[6.4vh] bg-[#ffee3a] flex items-center justify-between px-[2vh] text-black font-extrabold text-[3.4vh]">Derby Predictor<span className="text-[2.2vh] font-bold">{Math.min(triviaIdx, 3)}/3</span></div>
            {tdone ? (
              <div className="flex-1 flex items-center justify-center text-center text-white text-[2.6vh] px-[4vh]">Hotovo! Nové tipy zítra.</div>
            ) : (
              <div className="flex-1 flex flex-col p-[2.4vh]">
                <div className="text-white/80 text-[2.1vh] text-center tracking-widest">{PRED_ROUNDS[triviaIdx]}</div>
                <div className="flex items-center justify-around mt-[1.6vh]">
                  <div className="flex flex-col items-center"><Crest name={A.name} color={A.c1} size="11vh" /><span className="text-white text-[2vh] font-bold mt-[0.6vh]">{A.short}</span></div>
                  <div className="fc-title text-[7vh] text-white">{pickRes ? `${pickRes.a}:${pickRes.b}` : 'VS'}</div>
                  <div className="flex flex-col items-center"><Crest name={B.name} color={B.c1} size="11vh" /><span className="text-white text-[2vh] font-bold mt-[0.6vh]">{B.short}</span></div>
                </div>
                <div className="text-white text-[2.2vh] text-center mt-[1.4vh]">Tipni výsledek derby (správný tip = 70 bodů)</div>
                <div className="flex-1 flex items-center justify-center gap-[1.6vh]">
                  {([['a', A.short], ['x', 'REMÍZA'], ['b', B.short]] as const).map(([k, lbl]) => (
                    <button key={k} onClick={() => answer(k)} className={cn('h-[9vh] flex-1 rounded-[1vh] text-[2.4vh] font-extrabold text-black transition', !pickRes ? 'bg-[#ffee3a]' : pickRes.w === k ? 'bg-[#00ff85]' : pickRes.pick === k ? 'bg-[#ff5a6e]' : 'bg-[#ffee3a]/40')}>{lbl}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
          {/* Derby Tactic */}
          <div className={PANEL + ' w-[70vh] snap-start'} style={PANEL_BG}>
            <div className="h-[6.4vh] bg-[#ff9d3a] flex items-center justify-between px-[2vh] text-black font-extrabold text-[3.4vh]">Derby Tactic<span className="text-[2.2vh] font-bold">dnes</span></div>
            <div className="flex-1 flex flex-col p-[2.4vh] gap-[1.4vh]">
              <div className="text-white text-[2vh] text-center">Zvol denní taktiku týmu. Ovlivní body, které získáš ze zápasů v tomto eventu.</div>
              {([['attack', 'ÚTOK', 'Výhra ×1,5 bodů, prohra jen ¼'], ['balanced', 'VYVÁŽENĚ', 'Standardní body'], ['defend', 'OBRANA', 'Výhra ×1, prohra až ½ bodů']] as const).map(([k, n, d]) => {
                const on = (st as any).tacticDay === day() && (st as any).tactic === k;
                return <button key={k} onClick={() => { hapticLight(); uiPick(); upd({ tactic: k, tacticDay: day() } as any); }} className={cn('flex-1 rounded-[1vh] px-[2vh] text-left border-[0.35vh]', on ? 'bg-[#00ff85]/25 border-[#00ff85]' : 'bg-black/35 border-white/25')}><div className="text-white fc-head text-[3vh]">{n}</div><div className="text-white/75 text-[1.9vh]">{d}</div></button>;
              })}
            </div>
          </div>
          {/* For Your Team */}
          <div className={PANEL + ' w-[88vh] snap-start'} style={PANEL_BG}>
            <div className="h-[6.4vh] bg-[#6af0ff] flex items-center px-[2vh] text-black font-extrabold text-[3.4vh]">For Your Team</div>
            <div className="flex-1 flex flex-col px-[2.4vh] py-[1.4vh]">
              <div className="flex items-start justify-between flex-1">
                {[A, B].map(s => (
                  <div key={s.id} className="flex flex-col items-center w-[22vh]">
                    <Crest name={s.name} color={s.c1} size="17vh" />
                    <div className="mt-[1vh] text-white text-[2.6vh] font-extrabold text-center leading-tight">Team<br />{s.name}</div>
                  </div>
                ))}
                <div className="absolute left-1/2 -translate-x-1/2 top-[8vh] flex flex-col items-center text-white">
                  <div className="text-[2.1vh]">Your Contribution</div>
                  <div className="flex items-center gap-[2vh] text-[4vh] font-bold"><Token side={team} size="6vh" />{teamPts}</div>
                  <div className="mt-[1vh] w-[10vh] h-[10vh] rounded-full bg-black border-[0.4vh] border-white/80 flex items-center justify-center"><FcIcon name="open-treasure-chest" className="w-[6vh] h-[6vh] text-[#b6ff4a]" style={{ opacity: teamPts >= GOAL ? 1 : 0.4 }} /></div>
                  <div className="mt-[0.8vh] text-[2vh] text-center">Reach {GOAL.toLocaleString()} Team Points<br />to get rewards</div>
                </div>
              </div>
              <div className="h-[4.6vh] rounded-full overflow-hidden flex text-[2vh] font-semibold text-black">
                <div className="bg-[#6af0ff] flex items-center pl-[1.6vh]" style={{ width: `${shareA}%` }}>{shareA}%</div>
                <div className="bg-[#ffee3a] flex-1 flex items-center justify-end pr-[1.6vh]">{(100 - shareA).toFixed(1)}%</div>
              </div>
              <div className="text-center text-white text-[2vh] mt-[1.2vh]">Hraj Daily Rivals a tipuj derby — body jdou pro tvůj tým!</div>
            </div>
          </div>
          {/* Reward */}
          <div className={PANEL + ' w-[52vh] snap-start'} style={PANEL_BG}>
            <div className="h-[6.4vh] flex items-center justify-center text-white font-extrabold text-[3.4vh]">Reward</div>
            <div className="flex-1 flex flex-col items-center justify-center gap-[2vh]">
              <Token side={team} size="19vh" />
              <div className="text-white text-[2.4vh]">{team!.name} Token x1</div>
              <button disabled={teamPts < GOAL || st.claimed} onClick={() => { upd({ claimed: true }); setReveal({ label: `${team!.name} Token x1`, kind: 'token' }); }} className={cn('w-[28vh] h-[7vh] rounded-full text-[2.5vh] font-extrabold', teamPts >= GOAL && !st.claimed ? 'bg-[#00ff85] text-black' : 'bg-black/40 text-white/50')}>{st.claimed ? 'CLAIMED' : teamPts >= GOAL ? 'CLAIM' : `${teamPts}/${GOAL}`}</button>
            </div>
          </div>
          <div className="flex-shrink-0 w-[10vh]" />
        </div>
      )}

      {toast && <div className="absolute z-30 left-1/2 -translate-x-1/2 bottom-[6vh] bg-black/80 text-white text-[2.4vh] px-[3vh] py-[1.4vh] rounded">{toast}</div>}
      {reveal && <RewardReveal reward={reveal} onDone={() => setReveal(null)} />}
    </motion.div>,
    document.body
  );
}
