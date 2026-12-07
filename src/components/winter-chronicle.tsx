'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import WinterGames from '@/components/winter-games';
import FcCard from '@/components/fc-card';
import { readEvt, readStats } from '@/lib/cosmetics';
import { rollPackCards } from '@/lib/pack-roll';
import { useClubs } from '@/lib/clubs';
import { buildMatch3DConfig } from '@/match3d/buildTeams';
import { hapticLight, hapticMedium } from '@/lib/haptics';
import { uiBack, uiSuccess, uiError } from '@/lib/ui-sounds';

/**
 * WINTER CHRONICLE — zimní live event ve stylu FC Mobile (kapitoly + milníky + cesta odměn):
 *  ⚽ ZÁPASY   – 3 kapitoly předpřipravených zápasů proti klubům a národním týmům (OVR soupeře vidíš předem,
 *               kapitoly s kluby končí vždy Bažantnicí). Spouští se rovnou odsud.
 *  📋 ÚKOLY    – denní dárek + denní úkoly + bonus za všechny
 *  🏆 MILNÍKY  – za zápasy / výhry / góly / tréninky / minihry (+ rychlé spuštění tréninků)
 *  ⛄ HRY      – Penalty Showdown, Sáňky, Pexeso, Kvíz
 *  🎁 CESTA    – cesta odměn za ❄ body (20 úrovní, zimní karty na 10. a 20.)
 *  🃏 SBÍRKA   – zimní karty (duplikáty ×2 jsou povolené — slouží k Rank Upu v detailu hráče)
 */
