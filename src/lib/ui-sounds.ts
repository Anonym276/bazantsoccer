'use client';

/**
 * Syntetizované UI zvuky (WebAudio, žádné soubory) ve stylu FC Mobile:
 * klik, otevření/zavření panelu, swoosh banneru, potvrzení, chyba, startovní „EA“ akord.
 * Respektuje mute z AudioProvideru (setUiMuted).
 */

let ctx: AudioContext | null = null;
let muted = false;
let pendingStartup = false;
let unlockBound = false;

export function setUiMuted(m: boolean) { muted = m; }

function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const C = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!C) return null;
    try { ctx = new C(); } catch { return null; }
  }
  if (!unlockBound) {
    unlockBound = true;
    const unlock = () => {
      ctx?.resume().then(() => { if (pendingStartup) { pendingStartup = false; uiStartup(); } }).catch(() => {});
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }
  return ctx;
}

type Tone = { f: number; t?: number; d: number; type?: OscillatorType; v?: number; slide?: number };
function play(tones: Tone[], master = 0.18) {
  const c = ac();
  if (!c || muted || c.state !== 'running') return;
  const now = c.currentTime;
  const out = c.createGain(); out.gain.value = master; out.connect(c.destination);
  for (const x of tones) {
    const o = c.createOscillator(); const g = c.createGain();
    o.type = x.type || 'sine';
    const t0 = now + (x.t || 0);
    o.frequency.setValueAtTime(x.f, t0);
    if (x.slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, x.f * x.slide), t0 + x.d);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(x.v ?? 1, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + x.d);
    o.connect(g); g.connect(out);
    o.start(t0); o.stop(t0 + x.d + 0.05);
  }
}

function noise(d: number, from: number, to: number, v = 0.5, t = 0) {
  const c = ac();
  if (!c || muted || c.state !== 'running') return;
  const len = Math.floor(c.sampleRate * d);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = c.createBufferSource(); s.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
  const t0 = c.currentTime + t;
  f.frequency.setValueAtTime(from, t0); f.frequency.exponentialRampToValueAtTime(to, t0 + d);
  const g = c.createGain(); g.gain.value = v * 0.18;
  s.connect(f); f.connect(g); g.connect(c.destination);
  s.start(t0);
}

/** Přehrání zvukového souboru (CC0, public/sounds) – při chybě se použije syntetický záložní zvuk */
const fileCache: Record<string, HTMLAudioElement> = {};
function playFile(name: string, vol: number, fallback?: () => void) {
  if (typeof window === 'undefined' || muted) return;
  try {
    const base = fileCache[name] || (fileCache[name] = new Audio('/sounds/' + name));
    const a = base.cloneNode(true) as HTMLAudioElement;
    a.volume = vol;
    a.play().catch(() => { fallback?.(); });
  } catch { fallback?.(); }
}

/** Krátké „tick“ klepnutí */
export function uiClick() { play([{ f: 1320, d: 0.06, type: 'triangle', v: 0.6 }, { f: 880, t: 0.01, d: 0.07, type: 'sine', v: 0.4 }], 0.14); }
/** Otevření panelu / hubu */
export function uiOpen() { noise(0.22, 400, 2600, 0.7); play([{ f: 520, d: 0.14, type: 'triangle', v: 0.5, slide: 1.5 }, { f: 780, t: 0.06, d: 0.18, type: 'sine', v: 0.45 }], 0.15); }
/** Zpět / zavřít */
export function uiBack() { noise(0.16, 2200, 500, 0.5); play([{ f: 620, d: 0.12, type: 'triangle', v: 0.5, slide: 0.65 }], 0.13); }
/** Posun banneru */
export function uiSwoosh() { /* vypnuto – rušivý zvuk při posunu banneru */ }
/** Otevření balíčku / truhly */
export function uiPackOpen() { /* ticho – bez zvuku otevření balíčku */ }
/** Fanfára při odhalení odměny */
export function uiReward() { uiSuccess(); }
/** Úspěch (swap, odměna) */
export function uiSuccess() { play([{ f: 660, d: 0.14, type: 'triangle' }, { f: 880, t: 0.09, d: 0.14, type: 'triangle' }, { f: 1320, t: 0.18, d: 0.3, type: 'sine', v: 0.8 }], 0.16); }
/** Chyba */
export function uiError() { play([{ f: 220, d: 0.16, type: 'sawtooth', v: 0.5 }, { f: 165, t: 0.12, d: 0.22, type: 'sawtooth', v: 0.5 }], 0.1); }
/** Uchopení karty při tažení */
export function uiPick() { play([{ f: 440, d: 0.08, type: 'triangle', v: 0.6, slide: 1.4 }], 0.12); }

