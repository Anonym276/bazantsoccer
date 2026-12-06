'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { hapticLight } from '@/lib/haptics';
import { uiBack, uiSuccess, uiError, uiPick } from '@/lib/ui-sounds';
import { grantUnlock, randomUnlock } from '@/lib/cosmetics';
import { BOOTS } from '@/lib/catalog';

/**
 * GOLDEN BOOT — ZONE HUNTER.
 * Každý den je v bráně schovaná jedna „zlatá zóna“. Máš 5 střel. Po každé střele dostaneš teplo/studeno (vzdálenost od zlaté zóny).
 * Brankář si PAMATUJE, kam střílíš — čím častěji míříš do stejné zóny, tím spíš tam skočí, takže musíš měnit místa.
 * Zásah zlaté zóny = střepina zlaté kopačky; 6 střepin = legendární kopačka.
 */
const KEY = 'fc_gb_v1';
const NEED = 6, SHOTS = 5;
const day = () => new Date().toISOString().slice(0, 10);
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
type St = { day: string; shots: number; shards: number; heat: number[]; goals: number; done: number };
const fresh = (): St => ({ day: day(), shots: SHOTS, shards: 0, heat: Array(9).fill(0), goals: 0, done: 0 });
const load = (): St => { try { const r = JSON.parse(localStorage.getItem(KEY) || 'null'); if (r) { const base = { ...fresh(), ...r }; return base.day === day() ? base : { ...base, day: day(), shots: SHOTS }; } } catch { /* */ } return fresh(); };

