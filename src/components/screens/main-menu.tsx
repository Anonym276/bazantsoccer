
'use client';

import GoldenBootEvent from '@/components/golden-boot-event';
import type { User, PlayerData, GameConfig, Tournament, LiveEvent } from '@/lib/definitions';
import { Button } from '@/components/ui/button';
import Image from 'next/image';
import {
  Trophy,
  Shield,
  ShoppingCart,
  Gamepad2,
  Users,
  Settings,
  Volume2,
  VolumeX,
  BarChart,
  HelpCircle,
  Zap,
  Building2,
  Dumbbell,
  Swords,
  type LucideIcon,
} from 'lucide-react';
import { useAudio } from '../audio-provider';
import { useEffect, useState, useMemo, useRef } from 'react';
import { cn } from '@/lib/utils';
import { FORMATIONS } from '@/lib/definitions';
import { calculateSquadRating } from '@/lib/game-logic';
import { useLanguage } from '@/lib/i18n-context';
import LanguageFlagMenu from '@/components/language-flag-menu';
import { motion, AnimatePresence } from 'motion/react';
import { hapticLight } from '@/lib/haptics';
import MyTeam from '@/components/my-team';
import LiveEventHub from '@/components/live-event-hub';
import RisingStarsHub from '@/components/rising-stars-hub';
import DailyLogin from '@/components/daily-login';
import StarPass from '@/components/star-pass';
import AdventCalendar from '@/components/advent-calendar';
import WinterChronicle from '@/components/winter-chronicle';
import SeasonJourney from '@/components/season-journey';
import { doc, setDoc } from 'firebase/firestore';
import { useFirestore, useDatabase } from '@/firebase';
import { H2HRivals, QuickMatch } from '@/components/play-flow';
import { ChallengeModeScreen } from '@/components/challenge-mode';
import { PlayersScreen } from '@/components/players-screen';
import { ProfileCard } from '@/components/profile-card';
import { DEFAULT_CHALLENGES } from '@/components/challenge-mode';
import { LockerRoom } from '@/components/locker-room';
import { ExchangeScreen } from '@/components/exchange';
import { MarketScreen } from '@/components/market';
import PackOpening from '@/components/pack-opening';
import { uiOpen, uiBack, uiSwoosh } from '@/lib/ui-sounds';
import { FcBackground, FcIcon, TierBadge, RealBall } from '@/components/fc-ui';
import type { FcIconName } from '@/lib/fc-icons';

interface MainMenuProps {
  user: User;
  playerData: PlayerData;
  gameConfig: GameConfig;
  setCurrentScreen: (screen: any) => void;
  isOffline?: boolean;
  setPlayerData?: (pd: PlayerData) => void;
  setMatch3DState?: (s: any) => void;
  onChallenge?: (f: any) => void | Promise<void>;
  onHeadChallenge?: (f: any) => void | Promise<void>;
  onPenaltyChallenge?: (f: any) => void | Promise<void>;
}

