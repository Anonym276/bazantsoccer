'use client';

import musicManifest from '@/lib/music-manifest.json';
import { setUiMuted } from '@/lib/ui-sounds';
import { installBackgroundAudioGuard } from '@/lib/background-audio';
import React, { createContext, useContext, useState, useRef, useEffect, useCallback } from 'react';

type AudioContextType = {
  playBackgroundMusic: () => void;
  playRoadMusic: () => void;
  stopBackgroundMusic: () => void;
  playMatchMusic: () => void;
  stopMatchMusic: () => void;
  playPenaltyMusic: () => void;
  stopPenaltyMusic: () => void;
  playAttackerMusic: () => void;
  stopAttackerMusic: () => void;
  playGoalkeeperMusic: () => void;
  stopGoalkeeperMusic: () => void;
  playSoundEffect: (effect: 'whistle' | 'horn' | 'kick' | 'catch' | 'crowd' | 'giant' | 'freeze') => void;
  isMuted: boolean;
  toggleMute: () => void;
};

const AudioContext = createContext<AudioContextType | null>(null);

export const useAudio = () => {
  const context = useContext(AudioContext);
  if (!context) {
    throw new Error('useAudio must be used within an AudioProvider');
  }
  return context;
};

const EXTRA_GENERAL: string[] = (musicManifest as any).general || [];
const EXTRA_MATCH: string[] = (musicManifest as any).match || [];
// nové skladby: opakování v poolu = četnost (Dai Dai + Love Me Again nejčastěji, Neverender méně)
const HOT_TRACKS: string[] = [
  ...Array(2).fill('/sounds/music-dai-dai.mp3'),
  ...Array(2).fill('/sounds/music-love-me-again.mp3'),
  ...Array(2).fill('/sounds/music-neverender.mp3'),
  ...Array(2).fill('/sounds/music-play-as-one.mp3'),
];
// kde skladba začíná (sekundy) – přeskočí úvod, hraje hlavní část do konce
const TRACK_START: Record<string, number> = { '/sounds/music-love-me-again.mp3': 12 };
// výchozí hlasitost hudby (dřív 0.3)
const MUSIC_VOL = 0.55;
const musicPaths = {
  // jeden společný pool pro menu i Road to Victory / live eventy: hraje se pořád dokola v náhodném pořadí
  background: ['/sounds/music-menu-modern-path.mp3', '/sounds/music-sport-beach.mp3', '/sounds/menu-bazant-soccer.mp3', '/sounds/background.mp3', '/sounds/background-2.mp3', ...EXTRA_GENERAL, ...HOT_TRACKS],
  road: [] as string[],
  match: ['/sounds/match.mp3', '/sounds/match-2.mp3', ...EXTRA_MATCH, ...HOT_TRACKS],
  attacker: ['/sounds/attacker.mp3', '/sounds/attacker-2.mp3'],
  goalkeeper: ['/sounds/golman.mp3', '/sounds/golman-2.mp3'],
  penalty: ['/sounds/penalty.mp3'],
};

type MusicGroup = keyof typeof musicPaths;

