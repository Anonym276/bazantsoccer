// @ts-nocheck
/* eslint-disable */
//
// ============================================================
//  PER-PLAYER MIXAMO ANIMATION CONTROLLER
// ============================================================
// Thin wrapper around THREE.AnimationMixer that plays/crossfades the Mixamo clips for
// one player instance. Kept deliberately simple: one active "base" layer (locomotion,
// idle, GK idle) plus one-shot "action" clips (kick, pass, tackle, header, GK dive/catch)
// that take over the whole body while they play and hand control back to the base layer
// when they finish.
//
// IMPORTANT: engine.ts's ~16 procedural "skill move" animations (rainbow, elastico,
// roulette, ...) still work exactly as before — they write bone.rotation directly every
// frame (see animatePlayer()'s `isSkill` branch in engine.ts), and this controller simply
// stays silent (mixer.update is skipped) while a skill move is executing so it doesn't
// fight those manual writes.
// ------------------------------------------------------------

import * as THREE from 'three';
import { getClip, findBone, BONES } from './mixamo-loader';

const DEFAULT_FADE = 0.15;
// EA FC Mobile-like smoothness: locomotion (idle/jog/sprint) blends over ~0.24 s (measured from
// the reference recording: no visible pops between speed states). One-shot actions keep DEFAULT_FADE.
const BASE_FADE = 0.24;

// 2026-09-23 (EMERGENCY RESET, user request): every one-shot action clip (shot, pass,
// tackle/slide, header, GK dive/catch, celebration, standing-up, ...) goes through
// playAction() below. Gating it OFF here — a single lever — silences all of them at once
// site-wide, regardless of how many call sites exist in engine.ts, without having to touch
// each one. The base locomotion layer (idle / in-place jog, via playBase()) is completely
// unaffected and keeps running normally. Gameplay logic that ticks its own timers
// (kickT/slideT/getUpT in engine.ts) is untouched — only the VISUAL clip is suppressed.
// 2026-09-23 (user request, full GK behaviour + pass animation): re-enabled. The invisible
// "ghost player" bug the emergency reset above was guarding against (see
// [[emergency_reset_cosmetics_actions_disabled]]) turned out to be an under-throttled
// mid-load screenshot, not a real regression from action clips -- and this game now needs
// player_pass.fbx / goalkeeper dive-catch-throw-pass to actually play. Flip back to false
// (single lever, same as before) if action clips ever need silencing again.
const ACTIONS_ENABLED = true;

