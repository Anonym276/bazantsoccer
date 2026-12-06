'use client';
import type { ReactNode } from 'react';
import { MinigameArt } from '@/components/minigame-art';
import { FcIcon } from '@/components/fc-ui';
import type { FcIconName } from '@/lib/fc-icons';

/** Společný FC Mobile rozvržení obrazovky minihry: fotka na pozadí, velký plakát vlevo, statistiky + "jak se hraje" vpravo, zelené PLAY dole. */
export type MgStat = { label: string; value: ReactNode; icon: FcIconName };
export function MinigameShell({ title, tag, img, accent = '#19e08a', stats, howto, playLabel, onPlay, onBack, statsId, extra }: {
  title: string; tag: string; img: string; accent?: string; stats: MgStat[]; howto: string[]; playLabel: string; onPlay: () => void; onBack: () => void; statsId?: string; extra?: ReactNode;
}) {
  return (
    <div className="absolute inset-0 overflow-hidden text-white fc-skin" style={{ background: '#050b16' }}>
      {img.startsWith('art:') ? <div className="absolute inset-y-0 left-0 w-[58%] overflow-hidden"><MinigameArt id={img.slice(4)} fit="meet" className="absolute inset-0 w-full h-full" /></div> : <img src={img} alt="" className="absolute inset-0 w-full h-full object-cover opacity-80" />}
      <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg,rgba(5,11,22,.2) 0%,rgba(5,11,22,.55) 45%,rgba(5,11,22,.92) 100%)' }} />
      <div className="absolute inset-x-0 top-0 h-[7vh] flex items-center gap-3 px-3">
        <button onClick={onBack} data-tutorial-id="back-button" className="w-[5vh] h-[5vh] rounded-full bg-black/45 text-white flex items-center justify-center"><svg viewBox="0 0 24 24" className="w-[2.6vh] h-[2.6vh]" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>
        <div className="fc-title text-[3.6vh]">MINIGAMES</div>
      </div>
      {/* plakát */}
      <div className="absolute left-[3%] bottom-[5vh] w-[36%]">
        <span className="inline-block px-2 py-0.5 text-[1.8vh] fc-head tracking-wider text-black" style={{ background: accent }}>{tag}</span>
        <div className="fc-title text-[9vh] leading-[0.95] mt-1 drop-shadow-[0_0_2vh_rgba(0,0,0,.8)]">{title}</div>
      </div>
      {/* pravý panel */}
      <div className="absolute right-[2.5%] top-[9vh] bottom-[4vh] w-[50%] flex flex-col gap-[1.6vh]">
        <div className="bg-black/55 border border-white/20 p-[1.8vh]" data-tutorial-id={statsId}>
          <div className="fc-head text-[1.9vh] mb-[1vh]" style={{ color: accent }}>YOUR STATS</div>
          <div className="grid gap-[1vh]" style={{ gridTemplateColumns: `repeat(${Math.min(stats.length, 3)},1fr)` }}>
            {stats.map(s => (
              <div key={s.label} className="bg-white/8 border border-white/15 py-[1.2vh] text-center">
                <FcIcon name={s.icon} className="w-[3.4vh] h-[3.4vh] mx-auto mb-[0.3vh]" style={{ color: accent }} />
                <div className="fc-title text-[4vh] leading-none">{s.value}</div>
                <div className="text-[1.5vh] text-white/70 mt-0.5 uppercase">{s.label}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="bg-black/55 border border-white/20 p-[1.8vh] flex-1 min-h-0 overflow-y-auto">
          <div className="fc-head text-[1.9vh] mb-[0.8vh]" style={{ color: accent }}>HOW TO PLAY</div>
          <ol className="space-y-[0.9vh]">
            {howto.map((h, i) => (
              <li key={i} className="flex gap-[1.2vh] text-[1.9vh] text-white/90"><span className="fc-title text-[2.4vh] w-[3vh] text-center" style={{ color: accent }}>{i + 1}</span><span>{h}</span></li>
            ))}
          </ol>
          {extra}
        </div>
        <button onClick={onPlay} className="h-[8vh] fc-title text-[3.6vh] text-black" style={{ background: accent, clipPath: 'polygon(0 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,0 100%)' }}>{playLabel}</button>
      </div>
    </div>
  );
}
