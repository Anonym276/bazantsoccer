'use client';

/**
 * PLAY flow podle FC Mobile (videa z 25. 11. 2026):
 *  - H2HRivals  = "DIVISION RIVALS → HEAD TO HEAD": divize + hvězdy, PLAY / PLAY UNRANKED, matchmaking.
 *                 Když není online žádný soupeř, hraje se proti botovi, který se tváří jako skutečný hráč
 *                 (hledání → "soupeř nalezen" → VS obrazovka → zápas).
 *  - QuickMatch = "QUICK MATCH" (zápas s kamarádem): JOIN přes Match ID, CREATE MATCH → lobby (Match ID, INVITE
 *                 FRIENDS, SHARE, odpočet 10:00, START), výběr Classic Team (ligy / International).
 */
import { RewardsBox } from '@/components/rewards-box';
import { PlayerModel3D } from '@/components/player-model-3d';
import { Trophy, Copy, Users, Share2, LogOut, Timer, Play, Landmark, Globe } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { crestDataUrl, botCrestDataUrl } from '@/lib/crest-svg';
import { doc, getDoc, setDoc, deleteDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import type { GameConfig, PlayerData } from '@/lib/definitions';
import type { Match3DEngineConfig, Match3DResult } from '@/match3d/types';
import { buildMatch3DConfig } from '@/match3d/buildTeams';
import { STADIUMS } from '@/lib/cosmetics';
import { WC_TEAMS } from '@/lib/world-cup-data';
import { NationalKit } from '@/components/kit-svg';
import { WC_CC_MAP } from '@/match3d/buildTeams';
import { TierBadge, FcIcon } from '@/components/fc-ui';
import { hapticLight } from '@/lib/haptics';
import { joinQueue, leaveQueue, findQueuePartner } from '@/lib/pvp-online';
import { isRealtimeDbConfigured } from '@/firebase';
import { uiBack, uiOpen, uiSuccess, uiError, uiPick } from '@/lib/ui-sounds';
import { cn } from '@/lib/utils';

const FONT = { fontFamily: "'Poppins','Inter',system-ui,sans-serif" } as const;
const BG = 'linear-gradient(160deg,#04141c 0%,#06303a 55%,#0a1f3a 100%)';
const flagUrl = (id: string) => `https://flagcdn.com/w160/${(WC_CC_MAP[id] ?? id).toLowerCase()}.png`;

/* ───────────── společné prvky ───────────── */
function TopBar({ title, onBack, right, sub }: { title: string; onBack: () => void; right?: React.ReactNode; sub?: string }) {
  return (
    <div className="absolute left-0 right-0 top-0 z-30 flex items-center px-[max(3vh,env(safe-area-inset-left))] pt-[2vh]">
      <button onClick={() => { uiBack(); onBack(); }} className="w-[7vh] h-[7vh] rounded-full bg-[#2b2f3b] text-white text-[4.6vh] leading-none flex items-center justify-center pb-[0.5vh]">‹</button>
      <div className="ml-[2vh] leading-none">
        {sub && <div className="text-[2vh] font-semibold text-white/85 tracking-wide" style={FONT}>{sub}</div>}
        <div className="text-[4.4vh] font-extrabold text-white tracking-wide" style={FONT}>{title}</div>
      </div>
      <div className="ml-auto flex items-center gap-[2.4vh] text-white text-[2.4vh] font-semibold pr-[max(1vh,env(safe-area-inset-right))]">{right}</div>
    </div>
  );
}
const Coins = ({ n }: { n: number }) => (
  <span className="flex items-center gap-[0.8vh]"><span className="w-[4.4vh] h-[4.4vh] rounded-full bg-gradient-to-br from-yellow-300 to-amber-500 text-black text-[2vh] font-black flex items-center justify-center">C</span>{n.toLocaleString()}</span>
);
const Panel = ({ children, className, style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) => (
  <div className={cn('rounded-[1vh] border border-[#2fe0c4]/45 bg-[#06202b]/90', className)} style={{ boxShadow: '0 0 2vh rgba(25,230,200,.12) inset', ...style }}>{children}</div>
);
const GreenBtn = ({ children, onClick, disabled, className }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) => (
  <button disabled={disabled} onClick={() => { hapticLight(); onClick?.(); }} className={cn('h-[7vh] rounded-full font-extrabold text-[2.5vh] tracking-wide text-[#031a14] active:scale-[.97] transition disabled:opacity-40', className)} style={{ background: 'linear-gradient(90deg,#1dff9a,#19e3d0)', boxShadow: '0 0 2.2vh rgba(29,255,154,.35)', ...FONT }}>{children}</button>
);
const DarkBtn = ({ children, onClick, disabled, className }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) => (
  <button disabled={disabled} onClick={() => { hapticLight(); onClick?.(); }} className={cn('h-[7vh] rounded-full font-bold text-[2.3vh] tracking-wide text-white border-[0.35vh] border-[#2fe0c4]/80 bg-[#0a1636] active:scale-[.97] transition disabled:opacity-40', className)} style={FONT}>{children}</button>
);
function Stars({ n, max = 5, size = '2.4vh' }: { n: number; max?: number; size?: string }) {
  return <span className="inline-flex" style={{ fontSize: size, lineHeight: 1 }}>{Array.from({ length: max }, (_, i) => {
    const full = n >= i + 1, half = !full && n >= i + 0.5;
    return <span key={i} style={{ color: full || half ? '#f5c518' : '#3b4048', background: half ? 'linear-gradient(90deg,#f5c518 50%,#3b4048 50%)' : undefined, WebkitBackgroundClip: half ? 'text' : undefined, WebkitTextFillColor: half ? 'transparent' : undefined }}>★</span>;
  })}</span>;
}
/* ───────────── data: klasické týmy ───────────── */
type CTeam = { name: string; stars: number; color: string };
const LEAGUES: { key: string; name: string; sub: string; color: string; teams: CTeam[] }[] = [
  { key: 'epl', name: 'Premier League', sub: 'Premier League', color: '#3d195b', teams: [
    ['Arsenal', 5, '#e30613'], ['Aston Villa', 4, '#7a003c'], ['Chelsea', 4.5, '#034694'], ['Everton', 3.5, '#003399'], ['Leeds', 3.5, '#f5c518'], ['Liverpool', 5, '#c8102e'],
    ['Man City', 5, '#6cabdd'], ['Man United', 4.5, '#da291c'], ['Newcastle', 4.5, '#111'], ['Tottenham', 4.5, '#132257'], ['West Ham', 4, '#7a263a'], ['Brighton', 3.5, '#0057b8'],
  ].map(([name, stars, color]) => ({ name, stars, color }) as CTeam) },
  { key: 'bundes', name: 'Bundesliga', sub: 'Bundesliga', color: '#d3010c', teams: [
    ['FC Bayern München', 5, '#dc052d'], ['Borussia Dortmund', 4.5, '#fde100'], ["M'gladbach", 4, '#111'], ['SC Freiburg', 4, '#b3121c'], ['Hamburger SV', 3.5, '#0a5eb0'], ['1. FC Köln', 3.5, '#e30613'],
    ['Leverkusen', 4.5, '#e32221'], ['Schalke 04', 3.5, '#004d9d'], ['VfB Stuttgart', 4, '#e32219'], ['RB Leipzig', 4.5, '#dd0741'], ['Wolfsburg', 3.5, '#65b32e'], ['Frankfurt', 4, '#e1000f'],
  ].map(([name, stars, color]) => ({ name, stars, color }) as CTeam) },
  { key: 'laliga', name: 'LALIGA', sub: 'LALIGA EA SPORTS', color: '#ff4b44', teams: [
    ['Real Madrid', 5, '#f2f2f2'], ['FC Barcelona', 5, '#a50044'], ['Atlético Madrid', 4.5, '#cb3524'], ['Sevilla', 4, '#d71920'], ['Real Sociedad', 4, '#0067b1'], ['Villarreal', 4, '#f5d000'],
    ['Athletic Club', 4, '#ee2523'], ['Valencia', 4, '#f08c00'], ['Real Betis', 4, '#0bb363'], ['Girona', 3.5, '#d71920'], ['Celta', 3.5, '#8ac3ee'], ['Getafe', 3, '#005999'],
  ].map(([name, stars, color]) => ({ name, stars, color }) as CTeam) },
  { key: 'seriea', name: 'Serie A', sub: 'Serie A Enilive', color: '#0a5eb0', teams: [
    ['Inter', 4.5, '#0068a8'], ['AC Milan', 4.5, '#fb090b'], ['Juventus', 4.5, '#111'], ['Napoli', 4.5, '#12a0d7'], ['Roma', 4, '#8e1f2f'], ['Lazio', 4, '#87d8f7'],
    ['Atalanta', 4, '#1e71b8'], ['Fiorentina', 3.5, '#5b2a86'], ['Bologna', 3.5, '#1a2f5a'], ['Torino', 3, '#8b1a1a'], ['Parma', 3, '#f5c518'], ['Genoa', 3, '#a41e22'],
  ].map(([name, stars, color]) => ({ name, stars, color }) as CTeam) },
  { key: 'ligue1', name: 'Ligue 1', sub: 'Ligue 1 McDonald’s', color: '#0b2a63', teams: [
    ['Paris SG', 5, '#004170'], ['Marseille', 4, '#2faee0'], ['Lyon', 4, '#1b3a8c'], ['Monaco', 4, '#e30613'], ['Lille', 4, '#c8102e'], ['Nice', 3.5, '#c3002f'],
    ['Lens', 3.5, '#f5c518'], ['Rennes', 3.5, '#c8102e'], ['Nantes', 3, '#f5d000'], ['Strasbourg', 3, '#0a5eb0'], ['Reims', 3, '#d71920'], ['Brest', 3, '#d71920'],
  ].map(([name, stars, color]) => ({ name, stars, color }) as CTeam) },
  { key: 'portugal', name: 'Liga Portugal', sub: 'Liga Portugal', color: '#0a7a5a', teams: [
    ['S. Benfica', 4.5, '#e30613'], ['FC Porto', 4.5, '#003a8c'], ['Sporting CP', 4.5, '#00833e'], ['SC Braga', 4, '#d71920'], ['Vitória SC', 3, '#111'], ['Famalicão', 3, '#1a3d8c'],
    ['Gil Vicente', 2.5, '#d71920'], ['Estoril', 2.5, '#f5c518'], ['Rio Ave', 2.5, '#0a8a3a'], ['Boavista', 2.5, '#111'], ['Moreirense', 2.5, '#0a6a3a'], ['Arouca', 2, '#f5c518'],
  ].map(([name, stars, color]) => ({ name, stars, color }) as CTeam) },
  { key: 'eredivisie', name: 'Eredivisie', sub: 'Eredivisie', color: '#d4141c', teams: [
    ['Ajax', 4, '#d2122e'], ['Feyenoord', 4, '#e30613'], ['PSV', 4, '#e30613'], ['AZ', 3.5, '#d2122e'], ['FC Twente', 3.5, '#d71920'], ['FC Utrecht', 3, '#d71920'],
    ['Fortuna Sittard', 2.5, '#0a8a3a'], ['SC Cambuur', 2, '#f5d000'], ['ADO Den Haag', 2, '#0a8a3a'], ['Heerenveen', 3, '#0a5eb0'], ['Go Ahead Eagles', 2.5, '#d71920'], ['NEC', 3, '#d71920'],
  ].map(([name, stars, color]) => ({ name, stars, color }) as CTeam) },
];
type ClassicPick = { kind: 'intl'; id: string; name: string; stars: number };

function SelectClassicTeam({ onBack, onSelect, current }: { onBack: () => void; onSelect: (p: ClassicPick) => void; current?: ClassicPick | null }) {
  const lgs = useMemo(() => [
    { key: 'intl', name: 'National teams', sub: 'National teams', color: '#f5c518' },
  ], []);
  const [li, setLi] = useState(0);
  const [pick, setPick] = useState<ClassicPick | null>(current || null);
  const lg = lgs[li];
  const intl = useMemo(() => { const arr = [...WC_TEAMS].sort((a, b) => b.ovr - a.ovr); const n = Math.max(1, arr.length - 1); return arr.map((t, i) => ({ id: t.id, name: t.name, stars: Math.round((5 - 4 * (i / n)) * 2) / 2 })); }, []);
  return (
    <div className="absolute inset-0 z-[90]" style={{ background: 'linear-gradient(135deg,#1c1c1f 0%,#09242c 60%,#0a1f3a 100%)', ...FONT }}>
      <TopBar title="SELECT NATIONAL TEAM" onBack={onBack} />
      {/* levý sloupec: ligy */}
      <div className="absolute left-[max(3vh,env(safe-area-inset-left))] top-[14vh] bottom-[12vh] w-[40%] flex flex-col items-center justify-center">
        <div className="flex flex-col items-center gap-[1vh] w-full">
          {[-1, 0, 1].map(d => {
            const idx = li + d; if (idx < 0 || idx >= lgs.length) return <div key={d} className="h-[12vh]" />;
            const l = lgs[idx];
            return (
              <button key={l.key} onClick={() => { uiPick(); setLi(idx); }} className="flex flex-col items-center transition" style={{ opacity: d === 0 ? 1 : 0.35, transform: `scale(${d === 0 ? 1 : 0.7})` }}>
                <span className="flex items-center justify-center w-[17vh] h-[15vh] rounded-[1vh] font-black text-white text-[3vh] text-center leading-tight px-2" style={{ background: l.key === 'intl' ? 'radial-gradient(circle,#1b4d8a,#0a2a55)' : l.color }}>{l.key === 'intl' ? '🌍' : l.name.split(' ').map(w => w[0]).join('')}</span>
                <span className="mt-[0.6vh] fc-title text-[4vh] text-white leading-none">{l.name.toUpperCase()}</span>
                {d === 0 && <span className="text-[2.2vh] text-white/55">{l.sub}</span>}
              </button>
            );
          })}
        </div>
        <div className="absolute left-0 top-1/2 -translate-y-1/2 text-white/75 text-[2.2vh]">{li + 1}/{lgs.length}</div>
      </div>
      {/* pravý grid týmů */}
      <div className="absolute right-[max(4vh,env(safe-area-inset-right))] top-[12vh] bottom-[12vh] w-[50%] overflow-y-auto" style={{ scrollbarWidth: 'none' }}>
        <div className="grid grid-cols-3 gap-[1vh]">
          {intl.map(t => {
              const sel = pick?.kind === 'intl' && pick.id === t.id;
              return (
                <button key={t.id} onClick={() => { uiPick(); setPick({ kind: 'intl', id: t.id, name: t.name, stars: t.stars }); }} className={cn('flex flex-col items-center py-[1.6vh] bg-[#0b1a22] border-[0.3vh]', sel ? 'border-[#1dff9a]' : 'border-transparent')}>
                  <div className="flex items-center gap-[1vh]"><img src={flagUrl(t.id)} alt="" className="w-[8vh] h-[5.4vh] object-cover rounded-sm" /><NationalKit id={t.id} compact showShorts={false} className="w-[7vh] h-[7vh]" /></div>
                  <span className="mt-[0.8vh] text-[2vh] text-white/90 truncate max-w-full px-1">{t.name}</span><Stars n={t.stars} size="2.3vh" />
                </button>
              );
            })}
        </div>
      </div>
      <div className="absolute right-[max(4vh,env(safe-area-inset-right))] bottom-[2.4vh]">
        <GreenBtn className="w-[34vh]" disabled={!pick} onClick={() => pick && onSelect(pick)}>SELECT</GreenBtn>
      </div>
    </div>
  );
}

/* ───────────── H2H: divize ───────────── */
const TIERS: { n: string; roman: string[]; color: string }[] = [
  { n: 'AMATEUR', roman: ['V', 'IV', 'III', 'II', 'I'], color: '#c98a55' },
  { n: 'SEMI PRO', roman: ['V', 'IV', 'III', 'II', 'I'], color: '#c4ccd6' },
  { n: 'PRO', roman: ['V', 'IV', 'III', 'II', 'I'], color: '#e3b341' },
  { n: 'WORLD CLASS', roman: ['V', 'IV', 'III', 'II', 'I'], color: '#4ad8ff' },
  { n: 'ELITE', roman: ['V', 'IV', 'III', 'II', 'I'], color: '#b06cff' },
];
const DIVS = TIERS.flatMap(t => t.roman.map(r => ({ name: `${t.n} ${r}`, roman: r, color: t.color })));
const WINS_PER_DIV = 8;
export const h2hSummary = () => { const st = loadH2H(); return { ...st, divName: DIVS[Math.min(st.div, DIVS.length - 1)].name }; };
const H2H_KEY = 'fc_h2h_v1';
type H2HState = { div: number; wins: number; played: number; totalWins: number };
const loadH2H = (): H2HState => { try { return { div: 0, wins: 0, played: 0, totalWins: 0, ...JSON.parse(localStorage.getItem(H2H_KEY) || '{}') }; } catch { return { div: 0, wins: 0, played: 0, totalWins: 0 }; } };
const BOT_TAGS_EXTRA = ['Vojta_9', 'KingMarek', 'Dominik.FC', 'PetrCZ_7', 'Lukas_Strike', 'Honza2005', 'Mati_GK', 'Sniper_Ondra', 'FilipT', 'Dan_Wolf', 'Radek88', 'Kryštof_10', 'TomasPro', 'MaxPower', 'Jirka_CF', 'Pepa.Gol'];
const BOT_TAGS = ['xKaiser', 'LucasFC', 'PedroGol', 'Maverick9', 'NovaStriker', 'ElTigre', 'Bomber07', 'FifoCZ', 'JanKing', 'RapidRay', 'MilanoX', 'Tonda_21', 'ZidaneJr', 'ShadowCAM', 'GoalHunter', 'Kuba_10', 'DarkWing', 'SpeedyG', 'ProMessi', 'ViktorSK', 'Ronin88', 'AdamPlay'];
const BOT_FLAGS = ['cz', 'sk', 'de', 'es', 'fr', 'it', 'br', 'ar', 'pt', 'nl', 'gb', 'pl', 'hr', 'be', 'at'];
const pickBot = (ovr: number) => ({ name: BOT_TAGS[Math.floor(Math.random() * BOT_TAGS.length)] + (Math.random() < 0.4 ? String(Math.floor(Math.random() * 99)) : ''), flag: BOT_FLAGS[Math.floor(Math.random() * BOT_FLAGS.length)], ovr: Math.max(1, Math.round(ovr) + Math.floor(Math.random() * 7) - 3), level: 8 + Math.floor(Math.random() * 40) });

type StartFn = (config: Match3DEngineConfig, onComplete: (r: Match3DResult) => void | Promise<void>) => void;
type CommonProps = { user: { id: string; displayName?: string }; playerData: PlayerData; gameConfig: GameConfig; squadOvr: number; onClose: () => void; coins: number };

export function H2HRivals({ database, user, playerData, gameConfig, squadOvr, onClose, coins, onStart, awardCoins, onChallenge, openSquad, openLocker, awardCard }: CommonProps & { awardCard?: (id: string) => void; onStart: StartFn; awardCoins: (n: number, extra?: { power?: number; rankPoints?: number }) => void; onChallenge?: (f: any) => void | Promise<void>; openSquad?: () => void; openLocker?: (tab: 'kit' | 'ball' | 'boots' | 'number') => void; database?: any }) {
  const [st, setSt] = useState<H2HState>(() => (typeof window === 'undefined' ? { div: 0, wins: 0, played: 0, totalWins: 0 } : loadH2H()));
  const [phase, setPhase] = useState<'home' | 'search' | 'found' | 'vs'>('home');
  const [boxOpen, setBoxOpen] = useState(false);
  const [ranked, setRanked] = useState(true);
  const [bot, setBot] = useState(() => pickBot(squadOvr));
  const [dots, setDots] = useState(0);
  const timers = useRef<number[]>([]);
  const save = (n: H2HState) => { setSt(n); try { localStorage.setItem(H2H_KEY, JSON.stringify(n)); } catch {} };
  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);
  useEffect(() => { if (phase !== 'search') return; const i = setInterval(() => setDots(d => (d + 1) % 4), 380); return () => clearInterval(i); }, [phase]);
  const div = DIVS[Math.min(st.div, DIVS.length - 1)];
  const tier = TIERS.find(t => div.name.startsWith(t.n))!;
  const stars = Math.min(3, Math.floor((st.wins / WINS_PER_DIV) * 3));
  const squadOk = (playerData.squad || []).filter(Boolean).length >= 6;
  const formation = playerData.formation || '4-3-3';
  // tikání každou minutu: skóre i online stav botů se průběžně mění
  const [tick, setTick] = useState(0);
  useEffect(() => { const i = setInterval(() => setTick(t => t + 1), 60000); return () => clearInterval(i); }, []);
  const lbRows = useMemo(() => {
    const now = Date.now();
    const WEEK = 604800000;
    const week = Math.floor(now / WEEK);
    // pondělí 0:00 UTC jako začátek týdne (epoch je čtvrtek, posun o 3 dny)
    const frac = Math.min(1, ((now + 3 * 86400000) % WEEK) / WEEK);
    const hash = (str: string) => { let h = 7; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return h; };
    const SLOT = 15 * 60000;
    // pravděpodobnost, že je bot v daný čas online (večer víc, v noci skoro nikdo)
    const pOnline = (t: number, n: string) => {
      const hr = new Date(t).getHours(); const type = hash(n) % 3; // 0 = večerní hráč, 1 = odpolední, 2 = noční sova
      const base = hr >= 17 && hr <= 22 ? 0.42 : hr >= 12 && hr <= 16 ? 0.25 : hr >= 7 && hr <= 11 ? 0.1 : 0.05;
      return Math.min(0.75, base * (type === 0 && hr >= 17 ? 1.5 : 1) * (type === 1 && hr >= 12 && hr <= 16 ? 1.8 : 1) * (type === 2 && (hr >= 22 || hr <= 2) ? 5 : 1));
    };
    const isOn = (t: number, n: string) => (hash(n + ':' + Math.floor(t / SLOT)) % 1000) / 1000 < pOnline(t, n);
    const names = [...BOT_TAGS.slice(0, 22), ...BOT_TAGS_EXTRA];
    const bots = names.map(n => {
      const h = hash(n + week);
      const base = 150 + (h % 1250);               // cíl na konci týdne
      const grow = 0.12 + 0.88 * Math.pow(frac, 0.9); // postupný růst během týdne
      const pts = Math.max(0, Math.round((base * grow) / 25) * 25);
      const online = isOn(now, n);
      let lastMin = 0;
      if (!online) { let k = 1; while (k < 96 && !isOn(now - k * SLOT, n)) k++; lastMin = k >= 96 ? 24 * 60 : k * 15; }
      return { name: n, pts, me: false, online, lastMin };
    });
    const me = { name: user.displayName || 'You', pts: st.totalWins * 25, me: true, online: true, lastMin: 0 };
    return [...bots, me].sort((a, b) => b.pts - a.pts).slice(0, 30);
  }, [st.totalWins, user.displayName, tick]);
  const ago = (m: number) => (m >= 1440 ? '1d ago' : m >= 60 ? `${Math.floor(m / 60)}h ago` : `${m}m ago`);
  const myRank = lbRows.findIndex(r => r.me);
  const lbReward = (i: number) => (i === 0 ? '💰1000' : i === 1 ? '💰600' : i === 2 ? '💰400' : i < 10 ? '💰150' : '💰50');
  const weekKey = 'fc_h2h_claim_' + Math.floor(Date.now() / 604800000);
  const [claimed, setClaimed] = useState(() => { try { return typeof window !== 'undefined' && !!localStorage.getItem(weekKey); } catch { return false; } });
  const claimWeekly = () => { if (claimed) return; const v = [1000, 600, 400][myRank] ?? (myRank < 10 ? 150 : 50); awardCoins(v, { power: 15, rankPoints: myRank < 3 ? 1 : 0 }); try { localStorage.setItem(weekKey, '1'); } catch {} setClaimed(true); uiSuccess(); };
  const cancelled = useRef(false);
  const inQueue = useRef(false);
  const cleanupQueue = () => { if (inQueue.current && database) { inQueue.current = false; leaveQueue(database, user.id); } };
  useEffect(() => () => { cancelled.current = true; if (inQueue.current && database) leaveQueue(database, user.id); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };

  const play = (rk: boolean) => {
    if (!squadOk) { uiError(); alert('Pro zápas potřebuješ aspoň 6 hráčů v sestavě.'); return; }
    uiOpen(); setRanked(rk); setBot(pickBot(squadOvr)); setPhase('search');
    cancelled.current = false;
    // 1) zkus najít skutečného hráče ve frontě (RTDB), 2) po ~9 s přejdi na bota, který se tváří jako člověk
    const botFallback = () => { if (cancelled.current) return; cleanupQueue(); uiSuccess(); setPhase('found'); };
    const online = !!database && isRealtimeDbConfigured() && !!onChallenge && squadOk;
    if (!online) { later(botFallback, 1400 + Math.random() * 1400); return; }
    const me = { id: user.id, displayName: user.displayName || 'Player' };
    joinQueue(database, me).catch(() => {});
    inQueue.current = true;
    let tries = 0;
    const poll = async () => {
      if (cancelled.current) return;
      tries++;
      const partner = await findQueuePartner(database, me.id);
      if (cancelled.current) return;
      if (partner) {
        cleanupQueue();
        // deterministicky: hráč s menším ID vyzývá, druhý čeká na auto-přijetí výzvy
        if (me.id < partner.id) {
          uiSuccess(); setBot(b => ({ ...b, name: partner.displayName }));
          try { await onChallenge!({ id: partner.id, email: '', displayName: partner.displayName, isAdmin: false }); } catch {}
          setPhase('home'); onClose();
        } else {
          (window as any).__fcMmPartner = partner.id;
          uiSuccess(); setBot(b => ({ ...b, name: partner.displayName }));
          later(() => { (window as any).__fcMmPartner = null; if (!cancelled.current) botFallback(); }, 10000);
        }
        return;
      }
      if (tries >= 5) { botFallback(); return; }
      later(poll, 800);
    };
    later(poll, 400);
  };
  useEffect(() => {
    if (phase === 'found') later(() => setPhase('vs'), 900);
    if (phase === 'vs') later(() => start(), 2200);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);
  const start = () => {
    try {
      const config = buildMatch3DConfig(playerData, gameConfig, { name: bot.name, rating: bot.ovr }, user.displayName);
      onStart(config, (res: Match3DResult) => {
        const win = res.homeGoals > res.awayGoals;
        const cur = loadH2H();
        const next: H2HState = { ...cur, played: cur.played + (ranked ? 1 : 0) };
        if (ranked) {
          if (win) {
            next.totalWins = cur.totalWins + 1; next.wins = cur.wins + 1;
            const promoted = next.wins >= WINS_PER_DIV && next.div < DIVS.length - 1;
            if (promoted) { next.div = cur.div + 1; next.wins = 0; }
            awardCoins(150, { power: 8, rankPoints: promoted ? 1 : 0 });
          } else awardCoins(0, { power: 2 });
        } else if (win) awardCoins(40, { power: 3 });
        try { localStorage.setItem(H2H_KEY, JSON.stringify(next)); } catch {}
        setSt(next);
      });
      setPhase('home');
    } catch (e) { console.error('H2H start', e); setPhase('home'); }
  };
  const best = (() => { const c = gameConfig.cards?.[(playerData.squad || []).find(Boolean) as string]; return c; })();

  return (
    <div className="absolute inset-0 z-[70] overflow-hidden" style={{ background: '#05060f', ...FONT }}>
      <div className="absolute inset-0" style={{ background: 'linear-gradient(115deg,#0a0a1c 0%,#16103a 40%,#2a0f4a 60%,#0a1a3a 100%)' }} />
      <div className="absolute inset-0 opacity-70" style={{ background: 'linear-gradient(120deg,transparent 30%,rgba(255,60,90,.35) 31%,transparent 33%),linear-gradient(60deg,transparent 60%,rgba(255,170,30,.35) 61%,transparent 64%)' }} />
      <div className="absolute right-[-2vh] top-[18vh] fc-title text-[26vh] leading-none text-white/10 italic select-none">H2H</div>
      {/* tvůj hráč uprostřed */}
      <PlayerModel3D juggle cosmetics={playerData.cosmetics} seed={user?.id || 'me'} yaw={1.0} spin={false} className="absolute left-1/2 -translate-x-1/2 bottom-[7vh] h-[80vh] w-[96vh] pointer-events-none" />
      {boxOpen && <RewardsBox user={user} playerData={playerData} wins={st.totalWins} ovr={squadOvr} cards={Object.values(gameConfig.cards || {})} onClose={() => setBoxOpen(false)} onGrant={awardCoins} onGrantCard={awardCard} />}
      <TopBar title="HEAD TO HEAD" onBack={onClose} right={<Coins n={coins} />} />
      {/* levý panel: jediné tlačítko Rewards (otevře týdenní odměny) */}
      <button onClick={() => { hapticLight(); setBoxOpen(true); }} className="absolute left-[max(3vh,env(safe-area-inset-left))] top-[14vh] z-10 h-[8vh] w-[24vh] border-l-[0.8vh] border-[#1dff9a] flex items-center gap-[1.4vh] px-[2vh] text-left active:scale-[0.98] bg-[#0a1f2b]/90" style={{ clipPath: 'polygon(0 0,100% 0,94% 100%,0 100%)' }}>
        <Trophy style={{ width: '3.6vh', height: '3.6vh' }} className="text-[#1dff9a]" />
        <span className="text-white fc-head text-[2.4vh] leading-tight">ODMĚNY</span>
      </button>
      {/* pravý panel: žebříček hráčů + botů s odměnami */}
      <Panel className="absolute right-[max(3vh,env(safe-area-inset-right))] top-[14vh] w-[44vh] p-[1.4vh] z-10 flex flex-col" style={{ maxHeight: '66vh' }}>
        <div className="flex items-center justify-between mb-[1vh]">
          <div className="fc-title text-[3.4vh] text-white leading-none">LEADERBOARD</div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto space-y-[0.5vh] pr-[0.4vh]">
          {lbRows.map((r, i) => (
            <div key={r.name + i} className={'flex items-center gap-[1vh] h-[5.2vh] px-[1vh] rounded-[0.6vh] ' + (r.me ? 'bg-[#19e08a]/25 border border-[#19e08a]' : 'bg-black/40')}>
              <span className={'w-[3.4vh] text-center fc-title text-[2.4vh] ' + (i < 3 ? 'text-[#ffe27a]' : 'text-white/70')}>{i + 1}</span>
              <span className="flex-1 min-w-0 flex items-center gap-[0.8vh]">
                <span className={'shrink-0 w-[1.2vh] h-[1.2vh] rounded-full ' + (r.online ? 'bg-[#19e08a] shadow-[0_0_0.8vh_#19e08a]' : 'bg-white/25')} />
                <span className="min-w-0 flex flex-col leading-tight"><span className="truncate text-white text-[2.1vh] font-semibold">{r.name}</span>{!r.me && <span className={'text-[1.4vh] ' + (r.online ? 'text-[#19e08a]' : 'text-white/40')}>{r.online ? 'Online' : ago(r.lastMin)}</span>}</span>
              </span>
              <span className="text-white/80 text-[2vh] font-bold tabular-nums">{r.pts}</span>
              <span className="w-[8vh] text-right text-[#ffc83d] text-[1.8vh] font-bold">{lbReward(i)}</span>
            </div>
          ))}
        </div>
        <button onClick={claimWeekly} disabled={claimed} className={'mt-[1vh] h-[5.6vh] rounded-[0.6vh] fc-head text-[2.4vh] ' + (claimed ? 'bg-white/10 text-white/40' : 'bg-[#19e08a] text-black')}>{claimed ? 'CLAIMED THIS WEEK' : `CLAIM WEEKLY REWARD · ${lbReward(Math.max(0, myRank))}`}</button>
        <div className="text-white/45 text-[1.5vh] mt-[0.5vh] text-center">Ranked wins only · PLAY UNRANKED does not change the leaderboard</div>
      </Panel>
      {/* dolní lišta */}
      <div className="absolute left-0 right-0 bottom-0 z-20 h-[12vh] flex items-center px-[max(3vh,env(safe-area-inset-left))] gap-[2vh] bg-gradient-to-t from-black/85 to-transparent">
        <button onClick={() => { hapticLight(); openSquad?.(); }} className="h-[7vh] px-[2.4vh] rounded-full bg-[#0a1636] border border-white/25 text-white text-[2.4vh] font-semibold flex items-center gap-[1.4vh]">{formation.replace(/-/g, '-')} attack<span className="font-bold ml-[1vh]">{squadOvr}</span><span className="text-[1.8vh]">▲</span></button>
        <div className="ml-auto flex gap-[2vh]">
          <DarkBtn className="w-[36vh]" onClick={() => play(false)}>PLAY UNRANKED</DarkBtn>
          <GreenBtn className="w-[36vh]" onClick={() => play(true)}>PLAY</GreenBtn>
        </div>
      </div>

      {/* hledání soupeře / VS */}
      {phase !== 'home' && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 z-[80] flex flex-col items-center justify-center" style={{ background: 'radial-gradient(circle at 50% 40%,#0b2c3d 0%,#04101a 70%)' }}>
          {phase === 'search' && (
            <>
              <div className="relative w-[20vh] h-[20vh] rounded-full border-[0.5vh] border-[#2fe0c4]/30 flex items-center justify-center">
                <span className="absolute inset-0 rounded-full border-[0.5vh] border-transparent border-t-[#1dff9a] animate-spin" />
                <FcIcon name="soccer-ball" className="w-[9vh] h-[9vh] text-white/90" />
              </div>
              <div className="mt-[3vh] fc-title text-[4.4vh] text-white">SEARCHING FOR OPPONENT{'.'.repeat(dots)}</div>
              <div className="mt-[0.8vh] text-white/55 text-[2.2vh]">{ranked ? 'RANKED' : 'UNRANKED'}</div>
              <DarkBtn className="mt-[4vh] w-[30vh]" onClick={() => { cancelled.current = true; (window as any).__fcMmPartner = null; cleanupQueue(); timers.current.forEach(clearTimeout); timers.current = []; setPhase('home'); }}>CANCEL</DarkBtn>
            </>
          )}
          {(phase === 'found' || phase === 'vs') && (
            <div className="w-full flex items-center justify-center gap-[6vh]">
              <motion.div initial={{ x: -120, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 120, damping: 16 }} className="flex flex-col items-center">
                <img src={(playerData as any).profile?.teamLogoUrl || crestDataUrl((playerData as any).cosmetics || {})} alt="" className="w-[22vh] h-[22vh] drop-shadow-xl" />
                <div className="mt-[1.4vh] fc-title text-[4vh] text-white">{(((playerData as any).clubName) || 'FC Bažanti Bažantnice').toUpperCase()}</div>
              </motion.div>
              <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.35, type: 'spring' }} className="fc-title text-[14vh] italic text-white leading-none" style={{ textShadow: '0 0 4vh #19e3d0' }}>VS</motion.div>
              <motion.div initial={{ x: 120, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 120, damping: 16 }} className="flex flex-col items-center">
                <img src={botCrestDataUrl(bot.name)} alt="" className="w-[22vh] h-[22vh] drop-shadow-xl" />
                <div className="mt-[1.4vh] fc-title text-[4vh] text-white flex items-center gap-[1.2vh]"><img src={flagUrl(bot.flag)} alt="" className="h-[3.6vh] w-[5.4vh] object-cover rounded-sm" />{bot.name.toUpperCase()}</div>
              </motion.div>
            </div>
          )}
          {phase === 'vs' && <div className="absolute bottom-[6vh] text-white/70 text-[2.4vh] tracking-widest">MATCH STARTING…</div>}
        </motion.div>
      )}
    </div>
  );
}