export function createAnimController(root: THREE.Object3D, isGK: boolean = false) {
  const mixer = new THREE.AnimationMixer(root);
  const actions: Record<string, THREE.AnimationAction> = {};
  let baseKey: string | null = null;
  let baseHeldT = 0; // seconds the current baseKey has been playing — see playBase()'s debounce
  let actionKey: string | null = null; // currently playing one-shot action, if any
  let suspended = false; // true while engine.ts drives bones manually (skill moves)

  // 2026-09-23 (user report: literal T-pose visible for a second or two whenever players
  // "enter the pitch" — tunnel walk-out, kickoff lineup): the model mesh is added to the
  // scene (and briefly rendered) the instant it's cloned/built in player-assets.ts, which
  // happens BEFORE this controller's very first playBase() call ever lands a weighted
  // action on the mixer -- and a mixer with zero weighted actions renders the raw FBX bind
  // pose, i.e. arms out, the literal T-pose. That's a real (if usually sub-second) gap, and
  // on a slower device/frame it reads exactly like the reported bug. Fix at the root instead
  // of trying to race it: keep the model invisible from the moment it's created, and reveal
  // it only once a real base clip has actually started (see the `root.visible = true` below)
  // -- so nothing with zero animation weight is EVER visible, whatever the timing.
  root.visible = false;

  // engine.ts recomputes the desired locomotion key EVERY frame from live input
  // (pickLocomotionKey(face, vel, speed)) and calls playBase() with it unconditionally.
  // Right on a threshold (e.g. speed hovering around the idle/run cutoff, or a diagonal
  // direction sitting right on the forward/strafe boundary) that key can flip back and
  // forth frame-to-frame. playBase()'s `alreadyOnIt` check already stops it from ever
  // restarting the SAME clip — but a key that's genuinely changing every frame would
  // still reset+fadeIn a new clip every frame, which never lets any single blend settle
  // and reads on screen as the model twitching/shaking in place. MIN_BASE_HOLD makes a
  // switch "stick" for a short minimum window before another switch is accepted, so a
  // borderline input can't thrash the crossfade.
  const MIN_BASE_HOLD = 0.12;

  // ── Root-motion lock ────────────────────────────────────────────────────
  // None of the Mixamo clips we use (jog/tackle/kick/...) were exported "in place" —
  // they all bake real forward travel into the Hips bone. engine.ts already drives the
  // player's WORLD position itself (the physics/collision circle, p.pos → p.mesh),
  // so letting the clip also move the Hips horizontally makes the model visually
  // run/slide away from its own collision circle and then get violently snapped back
  // every time the clip loops or a new action starts. Freeze the Hips bone's local
  // X/Z every frame to its bind-pose value so ONLY the outer mesh/group (physics)
  // moves the player through the scene; vertical (Y) stays live so bob/squat/lean
  // poses baked into clips (jump, get-up, dive) still read correctly.
  const hips = findBone(root, BONES.hips);
  const hipsBindX = hips ? hips.position.x : 0;
  const hipsBindZ = hips ? hips.position.z : 0;

  let actionDeadline = 0; let actionHold = false; // watchdog: jednorázová akce nikdy nesmí zablokovat běh/idle
  function getAction(key: string): THREE.AnimationAction | null {
    if (actions[key]) return actions[key];
    const clip = getClip(key);
    if (!clip) return null;
    const action = mixer.clipAction(clip);
    actions[key] = action;
    return action;
  }

  // Looping base layer (idle / jog*). Crossfades smoothly from whatever was playing.
  function playBase(key: string, opts: { timeScale?: number } = {}) {
    if (suspended) suspended = false;
    // 2026-09-24 (user request, "zrus veskere animace... jedinou animaci co ted dej je aby
    // porad behali dokola jog_forward_inplace.fbx, az na golmany ti at zustanou"): outfield
    // players were temporarily forced onto a single constant jogForwardInPlace base clip
    // here, ignoring whatever key the caller actually asked for, while a deeper
    // skinning/pose bug was being chased. 2026-09-24 (follow-up user request, "dodej idle:
    // kdyz hrac nic nedela tak player_idle, kdyz joystick tak zase bezi... celebrace a
    // tleskani zpatky"): that override is REMOVED again — the caller-selected key
    // (idleStand/jogForwardInPlace from animatePlayer()'s locomotion selection, or
    // celebration*/clap from the goal-celebration and full-time-clap call sites) is used
    // as-is for every player, GK or not, exactly like before the reset. The base-layer
    // selection logic itself (pickLocomotionKey()) was verified correct on every single
    // logged frame across sessions 5-6 and was never the actual source of any T-pose bug —
    // see section 2 of the project doc. No override needed here any more.
    // Debounce: if we're mid-way through a base clip that's held for less than
    // MIN_BASE_HOLD and the caller is asking for a DIFFERENT key, ignore the switch for
    // now and keep playing the current one — prevents flicker-restart on a threshold
    // input (see MIN_BASE_HOLD comment above). A one-shot action always takes priority
    // and is never debounced.
    if (baseKey !== null && key !== baseKey && actionKey === null && baseHeldT < MIN_BASE_HOLD) {
      key = baseKey;
    }
    // 2026-09-23 (user report, "po strele jsou zase v T-pose" — T-pose/glitchy pose DURING
    // real gameplay, not just the tunnel intro): several call sites in engine.ts (the goal
    // celebration run phase, the full-time clap, ...) call playBase() directly every frame
    // WITHOUT first checking isPlayingAction(), unlike the one normal/safe call site in
    // animatePlayer(). A goal is always preceded by a shot, and the shot's one-shot action
    // (actionKey, e.g. 'shootInPlace') can still be actively playing when the celebration's
    // run phase starts calling playBase() every frame. Previously `alreadyOnIt` required
    // `actionKey === null`, so it could never be true here — forcing the "else" branch's
    // `next.reset()` to fire on EVERY frame (freezing that base clip's playback at time 0,
    // never actually advancing) while the still-active one-shot action remained
    // simultaneously weighted (the fadeOut sweep below always excludes `actionKey`) —
    // producing exactly the blended/frozen/T-pose-like glitch the user described, tied
    // specifically to right after a shot. Fix at the source: while a one-shot action truly
    // owns the visual, a base-layer request must never fight it for mixer control. Just
    // remember which base clip SHOULD play next (baseKey) so playAction()'s own 'finished'
    // handler picks the right one up once the action naturally completes — same as it
    // already does today — and leave the mixer/actions completely untouched otherwise.
    if (actionKey !== null) {
      // 2026-11-27 ROOT CAUSE T-POSE po střele/gólu: baseKey se nastavil na klíč, jehož akce ještě NEEXISTOVALA (actions[key] se vytváří
      // líně až v getAction). Po dohrání střelecké akce pak onFinished/pojistka/alreadyOnIt nenašly co obnovit -> nulové váhy = bind póza (T-pose).
      if (getAction(key)) baseKey = key;
      return;
    }
    const alreadyOnIt = baseKey === key && !!actions[key];
    if (alreadyOnIt) {
      const a = actions[key];
      if (a) {
        a.timeScale = opts.timeScale ?? 1;
        a.enabled = true;
        if (!a.isRunning()) { a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.play(); }
        // 2026-09-23 (user request, "brankář se sekne s rukama nahoře"): a `hold:true`
        // one-shot (gkCatch) fades THIS base action's weight to 0 for the whole hold
        // (playAction()'s "fade out everything else" sweep below) and deliberately never
        // fades it back in itself — that's the point of `hold`, the caught pose has to
        // stay visible while gkHoldT ticks down. But the clip's own internal duration
        // (~0.4s) is far shorter than the ~2s hold, so `actionKey` clears well before the
        // hold ends and this `alreadyOnIt` branch starts running again every frame — with
        // the base action's weight still parked at 0 from that fadeOut. Without restoring
        // it, the keeper is left completely unanimated (frozen on the clamped catch pose,
        // arms up) for the rest of the hold, exactly the reported bug. Bring it back the
        // moment it isn't at full weight, smoothly (fadeIn), not just an instant snap.
        if (a.getEffectiveWeight() < 1) a.fadeIn(DEFAULT_FADE);
      }
    } else {
      let next = getAction(key);
      // 2026-09-23 (user request, "T-pose už v kódu vůbec nechceme"): a player with NO
      // active weighted action on the mixer renders as the raw bind pose — arms out, the
      // literal T-pose. That used to happen here whenever the requested clip wasn't loaded
      // (yet, or at all) on this very first switch for a player: this just returned,
      // leaving `actions` empty and the skeleton fully un-animated. If something is already
      // playing, doing nothing is fine (keep it, don't stop it for a clip that isn't ready).
      // But if this is the very first base clip this player has ever been given, fall back
      // to 'idleStand' (player_idle.fbx) — a real idle pose is always better than no pose at
      // all — and only give up (try again next frame) if even that isn't loaded yet.
      if (!next) {
        if (baseKey && actions[baseKey]) return; // already animated on something — keep it
        if (key === 'idleStand') return; // idleStand itself isn't loaded yet — nothing to fall back to this frame
        next = getAction('idleStand');
        if (!next) return; // assets still loading — retry next frame rather than showing bind pose
        key = 'idleStand';
      }
      const isFirstEver = baseKey === null; // see the `root.visible = false` comment above
      next.reset();
      next.setLoop(THREE.LoopRepeat, Infinity);
      next.timeScale = opts.timeScale ?? 1;
      // každý hráč začíná smyčku v jiné fázi kroku (ne všichni stejně jako roboti)
      if (!/^(celeb|clap|rrRed|rrYellow|standingUp)/.test(key)) { try { const _d = next.getClip().duration; if (_d > 0.2) next.time = Math.random() * _d; } catch (e) {} }
      next.clampWhenFinished = false;
      next.enabled = true;
      next.setEffectiveWeight(1);
      if (isFirstEver) {
        // No previous pose exists to blend FROM — a fadeIn here would still visibly ramp
        // from the zero-weight bind pose (T-pose) up to this clip over DEFAULT_FADE
        // seconds, just now in full view instead of hidden. Snap straight to full weight
        // instead. update(dt) already ran earlier this frame (see animatePlayer() in
        // engine.ts: mixer.update() is called BEFORE playBase() every frame) against an
        // empty mixer, so the bones are still sitting in the raw bind pose right up until
        // this point -- force one synchronous mixer.update(0) now so THIS clip's pose is
        // actually baked onto the bones before we reveal, instead of leaving the reveal one
        // frame ahead of the pose it's supposed to show.
        next.play();
        mixer.update(0);
        root.visible = true;
      } else {
        // 2026-11-27: přepnutí běh/idle bez fadeIn (plná váha hned) — fadeIn u ovládaného hráče občas nenaběhl (běh se spustil až po první přihrávce)
        next.setEffectiveWeight(1);
        next.play();
      }
      baseKey = key;
      baseHeldT = 0;
    }
    // Always fade out everything else that isn't the active base or the current
    // one-shot action — including this pass when `alreadyOnIt` is true. That case
    // matters a lot: a `hold:true` one-shot (e.g. 'standingUp') finishes by clearing
    // actionKey WITHOUT restoring the base layer (see playAction below), so the base
    // key here can still equal what we "think" is already playing while a clamped,
    // frozen action clip is actually the one left on screen at full weight. Without
    // this unconditional sweep that frozen pose never gets faded out and the model
    // stays visually stuck in the last frame of the previous animation.
    Object.entries(actions).forEach(([k, a]) => {
      if (k === key || k === actionKey) { a.__fo = false; return; }
      // 2026-11-27: fadeOut se volal KAŽDÝ snímek a pokaždé restartoval fade od aktuální váhy -> staré klipy
      // (idle + slowRun + jog) zůstávaly navždy na ~0.86 a mixovaly se = "idle trochu chodí", divné pózy.
      if (!a.__fo && a.getEffectiveWeight() > 0.001) { a.__fo = true; a.fadeOut(BASE_FADE); }
    });
  }

  // One-shot action clip (kick/pass/tackle/header/GK dive/catch/...). Plays once, then
  // (by default) hands control back to whatever the base layer was.
  function playAction(key: string, opts: { duration?: number; fade?: number; hold?: boolean; timeScale?: number; force?: boolean; startFrac?: number } = {}) {
    // 2026-09-24 (user request, single-animation reset — see playBase() above): outfield
    // players never play a one-shot action at all anymore, so tackles/throw-ins/celebrations/
    // etc. no longer interrupt the constant jogForwardInPlace loop. Goalkeepers are exempt.
    // 2026-09-24 (follow-up user request, "kdyz vystreli, prehraje se shoot, kdyz prihraje,
    // prihravka, pak zpatky na beh"): shoot and pass are explicit exceptions — let
    // player_shoot.fbx / player_pass.fbx (and their pre-in-place fallback clip keys, in case
    // getClip('shootInPlace'/'passInPlace') isn't loaded yet — see triggerKick() in
    // engine.ts) play through normally for outfield players too. The 'finished' handler
    // below already hands control back to whatever baseKey is current once the one-shot
    // ends (baseKey is no longer force-pinned to jogForwardInPlace — see playBase() above —
    // so this correctly resumes idle OR run, whichever was actually current).
    // 2026-09-24 (further follow-up, "dodej ty celebrace... a tleskani"): the ONE-SHOT half
    // of the goal-celebration clip picker (celebration1..celebration5 — see
    // updateGoalCelebrationPhase()'s `p.anim.playAction(celebClipKey, {})` call in
    // engine.ts; celebration6..8 are the LOOPING half and go through playBase() instead, no
    // playAction gating needed for those) is allowed through too, for the scorer only (the
    // only player that call site ever targets). 'clap' (full-time whistle) also goes through
    // playBase(), not playAction(), so it needs no entry here — removing playBase()'s forced
    // key above was the only change it needed.
    // 2026-09-25 (user request, "dodelame tu slide... player_slide.fbx"): the sliding-tackle
    // clip (startSlide() in engine.ts, key 'slideInPlace' once loaded, else the classic
    // 'tackleSlide' fallback — same self-healing pattern as shoot/pass) is allowed through
    // for outfield too. Nothing else needed here for "sticks to the player the whole time" —
    // the Hips root-motion lock above already keeps ANY clip (this one included) from
    // dragging the mesh away from the physics collision circle — or for "collision is on the
    // player the whole time" — engine.ts's slide-hit check already recomputes its hit point
    // from the LIVE p.pos every frame for the whole p.slideT window, not just once. And
    // "immediately back to running after the slide" needs no special-casing either: the
    // 'standingUp' clip engine.ts fires the instant p.slideT hits 0 is STILL not in this
    // allow-list (outfield players never play a real get-up animation, by the same request),
    // so that call is silently a no-op for them — actionKey stays pinned to the slide clip,
    // its own 'finished' listener (below) is what actually hands control back to the base
    // (run) layer once the slide clip's own timeline ends, using the same snap-to-full-weight
    // fix as shoot/pass (see the T-pose comment further down) instead of a fade.
    const OUTFIELD_ALLOWED_ACTIONS = new Set(['rrPassSide', 'rrShootPower', 'rrShootPen1', 'rrShootPen2', 'rrDribble1', 'rrDribble2', 'rrDribble3', 'rrYellowCard', 'rrRedCard', 'rrTrick1', 'rrTrick2', 'rrTrick3', 'rrTrick4', 'rrTrick5', 'rrTrick6', 'rrTrick7', 'rrDefend1', 'rrDefend2', 'shootInPlace', 'kickPenalty', 'passInPlace', 'passOutfield', 'slideInPlace', 'tackleSlide', 'skillSpin', 'chipShot', 'receiveChest', 'stallBall', 'stallBall2', 'stallBall3', 'stallBall4', 'kickUpBall', 'jogStrafeLeft', 'jogStrafeRight', 'dribbleJog', 'kneeingBall', 'kneeingBall2', 'scissorKick']);
    const isOutfieldCelebrationClip = /^celebration([1-9]|1[0-4])$/.test(key);
    if (!isGK && !OUTFIELD_ALLOWED_ACTIONS.has(key) && !isOutfieldCelebrationClip) return null;
    // 2026-09-23 (user request): `force` lets ONE specific call site (the shoot swing,
    // triggerKick() in engine.ts) bypass the ACTIONS_ENABLED emergency-reset gate without
    // flipping it back on globally — pass/tackle/header/GK actions stay silenced exactly as
    // the reset left them until that's revisited on purpose.
    if (!ACTIONS_ENABLED && !opts.force) return null; // see ACTIONS_ENABLED note above — emergency reset
    suspended = false;
    const next = getAction(key);
    if (!next) return null;
    const fade = opts.fade ?? DEFAULT_FADE;
    next.reset();
    next.setLoop(THREE.LoopOnce, 1);
    next.clampWhenFinished = !!opts.hold;
    if (opts.timeScale != null) {
      // Explicit playback-speed override (e.g. slowing the slide tackle down so it
      // reads as a real dragging slide instead of a blink-and-you-miss-it lunge)
      // always wins over the duration-fit calculation below.
      next.timeScale = opts.timeScale;
    } else if (opts.duration && next.getClip().duration > 0) {
      next.timeScale = next.getClip().duration / opts.duration;
    } else {
      next.timeScale = 1;
    }
    if (opts.startFrac && opts.startFrac > 0) next.time = next.getClip().duration * opts.startFrac; // přeskoč rozběh – animace se trefí do okamžiku odkopnutí míče
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.fadeIn(fade);
    next.play();
    Object.entries(actions).forEach(([k, a]) => {
      if (k !== key) a.fadeOut(fade);
    });
    actionKey = key;
    try { const _d = next.getClip().duration || 1; const _ts = Math.max(0.2, Math.abs(next.timeScale) || 1); actionDeadline = (_d * (1 - (opts.startFrac || 0))) / _ts + 0.5; } catch { actionDeadline = 2.5; }
    actionHold = !!opts.hold;

    // 2026-09-23 (root-cause fix, "bugne po střele"): if a SECOND one-shot action starts
    // (e.g. a shot right after a pass, or two kicks in quick succession) before the first
    // one's own clip has actually reached its natural end, the FIRST action's 'finished'
    // listener is still sitting on the mixer — playAction() only fades that old action's
    // weight to 0, it never stops its internal clock or removes its listener. When that
    // stale listener's action eventually reaches its own end (which can be well after the
    // newer action has already taken over and is mid-flight), it used to unconditionally
    // reset+fadeIn the BASE layer regardless of whether it was still the current action —
    // suddenly restarting idle/run on top of whatever one-shot is now actually playing,
    // which is exactly the kind of one-frame pose collision that reads as a random glitch
    // after a shot. Only the listener whose action is STILL the current one (`actionKey`
    // hasn't moved on to something newer since) is allowed to hand control back to base.
    const onFinished = (e: any) => {
      if (e.action !== next) return;
      mixer.removeEventListener('finished', onFinished);
      const wasCurrent = actionKey === key;
      if (wasCurrent) actionKey = null;
      if (wasCurrent && !opts.hold && baseKey) {
        const backTo = getAction(baseKey);
        if (backTo) {
          // 2026-09-24 (user report, T-pose flash right after shoot/pass finishes — first
          // seen once shoot/pass were allowed through for outfield players, but this same
          // mechanism has always applied to any non-hold playAction(), e.g. GK
          // throw/pass/dive too): a LoopOnce action with clampWhenFinished=false (the
          // default here) is auto-DISABLED by three.js's own AnimationMixer the instant it
          // reaches its end — its weight is cut to 0 immediately, not faded. The old code
          // below called `backTo.fadeIn(fade)`, which instead ramps the base layer's weight
          // up from 0 over `fade` (~0.15s). For that whole ramp window BOTH the just-finished
          // action (hard-cut to 0) and the base layer (still ramping up from 0) are
          // near-zero weight at the same time — a mixer with no real weighted action renders
          // the raw FBX bind pose, i.e. exactly the T-pose the user is seeing, for up to
          // ~150ms after every shoot/pass. Fix: snap the base layer straight to full weight
          // instead of fading in — there's nothing left to blend FROM (the other action is
          // already gone), so a fade here was never actually blending anything, just adding
          // an avoidable near-zero-weight gap. Same root cause and same fix as the very
          // first-ever-pose T-pose bug documented near the top of this file (root.visible
          // guard) — a mixer with (near) zero total weight always shows bind pose.
          backTo.reset();
          backTo.setLoop(THREE.LoopRepeat, Infinity);
          backTo.enabled = true;
          backTo.setEffectiveWeight(1);
          backTo.play();
        }
      }
    };
    mixer.addEventListener('finished', onFinished);
    return next;
  }

  // Suspend the mixer entirely (e.g. during procedural skill moves) so it stops writing
  // to bones every frame, leaving them fully under manual control.
  function suspend() { suspended = true; }

  function update(dt: number) {
    if (suspended) return;
    baseHeldT += dt;
    mixer.update(dt);
    // watchdog: když 'finished' z nějakého důvodu nepřijde (akce přerušená/odpojená), po vypršení času uvolni základní smyčku (běh/idle)
    if (actionKey && !actionHold) {
      actionDeadline -= dt;
      if (actionDeadline < 0) {
        actionKey = null;
        const b = baseKey ? getAction(baseKey) : null;
        if (b) { b.reset(); b.setLoop(THREE.LoopRepeat, Infinity); b.enabled = true; b.setEffectiveWeight(1); b.play(); }
      }
    }
    // 2026-11-27 pojistka proti T-pose: pokud je součet vah všech aktivních akcí skoro nulový (konec jednorázové animace,
    // chybějící klip, fade na 0), okamžitě vrať základní smyčku na plnou váhu — mixer bez váhy kreslí bind pózu (T-pose).
    if (baseKey) {
      let _w = 0; for (const k in actions) { const a = actions[k]; if (a.enabled) _w += a.getEffectiveWeight(); }
      if (_w < 0.12) {
        const b = getAction(baseKey) || actions['idleStand'] || getAction('idleStand');
        if (b) { actionKey = null; b.enabled = true; b.setLoop(THREE.LoopRepeat, Infinity); b.setEffectiveWeight(1); if (!b.isRunning()) { b.reset(); } b.play(); }
      }
    }
    // Re-lock root motion after the mixer has written this frame's pose (see note above
    // `hips` — every clip we play, base or one-shot, gets this applied every frame).
    if (hips) { hips.position.x = hipsBindX; hips.position.z = hipsBindZ; }
  }

  function isPlayingAction() { return !!actionKey; }
  function currentBase() { return baseKey; }

  // Which clip is actually visible on screen right now (one-shot action wins over the
  // base layer) plus its current playback time — used by engine.ts's captureReplayFrame()
  // so the 5s Goal Replay buffer can store real animation state instead of a handful of
  // manually-sampled bone angles.
  function getActiveClip() {
    if (suspended) return null; // procedural skill move — no mixer-driven clip to report
    const key = actionKey || baseKey;
    if (!key) return null;
    const a = actions[key];
    return { key, time: a ? a.time : 0 };
  }

  // Forces the mixer to render a SPECIFIC clip at a SPECIFIC time, ignoring the live game
  // simulation entirely — used exclusively by engine.ts's replay playback (updateReplay())
  // to reproduce the exact pose that was actually on screen when the frame was captured,
  // instead of the base/one-shot logic above (which reacts to live input/state that no
  // longer exists once the goal has already happened).
  function renderAt(key, t) {
    // 2026-09-24 (user request, single-animation reset — see playBase() above): outfield
    // players stay on the constant jogForwardInPlace loop even during a throw-in wind-up
    // hold or goal-replay playback. Goalkeepers are exempt (their own replay poses still
    // render correctly).
    const action = getAction(key);
    if (!action) return;
    Object.entries(actions).forEach(([k, a]) => { a.enabled = (k === key); });
    const dur = action.getClip().duration || 1;
    const clamped = ((t % dur) + dur) % dur;
    if (!action.isRunning()) {
      action.reset();
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.paused = true;
      action.play();
    }
    action.paused = true;
    action.setEffectiveWeight(1);
    action.time = clamped;
    mixer.update(0);
    if (hips) { hips.position.x = hipsBindX; hips.position.z = hipsBindZ; }
  }

  return { mixer, playBase, playAction, suspend, update, isPlayingAction, currentBase, getActiveClip, renderAt };
}

