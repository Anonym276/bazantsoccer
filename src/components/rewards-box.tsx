'use client';
import { useEffect, useState } from 'react';
import { PlayerModel3D } from '@/components/player-model-3d';
import { addPassXp } from '@/lib/star-pass';
import { hapticLight } from '@/lib/haptics';
import { uiBack, uiError } from '@/lib/ui-sounds';
import { grantUnlock } from '@/lib/cosmetics';
import RewardReveal, { type RewardItem } from '@/components/reward-reveal';
import { RewardVisual } from '@/components/reward-visual';

/** RIVALS BOX — mřížka odměn za H2H (podle FC Mobile "Rivals Box A"): každou odměnu lze vyzvednout jen jednou. */
type Tile = { id: string; kind: 'coins' | 'xp' | 'ball' | 'boots' | 'card' | 'kit'; n: number; label: string; need: number; icon: string; hi?: boolean; id2?: string };
const BOX_A: Tile[] = [
  { id: 'a1', kind: 'xp', n: 250, label: 'x250', need: 0, icon: '⭐' },
  { id: 'a2', kind: 'coins', n: 5000, label: 'x5,000', need: 1, icon: '🪙' },
  { id: 'a3', kind: 'kit', n: 1, label: 'RAGLAN BLUE KIT', need: 2, icon: '👕', id2: 'pro_r_raglan_blue' },
  { id: 'a4', kind: 'coins', n: 1000, label: 'x1,000', need: 3, icon: '🪙' },
  { id: 'a5', kind: 'kit', n: 1, label: 'BLACK RIBBED KIT', need: 4, icon: '👕', id2: 'pro_r_black_ribbed' },
  { id: 'a6', kind: 'card', n: 1, label: 'PLAYER', need: 5, icon: '🃏', hi: true },
  { id: 'a7', kind: 'xp', n: 500, label: 'x500', need: 6, icon: '⭐' },
  { id: 'a8', kind: 'ball', n: 1, label: 'CHAMPIONS BALL', need: 7, icon: '⚽', id2: 'champions' },
  { id: 'a9', kind: 'boots', n: 1, label: 'SPEED NEON BOOTS', need: 8, icon: '👟', id2: 'speed-neon' },
  { id: 'a10', kind: 'kit', n: 1, label: 'CHEST BAND GOLD KIT', need: 9, icon: '👕', id2: 'pro_r_band_gold', hi: true },
  { id: 'a11', kind: 'coins', n: 100, label: 'FREE x100', need: 0, icon: '🪙' },
  { id: 'a12', kind: 'coins', n: 10000, label: 'x10,000', need: 12, icon: '🪙', hi: true },
];
const KEY = 'bazant.rivalsBox.v1';
export function RewardsBox({ user, playerData, wins, ovr, cards, onClose, onGrant, onGrantCard }: { user: any; playerData: any; wins: number; ovr?: number; cards?: any[]; onClose: () => void; onGrant: (coins: number) => void; onGrantCard?: (id: string) => void }) {
  const [claimed, setClaimed] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [reveal, setReveal] = useState<RewardItem | null>(null);
  useEffect(() => { try { setClaimed(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { /* */ } }, []);
  // Konkrétní karta pro dlaždici PLAYER: první, kterou hráč ještě nevlastní (nejlepší OVR), jinak nejlepší karta.
  const owned: string[] = playerData?.ownedCards || [];
  const prizeCard = (() => {
    const list = [...(cards || [])].sort((x: any, y: any) => (y.ovr || y.overall || 0) - (x.ovr || x.overall || 0));
    return list.find((c: any) => !owned.includes(c.id)) || list[0] || null;
  })();
  const claim = (t: Tile) => {
    if (claimed.includes(t.id)) { setMsg('Každou odměnu lze vyzvednout jen jednou.'); uiError(); return; }
    if (wins < t.need) { setMsg(`Odemkne se po ${t.need} výhrách v H2H.`); uiError(); return; }
    hapticLight();
    let item: RewardItem;
    if (t.kind === 'coins') { onGrant(t.n); item = { title: 'Rivals Box', label: `Coins ×${t.n.toLocaleString()}`, kind: 'coin', visual: { kind: 'coins', n: t.n } }; }
    else if (t.kind === 'xp') { addPassXp(t.n); item = { title: 'Rivals Box', label: `Star Pass XP ×${t.n}`, kind: 'token', visual: { kind: 'xp', n: t.n } }; }
    else if (t.kind === 'ball') { grantUnlock('ball', t.id2 || 'champions'); item = { title: 'Rivals Box', label: t.label, kind: 'token', visual: { kind: 'ball', id: t.id2 } }; }
    else if (t.kind === 'kit') { grantUnlock('kit', t.id2 || 'pro_r_raglan_blue'); item = { title: 'Rivals Box', label: t.label, kind: 'token', visual: { kind: 'kit', id: t.id2 } }; }
    else if (t.kind === 'boots') { grantUnlock('boots', t.id2 || 'speed-neon'); item = { title: 'Rivals Box', label: t.label, kind: 'token', visual: { kind: 'boots', id: t.id2 } }; }
    else if (prizeCard && onGrantCard) { onGrantCard(prizeCard.id); item = { title: 'Rivals Box', label: prizeCard.name || 'Player', kind: 'card', imageUrl: prizeCard.imageUrl }; }
    else { onGrant(1500); item = { title: 'Rivals Box', label: 'Coins ×1,500', kind: 'coin', visual: { kind: 'coins', n: 1500 } }; }
    setReveal(item);
    const next = [...claimed, t.id]; setClaimed(next); try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* */ }
    setMsg('Odměna vyzvednuta!');
  };
  return (
    <div className="absolute inset-0 z-[80] overflow-hidden" style={{ background: 'linear-gradient(115deg,#1a1450 0%,#3b1a78 45%,#14306b 100%)' }}>
      <div className="absolute inset-0 opacity-60" style={{ background: 'linear-gradient(120deg,transparent 35%,rgba(255,170,40,.5) 36%,transparent 39%)' }} />
      <div className="absolute left-0 right-0 top-0 h-[7vh] flex items-center gap-3 px-3">
        <button onClick={() => { uiBack(); onClose(); }} className="w-[5vh] h-[5vh] rounded-full bg-black/40 text-white text-[3vh]">‹</button>
        <div className="fc-title text-[3.6vh] text-white">REWARDS</div>
        <div className="ml-auto text-white/80 fc-head text-[2vh]">{wins} WINS</div>
      </div>
      <PlayerModel3D cosmetics={playerData?.cosmetics} seed={user?.id || 'me'} yaw={0} className="absolute left-[2%] bottom-0 h-[86vh] w-[30%]" />
      <div className="absolute left-[4%] bottom-[3vh] text-white"><div className="fc-title text-[3.2vh]">{(user?.displayName || 'PLAYER').toUpperCase()}</div><div className="fc-head text-[2vh] text-white/70">OVR {ovr ?? playerData?.ovr ?? 0} · ends in 3 days</div></div>
      <div className="absolute right-[3%] top-[9vh] bottom-[11vh] w-[62%] grid grid-cols-4 gap-[1.2vh] content-start">
        {BOX_A.map(t => {
          const done = claimed.includes(t.id), lock = wins < t.need;
          return (
            <button key={t.id} onClick={() => claim(t)} className="relative flex flex-col items-center justify-center border text-white" style={{ aspectRatio: '1.15', background: t.hi ? 'linear-gradient(135deg,#ff8a1f,#ffb347)' : 'linear-gradient(135deg,#5f6ef0,#8d5ef0)', borderColor: 'rgba(255,255,255,.4)', opacity: done ? 0.45 : 1 }}>
              {t.kind === 'card' && prizeCard?.imageUrl
                ? <img src={prizeCard.imageUrl} alt="" className="h-[11vh] w-auto object-contain drop-shadow-lg" />
                : <RewardVisual r={{ kind: (t.kind === 'card' ? 'coins' : t.kind) as any, id: t.id2, n: t.n, label: t.label, icon: t.icon }} className="w-[8.5vh] h-[8.5vh]" />}
              <span className="fc-head text-[1.6vh] mt-0.5">{t.label}</span>
              {lock && !done && <span className="absolute top-1 right-1 text-[1.8vh]">🔒</span>}
              {done && <span className="absolute inset-0 flex items-center justify-center text-[5vh] text-[#19e08a]">✓</span>}
            </button>
          );
        })}
      </div>
      <div className="absolute right-[3%] bottom-[2.4vh] w-[62%] bg-white/90 text-[#222] px-3 py-2 text-[1.8vh] flex items-center gap-2"><span>ⓘ</span>{msg || 'Each reward can only be claimed once.'}</div>
      {reveal && <RewardReveal reward={reveal} skipPack onDone={() => setReveal(null)} />}
    </div>
  );
}
