'use client';

import { useState, useRef, useEffect, useMemo } from 'react';
import type { PlayerData, GameConfig, User } from '@/lib/definitions';
import type { Match3DResult } from '@/match3d/types';
import { buildMatch3DConfig } from '@/match3d/buildTeams';
import { calculateRawSquadRating, generateAIOpponent } from '@/lib/game-logic';
import { cn } from '@/lib/utils';
import { useFirestore } from '@/firebase/provider';
import { doc, updateDoc, increment, arrayUnion } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';
import StrikerGame from '@/components/striker-game';
import RewardReveal, { type RewardItem } from '@/components/reward-reveal';
import { RewardVisual } from '@/components/reward-visual';
import { grantUnlock, type Reward } from '@/lib/cosmetics';
import { COLORS_EARN, CREST_SYMBOLS, ballItem, bootItem, kitItem, BACKGROUNDS } from '@/lib/catalog';
import { roadKind, roadQuestion, ROAD_Q_COUNT, type RoadKind } from '@/lib/road-questions';
import { uiSuccess, uiError } from '@/lib/ui-sounds';
import { useAudio } from '@/components/audio-provider';

interface Props {
  playerData: PlayerData;
  gameConfig: GameConfig;
  setPlayerData: (p: PlayerData) => void;
  setCurrentScreen: (s: any) => void;
  setIsLoading: (b: boolean) => void;
  setMatch3DState: (s: { config: import('@/match3d/types').Match3DEngineConfig; onComplete: (r: Match3DResult) => void | Promise<void> } | null) => void;
  user: User;
}

const TOTAL = 1000;
const BG = ['/events/stadiums/stadium-05.jpg', '/events/stadiums/stadium-06.jpg', '/events/stadiums/stadium-07.jpg', '/events/stadiums/stadium-08.jpg', '/events/stadiums/stadium-03.jpg'];
const CHAPTERS = ['Základy hřiště', 'Šatna a taktika', 'Večerní reflektory', 'Derby', 'Evropské noci', 'Mistrovský rok', 'Legendy', 'Finále'];

const cosmAt = (n: number): Reward => {
  const k = n % 6 === 4 ? 4 : n % 6 === 5 ? 5 : n % 4;
  if (k === 4) { const cl = COLORS_EARN[(n * 5) % COLORS_EARN.length]; return { kind: 'color', id: cl.id, label: (cl.name + ' COLOR').toUpperCase(), icon: '🎨' }; }
  if (k === 5) { const ics = CREST_SYMBOLS.filter(x => !x.free); const sy = ics[(n * 3) % ics.length]; return { kind: 'icon', id: sy.id, label: (sy.name + ' SYMBOL').toUpperCase(), icon: '🛡️' }; }
  if (k === 0) { const id = `bx_${(n * 7) % 24}_${(n * 3) % 8}`; return { kind: 'ball', id, label: ballItem(id).name.toUpperCase(), icon: '⚽' }; }
  if (k === 1) { const id = `bt_${(n * 5) % 24}_${n % 4}${n % 2 ? 'r' : ''}`; return { kind: 'boots', id, label: bootItem(id).name.toUpperCase(), icon: '👟' }; }
  if (k === 2) { const id = `kt_${(n * 11) % 24}_${(n * 3) % 7}${n % 2 ? 'r' : ''}`; return { kind: 'kit', id, label: kitItem(id).name.toUpperCase(), icon: '👕' }; }
  const bgs = BACKGROUNDS; const b = bgs[(n * 3) % bgs.length]; return { kind: 'bg', id: b.id, label: (b.name + ' BG').toUpperCase(), icon: '🖼️' };
};

type RR = { type: 'coins'; n: number } | { type: 'cosm'; r: Reward } | { type: 'card'; idx: number };
const rewardAt = (L: number): RR | null => {
  if (L % 5 !== 0) return null;
  if (L % 50 === 0) return { type: 'card', idx: L / 50 };
  if (L % 10 === 0) return { type: 'cosm', r: cosmAt(L / 10) };
  return { type: 'coins', n: 50 + Math.round(L * 0.8 / 10) * 10 };
};