/** Startovní akord (zasvítí logo): nízký rozjezd + zářivý akord + třpyt */
export function uiStartup() {
  const c = ac();
  if (!c) return;
  if (c.state !== 'running') { pendingStartup = true; return; }
  noise(0.9, 200, 4200, 0.8);
  play([
    { f: 110, d: 1.6, type: 'sawtooth', v: 0.35, slide: 1.02 },
    { f: 220, t: 0.35, d: 1.6, type: 'triangle', v: 0.5 },
    { f: 330, t: 0.4, d: 1.5, type: 'triangle', v: 0.55 },
    { f: 440, t: 0.45, d: 1.5, type: 'sine', v: 0.6 },
    { f: 660, t: 0.5, d: 1.4, type: 'sine', v: 0.5 },
    { f: 880, t: 0.55, d: 1.3, type: 'sine', v: 0.4 },
    { f: 1760, t: 0.9, d: 0.5, type: 'sine', v: 0.25 },
    { f: 2349, t: 1.0, d: 0.5, type: 'sine', v: 0.2 },
  ], 0.2);
}

/** Úvodní znělka loga (3,2 s, „bum“ v 1,4 s). onStart se zavolá přesně ve chvíli, kdy zvuk začne hrát (nebo hned, když zvuk nejde přehrát) → animace se synchronizuje. */
export function playIntroReveal(onStart: () => void) {
  let done = false; const go = () => { if (!done) { done = true; onStart(); } };
  if (typeof window === 'undefined' || muted) { go(); return; }
  try {
    const a = new Audio('/sounds/ui-intro-reveal.mp3'); a.volume = 0.9;
    a.addEventListener('playing', go);
    a.play().catch(go);
    setTimeout(go, 1200);
  } catch { go(); }
}

/* ---------------- Otevírání balíčků (FC Mobile styl) ---------------- */
/** base = výška zvuku podle edice (1 = základ) */
export function packRiser(d = 1.2, base = 1) {
  noise(d, 300 * base, 5200 * base, 0.9);
  play([{ f: 140 * base, d, type: 'sawtooth', v: 0.25, slide: 6 }, { f: 280 * base, t: 0.1, d: d - 0.1, type: 'triangle', v: 0.3, slide: 5 }], 0.14);
}
/** Úder / zásah. tier 0–3 přidává vrstvy (sub-bas, akord, třpyt) */
export function packBoom(tier = 0, base = 1) {
  noise(0.5, 2600, 90, 1);
  play([{ f: 110, d: 0.55, type: 'sine', v: 1, slide: 0.35 }], 0.3);
  const ch = [523, 659, 784, 1047].map(x => x * base);
  play(ch.slice(0, 2 + Math.min(2, tier)).map((f, i) => ({ f, t: 0.02 + i * 0.03, d: 0.7 + tier * 0.25, type: 'triangle' as OscillatorType, v: 0.55 })), 0.16);
  if (tier >= 2) packSparkle(base, 7);
}
/** Třpyt / arpeggio nahoru */
export function packSparkle(base = 1, n = 6) {
  const sc = [1, 1.25, 1.5, 1.875, 2, 2.5, 3, 3.75];
  play(Array.from({ length: n }, (_, i) => ({ f: 880 * base * sc[i % sc.length] / 1.5, t: i * 0.055, d: 0.28, type: 'sine' as OscillatorType, v: 0.5 })), 0.1);
}
/** Krok odhalení (vlajka → pozice → klub): každý krok o stupínek výš */
export function packStep(step = 0, base = 1) {
  const f = [660, 784, 988, 1175][Math.min(3, step)] * base;
  noise(0.12, 3000, 800, 0.6);
  play([{ f, d: 0.22, type: 'triangle', v: 0.8 }, { f: f * 2, t: 0.02, d: 0.2, type: 'sine', v: 0.4 }], 0.16);
}
/** Rychlý „flip“ karty při běžném odhalení */
export function packFlip(tier = 0, base = 1) {
  noise(0.14, 1800, 5200, 0.5);
  play([{ f: (500 + tier * 140) * base, d: 0.16, type: 'triangle', v: 0.7, slide: 1.6 }], 0.14);
  if (tier >= 1) packSparkle(base, 3 + tier);
}
/** Whoosh */
export function packWhoosh() { noise(0.35, 500, 3200, 0.8); }