export default function GoldenBootEvent({ onClose, onGrant, onTournaments }: { onClose: () => void; onGrant: (coins: number) => void; onTournaments: () => void }) {
  const [st, setSt] = useState<St>(fresh);
  const [aim, setAim] = useState<number | null>(null);
  const [power, setPower] = useState<number | null>(null); // null = neběží
  const [msg, setMsg] = useState('Vyber zónu v bráně a zastav měřič síly v zelené.');
  const [hint, setHint] = useState('');
  const [flash, setFlash] = useState<{ z: number; r: 'goal' | 'save' | 'miss' | 'gold' } | null>(null);
  const tRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pRef = useRef(0);
  useEffect(() => { setSt(load()); return () => { if (tRef.current) clearInterval(tRef.current); }; }, []);
  const gold = useMemo(() => hash('gb' + day()) % 9, []);
  const save = (n: St) => { setSt(n); try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* */ } };
  const dist = (a: number, b: number) => Math.hypot((a % 3) - (b % 3), Math.floor(a / 3) - Math.floor(b / 3));

  const start = () => {
    if (aim === null || st.shots <= 0) return;
    hapticLight(); uiPick(); pRef.current = 0; let dir = 1;
    setPower(0);
    tRef.current = setInterval(() => { pRef.current += dir * 0.035; if (pRef.current >= 1) { pRef.current = 1; dir = -1; } if (pRef.current <= 0) { pRef.current = 0; dir = 1; } setPower(pRef.current); }, 16);
  };
  const stop = () => {
    if (tRef.current) clearInterval(tRef.current); tRef.current = null;
    const p = pRef.current; setPower(null);
    const z = aim as number;
    const heat = st.heat.slice(); heat[z] += 1;
    const total = heat.reduce((a, b) => a + b, 0);
    let res: 'goal' | 'save' | 'miss' | 'gold' = 'goal';
    if (p < 0.55 || p > 0.88) res = 'miss';
    else { const keeperP = Math.min(0.85, 0.15 + (heat[z] / total) * 0.9); if (Math.random() < keeperP) res = 'save'; }
    let shards = st.shards, goals = st.goals;
    if (res === 'goal') { goals += 1; if (z === gold) { res = 'gold'; shards += 1; } }
    const d = dist(z, gold);
    setHint(z === gold ? 'ZLATÁ ZÓNA!' : d <= 1 ? '🔥 Horko — zlatá zóna je hned vedle' : d <= 1.5 ? 'Teplo' : 'Studeno');
    setMsg(res === 'gold' ? 'Zlatá střepina získána!' : res === 'goal' ? 'Gól!' : res === 'save' ? 'Brankář si pamatoval tuhle zónu — chytil.' : 'Špatná síla — míč mimo.');
    res === 'gold' || res === 'goal' ? uiSuccess() : uiError();
    setFlash({ z, r: res }); setTimeout(() => setFlash(null), 1200);
    let n: St = { ...st, shots: st.shots - 1, heat, goals, shards };
    if (shards >= NEED) {
      const r = randomUnlock('boots', 'legendary') || randomUnlock('boots');
      if (r?.id) grantUnlock('boots', r.id as string); else grantUnlock('boots', BOOTS[BOOTS.length - 1].id);
      onGrant(5000); n = { ...n, shards: shards - NEED, done: st.done + 1 };
      setMsg('Složil jsi Zlatou kopačku! +5000 coinů a nová legendární kopačka.');
    }
    save(n); setAim(null);
  };

  return (
    <div className="absolute inset-0 z-[90] overflow-hidden text-white" style={{ background: 'radial-gradient(120% 90% at 50% 0%,#6b4a12 0%,#2a1a05 55%,#0a0804 100%)' }}>
      <div className="absolute left-0 right-0 top-0 h-[7vh] flex items-center gap-3 px-3">
        <button onClick={() => { uiBack(); onClose(); }} className="w-[5vh] h-[5vh] rounded-full bg-black/40 text-[3vh]">‹</button>
        <div className="fc-title text-[3.8vh]">GOLDEN BOOT · ZONE HUNTER</div>
        <button onClick={onTournaments} className="ml-auto h-[5vh] px-4 bg-white/10 border border-white/25 fc-head text-[2vh]">TURNAJE</button>
      </div>
      <div className="absolute inset-x-0 top-[8vh] bottom-0 flex gap-[3vw] px-[3vw] pb-[2vh]">
        <div className="w-[28%] flex flex-col gap-2">
          <div className="bg-black/45 border border-[#ffc83d]/50 p-3">
            <div className="fc-head text-[2vh] text-[#ffc83d]">ZLATÁ KOPAČKA</div>
            <div className="flex gap-1 mt-2">{Array.from({ length: NEED }).map((_, i) => <div key={i} className={'flex-1 h-[5vh] border ' + (i < st.shards ? 'bg-[#ffc83d] border-white' : 'bg-black/40 border-white/25')} style={{ clipPath: 'polygon(0 20%,100% 0,100% 80%,0 100%)' }} />)}</div>
            <div className="text-[1.7vh] text-white/70 mt-2">Zasáhni dnešní zlatou zónu. {NEED} střepin = legendární kopačka + 5000 coinů. Složeno: {st.done}×</div>
          </div>
          <div className="bg-black/45 border border-white/20 p-3 text-[1.8vh] text-white/85">
            <div className="fc-head text-[2vh] text-[#19d9d0]">PRAVIDLA</div>
            <ul className="mt-1 space-y-1"><li>Dnes máš {SHOTS} střel (zbývá {st.shots}).</li><li>Po střele dostaneš teplo/studeno.</li><li>Brankář si pamatuje tvé střely — střílej pokaždé jinam!</li><li>Síla musí skončit v zelené.</li></ul>
          </div>
          <div className="text-[2vh] text-[#ffe27a] fc-head min-h-[4vh]">{hint}</div>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center gap-3">
          <div className="grid grid-cols-3 gap-2 w-[min(60vh,100%)] aspect-[2.4/1] p-2 border-[0.6vh] border-white bg-black/35" style={{ backgroundImage: 'repeating-linear-gradient(0deg,rgba(255,255,255,.08) 0 1px,transparent 1px 14px),repeating-linear-gradient(90deg,rgba(255,255,255,.08) 0 1px,transparent 1px 14px)' }}>
            {Array.from({ length: 9 }).map((_, z) => {
              const f = flash?.z === z ? flash.r : null; const h = st.heat[z];
              return (
                <button key={z} disabled={power !== null || st.shots <= 0} onClick={() => { uiPick(); setAim(z); }} className={'relative border flex items-center justify-center fc-head text-[2.6vh] transition ' + (aim === z ? 'border-[#19e08a] bg-[#19e08a]/25' : 'border-white/25 bg-white/5')} style={f ? { background: f === 'gold' ? '#ffc83d' : f === 'goal' ? '#37e88a' : '#ff5468', color: '#000' } : undefined}>
                  {f ? (f === 'gold' ? '★' : f === 'goal' ? '⚽' : f === 'save' ? '🧤' : '✕') : (h ? <span className="text-white/50 text-[2vh]">{'●'.repeat(Math.min(h, 4))}</span> : '')}
                </button>
              );
            })}
          </div>
          <div className="w-[min(60vh,100%)] h-[4vh] relative bg-black/55 border border-white/30">
            <div className="absolute top-0 bottom-0 bg-[#19e08a]/70" style={{ left: '55%', width: '33%' }} />
            {power !== null && <div className="absolute top-0 bottom-0 w-[1vh] bg-white" style={{ left: `${power * 100}%` }} />}
          </div>
          <div className="flex gap-3 items-center">
            {power === null
              ? <button disabled={aim === null || st.shots <= 0} onClick={start} className="h-[7vh] px-[6vh] bg-[#ffc83d] text-black fc-head text-[3vh] disabled:opacity-40" style={{ clipPath: 'polygon(0 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%)' }}>{st.shots <= 0 ? 'ZÍTRA ZNOVU' : aim === null ? 'VYBER ZÓNU' : 'ZAČÍT'}</button>
              : <button onClick={stop} className="h-[7vh] px-[6vh] bg-[#19e08a] text-black fc-head text-[3vh]" style={{ clipPath: 'polygon(0 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%)' }}>STŘELIT!</button>}
          </div>
          <div className="text-[2vh] text-white/85 text-center min-h-[3vh]">{msg}</div>
        </div>
      </div>
    </div>
  );
}
