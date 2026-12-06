"use client";

import type { GameConfig, PlayerData, User, PlayerLeague } from "@/lib/definitions";
import type { Match3DResult } from "@/match3d/types";
import { buildMatch3DConfig, buildAwayTeamFromRating } from "@/match3d/buildTeams";
import { calculateSquadRating, calculateRawSquadRating, generateAIOpponent } from "@/lib/game-logic";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { FcBackground, FcButton, FcPanel, FcScreenHeader, FcStat, FcTabs } from "@/components/fc-ui";
import { useToast } from "@/hooks/use-toast";
import {
  Trophy, Shield, CornerUpLeft, Goal, ShieldAlert, Swords,
  ArrowUpCircle, ArrowDownCircle, MinusCircle, ChevronDown, ChevronUp,
  Lock
} from "lucide-react";
import { useFirestore, safeStringify } from "@/firebase";
import { doc, setDoc, collection, query, where, getCountFromServer } from "firebase/firestore";
import { LEAGUE_TEAMS } from "@/lib/teams";
import { useState, useEffect, useMemo } from "react";
import confetti from "canvas-confetti";
import { useLanguage } from "@/lib/i18n-context";

// ── Typy ──────────────────────────────────────────────────────────
interface AITeam { id: string; name: string; w: number; d: number; l: number; gf: number; ga: number; }

/** Jeden zápas v ligovém playoff */
interface LgMatch {
  home: string | null;   // null = TBD (soupeř zatím neznámý)
  away: string | null;
  homeScore: number;
  awayScore: number;
  played: boolean;
}

/**
 * Ligový playoff pavouk: QF(4) → SF(2) → FINÁLE(1).
 * Ukládáme jako JSON string do Firestore — žádná nested pole!
 * stage = aktuální fáze hráče.
 */
interface LgBracket {
  qf: LgMatch[];           // 4 zápasy čtvrtfinále
  sf: LgMatch[];           // 2 zápasy semifinále
  final: LgMatch | null;   // 1 zápas finále
  stage: 'qf' | 'sf' | 'final' | 'eliminated' | 'done';
}

interface LeagueScreenProps {
  playerData: PlayerData; setPlayerData: (d: PlayerData) => void;
  gameConfig: GameConfig;
  setCurrentScreen: (s: any) => void; setIsLoading: (l: boolean) => void;
  setMatchState: (s: any) => void;
  setMatch3DState: (s: { config: import('@/match3d/types').Match3DEngineConfig; onComplete: (r: Match3DResult) => void | Promise<void> } | null) => void;
  user: User;
}

const MATCH_COUNT = 42;
const PLAYOFF_SPOTS = 8;

// ── Stadium Tycoon propojení ─────────────────────────────────────────
/** Načte level stadionu z LocalStorage (Stadium Tycoon save). Vrátí 1 jako default. */
function getStadiumLevel(): number {
  try {
    if (typeof localStorage === 'undefined') return 1;
    // Musí se shodovat se SAVE_KEY ve StadiumEngine.ts / stadium-tycoon-game.js —
    // dřív tu byl zastaralý klíč "_v3", takže se level stadionu nikdy nenačetl
    // (vždy default 1) a domácí bonus byl efektivně skoro pořád 0. Opraveno na "_v4".
    const raw = localStorage.getItem('stadium_tycoon_save_v17'); // v37 — sync s SAVE_KEY ve StadiumEngine.ts / stadium-tycoon-game.js
    if (!raw) return 1;
    const d = JSON.parse(raw);
    return Math.max(1, Math.min(25, Number(d.level) || 1));
  } catch { return 1; }
}

/** Domácí bonus = 10 Coinů za každý level stadionu (Level 1 = 10, Level 10 = 100, Level 25 = 250). */
function getStadiumBonus(level: number): number {
  return Math.max(0, level) * 10;
}

/** Vygeneruje vybalancované pole home/away (přesně 50 % každého, zamíchané). */
function generateHomeFlags(count: number): boolean[] {
  const half = Math.floor(count / 2);
  const flags = Array.from({ length: count }, (_, i) => i < half + (count % 2));
  // Fisher-Yates shuffle
  for (let i = flags.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [flags[i], flags[j]] = [flags[j], flags[i]];
  }
  return flags;
}

// ── Simulační funkce ────────────────────────────────────────────────
function simScore(rA: number, rB: number): [number, number] {
  const d = (rA - rB) / 20;
  return [Math.max(0, Math.round(Math.random() * 3 + d + 0.5)), Math.max(0, Math.round(Math.random() * 3 - d + 0.5))];
}
function simulateAIRound(teams: AITeam[]): AITeam[] {
  const upd = teams.map(t => ({ ...t }));
  const sh = [...upd].sort(() => Math.random() - 0.5);
  for (let i = 0; i < sh.length - 1; i += 2) {
    const a = sh[i], b = sh[i + 1];
    const [ga, gb] = simScore(50 + a.w * 2 - a.l, 50 + b.w * 2 - b.l);
    a.gf += ga; a.ga += gb; b.gf += gb; b.ga += ga;
    if (ga > gb) { a.w++; b.l++; } else if (gb > ga) { b.w++; a.l++; } else { a.d++; b.d++; }
  }
  return upd;
}
function buildStandings(playerData: PlayerData, ai: AITeam[], fallbackName: string) {
  const L = playerData.league;
  const player = {
    id: 'player', name: playerData.profile?.displayName || fallbackName,
    w: L?.wins || 0, d: L?.draws || 0, l: L?.losses || 0,
    gf: L?.goalsScored || 0, ga: L?.goalsConceded || 0, isPlayer: true,
  };
  return [player, ...ai.map(t => ({ ...t, isPlayer: false }))]
    .sort((a, b) => { const dp = (b.w * 3 + b.d) - (a.w * 3 + a.d); return dp || ((b.gf - b.ga) - (a.gf - a.ga)); })
    .map((t, i) => ({ ...t, pos: i + 1 }));
}
function generateAITeams(): AITeam[] {
  const pool = [...LEAGUE_TEAMS];
  while (pool.length < 41) pool.push(...LEAGUE_TEAMS);
  const unique = [...new Set(pool)].sort(() => Math.random() - 0.5).slice(0, 41);
  return unique.map((name, i) => ({ id: `ai_${i}`, name, w: 0, d: 0, l: 0, gf: 0, ga: 0 }));
}

/** OVR-vážená playoff simulace — silnější tým (dle standings) vyhrává spolehlivěji */
function simPlayoffMatch(home: string | null, away: string | null, standings: ReturnType<typeof buildStandings>): LgMatch {
  const h = home ?? 'TBD', a = away ?? 'TBD';
  const hTeam = standings.find(t => t.name === h);
  const aTeam = standings.find(t => t.name === a);
  // Tým výše v tabulce = silnější základ
  const hRating = hTeam ? (hTeam.w * 3 + hTeam.d) : 40;
  const aRating = aTeam ? (aTeam.w * 3 + aTeam.d) : 40;
  const [hs, as] = simScore(50 + hRating - aRating, 50 + aRating - hRating);
  return { home: h, away: a, homeScore: hs, awayScore: as, played: true };
}
function getWinner(m: LgMatch): string {
  if (!m.played || !m.home || !m.away) return '';
  if (m.homeScore > m.awayScore) return m.home;
  if (m.awayScore > m.homeScore) return m.away;
  return Math.random() < 0.5 ? m.home : m.away;
}

