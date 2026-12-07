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

/* ---- Otevírání balíčků v2 (podle rozboru FC Mobile: třpyt → stoupání → hluboký úder na každém kroku → velký výbuch) ---- */
/** Klepnutí na balíček: jasný třpyt + krátký klik */
export function packShimmer(base = 1) {
  noise(0.7, 4200, 9500, 0.45);
  play(Array.from({ length: 7 }, (_, i) => ({ f: (1400 + i * 260) * base, t: i * 0.045, d: 0.22, type: 'sine' as OscillatorType, v: 0.35 })), 0.09);
}
/** Nafouknutí / stoupání: šum se zjasňuje + nízký pad */
export function packSwell(d = 1.2, base = 1) {
  noise(d, 400, 5400, 0.85);
  play([{ f: 70 * base, d, type: 'sawtooth', v: 0.35, slide: 1.9 }, { f: 210 * base, t: 0.05, d: d - 0.05, type: 'triangle', v: 0.35, slide: 2.4 }, { f: 420 * base, t: 0.1, d: d - 0.1, type: 'sine', v: 0.25, slide: 3 }], 0.15);
}
/** Úder na kroku odhalení (vlajka / pozice / klub): level 0–3 = víc sub-basu a akord výš */
export function packImpact(level = 0, base = 1) {
  sfxPack('boom.mp3', 0.45 + level * 0.1);
  play([{ f: 95, d: 0.75, type: 'sine', v: 1, slide: 0.4 }, { f: 48, d: 0.9, type: 'sine', v: 0.9 }], 0.34);
  noise(0.35, 4200, 220, 0.9);
  const f0 = [392, 440, 494, 523][Math.min(3, level)] * base;
  play([{ f: f0, t: 0.02, d: 0.5, type: 'triangle', v: 0.55 }, { f: f0 * 1.5, t: 0.04, d: 0.5, type: 'triangle', v: 0.4 }, { f: f0 * 2, t: 0.06, d: 0.6, type: 'sine', v: 0.35 }], 0.14);
}
/** Whoosh při švenku mezi scénami */
export function packWhipSound() { noise(0.45, 250, 6200, 0.9); }
/** Nabíjení před odhalením karty: zrychlující tikání + stoupající tón */
export function packCharge(d = 0.9, base = 1) {
  noise(d, 800, 7000, 0.9);
  play([{ f: 180 * base, d, type: 'sawtooth', v: 0.3, slide: 5 }, ...Array.from({ length: 8 }, (_, i) => ({ f: (900 + i * 140) * base, t: (i * i) * d / 80, d: 0.06, type: 'square' as OscillatorType, v: 0.25 }))], 0.13);
}
/** Velké odhalení karty: sub-bas + akord + třpyt + „dav“ */
export function packReveal(tier = 0, base = 1) {
  packImpact(3, base);
  sfxPack(tier >= 2 ? 'fanfare.mp3' : tier === 1 ? 'victory.mp3' : 'win.mp3', tier >= 2 ? 0.85 : 0.7, 120);
  noise(1.8, 600, 2400, 0.55);
  const ch = [523, 659, 784, 1047, 1319].map(x => x * base);
  play(ch.slice(0, 3 + Math.min(2, tier)).map((f, i) => ({ f, t: 0.05 + i * 0.04, d: 1.6 + tier * 0.3, type: 'triangle' as OscillatorType, v: 0.5 })), 0.15);
  packSparkle(base, 8 + tier * 2);
}


