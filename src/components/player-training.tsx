"use client";

import React, { useEffect, useMemo, useState } from 'react';
import type { Card } from '@/lib/definitions';
import FcCard from '@/components/fc-card';
import { STAT_LABEL, statLabelOf, STAT_KEYS, MAX_TRAINING_LEVEL, type CardProgress } from '@/lib/card-model';
import { EXERCISES, trainingSummary, maxAddableLevels, fmtDuration, type CardTraining } from '@/lib/card-training';
import { cn } from '@/lib/utils';
import { Zap, Clock, Mountain, Target, Crosshair, Repeat, Radio, Triangle, Sparkles, Shield, ShieldCheck, Dumbbell, Wind, Flame, Trophy, X as XIcon } from 'lucide-react';

const MAX_EXERCISES = 5;
const EX_ICON: Record<string, any> = { sprints: Zap, hill_runs: Mountain, finishing: Target, long_shots: Crosshair, passing: Repeat, long_balls: Radio, dribble_cones: Triangle, skill_school: Sparkles, tackling: Shield, positioning: ShieldCheck, gym: Dumbbell, endurance: Wind, circuit: Flame, match_sim: Trophy };
const ExIcon = ({ id, className }: { id: string; className?: string }) => { const I = EX_ICON[id] || Zap; return <I className={className} strokeWidth={2.2} />; };

interface Props {
  card: Card;
  progress?: CardProgress;
  power: number;
  active?: CardTraining;
  /** karta je v základní sestavě nebo na lavičce → nejdřív ji vystřídat */
  inLineup: boolean;
  onStart: (exerciseIds: string[]) => void;
  onClose: () => void;
}

