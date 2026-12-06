"use client";
import { FcBackground, FcScreenHeader } from "@/components/fc-ui";

import { useState, useMemo, useEffect } from "react";
import type { PlayerData, GameConfig, User } from "@/lib/definitions";
import type { Match3DResult } from "@/match3d/types";
import { buildWCMatch3DConfig } from "@/match3d/buildTeams";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useFirestore } from "@/firebase";
import { doc, setDoc, getDoc } from "firebase/firestore";
import { ChevronLeft, ChevronRight, Swords, RotateCcw } from "lucide-react";
import { NationalKit } from "@/components/kit-svg";
import { grantUnlock } from "@/lib/cosmetics";
import {
  WC_TEAMS, WC_GROUPS, WC_REWARDS, type WCTeam, type WCPlayerState,
  type WCGroupMatchResult, type WCRound, type AllGroupsData, type TeamGroupStats,
  type BracketMatch, type PlayoffBracket, type GroupMatchScores, type GroupMatchScore,
} from "@/lib/world-cup-data";
import { useLanguage } from "@/lib/i18n-context";

// ── Mapování ID týmu → ISO 2-písmenný kód pro flagcdn.com ──────
const CC_MAP: Record<string, string> = {
  mex:'mx', rsa:'za', kor:'kr', cze:'cz', can:'ca', sui:'ch', qat:'qa', bih:'ba',
  bra:'br', mar:'ma', hai:'ht', sco:'gb-sct', usa:'us', par:'py', aus:'au', tur:'tr',
  ger:'de', cuw:'cw', civ:'ci', ecu:'ec', ned:'nl', jpn:'jp', tun:'tn', swe:'se',
  bel:'be', egy:'eg', irn:'ir', nzl:'nz', esp:'es', cpv:'cv', ksa:'sa', uru:'uy',
  fra:'fr', sen:'sn', nor:'no', irq:'iq', arg:'ar', alg:'dz', aut:'at', jor:'jo',
  por:'pt', uzb:'uz', col:'co', cod:'cd', eng:'gb-eng', cro:'hr', gha:'gh', pan:'pa',
};

/** Obrázkové vlaječky přes flagcdn.com — žádné emoji, funguje i na iOS WebView */
function FlagImg({ id, name, size = 'sm' }: { id: string; name: string; size?: 'sm' | 'md' | 'lg' }) {
  const cc = CC_MAP[id] ?? id;
  const cls = size === 'lg' ? 'w-9 h-6' : size === 'md' ? 'w-7 h-[18px]' : 'w-5 h-3.5';
  return (
    <img
      src={`https://flagcdn.com/w40/${cc}.png`}
      alt={name}
      className={`${cls} object-cover rounded-sm inline-block flex-shrink-0 align-middle`}
    />
  );
}

interface WorldCupScreenProps {
  playerData: PlayerData;
  gameConfig: GameConfig;
  user: User;
  setCurrentScreen: (s: any) => void;
  setIsLoading: (b: boolean) => void;
  setMatch3DState: (s: {
    config: import('@/match3d/types').Match3DEngineConfig;
    onComplete: (r: Match3DResult) => void | Promise<void>;
  } | null) => void;
}

// ── Konstanty ──────────────────────────────────────────────────
const ENTRY_FEE = 100;
const ALL_GROUPS = 'ABCDEFGHIJKL'.split('');

/**
 * Verze schématu turnajových dat.
 * Zvyšuj toto číslo vždy, když se změní struktura WCPlayerState
 * (přidání playoffBracket, allGroupsData, BracketMatch atd.).
 * Stará data s nižší verzí se při načtení automaticky vymažou.
 */
const WC_SCHEMA_VERSION = 4;

/** Ověří, zda je uložený stav kompatibilní s aktuálním schématem */
function isStateValid(s: WCPlayerState | undefined): boolean {
  if (!s) return false;
  if ((s as any)._schemaVersion !== WC_SCHEMA_VERSION) return false;
  // Minimální struktura pro skupinovou fázi
  if (!s.schedule || s.schedule.length !== 3) return false;
  if (s.matchesPlayed === undefined) return false;
  return true;
}

/** Přeloží kód kola (r32/r16/qf/sf/final/eliminated/champion) na zobrazený název. */
function getRoundName(round: string, t: (path: string, vars?: Record<string, string | number>) => string): string {
  switch (round) {
    case 'r32': return t('tournaments.worldCup.roundOf32');
    case 'r16': return t('tournaments.worldCup.roundOf16');
    case 'qf': return t('tournaments.worldCup.quarterfinal');
    case 'sf': return t('tournaments.worldCup.semifinal');
    case 'final': return t('tournaments.worldCup.final');
    case 'eliminated': return t('tournaments.worldCup.eliminated');
    case 'champion': return t('tournaments.worldCup.worldChampion');
    default: return round;
  }
}

// ── Pomocné funkce ─────────────────────────────────────────────

function calcPoints(m: WCGroupMatchResult | null): number {
  if (!m || !m.played) return 0;
  return m.won ? 3 : m.draw ? 1 : 0;
}

/**
 * OVR-vážená simulace AI zápasu.
 * 1 OVR rozdíl = +6 % šance na výhru (cap 90/10).
 * Výsledky jsou konzistentní se zjištěným výsledkem (výhra/remíza/prohra).
 * ~10–15 % šance na fotbalový zázrak slabšího týmu zachována.
 */
function simulateAIvAI(teamA: WCTeam, teamB: WCTeam): { ga: number; gb: number } {
  const diff = teamA.ovr - teamB.ovr;

  // Pravděpodobnosti výsledku
  const winProbA  = Math.min(0.90, Math.max(0.10, 0.5 + diff * 0.06));
  const drawProb  = Math.max(0.03, 0.20 - Math.abs(diff) * 0.012);
  const lossProbA = Math.max(0.02, 1 - winProbA - drawProb);
  // Renormalizace kvůli min-clampům
  const tot = winProbA + drawProb + lossProbA;
  const wA = winProbA / tot;
  const dr = drawProb / tot;

  const r = Math.random();
  let ga: number, gb: number;

  if (r < wA) {
    // TeamA vyhraje — margin roste s OVR rozdílem
    const marginBonus = diff > 5 ? (Math.random() < 0.45 ? 1 : 0) : 0;
    const margin = 1 + (Math.random() < 0.30 ? 1 : 0) + marginBonus;
    gb = Math.random() < 0.55 ? 0 : 1;
    ga = gb + margin;
  } else if (r < wA + dr) {
    // Remíza — 0:0, 1:1 nebo 2:2
    ga = Math.random() < 0.45 ? 0 : Math.random() < 0.75 ? 1 : 2;
    gb = ga;
  } else {
    // TeamB vyhraje (zázrak)
    const margin = 1 + (Math.random() < 0.20 ? 1 : 0);
    ga = Math.random() < 0.60 ? 0 : 1;
    gb = ga + margin;
  }

  return { ga, gb };
}

/** Náhodně zamíchá pole a vrátí nové — Fisher-Yates */
function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── Skupinová simulace ─────────────────────────────────────────

/** Pořadí párů pro každé ze 3 kol (indexy do WC_GROUPS[group]) */
const ROUND_PAIRS: [number, number][][] = [
  [[0, 1], [2, 3]],
  [[0, 2], [1, 3]],
  [[0, 3], [1, 2]],
];

/** Inicializuje prázdné statistiky pro všech 48 týmů */
function initAllGroupsData(): AllGroupsData {
  const data: AllGroupsData = {};
  for (const [groupKey, teams] of Object.entries(WC_GROUPS)) {
    data[groupKey] = {};
    for (const t of teams) {
      data[groupKey][t.id] = { played: 0, pts: 0, gf: 0, ga: 0, form: [null, null, null] };
    }
  }
  return data;
}

/** Zaznamená výsledek zápasu do allGroupsData pro oba týmy */
function recordMatch(
  data: AllGroupsData,
  groupKey: string,
  homeId: string, awayId: string,
  homeGoals: number, awayGoals: number,
  roundIdx: number,
) {
  const wonHome = homeGoals > awayGoals;
  const draw = homeGoals === awayGoals;
  for (const [id, gf, ga, won] of [
    [homeId, homeGoals, awayGoals, wonHome],
    [awayId, awayGoals, homeGoals, !wonHome && !draw],
  ] as [string, number, number, boolean][]) {
    const s = data[groupKey]?.[id];
    if (!s) continue;
    s.played++;
    s.gf += gf;
    s.ga += ga;
    s.pts += won ? 3 : draw ? 1 : 0;
    s.form[roundIdx] = won ? 'W' : draw ? 'D' : 'L';
  }
}

