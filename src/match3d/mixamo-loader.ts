// @ts-nocheck
/* eslint-disable */
//
// ============================================================
//  MIXAMO PLAYER MODEL + ANIMATION LOADER
// ============================================================
// Loads the single shared skinned player mesh (public/models/player/player_model.fbx)
// and the Mixamo animation clips (public/models/player/animations/*.fbx) ONCE, then
// hands out cheap skeleton clones (THREE.SkeletonUtils.clone) for every player on the
// pitch (22 outfield players + 2 GKs + referee, plus training/minigame instances).
//
// All animation FBX files were exported from the SAME Mixamo character (skeleton root
// "mixamorig5:Hips"), so clips apply directly to the shared skeleton with no retargeting.
//
// Design note: `createPlayerMesh()` in player-assets.ts must stay SYNCHRONOUS (it's
// called from many places, incl. the online-guest renderer), so `loadMixamoAssets()`
// MUST be awaited once, up front, before any player is spawned. engine.ts does this in
// `initGame()`; GuestMatch3DView.tsx does it before building its player meshes.
// ------------------------------------------------------------

import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

const MODEL_URL = '/models/player/player_model.fbx';
const ANIM_DIR = '/models/player/animations/';

// 2026-09-27 (user report: match takes 30-45s to load on mobile, then keeps stuttering
// afterward — "loads for 30-45 seconds on the phone before players even walk out, and it
// keeps lagging after that too"). ROOT CAUSE: several of the "in place" animation exports
// the user dropped in (player_idle.fbx, jog_forward_inplace.fbx, player_pass.fbx,
// player_shoot.fbx, player_slide.fbx) — plus every celebration*.fbx/clap.fbx used for the
// BACKGROUND_PRELOAD_KEYS below — were exported as FULL-CHARACTER FBX files (they carry
// their own copy of the entire skinned mesh + baked texture, not just the animation
// curves), so each one is ~50MB even though loadMixamoAssets() only ever reads
// `animFbx.animations[0]` from them and throws the rest away immediately. That's 5 x
// ~50MB blocking the match start (250MB+ on top of the already-50MB base model) plus
// another 12 x ~50MB (~600MB) downloaded right after in the background — all of it wasted
// bandwidth/parsing for geometry nobody ever uses. Fixed by re-extracting just the
// AnimationClip out of each of those 17 files once (THREE.AnimationClip.toJSON(), same
// object this loader already pulls out) and shipping the ~50-1500KB JSON result instead —
// see JSON_ANIM_FILES below and loadClipFromUrl()'s two branches. The original bloated
// .fbx files are left on disk (harmless, just dead weight) in case a future re-export ever
// needs the source; nothing in the client fetches them anymore.
const JSON_ANIM_FILES: Record<string, string> = {
  rrPassSide: 'rr_pass_side.json',
  rrShootPower: 'rr_shoot_power.json',
  rrShootPen1: 'rr_shoot_pen1.json',
  rrShootPen2: 'rr_shoot_pen2.json',
  celebration12: 'celebration12.json',
  celebration13: 'celebration13.json',
  celebration14: 'celebration14.json',
  rrDribble1: 'rr_dribble1.json',
  rrDribble2: 'rr_dribble2.json',
  rrDribble3: 'rr_dribble3.json',
  rrYellowCard: 'rr_yellow_card.json',
  rrGkHold: 'rr_gk_hold.json',
  rrTrick1: 'rr_trick1.json',
  rrTrick2: 'rr_trick2.json',
  rrTrick3: 'rr_trick3.json',
  rrTrick4: 'rr_trick4.json',
  rrTrick5: 'rr_trick5.json',
  rrTrick6: 'rr_trick6.json',
  rrTrick7: 'rr_trick7.json',
  rrRedCard: 'rr_red_card.json',
  rrDefend1: 'rr_defend1.json',
  rrDefend2: 'rr_defend2.json',
  mxFastRun: 'mx_fast_run.json',
  mxSlowRun: 'mx_slow_run.json',
  stallBall5: 'stall_soccerball_5.json',
  mxSprint: 'mx_sprint.json',
  mxRunBack: 'mx_run_back.json',
  mxStrafeLeft: 'mx_strafe_left.json',
  idleStand: 'player_idle_still.json',
  jogForwardInPlace: 'jog_forward_inplace.json',
  passInPlace: 'rokoko_pass.json',
  shootInPlace: 'rokoko_shoot.json',
  slideInPlace: 'player_slide.json',
  clap: 'clap.json',
  skillSpin: 'soccer_spin.json',
  chipShot: 'chip.json',
  dribbleJog: 'dribble.json',
  idleBall: 'soccer_idle_ball.json',
  receiveChest: 'receive_chest.json',
  idle: 'offensive_idle.json',
  gkIdle: 'goalkeeper_idle.json',
  jogForward: 'jog_forward.json',
  jogBackward: 'jog_backward.json',
  jogBackwardDiagonal: 'jog_backward_diagonal.json',
  jogBackwardDiagonal2: 'jog_backward_diagonal_2.json',
  jogStrafeLeft: 'jog_strafe_left.json',
  jogStrafeRight: 'jog_strafe_right.json',
  gkPass: 'goalkeeper_pass.json',
  kickPenalty: 'soccer_penalty_kick.json',
  kickUpBall: 'kick_up_soccerball.json',
  kneeingBall: 'kneeing_soccerball.json',
  kneeingBall2: 'kneeing_soccerball_2.json',
  tackleSlide: 'soccer_tackle.json',
  header: 'header_soccerball.json',
  scissorKick: 'scissor_kick.json',
  stallBall: 'stall_soccerball.json',
  stallBall2: 'stall_soccerball_2.json',
  stallBall3: 'stall_soccerball_3.json',
  stallBall4: 'stall_soccerball_4.json',
  standingUp: 'standing_up.json',
  gkCatch: 'goalkeeper_catch.json',
  gkCatch2: 'goalkeeper_catch_2.json',
  gkDive: 'goalkeeper_diving_save.json',
  gkDive2: 'goalkeeper_diving_save_2.json',
  gkDropKick: 'goalkeeper_drop_kick.json',
  celebration1: 'celebration1.json',
  celebration2: 'celebration2.json',
  celebration3: 'celebration3.json',
  celebration4: 'celebration4.json',
  celebration5: 'celebration5.json',
  celebration6: 'celebration6.json',
  celebration7: 'celebration7.json',
  celebration8: 'celebration8.json',
  celebration9: 'celebration9.json',
  celebration10: 'celebration10.json',
  celebration11: 'celebration11.json',
};