export const AudioProvider = ({ children }: { children: React.ReactNode }) => {
  const [isMuted, setIsMuted] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);
  
  const currentMusicRef = useRef<HTMLAudioElement | null>(null);
  const currentGroupRef = useRef<MusicGroup | null>(null);

  const sfxRef = useRef<{ [key: string]: HTMLAudioElement }>({});

  const initializeAudio = useCallback(() => {
    if (isInitialized) return;

    sfxRef.current = {
      whistle: new Audio('/sounds/whistle.mp3'),
      horn: new Audio('/sounds/horn.mp3'),
      kick: new Audio('/sounds/kick.mp3'),
      catch: new Audio('/sounds/catch.mp3'),
      crowd: new Audio('/sounds/crowd.mp3'),
      giant: new Audio('/sounds/giant.mp3'),
      freeze: new Audio('/sounds/freeze.mp3'),
    };
    
    setIsInitialized(true);
    console.log("Audio initialized");
  }, [isInitialized]);

  // inicializace hned po načtení (ne až po kliknutí); případný zablokovaný autoplay se dorovná při prvním dotyku
  useEffect(() => { installBackgroundAudioGuard(); }, []);
  useEffect(() => { initializeAudio(); }, [initializeAudio]);

  useEffect(() => {
    const handleFirstInteraction = () => {
        initializeAudio();
        window.removeEventListener('click', handleFirstInteraction);
        window.removeEventListener('keydown', handleFirstInteraction);
        window.removeEventListener('pointerdown', handleFirstInteraction);
        window.removeEventListener('touchstart', handleFirstInteraction);
    };

    window.addEventListener('click', handleFirstInteraction);
    window.addEventListener('keydown', handleFirstInteraction);
    window.addEventListener('pointerdown', handleFirstInteraction);
    window.addEventListener('touchstart', handleFirstInteraction);
    
    return () => {
      window.removeEventListener('click', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
      window.removeEventListener('pointerdown', handleFirstInteraction);
      window.removeEventListener('touchstart', handleFirstInteraction);
      if (currentMusicRef.current) {
          currentMusicRef.current.pause();
      }
    };
  }, [initializeAudio]);
  
  useEffect(() => {
      setUiMuted(isMuted);
      if (currentMusicRef.current) {
        currentMusicRef.current.muted = isMuted;
      }
      Object.values(sfxRef.current).forEach(sfx => {
        if(sfx) sfx.muted = isMuted;
      });
  }, [isMuted]);

  const mutedRef = useRef(false);
  mutedRef.current = isMuted;
  // během otevírání balíčků se hudba na pozadí úplně ztlumí (event 'bz-duck' z pack-opening)
  const duckRef = useRef(false);
  useEffect(() => {
    const h = (e: any) => { duckRef.current = !!e?.detail; const m = currentMusicRef.current; if (m) m.muted = duckRef.current || mutedRef.current; };
    window.addEventListener('bz-duck', h);
    return () => window.removeEventListener('bz-duck', h);
  }, []);
  const orderRef = useRef<{ group: MusicGroup | null; list: string[]; i: number }>({ group: null, list: [], i: 0 });
  const fadeTimers = useRef<any[]>([]);
  const startToken = useRef(0);

  // jediný přehrávač hudby: nová skladba se vždy rozjede až po plynulém dozvuku předchozí → nikdy se nepřekrývají
  const fadeOut = (a: HTMLAudioElement) => {
    const iv = setInterval(() => { a.volume = Math.max(0, a.volume - 0.022); if (a.volume <= 0.001) { clearInterval(iv); a.pause(); } }, 40);
    fadeTimers.current.push(iv);
  };
  const stopAllMusic = useCallback(() => {
    startToken.current++;
    const a = currentMusicRef.current;
    currentMusicRef.current = null; currentGroupRef.current = null; orderRef.current.group = null;
    if (a) { a.onended = null; fadeOut(a); }
  }, []);

  const playMusicGroup = useCallback((group: MusicGroup) => {
    if (!isInitialized) return;
    if (currentGroupRef.current === group && (!currentMusicRef.current || !currentMusicRef.current.paused)) return;
    stopAllMusic();
    const tok = ++startToken.current;
    currentGroupRef.current = group;
    const tracks = musicPaths[group];
    if (!tracks || !tracks.length) return;
    // pořadí: road začíná první skladbou, ostatní skupiny promíchané; bez opakování stejné skladby za sebou
    const list = [...tracks];
    orderRef.current = { group, list, i: 0 };
    let lastPath = '';
    const playNext = () => {
      const st = orderRef.current;
      if (st.group !== group) return;
      // vždy náhodná další skladba (nikdy stejná dvakrát za sebou)
      let path = st.list[Math.floor(Math.random() * st.list.length)];
      if (st.list.length > 1) { let g = 0; while (path === lastPath && g++ < 20) path = st.list[Math.floor(Math.random() * st.list.length)]; }
      lastPath = path;
      const audio = new Audio(path);
      audio.volume = 0; audio.muted = mutedRef.current || duckRef.current;
      currentMusicRef.current = audio;
      const startAt = TRACK_START[path];
      if (startAt) {
        const seek = () => { try { audio.currentTime = startAt; } catch {} };
        if (audio.readyState >= 1) seek(); else audio.addEventListener('loadedmetadata', seek, { once: true });
      }
      audio.addEventListener('timeupdate', () => { const r = audio.duration - audio.currentTime; if (isFinite(r) && r < 2.5 && currentMusicRef.current === audio) audio.volume = Math.max(0, Math.min(audio.volume, MUSIC_VOL * (r / 2.5))); });
      if (st.list.length === 1) audio.loop = true; else audio.onended = playNext;
      audio.play().then(() => {
        const iv = setInterval(() => { if (currentMusicRef.current !== audio) { clearInterval(iv); return; } audio.volume = Math.min(MUSIC_VOL, audio.volume + 0.016); if (audio.volume >= MUSIC_VOL) clearInterval(iv); }, 40);
        fadeTimers.current.push(iv);
      }).catch(e => {
        console.error(`Audio play failed for ${path}:`, e);
        // autoplay zablokovaný prohlížečem → zkusit znovu při prvním dotyku/kliknutí
        const retry = () => {
          ['pointerdown', 'touchstart', 'click', 'keydown'].forEach(ev => window.removeEventListener(ev, retry));
          if (currentMusicRef.current !== audio) return;
          audio.play().then(() => {
            const iv = setInterval(() => { if (currentMusicRef.current !== audio) { clearInterval(iv); return; } audio.volume = Math.min(MUSIC_VOL, audio.volume + 0.016); if (audio.volume >= MUSIC_VOL) clearInterval(iv); }, 40);
            fadeTimers.current.push(iv);
          }).catch(() => {});
        };
        ['pointerdown', 'touchstart', 'click', 'keydown'].forEach(ev => window.addEventListener(ev, retry, { once: true }));
      });
    };
    // krátká pauza, aby doznělo předchozí (fade 0,5 s)
    setTimeout(() => { if (currentGroupRef.current === group && startToken.current === tok) playNext(); }, 300);
  }, [isInitialized, stopAllMusic]);

  const playSoundEffect = useCallback((effect: 'whistle' | 'horn' | 'kick' | 'catch' | 'crowd' | 'giant' | 'freeze') => {
    if (!isInitialized) return;
    const sfx = sfxRef.current[effect];
    if (sfx) {
      sfx.currentTime = 0;
      sfx.play().catch(e => console.error("SFX play failed:", e));
    }
  }, [isInitialized]);

  const toggleMute = useCallback(() => {
    setIsMuted(prev => !prev);
  }, []);

  const value = {
    playBackgroundMusic: useCallback(() => playMusicGroup('background'), [playMusicGroup]),
    playRoadMusic: useCallback(() => playMusicGroup('background'), [playMusicGroup]),
    stopBackgroundMusic: stopAllMusic,
    playMatchMusic: useCallback(() => playMusicGroup('match'), [playMusicGroup]),
    stopMatchMusic: stopAllMusic,
    playPenaltyMusic: useCallback(() => playMusicGroup('penalty'), [playMusicGroup]),
    stopPenaltyMusic: stopAllMusic,
    playAttackerMusic: useCallback(() => playMusicGroup('attacker'), [playMusicGroup]),
    stopAttackerMusic: stopAllMusic,
    playGoalkeeperMusic: useCallback(() => playMusicGroup('goalkeeper'), [playMusicGroup]),
    stopGoalkeeperMusic: stopAllMusic,
    playSoundEffect,
    isMuted,
    toggleMute,
  };

  return (
    <AudioContext.Provider value={value}>
      {children}
    </AudioContext.Provider>
  );
};
