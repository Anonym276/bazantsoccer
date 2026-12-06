"use client";

import React, { useState } from 'react';
import type { Card } from '@/lib/definitions';
import FcCard from '@/components/fc-card';
import { RankPips, TrainBar } from '@/components/card-ui';
import { resolveTemplate, useCustomTemplates } from '@/lib/card-templates';
import { useClubs } from '@/lib/clubs';
import { STAT_KEYS, STAT_LABEL, statLabelOf, STAT_CAP, MAX_TRAINING_LEVEL, MAX_RANK, getCardStats, applyProgress, skillStarsOf, weakFootOf, footStarsOf, footOf, RANK_POINT_COSTS, type CardProgress } from '@/lib/card-model';
import { cn } from '@/lib/utils';

const RANK_COLORS = ['#7d8794', '#1fbf5a', '#2f7bff', '#a24bff', '#ff8a1f', '#ffd23d'];
const COUNTRY: Record<string, string> = { cz: 'Česko', sk: 'Slovensko', de: 'Německo', fr: 'Francie', gb: 'Anglie', es: 'Španělsko', it: 'Itálie', pt: 'Portugalsko', br: 'Brazílie', ar: 'Argentina', nl: 'Nizozemsko', pl: 'Polsko', hr: 'Chorvatsko', no: 'Norsko', be: 'Belgie', at: 'Rakousko', us: 'USA' };
const statColor = (v: number) => (v >= 40 ? '#1fd66a' : v >= 30 ? '#9bd62a' : v >= 20 ? '#ffd23d' : v >= 12 ? '#ff9a2a' : '#ff5a4a');

function Stars({ value, max = 5 }: { value: number; max?: number }) {
  return <span className="inline-flex gap-[0.2vh]">{Array.from({ length: max }, (_, i) => {
    const f = value >= i + 1 ? 1 : value >= i + 0.5 ? 0.5 : 0;
    return <span key={i} className="relative inline-block leading-none"><span className="text-white/20">★</span><span className="absolute inset-0 overflow-hidden text-[#ffb400]" style={{ width: `${f * 100}%` }}>★</span></span>;
  })}</span>;
}

function FootIcon({ side, n, strong }: { side: 'L' | 'R'; n: number; strong: boolean }) {
  return (
    <span className="relative inline-flex h-[8.4vh] w-[5.6vh] items-center justify-center">
      <svg viewBox="0 0 24 40" className="absolute inset-0 h-full w-full" style={{ transform: side === 'L' ? 'scaleX(-1)' : undefined }}>
        <path d="M11 5 C17 3 21 9 20 18 C19 28 18 34 13 37 C8 38 5 33 6 26 C7 18 5 8 11 5 Z" fill={strong ? '#1e90ff' : 'rgba(255,255,255,0.14)'} stroke={strong ? '#8cc8ff' : 'rgba(255,255,255,0.35)'} strokeWidth="1.2" />
        {[[9.5, 3.2, 2], [14, 2.2, 1.7], [17.6, 3.8, 1.5], [20, 6.8, 1.3]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill={strong ? '#8cc8ff' : 'rgba(255,255,255,0.35)'} />)}
      </svg>
      <span className="relative mt-[1vh] fc-title text-[3.4vh] leading-none text-white">{n}</span>
    </span>
  );
}

const SKILL_LIST: string[][] = [
  ['Fake Shot', 'Knock On', 'Open Up Fake Shot', 'Hard Stop'],
  ['Stepover and Exit', 'Heel Chop'],
  ['Roulette', 'Lateral Heel to Heel', 'Scoop Turn'],
  ['Rainbow', 'Drag Back Spin', 'Lane Change'],
  ['Advanced Rainbow', 'Reverse Elastico', 'Elastico', 'Flair Rainbow'],
];

interface Props {
  card: Card;
  progress?: CardProgress;
  rankPoints: number;
  trainingActive?: boolean;
  onTrain: () => void;
  onRankUp: () => void;
  onClose: () => void;
}