/* ───────────── QUICK MATCH (zápas s kamarádem) ───────────── */
const newCode = () => String(Math.floor(100000 + Math.random() * 900000));
const LOBBY_SECONDS = 600;


function ModeIcon({ kind, size = '16vh' }: { kind: 'match' | 'penalty' | 'head'; size?: string }) {
  const g = <defs><linearGradient id={'mi-' + kind} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1dff9a" /><stop offset="1" stopColor="#19b8e3" /></linearGradient></defs>;
  const st = { stroke: `url(#mi-${kind})`, strokeWidth: 3.2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg viewBox="0 0 120 120" style={{ width: size, height: size }}>
      {g}
      {kind === 'match' && <>
        <path d="M10 92 L10 60 Q10 44 24 44 Q38 44 38 60 L38 92" {...st} /><circle cx="24" cy="28" r="10" {...st} />
        <path d="M110 92 L110 60 Q110 44 96 44 Q82 44 82 60 L82 92" {...st} /><circle cx="96" cy="28" r="10" {...st} />
        <path d="M66 24 L52 58 L62 58 L54 96 L72 50 L61 50 Z" fill={`url(#mi-${kind})`} />
      </>}
      {kind === 'penalty' && <>
        <path d="M14 84 L14 30 L106 30 L106 84" {...st} />
        {[30, 46, 62, 78, 94].map(x => <path key={x} d={`M${x} 30 L${x} 84`} {...st} strokeWidth={1.2} opacity={0.45} />)}
        {[44, 58, 72].map(y => <path key={y} d={`M14 ${y} L106 ${y}`} {...st} strokeWidth={1.2} opacity={0.45} />)}
        <circle cx="60" cy="100" r="9" {...st} /><circle cx="60" cy="100" r="2.6" fill={`url(#mi-${kind})`} />
        <path d="M60 90 Q74 70 84 48" {...st} strokeDasharray="2 7" />
      </>}
      {kind === 'head' && <>
        <path d="M30 108 L30 82 Q30 62 50 62 L58 62 Q76 62 76 82 L76 108" {...st} />
        <path d="M44 62 Q40 40 56 34 Q76 30 80 50 L90 54 L80 60" {...st} />
        <circle cx="86" cy="18" r="11" {...st} /><path d="M86 11 L90 17 L87 24 L82 24 L80 17 Z" fill={`url(#mi-${kind})`} />
      </>}
    </svg>
  );
}