const CH_INFO: Record<RoadKind, { t: string; d: string; ic: string; target: number }> = {
  quiz: { t: 'Kvíz', d: '', ic: '❓', target: 0 },
  freekick: { t: 'Přímé kopy', d: 'Dej 3 góly přes zeď (3 životy)', ic: '🌀', target: 3 },
  targets: { t: 'Střelba na terče', d: 'Trefíš aspoň 4 terče za 20 s', ic: '🎯', target: 4 },
  lob: { t: 'Lob přes zeď', d: 'Dej aspoň 2 góly nad vysokou zeď', ic: '🪂', target: 2 },
  curve: { t: 'Ofuk', d: 'Dej aspoň 2 zakroucené góly', ic: '↩️', target: 2 },
  vsattack: { t: 'VS Attack', d: 'Zvládni útočnou vlnu', ic: '⚔️', target: 1 },
  triangle: { t: 'Trojúhelník', d: 'Dokonči přihrávkové cvičení', ic: '🔺', target: 1 },
  penalty: { t: 'Penaltový rozstřel', d: 'Vyhraj rozstřel', ic: '🥅', target: 1 },
  goalkeeper: { t: 'Brankář', d: 'Chyť aspoň 3 ze 5 střel', ic: '🧤', target: 1 },
  match: { t: 'Zápas', d: 'Vyhraj zápas proti AI', ic: '🏟️', target: 1 },
};

