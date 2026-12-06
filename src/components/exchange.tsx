"use client";
import { useMemo, useState } from "react";
import { doc, setDoc } from "firebase/firestore";
import { useFirestore } from "@/firebase";
import type { Card, ExchangeOffer, GameConfig, PlayerData } from "@/lib/definitions";

const fmtLeft = (end?: number) => {
  if (!end) return "";
  const ms = end - Date.now(); if (ms <= 0) return "ENDED";
  const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000);
  return d > 0 ? `${d} Days` : `${h}h ${Math.floor((ms % 3600000) / 60000)}m`;
};

/** Item Exchange jako ve FC Mobile — nabídky spravují admini (gameConfig.exchangeOffers). */
export function ExchangeScreen({ user, playerData, gameConfig, setPlayerData, onClose }: {
  user: { id: string }; playerData: PlayerData; gameConfig: GameConfig; setPlayerData?: (d: PlayerData) => void; onClose: () => void;
}) {
  const fs = useFirestore();
  const offers = useMemo(() => Object.values(gameConfig.exchangeOffers || {}).filter(o => o.active && (!o.endDate || o.endDate > Date.now())), [gameConfig.exchangeOffers]);
  const [sel, setSel] = useState<string | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [msg, setMsg] = useState("");
  const offer = offers.find(o => o.id === sel) || null;
  const cards = gameConfig.cards || {};

  // volné kopie hráčů = vlastněné minus ty v základní sestavě
  const free = useMemo(() => {
    const inSquad: Record<string, number> = {};
    (playerData.squad || []).forEach((id: any) => { if (id) inSquad[id] = (inSquad[id] || 0) + 1; });
    const out: { id: string; card: Card }[] = [];
    (playerData.ownedCards || []).forEach(id => {
      if (inSquad[id]) { inSquad[id]--; return; }
      const card = cards[id]; if (card) out.push({ id, card });
    });
    return out.sort((a, b) => a.card.overall - b.card.overall);
  }, [playerData.ownedCards, playerData.squad, cards]);

  const eligible = (o: ExchangeOffer) => free.map((f, i) => ({ ...f, i })).filter(f => (o.minOvr == null || f.card.overall >= o.minOvr) && (o.maxOvr == null || f.card.overall <= o.maxOvr));
  const claims = (o: ExchangeOffer) => playerData.exchangeClaims?.[o.id] || 0;
  const left = (o: ExchangeOffer) => o.maxClaims ? Math.max(0, o.maxClaims - claims(o)) : Infinity;

  const doExchange = async () => {
    if (!offer || picked.length !== offer.requireCount || left(offer) <= 0) return;
    const give = picked.map(i => free[i].id);
    const owned = [...(playerData.ownedCards || [])];
    give.forEach(id => { const ix = owned.indexOf(id); if (ix >= 0) owned.splice(ix, 1); });
    let coins = playerData.coins || 0;
    if (offer.rewardType === "coins") coins += offer.rewardCoins || 0;
    if (offer.rewardType === "card" && offer.rewardCardId) owned.push(offer.rewardCardId);
    const exchangeClaims = { ...(playerData.exchangeClaims || {}), [offer.id]: claims(offer) + 1 };
    const next = { ...playerData, coins, ownedCards: owned, exchangeClaims };
    setPlayerData?.(next);
    if (fs) { try { await setDoc(doc(fs, "users", user.id), { coins, ownedCards: owned, exchangeClaims }, { merge: true }); } catch { /* offline */ } }
    setPicked([]);
    setMsg(offer.rewardType === "coins" ? `+${offer.rewardCoins} coins` : `Received: ${cards[offer.rewardCardId || ""]?.name || "player"}`);
    setTimeout(() => setMsg(""), 2500);
  };

  const rewardLabel = (o: ExchangeOffer) => o.rewardType === "coins" ? `${(o.rewardCoins || 0).toLocaleString()} coins` : (cards[o.rewardCardId || ""]?.name || "Player");
  return (
    <div className="absolute inset-0 z-[90] flex flex-col" style={{ background: "linear-gradient(160deg,#04141c 0%,#0a2a36 55%,#0b1a3a 100%)" }}>
      <div className="px-3 pt-2 flex items-center gap-2" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))" }}>
        <button onClick={() => (offer ? (setSel(null), setPicked([])) : onClose())} className="w-8 h-8 rounded-full bg-white/10 text-white text-lg">‹</button>
        <div className="fc-title text-[4.6vh] text-white">{offer ? "ITEM EXCHANGE" : "EXCHANGE"}</div>
        <div className="ml-auto pr-4 text-[#ffe27a] fc-head text-[2.6vh]">{(playerData.coins || 0).toLocaleString()} 🪙</div>
      </div>
      {msg && <div className="absolute z-10 left-1/2 top-[10vh] -translate-x-1/2 px-5 py-2 rounded-full bg-[#19e08a] text-black fc-head text-[3vh]">{msg}</div>}
      {!offer && (
        <div className="flex-1 min-h-0 overflow-x-auto flex gap-3 px-3 py-3 items-stretch snap-x" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))" }}>
          {offers.length === 0 && <div className="m-auto text-white/60 text-[2.6vh] text-center">Zatím žádné nabídky.<br />Admin je přidá v admin panelu → Exchange.</div>}
          {offers.map(o => (
            <button key={o.id} onClick={() => { setSel(o.id); setPicked([]); }} className="snap-start shrink-0 w-[34vh] relative overflow-hidden border border-[#19d9d0]/50 bg-black/50 text-left flex flex-col">
              <div className="flex-1 relative" style={{ background: o.imageUrl ? undefined : "linear-gradient(160deg,#1b3c8c,#12707c)" }}>
                {o.imageUrl && <img src={o.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/40" />
                <div className="absolute top-2 left-2 fc-title text-[3.2vh] text-white leading-none drop-shadow">{o.name}</div>
                {o.endDate && <div className="absolute top-2 right-2 bg-black/60 px-2 text-[1.8vh] text-white rounded">⏱ {fmtLeft(o.endDate)}</div>}
                <div className="absolute bottom-2 left-2 right-2">
                  <div className="text-[1.9vh] text-white/80">Give {o.requireCount} player{o.requireCount > 1 ? "s" : ""}{o.minOvr != null ? ` · OVR ${o.minOvr}+` : ""}{o.maxOvr != null ? ` · max ${o.maxOvr}` : ""}</div>
                  <div className="fc-head text-[2.8vh] text-[#ffe27a]">→ {rewardLabel(o)}</div>
                </div>
              </div>
              <div className="h-[6vh] bg-[#19e08a] text-black fc-head text-[2.6vh] flex items-center justify-center">{left(o) <= 0 ? "SOLD OUT" : o.maxClaims ? `EXCHANGE · ${left(o)} left` : "EXCHANGE"}</div>
            </button>
          ))}
        </div>
      )}
      {offer && (
        <div className="flex-1 min-h-0 flex gap-3 px-3 pb-3" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))", paddingRight: "max(0.75rem,env(safe-area-inset-right))" }}>
          <div className="w-[34vh] flex flex-col gap-2">
            <div className="relative h-[24vh] border border-white/20 overflow-hidden bg-black/50">
              {offer.imageUrl && <img src={offer.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" />
              <div className="absolute bottom-1 left-2 fc-head text-[2.6vh] text-[#ffe27a]">→ {rewardLabel(offer)}</div>
            </div>
            <div className="text-white/80 text-[1.9vh]">{offer.description || `Select ${offer.requireCount} player(s) to exchange.`}</div>
            <div className="text-white text-[2.4vh] fc-head">{picked.length}/{offer.requireCount} selected</div>
            <button onClick={doExchange} disabled={picked.length !== offer.requireCount || left(offer) <= 0} className={"h-[7vh] fc-head text-[2.8vh] " + (picked.length === offer.requireCount && left(offer) > 0 ? "bg-[#19e08a] text-black" : "bg-white/10 text-white/40")} style={{ clipPath: "polygon(0 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%)" }}>EXCHANGE</button>
          </div>
          <div className="flex-1 min-w-0 overflow-y-auto grid grid-cols-5 gap-2 content-start">
            {eligible(offer).length === 0 && <div className="col-span-5 text-white/60 text-[2.2vh] p-4">Nemáš žádné vhodné hráče (hráči v základní sestavě se nevyměňují).</div>}
            {eligible(offer).map(f => {
              const on = picked.includes(f.i);
              return (
                <button key={f.i} onClick={() => setPicked(p => on ? p.filter(x => x !== f.i) : p.length < offer.requireCount ? [...p, f.i] : p)} className={"relative p-1 border " + (on ? "border-[#19e08a] bg-[#19e08a]/20" : "border-white/15 bg-black/40")}>
                  <img src={f.card.imageUrl} alt="" className="w-full aspect-[3/4] object-contain" />
                  <div className="absolute top-1 left-1 bg-black/70 text-white text-[1.6vh] px-1 rounded">{f.card.overall}</div>
                  {on && <div className="absolute top-1 right-1 w-[3vh] h-[3vh] rounded-full bg-[#19e08a] text-black text-[2vh] flex items-center justify-center">✓</div>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