export default function MainMenuScreen({
  user,
  playerData,
  gameConfig,
  setCurrentScreen,
  isOffline = false,
  setPlayerData,
  setMatch3DState,
  onChallenge,
  onHeadChallenge,
  onPenaltyChallenge,
}: MainMenuProps) {
  const { isMuted, toggleMute, playBackgroundMusic, playRoadMusic } = useAudio();
  const { t } = useLanguage();
  const [currentMinigameIndex, setCurrentMinigameIndex] = useState(0);
  const [currentTournamentIndex, setCurrentTournamentIndex] = useState(0);

  // Reklamní banner/karusel — VŽDY v tomto přesném pořadí (Stadion musí být první):
  // 1) Stadion (Stadium Tycoon) 2) Trénink (nový 3D Skill Games mód) 3) Zápas (Online PvP)
  // 4) Penalty (online penalty rozstřel) 5) Head Soccer (online hlavičkovaná). Kliknutím na
  // banner se hráč okamžitě přesměruje do dané sekce/módu (setCurrentScreen).
  type MenuBanner = { id: string; name: string; screen: string; image?: string; icon?: LucideIcon };
  const minigames: MenuBanner[] = [
    { id: 'stadium',     name: t('mainMenu.stadiumTycoon'), icon: Building2, screen: 'stadium' },
    { id: 'training',    name: t('minigames.trainingTitle'), icon: Dumbbell, screen: 'training' },
    { id: 'match',       name: t('mainMenu.onlineMatch'), icon: Swords, screen: 'friends' },
    { id: 'penalty',     name: t('minigames.mgPenalty'), image: '/penalty.png', screen: 'penalty' },
    { id: 'head-soccer', name: t('minigames.mgHeadsoccer'), image: '/headsoccer.png', screen: 'head-soccer' },
  ];

  const activeTournaments = useMemo(() => {
    return Object.values(gameConfig?.tournaments || {}).filter((t: Tournament) => t.active && t.endDate > Date.now());
  }, [gameConfig]);

  // World Cup je vždy první v rotaci bannerů (index 0), za ním teprve ostatní turnaje
  const banners = useMemo(() => {
    const wc = { isWC: true as const, tournament: null };
    const rest = activeTournaments.map(t => ({ isWC: false as const, tournament: t }));
    return [wc, ...rest];
  }, [activeTournaments]);

  useEffect(() => {
    playBackgroundMusic();
    const minigameInterval = setInterval(() => {
      setCurrentMinigameIndex(prev => (prev + 1) % minigames.length);
    }, 5000);
    
    const tournamentInterval = setInterval(() => {
      if (banners.length > 1) {
        setCurrentTournamentIndex(prev => (prev + 1) % banners.length);
      }
    }, 5000);

    return () => {
      clearInterval(minigameInterval);
      clearInterval(tournamentInterval);
    };
  }, [playBackgroundMusic, minigames.length, banners.length]);

  const currentBanner = banners[currentTournamentIndex] ?? banners[0];
  const isWC = currentBanner.isWC;
  const mg = minigames[currentMinigameIndex];
  const squadOvr = Math.round(calculateSquadRating(playerData.squad, gameConfig.cards, playerData));
  const go = (screen: string) => { hapticLight(); setCurrentScreen(screen); };
  const clip = (_n: string) => ({ borderRadius: '0.6rem' });

  const [playHub, setPlayHub] = useState(false);
  const [h2hOpen, setH2hOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [clubHub, setClubHub] = useState(false);
  const [myTeam, setMyTeam] = useState(false);
  const [evHub, setEvHub] = useState<LiveEvent | null>(null);
  const [dailyOpen, setDailyOpen] = useState(false);
  const [lockerTab, setLockerTab] = useState<null | 'hub' | 'kit' | 'ball' | 'boots' | 'number'>(null);
  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [marketOpen, setMarketOpen] = useState(false);
  const [packShow, setPackShow] = useState<{ ids: string[]; title: string } | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [playersOpen, setPlayersOpen] = useState(false);
  const [challengeOpen, setChallengeOpen] = useState(false);
  const [passOpen, setPassOpen] = useState(false);
  const [advOpen, setAdvOpen] = useState(false);
  const [winterOpen, setWinterOpen] = useState(false);
  const [goldenOpen, setGoldenOpen] = useState(false);
  const [gbOpen, setGbOpen] = useState(false);
  useEffect(() => { if (evHub || advOpen || winterOpen || goldenOpen || gbOpen) playRoadMusic(); else playBackgroundMusic(); }, [evHub, advOpen, winterOpen, goldenOpen, gbOpen, playRoadMusic, playBackgroundMusic]);
  let rtdb: ReturnType<typeof useDatabase> | null = null;
  try { rtdb = useDatabase(); } catch { rtdb = null; }
  let fs: ReturnType<typeof useFirestore> | null = null;
  try { fs = useFirestore(); } catch { fs = null; }
  /** uloží drobná data hráče (advent, výprava…) do Firestore */
  const saveMeta = async (patch: Record<string, any>) => {
    // jen Firestore (lokální kopii drží localStorage) — nepřepisujeme playerData, aby se neztratila souběžná odměna z grant()
    if (fs) { try { await setDoc(doc(fs, 'users', user.id), patch, { merge: true }); } catch { /* offline */ } }
  };
  const grant = async (c: number, ids: string[], extra?: { power?: number; rankPoints?: number; signingPoints?: number }) => {
    // „xp“ Síla: z každé odměny trochu (coiny/200, max 25) + případný bonus; rank-up body jen vzácně (extra.rankPoints)
    const gain = Math.min(25, Math.ceil(Math.max(0, c) / 200)) + (extra?.power || 0);
    const power = playerData.power || 0;
    // Síla patří kartám: každá karta v sestavě (a na lavičce) dostane stejný přírůstek za cokoliv, co se hraje
    const cardPower: Record<string, number> = { ...(playerData.cardPower || {}) };
    [...((playerData.squad as any[]) || []), ...(((playerData as any).bench as any[]) || [])].filter(Boolean).forEach((id: string) => { cardPower[id] = (cardPower[id] ?? power) + gain; });
    const rankPoints = (playerData.rankPoints || 0) + (extra?.rankPoints || 0);
    const signingPoints = ((playerData as any).signingPoints || 0) + (extra?.signingPoints || 0);
    const next = { ...playerData, coins: (playerData.coins || 0) + c, ownedCards: [...(playerData.ownedCards || []), ...ids], power, cardPower, rankPoints, signingPoints } as any;
    setPlayerData?.(next);
    if (fs) { try { await setDoc(doc(fs, 'users', user.id), { coins: next.coins, ownedCards: next.ownedCards, power, cardPower, rankPoints, signingPoints }, { merge: true }); } catch { /* offline */ } }
  };
  const awardCoins = (n: number, extra?: { power?: number; rankPoints?: number; signingPoints?: number }) => grant(n, [], extra);
  // Barva štítku podle OVR (nejvyšší realistické OVR v naší hře ≈ 24–25)
  const ovrTier = squadOvr >= 23 ? { bg: 'linear-gradient(160deg,#b06cff,#2a0a5a)', fg: '#fff' }
    : squadOvr >= 20 ? { bg: 'linear-gradient(160deg,#19f0c0,#0a6a5a)', fg: '#031a14' }
    : squadOvr >= 14 ? { bg: 'linear-gradient(160deg,#ffe27a,#c8901a)', fg: '#2a1a00' }
    : squadOvr >= 8 ? { bg: 'linear-gradient(160deg,#e6edf5,#8a97a8)', fg: '#101820' }
    : { bg: 'linear-gradient(160deg,#e0a070,#8a4a1e)', fg: '#2a1200' };
  const [hubTab, setHubTab] = useState('rec');
  const [bannerIdx, setBannerIdx] = useState(0);
  const [slideIdx, setSlideIdx] = useState(0);
  // Live eventy z admin panelu (gameConfig.liveEvents); bez nich výchozí dva.
  const liveEvents: LiveEvent[] = useMemo(() => {
    const cfg = Object.values(gameConfig?.liveEvents || {}).filter(e => e.active && (!e.endDate || e.endDate > Date.now()));
    if (cfg.length) return cfg.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).filter((e, i, a) => a.findIndex(x => x.id === e.id) === i);
    return ([
      { id: 'builtin-rising', name: 'RISING STARS', subtitle: 'SCOUT NOVÉ TALENTY', imageUrl: '/events/photos/p30986207.jpg', cardImageUrl: '/events/photos/p274506.jpg', screen: 'league', active: true },
      { id: 'builtin-derby', name: 'DERBY NIGHT', subtitle: 'BAŽANT LIONS VS. BAŽANT CITY', imageUrl: '/events/photos/p13048411.jpg', cardImageUrl: '/events/photos/p918798.jpg', screen: 'league', active: true },
      { id: 'builtin-gb', name: 'GOLDEN BOOT', subtitle: 'Turnaje a sezóna', imageUrl: '/events/photos/p20496252.jpg', cardImageUrl: '/events/photos/p774321.jpg', screen: 'tournaments', active: true },
      { id: 'builtin-wc', name: t('mainMenu.worldCupTitle'), subtitle: 'WORLD CUP', imageUrl: '/events/photos/p19918607.jpg', cardImageUrl: '/events/photos/p7005685.jpg', screen: 'world-cup', active: true },
    ] as LiveEvent[]).filter((e, i, a) => a.findIndex(x => x.id === e.id) === i);
  }, [gameConfig, t]);

  // Spodní lišta jako ve FC Mobile (zleva doprava)
  const bottomTabs: { name: string; screen: string; tid: string; icon: FcIconName }[] = [
    { name: 'QUESTS',   screen: 'quests',      tid: 'main-menu-quests',          icon: 'target-arrows' },
    { name: 'LEAGUES',  screen: 'league',      tid: 'main-menu-league',          icon: 'bordered-shield' },
    { name: 'MINIGAMES', screen: 'minigames', tid: 'main-menu-minigames-nav', icon: 'soccer-kick' },
    { name: 'EXCHANGE', screen: 'exchange',    tid: 'main-menu-exchange',        icon: 'trade' },
    { name: 'STORE',    screen: 'shop',        tid: 'main-menu-shop',            icon: 'shop' },
  ];
  const sideIcons: { screen: string; tid?: string; icon: FcIconName; cap: string }[] = [
    { screen: 'friends',   tid: 'main-menu-friends', icon: 'team-idea', cap: 'FRIENDS' },
    { screen: 'tournaments', tid: 'main-menu-tournaments-nav', icon: 'podium-winner', cap: 'CUPS' },
    { screen: 'training', tid: 'main-menu-training', icon: 'running-shoe', cap: 'TRAINING' },
    { screen: 'daily-login', tid: 'main-menu-daily', icon: 'scroll-unfurled', cap: 'DAILY' },
    { screen: 'star-pass', tid: 'main-menu-pass', icon: 'star-medal', cap: 'STAR PASS' },
    { screen: 'help',      tid: 'main-menu-help', icon: 'whistle', cap: 'HELP' },
  ];
  type HubCard = { title: string; sub?: string; tag?: string; screen?: string; tab?: string; act?: () => void; cta?: string; img?: string; imgFit?: 'cover' | 'contain'; fixed?: boolean; split?: { a: string; as: string; b: string; bs: string }; grad: string };
  const G = {
    rivals: 'linear-gradient(135deg,#ff3d6e 0%,#ff9d2e 35%,#7a4dff 70%,#1a8cff 100%)',
    h2h: 'linear-gradient(160deg,#c8102e 0%,#5a0f3a 60%,#10142a 100%)',
    street: 'linear-gradient(160deg,#2b2b2b 0%,#111 60%,#b6ff00 140%)',
    quick: 'linear-gradient(160deg,#0d3f7a 0%,#06141c 100%)',
    league: 'linear-gradient(160deg,#00d37a 0%,#06323a 100%)',
    wc: 'linear-gradient(135deg,#8a6a1f 0%,#f3d67a 40%,#b38728 70%,#8a6a1f 100%)',
    stadium: 'linear-gradient(160deg,#1a8cff 0%,#050b16 100%)',
    skill: 'linear-gradient(160deg,#7a4dff 0%,#10142a 100%)',
  };
  const hubTabs = [
    { key: 'rec', name: 'RECOMMENDED' },
    { key: 'div', name: 'MATCHES' },
    { key: 'live', name: 'LIVE EVENT' },
    { key: 'chr', name: 'EXTRA' },
    { key: 'fc',  name: 'ADMINISTRACE' },
  ];
  const openEvent = (e: LiveEvent) => {
    if (e.id === 'builtin-wc' || e.screen === 'world-cup' || /world cup|mistrovstv|mundial|weltmeister/i.test(e.name)) { go('world-cup'); return; }
    if (e.id === 'builtin-gb' || e.screen === 'tournaments') { setGbOpen(true); return; }
    setEvHub(e);
  };
  const evCard = (e: LiveEvent): HubCard => ({ title: e.name, sub: e.subtitle, tag: 'LIVE EVENT', cta: 'PLAY NOW', act: () => openEvent(e), screen: e.screen, img: e.cardImageUrl || e.imageUrl, imgFit: 'cover', grad: G.quick });
  const h2hCard: HubCard = { title: 'HEAD TO HEAD', sub: 'ZÁPASY ONLINE', tag: 'NEW', cta: 'PLAY', act: () => setH2hOpen(true), img: '/events/photos/p395082.jpg', imgFit: 'cover', grad: G.h2h };
  const activeChallenge = useMemo(() => {
    const admin = Object.values((gameConfig as any)?.challenges || {}).filter((c: any) => c.active && (!c.endDate || c.endDate > Date.now())) as any[];
    return (admin.length ? admin : DEFAULT_CHALLENGES)[0] as any;
  }, [gameConfig]);
  const challengeCard: HubCard = { title: activeChallenge?.name || 'CHALLENGE MODE', sub: activeChallenge?.subtitle || 'ROUNDS · REWARDS', tag: 'LIVE EVENT', cta: 'PLAY', act: () => setChallengeOpen(true), img: activeChallenge?.imageUrl || '/events/photos/p774321.jpg', imgFit: 'cover', grad: G.rivals };
  const adventCard: HubCard = { title: 'ADVENT CALENDAR', sub: '1.–24. PROSINCE', tag: 'LIVE EVENT', cta: 'OPEN', act: () => setAdvOpen(true), img: '', imgFit: 'cover', grad: G.wc };
  const winterCard: HubCard = { title: 'WINTER CHRONICLE', sub: 'BALLS · KITS · STADIUMS', tag: 'CHRONICLES', cta: 'OPEN', act: () => setWinterOpen(true), img: '', imgFit: 'cover', grad: G.quick };
  const goldenCard: HubCard = { title: 'SEASON JOURNEY', sub: 'MISSIONS · MILESTONES', tag: 'CHRONICLES', cta: 'OPEN', act: () => setGoldenOpen(true), img: '', imgFit: 'cover', grad: G.wc };
  const quickCard: HubCard = { title: 'FRIEND MATCH', sub: 'VS FRIEND', cta: 'PLAY', act: () => setQuickOpen(true), img: '/events/photos/p918798.jpg', imgFit: 'cover', grad: G.quick };
  const hubCards: Record<string, HubCard[]> = {
    rec: [
      ...liveEvents.slice(0, 2).map(evCard),
      { title: 'MATCHES', sub: 'H2H · FRIEND MATCH', tab: 'div', img: '/events/photos/p30986207.jpg', imgFit: 'cover', grad: G.league },
      { title: 'ROAD TO VICTORY', sub: 'QUIZ · CHALLENGES', screen: 'situations', img: '/events/photos/p186239.jpg', imgFit: 'cover', grad: G.skill },
    ],
    div: [h2hCard, { title: 'LEAGUE', sub: 'SEASON', screen: 'league', img: '/events/photos/p19918607.jpg', imgFit: 'cover', grad: G.league }, { title: 'TOURNAMENTS', sub: 'CUPS', screen: 'tournaments', img: '/events/photos/p20496252.jpg', imgFit: 'cover', grad: G.rivals }, { title: 'WORLD CUP', sub: 'NATIONAL TEAMS', screen: 'world-cup', img: '/events/photos/p7005685.jpg', imgFit: 'cover', grad: G.wc }, quickCard],
    live: [
      challengeCard,
      adventCard,
      winterCard,
      { title: 'SKILL TRAINING', sub: 'TRIANGLE · VS ATTACK · STRIKER', tag: 'LIVE EVENT', cta: 'PLAY', screen: 'training', img: '/events/photos/p274506.jpg', imgFit: 'cover', grad: G.quick },
      { title: 'PENALTY SHOOTOUT', sub: 'SCORE FROM THE SPOT', tag: 'LIVE EVENT', cta: 'PLAY', screen: 'penalty', img: '/events/photos/p186239.jpg', imgFit: 'cover', grad: G.quick },
      { title: 'GOALKEEPER', sub: 'SAVE THE SHOTS', tag: 'LIVE EVENT', cta: 'PLAY', screen: 'goalkeeper', img: '/events/photos/p395082.jpg', imgFit: 'cover', grad: G.quick },
      { title: 'ROAD TO VICTORY', sub: 'QUIZ · CHALLENGES', tag: 'LIVE EVENT', cta: 'PLAY', screen: 'situations', img: '/events/photos/p186239.jpg', imgFit: 'cover', grad: G.skill },
      ...liveEvents.map(evCard),
      ...activeTournaments.map(tn => /world|mistrovstv|cup 20|mundial/i.test(tn.name) ? ({ title: tn.name, sub: tn.description, screen: 'tournaments', tag: 'LIVE EVENT', img: '/events/hero-worldcup.svg', imgFit: 'cover' as const, grad: G.wc, fixed: true }) : ({ title: tn.name, sub: tn.description, screen: 'tournaments', tag: 'LIVE EVENT', img: tn.imageUrl || '', imgFit: 'cover' as const, grad: G.rivals })),
    ],
    chr: [
      winterCard,
      adventCard,
      goldenCard,
      { title: 'ROAD TO VICTORY', sub: 'QUIZ · CHALLENGES', screen: 'situations', img: '/events/photos/p186239.jpg', imgFit: 'cover', grad: G.skill },
      { title: 'SKILL TRAINING', screen: 'training', img: '/events/photos/p274506.jpg', imgFit: 'cover', grad: G.quick },
      { title: 'PENALTY', screen: 'penalty', img: '/events/photos/p186239.jpg', imgFit: 'cover', grad: G.quick },
      { title: 'HEAD SOCCER', screen: 'head-soccer', img: '/events/photos/p274506.jpg', imgFit: 'cover', grad: G.skill },
    ],
    fc: [
      { title: 'STADIUM', sub: 'MANAGER MODE', screen: 'stadium', img: '/events/photos/p395082.jpg', imgFit: 'cover', grad: G.stadium },
      { title: 'CLUB', act: () => { setPlayHub(false); setClubHub(true); }, img: '/events/photos/p19918607.jpg', imgFit: 'cover', grad: G.quick },
    ],
  };
  // žádné dva stejné obrázky vedle sebe / v jednom seznamu: duplicity a chybějící fotky se nahradí z poolu
  const IMG_POOL = useMemo(() => [
    ...[1, 3, 4, 5, 6, 7, 8, 10, 12, 13, 16].map(n => `/events/stadiums/stadium-${String(n).padStart(2, '0')}.jpg`),
    '/events/photos/p30188923.jpg', '/events/photos/p13048411.jpg', '/events/photos/p774321.jpg', '/events/photos/p918798.jpg',
  ], []);
  // Nejčastěji používané karty v Live Event záložce jdou nahoru (počítá se v localStorage)
  const [useTick, setUseTick] = useState(0);
  const bumpUse = (title: string) => { try { const m = JSON.parse(localStorage.getItem('fc_hub_use') || '{}'); m[title] = (m[title] || 0) + 1; localStorage.setItem('fc_hub_use', JSON.stringify(m)); setUseTick(x => x + 1); } catch {} };
  const hubList = useMemo(() => {
    let src = hubCards[hubTab] || [];
    if (hubTab === 'live') { try { const m = JSON.parse(localStorage.getItem('fc_hub_use') || '{}'); src = src.map((c, i) => ({ c, i })).sort((a, b) => ((m[b.c.title] || 0) - (m[a.c.title] || 0)) || (a.i - b.i)).map(x => x.c); } catch {} }
    const used = new Set<string>(src.filter(c => c.img && (c.fixed)).map(c => c.img as string));
    let pi = (hubTab.length * 5) % IMG_POOL.length;
    const nextPool = () => { for (let k = 0; k < IMG_POOL.length; k++) { const im = IMG_POOL[(pi + k) % IMG_POOL.length]; if (!used.has(im)) { pi = (pi + k + 1) % IMG_POOL.length; return im; } } return IMG_POOL[pi]; };
    return src.map(c => {
      if (c.fixed) return c;
      let img = c.img;
      if (!img || used.has(img)) img = nextPool();
      used.add(img); return { ...c, img };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hubTab, liveEvents, activeTournaments, activeChallenge, IMG_POOL, useTick]);
  // Náhodné pořadí pozadí/eventů při každém spuštění menu
  const shuffleSeed = useRef(Math.random());
  const heroBanners = useMemo(() => {
    const a = [...liveEvents]; let r = Math.floor(shuffleSeed.current * 1e9) || 1;
    const rnd = () => { r = (r * 1664525 + 1013904223) % 4294967296; return r / 4294967296; };
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }, [liveEvents]);
  const anyOverlay = challengeOpen || playersOpen || profileOpen || !!lockerTab || exchangeOpen || marketOpen || !!packShow || playHub || h2hOpen || quickOpen || clubHub || myTeam || !!evHub || dailyOpen || passOpen || advOpen || winterOpen || goldenOpen || gbOpen;
  const onBanner = (b: LiveEvent) => {
    hapticLight();
    if (b.id === 'bn-rivals') { if (setMatch3DState) setH2hOpen(true); else setPlayHub(true); return; }
    if (b.id === 'bn-tasks') { go('quests'); return; }
    openEvent(b);
  };
  useEffect(() => {
    const i = setInterval(() => setBannerIdx(p => (p + 1) % heroBanners.length), 8000);
    return () => clearInterval(i);
  }, [heroBanners.length]);
  // Banner nad CLUB/PLAY: vlastní rotace (live eventy + promo), jako ve FC Mobile
  const bannerSlides: LiveEvent[] = [
    ...heroBanners,
    { id: 'bn-rivals', name: 'MATCHES', subtitle: 'H2H · FRIEND MATCH', imageUrl: '/events/photos/p30986207.jpg', screen: 'friendly', active: true },
    { id: 'bn-tasks', name: 'DAILY TASKS', subtitle: 'ODMĚNY ZDARMA', imageUrl: '/events/photos/p274506.jpg', screen: 'quests', active: true },
  ];
  useEffect(() => {
    const i = setInterval(() => setSlideIdx(p => (p + 1) % bannerSlides.length), 3500);
    return () => clearInterval(i);
  }, [bannerSlides.length]);
  const sl = bannerSlides[slideIdx % bannerSlides.length];
  useEffect(() => { if (slideIdx > 0) uiSwoosh(); }, [slideIdx]);
  const [signedToast, setSignedToast] = useState(true);
  useEffect(() => { const i = setTimeout(() => setSignedToast(false), 3500); return () => clearTimeout(i); }, []);
  const hb = heroBanners[bannerIdx % heroBanners.length];
  const prevHb = heroBanners[(bannerIdx + heroBanners.length - 1) % heroBanners.length];

  const safe = {
    paddingLeft: 'max(0.75rem,env(safe-area-inset-left))',
    paddingRight: 'max(0.75rem,env(safe-area-inset-right))',
  } as const;
  const cut = { clipPath: 'polygon(0 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,0 100%)' } as const;

  return (
    <div className="relative h-dvh min-h-screen w-full overflow-hidden">
      <FcBackground />
      {/* Pozadí = obrázek aktuálního live eventu (jako ve FC Mobile) */}
      <img src={prevHb.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />
      <img key={`img-${hb.id}`} src={hb.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover animate-in fade-in duration-700" />
      <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg,rgba(3,9,13,.55) 0%,rgba(3,9,13,.05) 55%,rgba(3,9,13,.45) 100%)' }} />
      <style>{`@keyframes fcBallZoom{0%{transform:scale(1.05) rotate(-1.5deg)}100%{transform:scale(1.22) rotate(2deg) translateX(-2%)}}@keyframes fcGleam{0%,55%,100%{opacity:0;transform:translateX(-30%)}70%{opacity:1;transform:translateX(0)}85%{opacity:0;transform:translateX(30%)}}@keyframes fcRoll{to{transform:rotate(360deg)}}@keyframes fcShine{0%{transform:translateX(-120%) skewX(-20deg)}60%,100%{transform:translateX(320%) skewX(-20deg)}}`}</style>
      {!anyOverlay && <div key={hb.id} className="absolute left-0 bottom-[24vh] z-20 pointer-events-none pl-[max(22vh,env(safe-area-inset-left))] max-w-[46vw] animate-in fade-in slide-in-from-left-4 duration-700">
        <div className="fc-title text-[10vh] leading-[0.88] text-white drop-shadow-[0_4px_12px_rgba(0,0,0,.7)]">{hb.name}</div>
        {hb.subtitle && <div className="mt-1 text-[3vh] font-bold tracking-widest text-white/85 uppercase drop-shadow">{hb.subtitle}</div>}
        <button onClick={() => { hapticLight(); openEvent(hb); }} className="pointer-events-auto relative overflow-hidden mt-[2.2vh] h-[7.4vh] w-[44vh] rounded-full text-[3vh] font-semibold tracking-wide text-white border-[0.45vh] border-transparent shadow-[0_3px_10px_rgba(0,0,0,.5)]" style={{ background: 'linear-gradient(#050505,#1a1a1a) padding-box, linear-gradient(90deg,#e8b630,#3a3aff) border-box' }}>
          {t('mainMenu.goNow')}
          <span className="pointer-events-none absolute inset-y-0 w-1/4 bg-white/60 blur-[2px]" style={{ animation: 'fcShine 3.2s ease-in-out infinite' }} />
        </button>
      </div>}

      {signedToast && (
        <div className="absolute z-[80] left-1/2 top-[7vh] -translate-x-1/2 px-4 py-1.5 rounded-full bg-black/70 border border-white/15 text-white text-[2.2vh] animate-in fade-in slide-in-from-top-2 duration-500">
          <span className="text-white/60">Signed in as </span><b>{user.displayName}</b>
        </div>
      )}
      <div className="menu-overlay relative z-10 flex flex-col h-full">
        {/* Horní lišta: profil vlevo, měny vpravo */}
        <header data-tutorial-id="main-menu-header" style={safe} className="pt-2 flex items-start justify-between z-30">
          <motion.div whileTap={{ scale: 0.97 }} data-tutorial-id="main-menu-profile" className="flex items-center gap-2 cursor-pointer bg-black/45 pr-3 pl-1 py-1" style={{ clipPath: 'polygon(0 0,100% 0,100% 100%,10px 100%,0 75%)' }} onClick={() => go('profile')}>
            <div className="w-9 h-9 border border-[#00ff85] overflow-hidden"><Image src="/logo.png" alt="" width={36} height={36} className="object-cover" /></div>
            <div className="leading-none">
              <div className="fc-head text-[3.4vh] text-white">{user.displayName}</div>
              <div className="flex items-center gap-1.5 mt-1">
                <span className="bg-[#00ff85] text-black text-[0.6rem] font-black px-1">{playerData.stats?.level || 1}</span>
                <span className="text-[0.6rem] font-bold text-[#ffc83d]">{squadOvr} OVR</span>
              </div>
            </div>
          </motion.div>
          <div className="flex items-center gap-1.5">
            <div data-tutorial-id="main-menu-coins" className="flex items-center gap-1.5 bg-black/55 border border-white/15 pl-0.5 pr-2.5 h-7 rounded-full">
              <span className="w-6 h-6 rounded-full bg-gradient-to-br from-yellow-300 to-amber-500 flex items-center justify-center text-black font-black text-[0.6rem]">C</span>
              <span className="fc-head text-sm text-white leading-none">{playerData.coins?.toLocaleString() || 0}</span>
            </div>
            {(user.isAdmin || /admin/i.test(user.displayName || '')) && <button className="h-7 px-2 bg-red-600/80 border border-red-300/60 flex items-center gap-1 text-white fc-head text-[0.65rem] tracking-wider" onClick={() => setCurrentScreen('admin')}><Settings className="h-3.5 w-3.5" />ADMIN</button>}
            <button onClick={toggleMute} className="h-7 w-7 bg-black/50 flex items-center justify-center text-white">{isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}</button>
            <LanguageFlagMenu />
          </div>
        </header>

        {/* Levý sloupec malých ikon */}
        <div className="absolute z-20 top-1/2 -translate-y-1/2 flex flex-col gap-2" style={{ left: 'max(0.75rem,env(safe-area-inset-left))' }}>
          {sideIcons.map(si => (
            <button key={si.screen} data-tutorial-id={si.tid} onClick={() => { if (si.screen === 'daily-login') { hapticLight(); setDailyOpen(true); } else if (si.screen === 'star-pass') { hapticLight(); setPassOpen(true); } else go(si.screen); }} className="w-[9vh] h-[9vh] bg-[#0a1a2a]/80 border border-[#19d9d0]/50 rounded-[0.8vh] flex flex-col items-center justify-center text-[#19d9d0] hover:bg-[#19d9d0]/20">
              <FcIcon name={si.icon} className="w-[4.6vh] h-[4.6vh] drop-shadow-[0_0_6px_rgba(25,217,208,.6)]" /><span className="text-[1.5vh] font-semibold text-white/85 leading-none mt-[0.4vh]">{si.cap}</span>
            </button>
          ))}
        </div>

        {/* Pravý dolní blok: banner + PLAY | CLUB + GO NOW */}
        <div className="flex-1 min-h-0 relative">
          <div className="absolute right-0 bottom-2 flex flex-col gap-2 w-[44vw]" style={{ right: 'max(0.75rem,env(safe-area-inset-right))' }}>
            <div data-tutorial-id="main-menu-tournaments" onClick={() => onBanner(sl)} className="relative h-[26vh] cursor-pointer overflow-hidden border border-white/25 bg-black">
              <AnimatePresence initial={false}>
              <motion.div key={sl.id} initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={{ duration: 0.7, ease: [0.45, 0, 0.2, 1] }} className="absolute inset-0">
                <img src={sl.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ objectPosition: sl.id === 'bn-rivals' ? '72% 30%' : '50% 40%' }} />
                <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black/60" />
                <div className="absolute top-1.5 left-2.5 fc-title text-[3.4vh] leading-none text-white drop-shadow-lg">{sl.name}</div>
                <div className="absolute bottom-1.5 left-2.5 text-[2.2vh] font-bold tracking-widest text-white/90 uppercase">{sl.subtitle || 'LIVE EVENT'}</div>
              </motion.div>
              </AnimatePresence>
              <div className="absolute bottom-1.5 right-2 flex gap-1">{bannerSlides.map((_, i) => <span key={i} className={cn('h-[0.9vh] w-[0.9vh] rounded-full', i === slideIdx % bannerSlides.length ? 'bg-white' : 'bg-white/40')} />)}</div>
            </div>
            <div className="flex gap-2">
              <motion.button whileTap={{ scale: 0.96 }} data-tutorial-id="main-menu-squad" onClick={() => { hapticLight(); setClubHub(true); uiOpen(); }} className="flex-1 h-[20vh] relative overflow-hidden text-left" style={{ ...cut, background: 'linear-gradient(120deg,#1b3c8c 0%,#12707c 60%,#0f8a7a 100%)' }}>
                                <span className="absolute left-3 top-1.5 fc-title text-[3.6vh] text-white leading-none drop-shadow">CLUB</span>
                <div className="absolute left-[7%] bottom-[6%] top-[22%] flex items-center"><TierBadge ovr={squadOvr} className="h-full w-auto drop-shadow-[0_4px_8px_rgba(0,0,0,.55)]" /></div>
                <div className="absolute right-[9%] bottom-[8%] top-[24%] flex items-center"><Image src="/logo.png" alt="" width={120} height={120} className="h-full w-auto object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,.5)]" /></div>
              </motion.button>
              <motion.button whileTap={{ scale: 0.96 }} data-tutorial-id="main-menu-minigames" onClick={() => { hapticLight(); setHubTab('rec'); setPlayHub(true); uiOpen(); }} className="flex-1 h-[20vh] relative overflow-hidden text-left" style={{ ...cut, background: 'linear-gradient(135deg,#2dff97,#13d98a 60%,#0aa86a)' }}>
                <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'linear-gradient(135deg,transparent 45%,rgba(255,255,255,.55) 46% 54%,transparent 55%)', backgroundSize: '2.4vh 2.4vh' }} />
                
                <div className="absolute inset-y-0 right-0 w-[78%] overflow-hidden" style={{ WebkitMaskImage: 'linear-gradient(90deg,transparent 0%,#000 38%)', maskImage: 'linear-gradient(90deg,transparent 0%,#000 38%)' }}>
                  <img src="/events/photos/p30188923.jpg" alt="" className="absolute inset-0 w-full h-full object-cover" style={{ objectPosition: '55% 50%', animation: 'fcBallZoom 7s ease-in-out infinite alternate' }} />
                  <span className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(circle at 50% 42%,rgba(255,255,255,.55),transparent 28%)', animation: 'fcGleam 4.5s ease-in-out infinite' }} />
                </div>
                <span className="pointer-events-none absolute inset-y-0 w-1/5 bg-white/50 blur-[3px]" style={{ animation: 'fcShine 3.6s ease-in-out infinite' }} />
                <span className="absolute left-3 top-1.5 fc-title text-[3.6vh] text-white leading-none drop-shadow-[0_2px_4px_rgba(0,0,0,.7)]">PLAY</span>
              </motion.button>
            </div>
          </div>
        </div>

        {/* Spodní lišta záložek */}
        <nav className="relative h-[12vh] min-h-[2.6rem] flex items-stretch bg-gradient-to-t from-[#0d0a3a]/95 to-[#1a1478]/80 border-t-2 border-[#6af0ff]/70 flex-shrink-0 pb-[env(safe-area-inset-bottom)] box-content">
          {bottomTabs.map(tb => (
            <button key={tb.screen} data-tutorial-id={tb.tid} onClick={() => { if (tb.screen === 'exchange') { hapticLight(); setExchangeOpen(true); } else go(tb.screen); }} className="fc-head flex-1 flex items-center justify-center gap-1.5 text-[2.8vh] text-white/75 hover:text-[#00ff85] hover:bg-white/5 transition-colors">
              <FcIcon name={tb.icon} className="w-[4.6vh] h-[4.6vh]" /> {tb.name}
            </button>
          ))}
        </nav>


        {/* CLUB hub (podle FC Mobile): vlevo menu, vpravo náhled sestavy se štítkem OVR */}
        {clubHub && (() => {
          const fm = FORMATIONS[playerData.formation] || FORMATIONS['4-3-3'];
          const rows = fm.rows;
          const items = [
            { name: 'MARKET', screen: 'market', icon: 'trade' as FcIconName },
            { name: 'LOCKER ROOM', screen: 'locker', icon: 'lockers' as FcIconName },
            { name: 'PLAYERS', screen: 'players', tid: 'club-players', icon: 'team-idea' as FcIconName },
            { name: 'SHOP', screen: 'shop', icon: 'trade' as FcIconName },
          ];
          return (
            <div className="absolute inset-0 z-[60] flex flex-col" style={{ background: 'linear-gradient(160deg,#05161f 0%,#0b2a3a 60%,#0d1a3a 100%)' }}>
              <div style={safe} className="pt-2 flex items-center gap-2">
                <button onClick={() => { uiBack(); setClubHub(false); }} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white text-lg">‹</button>
                <div className="fc-title text-[5vh] text-white">CLUB</div>
              </div>
              <div style={safe} className="flex-1 min-h-0 flex gap-3 py-2">
                <div className="flex flex-col gap-2 w-[30vw]">
                  {items.map(it => (
                    <button key={it.name} data-tutorial-id={it.tid} onClick={() => { if (it.screen === 'players') { hapticLight(); setPlayersOpen(true); return; } if (it.screen === 'market') { hapticLight(); setMarketOpen(true); return; } if (it.screen === 'locker') { hapticLight(); setLockerTab('hub'); return; } setClubHub(false); go(it.screen); }} className="flex-1 flex items-center gap-3 px-3 bg-black/45 border border-[#19d9d0]/40 hover:bg-[#19d9d0]/15 text-left" style={{ clipPath: 'polygon(0 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%)' }}>
                      <FcIcon name={it.icon} className="w-[6vh] h-[6vh] text-[#19d9d0]" />
                      <span className="fc-head text-[3.4vh] text-white">{it.name}</span>
                    </button>
                  ))}
                </div>
                <div onClick={() => { hapticLight(); setMyTeam(true); }} className="flex-1 relative border border-[#19d9d0]/40 bg-black/35 overflow-hidden cursor-pointer">
                  <div className="absolute inset-3 border border-white/20" />
                  <div className="absolute left-3 right-3 top-1/2 h-px bg-white/20" />
                  <div className="absolute left-1/2 top-1/2 w-[14vh] h-[14vh] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20" />
                  <div className="absolute inset-y-6 inset-x-8 flex flex-col justify-around">
                    {(() => { let ix = 0; return rows.map((row, ri) => (
                      <div key={ri} className="flex justify-around">
                        {row.map((pos, pi) => {
                          const card = gameConfig.cards?.[(playerData.squad || [])[ix++] as string];
                          return (
                            <div key={pi} className="flex flex-col items-center">
                              {card
                                ? <img src={card.imageUrl} alt="" className="h-[11vh] w-auto object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,.7)]" />
                                : <div className="w-[8vh] h-[8vh] rounded-md bg-gradient-to-b from-[#ffe27a] to-[#c8901a] border border-white/70 flex items-center justify-center text-[#2a1a00] fc-head text-[2.6vh]">{pos}</div>}
                            </div>
                          );
                        })}
                      </div>
                    )); })()}
                  </div>
                  <div className="absolute left-3 bottom-2 fc-head text-[3vh] text-white/85">{playerData.formation}</div>
                  <TierBadge ovr={squadOvr} className="absolute right-3 bottom-2 w-[17vh] h-[17.7vh] drop-shadow-xl" />
                </div>
              </div>
            </div>
          );
        })()}

        {myTeam && <MyTeam user={user} playerData={playerData} gameConfig={gameConfig} setPlayerData={setPlayerData} onClose={() => setMyTeam(false)} onOpenSquad={() => { try { sessionStorage.setItem('fc_open_roles', '1'); } catch {} setMyTeam(false); setClubHub(false); go('squad'); }} />}

        {/* PLAY hub */}
        {passOpen && <StarPass cards={Object.values(gameConfig.cards || {})} ownedCards={playerData.ownedCards || []} onClose={() => setPassOpen(false)} onGrant={grant} onPackShow={(ids, title) => setPackShow({ ids, title })} />}
        {advOpen && <AdventCalendar onClose={() => setAdvOpen(false)} onGrant={(c) => grant(c, [])} cards={gameConfig.cards} saved={(playerData as any).adventOpened?.[String(new Date().getFullYear())]} onSave={(o) => saveMeta({ adventOpened: { ...((playerData as any).adventOpened || {}), [String(new Date().getFullYear())]: o } })} onPack={(ids, title) => { grant(0, ids); setPackShow({ ids, title }); }} />}
        {winterOpen && <WinterChronicle saved={(playerData as any).winterExp} onSave={(e) => saveMeta({ winterExp: e })} onClose={() => setWinterOpen(false)} onGo={(sc) => { setWinterOpen(false); go(sc as any); }} playerData={playerData} gameConfig={gameConfig} playerName={(user as any).displayName} squadOvr={squadOvr} startMatch={setMatch3DState ? (config, onComplete) => setMatch3DState({ config, onComplete }) : undefined} ownedCards={((playerData as any).ownedCards || []) as string[]} coins={(playerData as any).coins || 0} onGrant={(c) => grant(c, [])} cards={gameConfig.cards} onReward={(c, ids, extra, title) => { grant(c, ids, extra); if (ids.length) setPackShow({ ids, title: title || 'PACK' }); }} />}
        {gbOpen && <GoldenBootEvent onClose={() => setGbOpen(false)} onGrant={(c) => grant(c, [])} onTournaments={() => { setGbOpen(false); go('tournaments'); }} />}
        {goldenOpen && <SeasonJourney onClose={() => setGoldenOpen(false)} onGrant={(c) => grant(c, [])} />}
        {dailyOpen && <DailyLogin onClose={() => setDailyOpen(false)} onGrant={(c) => grant(c, [])} />}
        {evHub && (evHub.id === 'builtin-rising' || (evHub as any).template === 'scout') && <RisingStarsHub event={evHub} coins={playerData.coins} signingPoints={(playerData as any).signingPoints || 0} cards={Object.values(gameConfig.cards || {})} ownedCards={playerData.ownedCards || []} onGrant={grant} onClose={() => setEvHub(null)} onGo={(sc) => { setEvHub(null); go(sc); }} />}
        {evHub && evHub.id !== 'builtin-rising' && (evHub as any).template !== 'scout' && <LiveEventHub event={evHub} coins={playerData.coins} onCoins={awardCoins} playerData={playerData} gameConfig={gameConfig} playerName={(user as any).displayName} startMatch={setMatch3DState ? (config, onComplete) => setMatch3DState({ config, onComplete }) : undefined} onClose={() => setEvHub(null)} onGo={(sc) => { setEvHub(null); go(sc); }} />}
        {challengeOpen && <ChallengeModeScreen user={user as any} playerData={playerData} gameConfig={gameConfig} setPlayerData={setPlayerData} startMatch={setMatch3DState ? (config, onComplete) => setMatch3DState({ config, onComplete }) : undefined} squadOvr={squadOvr} playerName={(user as any).displayName} onClose={() => setChallengeOpen(false)} />}
        {playersOpen && <PlayersScreen playerData={playerData} gameConfig={gameConfig} user={user as any} setPlayerData={setPlayerData} onClose={() => setPlayersOpen(false)} onStore={() => { setPlayersOpen(false); setClubHub(false); go('shop'); }} onMyTeam={() => setMyTeam(true)} />}
        {profileOpen && <ProfileCard user={user as any} playerData={playerData} squadOvr={squadOvr} onClose={() => setProfileOpen(false)} onSettings={() => { setProfileOpen(false); setClubHub(false); go('profile'); }} onLocker={() => setLockerTab('kit')} />}
        {lockerTab && <LockerRoom gameConfig={gameConfig} user={user as any} playerData={playerData} setPlayerData={setPlayerData} initialTab={lockerTab} onClose={() => setLockerTab(null)} />}
        {packShow && <div className="absolute inset-0 z-[3000]"><PackOpening cards={packShow.ids.map(i => gameConfig.cards?.[i]).filter(Boolean)} title={packShow.title} onClose={() => setPackShow(null)} /></div>}
        {marketOpen && <MarketScreen user={user as any} playerData={playerData} gameConfig={gameConfig} setPlayerData={setPlayerData} onClose={() => setMarketOpen(false)} />}
        {exchangeOpen && <ExchangeScreen user={user as any} playerData={playerData} gameConfig={gameConfig} setPlayerData={setPlayerData} onClose={() => setExchangeOpen(false)} />}
        {h2hOpen && setMatch3DState && <H2HRivals database={rtdb} user={user as any} playerData={playerData} gameConfig={gameConfig} squadOvr={squadOvr} coins={playerData.coins || 0} onClose={() => setH2hOpen(false)} onStart={(config, onComplete) => setMatch3DState({ config, onComplete })} awardCoins={awardCoins} awardCard={(id: string) => grant(0, [id])} onChallenge={onChallenge} openSquad={() => setMyTeam(true)} openLocker={(tab) => setLockerTab(tab)} />}
        {quickOpen && fs && <QuickMatch user={user as any} playerData={playerData} gameConfig={gameConfig} squadOvr={squadOvr} coins={playerData.coins || 0} firestore={fs} onClose={() => setQuickOpen(false)} onChallenge={onChallenge} onHeadChallenge={onHeadChallenge} onPenaltyChallenge={onPenaltyChallenge} />}
        {playHub && (
          <div className="absolute inset-0 z-[60] flex flex-col" style={{ background: 'linear-gradient(160deg,#05161f 0%,#0b2a3a 60%,#12123a 100%)' }}>
            <div style={safe} className="pt-2 flex items-center gap-2">
              <button onClick={() => { uiBack(); setPlayHub(false); }} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white text-lg">‹</button>
              <div className="fc-title text-[5vh] text-white">PLAY</div>
            </div>
            <div style={safe} className="flex-1 min-h-0 flex items-center gap-2 py-2 overflow-x-auto">
              {hubList.map((c, ci) => (
                <div key={ci + c.title} className="relative flex-shrink-0 w-[21vw] h-[88%] border border-white/20 overflow-hidden flex flex-col" style={{ background: c.grad }}>
                  {c.img && <img src={c.img} alt="" className="absolute inset-0 w-full h-full object-cover pointer-events-none" />}
                  <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/80 to-transparent pointer-events-none" />
                  {c.split ? (
                    <>
                      <div className="px-2 pt-2 fc-head text-sm text-white">{c.title}</div>
                      <button onClick={() => { setPlayHub(false); go(c.split!.as); }} className="flex-1 m-1.5 mb-0.5 bg-black/40 fc-head text-xs text-white hover:bg-white/20">{c.split.a}</button>
                      <button onClick={() => { setPlayHub(false); go(c.split!.bs); }} className="flex-1 m-1.5 mt-0.5 bg-[#00ff85] fc-head text-xs text-black">{c.split.b}</button>
                    </>
                  ) : (
                    <button className="flex-1 flex flex-col justify-end text-left p-2" onClick={() => { if (c.tab) { setHubTab(c.tab); return; } bumpUse(c.title); if (c.act) { hapticLight(); uiOpen(); c.act(); return; } setPlayHub(false); go(c.screen!); }}>
                      {c.tag && <span className="absolute top-1.5 left-1.5 bg-black/60 text-[2.2vh] font-bold px-1.5 py-0.5 text-white tracking-wider">{c.tag}</span>}
                      <div className="fc-title text-[4.2vh] leading-tight text-white drop-shadow">{c.title}</div>
                      {c.sub && <div className="text-[2.4vh] font-bold tracking-widest text-white/85">{c.sub}</div>}
                      {c.cta && <div className="mt-1.5 self-start bg-[#00ff85] text-black fc-head text-[2.4vh] px-3 py-1 rounded-full">{c.cta}</div>}
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div style={safe} className="h-[12vh] min-h-[2.4rem] flex items-stretch bg-black/60 border-t border-[#19d9d0]/40 flex-shrink-0">
              {hubTabs.map(h => (
                <button key={h.key} onClick={() => { hapticLight(); setHubTab(h.key); }} className={cn('fc-head flex-1 text-[2.5vh] border-t-2', hubTab === h.key ? 'bg-[#19d9d0]/20 border-[#00ff85] text-white' : 'border-transparent text-white/60')}>
                  {h.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