// Mixamo bone names actually used by the game (skeleton root prefix "mixamorig5:").
export const BONES = {
  hips: 'mixamorig5:Hips',
  spine: 'mixamorig5:Spine',
  spine1: 'mixamorig5:Spine1',
  spine2: 'mixamorig5:Spine2',
  neck: 'mixamorig5:Neck',
  head: 'mixamorig5:Head',
  leftShoulder: 'mixamorig5:LeftShoulder',
  leftArm: 'mixamorig5:LeftArm',
  leftForeArm: 'mixamorig5:LeftForeArm',
  leftHand: 'mixamorig5:LeftHand',
  rightShoulder: 'mixamorig5:RightShoulder',
  rightArm: 'mixamorig5:RightArm',
  rightForeArm: 'mixamorig5:RightForeArm',
  rightHand: 'mixamorig5:RightHand',
  leftUpLeg: 'mixamorig5:LeftUpLeg',
  leftLeg: 'mixamorig5:LeftLeg',
  leftFoot: 'mixamorig5:LeftFoot',
  leftToeBase: 'mixamorig5:LeftToeBase',
  rightUpLeg: 'mixamorig5:RightUpLeg',
  rightLeg: 'mixamorig5:RightLeg',
  rightFoot: 'mixamorig5:RightFoot',
  rightToeBase: 'mixamorig5:RightToeBase',
};

// Materials baked into player_model.fbx (from the "Ch38_*" mixamo skin set).
export const MATERIAL_NAMES = {
  body: 'Ch38_Body',     // skin
  hair: 'Ch38_Hair',
  shirt: 'Ch38_Shirt',   // jersey (incl. sleeves)
  shorts: 'Ch38_Shorts', // pants/trenýrky
  socks: 'Ch38_Socks',   // štulpny
  shoes: 'Ch38_Shoes',   // kopačky
};

