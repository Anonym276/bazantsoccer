'use client';

import React from 'react';
import { shapePath, type CardTemplate } from '@/lib/card-templates';

/** výchozí barvy rank-upu 1–5 (stejné jako odznak na kartě) */
export const DEFAULT_RANK_COLORS = ['#1fbf5a', '#2f7bff', '#a24bff', '#e5252f', '#ff8a1f'];

/** značky rank-upu v detailu hráče — tvar, barvy a velikost z šablony */
export function RankPips({ t, rank, max, size = 22 }: { t?: Pick<CardTemplate, 'rankShape' | 'rankColors' | 'rankSize'>; rank: number; max: number; size?: number }) {
  const shape = t?.rankShape || 'tridown'; const colors = t?.rankColors?.length ? t.rankColors : DEFAULT_RANK_COLORS; const px = size * (t?.rankSize ?? 1);
  return (
    <div className="flex" style={{ gap: px * 0.3 }}>
      {Array.from({ length: max }, (_, i) => (
        <svg key={i} width={px} height={px} viewBox="-13 -13 26 26"><path d={shapePath(shape, 11)} fill={i < rank ? colors[Math.min(colors.length - 1, i)] : '#4a5360'} stroke="rgba(0,0,0,.35)" strokeWidth="1" strokeLinejoin="round" /></svg>
      ))}
    </div>
  );
}

/** ukazatel tréninku — pruh, segmenty nebo tvary podle šablony */
export function TrainBar({ t, level, max }: { t?: Pick<CardTemplate, 'trainStyle' | 'trainColor' | 'trainShape'>; level: number; max: number }) {
  const col = t?.trainColor || '#00ff85'; const st = t?.trainStyle || 'bar';
  if (st === 'bar') return <div className="mt-[1.4vh] h-[0.7vh] rounded bg-white/15"><div className="h-full rounded" style={{ width: `${(level / max) * 100}%`, background: col }} /></div>;
  if (st === 'segments') return <div className="mt-[1.4vh] flex gap-[2px]">{Array.from({ length: max }, (_, i) => <div key={i} className="h-[1.1vh] flex-1 rounded-[1px]" style={{ background: i < level ? col : 'rgba(255,255,255,.15)' }} />)}</div>;
  return (
    <div className="mt-[1.2vh] flex flex-wrap gap-[2px]">
      {Array.from({ length: max }, (_, i) => <svg key={i} width="14" height="14" viewBox="-13 -13 26 26"><path d={shapePath(t?.trainShape || 'circle', 11)} fill={i < level ? col : 'rgba(255,255,255,.18)'} /></svg>)}
    </div>
  );
}
