"use client";
import { useMemo } from "react";
import type { PlayerData } from "@/lib/definitions";
import { PlayerModel3D } from "@/components/player-model-3d";
import { h2hSummary } from "@/components/play-flow";

/** FC Mobile "Player Profile": TEAM PROFILE | VS ATTACK PROFILE | HEAD TO HEAD PROFILE. */
export function ProfileCard({ user, playerData, squadOvr, onClose, onSettings, onLocker }: {
  user: { id: string; displayName?: string }; playerData: PlayerData; squadOvr: number; onClose: () => void; onSettings: () => void; onLocker: () => void;
}) {
  const st = playerData.stats || ({} as any);
  const played = st.matchesPlayed || 0, won = st.matchesWon || 0;
  const h2h = useMemo(() => h2hSummary(), []);
  const name = playerData.profile?.displayName || user.displayName || "Player";
  const Box = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <div className="flex-1 min-w-0 bg-black/45 border border-white/15 flex flex-col">
      <div className="text-center fc-head text-[2.2vh] text-[#19d9d0] py-1.5 border-b border-white/10 tracking-widest">{title}</div>
      <div className="flex-1 p-3 flex flex-col items-center justify-center gap-2 text-white">{children}</div>
    </div>
  );
  const Row = ({ k, v }: { k: string; v: React.ReactNode }) => <div className="w-full flex justify-between text-[2.1vh]"><span className="text-white/60">{k}</span><b>{v}</b></div>;
  return (
    <div className="absolute inset-0 z-[90] flex flex-col" style={{ background: "linear-gradient(160deg,#04141c 0%,#0a2a36 55%,#0b1a3a 100%)" }}>
      <div className="px-3 pt-2 flex items-center gap-2" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))" }}>
        <button onClick={onClose} className="w-8 h-8 rounded-full bg-white/10 text-white text-lg">‹</button>
        <div className="fc-title text-[4.6vh] text-white">{name}</div>
        <div className="ml-auto flex gap-2 pr-3">
          <button onClick={onLocker} className="h-[6vh] px-[2.4vh] bg-white/10 text-white fc-head text-[2.3vh] border border-white/20">LOCKER ROOM</button>
          <button onClick={onSettings} className="h-[6vh] px-[2.4vh] bg-white/10 text-white fc-head text-[2.3vh] border border-white/20">SETTINGS</button>
        </div>
      </div>
      <div className="flex-1 min-h-0 flex gap-3 px-3 pb-3" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))", paddingRight: "max(0.75rem,env(safe-area-inset-right))" }}>
        <Box title="TEAM PROFILE">
          <PlayerModel3D cosmetics={playerData.cosmetics} seed={user.id} className="w-full flex-1 min-h-0" />
          <div className="px-4 py-1 bg-gradient-to-b from-[#ff5a5a] to-[#8a1010] fc-title text-[3.4vh]" style={{ clipPath: "polygon(0 0,100% 0,100% 70%,50% 100%,0 70%)" }}>OVR {squadOvr}</div>
          <Row k="Formation" v={playerData.formation || "4-3-3"} />
          <Row k="Level" v={st.level || 0} />
        </Box>
        <Box title="VS ATTACK PROFILE">
          <Row k="Matches played" v={played} />
          <Row k="Wins" v={won} />
          <Row k="Win rate" v={played ? Math.round((won / played) * 100) + "%" : "–"} />
          <Row k="Leagues completed" v={st.leaguesCompleted || 0} />
          <Row k="Friendlies" v={st.friendlyMatchesPlayed || 0} />
        </Box>
        <Box title="HEAD TO HEAD PROFILE">
          <div className="fc-title text-[3.4vh] text-[#ffe27a]">{h2h.divName}</div>
          <Row k="Matches" v={h2h.played} />
          <Row k="Total wins" v={h2h.totalWins} />
          <Row k="Division progress" v={`${h2h.wins}/8`} />
        </Box>
      </div>
    </div>
  );
}
