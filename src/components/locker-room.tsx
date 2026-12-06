"use client";
import { useMemo, useState } from "react";
import { doc, setDoc, updateDoc } from "firebase/firestore";
import { useFirestore } from "@/firebase";
import type { PlayerCosmetics, PlayerData } from "@/lib/definitions";
import { PlayerModel3D } from "@/components/player-model-3d";
import { isUnlocked, STADIUMS } from "@/lib/cosmetics";
import { BallArt, BootArt, KitArt } from "@/components/reward-visual";
import { KitSvg } from "@/components/kit-svg";
import { BALLS, BOOTS, KITS, BACKGROUNDS, bgItem, RARITY_COLOR, CREST_SHAPES, CREST_SYMBOLS, CREST_PATTERNS, COLORS_BASIC, COLORS_EARN, crestSymbol, type Rarity, type CrestShape } from "@/lib/catalog";

type Tab = "hub" | "kit" | "ball" | "boots" | "number" | "stadium" | "appearance" | "team";
const FITS = [{ id: "tight", name: "Tight" }, { id: "regular", name: "Regular" }, { id: "loose", name: "Loose" }];
const SHAPE_PATH: Record<CrestShape, string> = {
  shield: "M8 6 H92 V52 C92 78 70 92 50 98 C30 92 8 78 8 52 Z",
  round: "M50 4 A46 46 0 1 1 49.9 4 Z",
  diamond: "M10 10 H90 L90 56 L50 98 L10 56 Z",
};

/** Vlastní klubový odznak: tvar + 2 barvy + vzor + herní symbol (+ jeho barva, obrys) + pozadí (animované podle odemčeného pozadí). */
export function ClubBadge({ shape = "shield", color = "#c8102e", color2, pattern = "plain", icon = "ball", iconColor = "#ffffff", outline = "#ffffff", bg, size = "8vh" }: { shape?: CrestShape; color?: string; color2?: string; pattern?: string; icon?: string; iconColor?: string; outline?: string; bg?: string; size?: string; name?: string }) {
  const b = bgItem(bg);
  const d = SHAPE_PATH[shape] || SHAPE_PATH.shield;
  const sy = crestSymbol(CREST_SYMBOLS.some(x => x.id === icon) ? icon : "ball");
  const c2 = color2 || color;
  const uid = "cb" + (shape + color + c2 + pattern).replace(/[^a-z0-9]/gi, "");
  return (
    <div className="relative shrink-0 flex items-center justify-center overflow-hidden rounded-[18%]" style={{ width: size, height: size, background: `linear-gradient(135deg,${b.a},${b.b})` }}>
      {b.anim === "pulse" && <span className="absolute inset-0 animate-pulse" style={{ background: "radial-gradient(circle,rgba(255,255,255,.35),transparent 65%)" }} />}
      {b.anim === "sparkle" && <span className="absolute inset-0 animate-pulse" style={{ backgroundImage: "radial-gradient(rgba(255,255,255,.9) 8%,transparent 9%)", backgroundSize: "30% 30%" }} />}
      {b.anim === "stripes" && <span className="absolute inset-[-30%]" style={{ background: "repeating-linear-gradient(115deg,rgba(255,255,255,.12) 0 12%,transparent 12% 24%)", animation: "lkStripe 3s linear infinite" }} />}
      {b.anim === "wave" && <span className="absolute inset-0" style={{ background: "linear-gradient(90deg,transparent,rgba(255,255,255,.28),transparent)", animation: "lkWave 2.4s ease-in-out infinite" }} />}
      <svg viewBox="0 0 100 104" className="relative w-[78%] h-[78%] drop-shadow-[0_0.4vh_0.6vh_rgba(0,0,0,.6)]">
        <defs><clipPath id={uid}><path d={d} /></clipPath></defs>
        <path d={d} fill={color} />
        <g clipPath={`url(#${uid})`} fill={c2}>
          {pattern === "split" && <rect x="50" y="0" width="60" height="110" />}
          {pattern === "band" && <rect x="0" y="40" width="100" height="22" />}
          {pattern === "chevron" && <path d="M0 30L50 62L100 30V50L50 82L0 50Z" />}
          {pattern === "stripes" && [0, 1, 2].map(i => <rect key={i} x={14 + i * 30} y="0" width="14" height="110" />)}
        </g>
        <path d={d} fill="none" stroke={outline} strokeWidth="4" />
        <g transform="translate(26 24) scale(1.2)" color={iconColor} dangerouslySetInnerHTML={{ __html: sy.svg }} />
      </svg>
      <style>{`@keyframes lkStripe{to{transform:translateX(24%)}}@keyframes lkWave{0%{transform:translateX(-100%)}100%{transform:translateX(100%)}}`}</style>
    </div>
  );
}
const badgeProps = (c: any) => ({ shape: c.crestShape, color: c.crestColor, color2: c.crestColor2, pattern: c.crestPattern, icon: c.crestIcon, iconColor: c.crestIconColor, outline: c.crestOutline, bg: c.clubBg });