// canonical action key -> animation .fbx filename (relative to ANIM_DIR).
// Every file the user dropped in is registered here (even ones not wired into gameplay
// yet), so any of them can be played with `getClip(key)` once added to ACTIVE_KEYS below.
export const ANIM_FILES = {
  rrPassSide: 'rr_pass_side.fbx',
  rrShootPower: 'rr_shoot_power.fbx',
  rrShootPen1: 'rr_shoot_pen1.fbx',
  rrShootPen2: 'rr_shoot_pen2.fbx',
  celebration12: 'celebration12.fbx',
  celebration13: 'celebration13.fbx',
  celebration14: 'celebration14.fbx',
  rrDribble1: 'rr_dribble1.fbx',
  rrDribble2: 'rr_dribble2.fbx',
  rrDribble3: 'rr_dribble3.fbx',
  rrYellowCard: 'rr_yellow_card.fbx',
  rrGkHold: 'rr_gk_hold.fbx',
  rrTrick1: 'rr_trick1.fbx',
  rrTrick2: 'rr_trick2.fbx',
  rrTrick3: 'rr_trick3.fbx',
  rrTrick4: 'rr_trick4.fbx',
  rrTrick5: 'rr_trick5.fbx',
  rrTrick6: 'rr_trick6.fbx',
  rrTrick7: 'rr_trick7.fbx',
  rrRedCard: 'rr_red_card.fbx',
  rrDefend1: 'rr_defend1.fbx',
  rrDefend2: 'rr_defend2.fbx',
  mxFastRun: 'mx_fast_run.fbx',
  mxSlowRun: 'mx_slow_run.fbx',
  stallBall5: 'stall_soccerball_5.fbx',
  mxSprint: 'mx_sprint.fbx',
  mxRunBack: 'mx_run_back.fbx',
  mxStrafeLeft: 'mx_strafe_left.fbx',
  idle: 'offensive idle.fbx',
  // 2026-09-23: real "in place" exports (no baked Hips travel) dropped in by the user —
  // used in preference to the classic (root-motion) clips below whenever present, via the
  // getClip(...)-guarded fallbacks in pickLocomotionKey() / triggerKick(). idleStand is
  // allowed to 404 gracefully (see loadMixamoAssets' per-clip error handler) if the file
  // hasn't actually been dropped into public/models/player/animations/ yet — everything
  // just keeps using the old 'idle'/'passOutfield'/'kickPenalty' clips until it is.
  idleStand: 'player_idle.fbx',
  gkIdle: 'goalkeeper idle.fbx',

  jogForward: 'jog forward.fbx',
  jogForwardInPlace: 'jog_forward_inplace.fbx', // 2026-09-23: in-place run — see note above
  jogBackward: 'jog backward.fbx',
  jogBackwardDiagonal: 'jog backward diagonal.fbx',
  jogBackwardDiagonal2: 'jog backward diagonal (2).fbx',
  jogStrafeLeft: 'jog strafe left.fbx',
  jogStrafeRight: 'jog strafe right.fbx',

  // ── přihrávky (classic pass split: outfield placírka vs. brankářská rozehrávka) ──
  passOutfield: 'Soccer Pass.fbx',
  passInPlace: 'player_pass.fbx',   // 2026-09-23: in-place pass — see note above
  shootInPlace: 'player_shoot.fbx', // 2026-09-23: in-place shot — see note above
  gkPass: 'goalkeeper pass.fbx',

  // ── střely / kopy ──
  kickPenalty: 'soccer penalty kick.fbx',
  kickUpBall: 'kick up soccerball.fbx',
  kneeingBall: 'kneeing soccerball.fbx',
  kneeingBall2: 'kneeing soccerball (2).fbx',

  // ── skluz / souboje ──
  tackleSlide: 'soccer tackle.fbx',
  // 2026-09-23: shorter "in place" slide export the user is dropping in — same
  // self-healing pattern as idleStand/jogForwardInPlace/passInPlace/shootInPlace above.
  // Allowed to 404 gracefully until the file actually lands in
  // public/models/player/animations/; startSlide() (engine.ts) falls back to the
  // classic 'tackleSlide' clip via a getClip(...) guard until then.
  slideInPlace: 'player_slide.fbx',

  // ── hlavičky / nůžky ──
  header: 'header soccerball.fbx',
  headerInPlace: 'player_head.fbx',
  scissorKick: 'scissor kick.fbx',

  // ── zpracování míče ──
  stallBall: 'stall soccerball.fbx',
  stallBall2: 'stall soccerball (2).fbx',
  stallBall3: 'stall soccerball (3).fbx',
  stallBall4: 'stall soccerball (4).fbx',
  // 2026-09-23 (user request): renamed on disk from "throw in.fbx" to "player_throw_in.fbx"
  // (same file, same size — 556145 bytes — just renamed, not a new Mixamo export), now
  // actually wired into ACTIVE_KEYS below and used for the throw-in wind-up/release instead
  // of the old hard-coded arm-rotation hack in engine.ts's throwInActive frame() branch.
  throwIn: 'player_throw_in.fbx',
  standingUp: 'standing up.fbx',

  // ── brankář ──
  gkCatch: 'goalkeeper catch.fbx',
  gkCatch2: 'goalkeeper catch (2).fbx',
  gkDive: 'goalkeeper diving save.fbx',
  gkDive2: 'goalkeeper diving save (2).fbx',
  gkDropKick: 'goalkeeper drop kick.fbx',
  gkOverhandThrow: 'goalkeeper overhand throw.fbx',
  gkPlaceBall2: 'goalkeeper placing ball (2).fbx',
  gkDirecting: 'goalkeeper directing.fbx',
  gkDirecting2: 'goalkeeper directing (2).fbx',

  // ── oslavy / konec zápasu (2026-09-23) ──
  clap: 'clap.fbx',
  skillSpin: 'Soccer Spin.fbx',
  chipShot: 'Chip.fbx',
  dribbleJog: 'Dribble.fbx',
  idleBall: 'Soccer Idle.fbx',
  receiveChest: 'Receive.fbx',
  celebration1: 'celebration1.fbx',
  celebration2: 'celebration2.fbx',
  celebration3: 'celebration3.fbx',
  celebration4: 'celebration4.fbx',
  celebration5: 'celebration5.fbx',
  celebration6: 'celebration6.fbx',
  celebration7: 'celebration7.fbx',
  celebration8: 'celebration8.fbx',
  celebration9: 'celebration9.fbx',
  celebration10: 'celebration10.fbx',
  celebration11: 'celebration11.fbx',
};

