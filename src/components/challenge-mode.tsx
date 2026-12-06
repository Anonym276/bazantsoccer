"use client";
import { useMemo, useState } from "react";
import { doc, setDoc } from "firebase/firestore";
import { useFirestore } from "@/firebase";
import type { ChallengeMode, GameConfig, PlayerData } from "@/lib/definitions";
import { buildMatch3DConfig } from "@/match3d/buildTeams";

const fmtLeft = (end?: number) => {
  if (!end) return "";
  const ms = end - Date.now(); if (ms <= 0) return "Ended";
  const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000);
  return d > 0 ? `${d}d ${h}h` : `${h}h ${Math.floor((ms % 3600000) / 60000)}m`;
};

/** Výchozí výzvy, když admin žádné nevytvořil. */
export const DEFAULT_CHALLENGES: ChallengeMode[] = [
  { id: "def-daily", name: "DAILY CHALLENGE", subtitle: "Win the challenge and earn great rewards", imageUrl: "/events/photos/p13048411.jpg", rounds: [
    { label: "ROUND 1", opponentOvr: 8, rewardCoins: 300 }, { label: "QUARTER FINAL", opponentOvr: 10, rewardCoins: 500 }, { label: "SEMI-FINALS", opponentOvr: 12, rewardCoins: 800 }, { label: "FINALS", opponentOvr: 14, rewardCoins: 1500 } ], retries: 3, active: true },
  { id: "def-weekend", name: "WEEKEND CUP", subtitle: "Four rounds, one trophy", imageUrl: "/events/photos/p186239.jpg", rounds: [
    { label: "ROUND 1", opponentOvr: 11, rewardCoins: 500 }, { label: "QUARTER FINAL", opponentOvr: 13, rewardCoins: 800 }, { label: "SEMI-FINALS", opponentOvr: 15, rewardCoins: 1200 }, { label: "FINALS", opponentOvr: 17, rewardCoins: 2500 } ], retries: 2, active: true },
  { id: "def-ultimate", name: "ULTIMATE CHALLENGE", subtitle: "For the strongest squads only", imageUrl: "/events/photos/p30188923.jpg", rounds: [
    { label: "ROUND 1", opponentOvr: 16, rewardCoins: 1000 }, { label: "ROUND 2", opponentOvr: 18, rewardCoins: 1500 }, { label: "ROUND 3", opponentOvr: 20, rewardCoins: 2500 }, { label: "ROUND 4", opponentOvr: 22, rewardCoins: 5000 } ], retries: 1, active: true },
];

