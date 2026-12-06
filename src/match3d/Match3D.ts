import type { Match3DEngineConfig, Match3DInstance, Match3DResult } from './types';
// STATICKÝ top-level import (NE `await import('./engine')`!). Při statickém exportu
// (`output: 'export'` v next.config, Capacitor build pro iOS/Android) webpack ukládá
// dynamicky importované moduly do samostatných chunk souborů, které se za běhu stahují
// přes fetch/XHR. V zabaleném APK/IPA (a stejně tak přes `file://`) žádný server tyhle
// chunky neobslouží → 404 → "ChunkLoadError" a 3D zápas se vůbec nespustí (viz PvP bug
// 2026-08-24). Statický import zajistí, že se celý engine.ts zapeče přímo do hlavního
// JS bundlu aplikace a funguje i offline, bez serveru.
import { createMatchEngine } from './engine';
import { loadMixamoAssets, loadExtraClip } from './mixamo-loader';

export type { Match3DEngineConfig, Match3DPlayer, Match3DResult, Match3DInstance } from './types';
export { buildMatch3DConfig, buildHomeTeamFromSquad, buildAwayTeamFromRating } from './buildTeams';
export { createPlayerMesh, applyJerseyColor, JERSEY_PRESETS } from './player-assets';

/**
 * Spustí fullscreen 3D ligový zápas v zadaném kontejneru.
 * Po skončení (90. minuta) zavolá onComplete a uvolní WebGL.
 */
export async function startMatch3D(
  container: HTMLElement,
  config: Match3DEngineConfig,
  onComplete: (result: Match3DResult) => void
): Promise<Match3DInstance> {
  let finished = false;

  const engine = await createMatchEngine(container, config, (result) => {
    if (finished) return;
    finished = true;
    onComplete(result);
    engine.destroy();
  });

  return {
    destroy: () => engine.destroy(),
    setMentality: (m) => engine.setMentality(m),
    setAutoplay: (auto) => engine.setAutoplay(auto),
    triggerSkill: (direction) => engine.triggerSkill(direction),
    setSprinting: (s) => engine.setSprinting(s),
    hasBallPossession: () => engine.hasBallPossession(),
    triggerTackle: () => engine.triggerTackle(),
    triggerSlide: () => engine.triggerSlide(),
    triggerClearance: () => engine.triggerClearance(),
    isOnOwnHalf: () => engine.isOnOwnHalf(),
    unlockAndStartIntroMusic: () => engine.unlockAndStartIntroMusic(),
    sendRemoteInput: (input) => engine.sendRemoteInput?.(input),
    applyRemoteSnapshot: (snapshot) => engine.applyRemoteSnapshot?.(snapshot),
    applyRemoteMatchEvent: (event) => engine.applyRemoteMatchEvent?.(event),
    setOnlinePeerReady: (ready) => engine.setOnlinePeerReady?.(ready),
    isWaitingForOpponent: () => !!engine.isWaitingForOpponent?.(),
    setPeerHalftimeReady: (ready) => engine.setPeerHalftimeReady?.(ready),
    applyRemoteReplay: (state) => engine.applyRemoteReplay?.(state),
    sendRemotePenaltyInput: (input) => engine.sendRemotePenaltyInput?.(input),
    applyRemotePenaltySnapshot: (snapshot) => engine.applyRemotePenaltySnapshot?.(snapshot),
  };
}

/**
 * 2026-09-29: warms the shared player model + animation clips while the player is still in
 * the menu, so the first 3D match doesn't have to parse them behind the loading screen.
 * Safe to call repeatedly (loadMixamoAssets() is memoized) and never throws.
 */
export function preloadMatch3DAssets(): void {
  try { loadExtraClip('stallBall5').catch(() => {}); loadMixamoAssets().catch(() => {}); } catch { /* best-effort */ }
}