// FBX clips that really exist in public/models/player/animations/ (everything else is JSON
// via JSON_ANIM_FILES). Keep in sync when adding a new clip file.
const SHIPPED_FBX = new Set(['player_head.fbx', 'player_throw_in.fbx', 'goalkeeper_throw.fbx']);

// Subset actually preloaded + wired into gameplay right now (kept lean so the initial
// load stays reasonable — the 52MB base mesh already dominates load time). Add a key
// here (it must exist in ANIM_FILES) to bring another clip online.
// 2026-09-24 (user report, "kdyz spustim zapas tak to trva hrozne dlouho nez hraci
// prichazeji"): celebration1-8 and clap moved OUT of this blocking initial-load list —
// they're only ever needed several seconds/minutes into a match (first goal, final
// whistle), never before the intro walk-out even starts, so there's no reason for the
// player to wait on their download before the match can begin. They're now fetched in the
// BACKGROUND instead, right after this initial load resolves (see engine.ts's initGame(),
// which fires loadExtraClip() for each of them without awaiting) — still very likely fully
// cached well before the first goal happens, just no longer part of the up-front wait.
const ACTIVE_KEYS = [
  'idle', 'idleStand', 'gkIdle', 'standingUp',
  'jogForward', 'jogForwardInPlace', 'jogBackward', 'jogStrafeLeft', 'jogStrafeRight', 'mxFastRun', 'mxSlowRun', 'mxRunBack',
  'passOutfield', 'passInPlace', 'shootInPlace', 'gkPass',
  'kickPenalty', 'tackleSlide', 'slideInPlace',
  'header', 'headerInPlace', 'scissorKick',
  'gkCatch', 'gkDive', 'gkDropKick', 'throwIn',
  'jogBackwardDiagonal', 'gkCatch2', 'gkDive2', 'skillSpin', 'chipShot', 'dribbleJog', 'idleBall', 'receiveChest', 'kickUpBall', 'stallBall', 'stallBall2', 'stallBall3', 'stallBall4', ];

// Loaded lazily in the background after the match starts — see the ACTIVE_KEYS comment
// above and engine.ts's initGame().
export const BACKGROUND_PRELOAD_KEYS = [
  'rrPassSide', 'rrShootPower', 'rrShootPen1', 'rrShootPen2', 'celebration12', 'celebration13', 'celebration14', 'rrDribble1', 'rrDribble2', 'rrDribble3', 'rrGkHold', 'rrYellowCard', 'rrRedCard', 'rrTrick1', 'rrTrick2', 'rrTrick3', 'rrTrick4', 'rrTrick5', 'rrTrick6', 'rrTrick7', 'rrDefend1', 'rrDefend2',
  'clap',
  'celebration1', 'celebration2', 'celebration3', 'celebration4',
  'celebration5', 'celebration6', 'celebration7', 'celebration8',
  'celebration9', 'celebration10', 'celebration11',
];

// Total visual height (world units) the player mesh is auto-scaled to on load, matching
// the old procedural mannequin's approximate height so the pitch/camera/ball proportions
// (BALL_R etc., defined in engine.ts) still look right without touching any gameplay math.
const TARGET_HEIGHT = 3.6;