export function ChallengeModeScreen({ user, playerData, gameConfig, setPlayerData, startMatch, squadOvr, playerName, onClose }: {
  user: { id: string }; playerData: PlayerData; gameConfig: GameConfig; setPlayerData?: (d: PlayerData) => void;
  startMatch?: (config: any, onComplete: (res: any) => void) => void; squadOvr: number; playerName?: string; onClose: () => void;
}) {
  const fs = useFirestore();
  const list = useMemo(() => {
    const admin = Object.values(gameConfig.challenges || {}).filter(c => c.active && (!c.endDate || c.endDate > Date.now()));
    return admin.length ? admin : DEFAULT_CHALLENGES;
  }, [gameConfig.challenges]);
  const [sel, setSel] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const ch = list.find(c => c.id === sel) || null;
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 2200); };
  const prog = (c: ChallengeMode) => playerData.challengeProgress?.[c.id] || { round: 0, used: 0 };
  const status = (c: ChallengeMode) => { const p = prog(c); const r = c.retries ?? 1; return p.round >= c.rounds.length ? "done" : p.used >= r ? "failed" : "open"; };

  const save = async (id: string, p: { round: number; used: number }, coins: number, cardId?: string) => {
    const owned = cardId ? [...(playerData.ownedCards || []), cardId] : playerData.ownedCards;
    const next = { ...playerData, ownedCards: owned, coins: (playerData.coins || 0) + coins, challengeProgress: { ...(playerData.challengeProgress || {}), [id]: p } };
    setPlayerData?.(next);
    if (fs) { try { await setDoc(doc(fs, "users", user.id), { coins: next.coins, ownedCards: next.ownedCards, challengeProgress: next.challengeProgress }, { merge: true }); } catch { /* offline */ } }
  };
  const reset = (c: ChallengeMode) => save(c.id, { round: 0, used: 0 }, 0);

  const play = (c: ChallengeMode) => {
    if (!startMatch) { flash("Zápas není dostupný"); return; }
    if ((playerData.squad || []).filter(Boolean).length < 6) { flash("Potřebuješ aspoň 6 hráčů v sestavě"); return; }
    const p = prog(c); const rd = c.rounds[p.round]; if (!rd) return;
    try {
      const config: any = buildMatch3DConfig(playerData, gameConfig, { name: rd.label, rating: rd.opponentOvr }, playerName);
      startMatch(config, (res: any) => {
        const won = (res?.homeGoals ?? 0) > (res?.awayGoals ?? 0) || res?.penaltyWinner === "H";
        if (won) save(c.id, { round: p.round + 1, used: p.used }, rd.rewardCoins || 0, rd.rewardCardId);
        else save(c.id, { round: p.round, used: p.used + 1 }, 0);
      });
    } catch { flash("Zápas se nepodařilo spustit"); }
  };

  return (
    <div className="absolute inset-0 z-[90] flex flex-col" style={{ background: "linear-gradient(160deg,#04141c 0%,#0a2a36 55%,#0b1a3a 100%)" }}>
      <div className="px-3 pt-2 flex items-center gap-2" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))" }}>
        <button onClick={() => (ch ? setSel(null) : onClose())} className="w-8 h-8 rounded-full bg-white/10 text-white text-lg">‹</button>
        <div className="fc-title text-[4.6vh] text-white">{ch ? ch.name : "CHALLENGE MODE"}</div>
        <div className="ml-auto pr-4 text-white/70 text-[2.1vh]">Squad OVR <b className="text-white">{squadOvr}</b></div>
      </div>
      {msg && <div className="absolute z-10 left-1/2 top-[10vh] -translate-x-1/2 px-5 py-2 rounded-full bg-black/80 border border-white/20 text-white text-[2.4vh]">{msg}</div>}
      {!ch && (
        <div className="flex-1 min-h-0 overflow-x-auto flex gap-3 px-3 py-3 snap-x" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))" }}>
          {list.map(c => {
            const st = status(c), p = prog(c);
            return (
              <button key={c.id} onClick={() => setSel(c.id)} className="snap-start shrink-0 w-[30vh] relative overflow-hidden border border-white/20 bg-black text-left">
                <div className="absolute inset-0" style={{ background: "linear-gradient(135deg,#6c3bd8,#2f6bf0 40%,#ff7a2a 80%,#ffd33a)" }} />
                {c.imageUrl && <img src={c.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/10 to-black/40" />
                <div className="absolute top-2 left-2 right-2 fc-title text-[3vh] leading-none text-white">{c.name}</div>
                <div className="absolute bottom-2 left-2 right-2 text-white">
                  <div className="text-[1.8vh] text-white/75">Progress: {p.round}/{c.rounds.length}</div>
                  {c.endDate && <div className="text-[1.8vh] text-[#19e08a]">Ends in: {fmtLeft(c.endDate)}</div>}
                  <div className={"mt-1 text-[1.9vh] fc-head " + (st === "done" ? "text-[#ffe27a]" : st === "failed" ? "text-[#ff6a6a]" : "text-white")}>{st === "done" ? "COMPLETED" : st === "failed" ? "FAILED" : "ENTER"}</div>
                </div>
              </button>
            );
          })}
        </div>
      )}
      {ch && (() => {
        const p = prog(ch), st = status(ch), retries = ch.retries ?? 1;
        return (
          <div className="flex-1 min-h-0 flex gap-3 px-3 pb-3" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))", paddingRight: "max(0.75rem,env(safe-area-inset-right))" }}>
            <div className="flex-1 min-w-0 flex flex-col gap-2">
              <div className="relative h-[46%] border border-white/20 overflow-hidden" style={{ background: "linear-gradient(135deg,#6c3bd8,#2f6bf0 40%,#ff7a2a 80%,#ffd33a)" }}>
                {ch.imageUrl && <img src={ch.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />}
                <div className="absolute inset-0 bg-gradient-to-r from-black/70 to-transparent" />
                <div className="absolute left-3 bottom-2 text-white"><div className="fc-title text-[4vh] leading-none">{ch.name}</div>{ch.subtitle && <div className="text-[2vh] text-white/80">{ch.subtitle}</div>}</div>
              </div>
              <div className="flex-1 min-h-0 flex items-stretch gap-1 overflow-x-auto bg-black/35 border border-white/10 p-2">
                {ch.rounds.map((r, i) => {
                  const done = i < p.round, cur = i === p.round && st === "open";
                  return (
                    <div key={i} className="flex items-center shrink-0">
                      <div className={"w-[22vh] h-full flex flex-col items-center justify-center border text-center py-2 " + (done ? "border-[#19e08a] bg-[#19e08a]/15" : cur ? "border-white bg-white/10" : "border-white/15 bg-black/40 opacity-70")}>
                        <div className="text-[2vh] text-white/70 fc-head">{r.label}</div>
                        <div className="text-[6vh]">{done ? "✅" : cur ? "⚽" : "🔒"}</div>
                        <div className="text-[2.4vh] text-[#ffe27a] fc-head">🪙 {r.rewardCoins || 0}{r.rewardCardId ? " + 🃏" : ""}</div>
                        <div className="text-[1.9vh] text-white/60">OVR {r.opponentOvr}</div>
                      </div>
                      {i < ch.rounds.length - 1 && <span className="text-white/40 px-1">▶</span>}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="w-[30vw] flex flex-col gap-2">
              <div className="bg-black/50 border border-white/15 p-3 text-white text-[2vh] flex-1">
                <div className="fc-head text-[#19d9d0] text-[2.2vh] mb-1">ENTRY CONDITIONS</div>
                <div className="flex justify-between"><span className="text-white/60">Retries</span><b>{Math.max(0, retries - p.used)} / {retries}</b></div>
                <div className="flex justify-between"><span className="text-white/60">Your OVR</span><b>{squadOvr}</b></div>
                <div className="flex justify-between"><span className="text-white/60">Formation</span><b>{playerData.formation || "4-3-3"}</b></div>
                <div className="flex justify-between"><span className="text-white/60">Total rewards</span><b className="text-[#ffe27a]">🪙 {ch.rounds.reduce((a, r) => a + (r.rewardCoins || 0), 0)}</b></div>
                <div className="mt-3 text-[1.7vh] text-white/60 leading-snug">Win every round in a row. Each round has a stronger opponent. Lose and you spend a retry.</div>
                {ch.endDate && <div className="flex justify-between"><span className="text-white/60">Ends in</span><b className="text-[#19e08a]">{fmtLeft(ch.endDate)}</b></div>}
              </div>
              {st === "open"
                ? <button onClick={() => play(ch)} className="h-[8vh] bg-[#19e08a] text-black fc-head text-[3vh]" style={{ clipPath: "polygon(0 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%)" }}>CONTINUE</button>
                : <button onClick={() => reset(ch)} className="h-[8vh] bg-white/10 border border-white/25 text-white fc-head text-[2.6vh]">{st === "done" ? "COMPLETED · PLAY AGAIN" : "FAILED · TRY AGAIN"}</button>}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