// Picks the right locomotion clip key from the player's current facing vs. velocity, so
// running backward or side-stepping/strafing plays the matching Mixamo clip instead of
// always "jog forward" (this game usually keeps face == move direction, but AI/defensive
// shuffling and manual strafing both diverge from that — this handles both correctly).
export function pickLocomotionKey(face: THREE.Vector3, vel: THREE.Vector3, speed: number): string {
  // 2026-09-24 (user request, "to s tim idle proste nefunguje, kasleme na idle, tak budou
  // behat vzdycky"): the idle/run split (previous version of this function: speed<0.15 ->
  // idleStand, else jogForwardInPlace) was reported as not actually working right (still
  // showing the wrong pose while stationary) — rather than debug idleStand specifically,
  // the user asked to drop the idle branch entirely and just always return the running
  // clip, regardless of speed. GK never calls this function (animatePlayer() always uses
  // the hard-coded 'gkIdle' for goalkeepers instead — see engine.ts), so this change only
  // affects outfield players. The old idle-vs-run logic (and the even older 4-way
  // backward/strafe logic before that) is left commented out below in case idle gets
  // revisited later once idleStand's own issue is understood.
  // 2026-11-22: stand idle + backward/strafe restored (EA FC Mobile parity). Thresholds are
  // generous so tiny joystick jitter never flips the pose.
  if (speed < 0.6) return getClip('idleStand') ? 'idleStand' : (getClip('idle') ? 'idle' : 'jogForwardInPlace');
  const run = getClip('jogForwardInPlace') ? 'jogForwardInPlace' : 'jogForward';
  const inv = 1 / (speed || 1);
  const fwdDot = (face.x * vel.x + face.z * vel.z) * inv;
  const sideDot = (face.z * vel.x - face.x * vel.z) * inv;
  if (fwdDot < -0.55 && getClip('jogBackward')) return 'jogBackward';
  // 2026-11-26: žádné strafe klipy (kmitaly/běhaly „bokem") – vždy plynulý běh vpřed
  void sideDot;
  return run;
  // --- previous 4-way logic ---
  // const velDir = vel.clone().multiplyScalar(1 / (speed || 1));
  // const fwdDot = face.x * velDir.x + face.z * velDir.z;
  // const rightX = face.z, rightZ = -face.x; // face rotated -90° = local "right"
  // const sideDot = rightX * velDir.x + rightZ * velDir.z;
  // if (fwdDot > 0.45) return getClip('jogForwardInPlace') ? 'jogForwardInPlace' : 'jogForward';
  // if (fwdDot < -0.45) return 'jogBackward';
  // return sideDot > 0 ? 'jogStrafeRight' : 'jogStrafeLeft';
}