const KEY = 'fc_winter_hub_v3';
type Rw = { label: string; icon: string; coins?: number; flakes?: number; rank?: number; power?: number; packs?: number; eds?: string[]; cardIds?: string[] };
export type WS = {
  bonus: number; base?: Record<string, number>; day?: string; dayBase?: Record<string, number>;
  claimed: string[]; done: string[]; rep: { n: number; day: string };
  games: { n: number; day: string }; best: number; hits: number;
};
const blank = (): WS => ({ bonus: 0, claimed: [], done: [], rep: { n: 0, day: '' }, games: { n: 0, day: '' }, best: 0, hits: 0 });
const today = () => new Date().toISOString().slice(0, 10);
const rd = (): WS => { try { return { ...blank(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return blank(); } };
const wr = (e: WS) => { try { localStorage.setItem(KEY, JSON.stringify(e)); } catch { /* */ } };
const uniq = (a: string[]) => Array.from(new Set(a));

const WINTER = ['winter_chronicle'];
const NATIONS: { n: string; cc: string }[] = [
  { n: 'Island', cc: 'is' }, { n: 'Finsko', cc: 'fi' }, { n: 'Norsko', cc: 'no' }, { n: 'Švédsko', cc: 'se' }, { n: 'Kanada', cc: 'ca' },
  { n: 'Polsko', cc: 'pl' }, { n: 'Rakousko', cc: 'at' }, { n: 'Švýcarsko', cc: 'ch' }, { n: 'Nizozemsko', cc: 'nl' }, { n: 'Německo', cc: 'de' },
  { n: 'Itálie', cc: 'it' }, { n: 'Španělsko', cc: 'es' }, { n: 'Francie', cc: 'fr' }, { n: 'Argentina', cc: 'ar' }, { n: 'Brazílie', cc: 'br' },
];
const FILL_CLUBS = ['FC Ledovec', 'SK Mrazík', 'Sněžní vlci', 'Ledoví medvědi', 'Polární hvězda', 'FK Závěj', 'Zimní Slavoj', 'Tatran Vánoce'];

type Fx = { id: string; name: string; ovr: number; logo?: string; cc?: string; boss?: boolean; rw: Rw };
type Chapter = { id: string; title: string; sub: string; icon: string; fx: Fx[] };

const fxReward = (c: number, i: number, last: boolean): Rw => {
  if (last) return c === 1 ? { label: '2 zimní balíčky + 1 rank-up bod', icon: '🏆', packs: 2, eds: WINTER, rank: 1, flakes: 300 } : { label: '3 zimní balíčky + 2 rank-up body', icon: '🏆', packs: 3, eds: WINTER, rank: 2, flakes: 400 };
  if (i % 3 === 2) return { label: 'Zimní balíček + ❄', icon: '🎁', packs: 1, eds: WINTER, flakes: 100 + c * 40 };
  if (i % 3 === 1) return { label: `${300 + c * 200} coinů + ❄`, icon: '🪙', coins: 300 + c * 200, flakes: 100 + c * 30 };
  return { label: `❄ ${150 + c * 50} + ${15 + c * 5} Síla`, icon: '❄', flakes: 150 + c * 50, power: 15 + c * 5 };
};

const DAILY = [
  { id: 'm', label: 'Zahraj 2 zápasy', stat: 'matches', t: 2, rw: { label: '150 ❄', icon: '❄', flakes: 150 } },
  { id: 'w', label: 'Vyhraj zápas', stat: 'wins', t: 1, rw: { label: '200 ❄', icon: '❄', flakes: 200 } },
  { id: 'g', label: 'Dej 3 góly', stat: 'goals', t: 3, rw: { label: '200 ❄ + 300 coinů', icon: '❄', flakes: 200, coins: 300 } },
  { id: 't', label: 'Dokonči trénink', stat: 'training', t: 1, rw: { label: '150 ❄', icon: '❄', flakes: 150 } },
  { id: 'x', label: 'Zahraj minihru', stat: 'minigames', t: 1, rw: { label: '150 ❄', icon: '❄', flakes: 150 } },
] as const;

type Mile = { id: string; label: string; stat: string; t: number; rw: Rw };
const MILES: Mile[] = [
  { id: 'mm3', label: 'Zahraj 3 zápasy', stat: 'matches', t: 3, rw: { label: 'Zimní balíček', icon: '🎁', packs: 1, eds: WINTER } },
  { id: 'mm10', label: 'Zahraj 10 zápasů', stat: 'matches', t: 10, rw: { label: '1 rank-up bod + 400 ❄', icon: '⭐', rank: 1, flakes: 400 } },
  { id: 'mm25', label: 'Zahraj 25 zápasů', stat: 'matches', t: 25, rw: { label: '2 zimní balíčky', icon: '🎁', packs: 2, eds: WINTER } },
  { id: 'mw1', label: 'První výhra', stat: 'wins', t: 1, rw: { label: '300 coinů + 150 ❄', icon: '🪙', coins: 300, flakes: 150 } },
  { id: 'mw5', label: 'Vyhraj 5 zápasů', stat: 'wins', t: 5, rw: { label: 'Zimní balíček', icon: '🎁', packs: 1, eds: WINTER } },
  { id: 'mw15', label: 'Vyhraj 15 zápasů', stat: 'wins', t: 15, rw: { label: '3 balíčky + 3 rank-up body', icon: '🏆', packs: 3, eds: ['gold', 'winter_chronicle'], rank: 3 } },
  { id: 'mg5', label: 'Dej 5 gólů', stat: 'goals', t: 5, rw: { label: '200 ❄', icon: '❄', flakes: 200 } },
  { id: 'mg25', label: 'Dej 25 gólů', stat: 'goals', t: 25, rw: { label: 'Zimní balíček + 400 ❄', icon: '🎁', packs: 1, eds: WINTER, flakes: 400 } },
  { id: 'tt3', label: 'Dokonči 3 tréninky', stat: 'training', t: 3, rw: { label: '+30 Síla + 200 ❄', icon: '💪', power: 30, flakes: 200 } },
  { id: 'tt10', label: 'Dokonči 10 tréninků', stat: 'training', t: 10, rw: { label: 'Zimní balíček + 1 rank-up bod', icon: '🎁', packs: 1, eds: WINTER, rank: 1 } },
  { id: 'tx3', label: 'Zahraj 3 minihry', stat: 'minigames', t: 3, rw: { label: '300 ❄', icon: '❄', flakes: 300 } },
  { id: 'tx10', label: 'Zahraj 10 minihor', stat: 'minigames', t: 10, rw: { label: 'Zimní balíček + 500 coinů', icon: '🎁', packs: 1, eds: WINTER, coins: 500 } },
];

const PATH_STEP = 150;
const PATH_TIERS = 20;
const TABS: [string, string, string][] = [['main', '❄', 'MAIN'], ['match', '⚽', 'ZÁPASY'], ['quests', '📋', 'ÚKOLY'], ['miles', '🏆', 'MILNÍKY'], ['games', '⛄', 'HRY'], ['path', '🎁', 'CESTA'], ['coll', '🃏', 'SBÍRKA']];
const REPLAY_LIMIT = 5;

export default function WinterChronicle({ onClose, onGrant, cards, onReward, saved, onSave, onGo, ownedCards = [], coins = 0, playerData, gameConfig, startMatch, playerName, squadOvr = 0 }: {
  onClose: () => void;
  onGrant: (coins: number) => void;
  cards?: Record<string, any>;
  onReward?: (coins: number, ids: string[], extra?: { power?: number; rankPoints?: number }, title?: string) => void;
  saved?: Partial<WS>; onSave?: (e: WS) => void;
  onGo?: (screen: string) => void; ownedCards?: string[]; coins?: number;
  playerData?: any; gameConfig?: any; startMatch?: (config: any, onComplete: (r: any) => void) => void; playerName?: string; squadOvr?: number;
}) {
  const clubs = useClubs();
  const [ws, setWs] = useState<WS>(blank());
  const [credit, setCredit] = useState(0);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [tab, setTab] = useState('main');
  const [chap, setChap] = useState(0);
  const [msg, setMsg] = useState('');


  useEffect(() => {
    const l = rd(); const s: any = saved || {};
    const m: WS = { ...l, ...s, claimed: uniq([...(l.claimed || []), ...(s.claimed || [])]), done: uniq([...(l.done || []), ...(s.done || [])]), bonus: Math.max(l.bonus, s.bonus || 0), best: Math.max(l.best || 0, s.best || 0), hits: Math.max(l.hits || 0, s.hits || 0), games: s.games && s.games.day === today() && (s.games.n || 0) > (l.games?.n || 0) ? s.games : l.games, rep: s.rep && s.rep.day === today() && (s.rep.n || 0) > (l.rep?.n || 0) ? s.rep : l.rep };
    const st = readStats();
    if (!m.base) m.base = { ...st };
    if (m.day !== today()) { m.day = today(); m.dayBase = { ...st }; }
    setWs(m); wr(m); setCredit(readEvt().credit); setStats(st);
  }, [saved]);
  useEffect(() => { try { setStats(readStats()); setCredit(readEvt().credit); } catch { /* */ } }, [tab]);

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 2600); };
  const earned = credit + ws.bonus;

  const winterCards = useMemo(() => Object.values(cards || {}).filter((c: any) => c && c.edition === 'winter_chronicle').sort((a: any, b: any) => (b.overall || 0) - (a.overall || 0)), [cards]);

  /** vyplatí odměny (sloučeně) a upraví stav; ❄ se přičtou atomicky */
  const give = (rws: Rw[], mut?: (p: WS) => Partial<WS>, title = 'WINTER PACK') => {
    let c = 0, power = 0, rank = 0, fl = 0; const ids: string[] = [];
    rws.forEach(r => {
      c += r.coins || 0; power += r.power || 0; rank += r.rank || 0; fl += r.flakes || 0;
      if (r.cardIds) ids.push(...r.cardIds);
      if (r.packs) { let x = rollPackCards(cards || {}, r.eds, r.packs); if (!x.length) x = rollPackCards(cards || {}, undefined, r.packs); ids.push(...x); }
    });
    if (onReward) onReward(c, ids, { power, rankPoints: rank }, title); else if (c) onGrant(c);
    setWs(prev => { const n: WS = { ...prev, ...(mut ? mut(prev) : {}), bonus: prev.bonus + fl }; wr(n); onSave?.(n); return n; });
  };

  const val = (stat: string, base?: Record<string, number>) => Math.max(0, (stats[stat] || 0) - ((base || {})[stat] || 0));
  const claimKey = (id: string) => (id.startsWith('d_') ? `${id}@${today()}` : id);
  const isClaimed = (id: string) => ws.claimed.includes(claimKey(id));
  const claim = (id: string, rw: Rw, ok: boolean) => {
    if (!ok) { uiError(); flash('Ještě nesplněno'); return; }
    if (isClaimed(id)) { uiError(); return; }
    hapticMedium(); uiSuccess();
    give([rw], p => ({ claimed: [...p.claimed, claimKey(id)] })); flash(`Vyzvednuto: ${rw.label}`);
  };
  const allDaily = DAILY.every(m => val(m.stat, ws.dayBase) >= m.t);

  /* ---------- kapitoly zápasů ---------- */
  const chapters: Chapter[] = useMemo(() => {
    const all = Object.values(clubs || {}) as any[];
    const baz = all.find(c => /ba[zž]antnice/i.test(c.name || ''));
    const others = all.filter(c => c !== baz).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const bazFx = (id: string, ovr: number): Fx => ({ id, name: baz?.name || 'FC Bažanti Bažantnice', ovr, logo: baz?.logo, boss: true, rw: { label: '', icon: '' } });
    const club = (i: number, ovr: number, id: string): Fx => { const c = others[i]; return c ? { id, name: c.name, ovr, logo: c.logo, rw: { label: '', icon: '' } } : { id, name: FILL_CLUBS[i % FILL_CLUBS.length], ovr, rw: { label: '', icon: '' } }; };
    const nat = (i: number, ovr: number, id: string): Fx => ({ id, name: NATIONS[i % NATIONS.length].n, ovr, cc: NATIONS[i % NATIONS.length].cc, rw: { label: '', icon: '' } });
    const c1: Fx[] = [8, 9, 10, 11, 12].map((o, i) => club(i, o, `c1_${i}`)).concat(bazFx('c1_b', 14));
    const c2: Fx[] = [11, 12, 13, 14, 15].map((o, i) => nat(i, o, `c2_${i}`)).concat(nat(14, 17, 'c2_b'));
    const c3: Fx[] = [16, 17, 18, 19].map((o, i) => (i % 2 ? nat(10 + i, o, `c3_${i}`) : club(5 + i, o, `c3_${i}`))).concat(bazFx('c3_b', 22));
    c3[c3.length - 1].boss = true;
    const mk = (id: string, title: string, sub: string, icon: string, fx: Fx[], ci: number): Chapter => ({ id, title, sub, icon, fx: fx.map((f, i) => ({ ...f, boss: i === fx.length - 1, rw: fxReward(ci, i, i === fx.length - 1) })) });
    return [
      mk('c1', 'ZIMNÍ LIGA', 'Kluby · končí Bažantnicí', '🏔️', c1, 0),
      mk('c2', 'POHÁR NÁRODŮ', 'Národní týmy', '🌍', c2, 1),
      mk('c3', 'ZIMNÍ ELITA', 'Nejtěžší zápasy · finále Bažantnice', '👑', c3, 2),
    ];
  }, [clubs]);

  const chDone = (c: Chapter) => c.fx.every(f => ws.done.includes(f.id));
  const chUnlocked = (i: number) => i === 0 || chDone(chapters[i - 1]);
  const fxUnlocked = (c: Chapter, i: number) => i === 0 || ws.done.includes(c.fx[i - 1].id);

  const playFx = (f: Fx, first: boolean) => {
    if (!startMatch || !playerData || !gameConfig) { flash('Zápas není dostupný'); uiError(); return; }
    if ((playerData.squad || []).filter(Boolean).length < 6) { flash('Potřebuješ aspoň 6 hráčů v sestavě'); uiError(); return; }
    if (!first && (ws.rep.day === today() ? ws.rep.n : 0) >= REPLAY_LIMIT) { flash('Dnes už jsi odehrál všechna opakování'); uiError(); return; }
    hapticLight();
    try {
      const config: any = buildMatch3DConfig(playerData, gameConfig, { name: f.name, rating: f.ovr }, playerName);
      startMatch(config, (res: any) => {
        const won = (res?.homeGoals ?? 0) > (res?.awayGoals ?? 0) || res?.penaltyWinner === 'H';
        try { setStats(readStats()); } catch { /* */ }
        if (!won) { flash('Prohra — zkus to znovu'); return; }
        if (first) { give([f.rw], p => ({ done: uniq([...p.done, f.id]) })); flash(`Výhra! ${f.rw.label}`); }
        else { give([{ label: '60 ❄', icon: '❄', flakes: 60 }], p => ({ rep: { n: (p.rep.day === today() ? p.rep.n : 0) + 1, day: today() } })); flash('Výhra! +60 ❄'); }
      });
    } catch { flash('Zápas se nepodařilo spustit'); }
  };

  /* ---------- cesta odměn ---------- */
  const pathRw = (t: number): Rw => {
    if (t === 20) return winterCards[0] ? { label: `Zimní karta: ${winterCards[0].name}`, icon: '👑', cardIds: [winterCards[0].id] } : { label: '3 zimní balíčky + 3 rank-up body', icon: '👑', packs: 3, eds: WINTER, rank: 3 };
    if (t === 10) return winterCards[1] || winterCards[0] ? { label: `Zimní karta: ${(winterCards[1] || winterCards[0]).name}`, icon: '🏅', cardIds: [(winterCards[1] || winterCards[0]).id] } : { label: '2 zimní balíčky', icon: '🏅', packs: 2, eds: WINTER };
    switch (t % 5) {
      case 1: return { label: `${400 + t * 40} coinů`, icon: '🪙', coins: 400 + t * 40 };
      case 2: return { label: 'Zimní balíček', icon: '🎁', packs: 1, eds: WINTER };
      case 3: return { label: '1 rank-up bod', icon: '⭐', rank: 1 };
      case 4: return { label: `+${20 + t} Síla`, icon: '💪', power: 20 + t };
      default: return { label: '2 zimní balíčky', icon: '🎁', packs: 2, eds: WINTER };
    }
  };

  /* ---------- zimní hry ---------- */
  const gameFlakes = (fl: number, game: string, sc: number) => {
    setWs(prev => {
      const n: WS = { ...prev, bonus: prev.bonus + fl, best: Math.max(prev.best, sc), games: { n: (prev.games.day === today() ? prev.games.n : 0) + 1, day: today() } };
      wr(n); onSave?.(n); return n;
    });
    flash(`+${fl} ❄`);
  };

  const copiesOf = (id: string) => ownedCards.filter(x => x === id).length;
  const ownedWinter = winterCards.filter((c: any) => copiesOf(c.id) > 0).length;
  const COLL: Mile[] = [
    { id: 'c1', label: 'Získej 1 zimní kartu', stat: '', t: 1, rw: { label: '300 coinů + 200 ❄', icon: '🪙', coins: 300, flakes: 200 } },
    { id: 'c3', label: 'Získej 3 zimní karty', stat: '', t: 3, rw: { label: 'Zimní balíček + 1 rank-up bod', icon: '🎁', packs: 1, eds: WINTER, rank: 1 } },
    { id: 'c5', label: 'Získej 5 zimních karet', stat: '', t: 5, rw: { label: '2 balíčky + 2 rank-up body', icon: '🏆', packs: 2, eds: ['gold', 'winter_chronicle'], rank: 2 } },
    { id: 'call', label: 'Získej všechny zimní karty', stat: '', t: Math.max(6, winterCards.length), rw: { label: '10 000 coinů + 3 rank-up body', icon: '👑', coins: 10000, rank: 3 } },
  ];

  const P = 'bg-black/40 border border-white/20 rounded-[0.8vh]';
  const Btn = ({ on, children, onClick, c = '#19e08a' }: { on: boolean; children: React.ReactNode; onClick: () => void; c?: string }) => (
    <button onClick={onClick} className="h-[5.6vh] px-[2.2vh] fc-head text-[2vh] shrink-0" style={on ? { background: c, color: '#04281a' } : { background: 'rgba(255,255,255,.1)', color: 'rgba(255,255,255,.5)' }}>{children}</button>
  );
  const MileList = ({ items, value }: { items: Mile[]; value?: (m: Mile) => number }) => (
    <div className="grid grid-cols-2 gap-[1.2vh]">
      {items.map(m => {
        const v = value ? value(m) : val(m.stat, ws.base); const ok = v >= m.t; const cl = isClaimed(m.id);
        return (
          <div key={m.id} className={P + ' p-[1.2vh] flex items-center gap-[1.4vh]'}>
            <div className="text-[4vh]">{m.rw.icon}</div>
            <div className="flex-1 min-w-0">
              <div className="text-white text-[2vh] fc-head truncate">{m.label}</div>
              <div className="text-white/60 text-[1.6vh] truncate">{m.rw.label}</div>
              <div className="mt-[0.5vh] h-[0.9vh] bg-black/50 rounded-full overflow-hidden"><div className="h-full bg-[#19d9d0]" style={{ width: `${Math.min(100, (v / m.t) * 100)}%` }} /></div>
              <div className="text-white/50 text-[1.4vh]">{Math.min(v, m.t)} / {m.t}</div>
            </div>
            <Btn on={ok && !cl} onClick={() => claim(m.id, m.rw, ok)}>{cl ? '✓' : ok ? 'VZÍT' : '🔒'}</Btn>
          </div>
        );
      })}
    </div>
  );
  const Launch = ({ icon, label, sub, screen }: { icon: string; label: string; sub: string; screen: string }) => (
    <button onClick={() => { hapticLight(); onGo?.(screen); }} className="flex-1 min-w-0 h-[10vh] bg-gradient-to-br from-[#1f6fb8] to-[#0e3a6a] border border-white/30 rounded-[0.8vh] flex items-center gap-[1.6vh] px-[2vh] text-left active:scale-95 transition">
      <span className="text-[4.6vh]">{icon}</span><span className="min-w-0"><div className="fc-head text-[2.3vh] text-white">{label}</div><div className="text-white/70 text-[1.6vh] truncate">{sub}</div></span>
      <span className="ml-auto fc-head text-[2.1vh] text-[#19e08a]">HRÁT ›</span>
    </button>
  );
  const Crest = ({ f }: { f: Fx }) => f.logo ? <img src={f.logo} alt="" className="h-[7vh] w-[7vh] object-contain" /> : f.cc ? <img src={`https://flagcdn.com/w80/${f.cc}.png`} alt="" className="h-[5vh] w-[7.6vh] object-cover rounded-sm" /> : <div className="h-[7vh] w-[7vh] rounded-full bg-white/15 flex items-center justify-center text-[3.6vh]">{f.boss ? '👑' : '🛡️'}</div>;

  const ch = chapters[chap];
  const doneCount = chapters.reduce((a, c) => a + c.fx.filter(f => ws.done.includes(f.id)).length, 0);
  const totalCount = chapters.reduce((a, c) => a + c.fx.length, 0);
  const repsLeft = REPLAY_LIMIT - (ws.rep.day === today() ? ws.rep.n : 0);

  return (
    <div className="absolute inset-0 z-[90] overflow-hidden text-white" style={{ background: '#06142c' }}>
      <img src={`/events/winter/${({ main: 'w1', match: 'w4', quests: 'w2', miles: 'w3', games: 'w6', path: 'w2', coll: 'w3' } as Record<string, string>)[tab] || 'w1'}.jpg`} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ opacity: tab === 'main' ? 0.95 : 0.35, transition: 'opacity .4s' }} />
      <div className="absolute inset-0" style={{ background: tab === 'main' ? 'linear-gradient(90deg,#06142ccc 0%,#06142c55 45%,#06142cdd 100%)' : 'linear-gradient(180deg,#06142ccc,#0b2a52cc)' }} />
      <style>{`@keyframes wcSnow{0%{transform:translateY(-6vh)}100%{transform:translateY(110vh)}}`}</style>
      {Array.from({ length: 36 }).map((_, i) => <span key={i} className="absolute rounded-full bg-white pointer-events-none" style={{ left: `${(i * 41) % 100}%`, top: 0, width: 2 + (i % 4), height: 2 + (i % 4), opacity: 0.35 + (i % 4) / 8, animation: `wcSnow ${7 + (i % 6)}s linear ${-((i * 29) % 70) / 10}s infinite` }} />)}

      <div className="absolute left-0 right-0 top-0 z-20 flex items-center px-[max(2vh,env(safe-area-inset-left))] pt-[2.2vh]">
        <button onClick={() => { uiBack(); onClose(); }} className="flex h-[8vh] w-[8vh] items-center justify-center rounded-full bg-[#1a2b52] pb-[0.6vh] text-[5vh] leading-none">‹</button>
        <div className="ml-[2.5vh] fc-title text-[5.2vh] tracking-wide">WINTER CHRONICLE</div>
        <div className="ml-auto flex items-center gap-[2.4vh] pr-[max(1vh,env(safe-area-inset-right))] fc-head text-[2.5vh]">
          <span>🪙 {coins.toLocaleString()}</span><span className="text-[#a9e7ff]">❄ {earned}</span>
        </div>
      </div>
      <div className="absolute left-[max(2vh,env(safe-area-inset-left))] right-0 top-[12vh] z-20 flex gap-[0.6vh] overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
        {TABS.map(([k, ic, nm]) => (
          <button key={k} onClick={() => { hapticLight(); setTab(k); }} className={'h-[7vh] min-w-[15vh] shrink-0 border-[0.3vh] bg-[#10213f]/95 px-[2.4vh] fc-head text-[2.2vh] ' + (tab === k ? 'border-[#a9e7ff] text-white' : 'border-transparent text-white/45')}>{ic} {nm}</button>
        ))}
      </div>

      <div className="absolute left-0 right-0 top-[20.5vh] bottom-[3vh] overflow-y-auto px-[max(2vh,env(safe-area-inset-left))] py-[1vh]">
        {tab === 'main' && (
          <div className="flex h-full items-start justify-between gap-[3vh]">
            <div className="max-w-[42%] pt-[2vh]">
              <div className="fc-head text-[2.6vh] text-[#a9e7ff]">ZIMNÍ ŠAMPIONÁT · {doneCount}/{totalCount} ZÁPASŮ</div>
              <div className="fc-title text-[10vh] leading-[0.85]" style={{ textShadow: '0 .6vh 0 #2a78c8, 0 1.4vh 2vh rgba(0,0,0,.5)' }}>WINTER<br />CHRONICLE</div>
              <div className="mt-[2vh] rounded bg-black/40 px-[1.4vh] py-[1vh] text-[2.1vh] leading-snug">Projdi tři kapitoly zápasů proti národům a klubům, plň úkoly, sbírej ❄ a odemykej zimní odměny. Posledním soupeřem je vždy Bažantnice.</div>
              <button onClick={() => { hapticLight(); setTab('match'); }} className="mt-[2.4vh] h-[7.4vh] rounded-full px-[5vh] fc-head text-[2.8vh] text-[#06223f] shadow-[0_0.6vh_0_#2a78c8]" style={{ background: 'linear-gradient(180deg,#e9fbff,#7fd0ff)' }}>HRÁT ZÁPASY</button>
            </div>
            <div className="w-[60vh] shrink-0">
              <div className="overflow-hidden rounded-[0.8vh] border-[0.35vh] border-[#a9e7ff]/80" style={{ background: 'linear-gradient(180deg,#14305f 0%,#0d2146 55%,#081631 100%)' }}>
                <div className="flex h-[6vh] items-center justify-between px-[2vh] fc-head text-[3vh] text-[#06223f]" style={{ background: 'linear-gradient(180deg,#e9fbff,#7fd0ff)' }}>Dnes<span className="text-[2vh]">DENNĚ</span></div>
                <div className="flex flex-col gap-[1.2vh] p-[1.4vh]">
                  <button disabled={isClaimed('d_gift')} onClick={() => claim('d_gift', { label: '100 ❄ + 300 coinů', icon: '🎄', flakes: 100, coins: 300 }, true)} className={'flex h-[9vh] items-center gap-[2vh] rounded-[1vh] px-[2vh] text-left ' + (isClaimed('d_gift') ? 'bg-white/10 text-white/40' : 'font-bold text-[#06223f]')} style={isClaimed('d_gift') ? undefined : { background: 'linear-gradient(90deg,#e9fbff,#7fd0ff)' }}><span className="text-[4.6vh]">🎄</span><span className="flex-1 text-[2.5vh]">Denní dárek</span><span className="fc-head text-[2.4vh]">{isClaimed('d_gift') ? '✓' : '+100 ❄'}</span></button>
                  {[['match', '⚽', 'Zápasy', `${doneCount}/${totalCount}`], ['quests', '📋', 'Úkoly', 'denní + týdenní'], ['games', '⛄', 'Zimní hry', 'Penalty, sáňky, pexeso, kvíz'], ['path', '🎁', 'Cesta odměn', `${earned} ❄`]].map(([k, ic, n, sub]) => (
                    <button key={k} onClick={() => { hapticLight(); setTab(k); }} className="flex h-[9vh] items-center gap-[1.6vh] rounded-[1vh] bg-[#16305c] px-[2vh] text-left"><span className="text-[4vh]">{ic}</span><span className="min-w-0 flex-1"><div className="text-[2.3vh] font-semibold">{n}</div><div className="text-[1.6vh] text-white/60">{sub}</div></span><span className="rounded-full bg-[#00ff85] px-[2.2vh] py-[1vh] fc-head text-[2vh] text-black">OTEVŘÍT</span></button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
        {tab === 'match' && (
          <div className="flex flex-col gap-[1.4vh]">
            <div className="flex gap-[1.2vh]">
              {chapters.map((c, i) => {
                const un = chUnlocked(i); const dn = c.fx.filter(f => ws.done.includes(f.id)).length;
                return (
                  <button key={c.id} onClick={() => { if (!un) { uiError(); flash('Nejdřív dokonči předchozí kapitolu'); return; } hapticLight(); setChap(i); }}
                    className={'flex-1 h-[9vh] px-[1.6vh] flex items-center gap-[1.4vh] border-2 text-left ' + (chap === i ? 'border-[#19e08a] bg-[#19e08a]/15' : 'border-white/25 bg-black/35') + (un ? '' : ' opacity-45')}>
                    <span className="text-[4.4vh]">{un ? c.icon : '🔒'}</span>
                    <span className="min-w-0"><div className="fc-head text-[2.2vh] truncate">{i + 1}. {c.title}</div><div className="text-white/65 text-[1.5vh] truncate">{c.sub} · {dn}/{c.fx.length}</div></span>
                  </button>
                );
              })}
            </div>
            <div className="text-white/75 text-[1.6vh]">Tvůj tým má OVR <b className="text-white">{squadOvr}</b>. Zápasy se hrají rovnou tady. Vítězství poprvé = odměna, další výhry = 60 ❄ (dnes ještě {repsLeft}×).</div>
            <div className="grid grid-cols-3 gap-[1.4vh]">
              {ch.fx.map((f, i) => {
                const dn = ws.done.includes(f.id); const un = fxUnlocked(ch, i);
                const diff = f.ovr - squadOvr;
                const dc = diff <= -2 ? '#19e08a' : diff <= 1 ? '#ffd34d' : '#ff5c5c';
                return (
                  <div key={f.id} className={P + ' p-[1.4vh] flex flex-col items-center gap-[0.8vh] relative ' + (f.boss ? 'border-[#ffd34d]/70' : '') + (un ? '' : ' opacity-45')}>
                    {f.boss && <div className="absolute top-[0.6vh] left-[0.8vh] fc-head text-[1.5vh] text-[#ffd34d]">FINÁLE</div>}
                    {dn && <div className="absolute top-[0.6vh] right-[0.8vh] text-[#19e08a] fc-head text-[2vh]">✓</div>}
                    <Crest f={f} />
                    <div className="fc-head text-[2.2vh] text-center truncate max-w-full">{f.name}</div>
                    <div className="fc-head text-[2vh]" style={{ color: dc }}>OVR {f.ovr}</div>
                    <div className="text-white/70 text-[1.5vh] text-center truncate max-w-full">{f.rw.icon} {f.rw.label}</div>
                    <Btn on={un && (!dn || repsLeft > 0)} c={dn ? '#19d9d0' : '#19e08a'} onClick={() => { if (!un) { uiError(); flash('Nejdřív vyhraj předchozí zápas'); return; } playFx(f, !dn); }}>{!un ? '🔒' : dn ? 'ZNOVU' : 'HRÁT'}</Btn>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'quests' && (
          <div className="flex flex-col gap-[1.4vh]">
            <div className={P + ' p-[1.4vh] flex items-center gap-[2vh]'}>
              <div className="text-[5vh]">🎄</div>
              <div className="flex-1"><div className="fc-head text-[2.6vh]">Denní dárek</div><div className="text-white/70 text-[1.7vh]">Každý den zdarma: 100 ❄ + 300 coinů</div></div>
              <Btn on={!isClaimed('d_gift')} onClick={() => claim('d_gift', { label: '100 ❄ + 300 coinů', icon: '🎄', flakes: 100, coins: 300 }, true)}>{isClaimed('d_gift') ? '✓' : 'VZÍT'}</Btn>
            </div>
            <div className="fc-head text-[2.2vh] text-[#19d9d0]">DENNÍ ÚKOLY</div>
            <div className="grid grid-cols-2 gap-[1.2vh]">
              {DAILY.map(m => {
                const v = val(m.stat, ws.dayBase); const ok = v >= m.t; const id = 'd_' + m.id; const cl = isClaimed(id);
                return (
                  <div key={m.id} className={P + ' p-[1.2vh] flex items-center gap-[1.4vh]'}>
                    <div className="flex-1 min-w-0"><div className="fc-head text-[2vh] truncate">{m.label}</div><div className="text-white/60 text-[1.6vh]">{m.rw.label}</div>
                      <div className="mt-[0.5vh] h-[0.9vh] bg-black/50 rounded-full overflow-hidden"><div className="h-full bg-[#19d9d0]" style={{ width: `${Math.min(100, (v / m.t) * 100)}%` }} /></div></div>
                    <Btn on={ok && !cl} onClick={() => claim(id, m.rw, ok)}>{cl ? '✓' : ok ? 'VZÍT' : `${Math.min(v, m.t)}/${m.t}`}</Btn>
                  </div>
                );
              })}
              <div className={P + ' p-[1.2vh] flex items-center gap-[1.4vh] border-[#ffd34d]/60'}>
                <div className="text-[4vh]">🎁</div>
                <div className="flex-1"><div className="fc-head text-[2vh]">Splň všechny denní úkoly</div><div className="text-white/60 text-[1.6vh]">Zimní balíček + 1 rank-up bod</div></div>
                <Btn on={allDaily && !isClaimed('d_all')} onClick={() => claim('d_all', { label: 'Zimní balíček + rank-up bod', icon: '🎁', packs: 1, eds: WINTER, rank: 1 }, allDaily)}>{isClaimed('d_all') ? '✓' : allDaily ? 'VZÍT' : '🔒'}</Btn>
              </div>
            </div>
          </div>
        )}

        {tab === 'miles' && (
          <div className="flex flex-col gap-[1.4vh]">
            <div className="flex gap-[1.2vh]">
              <Launch icon="🏃" label="Tréninky" sub="trojúhelník, útok, střelec…" screen="training" />
              <Launch icon="🎮" label="Minihry" sub="penalty, brankář, head soccer…" screen="minigames" />
              <Launch icon="⚽" label="Liga" sub="sezónní zápasy" screen="league" />
            </div>
            <div className="fc-head text-[2.2vh] text-[#19d9d0]">MILNÍKY — ZÁPASY, GÓLY, TRÉNINKY, MINIHRY</div>
            <MileList items={MILES} />
          </div>
        )}

        {tab === 'games' && <WinterGames onFlakes={gameFlakes} />}

        {tab === 'path' && (
          <div className="flex flex-col gap-[1.2vh]">
            <div className="text-white/80 text-[1.8vh]">Cesta odměn se plní ❄ body ze zápasů, úkolů, her a dalších live eventů. Máš <b>{earned} ❄</b>. Zimní karty čekají na 10. a 20. úrovni.</div>
            <div className="grid grid-cols-4 gap-[1.2vh]">
              {Array.from({ length: PATH_TIERS }).map((_, i) => {
                const t = i + 1; const need = t * PATH_STEP; const ok = earned >= need; const id = 'pt_' + t; const cl = isClaimed(id); const rw = pathRw(t);
                return (
                  <div key={t} className={P + ' p-[1.2vh] flex flex-col items-center gap-[0.5vh] ' + (t % 10 === 0 ? 'border-[#ffd34d]/70' : '')}>
                    <div className="fc-head text-[1.6vh] text-white/60">ÚROVEŇ {t} · {need} ❄</div>
                    <div className="text-[4.4vh]">{rw.icon}</div>
                    <div className="text-[1.5vh] text-center text-white/80 h-[4vh] overflow-hidden">{rw.label}</div>
                    <Btn on={ok && !cl} onClick={() => claim(id, rw, ok)}>{cl ? '✓' : ok ? 'VZÍT' : '🔒'}</Btn>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'coll' && (
          <div className="flex flex-col gap-[1.4vh]">
            <div className="fc-head text-[2.2vh] text-[#19d9d0]">ZIMNÍ KARTY — {ownedWinter} / {winterCards.length}</div>
            <div className="text-white/70 text-[1.6vh]">Stejná karta ti může padnout i dvakrát. Duplikát můžeš prodat, nebo ho použít na Rank Up v detailu hráče (1. rank-up = 1 duplikát, 2. = 2 duplikáty, …).</div>
            {winterCards.length === 0 && <div className="text-white/60 text-[2vh]">Zatím nejsou v adminu žádné zimní karty (edice Winter).</div>}
            <div className="grid grid-cols-6 gap-[1.2vh]">
              {winterCards.map((c: any) => {
                const n = copiesOf(c.id);
                return (
                  <div key={c.id} className="relative aspect-[3/4]" style={{ opacity: n ? 1 : 0.35, filter: n ? 'none' : 'grayscale(1)' }}>
                    {(c.templateId || c.stats) ? <FcCard card={c} variant="mini" animated={false} /> : <img src={c.imageUrl} alt="" className="w-full h-full object-contain" />}
                    {n > 1 && <div className="absolute top-0 right-0 bg-[#ffd34d] text-black fc-head text-[1.8vh] px-[0.8vh]">×{n}</div>}
                  </div>
                );
              })}
            </div>
            <div className="fc-head text-[2.2vh] text-[#19d9d0]">ODMĚNY ZA SBÍRKU</div>
            <MileList items={COLL} value={() => ownedWinter} />
          </div>
        )}
      </div>

      <div className="absolute inset-x-[18vh] bottom-[1vh] h-[3.6vh] text-center fc-head text-[1.9vh] text-white drop-shadow z-10">{msg}</div>
    </div>
  );
}