/** Výběr cvičení pro trénink karty (FC Mobile styl): doba, spotřeba Síly a náhled zlepšení statů. */
export default function PlayerTraining({ card, progress, power, active, inLineup, onStart, onClose }: Props) {
  const [sel, setSel] = useState<string[]>([]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  const level = progress?.trainingLevel || 0;
  const room = maxAddableLevels(level);
  const sum = useMemo(() => trainingSummary(sel), [sel]);
  const toggle = (id: string) => {
    const ex = EXERCISES.find(e => e.id === id)!;
    setSel(s => (s.includes(id) ? s.filter(x => x !== id) : (s.length < MAX_EXERCISES && sum.levels + ex.levels <= room ? [...s, id] : s)));
  };
  const enough = power >= sum.power;
  const canStart = !active && sel.length > 0 && enough;
  const name = (card.lastName || card.name || card.id).toUpperCase();
  const pct = (n: number) => `${Math.min(100, (n / MAX_TRAINING_LEVEL) * 100)}%`;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-[2vh] backdrop-blur-sm" onClick={onClose}>
    <div onClick={e => e.stopPropagation()} className="flex h-[90vh] w-[94vw] max-w-[1100px] flex-col overflow-hidden rounded-2xl border-2 border-[#19d9d0]/60 bg-gradient-to-br from-[#0b6a78] via-[#0a2e5a] to-[#051428] text-white shadow-[0_20px_60px_rgba(0,0,0,0.7)]">
      <div className="flex items-center gap-3 px-[3vw] pt-[2vh]">
        <button onClick={onClose} className="h-[7vh] w-[7vh] shrink-0 rounded-full bg-black/40 text-[3.6vh] leading-none">✕</button>
        <div className="flex-1"><div className="fc-title text-[5vh] leading-none">TRÉNINK</div><div className="fc-head text-[2.2vh] text-white/70">{name}</div></div>
        <div className="flex items-center gap-2 rounded-full bg-black/40 px-4 py-[1vh] fc-head text-[2.4vh]"><Zap className="h-[2.6vh] w-[2.6vh] text-[#ffd24a]" fill="currentColor" />{power.toLocaleString()}<span className="text-[1.6vh] text-white/50">Síla</span></div>
      </div>

      <div className="flex min-h-0 flex-1 gap-[2.5vw] px-[3vw] py-[1.4vh]">
        <div className="w-[22vw] shrink-0">
          <div className="mx-auto w-[20vh]"><FcCard card={{ ...card, imageUrl: card.photoUrl || card.imageUrl }} variant="mini" level={level} rank={progress?.rank || 0} /></div>
          <div className="mt-[1.6vh] rounded-xl bg-[#0a0f1a]/85 p-[1.4vh]">
            <div className="flex justify-between text-[2vh]"><span>Úroveň tréninku</span><span>{level}{sum.levels ? <span className="text-[#00ff85]"> +{sum.levels}</span> : null}/{MAX_TRAINING_LEVEL}</span></div>
            <div className="relative mt-[1.2vh] h-[0.9vh] rounded bg-white/15"><div className="absolute h-full rounded bg-[#00ff85]/45" style={{ width: pct(level + sum.levels) }} /><div className="absolute h-full rounded bg-[#00ff85]" style={{ width: pct(level) }} /></div>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          {active ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl bg-[#0a0f1a]/85 p-[3vh] text-center">
              <div className="text-[2.4vh] text-white/70">Hráč právě trénuje</div>
              <div className="fc-title my-[1.5vh] text-[9vh] leading-none text-[#00ff85]">{fmtDuration(active.endTime - now)}</div>
              <div className="text-[2vh] text-white/70">{EXERCISES.filter(e => active.exerciseIds.includes(e.id)).map(e => e.name).join(' · ')}</div>
              <div className="mt-[1.5vh] flex flex-wrap justify-center gap-2 text-[2vh]">{(Object.keys(active.gains) as (keyof typeof STAT_LABEL)[]).map(k => <span key={k} className="rounded-full bg-[#00ff85]/20 px-3 py-1 text-[#00ff85]">{statLabelOf(k, card)} +{active.gains[k]}</span>)}<span className="rounded-full bg-white/15 px-3 py-1">+{active.levels} úrovně</span></div>
              <div className="mt-[2vh] text-[1.8vh] text-white/50">Po dokončení se karta vrátí mezi rezervy.</div>
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-3 gap-[1.2vh] overflow-y-auto pr-1">
              {EXERCISES.map(e => {
                const on = sel.includes(e.id), blocked = !on && (sum.levels + e.levels > room || sel.length >= MAX_EXERCISES);
                return (
                  <button key={e.id} onClick={() => toggle(e.id)} disabled={blocked}
                    className={cn('rounded-xl border-2 p-[1.2vh] text-left transition', on ? 'border-[#00ff85] bg-[#06301f]' : 'border-white/10 bg-[#0a0f1a]/85', blocked && 'opacity-35')}>
                    <div className="flex items-center justify-between"><ExIcon id={e.id} className="h-[3.6vh] w-[3.6vh] text-[#19e08a]" /><span className="fc-head flex items-center gap-[0.6vh] text-[1.7vh] text-white/70"><Clock className="h-[1.8vh] w-[1.8vh]" />{e.minutes} min<Zap className="ml-[0.6vh] h-[1.8vh] w-[1.8vh] text-[#ffd24a]" fill="currentColor" />{e.power}</span></div>
                    <div className="fc-head mt-[0.4vh] text-[2.1vh] leading-tight">{e.name}</div>
                    <div className="mt-[0.4vh] flex flex-wrap gap-1">
                      {(Object.keys(e.gains) as (keyof typeof STAT_LABEL)[]).map(k => <span key={k} className="rounded bg-[#00ff85]/15 px-1.5 text-[1.6vh] text-[#00ff85]">{statLabelOf(k, card)} +{e.gains[k]}</span>)}
                      <span className="rounded bg-white/10 px-1.5 text-[1.6vh]">+{e.levels} lvl</span>
                    </div>
                  </button>);
              })}
            </div>
          )}

          {!active && (
            <div className="mt-[1.2vh] flex items-center gap-[2vw] rounded-xl bg-[#0a0f1a]/90 p-[1.4vh]">
              <div className="flex-1">
                <div className="flex flex-wrap gap-1.5 text-[1.9vh]">
                  {sel.length === 0 && <span className="text-white/50">Vyber cvičení (max. {MAX_EXERCISES}, zbývá {room} úrovní)</span>}
                  {STAT_KEYS.filter(k => sum.gains[k]).map(k => <span key={k} className="rounded-full bg-[#00ff85]/20 px-2.5 py-0.5 text-[#00ff85]">{statLabelOf(k, card)} +{sum.gains[k]}</span>)}
                </div>
                <div className="mt-[0.6vh] flex gap-5 text-[1.9vh]"><span className="flex items-center gap-[0.6vh]"><Clock className="h-[2.2vh] w-[2.2vh]" />{sum.minutes} min</span><span className={cn('flex items-center gap-[0.6vh]', !enough && 'text-red-400')}><Zap className="h-[2.2vh] w-[2.2vh] text-[#ffd24a]" fill="currentColor" />{sum.power} / {power}</span><span>+{sum.levels} úrovní</span></div>
              </div>
              <button disabled={!canStart} onClick={() => onStart(sel)} className="h-[7vh] min-w-[22vh] rounded-full border-2 border-[#19d9d0] bg-[#0b1a4a] fc-head text-[2.5vh] disabled:opacity-35">START</button>
            </div>
          )}
          {!active && inLineup && <div className="mt-[1vh] text-[2vh] text-[#ffb400]">Hráč je v sestavě nebo na lavičce — po zahájení tréninku ho automaticky nahradí nejlepší rezerva.</div>}
          {!active && !enough && sel.length > 0 && <div className="mt-[0.6vh] text-[1.9vh] text-red-400">Nemáš dost Síly.</div>}
        </div>
      </div>
    </div>
    </div>
  );
}