/* ---- Hudba a zvukové podpisy edic při otevírání balíčků (vše syntetizované, původní) ---- */
type MusicSet = { root: number; scale: number[]; lead: OscillatorType; bass: OscillatorType; bpm: number };
const MUSIC: Record<string, MusicSet> = {
  default: { root: 110, scale: [0, 3, 5, 7, 10, 12, 15, 17], lead: 'sawtooth', bass: 'sine', bpm: 112 },
  basic: { root: 110, scale: [0, 3, 5, 7, 10, 12, 15, 17], lead: 'sawtooth', bass: 'sine', bpm: 112 },
  bronz: { root: 82.4, scale: [0, 3, 5, 7, 8, 12, 15, 17], lead: 'square', bass: 'sine', bpm: 100 },
  silver: { root: 130.8, scale: [0, 2, 4, 6, 7, 11, 12, 14], lead: 'sine', bass: 'sine', bpm: 116 },
  gold: { root: 98, scale: [0, 4, 7, 11, 12, 16, 19, 24], lead: 'triangle', bass: 'sine', bpm: 120 },
  advent: { root: 130.8, scale: [0, 4, 7, 9, 12, 16, 19, 21], lead: 'sine', bass: 'triangle', bpm: 104 },
  winter_chronicle: { root: 146.8, scale: [0, 2, 3, 7, 9, 12, 14, 19], lead: 'sine', bass: 'sine', bpm: 96 },
};
/** Napínavá smyčka při otevírání: tlukot srdce + stoupající arpeggio + pad. Vrací funkci pro plynulé zastavení. */
function packMusicSynth(ed = 'default', level = 1): () => void {
  const c = ac();
  if (!c || muted || c.state !== 'running') return () => {};
  const m = MUSIC[ed] || MUSIC.default;
  const out = c.createGain(); out.gain.value = 0.0001; out.gain.exponentialRampToValueAtTime(0.9 * level, c.currentTime + 0.9); out.connect(c.destination);
  const beat = 60 / m.bpm; let n = 0; let stopped = false;
  const tone = (f: number, t: number, d: number, type: OscillatorType, v: number) => {
    const o = c.createOscillator(); const g = c.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.05);
  };
  const tick = () => {
    if (stopped) return;
    const t = c.currentTime + 0.05; const bar = Math.floor(n / 4);
    // tlukot srdce (basa) — každý takt zrychlí nahuštění o další 8tinu
    if (n % 2 === 0) { tone(m.root / 2, t, beat * 0.9, m.bass, 0.55); tone(m.root, t, 0.12, 'sine', 0.3); }
    if (n % 4 === 3) tone(m.root / 2, t + beat * 0.5, beat * 0.4, m.bass, 0.35);
    // arpeggio stoupá s každým taktem
    const idx = (n + bar) % m.scale.length; const oct = 1 + Math.min(2, Math.floor(bar / 2));
    const f = m.root * 2 * oct * Math.pow(2, m.scale[idx] / 12);
    tone(f, t, beat * 0.55, m.lead, 0.16 + Math.min(0.12, bar * 0.02));
    if (n % 4 === 0) { [0, 7, 12].forEach(iv => tone(m.root * 2 * Math.pow(2, iv / 12), t, beat * 3.6, 'triangle', 0.1)); }
    // hi-hat šum
    noise(0.05, 7000, 9000, 0.25 + Math.min(0.3, bar * 0.04), t - c.currentTime);
    if (bar >= 2 && n % 2 === 1) noise(0.04, 7000, 9000, 0.3, t - c.currentTime + beat * 0.25);
    n++;
  };
  tick();
  const iv2 = setInterval(tick, beat * 1000 / 2); // osminy
  return () => {
    if (stopped) return; stopped = true; clearInterval(iv2);
    try { out.gain.cancelScheduledValues(c.currentTime); out.gain.setValueAtTime(out.gain.value, c.currentTime); out.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.4); } catch { /* */ }
    setTimeout(() => { try { out.disconnect(); } catch { /* */ } }, 600);
  };
}
/** Zvukový podpis edice (zvonky, ledové zvonkohry, žesťová fanfára…) — vrstvený na údery a odhalení */
function packEditionHitSynth(ed = 'default', big = false) {
  const k = big ? 1 : 0.6;
  switch (ed) {
    case 'advent': // rolničky + zvonek
      play([1318, 1568, 1976, 2349, 1976, 2637].map((f, i) => ({ f, t: i * 0.09, d: 0.9, type: 'sine' as OscillatorType, v: 0.5 })), 0.12 * k);
      play([{ f: 523, d: 1.4, type: 'sine', v: 0.6 }, { f: 1046, d: 1.1, type: 'sine', v: 0.3 }], 0.12 * k); break;
    case 'winter_chronicle': // ledová zvonkohra + mrazivý šum
      noise(1.2, 9000, 3000, 0.4);
      play([2093, 2637, 3136, 3951, 3136, 4186].map((f, i) => ({ f, t: i * 0.12, d: 1.2, type: 'sine' as OscillatorType, v: 0.4 })), 0.1 * k); break;
    case 'gold': // žesťová fanfára
      play([{ f: 392, d: 0.9, type: 'sawtooth', v: 0.5 }, { f: 494, t: 0.02, d: 0.9, type: 'sawtooth', v: 0.4 }, { f: 587, t: 0.04, d: 1, type: 'sawtooth', v: 0.4 }, { f: 784, t: 0.25, d: 1.1, type: 'sawtooth', v: 0.5 }], 0.1 * k); break;
    case 'silver': // čistý stříbrný ping
      play([{ f: 1760, d: 1.4, type: 'sine', v: 0.6 }, { f: 2637, t: 0.05, d: 1.2, type: 'sine', v: 0.35 }, { f: 3520, t: 0.1, d: 1, type: 'sine', v: 0.25 }], 0.13 * k); break;
    case 'bronz': // hluboký gong
      play([{ f: 140, d: 1.6, type: 'sine', v: 0.9, slide: 0.9 }, { f: 210, d: 1.2, type: 'triangle', v: 0.4 }, { f: 330, d: 1, type: 'sine', v: 0.25 }], 0.2 * k);
      noise(0.5, 2500, 500, 0.5); break;
    default: // žlutá chodba: nízký rázový úder + stoupající syčení
      noise(0.9, 600, 7000, 0.6); play([{ f: 60, d: 0.9, type: 'sine', v: 0.9, slide: 0.5 }], 0.22 * k);
  }
}