// 2026-09-23 (6th pass, with video): some player_model.fbx exports bake generic material
// names (e.g. "Mat0", "Material.001") that don't contain any of the shirt/shorts/socks/
// skin keywords player-assets.ts's applyCosmetics() matches on — every player then renders
// flat grey with no team colors at all (confirmed from the user's video: even skin/hair
// read as flat grey, consistent with the WHOLE model falling back to Three's default
// material color because nothing matched). Rather than blindly renaming materials in
// traversal order (fragile — depends on export/mesh order, and risks mislabeling), classify
// each not-already-recognizable, non-skin material by ITS OWN vertical position on the body
// (torso→shirt, hips/thighs→shorts, shins→socks, feet→shoes) and hard-rename it — ONCE, on
// the shared base model before any player is cloned from it — to the canonical name
// applyCosmetics() already looks for. Materials that already match a skin or garment alias
// are left completely untouched, so real Mixamo faces/hair/eyes are never at risk.
const SKIN_NAME_HINTS = ['body', 'skin', 'face', 'head', 'hair', 'eye', 'lash', 'brow', 'teeth', 'tongue', 'cornea'];
const GARMENT_NAME_HINTS: Record<string, string[]> = {
  shirt: ['shirt', 'jersey', 'dres'],
  shorts: ['shorts', 'short', 'pant', 'trenýrky', 'trenyrky'],
  socks: ['socks', 'sock', 'štulpny', 'stulpny'],
  shoes: ['shoes', 'shoe', 'boot', 'kopačky', 'kopacky'],
};
function nameMatches(name: string, hints: string[]) {
  if (!name) return false;
  const n = name.toLowerCase();
  return hints.some((h) => n.includes(h));
}
function normalizeGarmentMaterialNames(baseFbx: THREE.Object3D) {
  baseFbx.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(baseFbx);
  const totalH = Math.max(0.001, box.max.y - box.min.y);
  const seen = new Set<any>();
  const renamed: string[] = [];
  baseFbx.traverse((o: any) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m: any) => {
      if (!m || seen.has(m)) return;
      seen.add(m);
      if (nameMatches(m.name, SKIN_NAME_HINTS)) return; // never touch skin/face/hair/eyes
      if (Object.values(GARMENT_NAME_HINTS).some((hints) => nameMatches(m.name, hints))) return; // already recognizable

      const meshBox = new THREE.Box3().setFromObject(o);
      const centerFrac = ((meshBox.min.y + meshBox.max.y) / 2 - box.min.y) / totalH;
      let newName: string | null = null;
      if (centerFrac >= 0.55 && centerFrac < 0.82) newName = 'shirt';
      else if (centerFrac >= 0.35 && centerFrac < 0.55) newName = 'shorts';
      else if (centerFrac >= 0.13 && centerFrac < 0.35) newName = 'socks';
      else if (centerFrac < 0.13) newName = 'shoes';
      // >=0.82 (head/neck region) is deliberately left un-renamed rather than guessed as
      // skin — applyCosmetics()'s hard fallback (forces any still-unmatched non-skin
      // material to the team color) already covers a genuinely unrecognized head-area
      // material, which is safer than this height heuristic risking a real face material.
      if (newName) {
        m.name = newName;
        renamed.push(`${o.name || '(mesh)'} -> ${newName}`);
      }
    });
  });
  if (renamed.length && typeof console !== 'undefined') {
    console.info('[mixamo-loader] renamed unrecognized garment materials by body position:', renamed);
  }
}

let cache: { baseFbx: THREE.Group; clips: Record<string, THREE.AnimationClip> } | null = null;
let loadingPromise: Promise<typeof cache> | null = null;
let modelScale = 1;

export function getModelScale() {
  return modelScale;
}

function urlFor(file: string) {
  // filenames contain spaces/parentheses — encode each path segment.
  return ANIM_DIR + encodeURIComponent(file);
}