/**
 * Simuluje jedno kolo (roundIdx) ve všech 12 skupinách.
 * Pro skupinu hráče bere jeho skutečný výsledek a simuluje zbylý pár.
 * Pro ostatních 11 skupin simuluje oba páry AI vs AI.
 * Vrací aktualizovaná allGroupsData A groupMatchScores s výsledky tohoto kola.
 */
function simulateAllGroupsRound(
  roundIdx: number,
  myGroup: string,
  myTeamId: string,
  myOppId: string,
  myHomeGoals: number,
  myAwayGoals: number,
  prevData: AllGroupsData,
  prevScores?: GroupMatchScores,
): { allGroupsData: AllGroupsData; groupMatchScores: GroupMatchScores } {
  // deep copy aby mutace neovlivnily React state
  const data: AllGroupsData = JSON.parse(JSON.stringify(prevData));
  const scores: GroupMatchScores = JSON.parse(JSON.stringify(prevScores ?? {}));

  // Firestore nepodporuje nested arrays — klíčujeme kolo jako string "0"/"1"/"2"
  function addScore(groupKey: string, homeId: string, awayId: string, homeGoals: number, awayGoals: number) {
    if (!scores[groupKey]) scores[groupKey] = {};
    const roundKey = String(roundIdx);
    if (!scores[groupKey][roundKey]) scores[groupKey][roundKey] = [];
    scores[groupKey][roundKey].push({ homeId, awayId, homeGoals, awayGoals });
  }

  for (const [groupKey, teams] of Object.entries(WC_GROUPS)) {
    if (groupKey === myGroup) {
      // ── Skupina hráče ──────────────────────────────────────
      // 1. Skutečný výsledek hráče
      recordMatch(data, groupKey, myTeamId, myOppId, myHomeGoals, myAwayGoals, roundIdx);
      addScore(groupKey, myTeamId, myOppId, myHomeGoals, myAwayGoals);

      // 2. Zbývající pár (dva týmy, kteří nejsou hráč ani jeho soupeř)
      const others = teams.filter(t => t.id !== myTeamId && t.id !== myOppId);
      if (others.length === 2) {
        const r = simulateAIvAI(others[0], others[1]);
        recordMatch(data, groupKey, others[0].id, others[1].id, r.ga, r.gb, roundIdx);
        addScore(groupKey, others[0].id, others[1].id, r.ga, r.gb);
      }
    } else {
      // ── Ostatních 11 skupin — oba páry tohoto kola ─────────
      for (const [i, j] of ROUND_PAIRS[roundIdx] ?? []) {
        const tA = teams[i], tB = teams[j];
        if (!tA || !tB) continue;
        const r = simulateAIvAI(tA, tB);
        recordMatch(data, groupKey, tA.id, tB.id, r.ga, r.gb, roundIdx);
        addScore(groupKey, tA.id, tB.id, r.ga, r.gb);
      }
    }
  }
  return { allGroupsData: data, groupMatchScores: scores };
}

/** Seřazené pořadí týmů ve skupině podle bodů, rozdílu gólů, vstřelených gólů */
function getGroupStandings(groupKey: string, allGroupsData?: AllGroupsData) {
  const teams = WC_GROUPS[groupKey] ?? [];
  return [...teams].sort((a, b) => {
    const sa = allGroupsData?.[groupKey]?.[a.id];
    const sb = allGroupsData?.[groupKey]?.[b.id];
    const ptsA = sa?.pts ?? 0, ptsB = sb?.pts ?? 0;
    const gdA = (sa?.gf ?? 0) - (sa?.ga ?? 0);
    const gdB = (sb?.gf ?? 0) - (sb?.ga ?? 0);
    const gfA = sa?.gf ?? 0, gfB = sb?.gf ?? 0;
    return ptsB - ptsA || gdB - gdA || gfB - gfA;
  }).map(t => ({ team: t, stats: allGroupsData?.[groupKey]?.[t.id] ?? null }));
}

// ── Playoff bracket helpers ──────────────────────────────────────

/** Skupinová párování pro R32 (6 párů skupin) */
const GROUP_BRACKET_PAIRS: [string, string][] = [
  ['A','B'], ['C','D'], ['E','F'], ['G','H'], ['I','J'], ['K','L'],
];

/** Vygeneruje 16 zápasů R32 z výsledků skupinové fáze */
function generateR32Bracket(allGroupsData: AllGroupsData, userTeamId: string): BracketMatch[] {
  // Zjisti pořadí v každé skupině
  const standings: Record<string, WCTeam[]> = {};
  for (const gk of Object.keys(WC_GROUPS)) {
    standings[gk] = getGroupStandings(gk, allGroupsData).map(({ team }) => team);
  }

  // Seřaď 3. místa a vezmi nejlepších 8
  const thirdPlace = Object.entries(standings).map(([gk, teams]) => {
    const t = teams[2];
    if (!t) return null;
    const s = allGroupsData[gk]?.[t.id];
    return { team: t, pts: s?.pts ?? 0, gd: (s?.gf ?? 0) - (s?.ga ?? 0), gf: s?.gf ?? 0 };
  }).filter(Boolean as unknown as <T>(x: T | null) => x is T)
    .sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf)
    .slice(0, 8).map(x => x.team);

  const matches: BracketMatch[] = [];
  let idx = 0;

  // 12 zápasů ze 6 skupinových párů (každý pár dá 2 zápasy)
  for (const [gA, gB] of GROUP_BRACKET_PAIRS) {
    const wA = standings[gA]?.[0];
    const rB = standings[gB]?.[1];
    const wB = standings[gB]?.[0];
    const rA = standings[gA]?.[1];
    if (wA && rB) matches.push({ id: `r32_${idx++}`, homeId: wA.id, awayId: rB.id, played: false });
    if (wB && rA) matches.push({ id: `r32_${idx++}`, homeId: wB.id, awayId: rA.id, played: false });
  }

  // 4 zápasy z nejlepších 8 třetích míst
  for (let i = 0; i < 4; i++) {
    const t1 = thirdPlace[i * 2];
    const t2 = thirdPlace[i * 2 + 1];
    if (t1 && t2) matches.push({ id: `r32_${idx++}`, homeId: t1.id, awayId: t2.id, played: false });
  }

  // Pojistka: pokud hráč není v pavouku, přidej ho na konec
  const inBracket = matches.some(m => m.homeId === userTeamId || m.awayId === userTeamId);
  if (!inBracket && matches.length > 0) {
    // Nahraď home v posledním zápase hráčovým týmem
    matches[matches.length - 1].homeId = userTeamId;
  }

  return matches;
}

/** Simuluje všechny AI zápasy v daném kole (přeskočí zápasy uživatele) */
function simulateAIRoundMatches(matches: BracketMatch[], userTeamId: string): BracketMatch[] {
  return matches.map(m => {
    if (m.played) return m;
    if (m.homeId === userTeamId || m.awayId === userTeamId) return m; // uživatelův zápas
    if (!m.homeId || !m.awayId) return m; // TBD

    const homeTeam = WC_TEAMS.find(t => t.id === m.homeId);
    const awayTeam = WC_TEAMS.find(t => t.id === m.awayId);
    if (!homeTeam || !awayTeam) return m;

    const result = simulateAIvAI(homeTeam, awayTeam);
    // V knockout neexistují remízy — při remíze OVR-vážená penalty (lepší tým má výhodu)
    const ovrDiff = homeTeam.ovr - awayTeam.ovr;
    const penaltyFavour = Math.min(0.75, Math.max(0.25, 0.5 + ovrDiff * 0.025));
    const winnerId = result.ga > result.gb ? m.homeId
      : result.ga < result.gb ? m.awayId
      : (Math.random() < penaltyFavour ? m.homeId : m.awayId);

    return { ...m, homeGoals: result.ga, awayGoals: result.gb, winnerId: winnerId!, played: true };
  });
}

/** Z výsledků aktuálního kola vygeneruje páry pro další kolo */
function advanceToNextRound(prevMatches: BracketMatch[], nextRound: WCRound): BracketMatch[] {
  const nextMatches: BracketMatch[] = [];
  for (let i = 0; i < prevMatches.length; i += 2) {
    const w1 = prevMatches[i]?.winnerId ?? null;
    const w2 = prevMatches[i + 1]?.winnerId ?? null;
    nextMatches.push({
      id: `${nextRound}_${i / 2}`,
      homeId: w1,
      awayId: w2,
      played: false,
    });
  }
  return nextMatches;
}

/** Najde uživatelův zápas v daném kole */
function findUserMatch(matches: BracketMatch[], userTeamId: string): BracketMatch | undefined {
  return matches.find(m => m.homeId === userTeamId || m.awayId === userTeamId);
}

