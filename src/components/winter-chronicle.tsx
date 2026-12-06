'use client';
import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import FcCard from '@/components/fc-card';
import { EVT_PER_TIER, EVT_TIERS, readEvt } from '@/lib/cosmetics';
import { rollPackCards } from '@/lib/pack-roll';
import { hapticLight } from '@/lib/haptics';
import { uiBack, uiSuccess, uiError } from '@/lib/ui-sounds';

/**
 * WINTER CHRONICLE — „Ledová výprava“.
 * Každých 200 bodů (zápasy, tréninky, denní odměna) = 1 energie. Energii utrácíš za postup po zasněžené cestě (12 zastavení).
 * Na každém zastavení vybereš jedny z DVOU dveří: jistota (menší odměna) nebo risk (50 % velká / 50 % útěcha).
 * Zastavení 6 = bonusový balíček, zastavení 12 = výběr 1 ze 4 nejlepších zimních karet.
 */
const KEY = 'fc_winter_exp_v1';
const STAGES = 12;
type Kind = 'coins' | 'pack' | 'rank' | 'power';
type Door = { kind: Kind; n: number; label: string; icon: string };
type Exp = { stage: number; log: string[]; chosen?: string };

const rd = (): Exp => { try { return { stage: 0, log: [], ...(JSON.parse(localStorage.getItem(KEY) || '{}')) }; } catch { return { stage: 0, log: [] }; } };
const wr = (e: Exp) => { try { localStorage.setItem(KEY, JSON.stringify(e)); } catch { /* */ } };
const hash = (n: number) => { let x = Math.sin(n * 9301 + 49297) * 233280; return x - Math.floor(x); };

/** dvojice dveří pro zastavení (deterministicky podle čísla, aby se po načtení nezměnily) */
function doorsFor(stage: number): [Door, Door] {
  const k = (a: number, b: number, o = 0) => Math.round((a + hash(stage * 7 + o) * (b - a)) / 10) * 10;
  const safe: Door = stage % 3 === 0
    ? { kind: 'rank', n: 1, label: '+1 rank-up bod', icon: '⭐' }
    : { kind: 'coins', n: k(150, 350), label: '', icon: '🪙' };
  if (safe.kind === 'coins') safe.label = `${safe.n} coinů`;
  const risky: Door = stage % 2 === 0
    ? { kind: 'pack', n: 1, label: 'Zimní balíček', icon: '🎁' }
    : { kind: 'power', n: 8 + stage, label: `+${8 + stage} Síla`, icon: '💪' };
  return [safe, risky];
}