// 2026-09-27 (user request: "ať se to při prvním zápase stáhne a pak už to nenačte") —
// browser HTTP caching alone doesn't guarantee these static assets are served from disk
// instead of a real network round-trip on every single app launch (depends on
// Cache-Control headers, and Capacitor's WebView asset handler doesn't always behave like
// a real browser's disk cache). The CacheStorage API is explicit and — unlike the
// in-memory `cache`/`gameInitialized` above, which only help for a second match inside the
// SAME already-open app session — persists on-device across full app restarts. First match
// ever fetches each file over the network and stores a copy; every match after that,
// including after fully closing and reopening the app, reads the bytes straight from disk
// with no network wait at all.
// 2026-09-29 (pre-App-Store perf audit): in the Capacitor app these files are bundled INSIDE
// the app (webDir 'out'), so there is no network download to save — copying the bytes into
// CacheStorage only doubled the disk writes/memory on the first match. Cache only on the
// plain web build; on native read straight from the bundled asset. Cache name bumped to v2
// so browsers drop the old (52MB-model) v1 entries.
const RUNTIME_CACHE_NAME = 'match3d-assets-v2';
function isNativeApp(): boolean {
  try { return !!(globalThis as any).Capacitor?.isNativePlatform?.(); } catch { return false; }
}
let _oldCachesPurged = false;
async function fetchCachedArrayBuffer(url: string): Promise<ArrayBuffer> {
  try {
    if (!isNativeApp() && typeof caches !== 'undefined') {
      if (!_oldCachesPurged) { _oldCachesPurged = true; caches.delete('match3d-assets-v1').catch(() => {}); }
      const box = await caches.open(RUNTIME_CACHE_NAME);
      const hit = await box.match(url);
      if (hit) return await hit.arrayBuffer();
      const res = await fetch(url);
      if (res.ok) {
        box.put(url, res.clone()).catch(() => {}); // best-effort write, never blocks the caller
        return await res.arrayBuffer();
      }
      throw new Error('HTTP ' + res.status + ' for ' + url);
    }
  } catch (e) {
    console.warn('[mixamo-loader] CacheStorage unavailable/failed, falling back to a plain fetch (no persistence):', url, e);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  return await res.arrayBuffer();
}
function dirOf(url: string) {
  return url.substring(0, url.lastIndexOf('/') + 1);
}

// Loads one animation clip for `key`, preferring the small stripped JSON (see
// JSON_ANIM_FILES above) when one exists and falling back to the original full FBX
// otherwise (still needed for any key that hasn't been re-exported/stripped yet).
// Resolves to `null` (never rejects) on any failure, matching the old per-clip error
// handling in loadMixamoAssets()/loadExtraClip() below.
function loadClipForKey(loader: any, key: string, file: string): Promise<THREE.AnimationClip | null> {
  const jsonFile = JSON_ANIM_FILES[key];
  if (jsonFile) {
    const url = ANIM_DIR + jsonFile;
    return fetchCachedArrayBuffer(url)
      .then((buf) => JSON.parse(new TextDecoder('utf-8').decode(buf)))
      .then((json) => THREE.AnimationClip.parse(json))
      .catch((err) => {
        console.warn('[mixamo-loader] stripped clip JSON failed to load, falling back to FBX:', jsonFile, err);
        return loadFbxClip(loader, file);
      });
  }
  return loadFbxClip(loader, file);
}

function loadFbxClip(loader: any, file: string): Promise<THREE.AnimationClip | null> {
  const url = urlFor(file);
  return fetchCachedArrayBuffer(url)
    .then((buf) => {
      const animFbx = loader.parse(buf, dirOf(url));
      return (animFbx.animations && animFbx.animations[0]) || null;
    })
    .catch((err) => {
      console.warn('[mixamo-loader] animation failed to load:', file, err);
      return null;
    });
}

// See the 2026-09-24 comment above the call site in loadMixamoAssets() for the full story.
// Walks the whole model once to build a name -> canonical Bone map (first instance found per
// name — the same one THREE's PropertyBinding/getObjectByName will resolve to at animation
// time), then rewrites every SkinnedMesh's skeleton.bones array to reference that canonical
// instance instead of its own private duplicate.
//
// 2026-09-24 correction: the first version of this function kept each mesh's ORIGINAL
// boneInverses, on the assumption that every duplicate skeleton shares byte-identical bind
// transforms (same character, same pose). Direct inspection of the real file disproved that:
// the duplicate "mixamorig5Hips" instances have the SAME bind-pose WORLD position but
// different LOCAL decompositions — e.g. Ch38_Body's own Hips bone carries the joint's offset
// in its own local position, while Ch38_Shirt/Ch38_Shorts's Hips has local position zero and
// relies on a parent node to supply that offset instead. Reusing a mesh's old boneInverse
// against a canonical bone from a DIFFERENT structural branch is only guaranteed correct at
// the exact bind-pose instant (where the two happen to agree); once the shared bone actually
// rotates through a real animation, small parent-chain differences like this compound and
// show up as skinning distortion (stretched/collapsed limbs, a crouched/splayed look) — worse
// the further the pose strays from bind, i.e. barely visible on a subtle idle but obvious on
// a full running stride, which matches the user's report exactly. Fix: after repointing
// bones[i] to the canonical instance, RECOMPUTE that slot's boneInverse from the canonical
// bone's own actual current matrixWorld (captured right here, right after load, while
// everything is still at bind pose) instead of trusting the old duplicate's inverse. This is
// correct by construction regardless of how differently each duplicate's hierarchy happens to
// be built. Orphaned duplicate bone hierarchies are left in the scene (unused, harmless)
// rather than removed, to avoid disturbing anything else that might reference them.
function dedupeSkinnedMeshSkeletons(root: THREE.Object3D) {
  root.updateMatrixWorld(true); // bind pose right now — lock in correct world matrices before any animation runs
  const canonical = new Map<string, THREE.Bone>();
  root.traverse((o: any) => {
    if (o.isBone && !canonical.has(o.name)) canonical.set(o.name, o);
  });

  let meshesFixed = 0;
  root.traverse((o: any) => {
    if (!o.isSkinnedMesh) return;
    const bones: THREE.Bone[] = o.skeleton.bones.slice();
    const boneInverses: THREE.Matrix4[] = o.skeleton.boneInverses.slice();
    let changed = false;
    for (let i = 0; i < bones.length; i++) {
      const c = canonical.get(bones[i].name);
      if (c && c !== bones[i]) {
        bones[i] = c;
        boneInverses[i] = c.matrixWorld.clone().invert();
        changed = true;
      }
    }
    if (changed) {
      o.skeleton = new THREE.Skeleton(bones, boneInverses);
      meshesFixed++;
    }
  });
  if (meshesFixed > 0) {
    console.log(`[mixamo-loader] deduped ${meshesFixed} SkinnedMesh skeleton(s) onto shared bones (boneInverses recomputed)`);
  }
}

export function loadMixamoAssets() {
  if (cache) return Promise.resolve(cache);
  if (loadingPromise) return loadingPromise;

  const loader = new FBXLoader();

  // 2026-09-24 (user report, "kdyz spustim zapas tak to trva hrozne dlouho nez hraci
  // prichazeji"): this used to load the base character mesh (player_model.fbx, ~50MB)
  // FIRST, and only from INSIDE that load's own success callback did it start fetching any
  // of the ~20 preloaded animation .fbx files — i.e. the animation downloads couldn't even
  // START until the (large) base-model download+parse had fully finished, even though
  // nothing about them actually depends on the base model. Two of those animation files
  // (player_idle.fbx / jog_forward_inplace.fbx — the "full character" exports the user
  // swapped in, see dedupeSkinnedMeshSkeletons() below) are themselves ~50MB, so this
  // serial chain could add the equivalent of loading THREE separate 50MB files back to
  // back before the match could begin. Fire the base model's load AND every preloaded
  // animation's load all at once instead, so they download/parse concurrently — total wait
  // becomes roughly the SLOWEST single file, not the sum of the base model plus the
  // slowest animation. (See also BACKGROUND_PRELOAD_KEYS above — celebration/clap clips
  // were moved out of this blocking set entirely.)
  let baseFbx: THREE.Group | null = null;
  const clips: Record<string, THREE.AnimationClip> = {};
  // 2026-09-29: only request clips whose file actually ships (JSON or FBX) — the rest of
  // ACTIVE_KEYS point at Mixamo exports that were never added to public/, and each one cost
  // a failed request (+ a second retry inside fetchCachedArrayBuffer) on every cold start.
  const keys = ACTIVE_KEYS.filter((k) => ANIM_FILES[k] && (JSON_ANIM_FILES[k] || SHIPPED_FBX.has(ANIM_FILES[k])));
  let remaining = 1 + keys.length; // base model + every preloaded clip
  let settled = false;

  loadingPromise = new Promise((resolve) => {
    const maybeDone = () => {
      remaining--;
      if (remaining > 0 || settled) return;
      settled = true;
      // Base model load itself may have failed (see its own error handler below) — fall
      // back to an empty group rather than leaving `cache` pointing at `null`.
      cache = { baseFbx: baseFbx || new THREE.Group(), clips };
      loadingPromise = null;
      resolve(cache);
    };

    fetchCachedArrayBuffer(MODEL_URL).then((buf) => {
        const fbx = loader.parse(buf, dirOf(MODEL_URL));
        fbx.traverse((o: any) => {
          if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
        });

        // 2026-09-24 (user report: "hraci se nemuzou nacist", running shows idle anim,
        // standing shows running-in-place, shooting/passing freeze in T-pose — right after
        // the user swapped player_model.fbx for a renamed copy of a per-animation "full
        // character" export). ROOT CAUSE: this base FBX contains 7 separate SkinnedMesh
        // objects (Ch38_Body/Shirt/Shorts/Socks/Shoes/Hair/Eyelashes), and — because this
        // particular export bakes an independent skeleton per mesh instead of one shared
        // skeleton — each mesh's bones are DIFFERENT object instances that merely happen to
        // share the same names (7x "mixamorig5Hips", etc., confirmed via direct Node.js FBX
        // inspection). mixer.clipAction(clip) resolves each track's target bone by NAME via
        // root.getObjectByName(), which only ever finds the FIRST-encountered instance of
        // each name in the scene graph (in practice, Ch38_Body's copy). Every OTHER mesh's
        // duplicate bones are never touched by any AnimationAction and stay frozen at their
        // bind pose forever — visually looking exactly like a T-pose/"can't load" glitch for
        // the shirt/shorts/socks/shoes/hair while the body itself moves correctly, and
        // explaining why the bug tracks along with cosmetics as the user suspected. The
        // OLDER base model apparently had a single shared skeleton (no duplicate instances),
        // so this never surfaced until the swap. Fix: after loading, collapse every
        // SkinnedMesh's bones array onto one canonical bone instance per name (the same
        // instance getObjectByName()/clipAction() will already be driving), so all 7 meshes
        // animate in lockstep instead of only the first one found.
        dedupeSkinnedMeshSkeletons(fbx);

        // Auto-scale to TARGET_HEIGHT regardless of the FBX's native unit scale.
        const box = new THREE.Box3().setFromObject(fbx);
        const rawHeight = box.max.y - box.min.y;
        modelScale = rawHeight > 0.001 ? TARGET_HEIGHT / rawHeight : 1;
        fbx.scale.setScalar(modelScale);
        normalizeGarmentMaterialNames(fbx);

        baseFbx = fbx;
        maybeDone();
      })
      .catch((err) => {
        console.error('[mixamo-loader] player_model.fbx failed to load:', err);
        maybeDone(); // resolve with an empty base group rather than rejecting — see maybeDone()
      });

    keys.forEach((key) => {
      const file = ANIM_FILES[key];
      loadClipForKey(loader, key, file).then((clip) => {
        if (clip) { clip.name = key; clips[key] = clip; }
        maybeDone();
      });
    });
  });

  return loadingPromise;
}

// Loads (or returns from cache) a single extra clip not in ACTIVE_KEYS on demand —
// useful for occasional actions (throw-ins, GK distribution variety, …) without paying
// for them on every match's initial load.
const extraClipPromises: Record<string, Promise<THREE.AnimationClip | null>> = {};
const extraClipStore: Record<string, THREE.AnimationClip> = {}; // klipy načtené dřív, než existuje `cache` (nesmí se ztratit)
export function loadExtraClip(key: string): Promise<THREE.AnimationClip | null> {
  if (cache && cache.clips[key]) return Promise.resolve(cache.clips[key]);
  const file = ANIM_FILES[key];
  if (!file) return Promise.resolve(null);
  if (extraClipPromises[key]) return extraClipPromises[key];
  const loader = new FBXLoader();
  extraClipPromises[key] = loadClipForKey(loader, key, file).then((clip) => {
    if (clip) { clip.name = key; extraClipStore[key] = clip; if (cache) cache.clips[key] = clip; }
    else delete extraClipPromises[key];   // neúspěch se nememoizuje – další pokus může uspět
    return clip;
  });
  return extraClipPromises[key];
}

export function isLoaded() {
  return !!cache;
}

export function cloneCharacter(): THREE.Group {
  if (!cache) throw new Error('[mixamo-loader] loadMixamoAssets() must be awaited before cloneCharacter()');
  const cloned = cloneSkeleton(cache.baseFbx) as THREE.Group;
  // cloneSkeleton() reuses the SOURCE materials by reference — every player needs
  // independent materials so jersey/shorts/socks/boots colors don't leak across clones.
  cloned.traverse((o: any) => {
    if (o.isMesh) {
      if (Array.isArray(o.material)) o.material = o.material.map((m: any) => m.clone());
      else if (o.material) o.material = o.material.clone();
    }
  });
  return cloned;
}

export function getClip(key: string): THREE.AnimationClip | null {
  return cache?.clips[key] || extraClipStore[key] || null;
}

// 2026-09-23 (root-cause fix, "T-pose"/broken skill moves): THREE's FBXLoader strips the
// Maya-style ':' namespace separator out of every bone name while parsing (confirmed by
// loading player_model.fbx directly: the real bone names on the parsed skeleton come out
// as "mixamorig5Hips", "mixamorig5LeftArm", ... — NOT "mixamorig5:Hips" as the BONES
// constants above spell them). An exact `o.name === name` match therefore NEVER succeeded
// for a single bone, so every findBone() call site (this game's ~16 procedural skill
// moves, kickoffPositions()'s neutral-pose reset, the Hips root-motion lock in
// player-anim.ts, jersey-number/sponsor attachment via spine1, ...) silently got `null`
// back and no-opped (all call sites already guard with `if (p.lArm) ...` etc., so this
// never threw — it just quietly did nothing, for every player, the whole time). Comparing
// with the ':' stripped from both sides makes the lookup work regardless of which name
// format a given BONES entry or a future re-export uses.
function stripNs(name: string): string {
  return (name || '').replace(/:/g, '');
}
export function findBone(root: THREE.Object3D, name: string): THREE.Bone | null {
  const target = stripNs(name);
  let found: THREE.Bone | null = null;
  root.traverse((o: any) => { if (!found && o.isBone && stripNs(o.name) === target) found = o; });
  return found;
}

export function getMaterialsByName(root: THREE.Object3D): Record<string, THREE.Material> {
  const map: Record<string, THREE.Material> = {};
  root.traverse((o: any) => {
    if (o.isMesh) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m: any) => { if (m) map[m.name] = m; });
    }
  });
  return map;
}