/** Detail hráče ve stylu FC Mobile: Summary (karta, OVR + staty, trénink, rank up) a Attributes. */
export default function PlayerDetail({ card, progress, rankPoints, trainingActive, onTrain, onRankUp, onClose }: Props) {
  const [tab, setTab] = useState<'summary' | 'attributes' | 'traits'>('summary');
  const clubs = useClubs();
  const modern = !!(card.stats || card.templateId);
  const customTpls = useCustomTemplates();
  const tpl = resolveTemplate((card as any).templateId || (card as any).edition, customTpls);
  const level = progress?.trainingLevel || 0;
  const rank = progress?.rank || 0;
  const stats = applyProgress(getCardStats(card as any), progress);
  const club = card.clubId ? clubs[card.clubId] : undefined;
  const cc = (card.nationality || '').toLowerCase();
  const first = card.firstName || '';
  const last = (card.lastName || card.name || card.id).toUpperCase() + (card.nameSuffix ? ' ' + card.nameSuffix : '');
  const skill = skillStarsOf(card as any);
  const traits: [string, string][] = [
    ['Levá noha', `${footStarsOf(card as any).L}★`], ['Pravá noha', `${footStarsOf(card as any).R}★`], ['Skill moves', `${skill}★`],
    ['Pozice', card.position || '—'], ['Národnost', (card.nationality || '—').toUpperCase()],
    ['Nejsilnější stat', statLabelOf([...STAT_KEYS].sort((a, b) => stats[b] - stats[a])[0], card)],
  ];
  const stamina = Math.max(0.5, Math.round((stats.stamina / STAT_CAP) * 10) / 2);
  const rCost = RANK_POINT_COSTS[Math.min(rank, RANK_POINT_COSTS.length - 1)];
  const canTrain = modern && (trainingActive || level < MAX_TRAINING_LEVEL);
  const canRank = modern && rank < MAX_RANK && rankPoints >= rCost;
  const btn = 'h-[6vh] min-w-[18vh] rounded-full border-2 border-[#19d9d0] bg-[#0b1a4a] px-4 fc-head text-[2.3vh] text-white disabled:opacity-35';

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-gradient-to-br from-[#0b6a78] via-[#0a2e5a] to-[#051428] text-white pt-[env(safe-area-inset-top)]">
      <div className="flex items-start gap-3 px-[3vw] pt-[3.4vh]">
        <button onClick={onClose} className="mt-[0.5vh] h-[7vh] w-[7vh] shrink-0 rounded-full bg-black/40 text-[3.6vh] leading-none">‹</button>
        <div className="ml-[16vh] min-w-0 flex-1">
          {first && <div className="fc-head text-[2.6vh] text-white/90 leading-none">{first}</div>}
          <div className="fc-title text-[7.2vh] leading-[1.02] truncate">{last}</div>
          <div className="mt-[1.6vh] flex flex-wrap items-center gap-x-5 gap-y-2 text-[2.4vh] text-white/90">
            {card.heightCm ? <span className="rounded-lg bg-black/35 px-3 py-[0.6vh]"><span className="text-white/55 text-[1.8vh]">Výška </span>{card.heightCm} cm</span> : null}
            {card.weightKg ? <span className="rounded-lg bg-black/35 px-3 py-[0.6vh]"><span className="text-white/55 text-[1.8vh]">Váha </span>{card.weightKg} kg</span> : null}
            {card.age ? <span>Věk {card.age}</span> : null}
            {cc && <span className="flex items-center gap-2"><img src={`https://flagcdn.com/w40/${cc}.png`} alt="" className="h-[2.6vh] rounded-sm" />{COUNTRY[cc] || cc.toUpperCase()}</span>}
            {club && <span className="flex items-center gap-2"><img src={club.logo} alt="" className="h-[3.6vh] w-[3.6vh] object-contain" />{club.name}</span>}
            <span className="flex items-center gap-[1.4vh]"><FootIcon side="L" n={footStarsOf(card as any).L} strong={footOf(card as any) === 'L'} /><FootIcon side="R" n={footStarsOf(card as any).R} strong={footOf(card as any) !== 'L'} /></span>
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 gap-[3vw] px-[3vw] pb-[1vh] pt-[1vh]">
        {/* levý sloupec: karta + pozice, výdrž, skill moves */}
        <div className="flex w-[30vw] shrink-0 flex-col pt-[3vh]">
          <div className="mx-auto w-[34vh]"><FcCard card={{ ...card, imageUrl: card.photoUrl || card.imageUrl }} variant="mini" level={modern ? level : undefined} rank={rank} /></div>
          <div className="mt-[1.8vh] space-y-[1.2vh] text-[2.8vh]">
            <div className="flex justify-between border-b border-white/15 pb-[0.8vh]"><span>Pozice</span><span className="fc-head text-[#2cff8a]">{card.position || (card.isGoalkeeper ? 'GK' : '—')}</span></div>
            <div className="flex justify-between border-b border-white/15 pb-[0.8vh]"><span>Výdrž</span><Stars value={stamina} /></div>
            <div className="flex justify-between"><span>Skill moves</span><Stars value={skill} /></div>
          </div>
        </div>

        {/* pravá část */}
        <div className="flex min-w-0 flex-1 flex-col gap-[1.4vh]">
          {tab === 'summary' ? (<>
            <div className="flex items-center rounded-xl border-2 border-[#7a4aff]/60 bg-[#060b1c]/90 px-[2vw] py-[1.4vh]">
              <div className="mr-[2vw] border-r border-white/15 pr-[2vw] text-center"><div className="text-[2.2vh]">OVR</div><div className="fc-title text-[8vh] leading-none">{Math.round(card.overall + (modern ? Math.round(STAT_KEYS.reduce((a, k) => a + stats[k] - getCardStats(card as any)[k], 0) / 7) * 0.6 : 0))}</div></div>
              <div className="grid flex-1 grid-cols-7 text-center">
                {STAT_KEYS.map(k => (<div key={k}><div className="fc-title text-[5.4vh] leading-none" style={{ color: statColor(stats[k]) }}>{Math.round(stats[k])}</div><div className="mt-[0.6vh] text-[1.55vh] uppercase text-white/85">{statLabelOf(k, card)}</div></div>))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-[1.4vw]">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[#0a0f1a]/85 p-[1.6vh]">
                <div className="flex-1"><div className="flex justify-between text-[2.2vh]"><span>Úroveň tréninku</span><span>{level}/{MAX_TRAINING_LEVEL}</span></div>
                  <TrainBar t={tpl} level={level} max={MAX_TRAINING_LEVEL} />
                  {trainingActive && <div className="mt-[0.8vh] text-[1.6vh] text-[#00ff85]">Právě trénuje…</div>}</div>
                <button className={btn} disabled={!canTrain} onClick={onTrain}>{trainingActive ? 'PRŮBĚH' : 'TRÉNINK'}</button>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[#0a0f1a]/85 p-[1.6vh]">
                <div className="flex-1"><div className="text-[2.2vh]">Rank Up</div>
                  <div className="mt-[1.2vh]"><RankPips t={tpl} rank={rank} max={MAX_RANK} size={26} /></div>
                  {modern && rank < MAX_RANK && <div className="mt-[0.8vh] text-[1.6vh] text-white/55">{`${rCost} rank-up bodů · máš ${rankPoints}`}</div>}</div>
                <button className={btn} disabled={!canRank} onClick={onRankUp}>RANK UP</button>
              </div>
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-[1.4vw]">
                            <div className="min-h-0 overflow-y-auto rounded-xl bg-[#0a0f1a]/85 p-[1.6vh]"><div className="flex items-center justify-between text-[2.4vh]"><span>Skills</span><span className="text-[1.9vh] text-white/55">Skill moves <Stars value={skill} /></span></div>
                <div className="mt-[1vh] grid grid-cols-2 gap-x-[2vw] gap-y-[0.6vh] text-[2vh]">
                  {SKILL_LIST.flatMap((names, i) => (i + 1 <= skill ? names.map(n => <div key={n} className="flex items-center justify-between border-b border-white/10 py-[0.4vh]"><span>{n}</span><span className="text-[1.6vh] text-[#ffb400]">{'★'.repeat(i + 1)}</span></div>) : []))}
                </div></div>
            </div>
            {!modern && <div className="text-[1.8vh] text-[#ffb400]">Karta je ještě ve starém formátu — trénink a rank up budou dostupné po převodu.</div>}
          </>) : tab === 'traits' ? (
            <div className="min-h-0 flex-1 space-y-[1.2vh] overflow-y-auto rounded-xl bg-[#0a0f1a]/85 p-[2vh] text-[2.2vh]">
              {traits.map(([a, b]) => <div key={a} className="flex justify-between border-b border-white/10 py-[1vh]"><span className="text-white/65">{a}</span><span className="font-bold">{b}</span></div>)}
            </div>
          ) : (
            <div className="rounded-xl bg-[#0a0f1a]/85 p-[2vh]">
              {STAT_KEYS.map(k => (
                <div key={k} className="grid grid-cols-[22vh_1fr_6vh] items-center gap-3 py-[0.9vh] text-[2.2vh]">
                  <span>{statLabelOf(k, card)}</span>
                  <div className="h-[1.1vh] rounded bg-white/15"><div className="h-full rounded" style={{ width: `${(stats[k] / STAT_CAP) * 100}%`, background: statColor(stats[k]) }} /></div>
                  <span className="fc-title text-right text-[3vh]" style={{ color: statColor(stats[k]) }}>{Math.round(stats[k])}</span>
                </div>))}
            </div>
          )}
        </div>
      </div>

      <div className="flex border-t-2 border-[#19d9d0]/70 bg-black/40 pb-[env(safe-area-inset-bottom)]">
        {([['summary', 'SUMMARY'], ['attributes', 'ATTRIBUTES'], ['traits', 'TRAITS']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cn('flex-1 py-[1.6vh] fc-head text-[2.6vh] tracking-wide', tab === k ? 'bg-white/10 text-white' : 'text-white/55')}>{l}</button>))}

      </div>
    </div>
  );
}