const StatCard = ({ label, value, icon: Icon }: { label: string; value: any; icon: React.ElementType }) => (
  <div className="flex flex-col items-center justify-center p-2 bg-muted/50 rounded-lg text-center">
    <Icon className="h-5 w-5 text-primary mb-1" />
    <div className="text-lg font-bold">{value}</div>
    <div className="text-xs text-muted-foreground">{label}</div>
  </div>
);

// ── PlayoffMatchCard — Livesport styl, progresivní odhalení ────────
function PlayoffMatchCard({
  m, label, isPlayerMatch, onPlay, currentStage, matchStage,
}: {
  m: LgMatch; label: string; isPlayerMatch: boolean;
  onPlay?: () => void;
  currentStage: string; matchStage: string;
}) {
  const { t } = useLanguage();
  // Zápas je v budoucí fázi — skryj soupeře
  const stageOrder = ['qf', 'sf', 'final'];
  const currentIdx = stageOrder.indexOf(currentStage);
  const matchIdx = stageOrder.indexOf(matchStage);
  const isFutureLocked = matchIdx > currentIdx;
  const isEliminated = currentStage === 'eliminated';

  // Domácí/Hosté text
  const homeText = m.home ?? '?';
  const awayText = m.away ?? '?';

  const winnerHome = m.played ? getWinner(m) === m.home : false;
  const winnerAway = m.played ? getWinner(m) === m.away : false;

  if (isFutureLocked) {
    return (
      <div className="rounded-xl p-3 border border-white/10 bg-[#0f1923]">
        <div className="text-[10px] text-white/30 mb-2 font-bold uppercase tracking-wider">{label}</div>
        <div className="flex items-center justify-center gap-2 py-2">
          <Lock className="h-4 w-4 text-white/20" />
          <span className="text-white/30 text-xs font-bold">{t('league.waitingResults')}</span>
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-xl p-3 border text-sm"
      style={{
        background: isPlayerMatch ? 'rgba(249,115,22,0.08)' : 'rgba(15,25,35,0.85)',
        borderColor: isPlayerMatch ? 'rgba(249,115,22,0.50)' : 'rgba(255,255,255,0.10)',
      }}
    >
      <div className="text-[10px] text-white/40 mb-2 font-bold uppercase tracking-wider">{label}</div>

      {/* Domácí */}
      <div className={`flex items-center justify-between mb-1 ${winnerHome ? 'font-black' : ''}`}
        style={{ color: winnerHome ? '#ffffff' : 'rgba(255,255,255,0.55)' }}>
        <span className="truncate max-w-[110px] text-white" style={{ fontWeight: winnerHome ? 900 : isPlayerMatch && m.home === (m.home ?? '') ? 600 : 400 }}>
          {homeText === 'TBD' ? <span className="text-white/30 italic">{t('tournaments.worldCup.unknownWinnerHome')}</span> : homeText}
        </span>
        <span className="font-mono ml-2 text-white" style={{ opacity: m.played ? 1 : 0.3 }}>
          {m.played ? m.homeScore : '—'}
        </span>
      </div>

      {/* Hosté */}
      <div className={`flex items-center justify-between ${winnerAway ? 'font-black' : ''}`}
        style={{ color: winnerAway ? '#ffffff' : 'rgba(255,255,255,0.55)' }}>
        <span className="truncate max-w-[110px] text-white" style={{ fontWeight: winnerAway ? 900 : 400 }}>
          {awayText === 'TBD' ? <span className="text-white/30 italic">{t('tournaments.worldCup.unknownWinnerAway')}</span> : awayText}
        </span>
        <span className="font-mono ml-2 text-white" style={{ opacity: m.played ? 1 : 0.3 }}>
          {m.played ? m.awayScore : '—'}
        </span>
      </div>

      {/* Tlačítko */}
      {!m.played && !isFutureLocked && !isEliminated && (
        isPlayerMatch ? (
          <button
            onClick={onPlay}
            className="mt-2 w-full py-2 rounded-lg text-xs font-black uppercase tracking-wide"
            style={{ background: 'linear-gradient(135deg,#f97316,#ea580c)', color: '#fff' }}
          >
            {t('league.playBtn')}
          </button>
        ) : (
          <div className="mt-2 w-full py-1.5 rounded-lg text-[10px] font-bold text-center"
            style={{ background: 'rgba(255,255,255,0.05)', color: 'rgba(255,255,255,0.30)' }}>
            {t('league.simulationInProgress')}
          </div>
        )
      )}
      {m.played && (
        <div className="mt-1 text-center text-[9px] font-black uppercase tracking-widest"
          style={{ color: winnerHome || winnerAway ? '#4ade80' : 'rgba(255,255,255,0.3)' }}>
          {m.played ? t('league.winnerLabel', { name: getWinner(m) }) : ''}
        </div>
      )}
    </div>
  );
}

// ── PlayoffView — progresivní Livesport pavouk s sub-taby ─────────
function PlayoffView({
  bracket, playerTeam, currentStage, subTab, setSubTab, standings, onPlayQF, onPlaySF, onPlayFinal,
}: {
  bracket: LgBracket;
  playerTeam: string;
  currentStage: string;
  subTab: string;
  setSubTab: (t: string) => void;
  standings: ReturnType<typeof buildStandings>;
  onPlayQF: () => void;
  onPlaySF: () => void;
  onPlayFinal: () => void;
}) {
  const { t } = useLanguage();
  const tabs = [
    { key: 'qf', label: t('league.quarterfinal') },
    { key: 'sf', label: t('league.semifinal') },
    { key: 'final', label: t('league.finalCaps') },
  ];

  const stageOrder = ['qf', 'sf', 'final'];
  const currentIdx = stageOrder.indexOf(currentStage === 'eliminated' || currentStage === 'done' ? 'final' : currentStage);

  // Najdi hráčův zápas v daném kole
  const playerQFIdx = bracket.qf.findIndex(m => m.home === playerTeam || m.away === playerTeam);
  const playerSFIdx = bracket.sf.findIndex(m => m.home === playerTeam || m.away === playerTeam);
  const playerInFinal = bracket.final && (bracket.final.home === playerTeam || bracket.final.away === playerTeam);

  return (
    <div>
      {/* Sub-taby: ČF / SF / FIN */}
      <div className="flex gap-1 p-3 pb-2">
        {tabs.map(tab => {
          const tIdx = stageOrder.indexOf(tab.key);
          const isUnlocked = tIdx <= currentIdx;
          return (
            <button
              key={tab.key}
              onClick={() => setSubTab(tab.key)}
              disabled={!isUnlocked}
              className="flex-1 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all"
              style={{
                background: subTab === tab.key ? 'linear-gradient(135deg,#f97316,#ea580c)' : 'rgba(255,255,255,0.06)',
                color: subTab === tab.key ? '#fff' : isUnlocked ? 'rgba(255,255,255,0.60)' : 'rgba(255,255,255,0.20)',
                cursor: isUnlocked ? 'pointer' : 'not-allowed',
              }}
            >
              {!isUnlocked && <span className="mr-1">🔒</span>}
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="p-3 pt-1 space-y-3">

        {/* ČTVRTFINÁLE */}
        {subTab === 'qf' && (
          <>
            <div className="text-[10px] text-white/40 font-black uppercase tracking-widest mb-2">{t('league.qf')} — TOP 8</div>
            <div className="grid grid-cols-2 gap-2">
              {bracket.qf.map((m, i) => (
                <PlayoffMatchCard
                  key={i}
                  m={m}
                  label={t('league.qfLabel', { n: i + 1 })}
                  isPlayerMatch={i === playerQFIdx}
                  onPlay={onPlayQF}
                  currentStage={currentStage}
                  matchStage="qf"
                />
              ))}
            </div>
            {currentStage === 'eliminated' && playerQFIdx >= 0 && (
              <div className="rounded-xl p-3 text-center" style={{ background: 'rgba(239,68,68,0.10)', border: '1px solid rgba(239,68,68,0.30)' }}>
                <div className="text-red-400 font-black text-sm">{t('league.eliminatedInQuarterfinal')}</div>
                <div className="text-white/40 text-xs mt-1">{t('league.betterLuckMuscle')}</div>
              </div>
            )}
          </>
        )}

        {/* SEMIFINÁLE */}
        {subTab === 'sf' && (
          <>
            <div className="text-[10px] text-white/40 font-black uppercase tracking-widest mb-2">{t('league.sf')}</div>
            {currentStage === 'qf' ? (
              <div className="rounded-xl p-4 text-center" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                <Lock className="h-6 w-6 text-white/20 mx-auto mb-2" />
                <div className="text-white/30 text-xs font-bold">{t('league.unlockedAfterQf')}</div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {bracket.sf.map((m, i) => (
                  <PlayoffMatchCard
                    key={i}
                    m={m}
                    label={t('league.sfLabel', { n: i + 1 })}
                    isPlayerMatch={i === playerSFIdx}
                    onPlay={onPlaySF}
                    currentStage={currentStage}
                    matchStage="sf"
                  />
                ))}
              </div>
            )}
            {currentStage === 'eliminated' && playerSFIdx >= 0 && (
              <div className="rounded-xl p-3 text-center" style={{ background: 'rgba(239,68,68,0.10)', border: '1px solid rgba(239,68,68,0.30)' }}>
                <div className="text-red-400 font-black text-sm">{t('league.eliminatedInSemifinal')}</div>
                <div className="text-white/40 text-xs mt-1">{t('league.betterLuckMuscle')}</div>
              </div>
            )}
          </>
        )}

        {/* FINÁLE */}
        {subTab === 'final' && (
          <>
            <div className="text-[10px] text-white/40 font-black uppercase tracking-widest mb-2">🏆 {t('tournaments.final')}</div>
            {currentStage === 'qf' || currentStage === 'sf' ? (
              <div className="rounded-xl p-4 text-center" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                <Lock className="h-6 w-6 text-white/20 mx-auto mb-2" />
                <div className="text-white/30 text-xs font-bold">{t('league.unlockedAfterSf')}</div>
              </div>
            ) : bracket.final ? (
              <>
                <PlayoffMatchCard
                  m={bracket.final}
                  label={t('league.final')}
                  isPlayerMatch={!!playerInFinal}
                  onPlay={onPlayFinal}
                  currentStage={currentStage}
                  matchStage="final"
                />
                {currentStage === 'done' && bracket.final.played && (
                  <div className="rounded-xl p-4 text-center mt-2"
                    style={{ background: 'rgba(251,191,36,0.12)', border: '1px solid rgba(251,191,36,0.40)' }}>
                    <div className="text-3xl mb-1">🏆</div>
                    <div className="text-amber-400 font-black text-sm uppercase tracking-wider">{t('league.leagueChampionHeading')}</div>
                    <div className="text-white font-black text-xl mt-1">{getWinner(bracket.final)}</div>
                    {getWinner(bracket.final) === playerTeam && (
                      <div className="text-amber-300 text-xs mt-2 font-bold">{t('league.congratsChampion')}</div>
                    )}
                  </div>
                )}
              </>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────
export default function LeagueScreen({
  playerData, setPlayerData, gameConfig, setCurrentScreen,
  setIsLoading, setMatchState, setMatch3DState, user,
}: LeagueScreenProps) {
  const { toast } = useToast();
  const firestore = useFirestore();
  const { t } = useLanguage();

  const sortedLeagues = useMemo(() => Object.values(gameConfig.leagues || {}).sort((a, b) => (a.baseRating || 0) - (b.baseRating || 0)), [gameConfig.leagues]);
  const league = playerData.league || { active: true, level: 0, matchesPlayed: 0, wins: 0, losses: 0, draws: 0, goalsScored: 0, goalsConceded: 0, fouls: 0, corners: 0, opponents: [], status: 'active', v2Reset: true } as PlayerLeague;
  const currentLeagueConfig = sortedLeagues[league.level] || null;
  const FALLBACK_LEAGUE_NAMES = ["Tigers Liga", t('league.bronzeLeague'), t('league.silverLeague'), t('league.goldLeague'), t('league.diamondLeague'), t('league.bazantLeague')];
  const leagueName = currentLeagueConfig?.name || (FALLBACK_LEAGUE_NAMES[league.level] || t('league.genericLeague'));
  const PROMOTE_WINS = currentLeagueConfig?.promoteWins || 25;
  const RELEGATE_WINS = currentLeagueConfig?.relegateWins || 17;
  const squadRating = calculateSquadRating(playerData.squad, gameConfig.cards, playerData);
    const opponentBaseRating = calculateRawSquadRating(playerData.squad, gameConfig.cards, playerData);
  const settings = gameConfig.settings;

  const [tab, setTab] = useState<'table' | 'playoff'>('table');
  const [view, setView] = useState<'match' | 'table' | 'ranks'>('match');
  const [showAll, setShowAll] = useState(false);
  const [playoffSubTab, setPlayoffSubTab] = useState<string>('qf');

  const [aiTeams, setAITeams] = useState<AITeam[]>(() => {
    try { return (league as any).aiStandings ? JSON.parse((league as any).aiStandings) : null; } catch { return null; }
  });

  // Bracket ukládáme jako JSON string — Firestore-safe, žádná nested pole
  const [bracket, setBracket] = useState<LgBracket | null>(() => {
    try {
      const raw = (league as any).playoffBracket;
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  });

  const [leagueStats, setLeagueStats] = useState<Record<number, number>>({});
  const [totalPlayers, setTotalPlayers] = useState(0);

  useEffect(() => {
    const needNewTeams = !aiTeams || aiTeams.length < 41;
    if (needNewTeams) {
      const teams = generateAITeams(); setAITeams(teams);
      if (firestore) setDoc(doc(firestore, 'users', user.id), { league: { aiStandings: JSON.stringify(teams) } }, { merge: true });
    }
    if (!league.v2Reset || !league.opponents || league.opponents.length === 0) {
      const opponents = [...LEAGUE_TEAMS].sort(() => Math.random() - 0.5).slice(0, MATCH_COUNT);
      const homeMatches = generateHomeFlags(MATCH_COUNT); // přesně 50 % domácích
      const upd = { ...league, opponents, homeMatches, v2Reset: true, aiStandings: JSON.stringify(aiTeams || generateAITeams()) };
      if (firestore) setDoc(doc(firestore, 'users', user.id), { league: upd }, { merge: true });
    }
    if (firestore) {
      (async () => {
        try {
          const stats: Record<number, number> = {}; let tot = 0;
          const maxL = Math.max(sortedLeagues.length, 6);
          for (let i = 0; i < maxL; i++) {
            const q = query(collection(firestore, 'users'), where('league.level', '==', i));
            const snap = await getCountFromServer(q);
            const cnt = snap.data().count;
            stats[i] = cnt; tot += cnt;
          }
          setLeagueStats(stats); setTotalPlayers(tot);
        } catch (e) { console.error(e); }
      })();
    }
  }, []); // eslint-disable-line

  const standings = useMemo(() => aiTeams ? buildStandings(playerData, aiTeams, t('league.yourTeam')) : [], [playerData, aiTeams, t]);
  const playerPos = standings.find(t => t.id === 'player')?.pos || 99;
  const isRegularDone = league.matchesPlayed >= MATCH_COUNT;
  const isPlayoffUnlocked = isRegularDone;
  const currentStage = bracket?.stage ?? 'none';
  const isSeasonOver = currentStage === 'done' || currentStage === 'eliminated' || (isRegularDone && playerPos > PLAYOFF_SPOTS);

  // Síla soupeře v běžném ligovém zápase VŽDY vychází ze skutečného aktuálního OVR
  // hráčovy sestavy (squadRating) — dřív mohl pevně nastavený "Základní rating soupeřů"
  // v adminu (useBaseRating) tuto hodnotu úplně přebít a držet soupeře trvale mnohem
  // silnější bez ohledu na to, jak moc hráč svůj tým zlepšil (nahlášená chyba: soupeř
  // měl pořád o desítky % lepší tým i při mnohem lepším OVR hráče). Play-off zápasy
  // (QF/SF/finále) níže už správně vychází ze squadRating — sjednocujeme se stejným,
  // férovým přístupem. "Základní rating" ligy (pokud je v adminu zapnutý) teď funguje
  // jen jako malý bonus/malus obtížnosti dané ligy (max ±10 bodů), ne jako náhrada
  // hráčova skutečného ratingu.
  const leagueDifficultyNudge = currentLeagueConfig?.useBaseRating && typeof currentLeagueConfig.baseRating === 'number'
    ? Math.max(-10, Math.min(10, (currentLeagueConfig.baseRating - opponentBaseRating) * 0.15))
    : 0;
  const RATING_RANGE = currentLeagueConfig?.ratingRange || settings.aiRatingRange;
  const currentOpponentName = league.opponents?.[league.matchesPlayed] || t('common.team');
  // Soupeř, co je zrovna na řadě, má i vlastní formu v tabulce (výhry/prohry AI
  // simulace) — mírně jí upravíme jeho sílu, aby týmy níže v tabulce byly reálně
  // slabší i v samotném zápase, ne jen podle jména/pozice v tabulce.
  const scheduledAiTeam = aiTeams?.find(a => a.name === currentOpponentName);
  const opponentFormAdjust = scheduledAiTeam
    ? Math.max(-8, Math.min(8, (scheduledAiTeam.w - scheduledAiTeam.l) * 0.6))
    : 0;
  const BASE_RATING = opponentBaseRating + leagueDifficultyNudge + opponentFormAdjust;
  const opponentRating = generateAIOpponent(BASE_RATING, RATING_RANGE).rating;
  const opponent = !isRegularDone ? { name: currentOpponentName, rating: opponentRating } : null;
  const playerTeamName = playerData.profile?.displayName || t('league.yourTeam');

  // Stadium Tycoon propojení
  const isCurrentMatchHome: boolean = league.homeMatches?.[league.matchesPlayed] ?? (league.matchesPlayed % 2 === 0);
  const stadiumLevel = getStadiumLevel();
  const stadiumBonus = isCurrentMatchHome ? getStadiumBonus(stadiumLevel) : 0;

  const getLeaguePct = (level: number) => {
    if (totalPlayers === 0) return '0.0';
    return ((leagueStats[level] || 0) / totalPlayers * 100).toFixed(1);
  };

  // ── Uložit bracket do Firebase (JSON string — Firestore-safe) ─────
  const saveBracket = async (b: LgBracket) => {
    setBracket(b);
    if (firestore) {
      await setDoc(doc(firestore, 'users', user.id), { league: { playoffBracket: JSON.stringify(b) } }, { merge: true });
    }
  };

  // ── Hrát ligový zápas ─────────────────────────────────────────────
  const handlePlayMatch = () => {
    if (!playerData.squad || playerData.squad.filter(c => c !== null).length < 6) {
      toast({ variant: "destructive", title: t('league.incompleteSquad'), description: t('league.needAtLeast6') }); return;
    }
    if (!opponent) return;
    try {
      const config = buildMatch3DConfig(playerData, gameConfig, opponent, playerData.profile?.displayName);
      setMatch3DState({
        config, onComplete: async (result: Match3DResult) => {
          if (!firestore) return;
          setIsLoading(true);
          try {
            const upd = JSON.parse(safeStringify(playerData));
            if (!upd.stats) upd.stats = { matchesPlayed: 0, matchesWon: 0, leaguesCompleted: 0, level: 0 };
            if (!upd.league) upd.league = { ...league };
            upd.stats.matchesPlayed += 1;
            upd.league.matchesPlayed += 1;
            upd.league.goalsScored += result.homeGoals;
            upd.league.goalsConceded += result.awayGoals;
            upd.league.fouls += result.fouls;
            upd.league.corners += result.corners;
            const win = result.homeGoals > result.awayGoals, draw = result.homeGoals === result.awayGoals;
            if (draw) upd.league.draws += 1;
            else if (win) {
              upd.league.wins += 1;
              upd.stats.matchesWon += 1;
              const baseReward = (currentLeagueConfig as any)?.matchRewardCoins || settings.matchRewardCoins || 50;
              const currentStadiumLevel = getStadiumLevel();
              const matchStadiumBonus = isCurrentMatchHome ? getStadiumBonus(currentStadiumLevel) : 0;
              upd.coins += baseReward + matchStadiumBonus;
              (upd as any).power = ((playerData as any).power || 0) + 12;
              // Ulož bonus info pro toast
              (upd as any)._lastBonus = matchStadiumBonus;
              (upd as any)._lastBonusLevel = currentStadiumLevel;
              (upd as any)._lastIsHome = isCurrentMatchHome;
            }
            else upd.league.losses += 1;
            if (!win) (upd as any).power = ((playerData as any).power || 0) + (draw ? 5 : 3);
            if (upd.league.matchesPlayed >= MATCH_COUNT) { upd.league.status = 'completed'; upd.league.active = false; }
            const newAI = simulateAIRound(aiTeams || generateAITeams());
            setAITeams(newAI); upd.league.aiStandings = JSON.stringify(newAI);
            await setDoc(doc(firestore, 'users', user.id), { stats: upd.stats, league: upd.league, coins: upd.coins, ...((upd as any).power !== undefined ? { power: (upd as any).power } : {}) }, { merge: true });
            const score = `${result.homeGoals}:${result.awayGoals}`;
            let toastDesc = draw ? t('league.drawScore', { score }) : win ? t('league.winScore', { score }) : t('league.lossScore', { score });
            if (win && (upd as any)._lastIsHome && (upd as any)._lastBonus > 0) {
              toastDesc += t('league.stadiumBonusToast', { level: (upd as any)._lastBonusLevel, amount: (upd as any)._lastBonus });
            }
            toast({ title: win ? t('league.winGeneric') : draw ? t('league.draw') : t('league.loseGeneric'), description: toastDesc });
          } finally { setIsLoading(false); }
        }
      });
    } catch (e) { toast({ variant: "destructive", title: t('common.error'), description: t('league.failedToStartMatch') }); }
  };

  // ── Zahájit play-off: TOP 8 → ČF ────────────────────────────────
  const handleStartPlayoff = () => {
    if (!isPlayoffUnlocked) return;
    const top8 = standings.slice(0, PLAYOFF_SPOTS).map(t => t.name);
    // Seed: 1v8, 2v7, 3v6, 4v5 (silnější vs slabší)
    const qf: LgMatch[] = [
      { home: top8[0], away: top8[7], homeScore: 0, awayScore: 0, played: false },
      { home: top8[1], away: top8[6], homeScore: 0, awayScore: 0, played: false },
      { home: top8[2], away: top8[5], homeScore: 0, awayScore: 0, played: false },
      { home: top8[3], away: top8[4], homeScore: 0, awayScore: 0, played: false },
    ];
    const b: LgBracket = {
      qf,
      sf: [
        { home: null, away: null, homeScore: 0, awayScore: 0, played: false },
        { home: null, away: null, homeScore: 0, awayScore: 0, played: false },
      ],
      final: null,
      stage: 'qf',
    };
    saveBracket(b);
    setTab('playoff');
    setPlayoffSubTab('qf');
  };

  // ── Hrát ČF ──────────────────────────────────────────────────────
  const handlePlayQF = () => {
    if (!bracket) return;
    const playerIdx = bracket.qf.findIndex(m => m.home === playerTeamName || m.away === playerTeamName);
    if (playerIdx < 0) return;
    const m = bracket.qf[playerIdx];
    const isHome = m.home === playerTeamName;
    const oppName = isHome ? m.away : m.home;
    if (!oppName) return;

    const opp = { name: oppName, rating: generateAIOpponent(opponentBaseRating, RATING_RANGE).rating };
    try {
      const config = buildMatch3DConfig(playerData, gameConfig, opp, playerTeamName);
      (config as any).isPlayoff = true;
      setMatch3DState({
        config, onComplete: async (result: Match3DResult) => {
          setIsLoading(true);
          try {
            const pl: LgBracket = JSON.parse(JSON.stringify(bracket));
            // Zapiš výsledek hráčova zápasu
            const hs = isHome ? result.homeGoals : result.awayGoals;
            const as_ = isHome ? result.awayGoals : result.homeGoals;
            pl.qf[playerIdx] = { ...pl.qf[playerIdx], homeScore: hs, awayScore: as_, played: true };

            // Penalty winner
            if (result.penaltyWinner) {
              const pWon = (isHome && result.penaltyWinner === 'H') || (!isHome && result.penaltyWinner === 'A');
              pl.qf[playerIdx].homeScore = pWon ? hs + 1 : hs;
              pl.qf[playerIdx].awayScore = pWon ? as_ : as_ + 1;
            }

            const playerWon = getWinner(pl.qf[playerIdx]) === playerTeamName;

            // AUTO-SIMULACE: ostatní 3 ČF zápasy hned
            for (let i = 0; i < pl.qf.length; i++) {
              if (i !== playerIdx && !pl.qf[i].played) {
                pl.qf[i] = simPlayoffMatch(pl.qf[i].home, pl.qf[i].away, standings);
              }
            }

            if (playerWon) {
              // Generuj SF páry: ČF0 vítěz vs ČF1 vítěz, ČF2 vítěz vs ČF3 vítěz
              pl.sf[0] = { home: getWinner(pl.qf[0]), away: getWinner(pl.qf[1]), homeScore: 0, awayScore: 0, played: false };
              pl.sf[1] = { home: getWinner(pl.qf[2]), away: getWinner(pl.qf[3]), homeScore: 0, awayScore: 0, played: false };
              pl.stage = 'sf';
              setPlayoffSubTab('sf');
              toast({ title: t('league.advancedToSemifinal'), description: t('league.opponentRevealed') });
            } else {
              pl.stage = 'eliminated';
              toast({ title: t('league.eliminatedGeneric'), description: t('league.betterLuckNextTime') });
            }

            await saveBracket(pl);
          } finally { setIsLoading(false); }
        }
      });
    } catch (e) { toast({ variant: "destructive", title: t('common.error'), description: t('league.failedToStartQf') }); }
  };

  // ── Hrát SF ──────────────────────────────────────────────────────
  const handlePlaySF = () => {
    if (!bracket) return;
    const playerIdx = bracket.sf.findIndex(m => m.home === playerTeamName || m.away === playerTeamName);
    if (playerIdx < 0) return;
    const m = bracket.sf[playerIdx];
    const isHome = m.home === playerTeamName;
    const oppName = isHome ? m.away : m.home;
    if (!oppName) return;

    const opp = { name: oppName, rating: generateAIOpponent(opponentBaseRating, RATING_RANGE).rating };
    try {
      const config = buildMatch3DConfig(playerData, gameConfig, opp, playerTeamName);
      (config as any).isPlayoff = true;
      setMatch3DState({
        config, onComplete: async (result: Match3DResult) => {
          setIsLoading(true);
          try {
            const pl: LgBracket = JSON.parse(JSON.stringify(bracket));
            const hs = isHome ? result.homeGoals : result.awayGoals;
            const as_ = isHome ? result.awayGoals : result.homeGoals;
            pl.sf[playerIdx] = { ...pl.sf[playerIdx], homeScore: hs, awayScore: as_, played: true };

            if (result.penaltyWinner) {
              const pWon = (isHome && result.penaltyWinner === 'H') || (!isHome && result.penaltyWinner === 'A');
              pl.sf[playerIdx].homeScore = pWon ? hs + 1 : hs;
              pl.sf[playerIdx].awayScore = pWon ? as_ : as_ + 1;
            }

            const playerWon = getWinner(pl.sf[playerIdx]) === playerTeamName;

            // AUTO-SIMULACE: druhý SF zápas
            const otherIdx = playerIdx === 0 ? 1 : 0;
            if (!pl.sf[otherIdx].played) {
              pl.sf[otherIdx] = simPlayoffMatch(pl.sf[otherIdx].home, pl.sf[otherIdx].away, standings);
            }

            if (playerWon) {
              const finalHome = getWinner(pl.sf[0]);
              const finalAway = getWinner(pl.sf[1]);
              pl.final = { home: finalHome, away: finalAway, homeScore: 0, awayScore: 0, played: false };
              pl.stage = 'final';
              setPlayoffSubTab('final');
              toast({ title: t('league.winFinal'), description: t('league.inFinal') });
            } else {
              pl.stage = 'eliminated';
              toast({ title: t('league.eliminatedInSemifinal'), description: t('league.betterLuckNextTime') });
            }

            await saveBracket(pl);
          } finally { setIsLoading(false); }
        }
      });
    } catch (e) { toast({ variant: "destructive", title: t('common.error'), description: t('league.failedToStartSf') }); }
  };

  // ── Hrát Finále ──────────────────────────────────────────────────
  const handlePlayFinal = () => {
    if (!bracket?.final) return;
    const m = bracket.final;
    const isHome = m.home === playerTeamName;
    const oppName = isHome ? m.away : m.home;
    if (!oppName) return;

    const opp = { name: oppName, rating: generateAIOpponent(opponentBaseRating, RATING_RANGE).rating };
    try {
      const config = buildMatch3DConfig(playerData, gameConfig, opp, playerTeamName);
      (config as any).isPlayoff = true;
      setMatch3DState({
        config, onComplete: async (result: Match3DResult) => {
          setIsLoading(true);
          try {
            const pl: LgBracket = JSON.parse(JSON.stringify(bracket));
            const hs = isHome ? result.homeGoals : result.awayGoals;
            const as_ = isHome ? result.awayGoals : result.homeGoals;
            pl.final = { ...pl.final!, homeScore: hs, awayScore: as_, played: true };

            if (result.penaltyWinner) {
              const pWon = (isHome && result.penaltyWinner === 'H') || (!isHome && result.penaltyWinner === 'A');
              pl.final.homeScore = pWon ? hs + 1 : hs;
              pl.final.awayScore = pWon ? as_ : as_ + 1;
            }

            pl.stage = 'done';
            await saveBracket(pl);

            const winner = getWinner(pl.final);
            if (winner === playerTeamName) {
              confetti({ particleCount: 200, spread: 90, origin: { y: 0.6 }, colors: ['#fbbf24', '#ffffff', '#22c55e'] });
              toast({ title: t('league.champion'), description: t('league.wonPlayoff') });
            } else {
              toast({ title: t('league.secondPlace'), description: t('league.greatSeason') });
            }
          } finally { setIsLoading(false); }
        }
      });
    } catch (e) { toast({ variant: "destructive", title: t('common.error'), description: t('league.failedToStartFinal') }); }
  };

  // ── Nová sezóna ───────────────────────────────────────────────────
  const handleNewSeason = async () => {
    setIsLoading(true);
    try {
      const w = league.wins || 0;
      let newLevel = league.level;
      if (w >= PROMOTE_WINS) newLevel = Math.min((sortedLeagues.length || 6) - 1, league.level + 1);
      else if (w <= RELEGATE_WINS) newLevel = Math.max(0, league.level - 1);
      const newTeams = generateAITeams();
      const nl: any = {
        active: true, level: newLevel, matchesPlayed: 0, wins: 0, losses: 0, draws: 0,
        goalsScored: 0, goalsConceded: 0, fouls: 0, corners: 0,
        opponents: [...LEAGUE_TEAMS].sort(() => Math.random() - 0.5).slice(0, MATCH_COUNT),
        status: 'active', v2Reset: true, aiStandings: JSON.stringify(newTeams),
        playoffBracket: null,
      };
      const bonus = w >= PROMOTE_WINS ? (currentLeagueConfig?.rewardCoins || settings.leagueWinRewardCoins || 500) : 0;
      const updates: any = { league: nl };
      if (bonus > 0) updates.coins = (playerData.coins || 0) + bonus;
      await setDoc(doc(firestore!, 'users', user.id), updates, { merge: true });
      setAITeams(newTeams); setBracket(null); setTab('table');
      if (w >= PROMOTE_WINS) confetti({ particleCount: 200, spread: 90, origin: { y: 0.6 }, colors: ['#fbbf24', '#ffffff', '#22c55e'] });
      toast({
        title: t('league.newSeasonStarted'),
        description: t('league.newSeasonLeagueLabel', { name: sortedLeagues[newLevel]?.name || t('league.genericLeague') })
          + (bonus > 0 ? t('league.newSeasonBonusSuffix', { amount: bonus }) : ''),
      });
    } finally { setIsLoading(false); }
  };

  const resultType = isSeasonOver ? (league.wins >= PROMOTE_WINS ? 'promote' : league.wins <= RELEGATE_WINS ? 'relegate' : 'stay') : null;
  const visibleRows = showAll ? standings : standings.slice(Math.max(0, playerPos - 8), Math.min(standings.length, playerPos + 7));

  // ─────────────────────────────────────────────────────────────────
  return (
    <div className="screen relative">
      <FcBackground />
      <div className="relative z-10 flex flex-col h-full">
        <FcScreenHeader
          title={leagueName}
          subtitle={t('mainMenu.career')}
          onBack={() => setCurrentScreen('menu')}
          right={
            <div className="fc-chip bg-white/10 text-white text-base">
              <Shield className="h-4 w-4 text-[#00ff85]" />
              {t('league.ratingLabel')} <span className="fc-title text-xl text-[#ffc83d]">{squadRating.toFixed(1)}</span>
            </div>
          }
        />

        <div className="screen-content overflow-y-auto pb-10">
          <div className="max-w-3xl mx-auto mb-4" data-tutorial-id="league-table">
            <div className="flex gap-1 p-1 bg-black/40 rounded-full border border-white/10">
              {([['match', 'ZÁPAS'], ['table', 'TABULKA & PLAY-OFF'], ['ranks', 'LIGY']] as const).map(([k, n]) => (
                <button key={k} onClick={() => setView(k)} className={`flex-1 py-2 rounded-full fc-head text-sm tracking-wider transition ${view === k ? 'bg-[#00ff85] text-black' : 'text-white/60 hover:text-white'}`}>{n}</button>
              ))}
            </div>
          </div>
          <div className="max-w-3xl mx-auto grid grid-cols-1 gap-6 items-start">

            {/* ═════ LEVÝ SLOUPEC: výsledek sezóny, další zápas, statistiky ═════ */}
            <div className="space-y-5">

              {view === 'match' && (<>
              {isSeasonOver && resultType && (
                <FcPanel
                  className="fc-enter p-6 text-center"
                  style={{ background: resultType === 'promote' ? 'linear-gradient(120deg,#0a3d22,#0b1a12)' : resultType === 'relegate' ? 'linear-gradient(120deg,#4a1212,#1a0b0b)' : 'linear-gradient(120deg,#0e2a4a,#0a121c)' }}
                >
                  {resultType === 'promote' ? <ArrowUpCircle className="mx-auto h-12 w-12 text-[#00ff85]" /> : resultType === 'relegate' ? <ArrowDownCircle className="mx-auto h-12 w-12 text-red-400" /> : <MinusCircle className="mx-auto h-12 w-12 text-[#1a8cff]" />}
                  <div className="fc-title text-4xl text-white mt-2">{resultType === 'promote' ? t('league.promoted') : resultType === 'relegate' ? t('league.relegated') : t('league.staying')}</div>
                  <div className="text-white/60 text-sm mt-1">{t('league.seasonEndedSummary', { wins: league.wins, draws: league.draws, losses: league.losses })}</div>
                  <FcButton className="mt-4" onClick={handleNewSeason}>{t('league.newLeague')}</FcButton>
                </FcPanel>
              )}

              {/* DALŠÍ ZÁPAS — velká karta (hráč  VS  soupeř) */}
              <FcPanel className="fc-enter p-0 overflow-hidden" data-tutorial-id="league-stats">
                <div className="px-6 pt-4 pb-2 flex items-center justify-between">
                  <div className="fc-title text-2xl text-white flex items-center gap-2">
                    <Trophy className="h-6 w-6 text-[#ffc83d]" /> {isRegularDone ? t('league.finalRegularSeason') : t('league.leagueStatus')}
                  </div>
                  <div className="text-sm font-bold text-white/60">{league.matchesPlayed}/{MATCH_COUNT}</div>
                </div>
                <div className="px-6 pb-3">
                  <Progress value={(league.matchesPlayed / MATCH_COUNT) * 100} className="h-2 bg-white/10" />
                  <div className="mt-2 text-xs text-white/45">
                    {isRegularDone
                      ? t('league.regularSeasonDone')
                      : t('league.seasonRulesDetail', { matches: MATCH_COUNT, promote: PROMOTE_WINS, relegate: RELEGATE_WINS })}
                  </div>
                </div>

                {!isRegularDone && !isSeasonOver && opponent && (
                  <div data-tutorial-id="league-match-card" className="relative px-6 py-5" style={{ background: 'linear-gradient(100deg, rgba(0,255,133,0.16) 0%, rgba(10,17,24,0.2) 45%, rgba(26,140,255,0.20) 100%)' }}>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="text-[0.75rem] font-bold tracking-[0.22em] uppercase text-white/55">
                        {t('league.nextOpponentRound', { round: league.matchesPlayed + 1 })}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`fc-chip ${isCurrentMatchHome ? 'bg-[#00ff85] text-black' : 'bg-white/15 text-white/70'}`}>
                          {isCurrentMatchHome ? t('league.home') : t('league.away')}
                        </span>
                        {isCurrentMatchHome && stadiumBonus > 0 && (
                          <span className="text-xs text-[#ffc83d] font-extrabold">{t('league.stadiumBonusShort', { amount: stadiumBonus })}</span>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
                      <div className="text-right">
                        <div className="fc-title text-2xl leading-tight text-white truncate">{playerTeamName}</div>
                        <div className="fc-title text-4xl text-[#00ff85] leading-none">{squadRating.toFixed(1)}</div>
                      </div>
                      <div className="fc-title text-5xl text-white/80 px-2">VS</div>
                      <div className="text-left">
                        <div className="fc-title text-2xl leading-tight text-white truncate">{opponent.name}</div>
                        <div className="fc-title text-4xl text-[#1a8cff] leading-none">{opponent.rating.toFixed(1)}</div>
                      </div>
                    </div>
                    {(() => {
                      // Klíčoví hráči soupeře (stejná sestava, jakou engine postaví: seed = délka jména)
                      let key: { n: string; p: string; o: number }[] = [];
                      try {
                        const sq = buildAwayTeamFromRating(opponent.name, opponent.rating, opponent.name.length);
                        key = [[10, 'ST'], [6, 'CM'], [2, 'CB'], [0, 'GK']].map(([i, p]: any) => ({ n: sq[i].name, p, o: sq[i].overall }));
                      } catch {}
                      return key.length ? (
                        <div className="mt-4 flex justify-center gap-2">
                          {key.map((k, i) => (
                            <div key={i} className="w-[4.2rem] rounded-lg px-1.5 py-1.5 text-center" style={{ background: 'linear-gradient(160deg,#e3b341,#1b2330)' }}>
                              <div className="fc-title text-xl leading-none text-black">{k.o}</div>
                              <div className="text-[0.6rem] font-black tracking-widest text-black/70">{k.p}</div>
                              <div className="text-[0.6rem] font-bold text-white truncate">{k.n}</div>
                            </div>
                          ))}
                        </div>
                      ) : null;
                    })()}
                  </div>
                )}

                <div className="p-5 space-y-3">
                  {!isRegularDone && !isSeasonOver && (
                    <FcButton shine className="w-full min-h-[4.2rem] text-3xl" onClick={handlePlayMatch} disabled={!opponent} data-tutorial-id="league-play-button">
                      {t('league.playMatch')}
                    </FcButton>
                  )}
                  {isPlayoffUnlocked && !bracket && playerPos <= PLAYOFF_SPOTS && (
                    <FcButton variant="gold" className="w-full" onClick={handleStartPlayoff}>
                      {t('league.startPlayoff')} (TOP 8)
                    </FcButton>
                  )}
                  {isPlayoffUnlocked && playerPos > PLAYOFF_SPOTS && !bracket && (
                    <div className="text-center text-white/50 text-sm py-1">
                      {t('league.notQualifiedForPlayoff', { pos: playerPos })}
                    </div>
                  )}
                </div>
              </FcPanel>

              {/* STATISTIKY */}
              <div className="grid grid-cols-3 gap-3">
                <FcStat label={t('league.wins')} value={league.wins} accent="#00ff85" />
                <FcStat label={t('league.draws')} value={league.draws} accent="#ffc83d" />
                <FcStat label={t('league.losses')} value={league.losses} accent="#ff5a5a" />
                <FcStat label={t('league.goals')} value={`${league.goalsScored}:${league.goalsConceded}`} />
                <FcStat label={t('league.corners')} value={league.corners} />
                <FcStat label={t('league.fouls')} value={league.fouls} />
              </div>

              </>)}
              {/* PŘEHLED LIG */}
              {view === 'ranks' && (
              <FcPanel className="p-5">
                <div className="fc-title text-xl text-white/80 mb-3">{t('league.leagueOverview')}</div>
                <div className="space-y-1.5">
                  {(sortedLeagues.length > 0
                    ? [...sortedLeagues].reverse()
                    : [...FALLBACK_LEAGUE_NAMES].map((n, i) => ({ id: String(i), name: n })).reverse()
                  ).map((lg, idx, arr) => {
                    const actualLevel = arr.length - 1 - idx;
                    const isActive = league.level === actualLevel;
                    const pct = getLeaguePct(actualLevel);
                    return (
                      <div
                        key={(lg as any).id || idx}
                        className={`flex justify-between items-center px-3 py-2 transition-all ${isActive ? 'bg-[#00ff85]/15 border-l-4 border-[#00ff85] text-white font-bold' : 'bg-white/[0.04] border-l-4 border-transparent text-white/65'}`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-xs opacity-50 w-5 font-mono">{idx + 1}.</span>
                          <span className="text-sm">{(lg as any).name || lg}</span>
                        </div>
                        <div className={`text-xs font-semibold ${isActive ? 'text-[#00ff85]' : 'opacity-60'}`}>{t('league.percentPlayers', { pct })}</div>
                      </div>
                    );
                  })}
                </div>
              </FcPanel>
              )}
            </div>

            {/* ═════ PRAVÝ SLOUPEC: tabulka + play-off ═════ */}
            {view === 'table' && (
            <FcPanel className="fc-enter p-0 overflow-hidden">
              <div className="p-4 pb-3">
                <FcTabs
                  value={tab}
                  onChange={(k) => { if (k === 'playoff' && !isPlayoffUnlocked) return; setTab(k); }}
                  tabs={[
                    { key: 'table' as const, label: t('league.leagueTable') },
                    { key: 'playoff' as const, label: <>{t('league.leaguePlayoff')}{!isPlayoffUnlocked && <span className="ml-1 text-[0.6rem] opacity-70">{t('league.playoffAfter')}</span>}</>, disabled: !isPlayoffUnlocked },
                  ]}
                />
              </div>

              {tab === 'table' && (
                <div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-[0.7rem] font-extrabold uppercase tracking-wider bg-black/30" style={{ color: 'rgba(255,255,255,0.45)' }}>
                        <th className="py-2 px-2 text-center w-9">{t('league.tablePos')}</th>
                        <th className="py-2 px-3 text-left">{t('common.team')}</th>
                        <th className="py-2 px-1 text-center">{t('league.tableP')}</th>
                        <th className="py-2 px-1 text-center text-[#00ff85]">{t('league.tableW')}</th>
                        <th className="py-2 px-1 text-center text-[#ffc83d]">{t('league.tableD')}</th>
                        <th className="py-2 px-1 text-center text-red-400">{t('league.tableL')}</th>
                        <th className="py-2 px-1 text-center hidden sm:table-cell">{t('league.tableScore')}</th>
                        <th className="py-2 px-3 text-center font-black text-white">{t('league.tablePts')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRows.map(row => {
                        const isMe = (row as any).isPlayer;
                        return (
                          <tr
                            key={row.id}
                            className="transition-colors"
                            style={{
                              background: isMe ? 'linear-gradient(90deg, rgba(0,255,133,0.22), rgba(0,255,133,0.04))' : row.pos % 2 ? 'rgba(255,255,255,0.025)' : 'transparent',
                              borderLeft: isMe ? '4px solid #00ff85' : row.pos <= PLAYOFF_SPOTS ? '4px solid rgba(26,140,255,0.7)' : '4px solid transparent',
                            }}
                          >
                            <td className="py-2.5 px-2 text-center fc-title text-lg text-white/60">{row.pos}</td>
                            <td className={`py-2.5 px-3 max-w-[140px] truncate font-bold ${isMe ? 'text-[#00ff85]' : 'text-white'}`}>{row.name}</td>
                            <td className="py-2.5 px-1 text-center text-xs text-white/55">{row.w + row.d + row.l}</td>
                            <td className="py-2.5 px-1 text-center text-xs text-[#00ff85] font-bold">{row.w}</td>
                            <td className="py-2.5 px-1 text-center text-xs text-[#ffc83d]">{row.d}</td>
                            <td className="py-2.5 px-1 text-center text-xs text-red-400">{row.l}</td>
                            <td className="py-2.5 px-1 text-center text-xs hidden sm:table-cell text-white/45">{row.gf}:{row.ga}</td>
                            <td className="py-2.5 px-3 text-center fc-title text-xl text-white">{row.w * 3 + row.d}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <div className="flex gap-4 px-4 py-2 text-[0.65rem] font-extrabold uppercase tracking-wider bg-black/30" style={{ color: 'rgba(255,255,255,0.4)' }}>
                    <span className="text-[#ffc83d]">{t('league.promoteZone')}</span>
                    <span className="text-[#1a8cff]">{t('league.playoffZone')}</span>
                    <span className="text-red-400">{t('league.relegateZone')}</span>
                  </div>
                  {standings.length > 15 && (
                    <div className="p-3">
                      <button onClick={() => setShowAll(v => !v)} className="w-full flex items-center justify-center gap-2 py-2 text-xs font-bold bg-white/[0.06] hover:bg-white/10 text-white/60 transition-colors">
                        {showAll ? <><ChevronUp className="w-3.5 h-3.5" />{t('common.showLess')}</> : <><ChevronDown className="w-3.5 h-3.5" />{t('league.fullTable')} ({standings.length} {t('league.teams')})</>}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {tab === 'playoff' && bracket && (
                <PlayoffView
                  bracket={bracket}
                  playerTeam={playerTeamName}
                  currentStage={bracket.stage}
                  subTab={playoffSubTab}
                  setSubTab={setPlayoffSubTab}
                  standings={standings}
                  onPlayQF={handlePlayQF}
                  onPlaySF={handlePlaySF}
                  onPlayFinal={handlePlayFinal}
                />
              )}
              {tab === 'playoff' && !bracket && isPlayoffUnlocked && (
                <div className="flex flex-col items-center py-10 gap-3">
                  <Trophy className="w-12 h-12 text-[#ffc83d] opacity-60" />
                  <p className="text-white/55 text-sm">{t('league.startPlayoffHere')}</p>
                </div>
              )}
              {tab === 'playoff' && !isPlayoffUnlocked && (
                <div className="flex flex-col items-center py-10 gap-3">
                  <div className="text-3xl">🔒</div>
                  <p className="text-white/55 text-sm text-center">{t('league.playoffUnlock')} {MATCH_COUNT} {t('league.roundsLabel')}</p>
                  <div className="fc-title text-3xl text-white/50">{league.matchesPlayed}/{MATCH_COUNT}</div>
                </div>
              )}
            </FcPanel>
            )}

          </div>
        </div>
      </div>
    </div>
  );
}
