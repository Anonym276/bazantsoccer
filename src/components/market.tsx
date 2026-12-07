"use client";
import { SpIcon } from "@/components/sp-icon";
import { useMemo, useState } from "react";
import { doc, setDoc } from "firebase/firestore";
import { useFirestore } from "@/firebase";
import FcCard from "@/components/fc-card";
import { useClubs } from "@/lib/clubs";
import { suggestedCardPrice } from "@/lib/card-prices";
import { ACTIVE_EDITIONS, editionLabel } from "@/lib/pack-roll";
import type { Card, GameConfig, PlayerData } from "@/lib/definitions";

type Sort = "best" | "priceUp" | "priceDown";
const SELL_RATE = 0.5;

const priceOf = (c: Card) => (c.price && c.price > 0 ? c.price : suggestedCardPrice(c as any));
const isModern = (c: any) => !!(c.templateId || c.stats);

/** Market — nákup hráčů za coiny (nejlepší hráči nahoře), vyhledávání a řazení; záložka Sell prodá volné kopie. */
export function MarketScreen({ user, playerData, gameConfig, setPlayerData, onClose }: {
  user: { id: string }; playerData: PlayerData; gameConfig: GameConfig; setPlayerData?: (d: PlayerData) => void; onClose: () => void;
}) {
  const fs = useFirestore();
  const clubs = useClubs();
  const cards = gameConfig.cards || {};
  const [tab, setTab] = useState<"buy" | "sell">("buy");
  const [q, setQ] = useState("");
  const [edition, setEdition] = useState("");
  const [club, setClub] = useState("");
  const [pos, setPos] = useState("");
  const [sort, setSort] = useState<Sort>("best");
  const [sel, setSel] = useState<Card | null>(null);
  const [msg, setMsg] = useState("");
  const coins = (playerData as any).signingPoints || 0; // měna trhu = Signing Points

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 2200); };

  const all = useMemo(() => Object.values(cards).filter(c => c && c.name), [cards]);
  const positions = useMemo(() => Array.from(new Set(all.map(c => (c as any).position).filter(Boolean))).sort() as string[], [all]);
  const clubIds = useMemo(() => Array.from(new Set(all.map(c => (c as any).clubId || (c as any).club).filter(Boolean))) as string[], [all]);

  // volné kopie (mimo základní sestavu) pro prodej
  const free = useMemo(() => {
    const inSquad: Record<string, number> = {};
    (playerData.squad || []).forEach((id: any) => { if (id) inSquad[id] = (inSquad[id] || 0) + 1; });
    const out: Card[] = [];
    (playerData.ownedCards || []).forEach(id => {
      if (inSquad[id]) { inSquad[id]--; return; }
      if (cards[id]) out.push(cards[id]);
    });
    return out;
  }, [playerData.ownedCards, playerData.squad, cards]);

  const list = useMemo(() => {
    const src = tab === "buy" ? all : Array.from(new Map(free.map(c => [c.id, c])).values());
    const s = q.trim().toLowerCase();
    const out = src.filter(c => {
      const cc = c as any;
      if (s && !(`${c.name} ${cc.firstName || ""} ${cc.lastName || ""}`.toLowerCase().includes(s))) return false;
      if (edition && (c.edition || "basic") !== edition) return false;
      if (club && (cc.clubId || cc.club) !== club) return false;
      if (pos && cc.position !== pos) return false;
      return true;
    });
    out.sort((a, b) => sort === "priceUp" ? priceOf(a) - priceOf(b) : sort === "priceDown" ? priceOf(b) - priceOf(a) : (b.overall - a.overall) || (priceOf(b) - priceOf(a)));
    return out.slice(0, 120);
  }, [all, free, tab, q, edition, club, pos, sort]);

  const owned = (id: string) => (playerData.ownedCards || []).filter(x => x === id).length;
  const sellFree = (id: string) => free.filter(c => c.id === id).length;

  const save = async (patch: Partial<PlayerData>) => {
    setPlayerData?.({ ...playerData, ...patch } as PlayerData);
    if (fs) { try { await setDoc(doc(fs, "users", user.id), patch as any, { merge: true }); } catch { /* offline */ } }
  };

  const buy = async (c: Card) => {
    const p = priceOf(c);
    if (coins < p) { flash("Nemáš dost Signing Points"); return; }
    await save({ signingPoints: coins - p, ownedCards: [...(playerData.ownedCards || []), c.id] });
    flash(`Koupeno: ${c.name}`);
  };
  const sell = async (c: Card) => {
    if (!sellFree(c.id)) { flash("Hráč je v sestavě"); return; }
    const gain = Math.floor(priceOf(c) * SELL_RATE);
    const o = [...(playerData.ownedCards || [])];
    const ix = o.indexOf(c.id); if (ix >= 0) o.splice(ix, 1);
    await save({ signingPoints: coins + gain, ownedCards: o });
    flash(`Prodáno za ${gain.toLocaleString()} SP`);
    if (sellFree(c.id) <= 1) setSel(null);
  };

  const chip = (on: boolean) => "px-3 h-[5vh] fc-head text-[2vh] border " + (on ? "bg-[#19e08a] text-black border-[#19e08a]" : "bg-black/40 text-white border-white/20");
  const sel_ = "h-[5vh] bg-black/60 text-white text-[2vh] border border-white/20 px-2 max-w-[22vw]";

  return (
    <div className="absolute inset-0 z-[90] flex flex-col" style={{ background: "linear-gradient(160deg,#04141c 0%,#0a2a36 55%,#0b1a3a 100%)" }}>
      <div className="px-3 pt-2 flex items-center gap-2" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))" }}>
        <button onClick={onClose} className="w-8 h-8 rounded-full bg-white/10 text-white text-lg">‹</button>
        <div className="fc-title text-[4.6vh] text-white">MARKET</div>
        <button onClick={() => { setTab("buy"); setSel(null); }} className={chip(tab === "buy") + " ml-3"}>BUY</button>
        <button onClick={() => { setTab("sell"); setSel(null); }} className={chip(tab === "sell")}>SELL</button>
        <div className="ml-auto pr-4 text-[#ffe27a] fc-head text-[2.6vh]"><span className="inline-flex items-center gap-2">{coins.toLocaleString()} <SpIcon className="w-[3.4vh] h-[3.4vh]" /></span></div>
      </div>
      {msg && <div className="absolute z-10 left-1/2 top-[10vh] -translate-x-1/2 px-5 py-2 rounded-full bg-[#19e08a] text-black fc-head text-[3vh]">{msg}</div>}

      <div className="px-3 py-2 flex flex-wrap gap-2 items-center" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))" }}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Hledat jméno…" className="h-[5vh] w-[24vw] bg-black/60 text-white text-[2vh] border border-white/20 px-2" />
        <select value={edition} onChange={e => setEdition(e.target.value)} className={sel_}>
          <option value="">Všechny edice</option>
          {ACTIVE_EDITIONS.map(e => <option key={e.id} value={e.id}>{e.label}</option>)}
        </select>
        <select value={club} onChange={e => setClub(e.target.value)} className={sel_}>
          <option value="">Všechny kluby</option>
          {clubIds.map(id => <option key={id} value={id}>{clubs[id]?.name || id}</option>)}
        </select>
        <select value={pos} onChange={e => setPos(e.target.value)} className={sel_}>
          <option value="">Všechny pozice</option>
          {positions.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
        <select value={sort} onChange={e => setSort(e.target.value as Sort)} className={sel_}>
          <option value="best">Nejlepší</option>
          <option value="priceUp">Cena ↑</option>
          <option value="priceDown">Cena ↓</option>
        </select>
      </div>

      <div className="flex-1 min-h-0 flex gap-3 px-3 pb-3" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))", paddingRight: "max(0.75rem,env(safe-area-inset-right))" }}>
        <div className="flex-1 min-w-0 overflow-y-auto grid grid-cols-5 gap-2 content-start">
          {list.length === 0 && <div className="col-span-5 text-white/60 text-[2.2vh] p-4">{tab === "sell" ? "Žádní volní hráči k prodeji." : "Nic nenalezeno."}</div>}
          {list.map(c => (
            <button key={c.id} onClick={() => setSel(c)} className={"relative p-1 border text-left " + (sel?.id === c.id ? "border-[#19e08a] bg-[#19e08a]/15" : "border-white/15 bg-black/40")}>
              <div className="w-full aspect-[3/4]">
                {isModern(c) ? <FcCard card={c as any} variant="mini" animated={false} /> : <img src={c.imageUrl} alt="" className="w-full h-full object-contain" />}
              </div>
              <div className="text-center fc-head text-[1.9vh] text-[#ffe27a]">{(tab === "sell" ? Math.floor(priceOf(c) * SELL_RATE) : priceOf(c)).toLocaleString()} SP</div>
              {owned(c.id) > 0 && <div className="absolute top-1 right-1 bg-black/70 text-white text-[1.5vh] px-1 rounded">×{owned(c.id)}</div>}
            </button>
          ))}
        </div>
        <div className="w-[30vh] flex flex-col gap-2">
          {sel ? (
            <>
              <div className="w-full aspect-[3/4]">
                {isModern(sel) ? <FcCard card={sel as any} variant="full" animated={false} /> : <img src={sel.imageUrl} alt="" className="w-full h-full object-contain" />}
              </div>
              <div className="text-white fc-head text-[2.4vh] leading-tight">{sel.name}</div>
              <div className="text-white/70 text-[1.8vh]">OVR {sel.overall} · {editionLabel((sel.edition as string) || "basic")}{(sel as any).position ? ` · ${(sel as any).position}` : ""}</div>
              {tab === "buy" ? (
                <button onClick={() => buy(sel)} className={"h-[7vh] fc-head text-[2.8vh] " + (coins >= priceOf(sel) ? "bg-[#19e08a] text-black" : "bg-white/10 text-white/50")}>BUY · {priceOf(sel).toLocaleString()} SP</button>
              ) : (
                <button onClick={() => sell(sel)} className="h-[7vh] fc-head text-[2.8vh] bg-[#ffb02e] text-black">SELL · {Math.floor(priceOf(sel) * SELL_RATE).toLocaleString()} SP</button>
              )}
            </>
          ) : <div className="text-white/50 text-[2vh] p-2">Vyber hráče.</div>}
        </div>
      </div>
    </div>
  );
}