export default function RoadToVictory({ playerData, gameConfig, setPlayerData, setCurrentScreen, setIsLoading, setMatch3DState, user }: Props) {
  const firestore = useFirestore();
  const { toast } = useToast();
  const { playRoadMusic, playBackgroundMusic } = useAudio();
  useEffect(() => { playRoadMusic(); return () => { playBackgroundMusic(); }; }, []); // eslint-disable-line
  const pd: any = playerData;
  const progress: Record<string, number> = pd.roadProgress || {};
  const claimed: number[] = pd.roadClaimed || [];
  const done = (L: number) => (progress[L] ?? -1) >= 0;
  const maxDone = Object.keys(progress).map(Number).reduce((a, b) => Math.max(a, b), 0);
  const current = Math.min(maxDone + 1, TOTAL);
  const stars = Object.values(progress).reduce((a, b) => a + b, 0);

  const [open, setOpen] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [tLeft, setTLeft] = useState(20);
  const [striker, setStriker] = useState<{ kind: RoadKind; level: number } | null>(null);
  const [reveal, setReveal] = useState<RewardItem | null>(null);
  const scRef = useRef<HTMLDivElement>(null);
  const cards = useMemo(() => Object.values(gameConfig.cards || {}).sort((a: any, b: any) => String(a.id).localeCompare(String(b.id))) as any[], [gameConfig.cards]);

  useEffect(() => { document.getElementById(`rtv-${current}`)?.scrollIntoView({ block: 'center' }); }, []); // eslint-disable-line

  const kind = open ? roadKind(open) : 'quiz';
  const q = open && kind === 'quiz' ? roadQuestion(open) : null;
  useEffect(() => {
    if (!open || kind !== 'quiz' || picked !== null) return;
    setTLeft(20);
    const iv = setInterval(() => setTLeft(v => v - 1), 1000);
    return () => clearInterval(iv);
  }, [open, kind, picked]);
  useEffect(() => { if (open && kind === 'quiz' && picked === null && tLeft <= 0) answer(-1); }); // eslint-disable-line

  const save = async (patch: any, local: Partial<PlayerData>) => {
    setPlayerData({ ...playerData, ...local } as PlayerData);
    if (firestore) { try { await updateDoc(doc(firestore, 'users', user.id), patch); } catch (e) { console.error('road save', e); } }
  };
  const complete = async (L: number, st: number) => {
    const first = !done(L);
    const np: Record<string, number> = { ...progress, [L]: Math.max(progress[L] ?? 0, st) };
    await save(
      { [`roadProgress.${L}`]: np[L], ...(first ? { coins: increment(10) } : {}) },
      { roadProgress: np, coins: (playerData.coins || 0) + (first ? 10 : 0) } as any,
    );
    if (first) toast({ title: `Level ${L} splněn`, description: '+10 coinů' });
  };

  const answer = (i: number) => {
    if (!q || open === null || picked !== null) return;
    setPicked(i);
    if (i === q.a) { uiSuccess(); complete(open, tLeft > 10 ? 3 : tLeft > 4 ? 2 : 1); } else uiError();
  };
  const closeQ = () => { setOpen(null); setPicked(null); };

  const finishChallenge = (L: number, success: boolean) => {
    setCurrentScreen('situations');
    setStriker(null);
    if (success) { complete(L, 3); setOpen(null); } else toast({ variant: 'destructive', title: 'Výzva nesplněna', description: 'Zkus to znovu.' });
  };
  const startChallenge = (k: RoadKind, L: number) => {
    if (k === 'freekick' || k === 'targets' || k === 'lob' || k === 'curve') { setStriker({ kind: k, level: L }); return; }
    if (!playerData.squad || playerData.squad.filter(c => c !== null).length < 6) { toast({ variant: 'destructive', title: 'Neúplná sestava', description: 'Potřebuješ aspoň 6 hráčů.' }); return; }
    try {
      const raw = calculateRawSquadRating(playerData.squad || [], gameConfig.cards || {}, playerData);
      const opp = generateAIOpponent(raw, gameConfig.settings.aiRatingRange);
      const config: any = buildMatch3DConfig(playerData, gameConfig, opp, playerData.profile?.displayName);
      if (k === 'vsattack' || k === 'triangle') config.trainingMinigame = k;
      if (k === 'penalty') config.skipToPenalties = true;
      if (k === 'goalkeeper') { config.skipToPenalties = true; config.goalkeeperMinigame = true; }
      setMatch3DState({
        config,
        onComplete: async (r: Match3DResult) => {
          const ok = k === 'goalkeeper' ? (r.goalkeeperSaves || 0) >= 3 : k === 'penalty' ? r.penaltyWinner === 'H' : k === 'match' ? r.homeGoals > r.awayGoals : !!r.trainingSuccess;
          finishChallenge(L, ok);
        },
      });
    } catch (e) { console.error(e); toast({ variant: 'destructive', title: 'Chyba', description: 'Výzvu se nepodařilo spustit.' }); }
  };

  const claim = async (L: number) => {
    const r = rewardAt(L); if (!r || claimed.includes(L) || !done(L)) return;
    let item: RewardItem; let patch: any = { roadClaimed: arrayUnion(L) }; let local: any = { roadClaimed: [...claimed, L] };
    if (r.type === 'coins') { item = { title: 'Road to Victory', label: `Coin ×${r.n}`, kind: 'coin', visual: { kind: 'coins', n: r.n } }; patch.coins = increment(r.n); local.coins = (playerData.coins || 0) + r.n; }
    else if (r.type === 'cosm') { item = { title: 'Road to Victory', label: r.r.label, visual: { kind: r.r.kind as any, id: r.r.id } }; grantUnlock(r.r.kind, r.r.id as string); }
    else {
      const c = cards.length ? cards[(r.idx * 7) % cards.length] : null;
      if (c) { item = { title: 'Road to Victory', label: c.name, kind: 'card', imageUrl: c.imageUrl }; patch.ownedCards = arrayUnion(c.id); local.ownedCards = [...(playerData.ownedCards || []), c.id]; }
      else { item = { title: 'Road to Victory', label: 'Coin ×1000', kind: 'coin', visual: { kind: 'coins', n: 1000 } }; patch.coins = increment(1000); local.coins = (playerData.coins || 0) + 1000; }
    }
    await save(patch, local); setReveal(item);
  };

  const rows = useMemo(() => Array.from({ length: TOTAL }, (_, i) => i + 1), []);

  if (striker) {
    const m = striker.kind === 'freekick' ? 'classic' : striker.kind;
    const need = CH_INFO[striker.kind].target;
    return <StrikerGame playerData={playerData} user={user} setIsLoading={setIsLoading} mode={m as any} goalTarget={need} totalTime={striker.kind === 'targets' ? 20 : undefined} onFinish={s => finishChallenge(striker.level, s >= need)} onGameEnd={() => setStriker(null)} />;
  }

  return (
    <div className="fixed inset-0 z-40 flex flex-col text-white fc-skin" style={{ background: 'linear-gradient(160deg,#03141a 0%,#08303a 50%,#0a1a3c 100%)' }}>
      <div className="absolute top-0 inset-x-0 z-50 px-4 py-2 flex items-center gap-3 bg-gradient-to-b from-black/85 to-transparent">
        <button className="w-[5vh] h-[5vh] min-w-9 min-h-9 rounded-full bg-black/50 text-[3vh] leading-none" onClick={() => setCurrentScreen('menu')}>‹</button>
        <div>
          <div className="fc-title text-[4vh] leading-none">ROAD TO VICTORY</div>
          <div className="text-[1.6vh] tracking-widest text-[#19d9d0] uppercase">{ROAD_Q_COUNT}+ otázek · výzvy · odměny</div>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <div className="text-right"><div className="text-[1.4vh] text-white/60 uppercase tracking-widest">Level</div><div className="fc-title text-[3.2vh] leading-none">{current}<span className="text-white/40 text-[2vh]">/{TOTAL}</span></div></div>
          <div className="flex items-center gap-1 bg-black/50 px-3 py-1.5 border border-white/20"><span className="text-yellow-400">★</span><b>{stars}</b></div>
          <button onClick={() => document.getElementById(`rtv-${current}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })} className="h-[5vh] px-3 bg-[#19e08a] text-black font-bold text-[1.8vh]">TEĎ</button>
        </div>
      </div>

      <div ref={scRef} className="flex-1 overflow-y-auto relative">
        <div className="flex flex-col-reverse pt-[12vh] pb-[14vh]">
          {rows.map(L => {
            const k = roadKind(L); const play = k !== 'quiz';
            const unlocked = L <= current; const isDone = done(L);
            const rw = rewardAt(L); const can = !!rw && isDone && !claimed.includes(L); const got = !!rw && claimed.includes(L);
            const chapter = L % 50 === 1 ? CHAPTERS[Math.floor((L - 1) / 50) % CHAPTERS.length] : null;
            const bg = BG[Math.floor((L - 1) / 100) % BG.length];
            return (
              <div key={L} id={`rtv-${L}`} className="relative flex items-stretch h-[15vh]" style={{ backgroundImage: `linear-gradient(rgba(3,16,22,.72),rgba(3,16,22,.72)),url(${bg})`, backgroundSize: 'cover', backgroundPosition: 'center', backgroundAttachment: 'fixed' }}>
                {chapter && <div className="absolute left-0 right-0 -top-[1.6vh] z-20 flex justify-center pointer-events-none"><div className="px-5 py-1 bg-[#19d9d0] text-black fc-title text-[2vh] tracking-widest" style={{ clipPath: 'polygon(0 0,100% 0,96% 100%,4% 100%)' }}>KAPITOLA {Math.floor((L - 1) / 50) + 1} · {chapter.toUpperCase()}</div></div>}
                {/* cesta */}
                <div className="flex-1 relative flex items-center justify-center">
                  <div className="absolute inset-y-0 left-1/2 w-[0.6vh] -translate-x-1/2 bg-white/10" />
                  <div className="relative" style={{ transform: `translateX(${Math.sin(L * 0.55) * 12}vh)` }}>
                    <button disabled={!unlocked} onClick={() => { setOpen(L); setPicked(null); }}
                      className={cn('relative w-[9vh] h-[9vh] flex items-center justify-center fc-title text-[3.2vh] border-2 rotate-45 transition-transform',
                        !unlocked ? 'bg-black/60 border-white/15 text-white/30' : isDone ? 'bg-[#0d5a3d] border-[#19e08a]' : play ? 'bg-[#ffb81c] border-white text-black animate-pulse shadow-[0_0_28px_rgba(255,184,28,.7)]' : 'bg-[#19e08a] border-white text-black animate-pulse shadow-[0_0_24px_rgba(25,224,138,.6)]')}>
                      <span className="-rotate-45">{play && !isDone ? CH_INFO[k].ic : L}</span>
                    </button>
                    {isDone && <div className="absolute -bottom-[2.6vh] left-1/2 -translate-x-1/2 flex gap-0.5 text-[2vh]">{[1, 2, 3].map(s => <span key={s} className={s <= (progress[L] || 0) ? 'text-yellow-400' : 'text-white/20'}>★</span>)}</div>}
                    {play && <div className="absolute -top-[2.4vh] left-1/2 -translate-x-1/2 whitespace-nowrap text-[1.4vh] font-bold tracking-widest text-[#ffb81c] uppercase">{CH_INFO[k].t}</div>}
                  </div>
                </div>
                {/* linie odměn */}
                <div className="w-[24vh] relative flex items-center justify-center border-l border-white/15 bg-black/25">
                  <div className="absolute inset-y-0 left-1/2 w-[0.5vh] -translate-x-1/2" style={{ background: L <= maxDone ? 'linear-gradient(#19e08a,#19d9d0)' : 'rgba(255,255,255,.14)' }} />
                  {rw ? (
                    <button disabled={!can} onClick={() => claim(L)} className={cn('relative z-10 flex flex-col items-center px-2 py-1 border', can ? 'bg-[#19e08a]/25 border-[#19e08a] animate-pulse' : got ? 'bg-black/50 border-white/20 opacity-60' : 'bg-black/55 border-white/20')}>
                      {rw.type === 'card' ? (
                        cards.length ? <img src={cards[(rw.idx * 7) % cards.length]?.imageUrl} alt="" className="h-[8vh] w-auto object-contain" /> : <RewardVisual r={{ kind: 'coins', n: 1000, label: '', icon: '' }} className="w-[7vh] h-[7vh]" />
                      ) : rw.type === 'coins' ? <RewardVisual r={{ kind: 'coins', n: rw.n, label: '', icon: '' }} className="w-[7vh] h-[7vh]" /> : <RewardVisual r={rw.r} className="w-[7vh] h-[7vh]" />}
                      <div className="text-[1.3vh] font-bold tracking-wider">{rw.type === 'coins' ? `×${rw.n}` : rw.type === 'cosm' ? rw.r.label : 'KARTA'}</div>
                      <div className="text-[1.2vh] text-white/60">{got ? '✓ VYZVEDNUTO' : can ? 'VYZVEDNOUT' : `LEVEL ${L}`}</div>
                    </button>
                  ) : <div className="relative z-10 w-[1.4vh] h-[1.4vh] rounded-full bg-white/25" />}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {open !== null && (
        <div className="absolute inset-0 z-[60] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-[92vh] max-h-[92%] overflow-y-auto bg-[#071522] border border-white/25 p-5">
            <div className="flex items-center justify-between mb-2">
              <div className="fc-title text-[3.4vh] text-[#19d9d0]">LEVEL {open}</div>
              <button className="text-white/60 text-[3vh] leading-none" onClick={closeQ}>×</button>
            </div>
            {kind === 'quiz' && q ? (
              <>
                <div className="flex items-center gap-2 mb-3"><div className="text-[1.5vh] uppercase tracking-widest text-white/50">{q.cat}</div><div className="flex-1 h-[0.8vh] bg-white/10"><div className="h-full bg-[#19e08a] transition-all" style={{ width: `${Math.max(0, tLeft) / 20 * 100}%`, background: tLeft < 6 ? '#ff4d5e' : undefined }} /></div><div className="text-[1.8vh] font-bold w-6 text-right">{Math.max(0, tLeft)}</div></div>
                <p className="text-[2.6vh] font-semibold leading-snug mb-4">{q.q}</p>
                <div className="grid grid-cols-2 gap-2">
                  {q.opts.map((o, i) => (
                    <button key={i} disabled={picked !== null} onClick={() => answer(i)}
                      className={cn('text-left px-3 py-3 border text-[2.1vh] transition-colors', picked === null ? 'border-white/25 hover:bg-white/10' : i === q.a ? 'bg-green-600/30 border-green-400' : i === picked ? 'bg-red-600/30 border-red-400' : 'border-white/10 opacity-50')}>{o}</button>
                  ))}
                </div>
                {picked !== null && (
                  <div className="mt-4 flex items-center justify-between">
                    <div className={cn('fc-title text-[3vh]', picked === q.a ? 'text-green-400' : 'text-red-400')}>{picked === q.a ? 'SPRÁVNĚ!' : picked === -1 ? 'ČAS VYPRŠEL' : 'ŠPATNĚ'}</div>
                    <div className="flex gap-2">
                      {picked !== q.a && <button className="h-[5.5vh] px-5 bg-white/15 text-[2vh] font-bold" onClick={() => setPicked(null)}>ZKUSIT ZNOVU</button>}
                      <button className="h-[5.5vh] px-5 bg-[#19e08a] text-black text-[2vh] font-bold" onClick={() => { const n = picked === q.a ? open + 1 : open; closeQ(); if (picked === q.a && n <= TOTAL) setTimeout(() => { setOpen(n); }, 50); }}>{picked === q.a ? 'DALŠÍ LEVEL' : 'ZAVŘÍT'}</button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="text-center py-2">
                <div className="text-[9vh]">{CH_INFO[kind].ic}</div>
                <div className="fc-title text-[4vh]">{CH_INFO[kind].t}</div>
                <p className="text-[2.2vh] text-white/70 mt-1 mb-5">{CH_INFO[kind].d}</p>
                <button className="h-[6vh] px-10 bg-[#ffb81c] text-black fc-title text-[2.6vh]" onClick={() => startChallenge(kind, open)}>{done(open) ? 'ZOPAKOVAT' : 'ZAHÁJIT VÝZVU'}</button>
              </div>
            )}
          </div>
        </div>
      )}
      {reveal && <RewardReveal reward={reveal} skipPack onDone={() => setReveal(null)} />}
    </div>
  );
}