export function QuickMatch({ user, playerData, gameConfig, squadOvr, onClose, coins, firestore, onChallenge: onMatchChallenge, onHeadChallenge, onPenaltyChallenge }: CommonProps & { firestore: any; onChallenge?: (f: any) => void | Promise<void>; onHeadChallenge?: (f: any) => void | Promise<void>; onPenaltyChallenge?: (f: any) => void | Promise<void> }) {
  const [gameMode, setGameMode] = useState<'match' | 'penalty' | 'head'>('match');
  const MODE_LABEL = { match: 'HEAD TO HEAD', penalty: 'PENALTY SHOOTOUT', head: 'HEAD BATTLE' } as const;
  const onChallenge = gameMode === 'penalty' ? onPenaltyChallenge : gameMode === 'head' ? onHeadChallenge : onMatchChallenge;
  const [view, setView] = useState<'home' | 'lobby'>('home');
  const [teamMode, setTeamMode] = useState<'my' | 'classic'>('my');
  const extra = true, pen = true; // prodloužení i penalty jsou v každém zápase automaticky
  const [joinId, setJoinId] = useState('');
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState('');
  const [secs, setSecs] = useState(LOBBY_SECONDS);
  const [pick, setPick] = useState<ClassicPick | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [friends, setFriends] = useState<{ id: string; displayName: string; ovr?: number }[] | null>(null);
  const [toast, setToast] = useState('');
  const [guest, setGuest] = useState<{ id: string; name: string } | null>(null);
  const [waitingHost, setWaitingHost] = useState('');
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 1800); };

  // odpočet lobby
  useEffect(() => {
    if (view !== 'lobby') return;
    const i = setInterval(() => setSecs(s => { if (s <= 1) { clearInterval(i); cancelLobby(); return 0; } return s - 1; }), 1000);
    return () => clearInterval(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  // host: čekej na připojení soupeře do lobby
  useEffect(() => {
    if (view !== 'lobby' || !code || !firestore) return;
    const un = onSnapshot(doc(firestore, 'quickMatches', code), snap => {
      const d: any = snap.data();
      if (d?.guestId) { if (!guest) uiSuccess(); setGuest({ id: d.guestId, name: d.guestName || 'Hráč' }); } else setGuest(null);
    }, () => {});
    return () => un();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, code, firestore]);
  const startMatch = async () => {
    if (!guest || !onChallenge) return;
    try { await onChallenge({ id: guest.id, email: '', displayName: guest.name, isAdmin: false }); onClose(); } catch { flash('Spuštění se nezdařilo'); uiError(); }
  };
  const cancelLobby = async () => {
    try { if (code && firestore) await deleteDoc(doc(firestore, 'quickMatches', code)); } catch {}
    setView('home'); setSecs(LOBBY_SECONDS); setCode('');
  };
  const create = async (m: 'match' | 'penalty' | 'head' = gameMode) => {
    const c = newCode();
    setCode(c); setSecs(LOBBY_SECONDS); setView('lobby'); uiOpen();
    try { if (firestore) await setDoc(doc(firestore, 'quickMatches', c), { hostId: user.id, hostName: user.displayName || 'Player', mode: m, teamMode, extra, pen, createdAt: serverTimestamp() }); } catch (e) { console.error('quickMatch create', e); }
  };
  const join = async () => {
    const id = joinId.trim(); if (!id || !onChallenge) return;
    setJoining(true);
    try {
      // Match ID = 6místný kód lobby; kvůli zpětné kompatibilitě projde i ID uživatele.
      let hostId = id, hostName = 'Hráč';
      const q = await getDoc(doc(firestore, 'quickMatches', id));
      if (q.exists()) { const d: any = q.data(); hostId = d.hostId; hostName = d.hostName || hostName; }
      else if (/^\d{6}$/.test(id)) { flash('Match s tímto ID neexistuje'); uiError(); return; }
      if (hostId === user.id) { flash('To je tvoje vlastní ID'); uiError(); return; }
      // připoj se do lobby; hostitel zápas odstartuje a výzva se u mě přijme automaticky
      await setDoc(doc(firestore, 'quickMatches', id), { guestId: user.id, guestName: user.displayName || 'Hráč' }, { merge: true });
      (window as any).__fcMmPartner = hostId;
      setWaitingHost(hostName);
      setTimeout(() => { (window as any).__fcMmPartner = null; setWaitingHost(''); }, 10 * 60 * 1000);
    } catch { flash('Připojení se nezdařilo'); uiError(); } finally { setJoining(false); }
  };
  const loadFriends = async () => {
    setFriendsOpen(true);
    if (friends) return;
    try {
      const ids = playerData.friendIds || [];
      const docs = await Promise.all(ids.map(id => getDoc(doc(firestore, 'users', id))));
      setFriends(docs.filter(d => d.exists()).map(d => { const x: any = d.data(); return { id: d.id, displayName: x?.profile?.displayName || 'Hráč', ovr: x?.stats?.level }; }));
    } catch { setFriends([]); }
  };
  const share = async () => {
    const text = `Pojď si zahrát Friend Match! Match ID: ${code}`;
    try { if (navigator.share) { await navigator.share({ text }); return; } await navigator.clipboard.writeText(text); flash('Zkopírováno'); } catch { flash('Sdílení se nezdařilo'); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(code); flash('Match ID copied.'); } catch { flash(code); } };
  const mmss = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
  const Toggle = ({ on, set }: { on: boolean; set: (v: boolean) => void }) => (
    <button onClick={() => { hapticLight(); set(!on); }} className={cn('w-[7vh] h-[3.6vh] rounded-full relative transition', on ? 'bg-[#1dff9a]' : 'bg-[#333]')}><span className={cn('absolute top-[0.4vh] w-[2.8vh] h-[2.8vh] rounded-full bg-[#111] border border-white/40 transition-all', on ? 'left-[3.8vh]' : 'left-[0.4vh]')} /></button>
  );

  return (
    <div className="absolute inset-0 z-[70] overflow-hidden" style={{ background: BG, ...FONT }}>
      <div className="absolute inset-0 opacity-60" style={{ background: 'linear-gradient(115deg,transparent 40%,rgba(25,230,200,.12) 41%,transparent 48%),linear-gradient(60deg,transparent 55%,rgba(25,120,230,.14) 56%,transparent 66%)' }} />
      {view === 'home' && (
        <>
          <TopBar title="FRIEND MATCH" onBack={onClose} right={<Coins n={coins} />} />
          <div className="absolute inset-x-0 top-[13vh] bottom-0 flex flex-col items-center gap-[2.4vh]">
            {waitingHost && <div className="w-[min(82vw,110vh)] bg-[#0a2a2a] border border-[#1dff9a]/60 text-white text-[2.2vh] px-[2.4vh] py-[1.2vh] rounded">Připojeno k lobby hráče {waitingHost}. Čekej, až zápas odstartuje…</div>}
            {/* JOIN */}
            <Panel className="w-[min(82vw,110vh)] h-[11vh] flex items-center px-[2.4vh] gap-[2vh]">
              <span className="text-white font-extrabold text-[2.8vh]">JOIN</span>
              <input value={joinId} onChange={e => setJoinId(e.target.value)} placeholder="Match ID" className="flex-1 h-[6vh] rounded-full bg-black/60 border-[0.3vh] border-[#3a4a8a] px-[2.4vh] text-white text-[2.3vh] outline-none focus:border-[#1dff9a]" />
              <button disabled={!joinId.trim() || joining || !onChallenge} onClick={join} className="w-[20vh] h-[6vh] rounded-full font-bold text-[2.3vh] disabled:bg-[#2b2b2b] disabled:text-white/35 bg-[#1dff9a] text-black">{joining ? '…' : 'ENTER'}</button>
            </Panel>
            <div className="flex gap-[2.4vh] w-[min(82vw,110vh)] flex-1 pb-[4vh] min-h-0">
              {/* levý sloupec: výběr režimu */}
              <div className="w-[34%] flex flex-col gap-[1.4vh]">
                {([
                  { m: 'match', t: 'HEAD TO HEAD', d: 'Klasický zápas 1 na 1' },
                  { m: 'penalty', t: 'PENALTY SHOOTOUT', d: 'Rozstřel, střídáte role' },
                  { m: 'head', t: 'HEAD BATTLE', d: 'Souboj hlavičkářů o míč' },
                ] as const).map(o => (
                  <button key={o.m} onClick={() => { hapticLight(); setGameMode(o.m); }} className={cn('relative flex-1 min-h-0 text-left flex items-center gap-[1.6vh] px-[2vh] rounded-[1vh] border transition active:scale-[.98]', gameMode === o.m ? 'bg-[#0d2f3a] border-[#1dff9a]' : 'bg-[#06202b]/80 border-[#2fe0c4]/25')}>
                    <span className={cn('absolute left-0 top-[18%] bottom-[18%] w-[0.6vh] rounded-r', gameMode === o.m ? 'bg-[#1dff9a]' : 'bg-transparent')} />
                    <ModeIcon kind={o.m} size="7vh" />
                    <span className="min-w-0"><span className={cn('block font-extrabold text-[2.3vh] leading-tight', gameMode === o.m ? 'text-white' : 'text-white/70')}>{o.t}</span><span className="block text-white/50 text-[1.7vh] mt-[0.4vh]">{o.d}</span></span>
                  </button>
                ))}
              </div>
              {/* pravý sloupec: detail vybraného režimu */}
              <Panel className="flex-1 min-w-0 flex flex-col p-[2.4vh]">
                <div className="flex items-center justify-between">
                  <div className="text-white font-extrabold text-[3vh]">{MODE_LABEL[gameMode]}</div>
                  <div className="opacity-70"><ModeIcon kind={gameMode} size="9vh" /></div>
                </div>
                <div className="flex-1 flex flex-col justify-center">
                  {gameMode === 'match' ? (
                    <>
                      <div className="text-white/50 text-[1.8vh] tracking-[0.3vh] mb-[1.2vh]">TÝM</div>
                      <div className="grid grid-cols-2 gap-[1.6vh]">
                        {(['my', 'classic'] as const).map(m => (
                          <button key={m} onClick={() => { hapticLight(); setTeamMode(m); }} className={cn('h-[11vh] rounded-[1vh] border-[0.35vh] flex flex-col items-center justify-center gap-[0.6vh] transition active:scale-[.97]', teamMode === m ? 'border-[#1dff9a] bg-[#0d2f3a] text-white' : 'border-white/15 bg-black/30 text-white/55')}>
                            {m === 'my' ? <Users style={{ width: '3.6vh', height: '3.6vh' }} /> : <Globe style={{ width: '3.6vh', height: '3.6vh' }} />}
                            <span className="font-bold text-[2vh]">{m === 'my' ? 'MŮJ TÝM' : 'NÁRODNÍ TÝM'}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="text-white/70 text-[2.2vh] leading-snug">{gameMode === 'penalty' ? 'Rozstřel 1v1 — střídáte role střelec / brankář.' : 'Arkádový souboj hlavičkářů o míč.'}</div>
                  )}
                </div>
                <GreenBtn onClick={() => create(gameMode)}>CREATE MATCH</GreenBtn>
              </Panel>
            </div>
          </div>
        </>
      )}

      {view === 'lobby' && (
        <>
          <div className="absolute left-0 right-0 top-0 z-30 flex items-center px-[max(3vh,env(safe-area-inset-left))] pt-[1.6vh]">
            <div className="flex items-center gap-[1.4vh] bg-black/40 border border-white/15 px-[1.6vh] py-[0.8vh] rounded-[0.8vh] w-[44vh]"><span className="w-[5vh] h-[5vh] rounded-full bg-gradient-to-br from-yellow-300 to-amber-600 flex items-center justify-center text-black font-black text-[2.4vh]">{(user.displayName || 'P')[0].toUpperCase()}</span><span className="text-white text-[2.6vh] font-semibold truncate">{user.displayName || 'Player'}</span></div>
            <div className="mx-auto text-center"><div className="fc-title text-[5vh] italic text-white/35 leading-none">VS</div></div>
            <div className="w-[44vh] h-[7vh] bg-black/30 rounded-[0.8vh] flex items-center px-[2vh] text-[2.2vh]" style={{ color: guest ? '#fff' : 'rgba(255,255,255,.35)' }}>{guest ? guest.name : 'Waiting for opponent…'}</div>
          </div>
          {/* levá karta: tvůj tým */}
          <Panel className="absolute left-[max(4vh,env(safe-area-inset-left))] top-[11vh] bottom-[12vh] w-[44vh] flex flex-col items-center justify-center gap-[1.6vh]">
            {teamMode === 'my' || !pick ? (
              teamMode === 'my' ? (
                <><TierBadge ovr={squadOvr} className="w-[19vh] h-[19.7vh]" /><div className="text-white text-[2.6vh] font-semibold">{playerData.formation || '4-3-3'}</div><div className="text-white/60 text-[2.2vh]">MY TEAM · {squadOvr} OVR</div></>
              ) : (
                <><span className="w-[17vh] h-[17vh] rounded-full border-[0.5vh] border-[#e0b020] bg-[#d9a520]/80 flex items-center justify-center text-[#1a1200]"><Globe style={{ width: '10vh', height: '10vh' }} /></span><span className="text-white/60 text-[2.2vh]">International</span></>
              )
            ) : <><div className="flex items-center gap-[1.6vh]"><img src={flagUrl(pick.id)} alt="" className="w-[14vh] h-[9.4vh] object-cover rounded-sm" /><NationalKit id={pick.id} number="10" className="w-[13vh] h-[17.5vh] drop-shadow-xl" /></div><div className="text-white text-[2.6vh]">{pick.name}</div><Stars n={pick.stars} size="3.2vh" /></>}
            {teamMode === 'classic' && <DarkBtn className="w-[34vh] h-[6vh] text-[2.2vh]" onClick={() => setSelecting(true)}>SELECT A TEAM</DarkBtn>}
          </Panel>
          {/* střed: vstupenka s Match ID */}
          <div className="absolute left-1/2 -translate-x-1/2 top-[11vh] bottom-[12vh] w-[34vh] flex flex-col items-center justify-between">
            <div className="w-full text-center text-white/30"><div className="flex justify-center"><ModeIcon kind={gameMode} size="9vh" /></div><div className="fc-title text-[3vh] tracking-widest">{MODE_LABEL[gameMode]}</div></div>
            <div className="w-full" style={{ clipPath: 'polygon(0 6%,6% 0,94% 0,100% 6%,100% 94%,94% 100%,6% 100%,0 94%)', background: 'linear-gradient(160deg,#ffcf4a,#e8891c)', padding: '0.35vh' }}>
              <div className="px-[2vh] py-[2vh] text-center" style={{ clipPath: 'polygon(0 6%,6% 0,94% 0,100% 6%,100% 94%,94% 100%,6% 100%,0 94%)', background: '#0b0f1e' }}>
                <div className="text-[#ffcf4a] text-[1.7vh] tracking-[0.5vh] font-bold">MATCH ID</div>
                <div className="flex justify-center gap-[0.6vh] mt-[1vh]">{String(code).split('').map((ch, i) => <span key={i} className="w-[4.2vh] h-[5.6vh] rounded-[0.6vh] bg-white/10 border border-white/20 text-white font-black text-[3.2vh] flex items-center justify-center">{ch}</span>)}</div>
                <button onClick={copy} className="mt-[1.4vh] inline-flex items-center gap-[0.8vh] text-white/70 text-[1.9vh] underline underline-offset-4"><Copy style={{ width: '2.2vh', height: '2.2vh' }} />Copy code</button>
              </div>
            </div>
            <div className="w-full relative overflow-hidden rounded-[0.8vh] border border-white/20" style={{ aspectRatio: '1.9' }}>
              <img src={STADIUMS[(playerData as any).cosmetics?.stadiumIdx ?? 0]?.img || STADIUMS[0].img} alt="" className="absolute inset-0 w-full h-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
              <div className="absolute left-[1.2vh] right-[1.2vh] bottom-[0.8vh] flex items-center gap-[0.8vh] text-white text-[1.9vh] font-semibold"><Landmark style={{ width: '2.2vh', height: '2.2vh' }} />{STADIUMS[(playerData as any).cosmetics?.stadiumIdx ?? 0]?.name || STADIUMS[0].name}</div>
            </div>
          </div>
          {/* pravá karta: soupeř + pozvání */}
          <div className="absolute right-[max(4vh,env(safe-area-inset-right))] top-[11vh] bottom-[12vh] w-[44vh] flex flex-col items-stretch p-[2.4vh] gap-[1.6vh]" style={{ clipPath: 'polygon(0 0,100% 0,100% 100%,6% 100%,0 94%)', background: 'linear-gradient(200deg,#1a1f3a,#0b0f1e)', borderTop: '0.5vh solid #ffcf4a' }}>
            <div className="text-white/50 text-[1.8vh] tracking-[0.4vh]">OPPONENT</div>
            <div className="flex-1 flex flex-col items-center justify-center gap-[1.4vh]">
              <span className={cn('w-[15vh] h-[15vh] rounded-full flex items-center justify-center border-[0.5vh]', guest ? 'border-[#ffcf4a] bg-[#1b3b66] text-white font-black text-[7vh]' : 'border-dashed border-white/25 text-white/30')}>{guest ? (guest.name[0] || '?').toUpperCase() : <Users style={{ width: '7vh', height: '7vh' }} />}</span>
              <div className={cn('text-[2.4vh] font-semibold', guest ? 'text-white' : 'text-white/40')}>{guest ? guest.name : 'Waiting for opponent…'}</div>
            </div>
            <div className="w-full flex gap-[1.2vh]">
              <button onClick={() => { hapticLight(); loadFriends(); }} className="flex-1 h-[6.4vh] rounded-[0.8vh] bg-[#ffcf4a] text-[#1a1200] font-extrabold text-[2.1vh] flex items-center justify-center gap-[0.8vh] active:scale-[.97] transition"><Users style={{ width: '2.6vh', height: '2.6vh' }} />Invite friends</button>
              <button onClick={() => { hapticLight(); share(); }} className="w-[7vh] h-[6.4vh] rounded-[0.8vh] border-[0.3vh] border-white/35 text-white flex items-center justify-center active:scale-[.97] transition"><Share2 style={{ width: '2.8vh', height: '2.8vh' }} /></button>
            </div>
          </div>
          {/* spodní lišta */}
          <div className="absolute left-0 right-0 bottom-0 h-[11vh] flex items-center px-[max(3vh,env(safe-area-inset-left))] bg-gradient-to-t from-black/70 to-transparent">
            <button onClick={() => { hapticLight(); cancelLobby(); }} className="w-[30vh] h-[6.6vh] rounded-[0.8vh] border-[0.3vh] border-white/35 text-white font-bold text-[2.2vh] flex items-center justify-center gap-[1vh] active:scale-[.97] transition"><LogOut style={{ width: '2.6vh', height: '2.6vh' }} />Quit</button>
            <div className="mx-auto text-white text-[2.2vh] flex items-center gap-[1.2vh]"><Timer style={{ width: '2.6vh', height: '2.6vh' }} />Lobby closes in<b className="text-[#ffcf4a]">{mmss}</b></div>
            <button disabled={!guest} onClick={startMatch} className={cn("w-[30vh] h-[6.6vh] rounded-[0.8vh] font-extrabold text-[2.4vh] flex items-center justify-center gap-[1vh]", guest ? "bg-[#ffcf4a] text-[#1a1200]" : "bg-[#2b2b2b] text-white/35")}><Play style={{ width: '2.6vh', height: '2.6vh' }} />Start match</button>
          </div>
        </>
      )}

      {selecting && <SelectClassicTeam current={pick} onBack={() => setSelecting(false)} onSelect={p => { setPick(p); setSelecting(false); }} />}

      {friendsOpen && (
        <div className="absolute inset-0 z-[95] bg-black/60 flex items-center justify-center">
          <div className="w-[min(86vw,120vh)] h-[78vh] rounded-[1vh] border border-[#2fe0c4]/60 bg-[#071a24] flex flex-col overflow-hidden">
            <div className="flex items-center gap-[2vh] px-[2vh] py-[1.2vh] bg-black/40 text-white/80 text-[1.9vh]"><span className="font-bold text-[#1dff9a]">● ONLINE</span><span>● IN A MATCH</span><span>● OFFLINE</span><button className="ml-auto text-white text-[3vh]" onClick={() => setFriendsOpen(false)}>✕</button></div>
            <div className="flex-1 overflow-y-auto">
              {friends === null && <div className="p-[4vh] text-white/60 text-[2.4vh]">Načítám…</div>}
              {friends && friends.length === 0 && <div className="p-[4vh] text-white/60 text-[2.4vh]">Zatím nemáš žádné přátele. Přidej je v sekci Friends.</div>}
              {friends?.map(f => (
                <div key={f.id} className="flex items-center gap-[2vh] px-[2vh] h-[10vh] border-b border-white/10">
                  <span className="w-[6vh] h-[6vh] rounded-[0.6vh] bg-[#1b3b66] flex items-center justify-center text-white font-black text-[3vh]">{f.displayName[0]?.toUpperCase()}</span>
                  <span className="text-white text-[2.6vh] font-semibold flex-1 truncate">{f.displayName}</span>
                  <button onClick={async () => { setFriendsOpen(false); flash('Výzva odeslána'); await onChallenge?.({ id: f.id, email: '', displayName: f.displayName, isAdmin: false }); }} className="h-[6vh] px-[3vh] rounded-full bg-[#1dff9a] text-black font-bold text-[2.2vh]">INVITE</button>
                </div>
              ))}
            </div>
            <div className="h-[9vh] flex items-center justify-center gap-[2vh] bg-black/40"><DarkBtn className="w-[40vh]" onClick={() => setFriendsOpen(false)}>CANCEL</DarkBtn></div>
          </div>
        </div>
      )}
      {toast && <div className="absolute z-[99] left-1/2 -translate-x-1/2 top-[14vh] bg-black/80 text-white text-[2.4vh] px-[3vh] py-[1.2vh] rounded border border-white/15">{toast}</div>}
    </div>
  );
}
