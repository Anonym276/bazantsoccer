// @ts-nocheck
/* eslint-disable */
import * as THREE from 'three';
import type { Match3DEngineConfig, Match3DResult } from './types';
import { createPlayerMesh, applyJerseyColor, JERSEY_PRESETS, bodyScaleFromHeight } from './player-assets';
import { loadMixamoAssets, getClip, loadExtraClip, BACKGROUND_PRELOAD_KEYS } from './mixamo-loader';
import { pickLocomotionKey } from './player-anim';
import { translate, getSavedLang } from '@/lib/i18n-context';
import { FORMATIONS } from '@/lib/definitions';
import { ballItem } from '@/lib/catalog';
import { mountGoalCard, slimCard, mountLineupCards } from '@/components/goal-card-mount';
import { hapticLight, hapticMedium, hapticHeavy, hapticVibrate } from '@/lib/haptics';

export async function createMatchEngine(container: HTMLElement, config: Match3DEngineConfig, onComplete: (result: Match3DResult) => void) {
'use strict';

// Vanilla-TS HUD text helper — pulls the CURRENT saved language fresh on every call,
// so text set every frame (e.g. the action buttons via setLabel()) re-localizes live
// on a language switch. Text set only once (e.g. scoreboard names, the OVR bonus badge)
// is cached at that call site and will not retroactively update mid-match — see notes
// at each such call site below.
function L(path: string, vars?: Record<string, string | number>): string {
  return translate(getSavedLang(), path, vars);
}

let matchEnded=false;
let gameInitialized = false;

let mentality: 'DEFEND' | 'MEDIUM' | 'ATTACK' = 'MEDIUM';
let tacticMode = 'none';
let curPlanId = '';
let curPlanName = '';
const STYLE_LABEL = {ultra_defense:'ULTRA DEFENSE',defense:'DEFENSE',normal:'NORMAL',attack:'ATTACK',ultra_attack:'ULTRA ATTACK'};
const TACTIC_LABEL = {none:'No tactic',offside_trap:'Offside trap',rushing:'Rushing',counter:'Counter attack',possession:'Possession',long_ball:'Long ball',park_bus:'Park the bus'};
let styleShift = 0; // posun obranné linie podle stylu hry (normal 0, attack +6, ultra +11, defense -6, ultra -11)

let foulCount=0;
let cornerCount=0;
let goalKickLockActive=false, goalKickLockTeam='H', goalKickLockT=0; // vapno je zamcene pro souperе pri odkopu od branky (viz awardGoalKick/updateBall)

// -- LIVESPORT-STYLE POLOCASOVA/POZAPASOVA STATISTIKA (2026-08-27) --
// Sbirane od vykopu, per-tym (H/A). Zdroj pravdy jen na HOSTOVI (nebo v lokalnim zapase) --
// guest v online PvP nikdy tyhle funkce nevola (frame()'s guest vetev nikdy neprochazi
// doShoot/doPass/gkSaveSystem/awardCorner/startThrowIn), takze na guestovi zustavaji 0 a
// zobrazeny overlay pro nej cerpa staty z hostova PvpSnapshot.statsPayload (viz
// applyOnlineGuestFrame/renderMatchStatsOverlay nize).
let shotsH=0, shotsA=0;
// per-player match stats (Player of the Match): g goals, a assists, ps completed passes, sh shots, sv saves
const pst = (p:any) => (p.st || (p.st = { g:0, a:0, ps:0, sh:0, sv:0 }));
let _lastPasser:any = null; let _assistCand:any = null;
let savesH=0, savesA=0;
let throwInsH=0, throwInsA=0;
let cornersH=0, cornersA=0;
let passesH=0, passesA=0;
let pendingPassTeam=null; // tym, ktery prave odehral prihravku cekajici na doruceni

let homeTeamAvgOvr = 10;
let awayTeamAvgOvr = 10;

let opponentReactionDelay = 0;
let lastPossTeam = 'H';



// 2026-11-28 (fáze 4): detailní staty karty (1–50, neutrál 25) ovlivňují hru. Boti/staré karty bez statů = 25 (beze změny).
function pStat(p, key){ const s = p && p.data && p.data.stats; const v = s && s[key]; return (typeof v === 'number' && isFinite(v)) ? v : 25; }
function statSpeedScale(p){
  const pOvr = (p.overall === undefined || p.overall === null) ? 10 : p.overall;

  // Dynamický přepočet: myTeamOvr vs opponentTeamOvr
  const myTeamOvr  = p.team === 'H' ? homeTeamAvgOvr : awayTeamAvgOvr;
  const oppTeamOvr = p.team === 'H' ? awayTeamAvgOvr : homeTeamAvgOvr;

  // Rozdíl průměrného OVR obou týmů (kladný = náš tým je silnější)
  const ovrDifference = myTeamOvr - oppTeamOvr;

  // Individuální rozdíl hráče vs průměr soupeře
  const playerVsOpp = pOvr - oppTeamOvr;
  let bonus = playerVsOpp * 0.06; // +6 % na bod individuálního rozdílu (vyšší OVR = viditelně rychlejší)

  // Týmový bonus: čím větší dominance, tím rychlejší tým (oběma směry)
  bonus += ovrDifference * 0.02; // +2 % na bod týmového OVR rozdílu (4% celkem s individuálním)

  // Výsledný koeficient: 0.88 (slabší tým) – 1.0 (vyrovnaná síla) – max 1.30 (dominance)
  return clamp(1.0 + bonus, 0.8, 1.4) * clamp(1 + (pStat(p,'pace') - 25) * 0.0045, 0.9, 1.12);
}
function statAttackScale(attack, team){
  const val = (attack === undefined || attack === null) ? 10 : attack;
  const oppAvg = team === 'H' ? awayTeamAvgOvr : homeTeamAvgOvr;
  const diff = val - oppAvg;
  return clamp(1.0 + diff * 0.04, 0.7, 1.5); // 1 OVR = 4% rozdíl
}
function statDefenseScale(defense, team){
  const val = (defense === undefined || defense === null) ? 10 : defense;
  const oppAvg = team === 'H' ? awayTeamAvgOvr : homeTeamAvgOvr;
  const diff = val - oppAvg;
  return clamp(1.0 + diff * 0.04, 0.7, 1.5); // 1 OVR = 4% rozdíl
}

// ── UI: STADIONOVÝ BONUS BADGE (motivační ukazatel pod skóre panelem) ──────
// Nepočítá žádný nový bonus — jen ZOBRAZUJE efekt, který engine už reálně
// aplikuje hráčům přes statSpeedScale() (stejný, už ořezaný vzorec 1 OVR = 4 %
// individuálně + 2 % týmově, clamp 0.88–1.30). Badge tak vždy sedí se skutečným
// chováním hráčů na hřišti a nikdy se s ničím nezdvojí.
function updateOvrBonusBadge(){
  const el = document.getElementById('ovrBonusBadge');
  if(!el) return;
  const diff = homeTeamAvgOvr - awayTeamAvgOvr; // kladné = můj tým (H) silnější
  const leaderTeam = diff >= 0 ? 'H' : 'A';
  const leaderOvr = leaderTeam === 'H' ? homeTeamAvgOvr : awayTeamAvgOvr;
  const scale = statSpeedScale({ overall: leaderOvr, team: leaderTeam });
  const pct = Math.round((scale - 1) * 100);
  if(pct <= 0){ el.style.display = 'none'; return; }
  el.style.display = 'flex';
  el.className = 'ovr-bonus-badge ' + (leaderTeam === 'H' ? 'mine' : 'opp');
  el.textContent = leaderTeam === 'H'
    ? L('match.hud.stadiumBonus', { pct })
    : L('match.hud.opponentBonus', { pct });
}

// ── WORLD CUP OVR FAKTOR — lookup tabulka pohárových handicapů ──────────────
// ovrFactor > 0 = tenhle tým dominuje; ovrFactor < 0 = soupeř je lepší.
// Liga/Přáteláci: lineární 4 % za bod OVR, bez handicapů.
// World Cup: přísná tabulka — i papírově silnější hráč (H) čelí handicapu soupeře.
function getWCOvrFactor(team: string): number {
  const rawDiff = homeTeamAvgOvr - awayTeamAvgOvr; // kladné = user (H) silnější

  let homeFactor: number;
  if      (rawDiff >= 4)  homeFactor =  0.00;  // dominance ≥4 OVR → vyrovnaný zápas
  else if (rawDiff === 3) homeFactor = -0.02;  // user o 3 lepší → soupeř o 2 % lepší
  else if (rawDiff >= 1)  homeFactor = -0.04;  // user o 1–2 lepší → soupeř o 4 % lepší
  else if (rawDiff === 0) homeFactor = -0.06;  // vyrovnáno → soupeř o 6 % lepší
  else if (rawDiff === -1)homeFactor = -0.08;  // soupeř o 1 lepší → o 8 % lepší
  else /* rawDiff < -1 */ homeFactor = -0.08 - (Math.abs(rawDiff) - 1) * 0.02;
  // příklad: -2 OVR → -0.10, -3 OVR → -0.12, -5 OVR → -0.16 atd.

  homeFactor = clamp(homeFactor, -0.40, 0.80);
  // Pro soupeře (A) efekt invertujeme — oni ten bonus dostávají
  return team === 'H' ? homeFactor : -homeFactor;
}

function endMatch(){
  if(matchEnded) return;
  matchEnded=true;
  try{ hapticVibrate(); }catch(e){}
  try{ sfxWhistle(); }catch(e){}
  // Zastav veškerou hudbu — nejdřív nastav příznak zničení a odmaž callbacky
  _audioDestroyed = true;
  try{ if(_matchAudio){ _matchAudio.onended=null; } _fadeOutStop(_matchAudio, 1200); _matchAudio=null; }catch(e){}
  try{ if(_introAudio){ _introAudio.onended=null; } _fadeOutStop(_introAudio, 600); _introAudio=null; }catch(e){}
  stopLoop();
  window.removeEventListener('resize', onResize);
  elClock.textContent = isExtraTime ? "120'" : "90'";
  onComplete({ homeGoals: scoreH, awayGoals: scoreA, fouls: foulCount, corners: cornerCount,
    penaltyWinner: _penaltyWinner||undefined,
    homePenalties: _penaltyScore[0]||undefined,
    awayPenalties: _penaltyScore[1]||undefined,
    goalkeeperSaves: IS_GOALKEEPER_MINIGAME ? _gkMiniFinalSaves : undefined,
    goalkeeperShotsTotal: IS_GOALKEEPER_MINIGAME ? GK_MINIGAME_TOTAL_SHOTS : undefined,
    trainingSuccess: IS_TRAINING ? _trainingSuccess : undefined,
    trainingScore: IS_TRAINING_VSATTACK ? _trainingVsAttackScore : undefined });
  // ONLINE PvP (host-side only): ať síťová vrstva ví, že zápas skončil, a může to zapsat
  // do RTDB pro guesta (status:'ended' + výsledek) -- viz match-3d-view.tsx.
  if (config.online && config.online.isHost && config.online.onMatchEnd) {
    try {
      config.online.onMatchEnd({ homeGoals: scoreH, awayGoals: scoreA, fouls: foulCount, corners: cornerCount,
        penaltyWinner: _penaltyWinner||undefined,
        homePenalties: _penaltyScore[0]||undefined,
        awayPenalties: _penaltyScore[1]||undefined });
    } catch(e) {}
  }
  // Clean up any remaining Three.js elements to prevent memory leaks
  try {
    scene.children.forEach(child => {
      if (child instanceof THREE.Mesh) {
        if(child.geometry) child.geometry.dispose();
        if (child.material) {
          if (Array.isArray(child.material)) {
            child.material.forEach(material => material.dispose());
          } else {
            child.material.dispose();
          }
        }
      }
      scene.remove(child);
    });
    renderer.dispose();
    renderer.forceContextLoss?.();
    // Remove the DOM element
    if (renderer.domElement && renderer.domElement.parentNode) {
      renderer.domElement.parentNode.removeChild(renderer.domElement);
    }
  } catch(e) {}
}

// ============================================================
//  ZÁVĚREČNÁ FILMOVÁ TEČKA (2026-09-23) — final whistle: hromadné tleskání VŠECH hráčů
//  (clap.fbx, ve smyčce) + televizní přelétavý zoom kamery (4-5s), teprve PAK naskočí
//  Livesport pozápasové okno se statistikami/střelci (viz checkFullTime()/_nextPenaltyKicker()).
//  Zapadá do stejného vzoru jako filmový Goal Replay (replayActive) — vlastní frame()
//  větev na vrcholu hlavní smyčky, s plnou kontrolou nad kamerou/renderem, dokud neskončí.
// ============================================================
let isMatchEndCinematic = false;
let matchEndCinematicT = 0;
let _matchEndAfterCinematic: (() => void) | null = null;
const MATCH_END_CINEMATIC_DURATION = 4.6; // 4-5s dle zadání

function beginMatchEndCinematic(afterCinematic: () => void){
  if(isMatchEndCinematic) return; // pojistka proti dvojímu spuštění (viz oba call sites)
  isMatchEndCinematic = true;
  matchEndCinematicT = 0;
  _matchEndAfterCinematic = afterCinematic;
  try{ sfxWhistle(); }catch(e){} // finální hvizd rozhodčího přesně v okamžiku spuštění

  // 1) Okamžitě zastav pohyb všech hráčů i míče a vypni ovládání joysticku.
  controller = null; ballVel.set(0,0,0); ballGravScale=1; ballCurve=0;
  for(const p of players){ p.vel.set(0,0,0); }
  const ids=['btnThrough','btnPass','btnSprint','btnShoot','joyZone','miniMap','mmBar'];
  ids.forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display='none'; });
  aimArrow.visible=false; helpRing.visible=false;
  const nameLayerEl = document.getElementById('nameLayer');
  if(nameLayerEl) nameLayerEl.style.display='none';
  players.forEach(p=>{ if(p.staminaBarGroup) p.staminaBarGroup.visible=false; });

  // 2) Hromadné tleskání — VŠICHNI hráči na hřišti (obě sestavy včetně brankářů), ve smyčce.
  for(const p of players){ if(p.anim) p.anim.playBase('clap', { timeScale: 1 }); }
}

// Vola se KAZDY snimek z frame() MISTO bezne simulace, dokud isMatchEndCinematic===true.
// Plynulý oblouk + postupný zoom-out/vzestup směrem k reflektorům stadionu.
function updateMatchEndCinematic(dt: number){
  matchEndCinematicT += dt;
  const t = clamp(matchEndCinematicT / MATCH_END_CINEMATIC_DURATION, 0, 1);
  const ease = t<0.5 ? 2*t*t : 1-Math.pow(-2*t+2,2)/2; // easeInOutQuad

  const ang = THREE.MathUtils.lerp(-0.55, 0.65, ease);      // pomalý přelétavý oblouk
  const radius = THREE.MathUtils.lerp(70, 168, ease);       // postupný zoom-out
  const height = THREE.MathUtils.lerp(42, 132, ease);       // vzestup k reflektorům
  camera.position.set(Math.sin(ang)*radius, height, Math.cos(ang)*radius);
  camera.lookAt(0, THREE.MathUtils.lerp(3, 48, ease), 0);   // pohled se stáčí vzhůru k atmosféře stadionu

  for(const p of players){ if(p.anim) p.anim.update(dt); }  // udrž tleskací smyčku běžící
  renderer.render(scene,camera);

  if(matchEndCinematicT >= MATCH_END_CINEMATIC_DURATION){
    isMatchEndCinematic = false;
    const nameLayerEl = document.getElementById('nameLayer');
    if(nameLayerEl) nameLayerEl.style.display='';
    const cb = _matchEndAfterCinematic; _matchEndAfterCinematic = null;
    if(cb) cb(); // teprve TEĎ se otevře Livesport tabulka s konečnými statistikami/střelci
  }
}

// ── Play-off: prodloužení + penaltový rozstřel ─────────────────
const IS_PLAYOFF = !!(config.isPlayoff);
const IS_PENALTY_MINIGAME = !!(config.skipToPenalties); // samostatná minihra "Penalty" z menu
// ── Minihra "Brankář" (2026-09-23) — VŽDY spolu se skipToPenalties=true. Hráč hraje
// po celou dobu jen brankáře; _penaltyTeam se nikdy nepřepne na 'H'. Reuse 100 % stejné
// penaltové fyziky/kolize/kamery/UI jako standardní "Penalty" minihra a play-off rozstřel.
const IS_GOALKEEPER_MINIGAME = !!(config.goalkeeperMinigame);
const GK_MINIGAME_TOTAL_SHOTS = 5;
let _gkMiniFinalSaves = 0; // vyplní se v _nextPenaltyKicker() těsně před endMatch()
// ── Minihra "Trénink" (Skill Games, 2026-09-23) — viz project memory. Jedno ze 3 cvičení,
// vybrané volající vrstvou (screens/training.tsx) a poslané jako config.trainingMinigame.
// Všechny 3 varianty reuse-ují 100 % existující fyziky/AI/kolizí/kamery -- jen s dočasně
// zúženými homePlayers/awayPlayers/players poli (viz startTraining* funkce u endIntro()).
const TRAINING_MODE = (config as any).trainingMinigame as ('triangle'|'freekick'|'vsattack'|undefined);
const IS_TRAINING = !!TRAINING_MODE;
const IS_TRAINING_TRIANGLE = TRAINING_MODE === 'triangle';
const IS_TRAINING_FREEKICK = TRAINING_MODE === 'freekick';
const IS_TRAINING_VSATTACK = TRAINING_MODE === 'vsattack';
let _trainingSuccess = false;
let _trainingVsAttackScore = 0;
// 2026-09-26 (user request, "odstran nastup hracu v penaltach/treninku, pokud to neni
// zapas"): žádný z těchhle dvou režimů je skutečný zápas (nikdy se v nich nekope výkop —
// viz endIntro() níže, obě větve tam SKONČÍ dřív, než by k kickoffPositions('H') vůbec
// došlo), takže cinematický tunelový nástup + obletová kamera (viz introSetup/
// updateIntroCamera) pro ně dává smysl akorát jako zbytečné čekání navíc. Liga/Přátelák/
// Turnaje/World Cup/online PvP/výzva kamaráda SKIP_INTRO nikdy nemají true — tam nástup
// zůstává beze změny.
// 2026-11-27 (user request, upřesnění): nástup hráčů + řada + představení týmů ZŮSTÁVÁ u zápasů (ve řadě hráči stojí); přeskakuje se jen u minihry Penalty/Trénink.
const SKIP_INTRO = IS_PENALTY_MINIGAME || IS_TRAINING;
// ── ONLINE PENALTY PvP (2026-08-26) — viz project memory [[online_penalty_pvp]] pro
// plnou architekturu. HOST běží autoritativní fyziku (identickou se single-playerem),
// GUEST neběží žádnou -- jen zrcadlí snapshoty. Obojí false pro KAŽDÝ jiný zápas (Liga/
// Přátelák/Turnaje/WC/lokální kamarádský zápas/lokální minihra Penalty) -- config.online
// je tam vždy undefined, takže 100% beze změny chování.
const IS_PENALTY_ONLINE_HOST = !!(IS_PENALTY_MINIGAME && config.online && config.online.isHost === true);
const IS_PENALTY_ONLINE_GUEST = !!(IS_PENALTY_MINIGAME && config.online && config.online.isHost === false);
let isExtraTime = false;           // true = hrajeme 90–120'
let halfTimeShown = false;         // true jakmile se jednou zobrazilo polocasove okno (45')
let isStatsPaused = false;         // true = simulace je zamrzla kvuli polocasovemu/pozapasovemu Livesport oknu
let isHalftimeWindowActive = false; // true VYHRADNE mezi checkHalfTime()<->resumeFromHalfTime() (odlisuje polocas od pozapasoveho okna, ktere taky nastavuje isStatsPaused)
// ── ONLINE PvP (Livesport poločas, 2026-08-28): musí kliknout OBA hráči ──────────────
let onlineHalftimeSelfReady = false;   // tohle zařízení už kliklo na [Pokračovat v zápase]
let onlineHalftimePeerReady = false;   // druhá strana (přes RTDB) už taky kliklo
let onlineHalftimeSelfReadyAt = 0;     // engine `time` kdy self ready nastalo -- pro bezpečnostní timeout
const ONLINE_HALFTIME_SAFETY_TIMEOUT = 30; // s -- kdyby soupeř úplně zmizel, poločas se nezasekne navždy
let lastHalftimeStatsOpts = null; // viz renderMatchStatsOverlay/onStatsContinueClick -- zachovává správný sh/sa/stats/scorersOverride napříč re-rendery
let isPenaltyShootout = false;
let _penaltyWinner: 'H'|'A'|null = null;
let _penaltyScore = [0,0];         // [H proměněné, A proměněné]
let _penaltyRound = 0;             // 0–4 (5 sérií)
let _penaltyPhase: 'walk'|'user_aim'|'ai_shot'|'result'|'done' = 'walk';
let _penaltyPhaseT = 0;
let _penaltyTeam: 'H'|'A' = 'H';  // kdo teď kope
let _penaltyShooter: any = null;
let _penaltyWaitT = 0;
// UI element pro penalty overlay
let _penaltyOverlayEl: HTMLElement|null = null;
// Swipe-to-shoot state
let _penResults: {team:'H'|'A', scored:boolean}[] = [];
let _penSwipeStartX=0, _penSwipeStartY=0, _penSwipeStartT=0, _penSwipeActive=false;
let _penGKSwipeDir=0;   // 0=undecided, -1=left, +1=right
let _penUserFired=false;
// Smooth penalty camera
let _penCamX=0, _penCamY=30, _penCamZ=40;
let _penCamLookX=0, _penCamLookY=0, _penCamLookZ=0;
// GK lateral offset (z-axis, range -2.5 to +2.5)
let _penGKZ = 0;
// Fyzikální detekce penalty výsledku
let _penBallFlight = false;   // míč je ve vzduchu, čekáme na výsledek
let _penBallShotBy: 'H'|'A' = 'H';
let _penDecided = false;      // výsledek již zaznamenán (brání duplicitě)
let _penAimTZ = 0;            // zamíření střely (z)
let _penAimH = 0;             // zamíření střely (y)
let _penAwayGKDiveZ = 0;      // kam away GK skočil
let _penGKIntendedJump = 0;   // uložený směr skoku home GK (nastaven swipem, aktivován při střele)
// Zvětšené rozměry brány pro penalty (přesnější detekce, hráč to vidí realističtěji)
let PEN_GMZ = 0, PEN_GOAL_H = 0; // nastaví se až po inicializaci konstant

// ── ONLINE PENALTY PvP (host-side): poslední přijatý vstup od guesta (viz
// sendRemotePenaltyInput ve veřejném API a hooks/use-online-penalty-pvp.tsx). Guest je v
// KAŽDÉM kole buď střelec (tým A), nebo brankář (brání away bránu proti kopu týmu H) --
// oba stavy se nulují na začátku každého kola v _selectPenaltyShooter().
let _penOnlineRemoteShotAim: {dx:number,dy:number,speed:number} | null = null;
let _penOnlineRemoteShotSeqSeen = -1;
let _penOnlineRemoteDiveDir: -1|0|1 = 0;
let _penOnlineRemoteDiveSeqSeen = -1;
// ── ONLINE PENALTY PvP (host-side): throttled + event-style publikace stavu rozstřelu.
let _penOnlineSnapSeq = 0;
let _penOnlineSnapAccum = 0;
const PEN_ONLINE_SNAPSHOT_DT = 1/20; // hustší než běžný zápas (~15Hz) -- let trvá jen ~0.3s
let _penOnlinePopupSeq = 0;
let _penOnlineLastPopup: {scored:boolean, overhit:boolean, popupSeq:number} | null = null;
// ── ONLINE PENALTY PvP (guest-side): TRUE místo isPenaltyShootout -- žádná lokální
// fyzika/AI/kolize se u guesta nikdy nespustí (viz frame() routing níže a
// applyOnlinePenaltyGuestFrame()). Guest mutuje _penaltyTeam/_penaltyPhase/_penaltyScore/
// _penResults/_penGKZ/_penAwayGKDiveZ atd. PŘÍMO z přijatého snapshotu, aby mohl beze
// změny reuse-ovat stejné vizuální funkce (updatePenaltyCamera, _updatePenaltyDots...)
// jako hostova lokální simulace.
let isPenaltyShootoutGuestView = false;
let _penGuestSnapshotRef: any = null; // poslední PenaltyPvpSnapshot přijatý od hosta, viz applyRemotePenaltySnapshot
let _penGuestShotSentSeq = 0;
let _penGuestDiveSentSeq = 0;


function _showPenaltyOverlay(){
  if(_penaltyOverlayEl) return;
  const el = document.createElement('div');
  el.id='penaltyOverlay';
  el.style.cssText='position:absolute;top:0;left:0;right:0;z-index:900;font-family:Teko,sans-serif;';
  el.innerHTML=`
    <div style="background:linear-gradient(rgba(0,0,0,.82),transparent);padding:6px 12px 16px;">
      <div id="penaltyDots" style="display:flex;justify-content:center;align-items:center;gap:12px;margin-bottom:4px;">
        <div id="penDotH" style="display:flex;gap:4px;align-items:center;"></div>
        <div style="color:#fff;font-size:2.1vh;font-weight:900;letter-spacing:2px;text-shadow:0 2px 8px #000;">${L('match.hud.penaltyShootoutExcl')}</div>
        <div id="penDotA" style="display:flex;gap:4px;align-items:center;"></div>
      </div>
      <div id="penaltyStatus" style="color:#fff;font-size:1.6vh;text-align:center;text-shadow:0 2px 8px #000;letter-spacing:1px;"></div>
    </div>
    <!-- GK šipky: spodní rohy — levý palec doleva, pravý palec doprava -->
    <div id="penGKArrowL" style="display:none;position:fixed;bottom:4vh;left:5vw;z-index:1500;pointer-events:auto;">
      <div id="penArrowL" style="width:80px;height:80px;background:rgba(0,100,220,0.5);border:3px solid rgba(140,200,255,0.95);border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:white;cursor:pointer;user-select:none;box-shadow:0 0 18px rgba(0,120,255,0.6);touch-action:none;-webkit-tap-highlight-color:transparent;">
        <span style="font-size:36px;line-height:1;text-shadow:0 2px 10px #000;">◀</span>
        <span style="font-size:10px;font-weight:700;letter-spacing:1px;opacity:.9;text-shadow:0 1px 4px #000;">${L('match.hud.gkLeft')}</span>
      </div>
    </div>
    <div id="penGKArrowR" style="display:none;position:fixed;bottom:4vh;right:5vw;z-index:1500;pointer-events:auto;">
      <div id="penArrowR" style="width:80px;height:80px;background:rgba(0,100,220,0.5);border:3px solid rgba(140,200,255,0.95);border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:white;cursor:pointer;user-select:none;box-shadow:0 0 18px rgba(0,120,255,0.6);touch-action:none;-webkit-tap-highlight-color:transparent;">
        <span style="font-size:36px;line-height:1;text-shadow:0 2px 10px #000;">▶</span>
        <span style="font-size:10px;font-weight:700;letter-spacing:1px;opacity:.9;text-shadow:0 1px 4px #000;">${L('match.hud.gkRight')}</span>
      </div>
    </div>
    <div id="penSwipeHint" style="display:none;position:absolute;bottom:16vh;left:0;right:0;text-align:center;pointer-events:none;">
      <div style="color:rgba(255,255,255,.85);font-size:2vh;letter-spacing:2px;text-shadow:0 2px 12px #000;animation:penHintPulse 1s ease-in-out infinite;">${L('match.hud.swipeToShootHint')}</div>
    </div>`;
  document.getElementById('wrap')?.appendChild(el);
  _penaltyOverlayEl = el;
  // GK arrow buttons
  // Šipky: stopImmediatePropagation zabrání i window capture listeneru
  const _bindArrow = (id:string, dir:number) => {
    const el = document.getElementById(id);
    if(!el) return;
    // Registrujeme na WRAPPER i na vnitřní kruh
    const handler = (e:Event)=>{
      e.stopImmediatePropagation(); e.stopPropagation(); e.preventDefault();
      if(isPenaltyShootoutGuestView){
        // ONLINE PENALTY (guest): žádná lokální fyzika -- pošli zvolený směr hostovi.
        guestSendPenaltyDive(dir as -1|1);
        _penFlashArrow(id);
        return;
      }
      _penGKSwipeDir=dir; _penFlashArrow(id); _penMoveGK(dir);
    };
    el.addEventListener('pointerdown', handler);
    el.querySelector('div')?.addEventListener('pointerdown', handler);
  };
  _bindArrow('penGKArrowL', -1);
  _bindArrow('penGKArrowR', 1);
  _updatePenaltyDots();
}
function _penFlashArrow(id:string){
  const wrapper=document.getElementById(id);
  const circle=(wrapper?.querySelector('div') as HTMLElement) || wrapper;
  if(!circle) return;
  circle.style.background='rgba(0,180,255,0.85)'; circle.style.transform='scale(1.2)';
  setTimeout(()=>{ circle.style.background='rgba(0,100,220,0.5)'; circle.style.transform='scale(1)'; },220);
}

// ── Velký výsledkový popup "GÓL!" / "CHYCENO!" / "MINUTÍ!" ─────────────────
let _penPopupEl:HTMLElement|null=null;
function _showPenaltyResultPopup(scored:boolean, isOverhit:boolean){
  if(_penPopupEl) _penPopupEl.remove();
  const el=document.createElement('div');
  el.style.cssText='position:absolute;top:30%;left:0;right:0;text-align:center;z-index:1800;pointer-events:none;font-family:Teko,sans-serif;animation:penPopIn 0.25s ease-out;';
  const txt = isOverhit ? L('match.hud.missed') : scored ? `⚽ ${L('match.penalty.goal')}` : L('match.hud.saved');
  const col = scored ? '#2ecc71' : isOverhit ? '#f1c40f' : '#e74c3c';
  el.innerHTML=`<div style="display:inline-block;font-size:10vw;font-weight:900;color:${col};text-shadow:0 4px 24px rgba(0,0,0,.8),0 0 30px ${col};letter-spacing:4px;padding:8px 28px;background:rgba(0,0,0,.55);border-radius:12px;">${txt}</div>`;
  document.getElementById('wrap')?.appendChild(el);
  _penPopupEl=el;
  setTimeout(()=>{ el.remove(); if(_penPopupEl===el) _penPopupEl=null; },1500);
}

// ── Plynulý posun brankářky (šipky) ─────────────────────────────────────────
function _penMoveGK(dir:number){
  _penGKZ = Math.max(-2.5, Math.min(2.5, _penGKZ + dir*0.85));
  const homeGK = homePlayers.find(p=>p.isGK)||homePlayers[0];
  if(homeGK){
    homeGK.pos.z = _penGKZ;
    if(homeGK.mesh) homeGK.mesh.position.z = _penGKZ;
  }
}
// ── Tygří skok brankářky — POUZE uloží záměr (skok nastane při střele AI) ──
function _penTriggerGKDive(dir:number){
  // Swipe = ulož záměr skoku, NESPOUŠTĚJ okamžitě
  _penGKIntendedJump = dir;
  // Vizuální potvrzení: mírný naznačovací náklon těla
  const homeGK = homePlayers.find(p=>p.isGK)||homePlayers[0];
  if(homeGK && homeGK.mesh) homeGK.mesh.rotation.z += dir * 0.25;
}

// ── Zaznamenání výsledku penalty a zobrazení popup ──────────────────────────
function _recordPenResult(team:'H'|'A', scored:boolean, isOverhit:boolean){
  if(_penDecided) return; // brání dvojímu volání
  _penDecided = true;
  _penBallFlight = false;
  _penResults.push({team, scored});
  if(scored){
    if(team==='H') _penaltyScore[0]++; else _penaltyScore[1]++;
    sfxCheer(); try{playGoalHorn();}catch(e){}
  }
  _updatePenaltyDots();
  _showPenaltyResultPopup(scored, isOverhit);
  const whoStr = team==='H'?L('match.hud.yourTeam'):L('match.hud.opponent');
  const resStr = isOverhit?L('match.hud.missed'):(scored?`⚽ ${L('match.penalty.goal')}`:L('match.hud.savedOrOut'));
  _updatePenaltyOverlay(`${whoStr}  ${resStr}  |  H ${_penaltyScore[0]} : ${_penaltyScore[1]} A`);
  // Záměr GK skoku je spotřebován
  _penGKIntendedJump = 0;
  // ONLINE PENALTY PvP (host-side): pošli výsledek OKAMŽITĚ -- guest si podle
  // popupSeq/popup spustí STEJNÝ "GÓL!"/"CHYCENO!"/"MINUTÍ!" popup ve stejný moment.
  if(IS_PENALTY_ONLINE_HOST){
    _penOnlinePopupSeq++;
    _penOnlineLastPopup = { scored, overhit: isOverhit, popupSeq: _penOnlinePopupSeq };
    _publishPenaltyOnlineSnapshot();
  }
}
function _updatePenaltyOverlay(text:string){
  const el = document.getElementById('penaltyStatus');
  if(el) el.textContent=text;
}
function _hidePenaltyOverlay(){
  _penaltyOverlayEl?.remove(); _penaltyOverlayEl=null;
  window.removeEventListener('pointerdown', _onPenPointerDown);
  window.removeEventListener('pointerup',   _onPenPointerUp);
}
function _updatePenaltyDots(){
  const hDiv=document.getElementById('penDotH'), aDiv=document.getElementById('penDotA');
  if(!hDiv||!aDiv) return;
  const hRes=_penResults.filter(r=>r.team==='H'), aRes=_penResults.filter(r=>r.team==='A');
  const maxDots=Math.max(5, Math.max(hRes.length,aRes.length));
  const dotHtml=(results:any[],max:number)=>{
    let s='';
    for(let i=0;i<max;i++){
      if(i<results.length){
        const c=results[i].scored?'#2ecc71':'#e74c3c';
        const sym=results[i].scored?'✓':'✗';
        s+=`<div style="width:22px;height:22px;border-radius:50%;background:${c};border:2px solid white;display:flex;align-items:center;justify-content:center;color:white;font-size:12px;font-weight:900;">${sym}</div>`;
      } else {
        s+=`<div style="width:22px;height:22px;border-radius:50%;background:transparent;border:2px solid rgba(255,255,255,0.35);"></div>`;
      }
    }
    return s;
  };
  hDiv.innerHTML=dotHtml(hRes,maxDots);
  aDiv.innerHTML=dotHtml(aRes,maxDots);
}
// ── Swipe event handlers ───────────────────────────────────────────────────
function _onPenPointerDown(e:PointerEvent){
  if(!isPenaltyShootout && !isPenaltyShootoutGuestView) return;
  // Ignoruj kliknutí na GK šipky (mají vlastní handler)
  const tgt = e.target as HTMLElement;
  if(tgt?.closest?.('#penGKArrowL,#penGKArrowR')) return;
  _penSwipeStartX=e.clientX; _penSwipeStartY=e.clientY;
  _penSwipeStartT=performance.now(); _penSwipeActive=true;
}
function _onPenPointerUp(e:PointerEvent){
  if((!isPenaltyShootout && !isPenaltyShootoutGuestView)||!_penSwipeActive) return;
  _penSwipeActive=false;
  const tgt = e.target as HTMLElement;
  if(tgt?.closest?.('#penGKArrowL,#penGKArrowR')) return;
  const dx=e.clientX-_penSwipeStartX, dy=e.clientY-_penSwipeStartY;
  const elapsed=(performance.now()-_penSwipeStartT)/1000;
  const dist=Math.hypot(dx,dy);
  const speed=dist/Math.max(elapsed,0.04);

  if(isPenaltyShootoutGuestView){
    // ONLINE PENALTY (guest): role je OBRÁCENÁ oproti lokálnímu hráči -- guest kope, když
    // je na tahu tým A (guest), brání (skáče), když je na tahu tým H (host). Nikdy
    // nevolá _firePenaltyShot/_penTriggerGKDive lokálně -- jen pošle vstup hostovi,
    // viz [[online_penalty_pvp]].
    if(_penaltyTeam==='A' && !_penUserFired && dist>=18){
      _penUserFired=true;
      guestSendPenaltyShot(dx,dy,speed);
    } else if(_penaltyTeam==='H' && Math.abs(dx)>=18){
      const dir = dx>0?1:-1;
      guestSendPenaltyDive(dir as -1|1);
      _penFlashArrow(dx>0?'penGKArrowR':'penGKArrowL');
    }
    return;
  }

  if(_penaltyPhase==='user_aim' && !_penUserFired && dist>=18){
    _penUserFired=true;
    _firePenaltyShot(_penaltyShooter,'H',dx,dy,speed);
  } else if(_penaltyPhase==='ai_shot' && Math.abs(dx)>=18){
    // Swipe = uloží ZÁMĚR skoku — skok nastane přesně v moment střely AI
    const dir = dx>0?1:-1;
    _penGKSwipeDir=dir;
    _penTriggerGKDive(dir); // uloží záměr + jemný preview náklon
    _penFlashArrow(dx>0?'penGKArrowR':'penGKArrowL');
  }
}

function startPenaltyShootout(){
  isPenaltyShootout=true; _penaltyRound=0; _penaltyScore=[0,0];
  // Minihra "Brankář": hráč nikdy nestřílí -- první (a každé další) kolo patří rovnou
  // AI/týmu A, na rozdíl od standardního rozstřelu, kde vždy začíná tým H.
  _penaltyTeam=IS_GOALKEEPER_MINIGAME?'A':'H'; _penaltyPhase='walk'; _penaltyPhaseT=0;
  _penaltyWinner=null; _penResults=[];
  _penUserFired=false; _penGKSwipeDir=0; _penSwipeActive=false;
  sfxWhistle();
  // Outfield hráči stojí v řadě na středu
  [...homePlayers,...awayPlayers].forEach((p,i)=>{
    if(p.isGK) return;
    const side = p.team==='H' ? -1 : 1;
    const idx = homePlayers.concat(awayPlayers).filter(x=>!x.isGK).indexOf(p);
    p.pos.set(side*8 + (Math.floor(idx/11))*1.5, 0, (idx%11 - 5)*2.2);
    p.vel.set(0,0,0);
    if(p.lArm){ p.lArm.rotation.x=-0.2; p.lArm.rotation.z=0.6; }
    if(p.rArm){ p.rArm.rotation.x=-0.2; p.rArm.rotation.z=-0.6; }
  });
  // Oba brankáři na svou bránu
  const awayGK=awayPlayers.find(p=>p.isGK)||awayPlayers[0];
  if(awayGK){ awayGK.pos.set(HX-0.5,0,0); awayGK.vel.set(0,0,0); awayGK.face.set(-1,0,0); }
  const homeGK=homePlayers.find(p=>p.isGK)||homePlayers[0];
  if(homeGK){ homeGK.pos.set(-HX+0.5,0,0); homeGK.vel.set(0,0,0); homeGK.face.set(1,0,0); }
  // Inicializace smooth kamery
  _penCamX=camera.position.x; _penCamY=camera.position.y; _penCamZ=camera.position.z;
  _penCamLookX=0; _penCamLookY=0; _penCamLookZ=0;
  // Schovej veškeré herní UI
  const ids=['btnThrough','btnPass','btnSprint','btnShoot','joyZone','miniMap','mmBar'];
  ids.forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display='none'; });
  // Signalizuj React vrstvě (schování Sprint tlačítka)
  document.getElementById('wrap')?.setAttribute('data-penalty','1');
  // Schovej reklamní bannery za oběma bránami — čistý výhled pro penalty
  _goalBoardMeshes.forEach(m=>{ m.visible=false; });
  // Vyměň normální brány za SKUTEČNĚ zvětšené penaltové (vizuál = kolizní zóna)
  goalHome.grp.visible = false; goalAway.grp.visible = false;
  goalHomePen.grp.visible = true; goalAwayPen.grp.visible = true;
  // Ukryj VŠECHNY home outfield hráče pod zem — zůstanou tam po celý rozstřel
  homePlayers.forEach(p=>{ if(!p.isGK && p.mesh){ p.mesh.visible=false; p.mesh.position.y=-999; p.pos.y=-999; } });
  _penGKZ = 0;
  _showPenaltyOverlay();
  // Registrace swipe handlerů
  window.addEventListener('pointerdown', _onPenPointerDown);
  window.addEventListener('pointerup',   _onPenPointerUp);
  _selectPenaltyShooter();
}

// Minihra "Brankář": obtížnost 0 (první rána) .. 1 (poslední z GK_MINIGAME_TOTAL_SHOTS) --
// řídí jen rychlost střely AI a reakční čas před ní (viz _firePenaltyShot/_selectPenaltyShooter
// níže); šance na vyložené minutí (10-15 %) se s obtížností NEMĚNÍ, jak chtěl uživatel.
function _gkMiniDifficultyT(){
  if(!IS_GOALKEEPER_MINIGAME) return 0;
  const aKicks = _penResults.filter(r=>r.team==='A').length;
  return Math.max(0, Math.min(1, aKicks / Math.max(1, GK_MINIGAME_TOTAL_SHOTS - 1)));
}

function _selectPenaltyShooter(){
  const arr = _penaltyTeam==='H'?homePlayers:awayPlayers;
  const outfield = arr.filter(p=>!p.isGK);
  const teamKicks = _penResults.filter(r=>r.team===_penaltyTeam).length;
  const idx = teamKicks % Math.max(outfield.length,1);
  _penaltyShooter = outfield[idx]||outfield[0];
  _penUserFired=false; _penGKSwipeDir=0; _penSwipeActive=false; _penGKZ=0;
  _penBallFlight=false; _penDecided=false; _penGKIntendedJump=0; _penAwayGKDiveZ=0;
  // ONLINE PENALTY PvP (host-side): nové kolo -- vynuluj minulé kolo přijatý vstup
  // guesta, ať se náhodou "nepřenese" do kola, kde by neměl smysl.
  if(IS_PENALTY_ONLINE_HOST){
    _penOnlineRemoteShotAim=null;
    _penOnlineRemoteDiveDir=0;
  }
  // Vrát home GK na střed brány
  const _hgk=homePlayers.find(p=>p.isGK)||homePlayers[0];
  if(_hgk){ _hgk.pos.z=0; if(_hgk.mesh){ _hgk.mesh.position.z=0; _hgk.mesh.rotation.z=0; } _hgk.diveT=0; }

  if(_penaltyShooter){
    if(_penaltyTeam==='H'){
      // H střílí k +x — rovnou na puntík (žádná chůze)
      _penaltyShooter.pos.set(HX-PEN_SPOT, -999, 0);  // teleport pod zem
      _penaltyShooter.face.set(1,0,0);
      ballPos.set(HX-PEN_SPOT, BALL_R, 0);
      // Schovat mesh ihned (p.mesh = built.group; p.group neexistuje!)
      if(_penaltyShooter.mesh){
        _penaltyShooter.mesh.visible = false;
        _penaltyShooter.mesh.position.set(HX-PEN_SPOT, -999, 0);
      }
      // Away GK na svou bránu
      const awayGK=awayPlayers.find(p=>p.isGK)||awayPlayers[0];
      if(awayGK){ awayGK.pos.set(HX-0.5,0,0); awayGK.vel.set(0,0,0); awayGK.face.set(-1,0,0); awayGK.diveT=0; awayGK.diveZ=0; awayGK.diveTilt=0; }
    } else {
      // A střílí k -x — rovnou na puntík
      _penaltyShooter.pos.set(-(HX-PEN_SPOT),0,0);
      _penaltyShooter.face.set(-1,0,0);
      ballPos.set(-(HX-PEN_SPOT),BALL_R,0);
      // OPRAVA (2026-08-27, offline AI rozstřel): vykresli 3D model soupeřova
      // střelce na puntíku. Bez tohohle byl na hřišti "neviditelný duch" — .pos
      // se nastavil správně, ale .mesh (skutečný 3D model) se NIKDY nepřesunul,
      // protože updatePlayersPhysics() (jediné místo v enginu, které jinak dělá
      // `mesh.position.set(pos.x,0,pos.z)` + `mesh.visible=true` pro všechny
      // hráče) se během celého rozstřelu vůbec nevolá (viz frame()'s dedikovaný
      // isPenaltyShootout blok — volá jen updatePenaltyShootout/updatePlayerAnimations/
      // _penaltyVisualOverrides). H-větev výše svého střelce záměrně SCHOVÁVÁ (kamera
      // je u uživatele prakticky z první osoby), ale A-větev (AI soupeř) ho naopak
      // musí zviditelnit — to tu chybělo úplně.
      if(_penaltyShooter.mesh){
        _penaltyShooter.mesh.visible = true;
        _penaltyShooter.mesh.position.set(-(HX-PEN_SPOT), 0, 0);
        _penaltyShooter.mesh.rotation.y = Math.atan2(_penaltyShooter.face.x, _penaltyShooter.face.z);
      }
      // Home GK na svou bránu
      const homeGK=homePlayers.find(p=>p.isGK)||homePlayers[0];
      if(homeGK){ homeGK.pos.set(-HX+0.5,0,0); homeGK.vel.set(0,0,0); homeGK.face.set(1,0,0); homeGK.diveT=0; homeGK.diveZ=0; homeGK.diveTilt=0; }
    }
    _penaltyShooter.vel.set(0,0,0);
  }
  // Přeskočíme walk fázi — rovnou mířit / čekat na střelu AI
  _penaltyPhase=(_penaltyTeam==='H')?'user_aim':'ai_shot';
  // 2s zámek pro AI — dost času stisknout šipku brankáře
  _penaltyPhaseT=0;
  if(_penaltyTeam==='H'){
    _penaltyWaitT=0;
  } else if(IS_GOALKEEPER_MINIGAME){
    // Minihra "Brankář": reakční čas se s každou další ranou zkracuje (2.0-2.8s na první
    // -> 0.9-1.5s na poslední), takže hra je "postupně rychlejší a těžší", jak chtěl uživatel.
    const _t = _gkMiniDifficultyT();
    _penaltyWaitT = (2.0 - _t*1.1) + Math.random()*(0.8 - _t*0.2);
  } else {
    _penaltyWaitT = 2.0+Math.random()*0.8;
  }
  ballVel.set(0,0,0); controller=null;

  const seriesNum = IS_GOALKEEPER_MINIGAME ? (_penResults.length+1) : (Math.floor((_penResults.length)/2)+1);
  _updatePenaltyOverlay(`${L('match.hud.penaltyShootoutExcl')} | H ${_penaltyScore[0]} : ${_penaltyScore[1]} A  |  ${_penaltyTeam==='H'?L('match.hud.yourPlayerKicksNow'):L('match.hud.opponentKicksNow')}  ${L('match.hud.series')} ${seriesNum}/5`);

  // Zobraz hned správné UI
  const _aL=document.getElementById('penGKArrowL'), _aR=document.getElementById('penGKArrowR');
  const hintEl=document.getElementById('penSwipeHint');
  const showArrows=_penaltyTeam==='A';
  if(_aL) _aL.style.display=showArrows?'block':'none';
  if(_aR) _aR.style.display=showArrows?'block':'none';
  if(hintEl) hintEl.style.display=showArrows?'none':'block';
  // ONLINE PENALTY PvP (host-side): oznam nové kolo guestovi OKAMŽITĚ (mimo throttle),
  // ať guestovo UI (šipky/swipe hint) přepne bez zpoždění -- viz applyOnlinePenaltyGuestFrame.
  if(IS_PENALTY_ONLINE_HOST) _publishPenaltyOnlineSnapshot();
}

function updatePenaltyShootout(dt:number){
  if(!isPenaltyShootout||!_penaltyShooter) return;
  _penaltyPhaseT+=dt;
  const p=_penaltyShooter;

  // Walk fáze odstraněna — střelec stojí rovnou na puntíku od začátku

  if(_penaltyPhase==='user_aim'){
    // Čeká na swipe od uživatele
    if(p.body) p.body.rotation.x=0.15;
    if(p.rLeg) p.rLeg.rotation.x=Math.sin(_penaltyPhaseT*2.5)*0.18;
    // Fallback: SHOOT button / mezerník = střela doprostřed
    if(!_penUserFired && (input.action||keys['Space'])){
      _penUserFired=true;
      _firePenaltyShot(p,'H',0,-50,400);
    }
    return;
  }

  if(_penaltyPhase==='ai_shot'){
    // AI čeká pak střílí; uživatel mezitím nastavuje brankáře
    if(p.body) p.body.rotation.x=0.15;
    if(p.rLeg) p.rLeg.rotation.x=Math.sin(_penaltyPhaseT*2)*0.12;
    if(IS_PENALTY_ONLINE_HOST){
      // ONLINE: žádný RNG časovač -- čekáme na SKUTEČNÝ vstup guesta (tým A), viz
      // sendRemotePenaltyInput()/[[online_penalty_pvp]]. Domácí brankář mezitím může
      // (ale nemusí) skočit lokálně přes existující šipky (_penGKIntendedJump beze změny).
      if(_penOnlineRemoteShotAim){
        const aim=_penOnlineRemoteShotAim; _penOnlineRemoteShotAim=null;
        _firePenaltyShot(p,'A',aim.dx,aim.dy,aim.speed);
      }
      return;
    }
    _penaltyWaitT-=dt;
    if(_penaltyWaitT<=0){
      _firePenaltyShot(p,'A',0,0,0);
    }
    return;
  }

  if(_penaltyPhase==='result'){
    if(_penaltyPhaseT>2.5){ _nextPenaltyKicker(); }
    return;
  }
}

function _firePenaltyShot(shooter:any, team:'H'|'A', swipeDX:number=0, swipeDY:number=0, swipeSpeed:number=400){
  _penaltyPhase='result'; _penaltyPhaseT=0;
  input.action=false;
  const atkStat = shooter.attack||70;
  const isHome=(team==='H');
  const goalX = isHome ? HX : -HX;

  // ── Zaměření střely ─────────────────────────────────────────────────────
  // Kamera je na puntíku (HX-PEN_SPOT-2.5) a kouká na (HX, 0.9, 0).
  // Vzdálenost kamera → brána = PEN_SPOT + 2.5 = 13.5 m.
  // FOV = 45°  → half_visible_width ≈ 13.5 * tan(22.5°) ≈ 5.59 m
  // Mapování: swipe přes celou šířku obrazovky = 2×5.59 m v rovině brány.
  // Goal šířka = 2×GMZ = 7.32 m → přirozená citlivost cca 65 % šířky pro krajní tyč.
  const CAM_DIST_TO_GOAL = PEN_SPOT + 2.5;
  const HALF_VIS_W = CAM_DIST_TO_GOAL * Math.tan(22.5 * Math.PI / 180); // ≈ 5.59 m
  const HALF_VIS_H = HALF_VIS_W / Math.max(window.innerWidth / Math.max(window.innerHeight, 1), 1);

  let tz:number, isOverhit=false, aimY:number;
  // ONLINE PENALTY PvP: když guest kope (tým A), použij STEJNOU "lidskou" mapovací
  // matematiku jako pro tým H místo RNG AI větve -- swipeDX/DY/swipeSpeed jsou tu
  // guestovo SKUTEČNÉ zaměření, přijaté přes sendRemotePenaltyInput() (viz volání
  // _firePenaltyShot(p,'A', aim.dx, aim.dy, aim.speed) v updatePenaltyShootout() výše).
  const useHumanAim = isHome || (team==='A' && IS_PENALTY_ONLINE_HOST);
  if(useHumanAim){
    // Horizontální swipe → z-souřadnice v bráně (přesné lineární mapování)
    const rawZ = (swipeDX / Math.max(window.innerWidth, 1)) * HALF_VIS_W * 2;
    // Accuracy noise: vyšší útok = přesnější zamíření
    const accuracy = Math.min(1, atkStat / 100);
    const noise = (1 - accuracy) * PEN_GMZ * 0.35 * (Math.random() * 2 - 1);
    tz = Math.max(-PEN_GMZ * 0.92, Math.min(PEN_GMZ * 0.92, rawZ + noise));
    // Vertikální swipe nahoru → vyšší střela; normalizováno výškou obrazovky
    const upRatio = -swipeDY / Math.max(window.innerHeight, 1);
    aimY = 0.55 + upRatio * HALF_VIS_H * 2.2; // kamera je 1.2m, brána sahá do 2.44m
    // Síla swipu → energie střely; příliš rychle = přestřel nad břevno
    const normSpeed = 300;
    const powerRatio = swipeSpeed / normSpeed;
    isOverhit = powerRatio > 2.8;
    if(isOverhit) aimY = PEN_GOAL_H + 1.2; // viditelně nad
  } else {
    // AI: náhodný cíl PO CELÉ (zvětšené) bráně + explicitní šance na minutí.
    // OPRAVA (2026-08-27, offline AI penalty rozstřel): dřív AI mířila jen do
    // úzkého pásu kolem středu (gkBias + jediný random() faktor omezený na
    // zlomek PEN_GMZ), takže nikdy vědomě netrefila roh/šibenici a nikdy
    // vědomě netrefila mimo bránu -- "výsledek" byl čistě náhodná vedlejší
    // vlastnost, ne řízené chování. Teď: 10-15 % šance na vyložené minutí
    // (mimo tyč NEBO nad břevno, cca půl napůl) a jinak rovnoměrně náhodný
    // cíl přes celou šířku (tyč-tyč) i výšku (země-břevno, včetně šibenic).
    const missChance = 0.14 + Math.random() * 0.06; // 14-20 %
    if(Math.random() < missChance){
      if(Math.random() < 0.5){
        // Mimo tyč -- kousek vedle levé nebo pravé tyče
        const side = Math.random() < 0.5 ? -1 : 1;
        tz = side * (PEN_GMZ * (1.05 + Math.random() * 0.22));
        aimY = 0.3 + Math.random() * (PEN_GOAL_H * 0.85);
      } else {
        // Nad břevno
        tz = (Math.random() * 2 - 1) * PEN_GMZ * 0.9;
        aimY = PEN_GOAL_H + 0.6 + Math.random() * 1.2;
        isOverhit = true; // vynutí trajektorii jasně nad břevno (viz shotH níže)
      }
    } else {
      // Trefa v rámci brány -- plná šířka i výška, včetně rohů/šibenic
      tz = (Math.random() * 2 - 1) * PEN_GMZ * 0.86;
      aimY = 0.15 + Math.random() * (PEN_GOAL_H * 0.85 - 0.15);
    }
  }

  // ── Výška střely ─────────────────────────────────────────────────────────
  const shotH = isOverhit ? PEN_GOAL_H + 1.5 : Math.max(0.3, Math.min(PEN_GOAL_H + 0.6, aimY));

  // ── Fyzika míče ──────────────────────────────────────────────────────────
  const bdx = goalX - ballPos.x;
  const bdz = tz - ballPos.z;
  const horDist = Math.hypot(bdx,bdz)||1;
  const _spdBase = isOverhit ? 60 : 46;   // 2026-12-02: AI penalty o trošku pomalejší (snazší chytání)
  // Minihra "Brankář": rány jsou postupně rychlejší (+až 10 m/s na poslední ráně) --
  // stejný cíl/šance na minutí, jen míč letí razantněji, jak chtěl uživatel.
  const spd = IS_GOALKEEPER_MINIGAME ? (_spdBase + _gkMiniDifficultyT()*10) : _spdBase;
  const vy_shot = isOverhit ? 14 : (shotH*3.5);
  ballVel.set((bdx/horDist)*spd, vy_shot, (bdz/horDist)*spd);
  ballGravScale=1; ballCurve=0; controller=null; ballPossessionCd=0.5;
  lastTouchTeam=team; triggerKick(shooter); sfxKick();

  // ── Brankář skočí ───────────────────────────────────────────────────────
  if(isHome){
    // Away GK: OVR-řízený skok (offline) / SKUTEČNÝ vstup guesta (online) — okamžitě
    // v momentě střely.
    const awayGK=awayPlayers.find(p=>p.isGK)||awayPlayers[0];
    if(awayGK){
      let diveZ:number;
      if(IS_PENALTY_ONLINE_HOST){
        // ONLINE: poslední směr, který guest (brankář away brány) stihl poslat před
        // touhle střelou -- viz sendRemotePenaltyInput()/[[online_penalty_pvp]]. Bez
        // vstupu (0) = zůstává uprostřed, což je i v RNG větvi legitimní výsledek.
        diveZ = _penOnlineRemoteDiveDir * 2.5;
      } else {
        const gkOvr = awayGK.overall || 70;
        const atkOvr = shooter.attack || 70;
        // OVR matematika: 1 OVR = 10 % výhoda. Vyšší útok střelce = brankář skáče hůř
        const ovrDiff = clamp((atkOvr - gkOvr) * 0.04, -0.3, 0.4); // 1 OVR = 4%
        // Šance skočit SPRÁVNOU stranu klesá se silnějším útočníkem
        const correctChance = clamp(0.45 - ovrDiff, 0.05, 0.75);
        const goesCorrect = Math.random() < correctChance;
        const shotSide = Math.sign(tz) || (Math.random()<0.5?1:-1);
        const diveSide = goesCorrect ? shotSide : -shotSide;
        // 10 % šance zůstat uprostřed (přemítat a zůstat)
        const staysCenter = Math.random() < 0.10;
        diveZ = staysCenter ? 0 : diveSide * 2.5;
      }
      _penAwayGKDiveZ = diveZ; // uložíme pro hitbox
      // Skok okamžitě (bez setTimeout — render loop se postará o animaci)
      awayGK.diveT = 0.75;
      awayGK.diveZ = diveZ;
      awayGK.diveTilt = diveZ > 0 ? 1.2 : (diveZ < 0 ? -1.2 : 0);
      awayGK.pos.z = diveZ;
      if (awayGK.anim) awayGK.anim.playAction(Math.random()<0.5?'gkDive':'gkDive2', { duration: 0.6 });
    }
  } else {
    // Home GK: skok v okamžiku střely (ne dříve!) podle uloženého záměru
    const homeGK=homePlayers.find(p=>p.isGK)||homePlayers[0];
    if(homeGK){
      const jumpDir = _penGKIntendedJump!==0 ? _penGKIntendedJump : (Math.random()<0.5?1:-1);
      homeGK.diveT=0.7; homeGK.diveZ=jumpDir; homeGK.diveTilt=jumpDir*1.3;
      if (homeGK.anim) homeGK.anim.playAction(Math.random()<0.5?'gkDive':'gkDive2', { duration: 0.6 });
      _penGKIntendedJump=0; // spotřebujeme záměr
    }
    _penGKSwipeDir=0;
  }

  // ── Spusť fyzikální sledování míče (výsledek rozhodne render loop) ──────
  _penBallFlight = true;
  _penBallShotBy = team;
  _penDecided = false;
  _penAimTZ = tz;
  _penAimH = shotH;

  // Schovej šipky GK a hint po výstřelu
  ['penGKArrowL','penGKArrowR','penSwipeHint'].forEach(id=>{ const e=document.getElementById(id); if(e) e.style.display='none'; });
  _updatePenaltyOverlay(`${isHome?L('match.hud.yourTeam'):L('match.hud.opponent')}  ${L('match.hud.ballFlying')}  |  H ${_penaltyScore[0]} : ${_penaltyScore[1]} A`);
  // ONLINE PENALTY PvP (host-side): míč právě odkopnut -- ať guest vidí let OKAMŽITĚ,
  // ne až na příští throttled tick.
  if(IS_PENALTY_ONLINE_HOST) _publishPenaltyOnlineSnapshot();
}

function _nextPenaltyKicker(){
  // Minihra "Brankář": žádné střídání týmů/matematické doražení -- prostě GK_MINIGAME_TOTAL_SHOTS
  // ran od AI a konec. _penaltyWinner se dál použije JEN jako vstup pro sdílenou UI větev
  // níže (aby zůstala 100% stejná fyzika/restore/endMatch cesta jako u ostatních módů).
  if(IS_GOALKEEPER_MINIGAME){
    const aKicks=_penResults.filter(r=>r.team==='A').length;
    if(aKicks<GK_MINIGAME_TOTAL_SHOTS){
      _selectPenaltyShooter();
      return;
    }
    _gkMiniFinalSaves = _penResults.filter(r=>r.team==='A' && !r.scored).length;
    // Dummy "vítěz" jen pro spuštění sdíleného UI-restore bloku níže -- hodnota H/A se
    // v goalkeeper-only overlay textu ani nikde jinde nezobrazuje ani nepoužívá.
    _penaltyWinner = 'H';
  } else {
    const hS=_penaltyScore[0], aS=_penaltyScore[1];
    const hKicks=_penResults.filter(r=>r.team==='H').length;
    const aKicks=_penResults.filter(r=>r.team==='A').length;
    const totalSeries=5;
    // 2026-09-26 (user report, real-life rule: "kdyz da nekdo 6, tak automaticky vyhral,
    // i kdyz ten druhy jeste mel kopat"): the old math-win check (hS > aS + aRem) used
    // aRem = max(0, totalSeries - aKicks), which hits EXACTLY 0 the moment a team finishes
    // its 5th kick — even though, once you're past the initial 5-5, sudden death still owes
    // the other side their one pending kick this round. So the instant the FIRST kicker in a
    // sudden-death round scored (H always kicks before A each round — see _penaltyTeam
    // toggle below), hS>aS+0 fired true and ended the shootout before A ever took their
    // reply. Real shootout rule (IFAB): during the initial best-of-5 you CAN end early once
    // the trailing team mathematically can't catch up even with all its remaining kicks —
    // that part (hMathWin/aMathWin below) is correct and kept as-is. But sudden death is
    // strictly one kick each, alternating, decided ONLY once BOTH sides have taken the same
    // number of kicks in that round and the score differs — never mid-round just because
    // the first kicker took the lead.
    const inInitialFive = hKicks<totalSeries || aKicks<totalSeries;
    if(inInitialFive){
      const hRem=Math.max(0,totalSeries-hKicks), aRem=Math.max(0,totalSeries-aKicks);
      const hMathWin=hS>aS+aRem, aMathWin=aS>hS+hRem;
      const seriesDone=hKicks>=totalSeries&&aKicks>=totalSeries;
      if(hMathWin||aMathWin||(seriesDone&&hS!==aS)){
        _penaltyWinner=hS>aS?'H':'A';
      }
      // else: still inside the initial 5, outcome not yet decided — keep going.
    } else if(hKicks===aKicks){
      // Sudden-death round complete (both sides have now taken their one kick this round).
      if(hS!==aS){
        _penaltyWinner=hS>aS?'H':'A';
      } else if(hKicks>totalSeries+10){
        // Bezpečnostní pojistka proti nekonečné sérii.
        _penaltyWinner=Math.random()<0.5?'H':'A';
      }
      // else: still tied after an equal number of kicks — another sudden-death round.
    }
    // else (hKicks>aKicks, i.e. H already took this round's kick but A hasn't yet):
    // NEVER decide here — A still has to take their reply, exactly like a real shootout.
  }

  if(_penaltyWinner){
    isPenaltyShootout=false; _penaltyPhase='done';
    if(!IS_GOALKEEPER_MINIGAME){
      // +1 gól vítězi: finální skóre = skóre ze hry + 1 pro rozstřelového vítěze
      if(_penaltyWinner==='H'){ scoreH++; } else { scoreA++; }
      if(elScoreH) elScoreH.textContent=String(scoreH);
      if(elScoreA) elScoreA.textContent=String(scoreA);
    }
    document.getElementById('wrap')?.removeAttribute('data-penalty');
    const ids=['btnThrough','btnPass','btnSprint','btnShoot','joyZone','miniMap','mmBar'];
    // minihra Penalty/Brankář: po rozstřelu se NIC nerozbíhá (žádné ovládání, žádná hra) – jen výsledek a konec
    if(IS_PENALTY_MINIGAME){ freeze=9999; }
    else ids.forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display=''; });
    // Vrátíme bannery za bránami + obnovíme hráče + normální (menší) brány
    _goalBoardMeshes.forEach(m=>{ m.visible=true; });
    goalHomePen.grp.visible = false; goalAwayPen.grp.visible = false;
    goalHome.grp.visible = true; goalAway.grp.visible = true;
    if(!IS_PENALTY_MINIGAME) homePlayers.forEach(p=>{ if(!p.isGK && p.mesh){ p.mesh.visible=true; p.mesh.position.y=0; p.pos.y=0; } });
    // Ukažeme výsledek na 2.5s pak skončíme
    if(IS_GOALKEEPER_MINIGAME){
      _updatePenaltyOverlay(`${L('match.hud.statSaves')}: ${_gkMiniFinalSaves}/${GK_MINIGAME_TOTAL_SHOTS}`);
    } else {
      _updatePenaltyOverlay(`${L('match.hud.shootoutWinner')} ${_penaltyWinner==='H'?L('match.hud.yourTeam'):L('match.hud.opponent')}  |  ${L('match.hud.finalWord')} ${scoreH} : ${scoreA}`);
    }
    // ONLINE PENALTY PvP (host-side): pošli finální stav (vítěz) OKAMŽITĚ -- guest by
    // jinak nevěděl, kdo vyhrál, dokud host o pár set ms později nezavolá endMatch()
    // (které zapíše výsledek do room.status='ended', viz use-online-penalty-pvp.tsx).
    if(IS_PENALTY_ONLINE_HOST) _publishPenaltyOnlineSnapshot();
    setTimeout(()=>{
      _hidePenaltyOverlay();
      // Standalone "Penalty" minihra z menu (IS_PENALTY_MINIGAME) nikdy neběžela 90minutový
      // zápas -- žádné smysluplné staty/střelce k zobrazení, chová se beze změny. Skutečný
      // hraný zápas, který došel do rozstřelu po prodloužení, dostane stejné Livesport
      // pozápasové okno jako běžný konec v 90'/120' (viz checkFullTime()).
      if(IS_PENALTY_MINIGAME){
        endMatch();
      } else {
        // 2026-09-23: stejná závěrečná filmová tečka (tleskání + přelet kamery) jako po
        // běžném konci v 90'/120', viz beginMatchEndCinematic()/checkFullTime().
        beginMatchEndCinematic(()=>{
          isStatsPaused = true;
          renderMatchStatsOverlay('fulltime');
          if(config.online && config.online.isHost){
            publishOnlineEvent('fulltime', { statsPayload: buildStatsPayload(), scorers: scorersHistory.slice() });
          }
        });
      }
    },2500);
    return;
  }
  // Střídáme tým
  if(_penaltyTeam==='H'){ _penaltyTeam='A'; }
  else { _penaltyTeam='H'; _penaltyRound++; }
  _selectPenaltyShooter();
}

// ── Vizuální přepisy GK/hráčů, sdílené HOSTEM (lokální fyzika) i GUESTEM (jen zrcadlení
// přijatého PenaltyPvpSnapshot) — viz frame()'s isPenaltyShootout/isPenaltyShootoutGuestView
// větve. Extrahováno beze změny chování z původního (jen-hostova) inline bloku, aby ONLINE
// GUEST mohl reuse-ovat úplně stejnou animační logiku, jen s daty přišlými po síti místo
// z lokální fyziky.
function _penaltyVisualOverrides(dt:number){
  // A) VŠICHNI home outfield hráči zůstávají pod zemí po celý rozstřel
  homePlayers.forEach(p=>{ if(!p.isGK && p.mesh){ p.mesh.visible=false; p.mesh.position.y=-999; } });
  // A2) OPRAVA (2026-08-27, VÝHRADNĚ offline/host cesta — viz `!isPenaltyShootoutGuestView`
  // guard, aby se online GUEST rozstřel (jiná feature, viz [[online_penalty_pvp]]) nijak
  // nezměnil): away outfield hráči — jen PRÁVĚ střílející AI hráč (_penaltyShooter, když
  // je na řadě tým A, viz _selectPenaltyShooter) smí být viditelný na puntíku; všichni
  // ostatní (včetně AI střelců z PŘEDCHOZÍCH kol, kteří by jinak zůstali navždy stát
  // viditelně na puntíku ze svého kola) se každý snímek schovávají pod zem stejně jako
  // home tým v (A) výše.
  if(!isPenaltyShootoutGuestView){
    awayPlayers.forEach(p=>{
      if(p.isGK || (p===_penaltyShooter && _penaltyTeam==='A')) return;
      if(p.mesh){ p.mesh.visible=false; p.mesh.position.y=-999; }
    });
  }

  // B-AWAY) Away GK: animace skoku při kopu domácího (H)
  if(_penaltyTeam==='H'){
    const _agk = awayPlayers.find(p=>p.isGK)||awayPlayers[0];
    if(_agk && _agk.mesh){
      _agk.mesh.position.x = HX - 0.5;
      // Plynulý pohyb ke skokové pozici
      const agkTarget = _penAwayGKDiveZ || 0;
      _agk.pos.z += (agkTarget - _agk.pos.z) * Math.min(1, dt * 7);
      _agk.mesh.position.z = _agk.pos.z;
      // Náklon těla při skoku
      if(_agk.diveT > 0){
        _agk.diveT -= dt;
      } else {
        _agk.mesh.rotation.z += (0 - _agk.mesh.rotation.z) * Math.min(1, dt * 5);
      }
    }
  }

  // B) Home GK: přepisujeme z-pozici z _penGKZ + nastavujeme diveT pro skok
  const _pgk = homePlayers.find(p=>p.isGK)||homePlayers[0];
  if(_pgk && _pgk.mesh){
    _pgk.mesh.position.x = -HX + 0.5;
    _pgk.mesh.position.z = _penGKZ;
    // Aplikuj náklon při skoku
    if(_pgk.diveT > 0){
      _pgk.diveT -= dt;
      // Fyzický skok: posun GK do strany skoku
      if(_pgk.diveZ !== 0){
        const jumpTarget = _pgk.diveZ > 0 ? 2.3 : -2.3;
        _penGKZ += (jumpTarget - _penGKZ) * Math.min(1, dt * 8);
        _pgk.mesh.position.z = _penGKZ;
      }
    } else {
      _pgk.mesh.rotation.z += (0 - _pgk.mesh.rotation.z) * Math.min(1, dt * 6);
    }
  }
}

// ── ONLINE PENALTY PvP (host-side): sestaví + odešle PenaltyPvpSnapshot -- sdíleno
// throttled cyklem (frame()'s isPenaltyShootout větev, viz PEN_ONLINE_SNAPSHOT_DT) i
// mimořádnými okamžitými odesláními kolem změny kola/výstřelu/výsledku (viz
// _selectPenaltyShooter/_firePenaltyShot/_recordPenResult/_nextPenaltyKicker výše).
function _publishPenaltyOnlineSnapshot(){
  if(!(config.online && config.online.isHost && config.online.onLocalPenaltySnapshot)) return;
  const hgk = homePlayers.find(p=>p.isGK)||homePlayers[0];
  const agk = awayPlayers.find(p=>p.isGK)||awayPlayers[0];
  const avgDiveZ = round2(_penAwayGKDiveZ||0);
  const snap = {
    seq: ++_penOnlineSnapSeq,
    shootingTeam: _penaltyTeam,
    ball: { x: round2(ballPos.x), y: round2(ballPos.y), z: round2(ballPos.z) },
    homeGkZ: round2(_penGKZ),
    homeGkDiveZ: hgk ? (hgk.diveZ||0) : 0,
    homeGkDiveT: hgk ? (hgk.diveT||0) : 0,
    homeGkDiveTilt: hgk ? (hgk.diveTilt||0) : 0,
    awayGkZ: avgDiveZ,
    awayGkDiveZ: avgDiveZ,
    awayGkDiveT: agk ? (agk.diveT||0) : 0,
    awayGkDiveTilt: agk ? (agk.diveTilt||0) : 0,
    score: { host: _penaltyScore[0], guest: _penaltyScore[1] },
    results: _penResults.slice(),
    statusText: (document.getElementById('penaltyStatus')?.textContent) || '',
    popup: _penOnlineLastPopup,
    winner: _penaltyWinner || null,
  };
  try{ config.online.onLocalPenaltySnapshot(snap as any); }catch(e){}
}

// ── ONLINE PENALTY PvP (guest-side): STEJNÉ vizuální nastavení jako startPenaltyShootout()
// (schování normálního UI, výměna bran za zvětšené penaltové, seřazení hráčů, overlay), ale
// BEZE spuštění lokální fyziky -- isPenaltyShootout zůstává false po celou dobu, takže
// frame()'s host-only blok (updatePenaltyShootout/kolizní detekce) se u guesta nikdy
// nespustí. Skutečný stav (kdo kope, skóre, pozice míče/brankářů) přijde přes
// applyRemotePenaltySnapshot() z hosta -- viz applyOnlinePenaltyGuestFrame() níže.
function _startOnlinePenaltyGuestView(){
  isPenaltyShootoutGuestView = true;
  _penaltyScore=[0,0]; _penResults=[]; _penaltyTeam='H'; _penaltyPhase='walk'; _penaltyWinner=null;
  sfxWhistle();
  [...homePlayers,...awayPlayers].forEach((p)=>{
    if(p.isGK) return;
    const side = p.team==='H' ? -1 : 1;
    const idx = homePlayers.concat(awayPlayers).filter(x=>!x.isGK).indexOf(p);
    p.pos.set(side*8 + (Math.floor(idx/11))*1.5, 0, (idx%11 - 5)*2.2);
    p.vel.set(0,0,0);
  });
  const awayGK=awayPlayers.find(p=>p.isGK)||awayPlayers[0];
  if(awayGK){ awayGK.pos.set(HX-0.5,0,0); awayGK.vel.set(0,0,0); awayGK.face.set(-1,0,0); }
  const homeGK=homePlayers.find(p=>p.isGK)||homePlayers[0];
  if(homeGK){ homeGK.pos.set(-HX+0.5,0,0); homeGK.vel.set(0,0,0); homeGK.face.set(1,0,0); }
  ballPos.set(HX-PEN_SPOT, BALL_R, 0);
  _penCamX=camera.position.x; _penCamY=30; _penCamZ=40;
  _penCamLookX=0; _penCamLookY=0; _penCamLookZ=0;
  const ids=['btnThrough','btnPass','btnSprint','btnShoot','joyZone','miniMap','mmBar'];
  ids.forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display='none'; });
  document.getElementById('wrap')?.setAttribute('data-penalty','1');
  _goalBoardMeshes.forEach(m=>{ m.visible=false; });
  goalHome.grp.visible = false; goalAway.grp.visible = false;
  goalHomePen.grp.visible = true; goalAwayPen.grp.visible = true;
  homePlayers.forEach(p=>{ if(!p.isGK && p.mesh){ p.mesh.visible=false; p.mesh.position.y=-999; p.pos.y=-999; } });
  _showPenaltyOverlay();
  window.addEventListener('pointerdown', _onPenPointerDown);
  window.addEventListener('pointerup',   _onPenPointerUp);
}

// ── ONLINE PENALTY PvP (guest-side): odešle vlastní zaměření střely (guest kope, tým A)
// hostovi -- analogie guestSendInput() pro běžný zápas, jen samostatný RTDB kanál.
function guestSendPenaltyShot(dx:number, dy:number, speed:number){
  if(!config.online || !config.online.onLocalPenaltyInput) return;
  try{
    config.online.onLocalPenaltyInput({
      shot: { dx, dy, speed },
      shotSeq: ++_penGuestShotSentSeq,
      diveDir: 0, // irelevantní pro tenhle typ zprávy -- host hranu pozná přes shotSeq
      diveSeq: _penGuestDiveSentSeq,
    } as any);
  }catch(e){}
}
// ── ONLINE PENALTY PvP (guest-side): odešle vlastní volbu skoku brankáře (guest brání
// away bránu proti kopu hosta, tým H) hostovi.
function guestSendPenaltyDive(dir:-1|0|1){
  if(!config.online || !config.online.onLocalPenaltyInput) return;
  try{
    config.online.onLocalPenaltyInput({
      shot: { dx:0, dy:0, speed:0 },
      shotSeq: _penGuestShotSentSeq,
      diveDir: dir,
      diveSeq: ++_penGuestDiveSentSeq,
    } as any);
  }catch(e){}
}

// ── ONLINE PENALTY PvP (guest-side): frame() volá tohle MÍSTO updatePenaltyShootout() +
// kolizní detekce -- žádná lokální fyzika, jen zrcadlení posledního přijatého
// PenaltyPvpSnapshot (viz applyRemotePenaltySnapshot ve veřejném API na konci souboru) a
// reuse stejných vizuálních funkcí, jaké používá hostova lokální simulace.
let _penGuestLastPopupSeq = -1;
function applyOnlinePenaltyGuestFrame(dt:number){
  const snap:any = _penGuestSnapshotRef;
  if(snap){
    _penaltyTeam = snap.shootingTeam;
    _penGKZ = snap.homeGkZ||0;
    _penAwayGKDiveZ = snap.awayGkDiveZ||0;
    const hgk = homePlayers.find(p=>p.isGK)||homePlayers[0];
    if(hgk){ hgk.diveZ=snap.homeGkDiveZ||0; hgk.diveT=snap.homeGkDiveT||0; hgk.diveTilt=snap.homeGkDiveTilt||0; }
    const agk = awayPlayers.find(p=>p.isGK)||awayPlayers[0];
    if(agk){ agk.diveZ=snap.awayGkDiveZ||0; agk.diveT=snap.awayGkDiveT||0; agk.diveTilt=snap.awayGkDiveTilt||0; }
    // Míč: jemné vyhlazení směrem k přijaté pozici (let trvá jen ~0.3s, ~20 vzorků/s stačí
    // na plynulý dojem bez plné dead-reckoning extrapolace, viz [[online_pvp_network_hardening]]
    // pro budoucí rozšíření i sem).
    const k = Math.min(1, dt*16);
    ballPos.x += (snap.ball.x - ballPos.x)*k;
    ballPos.y += (snap.ball.y - ballPos.y)*k;
    ballPos.z += (snap.ball.z - ballPos.z)*k;
    ball.position.copy(ballPos);
    _penaltyScore = [snap.score?.host||0, snap.score?.guest||0];
    _penResults = Array.isArray(snap.results) ? snap.results : [];
    _penaltyWinner = snap.winner || null;
    _updatePenaltyDots();
    // GUEST role je OBRÁCENÁ oproti hostovi: guest kope (swipe hint), když je na tahu tým
    // A; guest brání (GK šipky), když je na tahu tým H.
    const _aL=document.getElementById('penGKArrowL'), _aR=document.getElementById('penGKArrowR');
    const hintEl=document.getElementById('penSwipeHint');
    const showArrows = _penaltyTeam==='H';
    if(_aL) _aL.style.display=showArrows?'block':'none';
    if(_aR) _aR.style.display=showArrows?'block':'none';
    if(hintEl) hintEl.style.display=showArrows?'none':'block';
    if(showArrows){ _penUserFired=false; } // reset guest "už jsem kopnul" zámek při přepnutí na obranu
    _updatePenaltyOverlay(snap.statusText || '');
    if(snap.popup && snap.popup.popupSeq !== _penGuestLastPopupSeq){
      _penGuestLastPopupSeq = snap.popup.popupSeq;
      _showPenaltyResultPopup(snap.popup.scored, snap.popup.overhit);
      if(snap.popup.scored){ sfxCheer(); try{playGoalHorn();}catch(e){} }
    }
  }
  updatePlayerAnimations(dt);
  _penaltyVisualOverrides(dt);
  updatePenaltyCamera(dt);
  updateNameTags();
  renderer.render(scene,camera);
}

// ── Penalty kamera ──────────────────────────────────────────────────────────
// ÚTOK (H kope): kamera stojí ZA míčem na puntíku (výška 1.2m), dívá se NA bránu soupeře.
//   Střelec je schovaný → vidíme jen míč, tyče brány a brankáře soupeře.
//
// OBRANA (A kope): kamera stojí ZA brankovou čárou MIMO HŘIŠTĚ, za záda naší brankářky.
//   Brankářka je před kamerou, za ní brána, v dálce útočník soupeře na vápně.
function updatePenaltyCamera(dt:number){
  if(!isPenaltyShootout && !isPenaltyShootoutGuestView) return;
  let tx:number, ty:number, tz:number, lx:number, ly:number, lz:number;

  if(_penaltyTeam==='H'){
    // ── ÚTOK: za míčem, pohled na away bránu (+x) ───────────────────────────
    // Míč je na puntíku (HX-PEN_SPOT, BALL_R, 0) = (41.5, 0.42, 0)
    // Kamera 2.5m za míčem, výška 1.2m, koukáme na střed away brány (HX, 1.0, 0)
    const penX = HX - PEN_SPOT;
    tx = penX - 2.5;
    ty = 1.2;
    tz = 0;
    lx = HX;
    ly = 0.9;
    lz = 0;
  } else if(_penaltyTeam==='A'){
    // ── OBRANA: vyvýšená kamera ZA brankovou čárou, pevná pozice ─────────────
    // Kamera NIKDY nesmí sledovat brankářčin pohyb (jinak se celá scéna "otáčí").
    // Pevná pozice: za brankovou čárou, střed brány (z=0).
    // OPRAVA (2026-08-27, offline AI penalty rozstřel): kamera dřív seděla jen
    // 5 m za brankovou čárou ve výšce očí (1.8 m) PŘESNĚ v ose gólman→střelec→
    // míč. Modely hráčů jsou ale S=2.01× zvětšené (viz player-assets.ts) — z
    // 5 m ve výšce ramen tak brankář kompletně zaplnil celý záběr a soupeřův
    // střelec i míč byly 100 % schovaní za jeho zády po celou dobu letu (proto
    // "neviditelný duch" a "přibitý" míč — oboje se ve skutečnosti hýbalo,
    // jen to nešlo vidět, protože brankář stál přímo v ose kamery). Kamera teď
    // sedí výš a dál a kouká mírně dolů, takže brankář zabírá jen spodní část
    // záběru a hřiště/střelec/míč za ním zůstávají volně vidět.
    const hGK = homePlayers.find(p=>p.isGK);
    const gx = hGK ? hGK.pos.x : -HX+0.5;
    tx = gx - 12;    // 12 m za brankovou čárou (dřív jen 5 m)
    ty = 6.5;         // vyvýšeně, nad hlavou brankáře (dřív 1.8 m = výška ramen)
    tz = 0;           // PEVNĚ na středu — NESMÍ sledovat GK z!
    lx = -(HX-PEN_SPOT) + 1; // koukáme ke střelci/puntíku (x ≈ -40.5)
    ly = 1.0;
    lz = 0;           // PEVNĚ na středu brány
  } else {
    // Fáze výsledku — taktický nadhled
    tx=0; ty=28; tz=22; lx=0; ly=0; lz=0;
  }

  const k = _penaltyPhase==='result' ? 0.04 : 0.13;
  _penCamX+=(tx-_penCamX)*k; _penCamY+=(ty-_penCamY)*k; _penCamZ+=(tz-_penCamZ)*k;
  _penCamLookX+=(lx-_penCamLookX)*k; _penCamLookY+=(ly-_penCamLookY)*k; _penCamLookZ+=(lz-_penCamLookZ)*k;
  camera.position.set(_penCamX,_penCamY,_penCamZ);
  camera.lookAt(_penCamLookX,_penCamLookY,_penCamLookZ);
}

function checkFullTime(){
  if(isPenaltyShootout || IS_TRAINING) return false;
  // matchClock jde 0→100 pro 90 minut.
  // ET NEPŘERUŠUJE ani neresetuje matchClock — pokračuje dál nad 100.
  // Při matchClock=133.3 dosáhneme matchMin=120 (30 ET minut při stejné rychlosti).
  const matchMin = Math.floor(matchClock/100*90);
  const timeUp = isExtraTime ? matchMin>=120 : matchMin>=90;
  if(timeUp && freeze<=0 && !setpieceBusy() && !cornerActive && !throwInActive && !cardActive && !isIntroScene){
    if(IS_PLAYOFF && !isExtraTime && scoreH===scoreA){
      // Remíza po 90' → PRODLOUŽENÍ — matchClock se NEresetuje, jede dál!
      isExtraTime=true;
      const overlay=document.getElementById('goalOverlay');
      if(overlay){
        overlay.innerHTML=`<div class="tv-goal-sequence"><div class="tv-goal-bar tv-show-phase1"><div class="tv-goal-bar-content"><span class="tv-goal-text" style="font-size:5vh">⚡ ${L('match.hud.extraTime')} ⚡</span></div></div></div>`;
        overlay.classList.add('tv-show-phase1');
        setTimeout(()=>{overlay.classList.remove('tv-show-phase1');overlay.innerHTML='';},3000);
      }
      sfxWhistle();
      elClock.textContent="90' ET";
      return false;
    }
    if(IS_PLAYOFF && isExtraTime && scoreH===scoreA){
      // Remíza po 120' → penaltový rozstřel
      startPenaltyShootout();
      return false;
    }
    // Livesport-style pozapasove okno (90'/120') -- NEukoncuj zapas rovnou, zamrzni
    // simulaci a ukaz finalni statistiku/strelce. Skutecny endMatch() (ulozeni vysledku +
    // navrat do menu) se zavola az po kliknuti na [Navrat do menu], viz onStatsMenuClick().
    // 2026-09-23: PŘED tabulkou nejdřív proběhne závěrečná filmová tečka (hromadné tleskání
    // + televizní přelet kamery), viz beginMatchEndCinematic().
    if(!isStatsPaused && !isMatchEndCinematic){
      beginMatchEndCinematic(()=>{
        isStatsPaused = true;
        renderMatchStatsOverlay('fulltime');
        if(config.online && config.online.isHost){
          publishOnlineEvent('fulltime', { statsPayload: buildStatsPayload(), scorers: scorersHistory.slice() });
        }
      });
    }
    return true;
  }
  return false;
}

// -- Livesport-style polocasove okno (45') -- stejna logika jako checkFullTime() vyse, jen
// bez ET/penalty vetvi a s automatickym pokracovanim po kliknuti na [Pokracovat v zapase].
function checkHalfTime(){
  if(halfTimeShown || isExtraTime || isPenaltyShootout || IS_TRAINING) return false;
  const matchMin = Math.floor(matchClock/100*90);
  if(matchMin>=45 && freeze<=0 && !setpieceBusy() && !cornerActive && !throwInActive && !cardActive && !isIntroScene){
    halfTimeShown = true;
    isStatsPaused = true;
    isHalftimeWindowActive = true;
    try{ applyPendingSubs(); }catch(e){}
    try{ sfxWhistle(); }catch(e){}
    renderMatchStatsOverlay('halftime');
    if(config.online && config.online.isHost){
      publishOnlineEvent('halftime', { statsPayload: buildStatsPayload(), scorers: scorersHistory.slice() });
    }
    return true;
  }
  return false;
}

// Zdroj pravdy pro to, KDO rozehrava 2. polocas: endIntro() vzdy vola kickoffPositions('H')
// jako vykop 1. polocasu (viz nize), takze tym, ktery 1. polocas nerozehraval, je vzdy 'A'
// -- neni potreba nic sledovat/ukladat, mapovani je deterministicke.
function resumeFromHalfTime(){
  if(!isStatsPaused || !halfTimeShown) return;
  isStatsPaused = false;
  isHalftimeWindowActive = false;
  onlineHalftimeSelfReady = false;
  onlineHalftimePeerReady = false;
  onlineHalftimeSelfReadyAt = 0;
  lastHalftimeStatsOpts = null;
  hideMatchStatsOverlay();
  const secondHalfTeam = 'A';
  kickOffTeam = secondHalfTeam;
  kickoffPositions(secondHalfTeam);
  ballPos.set(0,BALL_R,0); ballVel.set(0,0,0);
  controller=null; ballPossessionCd=0.5; possTeam=secondHalfTeam; lastTouchTeam=secondHalfTeam;
  ballGravScale=1; ballCurve=0; lastShot=null; shootCharging=false; shootCharge=0;
  isKickOff=true; kickoffPassT=0.7;
  passCharging=false;
  try{ sfxWhistle(); }catch(e){}
  publishOnlineEvent('kickoff');
}

// -- UI: Livesport-style polocasove/pozapasove okno (#matchStatsOverlay) --
function buildStatsPayload(){
  return { shotsH, shotsA, savesH, savesA, throwInsH, throwInsA, cornersH, cornersA, passesH, passesA };
}
function renderScorersHtml(overrideList){
  const list = overrideList || scorersHistory;
  const homeName = TEAMS.H.name || L('match.hud.home');
  const awayName = TEAMS.A.name || L('match.hud.away');
  const homeGoals = list.filter(s=>s.team==='H');
  const awayGoals = list.filter(s=>s.team==='A');
  function scorerRow(s){ return `<div class="tv-scorer-item" style="font-size:1.7vh;min-width:0;">` +
    `<span class="tv-scorer-min">${s.minute}'</span><span class="tv-scorer-icon">⚽</span><span class="tv-scorer-name">${s.name}</span></div>`; }
  return `<div style="flex:1;">
      <div style="font-family:'Rajdhani',sans-serif;font-size:1.2vh;color:#c0182a;font-weight:700;letter-spacing:1px;margin-bottom:.6vh;">${homeName}</div>
      ${homeGoals.length ? homeGoals.map(scorerRow).join('') : '<div style="opacity:.35;font-size:1.5vh;">—</div>'}
    </div>
    <div style="flex:1;border-left:1px solid rgba(255,255,255,0.1);padding-left:1.6vh;">
      <div style="font-family:'Rajdhani',sans-serif;font-size:1.2vh;color:#1b54c4;font-weight:700;letter-spacing:1px;margin-bottom:.6vh;">${awayName}</div>
      ${awayGoals.length ? awayGoals.map(scorerRow).join('') : '<div style="opacity:.35;font-size:1.5vh;">—</div>'}
    </div>`;
}
function renderStatBarsHtml(stats){
  function row(labelKey, valH, valA){
    const total = valH+valA;
    const pctH = total>0 ? clamp(Math.round((valH/total)*100), 6, 94) : 50;
    const pctA = 100-pctH;
    const domH = valH>valA, domA = valA>valH;
    return `<div class="ms-stat-row">
      <span class="ms-stat-val">${valH}</span>
      <div class="ms-stat-track h"><div class="ms-stat-fill h ${domH?'dom':''}" style="width:${pctH}%"></div></div>
      <span class="ms-stat-label">${L(labelKey)}</span>
      <div class="ms-stat-track a"><div class="ms-stat-fill a ${domA?'dom':''}" style="width:${pctA}%"></div></div>
      <span class="ms-stat-val">${valA}</span>
    </div>`;
  }
  return row('match.hud.statShots', stats.shotsH, stats.shotsA)
    + row('match.hud.statPasses', stats.passesH, stats.passesA)
    + row('match.hud.statCorners', stats.cornersH, stats.cornersA)
    + row('match.hud.statThrowIns', stats.throwInsH, stats.throwInsA)
    + row('match.hud.statSaves', stats.savesH, stats.savesA);
}
// ONLINE PvP (Livesport poločas): jednoduchý lokální klik (single-player/lokální
// kamarádský zápas) rovnou pokračuje jako dřív. V online zápase klik jen ohlásí "já jsem
// ready" (RTDB + lokální překreslení na "čeká se…") -- skutečné pokračování rozhoduje
// maybeResumeFromHalfTime() níže (musí být ready OBĚ strany, nebo vyprší 30s pojistka).
function onStatsContinueClick(){
  if(config.online){
    if(onlineHalftimeSelfReady) return; // uz jednou kliknuto -- ignoruj dalsi klik
    onlineHalftimeSelfReady = true;
    onlineHalftimeSelfReadyAt = time;
    try{ config.online.onHalftimeContinue && config.online.onHalftimeContinue(); }catch(e){}
    try{ renderMatchStatsOverlay('halftime', lastHalftimeStatsOpts || {}); }catch(e){}   // okamzite ukaz "ceka se na soupere" (se STEJNYMI staty/skore jako puvodne, ne live guest nulami)
    maybeResumeFromHalfTime();
    return;
  }
  resumeFromHalfTime();
}
// Autoritativní rozhodnutí KDY skutečně rozehrát 2. poločas -- jen HOST simulaci opravdu
// resetuje (resumeFromHalfTime), guest jen čeká na hostovo 'kickoff' (stejně jako dosud,
// viz applyOnlineGuestFrame). 30s bezpečnostní timeout zajistí, že odpojený/zmizelý
// soupeř zápas nezablokuje navždy.
function maybeResumeFromHalfTime(){
  if(!(config.online && config.online.isHost)) return;
  if(!onlineHalftimeSelfReady) return;
  if(onlineHalftimePeerReady){ resumeFromHalfTime(); return; }
  if(onlineHalftimeSelfReadyAt>0 && (time - onlineHalftimeSelfReadyAt) >= ONLINE_HALFTIME_SAFETY_TIMEOUT){
    resumeFromHalfTime(); // soupeř se dost dlouho neozval -- nezasekávej zápas navždy
  }
}
function onStatsMenuClick(){
  hideMatchStatsOverlay();
  // ONLINE GUEST nema nad koncem zapasu zadnou autoritu -- skutecny prechod do menu ridi
  // HOST (endMatch() -> onMatchEnd() -> zapis room.status='ended' do RTDB), guestovo
  // zarizeni na to reaguje pres uz existujici listenToRoom('ended') v match-3d-view.tsx.
  // Tady jen zavreme okno, at guest neuvidi zamrzle hriste navzdy, kdyby klikl drive nez host.
  if(config.online && config.online.isHost === false) return;
  isStatsPaused = false;
  endMatch();
}
function renderMatchStatsOverlay(phase, opts){
  opts = opts || {};
  if(phase==='halftime') lastHalftimeStatsOpts = opts;
  const overlay = document.getElementById('matchStatsOverlay');
  if(!overlay) return;
  const homeName = TEAMS.H.name || L('match.hud.home');
  const awayName = TEAMS.A.name || L('match.hud.away');
  const sh = opts.scoreH !== undefined ? opts.scoreH : scoreH;
  const sa = opts.scoreA !== undefined ? opts.scoreA : scoreA;
  const stats = opts.stats || buildStatsPayload();
  const title = phase==='halftime' ? L('match.hud.halfTimeTitle') : L('match.hud.fullTimeTitle');
  let actionsHtml;
  if(phase==='halftime'){
    // ONLINE PvP: OBA hráči musí kliknout -- jakmile TENHLE hráč jednou klikl
    // (onlineHalftimeSelfReady), nahraď tlačítko "čeká se na soupeře" místo umožnění
    // dalšího kliku. Lokální/offline zápas: beze změny, jedno tlačítko rovnou pokračuje.
    actionsHtml = (config.online && onlineHalftimeSelfReady)
      ? `<div class="ms-btn ms-btn-waiting">${L('match.hud.waitingForOpponentHalftime')}</div>`
      : `<button id="msContinueBtn" class="ms-btn ms-btn-continue">CONTINUE</button>`;
  } else {
    actionsHtml = `<button id="msMenuBtn" class="ms-btn ms-btn-menu">CONTINUE</button>`;
  }
  const esc2=(x:any)=>String(x==null?'':x).replace(/[&<>"]/g,(c:string)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'} as any)[c]);
  const clockTxt = phase==='halftime' ? '45:00' : (isExtraTime ? '120:00' : '90:00');
  const crest=(t:'H'|'A')=>`<img class="mx-crest" src="${esc2((TEAMS as any)[t].logo||'/logo.png')}" alt="" onerror="this.style.visibility='hidden'">`;
  const totP = (stats.passesH||0)+(stats.passesA||0);
  const possH = totP>0 ? clamp(Math.round((stats.passesH/totP)*100),20,80) : 50;
  const totS = (stats.shotsH||0)+(stats.shotsA||0);
  const mxRow=(label:string, vh:any, va:any, nh:number, na:number)=>{
    const t=(nh+na)||1; const ph=Math.round(nh/t*100), pa=100-ph;
    return `<div class="mx-row"><span class="mx-v">${vh}</span><div class="mx-bar h"><i style="width:${ph}%"></i></div><span class="mx-l">${label}</span><div class="mx-bar a"><i style="width:${pa}%"></i></div><span class="mx-v">${va}</span></div>`;
  };
  const statsHtml =
      mxRow(L('match.hud.statShots'), stats.shotsH, stats.shotsA, stats.shotsH, stats.shotsA)
    + mxRow('POSSESSION', possH+'%', (100-possH)+'%', possH, 100-possH)
    + mxRow(L('match.hud.statPasses'), stats.passesH, stats.passesA, stats.passesH, stats.passesA)
    + mxRow(L('match.hud.statCorners'), stats.cornersH, stats.cornersA, stats.cornersH, stats.cornersA)
    + mxRow(L('match.hud.statThrowIns'), stats.throwInsH, stats.throwInsA, stats.throwInsH, stats.throwInsA)
    + mxRow(L('match.hud.statSaves'), stats.savesH, stats.savesA, stats.savesH, stats.savesA);
  const goalsList = (opts.scorersOverride || scorersHistory) as any[];
  const goalsHtml = goalsList.length
    ? goalsList.slice().sort((x,y)=>(x.minute||0)-(y.minute||0)).map(g=>`<div class="mx-goal ${g.team==='H'?'h':'a'}"><span class="mx-gn">${g.team==='H'?esc2(g.name):''}</span><span class="mx-gm"><b>⚽</b>${g.minute}'</span><span class="mx-gn r">${g.team==='A'?esc2(g.name):''}</span></div>`).join('')
    : `<div class="mx-empty">—</div>`;
  // Player of the Match: nejvic golu, jinak nejlepsi hrac viteze (home pri remize)
  let potmHtml = '';
  if(phase!=='halftime'){
    const winT = sh>sa ? 'H' : (sa>sh ? 'A' : '');
    const rate=(p:any)=>{ const q=p.st||{g:0,a:0,ps:0,sh:0,sv:0}; return 6 + 1.6*q.g + 1.0*q.a + 0.05*q.ps + 0.2*q.sh + 0.35*q.sv + (p.team===winT?0.6:0) + ((p.data&&p.data.overall)||0)*0.001; };
    let pl:any=null, bestR=-1;
    for(const p of (players as any[])){ const r=rate(p); if(r>bestR){ bestR=r; pl=p; } }
    const bestN = pl && pl.st ? pl.st.g : 0;
    if(pl){
      const ovr = (pl.data && pl.data.overall) || '';
      const img = pl.data && pl.data.imageUrl ? `<img src="${esc2(pl.data.imageUrl)}" alt="" referrerpolicy="no-referrer">` : `<span class="mx-sil">&#9917;</span>`;
      const ownPasses = pl.team==='H' ? stats.passesH : stats.passesA;
      potmHtml = `<div class="mx-potm" id="mxPotm">
        <div class="mx-potm-t">PLAYER OF THE MATCH</div>
        <div class="mx-potm-body">
          <div class="mx-potm-card"><div class="mx-pc-ovr">${ovr}</div><div class="mx-pc-img">${img}</div><div class="mx-pc-name">${esc2(pl.name)}</div></div>
          <div class="mx-potm-st"><div><small>GOALS</small><b>${bestN||0}</b></div><div><small>PASSES</small><b>${(pl.st&&pl.st.ps)||0}</b></div><div><small>RATING</small><b>${Math.min(10,rate(pl)).toFixed(1)}</b></div></div>
        </div>
        <div class="mx-tap">TAP TO CONTINUE</div></div>`;
    }
  }
  overlay.innerHTML = `
    ${potmHtml}
    <div class="mx-main" id="mxMain" ${potmHtml?'style="display:none"':''}>
      <div class="mx-top">
        <div class="mx-side h"><span>${esc2(homeName)}</span>${crest('H')}</div>
        <div class="mx-mid"><div class="mx-score"><b>${sh}</b><i>&#9661;</i><b>${sa}</b></div><div class="mx-clock">${clockTxt}</div><div class="mx-ph">${esc2(title)}</div></div>
        <div class="mx-side a">${crest('A')}<span>${esc2(awayName)}</span></div>
      </div>
      <div class="mx-pages">
        <div class="mx-page show" data-pg="0">${statsHtml}</div>
        <div class="mx-page" data-pg="1">${goalsHtml}</div>
      </div>
      <div class="mx-nav"><span class="mx-navt" id="mxNavT">MATCH STATS</span><span class="mx-dots"><i class="on"></i><i></i></span><span class="mx-navt r" id="mxNavN">GOALS</span></div>
      <div class="mx-actions">${actionsHtml}</div>
    </div>`;
  overlay.style.display='flex';
  requestAnimationFrame(()=>overlay.classList.add('show'));
  const potm = document.getElementById('mxPotm');
  if(potm) potm.addEventListener('click', ()=>{ potm.style.display='none'; const m=document.getElementById('mxMain'); if(m) m.style.display=''; }, { once:true });
  let pg=0;
  const setPg=(n:number)=>{ pg=(n+2)%2; overlay.querySelectorAll('.mx-page').forEach((el:any)=>el.classList.toggle('show', Number(el.dataset.pg)===pg));
    overlay.querySelectorAll('.mx-dots i').forEach((el:any,i:number)=>el.classList.toggle('on', i===pg));
    const a=document.getElementById('mxNavT'), b=document.getElementById('mxNavN'); if(a) a.textContent = pg===0?'MATCH STATS':'GOALS'; if(b) b.textContent = pg===0?'GOALS':'MATCH STATS'; };
  const nt=document.getElementById('mxNavT'), nn=document.getElementById('mxNavN');
  if(nt) nt.addEventListener('click',()=>setPg(pg-1)); if(nn) nn.addEventListener('click',()=>setPg(pg+1));
  const contBtn = document.getElementById('msContinueBtn');
  if(contBtn) contBtn.addEventListener('click', onStatsContinueClick, { once:true });
  const menuBtn = document.getElementById('msMenuBtn');
  if(menuBtn) menuBtn.addEventListener('click', onStatsMenuClick, { once:true });
}
function hideMatchStatsOverlay(){
  const overlay = document.getElementById('matchStatsOverlay');
  if(!overlay) return;
  overlay.classList.remove('show');
  setTimeout(()=>{ if(overlay){ overlay.style.display='none'; overlay.innerHTML=''; } }, 350);
}

// Build DOM inside container
container.innerHTML = `
  <div id="wrap" style="position:fixed;inset:0">
    <div id="scoreboard">
      <div class="sb-team sb-home"><span class="dot red"></span><span id="sbHomeName">${L('match.hud.home')}</span></div>
      <div class="sb-score"><span id="hScore">0</span><span class="sb-dash">:</span><span id="aScore">0</span></div>
      <div class="sb-clock"><span id="clock">00:00</span></div>
      <div class="sb-team sb-away"><span id="sbAwayName">${L('match.hud.away')}</span><span class="dot blue"></span></div>
    </div>
    <div id="ovrBonusBadge" class="ovr-bonus-badge" style="display:none"></div>
    <div id="hudTR"><div class="tr-form"><span class="tr-arrows">&#8596;</span><span id="trFormTxt">4-3-3</span><span class="tr-caret">&#9662;</span></div><div class="tr-btn" id="trSwap"><svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M7 7h11l-3-3M17 17H6l3 3" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div class="tr-btn" id="trMenu"><svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M5 7h14M5 12h14M5 17h14" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg></div></div>
    <div id="subsPanel" style="display:none"></div>
    <div id="pauseOv" style="display:none"><div class="po-box"><div class="po-t">PAUSED</div><div class="po-b" id="poResume">RESUME</div></div></div>
    <div id="goalOverlay"><div id="goalSub"></div><div id="goalText">${L('match.hud.goalExcl')}</div><div id="goal-card-display"></div></div>
    <div id="replayOverlay">
      <div class="replay-topbar"><span class="replay-rec-dot"></span><span>${L('match.hud.replayLabel')}</span></div>
      <button id="replayContinueBtn" class="replay-continue-btn" type="button">${L('match.hud.replayContinue')} ▶</button>
    </div>
    <div id="cardOverlay"><div id="cardEl"></div><div id="cardMsg"></div></div>
    <div id="vsIntroOverlay">
      <div id="vsSquadBanner" class="vs-squad-banner">
        <div id="vsSquadSide" class="vs-squad-side">HOME</div>
        <div id="vsSquadList" class="vs-squad-list"></div>
        <div class="vs-squad-header"><div id="vsSquadName" class="vs-squad-teamname"></div><span id="vsSquadFormation" class="vs-squad-form"></span><img id="vsSquadLogo" class="vs-squad-logo" alt=""></div>
      </div>
      <div id="vsFinalCard" class="vs-final">
        <div class="h2h-topbar">
          <div class="h2h-pill h"><b id="vsHomeName"></b><img id="vsHomeLogo" alt=""></div>
          <div class="h2h-vs">VS</div>
          <div class="h2h-pill a"><img id="vsAwayLogo" alt=""><b id="vsAwayName"></b></div>
        </div>
        <div class="h2h-title">HEAD TO HEAD</div>
        <div class="h2h-panels">
          <div class="h2h-side h"><span class="h2h-tag">HOME</span><img id="vsHomeLogo2" alt=""><div class="h2h-ovr" id="vsHomeOvr"></div></div>
          <div class="h2h-mid"><div class="h2h-stad" id="vsStadium"></div><div id="vsBars" class="vs-bars"></div></div>
          <div class="h2h-side a"><span class="h2h-tag">AWAY</span><img id="vsAwayLogo2" alt=""><div class="h2h-ovr" id="vsAwayOvr"></div></div>
        </div>
        <div class="h2h-load"><i></i><div><b>Connecting to the server…</b><span>Loading gameplay resources…</span></div></div>
      </div>
    </div>
    <div id="pmCount" class="pm-count"></div>
    <div id="matchStatsOverlay" class="ms-overlay"></div>
    <div id="nameLayer"></div>
    <canvas id="miniMap" width="360" height="236"></canvas>
    <div id="mmBar"><div id="mmIc"><svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M12 2l8 4v7c0 4-3.4 7.4-8 9-4.6-1.6-8-5-8-9V6z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="11" r="3.2" fill="#fff"/></svg></div><div id="mmName"></div></div>
    <div id="joyZone"><div id="joyBase"><div id="joyKnob"></div></div></div>
    <div id="btnZone" class="atk">
      <div id="btnSprint" class="abtn med">SPRINT\n& SKILL</div>
      <div id="btnPass" class="abtn med">${L('match.hud.pass')}</div>
      <div id="btnThrough" class="abtn med">${L('match.hud.through')}</div>
      <div id="btnShoot" class="abtn big">${L('match.hud.shoot')}</div>
    </div>
  </div>`;

const wrapEl = container.querySelector('#wrap') || container;
(function(){
  try{ document.getElementById('trFormTxt').textContent = String(curPlanName||'NORMAL');
    const mb=document.getElementById('trMenu'), ov=document.getElementById('pauseOv'), rs=document.getElementById('poResume');
    const stop=(e)=>e.stopPropagation();
    ['pointerdown','touchstart','mousedown'].forEach(ev=>{ mb.addEventListener(ev,stop); rs.addEventListener(ev,stop); });
    mb.addEventListener('click',()=>{ if(config.online) return; window.__userPaused=true; ov.style.display='flex'; });
    const fm=document.querySelector('#hudTR .tr-form');
    if(fm){ ['pointerdown','touchstart','mousedown'].forEach(ev=>fm.addEventListener(ev,stop));
      fm.addEventListener('click',()=>{
        let menu=document.getElementById('formMenu');
        if(menu){ menu.remove(); return; }
        if(config.online && config.online.isHost===false) return;
        menu=document.createElement('div'); menu.id='formMenu'; menu.className='form-menu';
        const plans:any[]=((config as any).gamePlans||[]).length?(config as any).gamePlans:[{id:'',name:curPlanName||'NORMAL',style:'normal',tactic:'none'}];
        menu.innerHTML=plans.map((pl:any)=>`<div class="fm-row ${curPlanId===String(pl.id||'')?'on':''}" data-id="${String(pl.id||'').replace(/"/g,'')}"><span style="display:flex;flex-direction:column"><span>${String(pl.name||'').replace(/</g,'&lt;')}</span><small style="opacity:.6;font-size:1.5vh">${(STYLE_LABEL as any)[pl.style]||'NORMAL'} · ${(TACTIC_LABEL as any)[pl.tactic||'none']||''}</small></span>${curPlanId===String(pl.id||'')?'<i>✓</i>':''}</div>`).join('');
        ['pointerdown','touchstart','mousedown'].forEach(ev=>menu.addEventListener(ev,stop));
        menu.querySelectorAll('.fm-row').forEach((r:any,i:number)=>r.addEventListener('click',()=>{ applyGamePlan(plans[i]); menu.remove(); }));
        document.getElementById('hudTR').appendChild(menu);
      });
    }
    const sw=document.getElementById('trSwap'); if(sw){ ['pointerdown','touchstart','mousedown'].forEach(ev=>sw.addEventListener(ev,stop)); sw.addEventListener('click',()=>{ try{ openSubsPanel(); }catch(e){} }); }
    rs.addEventListener('click',()=>{ window.__userPaused=false; ov.style.display='none'; });
  }catch(e){}
})();
(function(){
  const strip=(n)=>String(n||'').replace(/[\u{1F1E6}-\u{1F1FF}\u{1F3F4}\u{E0000}-\u{E007F}]/gu,'').trim();
  const mk=(id,name,short,cc)=>{ const el=document.getElementById(id);
    el.textContent = (short? String(short) : strip(name).slice(0,12)).toUpperCase();
    if(cc){ const im=document.createElement('img'); im.className='sb-flag'; im.src='https://flagcdn.com/w40/'+cc+'.png'; im.onerror=()=>im.remove(); el.parentNode.insertBefore(im, id==='sbHomeName'?el:el.nextSibling); } };
  mk('sbHomeName', config.homeTeamName||L('match.hud.home'), config.homeTeamShort, config.homeFlagCc);
  mk('sbAwayName', config.awayTeamName||L('match.hud.opponent'), config.awayTeamShort, config.awayFlagCc);
})();

// ONLINE PvP (guest-side, 2026-08-24 revize): guest teď ovládá zápas přes STEJNÝ nativní
// #joyZone/#btnZone HUD jako host a klasický zápas -- žádné samostatné provizorní 2D
// tlačítko navíc (dřívější vlastní React overlay v match-3d-view.tsx byl kompletně
// odstraněn). Joystick/tlačítka guestovi jen místo lokální fyziky posílají vstup po síti
// -- viz IS_ONLINE_GUEST větev v registraci tlačítek (touchBtn) o pár řádků níže.

// Skutečná barva dresu — STEJNÝ zdroj pravdy jako createPlayerMesh()'s numColor o pár
// řádků výš, aby VS banner (viz startVsCardSequence()) měl přesně tu barvu, kterou hráči
// doopravdy mají na sobě, ne jen placeholder červená/modrá.
const _homeShirtHex = '#' + new THREE.Color(config.cosmetics?.shirtColor || JERSEY_PRESETS.home.shirt).getHexString();
const _awayShirtHex = '#' + new THREE.Color(config.awayCosmetics?.shirtColor || JERSEY_PRESETS.away.shirt).getHexString();
const TEAMS = {
  H: { name: config.homeTeamName, color:'#c0182a', players: [], logo: (config as any).homeLogoUrl || '/logo.png', shirt: _homeShirtHex },
  A: { name: config.awayTeamName, color:'#1b54c4', players: [], logo: (config as any).awayLogoUrl || '/logo.png', shirt: _awayShirtHex }
};
/* ============================================================
   PITCH 11 — Single-file 3D Football (11v11) prototype
   ============================================================ */

// ---------- Field dimensions (metres-ish) ----------
// 2026-11-22 (EA FC Mobile 1:1 pass): hřiště ×1.3 (bylo 105x68). Brány/vápna/rychlosti zůstávají
// v metrech => víc prostoru, delší přihrávky, nelze prostě oběhnout všechny. Vše ostatní (stadion,
// formace, minimapa, kamera) se odvozuje z FL/FW. Vrátit: 105, 68.
const PITCH_SCALE = 1.8;   // 2026-11-23: hřiště výrazně větší (uživatel: bylo malé), bylo 1.3
const FL = Math.round(105*PITCH_SCALE), FW = Math.round(68*PITCH_SCALE);            // pitch length (X) / width (Z)
const HX = FL/2, HZ = FW/2;         // half-extents
// 2026-09-23 (user request, "zvětšení brány"): +37% on both width and height (within the
// requested 30-40% range) over the real-world 7.32x2.44m goal, so shots on target and
// penalties read as more dangerous/interesting. Every collision/goal-line check in the
// engine (buildGoal, gkSaveSystem, updateBall's crossbar/post checks, PEN_GMZ/PEN_GOAL_H's
// own 1.5x-of-this penalty goal, ...) derives from these two constants, so bumping them
// here is enough -- nothing else needs to change.
const GOAL_W = 7.32*1.37*1.12, GOAL_H = 2.44*1.37*1.12, GOAL_D = 2.4;   // 2026-11-23: brána větší (uživatel: působila miniaturně vůči hráčům)
const GMZ = GOAL_W/2;               // goal mouth half-width
const POST_R = 0.12;
// Penalty brána: o 50 % větší — SKUTEČNĚ (vizuál i kolize, viz buildGoal níže)
// Inicializace po deklaraci GMZ a GOAL_H:
PEN_GMZ = GMZ * 1.3;         // ≈ 5.49m → brána široká ~10.98 m (ze 7.32 m)
PEN_GOAL_H = GOAL_H * 1.3;   // ≈ 3.66m → o 50 % vyšší brána
// 2026-11-24: čáry a vápna škálované s PITCH_SCALE (dřív zůstávaly v reálných metrech => na větším hřišti působily malé)
const BOX_D = 16.5*PITCH_SCALE, BOX_W = 40.32*PITCH_SCALE;  // penalty box
const SIX_D = 5.5*PITCH_SCALE, SIX_W = 18.32*PITCH_SCALE;   // six-yard
const PEN_SPOT = 11;
const CIRCLE_R = 9.15*PITCH_SCALE;
const BALL_R = 0.42;
const PLAY_R = 0.85;                // player body radius
const PLAY_H = 2.4;                 // total visual height

// ---------- Renderer / Scene ----------
// 2026-09-27 (user report: matches still stutter on mobile even after the loading-time
// fix) — with 22+ full skinned characters (player_model.fbx is ~144k verts/mesh) on the
// pitch at once, full-screen MSAA (antialias) and a high device pixel ratio are pure GPU
// fill-rate cost every frame. Detect a touch device (a real phone/tablet, not just a small
// window) and drop both a notch on it — desktop is untouched.
const IS_TOUCH_DEVICE = (typeof navigator !== 'undefined') &&
  (((navigator as any).maxTouchPoints || 0) > 0 || (typeof window !== 'undefined' && 'ontouchstart' in window));
const renderer = new THREE.WebGLRenderer({ antialias: !IS_TOUCH_DEVICE, powerPreference:'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, IS_TOUCH_DEVICE ? 1.4 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.style.filter = 'saturate(1.28) contrast(1.1) brightness(1.03)'; // sharper, punchier colours like FC Mobile
try{ document.addEventListener('error', (ev:any)=>{ const t=ev.target; if(t&&t.tagName==='IMG'&&/wikimedia/.test(t.src||'')){ t.style.visibility='hidden'; } }, true); }catch(e){}
document.getElementById('wrap').insertBefore(renderer.domElement, document.getElementById('scoreboard'));

const scene = new THREE.Scene();
// 2026-11-22: světlejší noční stadion (EA má osvětlené tribuny, ne černou díru okolo hřiště)
scene.background = new THREE.Color(0x1d2f4d);
scene.fog = new THREE.Fog(0x1d2f4d, 150, 300);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth/window.innerHeight, 0.5, 600);
camera.position.set(0, 52, 75);
camera.lookAt(0,0,0);

// ---------- Lights ----------
scene.add(new THREE.HemisphereLight(0xe4ecff, 0x4a7a40, 1.55));
const sun = new THREE.DirectionalLight(0xfff6e0, 1.0);
sun.position.set(40, 90, 30);
scene.add(sun);
const sun2 = new THREE.DirectionalLight(0xcfe0ff, 0.3);
sun2.position.set(-50, 60, -40);
scene.add(sun2);

// ============================================================
//  SYNTHESIZED AUDIO (Web Audio API — no external files)
// ============================================================
let AC=null, masterGain=null, noiseBuf=null, audioStarted=false;
function audioInit(){
  if(AC) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if(!Ctx) return;
  AC = new Ctx();
  masterGain = AC.createGain(); masterGain.gain.value=0.55; masterGain.connect(AC.destination);
  const n = Math.floor(AC.sampleRate*1.2);
  noiseBuf = AC.createBuffer(1, n, AC.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for(let i=0;i<n;i++) d[i]=Math.random()*2-1;
}
function unlockAudio(){
  audioInit();
  if(AC && AC.state==='suspended') AC.resume();
  if(AC && !audioStarted){ audioStarted=true; sfxWhistle(); }  // kick-off whistle on first interaction
}
['pointerdown','touchstart','keydown'].forEach(ev=>
  window.addEventListener(ev, unlockAudio, {passive:true}));

// ============================================================
//  MP3 SOUNDTRACK SYSTÉM (intro + match music + goal horn)
// ============================================================
let _introAudio = null;       // match_intro.mp3
let _matchAudio = null;       // aktuálně hrající match track
let _matchMusicStarted = false;
const MATCH_TRACKS = ['/sounds/match.mp3', '/sounds/match-2.mp3', '/sounds/match-3.mp3'];
let _lastMatchTrack = -1;

function _createAudio(src, volume, loop){
  try {
    const a = new Audio(src);
    a.volume = volume;
    a.loop = loop;
    a.preload = 'auto';
    return a;
  } catch(e){ return null; }
}

// Plynulý fade-out a stop audio elementu — vždy nejdřív odmaž onended aby se nespustil další track
function _fadeOutStop(audio, durationMs){
  if(!audio) return;
  // KRITICKÉ: Okamžitě odmaž callback, než začne fade — zabrání spuštění dalšího tracku
  try{ audio.onended = null; }catch(e){}
  const step = audio.volume / (durationMs / 50);
  const iv = setInterval(()=>{
    if(!audio) { clearInterval(iv); return; }
    audio.volume = Math.max(0, audio.volume - step);
    if(audio.volume <= 0){
      clearInterval(iv);
      try{ audio.pause(); audio.currentTime=0; } catch(e){}
    }
  }, 50);
}

// Spustí intro hudbu NAHLAS — hymna při nástupu hráčů z tunelu
function startIntroMusic(){
  if(_introAudio || SKIP_INTRO) return;
  _introAudio = _createAudio('/sounds/match_intro.mp3', 0.9, false);
  if(_introAudio) _introAudio.play().catch(()=>{});
}

// Zastaví intro hudbu a nastartuje match music loop
function stopIntroStartMatch(){
  _fadeOutStop(_introAudio, 1500);
  _introAudio = null;
  setTimeout(startMatchMusic, 800);
}

// Spustí náhodný match track, po skončení přejde na další
function startMatchMusic(){
  if(_matchMusicStarted && _matchAudio && !_matchAudio.paused) return;
  _matchMusicStarted = true;
  _playNextMatchTrack();
}

// Globální příznak: pokud true, žádné další audio tracky se nespustí (engine byl zničen)
let _audioDestroyed = false;

function _playNextMatchTrack(){
  if(_audioDestroyed) return; // Engine byl zničen — nespouštěj nic
  // Odmaž onended ze starého elementu PŘED pausou
  if(_matchAudio){ try{ _matchAudio.onended=null; _matchAudio.pause(); }catch(e){} }
  let idx;
  do { idx = Math.floor(Math.random() * MATCH_TRACKS.length); }
  while(MATCH_TRACKS.length > 1 && idx === _lastMatchTrack);
  _lastMatchTrack = idx;
  _matchAudio = _createAudio(MATCH_TRACKS[idx], 0.18, false);
  if(_matchAudio){
    _matchAudio.play().catch(()=>{});
    // Callback kontroluje příznak zničení — pokud engine skončil, nespustí se
    _matchAudio.onended = ()=>{ if(!_audioDestroyed) _playNextMatchTrack(); };
  }
}

// Gólová siréna
function playGoalHorn(){
  const horn = _createAudio('/sounds/horn.mp3', 0.75, false);
  if(horn) horn.play().catch(()=>{});
}

// Hook na první interakci — spustíme intro music (pokud ještě běží intro)
const _origUnlockAudio = unlockAudio;
function unlockAudioWithMusic(){
  _origUnlockAudio();
  if(isIntroScene) startIntroMusic();
  else startMatchMusic();
}
// Přepíšeme listenery aby volali novou funkci
['pointerdown','touchstart','keydown'].forEach(ev=>{
  window.removeEventListener(ev, unlockAudio);
  window.addEventListener(ev, unlockAudioWithMusic, {passive:true, once:true});
});


// tap the grass: take a corner, throw-in, or play an automatic through ball into space
window.addEventListener('pointerdown', e=>{
  // ABSOLUTNÍ ZÁMEK: během penaltového rozstřelu (host i online guest spectator) nepouštíme
  // žádné herní logiky (roh/vhazování/přihrávka do prostoru) -- viz _onPenPointerDown/Up.
  if(isPenaltyShootout || isPenaltyShootoutGuestView) return;
  if(cornerActive){ takeCorner(e.clientX, e.clientY); return; }
  // Ignoruj herní HUD tlačítka NEBO React tlačítka označená data-noengine
  if(e.target && e.target.closest){
    if(e.target.closest('#btnZone, #joyZone, #hint')) return;
    if(e.target.closest('[data-noengine]')) return;
  }
  if(penaltyActive){ if(spTeam==='H') takePenalty(e.clientX, e.clientY); return; }
  if(freeKickActive){ if(spTeam==='H'){ _fkPath=[{x:e.clientX,y:e.clientY}]; _fkT0=performance.now(); } return; }   // výstřel až při pustění prstu (tah = zakroucení)
  if(throwInActive){ if(throwInTeam==='H') takeThrowIn(e.clientX, e.clientY); return; }
  // Ťuknutí na trávník během hry záměrně nedělá NIČEHO — přihrávky a centryjen přes tlačítko PASS
}, true);

// low thud/pop when the ball is struck
function sfxKick(){
  if(!AC) return; const t=AC.currentTime;
  const o=AC.createOscillator(), g=AC.createGain();
  o.type='triangle';
  o.frequency.setValueAtTime(170,t); o.frequency.exponentialRampToValueAtTime(52,t+0.12);
  g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.95,t+0.005);
  g.gain.exponentialRampToValueAtTime(0.0001,t+0.17);
  o.connect(g); g.connect(masterGain); o.start(t); o.stop(t+0.19);
  // short noisy click for the "contact"
  const ns=AC.createBufferSource(); ns.buffer=noiseBuf;
  const lp=AC.createBiquadFilter(); lp.type='lowpass'; lp.frequency.value=500;
  const ng=AC.createGain();
  ng.gain.setValueAtTime(0.5,t); ng.gain.exponentialRampToValueAtTime(0.0001,t+0.06);
  ns.connect(lp); lp.connect(ng); ng.connect(masterGain); ns.start(t); ns.stop(t+0.08);
}
// sharp dual-tone referee whistle (with a trill)
function sfxWhistle(){
  if(!AC) return; const t=AC.currentTime;
  function pip(start,dur){
    const o=AC.createOscillator(), o2=AC.createOscillator(), g=AC.createGain();
    o.type='sine'; o2.type='sine'; o.frequency.value=3050; o2.frequency.value=3300;
    const lfo=AC.createOscillator(), lg=AC.createGain();   // trill
    lfo.type='sine'; lfo.frequency.value=45; lg.gain.value=130;
    lfo.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
    g.gain.setValueAtTime(0.0001,start); g.gain.linearRampToValueAtTime(0.5,start+0.02);
    g.gain.setValueAtTime(0.5,start+dur-0.04); g.gain.exponentialRampToValueAtTime(0.0001,start+dur);
    o.connect(g); o2.connect(g); g.connect(masterGain);
    o.start(start); o2.start(start); lfo.start(start);
    o.stop(start+dur); o2.stop(start+dur); lfo.stop(start+dur);
  }
  pip(t,0.16); pip(t+0.22,0.30);
}
// white-noise crowd cheer that swells and fades over ~2.6s
function sfxCheer(){
  if(!AC) return; const t=AC.currentTime;
  const ns=AC.createBufferSource(); ns.buffer=noiseBuf; ns.loop=true;
  const bp=AC.createBiquadFilter(); bp.type='bandpass'; bp.frequency.value=850; bp.Q.value=0.6;
  const g=AC.createGain();
  g.gain.setValueAtTime(0.0001,t);
  g.gain.linearRampToValueAtTime(0.55,t+0.9);
  g.gain.linearRampToValueAtTime(0.45,t+1.7);
  g.gain.exponentialRampToValueAtTime(0.0001,t+2.7);
  ns.connect(bp); bp.connect(g); g.connect(masterGain); ns.start(t); ns.stop(t+2.8);
}
// quick descending swoosh for a slide tackle
function sfxTackle(){
  if(!AC) return; const t=AC.currentTime;
  const ns=AC.createBufferSource(); ns.buffer=noiseBuf;
  const bp=AC.createBiquadFilter(); bp.type='bandpass'; bp.Q.value=1.3;
  bp.frequency.setValueAtTime(2400,t); bp.frequency.exponentialRampToValueAtTime(280,t+0.26);
  const g=AC.createGain();
  g.gain.setValueAtTime(0.0001,t); g.gain.linearRampToValueAtTime(0.5,t+0.03);
  g.gain.exponentialRampToValueAtTime(0.0001,t+0.28);
  ns.connect(bp); bp.connect(g); g.connect(masterGain); ns.start(t); ns.stop(t+0.3);
}
// longer "shhh" grass slide for sliding tackles
function sfxSlide(){
  if(!AC) return; const t=AC.currentTime;
  const ns=AC.createBufferSource(); ns.buffer=noiseBuf; ns.loop=true;
  const bp=AC.createBiquadFilter(); bp.type='bandpass'; bp.Q.value=0.8;
  bp.frequency.setValueAtTime(1400,t); bp.frequency.exponentialRampToValueAtTime(500,t+0.55);
  const hp=AC.createBiquadFilter(); hp.type='highpass'; hp.frequency.value=300;
  const g=AC.createGain();
  g.gain.setValueAtTime(0.0001,t); g.gain.linearRampToValueAtTime(0.4,t+0.05);
  g.gain.setValueAtTime(0.4,t+0.35); g.gain.exponentialRampToValueAtTime(0.0001,t+0.6);
  ns.connect(hp); hp.connect(bp); bp.connect(g); g.connect(masterGain);
  ns.start(t); ns.stop(t+0.62);
}

// ---------- Pitch texture (lines drawn to canvas) ----------
function makePitchTexture(){
  const HX = 52.5, HZ = 34, FL = 105, FW = 68;   // 2026-11-23: kreslí se v 'reálných' metrech 105x68, textura se natáhne na (zvětšené) hřiště
  const W = 2100, H = 1360;               // 20px / metre
  const s = 20;
  const c = document.createElement('canvas'); c.width=W; c.height=H;
  const g = c.getContext('2d');
  // mowing stripes (2026-11-23 v2: realistická tráva – široké pruhy s měkkými hranami, mramorování,
  // jemné zrno stébel, tmavší okraje; ne plochá neonová zelená)
  let _seed=1337; const _r=()=>{ _seed=(_seed*16807)%2147483647; return _seed/2147483647; };
  const stripes = 18, sw = W/stripes;
  g.fillStyle='#5fae40'; g.fillRect(0,0,W,H);
  for(let i=0;i<stripes;i++){
    const light=(i%2===0);
    const gr=g.createLinearGradient(i*sw,0,(i+1)*sw,0);
    // měkká hrana: pruh se k okrajům mírně prolíná (stébla sklopená různým směrem)
    gr.addColorStop(0, light?'#6cbd48':'#58a63b');
    gr.addColorStop(.18, light?'#76c850':'#5fb040');
    gr.addColorStop(.82, light?'#76c850':'#5fb040');
    gr.addColorStop(1, light?'#6cbd48':'#58a63b');
    g.fillStyle=gr; g.fillRect(i*sw,0,sw+1,H);
  }
  // mramorování: velké měkké skvrny světlejší/tmavší trávy
  for(let i=0;i<260;i++){
    const x=_r()*W, y=_r()*H, rr=40+_r()*170;
    const bl=g.createRadialGradient(x,y,0,x,y,rr);
    const lt=_r()<0.5;
    bl.addColorStop(0, lt?'rgba(150,210,90,0.10)':'rgba(20,70,25,0.12)'); bl.addColorStop(1,'rgba(0,0,0,0)');
    g.fillStyle=bl; g.fillRect(x-rr,y-rr,rr*2,rr*2);
  }
  // zrno: tisíce krátkých stébel různého odstínu
  for(let i=0;i<90000;i++){
    const x=_r()*W, y=_r()*H, l=2+_r()*6, a=(_r()-0.5)*1.0, k=_r();
    g.strokeStyle = k<0.35 ? 'rgba(200,235,120,0.10)' : (k<0.7 ? 'rgba(15,60,20,0.16)' : 'rgba(80,150,50,0.12)');
    g.lineWidth=1;
    g.beginPath(); g.moveTo(x,y); g.lineTo(x+Math.sin(a)*l, y-Math.cos(a)*l); g.stroke();
  }
  // stíny střešní konstrukce (jako v EA: tmavá mříž přes vzdálenější polovinu hřiště)
  g.save(); g.beginPath(); g.rect(0,0,W,H*0.34); g.clip();
  g.strokeStyle='rgba(10,40,12,0.16)'; g.lineWidth=26;
  for(let x=-H; x<W+H; x+=210){ g.beginPath(); g.moveTo(x,0); g.lineTo(x+H*0.34*1.2,H*0.34); g.stroke(); g.beginPath(); g.moveTo(x+210,0); g.lineTo(x+210-H*0.34*1.2,H*0.34); g.stroke(); }
  g.fillStyle='rgba(10,40,12,0.10)'; g.fillRect(0,0,W,H*0.05);
  g.restore();
  // ošlapané plochy u branek, u středu hřiště a u rohů; tmavší lem u lajn
  [-1,1].forEach(sg=>{ const gp=g.createRadialGradient(W/2+sg*W*0.45,H/2,10,W/2+sg*W*0.45,H/2,H*0.24); gp.addColorStop(0,'rgba(120,120,50,0.30)'); gp.addColorStop(1,'rgba(120,120,50,0)'); g.fillStyle=gp; g.fillRect(0,0,W,H); });
  { const cp=g.createRadialGradient(W/2,H/2,5,W/2,H/2,H*0.14); cp.addColorStop(0,'rgba(120,120,50,0.18)'); cp.addColorStop(1,'rgba(120,120,50,0)'); g.fillStyle=cp; g.fillRect(0,0,W,H); }
  { const vg=g.createRadialGradient(W/2,H/2,H*0.35,W/2,H/2,W*0.58); vg.addColorStop(0,'rgba(0,0,0,0)'); vg.addColorStop(1,'rgba(8,40,12,0.12)'); g.fillStyle=vg; g.fillRect(0,0,W,H); }
  // line drawing helpers (origin at field centre)
  const cx=W/2, cy=H/2;
  g.strokeStyle='rgba(255,255,255,.92)'; g.lineWidth=4; g.lineJoin='round';
  function rectM(xm,zm,wm,hm){ g.strokeRect(cx+xm*s, cy+zm*s, wm*s, hm*s); }
  // outer boundary
  rectM(-HX,-HZ, FL, FW);
  // halfway line
  g.beginPath(); g.moveTo(cx, cy-HZ*s); g.lineTo(cx, cy+HZ*s); g.stroke();
  // centre circle + spot
  g.beginPath(); g.arc(cx, cy, CIRCLE_R*s, 0, Math.PI*2); g.stroke();
  g.fillStyle='#fff'; g.beginPath(); g.arc(cx,cy,5,0,Math.PI*2); g.fill();
  // boxes both ends
  [-1,1].forEach(sgn=>{
    const gx = sgn*HX;
    // penalty box
    rectM(sgn===1? HX-BOX_D : -HX, -BOX_W/2, BOX_D, BOX_W);
    // six yard
    rectM(sgn===1? HX-SIX_D : -HX, -SIX_W/2, SIX_D, SIX_W);
    // penalty spot
    const px = cx + (sgn*(HX-PEN_SPOT))*s;
    g.fillStyle='#fff'; g.beginPath(); g.arc(px, cy, 5, 0, Math.PI*2); g.fill();
    // penalty arc
    g.beginPath();
    const a = Math.acos(Math.max(-1, Math.min(1, (BOX_D-PEN_SPOT)/CIRCLE_R)));
    if(sgn===1) g.arc(px, cy, CIRCLE_R*s, Math.PI-a, Math.PI+a);
    else        g.arc(px, cy, CIRCLE_R*s, -a, a);
    g.stroke();
  });
  // corner arcs
  const corners=[[-HX,-HZ,0],[HX,-HZ,Math.PI*0.5],[HX,HZ,Math.PI],[-HX,HZ,Math.PI*1.5]];
  corners.forEach(([xm,zm,rot])=>{
    g.beginPath(); g.arc(cx+xm*s, cy+zm*s, 1*s, rot, rot+Math.PI/2); g.stroke();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8; tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const pitchGeo = new THREE.PlaneGeometry(FL, FW);
const pitchMat = new THREE.MeshLambertMaterial({ map: makePitchTexture() });
try{ // jemný reliéf stébel (opakovaná šumová textura)
  const bc=document.createElement('canvas'); bc.width=bc.height=256; const bg=bc.getContext('2d');
  bg.fillStyle='#808080'; bg.fillRect(0,0,256,256);
  let sd=99; const rr=()=>{ sd=(sd*16807)%2147483647; return sd/2147483647; };
  for(let i=0;i<5000;i++){ const x=rr()*256,y=rr()*256,l=2+rr()*5; bg.strokeStyle=rr()<.5?'rgba(255,255,255,.35)':'rgba(0,0,0,.35)'; bg.lineWidth=1; bg.beginPath(); bg.moveTo(x,y); bg.lineTo(x+(rr()-.5)*2,y-l); bg.stroke(); }
  const bt=new THREE.CanvasTexture(bc); bt.wrapS=bt.wrapT=THREE.RepeatWrapping; bt.repeat.set(FL/3,FW/3); bt.anisotropy=4;
  pitchMat.bumpMap=bt; pitchMat.bumpScale=0.5; pitchMat.needsUpdate=true;
}catch(e){}
const pitch = new THREE.Mesh(pitchGeo, pitchMat);
pitch.rotation.x = -Math.PI/2;
scene.add(pitch);

// grass surround
const surround = new THREE.Mesh(
  new THREE.PlaneGeometry(FL+60, FW+50),
  new THREE.MeshLambertMaterial({ color:0x3a8a32 })
);
surround.rotation.x=-Math.PI/2; surround.position.y=-0.02;
scene.add(surround);

// ---------- Goals ----------
function buildGoal(sgn, gw=GOAL_W, gh=GOAL_H){
  const grp = new THREE.Group();
  const gx = sgn*HX;
  const gmz = gw/2;
  const postMat = new THREE.MeshStandardMaterial({ color:0xffffff, roughness:.5, metalness:.1 });
  const postGeo = new THREE.CylinderGeometry(POST_R, POST_R, gh, 10);
  // uprights
  [-gmz, gmz].forEach(z=>{
    const p = new THREE.Mesh(postGeo, postMat);
    p.position.set(gx, gh/2, z); grp.add(p);
  });
  // crossbar
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(POST_R, POST_R, gw+POST_R*2, 10), postMat);
  bar.rotation.x = Math.PI/2; bar.position.set(gx, gh, 0); grp.add(bar);
  // back posts
  const backX = gx + sgn*GOAL_D;
  [-gmz, gmz].forEach(z=>{
    const p = new THREE.Mesh(new THREE.CylinderGeometry(POST_R*0.7,POST_R*0.7,gh,8), postMat);
    p.position.set(backX, gh/2, z); grp.add(p);
  });
  // netting (semi-transparent grid via shader-ish material)
  const netMat = new THREE.MeshBasicMaterial({ color:0xffffff, transparent:true, opacity:.14, side:THREE.DoubleSide, depthWrite:false });
  // 2026-11-28: celá síť (zadní + obě boční + horní) je jedna propojená slupka ve světových souřadnicích;
  // všechny vrcholy (plochy i mřížka) se deformují stejnou funkcí disp() v updateNets(), takže se při zásahu táhnou společně.
  const NX=20, NY=8, SX=10;
  const tris:number[]=[]; const lv:number[]=[];
  const addGrid=(nu:number,nv:number,P:(u:number,v:number)=>number[])=>{
    const base=tris.length/3;
    for(let j=0;j<=nv;j++) for(let i=0;i<=nu;i++){ const q=P(i/nu,j/nv); tris.push(q[0],q[1],q[2]); }
    const idx:number[]=[]; const id=(i:number,j:number)=>base+j*(nu+1)+i;
    for(let j=0;j<nv;j++) for(let i=0;i<nu;i++){ idx.push(id(i,j),id(i+1,j),id(i,j+1), id(i+1,j),id(i+1,j+1),id(i,j+1)); }
    for(let j=0;j<=nv;j++) for(let i=0;i<nu;i++){ const a=P(i/nu,j/nv), b=P((i+1)/nu,j/nv); lv.push(a[0],a[1],a[2],b[0],b[1],b[2]); }
    for(let i=0;i<=nu;i++) for(let j=0;j<nv;j++){ const a=P(i/nu,j/nv), b=P(i/nu,(j+1)/nv); lv.push(a[0],a[1],a[2],b[0],b[1],b[2]); }
    return idx;
  };
  const allIdx:number[]=[];
  allIdx.push(...addGrid(NX,NY,(u,v)=>[backX, gh*v, -gmz+gw*u]));                       // zadní síť
  [-gmz,gmz].forEach(z=>{ allIdx.push(...addGrid(SX,NY,(u,v)=>[gx+sgn*GOAL_D*u, gh*v, z])); });   // boční sítě
  allIdx.push(...addGrid(SX,NX,(u,v)=>[gx+sgn*GOAL_D*u, gh, -gmz+gw*v]));              // horní síť
  const netGeo = new THREE.BufferGeometry();
  netGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris),3)); netGeo.setIndex(allIdx);
  grp.add(new THREE.Mesh(netGeo, netMat));
  const lmat = new THREE.LineBasicMaterial({ color:0xffffff, transparent:true, opacity:.3 });
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lv),3));
  grp.add(new THREE.LineSegments(lg, lmat));
  const net = { amp:0, cy:0, cz:0, wob:0, dirty:false, backX, gh, gmz, gx, sgn,
    plane:netGeo, planeBase:(netGeo.getAttribute('position').array as Float32Array).slice(),
    lines:lg, linesBase:(lg.getAttribute('position').array as Float32Array).slice() };
  scene.add(grp);
  return { sgn, gx, grp, net };
}
const goalHome = buildGoal(1);   // away defends... see note below
const goalAway = buildGoal(-1);
// Zvětšené brány POUZE pro penaltový rozstřel — SKUTEČNÝ 3D model o velikosti
// PEN_GMZ/PEN_GOAL_H (žádná fingovaná kolize v neviditelném prostoru).
// Skryté, dokud je startPenaltyShootout() nezobrazí; normální zápas je nepoužívá.
const goalHomePen = buildGoal(1, PEN_GMZ*2, PEN_GOAL_H);
const goalAwayPen = buildGoal(-1, PEN_GMZ*2, PEN_GOAL_H);
goalHomePen.grp.visible = false;
goalAwayPen.grp.visible = false;
// HOME attacks +X (scores in goal at +HX). AWAY attacks -X.

// ---------- Stadium (cheap stands) ----------
function makeCrowdTex(base){
  const c=document.createElement('canvas'); c.width=128;c.height=128;
  const g=c.getContext('2d'); g.fillStyle=base; g.fillRect(0,0,128,128);
  for(let i=0;i<900;i++){
    g.fillStyle='hsl('+(Math.random()*360|0)+','+(40+Math.random()*40|0)+'%,'+(45+Math.random()*30|0)+'%)';
    g.fillRect(Math.random()*128|0, Math.random()*128|0, 2,2);
  }
  const t=new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; return t;
}
const crowdTex = makeCrowdTex('#161d2a');
function makeBoardTex(){
  const c=document.createElement('canvas'); c.width=1024; c.height=96;
  const g=c.getContext('2d');
  g.fillStyle='#080d14'; g.fillRect(0,0,1024,96);
  const words=['FC MOBILE','GOAL','CHAMPIONS','FC MOBILE','3D LIGA','GOAL'];
  const cols =['#33e6ff','#ffe23d','#ff4d6d','#33e6ff','#46e36b','#ffe23d'];
  g.font='bold 56px Arial'; g.textBaseline='middle';
  let x=24, i=0;
  while(x<1024){ const w=words[i%words.length], col=cols[i%cols.length];
    g.fillStyle=col; g.shadowColor=col; g.shadowBlur=20; g.fillText(w, x, 52);
    g.shadowBlur=0; x += g.measureText(w).width + 64; i++; }
  return new THREE.CanvasTexture(c);
}
const _goalBoardMeshes: any[] = [];  // bannery přímo za oběma bránami — schovají se při penaltě

function buildBoards(){
  const grp=new THREE.Group();
  function board(w, x, z, ry, rep, isGoalEnd=false){
    const t=makeBoardTex(); t.wrapS=THREE.RepeatWrapping; t.repeat.set(rep,1);
    const m=new THREE.Mesh(new THREE.PlaneGeometry(w,1.4),
      new THREE.MeshBasicMaterial({map:t, side:THREE.DoubleSide}));
    m.position.set(x,0.7,z); m.rotation.y=ry; grp.add(m);
    if(isGoalEnd) _goalBoardMeshes.push(m);
  }

  const TUNNEL_GAP = 14;
  const halfBoard = (FL - TUNNEL_GAP) / 2;
  const halfOffset = TUNNEL_GAP / 2 + halfBoard / 2;
  board(halfBoard, -halfOffset,  HZ+1.4, Math.PI, halfBoard/9);
  board(halfBoard,  halfOffset,  HZ+1.4, Math.PI, halfBoard/9);

  board(FL, 0, -HZ-1.4, 0, FL/9);
  // Koncové bandy: vzadu ZA sítí (dřív x=HX+1.4 = uvnitř brány a zakrývaly ji) a s mezerou za brankou, aby nikdy nezakrývaly gól/replay
  {
    const gapH = GMZ + 4, seg = HZ - gapH, off = gapH + seg/2, bx = HX + GOAL_D + 1.2;
    for(const sz of [1,-1]){
      board(seg,  bx, sz*off,  Math.PI/2, seg/9, true);
      board(seg, -bx, sz*off, -Math.PI/2, seg/9, true);
    }
  }
  scene.add(grp);
}
// 2026-11-23 (EA FC Mobile parity): tiered, stepped stands that start right behind the
// advertising boards (like FC Mobile's tight bowl) instead of a flat box wall far away with
// a floating crowd. Seats sit ON the steps. Near side (+z) keeps a gap for the player tunnel.
const ST_D0 = 7, ST_ROWS = 13, ST_RD = 1.6, ST_RH = 1.0, TUNNEL_HALF = 5.5;
function buildCrowd(){
  const cube=new THREE.BoxGeometry(0.62,1.0,0.5);
  const mat =new THREE.MeshLambertMaterial({});
  const pos=[];
  // side: 'z' stands (long, along x) or 'x' stands (ends, along z); sg = +1/-1
  function fill(axis, sg, aMin, aMax, gap){
    const step=1.05;
    for(let r=0;r<ST_ROWS;r++){
      const depth=ST_D0 + r*ST_RD + ST_RD*0.5;
      const y=(r+1)*ST_RH + 0.5;
      for(let a=aMin; a<=aMax; a+=step){
        if(gap && Math.abs(a)<TUNNEL_HALF+0.6) continue;
        if(Math.random()<0.07) continue;
        const j=(Math.random()-0.5)*0.25;
        if(axis==='z') pos.push([a+j, y, sg*(HZ+depth)]);
        else           pos.push([sg*(HX+depth), y, a+j]);
      }
    }
  }
  const zr=HX+ST_D0+ST_ROWS*ST_RD-1;
  fill('z', +1, -zr, zr, true);
  fill('z', -1, -zr, zr, false);
  fill('x', +1, -HZ-5, HZ+5, false);
  fill('x', -1, -HZ-5, HZ+5, false);
  // 2026-11-23: spectators = torso + head (instanced), muted fan-wear palette with team-colour blocks
  // (home/blue-white at -x end, away/red at +x end), skin-tone heads, subtle per-seat sway-free jitter.
  const torso=new THREE.BoxGeometry(0.55,0.62,0.38); torso.translate(0,-0.12,0);
  const headG=new THREE.SphereGeometry(0.17,6,5); headG.translate(0,0.34,0);
  const inst=new THREE.InstancedMesh(torso, mat, pos.length);
  const heads=new THREE.InstancedMesh(headG, new THREE.MeshLambertMaterial({}), pos.length);
  const m=new THREE.Matrix4(), col=new THREE.Color();
  const palette=[0x4a4f66,0x6a5a7a,0xcfd3da,0x8a93a8,0x2c303c,0x9a8f6a,0x7c8c84,0x7a7f88,0x9b6a6a,0x5b4f7a];
  const skin=[0xf1c9a5,0xd9a273,0xb97a4b,0x8d5a36,0x5e3a22,0xe8b894];
  const hh=new THREE.Color();
  for(let i=0;i<pos.length;i++){
    const ry=(pos[i][2]>0?Math.PI:0);
    // face the pitch: long stands look along z, end stands along x
    const faceY = Math.abs(pos[i][2])>HZ+3 ? (pos[i][2]>0?Math.PI:0) : (pos[i][0]>0?-Math.PI/2:Math.PI/2);
    m.makeRotationY(faceY); m.setPosition(pos[i][0],pos[i][1],pos[i][2]); inst.setMatrixAt(i,m); heads.setMatrixAt(i,m);
    const side=pos[i][0]>0?1:-1, r=Math.random();
    if(r<0.2) col.setHex(side<0?0x7fb0dc:0xc65a60);       // team shirts (blue-white home, red away)
    else if(r<0.5) col.setHex(0xe4e7ec);
    else col.setHex(palette[(Math.random()*palette.length)|0]);
    col.multiplyScalar(0.7+Math.random()*0.3); inst.setColorAt(i,col);
    hh.setHex(skin[(Math.random()*skin.length)|0]); hh.multiplyScalar(0.85+Math.random()*0.2); heads.setColorAt(i,hh);
  }
  inst.instanceMatrix.needsUpdate=true; heads.instanceMatrix.needsUpdate=true;
  if(inst.instanceColor) inst.instanceColor.needsUpdate=true; if(heads.instanceColor) heads.instanceColor.needsUpdate=true;
  scene.add(inst); scene.add(heads);
}

let _haloT:any=null;
function _haloTex(){ if(_haloT) return _haloT; const c=document.createElement('canvas'); c.width=c.height=128; const g=c.getContext('2d');
  const r=g.createRadialGradient(64,64,2,64,64,64); r.addColorStop(0,'rgba(255,255,235,1)'); r.addColorStop(.25,'rgba(255,245,200,.45)'); r.addColorStop(1,'rgba(255,240,190,0)');
  g.fillStyle=r; g.fillRect(0,0,128,128); _haloT=new THREE.CanvasTexture(c); return _haloT; }
function _seatTex(vertical){
  // 2026-11-23: plastic seats in club-ish blocks + dark aisle every 8 m (replaces the flat slab colour)
  const c=document.createElement('canvas'); c.width=vertical?32:256; c.height=vertical?256:32;
  const g=c.getContext('2d'); const L=256;
  const px=(a,w,col)=>{ g.fillStyle=col; if(vertical) g.fillRect(0,a,32,w); else g.fillRect(a,0,w,32); };
  px(0,L,'#262d40');
  const cols=['#46526e','#4c5978','#5b6683','#46526e','#4c5978','#566280','#5b6683','#4c5978'];
  for(let i=0;i<16;i++){ const col=cols[(i>>1)%cols.length]; px(12+i*14.5,10,col); }
  px(0,9,'#10151f'); px(L-3,3,'#10151f');
  const t=new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4; return t;
}
function _skyDome(){
  const c=document.createElement('canvas'); c.width=16; c.height=256; const g=c.getContext('2d');
  const gr=g.createLinearGradient(0,0,0,256);
  gr.addColorStop(0,'#0a1426'); gr.addColorStop(.55,'#1c3358'); gr.addColorStop(.85,'#3a5f93'); gr.addColorStop(1,'#5b83b8');
  g.fillStyle=gr; g.fillRect(0,0,16,256);
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace;
  const m=new THREE.Mesh(new THREE.SphereGeometry(420,24,16), new THREE.MeshBasicMaterial({map:t, side:THREE.BackSide, fog:false, depthWrite:false}));
  return m;
}
function buildStands(){
  const grp=new THREE.Group();
  const _seatZ=_seatTex(false), _seatX=_seatTex(true);
  const stepMat=new THREE.MeshLambertMaterial({ color:0xffffff, map:_seatZ });
  const stepMatX=new THREE.MeshLambertMaterial({ color:0xffffff, map:_seatX });
  grp.add(_skyDome());
  const wallMat=new THREE.MeshLambertMaterial({ color:0x2a3247 });
  const roofMat=new THREE.MeshLambertMaterial({ color:0x8892a6 });
  const zr=HX+ST_D0+ST_ROWS*ST_RD-1;
  // one slab per row; axis 'z' = long stand along x, 'x' = end stand along z
  function slabs(axis, sg, aMin, aMax, gap){
    for(let r=0;r<ST_ROWS;r++){
      const h=(r+1)*ST_RH, depth=ST_D0 + r*ST_RD + ST_RD/2;
      const segs = gap ? [[aMin,-TUNNEL_HALF],[TUNNEL_HALF,aMax]] : [[aMin,aMax]];
      for(const [lo,hi] of segs){
        const len=hi-lo, mid=(lo+hi)/2;
        const geo=new THREE.BoxGeometry(axis==='z'?len:ST_RD, h, axis==='z'?ST_RD:len);
        const uv=geo.attributes.uv; for(let k=0;k<uv.count;k++){ if(axis==='z') uv.setX(k, uv.getX(k)*len/8); else uv.setY(k, uv.getY(k)*len/8); }
        const mesh=new THREE.Mesh(geo, axis==='z'?stepMat:stepMatX);
        if(axis==='z') mesh.position.set(mid, h/2, sg*(HZ+depth));
        else           mesh.position.set(sg*(HX+depth), h/2, mid);
        grp.add(mesh);
      }
    }
    // back wall
    const bd=ST_D0+ST_ROWS*ST_RD+0.5, bh=ST_ROWS*ST_RH+6;
    const bg=new THREE.BoxGeometry(axis==='z'?(aMax-aMin):1, bh, axis==='z'?1:(aMax-aMin));
    const bw=new THREE.Mesh(bg, wallMat);
    if(axis==='z') bw.position.set((aMin+aMax)/2, bh/2, sg*(HZ+bd));
    else           bw.position.set(sg*(HX+bd), bh/2, (aMin+aMax)/2);
    grp.add(bw);
  }
  slabs('z', +1, -zr, zr, true);
  slabs('z', -1, -zr, zr, false);
  slabs('x', +1, -HZ-5, HZ+5, false);
  slabs('x', -1, -HZ-5, HZ+5, false);
  // roofs (not over the near +z side: the broadcast camera sits above it)
  const roofY=ST_ROWS*ST_RH+7.5, rd0=ST_D0+4, rd1=ST_D0+ST_ROWS*ST_RD+1, rl=rd1-rd0;
  const rz=new THREE.Mesh(new THREE.BoxGeometry(zr*2, 0.6, rl), roofMat);
  rz.position.set(0, roofY, -(HZ+rd0+rl/2)); grp.add(rz);
  [+1,-1].forEach(sg=>{
    const re=new THREE.Mesh(new THREE.BoxGeometry(rl, 0.6, (HZ+5)*2), roofMat);
    re.position.set(sg*(HX+rd0+rl/2), roofY, 0); grp.add(re);
  });
  // roof fascia glow + underside lamps (lit canopy like FC Mobile)
  const fasciaMat=new THREE.MeshBasicMaterial({ color:0xe8f2ff });
  const lampMat=new THREE.MeshBasicMaterial({ color:0xfff3cf });
  const fz=new THREE.Mesh(new THREE.BoxGeometry(zr*2,0.5,0.25), fasciaMat); fz.position.set(0,roofY-0.5,-(HZ+rd0)); grp.add(fz);
  [+1,-1].forEach(sg=>{ const fe=new THREE.Mesh(new THREE.BoxGeometry(0.25,0.5,(HZ+5)*2), fasciaMat); fe.position.set(sg*(HX+rd0),roofY-0.5,0); grp.add(fe); });
  for(let x=-zr+6;x<zr-4;x+=9){ const l=new THREE.Mesh(new THREE.BoxGeometry(2.6,0.15,0.9), lampMat); l.position.set(x,roofY-0.4,-(HZ+rd0+rl*0.55)); grp.add(l); }
  [+1,-1].forEach(sg=>{ for(let z=-HZ-2;z<HZ+3;z+=9){ const l=new THREE.Mesh(new THREE.BoxGeometry(0.9,0.15,2.6), lampMat); l.position.set(sg*(HX+rd0+rl*0.55),roofY-0.4,z); grp.add(l); } });
  // tunnel corridor behind the +z gap: walls + roof + floor + back wall, open to the pitch
  const dark=new THREE.MeshLambertMaterial({ color:0x39445a });
  const glow=new THREE.MeshBasicMaterial({ color:0xdff0ff });
  const strip=new THREE.MeshBasicMaterial({ color:0xfff2c8 });
  const cz0=HZ+ST_D0, cz1=HZ+ST_D0+ST_ROWS*ST_RD+1, cl=cz1-cz0, ch=6;
  const tw=(x,w,h,y,z,l,mat)=>{ const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,l), mat||dark); m.position.set(x,y,z); grp.add(m); };
  tw(-TUNNEL_HALF+0.2,0.5,ch,ch/2,(cz0+cz1)/2,cl);
  tw( TUNNEL_HALF-0.2,0.5,ch,ch/2,(cz0+cz1)/2,cl);
  tw(0,TUNNEL_HALF*2,0.5,ch,(cz0+cz1)/2,cl);
  tw(0,TUNNEL_HALF*2,0.3,0.05,(cz0+cz1)/2,cl);
  tw(0,TUNNEL_HALF*2,ch,ch/2,cz1,0.5,glow);
  for(let z=cz0+3; z<cz1-1; z+=5) tw(0,0.5,0.15,ch-0.4,z,1.6,strip);
  // floodlight poles (further out)
  [[HX+34,HZ+36],[-HX-34,HZ+36],[HX+34,-HZ-36],[-HX-34,-HZ-36]].forEach(([x,z])=>{
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(.5,.6,38,8), new THREE.MeshLambertMaterial({color:0x40485a}));
    pole.position.set(x,19,z); grp.add(pole);
    const frame=new THREE.Mesh(new THREE.BoxGeometry(9,5,1.2), new THREE.MeshLambertMaterial({color:0x2a303c}));
    frame.position.set(x*0.97,36,z*0.97); frame.lookAt(0,10,0); grp.add(frame);
    const bulb=new THREE.MeshBasicMaterial({color:0xfff6d8});
    for(let gx=0;gx<4;gx++) for(let gy=0;gy<2;gy++){
      const b=new THREE.Mesh(new THREE.BoxGeometry(1.7,1.7,0.3), bulb);
      b.position.set((gx-1.5)*2.1,(gy-0.5)*2.2,0.7); frame.add(b);
    }
    const halo=new THREE.Sprite(new THREE.SpriteMaterial({map:_haloTex(), color:0xfff2c0, transparent:true, opacity:.75, depthWrite:false, blending:THREE.AdditiveBlending}));
    halo.scale.set(22,22,1); halo.position.set(0,0,2); frame.add(halo);
  });
  scene.add(grp);
  buildCrowd();
  buildBoards();
}
buildStands();

// ---------- Players (low-poly articulated humanoids, procedurally varied) ----------

const shadowGeo  = new THREE.CircleGeometry(PLAY_R*1.3, 16);
const shadowMat  = new THREE.MeshBasicMaterial({ color:0x000000, transparent:true, opacity:.30, depthWrite:false });

function createNumberTexture(num, bgHex, fgHex, name){
  // 2026-11-23: transparent back-of-shirt print: SURNAME (arched-flat, small) over a big number,
  // white with dark outline so it reads on any kit colour. Mirrored because the plane faces backwards.
  const c=document.createElement("canvas"); c.width=256; c.height=256;
  const g=c.getContext("2d");
  g.clearRect(0,0,256,256);
  // (no mirror: plane is already flipped by rotation.y=PI)
  g.textAlign="center"; g.textBaseline="middle";
  g.lineJoin="round";
  const fg=new THREE.Color(fgHex).getStyle();
  const lum = (()=>{ const k=new THREE.Color(bgHex); return 0.3*k.r+0.59*k.g+0.11*k.b; })();
  const ink = '#0a0a0a'; /* real kits: black print on every shirt per user */
  const edge = 'rgba(0,0,0,0)';
  if(name){
    let nm = String(name).trim().split(/\s+/).pop().toUpperCase().slice(0,12);
    let fs = 44; g.font="900 "+fs+"px 'Arial Black',Arial,sans-serif";
    while(g.measureText(nm).width>228 && fs>22){ fs-=2; g.font="900 "+fs+"px 'Arial Black',Arial,sans-serif"; }
    g.lineWidth=5; g.strokeStyle=edge; g.fillStyle=ink; g.fillText(nm,128,34);
  }
  const ns=String(num);
  g.font="900 "+(ns.length>1?150:170)+"px 'Arial Black',Arial,sans-serif";
  g.lineWidth=10; g.strokeStyle=edge; g.strokeText(ns,128,160);
  g.fillStyle=ink; g.fillText(ns,128,160);
  const t=new THREE.CanvasTexture(c); t.anisotropy=4; return t;
}

// FC-Mobile-style bulk: wider shoulders/thighs (X/Z) than height (Y) so players read
// as muscular athletes instead of thin mannequins. Tune these 3 numbers to taste.
// 2026-09-23 (6th pass, with video): the previous same-day bump to 1.75/1.47/1.75
// (see git history) overshot — user's new video showed players reading as too large/
// "obří" on the pitch. Set to a flat, uniform 1.15 across all 3 axes per the user's
// explicit ask (mesh.scale.set(1.15,1.15,1.15)) rather than another non-uniform tune.
const PLAYER_BULK_X = 1.15;
const PLAYER_BULK_Y = 1.15;
const PLAYER_BULK_Z = 1.15;

function makePlayer(team, isGK, number, role, isRef, data){
  // per-player kit numbers chosen in the Locker Room (cosmetics.kitNumbers keyed by card id)
  try{ const kn = team==='H' && !isRef && (config.cosmetics as any)?.kitNumbers; if(kn && data && kn[data.id]){ const v=parseInt(kn[data.id],10); if(v>=0 && v<=99) number=v; } }catch(e){}
  const newPlayer = createPlayerMesh({ team, isGK, role, scene, isRef, data, cosmetics: config.cosmetics, awayCosmetics: config.awayCosmetics });
  // Add visual bulk on top of the model's own uniform auto-scale (applied deeper,
  // on `root` in mixamo-loader.ts) -- see PLAYER_BULK_* above.
  // 2026-11-23: per-player body-type variation (height/build) from the shirt number so the
  // squad doesn't look like 11 clones. Stays within ±6 % — gameplay uses collision circles.
  // Hráč s výškou na kartě (admin) má měřítko dané jen výškou (viz bodyScaleFromHeight v player-assets.ts) → bez další náhodné variace.
  const _hasH = !isRef && !!bodyScaleFromHeight(data?.card?.heightCm ?? data?.heightCm);
  const _vh = (isRef || _hasH) ? 1 : 0.95 + (((number|0) * 7 + (team==='H'?3:5)) % 13) / 13 * 0.12;
  const _vw = (isRef || _hasH) ? 1 : 0.94 + (((number|0) * 11 + 2) % 9) / 9 * 0.12;
  newPlayer.group.scale.set(PLAYER_BULK_X * _vw, PLAYER_BULK_Y * _vh, PLAYER_BULK_Z * _vw);

  const numColor = isRef ? JERSEY_PRESETS.ref.shirt : (isGK ? JERSEY_PRESETS.gk.shirt : (team === 'H' ? (config.cosmetics?.shirtColor || JERSEY_PRESETS.home.shirt) : (config.awayCosmetics?.shirtColor ? new THREE.Color(config.awayCosmetics.shirtColor).getHex() : JERSEY_PRESETS.away.shirt)));
  let _numBg = numColor;
  try{ const kit = team==='H' ? config.cosmetics?.kit : config.awayCosmetics?.kit;
    if(kit && kit.c2 && (kit.pattern==='stripes'||kit.pattern==='hoops'||kit.pattern==='halves')){ const a=new THREE.Color(numColor), b=new THREE.Color(kit.c2); _numBg = a.clone().lerp(b,0.5).getHex(); } }catch(e){}
  const numTex = createNumberTexture(number, _numBg, 0xffffff, (!isRef && data && data.name) ? data.name : '');
  if (newPlayer.attachNumber) newPlayer.attachNumber(numTex);

  newPlayer.group.visible = true; // Natvrdo zajistit viditelnost

  return newPlayer;
}

// active-player ring
const ring = new THREE.Mesh(
  new THREE.RingGeometry(PLAY_R*1.6, PLAY_R*1.82, 28),
  new THREE.MeshBasicMaterial({ color:0x2ff5c8, side:THREE.DoubleSide, transparent:true, opacity:.95, depthWrite:false })
);
ring.rotation.x=-Math.PI/2; ring.position.y=0.06; scene.add(ring);
// blue ring under the AI defender being commanded to press (2 DEF)
const helpRing = new THREE.Mesh(
  new THREE.RingGeometry(PLAY_R*1.4, PLAY_R*1.85, 28),
  new THREE.MeshBasicMaterial({ color:0x37a0ff, side:THREE.DoubleSide, transparent:true, opacity:.9, depthWrite:false })
);
helpRing.rotation.x=-Math.PI/2; helpRing.position.y=0.07; helpRing.visible=false; scene.add(helpRing);
let helpTarget=null;
// FC Mobile tap-pass markers: white circle where the player tapped + yellow cross where the ball lands
const _tapCircle = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.2, 36), new THREE.MeshBasicMaterial({ color:0xffffff, side:THREE.DoubleSide, transparent:true, opacity:.95, depthWrite:false }));
_tapCircle.rotation.x=-Math.PI/2; _tapCircle.position.y=0.09; _tapCircle.visible=false; scene.add(_tapCircle);
const _tapCross = new THREE.Group();
{ const m=new THREE.MeshBasicMaterial({ color:0xffd21f, side:THREE.DoubleSide, transparent:true, opacity:.95, depthWrite:false });
  for(const r of [Math.PI/4, -Math.PI/4]){ const b=new THREE.Mesh(new THREE.PlaneGeometry(1.7,0.28), m); b.rotation.x=-Math.PI/2; b.rotation.z=r; _tapCross.add(b); } }
_tapCross.position.y=0.1; _tapCross.visible=false; scene.add(_tapCross);
let _tapMarkT=0; let _tapHideAt=0;
// žlutý křížek dopadu míče ve vzduchu (ne střela) – mizí při dopadu
const _landCross = new THREE.Group();
{ const m=new THREE.MeshBasicMaterial({ color:0xffd21f, side:THREE.DoubleSide, transparent:true, opacity:.95, depthWrite:false });
  for(const r of [Math.PI/4, -Math.PI/4]){ const b=new THREE.Mesh(new THREE.PlaneGeometry(1.7,0.28), m); b.rotation.x=-Math.PI/2; b.rotation.z=r; _landCross.add(b); } }
_landCross.position.y=0.11; _landCross.visible=false; scene.add(_landCross);
function updateLandingCross(){
  let show=false;
  try{
    if(!controller && !lastShot && ballPos.y>0.9 && freeze<=0 && !replayActive && !celebActive && !isIntroScene){
      const G=GRAV*ballGravScale, h=ballPos.y-BALL_R;
      const tL=(ballVel.y+Math.sqrt(Math.max(0,ballVel.y*ballVel.y+2*G*h)))/G;
      const lx=ballPos.x+ballVel.x*tL, lz=ballPos.z+ballVel.z*tL;
      if(tL>0.12 && Math.abs(lx)<HX+6 && Math.abs(lz)<HZ+6){ _landCross.position.set(lx,0.11,lz); show=true; }
    }
  }catch(e){}
  _landCross.visible=show;
}
function showPassMarkers(tx,tz,ltx,ltz){ _tapHideAt=performance.now()+2300;  _tapCircle.position.set(tx,0.09,tz); _tapCircle.visible=true; _tapCross.position.set(ltx,0.1,ltz); _tapCross.visible=true; _tapMarkT=2.2; }
function updatePassMarkers(dt){
  updateLandingCross();
  if(_tapMarkT>0 && performance.now()>_tapHideAt) _tapMarkT=0;
  if(_tapMarkT<=0){ if(_tapCircle.visible||_tapCross.visible){ _tapCircle.visible=false; _tapCross.visible=false; } return; }
  _tapMarkT-=dt;
  const k=Math.min(1,_tapMarkT/0.5);
  _tapCircle.material.opacity=0.95*k; _tapCross.children.forEach((c:any)=>c.material.opacity=0.95*k);
  const pulse=1+0.12*Math.sin(time*10); _tapCircle.scale.set(pulse,pulse,pulse);
  // cross stays on the landing spot until the ball arrives there
  if(controller || (ballPos.y<0.6 && Math.hypot(ballPos.x-_tapCross.position.x, ballPos.z-_tapCross.position.z)<1.6)) _tapMarkT=Math.min(_tapMarkT,0.5);
}
// ground directional aiming arrow (wraps the yellow ring; sets the shot/pass vector)
const aimDir = new THREE.Vector3(1,0,0);
const aimArrow = new THREE.Group();
(function(){
  function tri(scale, color, op, y){
    const sh=new THREE.Shape(); sh.moveTo(-0.6*scale,1.35*scale); sh.lineTo(0.6*scale,1.35*scale); sh.lineTo(0,2.55*scale); sh.closePath();
    const m=new THREE.Mesh(new THREE.ShapeGeometry(sh),
      new THREE.MeshBasicMaterial({ color, transparent:true, opacity:op, side:THREE.DoubleSide, depthWrite:false }));
    m.rotation.x=-Math.PI/2; m.position.y=y; return m;
  }
  aimArrow.add(tri(1.16, 0x0a0a0a, .6,  0.05));   // dark outline
  aimArrow.add(tri(1.0,  0x2ff5c8, .96, 0.07));   // bright yellow pointer (matches ring)
})();
aimArrow.visible=false; scene.add(aimArrow);
// arrow above active player
const arrow = new THREE.Mesh(
  new THREE.ConeGeometry(0.6, 1.1, 4),
  new THREE.MeshBasicMaterial({ color:0x2ff5c8 })
);
arrow.rotation.x=Math.PI; scene.add(arrow);

// power bar (shown above active player while charging a shot)
const powerBar = new THREE.Group();
const pbW = 3.4;
const pbBG = new THREE.Mesh(new THREE.PlaneGeometry(pbW+0.25, 0.7),
  new THREE.MeshBasicMaterial({ color:0x05080d, transparent:true, opacity:.75, depthTest:false }));
const pbFill = new THREE.Mesh(new THREE.PlaneGeometry(pbW, 0.5),
  new THREE.MeshBasicMaterial({ color:0x44ff66, depthTest:false }));
pbBG.renderOrder=20; pbFill.renderOrder=21;
powerBar.add(pbBG); powerBar.add(pbFill);
powerBar.visible=false; scene.add(powerBar);

// pace/stamina bar — every player on the pitch (own team AND opponents) gets one, shown
// low under their feet. Blue while fresh, fades to yellow at half energy and red near
// empty. Bigger than the first pass at this, still compact.
const STAMINA_DRAIN_PER_SEC = 1/20; // full tank empties after ~20s of continuous sprinting
const STAMINA_REGEN_PER_SEC = 1/8;  // refills over ~8s while not sprinting
const _staminaBlue   = new THREE.Color(0x2f8fff);
const _staminaYellow = new THREE.Color(0xffd23d);
const _staminaRed    = new THREE.Color(0xff3b3b);
const _staminaColorTmp = new THREE.Color();
function staminaColorFor(s){
  if(s>=0.5) return _staminaColorTmp.copy(_staminaYellow).lerp(_staminaBlue, (s-0.5)/0.5);
  return _staminaColorTmp.copy(_staminaRed).lerp(_staminaYellow, s/0.5);
}
// call every frame for any sprinting player (human-controlled OR AI): drains stamina while
// actually sprinting, regenerates it otherwise. The sprint speed bonus itself is then scaled
// by the resulting value at each call site (0 stamina = no sprint bonus left at all).
function updateStamina(p, dt, wantsSprint, isMoving){
  if(p.stamina===undefined) p.stamina=1;
  if(wantsSprint && isMoving && p.stamina>0) p.stamina = Math.max(0, p.stamina - STAMINA_DRAIN_PER_SEC*dt);
  else p.stamina = Math.min(1, p.stamina + STAMINA_REGEN_PER_SEC*dt);
  return p.stamina;
}
const STAMINA_BAR_W = 1.1, STAMINA_BAR_H = 0.13; // ~35% bigger than the original single-player bar
const _staminaBgGeo   = new THREE.PlaneGeometry(STAMINA_BAR_W+0.09, STAMINA_BAR_H+0.09);
const _staminaFillGeo = new THREE.PlaneGeometry(STAMINA_BAR_W, STAMINA_BAR_H);
function createStaminaBar(){
  const group = new THREE.Group();
  const bg = new THREE.Mesh(_staminaBgGeo, new THREE.MeshBasicMaterial({ color:0x05080d, transparent:true, opacity:.7, depthTest:false }));
  const fill = new THREE.Mesh(_staminaFillGeo, new THREE.MeshBasicMaterial({ color:0x2f8fff, depthTest:false }));
  bg.renderOrder=20; fill.renderOrder=21;
  group.add(bg); group.add(fill);
  group.visible=false;
  scene.add(group);
  return { group, fill };
}

// "call for the ball" indicators above home players making deep runs
const callInds = [];
for(let i=0;i<3;i++){
  const m = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 1.0, 4),
    new THREE.MeshBasicMaterial({ color:0x7dffb0, transparent:true, opacity:.9, depthTest:false })
  );
  m.renderOrder=15; m.visible=false; scene.add(m);
  callInds.push(m);
}

// ---------- Ball ----------
const ballGeo = new THREE.SphereGeometry(BALL_R, 20, 14);
function makeBallTexture(type = 'classic'){
  const c=document.createElement('canvas'); c.width=256; c.height=128;
  const g=c.getContext('2d');

  function penta(cx,cy,r,rot){
    g.beginPath();
    for(let i=0;i<5;i++){ const a=rot+i*2*Math.PI/5-Math.PI/2;
      const x=cx+Math.cos(a)*r, y=cy+Math.sin(a)*r; i?g.lineTo(x,y):g.moveTo(x,y); }
    g.closePath(); g.fill();
  }

  if(type.startsWith('bx_')){
    const bi=ballItem(type); g.fillStyle=bi.base; g.fillRect(0,0,256,128); g.fillStyle=bi.accent; g.strokeStyle=bi.accent; g.lineWidth=5;
    const P=bi.pattern;
    if(P==='panels'){ [24,80,136,192,248].forEach((x,i)=>penta(x,64,14,i*0.5)); [52,108,164,220].forEach((x,i)=>penta(x,28,11,i*0.9)); [52,108,164,220].forEach((x,i)=>penta(x,100,11,i*0.6)); }
    else if(P==='stripes'){ for(let x=0;x<256;x+=32){ g.fillRect(x,0,16,128); } }
    else if(P==='swirl'){ for(let k=0;k<4;k++){ g.beginPath(); for(let t=0;t<=1;t+=0.05){ const x=k*64+t*64+Math.sin(t*6.3)*18, y=t*128; t?g.lineTo(x,y):g.moveTo(x,y);} g.lineWidth=12; g.stroke(); } }
    else if(P==='dots'){ for(let y=14;y<128;y+=28) for(let x=(y/28%2?0:16);x<256;x+=32){ g.beginPath(); g.arc(x+10,y,9,0,Math.PI*2); g.fill(); } }
    else if(P==='stars'){ for(let i=0;i<26;i++){ const x=(i*97)%256, y=(i*53)%128; g.beginPath(); for(let j=0;j<5;j++){ const a=j*4*Math.PI/5-Math.PI/2; const px=x+7*Math.cos(a), py=y+7*Math.sin(a); j?g.lineTo(px,py):g.moveTo(px,py);} g.closePath(); g.fill(); } }
    else if(P==='checker'){ for(let y=0;y<128;y+=32) for(let x=0;x<256;x+=32) if(((x+y)/32)%2===0) g.fillRect(x,y,32,32); }
    else if(P==='waves'){ g.lineWidth=9; for(let y=10;y<128;y+=26){ g.beginPath(); for(let x=0;x<=256;x+=8){ const yy=y+Math.sin(x/16)*8; x?g.lineTo(x,yy):g.moveTo(x,yy);} g.stroke(); } }
    else { for(let y=0;y<128;y+=24) for(let x=(y/24%2?0:18);x<256;x+=36){ g.beginPath(); for(let j=0;j<6;j++){ const a=j*Math.PI/3; const px=x+12+11*Math.cos(a), py=y+12+11*Math.sin(a); j?g.lineTo(px,py):g.moveTo(px,py);} g.closePath(); g.fill(); } }
  } else if(type==='euro_2024'){
    g.fillStyle='#ffffff'; g.fillRect(0,0,256,128);
    for(let x=0;x<256;x+=64){
      g.fillStyle='#0044ff'; g.beginPath(); g.moveTo(x,20); g.lineTo(x+30,50); g.lineTo(x+10,70); g.closePath(); g.fill();
      g.fillStyle='#cc1100'; g.beginPath(); g.moveTo(x+40,60); g.lineTo(x+60,90); g.lineTo(x+25,105); g.closePath(); g.fill();
    }
  } else if(type==='champions'){
    g.fillStyle='#0a0a2a'; g.fillRect(0,0,256,128);
    g.fillStyle='#ffffff';
    for(let i=0;i<30;i++){
      const x=Math.sin(i*137.5*Math.PI/180)*110+128, y=Math.cos(i*137.5*Math.PI/180)*55+64;
      const r=3+Math.sin(i)*2;
      // 5-pointed star
      g.beginPath();
      for(let j=0;j<5;j++){
        const a=j*4*Math.PI/5-Math.PI/2, b=a+2*Math.PI/5;
        j===0?g.moveTo(x+r*Math.cos(a),y+r*Math.sin(a)):g.lineTo(x+r*Math.cos(a),y+r*Math.sin(a));
        g.lineTo(x+(r*0.4)*Math.cos(b),y+(r*0.4)*Math.sin(b));
      }
      g.closePath(); g.fill();
    }
  } else if(type==='neon_winter'){
    g.fillStyle='#ff8800'; g.fillRect(0,0,256,128);
    g.fillStyle='#ffdd00';
    for(let i=0;i<10;i++){
      g.beginPath(); g.arc(i*28+12,64,18,0,Math.PI*2); g.fill();
    }
    g.strokeStyle='#cc4400'; g.lineWidth=3;
    for(let x=0;x<256;x+=36){ g.beginPath(); g.moveTo(x,0); g.lineTo(x+18,128); g.stroke(); }
  } else if(type==='retro_leather'){
    // Vintage brown leather panels
    g.fillStyle='#7a4f2e'; g.fillRect(0,0,256,128);
    g.strokeStyle='#5a3420'; g.lineWidth=4;
    for(let x=-20;x<280;x+=48){ g.beginPath(); g.moveTo(x,0); g.lineTo(x+24,128); g.stroke(); }
    for(let y=0;y<128;y+=32){ g.beginPath(); g.moveTo(0,y); g.lineTo(256,y); g.stroke(); }
    g.fillStyle='#6b4228';
    g.fillRect(60,20,50,40); g.fillRect(150,65,55,40);
    // stitching
    g.strokeStyle='#e8c99a'; g.lineWidth=1; g.setLineDash([4,4]);
    for(let x=-20;x<280;x+=48){ g.beginPath(); g.moveTo(x+2,0); g.lineTo(x+26,128); g.stroke(); }
    g.setLineDash([]);
  } else if(type==='fire_ball'){
    g.fillStyle='#0a0a0a'; g.fillRect(0,0,256,128);
    // Flames
    const grad=g.createRadialGradient(128,64,10,128,64,80);
    grad.addColorStop(0,'#ff4400'); grad.addColorStop(0.4,'#ff2200'); grad.addColorStop(0.8,'#cc0000'); grad.addColorStop(1,'transparent');
    for(let i=0;i<8;i++){
      const fx=30+i*30, fy=20+Math.sin(i)*20;
      g.fillStyle=`hsl(${10+i*8},100%,${40+i*4}%)`;
      g.beginPath(); g.moveTo(fx,128); g.bezierCurveTo(fx-15,80,fx+10,40,fx,fy);
      g.bezierCurveTo(fx+5,40+20,fx+20,80,fx+30,128); g.closePath(); g.fill();
    }
    g.fillStyle='rgba(255,80,0,0.3)'; g.fillRect(0,0,256,128);
  } else {
    // Classic — tradiční černo-bílý s pentagonovými panely
    g.fillStyle='#f4f4f4'; g.fillRect(0,0,256,128);
    g.strokeStyle='rgba(0,0,0,.10)'; g.lineWidth=2;
    for(let x=-20;x<280;x+=40){ g.beginPath(); g.moveTo(x,0); g.lineTo(x+20,128); g.stroke();
      g.beginPath(); g.moveTo(x,0); g.lineTo(x-20,128); g.stroke(); }
    g.fillStyle='#141414';
    [24,80,136,192,248].forEach((x,i)=>penta(x,64,13,i*0.5));
    [52,108,164,220].forEach((x,i)=>penta(x,30,11,i*0.9));
    [52,108,164,220].forEach((x,i)=>penta(x,98,11,i*0.6));
  }
  return new THREE.CanvasTexture(c);
}

// Emissive pro svítivé míče
const _ballType = config.cosmetics?.selectedBall || 'classic';
const _ballEmissive = {
  'neon_winter': [0xff6600, 0.35],
  'fire_ball':   [0xff2200, 0.4],
  'champions':   [0x4444ff, 0.15],
}[_ballType] || (_ballType.startsWith('bx_') && ballItem(_ballType).glow ? [parseInt(ballItem(_ballType).accent.slice(1), 16), ballItem(_ballType).glow] : [0x000000, 0]);

const ball = new THREE.Mesh(ballGeo, new THREE.MeshStandardMaterial({
    map: makeBallTexture(_ballType),
    roughness: _ballType === 'fire-gold' ? 0.1 : 0.45,
    metalness: _ballType === 'retro_leather' ? 0 : 0.05,
    emissive: new THREE.Color(_ballEmissive[0]),
    emissiveIntensity: _ballEmissive[1]
}));
scene.add(ball);
const ballShadow = new THREE.Mesh(new THREE.CircleGeometry(BALL_R*1.3,14), shadowMat.clone());
ballShadow.material.opacity=.35; ballShadow.rotation.x=-Math.PI/2; ballShadow.position.y=0.02; scene.add(ballShadow);

const ballPos = new THREE.Vector3(0,BALL_R,0);
const ballVel = new THREE.Vector3(0,0,0);
let ballSpin = 0;

// ============================================================
//  FORMATION & TEAM SETUP
// ============================================================
// Dynamický FORM grid: vychází z formace nastavené hráčem v "Můj tým".
// Výstup: vždy 11 záznamů v pořadí GK / DEF×4 / MID×3 / FWD×3
// (aby odpovídal buildHomeTeamFromSquad v buildTeams.ts).
// x_rel ∈ [-1,1]: -1 = vlastní branka, +1 = branka soupeře
// z_rel ∈ [-1,1]: +1 = levé křídlo, -1 = pravé křídlo
function buildFormationGrid(name){
  // Každý grid: 11 záznamů v pořadí GK / DEF×4 / MID×3 / FWD×3
  // x_rel: -1=vlastní branka, +1=soupeřova branka | z_rel: +1=levé křídlo, -1=pravé
  // Pro formace s jiným počtem hráčů v linii přizpůsobujeme nejbližším slotům.
  // Fotbalově přesné souřadnice — každá formace má svůj charakter.
  const G = {
    // ─────────────── 4 obránci ───────────────────────────────────
    '4-3-3': [
      [-0.93, 0.00],                                              // GK
      [-0.64,-0.68],[-0.70,-0.22],[-0.70, 0.22],[-0.64, 0.68],  // RB RCB LCB LB
      [-0.28,-0.50],[-0.36, 0.00],[-0.28, 0.50],                 // RCM CDM LCM
      [ 0.38,-0.76],[ 0.48, 0.00],[ 0.38, 0.76],                 // RW ST LW
    ],
    '4-4-2': [
      [-0.93, 0.00],
      [-0.64,-0.68],[-0.70,-0.22],[-0.70, 0.22],[-0.64, 0.68],
      [-0.26,-0.80],[-0.32,-0.27],[-0.32, 0.27],                 // RM RCM LCM
      [-0.26, 0.80],[ 0.42,-0.26],[ 0.42, 0.26],                 // LM  STR STL
    ],
    '4-5-1': [
      [-0.93, 0.00],
      [-0.64,-0.68],[-0.70,-0.22],[-0.70, 0.22],[-0.64, 0.68],
      [-0.22,-0.82],[-0.28,-0.42],[-0.33, 0.00],                 // RM RCM CM
      [-0.22, 0.82],[ 0.10, 0.42],[ 0.46, 0.00],                 // LM  CAM ST
    ],
    '4-2-3-1': [
      [-0.93, 0.00],
      [-0.64,-0.68],[-0.70,-0.22],[-0.70, 0.22],[-0.64, 0.68],
      [-0.46,-0.34],[-0.46, 0.34],[-0.18,-0.66],                 // CDM CDM RAM
      [-0.18, 0.00],[-0.18, 0.66],[ 0.46, 0.00],                 // CAM LAM ST
    ],
    '4-3-2-1': [
      [-0.93, 0.00],
      [-0.64,-0.68],[-0.70,-0.22],[-0.70, 0.22],[-0.64, 0.68],
      [-0.34,-0.50],[-0.40, 0.00],[-0.34, 0.50],                 // RCM CDM LCM
      [ 0.06,-0.38],[ 0.06, 0.38],[ 0.46, 0.00],                 // RF  LF  ST
    ],
    '4-1-2-1-2': [
      [-0.93, 0.00],
      [-0.64,-0.68],[-0.70,-0.22],[-0.70, 0.22],[-0.64, 0.68],
      [-0.48, 0.00],[-0.26,-0.52],[-0.26, 0.52],                 // CDM RM LM
      [ 0.02, 0.00],[ 0.42,-0.28],[ 0.42, 0.28],                 // CAM STR STL
    ],
    '4-2-4': [
      [-0.93, 0.00],
      [-0.64,-0.68],[-0.70,-0.22],[-0.70, 0.22],[-0.64, 0.68],
      [-0.38,-0.38],[-0.38, 0.38],[-0.18, 0.00],                 // CDM CDM (shadow CAM)
      [ 0.38,-0.78],[ 0.44,-0.26],[ 0.44, 0.26],                 // RW  STR STL (LW jako 4. FWD)
    ],
    // ─────────────── 5 obránců ───────────────────────────────────
    '5-4-1': [
      [-0.93, 0.00],
      [-0.60,-0.84],[-0.70,-0.40],[-0.74, 0.00],[-0.70, 0.40],  // RWB RCB CB LCB (LWB=MID slot)
      [-0.60, 0.84],[-0.26,-0.62],[-0.30,-0.22],                 // LWB(wide-mid) RM RCM
      [-0.30, 0.22],[ 0.22, 0.62],[ 0.46, 0.00],                 // LCM LM→wide ST
    ],
    '5-3-2': [
      [-0.93, 0.00],
      [-0.60,-0.84],[-0.70,-0.40],[-0.74, 0.00],[-0.70, 0.40],  // RWB RCB CB LCB (LWB=MID slot)
      [-0.60, 0.84],[-0.30,-0.50],[-0.36, 0.00],                 // LWB(wide-mid) RCM CM
      [-0.30, 0.50],[ 0.42,-0.30],[ 0.42, 0.30],                 // LCM  STR  STL
    ],
    // ─────────────── 3 obránci ───────────────────────────────────
    '3-4-3': [
      [-0.93, 0.00],
      [-0.70,-0.58],[-0.74, 0.00],[-0.70, 0.58],[-0.58,-0.84],  // RCB CB LCB (4.DEF=shadow RWB)
      [-0.24,-0.74],[-0.30,-0.25],[-0.30, 0.25],                 // RM  RCM LCM
      [ 0.38,-0.76],[ 0.48, 0.00],[ 0.38, 0.76],                 // RW  ST  LW
    ],
    '3-5-2': [
      [-0.93, 0.00],
      [-0.70,-0.58],[-0.74, 0.00],[-0.70, 0.58],[-0.58,-0.82],  // RCB CB LCB (4.DEF=shadow RWB)
      [-0.24,-0.74],[-0.30,-0.37],[-0.36, 0.00],                 // RM  RCM CM
      [-0.30, 0.37],[ 0.42,-0.30],[ 0.42, 0.30],                 // LCM  STR  STL
    ],
  };
  // Aliasy pro případ různého formátování stringu
  // Specifické fotbalové pozice pro každý slot (GK/DEF×4/MID×3/FWD×3)
  // Slouží k dynamickému matchování karet z Firebase sestavy
  const POS = {
    '4-3-3':     ['GK','RB','CB','CB','LB',  'CM','CM','CM',     'RW','ST','LW'],
    '4-4-2':     ['GK','RB','CB','CB','LB',  'RM','CM','CM','LM', 'ST','ST'],
    '4-5-1':     ['GK','RB','CB','CB','LB',  'RM','CM','CM',     'CM','LM','ST'],
    '4-2-3-1':   ['GK','RB','CB','CB','LB',  'CDM','CDM','RAM',  'CAM','LAM','ST'],
    '4-3-2-1':   ['GK','RB','CB','CB','LB',  'CM','CM','CM',     'RF','LF','ST'],
    '4-1-2-1-2': ['GK','RB','CB','CB','LB',  'CDM','RM','LM',    'CAM','ST','ST'],
    '4-2-4':     ['GK','RB','CB','CB','LB',  'CM','CM','RW',     'ST','ST','LW'],
    '5-4-1':     ['GK','RWB','CB','CB','CB', 'LWB','RM','CM',    'CM','LM','ST'],
    '5-3-2':     ['GK','RWB','CB','CB','CB', 'LWB','CM','CM',    'CM','ST','ST'],
    '3-4-3':     ['GK','CB','CB','CB','RM',  'CM','CM','LM',     'RW','ST','LW'],
    '3-5-2':     ['GK','CB','CB','CB','RM',  'CM','CM','LM',     'CM','ST','ST'],
  };
  const ALIAS = {
    '433':'4-3-3','442':'4-4-2','451':'4-5-1','541':'5-4-1',
    '532':'5-3-2','343':'3-4-3','424':'4-2-4','352':'3-5-2',
    '41212':'4-1-2-1-2','4231':'4-2-3-1','4321':'4-3-2-1',
  };
  const key = ALIAS[name] || name;
  const entries = G[key] || G['4-3-3'];
  const posCodes = POS[key] || POS['4-3-3'];
  const roles = ['GK','DEF','DEF','DEF','DEF','MID','MID','MID','FWD','FWD','FWD'];
  return entries.map(([x,z], i) => ({ role: roles[i], x, z, posCode: posCodes[i] || roles[i] }));
}
const FORM = buildFormationGrid(config.formation || '4-3-3');
const SPAN_X = HX-6, SPAN_Z = HZ-4;

// team: 'H' attacks +X (dir=+1), 'A' attacks -X (dir=-1)
function baseWorld(team, f){
  const dir = team==='H' ? 1 : -1;
  return { x: dir * f.x * SPAN_X, z: f.z * SPAN_Z };
}

const players = [];
function spawnTeam(team){
  const squad = TEAMS[team].players;
  for(let i=0;i<FORM.length;i++){
    const f = FORM[i];
    const data = squad[i] || { id: team+i, name: L('common.player'), number: i+1, attack: 10, defense: 10, overall: 10 };
    const isGK = f.role==='GK';
    const built = makePlayer(team, isGK, data.number, f.role, false, data);
    const bw = baseWorld(team, f);
    const _stBar = createStaminaBar();
    const p = {
      team, role:f.role, isGK, idx:i,
      data, name: String(data.name || L('common.player')), num:data.number,
      mesh: built.group, body: built.body, anim: built.anim,
      lLeg: built.lLeg, rLeg: built.rLeg, lArm: built.lArm, rArm: built.rArm,
      lCalf: built.lCalf, rCalf: built.rCalf, lBoot: built.lBoot, rBoot: built.rBoot,
      lElbow: built.lElbow, rElbow: built.rElbow, lKnee: built.lKnee, rKnee: built.rKnee,
      stridePhase: Math.random()*6.28, kickT:0, kickLeg:'r',
      jy:0, jvy:0, _bob:0, _headCd:0,
      pos: new THREE.Vector3(bw.x, 0, bw.z),
      vel: new THREE.Vector3(),
      face: new THREE.Vector3(team==='H'?1:-1,0,0),
      baseX: bw.x, baseZ: bw.z, fRel:f,
      home: new THREE.Vector3(bw.x,0,bw.z),
      target: new THREE.Vector3(bw.x,0,bw.z),
      kickCd:0, runSeed: Math.random()*6.28,
      stamina: 1, // sprint energy 0..1 - drains while sprinting (human-controlled AND AI), regens otherwise
      staminaBarGroup: _stBar.group, staminaFill: _stBar.fill, // small pace bar shown under this player every frame
      pokeT:0, pokeDone:false, slideT:0, slideHit:false, getUpT:0, gkHoldT:0, windupT:0,
      skillT:0, isExecutingSkill:false, activeSkillId:null, _skillDir:null, _skillDur:0.65, _skillBoostT:0,
      slideDir:new THREE.Vector3(1,0,0),
      diveT:0, diveZ:0, diveTilt:0, decideT:0,
      overall: data.overall ?? 65, attack: data.attack ?? 65, defense: data.defense ?? 65,
      jostleStun:0, duelLean:0, _shieldCd:0,
      yellowCards:0, booked:0, sentOff:false, isExpelled:false, _expelT:0  // karta evidence
    };
    players.push(p);
  }
}


// ============================================================
//  ÚNAVA + STŘÍDÁNÍ (2026-11-25)
//  fatigue 1..0 klesá celý zápas (rychleji při sprintu); unavený hráč zpomaluje.
//  Střídání se zařadí do fronty a provede se při nejbližším přerušení hry (aut, roh,
//  odkop, faul, gól, poločas). AUTO SUB vymění hodně unaveného hráče za lepšího z lavičky.
// ============================================================
const FATIGUE_BASE = 1/340, FATIGUE_SPRINT = 1/220; // 2026-11-26: výdrž ×2
let pendingSubs = [];            // [{ idx, bench }]
let benchPool = [];              // zbývající náhradníci
let autoSubOn = true;
let subsMadeCount = 0;
const SUB_LIMIT = 5;
function _roleCat(pos){ const g=['GK']; const d=['LB','CB','RB','LWB','RWB','DEF']; const m=['LM','CM','RM','CDM','CAM','MID']; if(g.includes(pos)) return 'GK'; if(d.includes(pos)) return 'DEF'; if(m.includes(pos)) return 'MID'; return 'FWD'; }
function tickFatigue(dt){
  for(const p of players){
    if(p.sentOff) continue;
    if(p.fatigue===undefined) p.fatigue=1;
    const sp = p.vel ? p.vel.length() : 0;
    const k = (p.isGK ? 0.25 : 1) * clamp(1.3 - (pStat(p,'stamina') - 1) * 0.012, 0.7, 1.3);
    p.fatigue = Math.max(0, p.fatigue - k*(FATIGUE_BASE*(sp>0.5?1:0.4) + ((p.sprinting&&sp>3)?FATIGUE_SPRINT:0))*dt);
  }
  if(autoSubOn && benchPool.length && subsMadeCount+pendingSubs.length<SUB_LIMIT){
    for(const p of homePlayers){
      if(p.sentOff || p.isGK || p.fatigue>0.3) continue;
      if(pendingSubs.some(s=>s.idx===p.idx)) continue;
      const cat=_roleCat(p.fRel.posCode||p.role);
      const cands=benchPool.filter(b=>!pendingSubs.some(s=>s.bench===b) && _roleCat(b.position||'')===cat || (!b.position && cat!=='GK'));
      const best=cands.filter(b=>!pendingSubs.some(s=>s.bench===b)).sort((a,b)=>b.overall-a.overall)[0];
      if(best && best.overall >= p.overall*(0.75+0.3*p.fatigue)){ pendingSubs.push({ idx:p.idx, bench:best, auto:true }); }
    }
  }
}
function applyPendingSubs(){
  if(!pendingSubs.length) return;
  const done=[];
  for(const s of pendingSubs){
    const p=homePlayers.find(h=>h.idx===s.idx); if(!p || p.sentOff || p===controller) { continue; }
    const b=s.bench; const old=p.data;
    p.data={ ...b, number:p.num }; p.name=String(b.name||''); p.overall=b.overall??65; p.attack=b.attack??65; p.defense=b.defense??65;
    p.fatigue=1; p.stamina=1; subsMadeCount++;
    benchPool=benchPool.filter(x=>x!==b);
    if(old && !old.__subbed) benchPool.push({ ...old, __subbed:true, tired:true });
    try{ if(p.label) p.label.textContent=p.name; }catch(e){}
    done.push(s);
  }
  pendingSubs=pendingSubs.filter(s=>!done.includes(s));
  if(done.length){ try{ showSubToast(done.length); }catch(e){} try{ refreshSubsPanel(); }catch(e){} }
}
function showSubToast(n){
  const t=document.createElement('div'); t.className='sub-toast'; t.textContent='⇄ '+(n>1?n+'× ':'')+'SUBSTITUTION';
  (document.getElementById('wrap')||document.body).appendChild(t); setTimeout(()=>t.remove(),2600);
}
function _fatPct(p){ return Math.round(100*Math.max(0,Math.min(1,p.fatigue??1))); }
function refreshSubsPanel(){
  const el=document.getElementById('subsPanel'); if(!el || el.style.display==='none') return;
  const pend=new Set(pendingSubs.map(s=>s.idx));
  const row=(left,right,cls)=>`<div class="sp-row ${cls||''}">${left}${right}</div>`;
  const col=(f)=>f>60?'#2fe06b':f>35?'#ffd23d':'#ff4b4b';
  const on = homePlayers.map(p=>{ const f=_fatPct(p); const sel=window.__subSel===p.idx;
    return `<div class="sp-card ${sel?'sel':''} ${pend.has(p.idx)?'pend':''}" data-out="${p.idx}"><b>${p.overall}</b><span class="sp-n">${String(p.name).slice(0,12)}</span><span class="sp-pos">${p.fRel.posCode||p.role}</span><i class="sp-bar"><u style="width:${f}%;background:${col(f)}"></u></i><em>${f}%</em></div>`; }).join('');
  const bn = benchPool.map((b,i)=>{ const q=pendingSubs.some(s=>s.bench===b);
    return `<div class="sp-card bench ${q?'pend':''}" data-bench="${i}"><b>${b.overall}</b><span class="sp-n">${String(b.name).slice(0,12)}</span><span class="sp-pos">${b.position||''}</span><i class="sp-bar"><u style="width:${b.tired?55:100}%;background:${b.tired?'#ffd23d':'#2fe06b'}"></u></i><em>${b.tired?'55%':'100%'}</em></div>`; }).join('') || '<div class="sp-empty">No substitutes</div>';
  el.innerHTML=`<div class="sp-box"><div class="sp-top"><div class="sp-title">SUBSTITUTIONS <small>${subsMadeCount}/${SUB_LIMIT}</small></div><label class="sp-auto"><input type="checkbox" id="spAuto" ${autoSubOn?'checked':''}> AUTO SUB</label><div class="sp-x" id="spClose">&times;</div></div><div class="sp-hint">${window.__subSel!=null?'Select a substitute — swap happens at the next stoppage of play':'Tap a player on the pitch, then a substitute'}</div><div class="sp-cols"><div class="sp-col"><div class="sp-h">ON PITCH</div><div class="sp-grid">${on}</div></div><div class="sp-col"><div class="sp-h">BENCH</div><div class="sp-grid">${bn}</div></div></div><div class="sp-foot"><span class="sp-form">${String(config.formation||"4-3-3")} AM</span><button class="sp-btn" id="spCancel">CANCEL</button><button class="sp-btn save ${pendingSubs.length?"on":""}" id="spSave">SAVE</button></div></div>`;
  el.querySelectorAll('[data-out]').forEach(n=>n.addEventListener('click',()=>{ const i=+n.getAttribute('data-out'); const q=pendingSubs.findIndex(s=>s.idx===i); if(q>=0){ pendingSubs.splice(q,1); } else window.__subSel=(window.__subSel===i?null:i); refreshSubsPanel(); }));
  el.querySelectorAll('[data-bench]').forEach(n=>n.addEventListener('click',()=>{ const b=benchPool[+n.getAttribute('data-bench')]; const i=window.__subSel; if(i==null||!b) return; if(subsMadeCount+pendingSubs.length>=SUB_LIMIT) return; pendingSubs=pendingSubs.filter(s=>s.idx!==i&&s.bench!==b); pendingSubs.push({ idx:i, bench:b }); window.__subSel=null; refreshSubsPanel(); }));
  const ac=el.querySelector('#spAuto'); if(ac) ac.addEventListener('change',()=>{ autoSubOn=ac.checked; });
  const cn=el.querySelector('#spCancel'); if(cn) cn.addEventListener('click',()=>{ pendingSubs.length=0; el.style.display='none'; window.__userPaused=false; });
  const sv=el.querySelector('#spSave'); if(sv) sv.addEventListener('click',()=>{ el.style.display='none'; window.__userPaused=false; });
  const cl=el.querySelector('#spClose'); if(cl) cl.addEventListener('click',()=>{ el.style.display='none'; window.__userPaused=false; });
  ['pointerdown','touchstart','mousedown'].forEach(ev=>el.addEventListener(ev,e=>e.stopPropagation()));
}
function openSubsPanel(){
  const el=document.getElementById('subsPanel'); if(!el || config.online) return;
  window.__userPaused=true; window.__subSel=null; el.style.display='flex'; refreshSubsPanel();
}

function initTeamsFromConfig(config){
  TEAMS.H.name = String(config.homeTeamName||'').replace(/[\u{1F1E6}-\u{1F1FF}]/gu,'').trim();
  TEAMS.A.name = config.awayTeamName;
  TEAMS.H.players = config.homePlayers.map((p,i)=>({ overall: 10, attack: 10, defense: 10, ...p, number:i+1, name: String(p.name || L('common.player')) }));
  TEAMS.A.players = config.awayPlayers.map((p,i)=>({ overall: 10, attack: 10, defense: 10, ...p, number:i+1, name: String(p.name || L('common.player')) }));
  
  homeTeamAvgOvr = TEAMS.H.players.reduce((sum, p) => sum + (p.overall||10), 0) / TEAMS.H.players.length;
  awayTeamAvgOvr = TEAMS.A.players.reduce((sum, p) => sum + (p.overall||10), 0) / TEAMS.A.players.length;
}

let homePlayers = [];
let awayPlayers = [];
let referee = null;

function applyGamePlan(pl:any){
  const st=String(pl.style||'normal');
  styleShift = ({attack:6, ultra_attack:11, defense:-6, ultra_defense:-11} as any)[st] || 0;
  mentality = (st==='attack'||st==='ultra_attack') ? 'ATTACK' : (st==='defense'||st==='ultra_defense') ? 'DEFEND' : 'MEDIUM';
  tacticMode = String(pl.tactic||'none');
  curPlanId = String(pl.id||''); curPlanName = String(pl.name||STYLE_LABEL[st]||'NORMAL');
  try{ const e=document.getElementById('trFormTxt'); if(e) e.textContent=curPlanName; }catch(e){}
}
function _tacticShift(p:any, phase:string){
  // 2026-11-30: dřív `phase` nebyl v této funkci definovaný -> ReferenceError v každém snímku (hra „zamrzla“ po změně plánu s taktikou)
  switch(tacticMode){
    case 'offside_trap': return p.role==='DEF' ? (phase==='DEF'?7:3) : (p.role==='MID' ? (phase==='DEF'?3:1) : 0);
    case 'rushing': return p.role==='FWD' ? 3 : (p.role==='MID' ? 5 : 4);          // celý tým vysoko, gegenpress
    case 'counter': return phase==='DEF' ? (p.role==='FWD' ? 1 : -4) : (p.role==='FWD' ? 6 : 2);   // vzadu hluboko, po zisku míče rychle dopředu
    case 'park_bus': return p.role==='FWD' ? -5 : -8;                                // kompaktně před vlastní bránou
    case 'possession': return p.role==='MID' ? 3 : (p.role==='DEF' ? 2 : 0);        // posun za míčem, tým drží míč
    case 'long_ball': return p.role==='FWD' ? 6 : (p.role==='DEF' ? -2 : 0);        // hroty vysoko čekají na dlouhý míč
  }
  return 0;
}
function setupTeamsAndLabels(){
  initTeamsFromConfig(config);
  try{
    const _plans:any[] = (config as any).gamePlans || [];
    const _pid = (config as any).gamePlanId;
    const _pl = _plans.find(x=>x.id===_pid) || _plans[0];
    if(_pl) applyGamePlan(_pl);
    else { const _ps = String(config.playStyle||'normal'); applyGamePlan({id:'',name:'',style:_ps,tactic:'none'}); }
  }catch(e){}
  updateOvrBonusBadge();
  spawnTeam('H');
  spawnTeam('A');
  homePlayers = players.filter(p=>p.team==='H');
  awayPlayers = players.filter(p=>p.team==='A');
  benchPool = (config.homeBench||[]).map(b=>({ ...b }));

  const refBuilt = makePlayer('H', false, 0, 'MID', true, { id: 'referee' });
  referee = {
    mesh:refBuilt.group, body:refBuilt.body, anim:refBuilt.anim, lLeg:refBuilt.lLeg, rLeg:refBuilt.rLeg, lArm:refBuilt.lArm, rArm:refBuilt.rArm,
    lElbow: refBuilt.lElbow, rElbow: refBuilt.rElbow, lKnee: refBuilt.lKnee, rKnee: refBuilt.rKnee,
    lCalf: refBuilt.lCalf, rCalf: refBuilt.rCalf, lBoot: refBuilt.lBoot, rBoot: refBuilt.rBoot,
    pos:new THREE.Vector3(0,0,HZ+2), vel:new THREE.Vector3(), face:new THREE.Vector3(0,0,-1),
    stridePhase:0, runSeed:0.6, jy:0, jvy:0, _bob:0, kickT:0, kickLeg:'r',
    pokeT:0, slideT:0, getUpT:0, gkHoldT:0, windupT:0, skillT:0, diveT:0, jostleStun:0, duelLean:0, _celebrate:0
  };
  referee.mesh.visible=false;

  const nameLayer=document.getElementById('nameLayer');
  if(nameLayer) nameLayer.innerHTML='';
  players.forEach(p=>{
    const el=document.createElement('div'); el.className='nameTag';
    let labelContent = String(p.name || L('common.player'));
    
    // Add Captain icon (C) if this player is the captain
    if (p.team === 'H' && config.teamRoles?.captain === p.data?.id) {
      labelContent = `<span class="captain-badge">(C)</span> ${labelContent}`;
    }
    
    el.innerHTML = labelContent;
    nameLayer.appendChild(el); p.label=el;
  });
}

// ---- referee + match-ball pedestal (cinematic tunnel entrance) ----
const pedestal = new THREE.Group();
(function(){
  const post=new THREE.Mesh(new THREE.CylinderGeometry(0.18,0.26,0.9,10),
    new THREE.MeshStandardMaterial({color:0xc9a94e, roughness:.4, metalness:.5}));
  post.position.y=0.45; pedestal.add(post);
  const top=new THREE.Mesh(new THREE.CylinderGeometry(0.34,0.30,0.12,14),
    new THREE.MeshStandardMaterial({color:0xe6c768, roughness:.4, metalness:.6}));
  top.position.y=0.94; pedestal.add(top);
})();
pedestal.position.set(0,0,HZ-5); pedestal.visible=false; scene.add(pedestal);
let ballPickedUp=false;

const _proj=new THREE.Vector3();
function updateNameTags(){
  const w=window.innerWidth, h=window.innerHeight;
  // 2026-12-02: jmenovky jen u ovládaného hráče, nosiče míče a 3 nejbližších míči (dřív 22 překrývajících se popisků)
  const _near = players.filter(q=>!q.isGK && q.label && !q.sentOff).sort((a,b)=>dist2(a.pos.x,a.pos.z,ballPos.x,ballPos.z)-dist2(b.pos.x,b.pos.z,ballPos.x,ballPos.z)).slice(0,3);
  for(const p of players){
    // Přeskoč vyloučené hráče (label je null po DOM removal v sendOff)
    if(!p.label || p.sentOff) continue;
    if(lineupActive || isIntroScene || !(p===userPlayer || p===controller || _near.indexOf(p)>=0)){ p.label.style.display='none'; continue; }
    _proj.set(p.pos.x, 0.1, p.pos.z).project(camera);
    if(_proj.z>1 || _proj.x<-1.3 || _proj.x>1.3){ p.label.style.display='none'; continue; }
    p.label.style.display='block';
    p.label.style.left=((_proj.x*0.5+0.5)*w)+'px';
    p.label.style.top =((-_proj.y*0.5+0.5)*h + 4)+'px';
  }
  // per-player pace/stamina bar — small billboard under EVERY player (own team + opponents)
  for(const p of players){
    if(!p.staminaBarGroup) continue;
    if(p.sentOff){ p.staminaBarGroup.visible=false; continue; }
    const grp=p.staminaBarGroup;
    // 2026-11-23: EA-style — the pace bar only shows once a player has actually used stamina
    // (and never during the tunnel walk-out), instead of 22 permanent bars at everyone's feet.
    grp.visible = !isIntroScene && (p.stamina ?? 1) < 0.97;
    grp.position.set(p.pos.x, 0.35, p.pos.z);
    grp.lookAt(camera.position.x, grp.position.y, camera.position.z);
    const stam=clamp(p.stamina ?? 1, 0, 1);
    p.staminaFill.scale.x=Math.max(0.001, stam);
    p.staminaFill.position.x=-(STAMINA_BAR_W/2)*(1-stam);
    p.staminaFill.material.color.copy(staminaColorFor(stam));
  }
}

// ---- scorer card (Cursor: replace this innerHTML with your real card) ----
function renderScorerCard(d){
  const el=document.getElementById('goal-card-display');
  if(!el) return;
  if(!d){ el.innerHTML=''; return; }
  el.innerHTML =
    '<div class="scard">'+
      '<div class="ov">'+d.overall+'</div>'+
      '<div class="nm">'+d.name+'</div>'+
      (d.pos?'<div class="pos">'+d.pos+'</div>':'')+
    '</div>';
}
if(typeof window!=='undefined') window.renderScorerCard = renderScorerCard;

function kickoffPositions(kickingTeam){
  // place every player in/near own half; ball at centre.
  players.forEach(p=>{
    const dir = p.team==='H'?1:-1;
    let x = dir * p.fRel.x * SPAN_X;
    let z = p.fRel.z * SPAN_Z;
    // clamp into own half (small margin), GK stays put
    if(!p.isGK){
      if(p.team==='H') x = Math.min(x, -1.5);
      else             x = Math.max(x,  1.5);
    }
    // kicking team puts a striker on the ball
    p.pos.set(x,0,z);
    p.vel.set(0,0,0); p.kickCd=0;
    p.pokeT=0; p.pokeDone=false; p.slideT=0; p.slideHit=false; p.getUpT=0; p.gkHoldT=0; p.windupT=0;
    p.skillT=0; p.isExecutingSkill=false; p.activeSkillId=null; p._skillDir=null; p._skillBoostT=0;
    p.jostleStun=0; p.duelLean=0; p._shieldCd=0;
    p.jy=0; p.jvy=0; p.diveT=0;
    // TVRDÝ RESET OSLAVNÝCH STAVŮ — zabrání útěku hráčů do rohu po výkopu
    p.isCelebrating=false; p.celebrationTimer=0; p.celebrationType=null; p.targetPosition=null;
    // body.rotation.y MUSÍ být 0 — mesh.rotation.y (group) řídí směr otočení.
    // Math.PI zde způsobovalo permanentní otočení o 180° → hráči běhali pozpátku.
    p.mesh.rotation.z=0; if(p.body){ p.body.rotation.x=0; p.body.rotation.y=0; p.body.rotation.z=0; }
    // 2026-09-23 (root-cause fix): the manual arm/leg/knee rotation reset that used to be
    // here was written for the OLD procedural rig, where those bones were never touched by
    // anything else — it was a no-op the whole time this game has used the Mixamo
    // AnimationMixer (findBone() couldn't actually find any bone at all until today's fix,
    // see mixamo-loader.ts), which is why removing it changes nothing about the pose you
    // see. Now that findBone() works, leaving it in would fight the mixer for one frame on
    // every kickoff. The neutral standing pose is the 'idleStand'/'idle' Mixamo clip,
    // applied every frame by animatePlayer()/playBase() — nothing needs to pre-pose these
    // bones by hand here at all.
    p.face.set(dir,0,0);
  });
  // nudge kicking-team striker to centre
  const team = kickingTeam==='H'?homePlayers:awayPlayers;
  const st = team[9]; // ST index
  st.pos.set(kickingTeam==='H'?-2.2:2.2, 0, 0.5);
  throwInActive=false; thrower=null; forcedUser=null; forcedUserT=0; if(typeof helpRing!=='undefined'&&helpRing) helpRing.visible=false;
  passCharging=false; if(typeof endDuel==='function') endDuel(); duelCd=0;
  aiCornerPending=false;
  _celebPlayers=[];  // Vymaž oslavy
  // Expelled hráči kteří ještě nedokončili animaci — dokonči cleanup okamžitě
  for(const p of _expelledPlayers){
    _removePlayerFromArrays(p);
    if(p.mesh) scene.remove(p.mesh);
    if(p.label && p.label.parentNode){ p.label.parentNode.removeChild(p.label); p.label=null; }
  }
  _expelledPlayers.length = 0;
  cardActive=false; freeKickActive=false; penaltyActive=false; cornerLockActive=false; cornerLockT=0;
  if(typeof cardOverlay!=='undefined' && cardOverlay) cardOverlay.classList.remove('show');
  if(typeof referee!=='undefined' && referee) referee.mesh.visible=false;
}

// ============================================================
//  INPUT
// ============================================================
const input = { x:0, y:0, sprint:false, pass:false, action:false, slide:false,
                through:false, throughLob:false, skill:false, switchP:false, help:false };
const keys = {};
window.addEventListener('keydown', e=>{
  if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
  if(e.code==='Space' && !keys['Space']){ beginShootCharge(keys['ShiftLeft']||keys['ShiftRight']); }
  if(e.code==='KeyC' && !keys['KeyC']) requestShot('chip');
  if(e.code==='KeyV' && !keys['KeyV']) requestShot('power');
  if(e.code==='KeyB' && !keys['KeyB']) requestShot('driven');
  keys[e.code]=true;
  if(e.code==='KeyE'||e.code==='KeyF'){
    if(keys['ShiftLeft']||keys['ShiftRight']) input.throughLob=true;
    else if(throwInActive) input.pass=true;
    else if(!keys[e.code]) beginPassCharge();
  }
  if(e.code==='KeyQ') input.through=true;
  if(e.code==='KeyR') input.action=true;    // standing tackle (when defending)
  if(e.code==='KeyT') input.slide=true;     // sliding tackle
  if(e.code==='KeyZ') input.switchP=true;   // switch player
  if(e.code==='KeyG' && !keys['KeyG']){
    const p = activeHomePlayer();
    if (p && p.team === 'H') startSkillMove(p, config.activeSkill || 'fake_shot');
  }
  if(e.code==='KeyX') input.help=true;      // hold: 2nd defender press / GK run
});
window.addEventListener('keyup', e=>{
  keys[e.code]=false;
  if(e.code==='Space'){ releaseShoot(); }
  if(e.code==='KeyE'||e.code==='KeyF'){ if(!throwInActive) releasePass(); }
  if(e.code==='KeyX') input.help=false;
});

function readKeyboardMove(){
  let x=0,y=0;
  if(keys['KeyA']||keys['ArrowLeft']) x-=1;
  if(keys['KeyD']||keys['ArrowRight'])x+=1;
  if(keys['KeyW']||keys['ArrowUp'])   y+=1;
  if(keys['KeyS']||keys['ArrowDown']) y-=1;
  return {x,y};
}

// --- Virtual joystick (static visible base, knob tracks thumb) ---
const joyZone=document.getElementById('joyZone'), joyBase=document.getElementById('joyBase'), joyKnob=document.getElementById('joyKnob');
let joyId=null, joyCx=0, joyCy=0;
const joyR=()=>Math.max(40, joyBase.getBoundingClientRect().width*0.42);
function joyCenter(){
  const r=joyBase.getBoundingClientRect();
  joyCx=r.left+r.width/2; joyCy=r.top+r.height/2;
}
// FC Mobile style: #joyKnob je UVNITŘ #joyBase (position:relative, flex centered)
// Pohyb: pouze transform:translate(dx,dy) — žádné left/top přepočty
function joyRecenter(){
  joyCenter();
  joyKnob.style.transform = 'translate(0px,0px)';
}
let _joyHome=true;
function joyFloat(t){
  try{
    const z=joyZone.getBoundingClientRect(), b=joyBase.getBoundingClientRect(), w=b.width, h=b.height;
    const left=Math.min(Math.max(t.clientX-w/2, z.left+4), z.right-w-4) - z.left;
    const bottom=z.bottom-Math.min(Math.max(t.clientY+h/2, z.top+h+4), z.bottom-4);
    joyBase.style.setProperty('left', left+'px', 'important'); joyBase.style.setProperty('bottom', bottom+'px', 'important');
    joyBase.classList.add('on'); _joyHome=false;
  }catch(e){}
}
function joyHomeReset(){ joyBase.style.removeProperty('left'); joyBase.style.removeProperty('bottom'); joyBase.classList.remove('on'); _joyHome=true; joyRecenter(); }
function joyStart(e){
  { const tt = e.changedTouches? e.changedTouches[0] : e; if(!e.__noFloat) joyFloat(tt); }
  joyCenter();
  joyId = e.changedTouches? e.changedTouches[0].identifier : 'mouse';
  joyKnob.style.transition = 'none'; // okamžitý pohyb bez animace
  joyMove(e);
}
function joyMove(e){
  let t=null;
  if(e.changedTouches){ for(const c of e.changedTouches) if(c.identifier===joyId) t=c; }
  else t=e;
  if(!t) return;
  let dx=t.clientX-joyCx, dy=t.clientY-joyCy;
  const r=joyR(), len=Math.hypot(dx,dy);
  if(len>r){ dx=dx/len*r; dy=dy/len*r; }
  // Kolečko se hýbe přesně s palcem, omezeno poloměrem base
  joyKnob.style.transform = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px)`;
  input.x = dx/r; input.y = -dy/r;
  try{ joyBase.style.setProperty('--ang', (Math.atan2(dx,-dy)*180/Math.PI).toFixed(0)+'deg'); joyBase.style.setProperty('--mag', Math.min(1,len/r).toFixed(2)); }catch(e){}
}
function joyEnd(){
  joyId=null; input.x=0; input.y=0;
  // Plynulý návrat do středu (transition pouze při návratu)
  joyKnob.style.transition = 'transform 0.12s ease-out';
  joyKnob.style.transform = 'translate(0px,0px)';
  setTimeout(()=>{ if(joyId===null) joyHomeReset(); }, 160);
}
joyZone.addEventListener('touchstart', e=>{ e.preventDefault(); joyStart(e); }, {passive:false});
joyZone.addEventListener('touchmove',  e=>{ e.preventDefault(); joyMove(e); }, {passive:false});
joyZone.addEventListener('touchend',   e=>{ e.preventDefault(); joyEnd(); }, {passive:false});
joyZone.addEventListener('mousedown',  e=>{ joyStart(e); });
window.addEventListener('mousemove',   e=>{ if(joyId==='mouse') joyMove(e); });
window.addEventListener('mouseup',     ()=>{ if(joyId==='mouse') joyEnd(); });
window.addEventListener('load', joyRecenter);
setTimeout(joyRecenter, 60);

// --- Action buttons (4-button morphing cluster) ---
function userHasBall(){ return possTeam==='H'; }
// 2026-09-23 (user request): true while the human GK is holding the ball in his gloves
// (gkHoldT>0) -- touchBtn('btnPass'/'btnShoot') check this FIRST so those two buttons
// release the ball ([PASS]/[THROW]) instead of running their normal attack/defence
// behaviour, and updateMarker() uses it to swap the HUD to match (see gkHoldMode there).
function gkHoldActive(){ return !!(userPlayer && userPlayer.isGK && controller===userPlayer && userPlayer.gkHoldT>0); }
// ── ONLINE PvP (guest-side): NAPOJENÍ na TOTOŽNÝ nativní #joyZone/#btnZone HUD jako host
// (viz zrušení hide-bloku výše) -- guest ale neběží žádnou lokální fyziku (frame()'s
// guest větev vrací dřív, než by mohla proběhnout controlUser/doShoot/doPass atd., viz
// applyOnlineGuestFrame), takže joystick/tlačítka mu tady jen SESTAVÍ PvpInputMessage a
// pošlou ho hostovi (config.online.onLocalInput -- analogie k onLocalSnapshot na hostově
// straně) místo aby volaly lokální fyziku. Guest je v tomhle návrhu VŽDY tým A (viz
// use-online-pvp.tsx respondToIncoming), takže possTeam (zrcadlený z přijatého snapshotu,
// viz applyOnlineGuestFrame) === 'A' znamená "moje strana má míč". Pro každý jiný zápas
// (config.online undefined i pro hosta samotného) je IS_ONLINE_GUEST false a celý tenhle
// blok se nikdy nepoužije -- 100% beze změny chování.
const IS_ONLINE_GUEST = !!(config.online && config.online.isHost === false);
let guestActionSeq = 0;
let guestChargeStart = 0;
// ── ONLINE PvP (guest-side): lokální zrcadlo 4-tlačítkového clusteru pro tým A (viz
// updateGuestMarker níže) -- nikdy nečeká na hosta, počítá se jen z lokálně
// interpolovaných pozic, přesně jako hostovo gkRunToggle/helpMode/input.help pro tým H.
let guestHelpHeld = false;        // "2 DEF" komandovaný press (drženo) -- posílá se průběžně, viz níže
let guestGkRunToggle = false;     // GK RUSH toggle (jen vizuální/optimistické zrcadlo -- pravda je awayGkRunToggle na hostovi)
let guestHelpMode = 'def';        // 'def' = 2 DEF press, 'gk' = GK rush (kontext 2. tlačítka v obraně)
let guestChargingType = null;     // 'shoot' | 'pass' | null -- pro nabíjecí lištu (powerBar)
let guestActionFxT = -10;         // čas poslední odeslané akce -- krátký lokální "kop" pulse na modelu, viz updateGuestMarker
// ── ONLINE PvP (guest-side, Client-side Prediction pro SLIDE): guestovo SLIDE tlačítko se
// smí animovat OKAMŽITĚ lokálně (viz touchBtn('btnShoot') onRelease a updateGuestMarker
// níže), aniž by čekalo na hostovo síťové potvrzení -- čistě VIZUÁLNÍ posun aplikovaný na
// mesh/ring/šipku, nikdy na p.pos (to zůstává 100% pod hostovou autoritou, viz syncSide()).
// Jakmile 0.6s (stejná doba jako startSlide()'s slideDuration na hostovi) doběhne, postava
// se přirozeně "srovná" zpátky na skutečnou síťovou pozici -- žádný trvalý rozjezd, žádný
// vliv na výsledek souboje o míč (ten rozhoduje výhradně hostova fyzika/kolize).
let guestSlidePredictT = -10;      // engine `time` v okamžiku stisku SLIDE tlačítka
const guestSlidePredictDir = new THREE.Vector3(1,0,0);
const GUEST_SLIDE_PREDICT_DUR = 0.6;   // = startSlide()'s slideDuration
const GUEST_SLIDE_PREDICT_DIST = 2.2;  // ~střed hostova 2–2.7m rozsahu ujeté dráhy skluzu
function guestHasBall(){ return possTeam === 'A'; }
function guestSendInput(action, extra){
  if(!config.online || !config.online.onLocalInput) return;
  try {
    config.online.onLocalInput({
      move: { x: input.x, z: -input.y },   // stejná world-space konvence jako controlUser()
      sprint: !!input.sprint,
      help: !!guestHelpHeld,
      action: action || null,
      shotType: extra && extra.shotType,
      power: extra && extra.power,
      actionSeq: action ? ++guestActionSeq : guestActionSeq,
      t: Date.now(),   // diagnostický timestamp -- viz PvpInputMessage.t
    });
  } catch(e) {}
  if(action) guestActionFxT = time;   // okamžitá lokální vizuální odezva, viz updateGuestMarker
}
// generic press/move/release with swipe detection
function touchBtn(id, opts){
  const el=document.getElementById(id);
  let sx=0,sy=0,cx=0,cy=0,down=false;
  function press(e){ e.preventDefault(); down=true; el.classList.add('down');
    const t=e.changedTouches?e.changedTouches[0]:e; sx=cx=t.clientX; sy=cy=t.clientY;
    try{ hapticLight(); }catch(e){}
    if(opts.onPress) opts.onPress();
  }
  // FC Mobile styl: při tahu prstem se nad tlačítkem ukáže, jaký tah se provede (a tlačítko zvýrazní směr)
  const SW = { btnShoot:{up:'CHIP SHOT',down:'PLACED SHOT',left:'FINESSE',right:'POWER SHOT'}, btnPass:{up:'LOB PASS',left:'DRIVEN LOB',right:'LOW PASS',down:'PASS & GO'},
    btnSprint:{up:'SKILL',down:'SKILL',left:'ROULETTE',right:'SKILL'}, btnThrough:{up:'THROUGH LOB',down:'',left:'',right:''} };
  let hint=null;
  function swDir(){ const dx=cx-sx, dy=cy-sy, TH=24; if(Math.abs(dx)>Math.abs(dy)){ if(dx>TH)return 'right'; if(dx<-TH)return 'left'; } else { if(dy<-TH)return 'up'; if(dy>TH)return 'down'; } return 'tap'; }
  function showHint(){
    try{
      const d=swDir(); const lab=(SW[id]&&SW[id][d])||'';
      if(!lab){ if(hint){ hint.style.display='none'; } el.style.boxShadow=''; return; }
      if(!hint){ hint=document.createElement('div'); hint.style.cssText='position:fixed;z-index:9000;pointer-events:none;padding:.6vh 1.8vh;background:rgba(0,0,0,.78);border:.3vh solid #19e08a;color:#fff;font:italic 800 3vh "Barlow Condensed",Impact,sans-serif;letter-spacing:.3vh;transform:translateX(-50%);white-space:nowrap'; document.body.appendChild(hint); }
      const r=el.getBoundingClientRect(); hint.style.left=(r.left+r.width/2)+'px'; hint.style.top=Math.max(8,r.top-r.height*0.9)+'px'; hint.textContent=(d==='up'?'↑ ':d==='down'?'↓ ':d==='left'?'← ':'→ ')+lab; hint.style.display='block';
      el.style.boxShadow='0 0 2.4vh #19e08a';
    }catch(e){}
  }
  function hideHint(){ try{ if(hint) hint.style.display='none'; el.style.boxShadow=''; }catch(e){} }
  function move(e){ if(!down)return; const t=e.changedTouches?e.changedTouches[0]:e; cx=t.clientX; cy=t.clientY; showHint(); }
  function release(e){ if(!down)return; if(e&&e.preventDefault)e.preventDefault();
    down=false; el.classList.remove('down'); hideHint();
    const dx=cx-sx, dy=cy-sy, TH=24; let dir='tap';
    if(Math.abs(dx)>Math.abs(dy)){ if(dx>TH)dir='right'; else if(dx<-TH)dir='left'; }
    else { if(dy<-TH)dir='up'; else if(dy>TH)dir='down'; }
    if(opts.onRelease) opts.onRelease(dir);
  }
  el.addEventListener('touchstart',press,{passive:false});
  el.addEventListener('touchmove', move, {passive:false});
  el.addEventListener('touchend',  release,{passive:false});
  el.addEventListener('mousedown', press);
  window.addEventListener('mousemove', e=>{ if(down) move(e); });
  window.addEventListener('mouseup',   e=>{ if(down) release(e); });
}

// BUTTON 1 — SHOOT (soupeřova půlka) / CLEAR (vlastní půlka) / SLIDE (obrana)
touchBtn('btnShoot', {
  onPress(){
    if(gkHoldActive()) return; // [THROW] fires on release, not press — see onRelease below
    if(IS_ONLINE_GUEST){ guestChargeStart = time; guestChargingType = guestHasBall() ? 'shoot' : null; return; }
    if(userHasBall()){
      const p = userPlayer;
      // Na vlastní půlce → CLEAR (nekumuluje nabitou střelu)
      if(p && p.pos.x < 0) return;
      beginShootCharge(false);
    }
  },
  onRelease(dir){
    // 2026-09-23 (user request): [THROW] — reuses the btnShoot element while the human GK
    // is holding the ball, see updateMarker()'s gkHoldMode/CSS's #btnZone.gkhold.
    if(gkHoldActive()){ gkThrowBall(userPlayer); return; }
    if(IS_ONLINE_GUEST){
      const power = clamp((time - guestChargeStart) / 1.0, 0, 1);
      guestChargingType = null;
      if(guestHasBall()){
        let shotType = 'standard';
        if(dir==='down') shotType='finesse';
        else if(dir==='up') shotType='chip';
        else if(dir==='right') shotType='power';
        else if(dir==='left') shotType='trivela';
        guestSendInput('shoot', { power, shotType });
      } else {
        // Client-side prediction (COSMETIC, viz guestSlidePredictT komentář výše): SLIDE
        // se lokálně "odehraje" OKAMŽITĚ -- síťové odeslání (guestSendInput) běží souběžně,
        // ne až po něm -- guest tak vidí/slyší reakci bez čekání na round-trip k hostovi.
        const gp = activeAwayPlayer();
        if(gp){
          guestSlidePredictDir.copy(gp.face);
          if(guestSlidePredictDir.lengthSq()<0.01) guestSlidePredictDir.set(-1,0,0);
          guestSlidePredictDir.normalize();
          // Client-side prediction (2026-08-28): rovnou nastav REÁLNÝ skluzový časovač na
          // guestově vlastní postavě, ne jen kosmetický posun pozice (viz updateGuestMarker
          // výše) -- updatePlayerAnimations() (voláno každý guestův snímek) podle `slideT`
          // OKAMŽITĚ přehraje skutečnou skluzovou animaci (záklon těla, vymrštěná noha), ne
          // jen běžeckou pózu s posunutou pozicí. Hostovo potvrzení (viz syncSide výše)
          // tenhle predikovaný čas přirozeně "dorovná", jakmile dorazí.
          gp.slideT = 0.6;
          gp.slideHit = false;
        }
        guestSlidePredictT = time;
        try{ sfxSlide(); }catch(e){}
        guestSendInput('slide');
      }
      return;
    }
    if(userHasBall()){
      const p = userPlayer;
      if(p && p.pos.x < 0){
        // CLEAR: brutální odkop ze své půlky přes celé hřiště
        if(controller === p) performClearance(p);
        return;
      }
      shootSwipe = (dir==='up'?'up':dir==='down'?'down':dir==='right'?'right':dir==='left'?'left':'');
      releaseShoot();
    } else {
      input.slide=true;     // SLIDE
    }
  }
});
// BUTTON 2 — THROUGH (attack) / 2 DEF · GK RUN toggle (defend)
touchBtn('btnThrough', {
  onPress(){
    if(IS_ONLINE_GUEST){
      // Stejná logika jako hostovo "toggle GK or hold to command help", jen zrcadlená
      // pro tým A -- viz updateGuestMarker (guestHelpMode) níže. guestGkRunToggle se
      // přepne OKAMŽITĚ lokálně (optimistický ring/label), autoritativní hodnota
      // (awayGkRunToggle) se přepne na hostovi až zpracuje 'gkToggle', viz controlRemote().
      if(!guestHasBall()){
        if(guestHelpMode==='gk'){ guestGkRunToggle = !guestGkRunToggle; guestSendInput('gkToggle'); }
        else { guestHelpHeld = true; }
      }
      return;
    }
    if(!userHasBall()) {
      if (helpMode==='gk') toggleGKRun();
      else input.help=true;
    }
  },     // toggle GK or hold to command help
  onRelease(dir){
    if(IS_ONLINE_GUEST){
      guestHelpHeld = false;   // uvolnění vždy ukončí "drž" gesto, ať mezitím possession dopadlo jakkoliv
      if(guestHasBall()){
        guestSendInput(dir==='up' ? 'throughLob' : 'through');
      }
      return;
    }
    if(userHasBall()){
      if(dir==='up') input.throughLob=true; else input.through=true;
    } else if (helpMode==='def') {
      input.help=false;
    } else if (throwInActive) { // Povolit PASS po jediném kliknutí na vhazování (aut)
      if (thrower && thrower.team === 'H') {
        doThrowIn(); // Okamžité vhazování
      }
    }
  }
});
// BUTTON 3 — PASS (attack, charged) / SWITCH (defend)
touchBtn('btnPass', {
  onPress(){
    if(gkHoldActive()) return; // [PASS] fires on release, not press — see onRelease below
    if(IS_ONLINE_GUEST){ guestChargeStart = time; guestChargingType = guestHasBall() ? 'pass' : null; return; }
    if(throwInActive){ return; } if(userHasBall()) beginPassCharge();
  },
  onRelease(_dir){
    // 2026-09-23 (user request): [PASS] — reuses the btnPass element while the human GK
    // is holding the ball, see updateMarker()'s gkHoldMode/CSS's #btnZone.gkhold.
    if(gkHoldActive()){ gkPassBall(userPlayer); return; }
    if(IS_ONLINE_GUEST){
      const power = clamp((time - guestChargeStart) / 0.8, 0, 1);
      guestChargingType = null;
      if(guestHasBall()){
        guestSendInput('pass', { power });
      }
      // SWITCH v obraně: guest nemá "aktivního hráče" v hostově smyslu -- updateGuestMarker
      // ho stejně každý snímek automaticky přepočítá na nejbližšího k míči (viz níže),
      // takže tu není co ručně přepínat -- tlačítko zůstává jen pro vizuální symetrii s hostem.
      return;
    }
    if(throwInActive){ input.pass=true; return; }
    if(userHasBall()) releasePass(_dir); else input.switchP=true;
  }
});
// TAP-TO-PASS (EA FC Mobile feel): klepnutí na hřiště pošle míč tam. Hra sama rozhodne ZEMÍ vs
// VZDUCHEM: soupeř na dráze přihrávky (nebo dlouhá vzdálenost) => oblouk, jinak po zemi.
// Klepnutí na spoluhráče (do ~7 m od bodu) = přihrávka přímo jemu do náběhu.
const _tapRay = new THREE.Raycaster(), _tapNdc = new THREE.Vector2(), _tapPlane = new THREE.Plane(new THREE.Vector3(0,1,0), 0), _tapHit = new THREE.Vector3();
// Počáteční rychlost přízemní přihrávky tak, aby míč (valivé tlumení exp(-0.78 t) a globální zpomalení 0.7 v updateBall)
// urazil PŘESNĚ `dist` metrů za čas T. (Dřív se 0.7 ignorovalo -> přihrávky končily ~25 % před cílem.)
function _groundPassSpeed(dist:number, T:number){
  const r = 0.78*0.7;
  return dist*r/(0.7*(1-Math.exp(-r*T)));
}
// Náběh přijímajícího: najdi bod, kam dorazí míč i běžící spoluhráč současně (3 iterace, předpokládá, že běží dál svým směrem).
function _passLeadPoint(bx:number, bz:number, m:any, speedRef:number){
  let t = 0.4, tx = m.pos.x, tz = m.pos.z;
  const vl = Math.hypot(m.vel.x, m.vel.z);
  const vx = vl>0.4 ? m.vel.x : 0, vz = vl>0.4 ? m.vel.z : 0;
  for(let i=0;i<3;i++){
    tx = m.pos.x + vx*t*0.9; tz = m.pos.z + vz*t*0.9;
    const d = Math.hypot(tx-bx, tz-bz);
    t = clamp(d/speedRef, 0.25, 1.4);
  }
  return { tx: clamp(tx,-HX+1,HX-1), tz: clamp(tz,-HZ+1,HZ-1) };
}
function passToPoint(p, tx, tz){
  if(!p || controller!==p) return false;
  const arr = p.team==='H'?homePlayers:awayPlayers;
  const opp = p.team==='H'?awayPlayers:homePlayers;
  // příjemce: nejbližší spoluhráč u bodu klepnutí (jen rozšíří rádius zachycení) — míč ale letí PŘESNĚ na křížek (2026-11-27)
  let mate=null, md=4.5*4.5;
  md=8*8;
  for(const m of arr){ if(m===p||m.isGK) continue; const d=dist2(m.pos.x,m.pos.z,tx,tz); if(d<md){ md=d; mate=m; } }
  if(mate){ passTarget = mate; pendingPassTeam = p.team; const _l2=_passLeadPoint(ballPos.x, ballPos.z, mate, 30); tx=_l2.tx; tz=_l2.tz; }
  tx = clamp(tx, -HX+1, HX-1); tz = clamp(tz, -HZ+1, HZ-1);
  let dx = tx-ballPos.x, dz = tz-ballPos.z; const dist = Math.hypot(dx,dz);
  if(dist < 3) return false;
  const ux=dx/dist, uz=dz/dist;
  // blokuje dráhu soupeř?
  let blocked=false;
  for(const o of opp){
    const rx=o.pos.x-ballPos.x, rz=o.pos.z-ballPos.z;
    const t=rx*ux+rz*uz; if(t<2 || t>dist-1) continue;
    const off=Math.abs(rx*uz-rz*ux);
    if(off<2.4){ blocked=true; break; }
  }
  const air = (blocked && dist>38) || dist>62;
  p.face.set(ux,0,uz);
  if(air){
    const T = clamp(0.42 + dist*0.0105, 0.7, 1.05);   // 2026-11-28: tužší, téměř přímá vzdušná přihrávka (ne oblouk)
    const _df = (1-Math.exp(-0.48*T))/(0.48*T);   // vzdušný odpor ubírá ~20 % délky -> dorovnat, ať dopadne na křížek
    const hs = dist/T/_df;
    ballVel.set(ux*hs, 0.5*GRAV*0.4*T, uz*hs);
    ballGravScale=0.4;
  } else {
    // rychlost spočítaná tak, aby míč (s valivým tlumením exp(-0.78 t)) dorazil přesně na bod klepnutí
    const _T = clamp(dist/38, 0.26, 1.3);
    const sp = _groundPassSpeed(dist, _T);
    ballVel.set(ux*sp, 0, uz*sp);
  }
  showPassMarkers(tx,tz,tx,tz);
  ballCurve=0; if(!air) ballGravScale=1;
  if(controller){ controller.kickCd=0.45; }
  controller=null; ballPossessionCd=0.3; lastTouchTeam=p.team; lastShot=null; triggerKick(p,'pass'); sfxKick();
  if(isKickOff && p.team===kickOffTeam) endKickOff();
  return true;
}
(function setupTapToPass(){
  let t0=0, sx=0, sy=0, tracking=false;
  const dom = renderer.domElement;
  function okTarget(t){
    if(!t || !t.closest) return false;
    if(t.closest('#joyZone,#btnZone,.abtn,#miniMap,#scoreboard,#replayOverlay,#vsIntroOverlay,#matchStatsOverlay,button')) return false;
    return true;
  }
  function down(e){ const pt=e.changedTouches?e.changedTouches[0]:e; if(!okTarget(e.target)) { tracking=false; return; }
    // levá třetina obrazovky = joystick, necháme ho být
    if(pt.clientX < window.innerWidth*0.30) { tracking=false; return; }
    tracking=true; t0=performance.now(); sx=pt.clientX; sy=pt.clientY; }
  function up(e){ if(!tracking) return; tracking=false;
    const pt=e.changedTouches?e.changedTouches[0]:e;
    if(performance.now()-t0>260 || Math.hypot(pt.clientX-sx,pt.clientY-sy)>14) return;
    if(IS_ONLINE_GUEST || isIntroScene || replayActive || celebActive || freeze>0 || throwInActive) return;
    if(!userPlayer || controller!==userPlayer) return;
    const r=dom.getBoundingClientRect();
    _tapNdc.set(((pt.clientX-r.left)/r.width)*2-1, -((pt.clientY-r.top)/r.height)*2+1);
    _tapRay.setFromCamera(_tapNdc, camera);
    if(!_tapRay.ray.intersectPlane(_tapPlane, _tapHit)) return;
    passToPoint(userPlayer, _tapHit.x, _tapHit.z);
  }
  window.addEventListener('touchstart', down, {passive:true});
  window.addEventListener('touchend', up, {passive:true});
  window.addEventListener('mousedown', down);
  window.addEventListener('mouseup', up);
})();
// BUTTON 4 — SPRINT (čistý sprint, žádné kličky)
// Skill-move stars (1-5) from player OVR; swipe directions unlocked by stars (FC Mobile: weaker players have fewer skill swipes)
function skillStarsOf(p){ const sm = p && p.data && p.data.skillMoves; return (typeof sm === 'number' && sm >= 1) ? Math.max(1, Math.min(5, Math.round(sm))) : 1; }
const SKILL_BY_DIR = {
  up:    ['open_up_fake_shot','stepover_and_exit','roulette','rainbow','advanced_rainbow'],
  down:  ['knock_on','fake_shot','heel_chop','drag_back_spin','reverse_elastico'],
  left:  ['knock_on','stepover_and_exit','lateral_heel_to_heel','lane_change','elastico'],
  right: ['open_up_fake_shot','fake_shot','heel_chop','scoop_turn','flair_rainbow'],
};
const _SKILL_STARS:any = {}; for(const _d of Object.keys(SKILL_BY_DIR)) (SKILL_BY_DIR as any)[_d].forEach((id:string,i:number)=>{ if(!_SKILL_STARS[id]||_SKILL_STARS[id]>i+1) _SKILL_STARS[id]=i+1; });
for(const [_i,_st] of Object.entries({body_feint:2,ball_roll_cut:2,ball_roll:3,reverse_stepover:3,heel_to_heel_flick:4,hocus_pocus:4,fake_pass_exit:4,sombrero_flick:5,triple_elastico:5,rabona_fake:5})) _SKILL_STARS[_i]=_st;
const SKILL_DIRS_BY_STARS = { 1:['up','down','left','right'], 2:['up','down','left','right'], 3:['up','down','left','right'], 4:['up','down','left','right'], 5:['up','down','left','right'] };
touchBtn('btnSprint', {
  onPress(){ input.sprint=true; },
  onRelease(_dir){
    input.sprint=false;
    try{
      if(IS_ONLINE_GUEST || !_dir || _dir==='tap') return;
      const p=userPlayer; if(!p || p.isGK) return;
      // Sprint & Tackle (bez míče): swipe doleva = tvrdý skluz (hard tackle)
      if(controller!==p || !userHasBall()){ if(_dir==='left' && !p.slideT && !p.getUpT) startSlide(p); return; }
      const st=skillStarsOf(p); if(!SKILL_DIRS_BY_STARS[st].includes(_dir)) return;
      // Hard Stop (swipe doleva, 1. skill hráče): okamžité zastavení s míčem u nohy
      // 2026-11-26: swipe doleva = klasická točená rulета (roulette) pro všechny hráče
      // 2026-12-02: vlastní přiřazení kliček na swipe (nastavení týmu) — hraje se jen pokud ji hráč umí (hvězdy) a má ji odemčenou
      { const _sl=(globalThis as any).__bzSkillSlots, _ow=(globalThis as any).__bzSkillOwned; const _w=_sl && _sl[_dir];
        if(_w && _SKILL_STARS[_w] && _SKILL_STARS[_w]<=st && (!_ow || _ow.indexOf(_w)>=0)){ startSkillMove(p, _w); return; } }
      if(_dir==='left'){ startSkillMove(p, 'roulette'); return; }
      startSkillMove(p, SKILL_BY_DIR[_dir][st-1]);
    }catch(e){}
  }
});

// ============================================================
//  GAME STATE
// ============================================================
let scoreH=0, scoreA=0;
let scorersHistory = []; // { name: string, minute: number, team: 'H'|'A' }
let matchClock=0;            // seconds elapsed (display)
let controller=null;         // player currently in control of ball
let possTeam='H';            // team considered "in possession"
let lastTouchTeam='H';
let freeze=0;                // >0 => goal celebration freeze (sim paused)
let resetPending=null;       // team to kick off after freeze
let isKickOff=true;          // true until the kicking team makes its first touch/pass
let kickOffTeam='H';         // team taking the kick-off
const elScoreH=document.getElementById('hScore'), elScoreA=document.getElementById('aScore'), elClock=document.getElementById('clock');
const goalOverlay=document.getElementById('goalOverlay'), goalText=document.getElementById('goalText'), goalSub=document.getElementById('goalSub');
const btnZoneEl=document.getElementById('btnZone');
const elBtnShoot=document.getElementById('btnShoot');
const elBtnThrough=document.getElementById('btnThrough');
const elBtnPass=document.getElementById('btnPass');
const elBtnSprint=document.getElementById('btnSprint');
function setLabel(el, txt){ // keep arrow children, only swap the leading text node
  if(el._lbl===txt) return; el._lbl=txt;
  try{ el.classList.toggle('lbl-clear', txt===L('match.hud.clear')); }catch(e){}
  const arrows=[...el.querySelectorAll('.ar')];
  el.textContent=txt; arrows.forEach(a=>el.appendChild(a));
}
let helpMode='def';   // 'def' = 2 DEF press, 'gk' = GK rush

// ============================================================
//  HELPERS (reused temporaries to avoid GC)
// ============================================================
const _v1=new THREE.Vector3(), _v2=new THREE.Vector3(), _v3=new THREE.Vector3();
function dist2(ax,az,bx,bz){ const dx=ax-bx,dz=az-bz; return dx*dx+dz*dz; }
function clamp(v,a,b){ return v<a?a:(v>b?b:v); }

function nearestPlayer(team, x, z, excludeGK){
  let best=null,bd=1e9;
  const arr = team==='H'?homePlayers:awayPlayers;
  for(const p of arr){ if(excludeGK&&p.isGK) continue;
    const d=dist2(p.pos.x,p.pos.z,x,z); if(d<bd){bd=d;best=p;} }
  return best;
}
// ── MINIMAPA (EA FC styl) — 2026-11-22 ─────────────────────────────────────────
// Malé hřiště dole uprostřed: domácí = bílé kroužky, soupeř = trojúhelníky, ovládaný hráč = žlutý
// kroužek s obrysem, míč = bílá tečka. Kreslí se ~20x/s na 2D canvas, žádný dopad na hru.
let _mmCtx = null, _mmLast = 0;
function updateMiniMap(nowSec){
  return;   // minimapa je skrytá (2026-11-30) — nekreslí se
  if(nowSec - _mmLast < 0.05) return;
  _mmLast = nowSec;
  if(!_mmCtx){
    const cv = document.getElementById('miniMap');
    if(!cv) return;
    _mmCtx = cv.getContext('2d');
    if(!_mmCtx) return;
  }
  try{
    const nm=document.getElementById('mmName'); const up=userPlayer;
    if(nm && up){ const t=String(up.name||'').split(' ').pop()!; if(nm.textContent!==t) nm.textContent=t; }
    const jb=document.getElementById('joyBase');
    if(jb){ const ix=input.x, iy=input.y; const on=Math.hypot(ix,iy)>0.15;
      jb.style.setProperty('--arc', on? String(Math.atan2(iy,ix)*180/Math.PI+90)+'deg' : '-35deg'); }
  }catch(e){}
  const cx = _mmCtx, W = 360, H = 236, pad = 14;
  const iw = W - pad*2, ih = H - pad*2;
  const X = (x)=> pad + (x + HX) / FL * iw;
  const Y = (z)=> pad + (z + HZ) / FW * ih;
  cx.clearRect(0,0,W,H);
  // plocha
  cx.fillStyle = 'rgba(8,44,30,0.78)'; cx.fillRect(pad,pad,iw,ih);
  cx.strokeStyle = 'rgba(255,255,255,0.55)'; cx.lineWidth = 2;
  cx.strokeRect(pad,pad,iw,ih);
  cx.beginPath(); cx.moveTo(X(0),pad); cx.lineTo(X(0),pad+ih); cx.stroke();
  cx.beginPath(); cx.arc(X(0),Y(0),CIRCLE_R/FL*iw,0,Math.PI*2); cx.stroke();
  for(const sd of [-1,1]){
    const bx = sd<0 ? X(-HX) : X(HX - BOX_D);
    cx.strokeRect(bx, Y(-BOX_W/2), BOX_D/FL*iw, BOX_W/FW*ih);
    const sx = sd<0 ? X(-HX) : X(HX - SIX_D);
    cx.strokeRect(sx, Y(-SIX_W/2), SIX_D/FL*iw, SIX_W/FW*ih);
  }
  // soupeř — trojúhelníky
  cx.fillStyle = '#e8f1ff'; cx.strokeStyle = 'rgba(0,0,0,0.6)'; cx.lineWidth = 1.5;
  for(const p of awayPlayers){
    if(!p || !p.pos || p.pos.y < -50) continue;
    const px = X(p.pos.x), py = Y(p.pos.z);
    cx.beginPath(); cx.moveTo(px, py-7); cx.lineTo(px+6.5, py+5); cx.lineTo(px-6.5, py+5); cx.closePath();
    cx.fill(); cx.stroke();
  }
  // domácí — kroužky
  cx.fillStyle = '#ffffff';
  for(const p of homePlayers){
    if(!p || !p.pos || p.pos.y < -50) continue;
    cx.beginPath(); cx.arc(X(p.pos.x), Y(p.pos.z), 5.5, 0, Math.PI*2); cx.fill(); cx.stroke();
  }
  // ovládaný hráč
  if(userPlayer && userPlayer.pos){
    const ux = X(userPlayer.pos.x), uy = Y(userPlayer.pos.z);
    cx.fillStyle = '#ffd34d'; cx.strokeStyle = '#00ff85'; cx.lineWidth = 2.5;
    cx.beginPath(); cx.arc(ux, uy, 8, 0, Math.PI*2); cx.fill(); cx.stroke();
  }
  // míč
  cx.fillStyle = '#ffffff'; cx.strokeStyle = '#000'; cx.lineWidth = 1.5;
  cx.beginPath(); cx.arc(X(ballPos.x), Y(ballPos.z), 4, 0, Math.PI*2); cx.fill(); cx.stroke();
}
function activeHomePlayer(){
  // manual switch override (temporary)
  if(forcedUserT>0 && forcedUser) return forcedUser;
  // user controls home player closest to ball (prefer controller if home)
  if(controller && controller.team==='H') return controller;
  return nearestPlayer('H', ballPos.x, ballPos.z, false);
}
// ── ONLINE PvP: obdoba activeHomePlayer() pro tým A (soupeřova strana ovládaná guestem
// přes síť). Beze změny chování, pokud se nikdy nezavolá -- volá se VÝHRADNĚ z hlavní
// smyčky a jen když config.online?.isHost je true (viz níže u "who is the user controlling").
function activeAwayPlayer(){
  if(controller && controller.team==='A') return controller;
  return nearestPlayer('A', ballPos.x, ballPos.z, false);
}

// ============================================================
//  BALL KICKS
// ============================================================
let ballPossessionCd = 0;
let ballGravScale = 1;      // <1 = power shot, minimal drop
let ballCurve = 0;          // lateral acceleration (finesse curl)
let lastShot = null;        // metadata for GK save evaluation
let passTarget = null;      // magnetický příjemce přihrávky — rozšíří mu zachytávací rádius

// charge state for shooting
let shootCharging=false, shootChargeStart=0, shootCharge=0, shootFinesseFlag=false, shootSwipe='';
// charge state for passing (tap = short, hold = driven)
let passCharging=false, passChargeStart=0;
function beginPassCharge(){
  if(!userPlayer || controller!==userPlayer) return;
  if(passCharging) return;
  passCharging=true; passChargeStart=time;
}
function releasePass(swipeDir){
  if(!passCharging) return;
  passCharging=false;
  const p=userPlayer; if(!p) return;
  if(tryUserHeader('pass')) return;                       // headed pass when airborne
  if(controller!==p) return;
  const power=clamp((time-passChargeStart)/0.8, 0, 1);
  p.face.copy(aimDir);                                    // pass along the aiming arrow
  // FC Mobile advanced passing: up = lob, left = driven lob, right = driven ground, down = pass & go
  const _lob = (swipeDir==='up' || swipeDir==='left');
  doPass(p, swipeDir==='right' ? Math.max(power,0.5) : power, _lob);
  if(swipeDir==='down'){ try{ const f=p.team==='H'?1:-1; p.vel.x += f*5; }catch(e){} }
  if(isKickOff) endKickOff();
}

function joystickAwayFromGoal(){
  if(!userPlayer) return false;
  const k=readKeyboardMove(); let ix=input.x+k.x, iy=input.y+k.y;
  const len=Math.hypot(ix,iy); if(len<0.5) return false;
  const attackDir = userPlayer.team==='H'?1:-1;
  return (ix/len)*attackDir < -0.55;          // joystick pulled ~180° away from goal
}
function beginShootCharge(finesse){
  if(!userPlayer) return;
  if(tryUserHeader('shoot')) return;          // airborne -> header / volley
  if(controller!==userPlayer){ if(tryVolley(userPlayer)) return; startStandTackle(userPlayer); return; }  // loose ball -> volley, else tackle
  if(userPlayer.windupT>0) return;
  if(shootCharging) return;
  shootCharging=true; shootChargeStart=time; shootFinesseFlag=finesse; shootSwipe='';
}
function releaseShoot(){
  if(!shootCharging) return;
  shootCharging=false;
  shootCharge = clamp((time-shootChargeStart)/1.0, 0, 1);
  const p=userPlayer;
  if(!p || controller!==p) { shootCharge=0; return; }
  let type='standard';
  if(shootFinesseFlag || shootSwipe==='down') type='finesse';
  else if(shootSwipe==='up') type='chip';
  else if(shootSwipe==='right') type='power';
  else if(shootSwipe==='left') type='trivela';
  else if(joystickAwayFromGoal()) type='driven';
  requestShot(type, shootCharge);
  shootCharge=0;
}
// dispatch a shot request (power needs a wind-up first; airborne -> volley)
function requestShot(type, power01){
  const p=userPlayer; if(!p) return;
  if(tryUserHeader('shoot')) return;                 // lob/volley when airborne
  if(controller!==p){ if(tryVolley(p)) return; startStandTackle(p); return; }
  if(p.windupT>0) return;
  if(type==='power'){ p.windupT=0.45; p._windPow=Math.max(power01||0, 0.85); return; }  // FC Mobile: power shot má delší nápřah, je ale nejrychlejší
  doShoot(p, type, power01||0);
}

// ====== THE 6 FC-MOBILE SHOT TYPES ======
function doShoot(p, type, power01){
  try{ if(p.team==='H' && (p===userPlayer||p===controller)) hapticMedium(); }catch(e){}
  type = type || 'standard'; power01 = power01||0;
  if(p.team==='H') shotsH++; else shotsA++;
  try{ pst(p).sh++; }catch(e){}
  const gx = p.team==='H' ? HX : -HX;
  const defGK = p.team==='H' ? awayPlayers[0] : homePlayers[0];
  const distGoal = Math.abs(gx - ballPos.x);
  const _shotSkill = clamp(1 + (pStat(p,'shooting') - 25) * 0.008, 0.8, 1.25);
  const atkScale = statAttackScale(p.attack, p.team) * _shotSkill;
  
  // Aimed Shots - Magnetic targeting to goal
  let targetZ = (Math.random() - 0.5) * GMZ * 1.5; // Default some spread within goal

  const shooterAttack = p.attack || 10;
  if (shooterAttack >= 18) {
    // HIGH ATTACK (18-26): target corners/top bins
    const cornerSide = (defGK.pos.z >= 0) ? -1 : 1;
    targetZ = cornerSide * (GMZ - 0.4); // Aim for the post
  } else if (shooterAttack >= 8) {
    // NORMAL ATTACK (8-17): target center-ish
    targetZ = (Math.random() - 0.5) * GMZ * 0.6;
  } else {
    // LOW ATTACK (<8): target directly at keeper or slow
    targetZ = defGK.pos.z * 0.8;
  }

  // Bonus rychlosti navázaný na statistiku útoku:
  // Koeficient snížen 0.045→0.010, cap 1.9→1.20:
  // Attack 10 = 1.0× (žádný bonus), Attack 30 = 1.20×, Attack 50 = 1.20× (cap)
  // Zabráníme nadzvukovým střelám při vysokém útoku z PDF (Schick út:30, Mbappe út:48)
  const atkBoost = clamp(1.0 + (shooterAttack - 10) * 0.010, 1.0, 1.20) * clamp(1 + (pStat(p,'shooting') - 25) * 0.003, 0.93, 1.08);

  let tz, speed, gravS=1, curve=0, noise, aimH, chip=false;

  if(type==='finesse'){
    // Točená rána do rohu — přirozený oblouk
    tz = targetZ;
    speed = clamp(23 + distGoal*0.13, 21, 35) * atkBoost;
    curve = (targetZ > 0 ? -1 : 1) * 14;
    gravS = 0.6; noise = 0.008 / atkScale; aimH = 1.6;
  } else if(type==='trivela'){
    // Trivela: outside-of-the-boot curl, bends the opposite way than finesse, a bit faster
    tz = targetZ;
    speed = clamp(25 + distGoal*0.14, 23, 38) * atkBoost;
    curve = (targetZ > 0 ? 1 : -1) * 13;
    gravS = 0.55; noise = 0.012 / atkScale; aimH = 1.5;
  } else if(type==='chip'){
    // LOB — povolený POUZE při swipe nahoru; oblouček
    tz = targetZ;
    speed = clamp(11 + distGoal*0.07, 10, 17);
    noise = 0.02 / atkScale; aimH = 0.7; chip=true;
  } else if(type==='power'){
    // Silná rána — viditelný let, ale stále silná
    tz = targetZ;
    speed = clamp(37 + distGoal*0.21, 37, 57) * atkBoost;
    gravS = 0.15; noise = 0.01 / atkScale; aimH = 1.2;
  } else if(type==='driven'){
    // Placák těsně nad zemí
    tz = targetZ;
    speed = clamp(31 + distGoal*0.17, 31, 47) * atkBoost;
    gravS = 0.55; noise = 0.015 / atkScale; aimH = 0.35;
    const opp=p.team==='H'?awayPlayers:homePlayers;
    let near=false; for(const o of opp){ if(!o.isGK && dist2(o.pos.x,o.pos.z,p.pos.x,p.pos.z)<3*3){near=true;break;} }
    if(near && Math.random()<0.25){ speed*=0.55; tz=(Math.random()-0.5)*30; noise=0.4; }
  } else {
    // STANDARD = klasická přímá střela (TAP na SHOOT)
    // Rychlost snížena ~40%: základní 22-48 m/s → brankář má šanci
    tz = targetZ;
    speed = clamp(29 + distGoal*0.17 + power01*11, 27, 48) * atkBoost;
    gravS = 0.45;
    noise = (p===userPlayer ? 0.01 : 0.06) / atkScale;
    aimH  = 1.1 + power01*0.6;
  }

  // Vysoký útok → mířený do rohu/šibenice
  if (shooterAttack >= 18 && type !== 'driven' && type !== 'chip') {
    aimH = clamp(aimH, 1.4, 2.1);
  }

  let dx, dz;
  if(p===userPlayer){
    // travel toward goal, but influenced by aiming arrow (cone)
    const goalDirX = gx - ballPos.x;
    const goalDirZ = tz - ballPos.z;
    const goalDist = Math.hypot(goalDirX, goalDirZ);
    
    dx = goalDirX / goalDist;
    dz = goalDirZ / goalDist;

  } else {
    dx = gx - ballPos.x; dz = tz - ballPos.z;
    const hl = Math.hypot(dx,dz)||1; dx/=hl; dz/=hl;
  }

  dz += (Math.random()-0.5)*noise*4;
  { const nl=Math.hypot(dx,dz)||1; dx/=nl; dz/=nl; }

  // atkScale aplikujeme s cap 1.25 — zabrání druhé vrstvě exponenciálního násobení
  speed *= clamp(atkScale, 0.7, 1.25);
  if (shooterAttack < 8) speed *= 0.6; // Low attack penalty

  // Normalizovaný elite boost — surové číslo útoku dělíme 15 (zakázáno přímé násobení)
  // att=15→+0%, att=22→+7%, att=30→+15%, att=39+→+18% (cap)
  const eliteShooterBoost = (type !== 'chip') && shooterAttack > 15
    ? 1.0 + clamp((shooterAttack / 15.0 - 1.0) * 0.15, 0.0, 0.18)
    : 1.0;
  speed *= 2.0 * eliteShooterBoost;
  // Hard cap — žádná střela nesmí překročit 88 m/s bez ohledu na statistiky útočníka
  if (speed > 88) speed = 88;
  const tFly = Math.max(0.10, distGoal / speed);
  // 2026-11-27: oblouk jako v minihře Útočník — míč vyletí vedle cíle a ZAKROUŽÍ zpátky přesně do mířeného místa
  // (parabola s konstantním bočním zrychlením, koncový posun = ½·a·T²; mířený bod posuneme o opačný posun).
  // Pravák: FINESSE (vnitřek nártu) zatáčí míč doleva, TRIVELA (vnější část nártu) doprava (vzhledem ke směru letu).
  // Perpendikulára (-dz,dx) = doprava ve směru letu, ballCurve>0 => zatáčí doprava.
  if(type==='finesse' || type==='trivela'){
    // Noha podle postavení útočníka: hráč na levé straně hřiště (z pohledu směru útoku) střílí levačkou, jinak pravačkou.
    // Trivela = vnější část nártu: pravá noha zatáčí doprava, levá doleva. Finesse = vnitřek nártu: opačně.
    const _onLeft = p.team==='H' ? (p.pos.z < -2.5) : (p.pos.z > 2.5);
    p._shotFoot = _onLeft ? 'l' : 'r';
    const _rf = _onLeft ? -1 : 1;
    const sgn = (type==='trivela' ? 1 : -1) * _rf;
    const bow = clamp(distGoal*0.30, 3.0, 8.0) * (type==='trivela' ? 1.0 : 0.9);   // maximální boční odchylka dráhy (m)
    curve = sgn * 2*bow/(tFly*tFly);
    const gdx = dx*distGoal + (-sgn*bow)*(-dz), gdz = dz*distGoal + (-sgn*bow)*(dx);
    const gl = Math.hypot(gdx,gdz)||1; dx = gdx/gl; dz = gdz/gl;
  }
  let vy = (aimH - BALL_R + 0.5*GRAV*gravS*tFly*tFly) / tFly;
  // Clamp vy: chip = vysoký oblouček, standard/power/driven = viditelný fotbalový spád
  const vyMax = chip ? 22 : (type==='standard' || type==='power' || type==='driven') ? 10 : 14;
  vy = clamp(vy, chip?6:1.5, vyMax);

  ballVel.set(dx*speed, vy, dz*speed);
  ballGravScale = gravS; ballCurve = curve;
  if(controller){ controller.kickCd=0.45; }
  controller=null; ballPossessionCd=0.4; ballSpin=0;
  lastTouchTeam=p.team; triggerKick(p); sfxKick();
  lastShot = { team:p.team, goalX:gx, type, fromDist:distGoal, evaluated:false, outcome:'miss', attack:p.attack, ovr:(p.data&&p.data.overall)||70, shooterId:p.data?.id };
  if(isKickOff && p.team===kickOffTeam) endKickOff();
}

// SMART PASS: cílí na nejvolnějšího spoluhráče ve směru joysticku, +25% rychlost, magnetická recepce
function doPass(p, power01, lob){
  power01 = power01||0;
  const isThrough = (power01 > 0.45);
  const arr = p.team==='H'?homePlayers:awayPlayers;
  const opp = p.team==='H'?awayPlayers:homePlayers;

  // Preferuj směr joysticku (aimDir) pokud je aktivní, jinak natočení hráče
  let fx, fz;
  if(aimDir.lengthSq() > 0.01){
    fx = aimDir.x; fz = aimDir.z;
  } else {
    fx = p.face.x; fz = p.face.z;
  }

  let best=null, bestScore=-1e9;

  for(const m of arr){
    if(m===p || m.isGK) continue;
    const rx=m.pos.x-p.pos.x, rz=m.pos.z-p.pos.z;
    const d=Math.hypot(rx,rz);
    if(d<2.5 || d>70) continue;

    const align=(rx*fx+rz*fz)/d; // -1..1
    // Rozšíření kužele na 60° (cos(60°)=0.5) → inteligentnější záběr
    if(align < 0.5) continue;

    // Svoboda: penalizuj spoluhráče, u nichž stojí soupeř blíže než 3.5m
    let freedom = 0;
    for(const o of opp){
      const od = Math.hypot(o.pos.x - m.pos.x, o.pos.z - m.pos.z);
      if(od < 3.5) freedom -= 2.5;
    }

    // Skóre = zarovnání se směrem joysticku + svoboda − vzdálenost (jen mírná penalizace)
    const score = align * 5.0 + freedom - d * 0.05;
    if(score>bestScore){ bestScore=score; best=m; }
  }

  if(!best){
    // Fallback: nejbližší VOLNÝ spoluhráč před hráčem (nikoli jen nejbližší)
    let bestFallScore = -1e9;
    for(const m of arr){
      if(m===p||m.isGK) continue;
      const rx=m.pos.x-p.pos.x, rz=m.pos.z-p.pos.z;
      if(rx*fx+rz*fz<=0) continue; // musí být vpřed
      const d = Math.hypot(rx, rz);
      let freedom = 0;
      for(const o of opp){
        const od = Math.hypot(o.pos.x - m.pos.x, o.pos.z - m.pos.z);
        if(od < 3.5) freedom -= 2.5;
      }
      const fs = freedom - d * 0.1;
      if(fs > bestFallScore){ bestFallScore = fs; best = m; }
    }
  }

  if(!best) return;

  // Nastav magnetického příjemce (rozšíří rádius zachycení míče)
  passTarget = best;
  pendingPassTeam = p.team;

  let tx, tz;
  if (isThrough) {
    const leadAmount = 6 + (p.attack / 5);
    tx = best.pos.x + best.face.x * leadAmount;
    tz = best.pos.z + best.face.z * leadAmount;
  } else {
    // Smart Leading Pass: míč letí do bodu, kam spoluhráč (i když běží) dorazí současně s míčem
    const _lp = _passLeadPoint(ballPos.x, ballPos.z, best, 36);
    tx = _lp.tx; tz = _lp.tz;
  }

  let dx=tx-ballPos.x, dz=tz-ballPos.z;
  const dist=Math.hypot(dx,dz)||1; dx/=dist; dz/=dist;
  // +25% rychlost vs. original: (dist*0.9+9)*1.4 → ×1.75, max 62→70
  let speed = clamp(_groundPassSpeed(dist, clamp(dist/(isThrough?50:46), 0.22, 1.2)), 14, 85);
  // přihrávky (stat 1–50): rychlejší/přesnější přihrávka a hlavně dlouhé přihrávky; slabý přihrávač se plete
  { const _ps = pStat(p,'passing'); speed *= clamp(1 + (_ps - 25) * 0.004 * clamp(dist/30, 0.5, 1.6), 0.9, 1.12);
    const _err = clamp((30 - _ps) / 30, 0, 1) * 0.11 * clamp(dist/30, 0.5, 1.6);
    if(_err > 0){ const _a = (Math.random()-0.5)*2*_err, _c = Math.cos(_a), _s = Math.sin(_a); const _dx = dx*_c - dz*_s, _dz = dx*_s + dz*_c; dx=_dx; dz=_dz; } }

  // OVR BALANCE FIX: Nerf pass speed for low OVR opponents
  if (p.team === 'A' && awayTeamAvgOvr < 8) {
    speed *= 0.6;
  }

  // 2026-11-28: vzduchem jen opravdu dlouhé (nebo blokované dlouhé) přihrávky, krátké vždy po zemi
  let _blk=false;
  for(const o of opp){ const rx=o.pos.x-ballPos.x, rz=o.pos.z-ballPos.z; const t=rx*dx+rz*dz; if(t<2||t>dist-1) continue; if(Math.abs(rx*dz-rz*dx)<2.4){ _blk=true; break; } }
  let _airPass=false;
  if(((lob && dist>28) || dist>56 || (_blk && dist>34)) && dist>9){ _airPass=true;
    // LOFTED PASS – téměř přímá vzdušná dráha, dopad k příjemci.
    const T = clamp(0.42 + dist*0.0105, 0.7, 1.05);
    const hs = dist / T;
    ballVel.set(dx*hs, 0.5*GRAV*0.4*T, dz*hs);
    p._lobKick = true;
  } else {
    ballVel.set(dx*speed, 0.0, dz*speed);
  }
  ballGravScale=_airPass?0.4:1; ballCurve=0;
  if(controller){ controller.kickCd=0.45; }
  controller=null; ballPossessionCd=0.3; lastTouchTeam=p.team; lastShot=null; triggerKick(p, 'pass'); sfxKick();
  p._lobKick = false;
  if(isKickOff && p.team===kickOffTeam) endKickOff();
}
// STANDING TACKLE: stick a leg out (short window). Doesn't auto-steal — it can poke loose.
function startStandTackle(p){
  if(p.pokeT>0 || p.slideT>0 || p.getUpT>0) return;
  // 2026-11-25: načasování nohy podle situace — odhadneme, za jak dlouho se míč dostane do dosahu
  // špičky (reach 1.25 od hráče), a klip (Rohr Defending, dopad nohy ~0.55 s od začátku výřezu)
  // roztáhneme/zrychlíme tak, aby dopad nohy vyšel přesně na ten okamžik. Kontakt s míčem
  // je povolen jen kolem toho okamžiku (noha je opravdu venku).
  let tC = 0.3;
  try{
    const bx=ballPos.x-p.pos.x, bz=ballPos.z-p.pos.z, bd=Math.hypot(bx,bz)||0.001;
    const ux=bx/bd, uz=bz/bd;
    const closing = -((ballVel.x-p.vel.x)*ux + (ballVel.z-p.vel.z)*uz);   // + = míč se blíží
    const gap = Math.max(0, bd - 1.25);
    tC = closing > 0.3 ? gap/closing : (gap < 0.15 ? 0.12 : 0.34);
    tC = Math.max(0.14, Math.min(0.5, tC));
  }catch(e){}
  p._pokeImpact = tC;
  p.pokeT = tC + 0.22; p.pokeDone=false;
  try{ if(!p.isGK && p.anim){ const _dk = Math.random()<0.5 ? 'rrDefend1' : 'rrDefend2'; if(getClip(_dk)) p.anim.playAction(_dk, { timeScale: Math.max(0.8, Math.min(2.6, 0.55 / tC)), force: true }); } }catch(e){}
  sfxTackle();
}
// SLIDING TACKLE: compact lunge that scrapes the grass (short & low).
function startSlide(p){
  try{ if(p===userPlayer||p===controller) hapticMedium(); }catch(e){}
  if(p.slideT>0 || p.getUpT>0) return;
  // TVRDÝ ZÁKAZ SKLUZŮ PRO SOUPEŘE -- platí pro AI tým A v singleplayer/AI zápasech (viz
  // runAI()'s "AI soupeře nikdy neskluzuje" guard), ale ONLINE PvP guest (taky tým A) je
  // REÁLNÝ druhý hráč, ne AI, a musí mít plnou skluzovou schopnost (uživatelský požadavek:
  // "získávání míče musí být okamžité a férové"). config.online.isHost je true VÝHRADNĚ na
  // hostově zařízení ve chvíli, kdy právě zpracovává guestův síťový 'slide' vstup (viz
  // controlRemote()'s case 'slide') -- pro každý jiný zápas (AI vs uživatel, config.online
  // undefined) zůstává zákaz 100% beze změny.
  if(p.team === 'A' && !(config.online && config.online.isHost)) return;

  // Normalizovaný defScale — surové číslo obrany z PDF nesmí linearně prodlužovat skluz.
  // Povolujeme pouze ±15 % variaci; žádné multiplicatory ×2.5 nebo ×4.5.
  const defScale = clamp(statDefenseScale(p.defense, p.team), 0.85, 1.15);

  // Striktní strop: lineární decel → distance = slideSp × slideDuration × 0.5
  // 9.0 × 0.6 × 0.5 = 2.7 m max (pro nejlepší stopery světa), min ~2 m
  const slideSp = clamp(7.5 * defScale, 6.5, 9.0);
  const slideDuration = 0.6; // Pevná doba pro vizuální efekt
  p.slideT = slideDuration;
  p._slideDur = slideDuration;
  p.slideHit = false;
  p.slideDir.copy(p.face); if(p.slideDir.lengthSq()<0.01) p.slideDir.set(p.team==='H'?1:-1,0,0);
  p.slideDir.normalize();
  p._slideSp = slideSp;
  // Apply immediate forward slide impulse
  p.vel.set(p.slideDir.x,0,p.slideDir.z).multiplyScalar(slideSp);
  // Slow the slide-tackle clip down to ~0.45x so it reads as a real dragging slide
  // (root motion is locked to the Hips bind pose in player-anim.ts, so the collision
  // circle alone still drives how far the slide actually travels — see the belt-and-
  // suspenders p.mesh.position.set(p.pos.x,0,p.pos.z) re-assert in animatePlayer()'s
  // isSliding branch below, on top of the unconditional one in updatePlayersPhysics()).
  // 2026-09-23 (6th pass, with video): slowed further from 0.55 per the user's ask.
  // Prefer the shorter "in place" 'player_slide.fbx' export once it's actually in
  // public/models/player/animations/ (getClip(...)-guarded — falls back to the classic
  // 'tackleSlide' clip until then, same self-healing pattern as passInPlace/shootInPlace).
  if (p.anim) {
    const slideClipKey = getClip('slideInPlace') ? 'slideInPlace' : 'tackleSlide';
    // 2026-09-26 (user request, "zrychli hodne tu animaci slide"): bumped way up from the
    // old 0.45x cinematic drag — plays close to the clip's native speed now, so the tackle
    // reads as a snappy real slide instead of slow motion. Physical slide distance/duration
    // (slideSp/slideDuration above) is untouched — only the visual clip playback rate changes.
    p.anim.playAction(slideClipKey, { duration: slideDuration, timeScale: 1.6 });
  }
  sfxSlide();
}
function doSkill(p){
  // Klička: hráč zrychlí, míč ZŮSTANE pod kontrolou (neposkočí pryč)
  triggerKick(p); sfxKick();
  p.vel.add(_v1.set(p.face.x,0,p.face.z).multiplyScalar(5));
  // Míč se NEPOUŠTÍ — zůstane přilepen před hráčem (controller zůstává)
  // Pouze nepatrný boční posun podle typu kličky (roulette, elastico atd.)
  // Skutečné odkopnutí nastane jen při SHOOT nebo PASS
}
// ============================================================
//  PHYSICAL DUELS — shoulder-to-shoulder jostling (souboje)
// ============================================================
let duelA=null, duelD=null, duelT=0, duelCd=0;
function leanSign(p, nx, nz){ return (p.face.x*nz - p.face.z*nx) >= 0 ? 1 : -1; }
function endDuel(){
  if(duelA){ duelA.duelLean=0; } if(duelD){ duelD.duelLean=0; }
  duelA=null; duelD=null; duelT=0;
}
function updateDuels(dt){
  if(duelCd>0) duelCd-=dt;
  const c=controller;
  if(!c || c.isGK || c.gkHoldT>0 || ballPos.y>1.2 || duelCd>0){ endDuel(); return; }
  // nearest opponent to the carrier
  const opp = c.team==='H'?awayPlayers:homePlayers;
  let d=null, bd=1e9;
  for(const o of opp){ if(o.isGK || o.slideT>0 || o.getUpT>0 || o.jostleStun>0) continue;
    const dd=dist2(o.pos.x,o.pos.z,c.pos.x,c.pos.z); if(dd<bd){bd=dd;d=o;} }
  const TOUCH = (PLAY_R*1.85)*(PLAY_R*1.85);   // ~1.57m: meshes overlapping
  if(!d || bd>TOUCH){ endDuel(); return; }

  // ---- Trénink "VS Attack": žádné přetahování o míč na zemi — první kontakt bránícího
  // AI hráče = OKAMŽITÁ ztráta míče (žádná probabilistická jostle fáze). Vlnu pak ukončí
  // a nahradí novou updateTrainingTick() přes lastTouchTeam==='A', viz níže.
  if(IS_TRAINING_VSATTACK && c.team==='H'){
    defenderWins(c, d);
    return;
  }

  // ---- engaged: jostle ----
  duelA=c; duelD=d; duelT+=dt;
  // 20% speed reduction on both (pushing & pulling)
  c.vel.multiplyScalar(0.8); d.vel.multiplyScalar(0.8);
  // separate the meshes a touch so they don't fully interpenetrate
  let nx=d.pos.x-c.pos.x, nz=d.pos.z-c.pos.z; const nl=Math.hypot(nx,nz)||1; nx/=nl; nz/=nl;
  const overlap = (PLAY_R*1.85) - Math.sqrt(bd);
  if(overlap>0){ const s=overlap*0.5; c.pos.x-=nx*s; c.pos.z-=nz*s; d.pos.x+=nx*s; d.pos.z+=nz*s; }
  // lean into each other
  c.duelLean = leanSign(c, nx, nz)*0.26;
  d.duelLean = leanSign(d, -nx, -nz)*0.26;

  // ---- resolve almost immediately for high OVR players ----
  if(duelT>0.1){
    const diff = (d.defense - c.overall);
    const adv = diff / 10 + (pStat(d,'strength') - pStat(c,'strength')) / 25 * 0.8;
    
    let defRate = clamp(0.6 + adv*0.3 + (duelT-0.1)*1.2, 0.1, 10);
    let atkRate = clamp(0.6 - adv*0.3, 0.1, 5) * clamp(1 + (pStat(c,'dribbling') - 25) / 50, 0.6, 1.5);

    if(Math.random() < defRate*dt){ defenderWins(c, d); return; }
    if(Math.random() < atkRate*dt){ attackerShields(c, d); return; }
  }
}
function defenderWins(c, d){
  // hard battle won: poke the ball loose toward the defender's side, attacker stumbles
  const dir = d.team==='H'?1:-1;
  ballVel.set(dir*5 + (Math.random()-0.5)*5, 0.3, (Math.random()-0.5)*6);
  controller=null; ballPossessionCd=0.28; lastTouchTeam=d.team; lastShot=null;
  c.jostleStun = 0.4;
  c.vel.multiplyScalar(0.25);
  duelCd=0.45; sfxTackle(); endDuel();
}
function attackerShields(c, d){
  // shielded successfully: shove the defender off the ball
  let nx=d.pos.x-c.pos.x, nz=d.pos.z-c.pos.z; const nl=Math.hypot(nx,nz)||1; nx/=nl; nz/=nl;
  d.vel.x += nx*9; d.vel.z += nz*9;
  d.jostleStun = 0.32;
  duelCd=0.5; sfxTackle(); endDuel();
}
// THROUGH BALL: lead a forward runner into open space (ground) or over defenders (lob)
function doThrough(p, lob){
  const arr = p.team==='H'?homePlayers:awayPlayers;
  const fx=p.face.x, fz=p.face.z;                      // aim direction
  let best=null, bs=-1e9;
  for(const m of arr){ if(m===p||m.isGK) continue;
    const rx=m.pos.x-p.pos.x, rz=m.pos.z-p.pos.z; const d=Math.hypot(rx,rz);
    if(d<3 || d>58) continue;
    const align=(rx*fx+rz*fz)/d;                       
    // Auto-targeting cone: ~45 degrees (cos(45) approx 0.707)
    if(align<0.707) continue;
    const score = align*5.0 + d*0.02;                  
    if(score>bs){ bs=score; best=m; }
  }
  if(!best){ doPass(p, 0.6); return; } // Trigger through logic in doPass
  
  const leadAmount = 8 + (p.attack / 4);
  const tx=clamp(best.pos.x + best.face.x*leadAmount, -HX+3, HX-3);      
  const tz=clamp(best.pos.z + best.face.z*leadAmount, -HZ+3, HZ-3);
  let dx=tx-ballPos.x, dz=tz-ballPos.z; const D=Math.hypot(dx,dz)||1;
  if(lob){
    const T=clamp(0.8+D*0.02, 1.0, 1.6);
    ballVel.set(dx/T, 0.5*GRAV*T, dz/T);
  } else {
    dx/=D; dz/=D; const speed=clamp(D*0.95+12, 16, 48);
    ballVel.set(dx*speed, 0, dz*speed);
  }
  ballGravScale=1; ballCurve=0;
  if(controller){ controller.kickCd=0.45; }
  controller=null; ballPossessionCd=0.3; lastTouchTeam=p.team; lastShot=null; triggerKick(p, 'pass'); sfxKick();
  if(isKickOff && p.team===kickOffTeam) endKickOff();
}
// SKILL MOVE: quick step-over / turn that jinks past a defender (keeps the ball)
function doSkillMove(p){
  if(p.skillT>0) return;
  p.skillT=0.45;
  const side = (Math.random()<0.5?1:-1);
  const dir = p.team==='H'?1:-1;
  p.vel.set(dir*8, 0, side*9);                        // burst diagonally
  p.face.set(dir*0.5, 0, side).normalize();
  sfxTackle();                                        // light "step" swoosh
}
// SWITCH: hand control to the next closest outfielder
let forcedUser=null, forcedUserT=0;
function switchPlayer(){
  let best=null, bd=1e9;
  for(const m of homePlayers){ if(m.isGK || m===userPlayer) continue;
    const d=dist2(m.pos.x,m.pos.z,ballPos.x,ballPos.z); if(d<bd){bd=d;best=m;} }
  if(best){ forcedUser=best; forcedUserT=2.5; }
}
// ============================================================
//  DEFENSIVE CLEARANCE — brutální odkop vzduchem přes hřiště
// ============================================================
// Sdílená logika brutálního odkopu — EXTRÉMNÍ výška + délka přes celé hřiště
function _executeClearance(p, dirSign){
  // Cíl: hluboko na soupeřovu polovinu — celá délka hřiště (50–60m)
  const rawTx = p.pos.x + dirSign*(50 + Math.random()*14);
  const tx = clamp(rawTx, -HX+3, HX-3);
  const tz = (Math.random()-0.5)*32;
  let dx=tx-ballPos.x, dz=tz-ballPos.z;
  const D = Math.hypot(dx,dz)||1;
  dx/=D; dz/=D;
  // BRUTÁLNÍ odkop: vysoký oblouk + velký horizontální impuls → vždy doletí přes celé hřiště
  // Cíl musí být alespoň 50m od hráče → přepočítej pokud je blíž
  const actualDist = Math.hypot(tx-p.pos.x, tz-p.pos.z);
  const minDist = 50;
  if(actualDist < minDist){
    // Prodluž cíl podél stejného směru
    const scale = minDist / (actualDist||1);
    const adjX = p.pos.x + (tx-p.pos.x)*scale;
    const adjZ = p.pos.z + (tz-p.pos.z)*scale;
    dx = clamp(adjX,-HX+3,HX-3) - ballPos.x;
    dz = clamp(adjZ,-HZ+3,HZ-3) - ballPos.z;
    const D2 = Math.hypot(dx,dz)||1; dx/=D2; dz/=D2;
  }
  // Rychlý horizontál (38 m/s) + vysoký vertikál (peak 10m)
  const horizSpeed = 38;
  const T = Math.max(actualDist, minDist) / horizSpeed;
  const peak = 10.0;
  const halfT = T / 2;
  const vy = (peak + 0.5*GRAV*halfT*halfT) / halfT;
  ballVel.set(dx*horizSpeed, clamp(vy, 18, 32), dz*horizSpeed);
  ballGravScale=1; ballCurve=0;
  if(controller) controller.kickCd=0.5;
  controller=null; ballPossessionCd=0.5; lastTouchTeam=p.team; lastShot=null;
  triggerKick(p); sfxKick();
  aerialActive=true; aerialTimer=T+1.5;
}

function performClearance(p){
  if(!p || controller !== p) return;
  const dirSign = p.team==='H' ? 1 : -1;
  _executeClearance(p, dirSign);
}

// AI odkop: soupeřovi hráči ve svém vápně odkopou míč v 80 % případů
function aiDefensiveClear(p){
  if(!p || controller !== p || p.team==='H') return;
  const ownGoalX = -HX;
  const inOwnBox = p.pos.x < ownGoalX + BOX_D && Math.abs(p.pos.z) < BOX_W/2;
  if(!inOwnBox) return;
  // Tlak útočníků H v dosahu 8m
  let pressed = false;
  for(const h of homePlayers){
    if(h.isGK) continue;
    if(dist2(h.pos.x,h.pos.z,p.pos.x,p.pos.z) < 8*8){ pressed=true; break; }
  }
  if(!pressed) return;
  // 80% šance na odkop (ne 100% aby AI občas zkusila hrát)
  if(Math.random() > 0.80) return;
  // Odkop směrem +X (na naši půlku)
  _executeClearance(p, 1);
}

// goalkeeper high clearance (punt) up the field
function gkPunt(p, mate?:any){
  const dir = p.team==='H'?1:-1;
  let tx = dir*(20+Math.random()*22), tz=(Math.random()-0.5)*44;
  if(mate){ const _lp=_passLeadPoint(ballPos.x, ballPos.z, mate, 22); tx=_lp.tx; tz=_lp.tz; passTarget=mate; pendingPassTeam=p.team; }
  const dx=tx-ballPos.x, dz=tz-ballPos.z, D=Math.hypot(dx,dz)||1;
  const T=clamp(0.8+D*0.018, 1.0, 1.6);
  const _df = (1-Math.exp(-0.48*T))/(0.48*T);      // vzdušný odpor
  const hs = D/T/_df;
  // 2026-11-28: míč se pustí až v okamžiku kontaktu nohy s míčem (animace výkopu je synchronizovaná, ~0.35 s)
  p.gkHoldT=0; p.face.set(dir,0,0); p.vel.set(0,0,0); triggerKick(p);
  p._relT=0.36;
  p._relFn=()=>{
    if(controller!==p) return;
    ballPos.set(p.pos.x + dir*0.8, BALL_R, p.pos.z);
    ballVel.set(dx/D*hs, 0.5*GRAV*T, dz/D*hs);
    ballGravScale=1; ballCurve=0; controller=null; ballPossessionCd=0.4; lastTouchTeam=p.team; sfxKick();
  };
}

// AI brankář rozehrává jako v FC Mobile: vyhlédne volného spoluhráče a podle situace ho najde dlouhým výkopem,
// hodem rukou nebo krátkou přihrávkou (ne jen míč pustí k nohám).
function aiGkDistribute(p){
  const dir = p.team==='H'?1:-1;
  const arr = p.team==='H' ? homePlayers : awayPlayers;
  const opp = p.team==='H' ? awayPlayers : homePlayers;
  let far=null, farS=-1e9, near=null, nearS=-1e9;
  for(const m of arr){
    if(m.isGK) continue;
    let free=8; for(const o of opp){ const od=Math.hypot(o.pos.x-m.pos.x,o.pos.z-m.pos.z); if(od<free) free=od; }
    const d=Math.hypot(m.pos.x-p.pos.x,m.pos.z-p.pos.z);
    const fwd=(m.pos.x-p.pos.x)*dir;
    // dlouhý cíl: dopředu, volný
    const sf = fwd*0.5 + free*2.2 - Math.abs(m.pos.z)*0.1;
    if(d>16 && d<50 && free>3.5 && sf>farS){ farS=sf; far=m; }
    // krátký cíl: blízký a volný
    const sn = free*2 - d*0.8;
    if(d>5 && d<22 && free>4 && sn>nearS){ nearS=sn; near=m; }
  }
  let pressed=false; for(const o of opp){ if(Math.hypot(o.pos.x-p.pos.x,o.pos.z-p.pos.z)<14){ pressed=true; break; } }
  ballPos.set(p.pos.x + dir*0.8, BALL_R, p.pos.z);
  const r=Math.random();
  let _veryClose=false; for(const o of opp){ if(Math.hypot(o.pos.x-p.pos.x,o.pos.z-p.pos.z)<9){ _veryClose=true; break; } }
  if(_veryClose){
    gkPunt(p, far||near||undefined);
  } else if(far && (pressed || r<0.5)){
    if(r<0.6) gkPunt(p, far); else gkThrowBall(p, far);
  } else if(near){
    gkPassBall(p, near);
  } else if(far){
    gkPunt(p, far);
  } else {
    gkPunt(p);
  }
}

// ============================================================
//  AI
// ============================================================
function teamPhase(team){
  if(possTeam===team) return 'ATT';
  if(possTeam && possTeam!==team) return 'DEF';
  return 'LOOSE';
}

// designated chaser (closest) + cover (2nd closest) per team
function twoClosestToBall(arr){
  let c1=null,c2=null,d1=1e9,d2=1e9;
  for(const p of arr){ if(p.isGK) continue;
    const d=dist2(p.pos.x,p.pos.z,ballPos.x,ballPos.z);
    if(d<d1){ d2=d1;c2=c1; d1=d;c1=p; }
    else if(d<d2){ d2=d;c2=p; } }
  return [c1,c2];
}
function computeChasers(){
  const h=twoClosestToBall(homePlayers); homeChaser=h[0]; homeCover=h[1];
  const a=twoClosestToBall(awayPlayers); awayChaser=a[0]; awayCover=a[1];
}
let homeChaser=null, awayChaser=null, homeCover=null, awayCover=null;

function updateFormationTargets(){
  const bx=ballPos.x, bz=ballPos.z;
  for(const p of players){
    const dir = p.team==='H'?1:-1;
    const phase = teamPhase(p.team);
    let tx = p.baseX, tz = p.baseZ;
    p.deepRun = false;

    // KICKOFF / FREEZE / SETPIECE: hráči stojí na svých startovních pozicích, nic víc.
    // Vlastní polovina = bezpečná zóna, žádné pokusy o přeběhnutí do soupeřovy půlky.
    if(isKickOff || freeze>0 || cornerLockActive || cardActive || freeKickActive || penaltyActive){
      // Zacvakni pozici na vlastní polovinu s menší clampem
      if(p.team==='H') tx = Math.min(tx, -0.5);
      else             tx = Math.max(tx,  0.5);
      tx = clamp(tx, -HX+2, HX-2);
      tz = clamp(tz, -HZ+2, HZ-2);
      p.home.set(tx,0,tz);
      p.target.copy(p.home);
      continue;
    }

    // Mentality: posun linie, ale jen mírný, hráči zůstávají ve svých zónách
    let lineShift = 0;
    if (p.team === 'H') {
      lineShift += styleShift;   // attack +6 / ultra +11 / defense -6 / ultra -11 (dřív přepsáno pevnými ±8)
      lineShift += _tacticShift(p, phase);
    } else if (phase==='ATT' && !config.online) {
      lineShift += 5 * dir;      // 2026-12-02: AI soupeř tlačí výš a víc útočí (dřív tvar bez posunu)
    }

    // PŘÍSNÝ ZÁMEK FORMACE 4-3-3:
    // Kompaktnost: hráči se posouvají za míčem jen velmi mírně (lineF sníženo)
    // Tím se zabrání hromadění kolem míče
    const lineF = p.role==='DEF' ? 0.12 : p.role==='MID' ? 0.18 : 0.10;
    tx += clamp(bx, -HX, HX) * lineF + lineShift;
    // Z-osa: velmi malý posun — křídla zůstávají na lajnách, střed uprostřed
    tz += clamp(bz, -HZ, HZ) * 0.08;

    if (p.team === 'H' && mentality === 'DEFEND' && p.role !== 'FWD') {
      tx = Math.min(tx, -4);
    }

    const homeAdvancing = (phase==='ATT' && (p.team==='H' ? bx > -3 : bx < 3));   // 2026-12-02: platí i pro soupeře (dřív jen tým H)
    const _s = dir;

    // ── FWD: křídla drží lajny, útočník drží hrot ──
    if(p.role==='FWD'){
      if(phase==='ATT'){
        if(homeAdvancing){
          tx = _s*clamp(Math.max(_s*bx+14, HX-16), 4, HX-5);
          if(Math.abs(p.fRel.z)>0.5){
            // Křídlo drží SVOJI touchline — PŘÍSNĚ
            tz = Math.sign(p.fRel.z) * (HZ - 4);
          } else {
            // Útočník (ST) zůstává u brankové lajny soupeře
            tz = clamp(bz*0.25, -GMZ-2, GMZ+2);
          }
          tz += Math.sin(time*1.6 + p.runSeed)*2.5;
          p.deepRun = true;
        } else {
          const ahead = (p.team==='H') ? Math.max(bx+16, tx+6) : Math.min(bx-16, tx-6);
          tx = dir>0 ? Math.min(ahead, HX-4) : Math.max(ahead, -HX+4);
          if(Math.abs(p.fRel.z)>0.5){
            tz = Math.sign(p.fRel.z) * (HZ - 5); // křídla na lajnách
          } else {
            tz = clamp(bz*0.2, -GMZ-2, GMZ+2);
          }
          tz += Math.sin(time*1.4 + p.runSeed)*2;
          if(p.team==='H') p.deepRun = true;
        }
      } else {
        // Při obraně FWD drží svoji taktickou zónu, neklesá dolů
        tx = dir>0 ? Math.max(tx, 2) : Math.min(tx, -2);
        if(Math.abs(p.fRel.z)>0.5) tz = Math.sign(p.fRel.z) * (HZ - 6); // křídla na místě
      }
    }

    // ── DEF: stopeři vzadu, beky na svých lajnách ──
    if(p.role==='DEF'){
      if(phase!=='ATT'){
        const opp = p.team==='H'?awayPlayers:homePlayers;
        let mk=null, md=1e9;
        for(const o of opp){ if(o.role==='GK')continue;
          const dz=Math.abs(o.pos.z-p.baseZ); const dd=dz + Math.abs(o.pos.x-p.pos.x)*0.3;
          if(dd<md){md=dd;mk=o;} }
        // Marking: posuň se jen mírně za útočníkem (max 40 % jeho Z-pozice)
        if(mk){ tz = tz*0.65 + mk.pos.z*0.35; }
      }
      // Stopeři (malé |fRel.z|) nesmí vybíhat za půlku
      if(Math.abs(p.fRel.z)<0.4){
        const ownHalfMax = p.team==='H' ? 8 : -8;
        if(p.team==='H') tx = Math.min(tx, ownHalfMax);
        else             tx = Math.max(tx, ownHalfMax);
      }
      // Wing-backs: aggression v ATTACK mentalitě
      if (((p.team==='H' && mentality==='ATTACK') || (p.team==='A' && !config.online)) && Math.abs(p.fRel.z)>0.5 && phase==='ATT') {
        tx = p.team==='H' ? Math.max(tx, bx + 4) : Math.min(tx, bx - 4);
        p.deepRun = true;
      }
    }

    // ── MID: trojice záložníků drží trojúhelník, neshromažďuje se ──
    if(p.role==='MID'){
      if(phase==='ATT'){
        const ahead = (p.team==='H') ? Math.max(bx+7, tx+4) : Math.min(bx-7, tx-4);
        tx = dir>0 ? Math.min(ahead, HX-10) : Math.max(ahead, -HX+10);
        // Z: záložník drží svoji laterální zónu (baseZ), jen malý drift
        tz += Math.sin(time*1.0 + p.runSeed)*4;
        tz = clamp(tz, p.baseZ - 8, p.baseZ + 8); // max 8m od své základní Z-zóny
        if(homeAdvancing && Math.abs(p.fRel.z)<0.2 && _s*bx>12){
          tx = _s*clamp(Math.max(_s*bx+8, HX-20), 6, HX-10);
          p.deepRun = true;
        }
      } else {
        tz += Math.sin(time*0.7 + p.runSeed)*2;
        tz = clamp(tz, p.baseZ - 6, p.baseZ + 6);
      }
    }

    // ── 2026-11-26 CHYTŘEJŠÍ AI ─────────────────────────────────────────────
    {
      const oppArr = p.team==='H'?awayPlayers:homePlayers;
      const ownGoalX = p.team==='H' ? -HX : HX;
      const carrier = controller;
      if(phase==='ATT' && carrier && carrier!==p && carrier.team===p.team && p!==userPlayer && (p.role==='FWD'||p.role==='MID')){
        // a) volný prostor: odsuň cíl od nejbližšího soupeře (max 7 m do strany)
        let nd=1e9, no=null;
        for(const o of oppArr){ if(o.isGK) continue; const d=dist2(o.pos.x,o.pos.z,tx,tz); if(d<nd){nd=d;no=o;} }
        if(no && nd < 8*8){ const push=(1-Math.sqrt(nd)/8)*7; tz += (tz>=no.pos.z?1:-1)*push; }
        // b) nikdy za ofsajdovou čárou (druhý nejzadnější soupeř) -- nabíhají těsně před ni
        const offLine = offsideLineX(p.team);
        const lim = offLine - dir*0.8;
        if(dir*tx > dir*lim) tx = lim;
        // c) nabídka do náběhu: když je nosič pod tlakem, sbíhej se k němu (přihrávka zpět/do strany)
        let pressed=false;
        for(const o of oppArr){ if(!o.isGK && dist2(o.pos.x,o.pos.z,carrier.pos.x,carrier.pos.z) < 3.2*3.2){ pressed=true; break; } }
        if(pressed && p.role==='MID' && _isClosestOfRole(p)){ tx = carrier.pos.x - dir*6; tz = carrier.pos.z + (p.baseZ>=carrier.pos.z?1:-1)*7; }
      } else if(phase==='DEF' && carrier && carrier.team!==p.team && (p.role==='DEF'||p.role==='MID') && p!==userPlayer){
        // d) blokování přihrávkových drah: kryj nejbližšího soupeře z gólové strany a stůj v dráze od nosiče
        let best=null, bd=1e9;
        for(const o of oppArr){ if(o.isGK||o===carrier) continue;
          const d=dist2(o.pos.x,o.pos.z,p.pos.x,p.pos.z); if(d<bd && d<22*22){bd=d;best=o;} }
        if(best){
          const gx0=ownGoalX-best.pos.x, gz0=-best.pos.z; const gl=Math.hypot(gx0,gz0)||1;
          const gsX=best.pos.x+gx0/gl*2.2, gsZ=best.pos.z+gz0/gl*2.2;                 // z gólové strany
          const laneX=carrier.pos.x+(best.pos.x-carrier.pos.x)*0.4, laneZ=carrier.pos.z+(best.pos.z-carrier.pos.z)*0.4; // v dráze
          tx = gsX*0.55 + laneX*0.45; tz = gsZ*0.55 + laneZ*0.45;
        }
      }
    }

    // Hranice hřiště
    tx = clamp(tx, -HX+2, HX-2);
    tz = clamp(tz, -HZ+2, HZ-2);
    p.home.set(tx,0,tz);
    p.target.copy(p.home);
  }
}

// ───────── PŘERUŠENÍ HRY (ofsajd / faul / výkop od brány) ─────────
// Hra se zastaví, obrazovka se ztmaví, hráči se přemístí na správná místa a po krátké pauze se pokračuje.
let restartGuard:any=null;
let stoppageT=0, stoppageTotal=1.5, stoppageApply:any=null, stoppageEl:any=null;
function runStoppage(applyFn:()=>void, total=1.5){
  // 2026-12-02: žádné ztmavení ani dlouhá pauza — přemístění hráčů proběhne hned (příští snímek), hra běží dál
  if(config.online || IS_TRAINING || stoppageT>0 || isPenaltyShootout){ applyFn(); return; }
  stoppageApply=applyFn; stoppageTotal=0.03; stoppageT=0.03; stoppageEl=null;
}
function _hideRings(){ try{ ring.visible=false; arrow.visible=false; aimArrow.visible=false; helpRing.visible=false; _tapCircle.visible=false; _tapCross.visible=false; }catch(e){} }
function updateStoppage(dt:number){
  stoppageT-=dt;
  const el=stoppageT>0 ? stoppageTotal-stoppageT : 99;
  if(stoppageApply && (el>=0.3 || stoppageT<=0)){ const f=stoppageApply; stoppageApply=null; const _snap=[...homePlayers,...awayPlayers].map(q=>[q,q.pos.x,q.pos.z]); try{ f(); }catch(e){ console.error(e); } const _now=performance.now(); for(const [q,ox,oz] of _snap as any[]){ const gx=ox-q.pos.x, gz=oz-q.pos.z; if(gx*gx+gz*gz>0.25){ q._gx=gx; q._gz=gz; q._gT0=_now; } } if(stoppageEl){ stoppageEl.style.transition='opacity .45s ease'; stoppageEl.style.opacity='0'; } }
  if(stoppageT<=0){ if(stoppageEl){ try{ stoppageEl.remove(); }catch(e){} stoppageEl=null; } stoppageT=0; }
}
// ───────── OFSAJD ─────────
// x pozice ofsajdové čáry pro tým `team` = druhý nejzadnější soupeř (včetně brankáře), nejméně střed hřiště.
function offsideLineX(team){
  const dir = team==='H'?1:-1;
  const opp = team==='H'?awayPlayers:homePlayers;
  const xs = opp.filter(o=>!o.isExpelled && !o.sentOff).map(o=>o.pos.x*dir).sort((a,b)=>b-a);
  const line = (xs.length>1 ? xs[1] : (xs[0]||HX));
  return Math.max(0, line)*dir;
}
let offsideSet=null; // { team, ids:Set, passer, t }
function markOffsides(p){
  if(IS_ONLINE_GUEST || IS_TRAINING || isPenaltyShootout) return;
  if(Math.abs(ballPos.z) > HZ-1.8 || Math.abs(ballPos.x) > HX-1.8 || isKickOff) { offsideSet=null; return; } // vhazování/roh/odkop: žádný ofsajd
  const dir = p.team==='H'?1:-1;
  const line = offsideLineX(p.team)*dir;
  const ballLine = ballPos.x*dir;
  const ids = new Set();
  for(const m of (p.team==='H'?homePlayers:awayPlayers)){
    if(m===p || m.isGK || m.isExpelled) continue;
    const mx = m.pos.x*dir;
    if(mx > 0.5 && mx > ballLine + 0.3 && mx > line + 0.3) ids.add(m);
  }
  offsideSet = ids.size ? { team:p.team, ids, passer:p, t:time } : null;
}
let _offBanner=null;
function showOffsideBanner(){
  try{
    const wrap=document.getElementById('wrap'); if(!wrap) return;
    if(_offBanner) _offBanner.remove();
    const d=document.createElement('div'); _offBanner=d;
    d.textContent='OFFSIDE';
    d.style.cssText='position:absolute;left:50%;top:22%;transform:translateX(-50%);z-index:60;padding:1vh 5vh;background:rgba(0,0,0,.72);border-left:.8vh solid #ffd21f;color:#fff;font:italic 800 6vh "Barlow Condensed",Impact,sans-serif;letter-spacing:.6vh;pointer-events:none';
    wrap.appendChild(d); setTimeout(()=>{ try{ d.remove(); }catch(e){} }, 1600);
  }catch(e){}
}
function updateOffside(){
  if(!offsideSet) return;
  if(freeze>0 || cardActive || freeKickActive || penaltyActive || throwInActive || cornerActive || isKickOff || isIntroScene || celebActive || replayActive){ offsideSet=null; return; }
  if(time - offsideSet.t > 6){ offsideSet=null; return; }
  if(!controller) return;
  if(controller.team !== offsideSet.team){ offsideSet=null; return; }   // soupeř míč odebral/zachytil
  if(controller===offsideSet.passer) return;
  if(!offsideSet.ids.has(controller)){ offsideSet=null; return; }        // hrál ho spoluhráč v ofsajdu nebyl
  // OFSAJD: nepřímý volný kop pro bránící tým z místa zásahu
  const off = controller, defTeam = off.team==='H'?'A':'H';
  offsideSet=null;
  const sx = clamp(off.pos.x, -HX+3, HX-3), sz = clamp(off.pos.z, -HZ+3, HZ-3);
  const defArr = defTeam==='H'?homePlayers:awayPlayers;
  let kicker=null, kd=1e9;
  for(const d of defArr){ if(d.isExpelled||d.sentOff) continue; const dd=dist2(d.pos.x,d.pos.z,sx,sz) + (d.isGK?400:0); if(dd<kd){kd=dd;kicker=d;} }
  if(!kicker) return;
  sfxWhistle(); showOffsideBanner();
  const _offTeam = off.team;
  controller=null; ballVel.set(0,0,0);
  runStoppage(()=>{
    ballVel.set(0,0,0); ballPos.set(sx,BALL_R,sz); ball.position.copy(ballPos);
    ballGravScale=1; ballCurve=0; lastShot=null; passTarget=null;
    // útočníci (včetně hráče v ofsajdu) o 7 m dál od míče – nepřímý kop
    for(const a of (_offTeam==='H'?homePlayers:awayPlayers)){
      if(a.isGK) continue;
      const rx=a.pos.x-sx, rz=a.pos.z-sz, rl=Math.hypot(rx,rz)||0.001;
      if(rl<7){ a.pos.x = sx + rx/rl*7; a.pos.z = sz + rz/rl*7; }
      a.vel.set(0,0,0);
    }
    const fdir = defTeam==='H'?1:-1;
    kicker.pos.set(sx - fdir*0.8, 0, sz); kicker.vel.set(0,0,0); kicker.face.set(fdir,0,0);
    controller=kicker; lastTouchTeam=defTeam; possTeam=defTeam; ballPossessionCd=0.6; kicker.kickCd=0.9;
    if(defTeam==='H' && !kicker.isGK){ try{ userPlayer = kicker; }catch(e){} }
    restartGuard = { team: defTeam, x: sx, z: sz, r: 7.5, t: 3.5 };
  }, 1.5);
}

// Je tenhle hráč nejbližší míči ze své role v týmu? (aby se na míč nesbíhali všichni obránci/záložníci najednou)
function _isClosestOfRole(p:any){
  const arr = p.team==='H' ? homePlayers : awayPlayers;
  let best:any=null, bd=1e9;
  for(const m of arr){ if(m.isGK || m.role!==p.role) continue; const d=dist2(m.pos.x,m.pos.z,ballPos.x,ballPos.z); if(d<bd){bd=d;best=m;} }
  return best===p;
}
function runAI(p, dt){
  if(p===userPlayer) return;
  if(p===remotePlayer) return;  // ONLINE PvP: řízen sítí (controlRemote), ne AI -- viz výše
  if(p.isExpelled) return;  // expelled hráč je řízen updateExpelledAnimation, ne AI

  // REAKČNÍ ZPOŽDĚNÍ SOUPEŘE — škálované OVR: slabý soupeř čeká 0.7s, rovnocenný 0.28s
  if (p.team === 'A') {
    if (p._reactionDelay === undefined) p._reactionDelay = 0;
    if (possTeam !== 'A' && !p._reactionApplied) {
      // WC: soupeř dostane +2 OVR bonus pro výpočet reakčního času
      const wcBonus = config.wcMatch === true ? 2 : 0;
      const ovrAdvantage = clamp(((awayTeamAvgOvr + wcBonus) - homeTeamAvgOvr) * 0.04, -0.3, 0.6);
      // Base 0.70 místo 1.0 = 30% rychlejší reakce globálně
      p._reactionDelay = clamp(0.15 - ovrAdvantage * 0.3, 0.03, 0.4);   // 2026-12-02: chytřejší soupeř reaguje rychleji (jako člověk)
      p._reactionApplied = true;
    }
    if (possTeam === 'A') p._reactionApplied = false;
    if (p._reactionDelay > 0) {
      // 2026-11-23: no more dead stop — the player keeps drifting & turning (looks alert, not frozen)
      p._reactionDelay -= dt;
      p.vel.multiplyScalar(Math.max(0, 1 - dt*3.2));
      if(p.vel.lengthSq()>1) faceVel(p);
      return;
    }
  }

  // hold the AI corner taker at the flag until it lofts the ball in
  if(aiCornerPending && p===aiCornerKick){ p.vel.x*=0.5; p.vel.z*=0.5; return; }

  // ... (corner lock)

  const phase = teamPhase(p.team);
  const oppHasOrLoose = !controller || controller.team!==p.team;
  const isChaser = (p===homeChaser && p.team==='H') || (p===awayChaser && p.team==='A');
  const isCover  = (p===homeCover  && p.team==='H') || (p===awayCover  && p.team==='A');
  // committed to a slide / getting up -> no steering (slide velocity handled in updateTackles)
  if(p.slideT>0 || p.getUpT>0){ if(p.vel.lengthSq()>1) faceVel(p); return; }

  // ---------------- Goalkeeper ----------------
  if(p.isGK){
    const ownX = p.team==='H' ? -HX : HX;     // own goal line
    const inDir = p.team==='H' ? 1 : -1;       // toward field interior

    // Brankář drží míč — odpočítej 2s, pak DROP BALL 1m před sebe a rozehraj
    if(controller===p){
      if(p._relT>0){ p._relT-=dt; p.vel.set(0,0,0); if(p._relT<=0){ const f=p._relFn; p._relFn=null; if(f) f(); } return; }
      if(p.gkHoldT>0){
        p.gkHoldT-=dt; p.diveT=0; if(p.gkHoldT>2.0) p.gkHoldT=2.0;
        { const _o=p.team==='H'?awayPlayers:homePlayers; for(const o of _o){ if(Math.hypot(o.pos.x-p.pos.x,o.pos.z-p.pos.z)<9 && p.gkHoldT>0.3){ p.gkHoldT=0.3; break; } } }
        p.target.set(ownX + inDir*2.5, 0, 0);
        p.face.set(inDir,0,0);
        steer(p, dt, 5);
        if(p.gkHoldT<=0){
          // 2026-09-23 (user request): AI rozehrávka náhodně THROW (dlouhý hod) nebo PASS
          // (krátká přihrávka po zemi) po 2s držení míče — přesně stejné funkce jako
          // uživatelova [THROW]/[PASS] tlačítka (viz gkThrowBall()/gkPassBall() výše).
          aiGkDistribute(p);
        }
        return;
      }
      // Brankář bez holdTimeru = okamžitě rozehraj (kopem / hodem / přihrávkou na volného spoluhráče)
      aiGkDistribute(p);
      return;
    }

    // diving save in progress -> commit to it
    if(p.diveT>0){
      p.diveT-=dt;
      p.target.set(ownX + inDir*1.2, 0, clamp(p.diveZ, -GMZ-1.6, GMZ+1.6));
      steer(p, dt, 15); // skok zpomalen (dřív 24)
      return;
    }
    // --- aerial claim: high ball dropping near the 6-yard box -> rush, jump, catch/punch ---
    const ballHigh = ballPos.y>1.1 && !controller;
    const nearGoalAir = (inDir>0 ? (ballPos.x < ownX+SIX_D+3) : (ballPos.x > ownX-SIX_D-3))
                        && Math.abs(ballPos.z) < SIX_W/2+3;
    if(ballHigh && nearGoalAir){
      p.target.set(ballPos.x, 0, ballPos.z);          // charge to the ball
      steer(p, dt, 16); faceVel(p);
      const d=Math.hypot(p.pos.x-ballPos.x, p.pos.z-ballPos.z);
      if(d<3 && ballPos.y>1.6 && ballPos.y<3.8 && p.jy<0.05 && p.jvy<=0) p.jvy=6.4; // leap
      if(d<2.0 && ballPos.y<3.4 && ballPos.y>1.0){
        // attacker contesting? -> punch clear, otherwise catch & hold
        let contest=false;
        const opp=p.team==='H'?awayPlayers:homePlayers;
        for(const o of opp){ if(Math.hypot(o.pos.x-ballPos.x,o.pos.z-ballPos.z)<2.8){contest=true;break;} }
        if(contest){
          ballVel.set(inDir*14, 5.5, (Math.random()-0.5)*9);   // box it away
          ballGravScale=1; ballCurve=0; ballPossessionCd=0.3; lastTouchTeam=p.team; sfxKick();
        } else {
          controller=p; ballVel.set(0,0,0); ballGravScale=1; ballCurve=0; ballPossessionCd=0.1;
          lastTouchTeam=p.team; lastShot=null; p.gkHoldT=5.0;    // caught -> hold (AI ho zkrátí, hráč po 5 s vykopne)
          if (p.anim) p.anim.playAction(Math.random()<0.6?'gkCatch':'gkCatch2', { duration: 0.4, hold: true });
        }
      }
      return;
    }

    // is the ball actually inside this keeper's penalty box?
    const ballInBox = (inDir>0 ? (ballPos.x < ownX+BOX_D) : (ballPos.x > ownX-BOX_D))
                      && Math.abs(ballPos.z) < BOX_W/2;
    const threat = ballInBox && oppHasOrLoose;

    // rest: stand 1m in front of goal centre, tracking the ball's angle (less when ball is far)
    const farFactor = 1 - clamp((Math.abs(ballPos.x-ownX)-18)/40, 0, 0.65);
    let gz = clamp(ballPos.z*0.7*farFactor, -GMZ-1.2, GMZ+1.2);
    let gx = ownX + inDir*1.0;

    // UZAVÍRÁNÍ ÚHLU: stojí na spojnici střed brány -> míč, a čím blíž soupeř, tím víc mu jde naproti
    const _vx = ballPos.x-ownX, _vz = ballPos.z, _D = Math.hypot(_vx,_vz)||1;
    if(oppHasOrLoose && _D<46 && (inDir>0 ? ballPos.x<ownX+46 : ballPos.x>ownX-46)){
      const r = clamp(_D*(_D<24?0.55:0.36), 1.0, 15.5);   // vybíhá naproti (kryje úhel), čím blíž útočník tím víc
      gx = ownX + _vx/_D*r;
      gz = clamp(_vz/_D*r, -GMZ-3, GMZ+3);
      if(Math.abs(ballPos.x-ownX)<6 && !controller){ gx=ballPos.x; gz=ballPos.z; } // smother loose ball
    }
    const gkRush = p.team==='H' ? gkRunToggle : awayGkRunToggle;   // tým H = lokální hráč, tým A = guest přes síť (viz controlRemote)
    if(gkRush){                                   // GK RUN command -> sprint out, narrow angle
      gx = ownX + inDir*(BOX_D-2);
      gz = clamp(ballPos.z, -GMZ-3, GMZ+3);
    }
    // 2026-12-02: 1v1 — když soupeř s míčem v pokutovém území, brankář vybíhá těsně k míči (zavírá úhel) a bere mu ho
    const _ctrlOpp = controller && controller.team!==p.team ? controller : null;
    if(p._gkSmCd>0) p._gkSmCd-=dt;
    if(_ctrlOpp && ballInBox){
      const rr = clamp(_D-3.2, 1.0, 15.5);
      gx = ownX + _vx/_D*rr; gz = clamp(_vz/_D*rr, -GMZ-3, GMZ+3);
      if(Math.hypot(p.pos.x-ballPos.x,p.pos.z-ballPos.z)<2.1 && !(p._gkSmCd>0) && p.slideT<=0){
        p._gkSmCd=1.4;
        if(Math.random()<0.6){
          controller=p; ballVel.set(0,0,0); ballGravScale=1; ballCurve=0; ballPossessionCd=0.1; lastTouchTeam=p.team; lastShot=null; p.gkHoldT=1.2;
          if(p.anim) p.anim.playAction(Math.random()<0.6?'gkCatch':'gkCatch2', { duration: 0.4, hold: true });
          return;
        }
      }
    }
    p.target.set(gx,0,gz);
    // brankář se při pohybu dívá na míč (ne do prázdna) – s bočním krokem / během vpřed i vzad
    { const _fx=ballPos.x-p.pos.x, _fz=ballPos.z-p.pos.z, _fl=Math.hypot(_fx,_fz); if(_fl>0.5) p.face.set(_fx/_fl,0,_fz/_fl); }
    steer(p, dt, (_D<16&&oppHasOrLoose)?36:(_D<34&&oppHasOrLoose||gkRush)?27:17);   // rychlé vybíhání i návrat do brány
    return;
  }

  // ---------------- Aerial: converge under a high ball (corners) ----------------
  if(aerialActive && ballPos.y>1.3 && !controller){
    if(dist2(p.pos.x,p.pos.z,ballPos.x,ballPos.z) < 30*30){
      p.target.set(ballPos.x + ballVel.x*0.25, 0, ballPos.z + ballVel.z*0.25);
      steer(p, dt, 14); faceVel(p);
      return;
    }
  }

  // ---------------- On the ball ----------------
  if(controller===p){ aiOnBall(p, dt); return; }

  // ---------------- Pressing chaser (defend / loose) ----------------
  const _isH = p.team==='H';
  const _pressF = _isH ? (mentality==='ATTACK' ? (styleShift>=11?1.35:1.18) : mentality==='DEFEND' ? (styleShift<=-11?0.55:0.75) : 1) : 1;
  // PARK THE BUS: nepresují daleko od vlastní brány — drží kompaktní tvar a čekají
  const _parkHold = _isH && tacticMode==='park_bus' && ballPos.x > -HX*0.25 && dist2(p.pos.x,p.pos.z,ballPos.x,ballPos.z) > 12*12;
  if(isChaser && oppHasOrLoose && !_parkHold){
    p.target.copy(ballPos);
    steer(p, dt, 16.0*(_isH?clamp(0.9+_pressF*0.1,0.9,1.04):1));                       // agresivnější pressing (+10% rychlost)
    faceVel(p);
    const dB = dist2(ballPos.x,ballPos.z,p.pos.x,p.pos.z);
    if(controller && controller.team!==p.team){
      if(dB < (p.team==='H'?8:6.5) && dB>2.2 && p.slideT<=0 && p.getUpT<=0 && p.pokeT<=0 && (p._slideCd||0)<=0 && Math.random()<(p.team==='H'?0.03*_pressF:0.045)){ p._slideCd=4+Math.random()*3; startSlide(p); }       // slide (i soupeř)
      else if(dB < 3.0 && p.pokeT<=0 && p.slideT<=0 && p.getUpT<=0 && Math.random()<0.07) startStandTackle(p); // poke
    }
    return;
  }

  // ---------------- Cover defender ----------------
  if(isCover && oppHasOrLoose && !(p.team==='H' && tacticMode==='park_bus' && ballPos.x > -HX*0.25)){   // park the bus: cover jen drží tvar (blok níž)
    // Komandovaný "2 DEF" press: tým H z lokální klávesy/tlačítka (input.help), tým A
    // z guestova síťového vstupu (remoteHelp, viz controlRemote) -- guest posílá help:true
    // jen když je sám v obranném režimu (guestHelpMode==='def'), takže tu netřeba žádný
    // ekvivalent helpMode pro A.
    const commandedPress = (p===homeCover && p.team==='H' && ((input.help && helpMode==='def') || tacticMode==='rushing' || (mentality==='ATTACK' && styleShift>=11 && ballPos.x>-HX*0.2)))
                         || (p===awayCover && p.team==='A' && remoteHelp);
    if(commandedPress){
      p.target.copy(ballPos); steer(p, dt, 15.5); faceVel(p);   // commanded press
      const dB=dist2(ballPos.x,ballPos.z,p.pos.x,p.pos.z);
      if(controller && controller.team!==p.team && dB<3.2 && p.pokeT<=0 && p.slideT<=0 && p.getUpT<=0 && Math.random()<0.12) {
        startStandTackle(p);
      }
      return;
    }
    const ownX = p.team==='H'? -HX : HX;
    p.target.set(ballPos.x*0.55 + ownX*0.45, 0, ballPos.z*0.7);  // goal-side cover
    steer(p, dt, 12.5); faceVel(p);
    return;
  }

  // ---------------- Aggressive Home defenders: step up & press in our half ----------------
  if(p.team==='H' && p.role==='DEF' && oppHasOrLoose && ballPos.x < -8 && _isClosestOfRole(p)){
    const dB = dist2(ballPos.x,ballPos.z,p.pos.x,p.pos.z);
    if(dB < 24*24){
      // close down the carrier, staying just goal-side to block the forward path / shot line
      p.target.set(ballPos.x - 2.2, 0, ballPos.z*0.85);
      steer(p, dt, 13.5); faceVel(p);
      if(controller && controller.team==='A' && p.pokeT<=0 && p.slideT<=0 && p.getUpT<=0 && Math.random()<0.05){
        if(dB < 2.6*2.6 && Math.random()<0.05) startStandTackle(p);     // block path
      }
      return;
    }
  }

  // ---------------- Obrana: hlídání (marking) místo pouhého běhání za míčem ----------------
  if(oppHasOrLoose && !p.isGK){
    const ownGX = p.team==='H' ? -HX : HX;
    const opp = p.team==='H' ? awayPlayers : homePlayers;
    const mates = p.team==='H' ? homePlayers : awayPlayers;
    let mk=null, md=1e9;
    for(const o of opp){
      if(o.isGK || o===controller) continue;
      // hrozba: soupeř blíž k mé brance než ke středu / v mém okolí
      const d=dist2(o.pos.x,o.pos.z,p.pos.x,p.pos.z);
      if(d>=md || d>26*26) continue;
      // nehlídá ho už blíž spoluhráč
      let taken=false;
      for(const m of mates){ if(m===p||m.isGK) continue; if(dist2(o.pos.x,o.pos.z,m.pos.x,m.pos.z)+6 < d){ taken=true; break; } }
      if(taken) continue;
      md=d; mk=o;
    }
    if(mk && (p.role==='DEF' || p.role==='MID' || (ballPos.x*(p.team==='H'?1:-1) < 4))){
      const gx2=ownGX-mk.pos.x, gz2=-mk.pos.z, gl=Math.hypot(gx2,gz2)||1;
      // stojí mezi soupeřem a vlastní brankou, blíž k míči (zakrývá přihrávku)
      const bx=ballPos.x-mk.pos.x, bz=ballPos.z-mk.pos.z, bl=Math.hypot(bx,bz)||1;
      p.target.set(mk.pos.x + gx2/gl*1.8 + bx/bl*0.9, 0, mk.pos.z + gz2/gl*1.2 + bz/bl*0.9);
      steer(p, dt, 12.5); faceVel(p);
      return;
    }
  }
  // ---------------- Útok: smysluplné náběhy a otevírání prostoru pro přihrávku ----------------
  if(phase==='ATT' && controller && controller.team===p.team && controller!==p && !p.isGK && (p.role==='FWD' || p.role==='MID')){
    const aDir = p.team==='H' ? 1 : -1;
    const goalXx = aDir*HX;
    // každý nabíhá do SVÉHO pruhu podle své formační zóny (baseZ) — ne všichni na jednu stranu k nosiči
    const lane = clamp(p.baseZ*0.9 + controller.pos.z*0.2 + Math.sin(time*0.6 + (p.num||p.pos.x))*2.5, -HZ+5, HZ-5);
    const run = clamp(controller.pos.x + aDir*((p.role==='FWD' ? 20 : 11) + (((p.num||0)%3)-1)*3), -HX+6, HX-6);
    p.target.set(aDir>0 ? Math.min(run, goalXx-6) : Math.max(run, goalXx+6), 0, lane);
    steer(p, dt, p.role==='FWD' ? 14.5 : 12.5); faceVel(p);
    return;
  }

  // ---------------- Hold formation / make runs ----------------
  let sp = 10;
  if(phase==='ATT' && (p.role==='FWD'||p.role==='MID')) sp = 13.5; // sprint into space
  if(p.deepRun) sp = 15.5;                                          // aggressive deep run
  steer(p, dt, sp);
  if(p.vel.lengthSq()>1) faceVel(p);
}

// DROP BALL: Brankář spustí míč 1m před sebe na zem a rozehraje ho
// Zaručeně nikdy nezasekne — pokud doPass selže, kopne míč dopředu sám
function gkDropBall(p){
  const dir = p.team==='H'?1:-1;
  // Polož míč přesně 1m před brankáře na zem
  ballPos.set(
    p.pos.x + p.face.x * 1.0,
    BALL_R,
    p.pos.z + p.face.z * 1.0
  );
  ballVel.set(0,0,0);
  ballGravScale=1; ballCurve=0;
  controller=null; ballPossessionCd=0.15; lastTouchTeam=p.team; lastShot=null;
  p.gkHoldT=0;
  triggerKick(p); sfxKick();

  // Zkus nahrát spoluhráči — pokud selže, kopni míč dopředu slabým impulsem
  p.face.set(dir,0,0);
  const arr = p.team==='H'?homePlayers:awayPlayers;
  let best=null, bd=1e9;
  for(const m of arr){ if(m.isGK) continue;
    const d=dist2(m.pos.x,m.pos.z,p.pos.x,p.pos.z); if(d<bd){bd=d;best=m;} }
  if(best){
    const dx=best.pos.x-ballPos.x, dz=best.pos.z-ballPos.z, D=Math.hypot(dx,dz)||1;
    const speed=clamp(D*0.8+8, 10, 30);
    ballVel.set(dx/D*speed, 0.5, dz/D*speed);
  } else {
    // Záloha: krátký kop dopředu do volného prostoru
    ballVel.set(dir*14, 0.5, (Math.random()-0.5)*6);
  }
  controller=null; ballPossessionCd=0.4;
}

// ============================================================
//  GOALKEEPER DISTRIBUTION — [THROW] / [PASS] (2026-09-23, user request)
// ============================================================
// Called the moment the keeper releases the ball from his gloves, either by the human's
// dedicated [THROW]/[PASS] HUD buttons (see touchBtn('btnPass'/'btnShoot')'s GK-hold
// branch + updateMarker()'s gkHoldMode) or by the AI picking one at random once its own
// gkHoldT hold timer runs out (see runAI()'s isGK branch below) -- same two functions,
// same physics, for both.

// THROW: goalkeeper overhand throw.fbx -- a real hand throw (flatter/faster arc than a
// kick), launched at the furthest free teammate so it actually covers ground downfield.
function gkThrowBall(p, mate?:any){
  if (p.anim) p.anim.playAction('gkOverhandThrow', { duration: 0.55, force: true });
  const dir = p.team==='H' ? 1 : -1;
  const arr = p.team==='H' ? homePlayers : awayPlayers;
  let best=mate||null, bd=-1;
  if(!best) for(const m of arr){
    if(m.isGK) continue;
    const d = dist2(m.pos.x, m.pos.z, p.pos.x, p.pos.z);
    if(d > bd){ bd=d; best=m; }
  }
  let tx = best ? best.pos.x : p.pos.x + dir*30;
  let tz = best ? best.pos.z : p.pos.z;
  if(best){ const _lp=_passLeadPoint(p.pos.x, p.pos.z, best, 18); tx=_lp.tx; tz=_lp.tz; passTarget=best; pendingPassTeam=p.team; }
  const dx=tx-p.pos.x, dz=tz-p.pos.z, D=Math.hypot(dx,dz)||1;
  const T = clamp(0.7 + D*0.02, 1.0, 1.9);
  ballPos.set(p.pos.x + p.face.x*0.7, 1.8, p.pos.z + p.face.z*0.7);
  ballVel.set(dx/T, 0.5*GRAV*T*0.55, dz/T); // flatter than gkPunt()'s kicked clearance
  ballGravScale=1; ballCurve=0; controller=null; ballPossessionCd=0.4;
  lastTouchTeam=p.team; lastShot=null; p.gkHoldT=0; p.diveT=0;
  p.face.set(dir,0,0);
  sfxKick();
}

// PASS: goalkeeper pass.fbx -- short, low ground pass straight out of the gloves to the
// nearest free teammate (same target-picking as gkDropBall(), just released directly
// instead of touching the ground in front of the keeper first).
function gkPassBall(p, mate?:any){
  if (p.anim) p.anim.playAction('gkPass', { duration: 0.5, force: true });
  const dir = p.team==='H' ? 1 : -1;
  const arr = p.team==='H' ? homePlayers : awayPlayers;
  let best=mate||null, bd=1e9;
  if(!best) for(const m of arr){ if(m.isGK) continue;
    const d=dist2(m.pos.x, m.pos.z, p.pos.x, p.pos.z); if(d<bd){bd=d; best=m;} }
  ballPos.set(p.pos.x + p.face.x*0.9, BALL_R, p.pos.z + p.face.z*0.9);
  ballGravScale=1; ballCurve=0;
  if(best){
    const _lp=_passLeadPoint(ballPos.x, ballPos.z, best, 24);
    const dx=_lp.tx-ballPos.x, dz=_lp.tz-ballPos.z, D=Math.hypot(dx,dz)||1;
    const speed=clamp(_groundPassSpeed(D, clamp(D/24,0.3,1.4)), 9, 40);
    passTarget=best; pendingPassTeam=p.team;
    ballVel.set(dx/D*speed, 0.0, dz/D*speed);
  } else {
    ballVel.set(dir*10, 0.4, (Math.random()-0.5)*4);
  }
  controller=null; ballPossessionCd=0.35; lastTouchTeam=p.team; lastShot=null; p.gkHoldT=0; p.diveT=0;
  p.face.set(dir,0,0);
  sfxKick();
}

function aiGkClear(p){
  p.face.set(p.team==='H'?1:-1,0,0);
  doPass(p);
}
function endKickOff(){ isKickOff=false; _koShow(false); }
let kickoffPassT=0.7;
function runKickoff(dt){
  if(!isKickOff) return;
  const taker = (kickOffTeam==='H') ? homeChaser : awayChaser;
  if(!taker) return;
  if(controller!==taker){
    taker.target.copy(ballPos); steer(taker, dt, 12); faceVel(taker);   // walk onto the ball
  } else {
    taker.vel.x*=0.6; taker.vel.z*=0.6;
    kickoffPassT -= dt;
    // Výkop uživatelova týmu čeká na hráče (tlačítko KICK OFF / PASS / SHOOT) — jako ve FC Mobile; AI rozehrává sama.
    const manual = !config.online && !IS_TRAINING && !IS_PENALTY_MINIGAME && kickOffTeam==='H' && !isIntroScene;   // = _koManual() bez ohledu na oslavy
    if(manual && (celebActive || replayActive || freeze>0 || cardActive || isIntroScene)){ _koShow(false); }
    else if(manual){
      _koShow(true, taker);
      _koWaitT += dt;
      if(_koWaitT > 15) doKickoffPass(taker);       // pojistka, kdyby hráč nic nestiskl
    } else if(kickoffPassT<=0) doKickoffPass(taker); // AI: výkop na svého záložníka
  }
}
let _koWaitT = 0;
// Výkop uživatelova (domácího) týmu čeká na KICK OFF: do té doby se nikdo (kromě výkopníka, který jde k míči) nehýbe.
function _koManual(){ return !!(isKickOff && !config.online && !IS_TRAINING && !IS_PENALTY_MINIGAME && kickOffTeam==='H' && !isIntroScene && !introWalking && !lineupActive && !celebActive && !replayActive); }
function _koFrozen(p:any){ return _koManual() && p!==(kickOffTeam==='H'?homeChaser:awayChaser); }
let _koBtn: HTMLElement | null = null;
let _koTaker: any = null;
function _koShow(on:boolean, taker?:any){
  try{
    if(!_koBtn){
      const wrap = document.getElementById('wrap'); if(!wrap) return;
      _koBtn = document.createElement('button');
      _koBtn.id = 'koBtn'; _koBtn.textContent = 'KICK OFF';
      _koBtn.style.cssText = 'position:absolute;left:calc(50% - 11vh);top:18vh;z-index:60;padding:2.2vh 5vh;font:italic 800 3.4vh "Barlow Condensed","Teko",sans-serif;letter-spacing:.5vh;color:#031a14;background:linear-gradient(90deg,#00ff85,#19c7ff);border:0;border-radius:1.2vh;box-shadow:0 0 3vh rgba(0,255,133,.55);display:none;animation:koPulse 1s ease-in-out infinite;';
      const st = document.createElement('style'); st.textContent='@keyframes koPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}'; document.head.appendChild(st);
      const fire = (e:Event)=>{ e.preventDefault(); e.stopPropagation(); if(isKickOff && _koTaker && controller===_koTaker) doKickoffPass(_koTaker); };
      _koBtn.addEventListener('click', fire); _koBtn.addEventListener('touchend', fire);
      wrap.appendChild(_koBtn);
    }
    if(taker) _koTaker = taker;
    _koBtn.style.display = on ? 'block' : 'none';
    if(!on) _koWaitT = 0;
  }catch(e){}
}
function doKickoffPass(p){
  const arr=p.team==='H'?homePlayers:awayPlayers;
  const dirS = p.team==='H'?1:-1;     // směr útoku
  // Jako FC Mobile: výkop jde krátce DOZADU/do strany na nejbližšího volného záložníka (ne dopředu do soupeře)
  let best=null, bd=1e9;
  for(const m of arr){ if(m===p||m.isGK) continue;
    // výkop na středového hráče (ne na křídlo), co nejblíž soupeřově bráně, aby ho soupeř hned nesebral
    const ahead = (m.pos.x-p.pos.x)*dirS;
    const d = (m.role==='MID' ? 0 : 25) + Math.abs(m.pos.z)*1.6 - ahead*0.6;
    if(d<bd){bd=d;best=m;} }
  if(!best) best=nearestPlayer(p.team,p.pos.x,p.pos.z,true);
  if(best){
    passTarget=best; pendingPassTeam=p.team;
    const _lp=_passLeadPoint(ballPos.x, ballPos.z, best, 30);
    const dx=_lp.tx-ballPos.x, dz=_lp.tz-ballPos.z, D=Math.hypot(dx,dz)||1;
    const speed=clamp(_groundPassSpeed(D, clamp(D/26,0.3,1.4)), 10, 45);
    ballVel.set(dx/D*speed, 0, dz/D*speed);
    p.face.set(dx/D,0,dz/D);
  } else {
    ballVel.set(p.team==='H'?-12:12, 0, 0);
  }
  ballGravScale=1; ballCurve=0;
  controller=null; ballPossessionCd=0.22; lastTouchTeam=p.team; lastShot=null;
  p.kickCd=0.4; triggerKick(p,'pass'); sfxKick();
  endKickOff();                                     // unfreeze the instant the pass leaves the foot
}

function _laneBlocked(p, m){
  const opps = p.team==='H' ? awayPlayers : homePlayers;
  const ax=p.pos.x, az=p.pos.z, bx=m.pos.x, bz=m.pos.z;
  const vx=bx-ax, vz=bz-az, L2=vx*vx+vz*vz||1;
  for(const o of opps){
    if(o.isExpelled) continue;
    const t=((o.pos.x-ax)*vx+(o.pos.z-az)*vz)/L2;
    if(t<0.12||t>0.95) continue;
    const px=ax+vx*t, pz=az+vz*t;
    if((o.pos.x-px)**2+(o.pos.z-pz)**2 < 1.8*1.8) return true;
  }
  return false;
}

function aiOnBall(p, dt){
  const goalX = p.team==='H'? HX : -HX;
  const dirSign = p.team==='H'?1:-1;
  const distGoal = Math.abs(goalX-p.pos.x);
  p.decideT = (p.decideT||0) - dt;

  // SOUPEŘOVA AI: odkop z vlastního vápna pokud je pod tlakem
  if(p.team==='A'){
    aiDefensiveClear(p);
    if(controller !== p) return;
  }

  if (p.decideT > 0) { steer(p, dt, 5.0); faceVel(p); return; }

  // ── OVR FAKTOR: řídí rychlost rozhodování, agresivitu a přesnost ─────────
  const myOvr  = p.team==='H' ? homeTeamAvgOvr : awayTeamAvgOvr;
  const oppOvr = p.team==='H' ? awayTeamAvgOvr : homeTeamAvgOvr;
  // WORLD CUP: lookup tabulka pohárových handicapů — přísná i pro papírově silnějšího hráče
  // LIGA/PŘÁTELÁCI: čisté lineární pravidlo 1 OVR = 4 %
  const ovrFactor = config.wcMatch === true
    ? getWCOvrFactor(p.team)
    : clamp((myOvr - oppOvr) * 0.04 + (p.team==='A' ? 0.2 : 0), -0.4, 0.8);   // 2026-12-02: při shodném OVR hraje soupeř stejně / o chlup lépe

  // Silnější tým rozhoduje rychleji, slabší čeká déle
  const baseDecide = 0.5 - ovrFactor * 0.2;  // dominance = kratší rozmyšlení

  const inAttackingThird = p.team==='H' ? p.pos.x > HX*0.3 : p.pos.x < -HX*0.3;
  const inEnemyBox = p.team==='H' ? p.pos.x > HX-BOX_D : p.pos.x < -HX+BOX_D;
  // ── HERNÍ PLÁN (jen tým hráče): styl = riziko/střelba, taktika = způsob rozehrávky ──
  const _hp = p.team==='H';
  const _tac = _hp ? tacticMode : 'none';
  const _atk = _hp ? (mentality==='ATTACK' ? (styleShift>=11?1.5:1.25) : mentality==='DEFEND' ? (styleShift<=-11?0.55:0.75) : 1) : 1;
  const _possess = _tac==='possession', _longB = _tac==='long_ball', _counter = _tac==='counter', _rush = _tac==='rushing', _bus = _tac==='park_bus';

  // ── 0. POD TLAKEM: obránce do 2.6 m → raději rychle nahrát volnému spoluhráči (nesmí ztratit míč) ──
  if(p.team==='A'){
    const _pr = nearestPlayer('H', p.pos.x, p.pos.z, true);
    if(_pr && dist2(_pr.pos.x,_pr.pos.z,p.pos.x,p.pos.z) < 2.6*2.6 && Math.random() < clamp(0.55+ovrFactor*0.3,0.3,0.9)){
      const _tm = awayPlayers; let _b=null,_bs=-1e9;
      for(const m of _tm){
        if(m===p||m.isGK) continue;
        const d=Math.hypot(m.pos.x-p.pos.x,m.pos.z-p.pos.z); if(d<4||d>26) continue;
        const mk=nearestPlayer('H',m.pos.x,m.pos.z,true);
        if(mk && dist2(mk.pos.x,mk.pos.z,m.pos.x,m.pos.z)<3.2*3.2) continue;
        const sc=(m.pos.x-p.pos.x)*dirSign*0.5 - d*0.1 - Math.abs(m.pos.z-p.pos.z)*0.1;
        if(sc>_bs){_bs=sc;_b=m;}
      }
      if(_b){ p.decideT=0.25; p.face.set(_b.pos.x-p.pos.x,0,_b.pos.z-p.pos.z).normalize(); doPass(p,0); return; }
    }
  }

  // ── 1. CENTR Z KŘÍDLA — škálovaný podle OVR ─────────────────────────
  if(inAttackingThird){
    const nearEndLine = distGoal < 16;
    const onWing = Math.abs(p.pos.z) > HZ * 0.60;
    if(nearEndLine && onWing){
      p.decideT = baseDecide;
      p.face.set(dirSign, 0, -Math.sign(p.pos.z)*0.5).normalize();
      doThrough(p, true);
      return;
    }
  }

  // ── 2. CHLADNOKREVNÁ STŘELA ZPOZA VÁPNA — agresivita roste s OVR ────
  {
    // Práh vzdálenosti: lepší tým střílí z dálky (až 28m), slabší jen z blízka
    const shootRange = (16 + clamp(ovrFactor * 12, 0, 12)) * (_atk>1?1.15:_atk<1?0.85:1) * (_possess?0.85:1); // 16–28m, plán mění odvahu střílet
    const inShootRange = distGoal < shootRange && Math.abs(p.pos.z) < 22;
    if(inAttackingThird && inShootRange){
      // Základní šance: 10% z dálky, 45% z vápna — škálovaná OVR faktorem
      const baseChance = inEnemyBox ? 0.45 : (distGoal < 22 ? 0.25 : 0.12);
      const shootChance = clamp(baseChance * (1 + ovrFactor) * _atk * (_possess && !inEnemyBox ? 0.5 : 1) * (_rush||_counter ? 1.2 : 1), 0.05, 0.90);
      if(Math.random() < shootChance){
        p.decideT = baseDecide * 0.8;
        p.face.set(goalX-p.pos.x, 0, -p.pos.z*0.15).normalize();
        // Lepší tým = přesnější a silnější střela
        const power = clamp(0.7 + ovrFactor*0.3, 0.7, 1.0);
        const r = Math.random();
        const type = distGoal < 14
          ? (r < 0.35 ? 'chip' : 'power')
          : ovrFactor > 0.3
            ? (r < 0.4 ? 'power' : r < 0.65 ? 'driven' : 'standard')
            : (r < 0.25 ? 'finesse' : r < 0.45 ? 'driven' : 'standard');
        doShoot(p, type, power);
        return;
      }
    }
  }

  // ── 3. PŘIHRÁVKA DO ULIČKY — škálovaná inteligencí OVR ─────────────
  {
    // Lepší tým skenuje uličky agresivněji a s větším dosahem
    const throughRange = (30 + clamp(ovrFactor * 10, 0, 15)) * (_longB ? 1.5 : 1); // 30–45m (long ball až 65 m)
    const throughChance = clamp((0.55 + ovrFactor * 0.25) * (_counter ? 1.5 : _longB ? 1.35 : _possess ? 0.55 : 1) * (_atk>1?1.15:_atk<1?0.8:1), 0.15, 0.95);
    // Minimální rychlost náběhu pro "volný prostor" klesá s OVR (lepší tým vidí i pomalé náběhy)
    const minRunSpeed = clamp(2.5 - ovrFactor * 1.0, 0.8, 2.5);

    let bestThrough = null, bestThroughScore = -1;
    const myTeamArr = p.team==='H' ? homePlayers : awayPlayers;
    for(const m of myTeamArr){
      if(m===p || m.isGK) continue;
      const rx = m.pos.x - p.pos.x, rz = m.pos.z - p.pos.z;
      const d = Math.hypot(rx, rz);
      const isAhead = rx*dirSign > 4;
      const isRunning = m.vel.x*dirSign > minRunSpeed;
      if(!isAhead || !isRunning || d > throughRange) continue;
      const marker = nearestPlayer(p.team==='H'?'A':'H', m.pos.x, m.pos.z, true);
      // Lepší tým nahrává i do trochu obsazeného prostoru
      const markerThreshold = clamp(3.5 + ovrFactor*2.0, 2.5, 6.0);
      const markerDist = marker ? dist2(marker.pos.x,marker.pos.z,m.pos.x,m.pos.z) : 999;
      if(markerDist < markerThreshold*markerThreshold) continue;
      if(_laneBlocked(p, m)) continue;
      const score = (m.pos.x*dirSign) + d*0.3;
      if(score > bestThroughScore){ bestThroughScore=score; bestThrough=m; }
    }
    if(bestThrough && Math.random() < throughChance){
      p.face.set(bestThrough.pos.x-p.pos.x, 0, bestThrough.pos.z-p.pos.z).normalize();
      p.decideT = clamp(baseDecide * 0.5, 0.1, 0.4); // lepší tým = bleskový one-touch
      doThrough(p, false);
      return;
    }
  }

  // ── 4. ONE-TOUCH NAHRÁVKA NA VOLNÉHO SPOLUHRÁČE ──────────────────────
  {
    const passChance = clamp(0.45 + ovrFactor * 0.2 + (_possess ? 0.3 : 0) + (_bus ? 0.1 : 0) - (_rush ? 0.1 : 0), 0.20, 0.92);
    const passTeam = p.team==='H' ? homePlayers : awayPlayers;
    let bestPass = null, bestPassScore = -1e9;
    for(const m of passTeam){
      if(m===p || m.isGK) continue;
      // Soupeř s OVR výhodou neposílá zpět — nahrává jen dopředu nebo do strany
      const dx = (m.pos.x-p.pos.x)*dirSign;
      if(ovrFactor > 0 && dx < -5 && !_possess && !_bus) continue; // dominantní tým nekombinuje dozadu (possession/park-bus ano)
      const dist = Math.hypot(m.pos.x-p.pos.x, m.pos.z-p.pos.z);
      if(dist < 3 || dist > (_longB ? 48 : _possess ? 20 : 30)) continue;
      const marker = nearestPlayer(p.team==='H'?'A':'H', m.pos.x, m.pos.z, true);
      const freeThreshold = clamp(4.0 + ovrFactor*1.5, 3.0, 6.0);
      const free = !marker || dist2(marker.pos.x,marker.pos.z,m.pos.x,m.pos.z) > freeThreshold*freeThreshold;
      if(!free) continue;
      if(_laneBlocked(p, m)) continue;
      let score = dx*0.8 - Math.abs(m.pos.z-p.pos.z)*0.3 - dist*0.1;
      if(_longB) score = dx*1.6 + (m.role==='FWD'?12:0) - dist*0.02;                  // dlouhý míč na hrot
      else if(_possess) score = dx*0.3 - Math.abs(m.pos.z-p.pos.z)*0.15 - dist*0.35 + (m.role==='MID'?3:0);   // krátké bezpečné přihrávky
      else if(_counter) score = dx*1.2 - dist*0.05 + (m.role==='FWD'?6:0);
      if(score > bestPassScore){ bestPassScore=score; bestPass=m; }
    }
    if(bestPass && Math.random() < passChance){
      p.decideT = clamp(baseDecide * 0.6, 0.15, 0.5);
      p.face.set(bestPass.pos.x-p.pos.x, 0, bestPass.pos.z-p.pos.z).normalize();
      doPass(p, 0);
      return;
    }
    p.decideT = clamp(baseDecide, 0.2, 0.8);
  }

  // ── 5. DRIBLING — obcházení obránce stranou ───────────────────────────
  const dribSpeed = clamp(10.5 + ovrFactor * 3.0, 8.0, 15.0); // lepší tým dribluje rychleji
  const opp = nearestPlayer(p.team==='H'?'A':'H', p.pos.x, p.pos.z, true);
  let tx = goalX - dirSign*4, tz = clamp(p.pos.z*0.7, -18, 18);
  if(opp){ const away = Math.sign(p.pos.z-opp.pos.z)||1; tz += away*7; }
  p.target.set(clamp(tx,-HX+3,HX-3), 0, clamp(tz,-HZ+3,HZ-3));
  steer(p, dt, dribSpeed);
  faceVel(p);
}

function findBestPassTeammate(p) {
  const teammates = p.team === 'H' ? homePlayers : awayPlayers;
  let best = null;
  let bestScore = -1e9;
  for (const m of teammates) {
    if (m === p || m.isGK) continue;
    const dx = (m.pos.x - p.pos.x) * (p.team === 'H' ? 1 : -1);
    if (dx < -5) continue; // Nepřihrávej moc dozadu
    const dist = Math.hypot(m.pos.x - p.pos.x, m.pos.z - p.pos.z);
    if (dist > 30) continue;
    const score = dx - Math.abs(m.pos.z - p.pos.z) * 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}
function aiAimFace(p){
  // face toward a forward teammate for passing
  const arr=p.team==='H'?homePlayers:awayPlayers;
  let best=null,bx=-1e9;
  for(const m of arr){ if(m===p||m.isGK)continue;
    const fx=(m.pos.x-p.pos.x)*(p.team==='H'?1:-1);
    if(fx>bx && fx>0){ bx=fx; best=m; } }
  if(best){ p.face.set(best.pos.x-p.pos.x,0,best.pos.z-p.pos.z).normalize(); }
}

function steer(p, dt, maxSpeed){
  // Globální rychlost AI: 0.66 (stejná base pro oba týmy)
  const globalSlowdown = 0.525;
  maxSpeed *= globalSlowdown;

  // OVR scale: platí pro oba týmy stejně — surový 0.50 penalt pro soupeře byl odstraněn
  maxSpeed *= statSpeedScale(p);
  maxSpeed *= (0.82 + 0.18*Math.max(0, Math.min(1, p.fatigue ?? 1))); // unavený hráč je pomalejší

  // AI Sprint: automatický 35% boost = stejný jako uživatelský sprint
  //  • Útok: tento tým drží míč → sprint
  //  • Obrana/pronásledování: uživatel sprintuje + tento hráč brání → sprint
  const isAI = (p !== userPlayer);
  if (isAI) {
    const myTeamHasBall = (controller && controller.team === p.team);
    const userSprinting  = (input.sprint || keys['ShiftLeft'] || keys['ShiftRight']);
    const chasing        = !myTeamHasBall && !!controller;
    const aiSprinting = myTeamHasBall || (chasing && userSprinting);
    p.sprinting = aiSprinting; // drives locomotionTimeScale() in animatePlayer()
    updateStamina(p, dt, aiSprinting, true); // AI players (teammates + opponents) tire too now
    if (aiSprinting) {
      // 2026-09-23 (user request): 35% -> 42% so AI sprint reads as a bigger, more obvious
      // gear change too (kept in the same ballpark as the human sprintMult bump below).
      maxSpeed *= 1 + 0.42*p.stamina;
    }
  } else {
    p.sprinting = false; // userPlayer's own p.sprinting is set by controlUser(), not here
  }

  _v1.set(p.target.x-p.pos.x, 0, p.target.z-p.pos.z);
  const d=_v1.length();
  let desiredSpeed = maxSpeed;
  if(d<3) desiredSpeed = maxSpeed*(d/3);     // arrive
  if(d>0.001) _v1.multiplyScalar(desiredSpeed/d); else _v1.set(0,0,0);
  // Odpuzovací rádius 5m — POUZE během aktivní hry (ne kickoff, set-piece, corner, freeze)
  // Zajišťuje, že hráči se mohou v klidu postavit na startovní/taktické pozice
  _v2.set(0,0,0);
  if(!isKickOff && freeze<=0 && !cornerLockActive && !cardActive && !freeKickActive && !penaltyActive){
    const arr=p.team==='H'?homePlayers:awayPlayers;
    for(const o of arr){ if(o===p) continue;
      const dx=p.pos.x-o.pos.x, dz=p.pos.z-o.pos.z, dd=dx*dx+dz*dz;
      if(dd<25 && dd>0.0001){ const dist5=Math.sqrt(dd); const f=(5-dist5)*2.2; const il=1/dist5;
        _v2.x+=dx*il*f; _v2.z+=dz*il*f; }
    }
  }
  _v1.add(_v2);
  // accelerate toward desired velocity (Away accelerates ~26% slower)
  const acc = dt*9*((p.team==='A')?0.74:1.0);
  p.vel.x += (_v1.x-p.vel.x)*Math.min(1, acc);
  p.vel.z += (_v1.z-p.vel.z)*Math.min(1, acc);
}
function faceVel(p){
  if(p.vel.lengthSq()>0.5){ p.face.set(p.vel.x,0,p.vel.z).normalize(); }
}

// trigger a quick kick swing on the next animation frames
let lastTouchPlayer=null;
// 2026-09-23 (6th pass, with video): explicit two-state walk/sprint animation speed,
// replacing the earlier continuous speed-based ramp (which the user's video still showed
// as choppy/"seká se"). `p.sprinting` is set by whichever control path is currently
// driving this player (controlUser/controlRemote for the human/guest, steer() for AI) —
// see the `p.sprinting = ...` assignments at each of those call sites.
function locomotionTimeScale(p){
  return p.sprinting ? 1.15 : 0.7;
}
function triggerKick(p, animKind='kick'){
  p.kickT=0.28;
  if(animKind==='pass'){ _lastPasser = p; try{ markOffsides(p); }catch(e){} }
  p.kickLeg = p._shotFoot ? p._shotFoot : (Math.random()<0.5?'l':'r'); p._shotFoot = null;
  lastTouchPlayer=p;
  if (p.anim) {
    let clipKey;
    let timeScale = 0.65;
    let force = false;
    if (animKind === 'pass') {
      clipKey = p.isGK ? 'gkPass' : (getClip('passInPlace') ? 'passInPlace' : 'passOutfield');
      if (!p.isGK && getClip('rrPassSide') && Math.random() < 0.5) clipKey = 'rrPassSide'; // 2026-11-24: Rohr mocap — variace přihrávek
      timeScale = 1.15; // snappy like EA (was 0.65 -> ~1.4 s pass)
      if (p._lobKick && !p.isGK && getClip('chipShot')) { clipKey = 'chipShot'; timeScale = 1.2; force = true; }
    }
    else if (animKind === 'header') {
      // 2026-09-26 (user request): use the dedicated player_head.fbx in-place header clip
      // when present, quick one-shot (playAction() auto-resumes running afterward), else
      // fall back to the older 'header' clip.
      clipKey = getClip('headerInPlace') ? 'headerInPlace' : 'header';
      timeScale = 1.6;
      force = true;
    }
    else {
      clipKey = p.isGK ? 'gkDropKick' : (getClip('shootInPlace') ? 'shootInPlace' : 'kickPenalty');
      if (!p.isGK) { const _sv = ['shootInPlace','rrShootPower','rrShootPen1','rrShootPen2'].filter(k => getClip(k)); if (_sv.length) clipKey = _sv[Math.floor(Math.random()*_sv.length)]; } // variace střel (Rohr mocap)
      // 2026-09-23 (user request): re-activate the shot swing specifically — player_shoot.fbx
      // plays once (LoopOnce/clampWhenFinished=false already set in playAction()) at 1.3x so
      // the leg snap lands right when the ball leaves, then playAction()'s own 'finished'
      // handler hands control straight back to whatever base clip (run/idle) is active, so
      // the leg never freezes mid-swing. `force: true` bypasses the ACTIONS_ENABLED
      // emergency-reset gate (player-anim.ts) for JUST this call — pass/header/tackle/GK
      // clips stay silenced exactly as the reset left them.
      timeScale = 1.3;
      force = true;
    }
    // 2026-09-23 (6th pass, with video): was `{ duration: 0.28 }` — playAction()'s
    // duration-fit calc (timeScale = clip.duration / 0.28) squeezed a ~1s Mixamo kick/pass
    // clip into 0.28s, i.e. a ~3.5x playback speed — exactly the "kop proběhne hrozně
    // rychle" the user saw. p.kickT (also 0.28s) is separate gameplay timing (when the
    // ball actually gets kicked) and doesn't depend on how long the animation plays, so an
    // explicit slower timeScale is safe here (0.65 for pass/header; shoot overridden above).
    // animace se začíná těsně před kontaktem s míčem (dřív se celý rozmach přehrával PO odkopnutí => zpoždění)
    const _gkKick = (clipKey==='gkDropKick');
    if(_gkKick){ timeScale = 1.3; }
    const _sf = (animKind==='header') ? 0 : (_gkKick ? 0.414 : (p.isGK ? 0.15 : 0.29));
    p.anim.playAction(clipKey, { timeScale, force, startFrac: _sf, fade: 0.02 });
  }
}

// ============================================================
//  VŠECH 16 SKILL MOVES — Firebase-mapped, full 3D animace
// ============================================================
const SKILL_DURATION = {
  // 1⭐
  open_up_fake_shot:    0.55,
  knock_on:             0.50,
  // 2⭐
  stepover_and_exit:    0.65,
  fake_shot:            0.55,
  // 3⭐
  roulette:             0.80,
  heel_chop:            0.60,
  lateral_heel_to_heel: 0.55,
  // 4⭐
  lane_change:          0.55,
  heel_to_heel_flick:   0.50,
  rainbow:              0.85,
  drag_back_spin:       0.75,
  scoop_turn:           0.65,
  // 5⭐
  elastico:             0.55,
  reverse_elastico:     0.55,
  advanced_rainbow:     0.95,
  flair_rainbow:        1.00,
  // 2026-12-02: nové kličky (obchod)
  body_feint:           0.60,
  ball_roll_cut:        0.60,
  ball_roll:            0.65,
  reverse_stepover:     0.65,
  hocus_pocus:          0.70,
  fake_pass_exit:       0.65,
  sombrero_flick:       1.00,
  triple_elastico:      0.80,
  rabona_fake:          0.75,
};

// Rádius omráčení dle hvězdiček (0.6s freeze pro obránce v dosahu)
const SKILL_STUN = {
  open_up_fake_shot:    { r:2.0, t:0.6 },
  knock_on:             { r:2.0, t:0.6 },
  stepover_and_exit:    { r:2.5, t:0.6 },
  fake_shot:            { r:2.5, t:0.6 },
  roulette:             { r:3.0, t:0.7 },
  heel_chop:            { r:3.0, t:0.7 },
  lateral_heel_to_heel: { r:3.0, t:0.7 },
  lane_change:          { r:3.5, t:0.8 },
  heel_to_heel_flick:   { r:3.5, t:0.8 },
  rainbow:              { r:3.5, t:0.8 },
  drag_back_spin:       { r:3.5, t:0.8 },
  scoop_turn:           { r:3.5, t:0.8 },
  elastico:             { r:4.0, t:0.9 },
  reverse_elastico:     { r:4.0, t:0.9 },
  advanced_rainbow:     { r:4.0, t:0.9 },
  flair_rainbow:        { r:4.5, t:1.0 },
  body_feint:           { r:2.5, t:0.6 },
  ball_roll_cut:        { r:2.5, t:0.6 },
  ball_roll:            { r:3.0, t:0.7 },
  reverse_stepover:     { r:3.0, t:0.7 },
  hocus_pocus:          { r:3.5, t:0.8 },
  fake_pass_exit:       { r:3.5, t:0.8 },
  sombrero_flick:       { r:4.5, t:1.0 },
  triple_elastico:      { r:4.5, t:1.0 },
  rabona_fake:          { r:4.0, t:0.9 },
};

// 2026-11-23: kličky = skutečné Mixamo klipy + skutečný pohyb hráče (root motion řízený enginem),
// míč se počítá od p.pos, takže zůstává u nohy. Dřív se hýbala jen animace a kolizní bod stál.
const SKILL_CLIP = {
  open_up_fake_shot:'rrTrick1', knock_on:'dribbleJog', stepover_and_exit:'rrTrick2', fake_shot:'shootInPlace',
  roulette:'skillSpin', heel_chop:'rrTrick3', lateral_heel_to_heel:'rrTrick4', lane_change:'rrTrick5',
  heel_to_heel_flick:'rrTrick6', rainbow:'kickUpBall', drag_back_spin:'skillSpin', scoop_turn:'skillSpin',
  elastico:'rrTrick7', reverse_elastico:'rrTrick5', advanced_rainbow:'kickUpBall', flair_rainbow:'kickUpBall',
  body_feint:'rrTrick2', ball_roll_cut:'rrTrick1', ball_roll:'rrTrick4', reverse_stepover:'rrTrick3', hocus_pocus:'rrTrick6',
  fake_pass_exit:'rrTrick1', sombrero_flick:'kickUpBall', triple_elastico:'rrTrick7', rabona_fake:'rrTrick5',
};
// 2026-11-25: rrTrick1-7 = výřezy dribblingu z Rohr mocap packu (footwork na místě; pohyb dělá skillRootMotion)
// [vf, vs] v m/s v čase t (0..1): dopředu (dir) a do strany (side)
function skillRootMotion(id, t){
  const sn=Math.sin(t*Math.PI), s2=Math.sin(t*Math.PI*2);
  switch(id){
    case 'knock_on': return [9-4*t, 0];
    case 'open_up_fake_shot': return [2.5, 0];
    case 'fake_shot': return [2.0, 0];
    case 'stepover_and_exit': return [3.5, t>0.55?6:1.2];
    case 'roulette': return [3.2, 0];
    case 'heel_chop': return [4, 5*sn];
    case 'lateral_heel_to_heel': return [3, 4.5*s2];
    case 'lane_change': return [4.5, t<0.55?5.5:-2];
    case 'heel_to_heel_flick': return [5.5, 0];
    case 'rainbow': case 'advanced_rainbow': case 'flair_rainbow': return [5.5, 0];
    case 'drag_back_spin': return [t<0.35?-2.5:3.5, 0];
    case 'scoop_turn': return [t<0.3?1:3.5, 0];
    case 'elastico': return [4, 5.5*s2];
    case 'reverse_elastico': return [4, -5.5*s2];
    case 'body_feint': return [t<0.4?1.5:4.5, t<0.4?-2.5*sn:5*(t-0.4)];
    case 'ball_roll_cut': return [t<0.35?1:3.5, t<0.35?0:-6];
    case 'ball_roll': return [3, 3.5*s2];
    case 'reverse_stepover': return [3.2, t>0.5?-5.5:-1];
    case 'hocus_pocus': return [3.5, 4.5*Math.sin(t*Math.PI*3)];
    case 'fake_pass_exit': return [t<0.45?1.2:5, t<0.45?0:4.5];
    case 'sombrero_flick': return [5.5, 0];
    case 'triple_elastico': return [3.5, 5*Math.sin(t*Math.PI*3)];
    case 'rabona_fake': return [2.5, t>0.6?5:0];
    default: return [4, 0];
  }
}
// 2026-11-25: realistická dráha míče při kličkách — klíčové snímky [t, vpřed, do strany, výška] v rámci hráče
// (jednotky hry; hráč 3.6 u vysoký). Míč se interpoluje (cardinal spline), takže míč opravdu "přeroluje" (lane change),
// letí elastico (ven -> dovnitř), rainbow flick (po zádech nad hlavu) atd. Hráč mezitím jede root motionem.
const SKILL_BALL = {
  roulette: [[0.0,0.95,0.00,0],[0.125,0.72,0.53,0],[0.25,0.15,0.75,0],[0.375,-0.42,0.53,0],[0.5,-0.65,0.00,0],[0.625,-0.42,-0.53,0],[0.75,0.15,-0.75,0],[0.875,0.72,-0.53,0],[1.0,0.95,-0.00,0]],
  knock_on: [[0,1.0,0,0],[0.15,2.6,0,0],[0.4,4.2,0,0],[0.7,5.0,0,0],[1,5.3,0,0]],
  open_up_fake_shot: [[0,1.0,0,0],[0.4,0.9,0,0],[0.6,1.0,0.25,0],[1,1.3,0.5,0]],
  fake_shot: [[0,1.0,0,0],[0.3,0.6,0,0],[0.55,0.5,0.1,0],[1,1.1,0,0]],
  stepover_and_exit: [[0,1.0,0,0],[0.25,1.1,0.2,0],[0.5,1.0,-0.2,0],[0.7,1.1,0.1,0],[1,1.3,1.1,0]],
  drag_back_spin: [[0,1.0,0,0],[0.3,0.1,0.15,0],[0.55,-0.15,0.5,0],[0.8,0.6,0.5,0],[1,1.2,0.1,0]],
  heel_chop: [[0,1.0,0,0],[0.3,0.55,0.1,0.12],[0.5,-0.2,0.5,0.1],[0.75,0.2,1.2,0],[1,0.8,1.5,0]],
  lateral_heel_to_heel: [[0,0.9,0,0],[0.25,0.8,0.6,0.1],[0.5,0.8,-0.5,0.1],[0.75,0.9,0.5,0.05],[1,1.1,0,0]],
  lane_change: [[0,1.0,0,0],[0.2,0.9,0.4,0],[0.5,0.95,1.3,0],[0.75,1.1,1.5,0],[1,1.3,1.5,0]],
  heel_to_heel_flick: [[0,1.0,0,0],[0.25,0.1,0,0.1],[0.45,0.3,0,1.5],[0.7,1.5,0,2.2],[1,2.4,0,0]],
  rainbow: [[0,0.9,0,0],[0.2,0.1,0,0.9],[0.45,0.8,0,4.4],[0.75,2.3,0,2.6],[1,3.0,0,0]],
  advanced_rainbow: [[0,0.9,0,0],[0.2,0.1,0,1.0],[0.45,0.8,0,5.4],[0.75,2.6,0,3.0],[1,3.4,0,0]],
  flair_rainbow: [[0,0.9,0,0],[0.2,0.0,0.2,1.0],[0.45,0.8,0.3,5.8],[0.75,2.8,0,3.2],[1,3.6,0,0]],
  scoop_turn: [[0,1.0,0,0],[0.25,0.5,0,0.9],[0.55,0.5,0.3,1.1],[0.85,1.0,0.2,0.4],[1,1.2,0,0]],
  elastico: [[0,1.0,0,0],[0.2,1.0,0.55,0],[0.4,0.95,0.65,0],[0.62,0.9,-0.65,0],[0.8,1.1,-0.4,0],[1,1.4,-0.2,0]],
  reverse_elastico: [[0,1.0,0,0],[0.2,1.0,-0.55,0],[0.4,0.95,-0.65,0],[0.62,0.9,0.65,0],[0.8,1.1,0.4,0],[1,1.4,0.2,0]],
  body_feint: [[0,1.0,0,0],[0.25,0.95,-0.3,0],[0.5,1.0,0.1,0],[0.75,1.2,0.8,0],[1,1.4,1.3,0]],
  ball_roll_cut: [[0,1.0,0,0],[0.3,0.85,0.2,0],[0.5,0.7,-0.4,0],[0.75,0.9,-1.0,0],[1,1.2,-1.4,0]],
  ball_roll: [[0,0.95,0,0],[0.25,0.7,0.5,0],[0.5,0.7,-0.5,0],[0.75,0.9,0.4,0],[1,1.15,0,0]],
  reverse_stepover: [[0,1.0,0,0],[0.3,1.0,-0.2,0],[0.5,0.9,0.2,0],[0.75,1.0,-0.8,0],[1,1.3,-1.4,0]],
  hocus_pocus: [[0,1.0,0,0],[0.2,0.7,0.6,0],[0.4,0.6,-0.6,0],[0.6,0.7,0.6,0],[0.8,0.9,-0.4,0],[1,1.2,0,0]],
  fake_pass_exit: [[0,1.0,0,0],[0.3,0.9,0,0],[0.45,1.0,0.1,0],[0.7,1.0,1.0,0],[1,1.3,1.5,0]],
  sombrero_flick: [[0,0.9,0,0],[0.2,0.4,0,0.9],[0.45,0.9,0,3.8],[0.75,2.4,0,2.2],[1,3.2,0,0]],
  triple_elastico: [[0,1.0,0,0],[0.17,1.0,0.6,0],[0.33,0.95,-0.6,0],[0.5,1.0,0.6,0],[0.67,0.95,-0.6,0],[0.83,1.1,0.5,0],[1,1.4,0,0]],
  rabona_fake: [[0,1.0,0,0],[0.3,0.7,0.2,0],[0.55,0.5,-0.2,0.15],[0.75,0.9,0.4,0],[1,1.3,1.2,0]],
};
let _skV = null;
function sampleSkillBall(kf, t){
  const n=kf.length; if(t<=kf[0][0]) return [kf[0][1],kf[0][2],kf[0][3]]; if(t>=kf[n-1][0]) return [kf[n-1][1],kf[n-1][2],kf[n-1][3]];
  let i=0; while(i<n-2 && t>kf[i+1][0]) i++;
  const k0=kf[i], k1=kf[i+1], pm=kf[Math.max(0,i-1)], pn=kf[Math.min(n-1,i+2)];
  const h=k1[0]-k0[0], u=(t-k0[0])/h, u2=u*u, u3=u2*u;
  const out=[0,0,0];
  for(let c=1;c<=3;c++){
    const m0=(k1[c]-pm[c])/Math.max(1e-4,(k1[0]-pm[0]))*h, m1=(pn[c]-k0[c])/Math.max(1e-4,(pn[0]-k0[0]))*h;
    out[c-1]=(2*u3-3*u2+1)*k0[c]+(u3-2*u2+u)*m0+(-2*u3+3*u2)*k1[c]+(u3-u2)*m1;
  }
  return out;
}
function startSkillMove(p, skillId){
  if(!p || p.skillT>0 || p.getUpT>0 || p.slideT>0) return;
  const dur = SKILL_DURATION[skillId] || 0.65;
  p.skillT = dur;
  p.activeSkillId = skillId;
  p.isExecutingSkill = true;
  p._skillDur = dur;

  const dir = p.face.clone().normalize();
  if(dir.lengthSq()<0.1) dir.set(p.team==='H'?1:-1, 0, 0);
  p._skillDir = dir;
  p._clipSkill = false;
  p._skillClip = false;
  if ((skillId === 'roulette' || skillId === 'drag_back_spin') && p.anim && getClip('skillSpin')) {
    p._clipSkill = !!p.anim.playAction('skillSpin', { duration: dur, force: true });
  }
  { const ck = SKILL_CLIP[skillId];
    if (!p._clipSkill && ck && p.anim && getClip(ck)) p._skillClip = !!p.anim.playAction(ck, { duration: dur, force: true }); }

  // Omráčení obránců dle hvězdiček kličky
  const stun = SKILL_STUN[skillId] || { r:2.5, t:0.6 };
  const opps = p.team==='H' ? awayPlayers : homePlayers;
  for(const o of opps){
    if(o.isGK) continue;
    if(dist2(p.pos.x,p.pos.z,o.pos.x,o.pos.z) < stun.r*stun.r){
      o.jostleStun = stun.t;
      o.vel.set(0,0,0);
    }
  }

  // Okamžité pohybové efekty
  const side = new THREE.Vector3(-dir.z, 0, dir.x);
  if(skillId==='knock_on'){ p.vel.add(dir.clone().multiplyScalar(9)); p._skillBoostT=1.5; }
  else if(skillId==='heel_chop'){ p.vel.add(side.clone().multiplyScalar(7)); }
  else if(skillId==='lane_change'){ p.vel.add(side.clone().multiplyScalar(5)); }
  else if(skillId==='stepover_and_exit'){ p.vel.add(side.clone().multiplyScalar(6)); }
  else if(skillId==='heel_to_heel_flick'){ p.vel.add(dir.clone().multiplyScalar(5)); p._skillBoostT=0.8; }
  else if(skillId==='lateral_heel_to_heel'){ p.vel.add(side.clone().multiplyScalar(4)); }
  else if(skillId==='drag_back_spin'){ p.vel.multiplyScalar(0.2); }
  else if(skillId==='scoop_turn'){ p.vel.multiplyScalar(0.25); }
  // Míč zůstává pod kontrolou
}

// procedural limb animation OR skinned FBX mixer
// střed mezi dlaněmi hráče (světové souřadnice) — pro míč držený brankářem
const _gkHM = new THREE.Vector3(), _gkHA = new THREE.Vector3(), _gkHB = new THREE.Vector3();
function _gkHandMid(p){
  try{
    if(!p.mesh) return null;
    if(!p._hands){
      let l=null, r=null;
      p.mesh.traverse((o)=>{ if(!o.isBone) return; if(o.name==='mixamorig5LeftHand') l=o; else if(o.name==='mixamorig5RightHand') r=o; });
      p._hands = (l&&r) ? [l,r] : [];
    }
    if(p._hands.length!==2) return null;
    p.mesh.updateMatrixWorld(true);
    p._hands[0].getWorldPosition(_gkHA); p._hands[1].getWorldPosition(_gkHB);
    return _gkHM.copy(_gkHA).add(_gkHB).multiplyScalar(0.5);
  }catch(e){ return null; }
}
function animatePlayer(p, dt){
  const speed = p.vel.length();
  const runCycle = time * 12; 
  const isKicking = p.kickT > 0;
  const isSliding = p.slideT > 0;
  const isGettingUp = p.getUpT > 0;
  const isSkill = p.skillT > 0;

  // Reset base pose before applying animations
  if (p.mesh) p.mesh.position.y = 0;
  // Zajisti body.rotation.y = 0 vždy (kickoffPositions tam dávalo Math.PI → hráči pozpátku)
  if (p.body && p.body.rotation.y !== 0) p.body.rotation.y = 0;

  // 2026-09-23 (user request, "kolize ve vzduchu"): a diving goalkeeper's collision circle
  // (p.pos/p.mesh, the SAME point every other collision check in the game uses) must
  // actually fly through the air in sync with the model, not just tilt in place -- give it
  // a real vertical arc for the duration of the dive. Horizontal movement toward diveZ is
  // driven by whichever control path owns this frame (runAI's isGK dive branch for the AI,
  // controlUser()'s mirrored dive branch for the human) via real p.vel/steer(), so this is
  // purely the "leaves the ground" Y component both share. Shaped as a function of the
  // REMAINING diveT rather than elapsed/total (no per-dive duration is stored) -- every
  // dive call site uses a duration under ~0.8s, so clamping to that window still produces a
  // clean 0 -> peak -> 0 arc regardless of which of them started this particular dive.
  if (p.isGK && p.diveT > 0) {
    const arcT = Math.min(p.diveT, 0.95) / 0.95;
    p.mesh.position.y = Math.max(0, Math.sin(arcT * Math.PI)) * 1.15;
  }

  // ── Mixamo AnimationMixer: drives idle/jog locomotion + one-shot action clips
  //    (kick/pass/tackle/header/GK dive&catch, triggered at their call sites below).
  //    Suspended during procedural skill moves so it doesn't fight the manual bone
  //    writes in the isSkill branch right below. ──
  if (p.anim) {
    if (isSkill && !p._clipSkill && !p._skillClip) {
      p.anim.suspend();
    } else {
      p.anim.update(dt);
      if (!isKicking && !isSliding && !isGettingUp && !p.anim.isPlayingAction()) {
        // 2026-09-23 (user request, "STRIKTNĚ odděl brankáře od hráčů v poli"): a
        // goalkeeper's base/looping pose is ALWAYS 'gkIdle' — never an outfield run/jog
        // clip — regardless of how fast his collision circle happens to be moving
        // (sidestepping to cover the angle, chasing a through-ball, ...). Every other GK
        // state (dive/catch/throw/pass) is a one-shot playAction() call elsewhere
        // (gkDive/gkCatch/gkOverhandThrow/gkPass — see startSlide-style call sites), which
        // already takes priority over this base layer via isPlayingAction() above, and
        // automatically hands control back to 'gkIdle' when it finishes (playAction()'s
        // onFinished in player-anim.ts). Outfield players never touch 'gkIdle' either way —
        // pickLocomotionKey() has no goalkeeper branch at all.
        // 2026-09-23 (user report: idle/run feel swapped on joystick): for the humanly
        // controlled player, controlUser() stamps p.movingInput straight from the raw
        // (unsmoothed) joystick/keyboard read every frame it runs -- use that instead of
        // the lerped p.vel when it's available so the clip switches the instant input
        // starts/stops, rather than waiting for physics velocity to ramp across the 0.15
        // threshold (or lingering above it right after release). AI players never set
        // p.movingInput and keep falling back to the original speed-based pick.
        // 2026-11-27 ROOT CAUSE „AI hráči se pohybují v idle": p.movingInput zůstal nastavený na starém hráči po přepnutí ovládání
        // (false => věčné idle i když ho AI pohání). Platí jen pokud ho controlUser() nastavil v posledních ~0.15 s.
        const _miFresh = p.movingInput !== undefined && p._miT !== undefined && (time - p._miT) < 0.15;
        let effSpeed = !_miFresh ? speed : (p.movingInput ? Math.max(speed, 1) : 0);
        // pojistka: skutečně naměřený posun za snímek (pos se někdy mění mimo p.vel) — kdo se opravdu pohybuje, nesmí stát v idle
        if (p._ax !== undefined && dt > 0.001) {
          const _ms = Math.hypot(p.pos.x - p._ax, p.pos.z - p._az) / dt;
          p._ms = (p._ms === undefined ? _ms : p._ms + (_ms - p._ms) * Math.min(1, dt * 10));
          if (_ms < 14 && p._ms > 1.3 && !_miFresh) effSpeed = Math.max(effSpeed, p._ms);
        }
        p._ax = p.pos.x; p._az = p.pos.z;
        // 2026-09-26 (user request): during the tunnel walkout (isIntroScene) the
        // goalkeeper should walk with everyone else (jog_forward_inplace.fbx), and
        // only snap to the strict gkIdle-only rule the instant the intro ends.
        // hystereze stání/běhu: rozběh až od ~1.1 u/s, zastavení až pod ~0.5 u/s -> žádné pomalé "kmitání nohama" ani cukání mezi idle a během
        p._runOn = effSpeed > (p._runOn ? 0.5 : 1.1);
        const _spA = p._runOn ? Math.max(effSpeed, 1.0) : 0;
        const locoKey = (p.isGK && !introWalking) ? ((p.gkHoldT > 0 && controller === p && getClip('rrGkHold')) ? 'rrGkHold' : (_spA > 0 ? pickLocomotionKey(p.face, p.vel, _spA) : 'gkIdle')) : pickLocomotionKey(p.face, p.vel, _spA);
        // 2026-09-23 (user request): jog_forward_inplace.fbx read as too slow for how far
        // the yellow collision circle actually moves each frame — hard-pin its playback
        // rate so step frequency matches the forward speed, instead of the old
        // sprint/walk-derived locomotionTimeScale() ramp (kept for idle/gkIdle below).
        const isRunClip = (locoKey === 'jogForwardInPlace' || locoKey === 'jogForward');
        // 2026-09-23 (user request, "rozdělení běhu a sprintu"): explicit two-speed leg
        // cadence -- normal run plays at 1.2x, holding SPRINT visibly kicks the step
        // frequency up to 1.6x, so turning sprint on/off reads as a real gear change
        // instead of the flat 1.35x every run clip used before.
        // 2026-11-24 (plynulost jako FC Mobile): kadence kroků plynule sleduje SKUTEČNOU rychlost
        // (žádný skok 1.2 -> 1.6 při zapnutí sprintu) a je vyhlazená, takže zrychlení/zpomalení
        // nemá "gear shift" a nohy neklouzají po trávníku.
        // 2026-11-25 (běh): kadence kroků = skutečná rychlost / rychlost nohou v klipu (stride matching),
        // jinak nohy "klouzají" (hráč 3.6 u vysoký -> klip jogForward urazí cca 5.2 u/s při timeScale 1).
        // 2026-11-25 (Mixamo běh): při vyšší rychlosti se místo pomalého joggingu hraje skutečný běh
        // (Fast Run ~9.0 u/s při ts 1, Running Backward ~5.9 u/s), jinak zůstává jogging (~5.2 u/s).
        let _useKey = locoKey;
        // 2026-11-27: jediný běh = Slow Run (Mixamo); kadence se řídí skutečnou rychlostí → sprint ~2x rychlejší nohy než klus
        const _RUNK = getClip('mxSlowRun') ? 'mxSlowRun' : 'mxFastRun';
        {
          if ((locoKey === 'jogForwardInPlace' || locoKey === 'jogForward') && _spA >= 0.8 && getClip(_RUNK)) _useKey = _RUNK;
          else if ((locoKey === 'jogBackward'||locoKey==='jogBackwardDiagonal'||locoKey==='jogBackwardDiagonal2') && _spA >= 0.8 && getClip('mxRunBack')) _useKey = 'mxRunBack';
        }
        // JEDINÁ animace běhu pro všechny hráče v poli (s míčem i bez, vpřed i vzad) – žádné přepínání klipů
        if (_spA >= 0.6 && getClip(_RUNK) && locoKey !== 'gkIdle' && locoKey !== 'rrGkHold' && (_useKey !== 'idleStand' && _useKey !== 'idle')) _useKey = _RUNK;
        const _clipSpd = _useKey === 'mxSlowRun' ? 6.9 : _useKey === 'mxFastRun' ? 9.0 : _useKey === 'mxRunBack' ? 5.9
          : (locoKey==='jogBackward'||locoKey==='jogBackwardDiagonal'||locoKey==='jogBackwardDiagonal2') ? 4.8
          : (locoKey==='jogStrafeLeft'||locoKey==='jogStrafeRight') ? 6.0 : 5.2;
        const _tsWant = _useKey === 'mxSlowRun' ? Math.max(0.8, Math.min(1.8, speed / _clipSpd)) : Math.max(_useKey === 'mxFastRun' ? 0.62 : 0.5, Math.min(2.2, speed / _clipSpd));
        if (p._ts === undefined) p._ts = _tsWant;
        p._ts += (_tsWant - p._ts) * (1 - Math.exp(-9 * dt));
        if (p._tsVar === undefined) p._tsVar = 0.96 + Math.random() * 0.08;   // každý hráč má trochu jinou kadenci kroků
        const runTimeScale = p._ts * p._tsVar;
        let baseKey = _useKey;
        if (lineupActive && !p.isGK && speed < 0.6 && getClip('idleStand')) baseKey = 'idleStand'; // v řadě při představení stojí klidně (ne dřep/běh)
        if (!p.isGK && controller === p) {
          if (effSpeed < 0.6 && getClip('idleBall')) baseKey = 'idleBall';
          
        }
        const isRun2 = isRunClip || baseKey === 'mxFastRun' || baseKey === 'mxSlowRun' || baseKey === 'mxRunBack' || baseKey === 'dribbleJog' || (speed > 0.8 && /^jog(Backward|Strafe|Forward)/.test(String(locoKey)));
        p.anim.playBase(baseKey, { timeScale: isRun2 ? runTimeScale : locomotionTimeScale(p) * p._tsVar });
      }
    }
  }

  if (isSkill) {
    p.skillT -= dt;
    const dur = p._skillDur || 0.65;
    const t = clamp(1.0 - p.skillT / dur, 0, 1);
    const sId = p.activeSkillId;
    const dir = p._skillDir || p.face.clone().normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const L = (a, b, w) => a + (b-a)*w;
    const S = (f) => Math.sin(t * Math.PI * f);
    const bp = (ox, oy, oz) => { if(controller===p){ ballPos.x=p.pos.x+dir.x*ox+side.x*oz; ballPos.z=p.pos.z+dir.z*ox+side.z*oz; ballPos.y=BALL_R+oy; } };

    // 2026-11-25: když kličku řídí mocap klip, stará procedurální rotace kostí (lLeg/rLeg/body/…) by klip kazila
    // (zkroucené tělo, noha letí do strany) -> před větvemi uložíme pózu z mixeru a po nich ji obnovíme.
    const _skBones = (p._clipSkill || p._skillClip) ? [p.lLeg,p.rLeg,p.lArm,p.rArm,p.body,p.lBoot,p.rBoot].filter(Boolean) : [];
    const _skSaved = _skBones.map(b => [b.rotation.x, b.rotation.y, b.rotation.z]);
    // ── Mixamo clip-driven skills (Soccer Spin) — míč krouží u nohou, tělo animuje mixer ──
    if (p._clipSkill) {
      if (controller === p) {
        const a = t * Math.PI * 2;
        ballPos.x = p.pos.x + dir.x * (0.9 + 0.35 * Math.cos(a)) + side.x * 0.5 * Math.sin(a);
        ballPos.z = p.pos.z + dir.z * (0.9 + 0.35 * Math.cos(a)) + side.z * 0.5 * Math.sin(a);
        ballPos.y = BALL_R;
      }
    // ── 1⭐ KNOCK-ON ──────────────────────────────────────────────
    } else if (sId === 'knock_on') {
      if (controller === p) {
        const push = Math.min(t * 5.0, 5.0);
        ballPos.x = p.pos.x + dir.x * (1.0 + push);
        ballPos.z = p.pos.z + dir.z * (1.0 + push);
        ballPos.y = BALL_R;
      }
      if (p.rLeg) p.rLeg.rotation.x = -S(1) * 1.0;
      if (p.body) p.body.rotation.x  =  S(1) * 0.3;

    // ── 2⭐ FAKE SHOT ─────────────────────────────────────────────
    } else if (sId === 'fake_shot') {
      if (t < 0.4) {
        if (p.rLeg) p.rLeg.rotation.x = -L(0, 1.3, t / 0.4);
        if (p.body) p.body.rotation.x  = -L(0, 0.4, t / 0.4);
      } else {
        if (p.mesh) p.mesh.rotation.y += dt * (Math.PI * 0.5 / (dur * 0.6));
        if (p.rLeg) p.rLeg.rotation.x  = L(-1.3, 0, (t - 0.4) / 0.6);
        if (p.body) p.body.rotation.x   = L(-0.4, 0, (t - 0.4) / 0.6);
      }
      if (controller === p) { ballPos.x = p.pos.x + dir.x * 1.0; ballPos.z = p.pos.z + dir.z * 1.0; }

    // ── 3⭐ ROULETTE ──────────────────────────────────────────────
    } else if (sId === 'roulette') {
      if (p.mesh) p.mesh.rotation.y += dt * (Math.PI * 2 / dur); // 360°
      if (controller === p) {
        const angle = t * Math.PI * 2;
        ballPos.x = p.pos.x + Math.cos(angle) * 0.85;
        ballPos.z = p.pos.z + Math.sin(angle) * 0.85;
        ballPos.y = BALL_R;
      }
      if (p.lLeg) p.lLeg.rotation.x = Math.sin(t * Math.PI * 4) * 0.6;
      if (p.rLeg) p.rLeg.rotation.x = Math.cos(t * Math.PI * 4) * 0.6;

    // ── 3⭐ HEEL CHOP ─────────────────────────────────────────────
    } else if (sId === 'heel_chop') {
      if (p.mesh) p.mesh.position.y = Math.max(0, S(1) * 0.6);
      if (p.rLeg) p.rLeg.rotation.x = t < 0.5 ? L(0, -1.8, t / 0.5) : L(-1.8, 0, (t - 0.5) / 0.5);
      if (p.lLeg) p.lLeg.rotation.x = S(1) * 0.4;
      if (controller === p) {
        ballPos.x = p.pos.x + dir.x * 1.0 + side.x * S(1) * 1.2;
        ballPos.z = p.pos.z + dir.z * 1.0 + side.z * S(1) * 1.2;
      }

    // ── 4⭐ LANE CHANGE ───────────────────────────────────────────
    } else if (sId === 'lane_change') {
      const shift = S(1) * 1.8;
      if (controller === p) {
        ballPos.x = p.pos.x + dir.x * 1.0 + side.x * shift;
        ballPos.z = p.pos.z + dir.z * 1.0 + side.z * shift;
        ballPos.y = BALL_R;
      }
      p.pos.x += side.x * dt * 7 * (t < 0.5 ? 1 : -0.3);
      p.pos.z += side.z * dt * 7 * (t < 0.5 ? 1 : -0.3);
      if (p.body) p.body.rotation.z = side.z * S(1) * 0.35;
      if (p.lLeg) p.lLeg.rotation.x =  S(2) * 0.7;
      if (p.rLeg) p.rLeg.rotation.x = -S(2) * 0.7;

    // ── 4⭐ RAINBOW — VYSOKÝ oblouk 5m + velký dopředný impuls ──────
    } else if (sId === 'rainbow') {
      if (p.body) p.body.rotation.x = t < 0.3 ? L(0, 0.6, t / 0.3) : L(0.6, 0, (t - 0.3) / 0.7);
      if (p.lLeg) p.lLeg.rotation.x = t < 0.4 ? L(0, 1.0, t / 0.4) : L(1.0, 0, (t - 0.4) / 0.6);
      if (p.rLeg) p.rLeg.rotation.x = t < 0.4 ? L(0, -1.5, t / 0.4) : 0;
      if (controller === p) {
        ballPos.y = BALL_R + Math.sin(t * Math.PI) * 5.0;  // 5m výška — přes všechny obránce!
        ballPos.x = p.pos.x + dir.x * (0.4 + t * 4.5);    // velký dopředný impuls
        ballPos.z = p.pos.z + dir.z * (0.4 + t * 4.5);    // stejný dopředný impuls i v Z
      }

    // ── 1⭐ OPEN UP FAKE SHOT ─────────────────────────────────────
    } else if (sId === 'open_up_fake_shot') {
      if(t < 0.45){ if(p.rLeg) p.rLeg.rotation.x=L(0,-1.4,t/0.45); if(p.body) p.body.rotation.x=L(0,-0.35,t/0.45); }
      else{ if(p.mesh) p.mesh.rotation.y+=dt*(Math.PI*0.45/0.55); if(p.rLeg) p.rLeg.rotation.x=L(-1.4,0,(t-0.45)/0.55); if(p.body) p.body.rotation.x=0; }
      bp(1.0, 0, 0);

    // ── 2⭐ STEPOVER AND EXIT ─────────────────────────────────────
    } else if (sId === 'stepover_and_exit') {
      const cy = Math.sin(t*Math.PI*4);
      if(p.lLeg) p.lLeg.rotation.z =  cy*0.55;
      if(p.rLeg) p.rLeg.rotation.z = -cy*0.55;
      if(t>0.65){ p.pos.x+=side.x*dt*8; p.pos.z+=side.z*dt*8; }
      bp(1.0+S(1)*0.4, 0, S(1)*0.35);

    // ── 3⭐ LATERAL HEEL TO HEEL ──────────────────────────────────
    } else if (sId === 'lateral_heel_to_heel') {
      const sw = Math.sin(t*Math.PI*3);
      if(p.lLeg) p.lLeg.rotation.z =  sw*0.6;
      if(p.rLeg) p.rLeg.rotation.z = -sw*0.6;
      p.pos.x+=side.x*dt*4; p.pos.z+=side.z*dt*4;
      bp(0.9, 0, sw*0.5);

    // ── 4⭐ HEEL TO HEEL FLICK ────────────────────────────────────
    } else if (sId === 'heel_to_heel_flick') {
      const fl = Math.sin(t*Math.PI*2);
      if(p.lBoot) p.lBoot.rotation.x =  fl*0.8;
      if(p.rBoot) p.rBoot.rotation.x = -fl*0.8;
      bp(1.0+t*1.5, S(1)*0.25, 0);

    // ── 4⭐ DRAG BACK SPIN ────────────────────────────────────────
    } else if (sId === 'drag_back_spin') {
      if(t < 0.35){
        if(p.rLeg) p.rLeg.rotation.x = L(0,0.9,t/0.35);
        bp(-t/0.35*1.5, 0, 0);
      } else {
        if(p.mesh) p.mesh.rotation.y += dt*(Math.PI/(dur*0.65));
        if(p.rLeg) p.rLeg.rotation.x = L(0.9,0,(t-0.35)/0.65);
        bp(1.0, 0, 0);
      }

    // ── 4⭐ SCOOP TURN ────────────────────────────────────────────
    } else if (sId === 'scoop_turn') {
      if(t<0.3){ if(p.rLeg) p.rLeg.rotation.x=L(0,-1.5,t/0.3); if(controller===p) ballPos.y=BALL_R+(t/0.3)*0.9; }
      else{
        if(p.mesh) p.mesh.rotation.y+=dt*(Math.PI*1.5/(dur*0.7));
        if(p.rLeg) p.rLeg.rotation.x=L(-1.5,0,(t-0.3)/0.7);
        if(controller===p){ ballPos.y=Math.max(BALL_R,0.9-(t-0.3)/0.7*0.9); ballPos.x=p.pos.x+dir.x*1.0; ballPos.z=p.pos.z+dir.z*1.0; }
      }

    // ── 5⭐ ELASTICO ──────────────────────────────────────────────
    } else if (sId === 'elastico') {
      if(p.rLeg) p.rLeg.rotation.z = Math.sin(t*Math.PI*2)*0.65;
      bp(1.0, 0, Math.sin(t*Math.PI*2)*0.9);

    // ── 5⭐ REVERSE ELASTICO ──────────────────────────────────────
    } else if (sId === 'reverse_elastico') {
      if(p.lLeg) p.lLeg.rotation.z = Math.sin(t*Math.PI*2)*0.65;
      bp(1.0, 0, -Math.sin(t*Math.PI*2)*0.9);

    // ── 5⭐ ADVANCED RAINBOW — 6m výška + sklepnutí patou ─────────
    } else if (sId === 'advanced_rainbow') {
      if(p.body) p.body.rotation.x = t<0.25 ? L(0,0.65,t/0.25) : L(0.65,-0.35,(t-0.25)/0.75);
      if(p.lLeg) p.lLeg.rotation.x = t<0.5 ? L(0,1.1,t/0.5) : L(1.1,-0.6,(t-0.5)/0.5);
      if(p.rLeg) p.rLeg.rotation.x = t<0.3 ? L(0,-1.6,t/0.3) : L(-1.6,0.5,(t-0.3)/0.7);
      if(t>0.3 && t<0.65) p.pos.y = Math.sin((t-0.3)/0.35*Math.PI)*0.4;
      else p.pos.y = 0;
      if(controller===p){
        ballPos.y = BALL_R + Math.sin(t*Math.PI)*6.0;  // 6m = přes obránce i za záda!
        ballPos.x = p.pos.x + dir.x*(0.4+t*5.0);       // velký dopředný impuls
        ballPos.z = p.pos.z + dir.z*(0.4+t*5.0);
      }

    // ── 5⭐ FLAIR RAINBOW — 6.5m + otočení = ultimátní show ──────
    } else if (sId === 'flair_rainbow') {
      if(p.mesh) p.mesh.rotation.y += dt*(Math.PI*0.6/dur);
      if(p.body){ p.body.rotation.x=t<0.3?L(0,0.7,t/0.3):L(0.7,-0.5,(t-0.3)/0.7); p.body.rotation.z=S(2)*0.35; }
      if(p.lLeg) p.lLeg.rotation.x = t<0.45?L(0,1.1,t/0.45):L(1.1,-0.6,(t-0.45)/0.55);
      if(p.rLeg) p.rLeg.rotation.x = t<0.3?L(0,-1.6,t/0.3):L(-1.6,0.5,(t-0.3)/0.7);
      if(p.lArm) p.lArm.rotation.z = -0.9-S(1)*0.7;
      if(p.rArm) p.rArm.rotation.z =  0.9+S(1)*0.7;
      if(t>0.25 && t<0.75) p.pos.y = Math.sin((t-0.25)/0.5*Math.PI)*0.5;
      else p.pos.y = 0;
      if(controller===p){
        ballPos.y = BALL_R + Math.sin(t*Math.PI)*6.5;  // 6.5m = nejvyšší oblouk v celé hře!
        ballPos.x = p.pos.x + dir.x*(0.4+t*5.5);       // extrémní dopředný impuls
        ballPos.z = p.pos.z + dir.z*(0.4+t*5.5);
      }
    }

    _skBones.forEach((b,i)=>b.rotation.set(_skSaved[i][0],_skSaved[i][1],_skSaved[i][2]));
    { const _kf = SKILL_BALL[sId];
      if (_kf && controller === p) {
        const [_f,_s,_h] = sampleSkillBall(_kf, t);
        let _bx = p.pos.x + dir.x*_f + side.x*_s, _bz = p.pos.z + dir.z*_f + side.z*_s;
        // 2026-12-02: míč se při kličce drží u skutečných kostí nohou (špičky/chodidla), ne ve středu těla.
        // Dráha z klíčových snímků je jen cíl; míč se omezí na max ~0.55 od nejbližší nohy a s rostoucí výškou (rainbow) se uvolní.
        if (!p._skFeet && p.mesh) {
          const fl=[]; p.mesh.traverse((o)=>{ if(!o.isBone) return; const n=String(o.name).replace(/^mixamorig\d*:?/,''); if(n==='LeftToeBase'||n==='RightToeBase') fl.push(o); });
          p._skFeet = fl;
        }
        const _feet = p._skFeet;
        if (_feet && _feet.length) {
          p.mesh.updateWorldMatrix(true, true);
          if (!_skV) _skV = new THREE.Vector3();
          let bd = 1e9, fx = 0, fz = 0;
          for (const fb of _feet) { fb.getWorldPosition(_skV); const d = (_skV.x-_bx)**2 + (_skV.z-_bz)**2; if (d < bd) { bd = d; fx = _skV.x; fz = _skV.z; } }
          const w = Math.max(0, 1 - Math.max(0,_h) / 0.9);       // 1 u země, 0 vysoko ve vzduchu
          const maxR = 0.55;
          let dx = _bx - fx, dz = _bz - fz; const dl = Math.hypot(dx, dz);
          if (dl > maxR) { const k = maxR / dl; const cx = fx + dx*k, cz = fz + dz*k; _bx += (cx - _bx) * w; _bz += (cz - _bz) * w; }
        }
        ballPos.x = _bx; ballPos.z = _bz; ballPos.y = BALL_R + Math.max(0,_h);
      }
    }
    if (p.skillT <= 0) { p.isExecutingSkill = false; p.activeSkillId = null; p._skillDir = null; p._clipSkill = false; p._skillClip = false; }
    return;
  }

  if (isSliding) {
    // Pose comes from the slide Mixamo clip (triggered once in startSlide() and advanced
    // by p.anim.update() above) — only the physical deceleration stays here.
    const duration = p._slideDur || 0.6;
    const decay = dt * (p._slideSp / duration);
    p.vel.x -= Math.sign(p.vel.x) * Math.min(Math.abs(p.vel.x), decay);
    p.vel.z -= Math.sign(p.vel.z) * Math.min(Math.abs(p.vel.z), decay);

    // NEPRŮSTŘELNÁ FYZIKA SKLUZU: model je za všech okolností stoprocentně uzamčen na
    // souřadnicích svého žlutého kolizního kruhu (p.pos, updated purely by p.vel in
    // updatePlayersPhysics() above from the deceleration curve here) — belt-and-suspenders
    // re-assert on top of the unconditional p.mesh.position.set(p.pos...) that already runs
    // every frame for every player, so the model can never visually separate from its
    // collision circle even if a future slide clip carries its own baked root motion (the
    // Hips bind-pose lock in player-anim.ts's update() neutralizes that anyway).
    if (p.mesh) p.mesh.position.set(p.pos.x, 0, p.pos.z);

    return;
  }

  // ── KOPÁNÍ ────────────────────────────────────────────────
  // Pose comes from the kick/pass/header one-shot clip triggered in triggerKick() —
  // just keep the gameplay timer (kickLeg/lunge windows elsewhere) ticking down.
  if (isKicking) {
    p.kickT -= dt;
  }

  // ── VSTÁVÁNÍ ──────────────────────────────────────────────
  // Pose comes from the 'standingUp' clip (triggered in updateTackles() when getUpT is
  // set) — just tick the timer here.
  if (isGettingUp) {
    p.getUpT -= dt;
  }

  // Otočení meshe do směru pohybu
  if (p.face && p.mesh) {
    // 2026-11-23: smooth turning (max ~14 rad/s, eased) instead of snapping to the new heading
    const _tgt = Math.atan2(p.face.x, p.face.z);
    if(p._yawInit===undefined){ p.mesh.rotation.y=_tgt; p._yawInit=1; }
    let _d = _tgt - p.mesh.rotation.y; _d = Math.atan2(Math.sin(_d), Math.cos(_d));
    const _k = 1 - Math.exp(-14*dt);
    p.mesh.rotation.y += _d*_k;
  }
}



// In the main loop (e.g., in `tick()` function)
function updatePlayerAnimations(dt) {
    for (const p of players) {
        animatePlayer(p, dt);
    }
    // Expelled hráči: 4s filmová animace odchodu (jsou mimo players[])
    for(let i=_expelledPlayers.length-1; i>=0; i--){
        updateExpelledAnimation(_expelledPlayers[i], dt);
    }
    if (referee) {
        animatePlayer(referee, dt);
    }
}


// ============================================================
//  USER PLAYER CONTROL
// ============================================================
let userPlayer=null;
// ── ONLINE PvP (host-side) ──────────────────────────────────────────────────
// remotePlayer: away hráč aktuálně ovládaný guestem po síti (analogie userPlayer pro A).
// Zůstává null pro KAŽDÝ jiný zápas (Liga/Přátelák/Turnaje/WC/lokální kamarádský zápas)
// -- runAI() a hlavní smyčka se pro ně chovají 100% stejně jako předtím.
let remotePlayer=null;
let remoteInputRef=null;
let lastRemoteActionSeq=-1;
// ── ONLINE PvP (host-side): autoritativní zrcadlo guestova 4-tlačítkového clusteru pro
// tým A -- analogie hostových gkRunToggle/input.help pro tým H (viz updateMarker() a
// runAI() GK/cover-defender sekce). remoteHelp se čte průběžně z ri.help (stejná
// konvence jako ri.sprint), awayGkRunToggle se přepíná diskrétní akcí 'gkToggle' (viz
// controlRemote() switch níže) -- guestovo vlastní guestGkRunToggle je jen optimistické
// LOKÁLNÍ zrcadlo pro okamžitou odezvu, tohle je zdroj pravdy pro fyziku/AI.
let awayGkRunToggle=false;
let remoteHelp=false;
let onlineSnapAccum=0;
let onlineSnapSeq=0;
let onlineEventSeq=0;   // ── ONLINE PvP (host-side): edge-detect čítač pro match_events (viz publishOnlineMatchEvent/PvpMatchEvent) -- nezávislý na onlineSnapSeq (pozicní kanál).
// ── ONLINE PvP (guest-side): poslední PvpSnapshot přijatý od hosta (viz applyRemoteSnapshot
// ve veřejném API na konci souboru). Zůstává null pro každý jiný zápas i pro hosta samotného
// -- frame()'s guest větev se spouští VÝHRADNĚ když config.online?.isHost === false.
let onlineGuestSnapshot=null;
const ONLINE_SNAPSHOT_DT = 1/20; // ~15 zápisů/s do RTDB -- guest si mezi nimi interpoluje
// ── ONLINE PvP (guest-side, Latency & Jitter Compensation): předchozí přijatý snapshot +
// engine `time`, kdy dorazil ten AKTUÁLNÍ + naměřený reálný síťový interval (s) mezi jejich
// PvpSnapshot.t razítky -- viz applyRemoteSnapshot() (kde se plní) a applyOnlineGuestFrame()
// (kde se používají pro krátkou extrapolaci/dead-reckoning míče a hráčů v mezerách mezi
// pakety, aby zakolísání sítě mezi různými Wi-Fi/internetovými trasami nevypadalo jako
// "trhání"/teleportování).
let onlinePrevSnapshot=null;
let onlineSnapArrivalTime=0;
let onlineSnapNetDt=ONLINE_SNAPSHOT_DT;
// ── ONLINE PvP (guest-side): throttling guestova odchozího vstupu (pohyb/sprint), viz
// applyOnlineGuestFrame() a guestSendInput() u touchBtn registrací výše. Odesíláme pomaleji
// (~2Hz), pokud guest právě nic nedělá (stojí, nesprintuje, nekomanduje help) -- šetří
// mobilní data/baterii, diskrétní akce (shoot/pass/...) se odesílají VŽDY okamžitě mimo
// tenhle interval (viz guestSendInput volané přímo z touchBtn onRelease).
let guestInputAccum = 0;
const GUEST_INPUT_DT = 1/11;      // ~11 odeslání/s, když se guest hýbe/sprintuje/komanduje
const GUEST_INPUT_IDLE_DT = 0.5;  // ~2 odeslání/s (keep-alive), když guest stojí na místě
// ── ONLINE PvP (guest-side): netrottlovaná gólová/výkopová synchronizace -- viz
// buildOnlineSnapshot()/scoreGoal()/endGoalSequence() na hostovi a PvpSnapshot.event.
let lastAppliedSnapSeq = -1;
let lastAppliedEventSeq = -1;     // edge-detect pro match_events (viz applyRemoteMatchEvent) -- nezávislý na lastAppliedSnapSeq (pozicní kanál)
let guestHardSyncNext = false;    // příští snapshot aplikuj OKAMŽITĚ (bez lerpu) -- kickoff po gólu
let guestGoalToastUntil = -1;     // guestův lokální "GÓÓÓL!" toast + 2s pauza (viz showGuestGoalToast)
function round2(n){ return Math.round((n||0)*100)/100; }
function round3(n){ return Math.round((n||0)*1000)/1000; }
// ── ONLINE PvP (host-side): sestaví jeden PvpSnapshot -- sdíleno throttled cyklem (frame(),
// ~15Hz) i mimořádnými netrottlovanými odesláními kolem gólu (viz publishOnlineEvent níže,
// volané ze scoreGoal()/endGoalSequence()), aby obě cesty psaly přesně stejný tvar dat.
function buildOnlineSnapshot(extra){
  return {
    seq: ++onlineSnapSeq,
    t: Math.round(matchClock * 1000),
    ball: { x: round2(ballPos.x), y: round2(ballPos.y), z: round2(ballPos.z) },
    home: homePlayers.map(p => ({ x: round2(p.pos.x), z: round2(p.pos.z), ry: round3(p.mesh ? p.mesh.rotation.y : 0), sl: round2(p.slideT||0) })),
    away: awayPlayers.map(p => ({ x: round2(p.pos.x), z: round2(p.pos.z), ry: round3(p.mesh ? p.mesh.rotation.y : 0), sl: round2(p.slideT||0) })),
    score: { home: scoreH, away: scoreA },
    clockLabel: elClock ? elClock.textContent : '',
    poss: possTeam || null,
    ...extra,
  };
}
// ── ONLINE PvP (host-side): OKAMŽITÉ (mimo ~15Hz throttle) odeslání mimořádného
// gól/kickoff snapshotu -- viz PvpSnapshot.event a applyOnlineGuestFrame()'s "goal/kickoff"
// větev na guestovi. Bezpečné volat i pro ne-hosta / ne-online zápas (no-op).
function publishOnlineEvent(event, extra){
  if(!(config.online && config.online.isHost && config.online.onLocalSnapshot)) return;
  try{ config.online.onLocalSnapshot(buildOnlineSnapshot({ event, ...(extra||{}) })); }catch(e){}
}
// ── ONLINE PvP (host-side): OKAMŽITÉ odeslání herní události (gól se střelcem / karta) --
// samostatná lehká RTDB větev (match_events, viz online-types.ts::PvpMatchEvent), NEZÁVISLÁ
// na běžném ~15Hz pozicním snapshotu výše, takže dorazí guestovi stejně rychle bez ohledu
// na to, jak nabitý je právě pozicní kanál. Bezpečné volat i pro ne-hosta / ne-online zápas
// (no-op) -- showCard() a scoreGoal() ji volají bezpodmínečně.
function publishOnlineMatchEvent(payload){
  if(!(config.online && config.online.isHost && config.online.onLocalEvent)) return;
  try{ config.online.onLocalEvent({ seq: ++onlineEventSeq, ...payload }); }catch(e){}
}
function controlUser(dt){
  const p=userPlayer; if(!p) return;

  // REŽIM AUTOPLAY: pouze po kickoffu — hráči stojí klidně na místě dokud se nerozehraje
  if (false) {
    if (controller === p) {
      aiOnBall(p, dt);
    } else {
      // AI chování pro uživatelského hráče, když nemá míč během AUTO
      const dB = dist2(ballPos.x, ballPos.z, p.pos.x, p.pos.z);
      if (dB > 2.0 * 2.0) {
        p.target.copy(ballPos);
        steer(p, dt, 15.5);
        faceVel(p);
      } else if (p.pokeT <= 0 && p.slideT <= 0 && p.getUpT <= 0) {
        startStandTackle(p);
      }
    }
    return;
  }

  // POWER SHOT nápřah (FC Mobile: delší animace, risk že ti míč seberou) – po vypršení výstřel
  if (p.windupT > 0) {
    p.windupT -= dt;
    p.vel.multiplyScalar(Math.max(0, 1 - dt*6));
    if (p.windupT <= 0) {
      p.windupT = 0;
      if (controller === p) doShoot(p, 'power', p._windPow || 0.85);
    }
  }

  // ── GOALKEEPER: diving save in progress -> commit to it, exactly like runAI()'s AI-only
  // dive branch (this one covers the HUMAN-controlled keeper, which runAI() never touches
  // -- see `if(p===userPlayer) return;` at the top of runAI()). Without this, a save
  // triggered by gkSaveSystem() only tilted the human GK in place; the collision circle
  // itself never actually flew toward the ball like the AI keeper's already did.
  if (p.isGK && p.diveT > 0) {
    const ownX = p.team === 'H' ? -HX : HX;
    const inDir = p.team === 'H' ? 1 : -1;
    p.diveT -= dt;
    p.target.set(ownX + inDir*1.2, 0, clamp(p.diveZ, -GMZ-1.6, GMZ+1.6));
    steer(p, dt, 24);
    return;
  }

  // ── GOALKEEPER: holding the ball after a catch (gkHoldT>0, set by gkSaveSystem's
  // 'catch' outcome or the aerial-claim branch) -- movement/shoot/sprint input is
  // suspended (updateMarker()'s gkHoldMode swaps the HUD to the dedicated [PASS]/[THROW]
  // buttons, wired to gkPassBall()/gkThrowBall() below) while he lines up the release. A
  // small leash lets him angle himself with the joystick first; if the hold timer runs out
  // before either button is pressed, auto-release with a safe short pass so the game never
  // gets stuck waiting on an unpressed button (mirrors the AI's own auto-release below).
  if (p.isGK && controller === p && p.gkHoldT > 0) {
    p.gkHoldT -= dt;
    p.diveT = 0;
    const k = readKeyboardMove();
    let lx = input.x + k.x, lz = input.y + k.y;
    const llen = Math.hypot(lx, lz);
    if (llen > 1) { lx/=llen; lz/=llen; }
    if (llen > 0.1) {
      _v1.set(lx, 0, -lz);
      const l = _v1.length(); _v1.multiplyScalar(3.2/l);
      p.vel.x += (_v1.x-p.vel.x)*Math.min(1, dt*10);
      p.vel.z += (_v1.z-p.vel.z)*Math.min(1, dt*10);
      p.face.set(_v1.x, 0, _v1.z).normalize();
    } else {
      p.vel.x *= (1-Math.min(1, dt*10));
      p.vel.z *= (1-Math.min(1, dt*10));
    }
    if (p.gkHoldT <= 0){ const _dir=p.team==='H'?1:-1; const _arr=p.team==='H'?homePlayers:awayPlayers; let _m=null,_bs=-1e9; for(const m of _arr){ if(m.isGK) continue; const s2=(m.pos.x-p.pos.x)*_dir - Math.abs(m.pos.z)*0.2; const d=Math.hypot(m.pos.x-p.pos.x,m.pos.z-p.pos.z); if(d>18&&s2>_bs){_bs=s2;_m=m;} } gkPunt(p,_m||undefined); }
    return;
  }

  // movement input (keyboard merged with joystick)
  const k=readKeyboardMove();
  let ix = input.x + k.x, iy = input.y + k.y;
  const len=Math.hypot(ix,iy);
  if(len>1){ ix/=len; iy/=len; }
  const moving = len>0.1;
  // 2026-09-23 (user report: idle/run feel swapped on joystick): p.vel is smoothed over
  // several frames (dt*12 lerp), so short/quick mobile joystick taps often release before
  // p.vel.length() ever climbs past the 0.15 locomotion threshold, and it keeps coasting
  // above threshold briefly *after* release. That reads as "idle while moving, run while
  // still". Stamp the raw, unsmoothed input intent here so animatePlayer() can react to it
  // immediately for the human-controlled player, without touching the physics velocity
  // smoothing itself (AI players never set this and keep using p.vel as before).
  p.movingInput = moving; p._miT = time;
  const sprint = input.sprint || keys['ShiftLeft'] || keys['ShiftRight'];
  p.sprinting = !!sprint; // drives locomotionTimeScale() in animatePlayer()
  const hasBall = (controller === p);
  // Sprint: +50% rychlosti, míč 0.8m před kopačkami, ŽÁDNÝ impuls/odkop
  // 2026-09-23 (user request, "rozdělení běhu a sprintu"): nudged a bit further past the
  // already-bumped 2.34/2.40 so flipping SPRINT on reads as a more "brutal" visual jump,
  // paired with the 1.2x/1.6x leg-cadence split in animatePlayer() above.
  const sprintMult = hasBall ? 1.95 : 2.0; // 2026-11-25: pomalejší hráči (dřív 2.50/2.58)
  // Pace/stamina: sprinting drains p.stamina; the sprint speed bonus scales down with it,
  // so a tired player accelerates less and gets none of the bonus once stamina hits 0.
  updateStamina(p, dt, sprint, moving);
  const effSprintMult = 1 + (sprintMult-1) * p.stamina;
  // Sprintová rychlost: 7*2.34≈16.4 m/s (s míčem), 7*2.40≈16.8 m/s (bez míče)
  const maxSp = (sprint ? 5.9*effSprintMult : 5.9) * statSpeedScale(p);

  if(moving){
    // world dir: screen x -> +X, screen up -> -Z
    _v1.set(ix,0,-iy);
    const l=_v1.length(); _v1.multiplyScalar(maxSp/l);
    p.vel.x += (_v1.x-p.vel.x)*Math.min(1,dt*12);
    p.vel.z += (_v1.z-p.vel.z)*Math.min(1,dt*12);
    p.face.set(_v1.x,0,_v1.z).normalize();
  } else if (sprint && !hasBall && possTeam !== 'H') {
    // AUTO-CHASE: If sprinting in defense without manual movement, run to ball
    _v1.set(ballPos.x - p.pos.x, 0, ballPos.z - p.pos.z);
    const l = _v1.length();
    if (l > 0.1) {
      _v1.multiplyScalar(maxSp / l);
      p.vel.x += (_v1.x - p.vel.x) * Math.min(1, dt * 12);
      p.vel.z += (_v1.z - p.vel.z) * Math.min(1, dt * 12);
      p.face.set(_v1.x, 0, _v1.z).normalize();
      p.movingInput = true; p._miT = time; // no joystick input, but auto-chase really is running — show it
    }
  } else {
    p.vel.x *= (1-Math.min(1,dt*10));
    p.vel.z *= (1-Math.min(1,dt*10));
  }

  // actions (shooting & passing handled by their charge/release models)
  if(input.pass){ input.pass=false; }   // throw-in je zpracován přímo v throw-in bloku tick smyčky
  if(input.through){ input.through=false;
    if(controller===p){ p.face.copy(aimDir); doThrough(p,false); if(isKickOff) endKickOff(); }
  }
  if(input.throughLob){ input.throughLob=false;
    if(controller===p){ p.face.copy(aimDir); doThrough(p,true); if(isKickOff) endKickOff(); }
  }
  if(input.skill){ input.skill=false;
    if(controller===p){ doSkillMove(p); if(isKickOff) endKickOff(); }   // SKILL move (keeps ball)
  }
  if(input.action){ input.action=false;
    startStandTackle(p);                                                // standing TACKLE
  }
  if(input.slide){ input.slide=false;
    startSlide(p);                                                      // sliding TACKLE
  }
}

// ── ONLINE PvP (host-side): obdoba controlUser(), ale řídí remotePlayer (tým A) podle
// posledního přijatého síťového vstupu (remoteInputRef) místo lokálního input objektu.
// Volá se VÝHRADNĚ když config.online?.isHost je true (viz hlavní smyčka níže) -- pro
// všechny ostatní zápasy se tahle funkce nikdy nezavolá a nic v enginu neovlivní.
// Diskrétní akce (střela/přihrávka/skluz/...) volají už existující generické funkce
// (doShoot/doPass/doThrough/doSkillMove/startStandTackle/startSlide/performClearance) --
// stejné, které používá i controlUser()/lokální hráč -- takže i pro guesta platí naprosto
// stejná fyzika, OVR bonus (statSpeedScale/statAttackScale/statDefenseScale) i pravidla.
function controlRemote(dt){
  const p = remotePlayer;
  const ri = remoteInputRef;
  // Průběžné (ne edge-detected) stavy -- stejná konvence jako sprint: čti se pokaždé,
  // nezávisle na tom, jestli remotePlayer zrovna existuje, aby GK RUSH toggle nezůstal
  // "zaseknutý" v okně bez aktivního remotePlayer (např. reset formace).
  remoteHelp = !!(ri && ri.help);
  if(possTeam==='A') awayGkRunToggle = false;   // regain possession -> zruš GK RUSH příkaz (zrcadlí updateMarker()'s "if(hasBall) gkRunToggle=false")
  if(!p) return;
  if(!ri){
    p.vel.x *= (1-Math.min(1,dt*10));
    p.vel.z *= (1-Math.min(1,dt*10));
    return;
  }

  // ri.move je JIŽ v absolutních world-space souřadnicích hřiště (H:+X / A:-X) -- guest
  // si joystick sám převádí podle svého (zrcadleného) pohledu kamery, viz online-types.ts.
  let ix = (ri.move && ri.move.x) || 0, iz = (ri.move && ri.move.z) || 0;
  const len = Math.hypot(ix, iz);
  if(len > 1){ ix/=len; iz/=len; }
  const moving = len > 0.1;
  const sprint = !!ri.sprint;
  p.sprinting = sprint; // drives locomotionTimeScale() in animatePlayer()
  const hasBall = (controller === p);
  const sprintMult = hasBall ? 1.95 : 2.0; // kept in sync with controlUser()'s bump above
  updateStamina(p, dt, sprint, moving);
  const effSprintMult = 1 + (sprintMult-1) * p.stamina;
  const maxSp = (sprint ? 5.9*effSprintMult : 5.9) * statSpeedScale(p);

  if(moving){
    const rv = new THREE.Vector3(ix, 0, iz);
    const l = rv.length();
    rv.multiplyScalar(maxSp/l);
    p.vel.x += (rv.x - p.vel.x) * Math.min(1, dt*12);
    p.vel.z += (rv.z - p.vel.z) * Math.min(1, dt*12);
    p.face.set(rv.x, 0, rv.z).normalize();
  } else {
    p.vel.x *= (1-Math.min(1,dt*10));
    p.vel.z *= (1-Math.min(1,dt*10));
  }

  if(ri.actionSeq != null && ri.actionSeq !== lastRemoteActionSeq){
    lastRemoteActionSeq = ri.actionSeq;
    const power = clamp(ri.power || 0, 0, 1);
    switch(ri.action){
      case 'shoot':
        if(controller===p) doShoot(p, ri.shotType || 'standard', power);
        break;
      case 'pass':
        if(controller===p) doPass(p, power);
        break;
      case 'through':
        if(controller===p){ doThrough(p, false); if(isKickOff) endKickOff(); }
        break;
      case 'throughLob':
        if(controller===p){ doThrough(p, true); if(isKickOff) endKickOff(); }
        break;
      case 'skill':
        if(controller===p){ doSkillMove(p); if(isKickOff) endKickOff(); }
        break;
      case 'tackle':
        if(p.pokeT<=0 && p.slideT<=0 && p.getUpT<=0) startStandTackle(p);
        break;
      case 'slide':
        if(p.slideT<=0 && p.getUpT<=0) startSlide(p);
        break;
      case 'clear':
        if(controller===p) performClearance(p);
        break;
      case 'gkToggle':
        awayGkRunToggle = !awayGkRunToggle;
        break;
      default:
        break;
    }
  }
}

// ── ONLINE PvP (guest-side): tohle zařízení NEBĚŽÍ žádnou lokální fyziku ani AI --
// hostovo zařízení je jediný zdroj pravdy. Každý snímek jen VIZUÁLNĚ "zaloutkuje"
// (interpoluje) pozice všech 22 hráčů + míče podle posledního přijatého PvpSnapshotu
// (viz applyRemoteSnapshot ve veřejném API na konci souboru) na TÉŽE bohaté scéně
// (stadion/dav/textury/kompletní soupisky) jako každý jiný zápas -- volá se VÝHRADNĚ
// z frame() a jen když config.online?.isHost === false (viz hlavní smyčka níže).
// Konec zápasu řeší mimo tuhle funkci match-3d-view.tsx (poslech room.status==='ended'
// v RTDB), stejně jako to dřív dělal GuestMatch3DView -- engine.ts guest větev proto
// nikdy nevolá checkFullTime()/endMatch().

// ── ONLINE PvP (guest-side): krátký lokální gólový toast + zvuk -- host během celé své
// 6.5s oslavy (freeze, viz scoreGoal()) žádné pozice neposílá (viz frame()'s early return
// pro freeze>0), takže bez tohohle by guest jen 6.5s beze slova "zamrzl". Znovupoužívá
// stejný #goalOverlay/tv-show-phase1 element a CSS jako hostova showTVGoalSequence, jen s
// jednoduchým obsahem (guest nemá scorersHistory/goalScorer -- ty se nikdy lokálně
// nenaplní, protože scoreGoal() na guestovi nikdy neběží).
let _pendingGoalCard=null;
function mountPendingGoalCard(card){ if(!card) return; setTimeout(()=>{ try{ const el=document.querySelector('#goalOverlay .ea-card'); if(el){ el.innerHTML=''; mountGoalCard(el, card); } }catch(e){} },0); }
function eaGoalHTML(o){
  const esc=(x)=>String(x==null?'':x).replace(/[<>&"]/g,'');
  const home=o.isHome;
  const img=o.imageUrl?`<img src="${esc(o.imageUrl)}" alt="">`:`<span class="ea-ball">⚽</span>`;
  const crest=(home&&TEAMS.H&&TEAMS.H.logo)?`<img class="ea-crest" src="${esc(TEAMS.H.logo)}" alt="">`:'';
  return `<div class="ea-goal ${home?'ea-home':'ea-away'}">
    <div class="ea-stroke"></div>
    <div class="ea-card">${img}${o.overall?`<b class="ea-ovr">${esc(o.overall)}</b>`:''}</div>
    <div class="ea-ticker"><div class="ea-ticker-in">${('<span>'+L('match.hud.goalExcl')+'</span>').repeat(8)}</div></div>
    <div class="ea-third">
      ${crest}
      <div class="ea-third-txt"><div class="ea-name">${esc(o.name)}</div><div class="ea-min">${esc(o.minute)}'</div></div>
      <div class="ea-score"><i>${esc(o.sh)}</i><u></u><i>${esc(o.sa)}</i></div>
    </div>
  </div>`;
}
function showGuestGoalToast(snap){
  const overlay = document.getElementById('goalOverlay');
  if(!overlay) return;
  const home = (snap.score && snap.score.home) ?? scoreH;
  const away = (snap.score && snap.score.away) ?? scoreA;
  overlay.innerHTML = `<div id="goalSub"></div><div id="goalText">${L('match.hud.goalExcl')}</div>` +
    `<div style="text-align:center;font-family:'Teko',sans-serif;font-size:4vh;color:#fff;text-shadow:0 2px 8px #000;margin-top:4px;">${home} : ${away}</div>`;
  overlay.classList.add('tv-show-phase1');
  try{ sfxWhistle(); sfxCheer(); }catch(e){}
  setTimeout(()=>{
    overlay.classList.remove('tv-show-phase1');
    overlay.innerHTML = `<div id="goalSub"></div><div id="goalText">${L('match.hud.goalExcl')}</div><div id="goal-card-display"></div>`;
  }, 1900);
}

// ── ONLINE PvP (guest-side): STEJNÁ TV gólová tabulka (foto střelce/staty/dvousloupcová
// historie) jako hostova showTVGoalSequence() výše -- ale čerpá VÝHRADNĚ z dat vložených
// do PvpMatchEvent hostem (viz publishOnlineMatchEvent ve scoreGoal() a match_events RTDB
// větev), protože guest sám scoreGoal()/goalScorer/local roster stats nikdy nemá (viz
// [[online_pvp_multiplayer]]). Volá se z applyRemoteMatchEvent níže, NEZÁVISLE na
// showGuestGoalToast() výše (ten dá guestovi okamžitou zvukovou/skórovou odezvu, i kdyby
// match_events zpráva dorazila o zlomek vteřiny později) -- jakmile evt dorazí, tenhle
// bohatý overlay ho jen "upgraduje" na plnou TV kartu, přesně jako vidí host.
function showGuestGoalCard(evt){
  const overlay = document.getElementById('goalOverlay');
  if(!overlay) return;
  const homeName = TEAMS.H.name || L('match.hud.home');
  const awayName = TEAMS.A.name || L('match.hud.away');
  const homeGoals = scorersHistory.filter(s=>s.team==='H');
  const awayGoals = scorersHistory.filter(s=>s.team==='A');
  function scorerRow(s){ return `<div class="tv-scorer-item"><span class="tv-scorer-min">${s.minute}'</span><span class="tv-scorer-icon">⚽</span><span class="tv-scorer-name">${s.name}</span></div>`; }
  const historyHtml = `
    <div style="display:flex;gap:8px;width:100%;">
      <div style="flex:1;">
        <div style="font-family:'Rajdhani',sans-serif;font-size:1.1vh;color:#c0182a;font-weight:700;letter-spacing:1px;margin-bottom:4px;">${homeName}</div>
        ${homeGoals.map(scorerRow).join('')}
      </div>
      <div style="flex:1;border-left:1px solid rgba(255,255,255,0.1);padding-left:8px;">
        <div style="font-family:'Rajdhani',sans-serif;font-size:1.1vh;color:#1b54c4;font-weight:700;letter-spacing:1px;margin-bottom:4px;">${awayName}</div>
        ${awayGoals.map(scorerRow).join('')}
      </div>
    </div>`;
  const showScorerCard = (evt.team === 'H');
  const sh = evt.scoreHome ?? scoreH, sa = evt.scoreAway ?? scoreA;
  mountPendingGoalCard(evt && evt.card);
  overlay.innerHTML = `
    <div class="tv-goal-sequence">
      ${eaGoalHTML({isHome:evt.team==='H',name:evt.name,overall:evt.overall,imageUrl:evt.imageUrl,minute:evt.minute!=null?evt.minute:Math.min(90,Math.floor(matchClock/100*90)),sh:sh,sa:sa})}
      <div class="tv-goal-bar">
        <div class="tv-goal-bar-content">
          <span class="tv-goal-text">${L('match.hud.goalExcl')}</span>
        </div>
      </div>
      <div class="tv-broadcast-card">
        <div class="tv-card-header">
          <div class="tv-score-box">
            <div class="tv-team tv-home">
              <span class="tv-team-name">${homeName}</span>
              <span class="tv-team-score">${sh}</span>
            </div>
            <div class="tv-score-divider">-</div>
            <div class="tv-team tv-away">
              <span class="tv-team-score">${sa}</span>
              <span class="tv-team-name">${awayName}</span>
            </div>
          </div>
        </div>
        <div class="tv-card-body">
          <div class="tv-left-column">
            ${showScorerCard ? `
            <div class="tv-player-card-placeholder">
              <div class="tv-gold-box">
                <div class="tv-gold-inner" style="position:relative;overflow:hidden;">
                  ${evt.imageUrl
                    ? `<img src="${evt.imageUrl}" alt="${evt.name}" style="position:absolute;inset:0;width:100%;height:80%;object-fit:cover;object-position:top center;opacity:0.92;">`
                    : `<span style="font-size:3.5vh;opacity:0.3;position:absolute;top:10px;left:50%;transform:translateX(-50%);">⚽</span>`
                  }
                  <div style="position:absolute;bottom:0;left:0;right:0;background:linear-gradient(transparent,rgba(0,0,0,0.85));padding:6px 4px 4px;">
                    <div style="font-family:'Teko',sans-serif;font-size:1.6vh;color:#ffd700;font-weight:700;text-align:center;letter-spacing:1px;text-shadow:0 1px 4px #000;">${evt.name}</div>
                    <div style="font-family:'Rajdhani',sans-serif;font-size:1.3vh;color:rgba(255,255,255,0.7);text-align:center;">
                      ATK ${evt.attack ?? '—'} · DEF ${evt.defense ?? '—'}
                    </div>
                  </div>
                  <div style="position:absolute;top:4px;left:6px;font-family:'Teko',sans-serif;font-size:2vh;color:rgba(255,215,0,0.25);font-weight:700;">${evt.num || ''}</div>
                  ${evt.overall ? `<div style="position:absolute;top:4px;right:6px;font-family:'Teko',sans-serif;font-size:2vh;color:#ffd700;font-weight:800;text-shadow:0 0 8px #b8860b;">${evt.overall}</div>` : ''}
                </div>
              </div>
            </div>
            ` : ''}
            <div class="tv-giant-score">
              <span class="team-abbr">TOM</span>
              <span>${sh}</span>
              <span class="dash">-</span>
              <span>${sa}</span>
              <span class="team-abbr">OPP</span>
            </div>
          </div>
          <div class="tv-right-column">
            <div class="tv-scorers-list">
              ${historyHtml}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
  overlay.classList.add('tv-show-phase1');
  setTimeout(() => {
    overlay.classList.remove('tv-show-phase1');
    overlay.classList.add('tv-show-phase2');
  }, 1500);
  setTimeout(() => {
    overlay.classList.add('tv-fade-out');
  }, 6200);
}

// ── ONLINE PvP (guest-side): lokální ekvivalent updateMarker() pro tým A -- POČÍTÁ SE
// VÝHRADNĚ z lokálně interpolovaných pozic (activeAwayPlayer()/ballPos/ballVel), nikdy
// nečeká na potvrzení od hosta přes síť. Zrcadlí hostovo 4-tlačítkové morfování 1:1, jen
// s prohozenými stranami (A útočí na -X, vlastní gólka +HX -- viz online-types.ts).
function updateGuestMarker(){
  const p = activeAwayPlayer();
  if(!p) return;

  // Client-side prediction (COSMETIC ONLY, viz guestSlidePredictT komentář výše): dokud
  // guestovo SLIDE tlačítko čeká na hostovo síťové potvrzení, posuneme VIZUÁLNĚ (ring,
  // šipka, model) guestovu vlastní postavu ve směru skluzu -- p.pos (logická pozice pro
  // budoucí lerp cíl v syncSide()) zůstává nedotčená, takže jakmile snapshot s hostovým
  // potvrzením dorazí, postava se sama přirozeně "srovná" na skutečnou síťovou pozici.
  let predOffX = 0, predOffZ = 0;
  const slideAge = time - guestSlidePredictT;
  if(slideAge >= 0 && slideAge < GUEST_SLIDE_PREDICT_DUR){
    const prog = 1 - (slideAge / GUEST_SLIDE_PREDICT_DUR);
    const dist = GUEST_SLIDE_PREDICT_DIST * (1 - prog*prog); // rychlý start, plynulé doběhnutí (ease-out)
    predOffX = guestSlidePredictDir.x * dist;
    predOffZ = guestSlidePredictDir.z * dist;
    if(p.mesh) p.mesh.position.set(p.pos.x + predOffX, 0, p.pos.z + predOffZ);
  }
  if(p._gT0){ const _k=1-(performance.now()-p._gT0)/450; if(_k<=0){ p._gT0=0; } else { const _e=_k*_k*(3-2*_k); predOffX+=p._gx*_e; predOffZ+=p._gz*_e; } }
  if(p._gT0 && p.mesh) p.mesh.position.set(p.pos.x + predOffX, 0, p.pos.z + predOffZ);
  const gx = p.pos.x + predOffX, gz = p.pos.z + predOffZ;

  ring.position.set(gx, 0.06, gz);
  arrow.position.set(gx, PLAY_H+2.4 + Math.sin(time*4)*0.25, gz);
  // 2026-09-23 (user request, "mírně zrychli i samotný žlutý kruh"): pulse frequency
  // nudged up alongside the sprint/dribble tweaks above (6 -> 7.5).
  const s=1+0.06*Math.sin(time*7.5);
  ring.scale.set(s,s,s);

  // Krátký lokální "kop" pulse -- OKAMŽITÁ vizuální odezva na stisk tlačítka (guestActionFxT
  // se nastaví synchronně v guestSendInput()), než dorazí síťové potvrzení od hosta.
  const fxAge = time - guestActionFxT;
  if(fxAge >= 0 && fxAge < 0.18 && p.mesh){
    const t = 1 - fxAge/0.18;
    const sc = 1 + 0.22*t;
    p.mesh.scale.set(sc, 1-0.14*t, sc);
  } else if(p.mesh && (p.mesh.scale.x!==1 || p.mesh.scale.y!==1)){
    p.mesh.scale.set(1,1,1);
  }

  const hasBall = guestHasBall();
  // GK RUSH kontext: hrozba u VLASTNÍ gólky týmu A (+HX strana) -- zrcadlí hostovo oppThreat
  const oppThreat = (!hasBall && ballPos.x > HX*0.34 && ballVel.x > -1.5);
  guestHelpMode = oppThreat ? 'gk' : 'def';
  if (hasBall) guestGkRunToggle = false;

  if(hasBall){
    btnZoneEl.classList.remove('def'); btnZoneEl.classList.add('atk');
    const _onOwnHalf = p.pos.x > 0; // A's own half = x>0 (mirrored from H)
    setLabel(elBtnShoot, _onOwnHalf ? L('match.hud.clear') : L('match.hud.shoot'));
    setLabel(elBtnThrough, L('match.hud.through'));
    setLabel(elBtnPass, L('match.hud.pass'));
    setLabel(elBtnSprint, 'SPRINT\n& SKILL');
    elBtnThrough.classList.remove('active-toggle');
  } else {
    btnZoneEl.classList.remove('atk'); btnZoneEl.classList.add('def');
    setLabel(elBtnShoot, L('match.hud.slide'));
    const gkLabel = (guestHelpMode==='gk') ? (guestGkRunToggle ? L('match.hud.gkBackLabel') : L('match.hud.gkRunLabel')) : L('match.hud.twoDefLabel');
    setLabel(elBtnThrough, gkLabel);
    setLabel(elBtnPass, L('match.hud.switchLabel'));
    setLabel(elBtnSprint, 'SPRINT\n& TACKLE');
    if (guestHelpMode==='gk' && guestGkRunToggle) elBtnThrough.classList.add('active-toggle');
    else elBtnThrough.classList.remove('active-toggle');
  }

  // nabíjecí lišta (shoot/pass power) -- stejný vizuál jako hostovo powerBar
  let barVal = -1;
  if(guestChargingType) barVal = clamp((time-guestChargeStart)/(guestChargingType==='shoot'?1.0:0.8), 0, 1);
  if(barVal>=0){
    powerBar.visible = true;
    powerBar.position.set(gx, PLAY_H+3.4, gz);
    powerBar.lookAt(camera.position.x, powerBar.position.y, camera.position.z);
    pbFill.scale.x = Math.max(0.001, barVal);
    pbFill.position.x = -(pbW/2)*(1-barVal);
    pbFill.material.color.setHSL((1-barVal)*0.33, 1, 0.5);
  } else {
    powerBar.visible = false;
  }
}

function applyOnlineGuestFrame(dt){
  // Průběžné odesílání pohybu/sprintu/help hostovi -- ~11×/s v pohybu, ~2×/s (keep-alive)
  // když guest úplně stojí, aby se šetřila mobilní data (diskrétní akce jako shoot/pass se
  // odesílají VŽDY okamžitě mimo tenhle interval, viz guestSendInput volané přímo z
  // touchBtn onRelease).
  guestInputAccum += dt;
  const idle = Math.hypot(input.x, input.y) < 0.05 && !input.sprint && !guestHelpHeld;
  if(guestInputAccum >= (idle ? GUEST_INPUT_IDLE_DT : GUEST_INPUT_DT)){
    guestInputAccum = 0;
    guestSendInput(null);
  }
  const snap = onlineGuestSnapshot;
  // Zrcadlíme držení míče z posledního přijatého snapshotu (viz PvpSnapshot.poss) --
  // umožňuje guestSendInput()'s guestHasBall() rozlišit SHOOT vs. SLIDE stejně jako
  // hostovo userHasBall() rozlišuje SHOOT vs. SLIDE pro tým H (viz touchBtn('btnShoot')).
  if(snap) possTeam = snap.poss;
  if(!snap){ renderer.render(scene,camera); return; }

  // ── Gólová/výkopová netrottlovaná synchronizace (viz PvpSnapshot.event) ──
  // Host během celé 6.5s oslavy (freeze>0) běžné throttled snapshoty neposílá (viz jeho
  // frame()'s early return) -- tyhle DVA mimořádné snapshoty (odeslané OKAMŽITĚ, mimo
  // throttle, viz scoreGoal()/endGoalSequence()) jsou jediná informace, kterou guest o
  // gólu dostane, dokud se sync neobnoví.
  if(snap.seq !== lastAppliedSnapSeq){
    lastAppliedSnapSeq = snap.seq;
    if(snap.event === 'goal'){
      // 2026-08-28: místo krátkého 2s toastu teď guest rovnou spustí STEJNÝ 5s filmový
      // replay jako host (viz startInstantReplay níže) -- guest si průběžně nahrává
      // vlastní buffer (viz captureReplayFrame() na konci téhle funkce), takže má co
      // přehrávat, a řízení kamer/konce se řídí tím, kdo skóroval (viz PvpReplayState).
      guestGoalToastUntil = -1;
      try{ startInstantReplay(snap.team === 'A' ? 'A' : 'H'); }catch(e){}
    } else if(snap.event === 'kickoff'){
      guestHardSyncNext = true;           // příští aplikace pozic = OKAMŽITÝ snap, ne plynulé sklouznutí přes celé hřiště
      guestGoalToastUntil = -1;
      try{ hideMatchStatsOverlay(); }catch(e){}   // kryje i "poločas pokračuje" -- host posílá 'kickoff' i po resumeFromHalfTime()
    } else if(snap.event === 'halftime' || snap.event === 'fulltime'){
      // Guest sám nemá scorersHistory/žádné staty (nikdy lokálně nesbírá) -- host mu je
      // pošle přímo v tomhle mimořádném snapshotu (viz statsPayload/scorers níže).
      try{
        renderMatchStatsOverlay(snap.event, {
          scoreH: snap.score ? snap.score.home : undefined,
          scoreA: snap.score ? snap.score.away : undefined,
          stats: snap.statsPayload,
          scorersOverride: snap.scorers,
        });
      }catch(e){}
    }
  }
  const hardSync = guestHardSyncNext;
  guestHardSyncNext = false;
  const k = hardSync ? 1 : (1 - Math.exp(-Math.min(0.1,dt)*10));

  // Latency/Jitter Compensation: `dtSinceArrival` = kolik reálného (herního) času uplynulo
  // od chvíle, kdy dorazil TENHLE snapshot -- ne od minulého vykresleného snímku. Použije se
  // k jemné extrapolaci (dead reckoning) míče/hráčů podle jejich poslední známé rychlosti
  // (odhadnuté ze dvou posledních snapshotů, viz applyRemoteSnapshot), takže i když další
  // paket dorazí o kus později (zakolísání sítě mezi různými Wi-Fi/internetovými trasami),
  // panáčci/míč mezitím plynule pokračují ve svém pohybu, místo aby "zamrzli" a pak najednou
  // poskočili na novou pozici. Extrapolace je schválně tvrdě omezená (max ~0.35s dopředu,
  // rychlost capnutá) -- jde jen o vyhlazení krátkých mezer, ne o predikci fyziky.
  const dtSinceArrival = hardSync ? 0 : Math.min(0.35, Math.max(0, time - onlineSnapArrivalTime));
  const prevBall = onlinePrevSnapshot && onlinePrevSnapshot.ball;

  const targetBY = Math.max(BALL_R, (snap.ball && snap.ball.y) || BALL_R);
  if(snap.ball){
    let exBX = snap.ball.x, exBZ = snap.ball.z;
    if(prevBall && onlineSnapNetDt > 0.01){
      const vx = clamp((snap.ball.x - prevBall.x) / onlineSnapNetDt, -35, 35);
      const vz = clamp((snap.ball.z - prevBall.z) / onlineSnapNetDt, -35, 35);
      exBX += vx * dtSinceArrival;
      exBZ += vz * dtSinceArrival;
    }
    ballPos.x = THREE.MathUtils.lerp(ballPos.x, exBX, k);
    ballPos.z = THREE.MathUtils.lerp(ballPos.z, exBZ, k);
  }
  ballPos.y = THREE.MathUtils.lerp(ballPos.y, targetBY, k);
  ball.position.copy(ballPos);

  function syncSide(arr, snapArr, prevArr){
    if(!arr || !snapArr) return;
    for(let i=0;i<arr.length;i++){
      const p = arr[i], t = snapArr[i];
      if(!p || !t || !p.mesh) continue;
      let tx = t.x, tz = t.z;
      const pt = prevArr && prevArr[i];
      if(pt && onlineSnapNetDt > 0.01){
        const vx = clamp((t.x - pt.x) / onlineSnapNetDt, -18, 18);
        const vz = clamp((t.z - pt.z) / onlineSnapNetDt, -18, 18);
        tx += vx * dtSinceArrival;
        tz += vz * dtSinceArrival;
      }
      const prevX = p.pos.x, prevZ = p.pos.z;
      p.pos.x = THREE.MathUtils.lerp(p.pos.x, tx, k);
      p.pos.z = THREE.MathUtils.lerp(p.pos.z, tz, k);
      // 2026-11-27: rychlost pro animace = vyhlazená rychlost ze snapshotů (ne hrubý rozdíl pozic za snímek,
      // který kolísal a přepínal klipy běh/idle -> sekání, špatné animace u kamaráda online)
      let _tvx = (p.pos.x - prevX) / Math.max(dt, 0.0001), _tvz = (p.pos.z - prevZ) / Math.max(dt, 0.0001);
      if(pt && onlineSnapNetDt > 0.01){ _tvx = clamp((t.x - pt.x) / onlineSnapNetDt, -9, 9); _tvz = clamp((t.z - pt.z) / onlineSnapNetDt, -9, 9); }
      if(hardSync){ p.vel.x = 0; p.vel.z = 0; }
      else { const _kv = 1 - Math.exp(-Math.min(0.1,dt)*7); p.vel.x += (_tvx - p.vel.x) * _kv; p.vel.z += (_tvz - p.vel.z) * _kv; if(Math.hypot(p.vel.x,p.vel.z) < 0.25){ p.vel.x *= 0.5; p.vel.z *= 0.5; } }
      let dr = (t.ry||0) - p.mesh.rotation.y;
      dr = Math.atan2(Math.sin(dr), Math.cos(dr));
      p.mesh.rotation.y += dr * k;
      p.mesh.position.set(p.pos.x, 0, p.pos.z);
      p.mesh.visible = true;
      p.face.set(Math.sin(p.mesh.rotation.y), 0, Math.cos(p.mesh.rotation.y));
      // SKLUZ (2026-08-28): synchronizuj i vizuální animaci skluzu, ne jen pozici -- `t.sl`
      // je hostovo `p.slideT` v okamžiku odeslání snapshotu. Když je vyšší než náš aktuální
      // (lokálně dobíhající) čas, právě začal nový skluz -- převezmi ho rovnou; jinak nech
      // lokálně plynule doběhnout (stejná dead-reckoning filozofie jako pozice výše), ať
      // animace mezi ~15Hz pakety "neskáče" jen na diskrétní snímky.
      if(typeof t.sl === 'number'){
        if(t.sl > p.slideT) p.slideT = t.sl;
        else if(p.slideT > 0) p.slideT = Math.max(0, p.slideT - dt);
      }
    }
  }
  syncSide(homePlayers, snap.home, onlinePrevSnapshot && onlinePrevSnapshot.home);
  syncSide(awayPlayers, snap.away, onlinePrevSnapshot && onlinePrevSnapshot.away);

  if(snap.score){
    scoreH = snap.score.home; scoreA = snap.score.away;
    if(elScoreH) elScoreH.textContent = String(scoreH);
    if(elScoreA) elScoreA.textContent = String(scoreA);
  }
  if(elClock && snap.clockLabel) elClock.textContent = snap.clockLabel;

  // Během gólového toastu (viz výše) nech HUD/aktivního hráče "zamrzlý" spolu s hřištěm --
  // nemá smysl přepínat tlačítka podle pozice, která se stejně 2s nehýbe.
  if(time >= guestGoalToastUntil){
    try{ updateGuestMarker(); }catch(e){}
  }
  try{ updatePlayerAnimations(dt); }catch(e){}
  try{ updateCamera(dt); }catch(e){}
  try{ updateNameTags(); }catch(e){}
  // ONLINE PvP (gólový 3D replay): guest si musí nahrávat VLASTNÍ posledních 5s
  // (z vlastních lokálně interpolovaných pozic výše), stejně jako host, aby měl co
  // přehrát, až přijde 'goal' událost (viz výše) -- viz captureReplayFrame().
  try{ captureReplayFrame(); }catch(e){}
  renderer.render(scene,camera);
}

// ============================================================
//  PHYSICS
// ============================================================
const GRAV=22, REST=0.55, GROUND_FRIC=0.86, AIR_DRAG=0.008;
function updatePlayersPhysics(dt){
  for(const p of players){
    if(p.kickCd>0) p.kickCd-=dt;
    if(p._slideCd>0) p._slideCd-=dt;
    
    // Apply skill boost
    let speedMult = 1.0;
    if(p._skillBoostT > 0){
      p._skillBoostT -= dt;
      speedMult = 1.3;
    }

    if(p.jostleStun>0){ p.jostleStun-=dt; p.vel.x*=0.82; p.vel.z*=0.82; }
    if(p.skillT>0 && p.isExecutingSkill && p._skillDir){
      const _d=p._skillDir, _t=clamp(1-p.skillT/(p._skillDur||0.65),0,1);
      const [_vf,_vs]=skillRootMotion(p.activeSkillId,_t);
      p.vel.x=_d.x*_vf + (-_d.z)*_vs; p.vel.z=_d.z*_vf + _d.x*_vs;
      speedMult=1.0;
    }
    if(_koFrozen(p)){ p.vel.set(0,0,0); }
    p.pos.x += p.vel.x*dt*speedMult;
    p.pos.z += p.vel.z*dt*speedMult;
    // bounds (stay on/near pitch)
    p.pos.x = clamp(p.pos.x, -HX-3, HX+3);
    p.pos.z = clamp(p.pos.z, -HZ-3, HZ+3);
    // KICK-OFF: the defending team may not cross halfway or enter the centre circle
    if(isKickOff && p.team!==kickOffTeam && !p.isGK){
      if(p.team==='H') p.pos.x = Math.min(p.pos.x, -1.0);   // stay in own half
      else             p.pos.x = Math.max(p.pos.x,  1.0);
      const d=Math.hypot(p.pos.x,p.pos.z);                  // push outside the centre circle
      if(d < CIRCLE_R+0.6){ const a=Math.atan2(p.pos.z,p.pos.x), r=CIRCLE_R+0.6;
        p.pos.x=Math.cos(a)*r; p.pos.z=Math.sin(a)*r;
        if(p.team==='H') p.pos.x = Math.min(p.pos.x, -1.0); else p.pos.x = Math.max(p.pos.x, 1.0);
      }
    }
    // KICK-OFF: i výkopový tým (kromě výkopníka u míče) musí být celý na své polovině — jako ve FC Mobile
    if(isKickOff && p.team===kickOffTeam && !p.isGK && p!==(kickOffTeam==='H'?homeChaser:awayChaser)){
      if(p.team==='H') p.pos.x = Math.min(p.pos.x, -0.8);
      else             p.pos.x = Math.max(p.pos.x,  0.8);
    }
    // goalkeepers are locked inside their own box AND always in front of the goal line
    if(p.isGK){
      const ownX = p.team==='H' ? -HX : HX;
      const diving = p.diveT>0;
      const front = diving ? 0.2 : 0.5;          // stay >=0.5m in front normally
      if(p.team==='H') p.pos.x = clamp(p.pos.x, ownX+front, ownX+BOX_D-1);
      else             p.pos.x = clamp(p.pos.x, ownX-BOX_D+1, ownX-front);
      p.pos.z = clamp(p.pos.z, -BOX_W/2+1, BOX_W/2-1);
    }
    // Trénink "Trojúhelníkové přihrávky": hráč (s míčem i bez něj) je "přišpendlený" ve
    // své malé zóně kolem domovského rohu — nesmí se volně pohybovat po hřišti ani sólově
    // obejít trojúhelník s míčem. Jediná cesta k dalšímu rohu je přihrávka (tlačítko PASS).
    if(IS_TRAINING_TRIANGLE && p._triHome){
      const dx=p.pos.x-p._triHome.x, dz=p.pos.z-p._triHome.z;
      const d=Math.hypot(dx,dz);
      if(d>_triPinRadius){
        const k=_triPinRadius/d;
        p.pos.x=p._triHome.x+dx*k; p.pos.z=p._triHome.z+dz*k;
        p.vel.x*=0.2; p.vel.z*=0.2;
      }
    }
    // apply to mesh
    p.mesh.position.set(p.pos.x, 0, p.pos.z);
    p.mesh.visible = true; // Zajistit viditelnost modelu
    // Rotace: atan2(face.x, face.z) → model čelem k +Z ve výchozím stavu
    // animatePlayer toto přepíše tak jako tak, ale shoda zabrání blikání
    // (v2026-11-23: už jen první frame — dál se natáčí plynule v animatePlayer)
    if(p._yawInit===undefined) p.mesh.rotation.y = Math.atan2(p.face.x, p.face.z);
  }
}

// STANDING TACKLE poke + SLIDING TACKLE collisions, and recovery timers
function updateTackles(dt){
  for(const p of players){
    // standing tackle: leg-out window with a small collision box in front
    if(p.pokeT>0){
      p.pokeT-=dt;
      const _pElapsed = ((p._pokeImpact||0.1) + 0.22) - p.pokeT;
      if(!p.pokeDone && _pElapsed >= (p._pokeImpact||0.1) - 0.08){
        const px=p.pos.x+p.face.x*1.25, pz=p.pos.z+p.face.z*1.25;
        if(ballPos.y<1.3 && dist2(px,pz,ballPos.x,ballPos.z) < 1.15*1.15){
          if(!controller || controller.team!==p.team){          // poke a contested/loose ball away
            ballVel.set(p.face.x*8+(Math.random()-.5)*3, 0.5, p.face.z*8+(Math.random()-.5)*3);
            controller=null; ballPossessionCd=0.3; lastTouchTeam=p.team; lastShot=null;
            p.pokeDone=true;
          }
        }
      }
    }
    // sliding tackle: lineární deceleration — rychlost klesá od slideSp k 0, max ~2–2.7 m
    if(p.slideT>0){
      p.slideT-=dt;
      const slideSp = p._slideSp || 8.0;
      const dur = p._slideDur || 0.6;
      // Lineární brzdění: progress jde od 1 → 0 během sklzu (tření = žádné nadzvukové klouzání)
      const progress = Math.max(0, p.slideT / dur);
      const currentSp = slideSp * progress;
      p.vel.x=p.slideDir.x*currentSp; p.vel.z=p.slideDir.z*currentSp;
      if(!p.slideHit){
        const sx=p.pos.x+p.slideDir.x*1.5, sz=p.pos.z+p.slideDir.z*1.5;
        if(ballPos.y<1.5 && dist2(sx,sz,ballPos.x,ballPos.z) < 1.5*1.5){
          // clearSp také normalizovaný — obranu z PDF nelze přímo násobit
          const clearSp = clamp(16 * clamp(statDefenseScale(p.defense, p.team), 0.85, 1.15), 12, 20);
          ballVel.set(p.slideDir.x*clearSp, 4.5, p.slideDir.z*clearSp);
          controller=null; ballPossessionCd=0.4; lastTouchTeam=p.team; lastShot=null;
          p.slideHit=true;
        }
      }
      if(p.slideT<=0){
        p.getUpT = p.slideHit ? 0.4 : 0.8;
        if (p.anim) p.anim.playAction('standingUp', { duration: p.getUpT, hold: true });
        p.vel.set(0,0,0);
        // FOUL: slide missed the ball but caught an opponent (the man) -> referee
        if(!p.slideHit && !p.isGK){
          const opp = p.team==='H'?awayPlayers:homePlayers;
          let v=null, bd=1.9*1.9;
          for(const o of opp){ if(o.isGK) continue; const d=dist2(o.pos.x,o.pos.z,p.pos.x,p.pos.z); if(d<bd){bd=d;v=o;} }
          if(v && Math.random()<0.8) startFoul(p, v);
        }
      }
    } else if(p.getUpT>0){
      p.getUpT-=dt;
      p.vel.x*=0.6; p.vel.z*=0.6;
    }
  }
}

// player-player physical collision: nobody walks through anyone (capsule-ish, body radius)
function resolveCollisions(){
  const MIN=PLAY_R*1.75, MIN2=MIN*MIN;
  for(let i=0;i<players.length;i++){
    const a=players[i];
    for(let j=i+1;j<players.length;j++){
      const b=players[j];
      let dx=b.pos.x-a.pos.x, dz=b.pos.z-a.pos.z;
      const d2=dx*dx+dz*dz;
      if(d2<MIN2 && d2>1e-4){
        const d=Math.sqrt(d2), push=(MIN-d)*0.5;
        dx/=d; dz/=d;
        // a sliding/stunned player shoves more than it gives
        const aw = (a.slideT>0)?0.1:(a.jostleStun>0?0.7:0.5);
        const bw = (b.slideT>0)?0.1:(b.jostleStun>0?0.7:0.5);
        a.pos.x-=dx*push*2*aw; a.pos.z-=dz*push*2*aw;
        b.pos.x+=dx*push*2*bw; b.pos.z+=dz*push*2*bw;
      }
    }
  }
}

function updateBall(dt){
  // jemné navádění přízemní přihrávky na (běžícího) příjemce
  if(passTarget && !controller && ballPos.y<0.6 && ballVel.y<1 && passTarget.team===lastTouchTeam){
    const sp=Math.hypot(ballVel.x,ballVel.z);
    if(sp>6){
      const tx=passTarget.pos.x+passTarget.vel.x*0.25, tz=passTarget.pos.z+passTarget.vel.z*0.25;
      const dx=tx-ballPos.x, dz=tz-ballPos.z, d=Math.hypot(dx,dz)||1;
      const cosA=(ballVel.x*dx+ballVel.z*dz)/(sp*d);
      if(d>1.2 && cosA>0.64){ const k=Math.min(1,dt*3.5); const nx=ballVel.x/sp*(1-k)+dx/d*k, nz=ballVel.z/sp*(1-k)+dz/d*k; const nl=Math.hypot(nx,nz)||1; ballVel.x=nx/nl*sp; ballVel.z=nz/nl*sp; }
    }
  }
  if(ballPossessionCd>0) ballPossessionCd-=dt;
  if(throwInCooldown>0) throwInCooldown-=dt; // snižuj cooldown každý frame

  // GOAL KICK LOCK: soupeř nesmí do vápna, dokud odkopávající tým míč nezíská znovu
  // (viz awardGoalKick). Kontinuálně vystrkuj kohokoliv ze zamčeného týmu, kdo by se
  // do vápna přiblížil (i uživatelem ovládaného hráče), a bezpečnostní timeout ho
  // uvolní i kdyby náhodou nikdo míč nesebral.
  if(goalKickLockActive){
    goalKickLockT -= dt;
    const sideX = goalKickLockTeam==='H' ? -HX : HX;
    const dir = goalKickLockTeam==='H' ? 1 : -1;
    const opp = goalKickLockTeam==='H' ? awayPlayers : homePlayers;
    for(const o of opp){
      if(Math.abs(o.pos.x - sideX) < BOX_D+1 && Math.abs(o.pos.z) < BOX_W/2+1){
        o.pos.x = sideX + dir*(BOX_D+1.5);
        if(o.mesh) o.mesh.position.x = o.pos.x;
        o.vel.x = 0;
      }
    }
    if(goalKickLockT<=0) goalKickLockActive=false;
  }

  // MASIVNÍ ZPOMALENÍ: Zpomal celkovou rychlost míče o 30 %
  const globalSlowdown = 0.7;
  
  // kick-off ends once the ball is dribbled clear of centre or struck
  if(isKickOff){
    if(ballPos.x*ballPos.x + ballPos.z*ballPos.z > 81 ||
       (ballVel.x*ballVel.x + ballVel.z*ballVel.z) > 36) endKickOff();
  }

  // possession capture
  if(ballPossessionCd<=0 && !aiCornerPending){
    let cand=null,cd=1e9;
    for(const p of players){
      if(p.kickCd>0 || p.slideT>0 || p.getUpT>0 || p.jostleStun>0) continue;
      if(goalKickLockActive && p.team!==goalKickLockTeam) continue; // vápno je zamčené, soupeř míč sebrat nemůže
      const d=dist2(p.pos.x,p.pos.z,ballPos.x,ballPos.z);
      if(d<cd){cd=d;cand=p;}
    }
    // Magnetický příjemce: passTarget má rozšířený rádius zachycení 3.5m
    const captureR = 2.0*2.0;
    const magnetR = 3.5*3.5;
    if(passTarget && !passTarget.kickCd && !passTarget.slideT && !passTarget.getUpT){
      const ptd = dist2(passTarget.pos.x,passTarget.pos.z,ballPos.x,ballPos.z);
      if(ptd < magnetR && ballPos.y < 1.2){
        controller = passTarget; lastTouchTeam = passTarget.team;
        // 2026-11-23: lobbed/high ball -> chest control clip (Mixamo Receive)
        try{ if(ballPos.y>0.5 && !passTarget.isGK && passTarget.anim) passTarget.anim.playAction('receiveChest',{timeScale:1.3}); }catch(e){}
        ballGravScale=1; ballCurve=0; lastShot=null;
        if(pendingPassTeam===passTarget.team){ if(passTarget.team==='H') passesH++; else passesA++; if(_lastPasser && _lastPasser.team===passTarget.team && _lastPasser!==passTarget){ pst(_lastPasser).ps++; _assistCand={p:_lastPasser,t:time}; } }
        pendingPassTeam=null;
        passTarget = null;
        cand = null; // zrušit obecnou logiku níže
      }
    }
    if(cand && cd<captureR && ballPos.y<1.0){
      // while a carrier shields the ball, an OPPONENT can't just grab it — that's a duel
      const wouldSteal = controller && cand.team!==controller.team;
      if(!wouldSteal){
        controller=cand; lastTouchTeam=cand.team;
        ballGravScale=1; ballCurve=0; lastShot=null;
        if(passTarget && pendingPassTeam===cand.team){ if(cand.team==='H') passesH++; else passesA++; if(_lastPasser && _lastPasser.team===cand.team && _lastPasser!==cand){ pst(_lastPasser).ps++; _assistCand={p:_lastPasser,t:time}; } }
        pendingPassTeam=null;
        passTarget = null; // přihrávka doručena
        // Brankář si míč vzal zpátky z odkopu -> vápno je zase volné pro oba týmy
        if(goalKickLockActive && cand.team===goalKickLockTeam){
          goalKickLockActive=false;
          if(cand.isGK) cand.gkHoldT = 1.6;
        }
      }
    } else if(controller){
      // lost control if drifted away
      if(dist2(controller.pos.x,controller.pos.z,ballPos.x,ballPos.z)>3.2*3.2) controller=null;
    }
  }

  if(controller){
    const c=controller;
    // Míč PŘED hráčem — 0.8m při sprintu, 1.1m normálně, GK drží v rukou
    const holding = c.isGK && c.gkHoldT>0;
    const isSprinting = (input.sprint || keys['ShiftLeft'] || keys['ShiftRight']);
    // 2026-09-23 (user request): push the ball a little further out in front of the
    // dribbler — the ball was reading as clipping through the feet/boots — without
    // touching the GK's held-ball distance.
    const DRIBBLE_FORWARD_EXTRA = 0.18;
    // 2026-11-27 (user request): při sprintu si hráč míč pobídne trochu před sebe a znovu ho dobíhá (puls ~2 Hz),
    // takže je vidět, že si míč tahá; při klusu zůstává blízko nohy. Přechod je plynulý (_sprB 0..1).
    const _spd = Math.hypot(c.vel.x, c.vel.z);
    const _wantSpr = (!holding && (c.sprinting || isSprinting) && _spd > 4) ? 1 : 0;
    if (c._sprB === undefined) c._sprB = 0;
    c._sprB += (_wantSpr - c._sprB) * Math.min(1, dt * 7);
    const _touch = Math.sin(time * Math.PI * 2 * 1.9);
    const _sprReach = 1.75 + 0.5 * _touch;
    const _baseReach = 1.3 + DRIBBLE_FORWARD_EXTRA;
    const reach = holding ? 1.0 : _baseReach + (_sprReach - _baseReach) * c._sprB;
    let tx=c.pos.x + c.face.x*reach;
    let tz=c.pos.z + c.face.z*reach;
    let ty=holding ? 1.5 : BALL_R;
    // 2026-11-25: brankář drží míč OPRAVDU v rukou (střed mezi dlaněmi, ve výšce hrudi), ne u kolen
    if(holding){ const hm=_gkHandMid(c); if(hm){ tx=hm.x; tz=hm.z; ty=hm.y; } }
    // BEZPEČNOSTNÍ CLAMP: míč při driblinku nesmí překročit brankovou čáru
    // (zabraňuje falešným gólům při sprintu podél lajny)
    tx = clamp(tx, -HX+0.05, HX-0.05);
    tz = clamp(tz, -HZ+0.05, HZ-0.05);
    // Velmi rychlý lerp — míč okamžitě sleduje hráče
    ballPos.x += (tx-ballPos.x)*Math.min(1,dt*30*globalSlowdown);
    ballPos.z += (tz-ballPos.z)*Math.min(1,dt*30*globalSlowdown);
    ballPos.y += (ty-ballPos.y)*Math.min(1,dt*30*globalSlowdown);
    ballVel.copy(c.vel);
    possTeam=c.team;
  } else {
    // free physics
    ballVel.y -= GRAV*ballGravScale*dt*globalSlowdown;
    // finesse curl: accelerate perpendicular to horizontal travel
    if(ballCurve!==0 && ballPos.y>BALL_R+0.05){
      const vx=ballVel.x, vz=ballVel.z, l=Math.hypot(vx,vz)||1;
      ballVel.x += (-vz/l)*ballCurve*dt*globalSlowdown;
      ballVel.z += ( vx/l)*ballCurve*dt*globalSlowdown;
    }
    ballPos.x += ballVel.x*dt*globalSlowdown;
    ballPos.y += ballVel.y*dt*globalSlowdown;
    ballPos.z += ballVel.z*dt*globalSlowdown;
    // ground contact
    if(ballPos.y < BALL_R){
      ballPos.y=BALL_R;
      if(ballVel.y<0) ballVel.y = -ballVel.y*REST;
      if(Math.abs(ballVel.y)<0.7) ballVel.y=0;
      // rolling friction (gentle, time-based ~0.75/s) so passes & shots travel properly
      const k=Math.exp(-0.78*dt*globalSlowdown);
      ballVel.x*=k; ballVel.z*=k;
      if(ballVel.y===0){ ballGravScale=1; ballCurve=0; }  // settle clears shot modifiers
    } else {
      ballVel.x *= (1-AIR_DRAG*globalSlowdown);
      ballVel.z *= (1-AIR_DRAG*globalSlowdown);
    }
    if(Math.abs(ballVel.x)<0.04) ballVel.x=0;
    if(Math.abs(ballVel.z)<0.04) ballVel.z=0;
    possTeam = lastTouchTeam;
  }

  gkSaveSystem(dt);
  handleBallBoundaries();

  // mesh + spin
  ball.position.copy(ballPos);
  const sp=Math.hypot(ballVel.x,ballVel.z);
  if(sp>0.1){
    const axis=_v1.set(-ballVel.z,0,ballVel.x).normalize();
    ball.rotateOnWorldAxis(axis, sp*dt*globalSlowdown/BALL_R);
  }
  ballShadow.position.set(ballPos.x,0.02,ballPos.z);
  const sc=clamp(1.3 - ballPos.y*0.18, 0.5, 1.3);
  ballShadow.scale.set(sc,sc,sc);
  ballShadow.material.opacity = clamp(0.35 - ballPos.y*0.04, 0.06, 0.35);
}

let _gbPrevX=0,_gbPrevY=0,_gbPrevZ=0,_gbPrevOk=false;
function handleBallBoundaries(){
  // PENALTY ROZSTŘEL: gólová/kolizní logika během rozstřelu běží VÝHRADNĚ v
  // dedikovaném bloku "C) Fyzikální detekce" (updatePenaltyShootout / render-loop),
  // který používá zvětšené PEN_GMZ/PEN_GOAL_H. Musíme skončit HNED na začátku téhle
  // funkce – jinak by níže spuštěné STARÉ regulační kolize (tyče/břevno na malé
  // GMZ/GOAL_H) fungovaly jako neviditelné zdi UVNITŘ zvětšené penaltové brány a
  // blokovaly/deformovaly by i rohové střely, které jsou vizuálně jasný gól.
  if(isPenaltyShootout){
    // BUG (nalezeno 2026-08-26): tohle dřív VŽDY okamžitě (na 1. snímku letu
    // míče, bez JAKÉKOLIV kontroly polohy míče nebo brankáře) zavolalo
    // _recordPenResult(...,false,false) = "Chyceno" -- naprosto odpojené od
    // reálné 3D kolize. Výsledek byl "rozhodnut" dřív, než míč vůbec doletěl
    // k brankáři, takže míč pak dál fyzicky letěl (beze změny rychlosti/
    // pozice) klidně skrz gólmana až do sítě, zatímco UI už dávno hlásilo
    // Chyceno. Skutečnou (jedinou) autoritou pro gól/zákrok/minutí je blok
    // "C) Fyzikální detekce" v render-loop (viz updatePenaltyShootout),
    // který dělá opravdovou Box3 kolizi s brankářem. Tady se nesmí nic
    // rozhodovat automaticky.
    return;
  }
  // posts collision (4 posts)
  const posts=[[HX,GMZ],[HX,-GMZ],[-HX,GMZ],[-HX,-GMZ]];
  for(const [px,pz] of posts){
    const dx=ballPos.x-px, dz=ballPos.z-pz;
    const rr=(BALL_R+POST_R);
    if(dx*dx+dz*dz < rr*rr && ballPos.y < GOAL_H){
      const d=Math.hypot(dx,dz)||0.001;
      const nx=dx/d, nz=dz/d;
      const vn=ballVel.x*nx+ballVel.z*nz;
      if(vn<0){ ballVel.x-=1.7*vn*nx; ballVel.z-=1.7*vn*nz; }
      ballPos.x=px+nx*rr; ballPos.z=pz+nz*rr;
    }
  }
  // břevno: válec podél osy z – odraz shora, zdola i zevnitř, jako v realitě
  for(const gx of [HX,-HX]){
    if(Math.abs(ballPos.z)<GMZ){
      const dx=ballPos.x-gx, dy=ballPos.y-GOAL_H, rr=BALL_R+POST_R, d=Math.hypot(dx,dy);
      if(d<rr && d>1e-4){
        const nx=dx/d, ny=dy/d, vn=ballVel.x*nx+ballVel.y*ny;
        if(vn<0){ ballVel.x-=1.7*vn*nx; ballVel.y-=1.7*vn*ny; }
        ballPos.x=gx+nx*rr; ballPos.y=GOAL_H+ny*rr;
      }
    }
  }

  // ── GOAL CHECK ─────────────────────────────────────────────────────────────
  // Podmínky pro platný gól (všechny musí platit naráz):
  //   1. Míč je volný (controller === null) — hráč nemůže "dojít" do brány s míčem u nohy
  //   2. Míč překročil přesně brankovou čáru (x > HX resp. x < -HX)
  //   3. Míč je STRIKTNĚ mezi tyčemi: |z| < GMZ (=3.66 m, polovina šířky brány 7.32 m)
  //   4. Míč je pod břevnem: y < GOAL_H (=2.44 m)
  // Jakékoliv jiné překročení brankové čáry = roh nebo odkop, NIKDY gól!
  // 2026-10-03: gól se posuzuje podle bodu, kde míč PŘEKROČIL brankovou čáru (interpolace
  // z minulého snímku), ne podle pozice po celém kroku. Na mobilu (nižší FPS = větší krok)
  // tak míč, který přejel čáru MIMO bránu, už nikdy nemůže skončit jako gól.
  const _pX=_gbPrevX, _pY=_gbPrevY, _pZ=_gbPrevZ, _pOk=_gbPrevOk;
  _gbPrevX=ballPos.x; _gbPrevY=ballPos.y; _gbPrevZ=ballPos.z; _gbPrevOk=true;
  for(const sgn of [1,-1]){
    const gxl = sgn*HX;
    if(sgn*ballPos.x <= HX) continue;
    let cz=ballPos.z, cy=ballPos.y;
    const _crossed = _pOk && sgn*_pX <= HX;   // gól jen když míč v minulém snímku byl na hřišti (žádný gól z teleportu za čáru)
    if(_crossed && Math.abs(ballPos.x-_pX) < 30){
      const t = clamp((gxl-_pX)/((ballPos.x-_pX)||0.0001), 0, 1);
      cz = _pZ + (ballPos.z-_pZ)*t;
      cy = _pY + (ballPos.y-_pY)*t;
    }
    const inMouth = Math.abs(cz) < GMZ - POST_R - BALL_R*0.6 && cy < GOAL_H - BALL_R*0.6 && Math.abs(ballPos.z) < GMZ;
    if(inMouth){
      if(_crossed && freeze<=0 && !controller){ scoreGoal(sgn>0?'H':'A'); return; }
      if(sgn*ballPos.x > HX+GOAL_D){ ballPos.x=sgn*(HX+GOAL_D); ballVel.x=-sgn*Math.abs(ballVel.x)*0.3; }
    } else { endLineOut(sgn); return; }
  }
  // touchlines -> throw-in (blokováno 1.5s po předchozím vhazování)
  if(throwInCooldown<=0){
    if(ballPos.z > HZ){ startThrowIn(1); return; }
    if(ballPos.z < -HZ){ startThrowIn(-1); return; }
  }
}

// ============================================================
//  GOALKEEPER SHOT-SAVING (stat-based)
// ============================================================
function gkSaveSystem(dt){
  if(isPenaltyShootout) return; // penalty rozstřel má vlastní kolizní logiku (blok C)
  if(IS_TRAINING_TRIANGLE) return; // Trojúhelníkové přihrávky nemají soupeře/brankáře
  if(!lastShot || controller) return;
  const gx = lastShot.goalX;
  const defGK = lastShot.team==='H' ? awayPlayers[0] : homePlayers[0];
  const dxLine = gx - ballPos.x;
  const movingToGoal = (gx>0 ? ballVel.x>1 : ballVel.x<-1);

  // ---- evaluate once, when the shot enters the danger zone ----
  if(!lastShot.evaluated && movingToGoal && Math.abs(dxLine) < 22){
    const tx = dxLine / ballVel.x;                 // time to reach goal line
    if(tx>0 && tx<0.62){   // brankář reaguje až těsně před dopadem míče (ne předem)
      // Brankář vidí jen aktuální směr míče (lineární odhad) – zakroucená střela se po jeho rozhodnutí ještě stočí
      // (kolmé zrychlení ballCurve), takže „jde tam, kam to vypadá“, a míč skončí jinde.
      const _hl = Math.hypot(ballVel.x, ballVel.z) || 1;
      const curveShift = ballCurve!==0 ? 0.5*(ballVel.x/_hl)*ballCurve*tx*tx : 0;
      const seenZ = ballPos.z + ballVel.z*tx + curveShift*0.35;   // zkušený brankář tuší malou část oblouku
      const predZ = ballPos.z + ballVel.z*tx + curveShift;                 // kde míč OPRAVDU skončí
      const predY = Math.max(BALL_R, ballPos.y + ballVel.y*tx - 0.5*GRAV*ballGravScale*tx*tx);
      lastShot.evaluated = true;
      lastShot.predZ = predZ; lastShot.predY = predY;

      if(Math.abs(predZ) > GMZ+0.7 || predY > GOAL_H+0.4){ lastShot.outcome='off'; return; }

      const speed   = Math.hypot(ballVel.x, ballVel.z);
      // HITBOX +40 %: brankář dosáhne dál (2.4 + 10.1*tx místo 1.7 + 7.2*tx)
      // menší kolizní tělo: dosah −12 % (−20 % u vysokých střel, které chytá ve výskoku)
      const reach   = (2.4 + 10.1*Math.max(tx,0.5)) * (predY > 1.7 ? 0.8 : 0.88) * (lastShot.type==='freekick' ? 1.0 : 1.07);   // lepší brankáři (mimo přímé kopy)
      const dz      = Math.abs(seenZ - defGK.pos.z);
      const cornerF = clamp(Math.abs(predZ)/GMZ, 0, 1);   // 0 centre … 1 corner

      // ── MAGNETICKÁ ASISTENCE: brankář se okamžitě přisune k dráze míče ─────
      // Snap 15–30 % cesty k predZ podle vzdálenosti od středu
      const snapRatio = clamp(1.0 - dz / (GMZ * 2.5), 0.04, 0.12);
      const snapTargetZ = clamp(seenZ, -GMZ - 0.5, GMZ + 0.5);
      defGK.pos.z += (snapTargetZ - defGK.pos.z) * snapRatio;
      if(defGK.mesh) defGK.mesh.position.z = defGK.pos.z;
      // přepočítáme dz po snappingu
      const dzAfterSnap = Math.abs(seenZ - defGK.pos.z);
      const fooled = Math.abs(predZ - clamp(seenZ, -GMZ - 1.4, GMZ + 1.4)); // o kolik se míč po jeho rozhodnutí stočil jinam

      // ── SAVE PROBABILITY — redesignovaná pro reálné chytání ────────────────
      let saveProb;
      if(speed < 15){
        saveProb = 1.0;  // pomalé střely: vždy chyceno
      } else if(lastShot.type === 'power' && lastShot.fromDist > 28){
        saveProb = 0.95; // střela z dálky: brankář má čas
      } else {
        const reachable = dzAfterSnap <= reach;
        const shotAtk = lastShot.attack || 10;
        const gkDef   = defGK.defense  || 10;
        // Stat: 4% za bod (nová formule), gkDef > shotAtk → brankář lépe chytá
        // 2026-11-28: porovnání OVR brankáře a střelce (každý bod rozdílu = 2.5 % šance)
        const _so = lastShot.ovr || 70, _go = (defGK.data && defGK.data.overall) || 70;
        const gkBonus = clamp((_go - _so) * 0.025, -0.35, 0.30);
        // Obtížnost: rychlost + roh + styl střely
        const speedF  = clamp(speed * 0.0055, 0, 0.36);
        const cornerFact = cornerF * 0.22;
        const typeF   = (lastShot.type === 'finesse' ? 0.10 : 0)
                      + (lastShot.type === 'freekick' ? (clamp(((lastShot.ovr||70)-65)*0.007,0,0.2) + (lastShot.fromDist<24?0.14:(lastShot.fromDist<30?0.06:0))) * 0.7 : 0);   // přímé kopy o trošku snazší
        const difficulty = speedF + cornerFact + typeF;

        saveProb = reachable
          ? clamp((lastShot.type==='freekick' ? 0.90 : 0.95) - difficulty + gkBonus, 0.18, 0.98)
          : clamp(0.25 - difficulty * 0.3, 0.05, 0.25); // i nedosažitelné střely mají malou šanci
        saveProb *= clamp(1 - fooled/4.0, 0.25, 1);       // splétnutý brankář (zatočená střela) chytá mnohem hůř
      }

      const saved  = Math.random() < saveProb && (speed < 15 || Math.abs(seenZ - defGK.pos.z) <= reach || (lastShot.type==='power' && lastShot.fromDist>28));
      const outcome = saved ? ((speed < 18 && cornerF < 0.45) ? 'catch' : 'deflect') : 'miss';
      lastShot.outcome = outcome;

      // REFLEXY −35 %: diveT kratší → brankář reaguje rychleji
      defGK.diveT    = clamp(tx * 1.0, 0.4, 0.95);   // pomalejší, čitelný skok (dřív tx*0.65)
      // chytá-li, skočí OPRAVDU k místu, kudy míč poletí (ne tam, kde to vypadalo)
      defGK.diveZ    = clamp(saved ? predZ : seenZ, -GMZ-1.4, GMZ+1.4);
      defGK.diveTilt = Math.sign((saved?predZ:seenZ) - defGK.pos.z) || (Math.random()<0.5?-1:1);
      if(predY > 1.7 && defGK.jy < 0.05) defGK.jvy = 5.6;   // výskok na vysoký míč
      if (defGK.anim) defGK.anim.playAction(Math.random()<0.5?'gkDive':'gkDive2', { duration: Math.max(0.5, defGK.diveT * 1.25) });
    }
  }

  // ---- chytající brankář se za letu míče skutečně přisune k jeho dráze (nikdy nechytá "z dálky") ----
  if(lastShot.evaluated && (lastShot.outcome==='catch'||lastShot.outcome==='deflect') && movingToGoal){
    const tl = Math.max(dxLine/(ballVel.x||1e-3), 0.04);
    const tzT = clamp(lastShot.predZ, -GMZ-1.4, GMZ+1.4);
    defGK.pos.z += (tzT-defGK.pos.z) * Math.min(1, dt/tl*1.8);
    if(defGK.mesh) defGK.mesh.position.z = defGK.pos.z;
    defGK.diveT = Math.max(defGK.diveT, 0.1);
  }
  // ---- apply the outcome when the ball reaches the keeper ----
  if(lastShot.evaluated && Math.abs(dxLine) < 2.8){
    // kolizní tělo brankáře: při skoku vodorovné (podél osy z), jinak svislé; kdo trefí tělo, míč se odrazí
    if(lastShot.outcome==='miss' && Math.abs(dxLine) < 1.6){
      const horiz = defGK.diveT>0 && Math.abs(defGK.diveTilt)>0.3;
      const ax=defGK.pos.x, bx2=defGK.pos.x;
      const ay=horiz?0.9:0.1, by=horiz?0.9:1.9;
      const az=horiz?defGK.pos.z-1.0:defGK.pos.z, bz=horiz?defGK.pos.z+1.0:defGK.pos.z;
      const abx=bx2-ax, aby=by-ay, abz=bz-az;
      const t=clamp(((ballPos.x-ax)*abx+(ballPos.y-ay)*aby+(ballPos.z-az)*abz)/(abx*abx+aby*aby+abz*abz||1),0,1);
      const dd=Math.hypot(ballPos.x-(ax+abx*t), ballPos.y-(ay+aby*t), ballPos.z-(az+abz*t));
      if(dd < 0.5+BALL_R){ lastShot.outcome='deflect'; lastShot.predZ=(ballPos.z-defGK.pos.z)||1; }
    }
    if(lastShot.outcome==='catch'){
      if(defGK.team==='H') savesH++; else savesA++;
      try{ pst(defGK).sv++; }catch(e){}
      ballVel.set(0,0,0);
      ballPos.set(defGK.pos.x, clamp(lastShot.predY||1.2, 0.5, 2.2), defGK.pos.z);          // into the hands (výška podle dráhy míče)
      controller=defGK; lastTouchTeam=defGK.team;
      ballGravScale=1; ballCurve=0; ballPossessionCd=0.12; lastShot=null;
      defGK.diveT=0.2; defGK.gkHoldT=5.0;
      if (defGK.anim) defGK.anim.playAction(Math.random()<0.6?'gkCatch':'gkCatch2', { duration: 0.4, hold: true });
    } else if(lastShot.outcome==='deflect'){
      if(defGK.team==='H') savesH++; else savesA++;
      try{ pst(defGK).sv++; }catch(e){}
      const side = (lastShot.predZ>=0?1:-1);
      // hard / cornered shots are tipped WIDE past the post (-> corner); others parried into play
      const tipWide = (Math.hypot(ballVel.x,ballVel.z) > 30) || Math.abs(lastShot.predZ) > GMZ*0.55;
      if(tipWide){
        ballVel.set(Math.sign(gx)*3, 4.0, side*14);        // slapped wide of the post -> corner
      } else {
        const away = gx>0 ? -1 : 1;
        ballVel.set(away*9, 3.6, side*8*(0.6+Math.random()*0.6)); // parried back into play
      }
      ballGravScale=1; ballCurve=0; ballPossessionCd=0.35; lastTouchTeam=defGK.team; lastShot=null;
      sfxKick();
    }
    // 'miss' / 'off' -> let the ball continue (goal or out handled elsewhere)
  }
}

// ============================================================
//  CORNER KICKS (tap-to-target) + AERIAL HEADERS
// ============================================================
let camMode='play';
let cornerActive=false, cornerTeam='H', cornerKicker=null;
let cornerLockActive=false, cornerLockT=0;
let aerialActive=false, aerialTimer=0;
const cornerCamPos=new THREE.Vector3(), cornerLook=new THREE.Vector3();
const raycaster=new THREE.Raycaster();
const groundPlane=new THREE.Plane(new THREE.Vector3(0,1,0), 0);
const _hit=new THREE.Vector3();

// 1. PRAVIDLA PRO ROHY A ODKOPY (Corner vs Goal Kick):
function endLineOut(sideX){
  if(IS_TRAINING){
    if(IS_TRAINING_TRIANGLE){ _triResetBall(); return; }
    if(IS_TRAINING_FREEKICK){ _trainingComplete(false); return; }
    if(IS_TRAINING_VSATTACK){ _trainingVsAttackScheduleReset(); return; }
    return;
  }
  const defending = sideX>0 ? 'A' : 'H';   // who defends the goal on that end
  const attacking = sideX>0 ? 'H' : 'A';
  const sideZ = (ballPos.z>=0)?1:-1;
  
  // FIX: Accurate detection of who kicked the ball out
  // If the defending team (GK or defender) touched it last, it's a corner.
  // If the attacking team touched it last (shot or cross), it's a goal kick.
  if(lastTouchTeam===defending) {
    awardCorner(attacking, sideX, sideZ);
  } else {
    awardGoalKick(defending, sideX);
  }
}
function awardGoalKick(team, sideX){
  try{ applyPendingSubs(); }catch(e){}
  ballVel.set(0,0,0);
  controller=null; ballPos.set(sideX*HX - sideX*(BOX_D*0.5), BALL_R, 0); ball.position.copy(ballPos);
  runStoppage(()=>_awardGoalKickNow(team, sideX), 1.6);
}
function _setupGoalKickPositions(team, sideX){
  const dir=-sideX, gX=sideX*HX;
  const mine = team==='H'?homePlayers:awayPlayers, opp = team==='H'?awayPlayers:homePlayers;
  const spread=(arr:any[], x:number, zs:number[])=>{ arr.forEach((q:any,i:number)=>{ q.pos.set(x, 0, zs[i%zs.length]); q.vel.set(0,0,0); q.face.set(dir,0,0); if(q.mesh) q.mesh.position.set(q.pos.x,0,q.pos.z); }); };
  const by=(a:any[],r:string)=>a.filter((q:any)=>!q.isGK && q.role===r && !q.isExpelled && !q.sentOff);
  const gk = mine.find((q:any)=>q.isGK);
  if(gk){ gk.pos.set(gX + dir*(BOX_D*0.5-1.2), 0, 0); gk.vel.set(0,0,0); gk.face.set(dir,0,0); gk.diveT=0; if(gk.mesh) gk.mesh.position.set(gk.pos.x,0,gk.pos.z); }
  spread(by(mine,'DEF'), gX + dir*(BOX_D+4), [-21,-7,7,21,0]);
  spread(by(mine,'MID'), gX + dir*(BOX_D+19), [-17,0,17,-9,9]);
  spread(by(mine,'FWD'), gX + dir*(BOX_D+36), [-14,0,14]);
  const og = opp.find((q:any)=>q.isGK);
  if(og){ og.pos.set(-gX + (-dir)*0.8, 0, 0); og.vel.set(0,0,0); og.face.set(dir,0,0); if(og.mesh) og.mesh.position.set(og.pos.x,0,og.pos.z); }
  spread(by(opp,'FWD'), gX + dir*(BOX_D+9), [-14,0,14]);
  spread(by(opp,'MID'), gX + dir*(BOX_D+26), [-18,-6,6,18,0]);
  spread(by(opp,'DEF'), gX + dir*(BOX_D+44), [-20,-7,7,20,0]);
}
function _awardGoalKickNow(team, sideX){
  try{ _setupGoalKickPositions(team, sideX); }catch(e){ console.error(e); }

  // 2026-09-26 (user request): míč doprostřed vlastního vápna (dřív šel na hranu
  // 6-yard boxu), a souper nesmí do vápna, dokud si ho brankář fyzicky nevezme —
  // přesně jako v reálném fotbale. Neobsazujeme controller rovnou (viz níže,
  // updateBall()'s possession-capture loop) — GK (nebo spoluhráč) si míč vezme
  // přirozeně, jakmile se k němu doběhne / uživatel na nějťukne.
  const dir = -sideX;   // směr DO hřiště od brankové čáry, kterou tým brání (dřív špatné znaménko -> míč se objevil ZA brankovou čárou uprostřed brány = falešný gól)
  ballPos.set(sideX*HX + dir*(BOX_D*0.5), BALL_R, 0);
  ball.position.copy(ballPos);

  controller=null;
  ballPossessionCd=0;
  lastTouchTeam=team;
  ballGravScale=1; ballCurve=0; lastShot=null;

  // Vystrč všechny hráče soupeře, kteří stojí ve vápně, ven z něj, a zamkni vápno
  // pro souperе (goalKickLockActive) — dokud odkopávající tým míč nezíská, soupeř
  // se do vápna nesmí vrátit (viz continuous clamp v updateBall()).
  const opp = team==='H' ? awayPlayers : homePlayers;
  const boxEdgeX = sideX*HX + dir*(BOX_D+3);
  opp.forEach(o=>{
    if(Math.abs(o.pos.x - sideX*HX) < BOX_D+2 && Math.abs(o.pos.z) < BOX_W/2+2){
      o.pos.x = boxEdgeX; if(o.mesh) o.mesh.position.x = o.pos.x;
    }
  });
  goalKickLockActive = true;
  goalKickLockTeam = team;
  goalKickLockT = 8.0; // bezpečnostní timeout, jinak se odemkne hned jak odkopávající tým míč získá

  // Reset formation
  players.forEach(p => {
    p.cornerSlot = null;
    p.deepRun = false;
  });

  sfxWhistle();
}

// 2026-12-02: „živé“ standardky — při rohu / autu / přímém kopu nikdo nestojí zamrzlý: hráči se mírně pohybují kolem
// svých míst (jog + otáčení), soupeř se nesmí přiblížit k exekutorovi a míč tak nelze sebrat z ruky/z rohu.
let _spLifeT = 0;
function clearSetPieceLife(){ for(const q of players){ q._spAnc = null; } _spLifeT = 0; }
function setPieceLife(dt:number, exempt:any[], keep:any, ampMul:number){
  _spLifeT += dt;
  for(const q of players){
    if(q.isGK || q.isExpelled || q.sentOff || exempt.indexOf(q) >= 0) continue;
    if(!q._spAnc) q._spAnc = { x:q.pos.x, z:q.pos.z, ph:Math.random()*6.28, amp:(0.7+Math.random()*1.3) };
    const a = q._spAnc;
    let tx = a.x + Math.cos(_spLifeT*0.7 + a.ph) * a.amp * ampMul;
    let tz = a.z + Math.sin(_spLifeT*0.9 + a.ph*1.3) * a.amp * ampMul;
    if(keep && q.team !== keep.team){
      const kx = tx-keep.x, kz = tz-keep.z, kd = Math.hypot(kx,kz);
      if(kd < keep.r){ const k = keep.r/(kd||1); tx = keep.x + (kd?kx:1)*k; tz = keep.z + (kd?kz:0)*k; }
    }
    tx = clamp(tx, -HX-1, HX+1); tz = clamp(tz, -HZ+0.5, HZ-0.5);
    const dx = tx-q.pos.x, dz = tz-q.pos.z, d = Math.hypot(dx,dz);
    if(d > 0.06){
      const sp = Math.min(2.6, d*3);
      q.vel.set(dx/d*sp, 0, dz/d*sp);
      q.pos.x += q.vel.x*dt; q.pos.z += q.vel.z*dt;
      q.face.set(dx/d, 0, dz/d);
    } else { q.vel.set(0,0,0); }
    if(q.mesh){ q.mesh.position.set(q.pos.x,0,q.pos.z); q.mesh.rotation.y = Math.atan2(q.face.x, q.face.z); }
  }
}
let aiCornerPending=false, aiCornerT=0, aiCornerKick=null, aiCornerSideX=1;
function awardCorner(team, sideX, sideZ){
  try{ applyPendingSubs(); }catch(e){}
  cornerCount++;
  if(team==='H') cornersH++; else cornersA++;
  cornerTeam=team; aerialActive=false;
  const gx=sideX*HX, gz=sideZ*(HZ-0.8);
  ballPos.set(gx, BALL_R, gz); ballVel.set(0,0,0);
  controller=null; ballPossessionCd=0.2; ballGravScale=1; ballCurve=0; lastShot=null;
  setCornerFormation(team, sideX, sideZ);
  clearSetPieceLife();
  cornerLockActive=true; cornerLockT=10;               // hold strict slots through the delivery
  if(team==='H'){
    // USER corner -> cinematic behind-the-kicker view, tap to cross
    cornerActive=true; camMode='corner';
    // kamera těsně za exekutorem (je vidět dole v záběru), pohled do vápna
    { const tx=sideX*(HX-12), tz=0; let ux=tx-gx, uz=tz-gz; const ul=Math.hypot(ux,uz)||1; ux/=ul; uz/=ul;
      cornerCamPos.set(gx - ux*6.5, 3.4, gz - uz*6.5);
      cornerLook.set(gx + ux*13, 1.5, gz + uz*13); }
    camera.position.copy(cornerCamPos);
  } else {
    // OPPONENT corner -> keep the standard tactical view; AI auto-lofts into your box
    cornerActive=false; camMode='play'; snapCameraToPlay();
    aiCornerPending=true; aiCornerT=1.0; aiCornerKick=cornerKicker; aiCornerSideX=sideX;
  }
  sfxWhistle();
  try{
  }catch(e){}
}
// centr rohu: míč dopadá v hlavové výšce (~1.9 m) na zvoleného útočníka
function _cornerLoftTo(tx:number, tz:number){
  const dx=tx-ballPos.x, dz=tz-ballPos.z, D=Math.hypot(dx,dz)||1;
  const T=clamp(0.8 + D*0.024, 1.0, 1.8);
  const vy=(1.9 - ballPos.y + 0.5*GRAV*T*T)/T;
  ballVel.set(dx/T, vy, dz/T);
}
function aiTakeCorner(){
  aiCornerPending=false; aerialActive=true; aerialTimer=4.0;
  const sideX=aiCornerSideX;
  // centr na hlavu útočníka v malém/velkém vápně
  const _atk = cornerTeam==='H'?homePlayers:awayPlayers;
  const _cands = _atk.filter((q:any)=>!q.isGK && q!==aiCornerKick && q.cornerSlot && Math.abs(q.pos.x - sideX*HX) < 16);
  if(_cands.length){ const t=_cands[Math.floor(Math.random()*_cands.length)]; _cornerLoftTo(t.pos.x + (Math.random()-0.5)*1.2, t.pos.z + (Math.random()-0.5)*1.2); }
  else { _cornerLoftTo(clamp(sideX*HX - sideX*(6+Math.random()*6), -HX+2, HX-2), (Math.random()-0.5)*8); }
  ballGravScale=1; ballCurve=0; controller=null; ballPossessionCd=0.4; lastTouchTeam=cornerTeam; lastShot=null;
  if(aiCornerKick) triggerKick(aiCornerKick);
  cornerLockActive=true; cornerLockT=6;
  sfxKick();
}
// 3. DEFINITIVNÍ KONEC HROMADĚNÍ PŘI ROZÍCH
function setCornerFormation(team, sideX, sideZ){
  const atk = team==='H'?homePlayers:awayPlayers;
  const def = team==='H'?awayPlayers:homePlayers;
  const gx=sideX*HX;                                   // goal line being attacked
  const In = -sideX;                                   // infield direction (reduces |x|)
  
  // Set-piece executor assignment
  if (team === 'H' && config.teamRoles) {
    const roleId = sideZ > 0 ? config.teamRoles.rightCorner : config.teamRoles.leftCorner;
    const assignedPlayer = atk.find(p => p.data?.id === roleId);
    cornerKicker = assignedPlayer || (sideZ > 0 ? atk[10] : atk[8]);
  } else {
    cornerKicker = sideZ>0 ? atk[10] : atk[8];
  }
  
  // helper to lock a player to a strict slot
  function slot(p, dxFromGoal, z){
    p.pos.set(gx + In*dxFromGoal, 0, clamp(z,-HZ+2,HZ-2));
    p.vel.set(0,0,0); p.jy=0; p.jvy=0; p._headCd=0; p.pokeT=0; p.slideT=0; p.getUpT=0; p.gkHoldT=0; p.windupT=0;
    p.face.set((p.team===atk[0].team)?In:-In,0,0);
    p.cornerSlot=new THREE.Vector3(p.pos.x,0,p.pos.z);
  }
  
  // FIXED POSITIONS FOR CORNER (no more clustering)
  // Attacking formation
  let atkIdx = 0;
  for(const p of atk){
    if(p===cornerKicker){ 
      p.pos.set(gx,0,sideZ*(HZ-0.8)); 
      p.vel.set(0,0,0); 
      p.face.set(In,0,-sideZ).normalize(); 
      p.cornerSlot=null; 
      continue; 
    }
    if(p.isGK){ slot(p, HX-6, 0); continue; }
    
    // Assign tactical coordinates — víc útočníků ve vápně při útočné mentalitě (a obráceně)
    const _nBox = (team==='H') ? (mentality==='ATTACK' ? 7 : (mentality==='DEFEND' ? 3 : 5)) : 5;
    const BOXSL = [[2,0],[8,0],[7,-4.5],[7,4.5],[12,6],[12,-6],[4.5,-3],[10,0],[14,0]];
    const OUTSL = [[BOX_D+2,10],[BOX_D+2,-10],[BOX_D+15,0],[BOX_D+20,12],[BOX_D+20,-12]];
    if (atkIdx < _nBox && atkIdx < BOXSL.length) slot(p, BOXSL[atkIdx][0], BOXSL[atkIdx][1]);
    else { const o = OUTSL[(atkIdx-_nBox) % OUTSL.length]; slot(p, o[0], o[1]); }
    atkIdx++;
  }
  
  // Defending formation
  let defIdx = 0;
  for(const p of def){
    if(p.isGK){ 
      p.pos.set(gx + In*1.4, 0, 0); 
      p.vel.set(0,0,0); 
      p.face.set(In,0,0); 
      p.cornerSlot=null; 
      continue; 
    }
    
    if (defIdx === 0) slot(p, 1.4, sideZ * (GMZ - 0.5)); // Guard near post
    else if (defIdx === 1) slot(p, 1.4, -sideZ * (GMZ - 0.5)); // Guard far post
    else if (defIdx === 2) slot(p, 4, 0); // Center small box
    else if (defIdx === 3) slot(p, 6, 4); // Zone marking
    else if (defIdx === 4) slot(p, 6, -4); // Zone marking
    else if (defIdx === 5) slot(p, 12, 8); // Zone marking
    else if (defIdx === 6) slot(p, 12, -8); // Zone marking
    else if (defIdx === 7) slot(p, BOX_D + 5, 0); // Counter-attack prep
    else slot(p, BOX_D + 10, (defIdx-8)*12);
    
    defIdx++;
  }
}
// user taps the box -> raycast to grass -> kick a lofted arc that lands there
function takeCorner(clientX, clientY){
  const ndcx=(clientX/window.innerWidth)*2-1, ndcy=-(clientY/window.innerHeight)*2+1;
  raycaster.setFromCamera({x:ndcx,y:ndcy}, camera);
  if(!raycaster.ray.intersectPlane(groundPlane, _hit)) return;
  let tx=clamp(_hit.x, -HX+1, HX-1), tz=clamp(_hit.z, -HZ+1, HZ-1);
  // klepnutí poblíž spoluhráče = centr přímo na jeho hlavu
  { let bm:any=null, bdd=7*7; for(const m of (cornerTeam==='H'?homePlayers:awayPlayers)){ if(m.isGK||m===cornerKicker) continue; const d=dist2(m.pos.x,m.pos.z,tx,tz); if(d<bdd){bdd=d;bm=m;} } if(bm){ tx=bm.pos.x; tz=bm.pos.z; } }
  _cornerLoftTo(tx, tz);
  ballGravScale=1; ballCurve=0; controller=null; ballPossessionCd=0.45; lastTouchTeam=cornerTeam;
  if(cornerKicker) triggerKick(cornerKicker);
  sfxKick();
  cornerActive=false; aerialActive=true; aerialTimer=4.0;
  cornerLockActive=true; cornerLockT=6;                // players stay strict until the ball is contested
  camMode='play'; snapCameraToPlay();                  // instant reset to gameplay view
}

// ============================================================
//  FOULS · CARDS · FREE KICKS · PENALTIES
// ============================================================
const cardOverlay=document.getElementById('cardOverlay'),
      cardEl=document.getElementById('cardEl'), cardMsg=document.getElementById('cardMsg');
let cardActive=false, cardT=0, foulCooldown=0;
let freeKickActive=false, penaltyActive=false, pendingSetPiece=null;
let spKicker=null, spGoalX=0, spTeam='H', spAutoT=0;
const spSpot=new THREE.Vector3(), fkCam=new THREE.Vector3(), fkLook=new THREE.Vector3();
const wall=[];
function setpieceBusy(){ return cardActive||freeKickActive||penaltyActive; }

function startFoul(offender, victim){
  try{ applyPendingSubs(); }catch(e){}
  if(setpieceBusy()||foulCooldown>0||isKickOff||cornerActive||throwInActive||freeze>0||isIntroScene||aiCornerPending||IS_TRAINING) return;
  foulCount++;
  spSpot.set(clamp(victim.pos.x,-HX+2,HX-2), 0, clamp(victim.pos.z,-HZ+2,HZ-2));
  const ownX = offender.team==='H' ? -HX : HX;                 // offender defends ownX
  const inBox = (offender.team==='H' ? (spSpot.x < ownX+BOX_D) : (spSpot.x > ownX-BOX_D)) && Math.abs(spSpot.z) < BOX_W/2;
  const nearGoal = Math.abs(spSpot.x-ownX) < 30;
  const severe = (inBox && Math.random()<0.45) || (nearGoal && Math.random()<0.14);
  spTeam = victim.team;                                        // fouled team takes the set piece
  spGoalX = victim.team==='H' ? HX : -HX;
  pendingSetPiece = inBox ? 'penalty' : 'free';
  controller=null; ballVel.set(0,0,0); ballPos.set(spSpot.x,BALL_R,spSpot.z); ball.position.copy(ballPos); ballPossessionCd=2.0;
  referee.mesh.visible=true; referee.pos.set(spSpot.x, 0, HZ-2); referee.face.set(0,0,-1);  // ref jogs in
  // medium shot of the foul spot during the card
  fkCam.set(spSpot.x*0.5, 16, spSpot.z*0.5 + 26); fkLook.set(spSpot.x, 1.2, spSpot.z);
  referee._cardKey = severe ? 'rrRedCard' : 'rrYellowCard'; referee._cardPlayed = false;
  showCard(severe?'red':'yellow', offender);
  if(severe) sendOff(offender); else bookPlayer(offender);
  sfxWhistle();
  clearSetPieceLife();
  cardActive=true; cardT=1.8;
}
// ONLINE PvP: `player` (pokud předán) doplní jméno do zprávy A rovnou odešle guestovi
// match_events zprávu (viz publishOnlineMatchEvent) -- guest sám žádnou faul-detekci
// nespouští (frame()'s guest větev, viz [[online_pvp_multiplayer]]), takže tohle je JEDINÁ
// cesta, jak se o kartě vůbec dozví. No-op na non-online zápasech (config.online undefined,
// viz guard uvnitř publishOnlineMatchEvent) -- volání i s `player` je tam beze změny chování.
function showCard(kind, player){
  try{ hapticHeavy(); }catch(e){}
  const name = player ? player.name : null;
  cardEl.className=kind;
  cardMsg.textContent = name ? (name + ' — ' + (kind==='red'?'RED CARD':'YELLOW CARD')) : (kind==='red'?'RED CARD':'YELLOW CARD');
  cardOverlay.classList.add('show');
  if(player){
    publishOnlineMatchEvent({
      type: 'card',
      team: player.team,
      name: player.name,
      cardColor: kind,
      minute: Math.min(90, Math.floor(matchClock/100*90)),
    });
  }
  // ONLINE PvP (guest-side only): guest nikdy neběží hostovo cardActive/cardT countdown
  // (ten žije výhradně v hostově větvi frame(), viz startFoul()'s cardT=2.4 a frame()'s
  // cardActive blok, který guest's frame() branch nikdy nespustí) -- bez tohohle by karta
  // zůstala na displeji navždy po vzdálené match_events zprávě. Schová ji po stejné době,
  // jakou má host. Beze změny pro hosta/AI zápas (IS_ONLINE_GUEST tam je vždy false).
  if(config.online && config.online.isHost === false){
    setTimeout(() => { try{ cardOverlay.classList.remove('show'); }catch(e){} }, 2400);
  }
}

// ŽLUTÉ KARTY: evidujeme jako yellowCards (booked = celkový počet karet pro kompatibilitu)
function bookPlayer(p){
  p.yellowCards = (p.yellowCards||0) + 1;
  p.booked      = p.yellowCards; // zpětná kompatibilita
  if(p.label) p.label.classList.add('booked');
  // 2x žlutá = červená → okamžité vyloučení
  if(p.yellowCards >= 2){
    showCard('red', p);   // přepni vizuál na červenou
    sendOff(p);
  }
}

const sendOffQueue=[];
function sendOff(p){
  if(p.sentOff) return;
  p.sentOff = true;
  p.isExpelled = true;  // spustí 4s animaci odchodu
  p._expelT = 0;

  // Uvolni controller okamžitě (nesmí nést míč při odchodu)
  if(controller === p) controller = null;

  // Zablokuj AI tohoto hráče (nebude se rozhodovat, jen animovat odchod)
  // Fyzický cleanup a DOM removal proběhne po 4s v updateExpelledAnimation

  // Přidej do expelled listu — updatePlayerAnimations ho bude zpracovávat
  if(!_expelledPlayers.includes(p)) _expelledPlayers.push(p);
}

function _removePlayerFromArrays(p){
  // Odstraň z players[], homePlayers[], awayPlayers[]
  let i = players.indexOf(p); if(i >= 0) players.splice(i, 1);
  const arr = p.team==='H' ? homePlayers : awayPlayers;
  i = arr.indexOf(p); if(i >= 0) arr.splice(i, 1);
  // Vyčisti chaser/cover reference
  if(homeChaser === p) homeChaser = null;
  if(homeCover  === p) homeCover  = null;
  if(awayChaser === p) awayChaser = null;
  if(awayCover  === p) awayCover  = null;
}

function flushSendOffs(){ sendOffQueue.length = 0; }

// Fronta hráčů procházejících 4s expulsion animací
const _expelledPlayers = [];

// Vyvolá se každý frame ze updatePlayerAnimations pro expelled hráče
function updateExpelledAnimation(p, dt){
  p._expelT = (p._expelT||0) + dt;
  const t = p._expelT;

  if(t < 2.0){
    // FÁZE 1: chycení za hlavu + kroucení hlavou (nespokojenost)
    p.vel.set(0,0,0);
    if(p.lArm){ p.lArm.rotation.x = -2.8; p.lArm.rotation.z = -0.2; }
    if(p.rArm){ p.rArm.rotation.x = -2.8; p.rArm.rotation.z =  0.2; }
    if(p.head) p.head.rotation.y = Math.sin(time * 10) * 0.4;
    if(p.body) p.body.rotation.x = 0.1;
  } else if(t < 4.0){
    // FÁZE 2: ruce dolů, hráč se otočí a kráčí k tunelu (z = +HZ, střed)
    if(p.lArm){ p.lArm.rotation.x = 0.2; p.lArm.rotation.z = 0.1; }
    if(p.rArm){ p.rArm.rotation.x = 0.2; p.rArm.rotation.z = -0.1; }
    if(p.head) p.head.rotation.y = 0;
    if(p.body) p.body.rotation.x = 0.08;
    // Cíl: tunel na postranní čáře (x=0, z=HZ)
    const tx=0, tz=HZ+3;
    const dx=tx-p.pos.x, dz=tz-p.pos.z, d=Math.hypot(dx,dz)||1;
    const walkSpeed = 4.5;
    p.vel.set((dx/d)*walkSpeed, 0, (dz/d)*walkSpeed);
    p.face.set(dx/d, 0, dz/d);
    p.pos.x += p.vel.x*dt;
    p.pos.z += p.vel.z*dt;
    if(p.mesh){ p.mesh.position.set(p.pos.x,0,p.pos.z); p.mesh.rotation.y=Math.atan2(p.face.x,p.face.z); }
  } else {
    // FÁZE 3: 4s vypršely → kompletní smazání
    _removePlayerFromArrays(p);
    if(p.mesh) scene.remove(p.mesh);
    if(p.label && p.label.parentNode){ p.label.parentNode.removeChild(p.label); p.label=null; }
    // Odstraň z expelled listu
    const idx = _expelledPlayers.indexOf(p);
    if(idx >= 0) _expelledPlayers.splice(idx, 1);
  }
}
// 2026-11-25: karta v ruce rozhodčího (plochý box připevněný k pravé dlani, viditelný jen při ukazování)
function _refCardProp(kind){
  try{
    if(!referee || !referee.mesh) return;
    if(!referee._cardProp){
      let hand=null; referee.mesh.traverse((o)=>{ if(o.isBone && o.name==='mixamorig5LeftHand') hand=o; });
      if(!hand) return;
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.8,30,22), new THREE.MeshBasicMaterial({ color:0xffd800 }));
      m.position.set(0,14,0); m.renderOrder=5; m.frustumCulled=false; m.visible=false;
      hand.add(m); referee._cardProp = m;
    }
    const m = referee._cardProp;
    m.material.color.setHex(kind==='rrRedCard' ? 0xe01010 : 0xffd800);
    m.visible = !!kind;
  }catch(e){}
}
function refRun(dt){
  const tx=spSpot.x, tz=spSpot.z+2.5;
  const dx=tx-referee.pos.x, dz=tz-referee.pos.z, d=Math.hypot(dx,dz);
  if(d>0.3){ const s=Math.min(d, 11*dt); referee.pos.x+=dx/d*s; referee.pos.z+=dz/d*s;
    referee.vel.set(dx/d*11,0,dz/d*11); referee.face.set(dx,0,dz).normalize(); }
  else referee.vel.set(0,0,0);
  // 2026-11-25: rozhodčí po doběhnutí ukáže kartu (Rohr mocap) a karta se drží po dobu animace
  if(d<1.6 && !referee._cardPlayed && referee._cardKey && referee.anim && getClip(referee._cardKey)){
    referee._cardPlayed = true; referee.face.set(0,0,1); _refCardProp(referee._cardKey);
    try{ referee.anim.playAction(referee._cardKey, { force:true, timeScale:1 }); }catch(e){}
    cardT = Math.max(cardT, getClip(referee._cardKey).duration + 0.4);
  }
  if(referee._cardPlayed && referee._cardProp && referee._cardProp.visible && referee.anim && !referee.anim.isPlayingAction()) _refCardProp(null);
  referee.mesh.position.set(referee.pos.x,0,referee.pos.z);
  referee.mesh.rotation.y=Math.atan2(referee.face.x,referee.face.z);
  
}
function beginSetPiece(){
  runStoppage(_beginSetPieceNow, 1.5);
}
function _beginSetPieceNow(){
  cardActive=false; cardOverlay.classList.remove('show'); referee.mesh.visible=false; _refCardProp(null);
  flushSendOffs();
  if(pendingSetPiece==='penalty') setupPenalty(); else setupFreeKick();
}
function setupFreeKick(){
  clearSetPieceLife();   // kotvy z fáze karty by jinak stáhly přemístěné hráče zpět
  ballPos.set(spSpot.x,BALL_R,spSpot.z); ballVel.set(0,0,0); ball.position.copy(ballPos);
  const dir = (spGoalX>spSpot.x)?1:-1;
  const atkArr = (spTeam==='H'?homePlayers:awayPlayers);
  
  if (spTeam === 'H' && config.teamRoles) {
    const distGoal = Math.abs(spGoalX - spSpot.x);
    const roleId = distGoal > 25 ? config.teamRoles.longFreeKick : config.teamRoles.shortFreeKick;
    const assignedPlayer = atkArr.find(p => p.data?.id === roleId);
    spKicker = assignedPlayer || nearestPlayer(spTeam, spSpot.x - dir*2, spSpot.z, true) || atkArr[0];
  } else {
    spKicker = nearestPlayer(spTeam, spSpot.x - dir*2, spSpot.z, true) || atkArr[0];
  }
  
  if(spKicker){ spKicker.pos.set(spSpot.x - dir*2.4, 0, spSpot.z); spKicker.face.set(dir,0,0); spKicker.vel.set(0,0,0); }
  // wall of 3-4 nearest defenders, 9m toward goal, abreast
  const defArr=(spTeam==='H'?awayPlayers:homePlayers).filter(d=>!d.isGK)
    .sort((a,b)=>dist2(a.pos.x,a.pos.z,spSpot.x,spSpot.z)-dist2(b.pos.x,b.pos.z,spSpot.x,spSpot.z));
  wall.length=0;
  const _fkD=Math.hypot(spGoalX-spSpot.x, spSpot.z);
  const n=Math.min(_fkD<20?5:(_fkD<27?4:(_fkD<34?3:0)),defArr.length);   // daleko od brány zeď není
  { // zeď kolmo na spojnici míč -> střed brány, 9.15 m od míče
    let ux=spGoalX-spSpot.x, uz=-spSpot.z; const ul=Math.hypot(ux,uz)||1; ux/=ul; uz/=ul;
    const px=-uz, pz=ux;                     // kolmice
    const wcx=spSpot.x+ux*9.15, wcz=spSpot.z+uz*9.15;
    for(let i=0;i<n;i++){ const d=defArr[i]; const o=(i-(n-1)/2)*0.78; d.pos.set(wcx+px*o,0,wcz+pz*o); d.vel.set(0,0,0); d.face.set(-ux,0,-uz); wall.push(d); }
  }
  // ostatní hráči: útočící tým rozmístěný v prostoru, soupeř je hlídá (žádné shluky)
  try{
    const _c=(x:number,z:number)=>[clamp(x,-HX+3,HX-3), clamp(z,-HZ+3,HZ-3)];
    const _place=(q:any,x:number,z:number)=>{ const c=_c(x,z); q.pos.set(c[0],0,c[1]); q.vel.set(0,0,0); if(q.mesh) q.mesh.position.set(q.pos.x,0,q.pos.z); };
    const distGoalFK=Math.abs(spGoalX-spSpot.x);
    const atkRest=atkArr.filter((q:any)=>q!==spKicker && !q.isGK && !q.isExpelled && !q.sentOff);
    const ownGK=atkArr.find((q:any)=>q.isGK); if(ownGK){ _place(ownGK, -spGoalX + dir*2.0, 0); ownGK.face.set(dir,0,0); }
    const dAll=(spTeam==='H'?awayPlayers:homePlayers);
    const oppGK=dAll.find((q:any)=>q.isGK); if(oppGK){ _place(oppGK, spGoalX - dir*1.2, clamp(spSpot.z*0.3,-3,3)); oppGK.face.set(-dir,0,0); }
    const fwd:any[]=[], back:any[]=[];
    atkRest.forEach((q:any)=>{ (q.role==='DEF'?back:fwd).push(q); });
    fwd.forEach((q:any,i:number)=>{
      if(distGoalFK<45){ _place(q, spGoalX - dir*(8+(i%3)*5.5), ((i%5)-2)*6.5); }
      else { _place(q, spSpot.x + dir*(10+(i%4)*7), ((i%5)-2)*10); }
      q.face.set(dir,0,0);
    });
    back.forEach((q:any,i:number)=>{ _place(q, spSpot.x - dir*(14+(i%3)*5), ((i%4)-1.5)*14); q.face.set(dir,0,0); });
    // soupeřovi hráči mimo zeď hlídají útočníky (z gólové strany)
    const markers=dAll.filter((q:any)=>!q.isGK && !wall.includes(q) && !q.isExpelled && !q.sentOff);
    const targets=fwd.slice();
    // dva obránci stojí na brankové čáře u tyčí (za zdí), jako ve skutečných standardkách
    markers.slice(0,2).forEach((q:any,i:number)=>{ _place(q, spGoalX - dir*0.6, (i?1:-1)*(GMZ+0.9)); q.face.set(-dir,0,0); });
    markers.slice(2).forEach((q:any,i:number)=>{
      const t=targets[i%Math.max(1,targets.length)];
      if(t){ _place(q, t.pos.x + dir*1.8, t.pos.z + ((i%2)?1:-1)*0.8); }
      else { _place(q, spGoalX - dir*(12+i*3), (i-2)*8); }
      q.face.set(-dir,0,0);
    });
  }catch(e){ console.error(e); }
  { let ux=spGoalX-spSpot.x, uz=-spSpot.z; const ul=Math.hypot(ux,uz)||1; ux/=ul; uz/=ul;
    const sx=-uz, sz=ux; fkCam.set(spSpot.x - ux*8.5 + sx*2.2, 3.2, spSpot.z - uz*8.5 + sz*2.2); fkLook.set(spSpot.x + ux*16, 0.9, spSpot.z + uz*16); }   // kop. vidět vlevo dole, brána před ním
  try{ for(const q of players){ if(q.mesh){ q.mesh.position.set(q.pos.x,0,q.pos.z); q.mesh.rotation.y=Math.atan2(q.face.x,q.face.z); } } }catch(e){}
  freeKickActive=true; spAutoT = spTeam==='H' ? 0 : 1.5;
  _fkShowHint();
}
function setupPenalty(){
  const dir=(spGoalX>0)?1:-1;
  spSpot.set(spGoalX - dir*PEN_SPOT, 0, 0);
  ballPos.set(spSpot.x,BALL_R,0); ballVel.set(0,0,0); ball.position.copy(ballPos);
  const ownArr=spTeam==='H'?homePlayers:awayPlayers, defArr=spTeam==='H'?awayPlayers:homePlayers;
  
  if (spTeam === 'H' && config.teamRoles?.penaltyTaker) {
    const assignedPlayer = ownArr.find(p => p.data?.id === config.teamRoles.penaltyTaker);
    spKicker = assignedPlayer || ownArr[9] || ownArr[ownArr.length-1];
  } else {
    spKicker = ownArr[9] || ownArr[ownArr.length-1];
  }
  
  const defGK = defArr[0];
  for(const p of players){
    if(p===spKicker){ p.pos.set(spSpot.x - dir*2.4,0,0); p.face.set(dir,0,0); p.vel.set(0,0,0); continue; }
    if(p===defGK && p.isGK){ p.pos.set(spGoalX - dir*0.6,0,0); p.face.set(-dir,0,0); p.vel.set(0,0,0); continue; }
    const bx=spGoalX - dir*(BOX_D+4);                          // everyone else outside the box
    p.pos.set(bx, 0, clamp(p.pos.z,-19,19)); p.vel.set(0,0,0);
  }
  fkCam.set(spSpot.x - dir*9, 5.5, 8); fkLook.set(spGoalX, 1.2, 0);
  penaltyActive=true; spAutoT = spTeam==='H' ? 0 : 1.3;
}
function updateSetpieceCamera(dt){
  // INTELIGENTNÍ ZÁMEK KAMERY:
  // Útočíme (spTeam==='H'): přepni do střelecké perspektivy za exekutora — vidíme bránu
  // Bráníme (spTeam!=='H'): ZACHOVEJ taktický nadhled — vidíme zeď, gólmana, náběhy
  if(spTeam === 'H'){
    camera.position.lerp(fkCam, Math.min(1,dt*5));
    camera.lookAt(fkLook.x, fkLook.y, fkLook.z);
  } else {
    // Soupeřova standardka → pevný taktický pohled shora (snap + lehký lerp)
    updateCamera(dt);
  }
}
function endSetPiece(){
  freeKickActive=false; penaltyActive=false; wall.length=0; _fkClear();
  pendingSetPiece=null; foulCooldown=2.5; camMode='play';
  possTeam=spTeam; aerialActive=true; aerialTimer=3.0;
}
function fireFreeKick(aimZ:number, aimY:number, bow:number, Targ?:number){
  // STŘELA STEJNĚ JAKO V MINIHŘE ÚTOČNÍK: míč letí po parametrické dráze k mířenému bodu v bráně,
  // vyletí vedle a zakroutí se zpátky (bow = max. boční výchylka v metrech), výška = oblouk s vrcholem L.
  aimZ=clamp(aimZ,-GMZ-3,GMZ+3); aimY=clamp(aimY,0.1,2.9);
  let dx=spGoalX-ballPos.x, dz=aimZ-ballPos.z; const D=Math.hypot(dx,dz)||1; dx/=D; dz/=D;
  const T = clamp(Targ||(1.25*clamp(D/20,0.85,1.5)), 0.6, 1.9);
  const L = 0.3 + aimY*0.7;
  const N=T*60, q=1-AIR_DRAG, kDrag=(1-Math.pow(q,N))/(N*(1-q));      // průměrný útlum od odporu vzduchu -> vyrovnat
  const vh=D/T/kDrag, vl=4*bow/T/kDrag;
  ballVel.set(dx*vh + (-dz)*vl, (aimY-BALL_R)/T + 4*L/T, dz*vh + dx*vl);
  ballGravScale = (8*L/(T*T))/GRAV;
  ballCurve = -8*bow/(T*T);
  controller=null; ballPossessionCd=0.4; lastTouchTeam=spTeam;
  lastShot={ team:spTeam, goalX:spGoalX, type:'freekick', fromDist:Math.hypot(spGoalX-ballPos.x,ballPos.z), evaluated:false, outcome:'miss', attack:(spKicker&&spKicker.attack)||10, ovr:(spKicker&&spKicker.data&&spKicker.data.overall)||70 };
  try{ for(const w of wall){ if(w.jy<0.05) w.jvy=4.6; } }catch(e){}
  _fkClear();
  if(spKicker) triggerKick(spKicker); sfxKick();
  endSetPiece();
}
// stopa prstu při volném kopu (jako v Útočníkovi): zářící křivka od míče
let _fkCv:any=null, _fkHint:any=null;
function _fkClear(){ try{ if(_fkCv){ _fkCv.remove(); _fkCv=null; } if(_fkHint){ _fkHint.remove(); _fkHint=null; } }catch(e){} }
function _fkDraw(){
  if(!_fkPath.length) return;
  if(!_fkCv){ _fkCv=document.createElement('canvas'); _fkCv.width=window.innerWidth; _fkCv.height=window.innerHeight; _fkCv.style.cssText='position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:99999'; document.body.appendChild(_fkCv); }
  const c=_fkCv.getContext('2d'); c.clearRect(0,0,_fkCv.width,_fkCv.height);
  c.lineCap='round'; c.lineJoin='round'; c.strokeStyle='#b6ff1a'; c.shadowColor='#b6ff1a'; c.shadowBlur=14; c.lineWidth=5;
  c.beginPath(); _fkPath.forEach((q:any,i:number)=>{ if(i) c.lineTo(q.x,q.y); else c.moveTo(q.x,q.y); }); c.stroke();
  const e=_fkPath[_fkPath.length-1]; c.beginPath(); c.arc(e.x,e.y,9,0,7); c.stroke();
}
function _fkShowHint(){
  if(_fkHint || !freeKickActive || spTeam!=='H') return;
  _fkHint=document.createElement('div'); _fkHint.textContent='SWIPE FROM THE BALL TO SHOOT · CURVE THE SWIPE TO BEND IT';
  _fkHint.style.cssText='position:fixed;left:50%;bottom:7vh;transform:translateX(-50%);padding:.8vh 2vh;background:rgba(5,11,22,.78);border:1px solid rgba(182,255,26,.6);color:#fff;font:700 2vh/1.2 system-ui;letter-spacing:.08em;z-index:99999;pointer-events:none;white-space:nowrap';
  document.body.appendChild(_fkHint);
}
function takeFreeKick(cx:number,cy:number,bow:number,T?:number){
  raycaster.setFromCamera({x:(cx/window.innerWidth)*2-1, y:-(cy/window.innerHeight)*2+1}, camera);
  const rd=raycaster.ray.direction, ro=raycaster.ray.origin, dirX=(spGoalX>ballPos.x)?1:-1;
  let aimZ=0, aimY=1.0;
  if(rd.x*dirX>0.01){ const t=(spGoalX-ro.x)/rd.x; aimZ=ro.z+rd.z*t; aimY=ro.y+rd.y*t; }     // průsečík paprsku s rovinou brány
  fireFreeKick(aimZ, aimY, bow, T);
}
function aiFreeKick(){
  const zz=(Math.random()<0.5?-1:1)*(GMZ*0.35+Math.random()*GMZ*0.6);
  fireFreeKick(zz, 0.4+Math.random()*1.9, (Math.random()<0.5?-1:1)*(1+Math.random()*2.5));
}
// volný kop hráče: tah prstem od míče k cíli; oblouk tahu = zakroucení
let _fkPath=[]; let _fkT0=0;
window.addEventListener('pointermove', e=>{ if(_fkPath.length && _fkPath.length<120){ _fkPath.push({x:e.clientX,y:e.clientY}); _fkDraw(); } }, true);
window.addEventListener('pointerup', e=>{
  if(!_fkPath.length) return;
  const path=_fkPath; _fkPath=[]; _fkClear();
  if(!freeKickActive || spTeam!=='H') return;
  path.push({x:e.clientX,y:e.clientY});
  const a=path[0], b=path[path.length-1], dx=b.x-a.x, dy=b.y-a.y, len=Math.hypot(dx,dy);
  let bow=0, T:number|undefined;
  if(len>=30){
    let devMax=0;
    for(const q of path){ const dev=((q.x-a.x)*dy-(q.y-a.y)*dx)/len; if(Math.abs(dev)>Math.abs(devMax)) devMax=dev; }
    // jako v Útočníkovi: čím větší oblouk nakreslíš, tím víc se míč zatočí (max 2.5 m na 20 m vzdálenosti)
    const D=Math.hypot(spGoalX-ballPos.x, ballPos.z);
    bow = clamp(-devMax/(window.innerWidth*0.2),-1,1)*2.5*clamp(D/20,0.9,1.7);
    const dur=Math.max(60, performance.now()-_fkT0)/1000, vSwipe=(len/window.innerHeight)/dur;
    T = clamp(1.25-0.3*vSwipe,0.58,1.25)*clamp(D/20,0.85,1.5);       // rychlejší tah = rychlejší střela
  }
  takeFreeKick(b.x, b.y, bow, T);
}, true);

function firePenalty(tz){
  const tz2=clamp(tz,-GMZ+0.3,GMZ-0.3);
  let dx=spGoalX-ballPos.x, dz=tz2-ballPos.z; const D=Math.hypot(dx,dz)||1; dx/=D; dz/=D;
  ballVel.set(dx*38, 2.6, dz*38);                             // hard, slightly raised
  ballGravScale=1; ballCurve=0;
  controller=null; ballPossessionCd=0.3; lastTouchTeam=spTeam;
  lastShot={ team:spTeam, goalX:spGoalX, type:'penalty', fromDist:PEN_SPOT, evaluated:false, outcome:'miss' };
  const defGK=(spTeam==='H'?awayPlayers:homePlayers)[0];
  if(defGK && defGK.isGK){ defGK.diveT=0.6; defGK.diveZ=(Math.random()<0.5?-1:1)*2.4; defGK.diveTilt=defGK.diveZ>0?0.9:-0.9; if(defGK.anim) defGK.anim.playAction(Math.random()<0.5?'gkDive':'gkDive2', { duration: 0.5 }); }
  if(spKicker) triggerKick(spKicker); sfxKick();
  endSetPiece();
}
function takePenalty(cx,cy){
  raycaster.setFromCamera({x:(cx/window.innerWidth)*2-1, y:-(cy/window.innerHeight)*2+1}, camera);
  if(!raycaster.ray.intersectPlane(groundPlane,_hit)) return;
  firePenalty(_hit.z);
}
function aiPenalty(){ firePenalty((Math.random()<0.5?-1:1)*(GMZ-0.8)); }

// ---------- THROW-INS ----------
let throwInActive=false, throwInTeam='H', thrower=null, throwZ=1, throwInTimer=0;
// Uložení pozice míče na lajně pro účely kamery (kamera nesleduje míč mimo hřiště)
let throwInBallX=0;
// Cooldown po vhazování — blokuje nový aut 1.5s aby se smyčka nezacyklila
let throwInCooldown=0;
function startThrowIn(sideZ){
  try{ applyPendingSubs(); }catch(e){}
  if(IS_TRAINING){
    if(IS_TRAINING_TRIANGLE){ _triResetBall(); return; }
    if(IS_TRAINING_FREEKICK){ _trainingComplete(false); return; }
    if(IS_TRAINING_VSATTACK){ _trainingVsAttackScheduleReset(); return; }
    return;
  }
  if(freeze>0 || throwInActive || cornerActive) return;
  throwInTeam = (lastTouchTeam==='H') ? 'A' : 'H';
  if(throwInTeam==='H') throwInsH++; else throwInsA++;
  const bx = clamp(ballPos.x, -HX+2, HX-2);
  const arr = throwInTeam==='H'?homePlayers:awayPlayers;
  let best=null, bd=1e9;
  for(const m of arr){ if(m.isGK) continue; const d=dist2(m.pos.x,m.pos.z,bx,sideZ*HZ); if(d<bd){bd=d;best=m;} }
  thrower = best || arr[1];

  thrower.pos.set(bx, 0, sideZ*(HZ + 1.2));
  thrower.vel.set(0,0,0);
  thrower.face.set(0,0,-sideZ).normalize();
  // protivníci mimo 7 m od vhazujícího (teleport), spoluhráči se rozestaví jako volné možnosti pro hod
  try{
    const oppT = throwInTeam==='H' ? awayPlayers : homePlayers;
    for(const o of oppT){ if(o.isGK) continue; const dx=o.pos.x-bx, dz=o.pos.z-sideZ*HZ, d=Math.hypot(dx,dz); if(d<7){ const k=7/(d||1); o.pos.x=clamp(bx+(d?dx:1)*k,-HX+1,HX-1); o.pos.z=clamp(sideZ*HZ+(d?dz:0)*k,-HZ+1,HZ-1); o.vel.set(0,0,0); if(o.mesh) o.mesh.position.set(o.pos.x,0,o.pos.z); } }
    const mates = arr.filter((m:any)=>m!==thrower && !m.isGK && !m.isExpelled && !m.sentOff).sort((a:any,b:any)=>dist2(a.pos.x,a.pos.z,bx,sideZ*HZ)-dist2(b.pos.x,b.pos.z,bx,sideZ*HZ)).slice(0,3);
    const offs=[[-6,-9],[7,-12],[0,-16]];
    mates.forEach((m:any,i:number)=>{ m.pos.x=clamp(bx+offs[i][0],-HX+2,HX-2); m.pos.z=clamp(sideZ*(HZ+offs[i][1]),-HZ+2,HZ-2); m.vel.set(0,0,0); m.face.set(0,0,-sideZ); if(m.mesh) m.mesh.position.set(m.pos.x,0,m.pos.z); });
  }catch(e){}
  clearSetPieceLife();

  // Ball above head (outside pitch – kamera tuto pozici NESMÍ sledovat)
  ballPos.set(bx, 2.6, sideZ*(HZ + 1.2));
  ballVel.set(0,0,0);
  throwInBallX = bx; // uložíme X pro kameru

  controller=null; ballGravScale=1; ballCurve=0; lastShot=null;
  throwZ=sideZ;
  throwInActive=true;
  throwInTimer=1.5;

  input.pass=false; input.through=false; input.throughLob=false;
  // ABSOLUTNÍ ZÁMEK KAMERY: nastav pevnou pozici nadhledu a už ji nikdy nehýbej
  camMode='play';
  // kamera za vhazujícím: hráč je dole uprostřed záběru, před ním je vidět hřiště (a jde klepnout na spoluhráče)
  const _lockX = clamp(bx*0.85, -HX+10, HX-10);
  camTarget.set(bx, 0, sideZ*(HZ-14));
  camera.position.set(_lockX, 17, sideZ*(HZ+11));
  camera.lookAt(bx, 0, sideZ*(HZ-12));
  sfxWhistle();
}
function throwBallTo(tx, tz){
  const dx=tx-ballPos.x, dz=tz-ballPos.z, D=Math.hypot(dx,dz)||1;
  // 2026-09-24 (user request, "throw in je moc pomaly to mnohem zrychly"): the old
  // 0.9-1.8s flight time (plus the 1.4x throw-animation timeScale below) made the whole
  // throw-in sequence feel sluggish compared to every other pass/kick in the match.
  // Roughly halved the flight-time curve and sped the arm-release animation up to match.
  const T=clamp(0.5 + D*0.022, 0.5, 0.95);
  // Zaručíme, že z-složka míří DOVNITŘ hřiště (pryč od lajny)
  const safeVz = dz/T;  // směr je již zaručen clampem v doThrowIn/takeThrowIn
  const vy=(BALL_R - ballPos.y + 0.5*GRAV*T*T)/T;
  ballVel.set(dx/T, vy, safeVz);
  ballGravScale=1; ballCurve=0; controller=null; ballPossessionCd=0.4; lastTouchTeam=throwInTeam; lastShot=null;
  // 2026-09-23 (user request): triggerKick(thrower) still ticks the shared kickT/kickLeg/
  // lastTouchPlayer gameplay state, but its own animation choice is the generic shoot/kick
  // clip (its default animKind='kick' branch) — wrong pose for a throw-in. Play the real
  // throwIn release right after, so it wins: full clip, forward from the start (the wind-up
  // frame it briefly re-crosses matches what renderAt() was already holding above, so there's
  // no visible pop), timed a bit faster than its raw 2.77s so the arms snap forward roughly
  // when the ball actually leaves.
  if(thrower) triggerKick(thrower);
  if(thrower && thrower.anim) thrower.anim.playAction('throwIn', { timeScale: 2.2, force: true });
  throwInActive=false; thrower=null; aerialActive=true; aerialTimer=3.5;
  // COOLDOWN: 1.5s blokace nového autu aby se smyčka nezacyklila
  throwInCooldown = 1.5;
  camMode='play'; // Reset camera
}
function takeThrowIn(cx, cy){
  if(!throwInActive || !thrower || throwInTeam!=='H') return;
  const ndcx=(cx/window.innerWidth)*2-1, ndcy=-(cy/window.innerHeight)*2+1;
  raycaster.setFromCamera({x:ndcx,y:ndcy}, camera);
  // Fallback: pokud raycaster minul ground plane, hodíme k nejbližšímu spoluhráči automaticky
  if(!raycaster.ray.intersectPlane(groundPlane, _hit)){
    doThrowIn();
    return;
  }
  let tx=_hit.x, tz=_hit.z;
  let dx=tx-thrower.pos.x, dz=tz-thrower.pos.z;
  let D=Math.hypot(dx,dz)||1;
  const throwerOvr = thrower.overall || 10;
  const MIN_DIST = 6; // min. 6m aby se aut dal rozehrát
  const MAX_DIST = 14 + Math.max(0, throwerOvr - 10) * 0.95;
  // Vynuť minimální vzdálenost
  if(D < MIN_DIST){
    tx = thrower.pos.x + (dx/D)*MIN_DIST;
    tz = thrower.pos.z + (dz/D)*MIN_DIST;
    D = MIN_DIST;
  }
  if(D > MAX_DIST){ tx=thrower.pos.x + dx/D*MAX_DIST; tz=thrower.pos.z + dz/D*MAX_DIST; }
  // Přistání nesmí být za lajnou (min. 5m uvnitř)
  throwBallTo(clamp(tx,-HX+3,HX-3), clamp(tz,-HZ+5,HZ-5));
}
function doThrowIn(){
  const arr=throwInTeam==='H'?homePlayers:awayPlayers;
  // Hledáme nejbližšího spoluhráče, ale NE příliš blízko lajny (penalizace +40 za z blízko HZ)
  let best=null, bd=1e9;
  for(const m of arr){ if(m===thrower||m.isGK) continue;
    const d=dist2(m.pos.x,m.pos.z,thrower.pos.x,thrower.pos.z) + (Math.abs(m.pos.z)>HZ-5?60:0);
    if(d<bd){bd=d;best=m;} }

  let tx = best ? best.pos.x : thrower.pos.x + (throwInTeam==='H' ? 8 : -8);
  let tz = best ? best.pos.z : 0;

  // Minimální vzdálenost hodu: 6m od vhazujícího (aby se aut dal rozehrát)
  const throwerOvr = thrower.overall || 10;
  const MIN_DIST = 6;
  const MAX_DIST = 14 + Math.max(0, throwerOvr - 10) * 0.8; // OVR 10 → 14m, OVR 99 → 85m max
  let dx=tx-thrower.pos.x, dz=tz-thrower.pos.z;
  let D=Math.hypot(dx,dz)||1;

  // Pokud je cíl příliš blízko, posuň ho alespoň MIN_DIST metrů od vhazujícího
  if(D < MIN_DIST){
    const dirX = D>0.01 ? dx/D : (throwInTeam==='H'?1:-1);
    const dirZ = D>0.01 ? dz/D : 0;
    tx = thrower.pos.x + dirX * MIN_DIST;
    tz = thrower.pos.z + dirZ * MIN_DIST;
    D = MIN_DIST;
    dx = tx - thrower.pos.x; dz = tz - thrower.pos.z;
  }

  if(D > MAX_DIST){ tx=thrower.pos.x + dx/D*MAX_DIST; tz=thrower.pos.z + dz/D*MAX_DIST; }

  // Zajistíme, že míč přistane min. 5m od každé touchline (aby nevyvolal okamžitý nový aut)
  tx = clamp(tx, -HX+3, HX-3);
  tz = clamp(tz * Math.sign(throwZ), -HZ+5, HZ-5) * (Math.abs(tz)>0.01 ? Math.sign(tz) : 1);
  tz = clamp(tz, -HZ+5, HZ-5);
  throwBallTo(tx, tz);
}
// TAP-TO-PASS + CROSS — ODSTRANĚNO.
// Přihrávky a centryy jsou dostupné výhradně přes tlačítko PASS.
// Dotyk na trávník nebo spoluhráče v engine pointerdown handleru nedělá nic.

// ============================================================
//  GÓLOVÉ OSLAVY (2026-09-23) — střelec doběhne k rohovému praporku (čistě čelní kamera),
//  spoluhráči doběhnou se stop-rádiem 1.5 m (neprotnou se), náhodný Mixamo klip
//  celebration1-8 (1-5 přehráno jednou, 6-8 ve 4s smyčce) — teprve PAK naskočí filmový
//  5s Goal Replay (viz scoreGoal()/finishGoalCelebration()/startInstantReplay()).
// ============================================================
let _celebPlayers = [];       // hráči zapojení do oslavy (scorer + spoluhráči) — pro kickoffPositions reset
let celebActive = false;
let celebStartMs = 0;
let celebPhase: 'run' | 'clip' = 'run';
let celebScorer: any = null;
let celebTeam: 'H' | 'A' = 'H';
let celebClipKey: string | null = null;  // 'celebration1'..'celebration8' vybrané pro tenhle gól
let celebClipIsLoop = false;             // true pro celebration6/7/8 (4s smyčka), false pro 1-5 (jednou)
let celebClipT = 0;                      // odpočet klipové fáze
let celebRunT = 0;                       // odpočet doběhové fáze
let celebTargetX = 0, celebTargetZ = 0;  // roh, ke kterému střelec běží
const CELEB_RUN_SPEED = 6.2;
const CELEB_TEAMMATE_SPEED = 5.4;
const CELEB_STOP_RADIUS = 1.5;           // spoluhráči se zastaví 1.5 m od střelce — neprotnou se
const CELEB_RUN_MAX_T = 1.0;             // max délka doběhu, i kdyby střelec ještě nedosáhl praporku
const CELEB_LOOP_DURATION = 2.0;         // celebration6/7/8 hrají přesně 4s ve smyčce

// Spustí gólovou oslavu: střelec vyběhne k rohovému praporku, spoluhráči k němu doběhnou.
function startGoalCelebration(scorer: 'H'|'A', scorerPlayer: any){
  celebTeam = scorer;
  celebScorer = scorerPlayer || null;

  if(!celebScorer){
    // Záložní chování bez zjištěného střelce (edge-case) — rovnou pokračuj Goal Replayem.
    _celebPlayers = [];
    startInstantReplay(scorer);
    return;
  }

  celebActive = true;
  celebStartMs = Date.now();
  // EA: gólová karta + lower-third naskočí HNED a drží přes oslavu (offline; online beze změny).
  if(!config.online){ try{ showTVGoalSequence(scorer); }catch(e){} }
  celebPhase = 'run';
  celebRunT = 0;
  celebClipKey = null; celebClipIsLoop = false; celebClipT = 0;

  // Roh, ke kterému střelec běží — branka, kterou právě vstřelil, na straně (±Z), na
  // které se právě nachází (nebo +Z jako výchozí, je-li přesně na ose hřiště).
  celebTargetX = scorer==='H' ? HX : -HX;
  celebTargetZ = Math.abs(celebScorer.pos.z) > 0.3 ? Math.sign(celebScorer.pos.z)*HZ : HZ;

  const ids=['btnThrough','btnPass','btnSprint','btnShoot','joyZone','miniMap','mmBar'];
  ids.forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display='none'; });
  aimArrow.visible=false; helpRing.visible=false;

  // 2026-09-27 (user report: "hráči vyběhnou někam za banner, ať běží jen ten co dal gól a
  // zbytek stojí") — this used to send the WHOLE outfield roster (roster.filter(!isGK), up
  // to 10 players) sprinting to the corner together. updateGoalCelebrationPhase() runs
  // INSTEAD of the normal per-frame simulation while a celebration is active (see its
  // comment above), so every one of those ~10 players was being driven every frame by
  // _celebStepTowards() toward the same corner-flag target, off in whatever direction that
  // corner happens to be relative to the fixed celebration camera framing — often reading
  // as the whole team running off past the HUD/scoreboard rather than one clear scorer
  // celebration. Now only the scorer is added to _celebPlayers, so only they run to the
  // corner and play the celebration clip; every other player on the pitch (teammates,
  // opponents, both GKs) is simply never touched by this phase and stays exactly where
  // they were when the goal went in.
  // 2026-11-24 (FC Mobile parity, rozbor videa po 0.2 s): po gólu se ke střelci seběhnou 3 nejbližší
  // spoluhráči (obklopí ho v kruhu), zbytek hřiště (soupeři, brankáři, ostatní) stojí a dýchá
  // v idle (dřív zamrzli v poslední póze).
  _celebMates = players.filter((q:any)=> q!==celebScorer && q.team===scorer && !q.isGK && q.mesh)
    .sort((a:any,b:any)=> Math.hypot(a.pos.x-celebScorer.pos.x,a.pos.z-celebScorer.pos.z) - Math.hypot(b.pos.x-celebScorer.pos.x,b.pos.z-celebScorer.pos.z))
    .slice(0,3);
  // kruh spoluhráčů je ZA střelcem (směrem od kamery, která stojí před ním u praporku), ať nikdo nestojí v záběru
  const _cdx = celebTargetX - celebScorer.pos.x, _cdz = celebTargetZ - celebScorer.pos.z;
  const _baseAng = Math.atan2(-_cdz, -_cdx);
  _celebMates.forEach((q:any,i:number)=>{ q._celebAng = _baseAng + (i-1)*0.75; q._celebClipDone = false; });
  _celebPlayers = [celebScorer, ..._celebMates];
  celebScorer.isCelebrating = true; celebScorer.celebrationTimer = CELEB_RUN_MAX_T;
}
let _celebMates: any[] = [];
// Všichni, kdo se oslavy neúčastní, jen stojí v idle (ožijí, ale nikam nejdou).
function _celebIdleOthers(dt: number){
  for(const q of players as any[]){
    if(_celebPlayers.includes(q) || !q.anim) continue;
    try{ q.vel.set(0,0,0); q.anim.playBase(q.isGK ? 'gkIdle' : 'idleStand', { timeScale: 1 }); q.anim.update(dt); }catch(e){}
  }
}

// Náhodný Mixamo klip pro oslavu: celebration1-5 přehráno jednou, celebration6-8 ve 4s smyčce.
function _pickCelebrationClip(){
  // jen skutečně načtené klipy (nenačtený klip = T-pose / běh na místě)
  const _ok:number[] = []; for(let i=1;i<=14;i++){ if(![1,2,4,6,7,9].includes(i) && getClip('celebration'+i)) _ok.push(i); } // 1,2,4,7,9 obsahují chvíle s rukama rozpaženýma do T (vypadá jako T-pose)
  const _f = (typeof window!=='undefined') ? (window as any).__celebForce : 0;
  const n = _f ? _f : (_ok.length ? _ok[Math.floor(Math.random()*_ok.length)] : 1); // 1..14 (12-14 = Rohr mocap)
  // 1-5 a 9-11 (uzivatelem pridane, 2026-09-26) hrajou jednou; jen 6-8 jsou 4s smyčka.
  return { key: 'celebration'+n, loop: n>=6 && n<=8 };
}

// Posune hráče o kus směrem k (tx,tz) danou rychlostí; vrátí zbývající vzdálenost k cíli.
function _celebStepTowards(p: any, tx: number, tz: number, speed: number, dt: number){
  const dx = tx-p.pos.x, dz = tz-p.pos.z;
  const d = Math.hypot(dx,dz);
  if(d < 0.08){ p.vel.set(0,0,0); return 0; }
  const nx=dx/d, nz=dz/d;
  const step = Math.min(speed*dt, d);
  p.pos.x += nx*step; p.pos.z += nz*step;
  p.vel.set(nx*speed, 0, nz*speed);
  p.face.set(nx,0,nz);
  if(p.mesh){ p.mesh.position.set(p.pos.x,0,p.pos.z); p.mesh.rotation.y = Math.atan2(p.face.x,p.face.z); }
  return d - step;
}

// Vola se KAZDY snimek z frame() MISTO bezne simulace, dokud celebActive===true (viz
// zapojení ve frame() nad hlavní smyčkou, stejný vzor jako replayActive).
function updateGoalCelebrationPhase(dt: number){
  stepGoalBall(dt);
  const p = celebScorer;
  if(!p){ celebActive=false; startInstantReplay(celebTeam); return; }

  if(celebPhase==='run'){
    celebRunT += dt;
    const remaining = _celebStepTowards(p, celebTargetX, celebTargetZ, CELEB_RUN_SPEED, dt);
    if(p.anim){
      // Celebration run is a fixed sprint toward the corner flag, not user/AI-controlled —
      // p.sprinting isn't meaningful here, so use the sprint-speed timeScale directly.
      p.anim.playBase(pickLocomotionKey(p.face, p.vel, p.vel.length()), { timeScale: 1.15 });
      p.anim.update(dt);
    }
    // Spoluhráči běží ke střelci a zastaví se v kruhu 1.7 m od něj (neprotnou se).
    for(const m of _celebMates){
      const tx = p.pos.x + Math.cos(m._celebAng)*1.9, tz = p.pos.z + Math.sin(m._celebAng)*1.9;
      const rem = _celebStepTowards(m, tx, tz, CELEB_TEAMMATE_SPEED + 1.2, dt);
      if(m.anim){
        m.anim.playBase(rem > 0.25 ? pickLocomotionKey(m.face, m.vel, m.vel.length()) : 'idleStand', { timeScale: 1.2 });
        m.anim.update(dt);
      }
    }
    _celebIdleOthers(dt);
    ball.position.copy(ballPos);
    updateNameTags();
    updateCelebrationCamera(dt);
    renderer.render(scene,camera);

    if(remaining<=0.15 || celebRunT>=CELEB_RUN_MAX_T){
      // Doběhli jsme k praporku (nebo vypršel čas doběhu) — vyber a spusť oslavný klip.
      const pick = _pickCelebrationClip();
      celebClipKey = pick.key; celebClipIsLoop = pick.loop;
      p.vel.set(0,0,0);
      if(p.anim){
        if(celebClipIsLoop){
          p.anim.playBase(celebClipKey, { timeScale: 1 });
          celebClipT = CELEB_LOOP_DURATION;
        } else {
          p.anim.playAction(celebClipKey, {});
          const clip = getClip(celebClipKey);
          celebClipT = clip ? clamp(clip.duration, 0.4, 2.0) : 1.8;
        }
      } else {
        celebClipT = celebClipIsLoop ? CELEB_LOOP_DURATION : 1.8;
      }
      celebPhase = 'clip';
      // Spoluhráči se otočí ke střelci a každý slaví jiným klipem (objetí / ruce nahoru).
      const pool = ['celebration3','celebration5','celebration10','celebration11','celebration12','celebration13','celebration14']
        .filter(k => k !== celebClipKey && getClip(k));
      _celebMates.forEach((m:any,i:number)=>{
        m.vel.set(0,0,0);
        const fx = p.pos.x-m.pos.x, fz = p.pos.z-m.pos.z, fl = Math.hypot(fx,fz) || 1;
        m.face.set(fx/fl,0,fz/fl);
        if(m.mesh) m.mesh.rotation.y = Math.atan2(m.face.x, m.face.z);
        const k = pool.length ? pool[(i*3 + Math.floor(Math.random()*pool.length)) % pool.length] : null;
        if(m.anim && k){ try{ const cd = getClip(k)?.duration || 2; m.anim.playAction(k, { duration: Math.max(1.0, Math.min(cd, celebClipT - 0.15)) }); }catch(e){} }
      });
    }
    return;
  }

  // fáze 'clip' — oslavný klip hraje (jednou, nebo ve 4s smyčce); kamera zůstává čelně na střelci.
  celebClipT -= dt;
  if(p.anim) p.anim.update(dt);
  for(const m of _celebMates){ if(m.anim){ try{ m.anim.update(dt); }catch(e){} } }
  _celebIdleOthers(dt);
  ball.position.copy(ballPos);
  updateNameTags();
  updateCelebrationCamera(dt);
  renderer.render(scene,camera);

  if(celebClipT<=0) finishGoalCelebration();
}

// Oslava skončila — teprve TEĎ naskočí filmový 5s Goal Replay (zadání: "Pak se spustí
// 5s Goal Replay"), přesně stejný mechanismus jako dřív (viz startInstantReplay()).
// Klik/tap KAMKOLIV na obrazovku během oslavy ji hned přeskočí (malá pojistka 0.35 s,
// aby ji neukončil dotek, kterým hráč právě vstřelil gól).
document.getElementById('wrap')?.addEventListener('pointerdown', ()=>{
  if(celebActive && Date.now()-celebStartMs > 350) finishGoalCelebration();
});
// 2026-11-22: EA FC Mobile po gólu žádný replay nehraje (oslava střelce -> wipe s logem -> výkop).
// Offline zápasy ho proto přeskakují; online PvP zůstává beze změny (síťový replay protokol).
const AUTO_REPLAY_OFFLINE = true;
function _showGoalWipe(){
  try{
    const wrap = document.getElementById('wrap'); if(!wrap) return;
    const w = document.createElement('div'); w.className='ea-wipe';
    w.innerHTML = '<img src="/logo.png" alt=""><span>BAZANT SOCCER</span>';
    wrap.appendChild(w);
    setTimeout(()=>{ try{ w.remove(); }catch(e){} }, 1500);
  }catch(e){}
}
function finishGoalCelebration(){
  celebActive = false;
  _celebPlayers.forEach((t:any)=>{ t.isCelebrating=false; t.celebrationTimer=0; });
  if(!config.online && !AUTO_REPLAY_OFFLINE){
    replayBuffer.length = 0;
    replayPendingScorer = celebTeam;
    _showGoalWipe();
    freeze = 1.1;          // endGoalSequence() ve frame() se zavolá, až freeze dojde
    return;
  }
  _showGoalWipe();
  startInstantReplay(celebTeam);
}

// Čistě čelní pohled na běžícího/slavícího střelce (žádný nadhled) — "kamera střihne
// ČISTĚ ZEPŘEDU" dle zadání.
function updateCelebrationCamera(dt: number){
  const p = celebScorer;
  if(!p || !p.mesh) return;
  let fx=p.face.x, fz=p.face.z;
  if(Math.hypot(fx,fz)<0.05){ fx = celebTeam==='H'?1:-1; fz=0; }
  // střed skupiny (střelec + spoluhráči) — kamera míří na skupinu, ne na jednoho hráče
  let cx=p.pos.x, cz=p.pos.z, n=1;
  if(celebPhase==='clip'){ for(const m of _celebMates){ cx+=m.pos.x; cz+=m.pos.z; n++; } }
  cx/=n; cz/=n;
  const dist = celebPhase==='clip' ? 8.2 : 9.0;
  // mírně z boku, ať je vidět objetí (jako záběr za brankou ve videu)
  // 2026-11-26: kamera nikdy za brankovou/lajnu do tribuny (dřív stála PŘED střelcem = ve zdi/tribuně).
  // Stojí na straně hřiště (ke středu), takže tribuny jsou v pozadí.
  let tx=-cx, tz=-cz; const tl=Math.hypot(tx,tz)||1; tx/=tl; tz/=tl;
  const camX = clamp(cx + (tx + (-tz)*0.35)*dist, -HX-1.5, HX+1.5);
  const camZ = clamp(cz + (tz + tx*0.35)*dist, -HZ-1.5, HZ+1.5);
  const k = Math.min(1,dt*(celebPhase==='clip'?3.2:5));
  camera.position.x += (camX-camera.position.x)*k;
  camera.position.y += ((celebPhase==='clip'?2.2:2.8)-camera.position.y)*k;
  camera.position.z += (camZ-camera.position.z)*k;
  camera.lookAt(cx, 1.5, cz);
}

// updateCelebrations (per-frame v normální simulaci) už není potřeba — celá oslava teď
// běží ve vlastní frame() větvi (viz celebActive výše, stejný vzor jako replayActive).
// Ponechána jako no-op stub, ať zůstane beze změny existující volání v hlavní smyčce.
function updateCelebrations(_dt){ /* nic — viz updateGoalCelebrationPhase() */ }

// AI heads the ball: attackers toward goal, defenders clear it away
function aiHeader(p){
  if(p._headCd>0) return; p._headCd=0.55;
  const oppGoalX=p.team==='H'?HX:-HX, ownGoalX=-oppGoalX;
  const attackingCtx = Math.abs(ballPos.x-oppGoalX) < Math.abs(ballPos.x-ownGoalX);
  if(attackingCtx){
    let dx=oppGoalX-ballPos.x, dz=(Math.random()-0.5)*GMZ - ballPos.z;
    const l=Math.hypot(dx,dz)||1; ballVel.set(dx/l*22, 2.0, dz/l*22);
  } else {
    ballVel.set((ownGoalX>0?-1:1)*16, 5.5, (Math.random()-0.5)*10);
  }
  ballGravScale=1; ballCurve=0; controller=null; ballPossessionCd=0.3; lastTouchTeam=p.team;
  triggerKick(p, 'header'); // OPRAVA: nastaví lastTouchPlayer na skutečného střelce hlavičky
  if(p.jy<0.05) p.jvy=6.0;
  sfxKick();
}
// user header/volley via SHOOT (on goal) or PASS (down to a teammate)
function tryUserHeader(mode){
  const p=userPlayer; if(!p||controller) return false;
  if(ballPos.y<1.3) return false;
  const d=Math.hypot(p.pos.x-ballPos.x, p.pos.z-ballPos.z);
  if(d>2.5) return false;
  if(p.jy<0.05) p.jvy=6.2;
  const oppGoalX=p.team==='H'?HX:-HX;
  if(mode==='shoot'){
    let dx=oppGoalX-ballPos.x, dz=-ballPos.z*0.3; const l=Math.hypot(dx,dz)||1;
    ballVel.set(dx/l*26, 3.2, dz/l*26);
  } else {
    const m=nearestPlayer(p.team, p.pos.x+p.face.x*12, p.pos.z+p.face.z*12, true);
    let tx=m?m.pos.x:p.pos.x+p.face.x*10, tz=m?m.pos.z:p.pos.z+p.face.z*10;
    let dx=tx-ballPos.x, dz=tz-ballPos.z; const l=Math.hypot(dx,dz)||1;
    ballVel.set(dx/l*16, 1.6, dz/l*16);
  }
  ballGravScale=1; ballCurve=0; controller=null; ballPossessionCd=0.3; lastTouchTeam=p.team;
  triggerKick(p, 'header'); sfxKick();
  return true;
}
// first-time volley / tap-in: strike a loose or bouncing ball without trapping it
function volleyStrike(p){
  const gx=p.team==='H'?HX:-HX;
  let dx, dz;
  if(p===userPlayer){ dx=aimDir.x; dz=aimDir.z; }                 // user aims with the arrow
  else { dx=gx-ballPos.x; dz=(Math.random()-0.5)*GMZ*1.2 - ballPos.z; }
  const l=Math.hypot(dx,dz)||1; dx/=l; dz/=l;
  const lift = ballPos.y>1.0 ? 5.0 : 2.6;                          // loft a true volley
  const speed=37;
  ballVel.set(dx*speed, lift, dz*speed);
  ballGravScale=1; ballCurve=0; controller=null; ballPossessionCd=0.3; lastTouchTeam=p.team;
  lastShot={ team:p.team, goalX:gx, type:'volley', fromDist:Math.abs(gx-ballPos.x), evaluated:false, outcome:'miss' };
  if(p.jy<0.05 && ballPos.y>1.6) p.jvy=5.2;
  triggerKick(p); sfxKick();
}
function tryVolley(p){
  if(controller) return false;                                     // only loose balls
  const d=Math.hypot(p.pos.x-ballPos.x, p.pos.z-ballPos.z);
  if(d>2.4 || ballPos.y>3.4) return false;
  volleyStrike(p);
  return true;
}
// per-frame: leap to contest a high ball; AI auto-heads when it can reach
function updateAerials(dt){
  if(aerialTimer>0) aerialTimer-=dt; else aerialActive=false;
  const airborne = ballPos.y>1.25 && !controller;
  for(const p of players){
    if(p._headCd>0) p._headCd-=dt;
    if(!airborne) continue;
    const d=Math.hypot(p.pos.x-ballPos.x, p.pos.z-ballPos.z);
    if(d<2.3 && ballPos.y>1.5 && ballPos.y<3.7 && p.jy<0.05 && p.jvy<=0) p.jvy=6.2; // leap
    if(p!==userPlayer && !p.isGK){
      const headH=p.jy+2.0;
      if(d<1.7 && Math.abs(ballPos.y-headH)<0.95) aiHeader(p);
    }
  }
  // AI quick volleys / tap-ins on loose or bouncing balls in the attacking box
  if(!controller && ballPos.y<2.6){
    for(const p of players){
      if(p.isGK || p===userPlayer || p._headCd>0) continue;
      const gx=p.team==='H'?HX:-HX;
      if(Math.abs(ballPos.x-gx) > BOX_D+3 || Math.abs(ballPos.z) > BOX_W*0.6) continue;  // only near opp goal
      const d=Math.hypot(p.pos.x-ballPos.x, p.pos.z-ballPos.z);
      if(d<1.9 && Math.random()<0.6){ p._headCd=0.5; volleyStrike(p); break; }
    }
  }
}

// ============================================================
//  GOAL SEQUENCE
// ============================================================
let goalScorer=null;

// ============================================================
//  3D INSTANT REPLAY — filmovy opakovany zaber golu (5s buffer + 3 kamery)
// ============================================================
const REPLAY_BUFFER_SECONDS = 5;             // kolik sekund hry se porad drzi v bufferu
let replayBuffer = [];                       // rolling buffer: {t, bx,by,bz,brx,bry,brz, pl:[{...}]}
let replayActive = false;                    // true = frame() prehrava buffer misto bezne simulace
let replayPlaybackT = 0;                     // pozice prehravani uvnitr bufferu (0..delka bufferu)
const REPLAY_CAMERAS = ['gameplay','behindGoal','wideTribune','trackScorer']; // 'gameplay' = VYCHOZI: nas klasicky takticky nadhled, ze ktereho hrac bezne hraje
let _rcInit=false; const _rcPos=new THREE.Vector3(), _rcLook=new THREE.Vector3();
let replayProg = 0;                          // 0..1 pozice v aktualnim prehravani (pro FC Mobile kamery/zpomaleni)
let replayCamIdx = 0;                        // index aktualniho kameroveho uhlu (cykluje po kazde smycce)
let replayScorerTeam = 'H';                  // ktery tym skoroval (pro vyber strany brany)
let replayScorerIdx = -1;                    // index strelce v poli `players` (pro sledovaci kameru)
let replayPendingScorer = null;              // scorer param pro showTVGoalSequence az po ukonceni replaye
// ── ONLINE PvP (gólový 3D replay, 2026-08-28) ─────────────────────────────────────────
let replayIsController = true;    // true = TENHLE klient řídí kamery/konec (vždy "střelec"; !online vždy true)
let onlineReplaySeq = 0;          // edge-detect čítač pro PvpReplayState (viz publishReplayCam/endInstantReplay/applyRemoteReplay)
let onlineReplayEndPending = false; // 2026-09-13: pojistka proti pořadí zpráv mezi kanály --
                                     // pokud 'active:false' dorazí přes applyRemoteReplay DŘÍV,
                                     // než tenhle klient vůbec spustí svůj vlastní replay (síťové
                                     // pořadí není garantované), signál by se jinak ztratil navždy
                                     // a druhá strana by zůstala zaseknutá donekonečna -- viz
                                     // startInstantReplay() (spotřebuje ho) a applyRemoteReplay().
let pendingGuestGoalEvt = null;   // guest: poslední PvpMatchEvent (gól) čekající na zobrazení, viz applyRemoteMatchEvent/endInstantReplay
const replayOverlayEl = document.getElementById('replayOverlay');
if(replayOverlayEl){
  // Klik KAMKOLIV na plochu obrazovky (overlay pokryva cely #wrap) replay NIKDY
  // neukonci ani nezavre — jen prepne Three.js kameru na dalsi filmovy uhel v rade
  // (viz REPLAY_CAMERAS), takze hrac muze klikanim cyklovat mezi kamerami dokola.
  replayOverlayEl.addEventListener('click', ()=>{
    // ONLINE PvP: replay smí kamerou cyklovat kliknutím VÝHRADNĚ "střelec" (viz zadání) --
    // druhá strana (divák) svůj replayIsController nikdy nemá true (viz startInstantReplay),
    // takže jí klik na plochu neudělá nic; kamery dostává výhradně ze sítě (applyRemoteReplay).
    if(!replayActive || !replayIsController) return;
    replayCamIdx = (replayCamIdx+1) % REPLAY_CAMERAS.length;
    publishReplayCam();
  });
  // VYHRADNE tlacitko [Pokracovat] definitivne zastavi replay a preda stafetu
  // klasicke TV tabulce strelce — ma vlastni listener se stopPropagation, aby klik
  // na nej nespustil i cykleni kamery z handleru overlaye vyse (bubbling).
  const replayContinueBtnEl = document.getElementById('replayContinueBtn');
  if(replayContinueBtnEl){
    replayContinueBtnEl.addEventListener('click', (e)=>{
      e.stopPropagation();
      if(replayActive && replayIsController) endInstantReplay(false);
    });
  }
}

// Zaznamena JEDEN snimek (mic + vsichni hraci z pole `players`) do rolling bufferu a
// zahodi vse starsi nez REPLAY_BUFFER_SECONDS — vola se kazdy snimek behem normalni hry
// (viz konec frame()), NIKDY behem sameho prehravani replaye.
function captureReplayFrame(){
  // Během oslavy hráči běží k rohu/obklopují střelce -- do replaye patří jen akce před gólem, takže se
  // pozice hráčů z posledního snímku před oslavou zachovají (mění se jen míč v síti).
  const _prev = replayBuffer.length ? replayBuffer[replayBuffer.length-1] : null;
  const pl = (celebActive && _prev) ? _prev.pl : players.map(p=>{
    // Real mixer clip + its elapsed time, when one is actually driving the pose right now
    // (null during a suspended procedural skill move — see player-anim.ts's
    // getActiveClip()) — this is what makes the Goal Replay show the actual animation
    // (jog/pass/shoot/tackle/...) instead of a stiff mannequin frozen from the neck down.
    const av = p.anim ? p.anim.getActiveClip() : null;
    return {
      x:p.mesh.position.x, y:p.mesh.position.y, z:p.mesh.position.z, ry:p.mesh.rotation.y,
      bx:p.body?p.body.rotation.x:0, bz:p.body?p.body.rotation.z:0,
      llx:p.lLeg?p.lLeg.rotation.x:0, llz:p.lLeg?p.lLeg.rotation.z:0,
      rlx:p.rLeg?p.rLeg.rotation.x:0, rlz:p.rLeg?p.rLeg.rotation.z:0,
      lax:p.lArm?p.lArm.rotation.x:0, laz:p.lArm?p.lArm.rotation.z:0,
      rax:p.rArm?p.rArm.rotation.x:0, raz:p.rArm?p.rArm.rotation.z:0,
      ak: av ? av.key : null, at: av ? av.time : 0,
    };
  });
  replayBuffer.push({
    t: time,
    bx: ball.position.x, by: ball.position.y, bz: ball.position.z,
    brx: ball.rotation.x, bry: ball.rotation.y, brz: ball.rotation.z,
    pl,
  });
  while(replayBuffer.length > 1 && (time - replayBuffer[0].t) > REPLAY_BUFFER_SECONDS) replayBuffer.shift();
}

// Filmova kamera pro replay — 3 cyklujici uhly: zpoza brany, siroky tribunovy pohled,
// detailni sledovacka na strelce. Vola se KAZDY snimek prehravani, POTE co updateReplay()
// uz nastavil pozice hracu/mice podle aktualniho bodu bufferu.
function updateReplayCamera(){
  const dirSign = replayScorerTeam==='H' ? 1 : -1;
  const goalX = dirSign*HX;
  const mode = REPLAY_CAMERAS[replayCamIdx % REPLAY_CAMERAS.length];
  if(!config.online){
    // Replay jako TV záznam: plynulá kamera ze strany sleduje míč tak, aby byli vidět hráči kolem akce;
    // v závěru (zpomalená střela) plynule najede na zblízka za branku.
    const bx=ball.position.x, bz=ball.position.z;
    let tx, ty, tz, lx, ly, lz;
    if(replayProg < 0.62){
      const fx = clamp(bx - dirSign*9, -HX+6, HX+4);
      tx = fx; ty = 11; tz = bz*0.6 + 25;
      lx = bx + dirSign*3; ly = 1.2; lz = bz;
    } else {
      tx = goalX + dirSign*8; ty = 3.2; tz = bz*0.5 + 9;
      lx = bx; ly = 1.2; lz = bz;
    }
    if(!_rcInit){ _rcPos.set(tx,ty,tz); _rcLook.set(lx,ly,lz); _rcInit=true; }
    _rcPos.x += (tx-_rcPos.x)*0.09; _rcPos.y += (ty-_rcPos.y)*0.09; _rcPos.z += (tz-_rcPos.z)*0.09;
    _rcLook.x += (lx-_rcLook.x)*0.14; _rcLook.y += (ly-_rcLook.y)*0.14; _rcLook.z += (lz-_rcLook.z)*0.14;
    camera.position.copy(_rcPos);
    camera.lookAt(_rcLook);
    return;
  }
  if(mode==='gameplay'){
    // VYCHOZI pohled smycky: presne nas klasicky takticky nadhled shora (viz
    // updateCamera / "broadcast side cam"), ze ktereho hrac zapas normalne hraje —
    // sleduje aktualni (interpolovanou) pozici mice behem replaye.
    const lookx = clamp(ball.position.x, -HX+6, HX-6);
    const lookz = clamp(ball.position.z*0.7, -HZ+8, HZ-8);
    camera.position.set(lookx*0.6, 44, lookz + 64);
    camera.lookAt(lookx, 2, lookz);
  } else if(mode==='behindGoal'){
    camera.position.set(goalX + dirSign*8.5, 2.3, ball.position.z*0.4);
    camera.lookAt(goalX - dirSign*4, 1.3, ball.position.z*0.5);
  } else if(mode==='trackScorer' && replayScorerIdx>=0 && players[replayScorerIdx] && players[replayScorerIdx].mesh){
    const sp = players[replayScorerIdx].mesh.position;
    camera.position.set(sp.x - dirSign*5, 3.4, sp.z + 6.5);
    camera.lookAt(sp.x, 1.5, sp.z);
  } else {
    // 'wideTribune' i fallback (napr. strelec neznamy) — siroky zaber z hlavni tribuny
    camera.position.set(goalX*0.35, 32, 56);
    camera.lookAt(goalX*0.55, 1.5, ball.position.z*0.3);
  }
}

// Spusti se hned po vstreleni golu (viz scoreGoal): okamzite zastavi hru, schova joystick
// a tlacitka, a zacne dokola prehravat poslednich 5s z replayBuffer s cyklicimi kamerami.
// Klasicka TV tabulka strelce (showTVGoalSequence) se ukaze TEPRVE po kliknuti na
// tlacitko [Pokracovat] (viz endInstantReplay) — presne podle zadani.
function startInstantReplay(scorer){
  replayPendingScorer = scorer;
  const isGuestDevice = !!(config.online && config.online.isHost === false);
  if(replayBuffer.length < 8){
    // Nedost zaznamenanych snimku (gol behem prvni vteriny zapasu apod.) — preskoc
    // rovnou na klasickou TV tabulku, replay by stejne nemel co prehrat.
    freeze = 5.0;
    // GUEST: nemá lokální goalScorer/roster foto -- bohatou kartu ukáže samo
    // applyRemoteMatchEvent(), jakmile dorazí match_events (viz tam).
    if(!isGuestDevice) showTVGoalSequence(scorer);
    // Tahle strana svůj replay vůbec nespustila -- případný nekonzumovaný konec z
    // minulého gólu by jinak omylem předčasně ukončil příští replay (viz výše).
    onlineReplayEndPending = false;
    return;
  }
  // ONLINE PvP (2026-08-28): urči, KDO řídí tenhle replay -- vždy a jen "střelec" (viz
  // zadání). Když online neni (single-player/lokální kamarádský zápas), je controllerem
  // vždy tenhle klient sám (chování beze změny).
  replayIsController = !config.online || (config.online.isHost ? scorer==='H' : scorer==='A');
  replayActive = true;
  _rcInit = false;
  replayPlaybackT = 0;
  replayCamIdx = 0;
  replayScorerTeam = scorer;
  if(isGuestDevice){
    // GUEST nikdy nemá goalScorer (jen host lokálně detekuje góly) -- pro 'trackScorer'
    // kameru zkus najít střelce podle už přijatého match_events čísla dresu, jinak jako
    // rozumný odhad použij guestova právě ovládaného hráče (skoro vždy je to střelec).
    let idx = -1;
    if(pendingGuestGoalEvt && typeof pendingGuestGoalEvt.num === 'number'){
      idx = players.findIndex(p=>p.team===scorer && p.num===pendingGuestGoalEvt.num);
    }
    if(idx < 0){ const ap = activeAwayPlayer(); idx = ap ? players.indexOf(ap) : -1; }
    replayScorerIdx = idx;
  } else {
    replayScorerIdx = goalScorer ? players.indexOf(goalScorer) : -1;
  }
  const ids=['btnThrough','btnPass','btnSprint','btnShoot','joyZone','miniMap','mmBar'];
  ids.forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display='none'; });
  const nameLayerEl = document.getElementById('nameLayer');
  if(nameLayerEl) nameLayerEl.style.display='none';
  players.forEach(p=>{ if(p.staminaBarGroup) p.staminaBarGroup.visible=false; });
  if(replayOverlayEl) replayOverlayEl.classList.add('show');
  const contBtnEl = document.getElementById('replayContinueBtn');
  // Divák (nestřelec) nesmí mít k dispozici [Pokračovat] -- replay mu ukončí střelec
  // (viz endInstantReplay/applyRemoteReplay), on jen sleduje.
  if(contBtnEl) contBtnEl.style.display = replayIsController ? '' : 'none';
  if(config.online && replayIsController){
    onlineReplaySeq++;
    try{ config.online.onLocalReplay && config.online.onLocalReplay({ seq: onlineReplaySeq, scorer, active:true, camIdx:0 }); }catch(e){}
  }
  if(onlineReplayEndPending){
    // Peer uz mezitim poslal konec (viz applyRemoteReplay), driv nez jsme tenhle
    // replay vubec spustili -- ukonci hned, at druha strana nezustane zasekla.
    onlineReplayEndPending = false;
    endInstantReplay(true);
  }
}
// ONLINE PvP: pošle aktuální kameru replaye druhé straně -- volá se z manuálního kliku i
// z updateReplay()'s auto-cyklu, VÝHRADNĚ na straně controllera (viz startInstantReplay).
function publishReplayCam(){
  if(!(config.online && replayIsController)) return;
  onlineReplaySeq++;
  try{ config.online.onLocalReplay && config.online.onLocalReplay({ seq: onlineReplaySeq, scorer: replayScorerTeam, active:true, camIdx: replayCamIdx }); }catch(e){}
}

// Uzivatel klikl na tlacitko [Pokracovat] (jedina cesta ven z replaye) — ukonci
// replay, zahod buffer, vrat herni UI a TEPRVE TED ukaz klasickou TV tabulku strelce
// (freeze dobehne jejich ~5s a pak endGoalSequence() zresetuje hrace na stred — viz frame()).
function endInstantReplay(fromRemote){
  replayActive = false;
  replayBuffer.length = 0;
  if(replayOverlayEl) replayOverlayEl.classList.remove('show');
  const ids=['btnThrough','btnPass','btnSprint','btnShoot','joyZone','miniMap','mmBar'];
  ids.forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display=''; });
  const nameLayerEl = document.getElementById('nameLayer');
  if(nameLayerEl) nameLayerEl.style.display='';
  updateNameTags(); // resynchronizuje jmenovky/pace bary na skutecne (zamrznute) p.pos
  if(config.online && replayIsController && !fromRemote){
    // Jsme střelec, končíme replay lokálně (klik na [Pokračovat]) -- rozešli to i druhé
    // straně, ať její replay skončí VE STEJNÝ moment (zadání: "replay skončí na obou
    // telefonech naráz"), ne až sama dohraje svůj vlastní cyklus.
    onlineReplaySeq++;
    try{ config.online.onLocalReplay && config.online.onLocalReplay({ seq: onlineReplaySeq, scorer: replayScorerTeam, active:false, camIdx: replayCamIdx }); }catch(e){}
  }
  freeze = 5.0;
  if(config.online && config.online.isHost === false){
    // GUEST: nuluj rychlosti VŠECH hráčů, ať sdílená freeze>0 větev ve frame() (běží teď i
    // pro guesta, protože freeze je sdílený modulový stav) neintegruje pohyb podle
    // zastaralé (poslední dead-reckoning odhadnuté) rychlosti -- guestovi hráči mají po
    // dobu freeze zůstat vizuálně STOJÍCÍ, přesně jako hostovi, dokud nedorazí skutečný
    // 'kickoff' snapshot (viz applyOnlineGuestFrame). A dorovnej `resetPending`, který
    // jinak nastavuje VÝHRADNĚ scoreGoal() (host-only) -- bez toho by endGoalSequence()
    // na guestovi na zlomek vteřiny (než dorazí hostovo tvrdé sync) zobrazila výkop
    // špatného týmu.
    for(const p of players){ p.vel.set(0,0,0); }
    resetPending = (replayScorerTeam==='H') ? 'A' : 'H';
    // GUEST: použij bohatou TV kartu naplněnou z match_events (foto/staty střelce) --
    // lokální goalScorer/roster data guest nikdy nemá, viz showGuestGoalCard.
    if(pendingGuestGoalEvt){ try{ showGuestGoalCard(pendingGuestGoalEvt); }catch(e){} pendingGuestGoalEvt = null; }
  } else if(!config.online){
    freeze = 1.2;   // 2026-11-23: EA flow -> replay -> wipe -> kickoff (žádná TV tabulka)
  } else {
    showTVGoalSequence(replayPendingScorer);
  }
}

// Vola se z frame() MISTO bezne simulace, dokud replayActive===true. Interpoluje mezi
// dvema nejblizsimi zaznamenanymi snimky (plynule prehravani i pri jinem FPS nez pri
// nahravani) a po kazdem dokoncenem 5s okruhu prepne na dalsi kamerovy uhel.
let _lastReplayT=0;
function updateReplay(dt){
  if(replayBuffer.length < 2){ endInstantReplay(false); return; }
  const bufStart = replayBuffer[0].t;
  const bufEnd = replayBuffer[replayBuffer.length-1].t;
  const dur = Math.max(0.05, bufEnd - bufStart);
  // FC Mobile: poslednich ~35 % replaye (strela do site) se prehrava zpomalene
  const _slow = (!config.online && (replayPlaybackT/dur) > 0.65) ? 0.35 : 1;
  replayPlaybackT += dt*_slow;
  replayProg = clamp(replayPlaybackT/dur, 0, 1);
  if(replayPlaybackT >= dur){
    if(!config.online){ replayPlaybackT = 0; _showGoalWipe(); endInstantReplay(false); return; }
    replayPlaybackT -= dur;
    // Divák (nestřelec) v online zápase kamerou NIKDY sám necykluje -- jen zrcadlí, co mu
    // pošle controller (viz applyRemoteReplay). Controller (nebo offline/local zápas, kde
    // je vždy jen jeden hráč) cykluje jako dřív a navíc to rozešle síti.
    if(!config.online || replayIsController){
      replayCamIdx = (replayCamIdx+1) % REPLAY_CAMERAS.length;
      if(config.online) publishReplayCam();
    }
  }
  const targetT = bufStart + replayPlaybackT;
  let i0 = 0;
  for(let i=0;i<replayBuffer.length-1;i++){
    if(replayBuffer[i+1].t >= targetT){ i0=i; break; }
    i0 = i;
  }
  const f0 = replayBuffer[i0], f1 = replayBuffer[Math.min(i0+1, replayBuffer.length-1)];
  const span = Math.max(0.0001, f1.t - f0.t);
  const a = clamp((targetT-f0.t)/span, 0, 1);
  const lerp=(x,y)=>x+(y-x)*a;

  ball.position.set(lerp(f0.bx,f1.bx), lerp(f0.by,f1.by), lerp(f0.bz,f1.bz));
  ball.rotation.set(lerp(f0.brx,f1.brx), lerp(f0.bry,f1.bry), lerp(f0.brz,f1.brz));
  // síť se vlní podle zaznamenaného míče (dopad / odraz v síti) – i v záznamu jako v realitě
  try{
    if(a===a && replayPlaybackT < (_lastReplayT||0)){ for(const G of [goalHome,goalAway]){ if(G.net){ G.net.amp=0; } } }
    _lastReplayT = replayPlaybackT;
    const _bx=ball.position.x, _by=ball.position.y, _bz=ball.position.z;
    for(const [G,sg] of [[goalHome,1],[goalAway,-1]] as any[]){
      const n:any=G.net; if(!n) continue;
      const depth=sg*_bx-HX;
      if(depth>GOAL_D-0.25 && Math.abs(_bz)<GOAL_W/2+0.3){
        const pen=depth-(GOAL_D-0.25);
        if(pen+0.05>n.amp){ n.amp=pen+0.05; n.cy=_by; n.cz=_bz; n.wob=0; }
      }
    }
    updateNets(dt*_slow);
  }catch(e){}

  for(let i=0;i<players.length;i++){
    const p = players[i], s0 = f0.pl[i], s1 = f1.pl[i];
    if(!p.mesh || !s0 || !s1) continue;
    p.mesh.position.set(lerp(s0.x,s1.x), lerp(s0.y,s1.y), lerp(s0.z,s1.z));
    p.mesh.rotation.y = lerp(s0.ry,s1.ry);
    const useF = a<0.5 ? s0 : s1; // avoid crossfading between two different clips mid-frame
    if(p.anim && useF.ak){
      p.anim.renderAt(useF.ak, useF.at);
    } else {
      if(p.body){ p.body.rotation.x=lerp(s0.bx,s1.bx); p.body.rotation.z=lerp(s0.bz,s1.bz); }
      if(p.lLeg){ p.lLeg.rotation.x=lerp(s0.llx,s1.llx); p.lLeg.rotation.z=lerp(s0.llz,s1.llz); }
      if(p.rLeg){ p.rLeg.rotation.x=lerp(s0.rlx,s1.rlx); p.rLeg.rotation.z=lerp(s0.rlz,s1.rlz); }
      if(p.lArm){ p.lArm.rotation.x=lerp(s0.lax,s1.lax); p.lArm.rotation.z=lerp(s0.laz,s1.laz); }
      if(p.rArm){ p.rArm.rotation.x=lerp(s0.rax,s1.rax); p.rArm.rotation.z=lerp(s0.raz,s1.raz); }
    }
  }

  updateReplayCamera();
  renderer.render(scene,camera);
}

// ---------- Síť: zavlnění + míč po gólu ----------
let goalBallLive=false, goalBallSgn=1, goalBallT=0;
function updateNets(dt:number){
  for(const G of [goalHome,goalAway]){
    const n:any=G.net; if(!n) continue;
    n.wob+=dt; n.amp*=Math.exp(-1.35*dt);
    const pa=n.plane.getAttribute('position'), la=n.lines.getAttribute('position');
    if(n.amp>0.003){
      const amp=n.amp*(1+0.22*Math.cos(n.wob*12)*Math.exp(-n.wob*0.9));
      // velká střela = síť se prohne hluboko a ŠIROKO (poloměr vyboulení roste s hloubkou průhybu)
      const sig = 0.7 + 0.5*Math.min(n.amp, 3.2);
      const k = 1/(2*sig*sig), k2 = k*0.5;
      const sgn=n.sgn, gx=n.gx, gh=n.gh, gmz=n.gmz;
      const apply=(attr:any, base:Float32Array)=>{
        for(let i=0;i<attr.count;i++){
          const x=base[i*3], y=base[i*3+1], z=base[i*3+2];
          const A = amp*Math.exp(-((y-n.cy)*(y-n.cy)+(z-n.cz)*(z-n.cz))*k);       // vyboulení dozadu (zadní síť)
          const t = clamp((x-gx)*sgn/GOAL_D, 0, 1);                                  // 0 = u tyčí, 1 = zadní hrana
          const w = 4*t*(1-t);                                                       // 0 na obou okrajích (napojení), 1 uprostřed
          let dx = sgn*A*Math.pow(t,1.5);                                            // boky/strop se táhnou dozadu spolu se zády
          let dy = 0, dz = 0;
          if(Math.abs(Math.abs(z)-gmz) < 1e-3){                                      // boční síť: vtažení k středu
            dz = -Math.sign(z)*0.3*amp*Math.exp(-(y-n.cy)*(y-n.cy)*k2)*Math.exp(-(z-n.cz)*(z-n.cz)*k2*0.4)*w;
          }
          if(Math.abs(y-gh) < 1e-3){                                                 // horní síť: stažení dolů
            dy = -0.3*amp*Math.exp(-(z-n.cz)*(z-n.cz)*k2)*Math.exp(-(gh-n.cy)*(gh-n.cy)*k2*0.4)*w;
          }
          attr.setXYZ(i, x+dx, y+dy, z+dz);
        }
        attr.needsUpdate=true;
      };
      apply(pa, n.planeBase); apply(la, n.linesBase);
      n.dirty=true;
    } else if(n.dirty){
      for(let i=0;i<pa.count;i++) pa.setXYZ(i,n.planeBase[i*3],n.planeBase[i*3+1],n.planeBase[i*3+2]);
      for(let i=0;i<la.count;i++) la.setXYZ(i,n.linesBase[i*3],n.linesBase[i*3+1],n.linesBase[i*3+2]);
      pa.needsUpdate=true; la.needsUpdate=true; n.dirty=false;
    }
  }
}
function stepGoalBall(dt:number){
  if(!goalBallLive) return;
  goalBallT+=dt;
  const G=goalBallSgn>0?goalHome:goalAway, sg=goalBallSgn, n:any=G.net;
  const sub=Math.max(1,Math.ceil(dt/0.008)); const hk=(dt/sub)*0.7;
  for(let i=0;i<sub;i++){
    ballVel.y-=GRAV*hk;
    ballPos.x+=ballVel.x*hk; ballPos.y+=ballVel.y*hk; ballPos.z+=ballVel.z*hk;
    if(ballPos.y<BALL_R){
      ballPos.y=BALL_R;
      if(ballVel.y<0) ballVel.y=-ballVel.y*REST*0.75;
      if(Math.abs(ballVel.y)<0.7) ballVel.y=0;
      const f=Math.exp(-2.4*hk); ballVel.x*=f; ballVel.z*=f;
    }
    const depth=sg*ballPos.x-HX;
    if(depth>GOAL_D-0.25){
      const pen=depth-(GOAL_D-0.25);
      ballVel.x-=sg*pen*105*hk; ballVel.x*=1-7*hk;
      if(pen>2.8){ ballPos.x = sg*(HX+GOAL_D-0.25+2.8); ballVel.x*=0.2; }   // síť se protáhne max. ~2.8 m
      if(n && pen+0.05>n.amp){ n.amp=pen+0.05; n.cy=ballPos.y; n.cz=ballPos.z; n.wob=0; }
    }
    if(depth>0.3){
      const az=Math.abs(ballPos.z), lim=GMZ-0.2;
      if(az>lim){ const pen=az-lim; ballVel.z-=Math.sign(ballPos.z)*pen*170*hk; ballVel.z*=1-8*hk; }
      if(ballPos.y>GOAL_H-0.2){ const pen=ballPos.y-(GOAL_H-0.2); ballVel.y-=pen*170*hk; ballVel.y*=1-8*hk; }
    }
  }
  ball.position.copy(ballPos);
  const sp=Math.hypot(ballVel.x,ballVel.z);
  if(sp>0.1){ const axis=_v1.set(-ballVel.z,0,ballVel.x).normalize(); ball.rotateOnWorldAxis(axis, sp*dt*0.7/BALL_R); }
  ballShadow.position.set(ballPos.x,0.02,ballPos.z);
  if(goalBallT<1.2){ try{ captureReplayFrame(); }catch(e){} }   // replay uvidí i míč v síti
  if(goalBallT>4.5){ goalBallLive=false; ballVel.set(0,0,0); }
}

function scoreGoal(scorer){
  try{ if(!isPenaltyShootout){ hapticHeavy(); setTimeout(()=>{ try{hapticVibrate();}catch(e){} }, scorer==='H'?180:0); } }catch(e){}
  // Při penaltovém rozstřelu BLOKUJEME goal board — skóre a animace řídí penalty kód
  if(isPenaltyShootout) return;
  // ── Minihra "Trénink" — vlastní jednoduchá logika místo normální oslavy/replaye/výkopu.
  if(IS_TRAINING){
    if(IS_TRAINING_TRIANGLE){ _triResetBall(); return; }
    if(IS_TRAINING_FREEKICK){ _trainingComplete(scorer==='H'); return; }
    if(IS_TRAINING_VSATTACK){
      if(scorer==='H'){ _trainingVsAttackScore++; }
      _trainingVsAttackScheduleReset();
      return;
    }
    return;
  }
  _tapMarkT=0; try{ _tapCircle.visible=false; _tapCross.visible=false; }catch(e){}
  if(scorer==='H') scoreH++; else scoreA++;
  elScoreH.textContent=scoreH; elScoreA.textContent=scoreA;
  
  const matchMin = Math.min(90, Math.floor(matchClock/100*90));
  
  // Střelec = hráč, který měl POSLEDNÍ DOTYK s míčem z daného týmu
  // Pokud lastTouchPlayer není ze scoring týmu, hledáme nejbližšího k míči
  const arr = scorer==='H'?homePlayers:awayPlayers;
  if(lastTouchPlayer && lastTouchPlayer.team===scorer){
    goalScorer = lastTouchPlayer;
  } else {
    // Záloha: nejbližší outfield hráč scoring týmu k míči
    let bestScorer=arr[9], bestD=1e9; // výchozí = ST
    for(const p of arr){ if(p.isGK) continue;
      const d=dist2(p.pos.x,p.pos.z,ballPos.x,ballPos.z); if(d<bestD){bestD=d;bestScorer=p;} }
    goalScorer = bestScorer;
  }
  try{ if(goalScorer){ pst(goalScorer).g++; if(_assistCand && _assistCand.p!==goalScorer && _assistCand.p.team===scorer && (time-_assistCand.t)<8){ pst(_assistCand.p).a++; } _assistCand=null; } }catch(e){}
  
  // Add to history
  scorersHistory.push({
    name: goalScorer ? String(goalScorer.name) : (scorer==='H'?L('match.hud.home'):L('match.hud.away')),
    minute: matchMin,
    team: scorer
  });

  // Freeze: nekonecna pauza po dobu 3D replaye (viz startInstantReplay) — realny
  // odpocet na 5s TV okno zacne az po kliknuti uzivatele (endInstantReplay nastavi freeze=5.0)
  freeze = 9999;
  resetPending = (scorer==='H') ? 'A' : 'H';
  try{ applyPendingSubs(); }catch(e){}

  // ONLINE PvP (host-side): OKAMŽITĚ (mimo throttle) pošli guestovi info o gólu -- po
  // tomhle řádku frame() celý `freeze` úsek žádné další pozice neposílá (viz jeho early
  // return), takže tohle je JEDINÁ zpráva, ze které se guest o gólu vůbec dozví.
  publishOnlineEvent('goal', { team: scorer });
  // ONLINE PvP: match_events větev nese navíc jméno/foto/staty střelce -- guestova vlastní
  // kopie soupisky má jen {name, overall} (viz buildTeamFromRoomPlayers), takže guest by si
  // jinak gólovou TV tabulku identickou hostově vůbec nemohl sestavit (viz
  // showGuestGoalCard níže / [[online_pvp_multiplayer]]).
  publishOnlineMatchEvent({
    type: 'goal',
    team: scorer,
    name: goalScorer ? String(goalScorer.name) : (scorer==='H'?L('match.hud.home'):L('match.hud.away')),
    num: goalScorer ? goalScorer.num : undefined,
    imageUrl: goalScorer && goalScorer.data ? goalScorer.data.imageUrl : undefined,
    card: goalScorer && goalScorer.data ? slimCard(goalScorer.data.card) : undefined,
    attack: goalScorer && goalScorer.data ? goalScorer.data.attack : undefined,
    defense: goalScorer && goalScorer.data ? goalScorer.data.defense : undefined,
    overall: goalScorer && goalScorer.data ? goalScorer.data.overall : undefined,
    minute: matchMin,
    scoreHome: scoreH,
    scoreAway: scoreA,
  });

  controller=null; ballGravScale=1; ballCurve=0; lastShot=null;
  // míč po gólu nezamrzne ve vzduchu: zpomalí se v síti, zavlní ji a spadne na zem
  ballVel.multiplyScalar(0.75); goalBallLive=true; goalBallSgn=(scorer==='H')?1:-1; goalBallT=0;
  sfxWhistle(); sfxCheer();
  setTimeout(()=>{ try{ playGoalHorn(); } catch(e){} }, 500);

  // GÓLOVÁ OSLAVA: střelec doběhne k rohovému praporku (kamera střihne čistě zepředu),
  // spoluhráči doběhnou se stop-rádiem 1.5 m, náhodný klip celebration1-8 (1-5 jednou,
  // 6-8 ve 4s smyčce) — teprve PAK naskočí filmový 5s Goal Replay (viz
  // startGoalCelebration()/finishGoalCelebration(), která sama zavolá startInstantReplay()).
  startGoalCelebration(scorer, goalScorer);
}
function showTVGoalSequence(scorer) {
  const overlay = document.getElementById('goalOverlay');
  if (!overlay) return;

  const currentMinute = Math.min(90, Math.floor(matchClock/100*90));
  const homeName = TEAMS.H.name || L('match.hud.home');
  const awayName = TEAMS.A.name || L('match.hud.away');
  
  // Dvousloupcový layout: HOME góly vlevo, AWAY vpravo
  const homeGoals = scorersHistory.filter(s=>s.team==='H');
  const awayGoals = scorersHistory.filter(s=>s.team==='A');
  function scorerRow(s){ return `<div class="tv-scorer-item"><span class="tv-scorer-min">${s.minute}'</span><span class="tv-scorer-icon">⚽</span><span class="tv-scorer-name">${s.name}</span></div>`; }
  const historyHtml = `
    <div style="display:flex;gap:8px;width:100%;">
      <div style="flex:1;">
        <div style="font-family:'Rajdhani',sans-serif;font-size:1.1vh;color:#c0182a;font-weight:700;letter-spacing:1px;margin-bottom:4px;">${homeName}</div>
        ${homeGoals.map(scorerRow).join('')}
      </div>
      <div style="flex:1;border-left:1px solid rgba(255,255,255,0.1);padding-left:8px;">
        <div style="font-family:'Rajdhani',sans-serif;font-size:1.1vh;color:#1b54c4;font-weight:700;letter-spacing:1px;margin-bottom:4px;">${awayName}</div>
        ${awayGoals.map(scorerRow).join('')}
      </div>
    </div>`;

  // LEVÝ SLOUPEC: Zde se zobrazí karta tvého střelce (pouze pokud skóruješ ty) a pod ní obří aktuální skóre
  const showCard = (scorer === 'H');

  mountPendingGoalCard(goalScorer && goalScorer.data ? goalScorer.data.card : null);
  overlay.innerHTML = `
    <div class="tv-goal-sequence">
      ${eaGoalHTML({isHome:scorer==='H',name:goalScorer?goalScorer.name:(scorer==='H'?homeName:awayName),overall:goalScorer&&goalScorer.data?goalScorer.data.overall:'',imageUrl:goalScorer&&goalScorer.data?goalScorer.data.imageUrl:'',minute:currentMinute,sh:scoreH,sa:scoreA})}
      <!-- PHASE 1: GOAL BAR -->
      <div class="tv-goal-bar">
        <div class="tv-goal-bar-content">
          <span class="tv-goal-text">${L('match.hud.goalExcl')}</span>
        </div>
      </div>

      <!-- PHASE 2: TV BROADCAST CARD -->
      <div class="tv-broadcast-card">
        <div class="tv-card-header">
          <div class="tv-score-box">
            <div class="tv-team tv-home">
              <span class="tv-team-name">${homeName}</span>
              <span class="tv-team-score">${scoreH}</span>
            </div>
            <div class="tv-score-divider">-</div>
            <div class="tv-team tv-away">
              <span class="tv-team-score">${scoreA}</span>
              <span class="tv-team-name">${awayName}</span>
            </div>
          </div>
        </div>

        <div class="tv-card-body">
          <div class="tv-left-column">
            ${showCard && goalScorer ? `
            <div class="tv-player-card-placeholder">
              <div class="tv-gold-box">
                <div class="tv-gold-inner" style="position:relative;overflow:hidden;">
                  ${goalScorer.data?.imageUrl
                    ? `<img src="${goalScorer.data.imageUrl}" alt="${goalScorer.name}" style="position:absolute;inset:0;width:100%;height:80%;object-fit:cover;object-position:top center;opacity:0.92;">`
                    : `<span style="font-size:3.5vh;opacity:0.3;position:absolute;top:10px;left:50%;transform:translateX(-50%);">⚽</span>`
                  }
                  <div style="position:absolute;bottom:0;left:0;right:0;background:linear-gradient(transparent,rgba(0,0,0,0.85));padding:6px 4px 4px;">
                    <div style="font-family:'Teko',sans-serif;font-size:1.6vh;color:#ffd700;font-weight:700;text-align:center;letter-spacing:1px;text-shadow:0 1px 4px #000;">${goalScorer.name}</div>
                    <div style="font-family:'Rajdhani',sans-serif;font-size:1.3vh;color:rgba(255,255,255,0.7);text-align:center;">
                      ATK ${goalScorer.data?.attack ?? '—'} · DEF ${goalScorer.data?.defense ?? '—'}
                    </div>
                  </div>
                  <div style="position:absolute;top:4px;left:6px;font-family:'Teko',sans-serif;font-size:2vh;color:rgba(255,215,0,0.25);font-weight:700;">${goalScorer.num || ''}</div>
                  ${goalScorer.data?.overall ? `<div style="position:absolute;top:4px;right:6px;font-family:'Teko',sans-serif;font-size:2vh;color:#ffd700;font-weight:800;text-shadow:0 0 8px #b8860b;">${goalScorer.data.overall}</div>` : ''}
                </div>
              </div>
            </div>
            ` : ''}
            <div class="tv-giant-score">
              <span class="team-abbr">TOM</span>
              <span>${scoreH}</span>
              <span class="dash">-</span>
              <span>${scoreA}</span>
              <span class="team-abbr">OPP</span>
            </div>
          </div>
          
          <div class="tv-right-column">
            <div class="tv-scorers-list">
              ${historyHtml}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  overlay.classList.add('tv-show-phase1');
  
  setTimeout(() => {
    overlay.classList.remove('tv-show-phase1');
    overlay.classList.add('tv-show-phase2');
  }, 1500);

  setTimeout(() => {
    overlay.classList.add('tv-fade-out');
  }, 4500);
}
function endGoalSequence(){
  const overlay = document.getElementById('goalOverlay');
  if (overlay) {
    overlay.classList.remove('tv-show-phase1', 'tv-show-phase2', 'tv-fade-out');
    overlay.innerHTML = `<div id="goalSub"></div><div id="goalText">${L('match.hud.goalExcl')}</div><div id="goal-card-display"></div>`;
  }
  goalScorer=null;
  // Reset celebration kamery → návrat do taktického nadhledu
  _celebPlayers=[];
  snapCameraToPlay();
  kickOffTeam = resetPending||'H';
  kickoffPositions(kickOffTeam);
  goalBallLive=false; ballPos.set(0,BALL_R,0); ballVel.set(0,0,0);
  controller=null; ballPossessionCd=0.5; possTeam=kickOffTeam; lastTouchTeam=kickOffTeam;
  ballGravScale=1; ballCurve=0; lastShot=null; shootCharging=false; shootCharge=0;
  isKickOff=true; kickoffPassT=0.7;
  passCharging=false;
  resetPending=null;

  // ONLINE PvP (host-side): OKAMŽITĚ (mimo throttle) pošli guestovi novou výkopovou
  // formaci -- guest tenhle JEDEN snapshot aplikuje tvrdě/bez lerpu (viz PvpSnapshot.event
  // 'kickoff' a applyOnlineGuestFrame), takže 22 hráčů rovnou "naskočí" na výkop místo
  // aby přes celé hřiště plynule (a rychle/trhaně) sklouzli z gólové pozice.
  publishOnlineEvent('kickoff');
}

// ============================================================
//  CAMERA FOLLOW
// ============================================================
const camTarget=new THREE.Vector3();
const camGoal=new THREE.Vector3();
function playCamGoal(out){
  const lead = clamp((ballVel.x||0)*0.28, -9, 9);   // předbíhej směr míče (těsnější kamera)
  const lookx = clamp(ballPos.x + lead, -HX+6, HX-6);
  const lookz = clamp(ballPos.z*0.7, -HZ+8, HZ-8);
  return out.set(lookx, 0, lookz);
}
function snapCameraToPlay(){
  playCamGoal(camTarget);
  // FIX AUTŮ: Kamera musí zůstat stabilní v našem hlavním taktickém nadhledu shora.
  camera.position.set(camTarget.x*0.85, 28, camTarget.z + 32.2);   // = play camera, so there is no 'zoom in from far' on kick-off
  camera.lookAt(camTarget.x, 2, camTarget.z);
}
// ---- cinematic TUNNEL ENTRANCE: teams + referee walk out in single file ----
let isIntroScene=true, introT=5.0;
// 2026-11-23: EA-style stadium crane shot before the walk-out (offline only; online keeps its sync timing).
let introPreT = 0; const INTRO_PRE_TOTAL = 8.0; const INTRO_H2H_S = 4.2; let _h2hStarted=false;
// introWalking: true POUZE během skutečného nástupového běhu (kamera+chůze). Jakmile
// hráči doběhnou (introT<=0), přepni ho na false OKAMŽITĚ — i když isIntroScene zůstává
// true ještě celou VS sekvenci (viz startVsCardSequence()) -- animatePlayer()'s GK
// gkIdle-override čte TOHLE, ne isIntroScene, aby brankář hned po doběhnutí přestal
// hrát běžeckou animaci a nezůstal v ní zaseknutý po zbytek zápasu.
let introWalking=true;
let vsCardActive=false; // VS sekvence (soupisky + finální karta) po dokončení nástupu, před výkopem
let vsCardShown=false; // jen jednou za zápas — endIntro() se u online sync retry cesty může volat víckrát
// ── ONLINE PvP ("Synchronizace startovního časovače"): `onlinePeerReady` je nastaveno
// zvenčí (match-3d-view.tsx -> config.online -> engine.setOnlinePeerReady) na true, jakmile
// DRUHÁ strana (host<->guest) potvrdí přes RTDB dokončené načtení své bohaté 3D scény
// stadionu. `onlineWaitStartTime` značí engine `time`, kdy tunelová znělka poprvé doběhla
// (introT<=0) a hra začala čekat -- používá se jen pro bezpečnostní timeout níže.
let onlinePeerReady = false;
let onlineWaitStartTime = -1;
function onlineReadyToKickoff(){
  if(!config.online) return true;          // normální zápas (Liga/Přátelák/…) nikdy nečeká
  if(onlinePeerReady) return true;
  if(onlineWaitStartTime < 0) onlineWaitStartTime = time;
  // Bezpečnostní timeout: pokud soupeřovo potvrzení nedorazí ani po 20s (mrtvá appka,
  // úplně vypadlá síť), radši zápas rozjet, než ho navždy nechat zaseknutý na tunelu --
  // match-3d-view.tsx po celou tuhle dobu zobrazuje "Čeká se na soupeře…" překryv.
  return (time - onlineWaitStartTime) > 20;
}
const INTRO_WALK = 24;                                   // metres walked onto the pitch
function introSetup(){
  // three single-file columns emerging from a tunnel on the +Z touchline
  homePlayers.forEach((p,i)=>{ p.pos.set(-2.4, 0, HZ+2 + i*2.4); p.vel.set(0,0,-4.6); p.face.set(0,0,-1); });
  awayPlayers.forEach((p,i)=>{ p.pos.set( 2.4, 0, HZ+2 + i*2.4); p.vel.set(0,0,-4.6); p.face.set(0,0,-1); });
  referee.pos.set(0, 0, HZ+1.4); referee.vel.set(0,0,-4.6); referee.face.set(0,0,-1);
  referee.mesh.visible=true; pedestal.visible=true;
  ballPickedUp=false;
  ballPos.set(pedestal.position.x, 1.05, pedestal.position.z); ball.position.copy(ballPos);
  buildTunnel();
}
let tunnelBuilt=false;
function buildTunnel(){
  if(tunnelBuilt) return; tunnelBuilt=true;
  const g=new THREE.Group();
  const dark=new THREE.MeshStandardMaterial({color:0x0b0e13, roughness:.9});
  const frame=new THREE.MeshStandardMaterial({color:0x2a3140, roughness:.7});
  const top=new THREE.Mesh(new THREE.BoxGeometry(9,0.6,6), frame); top.position.set(0,5.2,HZ+8.5); g.add(top);
  [[-4.2,0],[4.2,0]].forEach(([x])=>{ const c=new THREE.Mesh(new THREE.BoxGeometry(0.6,5,6),frame); c.position.set(x,2.5,HZ+8.5); g.add(c); });
  scene.add(g);
}
// ===== FC Mobile pre-match: both teams stand in rows facing the camera, camera dollies along them, then ball/boot close-up =====
let lineupActive=false, lineupT=0, lineupPhase='line'; // 'line' | 'ball' | 'hold'
let _lineupTargets=null;
function _smooth01(k){ k=Math.max(0,Math.min(1,k)); return k*k*(3-2*k); }
function lineupStart(){
  if(config.online) return;
  lineupActive=true; lineupT=0; lineupPhase='line';
  try{ ring.visible=false; aimArrow.visible=false; helpRing.visible=false; arrow.visible=false; }catch(e){}
  const lz = 2.5;   // FC Mobile: the teams stand near the centre of the pitch, far from the tunnel
  _lineupTargets = new Map();
  homePlayers.forEach((p,i)=>{ _lineupTargets.set(p, {x:-1.7 - i*1.05, z:lz}); });
  awayPlayers.forEach((p,i)=>{ _lineupTargets.set(p, {x: 1.7 + i*1.05, z:lz}); });
  _lineupTargets.set(referee, {x:0, z:lz});
  // they jog in from the far side of the pitch (never through the tunnel on camera), facing the camera (+z)
  _lineupTargets.forEach((t,p)=>{ p.pos.set(t.x,0,t.z); p.vel.set(0,0,0); p.face.set(0,0,1); }); // 2026-11-27: rovnou stojí v řadě (žádný běh v řadě)
}
function lineupBall(){
  if(!lineupActive) return;
  lineupPhase='ball'; lineupT=0;
  try{ kickoffPositions('H'); }catch(e){}
  // soupeř (bránící tým) hned stojí mimo středový kruh a na své půlce – ne uprostřed a pak "teleport"
  for(const q of awayPlayers){ if(q.isGK) continue;
    q.pos.x = Math.max(q.pos.x, 1.0);
    const d=Math.hypot(q.pos.x,q.pos.z);
    if(d < CIRCLE_R+0.6){ const a=Math.atan2(q.pos.z,q.pos.x), r=CIRCLE_R+0.6; q.pos.x=Math.max(1.0,Math.cos(a)*r); q.pos.z=Math.sin(a)*r; }
    q.vel.set(0,0,0);
  }
  const st = homePlayers[9] || homePlayers[homePlayers.length-1];
  if(st){ st.pos.set(-0.7,0,0.55); st.face.set(1,0,-0.3).normalize(); st.vel.set(0,0,0); }
  ballPos.set(0,BALL_R,0); ball.position.copy(ballPos);
  referee.mesh.visible=false;
}
function lineupHold(){ if(!lineupActive) return; lineupPhase='hold'; lineupT=0; try{ snapCameraToPlay(); }catch(e){} }
function lineupEnd(){ lineupActive=false; _lineupTargets=null; try{ ring.visible=true; arrow.visible=true; }catch(e){} }
function _lineupForceIdle(p){
  try{
    if(!p.anim) return;
    if(p.anim.isPlayingAction && p.anim.isPlayingAction()) return;
    if(p.vel.length()>=0.6) return;
    const k = p.isGK ? 'gkIdle' : (getClip('idleStand') ? 'idleStand' : 'gkIdle');
    p._ts = 1;
    p.anim.playBase(k, { timeScale: 1 });
  }catch(e){}
}
function lineupUpdate(dt){
  lineupT+=dt;
  const all=[...homePlayers, ...awayPlayers, referee];
  for(const p of all){ p.movingInput=undefined; p.sprinting=false; if(lineupPhase!=='line'){ p.vel.set(0,0,0); } } // ve frontě stojí (žádný běh na místě)
  if(lineupPhase==='line'){
    const lz = 2.5;
    for(const p of all){
      const t=_lineupTargets && _lineupTargets.get(p); if(!t) continue;
      const dx=t.x-p.pos.x, dz=t.z-p.pos.z, d=Math.hypot(dx,dz);
      if(d>0.12){
        const sp=Math.min(3.4, d*1.6+0.5)*dt; const k=Math.min(1,sp/d);
        p.pos.x+=dx*k; p.pos.z+=dz*k;
        p.vel.set(dx/d*Math.min(3.0,d*1.6+0.7),0,dz/d*Math.min(3.0,d*1.6+0.7)); p.face.set(dx/d,0,dz/d);
      } else { p.pos.x=t.x; p.pos.z=t.z; p.face.set(0,0,1); p.vel.set(0,0,0); } // ve frontě stojí (idleStand) jako ve FC Mobile
      p.mesh.position.set(p.pos.x,0,p.pos.z); p.mesh.rotation.y=Math.atan2(p.face.x,p.face.z);
      animatePlayer(p, dt); _lineupForceIdle(p);
    }
    // ball rides with the referee; pedestal gone
    try{ pedestal.visible=false; ballPos.set(referee.pos.x+0.25, 1.05, referee.pos.z-0.2); ball.position.copy(ballPos); }catch(e){}
    // camera: wide establishing while they arrive, then a low dolly from the home line to the away line
    const td=Math.max(0,lineupT-3.2);
    const k=_smooth01(td/6.5);
    const cx=-9 + k*18;
    const lowX=cx, lowY=1.7 + 0.3*Math.sin(k*3.14), lowZ=lz + 13.5;
    const b=_smooth01((lineupT-2.4)/1.6);                       // blend wide stadium -> low dolly
    camera.position.set(0*(1-b)+lowX*b, 5.5*(1-b)+lowY*b, (lz+22)*(1-b)+lowZ*b);
    camera.lookAt(0*(1-b)+cx*0.9*b, 2.2*(1-b)+1.15*b, lz);
  } else if(lineupPhase==='ball'){
    try{ ring.visible=false; aimArrow.visible=false; helpRing.visible=false; arrow.visible=false; }catch(e){}
    for(const p of [...homePlayers, ...awayPlayers]){ p.mesh.position.set(p.pos.x,0,p.pos.z); p.mesh.rotation.y=Math.atan2(p.face.x,p.face.z); animatePlayer(p, dt); _lineupForceIdle(p); }
    const k=_smooth01(lineupT/2.4);
    camera.position.set(0.9 - k*0.5, 0.32, 1.9 - k*0.35);
    camera.lookAt(-0.15, 0.28, 0);
  } else {
    for(const p of [...homePlayers, ...awayPlayers]){ p.mesh.position.set(p.pos.x,0,p.pos.z); p.mesh.rotation.y=Math.atan2(p.face.x,p.face.z); animatePlayer(p, dt); _lineupForceIdle(p); }
  }
}
function introWalk(dt){
  // GUARD: players/referee may not exist yet (models still loading async in
  // initGame() -> loadMixamoAssets()) while frame() is already running.
  if(!homePlayers.length || !awayPlayers.length || !referee) return;
  const t=1-(introT/5.0);                                // 0 -> 1
  const move=-4.6*dt;
  const all=[...homePlayers, ...awayPlayers, referee];
  for(const p of all){
    p.pos.z += move;                                     // walk onto the pitch
    p.vel.set(0,0,-4.6);                                 // keep stride cycle alive
    p.mesh.position.set(p.pos.x,0,p.pos.z);
    p.mesh.rotation.y=Math.atan2(p.face.x,p.face.z);
    animatePlayer(p, dt);
  }
  // referee picks up the match ball as he passes the pedestal
  if(!ballPickedUp && referee.pos.z <= pedestal.position.z){ ballPickedUp=true; }
  if(ballPickedUp){ ballPos.set(referee.pos.x, 1.35, referee.pos.z - 0.5); }
  ball.position.copy(ballPos);
}
function updateIntroCamera(dt){
  // GUARD: same race as introWalk() above — bail out silently instead of throwing
  // 'Cannot read properties of undefined (reading pos)' every frame while the
  // Mixamo model is still loading, which used to freeze the whole render loop.
  if(!homePlayers || homePlayers.length === 0 || !homePlayers[0]) return;
  const leadZ = homePlayers[0].pos.z;                    // track the front of the line
  const t=1-(introT/5.0);                                // 0 -> 1 across the whole tunnel walk
  // 2026-09-26 (user request, "kamera jakoby krouzi... hezke animace ze to obleti"):
  // replaced the old flat, static side-pan with a real cinematic orbit — starts high and
  // wide (an establishing sweep over both teams emerging from the tunnel), arcs around
  // them as they walk, and swoops down low/close by the time they reach the pitch.
  const orbitAngle = -Math.PI*0.32 + t*Math.PI*0.82;     // sweeps ~145° over the whole walk
  const orbitRadius = 17 - t*8;                          // wide establishing shot -> tight close orbit
  const orbitHeight = 9.5 - t*7.3;                        // high aerial start -> low tracking finish
  camera.position.set(
    Math.sin(orbitAngle) * orbitRadius,
    Math.max(2.0, orbitHeight),
    leadZ + Math.cos(orbitAngle) * orbitRadius * 0.55
  );
  camera.lookAt(0, 1.4, leadZ);
}
function updateGoalCamera(dt){
  updateCamera(dt); // Do not zoom in, keep the regular camera follow
}
function updateCamera(dt){
  if((window as any).__camOverride){ const o=(window as any).__camOverride; camera.position.set(o.px,o.py,o.pz); camera.lookAt(o.lx,o.ly,o.lz); return; }
  if(camMode==='corner'){
    camera.position.lerp(cornerCamPos, Math.min(1,dt*8));
    camera.lookAt(cornerLook.x, cornerLook.y, cornerLook.z);
    return;
  }
  // look slightly ahead of the ball in its travel direction
  const lookx = clamp(ballPos.x, -HX+6, HX-6);
  const lookz = clamp(ballPos.z*0.7, -HZ+8, HZ-8);
  camTarget.x += (lookx-camTarget.x)*Math.min(1,dt*3.5);
  camTarget.z += (lookz-camTarget.z)*Math.min(1,dt*3.5);
  // broadcast side cam: behind +Z, elevated
  // 2026-11-22 (EA FC Mobile kamera): blíž a níž než dřív, silnější boční posun podél hřiště
  // (branky se u konců hřiště vidí šikmo jako v FC Mobile). Ladit jen těmito třemi čísly.
  // 2026-11-22 (2. kolo, měřeno z EA videa): EA ukazuje u míče jen ~45 m šířky hřiště (hráč ~9 %
  // výšky obrazu); předtím jsme ukazovali ~113 m (hráč ~4 %). Kamera je teď tilt ~32° a D~35 m
  // => ~60 m šířky, hráč ~7 %. Pro víc/méně zoomu měň CAM_H/CAM_Z společně (poměr drž ~0.63).
  const CAM_H = 28, CAM_Z = 32.2, CAM_X_FACTOR = 0.85;   // 2026-11-23 v2: vzdálenější záběr (hráč ~9 % výšky obrazu jako EA)
  //   // 2026-11-23: zoom ×1.6 (EA: centre circle ≈ 37 % of screen width)
  camGoal.set(camTarget.x*CAM_X_FACTOR, CAM_H, camTarget.z + CAM_Z);
  camera.position.x += (camGoal.x-camera.position.x)*Math.min(1,dt*3.5);
  camera.position.y += (camGoal.y-camera.position.y)*Math.min(1,dt*3);
  camera.position.z += (camGoal.z-camera.position.z)*Math.min(1,dt*3.5);
  camera.lookAt(camTarget.x, 2, camTarget.z);
}
// frame the thrower clearly on the touchline (look exactly at them, pull back a touch)
const _throwCam=new THREE.Vector3();
function updateThrowCamera(dt){
  if(!thrower) return;
  const tx=thrower.pos.x, tz=thrower.pos.z;
  
  // FIX: Closer zoom for throw-in
  _throwCam.set(tx*0.9, 8, tz*0.5 + Math.sign(tz)*15); 
  
  camera.position.x += (_throwCam.x-camera.position.x)*Math.min(1,dt*5);
  camera.position.y += (_throwCam.y-camera.position.y)*Math.min(1,dt*5);
  camera.position.z += (_throwCam.z-camera.position.z)*Math.min(1,dt*5);
  camera.lookAt(tx, 1.6, tz);                          // target the thrower (un-clamped) so they stay in frame
}
//  ACTIVE PLAYER MARKER + CONTEXT BUTTON
// ============================================================
// 4. OVLÁDÁNÍ VYBÍHÁNÍ BRANKÁŘE (GK Run Toggle)
let gkRunToggle = false;
function toggleGKRun() {
  gkRunToggle = !gkRunToggle;
}

function updateMarker(){
  if(!userPlayer) return;
  ring.visible=true; arrow.visible=true;
  ring.position.set(userPlayer.pos.x, 0.06, userPlayer.pos.z);
  arrow.position.set(userPlayer.pos.x, PLAY_H+2.4 + Math.sin(time*4)*0.25, userPlayer.pos.z);
  const s=1+0.06*Math.sin(time*7.5);
  ring.scale.set(s,s,s);

  // directional aiming arrow: follow joystick; when idle, point at the opponent goal
  const k=readKeyboardMove(); let ax=input.x+k.x, az=-(input.y+k.y);
  let al=Math.hypot(ax,az);
  if(al<0.2){
    const gx = userPlayer.team==='H'?HX:-HX;
    ax = gx-userPlayer.pos.x; az = -userPlayer.pos.z; al=Math.hypot(ax,az)||1;
  }
  ax/=al; az/=al; aimDir.set(ax,0,az);
  aimArrow.visible = true;                                   // ALWAYS on the active player (attack & defence)
  aimArrow.position.set(userPlayer.pos.x, 0.05, userPlayer.pos.z);
  aimArrow.rotation.y = Math.atan2(ax, az) + Math.PI;        // +PI: triangle tip lays toward -Z, so flip to face the move dir

  // shot / wind-up / pass charge power bar
  let barVal = -1;
  if(shootCharging) barVal = clamp((time-shootChargeStart)/1.0, 0, 1);
  else if(userPlayer.windupT>0) barVal = clamp(1-(userPlayer.windupT/0.8), 0, 1);
  else if(passCharging) barVal = clamp((time-passChargeStart)/0.8, 0, 1);
  if(shootCharging) shootCharge = barVal;
  if(barVal>=0){
    powerBar.visible = true;
    powerBar.position.set(userPlayer.pos.x, PLAY_H+3.4, userPlayer.pos.z);
    powerBar.lookAt(camera.position.x, powerBar.position.y, camera.position.z);
    pbFill.scale.x = Math.max(0.001, barVal);
    pbFill.position.x = -(pbW/2)*(1-barVal);   // left-anchored fill
    pbFill.material.color.setHSL((1-barVal)*0.33, 1, 0.5); // green -> red
  } else {
    powerBar.visible = false;
  }

  // ---- GOALKEEPER DISTRIBUTION: swap the whole cluster to [PASS]/[THROW] while the human
  // GK is holding the ball (see controlUser()'s gkHoldT branch + gkPassBall()/
  // gkThrowBall()) -- reuses the existing btnPass/btnShoot elements (repositioned/enlarged
  // by CSS's #btnZone.gkhold rule) instead of new DOM, and hides btnThrough so only the
  // two "velká tlačítka" the user asked for are left on screen. Checked BEFORE the normal
  // atk/def morph below so it always wins while active.
  const gkHoldMode = gkHoldActive();
  btnZoneEl.classList.toggle('gkhold', gkHoldMode);
  if(gkHoldMode){
    setLabel(elBtnPass, L('match.hud.gkPass'));
    setLabel(elBtnShoot, L('match.hud.gkThrow'));
    elBtnThrough.classList.remove('active-toggle');
    return;
  }

  // ---- morph the 4-button cluster between attacking & defending ----
  const hasBall = (possTeam==='H');
  // contextual help mode: GK RUN when opponent attacks our third toward our goal
  const oppThreat = (!hasBall && ballPos.x < -HX*0.34 && ballVel.x < 1.5);
  helpMode = oppThreat ? 'gk' : 'def';

  // RESET GK RUN toggle if we regain possession
  if (hasBall) gkRunToggle = false;

  if(hasBall){
    btnZoneEl.classList.remove('def'); btnZoneEl.classList.add('atk');
    // SHOOT na soupeřově půlce, CLEAR na vlastní půlce
    const _p = userPlayer;
    const _onOwnHalf = _p && _p.pos.x < 0; // home útočí +X, vlastní polovina x<0
    setLabel(elBtnShoot, _onOwnHalf ? L('match.hud.clear') : L('match.hud.shoot'));
    setLabel(elBtnThrough,L('match.hud.through'));
    setLabel(elBtnPass,L('match.hud.pass'));   setLabel(elBtnSprint,'SPRINT\n& SKILL');
    try{ const _k='sk'+skillStarsOf(userPlayer); if(elBtnSprint._sk!==_k){ elBtnSprint.classList.remove('sk1','sk2','sk3','sk4','sk5','skdef'); elBtnSprint.classList.add(_k); elBtnSprint._sk=_k; } }catch(e){}
  } else {
    btnZoneEl.classList.remove('atk'); btnZoneEl.classList.add('def');
    setLabel(elBtnShoot,L('match.hud.slide'));

    // GK RUN status in label
    const gkLabel = (helpMode==='gk') ? (gkRunToggle ? L('match.hud.gkBackLabel') : L('match.hud.gkRunLabel')) : L('match.hud.twoDefLabel');
    setLabel(elBtnThrough, gkLabel);

    setLabel(elBtnPass,L('match.hud.switchLabel')); setLabel(elBtnSprint,'SPRINT\n& TACKLE');
    try{ if(elBtnSprint._sk!=='skdef'){ elBtnSprint.classList.remove('sk1','sk2','sk3','sk4','sk5'); elBtnSprint.classList.add('skdef'); elBtnSprint._sk='skdef'; } }catch(e){}
    // Highlight GK RUN if active
    if (helpMode==='gk' && gkRunToggle) elBtnThrough.classList.add('active-toggle');
    else elBtnThrough.classList.remove('active-toggle');
  }
  // blue helper ring under the commanded 2nd defender (while pressing help)
  try{ updatePassMarkers(dt); }catch(e){}
  try{ updateOffside(); }catch(e){}
  if(helpRing){
    if(input.help && !hasBall && helpMode==='def' && helpTarget){
      helpRing.visible=true; helpRing.position.set(helpTarget.pos.x,0.07,helpTarget.pos.z);
    } else helpRing.visible=false;
  }

  // call-for-ball indicators: home deep-run attackers, most advanced first
  const runners = homePlayers.filter(p=>p.deepRun && p!==userPlayer)
                             .sort((a,b)=>b.pos.x-a.pos.x).slice(0,3);
  for(let i=0;i<callInds.length;i++){
    const ind=callInds[i], r=runners[i];
    if(r){
      ind.visible=true;
      ind.position.set(r.pos.x, PLAY_H+1.9 + Math.abs(Math.sin(time*7 + i))*0.5, r.pos.z);
    } else ind.visible=false;
  }
}

// ============================================================
//  MAIN LOOP
// ============================================================
let time=0, last=performance.now()/1000;
function frame(){
  if(matchEnded) return;
  if(_tapCross.visible && performance.now()>_tapHideAt){ _tapCross.visible=false; _tapCircle.visible=false; _tapMarkT=0; }
  if(_landCross.visible && (replayActive||celebActive||freeze>0)) _landCross.visible=false;

  // LOCK: Proceed immediately with procedural generation
  /*
  if (!window.matchPlayerAssets || !window.matchModelLoaded) {
    renderer.render(scene, camera);
    return;
  }
  */

  // Ensure game is initialized exactly once
  if (!gameInitialized) {
    initGame();
  }
  animFrameId = requestAnimationFrame(frame);
  if((window as any).__userPaused){ last=performance.now()/1000; try{ renderer.render(scene, camera); }catch(e){} return; }
  const now=performance.now()/1000;
  let dt=now-last; last=now;
  if(dt>0.05) dt=0.05;       // clamp big gaps
  time+=dt;
  updateNets(dt);

  // ── ONLINE PvP GUEST HARD GUARD (2026-08-28) ──────────────────────────────────────
  // Bezny online guest (NE online Penalty PvP guest, viz IS_PENALTY_ONLINE_GUEST) smi
  // jet VYHRADNE pres applyOnlineGuestFrame() nize -- nikdy nesmi spadnout do lokalni
  // penalty-rozstrelove vetve (isPenaltyShootout/isPenaltyShootoutGuestView), at uz by se
  // do ni dostal jakkoli (start-up race, zbyly stav z jineho kola apod.). Bez tohohle
  // by takovy stav hijacknul cely frame() a guest by donekonecna videl lokalne
  // (znovu)simulovany rozstrel misto realneho zapasu, ktery mezitim normalne bezi u
  // hosta -- presne bug z uzivatelova videa (poločas -> guest zamrzl na cizim rozstrelu,
  // domaci hral normalne dal).
  if(config.online && config.online.isHost === false && !IS_PENALTY_ONLINE_GUEST){
    isPenaltyShootout = false;
    isPenaltyShootoutGuestView = false;
  }

  // CINEMATIC TUNNEL ENTRANCE: teams + referee walk out, camera tracks low alongside
  if(isIntroScene){
    // GUARD: models load asynchronously (initGame() awaits loadMixamoAssets()) but
    // this render loop is already running (startLoop() fires before that await
    // resolves) -- homePlayers/awayPlayers/referee are still empty for the first
    // handful of frames. Just keep rendering whatever's on screen (stadium/loader)
    // instead of touching player data that isn't there yet.
    if(!homePlayers.length || !awayPlayers.length || !referee){
      renderer.render(scene,camera);
      return;
    }
    if(!config.online && introPreT>0 && !(window as any).__dbgNoPre){
      if(!_h2hStarted){ _h2hStarted=true; try{ document.getElementById('wrap')?.classList.add('pm-intro'); _vsShowH2H(); }catch(e){} }
      introPreT -= dt;
      const k = clamp((INTRO_PRE_TOTAL - Math.max(0,introPreT) - INTRO_H2H_S)/(INTRO_PRE_TOTAL-INTRO_H2H_S), 0, 1);
      const e = k*k*(3-2*k);                                    // smoothstep
      // crane: high behind the far goal, sweeping across the stands down towards the tunnel mouth
      const ang = -2.3 + e*1.45;
      const rad = 74 - e*30;
      camera.position.set(Math.sin(ang)*rad, 46 - e*34, -Math.cos(ang)*rad*0.55 + 8);
      camera.lookAt(0, 3 + e*1, HZ*(0.1+0.6*e));
      updateNameTags();
      renderer.render(scene,camera);
      return;
    }
    if(introWalking){
      introT-=dt;
      updateIntroCamera(dt);
      introWalk(dt);
      updateNameTags();
    }
    // ONLINE PvP ("Synchronizace startovního časovače"): introT by jinak sjel do záporných
    // čísel a endIntro() by prostě proběhl, i kdyby soupeř svou 3D scénu ještě vůbec
    // nenačetl -- podržíme ho na 0 (nepokračuje do záporu) a výkop pustíme, až
    // onlineReadyToKickoff() potvrdí buď že nejde o online zápas, nebo že druhá strana svou
    // scénu už potvrdila (config.online -> match-3d-view.tsx -> setOnlinePeerReady), nebo že
    // vypršel bezpečnostní timeout (viz tam), ať zápas nezůstane navždy zaseknutý na tunelu.
    if(introT<=0 && introWalking){
      introT = 0;
      introWalking = false;
      // 2026-09-26 (user request, "hned jak skonci nastup at golmanovi hned naskoci
      // idle"): tvrdý okamžitý reset -- nečekej na animatePlayer()'s per-frame re-eval,
      // přepni oba brankáře na gkIdle HNED v tuhle chvíli, ať v mezidobí VS sekvence ani o
      // frame nevisí v rozběhnuté běžecké animaci.
      [...homePlayers, ...awayPlayers].forEach(p=>{ if(p.isGK && p.anim) p.anim.playBase('gkIdle', {}); });
    }
    if(lineupActive && !introWalking){ try{ lineupUpdate(dt); updateNameTags(); }catch(e){ console.log('lineup err', e); } }
    if(!introWalking && !vsCardActive && !vsCardShown && onlineReadyToKickoff()){
      // 2026-09-26 (user request): po doběhnutí nástupu spusť velkou VS animaci
      // (ztmavení -> soupiska domácích -> soupiska soupeře -> finální logo+jméno+VS),
      // a teprve po ní pokračuj výkopem (endIntro() -- volá se sama na konci sekvence).
      vsCardActive = true; vsCardShown = true;
      startVsCardSequence();
    }
    renderer.render(scene,camera);
    return;
  }

  // FILMOVY 3D REPLAY GOLU: ma prednost pred vsim ostatnim (i pred freeze) - dokud bezi,
  // simulace/AI/vstup jsou uplne vypnute, jen se dokola prehrava ulozenych 5s ze
  // scoreGoal() a mezi smyckami se strida kamera (viz updateReplay/updateReplayCamera).
  if(replayActive){
    _hideRings();
    updateReplay(dt);
    return;
  }

  // GÓLOVÁ OSLAVA: běh ke praporku + čelní kamera na střelce + náhodný Mixamo klip —
  // má přednost před vším ostatním (i před freeze), dokud neskončí (viz scoreGoal() /
  // startGoalCelebration() / finishGoalCelebration(), která pak sama spustí Goal Replay).
  if(celebActive){ _hideRings(); updateGoalCelebrationPhase(dt); return; }

  // ZÁVĚREČNÁ FILMOVÁ TEČKA: hromadné tleskání + televizní přelet kamery na konci zápasu
  // (90'/120' nebo po penaltovém rozstřelu) — než naskočí Livesport tabulka, viz
  // beginMatchEndCinematic()/checkFullTime()/_nextPenaltyKicker().
  if(isMatchEndCinematic){ updateMatchEndCinematic(dt); return; }

  if(freeze>0 || cornerActive || throwInActive || cardActive || freeKickActive || penaltyActive || celebActive || replayActive || isIntroScene){ aimArrow.visible=false; helpRing.visible=false; _tapMarkT=0; _tapCircle.visible=false; _tapCross.visible=false; }

  // přerušení hry: ztmavení -> přesun hráčů -> krátká pauza (viz runStoppage)
  if(stoppageT>0){
    _hideRings();
    updateStoppage(dt);
    try{ updatePlayerAnimations(0.0001); }catch(e){}
    ball.position.copy(ballPos);
    renderer.render(scene,camera);
    return;
  }

  // FOUL: referee jogs to the spot, card shows, then the set piece is laid out
  if(cardActive){
    _hideRings();
    cardT-=dt;
    updateSetpieceCamera(dt); // řídí se logikou spTeam uvnitř
    refRun(dt);
    setPieceLife(dt, [], {team:spTeam,x:spSpot.x,z:spSpot.z,r:9.15}, 1.0);
    try{ updatePlayerAnimations(dt); }catch(e){}
    ballPos.set(spSpot.x,BALL_R,spSpot.z); ball.position.copy(ballPos);
    updateNameTags();
    captureReplayFrame(); // viz komentář výš — jinak by gól z rovnou přímého/pokutového kopu po kartě přehrál zastaralý buffer
    if(cardT<=0) beginSetPiece();
    renderer.render(scene,camera);
    return;
  }
  // FREE KICK / PENALTY: laid out, waiting for the user to tap and shoot
  if(freeKickActive || penaltyActive){
    _hideRings();
    updateSetpieceCamera(dt);
    if(freeKickActive && !penaltyActive && spKicker){ setPieceLife(dt, [spKicker].concat(wall), {team:spTeam,x:spSpot.x,z:spSpot.z,r:9.15}, 1.0); try{ updatePlayerAnimations(dt); }catch(e){} }
    
    ball.position.copy(ballPos);
    updateNameTags();
    captureReplayFrame(); // viz komentář výš — gól rovnou ze standardky/penalty musí mít čerstvý buffer
    if(spTeam!=='H' && spAutoT>0){ spAutoT-=dt; if(spAutoT<=0){ if(penaltyActive) aiPenalty(); else aiFreeKick(); } }
    renderer.render(scene,camera);
    return;
  }

  if(freeze>0){
    freeze-=dt;
    stepGoalBall(dt);
    // KAMERA SE NEPŘIBLIŽUJE — zůstává v stabilním taktickém nadhledu
    updateCamera(dt);
    // Hráčská fyzika a animace (ruce nahoru jsou nastaveny staticky v startGoalCelebration)
    updatePlayersPhysics(dt);
    updatePlayerAnimations(dt);
    ball.position.copy(ballPos);
    updateNameTags();
    if(freeze<=0) endGoalSequence();
    renderer.render(scene,camera);
    return;
  }

  // CORNER KICK: cinematic freeze while waiting for the user to tap a target
  if(cornerActive){
    updateCamera(dt);
    setPieceLife(dt, [cornerKicker], cornerKicker?{team:cornerTeam,x:cornerKicker.pos.x,z:cornerKicker.pos.z,r:9.2}:null, 1.3);
    // 2026-09-23: same class of bug as the throw-in wait (see updatePlayerAnimations()
    // comment just below in the freeze branch) — this never advanced anyone's mixer while
    // waiting for the corner target, so everyone just held whatever pose they happened to
    // be in the instant the corner was awarded. Keep idle/run running during the wait.
    updatePlayerAnimations(dt);
    ball.position.copy(ballPos);
    updateNameTags();
    captureReplayFrame(); // gól rovnou z rohu musí mít čerstvý replay buffer, viz komentář výš
    renderer.render(scene,camera);
    return;
  }

  // THROW-IN: ball over the thrower's head; user TAPS the grass to throw, AI auto-throws
  if(throwInActive){
    // KAMERA SE VŮBEC NEHÝBE – pevná pozice nastavena v startThrowIn()
    // (žádný lerp, žádný updateCamera – kamera zůstane přesně tam kde je)

    // Zpracování uživatelského inputu UVNITŘ throw-in bloku (controlUser() se zde nevolá)
    if(throwInTeam==='H' && thrower){
      if(input.pass){ input.pass=false; doThrowIn(); }
      if(input.through){ input.through=false; doThrowIn(); }
      if(input.throughLob){ input.throughLob=false; doThrowIn(); }
    }

    if(thrower){
      // Ball held BEHIND the head (opposite the direction he's facing into the pitch), not
      // floating straight above it — matches the wind-up pose asserted below.
      const behind = 0.32;
      ballPos.set(
        thrower.pos.x - thrower.face.x * behind,
        2.15,
        thrower.pos.z - thrower.face.z * behind + (throwZ>0?-0.25:0.25)
      );
    }
    // 2026-09-23: this branch never called updatePlayerAnimations() — every player's
    // AnimationMixer just sat frozen on whatever pose it happened to be mid-blend on
    // the instant the throw-in started (mixer.update() never fires here), for up to
    // 1.5s. That's the "frozen mannequin on the line" look the user reported — NOT a
    // missing clip or a crash, the AI auto-throw timer just below already worked fine
    // without any animation. Keep everyone's idle/base loop running during the wait
    // (thrower's wind-up pose below still wins since it's asserted AFTER this).
    if(thrower) setPieceLife(dt, [thrower], {team:throwInTeam,x:thrower.pos.x,z:thrower.pos.z,r:7}, 1.0);
    updatePlayerAnimations(dt);
    if(thrower && thrower.anim){
      // 2026-09-23 (user request): real player_throw_in.fbx wind-up instead of the old
      // hard-coded "-2.7 rad" arm-rotation hack (findBone() didn't even resolve those bones
      // until today's fix, so that hack had been a silent no-op this whole time). MUST run
      // AFTER updatePlayerAnimations() above — that call's normal idle/run playBase() would
      // otherwise immediately overwrite this pose for the thrower too. Hold at ~28% into the
      // clip every frame while waiting — the "cocked back, ball behind the head, about to
      // throw" moment, not the follow-through — via renderAt(), which samples a specific
      // clip time without advancing the mixer's own clock, so it stays locked on that exact
      // wind-up frame for the whole wait regardless of how long the user takes to aim.
      const clip = getClip('throwIn');
      thrower.anim.renderAt('throwIn', clip ? clip.duration * 0.28 : 0);
    }
    if(throwInTeam!=='H'){ throwInTimer-=dt; if(throwInTimer<=0) doThrowIn(); }   // AI throws itself (already worked — timer-based, no animation dependency)
    ball.position.copy(ballPos);
    updateNameTags();
    captureReplayFrame(); // gól rovnou z autu musí mít čerstvý replay buffer, viz komentář výš
    renderer.render(scene,camera);
    return;
  }

  // === ONLINE PENALTY PvP (guest-side): žádná lokální fyzika, jen zrcadlení hosta ===
  if(isPenaltyShootoutGuestView){
    applyOnlinePenaltyGuestFrame(dt);
    return;
  }

  // === PENALTY ROZSTŘEL — přeskočíme normální herní loopu ===
  if(isPenaltyShootout){
    updatePenaltyShootout(dt);
    updatePlayerAnimations(dt);
    _penaltyVisualOverrides(dt);
    // ONLINE PENALTY PvP (host-side): throttled (~20Hz) doplňkový stream pro guesta --
    // hustší vzorkování pro plynulý let míče mezi mimořádnými event-style odesláními výše.
    if(IS_PENALTY_ONLINE_HOST){
      _penOnlineSnapAccum += dt;
      if(_penOnlineSnapAccum >= PEN_ONLINE_SNAPSHOT_DT){
        _penOnlineSnapAccum = 0;
        _publishPenaltyOnlineSnapshot();
      }
    }

    // C) Fyzikální detekce: gól / zákrok / minutí (Box3 hitbox, SPOJITĚ)
    // Napřed necháme míč doletět (updateBall), pak testujeme SKUTEČNOU dráhu
    // za tento snímek (starý bod → nový bod), ne jediný bod PŘED pohybem.
    // Při rychlosti střely 52-60 m/s a tenkém hitboxu (0.8 m) mohl míč dřív
    // mezi dvěma snímky celý hitbox "protunelovat" beze změny.
    const _prevBallX = ballPos.x, _prevBallY = ballPos.y, _prevBallZ = ballPos.z;
    updateBall(dt);

    if(_penBallFlight && !_penDecided && _penaltyPhase==='result'){
      const isH = _penBallShotBy==='H';
      const goalX = isH ? HX : -HX;
      // Skutečné překročení brankové čáry MEZI minulou a novou pozicí (ne
      // odhad dopředu podle rychlosti — díky updateBall(dt) výše už víme,
      // kam míč tento snímek REÁLNĚ doletěl).
      const crossedGoal = isH ? (_prevBallX < goalX && ballPos.x >= goalX)
                               : (_prevBallX > goalX && ballPos.x <= goalX);

      // KROK 1: hitbox brankáře — těsně u těla, testovaný SPOJITĚ (víc
      // vzorků podél úsečky prev→current), aby ho rychlý míč nemohl
      // "přeskočit" mezi dvěma snímky beze zásahu.
      const KEEPER_HITBOX_HALF_X = 0.40;
      const KEEPER_HITBOX_HALF_Z = 0.42;
      const SWEEP_STEPS = 6;
      let gkHit = false;
      const sweptHit = (gkBox: THREE.Box3): boolean => {
        for(let s=0; s<=SWEEP_STEPS; s++){
          const st = s / SWEEP_STEPS;
          const sph = new THREE.Sphere(new THREE.Vector3(
            _prevBallX + (ballPos.x - _prevBallX) * st,
            _prevBallY + (ballPos.y - _prevBallY) * st,
            _prevBallZ + (ballPos.z - _prevBallZ) * st
          ), BALL_R*1.1);
          if(gkBox.intersectsSphere(sph)) return true;
        }
        return false;
      };
      if(isH){
        // Away GK: hitbox středovaný na SKUTEČNOU aktuální (interpolovanou)
        // pozici modelu — agk.pos.z. Dřív se tu bral _penAwayGKDiveZ, což je
        // CÍLOVÁ pozice skoku (kam brankář teprve míří), ne kde vizuálně
        // skutečně je. Skok trvá ~0.75s, míč doletí za ~0.25-0.3s, takže
        // fyzický box byl většinu letu úplně jinde než viditelný model —
        // "duch": míč proletěl skrz tělo, chytání se dělo v prázdném
        // prostoru u cíle skoku.
        const agk = awayPlayers.find(p=>p.isGK)||awayPlayers[0];
        if(agk && agk.mesh){
          const gkCenterZ = agk.pos.z;
          const gkBox = new THREE.Box3(
            new THREE.Vector3(agk.mesh.position.x - KEEPER_HITBOX_HALF_X, 0, gkCenterZ - KEEPER_HITBOX_HALF_Z),
            new THREE.Vector3(agk.mesh.position.x + KEEPER_HITBOX_HALF_X, 2.1, gkCenterZ + KEEPER_HITBOX_HALF_Z)
          );
          gkHit = sweptHit(gkBox);
          if(gkHit){
            // Odraz zpět do hřiště (míč přiletěl zleva, odráží se doprava)
            ballVel.set(-(5 + Math.random()*2), 1.5, (Math.random()-0.5)*2);
            ballPos.x = agk.mesh.position.x - 1.0;
          }
        }
      } else {
        // Home GK: Box3 sleduje aktuální pozici _penGKZ (po skoku) — tahle
        // strana už byla synchronní s vizuálem, jen přidáváme spojitý test.
        // OPRAVA (2026-08-27, KRITICKÝ CRASH — TOHLE rozbíjelo offline penalty
        // proti botovi): `_pgk` byl odkazovaný jako kdyby byl globální, ale ve
        // skutečnosti je deklarovaný jen jako LOKÁLNÍ `const` uvnitř úplně JINÉ
        // funkce (_penaltyVisualOverrides), jiný scope -- čistý ReferenceError za
        // běhu. Tenhle blok běží PO updateBall(dt) ale PŘED renderer.render() na
        // konci isPenaltyShootout větve ve frame(), takže výjimka spolehlivě
        // zabránila vykreslení KAŽDÉHO snímku od okamžiku výstřelu AI dál --
        // requestAnimationFrame(frame) je naplánované hned na ZAČÁTKU frame(),
        // takže smyčka běžela dál, jen pořád crashovala na stejném místě dřív,
        // než se cokoliv stihlo překreslit -> plátno zamrzlo navždy ("zaseknutý
        // rozstřel"), gól/chyceno/mimo se nikdy nevyhodnotilo. Nastávalo to na
        // KAŽDÉM kopu AI (tým A, isH===false spadá právě sem), zatímco lidské
        // (tým H) kopy na AWAY bránu (větev `if(isH)` výše, s lokálně properly
        // deklarovaným `agk`) fungovaly v pořádku -- proto to vypadalo jako
        // "bot nekope, míč zmizí, nic se nevyhodnotí".
        const _pgk = homePlayers.find(p=>p.isGK)||homePlayers[0];
        if(_pgk && _pgk.mesh){
          const gkBox = new THREE.Box3(
            new THREE.Vector3(_pgk.mesh.position.x - KEEPER_HITBOX_HALF_X, 0, _penGKZ - KEEPER_HITBOX_HALF_Z),
            new THREE.Vector3(_pgk.mesh.position.x + KEEPER_HITBOX_HALF_X, 2.1, _penGKZ + KEEPER_HITBOX_HALF_Z)
          );
          gkHit = sweptHit(gkBox) && ballVel.length() > 1.5;
          if(gkHit){
            // Odraz dopředu do hřiště
            ballVel.set(5 + Math.random()*2, 1.5, (Math.random()-0.5)*2);
            ballPos.x = _pgk.mesh.position.x + 1.0;
          }
        }
      }

      if(gkHit){
        // KROK 1 splněn → SKUTEČNÁ kolize s tělem brankáře → CHYCENO
        _recordPenResult(_penBallShotBy, false, false);
      } else if(crossedGoal){
        // Přepočítej pozici míče na ploše brány interpolací PODÉL skutečné
        // dráhy tohoto snímku (prev → current), ne extrapolací dopředu.
        const t = Math.abs((goalX - _prevBallX) / Math.max(Math.abs(ballPos.x - _prevBallX), 0.001));
        const gz = _prevBallZ + (ballPos.z - _prevBallZ) * t;
        const gy = _prevBallY + (ballPos.y - _prevBallY) * t;

        // Břevno: míč přes horní tyč ale odrazová trajektorie dolů → GÓL
        const hitCrossbar = gy >= PEN_GOAL_H - 0.08 && gy <= PEN_GOAL_H + 0.2 && ballVel.y < 0;
        // KROK 2: brankář ho fyzicky NETREFIL (gkHit==false výše) a míč je
        // uvnitř širokých hranic brány (mezi tyčemi PEN_GMZ, pod břevnem
        // PEN_GOAL_H) → tohle MUSÍ být 100% GÓL, žádné fingované chycení.
        const inGoal = (Math.abs(gz) < PEN_GMZ) && (gy > 0) && (gy < PEN_GOAL_H || hitCrossbar);
        const aboveCrossbar = gy > PEN_GOAL_H + 0.25 && !hitCrossbar;
        const wideMiss = Math.abs(gz) >= PEN_GMZ;

        if(inGoal){
          _recordPenResult(_penBallShotBy, true, false);
        } else if(aboveCrossbar || wideMiss){
          // KROK 3: mimo obojí → MINUTÍ. OPRAVA (2026-08-27): dřív se sem
          // předávalo `aboveCrossbar` -- wide miss (mimo tyč, pod břevnem)
          // tak dostal isOverhit=false a popup/overlay ho omylem ukázaly
          // jako CHYCENO! místo MIMO!. Teď je JAKÝKOLI zásah do téhle větve
          // (nad břevnem i mimo tyče) vždycky "miss" = true.
          _recordPenResult(_penBallShotBy, false, true);
        }
        // Pokud ještě nelze rozhodnout (míč teprve letí), počkáme na příští snímek
      } else if(_penaltyPhaseT > 1.8){
        // Bezpečnostní pojistka: normální let trvá ~0.25-0.35s. Pokud po
        // >1.8s pořád nemáme rozhodnutí (např. míč něco jiného pohltilo),
        // NIKDY nehlásit "chyceno" bez skutečné kolize — fallback je MINUTÍ.
        _recordPenResult(_penBallShotBy, false, true);
      }
    }

    updatePenaltyCamera(dt);
    updateNameTags();
    renderer.render(scene,camera);
    return;
  }

  // ── ONLINE PvP (guest-side): tohle zařízení nikdy neprovádí lokální simulaci (žádná
  // fyzika/AI/kolize/kop-off/faul-logika) -- jen vizuálně přehrává poslední přijatý stav
  // od hosta. config.online je undefined pro Ligu/Přátelák/Turnaje/WC/lokální kamarádský
  // zápas a config.online.isHost je true na hostově zařízení -> tenhle blok se pro ně
  // nikdy nespustí (100% beze změny chování).
  if (config.online && config.online.isHost === false) {
    applyOnlineGuestFrame(dt);
    return;
  }

  if(isStatsPaused){
    // ONLINE PvP (Livesport poločas): dokud čekáme na druhou stranu, znovu a znovu
    // zkoušej maybeResumeFromHalfTime() -- pokrývá 30s bezpečnostní timeout, i kdyby
    // soupeř nikdy neklikl/nepřipojil se zpátky (viz onStatsContinueClick/
    // setPeerHalftimeReady výše). Pozápasové okno (isHalftimeWindowActive===false) tímhle
    // beze změny -- tam se čeká jen na jedno kliknutí, viz onStatsMenuClick.
    if(isHalftimeWindowActive){ try{ maybeResumeFromHalfTime(); }catch(e){} }
    renderer.render(scene,camera);
    return;
  }

  if(!(isKickOff && !config.online && !IS_TRAINING && !IS_PENALTY_MINIGAME && kickOffTeam==='H')) matchClock += dt;   // čas stojí, dokud hráč nedá KICK OFF
  if(forcedUserT>0) forcedUserT-=dt;
  if(foulCooldown>0) foulCooldown-=dt;
  if(cornerLockT>0) cornerLockT-=dt; else cornerLockActive=false;
  if(aiCornerPending){ aiCornerT-=dt; if(aiCornerT<=0) aiTakeCorner(); }
  // Hodiny: 0→90' regulérní | 90'→120' ET (matchClock stoupá plynule bez resetu)
  {
    const rawMin = Math.floor(matchClock/100*90);
    const displayMin = Math.min(isExtraTime ? 120 : 90, rawMin);
    elClock.textContent = String(displayMin).padStart(2,'0') + (isExtraTime ? "' ET" : "'");
  }
  if(checkFullTime()){ renderer.render(scene,camera); return; }
  if(checkHalfTime()){ renderer.render(scene,camera); return; }

  // who is the user controlling
  userPlayer = activeHomePlayer();
  try{ updateMiniMap(now); }catch(e){}
  // ONLINE PvP (host-side only): tým A ovládá guest přes síť, ne AI. config.online je
  // undefined pro Ligu/Přátelák/Turnaje/WC/lokální kamarádský zápas -> remotePlayer tam
  // zůstává null a nic z tohodle bloku se pro ně nikdy nespustí.
  if (config.online && config.online.isHost) {
    remotePlayer = activeAwayPlayer();
  }
  computeChasers();
  helpTarget = homeCover;
  updateFormationTargets();
  try{ tickFatigue(dt); }catch(e){}

  // control + AI
  controlUser(dt);
  if (config.online && config.online.isHost) controlRemote(dt);
  for(const p of players) runAI(p, dt);
  runKickoff(dt);

  updateDuels(dt);
  updateTackles(dt);
  updatePlayersPhysics(dt);
  resolveCollisions();
  if(restartGuard){
    restartGuard.t -= dt;
    const _rg = restartGuard;
    if(_rg.t<=0 || !controller || dist2(ballPos.x,ballPos.z,_rg.x,_rg.z) > 6*6){ restartGuard=null; }
    else for(const q of players){
      if(q.team===_rg.team || q.isGK || q.isExpelled || q.sentOff) continue;
      const dx=q.pos.x-_rg.x, dz=q.pos.z-_rg.z, d=Math.hypot(dx,dz);
      if(d<_rg.r){ const k=_rg.r/(d||1); q.pos.x=clamp(_rg.x+(d?dx:1)*k,-HX,HX); q.pos.z=clamp(_rg.z+(d?dz:0)*k,-HZ,HZ); }
    }
  }
  updateAerials(dt);
  // updateCrossHeader — ODSTRANĚNO (centr přes canvas zrušen)
  updateCelebrations(dt);  // 3D gólové oslavy u rohového praporku
  updatePenaltyShootout(dt); // penalty rozstřel v play-off
  updatePlayerAnimations(dt);
  updateBall(dt);
  updateCamera(dt);
  updateMarker();
  updateNameTags();
  captureReplayFrame();
  if(IS_TRAINING) updateTrainingTick(dt);

  renderer.render(scene,camera);

  // ONLINE PvP (host-side only): throttled (~15Hz) zápis stavu zápasu pro guesta.
  // config.online je undefined pro každý jiný zápas -> tenhle blok se tam nikdy nespustí.
  if (config.online && config.online.isHost && config.online.onLocalSnapshot) {
    onlineSnapAccum += dt;
    if (onlineSnapAccum >= ONLINE_SNAPSHOT_DT) {
      onlineSnapAccum = 0;
      try {
        config.online.onLocalSnapshot(buildOnlineSnapshot());
      } catch(e) {}
    }
  }
}
// ============================================================
//  MINIHRA "TRÉNINK" (Skill Games, 2026-09-23) — viz project memory.
//  Reuse 100 % existující fyziky/AI/kolizí/kamery (stejná jako Liga/Přátelák/Turnaje/
//  World Cup/online PvP/ostatní minihry) — jen s dočasně zúženými homePlayers/awayPlayers/
//  players poli na hráče aktuální vlny/cvičení (ostatní jsou skryti, ne odstraněni ze hry).
//  Guardy v scoreGoal()/endLineOut()/startThrowIn()/startFoul()/checkFullTime()/
//  checkHalfTime() zajišťují, že normální herní subsystémy (gól/oslava/replay/roh/aut/
//  faul/poločas/konec zápasu) se tu nikdy nespustí — jen tahle vlastní jednoduchá logika.
// ============================================================
function _shuffleArr(arr){
  for(let i=arr.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); const t=arr[i]; arr[i]=arr[j]; arr[j]=t; }
  return arr;
}
let _trainingOverlayEl: HTMLElement|null = null;
function _showTrainingOverlay(mode:'triangle'|'freekick'|'vsattack'){
  if(_trainingOverlayEl) return;
  const el=document.createElement('div');
  el.id='trainingOverlay';
  el.style.cssText='position:absolute;top:0;left:0;right:0;z-index:900;font-family:Teko,sans-serif;pointer-events:none;text-align:center;';
  const label = mode==='triangle' ? L('training.modeTriangle')
              : mode==='freekick' ? L('training.modeFreekick')
              : L('training.modeVsattack');
  el.innerHTML=`
    <div style="background:linear-gradient(rgba(0,0,0,.82),transparent);padding:8px 12px 18px;">
      <div style="color:#39ff8c;font-size:1.6vh;font-weight:900;letter-spacing:2px;text-shadow:0 2px 8px #000;">${label}</div>
      <div id="trainingStatus" style="color:#fff;font-size:2.4vh;font-weight:800;text-shadow:0 2px 8px #000;margin-top:2px;"></div>
    </div>`;
  document.getElementById('wrap')?.appendChild(el);
  _trainingOverlayEl = el;
}
function _updateTrainingHud(text:string){
  const el=document.getElementById('trainingStatus');
  if(el) el.textContent=text;
}
function _hideTrainingOverlay(){
  _trainingOverlayEl?.remove(); _trainingOverlayEl=null;
}
function startTraining(){
  referee.mesh.visible=false; pedestal.visible=false;
  if(TRAINING_MODE==='triangle') startTrainingTriangle();
  else if(TRAINING_MODE==='freekick') startTrainingFreekick();
  else if(TRAINING_MODE==='vsattack') startTrainingVsAttack();
}
function _trainingComplete(success:boolean){
  if(matchEnded) return;
  _trainingSuccess = success;
  window.removeEventListener('pointerdown', _onTfkPointerDown);
  window.removeEventListener('pointermove', _onTfkPointerMove);
  window.removeEventListener('pointerup', _onTfkPointerUp);
  if(_triGuideMesh){ scene.remove(_triGuideMesh); _triGuideMesh=null; }
  if(_triZoneMesh){ scene.remove(_triZoneMesh); _triZoneMesh=null; }
  _hideTrainingOverlay();
  if(success) { try{ sfxCheer(); }catch(e){} }
  setTimeout(()=>{ try{ endMatch(); }catch(e){} }, success ? 900 : 500);
}

// ---- A) TROJÚHELNÍKOVÉ PŘIHRÁVKY ------------------------------------------------------
let _triCorners:any[]=[]; let _triLastHolder:any=null; let _triPassCount=0; let _triRequired=9; let _triTimeLeft=30; let _triActive=false;
let _triGuideMesh:any=null;
let _triZoneMesh:any=null; let _triZonePts:{x:number,z:number}[]=[];
let _triPinRadius=3.4;     // "vlastní malá zóna" — hráč bez míče se z ní nesmí vzdálit
let _triDir=0;             // 0 = směr kola ještě neurčen, 1/-1 = ustálený směr oběhu po přihrání
// bod-v-trojúhelníku (2D, XZ rovina) — pro kontrolu, jestli míč je stále v ohraničeném poli
function _pointInTriangleXZ(px:number,pz:number, a:{x:number,z:number}, b:{x:number,z:number}, c:{x:number,z:number}){
  const s1=(b.x-a.x)*(pz-a.z)-(b.z-a.z)*(px-a.x);
  const s2=(c.x-b.x)*(pz-b.z)-(c.z-b.z)*(px-b.x);
  const s3=(a.x-c.x)*(pz-c.z)-(a.z-c.z)*(px-c.x);
  const hasNeg=(s1<0)||(s2<0)||(s3<0);
  const hasPos=(s1>0)||(s2>0)||(s3>0);
  return !(hasNeg && hasPos);
}
function _drawTrainingTriangleGuide(){
  if(_triGuideMesh){ scene.remove(_triGuideMesh); _triGuideMesh=null; }
  const pts=_triCorners.map(p=>new THREE.Vector3(p.pos.x,0.06,p.pos.z));
  pts.push(pts[0].clone());
  const geo=new THREE.BufferGeometry().setFromPoints(pts);
  const mat=new THREE.LineBasicMaterial({color:0x39ff8c, transparent:true, opacity:0.9});
  _triGuideMesh=new THREE.Line(geo, mat);
  scene.add(_triGuideMesh);
  // Zakázaná zóna — svítící ohraničené pole kolem trojúhelníku (odsazené od rohů).
  // Míč, který ho opustí, cvičení okamžitě ukončí (viz updateTrainingTick()).
  if(_triZoneMesh){ scene.remove(_triZoneMesh); _triZoneMesh=null; }
  const cx=_triCorners.reduce((s,p)=>s+p.pos.x,0)/_triCorners.length;
  const cz=_triCorners.reduce((s,p)=>s+p.pos.z,0)/_triCorners.length;
  const PAD=1.9; // zóna je o 50 % větší než samotný trojúhelník (prostor na doběh/nahrávku)
  _triZonePts = _triCorners.map(p=>({x:cx+(p.pos.x-cx)*PAD, z:cz+(p.pos.z-cz)*PAD}));
  const zonePts=_triZonePts.map(p=>new THREE.Vector3(p.x,0.05,p.z));
  zonePts.push(zonePts[0].clone());
  const zgeo=new THREE.BufferGeometry().setFromPoints(zonePts);
  const zmat=new THREE.LineDashedMaterial({color:0x39ff8c, transparent:true, opacity:0.75, dashSize:0.6, gapSize:0.35});
  _triZoneMesh=new THREE.Line(zgeo, zmat);
  _triZoneMesh.computeLineDistances();
  scene.add(_triZoneMesh);
}
function _triResetBall(){
  const holder = _triLastHolder || _triCorners[0];
  if(!holder) return;
  ballPos.set(holder.pos.x, BALL_R, holder.pos.z); ballVel.set(0,0,0);
  controller=holder; possTeam='H'; lastTouchTeam='H'; ballGravScale=1; ballCurve=0;
}
function startTrainingTriangle(){
  const pool=_shuffleArr(homePlayers.filter(p=>!p.isGK));
  _triCorners = pool.slice(0,3);
  while(_triCorners.length<3 && homePlayers.length){ _triCorners.push(homePlayers[_triCorners.length % homePlayers.length]); }
  const keep=new Set(_triCorners);
  for(const p of players){
    if(p.mesh) p.mesh.visible = keep.has(p);
    if(p.label) p.label.style.display = keep.has(p) ? '' : 'none';
  }
  homePlayers = _triCorners.slice();
  awayPlayers = [];
  players.length=0; players.push(..._triCorners);
  const R=15;
  const angles=[Math.PI/2, Math.PI/2+2*Math.PI/3, Math.PI/2+4*Math.PI/3];
  _triCorners.forEach((p,i)=>{
    const ang=angles[i];
    const x=Math.cos(ang)*R, z=Math.sin(ang)*R;
    p.pos.set(x,0,z); p.vel.set(0,0,0); p.face.set(-Math.cos(ang),0,-Math.sin(ang));
    // "Přišpendlený" domovský roh — hráč (s míčem i bez něj) se z něj nesmí vzdálit víc
    // než _triPinRadius, viz clamp v updatePlayersPhysics(). Zamezuje volnému pohybu i
    // sólovému obíhání trojúhelníku s míčem — jediná cesta k dalšímu rohu je PASS.
    p._triHome = {x, z};
    if(p.mesh){ p.mesh.visible=true; p.mesh.position.set(x,0,z); p.mesh.rotation.y=Math.atan2(p.face.x,p.face.z); }
  });
  _drawTrainingTriangleGuide();
  ballPos.set(_triCorners[0].pos.x, BALL_R, _triCorners[0].pos.z); ballVel.set(0,0,0);
  controller=_triCorners[0]; possTeam='H'; lastTouchTeam='H'; ballGravScale=1; ballCurve=0;
  _triLastHolder=_triCorners[0]; _triPassCount=0; _triDir=0;
  // Obtížnost dle OVR týmu — silnější tým má o něco méně času (obtížnější tempo)
  const ovrT=clamp((homeTeamAvgOvr-50)/50,0,1);
  _triRequired=9; _triTimeLeft = Math.max(30, 42-ovrT*8); // 9 přesných přihrávek = 3 celé okruhy dokola
  _triActive=true;
  camera.position.set(0,44,50); camera.lookAt(0,0,0);
  // Jen joystick + Přihrávka — Střela/Průnik tu nedávají smysl (žádný soupeř/brána)
  ['btnShoot','btnThrough'].forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display='none'; });
  _showTrainingOverlay('triangle');
  _updateTrainingHud(`0/${_triRequired}  ⏱ ${Math.ceil(_triTimeLeft)}s`);
}

// ---- B) TRESTNÉ KOPY (křivkou kolem zdi) ------------------------------------------------
let _tfkSpot=new THREE.Vector3(); let _tfkGoalX=0; let _tfkKicker:any=null; let _tfkWall:any[]=[];
let _tfkPath:{x:number,y:number,t:number}[]=[]; let _tfkFired=false; let _tfkDone=false;
function _onTfkPointerDown(e:PointerEvent){
  if(!IS_TRAINING_FREEKICK || _tfkFired) return;
  const tgt=e.target as HTMLElement;
  if(tgt?.closest?.('#btnZone,#joyZone')) return;
  _tfkPath=[{x:e.clientX,y:e.clientY,t:performance.now()}];
}
function _onTfkPointerMove(e:PointerEvent){
  if(!IS_TRAINING_FREEKICK || _tfkFired || _tfkPath.length===0) return;
  _tfkPath.push({x:e.clientX,y:e.clientY,t:performance.now()});
  if(_tfkPath.length>80) _tfkPath.shift();
}
function _onTfkPointerUp(e:PointerEvent){
  if(!IS_TRAINING_FREEKICK || _tfkFired || _tfkPath.length===0) return;
  const start=_tfkPath[0];
  const dx=e.clientX-start.x, dy=e.clientY-start.y;
  const dist=Math.hypot(dx,dy);
  if(dist<12){ _tfkPath=[]; return; } // ignore taps/too-short gestures
  _tfkFired=true;
  _tfkPath.push({x:e.clientX,y:e.clientY,t:performance.now()});
  const elapsed=Math.max((performance.now()-start.t)/1000, 0.04);
  const speed=dist/elapsed;
  // Zakřivení: max. podepsaná kolmá odchylka nakreslené dráhy od přímky start→konec
  const D=dist||1, ux=dx/D, uy=dy/D;
  let curveDev=0;
  for(const p of _tfkPath){
    const rx=p.x-start.x, ry=p.y-start.y;
    const perp = rx*(-uy)+ry*ux;
    if(Math.abs(perp)>Math.abs(curveDev)) curveDev=perp;
  }
  _fireTrainingFreekick(dx,dy,speed,curveDev);
}
function _fireTrainingFreekick(swipeDX:number, swipeDY:number, swipeSpeed:number, curveDev:number){
  const shooter=_tfkKicker;
  const sx=_tfkSpot.x, sz=_tfkSpot.z, gx=_tfkGoalX;
  const distToGoal=Math.abs(gx-sx);
  const rawZ=(swipeDX/Math.max(window.innerWidth,1))*GMZ*2.6;
  const atkStat=shooter?.attack||70;
  const accuracy=Math.min(1, atkStat/100);
  const noise=(1-accuracy)*GMZ*0.3*(Math.random()*2-1);
  const tz=clamp(rawZ+noise, -GMZ*0.92, GMZ*0.92);
  const upRatio=-swipeDY/Math.max(window.innerHeight,1);
  const aimY=clamp(0.5+upRatio*3.2, 0.3, GOAL_H+0.7);
  const bdx=gx-sx, bdz=tz-sz, horDist=Math.hypot(bdx,bdz)||1;
  const spd=clamp(24+distToGoal*0.55+swipeSpeed*0.015, 26, 46);
  const vy=aimY*2.6+distToGoal*0.05;
  ballVel.set((bdx/horDist)*spd, vy, (bdz/horDist)*spd);
  ballGravScale=1;
  const curveMag=clamp(Math.abs(curveDev)/55, 0, 1)*8.5;
  ballCurve = curveDev===0 ? 0 : Math.sign(curveDev)*curveMag*(bdx>=0?1:-1);
  controller=null; ballPossessionCd=0.5; lastTouchTeam='H';
  if(shooter) triggerKick(shooter); sfxKick();
  _updateTrainingHud(L('training.ballFlying'));
}
function startTrainingFreekick(){
  const dist=18+Math.random()*10;
  const angle=(Math.random()*2-1)*0.55;
  const gx=HX;
  const sx=gx-Math.cos(angle)*dist;
  const sz=Math.sin(angle)*dist;
  _tfkSpot.set(sx,0,sz); _tfkGoalX=gx;
  ballPos.set(sx,BALL_R,sz); ballVel.set(0,0,0); ball.position.copy(ballPos);

  const homeOutfield=homePlayers.filter(p=>!p.isGK);
  _tfkKicker = homeOutfield[Math.floor(Math.random()*homeOutfield.length)] || homePlayers[0];
  _tfkKicker.pos.set(sx-1.6,0,sz); _tfkKicker.face.set(1,0,0); _tfkKicker.vel.set(0,0,0);

  const awayGK=awayPlayers.find(p=>p.isGK)||awayPlayers[0];
  if(awayGK){ awayGK.pos.set(gx-0.5,0,0); awayGK.face.set(-1,0,0); awayGK.vel.set(0,0,0); awayGK.diveT=0; }

  const defArr=_shuffleArr(awayPlayers.filter(p=>!p.isGK));
  const n=Math.min(3+Math.floor(Math.random()*2), defArr.length);
  _tfkWall=[];
  const wx=sx+9.15;
  for(let i=0;i<n;i++){
    const d=defArr[i];
    d.pos.set(wx,0, sz+(i-(n-1)/2)*0.85);
    d.vel.set(0,0,0); d.face.set(-1,0,0);
    _tfkWall.push(d);
  }
  const keep=new Set([_tfkKicker, awayGK, ..._tfkWall].filter(Boolean));
  for(const p of players){
    if(p.mesh) p.mesh.visible=keep.has(p);
    if(p.label) p.label.style.display=keep.has(p)?'':'none';
  }
  homePlayers=[_tfkKicker];
  awayPlayers=(awayGK?[awayGK]:[]).concat(_tfkWall);
  players.length=0; players.push(...homePlayers, ...awayPlayers);
  players.forEach(p=>{ if(p.mesh) p.mesh.position.set(p.pos.x,0,p.pos.z); });

  controller=_tfkKicker; possTeam='H'; lastTouchTeam='H';
  camera.position.set(sx-4.5, 3.4, sz);
  camera.lookAt(gx, 1.2, 0);

  _tfkFired=false; _tfkDone=false; _tfkPath=[];
  const ids=['btnThrough','btnPass','btnSprint','btnShoot','joyZone','miniMap','mmBar'];
  ids.forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display='none'; });
  window.addEventListener('pointerdown', _onTfkPointerDown);
  window.addEventListener('pointermove', _onTfkPointerMove);
  window.addEventListener('pointerup', _onTfkPointerUp);
  _showTrainingOverlay('freekick');
  _updateTrainingHud(L('training.drawCurveHint'));
}

// ---- C) VS ATTACK (náhodné útočné vlny) --------------------------------------------------
let _tvaHomeFull:any[]=[]; let _tvaAwayFull:any[]=[];
let _tvaTimeLeft=45; let _tvaResetT=0; let _tvaLastScenarioIdx=-1;
function _trainingVsAttackScheduleReset(){
  if(_tvaResetT>0) return;
  // Bleskové resetování — jen krátká pauza na "vymazání" staré vlny, žádné dloouhé prodlení.
  _tvaResetT=0.55;
  controller=null; ballVel.set(0,0,0);
}
function _trainingVsAttackNewWave(){
  const scenarios=[[3,1],[2,1],[1,1],[2,2]];
  // Vždy jiný počet hráčů než v předchozí vlně (např. z 3v1 na 1v1) — nikdy dvakrát stejný scénář za sebou.
  let idx=Math.floor(Math.random()*scenarios.length);
  if(scenarios.length>1){ while(idx===_tvaLastScenarioIdx) idx=Math.floor(Math.random()*scenarios.length); }
  _tvaLastScenarioIdx=idx;
  const [atkN, defN] = scenarios[idx];
  const atkPool=_shuffleArr(_tvaHomeFull.filter(p=>!p.isGK));
  const attackers=atkPool.slice(0, Math.min(atkN, atkPool.length || 1));
  const defPoolOutfield=_shuffleArr(_tvaAwayFull.filter(p=>!p.isGK));
  const defenders=defPoolOutfield.slice(0, Math.min(defN, defPoolOutfield.length));
  const awayGK=_tvaAwayFull.find(p=>p.isGK)||_tvaAwayFull[0];
  const active=[...attackers, ...(awayGK?[awayGK]:[]), ...defenders];
  const activeSet=new Set(active);
  for(const p of [..._tvaHomeFull, ..._tvaAwayFull]){
    if(p.mesh) p.mesh.visible = activeSet.has(p);
    if(p.label) p.label.style.display = activeSet.has(p) ? '' : 'none';
  }
  homePlayers = attackers.slice();
  awayPlayers = (awayGK?[awayGK]:[]).concat(defenders);
  players.length=0; players.push(...homePlayers, ...awayPlayers);

  const baseX = HX - (18 + Math.random()*8);
  attackers.forEach((p,i)=>{
    const spread = attackers.length<=1 ? 0 : (i-(attackers.length-1)/2)*7;
    p.pos.set(baseX+(Math.random()*4-2), 0, spread+(Math.random()*3-1.5));
    p.vel.set(0,0,0); p.face.set(1,0,0);
    if(p.mesh) p.mesh.position.set(p.pos.x,0,p.pos.z);
  });
  if(awayGK){ awayGK.pos.set(HX-0.5,0,0); awayGK.vel.set(0,0,0); awayGK.face.set(-1,0,0); awayGK.diveT=0;
    if(awayGK.mesh) awayGK.mesh.position.set(awayGK.pos.x,0,awayGK.pos.z); }
  defenders.forEach((p,i)=>{
    const spread = defenders.length<=1 ? 0 : (i-(defenders.length-1)/2)*5;
    p.pos.set(HX-8+(Math.random()*2-1), 0, spread);
    p.vel.set(0,0,0); p.face.set(-1,0,0);
    if(p.mesh) p.mesh.position.set(p.pos.x,0,p.pos.z);
  });
  const carrier = attackers[Math.floor(Math.random()*attackers.length)] || attackers[0];
  if(carrier){
    ballPos.set(carrier.pos.x, BALL_R, carrier.pos.z); ballVel.set(0,0,0);
    controller=carrier; possTeam='H'; lastTouchTeam='H'; ballGravScale=1; ballCurve=0;
  }
  lastShot=null;
  _tvaResetT=0;
}
function startTrainingVsAttack(){
  _tvaHomeFull = homePlayers.slice();
  _tvaAwayFull = awayPlayers.slice();
  _trainingVsAttackScore = 0;
  _tvaTimeLeft = 45;
  _trainingVsAttackNewWave();
  _showTrainingOverlay('vsattack');
  _updateTrainingHud(`⚽ 0   ⏱ ${Math.ceil(_tvaTimeLeft)}s`);
}

// ---- Sdílený per-frame tick (voláno z frame() jen když IS_TRAINING) ---------------------
function updateTrainingTick(dt:number){
  if(IS_TRAINING_TRIANGLE){
    if(!_triActive) return;
    // Zakázaná zóna: pokud míč vyjede mimo ohraničené pole kolem trojúhelníku, cvičení
    // OKAMŽITĚ končí neúspěchem (nepřesná/utržená nahrávka mimo hřiště se sem počítá taky).
    if(_triZonePts.length===3 && !_pointInTriangleXZ(ballPos.x, ballPos.z, _triZonePts[0], _triZonePts[1], _triZonePts[2])){
      _triActive=false; _trainingComplete(false); return;
    }
    if(controller && _triCorners.includes(controller) && controller!==_triLastHolder){
      // Musí se přihrávat postupně dokola (do DALŠÍHO rohu) — první přihrávka určí směr
      // oběhu (po/proti směru hodinových ručiček), další musí ten stejný směr dodržet,
      // jinak se do počtu nezapočítá (žádné obíhání ani skákání tam a zpět mezi dvěma rohy).
      const fromIdx=_triCorners.indexOf(_triLastHolder), toIdx=_triCorners.indexOf(controller);
      if(fromIdx>=0 && toIdx>=0){
        const fwd=(fromIdx+1)%3, bwd=(fromIdx+2)%3;
        if(_triDir===0 && toIdx===fwd){ _triDir=1; _triPassCount++; }
        else if(_triDir===0 && toIdx===bwd){ _triDir=-1; _triPassCount++; }
        else if(_triDir===1 && toIdx===fwd){ _triPassCount++; }
        else if(_triDir===-1 && toIdx===bwd){ _triPassCount++; }
        // jinak (nahrávka proti ustálenému směru) se prostě nezapočítá do skóre
      }
      _triLastHolder=controller;
    }
    _triTimeLeft-=dt;
    _updateTrainingHud(`${_triPassCount}/${_triRequired}  ⏱ ${Math.ceil(Math.max(0,_triTimeLeft))}s`);
    if(_triPassCount>=_triRequired){ _triActive=false; _trainingComplete(true); }
    else if(_triTimeLeft<=0){ _triActive=false; _trainingComplete(false); }
    return;
  }
  if(IS_TRAINING_FREEKICK){
    if(_tfkFired && !_tfkDone && controller && controller!==_tfkKicker){
      _tfkDone=true; _trainingComplete(false);
    }
    return;
  }
  if(IS_TRAINING_VSATTACK){
    if(_tvaResetT>0){
      _tvaResetT-=dt;
      if(_tvaResetT<=0) _trainingVsAttackNewWave();
    } else if(lastTouchTeam==='A'){
      // Bránící AI (obránce NEBO brankář) se dotkl/sebral míč -> vlna okamžitě končí,
      // žádné přetahování/dohánění — viz i instantní defenderWins() v updateDuels().
      _trainingVsAttackScheduleReset();
    }
    _tvaTimeLeft-=dt;
    _updateTrainingHud(`⚽ ${_trainingVsAttackScore}   ⏱ ${Math.ceil(Math.max(0,_tvaTimeLeft))}s`);
    if(_tvaTimeLeft<=0){ _trainingComplete(_trainingVsAttackScore>0); }
    return;
  }
}

// 2026-09-26 (user request, "animacni bomba"): celá VS sekvence po nástupu — ztmavení
// obrazovky, pak z pravé strany vyjede barevný banner (barva = SKUTEČNÁ barva dresu,
// viz _homeShirtHex/_awayShirtHex) s klubovým logem, jménem týmu a soupiskou (skutečné
// karty/fotky hráčů pokud existují — u bota jen jména, protože bot žádné karty nemá),
// odjede zpátky doprava, totéž pro soupeře, a nakonec finální logo+jméno+VS karta —
// teprve pak zavolá endIntro() a pustí výkop. Prostý setTimeout timeline (stejný vzor
// jako showTVGoalSequence() o pár set řádků výš) — běží nezávisle na frame()'s
// render tiku, který zatím jen pořád kreslí poslední snímek hřiště na pozadí.
// 2026-09-26 (user request): soupiska na banneru se řadí do formačních řad -- brankář
// dole, obrana nad ním, záloha, útok úplně nahoře -- přesně jak je vidí hráč v sekci
// "Můj tým"/editace sestavy. `homePlayers`/`awayPlayers` jsou VŽDY seřazení flat pole v
// pořadí GK -> DEF -> MID -> FWD (viz buildTeams.ts's ENGINE_SLOT_POS, stejné pro každou
// formaci), a FORMATIONS[formation].rows popisuje přesně tytéž skupiny, jen v opačném
// pořadí (útok nahoře -> brankář dole) -- reverse() nad rows tedy dá GK-first stejně
// jako flat pole, takže je stačí nakrájet po řádcích podle jejich délky.
function _vsSquadCardHtml(p:any){
  if(p && p.data && p.data.card && p.data.card.id){ return `<div class="pc"><div class="pc-fc" data-pid="${String(p.data.card.id).replace(/"/g,'')}"></div></div>`; }
  const nm = String(p.name||'').split(' ').pop()!.slice(0,12).toUpperCase();
  const ovr = Math.round(p.overall || p.data?.overall || 0) || '';
  const pos = String(p.posCode || p.role || '').toUpperCase();
  const tier = ovr>=85 ? 't-elite' : ovr>=75 ? 't-gold' : ovr>=65 ? 't-silver' : 't-bronze';
  const img = (p.data?.imageUrl) ? `<img src="${p.data.imageUrl}" alt="" referrerpolicy="no-referrer">` : `<svg class="pc-sil" viewBox="0 0 100 100"><circle cx="50" cy="36" r="17" fill="#8d97a3"/><path d="M14 100c2-26 17-39 36-39s34 13 36 39z" fill="#8d97a3"/></svg>`;
  return `<div class="pc"><div class="vs-squad-card ${tier}"><b class="pc-ovr">${ovr}</b><em class="pc-pos2">${pos}</em>${img}<div class="pc-name">${nm}</div></div><div class="pc-pos">${pos}</div></div>`;
}
function _vsSquadCardsHtml(team: 'H'|'A'){
  const arr = team==='H' ? homePlayers : awayPlayers;
  const formationName = (config as any).formation || '4-3-3';
  const formation = (FORMATIONS as any)[formationName] || (FORMATIONS as any)['4-3-3'];
  const rowsGkFirst = (formation?.rows ? formation.rows.slice().reverse() : [['GK'],['CB','CB','CB','LB'],['CM','CM','CM'],['LW','ST','RW']]);

  let cursor = 0;
  const rowsHtml: string[] = [];
  for(const row of rowsGkFirst){
    const n = Array.isArray(row) ? row.length : 1;
    const chunk = arr.slice(cursor, cursor+n);
    cursor += n;
    if(!chunk.length) continue;
    rowsHtml.push(`<div class="vs-squad-row">${chunk.map((p:any)=>_vsSquadCardHtml(p)).join('')}</div>`);
  }
  // pojistka: kdyby formace/pole neseděly počtem (nemělo by), dolij zbytek do jednoho řádku
  if(cursor < arr.length){
    rowsHtml.push(`<div class="vs-squad-row">${arr.slice(cursor).map((p:any)=>_vsSquadCardHtml(p)).join('')}</div>`);
  }
  // DOM pořadí GK->FWD + CSS column-reverse na kontejneru = GK vespod, útok nahoře.
  return rowsHtml.join('');
}
function _vsTeamStats(team: 'H'|'A'){
  const arr:any[] = (team==='H' ? homePlayers : awayPlayers).filter((p:any)=>p && !p.isGK);
  const avg = (a:any[], f:(p:any)=>number)=> a.length ? Math.round(a.reduce((t,p)=>t+f(p),0)/a.length) : 0;
  const n = arr.length;
  const defs = arr.slice(0, Math.min(4, n));
  const atts = arr.slice(Math.max(0, n-3));
  const mids = arr.slice(Math.min(4, n), Math.max(Math.min(4, n), n-3));
  return {
    att: avg(atts, p=>p.attack||65),
    mid: avg(mids.length?mids:arr, p=>((p.attack||65)+(p.defense||65))/2),
    def: avg(defs, p=>p.defense||65),
  };
}
function _vsFillBars(){
  const el = document.getElementById('vsBars'); if(!el) return;
  const h = _vsTeamStats('H'), a = _vsTeamStats('A');
  const row = (label:string, hv:number, av:number)=>{
    const t = Math.max(1, hv+av); const hw = Math.round(hv/t*100);
    return `<div class="h2h-brow"><div class="h2h-blab">${label}</div><div class="h2h-bline"><span>${hv}</span><div class="h2h-bar"><i style="width:${hw}%"></i></div><span>${av}</span></div></div>`;
  };
  el.innerHTML = row('ATTACK', h.att, a.att) + row('MIDFIELD', h.mid, a.mid) + row('DEFENCE', h.def, a.def);
  const ho=document.getElementById('vsHomeOvr'), ao=document.getElementById('vsAwayOvr');
  if(ho) ho.textContent = String(Math.round((h.att+h.mid+h.def)/3));
  if(ao) ao.textContent = String(Math.round((a.att+a.mid+a.def)/3));
}
function _vsFillSquadBanner(team: 'H'|'A'){
  const logo = document.getElementById('vsSquadLogo') as HTMLImageElement;
  const name = document.getElementById('vsSquadName');
  const list = document.getElementById('vsSquadList');
  const form = document.getElementById('vsSquadFormation');
  const side = document.getElementById('vsSquadSide');
  if(logo) logo.src = TEAMS[team].logo;
  if(name) name.textContent = String(TEAMS[team].name || (team==='H'?L('match.hud.home'):L('match.hud.opponent'))).slice(0,20);
  if(form) form.textContent = String((config as any).formation || '4-3-3');
  if(side) side.textContent = team==='H' ? 'HOME' : 'AWAY';
  if(list){
    list.innerHTML = _vsSquadCardsHtml(team);
    try{
      const arr = team==='H' ? homePlayers : awayPlayers; const items:any[] = [];
      list.querySelectorAll('.pc-fc').forEach((el:any)=>{ const id=el.getAttribute('data-pid'); const pl:any = arr.find((q:any)=>q && q.data && q.data.card && String(q.data.card.id).replace(/"/g,'')===id); if(pl) items.push({el, card:pl.data.card}); });
      mountLineupCards(items);
    }catch(e){ console.log('lineup cards err', e); }
  }
}
function _vsShowH2H(){
  const overlay = document.getElementById('vsIntroOverlay'); const final = document.getElementById('vsFinalCard');
  if(!overlay || !final) return;
  const set=(id:string,v:string)=>{ const e=document.getElementById(id) as any; if(e){ if(e.tagName==='IMG') e.src=v; else e.textContent=v; } };
  set('vsHomeLogo', TEAMS.H.logo); set('vsAwayLogo', TEAMS.A.logo); set('vsHomeLogo2', TEAMS.H.logo); set('vsAwayLogo2', TEAMS.A.logo);
  set('vsHomeName', String(TEAMS.H.name||'').slice(0,18)); set('vsAwayName', String(TEAMS.A.name||'').slice(0,18));
  set('vsStadium', String((config as any).stadiumName || (TEAMS.H.name+' Stadium')).slice(0,34));
  try{ _vsFillBars(); }catch(e){}
  overlay.classList.add('show'); final.classList.add('show');
  setTimeout(()=>{ final.classList.remove('show'); overlay.classList.remove('show'); }, 4200);
}
function startVsCardSequence(){
  const overlay = document.getElementById('vsIntroOverlay');
  const banner = document.getElementById('vsSquadBanner');
  const final = document.getElementById('vsFinalCard');
  if(!overlay || !banner || !final){ vsCardActive=false; endIntro(); return; }

  if(!document.getElementById('vsFinalCard')!.classList.contains('show')) overlay.classList.add('show');
  try{ ['joyZone','btnZone','miniMap','mmBar','btnThrough','btnPass','btnSprint','btnShoot'].forEach(id=>{ const el=document.getElementById(id); if(el) el.style.visibility='hidden'; }); }catch(e){}
  sfxWhistle();

  // 2026-09-26 (user request, "mnohem delsi dobu, ted je to narychlo"): každý banner teď
  // visí čitelně dlouho (3.5s) místo předchozího rychlého bliknutí -- celá sekvence trvá
  // ~13s místo ~5.5s.
  const SLIDE_IN_AT_H = 400;
  const HOLD_MS = 3300;
  const SLIDE_OUT_AT_H = SLIDE_IN_AT_H + HOLD_MS;
  const SLIDE_IN_AT_A = SLIDE_OUT_AT_H + 600;
  const SLIDE_OUT_AT_A = SLIDE_IN_AT_A + HOLD_MS;
  const BALL_AT = SLIDE_OUT_AT_A + 500;
  const BALL_MS = 2500;
  const COUNT_AT = BALL_AT + BALL_MS;
  const cnt = document.getElementById('pmCount');
  const wrap = document.getElementById('wrap');
  try{ lineupStart(); }catch(e){}
  setTimeout(()=>{ _vsFillSquadBanner('H'); banner.classList.add('slide-in'); }, SLIDE_IN_AT_H);
  setTimeout(()=>{ banner.classList.remove('slide-in'); }, SLIDE_OUT_AT_H);
  setTimeout(()=>{ _vsFillSquadBanner('A'); banner.classList.add('slide-in'); }, SLIDE_IN_AT_A);
  setTimeout(()=>{ banner.classList.remove('slide-in'); }, SLIDE_OUT_AT_A);
  // 2026-11-27 (user request): po představení týmů žádný odpočet 3-2-1 ani záběr na míč — rovnou výkop
  setTimeout(()=>{ overlay.classList.remove('show'); try{ wrap && wrap.classList.remove('pm-intro'); }catch(e){} if(cnt){ cnt.textContent=''; cnt.classList.remove('go'); } vsCardActive=false; try{ lineupEnd(); }catch(e){} endIntro(); }, BALL_AT);
}
function endIntro(){
  isIntroScene=false;
  try{ document.getElementById('wrap')?.classList.remove('pm-intro'); }catch(e){}
  try{ ['joyZone','btnZone','miniMap','mmBar','btnThrough','btnPass','btnSprint','btnShoot'].forEach(id=>{ const el=document.getElementById(id); if(el) el.style.visibility=''; }); }catch(e){}
  referee.mesh.visible=false; pedestal.visible=false;
  sfxWhistle(); setTimeout(()=>{ try{sfxWhistle();}catch(e){} }, 180);   // double-tone kick-off whistle
  try{ stopIntroStartMatch(); } catch(e){}
  matchClock = 3.3; // Start match at 3rd minute (3/90 * 100s = 3.3s)
  snapCameraToPlay();
  if(IS_PENALTY_MINIGAME){
    // Samostatná minihra "Penalty" z menu — ŽÁDNÝ normální zápas, žádný výkop. Jde se
    // rovnou do STEJNÉHO penaltového rozstřelu, jaký běží na konci hraných play-off
    // zápasů (identická fyzika/kolize/kamera/UI, viz startPenaltyShootout() výše).
    // ONLINE PENALTY PvP: GUEST nikdy neběží lokální fyziku (viz [[online_penalty_pvp]]) --
    // dostane jen vizuálně identické nastavení a čeká na snapshoty od hosta.
    if(IS_PENALTY_ONLINE_GUEST){ _startOnlinePenaltyGuestView(); } else { startPenaltyShootout(); }
    return;
  }
  if(IS_TRAINING){
    // Minihra "Trénink" — žádný normální zápas/výkop, jde se rovnou do zvoleného cvičení.
    startTraining();
    return;
  }
  kickoffPositions('H');
  ballPos.set(0,BALL_R,0); ballVel.set(0,0,0); ballPickedUp=false;
  controller=null; possTeam='H'; lastTouchTeam='H';
  isKickOff=true; kickoffPassT=0.7;
}
// Debug hooks for headless visual testing (only when config.debugHooks is set by a test harness).
if((config as any).debugHooks && typeof window!=='undefined'){
  (window as any).__dbg = {
    skipIntro: ()=>{ try{ vsCardActive=false; if(isIntroScene) endIntro(); }catch(e){ console.log('skipIntro err', e); } },
    closeup: (team:string, idx:number, key:string|null, ts:number)=>{
      const arr = team==='H'?homePlayers:awayPlayers; const p = arr[idx]; if(!p) return 'nop';
      freeze = 9999; // stop gameplay logic from moving things
      p.vel.set(0,0,0);
      const px=p.pos.x, pz=p.pos.z;
      (window as any).__camOverride = { px:px+4.2, py:2.2, pz:pz+6.2, lx:px, ly:1.1, lz:pz };
      if(key && p.anim){ if(['idleBall','dribbleJog','idleStand','jogForwardInPlace','gkIdle','jogBackward','jogStrafeLeft','mxFastRun','mxSlowRun','mxSprint','mxRunBack','mxStrafeLeft'].includes(key)) p.anim.playBase(key,{timeScale:ts||1}); else p.anim.playAction(key,{timeScale:ts||1,force:true}); }
      return 'ok';
    },
    lineupTest: ()=>{ try{ introWalking=false; introT=0; introPreT=0; isIntroScene=true; vsCardActive=true; vsCardShown=true; startVsCardSequence(); }catch(e){ console.log('lineupTest err', e); } },
    lineupBallOnly: ()=>{ try{ introWalking=false; introT=0; introPreT=0; isIntroScene=true; vsCardActive=true; vsCardShown=true; lineupStart(); lineupBall(); }catch(e){ console.log('lbo err', e); } },
    lineupOnly: ()=>{ try{ introWalking=false; introT=0; introPreT=0; isIntroScene=true; vsCardActive=true; vsCardShown=true; lineupStart(); }catch(e){ console.log('lineupOnly err', e); } },
    vsTest: ()=>{ try{ isIntroScene=true; vsCardActive=true; startVsCardSequence(); }catch(e){ console.log('vsTest err', e); } },
    skillTest: (id:string)=>{ try{ const p=homePlayers[10]; freeze=0; p.pos.set(0,0,0); p.vel.set(0,0,0); p.face.set(1,0,0); controller=p; ballPos.set(1,0.3,0); ballVel.set(0,0,0); startSkillMove(p,id); const c=()=>{ (window as any).__camOverride={px:p.pos.x+0.5,py:3.2,pz:p.pos.z+7,lx:p.pos.x+1.5,ly:1.2,lz:p.pos.z}; requestAnimationFrame(c); }; c(); return 'ok'; }catch(err){ return String(err); } },
    refCard: (key:string)=>{ try{ referee.mesh.visible=true; freeze=9999; referee.pos.set(0,0,0); referee.mesh.position.set(0,0,0); referee.mesh.rotation.y=Math.PI; referee.face.set(0,0,1); referee.vel.set(0,0,0); (window as any).__camOverride={px:3,py:2.4,pz:7.5,lx:0,ly:1.7,lz:0}; referee.anim.playAction(key,{force:true,timeScale:1}); _refCardProp(key); return 'ok'; }catch(e){ return String(e); } },
    handInfo: ()=>{ const g=homePlayers.find(q=>q.isGK); const m=_gkHandMid(g); return {hand:m?[m.x-g.pos.x,m.y,m.z-g.pos.z,_gkHA.distanceTo(_gkHB)]:null, base:g.anim.currentBase(), act:g.anim.isPlayingAction(), ball:[ballPos.x-g.pos.x,ballPos.y,ballPos.z-g.pos.z], hold:g.gkHoldT, ctrl:controller===g, clip:!!getClip('rrGkHold')}; },
    gkIdx: ()=>homePlayers.findIndex(q=>q.isGK),
    gkHold: (key:string)=>{ try{ const g=homePlayers.find(q=>q.isGK); g.pos.set(-HX+2.5,0,0); g.vel.set(0,0,0); g.face.set(1,0,0); controller=g; g.gkHoldT=60; if(key) g.anim.playAction(key,{duration:0.4,hold:true}); (window as any).__camOverride={px:g.pos.x+4.5,py:2.6,pz:g.pos.z+6.5,lx:g.pos.x+0.5,ly:2.0,lz:g.pos.z}; return 'ok'; }catch(e){ return String(e); } },
    goalNear: ()=>{ try{ const sc=homePlayers[10]; sc.pos.set(HX-7,0,6); sc.vel.set(0,0,0); [9,8,7].forEach((i,k)=>{ const m=homePlayers[i]; if(m){ m.pos.set(HX-18-k*3,0,-2+k*5); m.vel.set(0,0,0); if(m.mesh) m.mesh.position.set(m.pos.x,0,m.pos.z); } }); if(sc.mesh) sc.mesh.position.set(sc.pos.x,0,sc.pos.z); lastTouchPlayer=sc; lastTouchTeam='H'; ballPos.set(HX-1,0.3,0); scoreGoal('H'); }catch(e){ console.log('goalNear err', e); } },
    goal: ()=>{ try{ lastTouchPlayer = homePlayers[10]; lastTouchTeam='H'; ballPos.set(HX-1,0.3,0); scoreGoal('H'); }catch(e){ console.log('goal err', e); } },
    clearCam: ()=>{ (window as any).__camOverride=null; },
    state: ()=>({ intro:isIntroScene, min:matchMin, ball:[ballPos.x,ballPos.y,ballPos.z], ctrl: controller? controller.name||'p' : null }),
  };
}
let animFrameId=0;
function startLoop(){ animFrameId=requestAnimationFrame(frame); }
function stopLoop(){ if(animFrameId){ cancelAnimationFrame(animFrameId); animFrameId=0; } }
// ---------- Resize ----------
function onResize(){
  camera.aspect=window.innerWidth/window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if(typeof joyRecenter==='function') joyRecenter();
}
window.addEventListener('resize', onResize);

const loaderEl = document.getElementById('loader');
const loaderSmall = loaderEl?.querySelector('small');

try{ if(typeof window!=='undefined' && (config as any).debugHooks !== false) (window as any).__eng = { nets:()=>[goalHome,goalAway], updNets:(d:number)=>updateNets(d), score:(t:any)=>scoreGoal(t), players:()=>players, ball:()=>({p:[ballPos.x,ballPos.y,ballPos.z].map(v=>+v.toFixed(2)), shot:lastShot?{o:lastShot.outcome,t:lastShot.type}:null, goalX:HX}), fk:(x:number,z:number)=>{ spTeam='H'; spGoalX=HX; spSpot.set(x,0,z); setupFreeKick(); }, celeb:()=>({phase:celebPhase, scorer:celebScorer, key:celebClipKey, t:celebClipT}) }; }catch(e){}
async function initGame() {
  if (gameInitialized) return;
  gameInitialized = true;
  if (loaderSmall) loaderSmall.textContent = 'Načítání 3D modelů hráčů…';
  await loadMixamoAssets(); // shared Mixamo mesh + animation clips — MUST be ready before any createPlayerMesh() call
  // 2026-09-24 (user report, "kdyz spustim zapas tak to trva hrozne dlouho nez hraci
  // prichazeji"): celebration/clap clips (BACKGROUND_PRELOAD_KEYS) are no longer part of
  // the blocking loadMixamoAssets() call above — they're not needed until the first goal
  // or the final whistle, minutes away at best, so there's no reason to make the player
  // wait on them before the match can even start. Kick them off here in the background
  // instead (fire-and-forget, NOT awaited) — loadExtraClip() populates the same shared
  // cache getClip() reads from, so by the time a goal/full-time actually happens they'll
  // almost always already be cached; if not, getClip() simply falls back the same way it
  // already does for any not-yet-loaded clip.
  BACKGROUND_PRELOAD_KEYS.forEach((key) => { loadExtraClip(key); });
  setupTeamsAndLabels();
  if(SKIP_INTRO){
    // Rovnou do cvičení/rozstřelu, žádný tunel/nástup/oblet kamerou — viz SKIP_INTRO výš.
    isIntroScene = false;
    endIntro();
  } else {
    introSetup();
  }
  try { sfxCheer(); } catch(e) {}
}

// GLOBÁLNÍ NAČTENÍ (Okamžitě spustíme smyčku; hráči se dostaví, jakmile doběhne initGame())
startLoop();
if (!gameInitialized) await initGame();

  return {
  destroy(){
    if(matchEnded) { container.innerHTML=''; return; }
    matchEnded=true;
    stopLoop();
    window.removeEventListener('resize', onResize);
    // Zastav hudbu při zničení — příznak + odmazání onended (zabrání pokračování v menu)
    _audioDestroyed = true;
    try{ if(_matchAudio){ _matchAudio.onended=null; _matchAudio.pause(); _matchAudio=null; } }catch(e){}
    try{ if(_introAudio){ _introAudio.onended=null; _introAudio.pause(); _introAudio=null; } }catch(e){}
    try{
      renderer.dispose();
      renderer.forceContextLoss?.();
      pitchMat.map?.dispose();
      pitchGeo.dispose();
      if (window.matchPlayerAssets) window.matchPlayerAssets.dispose?.();
    }catch(e){}
    container.innerHTML='';
  },
  setMentality(m){
    mentality = m;
  },
  setAutoplay(_auto){ /* Autoplay odstraněn — stub pro kompatibilitu rozhraní */ },
  triggerSkill(_direction?){ /* Kličky odstraněny — stub pro zpětnou kompatibilitu rozhraní */ },
  triggerSlide(){
    const p = activeHomePlayer();
    if(p && p.team==='H' && p.slideT<=0 && p.getUpT<=0){
      startSlide(p);
    }
  },
  triggerClearance(){
    const p = activeHomePlayer();
    if(p && p.team==='H' && controller===p) performClearance(p);
  },
  isOnOwnHalf(){
    // Vrací true pokud ovládaný hráč stojí na vlastní polovině (x < 0 pro home)
    const p = activeHomePlayer();
    return p ? p.pos.x < 0 : false;
  },
  setSprinting(s){
    input.sprint = s;
  },
  hasBallPossession(){
    return userHasBall();
  },
  triggerTackle(){
    const p = activeHomePlayer();
    if(p && p.team==='H' && p.pokeT<=0 && p.slideT<=0 && p.getUpT<=0){
      startStandTackle(p);
    }
  },
  // Volá se z React komponenty ihned po mountu (uživatel už klikl → audio kontext odemčen)
  unlockAndStartIntroMusic(){
    try{
      audioInit();
      if(AC && AC.state==='suspended') AC.resume().then(()=>{ startIntroMusic(); });
      else startIntroMusic();
      _matchMusicStarted = false; // reset pro případ restartu
    }catch(e){}
  },
  // ONLINE PvP (host-side): match-3d-view.tsx sem předává poslední vstup přijatý od
  // guesta přes RTDB; beze smyslu (no-op-ish), pokud config.online.isHost není true,
  // protože remotePlayer pak zůstává null a controlRemote() se nikdy nezavolá.
  sendRemoteInput(msg){
    remoteInputRef = msg;
  },
  // ONLINE PvP (guest-side, Latency & Jitter Compensation): match-3d-view.tsx sem
  // předává poslední přijatý snapshot stavu zápasu od hosta (viz
  // lib/pvp-online.ts::listenToSnapshot). Beze smyslu (no-op-ish), pokud
  // config.online.isHost není false, protože frame()'s guest větev se pro ostatní zápasy
  // nikdy nezavolá. Než přepíšeme aktuální snapshot, uložíme ten STARÝ jako "prev" (pro
  // odhad rychlosti míče/hráčů, viz applyOnlineGuestFrame) spolu s engine `time`, kdy nový
  // paket reálně dorazil, a naměřeným síťovým intervalem mezi pakety (z jejich VLASTNÍHO
  // PvpSnapshot.t, ne z lokálního přijímacího jitteru) -- díky tomu extrapolace/interpolace
  // nezávisí na tom, jak nepravidelně RTDB pakety mezi různými Wi-Fi sítěmi doručí.
  applyRemoteSnapshot(snapshot){
    if(onlineGuestSnapshot && snapshot && snapshot.seq !== onlineGuestSnapshot.seq){
      onlinePrevSnapshot = onlineGuestSnapshot;
      onlineSnapArrivalTime = time;
      const netDt = ((snapshot.t||0) - (onlinePrevSnapshot.t||0)) / 1000;
      if(netDt > 0.01 && netDt < 1.0) onlineSnapNetDt = netDt;
      if(snapshot.event) onlinePrevSnapshot = null; // gól/výkop -- nepočítej rychlost přes tenhle skok
    }
    onlineGuestSnapshot = snapshot;
  },
  // ONLINE PvP (guest-side): match-3d-view.tsx sem předává poslední přijatou herní událost
  // (gól se střelcem / karta, viz match_events RTDB větev a PvpMatchEvent) -- edge-detekce
  // přes `seq` (stejná konvence jako applyRemoteSnapshot výše), aby se jedna RTDB zpráva
  // nezobrazila vícekrát (onValue umí zopakovat stejnou hodnotu např. po reconnectu).
  applyRemoteMatchEvent(evt){
    if(!evt || evt.seq === lastAppliedEventSeq) return;
    lastAppliedEventSeq = evt.seq;
    try{
      if(evt.type === 'card'){
        showCard(evt.cardColor || 'yellow', { name: evt.name, team: evt.team });
      } else if(evt.type === 'goal'){
        scorersHistory.push({ name: evt.name, minute: evt.minute, team: evt.team });
        // 2026-08-28: karta se ted normalne ukaze az v endInstantReplay() (synchronizovane
        // se strelcovym [Pokracovat], viz zadani "oběma se ukáže ta stejná tabulka až po
        // zavření replaye"). Zaloha pro vzacny pripad, ze pozicni 'goal' udalost (jiny RTDB
        // kanal, viz PvpSnapshot.event) z nejakeho duvodu nedorazi/nespusti replay do
        // 150ms -- pak kartu prece jen ukaz hned, at guest o gol neprijde uplne.
        pendingGuestGoalEvt = evt;
        setTimeout(()=>{ if(!replayActive && pendingGuestGoalEvt===evt){ try{ showGuestGoalCard(evt); }catch(e){} pendingGuestGoalEvt=null; } }, 150);
      }
    }catch(e){}
  },
  // ONLINE PvP (gólový 3D replay): viz PvpReplayState -- tahle strana NENÍ střelec (jinak
  // by config.online.isHost/scorer souhlasily a return by to zahodil), takže jen
  // zrcadlíme kameru/konec podle toho, co posílá controller (viz startInstantReplay/
  // updateReplay/endInstantReplay výše).
  applyRemoteReplay(state){
    if(!state || !config.online) return;
    const iAmController = config.online.isHost ? state.scorer==='H' : state.scorer==='A';
    if(iAmController) return; // echo vlastní zprávy nebo zpráva z jiného kola -- ignoruj
    if(typeof state.camIdx === 'number') replayCamIdx = state.camIdx;
    if(state.active === false){
      if(replayActive){
        endInstantReplay(true);
      } else {
        // Konec dorazil driv, nez jsme lokalne stihli spustit vlastni replay -- viz
        // onlineReplayEndPending vyse. Zapamatuj si to, startInstantReplay()/updateReplay()
        // ho hned spotrebuje, jakmile nas vlastni replay doopravdy zacne.
        onlineReplayEndPending = true;
      }
    }
  },
  // ONLINE PvP ("Synchronizace startovního časovače"): viz onlineReadyToKickoff() výše --
  // match-3d-view.tsx tohle volá, jakmile RTDB potvrdí, že DRUHÁ strana dokončila načtení
  // své 3D scény (nebo naopak zpátky na false, kdyby PvpRoom hlásila, že to ještě nestihla).
  setOnlinePeerReady(ready){
    onlinePeerReady = !!ready;
  },
  // ONLINE PvP (Livesport poločas): druhá strana právě kliknula/odklikla [Pokračovat v
  // zápase] -- viz PvpRoom.hostHalftimeReady/guestHalftimeReady. Jen hostova strana s tím
  // cokoli DĚLÁ (viz maybeResumeFromHalfTime); na guestovi je to no-op (guest sám
  // simulaci nikdy nerozjíždí, jen čeká na hostovo 'kickoff', jako dosud).
  setPeerHalftimeReady(ready){
    onlineHalftimePeerReady = !!ready;
    try{ maybeResumeFromHalfTime(); }catch(e){}
  },
  // ONLINE PvP: true, dokud tenhle klient čeká na setOnlinePeerReady(true) od druhé strany
  // po doběhnutí tunelové znělky -- match-3d-view.tsx podle toho zobrazí "Čeká se…" překryv.
  isWaitingForOpponent(){
    return !!(config.online && isIntroScene && introT<=0 && !onlinePeerReady);
  },
  // ONLINE PENALTY PvP (host-side): match-3d-view.tsx sem předává poslední vstup guesta
  // (shot aim / GK dive), přijatý přes RTDB -- viz [[online_penalty_pvp]]. Edge-detect přes
  // samostatné shotSeq/diveSeq čítače, protože zpráva nese OBOJE pole vždy pohromadě (to
  // nerelevantní pole nese starou hodnotu, viz PenaltyPvpInputMessage komentář).
  sendRemotePenaltyInput(msg:any){
    if(!msg) return;
    if(typeof msg.shotSeq === 'number' && msg.shotSeq !== _penOnlineRemoteShotSeqSeen && msg.shot){
      _penOnlineRemoteShotSeqSeen = msg.shotSeq;
      _penOnlineRemoteShotAim = msg.shot;
    }
    if(typeof msg.diveSeq === 'number' && msg.diveSeq !== _penOnlineRemoteDiveSeqSeen){
      _penOnlineRemoteDiveSeqSeen = msg.diveSeq;
      _penOnlineRemoteDiveDir = msg.diveDir||0;
    }
  },
  // ONLINE PENALTY PvP (guest-side): match-3d-view.tsx sem předává poslední přijatý
  // PenaltyPvpSnapshot od hosta -- guest si ho jen uloží, applyOnlinePenaltyGuestFrame()
  // (volané z frame()) ho zpracuje v příštím snímku.
  applyRemotePenaltySnapshot(snapshot:any){
    _penGuestSnapshotRef = snapshot;
  }
};
}
