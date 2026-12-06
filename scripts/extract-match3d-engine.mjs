import fs from 'fs';
import path from 'path';

const htmlPath = process.argv[2] || '/Users/tompriklenk/Downloads/football.html';
const outPath = process.argv[3] || path.join(process.cwd(), 'src/match3d/engine.ts');

const html = fs.readFileSync(htmlPath, 'utf8');
const start = html.indexOf("<script>\n(function(){");
const end = html.indexOf('})();\n</script>', start);
if (start < 0 || end < 0) throw new Error('Could not find script block');

let js = html.slice(start + '<script>\n(function(){'.length, end);

// Remove mock team data block — replaced by init config
js = js.replace(
  /\/\/ ============================================================\n\/\/  TEAM DATA[\s\S]*?const TEAMS = \{[\s\S]*?};\n/,
  `// TEAM DATA: TEAMS shell filled by initTeamsFromConfig (see below after spawnTeam)\n`
);
js = js.replace(
  /const players = \[\];\nfunction spawnTeam\(team\)\{/,
  `const players = [];
function initTeamsFromConfig(config){
  TEAMS.H.name = config.homeTeamName;
  TEAMS.A.name = config.awayTeamName;
  TEAMS.H.players = config.homePlayers.map((p,i)=>({ ...p, number:i+1, name: String(p.name || 'Hráč') }));
  TEAMS.A.players = config.awayPlayers.map((p,i)=>({ ...p, number:i+1, name: String(p.name || 'Hráč') }));
}
function spawnTeam(team){`
);
js = js.replace(
  /spawnTeam\('H'\); spawnTeam\('A'\);/,
  `initTeamsFromConfig(config);
spawnTeam('H'); spawnTeam('A');`
);

// Scoreboard team names
js = js.replace(
  /document\.getElementById\('scoreboard'\)/,
  `document.getElementById('scoreboard')`
);

// Replace global window exports
js = js.replace(/if\(typeof window!=='undefined'\) window\.TEAMS = TEAMS;[\s\S]*?};\n/, '');

// Replace auto-start at bottom
js = js.replace(
  /introSetup\(\);\s*sfxCheer\(\);[\s\S]*?frame\(\);\s*\n/,
  `introSetup();
sfxCheer();
let animFrameId=0;
function startLoop(){ animFrameId=requestAnimationFrame(frame); }
function stopLoop(){ if(animFrameId){ cancelAnimationFrame(animFrameId); animFrameId=0; } }
`
);

// Replace resize listener to be trackable
js = js.replace(
  /window\.addEventListener\('resize', \(\)=>\{/,
  `function onResize(){
`
);
js = js.replace(
  /\}\);\n\n\}\)\(\);/,
  `}
window.addEventListener('resize', onResize);
`
);

const header = `// @ts-nocheck
/* eslint-disable */
import * as THREE from 'three';
import type { Match3DEngineConfig, Match3DResult } from './types';

export function createMatchEngine(container: HTMLElement, config: Match3DEngineConfig, onComplete: (result: Match3DResult) => void) {
'use strict';

let matchEnded=false;
let foulCount=0;
let cornerCount=0;

function statSpeedScale(overall){ return clamp(0.82 + (overall||70)/220, 0.78, 1.22); }
function statAttackScale(attack){ return clamp(0.85 + (attack||70)/200, 0.80, 1.25); }
function statDefenseScale(defense){ return clamp(0.85 + (defense||70)/200, 0.80, 1.25); }

function endMatch(){
  if(matchEnded) return;
  matchEnded=true;
  stopLoop();
  window.removeEventListener('resize', onResize);
  onComplete({ homeGoals: scoreH, awayGoals: scoreA, fouls: foulCount, corners: cornerCount });
}

function checkFullTime(){
  const matchMin = Math.min(90, Math.floor(matchClock/180*90));
  if(matchMin >= 90 && freeze<=0 && !setpieceBusy() && !cornerActive && !throwInActive && !cardActive && !isIntroScene){
    endMatch();
    return true;
  }
  return false;
}

// Build DOM inside container
container.innerHTML = \`
  <div id="wrap" style="position:fixed;inset:0">
    <div id="loader"><div>PITCH&nbsp;11</div><small>loading match<span class="pip"></span><span class="pip"></span><span class="pip"></span></small></div>
    <div id="scoreboard">
      <div class="sb-team sb-home"><span class="dot red"></span><span id="sbHomeName">HOME</span></div>
      <div class="sb-score"><span id="hScore">0</span><span class="sb-dash">:</span><span id="aScore">0</span></div>
      <div class="sb-clock"><span id="clock">00:00</span></div>
      <div class="sb-team sb-away"><span id="sbAwayName">AWAY</span><span class="dot blue"></span></div>
    </div>
    <div id="goalOverlay"><div id="goalSub"></div><div id="goalText">GOAL!</div><div id="goal-card-display"></div></div>
    <div id="cardOverlay"><div id="cardEl"></div><div id="cardMsg"></div></div>
    <div id="nameLayer"></div>
    <div id="hint">SPACE shot (hold=power bar)&nbsp;·&nbsp;SHIFT finesse&nbsp;·&nbsp;C chip&nbsp;·&nbsp;V power&nbsp;·&nbsp;B driven&nbsp;·&nbsp;E pass&nbsp;·&nbsp;R tackle&nbsp;·&nbsp;T slide</div>
    <div id="joyZone"><div id="joyBase"></div><div id="joyKnob"></div></div>
    <div id="btnZone" class="atk">
      <div id="btnSprint" class="abtn med">SPRINT</div>
      <div id="btnPass" class="abtn med">PASS</div>
      <div id="btnThrough" class="abtn med">THROUGH</div>
      <div id="btnShoot" class="abtn big">SHOOT</div>
    </div>
  </div>\`;

const wrapEl = container.querySelector('#wrap') || container;
document.getElementById('sbHomeName').textContent = config.homeTeamName.slice(0,12).toUpperCase();
document.getElementById('sbAwayName').textContent = config.awayTeamName.slice(0,12).toUpperCase();

const TEAMS = {
  H: { name: config.homeTeamName, color:'#c0182a', players: [] },
  A: { name: config.awayTeamName, color:'#1b54c4', players: [] }
};
initTeamsFromConfig(config);

`;

const footer = `
startLoop();
document.getElementById('loader').style.display='none';

return {
  destroy(){
    matchEnded=true;
    stopLoop();
    window.removeEventListener('resize', onResize);
    try{
      renderer.dispose();
      renderer.forceContextLoss?.();
      pitchMat.map?.dispose();
      pitchGeo.dispose();
    }catch(e){}
    container.innerHTML='';
  }
};
}
`;

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, header + js + footer);
console.log('Wrote', outPath, 'bytes', fs.statSync(outPath).size);