const rarOrder: Record<Rarity, number> = { legendary: 0, epic: 1, rare: 2, common: 3 };

export function LockerRoom({ user, playerData, setPlayerData, initialTab, onClose, gameConfig }: {
  user: { id: string }; playerData: PlayerData; setPlayerData?: (d: PlayerData) => void; initialTab?: Tab | "emotes"; onClose: () => void; gameConfig?: any;
}) {
  const [numPlayer, setNumPlayer] = useState<string | null>(null);
  const fs = useFirestore();
  const [view, setView] = useState<"hub" | Tab>((initialTab === "emotes" ? "hub" : initialTab) || "hub");
  const [dirty, setDirty] = useState(false);
  const [appTab, setAppTab] = useState<"fit" | "boots">("fit");
  const [kitTarget, setKitTarget] = useState<string>("shirtColor");
  const [teamTab, setTeamTab] = useState<"name" | "badge" | "bg">("name");
  const [c, setC] = useState<PlayerCosmetics & Record<string, any>>((playerData.cosmetics as any) || {
    shirtColor: "#cc1111", pantsColor: "#ffffff", sleeveLength: "short", sponsorText: "", selectedBall: "classic", selectedBoots: "classic-black",
  });
  const [clubName, setClubName] = useState<string>((playerData as any).clubName || "FC Bažanti Bažantnice");
  const up = (p: Record<string, any>) => { setC(prev => ({ ...prev, ...p })); setDirty(true); };
  const save = async () => {
    const nm = clubName.trim() || "FC Bažanti Bažantnice";
    // starý klíč `kit` (legacy) by přebíjel nový dres → odstranit; cosmetics se zapisují CELÉ (ne hlubokým merge, který staré klíče nechával)
    const cc: Record<string, any> = { ...c }; delete cc.kit;
    Object.keys(cc).forEach(k => { if (cc[k] === undefined) delete cc[k]; });
    setPlayerData?.({ ...playerData, cosmetics: cc as any, clubName: nm } as any);
    if (fs) {
      try { await updateDoc(doc(fs, "users", user.id), { cosmetics: cc, clubName: nm }); }
      catch { try { await setDoc(doc(fs, "users", user.id), { cosmetics: cc, clubName: nm }, { merge: true }); } catch { /* offline */ } }
    }
    setDirty(false);
    setView("hub");
  };
  // změny se ukládají automaticky při odchodu (dřív se ztratily, když se hráč vrátil bez CONFIRM → v zápase zůstal starý dres)
  const back = () => { if (dirty) void save(); if (view === "hub") onClose(); else setView("hub"); };
  const titles: Record<string, string> = { hub: "LOCKER ROOM", kit: "SELECT KIT", ball: "SELECT BALL", appearance: "APPEARANCE", number: "NUMBER", team: "HOME TEAM", boots: "BOOTS", stadium: "STADIUMS" };
  const sel = (on: boolean) => on ? "border-[#19e08a] bg-[#19e08a]/20" : "border-white/20 bg-black/40";
  const confirmBtn = (
    <button disabled={!dirty} onClick={save} className={"h-[6.4vh] px-[4vh] fc-head text-[2.8vh] " + (dirty ? "bg-[#19e08a] text-black" : "bg-white/10 text-white/35")} style={{ clipPath: "polygon(0 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%)" }}>CONFIRM</button>
  );
  const tile = (id: Tab, label: string, inner: React.ReactNode, cls = "") => (
    <button key={id} onClick={() => setView(id)} className={"relative border border-white/25 bg-black/55 flex flex-col items-center justify-center text-white " + cls} style={{ aspectRatio: "1.7" }}>
      <span className="absolute top-1 left-2 text-[1.5vh] fc-head text-white/70 tracking-wide">{label}</span>
      <div className="mt-[1.6vh]">{inner}</div>
    </button>
  );

  // jen vlastněné věci, seřazené podle vzácnosti
  const owned = useMemo(() => ({
    ball: BALLS.filter(b => isUnlocked("ball", b.id)).sort((a, b) => rarOrder[a.rarity] - rarOrder[b.rarity]),
    boots: BOOTS.filter(b => isUnlocked("boots", b.id)).sort((a, b) => rarOrder[a.rarity] - rarOrder[b.rarity]),
    kit: KITS.filter(k => isUnlocked("kit", k.id)).sort((a, b) => rarOrder[a.rarity] - rarOrder[b.rarity]),
    bg: BACKGROUNDS.filter(b => isUnlocked("bg", b.id)),
    stadium: STADIUMS.map((s, i) => ({ ...s, i })).filter(s => isUnlocked("stadium", s.i)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [view]);
  const _sq = ((playerData as any).squad || []).filter(Boolean) as string[];
  const _cards = (gameConfig?.cards || {}) as Record<string, any>;
  const _knum: Record<string, string> = (c as any).kitNumbers || {};
  const _cur = numPlayer || _sq[0] || null;
  const _curCard = _cur ? _cards[_cur] : null;
  const curKitId = (c as any).kitId;
  const curStadium: number = (c as any).stadiumIdx ?? 0;
  const [stPos, setStPos] = useState(0);
  const stList = owned.stadium.length ? owned.stadium : [{ ...STADIUMS[0], i: 0 }];
  const stCur = stList[stPos % stList.length];

  const gridPanel = (title: string, count: number, children: React.ReactNode, footer?: React.ReactNode) => (
    <div className="absolute right-3 top-2 bottom-3 w-[46vw] bg-black/65 border border-white/20 text-white flex flex-col" style={{ right: "max(0.75rem,env(safe-area-inset-right))" }}>
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/15"><span className="fc-head text-[2vh] text-[#19d9d0]">{title}</span><span className="text-[1.6vh] text-white/60">OWNED {count}</span></div>
      <div className="flex-1 min-h-0 overflow-y-auto p-2 grid grid-cols-4 gap-2 content-start">{children}</div>
      {footer}
    </div>
  );
  const cell = (on: boolean, rarity: Rarity, onClick: () => void, art: React.ReactNode, label: string) => (
    <button onClick={onClick} className={"relative border p-1.5 text-center " + sel(on)} style={{ borderBottom: `0.5vh solid ${RARITY_COLOR[rarity]}` }}>
      {on && <span className="absolute top-0.5 right-1 text-[#19e08a] text-[2vh]">✓</span>}
      <div className="flex items-center justify-center h-[9vh]">{art}</div>
      <div className="text-[1.4vh] fc-head mt-0.5 truncate">{label.toUpperCase()}</div>
    </button>
  );
  const bootCells = owned.boots.map(b => cell(c.selectedBoots === b.id, b.rarity, () => up({ selectedBoots: b.id }), <BootArt id={b.id} className="w-[11vh] h-[6vh]" />, b.name));

  return (
    <div className="absolute inset-0 z-[95] flex flex-col" style={{ background: "radial-gradient(120% 90% at 50% 45%,#3a3c40 0%,#1b1d21 55%,#0b0c0e 100%)" }}>
      <div className="absolute inset-x-0 top-0 h-[55%] opacity-40" style={{ background: "repeating-linear-gradient(90deg,#26282c 0 9vh,#17181b 9vh 9.6vh)" }} />
      <div className="relative px-3 pt-2 flex items-center gap-2" style={{ paddingLeft: "max(0.75rem,env(safe-area-inset-left))" }}>
        <button onClick={back} className="w-8 h-8 rounded-full bg-white/10 text-white text-lg">‹</button>
        <div className="fc-title text-[4.2vh] text-white">{titles[view]}</div>
        {view !== "hub" && <div className="ml-auto pr-3">{confirmBtn}</div>}
      </div>
      <div className="relative flex-1 min-h-0">
        <div className={"absolute inset-y-0 " + (view === "ball" || view === "kit" || view === "boots" || (view === "appearance" && appTab === "boots") ? "left-[6%] right-[52%]" : "left-[28%] right-[34%]")}>
          <PlayerModel3D key={view === "number" ? "num-" + (_cur || "x") : "std"} cosmetics={c as any} className="absolute inset-0" seed={view === "number" && _cur ? _cur : user.id} draggable {...(view === "number" ? { spin: false, yaw: Math.PI, jerseyNumber: _cur ? (_knum[_cur] ?? "") : String(c.jerseyNumber || ""), jerseyName: _curCard?.name, heightCm: _curCard?.heightCm } : {})} focus={(view === "boots" || (view === "appearance" && appTab === "boots")) ? "feet" : view === "number" ? "body" : "body"} />
        </div>

        {view === "hub" && (<>
          <div className="absolute left-3 top-1 w-[24vw] flex flex-col gap-2" style={{ left: "max(0.75rem,env(safe-area-inset-left))" }}>
            <div className="text-[1.5vh] fc-head text-white/70">CUSTOMIZATION</div>
            <div className="flex items-center gap-2 bg-black/55 border border-white/20 px-2 py-1.5">
              <ClubBadge {...badgeProps(c)} size="4.2vh" /><span className="text-white text-[2vh] fc-head truncate">{clubName}</span>
            </div>
            <div className="text-[1.5vh] fc-head text-white/70 mt-1">STADIUMS</div>
            <div className={"relative overflow-hidden border-2 " + (curStadium === stCur.i ? "border-[#19e08a]" : "border-white/25")} style={{ aspectRatio: "1.6" }}>
              <img src={stCur.img} alt="" className="absolute inset-0 w-full h-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 to-transparent" />
              {curStadium === stCur.i && <span className="absolute top-1 right-1 bg-[#19e08a] text-black fc-head text-[1.4vh] px-1.5 py-0.5">✓ SELECTED</span>}
              <div className="absolute bottom-1 left-2 right-2 text-white"><div className="text-[1.7vh] fc-head">{stCur.name}</div></div>
            </div>
            <div className="flex justify-center items-center gap-4 text-white text-[3vh]">
              <button onClick={() => setStPos((stPos + stList.length - 1) % stList.length)}>‹</button>
              <button onClick={() => { up({ stadiumIdx: stCur.i }); }} disabled={curStadium === stCur.i} className={"fc-head text-[1.7vh] px-3 py-0.5 " + (curStadium === stCur.i ? "bg-white/10 text-white/40" : "bg-[#19e08a] text-black")}>{curStadium === stCur.i ? "SELECTED" : "SELECT"}</button>
              <button onClick={() => setStPos((stPos + 1) % stList.length)}>›</button>
            </div>
            {dirty && <button onClick={save} className="fc-head text-[1.8vh] bg-[#19e08a] text-black py-1">CONFIRM</button>}
          </div>
          <div className="absolute right-3 top-1 w-[32vw] grid grid-cols-2 gap-2" style={{ right: "max(0.75rem,env(safe-area-inset-right))" }}>
            {tile("team", "HOME TEAM", <ClubBadge {...badgeProps(c)} size="8vh" />)}
            {tile("ball", "BALL", <BallArt id={c.selectedBall} className="w-[8vh] h-[8vh]" />)}
            {tile("kit", "KIT", <KitArt name={(c as any).kitId || "Classic"} className="w-[8vh] h-[8vh]" />)}
            {tile("number", "NUMBER", <span className="fc-title text-[5.6vh] text-[#19d9d0]">{c.jerseyNumber || "10"}</span>)}
            {tile("appearance", "APPEARANCE", <BootArt id={c.selectedBoots} className="w-[10vh] h-[5.6vh]" />, "col-span-2")}
          </div>
        </>)}

        {view === "kit" && gridPanel("KITS", owned.kit.length, owned.kit.map(k => cell(
          (curKitId ? curKitId === k.id : c.shirtColor === k.shirt && (c.kitPattern || "plain") === k.pattern), k.rarity,
          () => up({ kitId: k.id, shirtColor: k.shirt, pantsColor: k.pants, kitPattern: k.pattern, kitColor2: k.c2, kitTrim: k.trim, kitSleeve: k.sleeve, kitTone: k.tone, kitCollar: k.collar }),
          <KitArt name={k.id} className="w-[9vh] h-[9vh]" />, k.name)), (() => {
          const cols = [...COLORS_BASIC, ...COLORS_EARN.map(x => x.id).filter(id => isUnlocked("color", id))];
          const targets: [string, string, string][] = [["SHIRT", "shirtColor", "#cc1111"], ["PATTERN", "kitColor2", "#ffffff"], ["TRIM", "kitTrim", "#ffffff"], ["SHORTS", "pantsColor", "#ffffff"]];
          return (<div className="border-t border-white/15 p-2">
            <div className="flex gap-1 mb-1">{targets.map(([lb, key]) => <button key={key} onClick={() => setKitTarget(key)} className={"flex-1 py-1 fc-head text-[1.5vh] border " + sel(kitTarget === key)}>{lb}</button>)}</div>
            <div className="flex flex-wrap gap-1.5">{cols.map(col => <button key={col} onClick={() => up({ [kitTarget]: col })} className={"w-[4vh] h-[4vh] rounded-full border-2 " + (((c as any)[kitTarget] || targets.find(t => t[1] === kitTarget)![2]) === col ? "border-white scale-110" : "border-white/20")} style={{ background: col }} />)}</div>
            <div className="text-[1.3vh] text-white/45 mt-1">Další barvy získáš v odměnách.</div>
          </div>); })())}

        {view === "ball" && gridPanel("BALLS", owned.ball.length, owned.ball.map(b => cell(c.selectedBall === b.id, b.rarity, () => up({ selectedBall: b.id }), <BallArt id={b.id} className="w-[9vh] h-[9vh]" />, b.name)))}

        {view === "boots" && gridPanel("BOOTS", owned.boots.length, bootCells)}

        {view === "appearance" && (<>
          <div className="absolute left-3 top-2 flex flex-col gap-2" style={{ left: "max(0.75rem,env(safe-area-inset-left))" }}>
            {([["fit", "JERSEY FIT"], ["boots", "BOOTS"]] as const).map(([id, lb]) => (
              <button key={id} onClick={() => setAppTab(id)} className={"w-[11vh] h-[9vh] border text-white fc-head text-[1.5vh] flex items-center justify-center text-center " + (appTab === id ? "bg-[#19e08a] text-black border-[#19e08a]" : "bg-black/55 border-white/25")}>{lb}</button>
            ))}
          </div>
          {appTab === "fit" && <div className="absolute right-3 top-2 w-[32vw] bg-black/60 border border-white/20 p-3 text-white" style={{ right: "max(0.75rem,env(safe-area-inset-right))" }}>
            <div className="grid grid-cols-3 gap-2">{FITS.map(x => <button key={x.id} onClick={() => up({ jerseyFit: x.id })} className={"py-4 border fc-head text-[2vh] " + sel((c.jerseyFit || "regular") === x.id)}>{x.name.toUpperCase()}</button>)}</div>
          </div>}
          {appTab === "boots" && gridPanel("BOOTS", owned.boots.length, bootCells)}
        </>)}

        {view === "number" && (() => {
          const squadIds = ((playerData as any).squad || []).filter(Boolean) as string[];
          const cards = (gameConfig?.cards || {}) as Record<string, any>;
          const kn: Record<string, string> = (c as any).kitNumbers || {};
          const cur = numPlayer || squadIds[0] || null;
          const val = cur ? (kn[cur] ?? "") : String(c.jerseyNumber || "");
          const setVal = (v: string) => { if (cur) up({ kitNumbers: { ...kn, [cur]: v }, ...(cur === squadIds[0] ? { jerseyNumber: v } : {}) }); else up({ jerseyNumber: v }); };
          return (<>
            <div className="absolute left-3 top-2 bottom-3 w-[26vw] bg-black/60 border border-white/20 overflow-y-auto" style={{ left: "max(0.75rem,env(safe-area-inset-left))" }}>
              <div className="fc-head text-[1.6vh] text-white/70 px-2 py-1">SQUAD</div>
              {squadIds.length === 0 && <div className="text-white/50 text-[1.7vh] p-2">Nejdřív sestav tým.</div>}
              {squadIds.map((id, i) => (
                <button key={id + i} onClick={() => setNumPlayer(id)} className={"w-full flex items-center gap-2 px-2 py-1.5 border-b border-white/10 text-left text-white " + (cur === id ? "bg-[#19e08a]/25" : "")}>
                  <span className="fc-title text-[3vh] w-[5vh] text-[#19d9d0] text-center">{kn[id] ?? (i + 1)}</span>
                  {cards[id]?.imageUrl && <img src={cards[id].imageUrl} alt="" className="h-[5vh] w-auto object-contain" />}
                  <span className="fc-head text-[1.8vh] truncate">{cards[id]?.name || ("Hráč " + (i + 1))}</span>
                </button>
              ))}
            </div>
            <div className="absolute bottom-[3vh] left-1/2 -translate-x-1/2 pointer-events-none text-white/60 text-[1.8vh] bg-black/40 px-[2vh] py-[0.8vh] rounded-full">Otáčej postavu prstem · jméno a číslo jsou na zádech</div>
            <div className="absolute right-3 top-2 w-[32vw] bg-black/60 border border-white/20 p-3 text-white space-y-2" style={{ right: "max(0.75rem,env(safe-area-inset-right))" }}>
              <div className="fc-head text-[2.2vh] text-[#19d9d0]">SELECT KIT NUMBER</div>
              <div className="text-[1.7vh] text-white/60 truncate">{cur ? (cards[cur]?.name || ("Hráč " + (squadIds.indexOf(cur) + 1))) : "Hráč"}</div>
              <div className="bg-black/60 border border-white/25 text-right px-3 fc-title text-[6vh] leading-tight">{val || "–"}</div>
              <div className="grid grid-cols-3 gap-2">
                {["1","2","3","4","5","6","7","8","9","⌫","0","✓"].map(k => (
                  <button key={k} onClick={() => {
                    if (k === "⌫") setVal(String(val).slice(0, -1));
                    else if (k === "✓") { /* confirm via CONFIRM button */ }
                    else { const n = (String(val) + k).slice(-2); setVal(String(Math.min(99, Number(n)))); }
                  }} className="h-[7.5vh] bg-white/10 border border-white/20 fc-title text-[3.4vh]">{k}</button>
                ))}
              </div>
              <input value={c.sponsorText || ""} maxLength={12} onChange={e => up({ sponsorText: e.target.value })} className="w-full bg-black/50 border border-white/25 px-2 py-1 text-[2vh] text-white" placeholder="SPONSOR" />
            </div>
          </>);
        })()}

        {view === "team" && (
          <div className="absolute right-3 top-2 bottom-3 w-[46vw] bg-black/65 border border-white/20 text-white flex flex-col" style={{ right: "max(0.75rem,env(safe-area-inset-right))" }}>
            <div className="flex border-b border-white/15">
              {([["name", "NAME"], ["badge", "BADGE"], ["bg", "BACKGROUND"]] as const).map(([id, lb]) => (
                <button key={id} onClick={() => setTeamTab(id)} className={"flex-1 py-2 fc-head text-[1.8vh] " + (teamTab === id ? "bg-[#19e08a] text-black" : "text-white/70")}>{lb}</button>
              ))}
            </div>
            <div className="flex items-center gap-4 p-3 border-b border-white/10">
              <ClubBadge {...badgeProps(c)} size="14vh" />
              <div className="fc-title text-[3.6vh] truncate">{clubName || "—"}</div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-3">
              {teamTab === "name" && (<div className="space-y-2">
                <div className="text-[1.7vh] text-white/70">Název klubu</div>
                <input value={clubName} maxLength={24} onChange={e => { setClubName(e.target.value); setDirty(true); }} className="w-full bg-black/50 border border-white/25 px-3 py-2 text-[2.6vh] fc-head text-white" placeholder="CLUB NAME" />
              </div>)}
              {teamTab === "badge" && (() => {
                const ownedCols = [...COLORS_BASIC, ...COLORS_EARN.map(x => x.id).filter(id => isUnlocked("color", id))];
                const sw = (cur: string | undefined, def: string, key: string) => <div className="flex flex-wrap gap-1.5">{ownedCols.map(col => <button key={col} onClick={() => up({ [key]: col })} className={"w-[4.4vh] h-[4.4vh] rounded-full border-2 " + ((cur || def) === col ? "border-white scale-110" : "border-white/20")} style={{ background: col }} />)}</div>;
                const ownedSy = CREST_SYMBOLS.filter(x => isUnlocked("icon", x.id));
                return (<div className="space-y-3">
                <div><div className="text-[1.6vh] text-white/60 mb-1">TVAR</div><div className="flex gap-2">{CREST_SHAPES.map(s => <button key={s} onClick={() => up({ crestShape: s })} className={"px-4 py-2 border fc-head text-[1.8vh] " + sel((c.crestShape || "shield") === s)}>{s.toUpperCase()}</button>)}</div></div>
                <div><div className="text-[1.6vh] text-white/60 mb-1">VZOR</div><div className="flex gap-2 flex-wrap">{CREST_PATTERNS.map(p => <button key={p} onClick={() => up({ crestPattern: p })} className={"px-3 py-2 border fc-head text-[1.6vh] " + sel((c.crestPattern || "plain") === p)}>{p.toUpperCase()}</button>)}</div></div>
                <div><div className="text-[1.6vh] text-white/60 mb-1">HLAVNÍ BARVA</div>{sw(c.crestColor, "#c8102e", "crestColor")}</div>
                {(c.crestPattern || "plain") !== "plain" && <div><div className="text-[1.6vh] text-white/60 mb-1">DRUHÁ BARVA</div>{sw(c.crestColor2, c.crestColor || "#c8102e", "crestColor2")}</div>}
                <div><div className="text-[1.6vh] text-white/60 mb-1">OBRYS</div>{sw(c.crestOutline, "#ffffff", "crestOutline")}</div>
                <div><div className="text-[1.6vh] text-white/60 mb-1">SYMBOL ({ownedSy.length}/{CREST_SYMBOLS.length})</div><div className="flex flex-wrap gap-2">{ownedSy.map(sy => <button key={sy.id} onClick={() => up({ crestIcon: sy.id })} className={"w-[6.4vh] h-[6.4vh] border p-1 " + sel((c.crestIcon || "ball") === sy.id)} style={{ borderBottom: `0.4vh solid ${RARITY_COLOR[sy.rarity]}` }}><svg viewBox="0 0 40 40" className="w-full h-full text-white" dangerouslySetInnerHTML={{ __html: sy.svg }} /></button>)}</div></div>
                <div><div className="text-[1.6vh] text-white/60 mb-1">BARVA SYMBOLU</div>{sw(c.crestIconColor, "#ffffff", "crestIconColor")}</div>
                <div className="text-[1.5vh] text-white/50">Další barvy a symboly získáš v odměnách — Star Pass, Road to Victory, eventy a advent.</div>
              </div>); })()}
              {teamTab === "bg" && (<div className="grid grid-cols-4 gap-2">
                {owned.bg.map(b => (
                  <button key={b.id} onClick={() => up({ clubBg: b.id })} className={"border p-1.5 text-center " + sel((c.clubBg || "bg_default") === b.id)} style={{ borderBottom: `0.5vh solid ${RARITY_COLOR[b.rarity]}` }}>
                    <div className="flex justify-center"><ClubBadge {...badgeProps(c)} bg={b.id} size="8vh" /></div>
                    <div className="text-[1.4vh] fc-head mt-0.5 truncate">{b.name.toUpperCase()}</div>
                    {b.anim && b.anim !== "none" && <div className="text-[1.2vh] text-[#ffc83d]">ANIMATED</div>}
                  </button>
                ))}
                <div className="col-span-4 text-[1.5vh] text-white/50 mt-1">Další pozadí (i animovaná) získáš v odměnách — Star Pass, Road to Victory a eventy.</div>
              </div>)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