/* ---- Skutečné nahrávky (CC0 z OpenGameArt, public/sounds/pack) — syntéza zůstává jen jako záloha ---- */
const PM: Record<string, { src: string; start?: number; vol: number }> = {
  default: { src: 'tension.mp3', vol: 0.55 },
  basic: { src: 'tension.mp3', vol: 0.55 },
  silver: { src: 'tension.mp3', start: 12, vol: 0.55 },
  gold: { src: 'komiku.mp3', vol: 0.6 },
  bronz: { src: 'komiku.mp3', start: 50, vol: 0.6 },
  advent: { src: 'wintery.mp3', vol: 0.7 },
  winter_chronicle: { src: 'snow.mp3', vol: 0.7 },
};
/** Hudba při otevírání balíčku podle edice (smyčka s plynulým nástupem a doznětím). Vrací funkci pro zastavení. */
export function packMusic(ed = 'default', level = 1): () => void {
  if (typeof window === 'undefined' || muted) return () => {};
  const m = PM[ed] || PM.default; const target = Math.min(1, m.vol * level);
  let stopped = false; let synthStop: (() => void) | null = null; let iv: any = null;
  const a = new Audio('/sounds/pack/' + m.src); a.loop = true; a.volume = 0;
  if (m.start) a.addEventListener('loadedmetadata', () => { try { a.currentTime = m.start!; } catch { /* */ } }, { once: true });
  const fallback = () => { if (!stopped && !synthStop) synthStop = packMusicSynth(ed, level); };
  a.addEventListener('error', fallback, { once: true });
  a.play().then(() => {
    iv = setInterval(() => { if (stopped) { clearInterval(iv); return; } a.volume = Math.min(target, a.volume + 0.04); if (a.volume >= target) clearInterval(iv); }, 40);
  }).catch(fallback);
  return () => {
    if (stopped) return; stopped = true; clearInterval(iv); synthStop?.();
    const f = setInterval(() => { a.volume = Math.max(0, a.volume - 0.08); if (a.volume <= 0.001) { clearInterval(f); try { a.pause(); } catch { /* */ } } }, 40);
  };
}
function sfxPack(name: string, vol: number, delay = 0) {
  if (typeof window === 'undefined' || muted) return;
  const go = () => { try { const a = new Audio('/sounds/pack/' + name); a.volume = Math.max(0, Math.min(1, vol)); a.play().catch(() => {}); } catch { /* */ } };
  if (delay) setTimeout(go, delay); else go();
}
/** Zvukový podpis edice — nahrávky (zvonky, harfa, ledové kouzlo, fanfára, úder) */
export function packEditionHit(ed = 'default', big = false) {
  const k = big ? 1 : 0.6;
  switch (ed) {
    case 'advent': sfxPack('bell.mp3', 0.9 * k); sfxPack('bell.mp3', 0.7 * k, 160); sfxPack('harp.mp3', 0.8 * k, 120); break;
    case 'winter_chronicle': sfxPack('magic1.mp3', 0.9 * k); sfxPack('bell.mp3', 0.6 * k, 200); sfxPack('magic2.mp3', 0.7 * k, 420); break;
    case 'gold': sfxPack('boom.mp3', 0.7 * k); if (big) sfxPack('fanfare.mp3', 0.85, 120); else sfxPack('magic2.mp3', 0.6, 100); break;
    case 'silver': sfxPack('magic2.mp3', 0.9 * k); sfxPack('bell.mp3', 0.6 * k, 150); break;
    case 'bronz': sfxPack('boom.mp3', 0.9 * k); sfxPack('bell.mp3', 0.4 * k, 250); break;
    default: sfxPack('boom.mp3', 0.8 * k); sfxPack('magic1.mp3', 0.6 * k, 100); if (big) sfxPack('win.mp3', 0.7, 300);
  }
  if (big) play([{ f: 55, d: 1.1, type: 'sine', v: 0.8, slide: 0.6 }], 0.2); // sub-bas pro tělo
}
