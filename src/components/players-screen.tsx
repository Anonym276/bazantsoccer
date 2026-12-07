"use client";
import { useMemo, useState } from "react";
import { doc, setDoc } from "firebase/firestore";
import { useFirestore } from "@/firebase";
import type { Card, GameConfig, PlayerData, User } from "@/lib/definitions";
import FcCard from "@/components/fc-card";
import PlayerDetail from "@/components/player-detail";
import { resolveCard } from "@/match3d/buildTeams";
import { STAT_KEYS, STAT_CAP, MAX_TRAINING_LEVEL, MAX_RANK, RANK_POINT_COSTS, getCardStats, applyProgress, statLabelOf } from "@/lib/card-model";

const statColor = (v: number) => (v >= 40 ? "#1fd66a" : v >= 30 ? "#9bd62a" : v >= 20 ? "#ffd23d" : v >= 12 ? "#ff9a2a" : "#ff5a4a");
const isNewCard = (c?: Card | null) => !!(c && ((c as any).templateId || (c as any).stats));

/** FC Mobile "Players": STAR SIGNINGS | MY PLAYERS. */
export function PlayersScreen({ playerData, gameConfig, user, setPlayerData, onClose, onStore, onMyTeam }: {
  playerData: PlayerData; gameConfig: GameConfig; user?: User | null; setPlayerData?: (pd: PlayerData) => void; onClose: () => void; onStore: () => void; onMyTeam: () => void;
}) {
  let firestore: any = null;
  try { firestore = useFirestore(); } catch { firestore = null; }
  const [detailId, setDetailId] = useState<string | null>(null);
  const [confirmSell, setConfirmSell] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<"my" | "star">("my");
  const [sort, setSort] = useState<"ovr" | "atk" | "def">("ovr");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const cards = gameConfig.cards || {};
  const inSquad = new Set((playerData.squad || []).filter(Boolean) as string[]);
  const mine = useMemo(() => {
    const seen: Record<string, number> = {};
    const list = (playerData.ownedCards || []).map((id, i) => ({ id, i, card: cards[id] as Card | undefined })).filter(x => x.card);
    return list
      .filter(x => !q || x.card!.name.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => sort === "ovr" ? b.card!.overall - a.card!.overall : sort === "atk" ? b.card!.attack - a.card!.attack : b.card!.defense - a.card!.defense)
      .map(x => { seen[x.id] = (seen[x.id] || 0) + 1; return { ...x, dup: seen[x.id] > 1 }; });
  }, [playerData.ownedCards, cards, sort, q]);
  const star = useMemo(() => Object.values(cards).sort((a, b) => b.overall - a.overall).slice(0, 12), [cards]);
  const owned = new Set(playerData.ownedCards || []);
  const cur = sel ? cards[sel] : null;
  const bench = ((playerData as any).bench || []) as (string | null)[];
  const trainings = playerData.cardTrainings || {};
  const persistUser = async (patch: Record<string, unknown>) => {
    setPlayerData?.({ ...playerData, ...patch } as PlayerData);
    if (firestore && user?.id) { try { await setDoc(doc(firestore, "users", user.id), patch, { merge: true }); } catch { /* offline */ } }
  };
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(null), 2000); };
  const face = (id: string, c: Card) => {
    if (!isNewCard(c)) return <img src={c.imageUrl} alt="" className="w-full aspect-[3/4] object-contain" />;
    const prog = playerData.cardProgress?.[id];
    const rc = resolveCard(id, cards, playerData.improvedPlayers?.[id], prog) || c;
    return <div className="w-full pointer-events-none"><FcCard card={{ ...rc, imageUrl: c.photoUrl || c.imageUrl } as any} variant="mini" level={prog?.trainingLevel ?? 0} rank={prog?.rank ?? 0} animated={false} /></div>;
  };
  const copies = (id: string) => (playerData.ownedCards || []).filter(x => x === id).length;
  const inLineup = (id: string) => (playerData.squad || []).includes(id) || bench.includes(id);
  const sellValue = cur ? Math.floor((cur.price || 0) * 0.75) : 0;
  const sellBlock = !cur ? "" : trainings[cur.id] ? "Hráč právě trénuje." : (inLineup(cur.id) && copies(cur.id) < 2) ? "Hráč je v sestavě nebo na lavičce." : "";
  const sell = () => {
    if (!cur || sellBlock) return;
    const owned2 = [...(playerData.ownedCards || [])]; const i = owned2.indexOf(cur.id); if (i < 0) return;
    owned2.splice(i, 1);
    const last = !owned2.includes(cur.id);
    const patch: Record<string, unknown> = { coins: (playerData.coins || 0) + sellValue, ownedCards: owned2 };
    if (last) { patch.squad = (playerData.squad || []).map(c => (c === cur.id ? null : c)); }
    persistUser(patch);
    flash(`Prodáno za ${sellValue.toLocaleString()} 🪙`); setConfirmSell(false); if (last) setSel(null);
  };
  const rankUp = (id: string) => {
    const p = playerData.cardProgress?.[id] || { trainingLevel: 0, rank: 0 };
    const cost = RANK_POINT_COSTS[Math.min(p.rank, RANK_POINT_COSTS.length - 1)];
    if (p.rank >= MAX_RANK || (playerData.rankPoints || 0) < cost) return;
    persistUser({ rankPoints: (playerData.rankPoints || 0) - cost, cardProgress: { ...(playerData.cardProgress || {}), [id]: { ...p, trainingLevel: 0, rank: p.rank + 1 } } });
  };
  const curStats = cur && isNewCard(cur) ? applyProgress(getCardStats(cur as any), playerData.cardProgress?.[cur.id]) : null;
  return (
    <div className="absolute inset-0 z-[90] flex flex-col" style={{ background: "linear-gradient(160deg,#04141c 0%,#0a2a36 55%,#0b1a3a 100%)" }}>
      <div className="px-3 pt-2 flex items-center gap-2" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))" }}>
        <button onClick={onClose} className="w-8 h-8 rounded-full bg-white/10 text-white text-lg">‹</button>
        <div className="fc-title text-[4.6vh] text-white">{tab === "my" ? "MY PLAYERS" : "STAR SIGNINGS"}</div>
        <div className="ml-4 flex">
          {(["star", "my"] as const).map(t => <button key={t} onClick={() => setTab(t)} className={"px-[2.4vh] h-[6vh] fc-head text-[2.2vh] border-b-[0.5vh] " + (tab === t ? "text-white border-[#19e08a]" : "text-white/50 border-transparent")}>{t === "my" ? "MY PLAYERS" : "STAR SIGNINGS"}</button>)}
        </div>
        <div className="ml-auto pr-3 text-white/70 text-[2.1vh]">{(playerData.ownedCards || []).length} players</div>
      </div>
      <div className="flex-1 min-h-0 flex gap-3 px-3 pb-3" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))", paddingRight: "max(0.75rem,env(safe-area-inset-right))" }}>
        <div className="flex-1 min-w-0 flex flex-col">
          {tab === "my" && <div className="flex gap-2 mb-2">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" className="flex-1 bg-black/50 border border-white/20 px-2 text-[2.2vh] text-white h-[5.6vh]" />
            {(["ovr", "atk", "def"] as const).map(k => <button key={k} onClick={() => setSort(k)} className={"px-3 h-[5.6vh] fc-head text-[2.1vh] border " + (sort === k ? "border-[#19d9d0] bg-[#19d9d0]/20 text-white" : "border-white/20 text-white/60")}>{k.toUpperCase()}</button>)}
          </div>}
          <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-6 gap-2 content-start pr-1">
            {tab === "my" && mine.map(x => (
              <button key={x.i} onClick={() => { setSel(x.id); setConfirmSell(false); }} className={"relative p-1 border " + (sel === x.id ? "border-[#19e08a] bg-[#19e08a]/15" : "border-white/15 bg-black/40")}>
                {face(x.id, x.card!)}
                {inSquad.has(x.id) && !x.dup && <div className="absolute bottom-1 inset-x-1 bg-[#19d9d0]/85 text-black text-[1.5vh] fc-head text-center">IN LINEUP</div>}
                {x.dup && <div className="absolute bottom-1 inset-x-1 bg-white/70 text-black text-[1.5vh] fc-head text-center">DUPLICATE</div>}
              </button>
            ))}
            {tab === "star" && star.map(c => (
              <button key={c.id} onClick={() => setSel(c.id)} className={"relative p-1 border " + (sel === c.id ? "border-[#19e08a]" : "border-white/15 bg-black/40")}>
                <img src={c.imageUrl} alt="" className="w-full aspect-[3/4] object-contain" />
                <div className={"absolute bottom-1 inset-x-1 text-[1.5vh] fc-head text-center " + (owned.has(c.id) ? "bg-[#19e08a] text-black" : "bg-black/70 text-[#ffe27a]")}>{owned.has(c.id) ? "OWNED" : `${c.price.toLocaleString()} 🪙`}</div>
              </button>
            ))}
            {tab === "my" && mine.length === 0 && <div className="col-span-6 text-white/60 text-[2.4vh] p-6 text-center">Nic nenalezeno.</div>}
          </div>
        </div>
        <div className="w-[30vw] bg-black/50 border border-white/15 p-3 text-white flex flex-col gap-2 overflow-y-auto">
          {cur ? (<>
            <div className="mx-auto w-[24vh] shrink-0">{face(cur.id, cur)}</div>
            <div className="fc-head text-[2.4vh] text-center leading-tight">{(cur as any).lastName ? `${(cur as any).firstName || ""} ${(cur as any).lastName}`.trim() : cur.name}</div>
            <div className="grid grid-cols-3 text-center text-[2.1vh]"><div><div className="text-white/50 text-[1.6vh]">OVR</div><b>{cur.overall}</b></div><div><div className="text-white/50 text-[1.6vh]">ATK</div><b>{cur.attack}</b></div><div><div className="text-white/50 text-[1.6vh]">DEF</div><b>{cur.defense}</b></div></div>
            {curStats && (
              <div className="rounded bg-black/40 p-2 space-y-[0.5vh]">
                {STAT_KEYS.map(k => (
                  <div key={k} className="grid grid-cols-[1fr_9vh_4vh] items-center gap-2 text-[1.9vh]">
                    <span className="text-white/80 truncate">{statLabelOf(k, cur)}</span>
                    <div className="h-[0.9vh] rounded bg-white/15"><div className="h-full rounded" style={{ width: `${(curStats[k] / STAT_CAP) * 100}%`, background: statColor(curStats[k]) }} /></div>
                    <b className="text-right" style={{ color: statColor(curStats[k]) }}>{Math.round(curStats[k])}</b>
                  </div>))}
              </div>)}
            {tab === "my" && <div className="flex justify-between text-[1.9vh] text-white/80"><span>Cena</span><b>{(cur.price || 0).toLocaleString()} 🪙</b></div>}
            {msg && <div className="text-center text-[#19e08a] text-[1.9vh] fc-head">{msg}</div>}
            <div className="mt-auto flex flex-col gap-2">
              {tab === "my" && isNewCard(cur) && <button onClick={() => setDetailId(cur.id)} className="h-[5.6vh] bg-[#0b1a4a] border-2 border-[#19d9d0] rounded-full text-white fc-head text-[2.1vh]">PLNÝ DETAIL</button>}
              {tab === "star" && !owned.has(cur.id) ? <button onClick={onStore} className="h-[6vh] bg-[#19e08a] text-black fc-head text-[2.4vh]">GO TO STORE</button> : <button onClick={onMyTeam} className="h-[5.6vh] bg-[#19d9d0]/25 border border-[#19d9d0] text-white fc-head text-[2.2vh]">MY TEAM</button>}
              {tab === "my" && (confirmSell
                ? <div className="flex gap-2"><button onClick={sell} className="flex-1 h-[5.6vh] bg-red-600 text-white fc-head text-[2vh]">POTVRDIT {sellValue.toLocaleString()} 🪙</button><button onClick={() => setConfirmSell(false)} className="px-3 h-[5.6vh] border border-white/30 text-white/80 fc-head text-[2vh]">ZRUŠIT</button></div>
                : <button disabled={!!sellBlock} onClick={() => setConfirmSell(true)} title={sellBlock} className="h-[5.6vh] border border-red-500/70 text-red-300 fc-head text-[2vh] disabled:opacity-35">{sellBlock ? sellBlock : `PRODAT ZA ${sellValue.toLocaleString()} 🪙`}</button>)}
            </div>
          </>) : <div className="m-auto text-white/50 text-[2.2vh] text-center">Vyber hráče</div>}
        </div>
      </div>
      {detailId && cards[detailId] && (
        <PlayerDetail card={cards[detailId]} progress={playerData.cardProgress?.[detailId]} rankPoints={playerData.rankPoints || 0} trainingActive={!!trainings[detailId]} improved={playerData.improvedPlayers?.[detailId]} onTrain={() => { setDetailId(null); onMyTeam(); }} onRankUp={() => rankUp(detailId)} onClose={() => setDetailId(null)} />
      )}
    </div>
  );
}