// ── Hook pro detekci landscape módu (výška < 500px) ─────────────
function useIsLandscape() {
  const [ls, setLs] = useState(false);
  useEffect(() => {
    const check = () => setLs(typeof window !== 'undefined' && window.innerHeight < 500);
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, []);
  return ls;
}

// ═══════════════════════════════════════════════════════════════
// Hlavní komponenta
// ═══════════════════════════════════════════════════════════════
export default function WorldCupScreen({
  playerData, gameConfig, user, setCurrentScreen, setIsLoading, setMatch3DState,
}: WorldCupScreenProps) {
  const { toast } = useToast();
  const firestore = useFirestore();
  const { t } = useLanguage();

  const [phase, setPhase] = useState<'select' | 'group' | 'knockout' | 'done'>('select');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [wcState, setWcState] = useState<WCPlayerState | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeGroupTab, setActiveGroupTab] = useState<string>('A');
  const [showPlayoff, setShowPlayoff] = useState(false);
  const [playoffSubTab, setPlayoffSubTab] = useState<WCRound>('r32');

  const allTeams = useMemo(() => WC_TEAMS, []);
  const selectedTeam = allTeams[selectedIdx];
  const isLandscape = useIsLandscape();

  // ── Auto-load při otevření obrazovky ──────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!firestore) return;
      try {
        const d = await getDoc(doc(firestore, 'users', user.id));
        if (cancelled || !d.exists()) return;
        const existing = d.data()?.worldCupState as WCPlayerState | undefined;

        // ── Tvrdý reset: stará nebo poškozená data → okamžitě vymaž ──────
        // Aktivuje se vždy, když schéma neodpovídá WC_SCHEMA_VERSION.
        // Hráč se vrátí na výběr týmu a může začít čistý turnaj za 100 coinů.
        if (existing && !isStateValid(existing)) {
          await setDoc(doc(firestore, 'users', user.id), { worldCupState: null }, { merge: true });
          // Stav je smazán — hráč uvidí výběr týmu (phase zůstane 'select')
          return;
        }

        if (!existing || !existing.coinsDeducted) return;

        if (!cancelled) {
          setWcState(existing);
          const myTeam = WC_TEAMS.find(t => t.id === existing!.teamId);
          if (myTeam) setActiveGroupTab(myTeam.group);
          if (existing.completed) {
            setPhase('done');
          } else if (existing.knockoutRound && existing.knockoutRound !== 'eliminated') {
            setPhase('knockout');
          } else {
            setPhase('group');
          }
        }
      } catch { /* ignoruj */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // ── Firebase helpers ──────────────────────────────────────────
  const loadState = async (): Promise<WCPlayerState | null> => {
    if (!firestore) return null;
    try {
      const d = await getDoc(doc(firestore, 'users', user.id));
      if (!d.exists()) return null;
      return (d.data()?.worldCupState as WCPlayerState) ?? null;
    } catch { return null; }
  };

  const saveState = async (s: WCPlayerState) => {
    if (!firestore) return;
    await setDoc(doc(firestore, 'users', user.id), { worldCupState: s }, { merge: true });
    setWcState(s);
  };

  const clearState = async () => {
    if (!firestore) return;
    await setDoc(doc(firestore, 'users', user.id), { worldCupState: null }, { merge: true });
    setWcState(null);
  };

  const awardCoins = async (amount: number, reason: string) => {
    if (!firestore || amount <= 0) return;
    const newCoins = (playerData.coins ?? 0) + amount;
    await setDoc(doc(firestore, 'users', user.id), { coins: newCoins }, { merge: true });
    toast({ title: t('tournaments.worldCup.amountCoins', { amount }), description: reason });
  };

  // ── Vstup do turnaje ──────────────────────────────────────────
  const handleEnter = async () => {
    if ((playerData.coins ?? 0) < ENTRY_FEE) {
      toast({ variant: 'destructive', title: t('tournaments.worldCup.lowCoins'), description: t('tournaments.worldCup.entryFeeDetail', { fee: ENTRY_FEE }) });
      return;
    }
    setLoading(true);
    try {
      const existing = await loadState();
      if (existing && existing.coinsDeducted && !existing.completed) {
        // Aktivní turnaj — rovnou vstup bez placení
        setWcState(existing);
        const myTeam = WC_TEAMS.find(t => t.id === existing.teamId);
        if (myTeam) setActiveGroupTab(myTeam.group);
        setPhase(existing.knockoutRound && existing.knockoutRound !== 'eliminated' ? 'knockout' : 'group');
        return;
      }

      // Nový turnaj — odečti vstupné
      await setDoc(doc(firestore!, 'users', user.id), { coins: (playerData.coins ?? 0) - ENTRY_FEE }, { merge: true });

      // Vygeneruj NÁHODNÝ PEVNÝ KALENDÁŘ ze 3 soupeřů ve skupině
      const opponents = WC_GROUPS[selectedTeam.group].filter(t => t.id !== selectedTeam.id);
      const schedule = shuffled(opponents.map(t => t.id)) as [string, string, string];

      const newState: WCPlayerState = {
        teamId: selectedTeam.id,
        enteredAt: Date.now(),
        coinsDeducted: true,
        schedule,
        matchesPlayed: 0,
        groupPoints: 0, groupGF: 0, groupGA: 0, groupRank: null,
        groupMatches: { m1: null, m2: null, m3: null },
        qualified: false,
        knockoutRound: null,
        knockoutMatches: {},
        coinsEarned: 0,
        completed: false,
        allGroupsData: initAllGroupsData(),
        // Verze schématu — při neshodě se stav při příštím načtení automaticky resetuje
        ...(({ _schemaVersion: WC_SCHEMA_VERSION } as any)),
      };
      await saveState(newState);
      setActiveGroupTab(selectedTeam.group);
      setPhase('group');
    } catch {
      toast({ variant: 'destructive', title: t('common.error'), description: t('tournaments.worldCup.failedToEnter') });
    } finally {
      setLoading(false);
    }
  };

  // ── Reset turnaje ─────────────────────────────────────────────
  const handleReset = async () => {
    setLoading(true);
    try {
      await clearState();
      setPhase('select');
      setShowPlayoff(false);
    } catch {
      toast({ variant: 'destructive', title: t('tournaments.worldCup.resetError'), description: t('tournaments.worldCup.tryAgainSimple') });
    } finally {
      setLoading(false);
    }
  };

  // ── Spuštění skupinového zápasu (podle pevného kalendáře) ─────
  const playNextGroupMatch = () => {
    if (!wcState) return;
    if (!wcState.schedule || wcState.schedule.length !== 3) {
      toast({ variant: 'destructive', title: t('tournaments.worldCup.calendarLoading'), description: t('tournaments.worldCup.tryAgainLater') });
      return;
    }
    const myTeam = WC_TEAMS.find(t => t.id === wcState.teamId)!;
    const matchIndex = wcState.matchesPlayed ?? 0; // 0, 1 nebo 2
    const oppId = wcState.schedule[matchIndex];
    const opp = WC_TEAMS.find(t => t.id === oppId)!;
    const mKey = (['m1', 'm2', 'm3'] as const)[matchIndex];

    // WC config — hráči + dresy PŘÍMO z PDF databáze, ligový tým 100% zablokován
    const config = buildWCMatch3DConfig(myTeam, opp, false);

    setMatch3DState({
      config,
      onComplete: async (result) => {
        setIsLoading(true);
        try {
          const won = result.homeGoals > result.awayGoals;
          const draw = result.homeGoals === result.awayGoals;
          const m: WCGroupMatchResult = { played: true, homeGoals: result.homeGoals, awayGoals: result.awayGoals, won, draw };

          // Simuluj kolo ve všech 12 skupinách (odstraní otazníky v tabulkách)
          const prevGroupsData = wcState.allGroupsData ?? initAllGroupsData();
          const simResult = simulateAllGroupsRound(
            matchIndex,
            myTeam.group,
            wcState.teamId,
            opp.id,
            result.homeGoals,
            result.awayGoals,
            prevGroupsData,
            wcState.groupMatchScores,
          );

          const updated: WCPlayerState = {
            ...wcState,
            matchesPlayed: matchIndex + 1,
            groupMatches: { ...wcState.groupMatches, [mKey]: m },
            allGroupsData: simResult.allGroupsData,
            groupMatchScores: simResult.groupMatchScores,
          };

          const m1 = updated.groupMatches.m1;
          const m2 = updated.groupMatches.m2;
          const m3 = updated.groupMatches.m3;
          updated.groupPoints = calcPoints(m1) + calcPoints(m2) + calcPoints(m3);
          updated.groupGF = (m1?.homeGoals ?? 0) + (m2?.homeGoals ?? 0) + (m3?.homeGoals ?? 0);
          updated.groupGA = (m1?.awayGoals ?? 0) + (m2?.awayGoals ?? 0) + (m3?.awayGoals ?? 0);

          if (m1?.played && m2?.played && m3?.played) {
            await finishGroupStage(updated);
          } else {
            await saveState(updated);
          }
        } finally {
          setIsLoading(false);
        }
      },
    });
  };

  const finishGroupStage = async (state: WCPlayerState) => {
    const myTeam = WC_TEAMS.find(t => t.id === state.teamId)!;
    const agd = state.allGroupsData ?? initAllGroupsData();

    // Rank z allGroupsData (simulace probíhala kolo po kole)
    const myGroupStandings = getGroupStandings(myTeam.group, agd);
    const rank = myGroupStandings.findIndex(({ team }) => team.id === myTeam.id) + 1;
    const qualified = rank <= 2;

    const updated: WCPlayerState = { ...state, groupRank: rank, qualified };

    if (!qualified) {
      updated.completed = true;
      updated.knockoutRound = 'eliminated';
      toast({ title: t('tournaments.worldCup.eliminated'), description: t('tournaments.worldCup.rankNoAdvance', { rank, group: myTeam.group }) });
      await saveState(updated);
      setShowPlayoff(true);
      setPhase('done');
      return;
    }

    // Generuj R32 pavouk ze skutečných skupinových výsledků
    const r32Matches = generateR32Bracket(agd, myTeam.id);
    updated.playoffBracket = { r32: { matches: r32Matches } };
    updated.knockoutRound = 'r32';

    toast({ title: t('tournaments.advancedTitle'), description: t('tournaments.worldCup.rankAdvance', { rank, group: myTeam.group }) });
    await saveState(updated);
    setShowPlayoff(true);
    setPlayoffSubTab('r32');
    setPhase('knockout');
  };

  // ── Knockout zápas ────────────────────────────────────────────
  const playKnockout = (round: WCRound) => {
    if (!wcState?.playoffBracket) return;
    const myTeam = WC_TEAMS.find(t => t.id === wcState.teamId)!;
    const roundData = wcState.playoffBracket[round];
    if (!roundData) return;

    const userMatch = findUserMatch(roundData.matches, myTeam.id);
    if (!userMatch || !userMatch.homeId || !userMatch.awayId) return;

    const isHome = userMatch.homeId === myTeam.id;
    const oppId = isHome ? userMatch.awayId : userMatch.homeId;
    const opp = WC_TEAMS.find(t => t.id === oppId);
    if (!opp) return;

    const config = buildWCMatch3DConfig(myTeam, opp, true);

    setMatch3DState({
      config,
      onComplete: async (result) => {
        setIsLoading(true);
        try {
          const won = result.homeGoals > result.awayGoals || result.penaltyWinner === 'H';
          const rounds: WCRound[] = ['r32', 'r16', 'qf', 'sf', 'final'];
          const nextRound = rounds[rounds.indexOf(round) + 1] as WCRound | undefined;

          // Aktualizuj uživatelův zápas v pavouku
          const updatedRoundMatches = roundData.matches.map(m => {
            if (m.id !== userMatch.id) return m;
            return {
              ...m,
              homeGoals: result.homeGoals,
              awayGoals: result.awayGoals,
              winnerId: won ? myTeam.id : oppId,
              played: true,
            };
          });

          // Simuluj AI zápasy tohoto kola
          const fullySimulated = simulateAIRoundMatches(updatedRoundMatches, myTeam.id);

          const updated: WCPlayerState = {
            ...wcState,
            knockoutMatches: {
              ...wcState.knockoutMatches,
              [round]: { played: true, homeGoals: result.homeGoals, awayGoals: result.awayGoals, won, draw: false },
            },
            playoffBracket: {
              ...wcState.playoffBracket,
              [round]: { matches: fullySimulated },
            },
          };

          if (won) {
            if (round === 'final') {
              const coins = WC_REWARDS.final;
              updated.coinsEarned += coins;
              updated.knockoutRound = 'champion';
              updated.completed = true;
              try { grantUnlock('kit', 'wc_' + wcState.teamId); } catch { /* */ }
              await saveState(updated);
              await awardCoins(coins, t('tournaments.worldCup.worldCupWinner'));
              setPhase('done');
            } else {
              // Vygeneruj páry pro další kolo
              const nextMatches = advanceToNextRound(fullySimulated, nextRound!);
              updated.knockoutRound = nextRound ?? 'champion';
              updated.playoffBracket = {
                ...updated.playoffBracket,
                [nextRound!]: { matches: nextMatches },
              };
              await saveState(updated);
              setPlayoffSubTab(nextRound!);
              toast({ title: t('tournaments.worldCup.advancedToRound', { round: getRoundName(nextRound!, t) }), description: `${result.homeGoals}:${result.awayGoals}` });
            }
          } else {
            const coins = WC_REWARDS[round];
            updated.coinsEarned += coins;
            updated.knockoutRound = 'eliminated';
            updated.completed = true;
            await saveState(updated);
            await awardCoins(coins, t('tournaments.worldCup.eliminatedIn', { round: getRoundName(round, t) }));
            setPhase('done');
          }
        } finally {
          setIsLoading(false);
        }
      },
    });
  };

  // ═══════════════════════════════════════════════════════════════
  // RENDER — výběr týmu
  // ═══════════════════════════════════════════════════════════════
  if (phase === 'select') {
    return (
      <div className="screen relative fc-skin">
        <FcBackground />
        <FcScreenHeader title={t('tournaments.worldCup.screenTitle')} subtitle="FIFA WORLD CUP 2026" onBack={() => setCurrentScreen('menu')} />
        <div
          className="screen-content bg-muted/40 relative z-10 flex items-center justify-center"
          style={isLandscape ? { maxHeight: '75vh', overflowY: 'auto', padding: '6px 12px', gap: 8 } : { flexDirection: 'column', gap: 20, paddingTop: 24, paddingBottom: 24 }}
        >
          {/* Landscape: vodorovné řazení (karusel vlevo, info vpravo + tlačítko) */}
          <div className={isLandscape ? 'flex gap-4 items-center w-full max-w-2xl' : 'flex flex-col items-center gap-5 w-full max-w-sm'}>

            {/* Karusel týmů */}
            <div className={isLandscape ? 'flex-1 min-w-0' : 'w-full'}>
              <div className="flex items-center gap-2 justify-center">
                <Button variant="ghost" size="icon" onClick={() => setSelectedIdx(i => (i - 1 + allTeams.length) % allTeams.length)}>
                  <ChevronLeft className={isLandscape ? 'h-4 w-4' : 'h-6 w-6'} />
                </Button>
                <Card className="flex-1 text-center">
                  <CardHeader className={isLandscape ? 'pb-1 pt-2' : 'pb-2'}>
                    <div className={isLandscape ? 'mb-0.5' : 'mb-1'}><FlagImg id={selectedTeam.id} name={selectedTeam.name} size={isLandscape ? 'md' : 'lg'} /></div>
                    <div className={isLandscape ? 'text-base font-bold' : 'text-xl font-bold'}>{selectedTeam.name}</div>
                    <div className="text-xs text-muted-foreground">{t('tournaments.worldCup.groupOvr', { group: selectedTeam.group, ovr: selectedTeam.ovr })}</div>
                  </CardHeader>
                  <CardContent className={isLandscape ? 'text-xs pb-2 px-2' : 'text-sm space-y-1 pb-4'}>
                    <div className="flex justify-between px-2 items-center">
                      <span className="text-muted-foreground text-xs">{t('tournaments.worldCup.kitLabel')}</span>
                      <NationalKit id={selectedTeam.id} number="10" className={isLandscape ? 'w-14 h-[76px] drop-shadow-lg' : 'w-20 h-[108px] drop-shadow-lg'} />
                    </div>
                    {!isLandscape && (
                      <div className="text-xs text-muted-foreground pt-1 border-t mt-2">
                        {t('tournaments.worldCup.opponentsLabel', { names: WC_GROUPS[selectedTeam.group].filter(t => t.id !== selectedTeam.id).map(t => t.name).join(' · ') })}
                      </div>
                    )}
                    {[...selectedTeam.players].sort((a, b) => b.overall - a.overall).slice(0, isLandscape ? 2 : 3).map(p => (
                      <div key={p.name} className="flex justify-between px-2 text-xs">
                        <span className="font-medium">{p.pos} {p.name}</span>
                        <span className="text-yellow-600 font-bold">{p.overall}</span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
                <Button variant="ghost" size="icon" onClick={() => setSelectedIdx(i => (i + 1) % allTeams.length)}>
                  <ChevronRight className={isLandscape ? 'h-4 w-4' : 'h-6 w-6'} />
                </Button>
              </div>
            </div>

            {/* Skupinové přepínače + tlačítko (landscape: vpravo, portrait: pod karuselem) */}
            <div className={isLandscape ? 'w-[42%] flex flex-col gap-2' : 'w-full flex flex-col items-center gap-3'}>
              <div className="flex flex-wrap gap-1 justify-center">
                {ALL_GROUPS.map(g => (
                  <Button key={g} variant={selectedTeam.group === g ? 'default' : 'outline'} size="sm"
                    className={isLandscape ? 'w-7 h-7 p-0 text-[10px]' : 'w-8 h-8 p-0 text-xs'}
                    onClick={() => { const first = allTeams.find(t => t.group === g); if (first) setSelectedIdx(allTeams.indexOf(first)); }}>
                    {g}
                  </Button>
                ))}
              </div>
              <Button
                className={`btn-game w-full ${isLandscape ? 'text-sm h-10' : 'text-lg h-14'} gap-1`}
                disabled={loading || (playerData.coins ?? 0) < ENTRY_FEE}
                onClick={handleEnter}
              >
                {loading ? t('tournaments.worldCup.entering') : <><FlagImg id={selectedTeam.id} name={selectedTeam.name} />{t('tournaments.worldCup.playForFee', { fee: ENTRY_FEE })}</>}
              </Button>
              {(playerData.coins ?? 0) < ENTRY_FEE && (
                <p className="text-destructive text-xs text-center">{t('tournaments.worldCup.notEnoughCoinsDetail', { coins: playerData.coins ?? 0, fee: ENTRY_FEE })}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════
  // RENDER — skupinová fáze
  // ═══════════════════════════════════════════════════════════════
  if (phase === 'group' && wcState) {
    const myTeam = WC_TEAMS.find(t => t.id === wcState.teamId)!;
    const myGroup = myTeam.group;
    const viewGroup = WC_GROUPS[activeGroupTab] ?? WC_GROUPS[myGroup];
    const allPlayed = wcState.matchesPlayed >= 3;

    // Pojistka: schedule může chybět u starých stavů (asynchronní Firebase load)
    if (!wcState.schedule || wcState.schedule.length !== 3) {
      return (
        <div className="screen relative fc-skin">
          <FcBackground />
          <FcScreenHeader title={t('tournaments.worldCup.screenTitle')} onBack={() => setCurrentScreen('menu')} />
          <div className="screen-content relative z-10 flex items-center justify-center">
            <p className="text-muted-foreground animate-pulse">{t('tournaments.worldCup.loadingSchedule')}</p>
          </div>
        </div>
      );
    }

    // Zápasy jako statický přehled výsledků podle pevného kalendáře
    const scheduleMatches = wcState.schedule.map((oppId, idx) => {
      const opp = WC_TEAMS.find(t => t.id === oppId) ?? WC_TEAMS[0];
      const resultKey = (['m1', 'm2', 'm3'] as const)[idx];
      return { round: idx + 1, opp, result: wcState.groupMatches[resultKey] };
    });

    // Příští zápas
    const nextMatchIdx = wcState.matchesPlayed ?? 0; // 0, 1, 2
    const nextOpp = nextMatchIdx < 3 ? (WC_TEAMS.find(t => t.id === wcState.schedule[nextMatchIdx]) ?? null) : null;

    return (
      <div className="screen relative fc-skin">
        <FcBackground />
        <FcScreenHeader
          title={myTeam.name}
          subtitle={`FIFA WORLD CUP · ${t('tournaments.worldCup.groupWord')} ${myGroup}`}
          onBack={() => setCurrentScreen('menu')}
          right={<FlagImg id={myTeam.id} name={myTeam.name} />}
        />

        {/* Přehled fází turnaje */}
        <div className="flex items-center justify-center gap-1 px-3 pb-1 text-[10px] font-bold tracking-wider relative z-10 flex-shrink-0">
          {['SKUPINA', '1/16', '1/8', 'ČTVRTFINÁLE', 'SEMIFINÁLE', 'FINÁLE'].map((n, i) => (
            <span key={n} className="flex items-center gap-1"><span className={i === 0 ? 'text-[#00ff85]' : 'text-white/35'}>{n}</span>{i < 5 && <span className="text-white/20">›</span>}</span>
          ))}
        </div>

        {/* TABS skupiny A–L + PLAY-OFF */}
        <GroupTabs
          myGroup={myGroup}
          activeTab={activeGroupTab}
          showPlayoff={showPlayoff}
          playoffUnlocked={allPlayed}
          onSelectGroup={(g) => { setShowPlayoff(false); setActiveGroupTab(g); }}
          onSelectPlayoff={() => setShowPlayoff(true)}
        />

        {/* Vycentrovaný nadpis aktivní skupiny / PLAY-OFF */}
        <div className="w-full text-center fc-title text-2xl tracking-[0.2em] text-[#00ff85] py-1 px-4 flex-shrink-0 relative z-10">
          {showPlayoff ? t('tournaments.worldCup.playoffWord').toUpperCase() : `${t('tournaments.worldCup.groupWord').toUpperCase()} ${activeGroupTab}`}
        </div>

        {/* ── Striktně vertikální layout pro všechna rozlišení + scroll-lock ── */}
        <div
          className="screen-content bg-muted/40 max-w-2xl mx-auto w-full"
          style={{ maxHeight: '74vh', overflowY: 'auto', WebkitOverflowScrolling: 'touch', paddingTop: 6, paddingBottom: 12 }}
        >
          {!showPlayoff ? (
            <div className="flex flex-col w-full gap-3 px-2">

              {/* 0. PŘÍŠTÍ ZÁPAS (nahoře — hlavní akce) — jen pro vlastní skupinu */}
              {activeGroupTab === myGroup && (
                <>
                  {nextOpp && !allPlayed ? (
                    <Card className="fc-panel fc-panel-accent border-[#00ff85]/60 text-white">
                      <CardContent className="pt-4 pb-4 flex flex-col items-center gap-3">
                        <div className="text-xs text-muted-foreground font-medium uppercase tracking-wider">
                          {t('tournaments.worldCup.nextMatchRound', { round: nextMatchIdx + 1 })}
                        </div>
                        <div className="flex items-center gap-3 text-lg font-bold">
                          <span className="flex items-center gap-1">
                            <FlagImg id={myTeam.id} name={myTeam.name} size="md" />
                            <span>{myTeam.name}</span>
                          </span>
                          <span className="text-muted-foreground text-sm">vs</span>
                          <span className="flex items-center gap-1">
                            <FlagImg id={nextOpp.id} name={nextOpp.name} size="md" />
                            <span>{nextOpp.name}</span>
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-muted-foreground">
                          <span>
                            <NationalKit id={myTeam.id} compact showShorts={false} className="inline-block w-7 h-7 align-middle" />
                            {' '}{t('common.ovr')} {myTeam.ovr}
                          </span>
                          <span>vs</span>
                          <span>
                            <NationalKit id={nextOpp.id} compact showShorts={false} className="inline-block w-7 h-7 align-middle" />
                            {' '}{t('common.ovr')} {nextOpp.ovr}
                          </span>
                        </div>
                        <Button className="btn-game w-full max-w-xs text-base h-12 gap-2" onClick={playNextGroupMatch}>
                          <Swords className="h-4 w-4" /> {t('league.playMatch')}
                        </Button>
                      </CardContent>
                    </Card>
                  ) : allPlayed ? (
                    <div className="rounded-xl bg-[#07151c]/90 backdrop-blur border border-green-500/30 p-3 text-center">
                      <div className="text-green-400 font-bold text-sm">{t('tournaments.worldCup.groupStageDone')}</div>
                      <div className="text-white/50 text-xs mt-1">{t('tournaments.worldCup.goToPlayoffTab')}</div>
                    </div>
                  ) : null}
                </>
              )}

              {/* 1. Livesport tabulka skupiny — plná šířka */}
              <LivesportTable
                groupKey={activeGroupTab}
                myTeamId={activeGroupTab === myGroup ? myTeam.id : undefined}
                allGroupsData={wcState.allGroupsData}
              />

              {/* 2. Box výsledků zápasů skupiny — vždy viditelný */}
              <GroupMatchesBox
                groupKey={activeGroupTab}
                groupMatchScores={wcState.groupMatchScores}
                myTeamId={activeGroupTab === myGroup ? myTeam.id : undefined}
              />

              {/* 3. Kalendář zápasů — jen pro vlastní skupinu */}
              {activeGroupTab === myGroup && (
                <Card className="fc-panel border-white/10 text-white">
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs">{t('tournaments.worldCup.groupCalendar', { group: myGroup })}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 pb-3">
                    {scheduleMatches.map(({ round, opp, result }) => (
                      <div key={round} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1 flex-1">
                          <span className="text-muted-foreground w-5">{round}.</span>
                          <FlagImg id={myTeam.id} name={myTeam.name} />
                          <span className="text-muted-foreground">vs</span>
                          <FlagImg id={opp.id} name={opp.name} />
                          <span className="truncate max-w-[70px]">{opp.name}</span>
                          <span className="inline-block w-2.5 h-2.5 rounded-sm border border-gray-300 ml-0.5" style={{ background: opp.shirtColor }} />
                        </div>
                        {result?.played ? (
                          <span className={`font-bold ${result.won ? 'text-green-500' : result.draw ? 'text-yellow-500' : 'text-red-500'}`}>
                            {result.homeGoals}:{result.awayGoals} {result.won ? '✓' : result.draw ? '=' : '✗'}
                          </span>
                        ) : (
                          <span className="text-muted-foreground italic text-[10px]">
                            {round === nextMatchIdx + 1 ? t('tournaments.worldCup.nextTime') : t('tournaments.worldCup.pending')}
                          </span>
                        )}
                      </div>
                    ))}
                    <div className="flex justify-around pt-2 border-t text-center text-xs">
                      <div><div className="font-bold">{wcState.groupPoints}</div><div className="text-muted-foreground">{t('tournaments.worldCup.ptsAbbr')}</div></div>
                      <div><div className="font-bold">{wcState.groupGF}</div><div className="text-muted-foreground">{t('tournaments.worldCup.goalsForAbbr')}</div></div>
                      <div><div className="font-bold">{wcState.groupGA}</div><div className="text-muted-foreground">{t('tournaments.worldCup.goalsAgainstAbbr')}</div></div>
                      <div><div className="font-bold">{wcState.groupGF - wcState.groupGA > 0 ? '+' : ''}{wcState.groupGF - wcState.groupGA}</div><div className="text-muted-foreground">{t('tournaments.worldCup.diffAbbr')}</div></div>
                    </div>
                  </CardContent>
                </Card>
              )}

            </div>
          ) : (
            <PlayoffView wcState={wcState} myTeam={myTeam} onPlay={playKnockout} subTab={playoffSubTab} onSubTab={setPlayoffSubTab} />
          )}
        </div>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════
  // RENDER — knockout fáze
  // ═══════════════════════════════════════════════════════════════
  if (phase === 'knockout' && wcState) {
    const myTeam = WC_TEAMS.find(t => t.id === wcState.teamId)!;

    return (
      <div className="screen relative fc-skin">
        <FcBackground />
        <FcScreenHeader title={myTeam.name} subtitle={`FIFA WORLD CUP · ${t('tournaments.worldCup.playoffWord')}`} onBack={() => setCurrentScreen('menu')} right={<FlagImg id={myTeam.id} name={myTeam.name} />} />

        <GroupTabs
          myGroup={myTeam.group}
          activeTab={activeGroupTab}
          showPlayoff={true}
          playoffUnlocked={true}
          onSelectGroup={(g) => { setShowPlayoff(false); setActiveGroupTab(g); setPhase('group'); }}
          onSelectPlayoff={() => setShowPlayoff(true)}
        />

        <div className="screen-content bg-muted/40 relative z-10 space-y-3 max-w-lg mx-auto">
          <PlayoffView wcState={wcState} myTeam={myTeam} onPlay={playKnockout} subTab={playoffSubTab} onSubTab={setPlayoffSubTab} />
          <Card>
            <CardContent className="pt-2 pb-2 text-xs text-muted-foreground space-y-1">
              <div>{t('tournaments.worldCup.extraTimeRule')}</div>
              <div>{t('tournaments.worldCup.rewardsLine')}</div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════
  // RENDER — konec turnaje
  // ═══════════════════════════════════════════════════════════════
  if (phase === 'done' && wcState) {
    const myTeam = WC_TEAMS.find(t => t.id === wcState.teamId)!;
    const isChamp = wcState.knockoutRound === 'champion';

    return (
      <div className="screen relative fc-skin">
        <FcBackground />
        <FcScreenHeader title={t('tournaments.worldCup.resultScreenTitle')} subtitle="FIFA WORLD CUP" onBack={() => setCurrentScreen('menu')} />

        {/* Výsledkový panel */}
        <div className="fc-panel relative z-10 mx-4 border-b px-4 py-4 flex flex-col items-center gap-2 text-center">
          {isChamp ? (
            <>
              <div className="text-6xl animate-bounce">🏆</div>
              <div className="text-2xl font-black text-yellow-600">{t('tournaments.worldCup.worldChampionCaps')}</div>
              <div className="text-lg flex items-center gap-2"><FlagImg id={myTeam.id} name={myTeam.name} /> {myTeam.name}</div>
              <div className="text-green-600 font-bold">{t('tournaments.worldCup.amountCoins', { amount: wcState.coinsEarned })}</div>
              <div className="flex flex-col items-center gap-1 mt-1">
                <NationalKit id={myTeam.id} number="10" showShorts={false} compact className="h-28 w-auto" />
                <div className="text-xs font-bold text-yellow-600">Kit unlocked: {myTeam.name} Home</div>
              </div>
            </>
          ) : (
            <>
              <div className="mb-1"><FlagImg id={myTeam.id} name={myTeam.name} size="lg" /></div>
              <div className="text-xl font-bold">{myTeam.name}</div>
              <div className="text-muted-foreground text-sm">
                {!wcState.qualified && wcState.groupRank
                  ? t('tournaments.worldCup.rankNoAdvance2', { rank: wcState.groupRank, group: myTeam.group })
                  : getRoundName(wcState.knockoutRound ?? 'eliminated', t)}
              </div>
              {wcState.coinsEarned > 0 && <div className="text-yellow-600 font-bold">{t('tournaments.worldCup.amountCoins', { amount: wcState.coinsEarned })}</div>}
            </>
          )}
          <Button variant="destructive" className="mt-3 gap-2" onClick={handleReset} disabled={loading}>
            <RotateCcw className="h-4 w-4" />
            {loading ? t('tournaments.worldCup.resetting') : t('tournaments.worldCup.resetTournament', { fee: ENTRY_FEE })}
          </Button>
        </div>

        {/* Tabs — dál si prohlíží skupiny a pavouka */}
        <GroupTabs
          myGroup={myTeam.group}
          activeTab={activeGroupTab}
          showPlayoff={showPlayoff}
          playoffUnlocked={true}
          onSelectGroup={(g) => { setShowPlayoff(false); setActiveGroupTab(g); }}
          onSelectPlayoff={() => setShowPlayoff(true)}
        />

        <div className="flex-1 overflow-y-auto bg-muted/40 p-3 max-w-lg mx-auto w-full space-y-3">
          {!showPlayoff ? (
            <LivesportTable
              groupKey={activeGroupTab}
              myTeamId={activeGroupTab === myTeam.group ? myTeam.id : undefined}
              allGroupsData={wcState.allGroupsData}
            />
          ) : (
            <PlayoffView wcState={wcState} myTeam={myTeam} onPlay={() => {}} subTab={playoffSubTab} onSubTab={setPlayoffSubTab} readOnly />
          )}
        </div>
      </div>
    );
  }

  return null;
}

// ═══════════════════════════════════════════════════════════════
// Tabs komponenta (skupiny A–L + PLAY-OFF)
// ═══════════════════════════════════════════════════════════════
function GroupTabs({
  myGroup, activeTab, showPlayoff, playoffUnlocked,
  onSelectGroup, onSelectPlayoff,
}: {
  myGroup: string;
  activeTab: string;
  showPlayoff: boolean;
  playoffUnlocked: boolean;
  onSelectGroup: (g: string) => void;
  onSelectPlayoff: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div
      className="flex gap-2 px-4 py-2 bg-black/40 border-b border-white/10 relative z-10"
      style={{
        overflowX: 'auto',
        flexWrap: 'nowrap',
        WebkitOverflowScrolling: 'touch',
        scrollbarWidth: 'none',       // Firefox
        msOverflowStyle: 'none',      // IE/Edge
      }}
    >
      {/* Webkit scrollbar hide */}
      <style>{`.wc-tabs-row::-webkit-scrollbar{display:none}`}</style>
      {ALL_GROUPS.map(g => {
        const isMyGroup = g === myGroup;
        const isActive = !showPlayoff && activeTab === g;
        return (
          <button key={g} onClick={() => onSelectGroup(g)}
            className={`flex-shrink-0 min-w-[36px] px-3 py-1.5 rounded-md text-sm fc-title tracking-wider -skew-x-6 transition-colors whitespace-nowrap ${
              isActive
                ? (isMyGroup ? 'bg-[#ffc83d] text-black' : 'bg-[#00ff85] text-black')
                : (isMyGroup ? 'border border-[#ffc83d] text-[#ffc83d]' : 'border border-white/15 text-white/60')
            }`}>
            {g}
          </button>
        );
      })}
      {playoffUnlocked && (
        <button onClick={onSelectPlayoff}
          className={`flex-shrink-0 px-3 py-1 rounded text-xs font-bold transition-colors whitespace-nowrap ${
            showPlayoff ? 'bg-primary text-primary-foreground' : 'border border-border text-muted-foreground'
          }`}>
          {t('tournaments.worldCup.playoffWord').toUpperCase()}
        </button>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// PlayoffView — Livesport pavouk s postupným odhalením
// ═══════════════════════════════════════════════════════════════
function PlayoffView({
  wcState, myTeam, onPlay, subTab, onSubTab, readOnly = false,
}: {
  wcState: WCPlayerState;
  myTeam: WCTeam;
  onPlay: (round: WCRound) => void;
  subTab: WCRound;
  onSubTab: (r: WCRound) => void;
  readOnly?: boolean;
}) {
  const { t } = useLanguage();
  const rounds: WCRound[] = ['r32', 'r16', 'qf', 'sf', 'final'];
  const currentRound = wcState.knockoutRound as WCRound | 'eliminated' | 'champion';
  const bracket = wcState.playoffBracket ?? {};

  // Přepínací pásek pod-záložek
  const subTabLabels: Record<WCRound, string> = {
    r32: 'R32', r16: 'R16', qf: 'QF', sf: 'SF', final: 'FIN',
  };

  return (
    <div className="space-y-3">
      {/* Sub-tabs */}
      <div className="flex gap-1 overflow-x-auto pb-1">
        {rounds.map(r => {
          const hasData = !!bracket[r];
          const isActive = subTab === r;
          return (
            <button
              key={r}
              onClick={() => hasData && onSubTab(r)}
              disabled={!hasData}
              className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                isActive
                  ? 'bg-orange-500 text-white'
                  : hasData
                  ? 'bg-white/10 text-white hover:bg-white/20'
                  : 'bg-white/5 text-white/20 cursor-not-allowed'
              }`}
            >
              {subTabLabels[r]}
            </button>
          );
        })}
      </div>

      {/* Zápasy zvoleného kola */}
      <div className="space-y-2">
        {(bracket[subTab]?.matches ?? []).map((m, idx) => {
          const homeTeam = m.homeId ? WC_TEAMS.find(t => t.id === m.homeId) : null;
          const awayTeam = m.awayId ? WC_TEAMS.find(t => t.id === m.awayId) : null;
          const isUserMatch = m.homeId === myTeam.id || m.awayId === myTeam.id;
          const isCurrentRoundActive = subTab === currentRound && !readOnly;
          const canPlay = isCurrentRoundActive && isUserMatch && !m.played;

          // Barva pozadí
          const bg = isUserMatch
            ? (m.played
               ? (m.winnerId === myTeam.id ? 'bg-green-500/10 border-green-500/30' : 'bg-red-500/10 border-red-500/30')
               : 'bg-orange-500/10 border-orange-500/50')
            : (m.played
               ? 'bg-white/3 border-white/5'
               : 'bg-white/5 border-white/10');

          return (
            <div
              key={m.id}
              className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${bg} ${isUserMatch ? 'ring-1 ring-orange-400/30' : ''}`}
            >
              {/* Zápas info */}
              <div className="flex-1 min-w-0">
                <div className="text-[10px] text-white/40 mb-1 font-mono">
                  {getRoundName(subTab, t)} · {t('tournaments.worldCup.matchNumber', { n: idx + 1 })}
                </div>
                <div className="flex items-center gap-2">
                  {/* Home */}
                  <span className="flex items-center gap-1 text-sm font-bold">
                    {homeTeam ? (
                      <>
                        <FlagImg id={homeTeam.id} name={homeTeam.name} />
                        <span className={homeTeam.id === myTeam.id ? 'text-[#00ff85]' : 'text-white'}>
                          {homeTeam.name}
                        </span>
                      </>
                    ) : (
                      <span className="text-white/30 italic text-xs">{t('tournaments.worldCup.unknownWinnerHome')}</span>
                    )}
                  </span>

                  {/* Skóre nebo vs */}
                  <span className="text-white/50 text-xs font-mono px-1">
                    {m.played
                      ? <span className="font-black text-white">{m.homeGoals}:{m.awayGoals}</span>
                      : <span className="text-white/30">vs</span>
                    }
                  </span>

                  {/* Away */}
                  <span className="flex items-center gap-1 text-sm font-bold">
                    {awayTeam ? (
                      <>
                        <FlagImg id={awayTeam.id} name={awayTeam.name} />
                        <span className={awayTeam.id === myTeam.id ? 'text-[#00ff85]' : 'text-white'}>
                          {awayTeam.name}
                        </span>
                      </>
                    ) : (
                      <span className="text-white/30 italic text-xs">{t('tournaments.worldCup.unknownWinnerAway')}</span>
                    )}
                  </span>
                </div>

                {/* Výsledek / vítěz */}
                {m.played && m.winnerId && (
                  <div className="text-[10px] mt-1 flex items-center gap-1">
                    <span className="text-white/40">{t('tournaments.worldCup.advanceWord')}:</span>
                    {(() => {
                      const w = WC_TEAMS.find(t => t.id === m.winnerId);
                      return w ? (
                        <span className={`font-bold flex items-center gap-1 ${w.id === myTeam.id ? 'text-[#00ff85]' : 'text-green-400'}`}>
                          <FlagImg id={w.id} name={w.name} /> {w.name}
                        </span>
                      ) : null;
                    })()}
                  </div>
                )}
              </div>

              {/* Akce */}
              <div className="flex-shrink-0">
                {canPlay ? (
                  <Button size="sm" onClick={() => onPlay(subTab)} className="btn-game gap-1 text-xs h-8">
                    <Swords className="h-3 w-3" /> {t('tournaments.play')}
                  </Button>
                ) : m.played ? (
                  <span className={`text-xs font-bold ${m.winnerId === myTeam.id ? 'text-green-400' : m.winnerId ? 'text-red-400' : 'text-white/50'}`}>
                    {m.winnerId === myTeam.id ? '✓' : m.winnerId ? '✗' : '—'}
                  </span>
                ) : (
                  <span className="text-[10px] text-white/25 italic">{t('tournaments.worldCup.pending')}</span>
                )}
              </div>
            </div>
          );
        })}

        {/* Prázdný stav pro TBD kola */}
        {!bracket[subTab] && (
          <div className="text-center py-6 text-white/30 text-sm">
            {t('tournaments.worldCup.roundLocksUntilPrevious')}
          </div>
        )}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// FormBox — barevné políčko výsledku zápasu
// ═══════════════════════════════════════════════════════════════
/** FormBox — barevné políčko formy, compact prop zmenšuje o ~25 % */
function FormBox({ result, compact = false }: { result: string | null; compact?: boolean }) {
  const size = compact ? 'w-[13px] h-[13px] text-[7px]' : 'w-[18px] h-[18px] text-[9px]';
  if (!result) {
    return (
      <span className={`inline-flex items-center justify-center ${size} rounded font-bold bg-white/10 text-white/40`}>
        –
      </span>
    );
  }
  const cfg = result === 'W'
    ? 'bg-green-500 text-white'
    : result === 'D'
    ? 'bg-yellow-400 text-black'
    : 'bg-red-500 text-white';
  return (
    <span className={`inline-flex items-center justify-center ${size} rounded font-black ${cfg}`}>
      {result === 'W' ? '✓' : result === 'D' ? '=' : '✗'}
    </span>
  );
}

// ═══════════════════════════════════════════════════════════════
// LivesportTable — Livesport tabulka skupiny, maximální kontrast
// Sloupce: # | Tým | Z | Forma | Skóre | +/- | B
// ═══════════════════════════════════════════════════════════════
// GroupMatchesBox — Výsledky 3 kol skupinových zápasů pod tabulkou
// ═══════════════════════════════════════════════════════════════
function GroupMatchesBox({
  groupKey,
  groupMatchScores,
  myTeamId,
}: {
  groupKey: string;
  groupMatchScores?: GroupMatchScores;
  myTeamId?: string;
}) {
  const { t } = useLanguage();
  const teams = WC_GROUPS[groupKey] ?? [];
  const teamById: Record<string, WCTeam> = {};
  for (const team of teams) teamById[team.id] = team;

  return (
    <div
      style={{
        background: 'rgba(15,25,35,0.75)',
        borderRadius: 10,
        border: '1px solid rgba(255,255,255,0.08)',
        padding: '8px 10px',
        marginTop: 4,
      }}
    >
      {ROUND_PAIRS.map((pairs, roundIdx) => {
        // Kolo klíčujeme jako string ("0","1","2") — Firestore nepodporuje nested arrays
        const roundScores = groupMatchScores?.[groupKey]?.[String(roundIdx)];
        return (
          <div key={roundIdx} style={{ marginBottom: roundIdx < 2 ? 6 : 0 }}>
            <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 3 }}>
              {t('tournaments.worldCup.roundLabelShort', { n: roundIdx + 1 })}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              {pairs.map(([i, j]) => {
                const tA = teams[i];
                const tB = teams[j];
                if (!tA || !tB) return null;
                // Najdi skóre pro tento zápas v daném kole
                const score = roundScores?.find(
                  s => (s.homeId === tA.id && s.awayId === tB.id) ||
                       (s.homeId === tB.id && s.awayId === tA.id)
                );
                let homeTeam = tA, awayTeam = tB;
                let homeG: number | null = null, awayG: number | null = null;
                if (score) {
                  if (score.homeId === tA.id) {
                    homeG = score.homeGoals; awayG = score.awayGoals;
                  } else {
                    homeTeam = tB; awayTeam = tA;
                    homeG = score.homeGoals; awayG = score.awayGoals;
                  }
                }
                const isUserMatch = myTeamId && (tA.id === myTeamId || tB.id === myTeamId);
                return (
                  <div key={`${i}-${j}`} style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    background: isUserMatch ? 'rgba(255,140,0,0.10)' : 'transparent',
                    borderRadius: 5, padding: '2px 4px',
                  }}>
                    <span style={{ color: '#fff', fontSize: 10, fontWeight: 600, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 3 }}>
                      <FlagImg id={homeTeam.id} name={homeTeam.name} /> {homeTeam.name}
                    </span>
                    <span style={{
                      color: homeG !== null ? '#fff' : 'rgba(255,255,255,0.30)',
                      fontSize: 11, fontWeight: 800, padding: '0 6px', flexShrink: 0,
                    }}>
                      {homeG !== null ? `${homeG}:${awayG}` : '- : -'}
                    </span>
                    <span style={{ color: '#fff', fontSize: 10, fontWeight: 600, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'right', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 3 }}>
                      {awayTeam.name} <FlagImg id={awayTeam.id} name={awayTeam.name} />
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Automaticky se přizpůsobuje landscape módu (compact).
// ═══════════════════════════════════════════════════════════════
function LivesportTable({
  groupKey,
  myTeamId,
  allGroupsData,
}: {
  groupKey: string;
  myTeamId?: string;
  allGroupsData?: AllGroupsData;
}) {
  const { t } = useLanguage();
  const standings = getGroupStandings(groupKey, allGroupsData);
  const compact = useIsLandscape(); // kompaktní v landscape módu

  // Hodnoty závislé na compact módu (landscape = 11px, portrait = 12px)
  const fs    = compact ? '11px' : '12px';   // font-size tabulky — 11px v landscape
  const py    = compact ? '2px'  : '6px';    // padding Y buněk
  const px    = compact ? '2px'  : '4px';    // padding X buněk — landscape užší
  const hPy   = compact ? '3px'  : '6px';    // hlavička padding Y
  // flagS odstraněno — vlajky jsou nyní <FlagImg> obrázky, ne emoji
  const gap   = compact ? '[1px]' : '[2px]'; // mezera mezi form boxy

  return (
    <div className="rounded-xl overflow-hidden border border-white/10 bg-[#07151c]/90 backdrop-blur">
      {/* Hlavička tabulky */}
      <div
        className="border-b border-white/10 flex items-center"
        style={{ padding: `${hPy} 10px` }}
      >
        <span
          className="text-[#00ff85] font-black tracking-wide"
          style={{ fontSize: compact ? '10px' : '13px' }}
        >
          {t('tournaments.worldCup.groupWord').toUpperCase()} {groupKey}
        </span>
      </div>

      {/* Tabulka — overflow-x-auto skrytý, obsah musí pasovat */}
      <table className="w-full" style={{ fontSize: fs }}>
        <thead>
          <tr className="border-b border-white/10 text-center text-[#00ff85] font-bold uppercase">
            <th style={{ padding: `${hPy} ${px}`, width: 18, textAlign: 'left' }}>{t('league.tablePos')}</th>
            <th style={{ padding: `${hPy} ${px}`, textAlign: 'left' }}>{t('common.team')}</th>
            <th style={{ padding: `${hPy} ${px}`, width: 18 }}>{t('league.tableP')}</th>
            <th style={{ padding: `${hPy} ${px}`, width: compact ? 44 : 62 }}>{t('tournaments.worldCup.formAbbr')}</th>
            <th style={{ padding: `${hPy} ${px}`, width: compact ? 36 : 44 }}>{t('league.tableScore')}</th>
            <th style={{ padding: `${hPy} ${px}`, width: compact ? 24 : 30 }}>{t('tournaments.worldCup.diffAbbr')}</th>
            <th style={{ padding: `${hPy} ${px}`, width: compact ? 20 : 26, color: 'white' }}>{t('tournaments.worldCup.ptsAbbr')}</th>
          </tr>
        </thead>
        <tbody>
          {standings.map(({ team, stats }, rank) => {
            const isMe = team.id === myTeamId;
            const s = stats ?? { played: 0, pts: 0, gf: 0, ga: 0, form: [null, null, null] };
            const gd = s.gf - s.ga;
            const gdStr = gd > 0 ? `+${gd}` : String(gd);

            const borderLeft = rank < 2 ? '2px solid #22c55e' : '2px solid #ef4444';
            const rowBg = isMe ? 'rgba(255,200,61,0.12)' : rank < 2 ? 'rgba(34,197,94,0.05)' : 'rgba(239,68,68,0.05)';

            return (
              <tr
                key={team.id}
                style={{
                  borderBottom: '1px solid rgba(255,255,255,0.05)',
                  borderLeft,
                  background: rowBg,
                  outline: isMe ? '1px solid rgba(255,200,61,0.45)' : undefined,
                }}
              >
                {/* # pořadí */}
                <td style={{ padding: `${py} ${px}`, textAlign: 'center', color: 'rgba(255,255,255,0.45)', fontWeight: 500 }}>
                  {rank + 1}
                </td>

                {/* Tým */}
                <td style={{ padding: `${py} 2px` }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                    <FlagImg id={team.id} name={team.name} />
                    <span style={{ fontWeight: isMe ? 700 : 500, color: isMe ? '#ffc83d' : 'white', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: compact ? 62 : 90 }}>
                      {team.name}
                    </span>
                    {isMe && <span style={{ color: '#ffc83d', fontSize: 8, fontWeight: 900 }}>★</span>}
                  </span>
                </td>

                {/* Z */}
                <td style={{ padding: `${py} ${px}`, textAlign: 'center', color: 'rgba(255,255,255,0.55)' }}>
                  {s.played}
                </td>

                {/* Forma */}
                <td style={{ padding: `${py} ${px}` }}>
                  <span style={{ display: 'flex', gap: compact ? 1 : 2, justifyContent: 'center' }}>
                    {[0, 1, 2].map(i => (
                      <FormBox key={i} result={s.form[i] ?? null} compact={compact} />
                    ))}
                  </span>
                </td>

                {/* Skóre */}
                <td style={{ padding: `${py} ${px}`, textAlign: 'center', color: 'rgba(255,255,255,0.65)' }}>
                  {s.gf}:{s.ga}
                </td>

                {/* +/- */}
                <td style={{ padding: `${py} ${px}`, textAlign: 'center', fontWeight: 700, color: gd > 0 ? '#4ade80' : gd < 0 ? '#f87171' : 'rgba(255,255,255,0.35)' }}>
                  {gdStr}
                </td>

                {/* B — body */}
                <td style={{ padding: `${py} ${px}`, textAlign: 'center', fontWeight: 900, color: 'white', fontSize: compact ? '10px' : '12px' }}>
                  {s.pts}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Legenda — v landscape hodně kompaktní */}
      <div style={{ display: 'flex', gap: 12, padding: `${compact ? 3 : 6}px 10px`, borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: '9px', color: 'rgba(255,255,255,0.35)' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: '#22c55e' }} />{t('tournaments.worldCup.advanceWord')}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: '#ef4444' }} />{t('tournaments.worldCup.eliminated')}
        </span>
      </div>
    </div>
  );
}
