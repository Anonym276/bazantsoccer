'use client';
import { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { Star, Lock, Check } from 'lucide-react';
import { useFirestore } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { hapticHeavy } from '@/lib/haptics';
import { SKILL_CATALOG, skillMovePrice, ownedSkillIds } from '@/lib/skill-moves';
import type { PlayerData, GameConfig } from '@/lib/definitions';

export function SkillMovesShop({ playerData, user, setPlayerData }: { playerData: PlayerData; gameConfig?: GameConfig; user: { id: string }; setPlayerData: (d: PlayerData) => void }) {
  const firestore = useFirestore();
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const owned = ownedSkillIds(playerData);
  const buy = async (id: string, stars: number, name: string) => {
    const price = skillMovePrice(stars);
    if ((playerData.coins || 0) < price) { toast({ variant: 'destructive', title: 'Nedostatek mincí', description: `Potřebuješ ${price}.` }); return; }
    hapticHeavy(); setBusy(id);
    try {
      const ownedSkills = Array.from(new Set([...(((playerData as any).ownedSkills) || []), id]));
      const nd: PlayerData = { ...playerData, coins: playerData.coins - price, ...({ ownedSkills } as any) };
      if (firestore) await updateDoc(doc(firestore, 'users', user.id), { coins: nd.coins, ownedSkills });
      setPlayerData(nd);
      toast({ title: 'Klička odemčena', description: `${name} — nastav ji na swipe v Můj tým › Skill moves.` });
    } catch (e: any) { toast({ variant: 'destructive', title: 'Chyba', description: e?.message || 'Nepodařilo se uložit.' }); }
    setBusy(null);
  };
  const locked = SKILL_CATALOG.filter(s => !owned.includes(s.id));
  const mine = SKILL_CATALOG.filter(s => owned.includes(s.id));
  const row = (s: typeof SKILL_CATALOG[number], own: boolean) => {
    const price = skillMovePrice(s.stars);
    return (
      <div key={s.id} className="flex items-center gap-3 bg-black/40 border border-white/15 p-2.5">
        <div className="flex-1 min-w-0">
          <div className="fc-head text-[2vh] text-white truncate">{s.name}</div>
          <div className="flex gap-0.5 mt-0.5">{Array.from({ length: 5 }).map((_, i) => <Star key={i} className={'w-[1.9vh] h-[1.9vh] ' + (i < s.stars ? 'text-[#ffd34d] fill-[#ffd34d]' : 'text-white/20')} />)}</div>
          <div className="text-white/55 text-[1.5vh] mt-0.5 truncate">{s.desc}</div>
        </div>
        {own ? <span className="flex items-center gap-1 text-[#1dff9a] fc-head text-[1.7vh]"><Check className="w-[2vh] h-[2vh]" />MÁŠ</span>
          : <button disabled={busy === s.id} onClick={() => buy(s.id, s.stars, s.name)} className="h-[5.6vh] px-3 bg-[#1dff9a] text-black fc-head text-[1.9vh] flex items-center gap-1.5 disabled:opacity-50">{(playerData.coins || 0) < price && <Lock className="w-[2vh] h-[2vh]" />}{price}</button>}
      </div>
    );
  };
  return (
    <div className="space-y-4">
      <div>
        <div className="fc-head text-[2.2vh] text-white mb-2">K ODEMČENÍ · {locked.length}</div>
        {locked.length === 0 ? <div className="text-white/60 text-[1.9vh]">Máš odemčené všechny kličky.</div>
          : <div className="grid grid-cols-2 gap-2">{locked.map(s => row(s, false))}</div>}
      </div>
      <div>
        <div className="fc-head text-[2.2vh] text-white/70 mb-2">TVOJE KLIČKY · {mine.length}</div>
        <div className="grid grid-cols-2 gap-2 opacity-80">{mine.map(s => row(s, true))}</div>
      </div>
      <div className="text-white/50 text-[1.6vh]">Kličky se přiřazují na swipe nahoru / doleva / dolů / doprava v Můj tým › vyber hráče › Skill moves. Hráč zahraje jen kličku, na kterou má dost hvězd.</div>
    </div>
  );
}