export default function WinterChronicle({ onClose, onGrant, cards, onReward }: {
  onClose: () => void;
  onGrant: (coins: number) => void;
  cards?: Record<string, any>;
  /** (coins, cardIds, extra) → vyplatí odměnu; onPack otevře animaci balíčku */
  onReward?: (coins: number, ids: string[], extra?: { power?: number; rankPoints?: number }, title?: string) => void;
}) {
  const [exp, setExp] = useState<Exp>({ stage: 0, log: [] });
  const [credit, setCredit] = useState(0);
  const [msg, setMsg] = useState('');
  const [pickFinal, setPickFinal] = useState(false);
  useEffect(() => { setExp(rd()); setCredit(readEvt().credit); }, []);

  const energyTotal = Math.min(EVT_TIERS, Math.floor(credit / EVT_PER_TIER));
  const energy = Math.max(0, energyTotal - exp.stage);
  const into = credit - energyTotal * EVT_PER_TIER;
  const done = exp.stage >= STAGES;

  const finalCards = useMemo(() => {
    const all = Object.values(cards || {}).filter((c: any) => c && (c.templateId || c.stats));
    let pool = all.filter((c: any) => c.edition === 'winter_chronicle');
    if (pool.length < 4) pool = [...pool, ...all.filter((c: any) => c.edition !== 'winter_chronicle')];
    return pool.sort((a: any, b: any) => (b.overall || 0) - (a.overall || 0)).slice(0, 4);
  }, [cards]);

  /** sloučí odměny do jednoho vyplacení (jinak by druhý zápis přepsal první) */
  const payout = (ds: Door[]) => {
    let coins = 0, power = 0, rankPoints = 0; const ids: string[] = [];
    ds.forEach(d => {
      if (d.kind === 'coins') coins += d.n; else if (d.kind === 'power') power += d.n; else if (d.kind === 'rank') rankPoints += d.n;
      else { let r = rollPackCards(cards || {}, ['winter_chronicle'], 1); if (!r.length) r = rollPackCards(cards || {}, undefined, 1); ids.push(...r); }
    });
    if (onReward) onReward(coins, ids, { power, rankPoints }, 'WINTER PACK'); else if (coins) onGrant(coins);
  };

  const step = (idx: 0 | 1) => {
    if (energy <= 0) { setMsg(`Potřebuješ energii — ještě ${EVT_PER_TIER - into} bodů (zápasy, tréninky).`); uiError(); return; }
    const stage = exp.stage + 1;
    const [safe, risky] = doorsFor(stage);
    hapticLight(); uiSuccess();
    let got: Door = safe, text = '';
    if (idx === 1) {
      if (Math.random() < 0.5) { got = risky; text = `Risk vyšel! ${risky.label}`; }
      else { got = { kind: 'coins', n: Math.round(safe.n / 2 / 10) * 10 || 50, label: '', icon: '🪙' }; got.label = `${got.n} coinů (útěcha)`; text = `Nevyšlo… ${got.label}`; }
    } else text = `Jistota: ${safe.label}`;
    const gs: Door[] = [got];
    let log = [...exp.log, `${stage}: ${got.label}`];
    if (stage === 6) { gs.push({ kind: 'pack', n: 1, label: 'Bonusový balíček', icon: '🎁' }); text += ' + bonusový balíček!'; log.push('6: bonus balíček'); }
    payout(gs);
    const next = { ...exp, stage, log };
    setExp(next); wr(next); setMsg(text);
    if (stage === STAGES) setPickFinal(true);
  };

  const choose = (c: any) => {
    onReward?.(0, [c.id], undefined, 'WINTER CHRONICLE');
    const next = { ...exp, chosen: c.id }; setExp(next); wr(next); setPickFinal(false); uiSuccess(); hapticLight();
    setMsg(`Vybral sis: ${c.name}`);
  };

  const [safe, risky] = doorsFor(Math.min(STAGES, exp.stage + 1));
  const chosenCard = exp.chosen ? (cards || {})[exp.chosen] : null;

  return (
    <div className="absolute inset-0 z-[90] overflow-hidden text-white" style={{ background: 'linear-gradient(180deg,#0b1d3a 0%,#1a4a7a 55%,#dfeefc 100%)' }}>
      <style>{`@keyframes wcSnow{0%{transform:translateY(-6vh)}100%{transform:translateY(110vh)}}`}</style>
      {Array.from({ length: 36 }).map((_, i) => <span key={i} className="absolute rounded-full bg-white pointer-events-none" style={{ left: `${(i * 41) % 100}%`, top: 0, width: 2 + (i % 4), height: 2 + (i % 4), opacity: 0.4 + (i % 4) / 8, animation: `wcSnow ${7 + (i % 6)}s linear ${-((i * 29) % 70) / 10}s infinite` }} />)}
      <div className="absolute left-0 right-0 top-0 h-[7vh] flex items-center gap-3 px-3 z-10">
        <button onClick={() => { uiBack(); onClose(); }} className="w-[5vh] h-[5vh] rounded-full bg-black/40 text-[3vh]">‹</button>
        <div className="fc-title text-[3.8vh]">WINTER CHRONICLE · LEDOVÁ VÝPRAVA</div>
        <div className="ml-auto fc-head text-[2.2vh] bg-black/40 px-3 py-1">⚡ ENERGIE {energy}</div>
      </div>

      {/* cesta se zastaveními */}
      <div className="absolute left-[3%] right-[3%] top-[9vh] h-[17vh] flex items-center justify-between">
        <div className="absolute left-[2%] right-[2%] top-1/2 h-[1vh] bg-white/30 rounded-full" />
        <div className="absolute left-[2%] top-1/2 h-[1vh] bg-[#19e08a] rounded-full transition-all" style={{ width: `${(Math.min(exp.stage, STAGES) / STAGES) * 96}%` }} />
        {Array.from({ length: STAGES }).map((_, i) => {
          const n = i + 1, reached = n <= exp.stage, cur = n === exp.stage + 1;
          return (
            <div key={n} className="relative z-[1] flex flex-col items-center">
              <div className={"rounded-full flex items-center justify-center fc-head border-2 " + (reached ? 'bg-[#19e08a] text-black border-white' : cur ? 'bg-[#ffb347] text-black border-white animate-pulse' : 'bg-black/50 border-white/40 text-white/70')} style={{ width: n === STAGES ? '6.4vh' : '4.6vh', height: n === STAGES ? '6.4vh' : '4.6vh', fontSize: '2vh' }}>
                {n === STAGES ? '🏆' : n === 6 ? '🎁' : n}
              </div>
            </div>
          );
        })}
      </div>

      <div className="absolute inset-x-[3%] top-[28vh] bottom-[9vh] flex items-center justify-center">
        {done ? (
          <div className="text-center">
            <div className="fc-title text-[4.4vh]">VÝPRAVA DOKONČENA</div>
            {chosenCard ? <div className="mt-2 h-[34vh] aspect-[3/4] mx-auto"><FcCard card={chosenCard} variant="full" animated={false} /></div>
              : <button onClick={() => setPickFinal(true)} className="mt-3 px-8 h-[7vh] bg-[#19e08a] text-black fc-head text-[3vh]">VYBRAT FINÁLNÍ KARTU</button>}
          </div>
        ) : (
          <div className="flex items-stretch gap-[3vh]">
            <button onClick={() => step(0)} className="w-[30vh] h-[34vh] border-2 border-white/60 bg-gradient-to-b from-[#2f6fb0] to-[#143a66] flex flex-col items-center justify-center gap-2 shadow-xl active:scale-95 transition">
              <div className="fc-head text-[2vh] text-[#19e08a]">JISTOTA</div>
              <div className="text-[9vh] leading-none">{safe.icon}</div>
              <div className="fc-head text-[2.6vh]">{safe.label}</div>
            </button>
            <div className="self-center fc-title text-[3vh] text-white/80">NEBO</div>
            <button onClick={() => step(1)} className="w-[30vh] h-[34vh] border-2 border-[#ffd36a] bg-gradient-to-b from-[#b0402f] to-[#5e1a14] flex flex-col items-center justify-center gap-2 shadow-xl active:scale-95 transition">
              <div className="fc-head text-[2vh] text-[#ffd36a]">RISK 50 %</div>
              <div className="text-[9vh] leading-none">{risky.icon}</div>
              <div className="fc-head text-[2.6vh]">{risky.label}</div>
              <div className="text-[1.6vh] text-white/70">jinak jen půlka jistoty</div>
            </button>
          </div>
        )}
      </div>

      <div className="absolute inset-x-[3%] bottom-[1.4vh] text-center">
        <div className="mx-auto w-[40%] h-[1.6vh] bg-black/40 rounded-full overflow-hidden"><div className="h-full bg-[#19d9d0]" style={{ width: `${(into / EVT_PER_TIER) * 100}%` }} /></div>
        <div className="fc-head text-[1.8vh] mt-1 text-white drop-shadow">{msg || `Zastavení ${Math.min(exp.stage + 1, STAGES)} / ${STAGES} · +1 energie za každých ${EVT_PER_TIER} bodů (zápasy, tréninky, denní odměna) · finále: výběr 1 ze 4 zimních karet`}</div>
      </div>

      <AnimatePresence>
        {pickFinal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-20 bg-black/85 flex flex-col items-center justify-center gap-3">
            <div className="fc-title text-[4vh]">VYBER SI JEDNU ZIMNÍ KARTU</div>
            <div className="flex gap-[2vh]">
              {finalCards.map((c: any) => (
                <button key={c.id} onClick={() => choose(c)} className="h-[48vh] aspect-[3/4] active:scale-95 transition hover:scale-[1.03]">
                  <FcCard card={c} variant="full" animated={false} />
                </button>
              ))}
              {finalCards.length === 0 && <div className="text-white/70 text-[2.2vh]">Zatím nejsou v adminu žádné zimní karty.</div>}
            </div>
            <button onClick={() => setPickFinal(false)} className="text-white/60 text-[2vh] underline">později</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
