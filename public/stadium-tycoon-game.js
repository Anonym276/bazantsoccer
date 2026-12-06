/* =====================================================================
   STADION TYCOON — FC Bažanti
   3D (Three.js) idle/tycoon podhra. Běží izolovaně v iframu (blob URL,
   stejný origin -> sdílený localStorage s hlavní aplikací).
   Komunikuje s rodičem přes postMessage:
     -> parent: {type:'EXIT'}   (opustit hru)
     -> parent: {type:'READY'}  (hra je načtená)
     -> parent: {type:'STATE_UPDATE', payload:{...}} (informativní sync)
     <- parent: {type:'SYNC_COINS', payload:{coins}}
     <- parent: {type:'SYNC_EXCHANGE_RATE', payload:{rate}} (kurz z admin panelu)
   Ukládá se do localStorage pod klíčem SAVE_KEY — MUSÍ se shodovat
   s SAVE_KEY v src/stadium-tycoon/StadiumEngine.ts.
   ===================================================================== */

import * as THREE from '/three.module.min.js';

var SAVE_KEY = 'stadium_tycoon_save_v17'; // v37 — user requested revert to the pre-3-building, grid-snap-placement version (this file is the actual App Store build from 2026-09-26, restored verbatim) while keeping auto-build permanently disabled; bumped so old/newer-format saves don't half-load, sync s StadiumEngine.ts/league.tsx
var OFFLINE_CAP_MS = 1000 * 60 * 60 * 48; // 48 hodin
var OFFLINE_MIN_MS = 1000 * 30;
var AUTOSAVE_MS = 10000;
var TILE = 2.4; // world units na jednu grid buňku

// v6 update — X-Ray pohled (bod 1 zadání): všechny budovy jsou natrvalo
// bez střechy/stropu, ať je vidět dovnitř (obsluha, interiér). Žádný
// přepínač v UI — je to vždy zapnuté, přesně jak žádá zadání.
var XRAY_ROOFS = true;
// v6 update (bod 2 zadání) — budovy o něco menší, lidé naopak větší a
// detailnější. Aplikuje se jako jednotné zmenšení celé postavené skupiny
// (viz buildBuildingGroup) — kolize/footprint na mřížce se tím nemění,
// jen vizuální velikost, takže mezi budovami zbyde víc vzduchu na to
// vidět procházející návštěvníky a personál.
var BUILDING_SCALE = 0.86;
// v8 (bod 6 zadání) — "kolize nesmí zabírat celé políčko, musí odpovídat
// reálnému tvaru". BUILDING_SCALE už zmenšuje kolizní box jednotně o 14 %
// (viz v7), ale štíhlé dekorace (cedule, lavičky, sloupy, keře…) vizuálně
// zabírají jen zlomek své mřížkové buňky — bez dalšího zúžení mezi nimi
// zůstávala zbytečná mezera. MODEL_COLLISION_SCALE násobí BUILDING_SCALE
// dalším faktorem podle typu modelu (1 = beze změny, výchozí pro budovy,
// kde kolize odpovídá skutečným zdem/pultu).
var MODEL_COLLISION_SCALE = {
  sign:0.5, bench:0.6, flag:0.28, cctvPole:0.24, floodlight:0.3, statue:0.5,
  fountain:0.72, busStop:0.72, ledPanel:0.62, scoreboard:0.5, banner:0.5,
  tree:0.5, bush:0.55, flowerbed:0.72, fence:0.88, gate:0.82, turnstile:0.5,
  securityScanner:0.75, elevator:0.82, parkingGarage:0.92, escalator:0.8,
  parkingBay:0.9, facadePanel:0.9,
  // v21 (bod 2 zadání) — logistika: solární panely na rámu, skoro celá
  // buňka je "aktivní" plocha panelu, jen s malým okrajem rámu.
  solarPanel:0.85, batteryUnit:0.7
};
// v9 (bod 5 zadání) — "kolize u cest jsou zbytečně velké, nutí dělat
// nepřirozené mezery": okraj navíc kolem šířky cesty při kontrole "nic
// nesmí stát NA cestě" byl 0.5 (skoro dvojnásobek reálné šířky cesty) —
// zmenšeno na 0.1, ať jde stavět budovy/dekorace těsně vedle chodníku.
var PATH_COLLISION_MARGIN = 0.1;
// v9 (bod 3 zadání) — prvky, které se naopak MUSÍ pokládat přímo NA cestu
// (turnikety, rámy detekce kovu), kontrolujeme proti skutečné šířce cesty
// bez přidaného okraje (0), ať fakt sedí na vozovce, ne kdesi vedle ní.
var PATH_ONMOUNT_MARGIN = 0;
// v12 (bod 1+4 zadani) — rucni kresleni cest se z UI odstranuje (viz
// pathToolBtn/eraseToolBtn skryte v CSS) — volny pohyb bez cest uz od v11
// funguje pro navstevniky/personal, takze turnikety/ramy uz nemusi (a ani
// nemuzou, kdyz hrac nema jak dalsi cestu nakreslit) leZet primo NA ceste.
// Prazdna tabulka = itemOnPath() vzdy false = chovaji se jako bezna stavba.
var PATH_MOUNTED_TYPES = {};
function itemOnPath(item){
  return !!(item && item.model && PATH_MOUNTED_TYPES[item.model.type]);
}
function itemCollisionScale(item){
  if (!item || !item.model) return 1;
  // v15 (bod 4 zadání) — místnostní stavby (viz isRoomItem/ROOM_SLOTS
  // níže) mají vlastní, přesnější kolizní obálku odpovídající jejich
  // skutečné (omezené) vizuální velikosti, ne hrubému mřížkovému
  // footprintu — jinak by se sousední sloty zbytečně "nevešly" vedle
  // sebe, i když se vizuálně vůbec nepřekrývají.
  if (isRoomItem(item)) return ROOM_ITEM_COLLISION_SCALE;
  var s = MODEL_COLLISION_SCALE[item.model.type];
  return s === undefined ? 1 : s;
}

/* --------------------------------------------------------------------
   0) IKONY — čistá vektorová sada (žádná emoji nikde v UI)
   -------------------------------------------------------------------- */
var ICON_PATHS = {
  money:      '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.4"/><path d="M6 6v12M18 6v12"/>',
  trend:      '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  ticket:     '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M9 6v12" stroke-dasharray="2.4 2.4"/>',
  shield:     '<path d="M12 2l8 3.5v5.5c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10V5.5z"/>',
  smile:      '<circle cx="12" cy="12" r="9"/><path d="M7.5 14s1.8 2.2 4.5 2.2 4.5-2.2 4.5-2.2"/><path d="M8.5 9.5h.01M15.5 9.5h.01"/>',
  star:       '<path d="M12 2.5l2.9 6.6 7.1.7-5.4 4.7 1.7 7-6.3-3.8-6.3 3.8 1.7-7-5.4-4.7 7.1-.7z"/>',
  pause:      '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  play:       '<path d="M6 4l14 8-14 8z"/>',
  auto:       '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.5 4.5l2 2M17.5 17.5l2 2M19.5 4.5l-2 2M6.5 17.5l-2 2"/>',
  door:       '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="M10 17l5-5-5-5"/><path d="M15 12H3"/>',
  info:       '<circle cx="12" cy="12" r="9"/><path d="M12 16v-5"/><circle cx="12" cy="8.2" r="0.4" fill="currentColor" stroke="none"/>',
  stadium:    '<path d="M3 15c0-4.2 4-7.5 9-7.5s9 3.3 9 7.5-4 4.5-9 4.5-9-.3-9-4.5z"/><path d="M3 15v2.6c0 1.3 4 2.4 9 2.4s9-1.1 9-2.4V15"/>',
  cart:       '<circle cx="9" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/><path d="M3 4h2l2.3 12a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 2-1.6L21 8H6.2"/>',
  building:   '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M9 8h1.2M13.8 8H15M9 12h1.2M13.8 12H15M9 16h1.2M13.8 16H15"/>',
  chart:      '<path d="M4 20V10M12 20V4M20 20v-7"/>',
  close:      '<path d="M6 6l12 12M18 6L6 18"/>',
  lock:       '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  warning:    '<path d="M12 3l9.5 17H2.5z"/><path d="M12 10v4M12 17h.01"/>',
  briefcase:  '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/>',
  wrench:     '<path d="M14.7 6.3a4 4 0 1 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.8 2.8-2-2z"/>',
  bank:       '<path d="M3 10l9-6 9 6"/><path d="M5 10v9M19 10v9M9 10v9M15 10v9"/><path d="M3 21h18"/>',
  coins:      '<circle cx="8.5" cy="8.5" r="5.5"/><circle cx="15.5" cy="15.5" r="5.5"/>',
  exchange:   '<path d="M4 12a8 8 0 0 1 13.6-5.7L20 8.5"/><path d="M20 3.5V8.5h-5"/><path d="M20 12a8 8 0 0 1-13.6 5.7L4 15.5"/><path d="M4 20.5V15.5h5"/>',
  check:      '<path d="M5 12.5l4.5 4.5L19.5 7"/>',
  phone:      '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11.5 18h1"/>',
  gem:        '<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M8 3l-2 6 6 12 6-12-2-6"/>',
  sun:        '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.4M12 19.6V22M4.2 4.2l1.7 1.7M18.1 18.1l1.7 1.7M2 12h2.4M19.6 12H22M4.2 19.8l1.7-1.7M18.1 5.9l1.7-1.7"/>',
  people:     '<circle cx="8" cy="9" r="3"/><path d="M2 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.2c2.6.3 4.5 2.3 4.5 5.3"/>',
  stand:      '<path d="M3 20V17h3v-4h4v-4h4v-4h4v-4h3v19z"/>',
  food:       '<path d="M6 2v7a3 3 0 0 0 6 0V2"/><path d="M9 9v13"/><path d="M17 2v7.5c0 1.1.9 2 2 2M17 2c-1.1 0-2 .9-2 2v5.5c0 1.1.9 2 2 2m0-9.5V22"/>',
  leaf:       '<path d="M11 20.5A7.5 7.5 0 0 1 3.5 13c0-6.5 7.5-11.5 7.5-11.5s7.5 5 7.5 11.5a7.5 7.5 0 0 1-7.5 7.5z"/><path d="M11 20.5V9"/>',
  search:     '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  city:       '<path d="M3 21h18"/><path d="M5 21V8l5-3v16"/><path d="M14 21V4l5 3v14"/><path d="M8 11h.01M8 15h.01M17 10h.01M17 14h.01"/>',
  clock:      '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  swap:       '<path d="M7 4v13M7 4l-3 3M7 4l3 3"/><path d="M17 20V7M17 20l-3-3M17 20l3-3"/>',
  sell:       '<path d="M3 12l9-9 9 9"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/>',
  dome:       '<path d="M3 19h18"/><path d="M4 19a8 8 0 0 1 16 0"/><path d="M12 3v4"/><path d="M9 5.5l1.5 2M15 5.5l-1.5 2"/>',
  lift:       '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 8l2-2 2 2"/><path d="M10 14l2 2 2-2"/>',
  rotate:     '<path d="M3 12a9 9 0 1 1 3 6.7"/><path d="M3 21v-6h6"/>',
  move:       '<path d="M12 3v18M3 12h18"/><path d="M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  road:       '<path d="M4 21L9 3h6l5 18"/><path d="M12 6v3M12 12.5v3M12 19v0"/>',
  sign:       '<path d="M5 4v17"/><path d="M5 5h13l-2.6 3.5L18 12H5"/>',
  eraser:     '<path d="M20 20H10.5L4.7 14.2a2 2 0 0 1 0-2.8l8-8a2 2 0 0 1 2.8 0l6 6a2 2 0 0 1 0 2.8L14 19"/><path d="M9 20H4"/><path d="M13.5 6.5l5 5"/>',
  locate:     '<path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.6"/>',
  unhire:     '<path d="M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M17 8l4 4M21 8l-4 4"/>',
  speaker:     '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 8.5a4.5 4.5 0 0 1 0 7"/><path d="M19.5 6a8 8 0 0 1 0 12"/>',
  speakerMute: '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9l5 6M21 9l-5 6"/>'
};
function svgIcon(name, size){
  size = size || 16;
  var d = ICON_PATHS[name] || ICON_PATHS.info;
  return '<svg class="ic-svg" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+d+'</svg>';
}

/* --------------------------------------------------------------------
   1) PATRA STADIONU
   -------------------------------------------------------------------- */
var FLOORS = [
  // v16 (bod 3 zadání) — podzemí: výhradně pro správcovství (šatny,
  // manažerská místnost, zázemí), NENÍ pro veřejnost. Stejný pitch:false
  // jako komerční/VIP/střešní patra, takže se na něm z principu (viz
  // dále activeFloorId===0/floor.pitch podmínky u fanoušků, silnic a
  // vjezdu) nikdy nespustí simulace fanoušků/aut — ta běží jen na
  // přízemí. staffOnly navíc řídí, které katalogové položky se sem dají
  // postavit (viz SHOP_ITEMS níže) a popisek v panelu Patra.
  { id:-1, key:'basement',  name:'Zázemí (-1. patro)', svgIcon:'building', gridW:15, gridD:12, unlockLevel:7,  unlockCost:6800,  pitch:false, staffOnly:true },
  { id:0, key:'ground',     name:'Přízemí',          svgIcon:'stadium',  gridW:19, gridD:17, unlockLevel:1,  unlockCost:0,     pitch:true  }, // v16 (bod 4 zadání) — znovu zvětšená dlážděná plocha (dřív 15x13)
  { id:1, key:'commercial', name:'Komerční patro',   svgIcon:'cart',     gridW:9,  gridD:7, unlockLevel:6,  unlockCost:4200,  pitch:false },
  { id:2, key:'vip',        name:'VIP patro',        svgIcon:'gem',      gridW:7,  gridD:6, unlockLevel:10, unlockCost:13500, pitch:false },
  { id:3, key:'roof',       name:'Střešní terasa',   svgIcon:'sun',      gridW:9,  gridD:7, unlockLevel:14, unlockCost:28000, pitch:false },
  // Exteriér — odemyká se automaticky (zdarma), jakmile je stadion "zazděný"
  // do velkoarény (stejný práh jako TIERS[2] — viz EXTERIOR_UNLOCK_LEVEL níže).
  { id:4, key:'exterior',   name:'Exteriér',         svgIcon:'city',     gridW:13, gridD:11,unlockLevel:9,  unlockCost:0,     pitch:false, exterior:true, auto:true }
];
function floorById(id){ for (var i=0;i<FLOORS.length;i++) if (FLOORS[i].id===id) return FLOORS[i]; return FLOORS[0]; }
var EXTERIOR_FLOOR_ID = 4;

// v6 update (bod 3 zadání) — "Rozšíření pozemku" v obchodě zvětšuje
// gridW/gridD přízemí i Exteriéru přímo na objektech FLOORS (viz
// applyPlotExpansion níže); baseGridW/baseGridD si pamatují původní
// rozměr z definice výš, aby šlo přepočítat i opakovaně.
for (var _fi=0; _fi<FLOORS.length; _fi++){
  FLOORS[_fi].baseGridW = FLOORS[_fi].gridW;
  FLOORS[_fi].baseGridD = FLOORS[_fi].gridD;
}
var PLOT_EXPANSION_STEP = 2; // +2 buňky na šířku i hloubku za každou koupenou úroveň

// Rezervovaný obdélník pro hrací plochu na přízemí (nelze stavět). Základní
// (nerozšířená) buněčná pozice — se zvětšeným pozemkem (viz výš) se posouvá
// symetricky přes pitchRectCells(), ať hřiště zůstane vždy uprostřed.
var PITCH_RECT = { x0:7, y0:6, x1:11, y1:10 }; // inclusive cell coords on ground floor (v16 — recentrováno na FLOORS[0] 19x17, hřiště beze změny 5x5 buněk)

function pitchRectCells(){
  var f = floorById(0);
  var addW = (f.gridW - f.baseGridW) / 2, addD = (f.gridD - f.baseGridD) / 2;
  return { x0:PITCH_RECT.x0+addW, x1:PITCH_RECT.x1+addW, y0:PITCH_RECT.y0+addD, y1:PITCH_RECT.y1+addD };
}
function isPitchCell(floorId, gx, gy){
  if (floorId !== 0) return false;
  var pr = pitchRectCells();
  return gx >= pr.x0 && gx <= pr.x1 && gy >= pr.y0 && gy <= pr.y1;
}
// Přepočítá efektivní rozměry přízemí a Exteriéru podle toho, kolikrát byla
// koupena položka 'plotExpansion' v obchodě (bod 3 zadání) — čte přímo
// state.purchases.plotExpansion (stejná konvence jako u ostatních
// opakovaně kupitelných noPlacement položek, žádné duplicitní počítadlo).
// Volá se po načtení/migraci uloženého stavu a po koupi v obchodě (viz
// renderShop buy handler).
function applyPlotExpansion(d){
  d = d || state;
  if (!d) return;
  var add = ((d.purchases && d.purchases.plotExpansion) || 0) * PLOT_EXPANSION_STEP;
  var f0 = floorById(0);
  f0.gridW = f0.baseGridW + add; f0.gridD = f0.baseGridD + add;
  var fe = floorById(EXTERIOR_FLOOR_ID);
  if (fe){ fe.gridW = fe.baseGridW + add; fe.gridD = fe.baseGridD + add; }
}

/* --------------------------------------------------------------------
   2) VIZUÁLNÍ TIERY (podle levelu) — ovlivňují oblohu/osvětlení
   -------------------------------------------------------------------- */
var TIERS = [
  { id:0, name:'Louka',             minLevel:1, sky:[0x8fd0ec,0xdff3ea], ground:0x4caf6b, night:false, fog:0xbfe3f0 },
  { id:1, name:'Budování zázemí',   minLevel:4, sky:[0x6a8fc9,0xc9d8ef], ground:0x3f7a4e, night:false, fog:0x9db6df },
  { id:2, name:'Velkoaréna',        minLevel:9, sky:[0x0d0f2b,0x232a5c], ground:0x2b2b36, night:true,  fog:0x11132f }
];
function tierForLevel(level){
  var t = TIERS[0];
  for (var i=0;i<TIERS.length;i++){ if (level >= TIERS[i].minLevel) t = TIERS[i]; }
  return t;
}

var LEVEL_TITLES = [
  '', 'Vesnický plácek', 'Vesnický plácek', 'Okresní hřiště', 'Okresní hřiště',
  'Krajský stadion', 'Krajský stadion', 'Krajský stadion', 'Poloprofi aréna',
  'Národní aréna', 'Národní aréna', 'Mezinárodní komplex', 'Mezinárodní komplex',
  'Evropská aréna', 'Evropská aréna'
];
function levelTitle(level){
  if (level < LEVEL_TITLES.length) return LEVEL_TITLES[level];
  return 'Legendární megakomplex';
}
function xpToNext(level){ return Math.round(60 * Math.pow(level, 1.55)) + 40; }
function debtLimit(level){ return 4200 + level * 1500; }

/* --------------------------------------------------------------------
   2b) STADIUM PASS — odměna za dosažení levelu (bod 3 zadání). Peněžní
   odměna se připisuje automaticky v addXP() při každém dosaženém levelu;
   levelRewardInfo() k tomu dopočítá i textový popis odemykaných věcí
   (patro/vizuální éra/nové položky v obchodě) pro časovou osu v UI
   (#passPanel, viz openPassPanel/renderPassPanel).
   -------------------------------------------------------------------- */
function levelRewardMoney(level){
  return Math.round(120 + level*70 + Math.pow(level,1.6)*5);
}
var STADIUM_PASS_HORIZON = 20; // kolik levelů dopředu časová osa ukazuje, než přejde na obecný vzorec
function levelRewardInfo(level){
  var unlocks = [];
  for (var i=0;i<FLOORS.length;i++){
    var f = FLOORS[i];
    if (f.unlockLevel === level){
      unlocks.push(f.auto ? ('Automaticky odemyká patro: ' + f.name) : ('Odemyká patro: ' + f.name));
    }
  }
  for (var t=0;t<TIERS.length;t++){
    if (TIERS[t].minLevel === level && level > 1) unlocks.push('Nová vizuální éra: ' + TIERS[t].name);
  }
  var newItemCount = 0;
  for (var s=0;s<SHOP_ITEMS.length;s++){ if (SHOP_ITEMS[s].minLevel === level) newItemCount++; }
  if (newItemCount > 0) unlocks.push(newItemCount + '× nová položka v obchodě');
  return { money: levelRewardMoney(level), unlocks: unlocks };
}

/* --------------------------------------------------------------------
   3) KATALOG OBCHODU
   cat: tribuny | obcerstveni | sluzby | bezpecnost | estetika
   floor: id patra, na kterém lze stavět (viz FLOORS)
   footprint: [w,d] v grid buňkách
   effects: income (€/h), capacity (diváci), security (0-100 skóre),
            satisfaction (permanentní posun cílové spokojenosti)
   model: definice 3D modelu (viz MODEL_BUILDERS)
   noPlacement: true = intangibilní vylepšení (nestaví se na grid)
   autoBuildable: true = smí koupit/postavit Auto-build
   -------------------------------------------------------------------- */
var CATS = [
  { id:'tribuny',     name:'Tribuny',      svgIcon:'stand' },
  { id:'obcerstveni', name:'Občerstvení',  svgIcon:'food' },
  { id:'sluzby',      name:'Služby',       svgIcon:'wrench' },
  { id:'bezpecnost',  name:'Bezpečnost',   svgIcon:'shield' },
  { id:'estetika',    name:'Estetika',     svgIcon:'leaf' },
  { id:'exterier',    name:'Exteriér',     svgIcon:'city' },
  { id:'personal',    name:'Personál',     svgIcon:'people' },
  // v21 (bod 2 zadání) — nová kategorie: logistické vybavení, které reálně
  // snižuje provozní náklady stadionu (viz derived.energyCostPerHour v
  // recompute() / economyTick()), ne jen kosmetika.
  { id:'logistika',   name:'Logistika',    svgIcon:'sun' },
  { id:'podlahy',     name:'Podlahy',      svgIcon:'building' }
];

var C = { // barevná paleta pro modely (hex int)
  woodDk:0x8a5a2b, woodLt:0xb17a3f, concrete:0x9aa0ac, concreteDk:0x6b7280,
  steel:0x5f6b7a, glass:0x8fd3ff, gold:0xffd35a, green:0x39c96b, greenDk:0x1f8a49,
  red:0xd94848, blue:0x3b6fb0, purple:0x8a4fd9, orange:0xe08a2f, white:0xe9edf3,
  navy:0x232a5c, seatBlue:0x2f5fb0, seatRed:0xc23b3b, seatGold:0xd9a83a, seatGreen:0x2f9d5c,
  brick:0xa0522d, canvas:0xe4d9b8, darkPanel:0x22262e
};

var SHOP_ITEMS = [
  /* ===================== TRIBUNY ===================== */
  { id:'standTerrace',  cat:'tribuny', floor:0, name:'Stojící terasa',        minLevel:1,  baseCost:220,  costGrowth:1.28, max:6, footprint:[2,1], effects:{capacity:60},                         desc:'Levné provizorní stání pro první fanoušky.', model:{type:'standTiered', tiers:1, color:C.woodDk, seat:null, roofed:false} },
  { id:'standWood',     cat:'tribuny', floor:0, name:'Dřevěná tribuna',       minLevel:1,  baseCost:420,  costGrowth:1.26, max:6, footprint:[3,1], effects:{capacity:90},                         desc:'Provizorní, ale funkční sezení ze dřeva.', model:{type:'standTiered', tiers:2, color:C.woodDk, seat:C.seatGold, roofed:false} },
  { id:'standCorner',   cat:'tribuny', floor:0, name:'Rohová tribuna',        minLevel:3,  baseCost:700,  costGrowth:1.22, max:4, footprint:[2,1], effects:{capacity:70,satisfaction:1},          desc:'Menší zaoblená tribuna do rohu stadionu.', model:{type:'standTiered', tiers:2, color:C.concreteDk, seat:C.seatBlue, roofed:false} },
  { id:'standConcrete', cat:'tribuny', floor:0, name:'Betonová tribuna',      minLevel:4,  baseCost:1100, costGrowth:1.24, max:6, footprint:[3,1], effects:{capacity:150,satisfaction:2},         desc:'Pevná konstrukce s plastovými sedačkami.', model:{type:'standTiered', tiers:3, color:C.concrete, seat:C.seatBlue, roofed:false} },
  { id:'standCovered',  cat:'tribuny', floor:0, name:'Zastřešená tribuna',    minLevel:6,  baseCost:2400, costGrowth:1.22, max:5, footprint:[3,1], effects:{capacity:210,satisfaction:6},         desc:'Fanoušci v suchu za každého počasí.', model:{type:'standTiered', tiers:3, color:C.concrete, seat:C.seatRed, roofed:true} },
  { id:'standPremium',  cat:'tribuny', floor:0, name:'Prémiová tribuna',      minLevel:8,  baseCost:4600, costGrowth:1.2,  max:4, footprint:[3,1], effects:{capacity:260,satisfaction:9,income:12},desc:'Polstrované sedačky a lepší výhled.', model:{type:'standTiered', tiers:3, color:C.navy, seat:C.seatGold, roofed:true} },
  { id:'standMega',     cat:'tribuny', floor:0, name:'Mega dvoupatrová tribuna', minLevel:12, baseCost:13000, costGrowth:1.16, max:3, footprint:[4,1], effects:{capacity:520,satisfaction:11,income:28},desc:'Základ velkoarény typu moderního stadionu.', model:{type:'standTiered', tiers:5, color:C.white, seat:C.seatBlue, roofed:true} },
  { id:'vipBoxSeats',   cat:'tribuny', floor:2, name:'VIP boxy',              minLevel:10, baseCost:7200, costGrowth:1.24, max:4, footprint:[2,1], effects:{capacity:40,income:22,satisfaction:6},desc:'Prosklené soukromé lóže pro sponzory.', model:{type:'vipBox', color:C.navy, glass:C.glass} },

  /* ===================== OBČERSTVENÍ ===================== */
  { id:'stallSausage',  cat:'obcerstveni', floor:0, name:'Stánek s klobásami', minLevel:1, baseCost:190, costGrowth:1.22, max:5, footprint:[1,1], effects:{income:5},               desc:'Klasika, co se vždycky vyplatí.', model:{type:'foodStall', color:C.orange, roof:C.red} },
  { id:'stallBeer',     cat:'obcerstveni', floor:0, name:'Stánek s pivem',     minLevel:1, baseCost:240, costGrowth:1.22, max:5, footprint:[1,1], effects:{income:6},               desc:'Nejžádanější položka na tribuně.', model:{type:'foodStall', color:C.gold, roof:C.navy} },
  { id:'stallCoffee',   cat:'obcerstveni', floor:0, name:'Kávový stánek',      minLevel:2, baseCost:300, costGrowth:1.2,  max:4, footprint:[1,1], effects:{income:6,satisfaction:1},desc:'Espresso i pro fanoušky na ranní zápas.', model:{type:'foodStall', color:C.brick, roof:C.woodDk, coffee:true} },
  { id:'stallFries',    cat:'obcerstveni', floor:0, name:'Stánek s hranolky',  minLevel:2, baseCost:260, costGrowth:1.2,  max:4, footprint:[1,1], effects:{income:5},               desc:'Křupavé hranolky přímo z fritézy.', model:{type:'foodStall', color:C.red, roof:C.gold} },
  { id:'iceCreamCart',  cat:'obcerstveni', floor:0, name:'Zmrzlinový vozík',   minLevel:3, baseCost:420, costGrowth:1.2,  max:3, footprint:[1,1], effects:{income:7,satisfaction:2},desc:'Osvěžení pro letní zápasy.', model:{type:'foodStall', color:C.white, roof:C.blue, iceCream:true} },
  { id:'craftBeerStand',cat:'obcerstveni', floor:0, name:'Craft pivní bar',    minLevel:9, baseCost:3600, costGrowth:1.2, max:2, footprint:[1,1], effects:{income:20,satisfaction:2},desc:'Řemeslné pivo pro náročné fanoušky.', model:{type:'foodStall', color:C.woodDk, roof:C.green} },
  { id:'foodCourt',     cat:'obcerstveni', floor:1, name:'Food court',         minLevel:6, baseCost:3200, costGrowth:1.16,max:3, footprint:[2,1], effects:{income:24,satisfaction:3},desc:'Více stánků pohromadě na jednom místě.', model:{type:'kiosk', color:C.orange, roof:C.navy} },
  { id:'restaurant',    cat:'obcerstveni', floor:1, name:'Restaurace',         minLevel:7, baseCost:5400, costGrowth:1.16,max:2, footprint:[2,2], effects:{income:38,satisfaction:5},desc:'Gastro zážitek i mimo zápasové dny.', model:{type:'kiosk', color:C.brick, roof:C.woodDk, big:true} },
  { id:'sportsBar',     cat:'obcerstveni', floor:1, name:'Sports bar',         minLevel:8, baseCost:6800, costGrowth:1.16,max:2, footprint:[2,1], effects:{income:34,satisfaction:4},desc:'Sledování zápasů s výčepem po ruce.', model:{type:'kiosk', color:C.navy, roof:C.gold} },
  { id:'vipGastro',     cat:'obcerstveni', floor:2, name:'VIP gastro zóna',    minLevel:10, baseCost:15500, costGrowth:1.16,max:2, footprint:[2,2], effects:{income:70,satisfaction:8},desc:'Luxusní catering pro VIP hosty.', model:{type:'kiosk', color:C.navy, roof:C.gold, big:true} },
  { id:'rooftopBar',    cat:'obcerstveni', floor:3, name:'Rooftop bar',        minLevel:14, baseCost:21000, costGrowth:1.16,max:2, footprint:[2,1], effects:{income:60,satisfaction:9},desc:'Výhled na hřiště z terasy nad stadionem.', model:{type:'kiosk', color:C.glass, roof:C.white} },

  /* ===================== SLUŽBY ===================== */
  { id:'restroom',      cat:'sluzby', floor:0, name:'Toalety',            minLevel:1, baseCost:260, costGrowth:1.26, max:8, footprint:[1,1], effects:{}, wcServes:420,                   desc:'Základní hygienické zázemí pro fanoušky.', model:{type:'restroom', color:C.white, roof:C.blue} },
  { id:'ticketOffice',  cat:'sluzby', floor:0, name:'Pokladny',           minLevel:1, baseCost:320, costGrowth:1.2,  max:6, footprint:[1,1], effects:{capacity:40},           desc:'Hlavní vstup s pokladnou — tady fanoušky AKTIVNĚ odbavíš klepnutím a hned za to vyděláš (bod 2 zadání).', model:{type:'kiosk', color:C.steel, roof:C.navy, tickets:true, openCounter:true} },
  { id:'parkingLot',    cat:'sluzby', floor:0, name:'Hliněné parkoviště', minLevel:1, baseCost:180, costGrowth:1.18, max:6, footprint:[3,2], effects:{capacity:10}, desc:'Vyznačená hliněná stání pro návštěvníky s autem — víc řad, víc aut, dá se vylepšit hned od začátku.', model:{type:'parkingBay', color:C.woodDk, dirt:true} },
  // v24 (bod 5 zadání) — "Příjezdová silnice" jako ruční katalogová
  // položka byla zrušena. Auto se teď ke každému koupenému parkovišti
  // samo připojí automaticky vygenerovanou přípojkou k hlavní silnici
  // (viz buildParkingRoadConnectors/carRoadRoute) — hráč už nic nepokládá.
  { id:'parkingBarrier',cat:'sluzby', floor:0, name:'Závora na parkovišti', minLevel:3, baseCost:650, costGrowth:1.15, max:3, footprint:[1,1], effects:{security:2}, desc:'Auta zastaví na vjezdu, počkají na zaplacení a závora se otevře — jedno auto za druhým (bod 5 zadání). Obsluhu jí přiřadíš stejně jako u kiosku (klepnutím na ni).', model:{type:'barrierGate', color:C.orange} },
  { id:'lockerRoom',    cat:'sluzby', floor:0, name:'Šatny hráčů',        minLevel:2, baseCost:550, costGrowth:1,    max:1, footprint:[1,1], effects:{satisfaction:3,income:3},desc:'Důstojné zázemí pro domácí i hosty.', model:{type:'kiosk', color:C.woodDk, roof:C.concreteDk, lockers:true} },
  { id:'managerRoom',   cat:'sluzby', floor:0, name:'Manažerská místnost', minLevel:3, baseCost:1200, costGrowth:1,   max:1, footprint:[1,1], effects:{income:8,satisfaction:2}, desc:'Zázemí pro vedení klubu — stoly a počítače místo prázdné kanceláře.', model:{type:'kiosk', color:C.navy, roof:C.steel, managerOffice:true} },
  // v16 (bod 3 zadání) — podzemí (-1. patro, FLOORS staffOnly): výhradně
  // provozní/personální zázemí, ne pro veřejnost — vlastní varianty
  // šaten/kanceláře/bezpečnostní centrály oddělené od přízemních (aby
  // hráči, kteří je mají už koupené na přízemí, o nic nepřišli).
  { id:'staffLockerRoom',  cat:'sluzby', floor:-1, name:'Šatny hráčů (Zázemí)',        minLevel:7, baseCost:2600, costGrowth:1, max:2, footprint:[2,1], effects:{satisfaction:5,income:4}, desc:'Plnohodnotné zázemí mimo dohled veřejnosti — skříňky a lavice pro tým.', model:{type:'kiosk', color:C.woodDk, roof:C.concreteDk, lockers:true} },
  { id:'staffManagerOffice', cat:'sluzby', floor:-1, name:'Manažerská kancelář (Zázemí)', minLevel:7, baseCost:3400, costGrowth:1, max:1, footprint:[1,1], effects:{income:14,satisfaction:2}, desc:'Klidová zóna vedení klubu, mimo provoz na přízemí.', model:{type:'kiosk', color:C.navy, roof:C.steel, managerOffice:true} },
  { id:'staffCameraRoom',  cat:'sluzby', floor:-1, name:'Bezpečnostní centrála (Zázemí)', minLevel:8, baseCost:4200, costGrowth:1, max:1, footprint:[2,1], effects:{security:28}, desc:'Centrální dohled nad celým areálem ze zázemí — stěna obrazovek.', model:{type:'kiosk', color:C.darkPanel, roof:C.navy, cameraRoom:true} },
  { id:'clubhouse',     cat:'sluzby', floor:0, name:'Klubovna FC Bažanti',minLevel:2, baseCost:850, costGrowth:1,    max:1, footprint:[2,1], effects:{income:6,satisfaction:5}, desc:'Reálné zázemí klubu — základ pro další rozvoj.', model:{type:'kiosk', color:C.brick, roof:C.woodDk} },
  { id:'atm',           cat:'sluzby', floor:0, name:'Bankomat',           minLevel:3, baseCost:500, costGrowth:1.15, max:2, footprint:[1,1], effects:{income:5},              desc:'Fanoušci vždy dosáhnou na hotovost.', model:{type:'kiosk', color:C.darkPanel, roof:C.blue, small:true, atmMachine:true} },
  { id:'fanshop',       cat:'sluzby', floor:0, name:'Fanshop',            minLevel:3, baseCost:950, costGrowth:1,    max:1, footprint:[1,1], effects:{income:11},             desc:'Dresy, šály a suvenýry FC Bažanti.', model:{type:'kiosk', color:C.red, roof:C.navy, shop:true} },
  { id:'familyZone',    cat:'sluzby', floor:0, name:'Dětský koutek',      minLevel:4, baseCost:900, costGrowth:1,    max:1, footprint:[1,1], effects:{satisfaction:7},        desc:'Rodiny s dětmi se budou vracet rády.', model:{type:'kiosk', color:C.purple, roof:C.gold, small:true, kids:true} },
  { id:'medicalPost',   cat:'sluzby', floor:0, name:'Zdravotní stanoviště',minLevel:4, baseCost:1100, costGrowth:1,   max:1, footprint:[1,1], effects:{satisfaction:5,security:3},desc:'První pomoc přímo na stadionu.', model:{type:'kiosk', color:C.white, roof:C.red, small:true, medical:true} },
  { id:'modLockers',    cat:'sluzby', floor:0, name:'Moderní šatny',      minLevel:6, baseCost:4200, costGrowth:1,    max:1, footprint:[2,1], effects:{satisfaction:6,income:10},desc:'Standard hodný poloprofi klubu.', model:{type:'kiosk', color:C.concrete, roof:C.navy, lockers:true} },
  { id:'wifiHub',       cat:'sluzby', floor:1, name:'Wi-Fi hotspot',      minLevel:7, baseCost:1800, costGrowth:1,    max:1, footprint:[1,1], effects:{satisfaction:4},        desc:'Rychlé připojení pro sdílení zážitků.', model:{type:'floodlight', color:C.steel, small:true, antenna:true} },
  { id:'merchKiosk',    cat:'sluzby', floor:1, name:'Merch kiosek',       minLevel:6, baseCost:2200, costGrowth:1.14, max:2, footprint:[1,1], effects:{income:16},             desc:'Rozšířený prodej suvenýrů po celém stadionu.', model:{type:'kiosk', color:C.purple, roof:C.gold, shop:true} },
  { id:'commercialShops',cat:'sluzby', floor:1, name:'Obchodní pasáž',    minLevel:6, baseCost:3600, costGrowth:1.14,max:3, footprint:[2,1], effects:{income:20},            desc:'Řada obchůdků pro návštěvníky komerčního patra.', model:{type:'kiosk', color:C.navy, roof:C.white, big:true} },
  { id:'vipLounge',     cat:'sluzby', floor:2, name:'VIP lounge',        minLevel:10, baseCost:9200, costGrowth:1.24,max:3, footprint:[2,1], effects:{income:42,satisfaction:5},desc:'Prémiové zážitky pro sponzory a hosty.', model:{type:'vipBox', color:C.gold, glass:C.glass} },
  { id:'nets',          cat:'sluzby', floor:0, name:'Nové sítě',          minLevel:1, baseCost:150, costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{income:2,satisfaction:2}, desc:'Konec s dírami v síti po každém gólu.' },
  { id:'drainage',      cat:'sluzby', floor:0, name:'Lepší drenáž',       minLevel:1, baseCost:320, costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{income:3,satisfaction:3}, desc:'Hřiště hratelné i po dešti.' },
  { id:'irrigation',    cat:'sluzby', floor:0, name:'Automatické zavlažování', minLevel:2, baseCost:520, costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{income:3,satisfaction:4}, desc:'Trávník vždy v top formě.' },
  { id:'heating',       cat:'sluzby', floor:0, name:'Vyhřívání trávníku', minLevel:4, baseCost:1400, costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{satisfaction:5,capacity:20}, desc:'Hraje se i v mrazu, tribuny se plní celoročně.' },
  { id:'premiumTurf',   cat:'sluzby', floor:0, name:'Prémiový travní koberec', minLevel:5, baseCost:2600, costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{income:13,satisfaction:4}, desc:'Trávník jako v Premier League.' },

  /* ===================== BEZPEČNOST ===================== */
  // v17 (bod 3 zadání) — 'Oplocení areálu' odstraněno z katalogu: od v15 má
  // hala skutečnou obvodovou zeď (viz buildArenaEnclosure), samostatné
  // kupovatelné ploty byly matoucí duplicitní pozůstatek ze starého systému.
  { id:'guardBooth',    cat:'bezpecnost', floor:0, name:'Strážní budka',    minLevel:1, baseCost:220, costGrowth:1.24, max:6,  footprint:[1,1], effects:{security:8},          desc:'Ostraha u vstupu na stadion.', model:{type:'securityBooth', color:C.navy} },
  { id:'turnstile',     cat:'bezpecnost', floor:0, name:'Turnikety',        minLevel:1, baseCost:260, costGrowth:1.2,  max:8,  footprint:[1,1], effects:{security:3,capacity:15},desc:'Plynulejší a bezpečnější vstup na zápasy — odemčeno od 1. levelu spolu s pokladnami.', model:{type:'turnstile', color:C.steel} },
  { id:'cctv',          cat:'bezpecnost', floor:0, name:'Kamerový systém',  minLevel:3, baseCost:480, costGrowth:1.2,  max:8,  footprint:[1,1], effects:{security:10},         desc:'Přehled o dění po celém areálu.', model:{type:'cctvPole', color:C.darkPanel} },
  { id:'firstAidPost',  cat:'bezpecnost', floor:0, name:'Stanoviště první pomoci', minLevel:3, baseCost:650, costGrowth:1, max:2, footprint:[1,1], effects:{security:8,satisfaction:2},desc:'Rychlá pomoc v případě potřeby.', model:{type:'kiosk', color:C.white, roof:C.red, small:true, medical:true} },
  { id:'steward',       cat:'bezpecnost', floor:0, name:'Pořadatelská služba', minLevel:4, baseCost:700, costGrowth:1.2, max:8, footprint:[1,1], effects:{security:6},          desc:'Zkušení pořadatelé na klíčových místech.', model:{type:'securityBooth', color:C.orange, small:true} },
  { id:'securityHQ',    cat:'bezpecnost', floor:0, name:'Velitelství ostrahy', minLevel:5, baseCost:2600, costGrowth:1, max:1, footprint:[2,1], effects:{security:25,satisfaction:2},desc:'Centrální řízení bezpečnosti celého areálu — stěna kamerových obrazovek a řídicí pult.', model:{type:'kiosk', color:C.navy, roof:C.darkPanel, cameraRoom:true} },
  { id:'advCctv',       cat:'bezpecnost', floor:1, name:'Pokročilé kamery',  minLevel:8, baseCost:3800, costGrowth:1.2, max:6, footprint:[1,1], effects:{security:16},         desc:'AI detekce a noční vidění.', model:{type:'cctvPole', color:C.navy, tall:true} },
  { id:'vipSecurity',   cat:'bezpecnost', floor:2, name:'VIP ochranka',     minLevel:10, baseCost:6000, costGrowth:1.2, max:3, footprint:[1,1], effects:{security:20},          desc:'Diskrétní ostraha pro VIP hosty.', model:{type:'securityBooth', color:C.navy, glass:C.glass} },
  { id:'varSystem',     cat:'bezpecnost', floor:0, name:'VAR kamerový systém', minLevel:9, baseCost:16000, costGrowth:1, max:1, footprint:[1,1], effects:{income:22,satisfaction:8,security:10},desc:'Špičková technologie pro velkokluby.', model:{type:'cctvPole', color:C.green, tall:true, glow:true} },

  /* ===================== ESTETIKA / DEKORACE ===================== */
  { id:'flowerbed',     cat:'estetika', floor:0, name:'Záhon s květinami', minLevel:1, baseCost:90,  costGrowth:1.14, max:16, footprint:[1,1], effects:{satisfaction:3}, desc:'Barevné květiny zkrášlí areál.', model:{type:'flowerbed'} },
  { id:'bushRow',       cat:'estetika', floor:0, name:'Živý plot',         minLevel:1, baseCost:70,  costGrowth:1.14, max:16, footprint:[1,1], effects:{satisfaction:2}, desc:'Upravené keře podél cestiček.', model:{type:'bush'} },
  { id:'treeRow',       cat:'estetika', floor:0, name:'Stromořadí',        minLevel:2, baseCost:140, costGrowth:1.14, max:16, footprint:[1,1], effects:{satisfaction:3}, desc:'Vzrostlé stromy dávají stín i stín na parkovišti.', model:{type:'tree'} },
  { id:'benchSet',      cat:'estetika', floor:0, name:'Odpočinková lavička', minLevel:2, baseCost:110, costGrowth:1.14, max:10, footprint:[1,1], effects:{satisfaction:2}, desc:'Místo na oddech před zápasem.', model:{type:'bench'} },
  { id:'flagMast',      cat:'estetika', floor:0, name:'Stožár s vlajkou',  minLevel:2, baseCost:180, costGrowth:1.15, max:6,  footprint:[1,1], effects:{satisfaction:1}, desc:'Klubové barvy vlající nad stadionem.', model:{type:'flag', color:C.green} },
  { id:'signPost',      cat:'estetika', floor:0, name:'Cedule s nápisem',  minLevel:1, baseCost:120, costGrowth:1.12, max:10, footprint:[1,1], effects:{satisfaction:1}, desc:'Vlastní nápis — klepnutím na postavenou ceduli si text kdykoliv upravíš.', model:{type:'sign', color:C.woodDk} },
  { id:'pathStone',     cat:'estetika', floor:0, name:'Kamenná dlažba cest', minLevel:3, baseCost:900,  costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{}, desc:'Odemkne hezčí kamenný povrch pro nově kreslené cesty (bod 6 zadání).' },
  { id:'pathAsphalt',   cat:'estetika', floor:0, name:'Asfaltové cesty',   minLevel:6, baseCost:2200, costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{}, desc:'Odemkne asfaltový povrch pro nově kreslené cesty.' },
  { id:'scoreboardBig', cat:'estetika', floor:0, name:'Elektronická tabule', minLevel:2, baseCost:420, costGrowth:1, max:1, footprint:[1,1], effects:{income:2,satisfaction:3}, desc:'Diváci konečně vidí skóre i zdálky.', model:{type:'scoreboard', color:C.darkPanel} },
  // v21 (bod 2 zadání) — "přidej na hřiště další doplňky jako velké
  // tabule se skóre": samostatné, výrazně větší volně stojící tabule
  // (MODEL_BUILDERS.bigScoreboard), víc kusů kolem hřiště, dvoustranná
  // obrazovka.
  { id:'scoreboardGiant', cat:'estetika', floor:0, name:'Velká tabule se skóre',  minLevel:5,  baseCost:2600, costGrowth:1.18, max:4, footprint:[2,1], effects:{income:9,satisfaction:5}, desc:'Robustní volně stojící tabule na příhradové věži, vidět ze všech tribun.', model:{type:'bigScoreboard', color:C.darkPanel} },
  { id:'scoreboardMega',  cat:'estetika', floor:0, name:'Megatabule s replayem', minLevel:11, baseCost:16500, costGrowth:1,   max:2, footprint:[3,1], effects:{income:38,satisfaction:9}, desc:'Obří obrazovka s opakovačkami akcí — zážitek jako ve velkoklubu.', model:{type:'bigScoreboard', color:C.navy} },
  // v22 (bod 3 zadání) — fotbalové branky na hřišti, čtyři úrovně od
  // základní po prémiovou. Nejsou to placementy na gridu (na hřišti mají
  // vždy pevné místo u obou brankových čar) — stejný vzor jako
  // heating/drainage (noPlacement, žádný model zde), skutečný 3D model
  // řeší updatePitchGoals()/buildGoalGroup() níže.
  { id:'goalTraining', cat:'estetika', floor:0, name:'Tréninkové branky', minLevel:1, baseCost:150, costGrowth:1, max:1, noPlacement:true, effects:{satisfaction:1}, desc:'Jednoduché kovové branky se síťovinou — o něco důstojnější než holé tyče.' },
  { id:'goalClub',     cat:'estetika', floor:0, name:'Klubové branky',     minLevel:3, baseCost:650, costGrowth:1, max:1, noPlacement:true, effects:{satisfaction:2}, desc:'Bílé branky s plnou sítí v klubových barvách.' },
  { id:'goalPremium',  cat:'estetika', floor:0, name:'Prémiové branky',    minLevel:7, baseCost:2400, costGrowth:1, max:1, noPlacement:true, effects:{satisfaction:4,income:4}, desc:'Branky se sponzorským panelem na konstrukci sítě.' },
  { id:'goalPro',      cat:'estetika', floor:0, name:'Profi branky s LED čárou', minLevel:12, baseCost:8200, costGrowth:1, max:1, noPlacement:true, effects:{satisfaction:7,income:9}, desc:'Nasvícená branková čára jako u videorozhodčího — zážitek jako v televizi.' },
  { id:'sponsorBanner', cat:'estetika', floor:0, name:'Reklamní banner',   minLevel:2, baseCost:320, costGrowth:1.2, max:6, footprint:[1,1], effects:{income:6}, desc:'Pasivní příjem od místních sponzorů.', model:{type:'banner', color:C.blue} },
  { id:'entranceGate',  cat:'estetika', floor:0, name:'Vstupní brána',     minLevel:3, baseCost:1400, costGrowth:1, max:1, footprint:[2,1], effects:{satisfaction:6,security:4}, desc:'Reprezentativní vstup do areálu.', model:{type:'gate', color:C.concrete} },
  // v23 (bod 5 zadání) — dveře do HLAVNÍHO VCHODU (portál v jižní zdi haly, viz
  // buildArenaEnclosure/GATE_HALF) — noPlacement, samy se umístí přesně do
  // vchodové mezery a otevírají/zavírají se, když se blíží/prochází
  // návštěvník (viz updateEntranceDoor/tickEntranceDoor). Nejvyšší vlastněná
  // úroveň vyhrává, stejná konvence jako u branek (ownedGoalTierRank).
  { id:'entranceDoorWood',     cat:'estetika', floor:0, name:'Dřevěné vstupní dveře',    minLevel:2, baseCost:900,  costGrowth:1, max:1, noPlacement:true, effects:{satisfaction:2,security:1}, desc:'Klasická dvoukřídlá dřevěná vrata do hlavního vchodu — otevřou se, když někdo přichází.' },
  { id:'entranceDoorGlass',    cat:'estetika', floor:0, name:'Skleněné automatické dveře', minLevel:6, baseCost:3200, costGrowth:1, max:1, noPlacement:true, effects:{satisfaction:5,security:2}, desc:'Moderní posuvné sklo — samy se rozjedou, jakmile se přiblíží fanoušek.' },
  { id:'entranceDoorPremium',  cat:'estetika', floor:0, name:'Prémiová brána s LED', minLevel:11, baseCost:9800, costGrowth:1, max:1, noPlacement:true, effects:{satisfaction:9,security:4,income:3}, desc:'Kovová brána s LED páskem v klubových barvách — reprezentativní vstup jako u velkoklubů.' },
  { id:'floodlightTower',cat:'estetika', floor:0, name:'Reflektory',       minLevel:3, baseCost:950, costGrowth:1.1, max:6, footprint:[1,1], effects:{income:9,satisfaction:2}, desc:'Umožní i večerní zápasy — víc vstupného.', model:{type:'floodlight', color:C.steel} },
  { id:'clubStatue',    cat:'estetika', floor:0, name:'Klubová socha',     minLevel:6, baseCost:2600, costGrowth:1, max:1, footprint:[1,1], effects:{satisfaction:10}, desc:'Připomínka klubové historie a legend.', model:{type:'statue', color:C.gold} },
  { id:'fountain',      cat:'estetika', floor:1, name:'Fontána',           minLevel:7, baseCost:1900, costGrowth:1, max:2, footprint:[1,1], effects:{satisfaction:8}, desc:'Vodní prvek pro odpočinkovou zónu.', model:{type:'fountain', color:C.blue} },
  { id:'rooftopPlanters',cat:'estetika', floor:3, name:'Střešní záhony',   minLevel:14, baseCost:2200, costGrowth:1.1, max:6, footprint:[1,1], effects:{satisfaction:5}, desc:'Zeleň s výhledem na celé město.', model:{type:'flowerbed', roof:true} },
  { id:'rooftopDeckRail',cat:'estetika', floor:3, name:'Terasové zábradlí',minLevel:14, baseCost:1600, costGrowth:1, max:2, footprint:[2,1], effects:{satisfaction:4}, desc:'Bezpečné a stylové ohraničení terasy.', model:{type:'fence', color:C.white, tall:true} },
  { id:'namingRights',  cat:'estetika', floor:0, name:'Sponzorský branding', minLevel:11, baseCost:32000, costGrowth:1, max:1, footprint:[1,1], effects:{income:105}, desc:'Titulární partner dá stadionu jméno i peníze.', model:{type:'banner', color:C.gold, big:true} },

  /* ===================== TRIBUNY — rozšíření ===================== */
  { id:'standSafeRail', cat:'tribuny', floor:0, name:'Bezpečnostní stání s madly', minLevel:5, baseCost:1500, costGrowth:1.2, max:4, footprint:[3,1], effects:{capacity:180,satisfaction:3}, desc:'Moderní stání s protiskluzovými madly pro každého fanouška.', model:{type:'standTiered', tiers:2, color:C.greenDk, seat:C.seatGreen, roofed:false} },
  { id:'standFamily',   cat:'tribuny', floor:0, name:'Rodinná tribuna',       minLevel:7, baseCost:3400, costGrowth:1.2, max:3, footprint:[3,1], effects:{capacity:180,satisfaction:10}, desc:'Klidnější sektor s výhledem, oblíbený u rodin s dětmi.', model:{type:'standTiered', tiers:3, color:C.blue, seat:C.seatGreen, roofed:true} },

  /* ===================== OBČERSTVENÍ — rozšíření ===================== */
  { id:'pizzeria',      cat:'obcerstveni', floor:1, name:'Pizzerie',           minLevel:6, baseCost:3400, costGrowth:1.18,max:3, footprint:[2,2], effects:{income:26,satisfaction:4}, desc:'Pravá italská pec na dřevo, vidět uvnitř až do kuchyně.', model:{type:'pizzeria', color:C.red, roof:C.greenDk} },
  { id:'burgerJoint',   cat:'obcerstveni', floor:0, name:'Burger bistro',      minLevel:4, baseCost:1600, costGrowth:1.2, max:3, footprint:[1,1], effects:{income:13,satisfaction:2}, desc:'Šťavnaté burgery přímo u hřiště.', model:{type:'foodStall', color:C.woodDk, roof:C.red} },
  { id:'sushiBar',      cat:'obcerstveni', floor:2, name:'Sushi bar',          minLevel:11, baseCost:10800, costGrowth:1.18,max:2, footprint:[2,2], effects:{income:52,satisfaction:7}, desc:'Prémiová volba pro náročné VIP hosty, s otevřenou vitrínou na čerstvé ryby.', model:{type:'sushiBar', color:C.darkPanel, roof:C.red} },
  { id:'tacoTruck',     cat:'obcerstveni', floor:0, name:'Food truck s taco',  minLevel:5, baseCost:2100, costGrowth:1.2, max:3, footprint:[1,1], effects:{income:15,satisfaction:2}, desc:'Mexická klasika na kolech, zaparkovaná u vstupu.', model:{type:'foodStall', color:C.orange, roof:C.greenDk} },
  { id:'bakeryStand',   cat:'obcerstveni', floor:0, name:'Pekárna a bageta',   minLevel:2, baseCost:380, costGrowth:1.2, max:4, footprint:[1,1], effects:{income:8}, desc:'Čerstvé pečivo už od rána, i mimo zápasové dny.', model:{type:'foodStall', color:C.gold, roof:C.woodDk} },
  { id:'noodleBar',     cat:'obcerstveni', floor:1, name:'Asijský bistro bar', minLevel:8, baseCost:4600, costGrowth:1.18,max:2, footprint:[2,1], effects:{income:30,satisfaction:4}, desc:'Wok a nudle připravené na počkání.', model:{type:'kiosk', color:C.green, roof:C.darkPanel} },
  { id:'wineBar',       cat:'obcerstveni', floor:2, name:'Vinný bar',          minLevel:10, baseCost:8200, costGrowth:1.18,max:2, footprint:[1,1], effects:{income:36,satisfaction:5}, desc:'Výběrová vína pro VIP patro.', model:{type:'foodStall', color:C.purple, roof:C.navy} },
  { id:'steakhouse',    cat:'obcerstveni', floor:2, name:'Steakhouse',         minLevel:12, baseCost:18500, costGrowth:1.16,max:2, footprint:[2,2], effects:{income:82,satisfaction:9}, desc:'Prvotřídní steaky pro sponzory a hosty klubu.', model:{type:'kiosk', color:C.brick, roof:C.darkPanel, big:true} },
  { id:'popcornCandy',  cat:'obcerstveni', floor:0, name:'Popcorn a cukrovinky',minLevel:1, baseCost:150, costGrowth:1.22,max:5, footprint:[1,1], effects:{income:4,satisfaction:1}, desc:'Sladká tečka pro nejmenší fanoušky.', model:{type:'foodStall', color:C.seatRed, roof:C.gold} },
  { id:'juiceBar',      cat:'obcerstveni', floor:1, name:'Smoothie & džusový bar',minLevel:5, baseCost:1900, costGrowth:1.2, max:3, footprint:[1,1], effects:{income:12,satisfaction:2}, desc:'Zdravá volba pro fanoušky i sportovce.', model:{type:'foodStall', color:C.green, roof:C.white} },

  /* ===================== SLUŽBY — rozšíření ===================== */
  { id:'escalatorGround',cat:'sluzby', floor:0, name:'Eskalátor na komerční patro', minLevel:6, baseCost:3800, costGrowth:1, max:2, footprint:[1,2], effects:{satisfaction:4,capacity:10}, desc:'Plynulý přesun fanoušků mezi přízemím a patry.', model:{type:'escalator', color:C.steel} },
  { id:'escalatorUpper', cat:'sluzby', floor:1, name:'Eskalátor do VIP zóny', minLevel:10, baseCost:6600, costGrowth:1, max:2, footprint:[1,2], effects:{satisfaction:5}, desc:'Rychlé a pohodlné spojení mezi komerčním a VIP patrem.', model:{type:'escalator', color:C.navy} },
  // v24 (bod 3 zadání) — skutečný panoramatický VÝTAH (se šachtou, plynule
  // jezdící kabinou i dveřmi, viz MODEL_BUILDERS.elevator/elevatorCyclePhase)
  // konečně jde koupit, ne jen existuje jako nepoužitý model v kódu. Stejná
  // konvence jako eskalátory výš — `floor` je patro, na kterém se výtah
  // staví, takže je automaticky koupitelný "pouze v případě, že máš
  // odemčené patro" (viz itemLocked -> floorUnlocked), bez žádné extra logiky.
  { id:'elevatorCommercial', cat:'sluzby', floor:1, name:'Výtah na komerční patro', minLevel:6, baseCost:5400, costGrowth:1, max:2, footprint:[1,1], effects:{satisfaction:6,capacity:8}, desc:'Prosklený panoramatický výtah se šachtou — plynule jezdí nahoru a dolů, dveře se otevírají a zavírají.', model:{type:'elevator', color:C.steel} },
  { id:'elevatorVip', cat:'sluzby', floor:2, name:'VIP výtah', minLevel:10, baseCost:8200, costGrowth:1, max:2, footprint:[1,1], effects:{satisfaction:8,capacity:6}, desc:'Luxusní panoramatický výtah do VIP patra — zlaté detaily, vlastní kabina.', model:{type:'elevator', color:C.gold, vip:true} },
  { id:'elevatorBasement', cat:'sluzby', floor:-1, name:'Výtah do zázemí', minLevel:7, baseCost:4600, costGrowth:1, max:2, footprint:[1,1], effects:{satisfaction:4}, desc:'Spojení zázemí s přízemím pro personál a hráče.', model:{type:'elevator', color:C.navy} },
  { id:'parkingGarage',  cat:'sluzby', floor:0, name:'Parkovací dům',        minLevel:8, baseCost:12500, costGrowth:1, max:1, footprint:[3,3], effects:{capacity:60,satisfaction:6,income:15}, desc:'Vícepodlažní parkování pro návštěvníky s autem.', model:{type:'parkingGarage', color:C.steel} },
  { id:'pressCenter',    cat:'sluzby', floor:1, name:'Tiskové centrum',      minLevel:9, baseCost:5200, costGrowth:1, max:1, footprint:[2,1], effects:{income:18,satisfaction:3}, desc:'Zázemí pro novináře a poválečové rozhovory.', model:{type:'kiosk', color:C.darkPanel, roof:C.steel, big:true} },
  { id:'infoDesk',       cat:'sluzby', floor:0, name:'Informační stánek',    minLevel:2, baseCost:420, costGrowth:1.15,max:2, footprint:[1,1], effects:{satisfaction:4}, desc:'Poradí každému, kdo si neví rady.', model:{type:'kiosk', color:C.blue, roof:C.white, small:true, infoKiosk:true} },
  { id:'cloakroom',      cat:'sluzby', floor:1, name:'Šatna pro návštěvníky',minLevel:6, baseCost:1500, costGrowth:1.1, max:2, footprint:[1,1], effects:{satisfaction:3}, desc:'Bezpečné uložení bund a batohů během zápasu.', model:{type:'kiosk', color:C.concrete, roof:C.navy, small:true} },

  /* ===================== BEZPEČNOST — rozšíření ===================== */
  { id:'securityScannerGate', cat:'bezpecnost', floor:0, name:'Detekční rámy s RTG', minLevel:6, baseCost:3200, costGrowth:1.18, max:6, footprint:[2,1], effects:{security:22,capacity:10}, desc:'Rámový detektor kovů a RTG kontrola zavazadel u vstupu.', model:{type:'securityScanner', color:C.steel} },
  { id:'baggageScanner',      cat:'bezpecnost', floor:1, name:'Skener zavazadel', minLevel:9, baseCost:5400, costGrowth:1.16, max:3, footprint:[2,1], effects:{security:18}, desc:'Kontrola tašek pro vstup do komerční zóny.', model:{type:'securityScanner', color:C.navy} },
  { id:'k9Unit',               cat:'bezpecnost', floor:0, name:'Psovodská hlídka', minLevel:7, baseCost:2400, costGrowth:1.2, max:3, footprint:[1,1], effects:{security:14}, desc:'Vycvičení psi posilují ostrahu vstupů.', model:{type:'securityBooth', color:C.darkPanel} },
  { id:'cyberSecurityOffice', cat:'bezpecnost', floor:2, name:'Kybernetická bezpečnost', minLevel:12, baseCost:9600, costGrowth:1, max:1, footprint:[1,1], effects:{security:20,income:8}, desc:'Ochrana platebních systémů a kamerové sítě stadionu.', model:{type:'kiosk', color:C.navy, roof:C.darkPanel, small:true} },
  { id:'crowdBarrier',        cat:'bezpecnost', floor:0, name:'Zábrany pro usměrnění davu', minLevel:1, baseCost:60, costGrowth:1.08, max:20, footprint:[1,1], effects:{security:1}, desc:'Organizuje frontu u vstupů a snižuje riziko tlačenice.', model:{type:'fence', color:C.orange} },

  /* ===================== ESTETIKA — rozšíření ===================== */
  { id:'ledAdPanelSmall', cat:'estetika', floor:0, name:'LED reklamní panel', minLevel:5, baseCost:2200, costGrowth:1.16, max:8, footprint:[2,1], effects:{income:16}, desc:'Digitální reklama u hřiště — atraktivní pro sponzory.', model:{type:'ledPanel', color:C.steel} },
  { id:'ledAdPanelGiant', cat:'estetika', floor:0, name:'Velkoplošná LED obrazovka', minLevel:10, baseCost:14000, costGrowth:1, max:2, footprint:[3,1], effects:{income:55,satisfaction:4}, desc:'Ohromí fanoušky i sponzory — vidět z celého stadionu.', model:{type:'ledPanel', color:C.navy} },
  { id:'fanMuralWall',    cat:'estetika', floor:0, name:'Fanouškovská nástěnná malba', minLevel:4, baseCost:900, costGrowth:1.1, max:4, footprint:[2,1], effects:{satisfaction:6}, desc:'Umělecká pocta klubové historii a legendám.', model:{type:'banner', color:C.green} },
  { id:'photoOpBackdrop', cat:'estetika', floor:1, name:'Fotokoutek pro fanoušky', minLevel:6, baseCost:1200, costGrowth:1.1, max:3, footprint:[1,1], effects:{satisfaction:5}, desc:'Místo na společnou fotku před zápasem.', model:{type:'statue', color:C.blue} }
];

/* ========================================================================
   3b) EXTERIÉR (bod 3+4 zadání) — parkoviště, fasáda, cesty, billboardy.
   Vše na floor: EXTERIOR_FLOOR_ID, viditelné/stavitelné až po automatickém
   odemčení patra Exteriér (viz autoUnlockFloors — stadion "zazděný" do
   velkoarény). Vlastní kategorie 'exterier' v shopu.
   ======================================================================== */
var EXTERIOR_ITEMS = [
  { id:'extParkingRow',     cat:'exterier', floor:0, name:'Parkovací řada',            minLevel:9,  baseCost:1400, costGrowth:1.16, max:10, footprint:[3,1], effects:{capacity:20,income:8},  desc:'Vymalovaná stání pro návštěvníky s autem.', model:{type:'parkingBay', color:C.blue} },
  { id:'extParkingPremium', cat:'exterier', floor:0, name:'Prémiové parkoviště',       minLevel:11, baseCost:4200, costGrowth:1.16, max:6,  footprint:[4,2], effects:{capacity:35,income:22,satisfaction:2}, desc:'Hlídané parkoviště blíž ke vstupu pro VIP hosty.', model:{type:'parkingBay', color:C.gold} },
  { id:'extFacadePanel',    cat:'exterier', floor:0, name:'Obklad fasády',             minLevel:9,  baseCost:1800, costGrowth:1.14, max:12, footprint:[2,1], effects:{satisfaction:4},         desc:'Moderní obklad uzavírá stadion do podoby velkoarény.', model:{type:'facadePanel', color:C.concrete} },
  { id:'extFacadeGold',     cat:'exterier', floor:0, name:'Prémiová fasáda',           minLevel:13, baseCost:6200, costGrowth:1.14, max:6,  footprint:[2,1], effects:{satisfaction:7,income:14}, desc:'Luxusní obklad s klubovými barvami, hrdost celého města.', model:{type:'facadePanel', color:C.navy} },
  { id:'extStreetLamps',    cat:'exterier', floor:0, name:'Pouliční osvětlení',        minLevel:9,  baseCost:520,  costGrowth:1.12, max:14, footprint:[1,1], effects:{satisfaction:2,security:3}, desc:'Bezpečná cesta k stadionu i po setmění.', model:{type:'floodlight', color:C.steel, small:true} },
  { id:'extBusStop',        cat:'exterier', floor:0, name:'Zastávka MHD',              minLevel:9,  baseCost:900,  costGrowth:1.1,  max:4,  footprint:[2,1], effects:{capacity:15,satisfaction:3}, desc:'Fanoušci se snadno dostanou na zápas i bez auta.', model:{type:'busStop', color:C.steel} },
  { id:'extBikeRack',       cat:'exterier', floor:0, name:'Stojan na kola',            minLevel:9,  baseCost:280,  costGrowth:1.1,  max:10, footprint:[1,1], effects:{satisfaction:1},         desc:'Ekologická alternativa pro místní fanoušky.', model:{type:'fence', color:C.greenDk} },
  { id:'extTaxiStand',      cat:'exterier', floor:0, name:'Stanoviště taxi',           minLevel:10, baseCost:1100, costGrowth:1.1,  max:3,  footprint:[2,1], effects:{capacity:10,satisfaction:2}, desc:'Rychlý odjezd domů hned po závěrečném hvizdu.', model:{type:'busStop', color:C.darkPanel} },
  { id:'extEntrancePlaza',  cat:'exterier', floor:0, name:'Vstupní náměstí s fontánou',minLevel:10, baseCost:3400, costGrowth:1.12, max:2,  footprint:[2,2], effects:{satisfaction:9},         desc:'Reprezentativní prostor před hlavním vchodem.', model:{type:'fountain', color:C.blue} },
  { id:'extStatuePlaza',    cat:'exterier', floor:0, name:'Socha klubové legendy',     minLevel:11, baseCost:3800, costGrowth:1,    max:2,  footprint:[1,1], effects:{satisfaction:10},        desc:'Připomínka největších hrdinů FC Bažanti před stadionem.', model:{type:'statue', color:C.gold} },
  { id:'extFlagAvenue',     cat:'exterier', floor:0, name:'Alej vlajkových stožárů',   minLevel:9,  baseCost:640,  costGrowth:1.1,  max:8,  footprint:[1,1], effects:{satisfaction:2},         desc:'Klubové i sponzorské vlajky vítají příchozí fanoušky.', model:{type:'flag', color:C.green} },
  { id:'extGardenStrip',    cat:'exterier', floor:0, name:'Zelený pás kolem chodníku', minLevel:9,  baseCost:340,  costGrowth:1.1,  max:14, footprint:[1,1], effects:{satisfaction:2},         desc:'Upravená zeleň lemuje cestu ke stadionu.', model:{type:'tree'} },
  { id:'extBillboardRoad',  cat:'exterier', floor:0, name:'Billboard u příjezdové cesty', minLevel:9, baseCost:2600, costGrowth:1.15, max:10, footprint:[2,1], effects:{income:24}, desc:'Reklama, kterou uvidí každý přijíždějící fanoušek.', model:{type:'banner', color:C.blue, big:true} },
  { id:'extLedBillboard',   cat:'exterier', floor:0, name:'LED billboard u vjezdu',    minLevel:11, baseCost:8600, costGrowth:1.15, max:6,  footprint:[2,1], effects:{income:48},              desc:'Digitální reklama viditelná i za tmy.', model:{type:'ledPanel', color:C.darkPanel} },
  { id:'extFanZoneScreen',  cat:'exterier', floor:0, name:'Velkoplošná obrazovka fanzóny', minLevel:13, baseCost:19000, costGrowth:1, max:1, footprint:[3,1], effects:{income:70,satisfaction:8}, desc:'Fanoušci bez lístku sledují zápas venku na velké ploše.', model:{type:'ledPanel', color:C.gold} },
  { id:'extVipCanopy',      cat:'exterier', floor:0, name:'VIP vstupní přístřešek',    minLevel:12, baseCost:9200, costGrowth:1,    max:1,  footprint:[2,1], effects:{income:30,satisfaction:6}, desc:'Důstojný krytý příjezd pro sponzory a VIP hosty.', model:{type:'vipBox', color:C.gold, glass:C.glass} },
  { id:'extMediaEntrance',  cat:'exterier', floor:0, name:'Vchod pro média',           minLevel:10, baseCost:2600, costGrowth:1,    max:1,  footprint:[2,1], effects:{income:12,satisfaction:2}, desc:'Samostatný vstup pro novináře a televizní štáby.', model:{type:'gate', color:C.steel} },
  { id:'extAwayGate',       cat:'exterier', floor:0, name:'Vstup pro hostující fanoušky', minLevel:10, baseCost:2200, costGrowth:1, max:1, footprint:[2,1], effects:{security:12,capacity:15}, desc:'Oddělený a bezpečný vstup pro fanoušky soupeře.', model:{type:'gate', color:C.concrete} },
  { id:'extPerimeterCctv',  cat:'exterier', floor:0, name:'Kamerový okruh areálu',     minLevel:9,  baseCost:1600, costGrowth:1.15, max:10, footprint:[1,1], effects:{security:12},           desc:'Přehled o celém okolí stadionu, ne jen o interiéru.', model:{type:'cctvPole', color:C.navy, tall:true} },
  { id:'extSecurityCheck',  cat:'exterier', floor:0, name:'Vnější bezpečnostní kontrola', minLevel:11, baseCost:4800, costGrowth:1.16, max:4, footprint:[2,1], effects:{security:22}, desc:'Kontrola už na příjezdu, ne až u tribuny.', model:{type:'securityScanner', color:C.navy} },
  { id:'extNamingWall',     cat:'exterier', floor:0, name:'Titulní zeď sponzorů',      minLevel:14, baseCost:26000, costGrowth:1,   max:1,  footprint:[2,1], effects:{income:90},              desc:'Jména hlavních partnerů vytesaná do fasády stadionu.', model:{type:'facadePanel', color:C.gold} },
  { id:'extAccessRoad',     cat:'exterier', floor:0, name:'Rozšíření příjezdové cesty', minLevel:9, baseCost:5200, costGrowth:1,    max:1,  footprint:null, noPlacement:true, effects:{income:10,satisfaction:5}, desc:'Plynulejší příjezd znamená víc diváků na zápase.' },
  { id:'extShuttleService', cat:'exterier', floor:0, name:'Kyvadlová doprava z centra', minLevel:12, baseCost:7400, costGrowth:1,   max:1,  footprint:null, noPlacement:true, effects:{capacity:40,satisfaction:6}, desc:'Autobusy přiváží fanoušky přímo z centra města.' },
  { id:'extNightLighting',  cat:'exterier', floor:0, name:'Slavnostní nasvícení fasády', minLevel:13, baseCost:8800, costGrowth:1,  max:1,  footprint:[1,1], effects:{satisfaction:8}, desc:'Stadion září do dálky i v zápasový večer.', model:{type:'floodlight', color:C.gold} },
  { id:'extPlazaBenches',   cat:'exterier', floor:0, name:'Odpočinková zóna náměstí',  minLevel:9,  baseCost:260,  costGrowth:1.1,  max:12, footprint:[1,1], effects:{satisfaction:2},         desc:'Místo, kde fanoušci počkají na kamarády před zápasem.', model:{type:'bench'} },
  // v6 update (bod 3 zadání) — rozšíření stavební plochy: parkoviště,
  // silnice i okolní les se při každé koupi oddálí o kus dál (viz
  // applyPlotExpansion/PLOT_EXPANSION_STEP), hráč získá víc volného
  // pozemku kolem hřiště na stavění. floor:0 (ne 4), ať je dostupné hned
  // z přízemí, stejně jako extAccessRoad výš.
  { id:'plotExpansion',     cat:'exterier', floor:0, name:'Rozšíření pozemku stadionu', minLevel:5,  baseCost:3800, costGrowth:1.55, max:6,  footprint:null, noPlacement:true, effects:{satisfaction:2}, desc:'Parkoviště, silnice i okolní les se oddálí o kus dál — kolem hřiště přibude volná stavební plocha.' }
];
SHOP_ITEMS.push.apply(SHOP_ITEMS, EXTERIOR_ITEMS);

/* ========================================================================
   3b-bis) ZAKRYTÍ ARÉNY — kompletní uzavření otevřeného areálu do velké
   uzavřené arény (ne jen jedna střecha nad tribunou). Vlastní kategorie
   (arenaEnclosure) je zdarma — hráč ho jen "vyzvedne", jakmile na něj
   dosáhne levelem — ostatní položky na něm staví (pole `requires`, viz
   itemLocked/shopButtonLabel/renderShop). Vlastnictví arenaEnclosure navíc
   dřív navíc zapínalo HUD přepínač Vnější/Vnitřní pohled — ten byl v22
   (bod 1 zadání) odstraněn jako zbytečný, exteriér zůstává dostupný přes
   #floorSwitcher.
   ======================================================================== */

/* ========================================================================
   3b-3) PODLAHY (bod 7 zadání) — jakmile je stadion uzavřený do velké
   arény (arenaEnclosure), otevírá se možnost zvolit si vlastní povrch
   podlahy uvnitř místo věčné zelené trávy. `noPlacement:true` (nejde o
   stavbu na ploše) — koupě rovnou APLIKUJE materiál na aktuálně otevřené
   patro (viz renderShop 'podlahy' větev) a zapíše se do
   state.floorMaterial[floorId]. `floorMat` = { base, alt } — dvě barvy
   šachovnicového vzoru, čte buildGroundTexture() místo výchozích barev
   daného patra. Lze koupit/přepnout opakovaně pro libovolné patro.
   ======================================================================== */
var FLOOR_MATERIAL_ITEMS = [
  { id:'floorConcrete',   cat:'podlahy', name:'Pohledový beton',      minLevel:12, baseCost:1800, costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{}, desc:'Industriální pohledový beton — hodí se všude v uzavřené aréně.', floorMat:{ base:'#7d838d', alt:'#71767f' } },
  { id:'floorWoodParquet',cat:'podlahy', name:'Dřevěné parkety',      minLevel:12, baseCost:3200, costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{satisfaction:2}, desc:'Teplé dřevěné parkety pro důstojné vstupní haly a chodby.', floorMat:{ base:'#a9773f', alt:'#96682f' } },
  { id:'floorMarble',     cat:'podlahy', name:'Leštěný mramor',       minLevel:13, baseCost:6200, costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{satisfaction:4}, desc:'Luxusní mramor — nejlíp vynikne na VIP patře.', floorMat:{ base:'#e7e4de', alt:'#d8d4cb' } },
  { id:'floorRubberTrack',cat:'podlahy', name:'Gumový povrch',        minLevel:12, baseCost:1600, costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{}, desc:'Odolný protiskluzový povrch pro provoz o zápasových dnech.', floorMat:{ base:'#3d4148', alt:'#363940' } },
  { id:'floorClubCarpet', cat:'podlahy', name:'Klubový koberec',      minLevel:12, baseCost:2600, costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{satisfaction:2}, desc:'Reprezentativní koberec v klubových barvách pro komerční patro.', floorMat:{ base:'#233a2c', alt:'#1d3125' } },
  { id:'floorTerrazzo',   cat:'podlahy', name:'Terrazzo dlažba',      minLevel:13, baseCost:2400, costGrowth:1, max:1, footprint:null, noPlacement:true, effects:{satisfaction:1}, desc:'Skvrnitá dlažba, klasika velkých hal a chodeb.', floorMat:{ base:'#c9c3b6', alt:'#bdb6a6' } }
];
SHOP_ITEMS.push.apply(SHOP_ITEMS, FLOOR_MATERIAL_ITEMS);

/* ========================================================================
   3b-2) PERSONÁL — najatí zaměstnanci automaticky obsluhují rutinní
   provoz stadionu místo hráče. `noPlacement:true` (nestaví se na grid,
   jde o "hlavy", ne stavby) — vlastnictví (state.purchases[id]) čte přímo
   staffCounts() (viz bod 15, visitor sim):
     • Uklízeč  → zrychluje/otáčí opotřebení staveb (applyWear) — méně
       "špinavých/rozbitých" ikonek údržby nad tribunami/toaletami/stánky.
     • Ostraha  → zkracuje frontu návštěvníků u turniketů/skenerů/vrátnice
       (updateVisitors) — méně ikonek fronty nad vstupem.
     • Obsluha  → drobný trvalý bonus k příjmu/spokojenosti (kiosky a
       služby obsloužené profesionálně, ne provizorně).
   Ke každé roli jedno jednorázové "Školení/Výcvik" (max:1), které
   zdvojnásobí přínos existující čety — hráč tak může "vylepšovat a
   zrychlovat", ne jen nakupovat další hlavy (viz staffCounts() multiplier).
   ======================================================================== */
var STAFF_ITEMS = [
  { id:'staffCleaner',          cat:'personal', floor:0, name:'Uklízeč',                  minLevel:2, baseCost:260,  costGrowth:1.32, max:6, footprint:null, noPlacement:true, effects:{satisfaction:1}, desc:'Průběžně uklízí a udržuje stavby — méně špíny a poruch, o které by ses musel starat sám.' },
  { id:'staffCleanerTraining',  cat:'personal', floor:0, name:'Školení úklidové čety',     minLevel:5, baseCost:2400, costGrowth:1,    max:1, footprint:null, noPlacement:true, requires:'staffCleaner', effects:{satisfaction:2}, desc:'Zdvojnásobí efektivitu všech najatých uklízečů.' },
  { id:'staffSecurity',         cat:'personal', floor:0, name:'Ostraha',                  minLevel:2, baseCost:320,  costGrowth:1.32, max:6, footprint:null, noPlacement:true, effects:{security:2}, desc:'Obsluhuje turnikety, skenery a vrátnici — fanoušci projdou vstupem rychleji.' },
  { id:'staffSecurityTraining', cat:'personal', floor:0, name:'Výcvik ostrahy',            minLevel:5, baseCost:2800, costGrowth:1,    max:1, footprint:null, noPlacement:true, requires:'staffSecurity', effects:{security:4}, desc:'Zdvojnásobí propustnost vstupu, kterou zajišťuje najatá ostraha.' },
  { id:'staffService',          cat:'personal', floor:0, name:'Obsluha',                  minLevel:2, baseCost:300,  costGrowth:1.32, max:6, footprint:null, noPlacement:true, effects:{satisfaction:1,income:2}, desc:'Profesionální obsluha kiosků, stánků a toalet — spokojenější a platící zákazníci.' },
  { id:'staffServiceTraining',  cat:'personal', floor:0, name:'Zaškolení obsluhy',         minLevel:5, baseCost:2600, costGrowth:1,    max:1, footprint:null, noPlacement:true, requires:'staffService', effects:{income:6,satisfaction:1}, desc:'Zdvojnásobí přínos veškeré najaté obsluhy.' },
  { id:'staffManager',          cat:'personal', floor:0, name:'Provozní manažer',         minLevel:8, baseCost:6200, costGrowth:1,    max:1, footprint:null, noPlacement:true, effects:{income:15,satisfaction:3}, desc:'Koordinuje všechny čety najednou — méně chaosu o zápasových dnech.' }
];
SHOP_ITEMS.push.apply(SHOP_ITEMS, STAFF_ITEMS);

/* ========================================================================
   3b-4) LOGISTIKA (v21, bod 2 zadání) — solární panely a související
   vybavení, které REÁLNĚ snižuje provozní náklady stadionu, ne jen
   kosmeticky. Zavádí derived.energyCostPerHour (viz recompute()) — základní
   spotřeba energie roste s velikostí/vybaveností stadionu a odečítá se z
   peněz každou hodinu (economyTick/applyOfflineEarnings), stejně jako už
   dřív fungoval plat personálu (staffWageExtraCostPerHour). `effects.energySave`
   je nový typ efektu (€/h úspora), fyzické kusy se navíc škálují kvalitou
   stavby stejně jako `income` u ostatních placements (viz recompute()).
   ======================================================================== */
var LOGISTICS_ITEMS = [
  { id:'solarPanelSmall', cat:'logistika', floor:0, name:'Solární panely (malé pole)', minLevel:4,  baseCost:480,  costGrowth:1.18, max:10, footprint:[1,1], effects:{energySave:6},  desc:'Reálně snižují účet za elektřinu — méně provozních nákladů každou hodinu.', model:{type:'solarPanel', color:C.navy, panel:0x1c3f66} },
  { id:'solarPanelRoof',  cat:'logistika', floor:3, name:'Střešní solární elektrárna', minLevel:14, baseCost:5200, costGrowth:1.14, max:6,  footprint:[2,1], effects:{energySave:26,satisfaction:2}, desc:'Velké pole panelů na střeše — pokryje podstatnou část spotřeby celého areálu.', model:{type:'solarPanel', color:C.steel, panel:0x18345a, big:true} },
  { id:'batteryStorage',  cat:'logistika', floor:0, name:'Bateriové úložiště',        minLevel:9,  baseCost:3200, costGrowth:1.2,  max:3,  footprint:[1,1], effects:{energySave:10}, desc:'Akumuluje přebytečnou energii ze slunečních panelů a dál snižuje účet za elektřinu.', model:{type:'batteryUnit', color:C.darkPanel} },
  { id:'ledRetrofit',     cat:'logistika', floor:0, name:'LED osvětlení areálu',      minLevel:6,  baseCost:1600, costGrowth:1,    max:1,  footprint:null, noPlacement:true, effects:{energySave:14}, desc:'Výměna žárovek za LED v celém areálu — trvale nižší spotřeba energie.' },
  { id:'smartMetering',   cat:'logistika', floor:0, name:'Chytré měření spotřeby',    minLevel:8,  baseCost:2400, costGrowth:1,    max:1,  footprint:null, noPlacement:true, effects:{energySave:9}, desc:'Automaticky vypíná/reguluje spotřebiče mimo zápasové dny.' }
];
SHOP_ITEMS.push.apply(SHOP_ITEMS, LOGISTICS_ITEMS);

/* ========================================================================
   3c) GENEROVANÉ VARIANTY (bod 5 zadání) — obchod plný stovek položek,
   z nichž řada je skrytá/uzamčená, dokud hráč nedosáhne daného levelu
   nebo nesplní podmínku (odemčené patro). Sdílejí existující 3D buildery
   (jen jiné barvy/rozměry/jména), takže obsah roste bez nutnosti stovek
   ručně psaných unikátních modelů — ale každá položka má vlastní cenu,
   efekt a level-gate, takže jde o skutečný, vyvážený obsah k odemykání.
   ======================================================================== */
function pick(arr, i){ return arr[((i % arr.length) + arr.length) % arr.length]; }

var FOOD_ADJ = ['Grilovaný','Křupavý','Domácí','Rychlý','Zlatý','Uzený','Čerstvý','Pražský','Balkánský','Italský','Mexický','Asijský','Bavorský','Vídeňský','Slovácký'];
var FOOD_NOUN = ['Gril','Bufet','Bistro','Stánek','Food Point','Kuchyně','Grillbar','Snack Bod','Kantýna','Fast Food'];
var KIOSK_BODY = [C.orange,C.gold,C.brick,C.red,C.navy,C.purple,C.green,C.woodDk,C.darkPanel,C.blue];
var KIOSK_ROOF = [C.red,C.navy,C.woodDk,C.gold,C.greenDk,C.darkPanel,C.white,C.blue,C.orange,C.seatRed];
function generateKioskVariants(count){
  var out = [];
  for (var i=0;i<count;i++){
    var name = pick(FOOD_ADJ,i) + ' ' + pick(FOOD_NOUN, Math.floor(i/FOOD_ADJ.length)+i);
    var mtype = (i % 3 === 0) ? 'kiosk' : 'foodStall';
    var floor = (i % 11 === 0) ? 2 : (i % 5 === 0 ? 1 : 0);
    var lvl = Math.min(15, 1 + Math.floor(i/3));
    var baseCost = 160 + i*85;
    out.push({
      id:'genFood'+i, cat:'obcerstveni', floor:floor, name:name, minLevel:lvl,
      baseCost: baseCost, costGrowth: mtype==='kiosk'?1.16:1.2, max: 2,
      footprint: mtype==='kiosk' ? [2,1] : [1,1],
      effects: { income: 5 + Math.round(i*1.35), satisfaction: (i%4===0) ? 2 : 0 },
      desc: 'Oblíbený podnik, který si fanoušci rychle zamilovali.',
      model: { type: mtype, color: pick(KIOSK_BODY,i), roof: pick(KIOSK_ROOF,i+2), big:(mtype==='kiosk' && i%9===0) }
    });
  }
  return out;
}
SHOP_ITEMS.push.apply(SHOP_ITEMS, generateKioskVariants(46));

var SEC_ADJ = ['Noční','Klubová','Městská','Profesionální','Elitní','Rychlá','Digitální','Preventivní','Záložní','Speciální'];
var SEC_NOUN = ['hlídka','ostraha','jednotka','kontrola','stanoviště','brigáda','četa','skupina'];
var SEC_TYPES = ['securityBooth','cctvPole','fence','securityScanner','turnstile'];
function generateSecurityVariants(count){
  var out = [];
  for (var i=0;i<count;i++){
    var mtype = pick(SEC_TYPES, i);
    var name = pick(SEC_ADJ,i) + ' ' + pick(SEC_NOUN,i+1);
    var floor = (i % 7 === 0) ? 1 : 0;
    var lvl = Math.min(16, 2 + Math.floor(i/2));
    var baseCost = 300 + i*160;
    out.push({
      id:'genSec'+i, cat:'bezpecnost', floor:floor, name:name, minLevel:lvl,
      baseCost: baseCost, costGrowth: 1.17, max: 4,
      footprint: mtype==='securityScanner' ? [2,1] : [1,1],
      effects: { security: 4 + Math.round(i*0.9) },
      desc: 'Další vrstva ostrahy pro klidný a bezpečný zápasový den.',
      model: { type: mtype, color: pick([C.navy,C.steel,C.darkPanel,C.orange,C.greenDk], i), tall:(i%4===0), small:(i%5===0) }
    });
  }
  return out;
}
SHOP_ITEMS.push.apply(SHOP_ITEMS, generateSecurityVariants(30));

var DECOR_ADJ = ['Slavnostní','Klubová','Zlatá','Historická','Moderní','Květinová','Nasvícená','Umělecká','Prémiová'];
var DECOR_NOUN = ['dekorace','výzdoba','instalace','expozice','plocha','zóna','kompozice'];
var DECOR_TYPES = ['flowerbed','bush','tree','bench','flag','banner','statue'];
function generateDecorVariants(count){
  var out = [];
  for (var i=0;i<count;i++){
    var mtype = pick(DECOR_TYPES, i);
    var name = pick(DECOR_ADJ,i) + ' ' + pick(DECOR_NOUN,i+1);
    var floor = (i % 9 === 0) ? 1 : (i % 13 === 0 ? 3 : 0);
    var lvl = Math.min(15, 1 + Math.floor(i/2.4));
    var baseCost = 90 + i*60;
    out.push({
      id:'genDecor'+i, cat:'estetika', floor:floor, name:name, minLevel:lvl,
      baseCost: Math.round(baseCost), costGrowth: 1.12, max: 10,
      footprint: (mtype==='banner') ? [1,1] : [1,1],
      effects: { satisfaction: 1 + (i%5), income: (i%6===0) ? 4+Math.round(i*0.4) : 0 },
      desc: 'Detail, který dělá ze stadionu příjemnější místo k návštěvě.',
      model: { type: mtype, color: pick([C.gold,C.green,C.blue,C.purple,C.red,C.white], i) }
    });
  }
  return out;
}
SHOP_ITEMS.push.apply(SHOP_ITEMS, generateDecorVariants(38));

var BILLBOARD_SPONSORS = ['Bažant Bank','Agro Family','Krajský pivovar','Stavební huť Morava','TechnoLine','Zelená energie','Regionální mlékárna','Sportcentrum Fit','AutoServis Express','Pojišťovna Jistota','Telco Signál','Stavebniny Pevnost'];
function generateBillboardVariants(count){
  var out = [];
  for (var i=0;i<count;i++){
    var sponsor = pick(BILLBOARD_SPONSORS, i);
    var giant = i % 6 === 5;
    var mtype = (i % 3 === 0) ? 'ledPanel' : 'banner';
    var floor = (i % 4 === 0) ? 4 : 0;
    var lvl = Math.min(16, 5 + Math.floor(i/2));
    var baseCost = 1800 + i*520;
    out.push({
      id:'genBillboard'+i, cat:'estetika', floor:floor, name:'Reklama: ' + sponsor + (giant?' (velkoformát)':''),
      minLevel:lvl, baseCost: baseCost, costGrowth: 1.14, max: 3,
      footprint: giant ? [3,1] : [2,1],
      effects: { income: 14 + Math.round(i*3.2) },
      desc: 'Sponzorský panel, který stadionu přináší stálý příjem.',
      model: { type: mtype, color: pick([C.blue,C.navy,C.darkPanel,C.steel,C.green], i), big:giant }
    });
  }
  return out;
}
SHOP_ITEMS.push.apply(SHOP_ITEMS, generateBillboardVariants(24));

var TRIBUNE_NAMES = ['Sektor Sever','Sektor Jih','Sektor Východ','Sektor Západ','Kotel domácích','Rodinný sektor B','Seniorský sektor','Studentský sektor','Sektor pro handicapované','Novinářská tribuna'];
function generateTribuneVariants(count){
  var out = [];
  for (var i=0;i<count;i++){
    var tiers = 1 + (i % 4);
    var roofed = i % 2 === 0;
    var name = pick(TRIBUNE_NAMES, i) + ' ' + (Math.floor(i/TRIBUNE_NAMES.length)+1);
    var lvl = Math.min(15, 2 + Math.floor(i/1.6));
    var baseCost = 500 + i*420;
    out.push({
      id:'genTribuna'+i, cat:'tribuny', floor:0, name:name, minLevel:lvl,
      baseCost: baseCost, costGrowth: 1.2, max: 3, footprint: [3,1],
      effects: { capacity: 70 + tiers*40, satisfaction: roofed?4:1, income: (i%5===0)?10:0 },
      desc: 'Další sektor tribuny pro rostoucí základnu fanoušků.',
      model: { type:'standTiered', tiers:tiers, color: pick([C.concrete,C.navy,C.woodDk,C.white,C.greenDk], i), seat: pick([C.seatBlue,C.seatRed,C.seatGold,C.seatGreen], i), roofed: roofed }
    });
  }
  return out;
}
SHOP_ITEMS.push.apply(SHOP_ITEMS, generateTribuneVariants(18));

var SERVICE_NAMES = ['Info bod','Servisní centrum','Charging Point','Odpočinková lounge','Nabíjecí stanice','Klientský servis','Concierge přepážka'];
function generateServiceVariants(count){
  var out = [];
  for (var i=0;i<count;i++){
    var name = pick(SERVICE_NAMES,i) + ' ' + (Math.floor(i/SERVICE_NAMES.length)+1);
    var floor = (i % 3 === 0) ? 1 : 0;
    var lvl = Math.min(15, 3 + Math.floor(i/1.5));
    var baseCost = 700 + i*310;
    out.push({
      id:'genService'+i, cat:'sluzby', floor:floor, name:name, minLevel:lvl,
      baseCost: baseCost, costGrowth: 1.15, max: 3, footprint: [1,1],
      effects: { satisfaction: 2 + (i%4), income: 6+Math.round(i*1.1) },
      desc: 'Drobné pohodlí, které si fanoušci rychle oblíbí.',
      model: { type:'kiosk', color: pick([C.steel,C.blue,C.purple,C.darkPanel], i), roof: pick([C.navy,C.white,C.gold], i), small:true }
    });
  }
  return out;
}
SHOP_ITEMS.push.apply(SHOP_ITEMS, generateServiceVariants(20));

/* ========================================================================
   3c-bis) SUVENÝRY A STÁNKY (v21, bod 3 zadání) — "pestrá sekce různých
   druhů obchodů a stánků (suvenýry, různé typy občerstvení), ať je z čeho
   vybírat a vnitřek není prázdný". Dřív existoval jen fanshop+merchKiosk
   (suvenýry) — teď skutečná, jmenovitě pojmenovaná nabídka konkrétních
   typů obchůdků (ne generický "Suvenýr #N"), cat:'sluzby' stejně jako
   fanshop/merchKiosk, model 'kiosk' se shop:true (stejný vizuál jako
   existující fanshop — pult + cedule).
   ======================================================================== */
var SOUVENIR_NAMES = [
  'Stánek se šálami', 'Klobouky a čepice', 'Suvenýry a placky', 'Obchod s maskotem',
  'Stánek s fotbalovými míči', 'Klíčenky a magnetky', 'Plakáty klubových legend',
  'Odznaky a nášivky', 'Stánek s vlaječkami', 'Dětské oblečení klubu',
  'Sběratelské karty hráčů', 'Stánek s deštníky', 'Hrnky a termosky',
  'Batohy a tašky FC Bažanti', 'Stánek s ponožkami', 'Obchod s replikami trofejí',
  'Stánek s náramky', 'Kšiltovky a šály', 'Obchod s puzzle a hrami', 'Dresová výšivkárna'
];
var SOUVENIR_BODY = [C.red, C.navy, C.gold, C.purple, C.green, C.brick, C.steel, C.orange, C.darkPanel, C.blue];
var SOUVENIR_ROOF = [C.navy, C.gold, C.red, C.greenDk, C.darkPanel, C.woodDk, C.blue, C.white, C.seatRed, C.purple];
function generateSouvenirVariants(){
  var out = [];
  for (var i=0; i<SOUVENIR_NAMES.length; i++){
    var big = (i % 5 === 4);
    var floor = (i % 7 === 6) ? 1 : 0;
    var lvl = 2 + Math.floor(i/2);
    out.push({
      id:'souvenir'+i, cat:'sluzby', floor:floor, name:SOUVENIR_NAMES[i], minLevel:lvl,
      baseCost: 500 + i*140, costGrowth: 1.16, max: big?1:2,
      footprint: big ? [2,1] : [1,1],
      effects: { income: 7 + Math.round(i*1.1), satisfaction: (i%3===0) ? 1 : 0 },
      desc: 'Rozšiřuje nabídku fanouškovských suvenýrů, ať je opravdu z čeho vybírat.',
      model: { type:'kiosk', color: pick(SOUVENIR_BODY,i), roof: pick(SOUVENIR_ROOF,i), shop:true, big:big }
    });
  }
  return out;
}
SHOP_ITEMS.push.apply(SHOP_ITEMS, generateSouvenirVariants());

/* Další konkrétní (jmenovité) typy občerstvení — doplňuje už existující
   bohatou nabídku (klobásy/pivo/káva/hranolky/zmrzlina/pizza/burger/sushi/
   taco/pekárna/asijský bistro/víno/steakhouse/popcorn/smoothie) o další
   reálně odlišné produkty, ne jen generické varianty. */
var FOOD_VARIETY_ITEMS = [
  { id:'pretzelStand',  cat:'obcerstveni', floor:0, name:'Preclíkárna',            minLevel:2, baseCost:280,  costGrowth:1.2,  max:4, footprint:[1,1], effects:{income:6}, desc:'Čerstvě pečené preclíky přímo na tribuně.', model:{type:'foodStall', color:C.woodDk, roof:C.gold} },
  { id:'langosStand',   cat:'obcerstveni', floor:0, name:'Langoše u Bažanta',      minLevel:3, baseCost:360,  costGrowth:1.2,  max:4, footprint:[1,1], effects:{income:8}, desc:'Česká klasika se sýrem a česnekem.', model:{type:'foodStall', color:C.red, roof:C.woodDk} },
  { id:'cornStand',     cat:'obcerstveni', floor:0, name:'Grilovaná kukuřice',     minLevel:2, baseCost:220,  costGrowth:1.2,  max:4, footprint:[1,1], effects:{income:5}, desc:'Sladká kukuřice přímo z grilu.', model:{type:'foodStall', color:C.gold, roof:C.greenDk} },
  { id:'churrosStand',  cat:'obcerstveni', floor:0, name:'Churros stánek',         minLevel:4, baseCost:520,  costGrowth:1.2,  max:3, footprint:[1,1], effects:{income:9,satisfaction:1}, desc:'Sladké churros s čokoládovou omáčkou.', model:{type:'foodStall', color:C.orange, roof:C.red} },
  { id:'trdelnikStand', cat:'obcerstveni', floor:0, name:'Trdelníkárna',           minLevel:4, baseCost:560,  costGrowth:1.2,  max:3, footprint:[1,1], effects:{income:9,satisfaction:1}, desc:'Vonící trdelník čerstvě z pece.', model:{type:'foodStall', color:C.gold, roof:C.woodDk} },
  { id:'paniniStand',   cat:'obcerstveni', floor:1, name:'Bageta & Panini bar',    minLevel:5, baseCost:1400, costGrowth:1.18, max:3, footprint:[1,1], effects:{income:11,satisfaction:1}, desc:'Teplé panini a bagety s výběrem náplní.', model:{type:'foodStall', color:C.brick, roof:C.white} },
  { id:'nachosStand',   cat:'obcerstveni', floor:0, name:'Nachos bar',             minLevel:3, baseCost:420,  costGrowth:1.2,  max:3, footprint:[1,1], effects:{income:8}, desc:'Křupavé nachos se sýrovou omáčkou a salsou.', model:{type:'foodStall', color:C.orange, roof:C.navy} },
  { id:'lemonadeStand', cat:'obcerstveni', floor:0, name:'Točená limonáda',        minLevel:2, baseCost:260,  costGrowth:1.2,  max:4, footprint:[1,1], effects:{income:6,satisfaction:1}, desc:'Osvěžující nápoje na horké letní zápasy.', model:{type:'foodStall', color:C.green, roof:C.gold} },
  { id:'crepeStand',    cat:'obcerstveni', floor:0, name:'Palačinkárna',           minLevel:3, baseCost:380,  costGrowth:1.2,  max:3, footprint:[1,1], effects:{income:8,satisfaction:1}, desc:'Sladké i slané palačinky na počkání.', model:{type:'foodStall', color:C.white, roof:C.red} },
  { id:'utopenciStand', cat:'obcerstveni', floor:0, name:'Klobásy a utopenci',     minLevel:2, baseCost:240,  costGrowth:1.2,  max:4, footprint:[1,1], effects:{income:6}, desc:'Tradiční pivní pochoutky k zápasu.', model:{type:'foodStall', color:C.brick, roof:C.navy} }
];
SHOP_ITEMS.push.apply(SHOP_ITEMS, FOOD_VARIETY_ITEMS);

/* ========================================================================
   3d) DALŠÍ REÁLNÉ POLOŽKY — ruční přírůstek k už rozsáhlému katalogu,
   detaily pro pokročilejší stadiony (zakřivená kobka tabule, vrtulník/
   heliport pro VIP, dronové kamery pro přenos, expresní turnikety,
   noční tržnice v exteriéru...). Recyklují existující MODEL_BUILDERS
   (jiné barvy/rozměry/jména jako u generovaných variant), ale jde o
   skutečné jednotlivé položky s vlastní cenou/efektem/gate, ne kopie.
   ======================================================================== */
var DETAIL_ITEMS = [
  { id:'curvedJumbotron',    cat:'estetika',   floor:0, name:'Zakřivená velkotabule 360°', minLevel:9,  baseCost:24000, costGrowth:1,    max:1, footprint:[2,1], effects:{income:64,satisfaction:10}, desc:'Ohromí fanoušky ze všech tribun najednou — vidět z každého sedadla.', model:{type:'scoreboard', color:C.navy, big:true} },
  { id:'legendsWalkStatues', cat:'estetika',   floor:0, name:'Alej klubových legend',      minLevel:9,  baseCost:2100,  costGrowth:1.16, max:4, footprint:[1,1], effects:{satisfaction:6}, desc:'Sochy největších hráčů klubové historie lemují cestu k tribunám.', model:{type:'statue', color:C.gold} },
  { id:'ledFloodTower',      cat:'estetika',   floor:0, name:'LED reflektorová věž',       minLevel:6,  baseCost:1400,  costGrowth:1.15, max:8, footprint:[1,1], effects:{income:11,satisfaction:2}, desc:'Úsporné a jasnější osvětlení pro televizní přenosy.', model:{type:'floodlight', color:C.darkPanel} },
  { id:'giantClubFlag',      cat:'estetika',   floor:0, name:'Obří klubová vlajka',        minLevel:4,  baseCost:520,   costGrowth:1.15, max:6, footprint:[1,1], effects:{satisfaction:3}, desc:'Vlaje nad celým areálem, vidět už z příjezdové cesty.', model:{type:'flag', color:C.gold} },
  { id:'expressTurnstileGold',cat:'bezpecnost',floor:0, name:'Expresní turniket',          minLevel:10, baseCost:1900,  costGrowth:1.18, max:6, footprint:[1,1], effects:{security:5,capacity:20}, desc:'Rychlejší odbavení pro držitele permanentek — kratší fronty u vstupu.', model:{type:'turnstile', color:C.gold} },
  { id:'broadcastDroneCam',  cat:'bezpecnost', floor:0, name:'Dronová kamera pro přenos',  minLevel:13, baseCost:12500, costGrowth:1,    max:1, footprint:[1,1], effects:{income:40,security:8,satisfaction:4}, desc:'Špičkové letecké záběry pro TV přenos i lepší přehled o dění v areálu.', model:{type:'cctvPole', color:C.navy, tall:true, glow:true} },
  { id:'vipHelipad',         cat:'exterier',   floor:0, name:'VIP heliport',               minLevel:14, baseCost:34000, costGrowth:1,    max:1, footprint:[3,3], effects:{income:110,satisfaction:12}, desc:'Nejbohatší sponzoři a hráči dorazí přímo vrtulníkem.', model:{type:'parkingBay', color:C.gold} },
  { id:'extNightMarket',     cat:'exterier',   floor:0, name:'Noční tržnice před stadionem', minLevel:10, baseCost:5200, costGrowth:1.15, max:3, footprint:[2,1], effects:{income:32,satisfaction:5}, desc:'Stánky s jídlem a suvenýry ožívají hodiny před výkopem.', model:{type:'kiosk', color:C.orange, roof:C.navy} },
  { id:'extPocketForestPark',cat:'exterier',   floor:0, name:'Odpočinkový lesopark',        minLevel:9,  baseCost:1600,  costGrowth:1.12, max:6, footprint:[2,2], effects:{satisfaction:9}, desc:'Kousek vzrostlého lesa upravený na posezení pro rodiny s dětmi.', model:{type:'tree'} },
  { id:'fanZoneBigFountain', cat:'estetika',   floor:1, name:'Velká fontána fanzóny',      minLevel:8,  baseCost:3400,  costGrowth:1,    max:1, footprint:[2,1], effects:{satisfaction:11}, desc:'Centrální vodní prvek komerčního patra, oblíbené místo srazu fanoušků.', model:{type:'fountain', color:C.blue, big:true} },
  { id:'premiumBikeValet',   cat:'exterier',   floor:0, name:'Hlídané kolostavy',          minLevel:9,  baseCost:640,   costGrowth:1.1,  max:6, footprint:[1,1], effects:{security:3,satisfaction:2}, desc:'Střežené parkování kol s kamerovým dohledem.', model:{type:'fence', color:C.green} },
  { id:'clubMuseumWing',     cat:'sluzby',     floor:1, name:'Klubové muzeum',             minLevel:9,  baseCost:8200,  costGrowth:1,    max:1, footprint:[2,2], effects:{income:26,satisfaction:9}, desc:'Trofeje a historie klubu k prohlédnutí i mimo zápasové dny.', model:{type:'kiosk', color:C.navy, roof:C.gold, big:true, museum:true} }
];
SHOP_ITEMS.push.apply(SHOP_ITEMS, DETAIL_ITEMS);

function itemById(id){ for (var i=0;i<SHOP_ITEMS.length;i++) if (SHOP_ITEMS[i].id===id) return SHOP_ITEMS[i]; return null; }
function catById(id){ for (var i=0;i<CATS.length;i++) if (CATS[i].id===id) return CATS[i]; return CATS[0]; }

var STADIUM_NAME_SUGGESTIONS = ['Bažant Aréna', 'Stadion U Bažantnice', 'Bažantí Údolí Arena', 'FC Bažanti Park'];

/* --------------------------------------------------------------------
   4) STAV HRY
   -------------------------------------------------------------------- */

function defaultState(){
  return {
    club: '', title: '', level: 1, xp: 0,
    money: 650, coins: 0, totalEarned: 0, buildingsBuilt: 0, exchangeRate: 1,
    lastSaved: Date.now(), createdAt: Date.now(),
    purchases: {},            // { itemId: totalCount }
    placements: { 0: [] },    // { floorId: [{itemId,gx,gy}] }
    unlockedFloors: [0],
    satisfaction: 55,
    attendanceTotal: 0,
    lastSponsorAt: 0, lastBrigadeAt: 0, subsidyUntil: 0, subsidyEndedAt: 0,
    autoBuild: false, // v37 — auto-build permanently disabled (caused lag/unresponsive UI per user report), forced off below too
    onboarded: false,
    floorMaterial: {},  // { floorId: shopItemId } — vlastní podlaha uvnitř uzavřené arény
    paths: {},          // { floorId: [ {points:[{x,z}...], surface} ] } — ručně nakreslené cesty
    staffWageLevel: {}, // { role: 0..STAFF_WAGE_MAX_LEVEL } — bod 3 zadání, navýšení platu zrychlí práci dané čety
    staffAssign: {},    // { role: { empIdx: placementUid } } — v9 bod 2 zadání, ruční přiřazení zaměstnance ke konkrétní budově
    tutorialCompleted: false, // v10 — interaktivní tutoriál/průvodce byl aspoň jednou dokončen/zavřen
    tutorialBonusGiven: false // v10 — jednorázový startovní XP bonus od manažera (viz startovní úkol pokladna+turniket) už byl udělen
  };
}

var state = null;
var derived = { incomePerHour:0, capacity:80, satTarget:55, clubValue:0, security:0, energyCostPerHour:0 };

function migrateState(d){
  var def = defaultState();
  for (var k in def){ if (d[k] === undefined) d[k] = def[k]; }
  if (!d.purchases) d.purchases = {};
  if (!d.placements) d.placements = { 0: [] };
  for (var fi=0; fi<FLOORS.length; fi++){
    if (!d.placements[FLOORS[fi].id]) d.placements[FLOORS[fi].id] = [];
  }
  if (!d.unlockedFloors || !d.unlockedFloors.length) d.unlockedFloors = [0];
  applyPlotExpansion(d); // bod 3 zadání — přepočítá gridW/gridD podle d.plotExpansion dřív, než se cokoliv umísťuje/kontroluje kolize
  // Staré uložené hry nemají kvalitu/opotřebení jednotlivých staveb ani
  // časové razítko postavení — doplníme rozumné výchozí hodnoty (100 %,
  // "postaveno teď"), ať detail-panel (bod 2) i dopočet příjmu fungují.
  // Zároveň (bod 4 zadání) jednorázově převedeme staré mřížkové gx/gy na
  // spojité světové x/z + rotaci, ať zrušení mřížky nezpůsobí, že staré
  // uložené hry mají stavby "kdesi jinde".
  for (var pfid in d.placements){
    var list = d.placements[pfid] || [];
    var mfloor = floorById(Number(pfid));
    for (var pi=0; pi<list.length; pi++){
      var pl = list[pi];
      if (pl.quality === undefined) pl.quality = 100;
      if (pl.builtAt === undefined) pl.builtAt = d.createdAt || Date.now();
      if (pl.readyAt === undefined) pl.readyAt = 0;
      if (!pl.uid) ensurePlacementUid(pl); // v9 (bod 2 zadání) — stabilní id pro ruční přiřazení personálu
      if (pl.x === undefined || pl.z === undefined){
        var legacyItem = itemById(pl.itemId);
        var legacyFp = (legacyItem && legacyItem.footprint) || [1,1];
        var wp = gridToWorld(mfloor, pl.gx||0, pl.gy||0, legacyFp[0], legacyFp[1]);
        pl.x = wp.x; pl.z = wp.z;
        pl.rot = computeFacingAngle(Number(pfid), pl.gx||0, pl.gy||0, legacyFp[0], legacyFp[1]);
        delete pl.gx; delete pl.gy;
      }
    }
  }
  ensureStarterPlacements(d);
  return d;
}

// Od začátku hry (bod 2 zadání) — vyznačené hliněné parkoviště + jeden
// hlavní vchod s pokladnou, zdarma. Volá se jak pro nové hry (init), tak
// jako doplnění starých uložených her (migrateState) — nezávisle na
// globální proměnné state, protože při migraci ještě nemusí být nastavená.
function ensureStarterPlacements(d){
  var list = d.placements[0];
  var hasParking = false, hasEntrance = false;
  for (var i=0;i<list.length;i++){
    var it = itemById(list[i].itemId);
    if (it && it.model && it.model.type === 'parkingBay') hasParking = true;
    if (it && it.id === 'ticketOffice') hasEntrance = true;
  }
  function localFree(x, z, rot, fw, fd){
    var floor = floorById(0);
    var fx = floorHalfExtents(floor);
    var hw = (fw*BUILDING_SCALE)/2-0.02, hd = (fd*BUILDING_SCALE)/2-0.02;
    var corners = obbCorners(x, z, hw, hd, rot);
    for (var c=0;c<4;c++){
      if (corners[c].x < -fx.hw || corners[c].x > fx.hw || corners[c].z < -fx.hd || corners[c].z > fx.hd) return false;
    }
    var pr = pitchWorldRect(floor);
    var pitchCorners = [ {x:pr.x0,z:pr.z0},{x:pr.x1,z:pr.z0},{x:pr.x1,z:pr.z1},{x:pr.x0,z:pr.z1} ];
    if (satOverlap(corners, pitchCorners)) return false;
    for (var k=0;k<list.length;k++){
      var opl = list[k]; var oit = itemById(opl.itemId);
      if (!oit || !oit.footprint) continue;
      var ohw = (oit.footprint[0]*TILE*BUILDING_SCALE)/2-0.02, ohd = (oit.footprint[1]*TILE*BUILDING_SCALE)/2-0.02;
      var oc = obbCorners(opl.x, opl.z, ohw, ohd, opl.rot||0);
      if (satOverlap(corners, oc)) return false;
    }
    return true;
  }
  var floor0 = floorById(0);
  var fx0 = floorHalfExtents(floor0);
  // Preferovaná pozice může kolidovat s hrací plochou nebo jiným objektem
  // (např. u velkých parkovišť blízko okraje hřiště) — proto vždy zkusíme
  // preferované místo, a když není volné, prohledáme celou podlahu po
  // kroku TILE a vybereme nejbližší volné místo k preferované pozici.
  // Tím je garantováno, že se startovní parkoviště i pokladna vždy postaví.
  function localFindSpot(fw, fd, preferX, preferZ){
    if (localFree(preferX, preferZ, 0, fw, fd)) return { x:preferX, z:preferZ, rot:0 };
    var best = null, bestDist = Infinity;
    for (var z=-fx0.hd+fd/2; z<=fx0.hd-fd/2+0.001; z+=TILE){
      for (var x=-fx0.hw+fw/2; x<=fx0.hw-fw/2+0.001; x+=TILE){
        if (!localFree(x, z, 0, fw, fd)) continue;
        var dx = x-preferX, dz = z-preferZ, dist = dx*dx+dz*dz;
        if (dist < bestDist){ bestDist = dist; best = { x:x, z:z, rot:0 }; }
      }
    }
    return best;
  }
  if (!hasParking){
    var pItem = itemById('parkingLot');
    if (pItem){
      var pfw = pItem.footprint[0]*TILE, pfd = pItem.footprint[1]*TILE;
      var pSpot = localFindSpot(pfw, pfd, -fx0.hw*0.62, fx0.hd*0.7);
      if (pSpot){
        list.push({ itemId:'parkingLot', x:pSpot.x, z:pSpot.z, rot:pSpot.rot, quality:100, builtAt:d.createdAt||Date.now(), readyAt:0 });
        d.purchases.parkingLot = (d.purchases.parkingLot||0) + 1;
      }
    }
  }
  if (!hasEntrance){
    var eItem = itemById('ticketOffice');
    if (eItem){
      var efw = eItem.footprint[0]*TILE, efd = eItem.footprint[1]*TILE;
      var eSpot = localFindSpot(efw, efd, -fx0.hw*0.3, fx0.hd*0.78);
      if (eSpot){
        list.push({ itemId:'ticketOffice', x:eSpot.x, z:eSpot.z, rot:eSpot.rot, quality:100, builtAt:d.createdAt||Date.now(), readyAt:0 });
        d.purchases.ticketOffice = (d.purchases.ticketOffice||0) + 1;
      }
    }
  }
  // v6 update (bod 1+4 zadání) — bez cesty by návštěvníci/personál nemohli
  // nikam dojít (chodí teď výhradně po nakreslených cestách, viz
  // computeWalkRoute). Připravíme jednoduchou výchozí hliněnou cestu z
  // parkoviště k pokladně, ať hra hned od začátku funguje a "lidé mohou
  // proudit dovnitř" přesně jak žádá zadání. Jen jednou, i pro staré uložené
  // hry bez jediné nakreslené cesty.
  if (!d.paths) d.paths = {};
  if (!d.paths[0] || !d.paths[0].length){
    var parkPl = null, gatePl = null;
    for (var si=0; si<list.length; si++){
      var sit = itemById(list[si].itemId);
      if (sit && sit.model && sit.model.type === 'parkingBay' && !parkPl) parkPl = list[si];
      if (sit && sit.id === 'ticketOffice' && !gatePl) gatePl = list[si];
    }
    if (parkPl && gatePl){
      d.paths[0] = [{ points:[ {x:parkPl.x, z:parkPl.z}, {x:gatePl.x, z:gatePl.z} ], surface:'dirt' }];
    }
  }
}

function loadState(){
  try{
    var raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    var d = JSON.parse(raw);
    if (typeof d.money !== 'number') return null;
    return migrateState(d);
  }catch(e){ return null; }
}

function saveState(){
  if (!state) return;
  state.lastSaved = Date.now();
  try{ localStorage.setItem(SAVE_KEY, JSON.stringify(state)); }catch(e){ /* quota / private mode — potichu ignorujeme */ }
  cloudSync();
}

// v24 (databázový sync) — kromě localStorage (rychlé, spolehlivé, offline-first)
// posíláme stav i rodičovské React aplikaci, která ho nenápadně (non-blocking)
// zapíše do Firestore (users/{uid}.stadiumTycoon), stejným vzorem jako zbytek
// hlavní hry (viz src/firebase/non-blocking-updates.tsx). Throttlováno, ať
// autosave (každých 10s) nespamuje databázi zápisem při každém ticku — cloud
// sync jde jen občas (CLOUD_SYNC_MS), plus vždy vynuceně (force=true) při
// skutečně důležitých momentech (schování stránky/zavření/odchod ze stadionu).
var lastCloudSyncAt = 0;
var CLOUD_SYNC_MS = 20000;
function cloudSync(force){
  if (!state) return;
  var now = Date.now();
  if (!force && (now - lastCloudSyncAt) < CLOUD_SYNC_MS) return;
  lastCloudSyncAt = now;
  try{ window.parent.postMessage({ type:'CLOUD_SYNC', payload: state }, '*'); }catch(e){}
}

function floorUnlocked(id){ return state.unlockedFloors.indexOf(id) !== -1; }

/* --------------------------------------------------------------------
   5) EKONOMIKA — odvozené hodnoty, tik, offline výdělek
   -------------------------------------------------------------------- */

function baseIncomeForLevel(level){ return 11 + level * 2.6; }
function baseCapacityForLevel(level){ return 60 + level * 8; }

function recompute(){
  var income = baseIncomeForLevel(state.level);
  var capacity = baseCapacityForLevel(state.level);
  var satTarget = 46;
  var security = 4;
  var built = 0;
  var wcCapacityServed = 0;
  var foodVariety = 0, decorCount = 0;
  // v21 (bod 2 zadání) — logistika: nehmotná úspora energie (noPlacement
  // položky jako LED osvětlení/chytré měření), fyzické kusy (solární
  // panely/baterie) se škálují kvalitou stejně jako income, viz níže.
  var energySave = 0;

  for (var i=0;i<SHOP_ITEMS.length;i++){
    var item = SHOP_ITEMS[i];
    var count = state.purchases[item.id] || 0;
    if (count <= 0) continue;
    built += count;
    var eff = item.effects || {};
    // Příjem z fyzicky umístěných staveb se počítá zvlášť níž (per-placement,
    // podle jejich individuální kvality/opotřebení — viz bod 2). Zde jen
    // příjem z nehmotných vylepšení (noPlacement), která žádnou kvalitu nemají.
    if (eff.income && item.noPlacement) income += eff.income * count;
    if (eff.capacity) capacity += eff.capacity * count;
    if (eff.satisfaction) satTarget += eff.satisfaction * count;
    if (eff.security) security += eff.security * count;
    if (eff.energySave && item.noPlacement) energySave += eff.energySave * count;
    if (item.wcServes) wcCapacityServed += item.wcServes * count;
    if (item.cat === 'obcerstveni') foodVariety += 1;
    if (item.cat === 'estetika') decorCount += count;
  }

  // Příjem z fyzicky umístěných staveb — škálovaný individuální kvalitou
  // (opotřebená stavba vydělává méně, dokud ji hráč neopraví — bod 2).
  // Nová stavba má kvalitu 100 %, takže vydělává stejně jako dřív (žádná
  // regrese v ekonomice pro čerstvě postavené/staré uložené hry).
  for (var pfid in state.placements){
    var plist = state.placements[pfid] || [];
    for (var pj=0; pj<plist.length; pj++){
      var pl = plist[pj];
      var pitem = itemById(pl.itemId);
      if (!pitem || !pitem.effects) continue;
      var q = (pl.quality===undefined) ? 100 : pl.quality;
      var qf = 0.45 + (Math.max(0,Math.min(100,q))/100) * 0.55;
      if (pitem.effects.income) income += pitem.effects.income * qf;
      // v21 (bod 2 zadání) — fyzické solární panely/baterie vydělávají/šetří
      // míň, dokud jsou opotřebené (stejná logika jako u income výš).
      if (pitem.effects.energySave) energySave += pitem.effects.energySave * qf;
      // v24 (bod 6 zadání) — vylepšení konkrétní postavené stavby (parkoviště
      // s víc fyzickými místy, pokladny/turnikety s vyšší propustností,
      // šatny s lepším vybavením…) přidávají bonus NAVÍC k základu položky.
      var upDef = getUpgradeDef(pitem);
      var upLvl = upgradeLevel(pl);
      if (upDef && upLvl > 0){
        if (upDef.capacityAdd) capacity += upDef.capacityAdd * upLvl;
        if (upDef.incomeAdd) income += upDef.incomeAdd * upLvl * qf;
        if (upDef.satisfactionAdd) satTarget += upDef.satisfactionAdd * upLvl;
      }
    }
  }

  // v21 (bod 2 zadání) — základní spotřeba energie roste s velikostí a
  // vybaveností stadionu (víc staveb/kapacita = víc osvětlení, chlazení,
  // techniky…) a solární panely/LED/baterie ji REÁLNĚ snižují — ale
  // nikdy ne na nulu (areál pořád potřebuje síť, hlavně večer/v noci).
  var baseEnergyCost = 16 + built*0.85 + capacity*0.045;
  derived.energyCostPerHour = Math.round(Math.max(baseEnergyCost*0.15, baseEnergyCost - energySave) * 10) / 10;

  // Spokojenost: dostatek obchodů (variety), dostatek záchodů vůči kapacitě, zeleň/dekorace.
  satTarget += Math.min(12, foodVariety * 1.6);
  var wcRatio = capacity > 0 ? Math.min(1, wcCapacityServed / capacity) : 1;
  satTarget += wcRatio * 14;
  satTarget += Math.min(10, decorCount * 0.6);
  satTarget = Math.max(5, Math.min(100, satTarget));

  // Bezpečnost: normalizovaná na 0-100 vůči velikosti stadionu.
  var requiredSecurity = 20 + capacity * 0.16;
  var securityPct = Math.max(0, Math.min(100, Math.round(100 * security / requiredSecurity)));

  // Spokojenost fanoušků ovlivňuje efektivitu příjmu (0.55x až 1.35x).
  var satMultiplier = 0.72 + (state.satisfaction / 100) * 0.62;
  var effectiveIncome = income * satMultiplier;

  if (state.subsidyUntil && state.subsidyUntil > Date.now()) effectiveIncome *= 1.5;
  // Dřív -15 % v mínusu (klub v dluhu tím padal do spirály, ze které se
  // nedokázal vykopat) — na výslovnou žádost jen symbolický postih.
  if (state.money < 0) effectiveIncome *= 0.97;

  state.buildingsBuilt = built;
  derived.incomePerHour = Math.max(0, Math.round(effectiveIncome));
  derived.capacity = Math.round(capacity);
  derived.satTarget = satTarget;
  derived.security = securityPct;
  derived.clubValue = Math.round(
    Math.max(0, state.money) + state.totalEarned * 0.08 + built * 180 + state.level * 650 + derived.capacity * 4
  );
}

var WEAR_PCT_PER_HOUR = 0.55; // rychlost opotřebení — plná oprava trvá ~180h nečinnosti
var WEAR_FLOOR = 12; // stavba nikdy neklesne pod 12 % kvality (pořád vidět, pořád trochu vydělává)
function applyWear(dtHours){
  if (dtHours <= 0) return;
  // Najatý Personál — Uklízeč (CATS 'personal') průběžně opravuje/čistí
  // stavby automaticky, aniž by hráč musel cokoliv ručně opravovat (viz
  // openObjectPanel/repairPlacement) — proto se opotřebení zpomaluje/otáčí
  // podle počtu najatých uklízečů (a zdvojnásobí se "Školením úklidové
  // čety", pokud ho hráč koupil).
  var cleanRegen = staffCounts().clean * 0.85;
  for (var fid in state.placements){
    var list = state.placements[fid] || [];
    for (var i=0;i<list.length;i++){
      var pl = list[i];
      if (pl.quality === undefined) pl.quality = 100;
      pl.quality = Math.max(WEAR_FLOOR, Math.min(100, pl.quality - WEAR_PCT_PER_HOUR*dtHours + cleanRegen*dtHours));
    }
  }
}

var lastTick = Date.now();
function economyTick(now){
  var dtMs = now - lastTick;
  if (dtMs <= 0){ lastTick = now; return; }
  lastTick = now;
  var dtHours = dtMs / 3600000;

  var earn = derived.incomePerHour * dtHours;
  state.money += earn;
  state.totalEarned += earn;

  // v7 (bod 3 zadání) — navýšený plat personálu stojí navrch, jen když ho
  // hráč aktivně zvýšil (viz staffWageExtraCostPerHour) — základní plat je
  // v žoldě beze změny jako dosud.
  var wageCost = staffWageExtraCostPerHour() * dtHours;
  if (wageCost > 0) state.money -= wageCost;
  // v21 (bod 2 zadání) — provozní náklady na energii, snížené solárními
  // panely/LED/baterií (viz derived.energyCostPerHour v recompute()).
  var energyCost = derived.energyCostPerHour * dtHours;
  if (energyCost > 0) state.money -= energyCost;
  state.attendanceTotal += derived.capacity * (state.satisfaction/100) * dtHours * 0.12;

  var lerp = Math.min(1, dtHours * 0.6);
  state.satisfaction += (derived.satTarget - state.satisfaction) * lerp;
  state.satisfaction = Math.max(0, Math.min(100, state.satisfaction));

  applyWear(dtHours);

  if (state.subsidyUntil && state.subsidyUntil <= now && !state.subsidyEndedAt) state.subsidyEndedAt = now;
}

function applyOfflineEarnings(){
  if (!state.lastSaved) return null;
  var now = Date.now();
  var offMs = now - state.lastSaved;
  if (offMs < OFFLINE_MIN_MS) return null;
  var capped = Math.min(offMs, OFFLINE_CAP_MS);
  recompute();
  var hours = capped / 3600000;
  var earned = Math.round(derived.incomePerHour * hours);
  if (earned > 0){ state.money += earned; state.totalEarned += earned; }
  var offlineWageCost = Math.round(staffWageExtraCostPerHour() * hours);
  if (offlineWageCost > 0) state.money -= offlineWageCost;
  var offlineEnergyCost = Math.round(derived.energyCostPerHour * hours);
  if (offlineEnergyCost > 0) state.money -= offlineEnergyCost;
  state.attendanceTotal += derived.capacity * (state.satisfaction/100) * hours * 0.12;
  applyWear(hours);
  lastTick = now;
  return { ms: capped, euros: earned };
}

/* --------------------------------------------------------------------
   6) LEVEL / XP
   -------------------------------------------------------------------- */

var lastLevelRewardMoney = 0; // pro toast (viz showLevelToast) — jen poslední dosažený level v dávce
function addXP(amount){
  state.xp += amount;
  var leveledUp = false;
  var xpStartLevel = state.level; // v11 — pro manažerské okno při postupu na level (viz queueManagerLevelUpPopup)
  var xpTotalReward = 0;
  var xpUnlocksAgg = [];
  while (state.xp >= xpToNext(state.level)){
    state.xp -= xpToNext(state.level);
    state.level += 1;
    leveledUp = true;
    // Stadium Pass — peněžní odměna za dosažený level, připsaná automaticky
    // (viz levelRewardMoney/levelRewardInfo, časová osa v #passPanel).
    var info = levelRewardInfo(state.level);
    state.money += info.money;
    state.totalEarned += info.money;
    lastLevelRewardMoney = info.money;
    xpTotalReward += info.money;
    xpUnlocksAgg = xpUnlocksAgg.concat(info.unlocks);
  }
  if (leveledUp){
    autoUnlockFloors();
    showLevelToast();
    recompute();
    renderAll();
    rebuildFloorUI();
    // v11 — manažer Marek se ozve i mimo tutoriál, kdykoliv hráč postoupí na
    // vyšší level (ne jen během vedeného průvodce), viz sekce 22.
    queueManagerLevelUpPopup(xpStartLevel, state.level, xpTotalReward, xpUnlocksAgg);
  }
  return leveledUp;
}

/* --------------------------------------------------------------------
   7) NÁKUPY / UMÍSŤOVÁNÍ STAVEB
   -------------------------------------------------------------------- */

function itemCost(item){
  var count = state.purchases[item.id] || 0;
  return Math.round(item.baseCost * Math.pow(item.costGrowth, count));
}
function itemOwned(item){ return state.purchases[item.id] || 0; }
function itemMaxed(item){ return item.max !== null && itemOwned(item) >= item.max; }
// `requires`: volitelné id jiné položky v katalogu, kterou musí hráč
// vlastnit dřív, než se tahle odemkne (řetězec navazujících vylepšení —
// viz ENCLOSURE_ITEMS, zakrytí arény).
function itemLocked(item){
  return state.level < item.minLevel
    || (item.floor && !floorUnlocked(item.floor))
    || (item.requires && !(state.purchases[item.requires] > 0));
}
function canAffordCost(cost){
  var newBalance = state.money - cost;
  return newBalance >= 0 || newBalance >= -debtLimit(state.level);
}

// Zaplatí a připočte vlastnictví (bez fyzického umístění) — voláno po potvrzení placementu
// nebo rovnou pro noPlacement položky.
function chargeAndOwn(item){
  var cost = itemCost(item);
  if (!canAffordCost(cost)){ AudioSys.playSfx('deny'); hapticBridge('light'); return false; }
  state.money -= cost;
  state.purchases[item.id] = (state.purchases[item.id] || 0) + 1;
  addXP(Math.max(8, Math.round(cost / 25)));
  recompute();
  saveState();
  AudioSys.playSfx('cash'); hapticBridge('medium');
  return true;
}

function placeBuilding(item, floorId, x, z, rot, roomSlotId){
  state.placements[floorId].push({ itemId:item.id, x:x, z:z, rot:(rot||0), quality:100, builtAt:Date.now(), readyAt:constructionReadyAt(item), roomSlotId: roomSlotId || null });
}

function removePlacementsForRebuild(){ /* no-op placeholder for future edit/remove UI */ }

/* --------------------------------------------------------------------
   8) ODEMYKÁNÍ PATER
   -------------------------------------------------------------------- */

function autoUnlockFloors(){
  var any = false;
  for (var i=0;i<FLOORS.length;i++){
    var f = FLOORS[i];
    if (f.auto && state.level >= f.unlockLevel && !floorUnlocked(f.id)){
      state.unlockedFloors.push(f.id);
      if (!state.placements[f.id]) state.placements[f.id] = [];
      any = true;
    }
  }
  return any;
}

function unlockFloor(floorId){
  var f = floorById(floorId);
  if (f.auto) return false; // auto-unlock patra (Exteriér) se neplatí — viz autoUnlockFloors()
  if (floorUnlocked(floorId)) return false;
  if (state.level < f.unlockLevel) return false;
  if (!canAffordCost(f.unlockCost)) return false;
  state.money -= f.unlockCost;
  state.unlockedFloors.push(floorId);
  if (!state.placements[floorId]) state.placements[floorId] = [];
  addXP(40 + f.unlockLevel * 6);
  recompute();
  saveState();
  return true;
}

/* --------------------------------------------------------------------
   9) DLUH / ZOTAVENÍ
   -------------------------------------------------------------------- */

var SPONSOR_COOLDOWN = 1000*60*60*2.5;
var BRIGADE_COOLDOWN = 1000*60*8;
var SUBSIDY_COOLDOWN_AFTER_END = 1000*60*60*24;

function sponsorAmount(){ return Math.round(900 + state.level * 420); }
function brigadeAmount(){ return Math.round(170 + state.level * 65); }
function canSponsor(){ return Date.now() - state.lastSponsorAt >= SPONSOR_COOLDOWN; }
function canBrigade(){ return Date.now() - state.lastBrigadeAt >= BRIGADE_COOLDOWN; }
function canSubsidy(){
  if (state.subsidyUntil && state.subsidyUntil > Date.now()) return false;
  if (state.subsidyEndedAt && Date.now() - state.subsidyEndedAt < SUBSIDY_COOLDOWN_AFTER_END) return false;
  return state.money < 0 && Math.abs(state.money) > state.level * 260;
}
function doSponsor(){ if (!canSponsor()) return; state.money += sponsorAmount(); state.lastSponsorAt = Date.now(); saveState(); recompute(); renderAll(); }
function doBrigade(){ if (!canBrigade()) return; state.money += brigadeAmount(); state.lastBrigadeAt = Date.now(); saveState(); recompute(); renderAll(); }
function doSubsidy(){ if (!canSubsidy()) return; state.subsidyUntil = Date.now() + 1000*60*60*2; state.subsidyEndedAt = 0; saveState(); recompute(); renderAll(); }

/* --------------------------------------------------------------------
   9b) KVALITA STAVEB — opotřebení, oprava, prodej
   Každá umístěná stavba (state.placements[floorId][i]) má vlastní
   quality (0-100, klesá časem přes applyWear). Detail-panel po klepnutí
   na stavbu (viz onPointerUp/handleStageTap) umožní opravu nebo prodej.
   -------------------------------------------------------------------- */
function getPlacement(floorId, idx){
  var list = state.placements[floorId] || [];
  return list[idx] || null;
}
function placementQuality(pl){ return pl && pl.quality!==undefined ? pl.quality : 100; }
function placementIncome(item, pl){
  if (!item || !item.effects || !item.effects.income) return 0;
  var qf = 0.45 + (Math.max(0,Math.min(100,placementQuality(pl)))/100) * 0.55;
  return item.effects.income * qf;
}
function conditionInfo(q){
  if (q >= 85) return { text:'Vynikající stav', cls:'accent' };
  if (q >= 60) return { text:'Dobrý stav', cls:'' };
  if (q >= 35) return { text:'Opotřebené', cls:'gold' };
  return { text:'Zchátralé', cls:'danger' };
}
function repairCost(item, pl){
  var missing = 100 - placementQuality(pl);
  if (missing <= 0.5) return 0;
  return Math.max(12, Math.round(item.baseCost * 0.32 * (missing/100)));
}
function sellValue(item, pl){
  return Math.max(6, Math.round(item.baseCost * 0.45 * (placementQuality(pl)/100)));
}
function repairPlacement(floorId, idx){
  var pl = getPlacement(floorId, idx);
  if (!pl) return false;
  var item = itemById(pl.itemId);
  if (!item) return false;
  var cost = repairCost(item, pl);
  if (cost <= 0) return false;
  if (!canAffordCost(cost)) return false;
  state.money -= cost;
  pl.quality = 100;
  recompute(); saveState();
  AudioSys.playSfx('repair'); hapticBridge('light');
  return true;
}
function sellPlacement(floorId, idx){
  var list = state.placements[floorId] || [];
  var pl = list[idx];
  if (!pl) return false;
  var item = itemById(pl.itemId);
  if (!item) return false;
  var value = sellValue(item, pl);
  state.money += value;
  list.splice(idx, 1);
  state.purchases[item.id] = Math.max(0, (state.purchases[item.id]||0) - 1);
  recompute(); saveState();
  AudioSys.playSfx('sell'); hapticBridge('light');
  if (floorId === activeFloorId) rebuildBuildings();
  return true;
}

/* --------------------------------------------------------------------
   9b-2) VYLEPŠOVÁNÍ POSTAVENÝCH OBJEKTŮ (v24, bod 6 zadání)
   Vybrané typy staveb (parkoviště, pokladny/turnikety, šatny…) lze
   vylepšit přímo z detail-panelu po klepnutí na ně. Každá úroveň stojí
   víc a přidá fyzický/ekonomický bonus NAD rámec základních effects
   položky ze SHOP_ITEMS — u parkovišť navíc přímo přibudou další reálná
   parkovací místa (viz parkingLotSlotWorldPoints), protože auta mají
   fyzické kolize a místa nejsou neomezená.
   -------------------------------------------------------------------- */
var UPGRADE_DEFS = {
  parkingLot:          { max:3, stepCost:150,  capacityAdd:6,  slotsAdd:2, label:'Kapacita parkoviště' },
  extParkingRow:       { max:3, stepCost:950,   capacityAdd:8,  slotsAdd:2, label:'Kapacita parkoviště' },
  extParkingPremium:   { max:2, stepCost:2800,  capacityAdd:12, slotsAdd:2, label:'Kapacita parkoviště' },
  parkingGarage:       { max:3, stepCost:6200,  capacityAdd:20, label:'Kapacita parkovacího domu' },
  ticketOffice:        { max:3, stepCost:270,   capacityAdd:14, label:'Propustnost pokladny' },
  turnstile:           { max:3, stepCost:230,   capacityAdd:10, label:'Propustnost turniketu' },
  expressTurnstileGold:{ max:2, stepCost:950,   capacityAdd:12, label:'Propustnost turniketu' },
  securityScannerGate: { max:2, stepCost:1600,  capacityAdd:8, satisfactionAdd:1, label:'Propustnost kontroly' },
  lockerRoom:          { max:2, stepCost:430,   incomeAdd:3, satisfactionAdd:2, label:'Vybavení šaten' },
  staffLockerRoom:     { max:2, stepCost:1900,  incomeAdd:4, satisfactionAdd:2, label:'Vybavení šaten' },
  modLockers:          { max:2, stepCost:3300,  incomeAdd:6, satisfactionAdd:3, label:'Vybavení šaten' }
};
function getUpgradeDef(item){ return (item && UPGRADE_DEFS[item.id]) || null; }
function upgradeLevel(pl){ return (pl && pl.upgradeLevel) || 0; }
function upgradeCost(item, pl){
  var def = getUpgradeDef(item); if (!def) return 0;
  var lvl = upgradeLevel(pl);
  if (lvl >= def.max) return 0;
  return Math.round(def.stepCost * (1 + lvl*0.7));
}
function upgradePlacement(floorId, idx){
  var pl = getPlacement(floorId, idx);
  if (!pl) return false;
  var item = itemById(pl.itemId);
  var def = getUpgradeDef(item);
  if (!def) return false;
  var lvl = upgradeLevel(pl);
  if (lvl >= def.max) return false;
  var cost = upgradeCost(item, pl);
  if (!canAffordCost(cost)) return false;
  state.money -= cost;
  pl.upgradeLevel = lvl + 1;
  addXP(Math.max(6, Math.round(cost / 30)));
  recompute(); saveState();
  AudioSys.playSfx('cash'); hapticBridge('medium');
  if (floorId === activeFloorId) rebuildBuildings(); // přepočte i fyzické parkovací sloty
  return true;
}

/* --------------------------------------------------------------------
   9c) ČASOVĚ OMEZENÉ ZÁCHRANNÉ NABÍDKY (Sponzor/Brigáda/Dotace)
   Dokud je klub v mínusu, hra náhodně (s prodlevou) nabídne JEDNU z
   dostupných záchranných akcí na omezený čas — hráč musí kliknout, než
   vyprší, jinak nabídka zmizí a čeká se na další pokus. Žádná trvale
   zobrazená lišta s tlačítky.
   -------------------------------------------------------------------- */
function randRange(min, max){ return min + Math.random()*(max-min); }

var DEBT_TYPES = [
  { key:'sponsor', icon:'briefcase', label:'Sponzorská smlouva', canFn:canSponsor, amountFn:sponsorAmount, doFn:doSponsor },
  { key:'brigade', icon:'wrench',    label:'Nouzová brigáda',    canFn:canBrigade, amountFn:brigadeAmount, doFn:doBrigade },
  { key:'subsidy', icon:'bank',      label:'Žádost o dotaci',    canFn:canSubsidy, amountFn:null,          doFn:doSubsidy }
];
function debtTypeDef(key){ for (var i=0;i<DEBT_TYPES.length;i++) if (DEBT_TYPES[i].key===key) return DEBT_TYPES[i]; return null; }
function availableDebtTypes(){
  var out = [];
  for (var i=0;i<DEBT_TYPES.length;i++){ if (DEBT_TYPES[i].canFn()) out.push(DEBT_TYPES[i]); }
  return out;
}

var DEBT_CHALLENGE_MIN_MS = 12000, DEBT_CHALLENGE_MAX_MS = 19000; // jak dlouho nabídka visí (prodlouženo, ať se hráč stihne rozkoukat)
var DEBT_ROLL_CHANCE = 0.62;          // šance na spawn při každém "hodu" (dřív 0.45 — dluh se řeší rychleji)
var DEBT_ROLL_RETRY_MIN = 2200, DEBT_ROLL_RETRY_MAX = 4500;   // když hod neuspěje / nic není k dispozici
var DEBT_COOLDOWN_AFTER_MIN = 8000, DEBT_COOLDOWN_AFTER_MAX = 16000; // po vypršení/použití, než se zkusí znovu

var debtChallenge = null;      // { type, expiresAt, duration }
var debtNextRollAt = 0;
var debtCheckTimer = 0;

function scheduleNextDebtRoll(now, min, max){ debtNextRollAt = now + randRange(min, max); }

function debtChallengeTick(now){
  if (!state || state.money >= 0){
    if (debtChallenge){ debtChallenge = null; renderDebtBanner(); }
    debtNextRollAt = 0;
    return;
  }
  if (debtChallenge){
    if (now >= debtChallenge.expiresAt){
      debtChallenge = null;
      scheduleNextDebtRoll(now, DEBT_COOLDOWN_AFTER_MIN, DEBT_COOLDOWN_AFTER_MAX);
      renderDebtBanner();
    }
    return;
  }
  if (now < debtNextRollAt) return;
  var avail = availableDebtTypes();
  if (!avail.length){ scheduleNextDebtRoll(now, DEBT_ROLL_RETRY_MIN, DEBT_ROLL_RETRY_MAX); return; }
  if (Math.random() > DEBT_ROLL_CHANCE){ scheduleNextDebtRoll(now, DEBT_ROLL_RETRY_MIN, DEBT_ROLL_RETRY_MAX); return; }
  var pick = avail[Math.floor(Math.random()*avail.length)];
  var duration = randRange(DEBT_CHALLENGE_MIN_MS, DEBT_CHALLENGE_MAX_MS);
  debtChallenge = { type: pick.key, expiresAt: now + duration, duration: duration };
  renderDebtBanner();
}

function claimDebtChallenge(){
  if (!debtChallenge) return;
  var def = debtTypeDef(debtChallenge.type);
  if (def && def.canFn()) def.doFn();
  debtChallenge = null;
  scheduleNextDebtRoll(Date.now(), DEBT_COOLDOWN_AFTER_MIN, DEBT_COOLDOWN_AFTER_MAX);
  renderDebtBanner();
}

function renderDebtBanner(){
  var banner = document.getElementById('debtBanner');
  if (!banner) return;
  if (!debtChallenge){ banner.classList.remove('show'); return; }
  var def = debtTypeDef(debtChallenge.type);
  if (!def || !def.canFn()){ debtChallenge = null; banner.classList.remove('show'); return; }
  banner.classList.add('show');
  document.getElementById('debtChallengeIcon').innerHTML = svgIcon(def.icon, 15);
  document.getElementById('debtChallengeText').textContent = def.label;
  var amtEl = document.getElementById('debtChallengeAmt');
  amtEl.textContent = def.amountFn ? ('+' + fmtMoney(def.amountFn())) : '+50 % příjmu / 2h';
  var fill = document.getElementById('debtTimerFill');
  if (fill){
    fill.style.transition = 'none';
    fill.style.width = '100%';
    void fill.offsetWidth; // vynutit reflow, ať se nová animace spustí od 100 %
    fill.style.transition = 'width ' + Math.round(debtChallenge.duration) + 'ms linear';
    fill.style.width = '0%';
  }
}

/* --------------------------------------------------------------------
   10) THREE.JS SCÉNA — nastavení, materiály, osvětlení
   -------------------------------------------------------------------- */

var canvas = document.getElementById('stage');
// v38 — vykon na mobilu: retina telefon uz vykresluje canvas ve 2x-3x
// rozliseni sam o sobe (devicePixelRatio), antialias navrch pak zdvojuje
// fill-rate naklady presne tam, kde je GPU nejslabsi. Na mobilu/dotykovem
// zarizeni antialias vypnout a pixelRatio omezit niz (1.5 misto 2) —
// na desktopu beze zmeny (antialias:true, cap 2).
var IS_MOBILE_DEVICE = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent) || (window.matchMedia && window.matchMedia('(pointer:coarse)').matches);
var renderer = new THREE.WebGLRenderer({ canvas:canvas, antialias:!IS_MOBILE_DEVICE, alpha:false, powerPreference:'high-performance' });
renderer.setPixelRatio(Math.min(IS_MOBILE_DEVICE ? 1.5 : 2, window.devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;

var scene = new THREE.Scene();
var camera = new THREE.OrthographicCamera(-10,10,10,-10,0.1,300);
// v21 (bod 4 zadání) — "přestaň držet hru v jediném fixním izometrickém
// úhlu, přidej otáčení scény/kamery": camDir dřív byl pevný konstantní
// vektor, teď se dopočítává z camYaw (azimut kolem svislé Y osy), sklon
// (elevace) zůstává STEJNÝ jako původní pevný pohled — jen se dá otáčet
// dokola, ne naklápět. CAM_ELEV_Y/CAM_HORIZ_R/CAM_BASE_AZIMUTH jsou
// rozložené souřadnice původního (0.85, 1.3, 0.95) vektoru, takže
// camYaw=0 dává BYTE přesně stejný výchozí pohled jako dřív.
var CAM_ELEV_Y = 1.3;
var CAM_HORIZ_R = Math.hypot(0.85, 0.95);
var CAM_BASE_AZIMUTH = Math.atan2(0.95, 0.85);
var camYaw = 0;
function computeCamDir(yaw){
  var ang = CAM_BASE_AZIMUTH + yaw;
  return new THREE.Vector3(CAM_HORIZ_R*Math.cos(ang), CAM_ELEV_Y, CAM_HORIZ_R*Math.sin(ang)).normalize();
}
var camDir = computeCamDir(camYaw);
var camDistance = 34;
var camTarget = new THREE.Vector3(0,0,0);
var camZoom = 0.6; // v16 (bod 5 zadání) — základ přiblížen (dřív 1, moc oddálené), menší = víc přiblíženo
var CAM_ZOOM_MIN = 0.2, CAM_ZOOM_MAX = 1.9; // v16 — max oddálení sníženo (dřív 2.6), ať hráč nejde tak daleko od detailu
// v21 (bod 4 zadání) — animovaná (ne trhavá) otočka o krok po klepnutí na
// tlačítko rotace (viz rotateCameraStep/loop). Gesto dvěma prsty (viz
// onPointerMove 'pinch') mění camYaw přímo, beze zbytku animace.
var camYawAnim = null; // { from, to, t0, dur }
function rotateCameraStep(deltaRad){
  var from = camYawAnim ? camYawAnim.to : camYaw;
  camYawAnim = { from: camYaw, to: from + deltaRad, t0: performance.now(), dur: 260 };
}
function tickCameraYawAnim(now){
  if (!camYawAnim) return false;
  var t = Math.min(1, (now - camYawAnim.t0) / camYawAnim.dur);
  var ease = 1 - Math.pow(1-t, 3);
  camYaw = camYawAnim.from + (camYawAnim.to - camYawAnim.from) * ease;
  if (t >= 1){ camYaw = camYawAnim.to; camYawAnim = null; }
  return true;
}

var hemi = new THREE.HemisphereLight(0xffffff, 0x33422b, 0.85);
scene.add(hemi);
var sun = new THREE.DirectionalLight(0xffffff, 1.15);
sun.position.set(20, 34, 14);
scene.add(sun);
var fill = new THREE.DirectionalLight(0xaecbff, 0.35);
fill.position.set(-16, 10, -10);
scene.add(fill);

var matCache = {};
function mat(color, opts){
  opts = opts || {};
  var key = color + '|' + (opts.emissive||0) + '|' + (opts.opacity!==undefined?opts.opacity:1) + '|' + (opts.transparent?1:0);
  if (matCache[key]) return matCache[key];
  var m = new THREE.MeshLambertMaterial({
    color: color, flatShading: true,
    emissive: opts.emissive || 0x000000,
    transparent: !!opts.transparent, opacity: opts.opacity!==undefined?opts.opacity:1
  });
  matCache[key] = m;
  return m;
}
function box(w,h,d,color,opts){
  var g = new THREE.BoxGeometry(w,h,d);
  var m = new THREE.Mesh(g, mat(color, opts));
  m.position.y = h/2;
  return m;
}
function cyl(rt,rb,h,color,opts,segs){
  var g = new THREE.CylinderGeometry(rt,rb,h, segs||8);
  var m = new THREE.Mesh(g, mat(color, opts));
  m.position.y = h/2;
  return m;
}

/* --------------------------------------------------------------------
   11) ZEM / GRID TEXTURA (canvas -> CanvasTexture)
   -------------------------------------------------------------------- */

var PX_PER_CELL = 56;

function buildGroundTexture(floor, tier){
  // v19 (bod 4 zadani) - novy venkovni stavebni prstenec (EXT_BUILD_RING,
  // viz floorHalfExtents) potrebuje i SKUTECNOU podlahovou plochu (ne jen
  // rozsirenou kolizni hranici) - jinak raycastGround (viz nize, testuje
  // jen groundMesh) nikdy nenajde prusecik za puvodnim okrajem a hrac tam
  // fyzicky nemuze nic umistit, i kdyz kolize uz stavbu povolovaly (v18).
  var ringPx = (floor.id === 0) ? EXT_BUILD_RING * (PX_PER_CELL/TILE) : 0;
  var ox = ringPx, oy = ringPx;
  var w = floor.gridW * PX_PER_CELL + ringPx*2, h = floor.gridD * PX_PER_CELL + ringPx*2;
  var cnv = document.createElement('canvas');
  cnv.width = w; cnv.height = h;
  var g = cnv.getContext('2d');
  if (ringPx > 0){
    g.fillStyle = intToHex(shadeInt(tier.ground, tier.night?-6:14));
    g.fillRect(0, 0, w, h);
  }

  var floorColors = {
    // v12 (bod 1 zadani) — "uzavreny komplex" ma uvnitr profesionalni
    // dlazbu (teraco), ne travu — trava zustava jen doslova pod hristem
    // (viz isPitch vetev nize, ta se timhle nemeni). tier.ground (grass
    // hex) uz tu neni pouzity vubec, jen pro venkovni teren mimo komplex
    // (buildSurroundings ringColor), ktery timhle patchem neni dotcen.
    ground: tier.night ? { base:'#3a3d45', alt:'#31343b' } : { base:'#e6e9ee', alt:'#d7dbe2' },
    commercial: { base:'#3a3226', alt:'#453c2d' },
    vip: { base:'#1c1c26', alt:'#242430' },
    roof: { base:'#5a6472', alt:'#66707e' },
    exterior: { base:'#3a3d42', alt:'#40434a' }
  };
  var fc = floorColors[floor.key] || floorColors.ground;
  // Vlastní podlaha zvolená hráčem (bod 7 zadání) — přepíše výchozí barvy
  // patra, pitch buňky (viz isPitchCell) zůstávají zelené vždy.
  var matSelId = (typeof state !== 'undefined' && state && state.floorMaterial) ? state.floorMaterial[floor.id] : null;
  var matItem = matSelId ? itemById(matSelId) : null;
  if (matItem && matItem.floorMat) fc = matItem.floorMat;

  // základní dlaždice
  for (var gy=0; gy<floor.gridD; gy++){
    for (var gx=0; gx<floor.gridW; gx++){
      var isPitch = isPitchCell(floor.id, gx, gy);
      var col = isPitch ? (( (gx+gy)%2===0 ) ? '#4fae6e' : '#469f63') : ( (gx+gy)%2===0 ? fc.base : fc.alt );
      g.fillStyle = col;
      g.fillRect(ox+gx*PX_PER_CELL, oy+gy*PX_PER_CELL, PX_PER_CELL, PX_PER_CELL);
    }
  }
  // grid linky
  g.strokeStyle = 'rgba(0,0,0,0.10)';
  g.lineWidth = 1;
  for (var lx=0; lx<=floor.gridW; lx++){ g.beginPath(); g.moveTo(ox+lx*PX_PER_CELL,oy); g.lineTo(ox+lx*PX_PER_CELL,oy+floor.gridD*PX_PER_CELL); g.stroke(); }
  for (var ly=0; ly<=floor.gridD; ly++){ g.beginPath(); g.moveTo(ox,oy+ly*PX_PER_CELL); g.lineTo(ox+floor.gridW*PX_PER_CELL,oy+ly*PX_PER_CELL); g.stroke(); }

  // Exteriér — asfaltová plocha s okrajovou vozovkou (přerušovaná čára) a
  // chodníkem, aby okolí stadionu nevypadalo jako obyčejná dlažba.
  if (floor.key === 'exterior'){
    var pad = PX_PER_CELL*0.9;
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.setLineDash([16,14]);
    g.strokeRect(pad, pad, w-pad*2, h-pad*2);
    g.setLineDash([]);
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2;
    g.strokeRect(PX_PER_CELL*0.4, PX_PER_CELL*0.4, w-PX_PER_CELL*0.8, h-PX_PER_CELL*0.8);
  }

  // hřiště — čárování
  if (floor.pitch){
    var _pr = pitchRectCells();
    var px0 = ox+_pr.x0*PX_PER_CELL, py0 = oy+_pr.y0*PX_PER_CELL;
    var px1 = ox+(_pr.x1+1)*PX_PER_CELL, py1 = oy+(_pr.y1+1)*PX_PER_CELL;
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 3;
    g.strokeRect(px0+6, py0+6, (px1-px0)-12, (py1-py0)-12);
    var cx = (px0+px1)/2, cy = (py0+py1)/2;
    g.beginPath(); g.arc(cx,cy, (px1-px0)*0.16, 0, Math.PI*2); g.stroke();
    g.beginPath(); g.moveTo(cx, py0+6); g.lineTo(cx, py1-6); g.stroke();
    var goalW = (px1-px0)*0.32, goalH = 20;
    g.strokeRect(cx-goalW/2, py0+6, goalW, goalH);
    g.strokeRect(cx-goalW/2, py1-6-goalH, goalW, goalH);
  }

  var tex = new THREE.CanvasTexture(cnv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function shadeHex(hex, amt){
  var c = hex.replace('#','');
  var num = parseInt(c,16);
  var r = Math.max(0,Math.min(255,((num>>16)&255)+amt));
  var gC = Math.max(0,Math.min(255,((num>>8)&255)+amt));
  var b = Math.max(0,Math.min(255,(num&255)+amt));
  return '#' + ((1<<24)+(r<<16)+(gC<<8)+b).toString(16).slice(1);
}

/* --------------------------------------------------------------------
   13) PROCEDURÁLNÍ 3D MODELY BUDOV
   Každý builder vrací { group: THREE.Group, topY: number }.
   fw/fd = rozměr footprintu ve world jednotkách (šířka X, hloubka Z).
   -------------------------------------------------------------------- */

var FAN_COLORS = [0xffd35a, 0x39ff8c, 0xff5a5a, 0xf2f4f8, 0x37b6ff, 0xffb3d1, 0x8a4fd9];
// v6 (bod 2 zadání) — o něco větší a detailnější postavička (nohy, paže,
// trup, hlava) místo dřívějšího jednoduchého "trup + hlava" kvádříku, ať
// jsou lidé lépe vidět a působí přirozeněji. Stejná signatura (x,y,z,seed)
// a stejná konvence "základna modelu na y≈0" — všechna volající místa
// (seatRow, visitor sim) fungují beze změny.
function fanFigure(x, y, z, colorSeed){
  var g = new THREE.Group();
  var fanIdx = ((colorSeed) % FAN_COLORS.length + FAN_COLORS.length) % FAN_COLORS.length;
  var shirt = FAN_COLORS[fanIdx];
  var pantsColor = 0x2a2a34, skin = 0xe8b98a;
  var legL = box(0.05, 0.16, 0.06, pantsColor); legL.position.set(-0.035, 0.08, 0); g.add(legL);
  var legR = box(0.05, 0.16, 0.06, pantsColor); legR.position.set(0.035, 0.08, 0); g.add(legR);
  var torso = box(0.16, 0.2, 0.11, shirt); torso.position.y = 0.26; g.add(torso);
  var armL = box(0.045, 0.16, 0.05, shirt); armL.position.set(-0.105, 0.25, 0); armL.rotation.z = 0.12; g.add(armL);
  var armR = box(0.045, 0.16, 0.05, shirt); armR.position.set(0.105, 0.25, 0); armR.rotation.z = -0.12; g.add(armR);
  var head = new THREE.Mesh(new THREE.SphereGeometry(0.075,8,7), mat(skin)); head.position.y = 0.44; g.add(head);
  g.position.set(x,y,z);
  g.userData.isPersonFigure = true;
  return g;
}
// Řada sedaček s opěradlem + individuální fanoušci — pohled zezadu (nižší y)
// i zepředu vypadá jako skutečné hledisko, ne jedna plochá krychle.
function seatRow(group, width, y, z, colorMain, facingSign){
  facingSign = facingSign===undefined?1:facingSign;
  var n = Math.max(2, Math.round(width/0.34));
  var seatColors = [colorMain, shadeInt(colorMain,-16), shadeInt(colorMain,12)];
  for (var i=0;i<n;i++){
    var sx = -width/2 + (i+0.5)*(width/n);
    var seatW = (width/n) * 0.78;
    var base = box(seatW, 0.16, 0.24, seatColors[i%3]);
    base.position.set(sx, y, z); group.add(base);
    var back = box(seatW, 0.24, 0.05, shadeInt(seatColors[i%3],-10));
    back.position.set(sx, y+0.18, z - facingSign*0.095); group.add(back);
    // v22 (bod 4 zadání) — žádné natvrdo zapsané "figurky" v tribunách;
    // sedačky zůstávají prázdné, dokud je nezaplní skuteční návštěvníci
    // (viz updateVisitors/standClimbWaypoints), ne fake postavičky bez
    // pohybu a chování.
  }
}
// Schodiště uprostřed tribuny — stoupá spolu s patry, s madlem po straně.
function addStairway(group, tiers, tierH, stepDepth, baseDepth, railColor){
  var stepW = 0.32;
  for (var t=0;t<tiers;t++){
    var stepsInTier = 3;
    for (var s=0;s<stepsInTier;s++){
      var y = tierH*t + (tierH/stepsInTier)*(s+1) - (tierH/stepsInTier)/2;
      var zPos = -baseDepth/2 + (baseDepth - stepDepth*t) - (stepDepth/stepsInTier)*(s+0.5);
      var step = box(stepW, tierH/stepsInTier, stepDepth/stepsInTier*1.02, 0x555a63);
      step.position.set(0, y - (tierH/stepsInTier)/2, zPos); group.add(step);
    }
  }
  var railH = tierH*tiers + 0.35;
  var railL = cyl(0.02,0.02, railH, railColor); railL.position.set(-stepW/2-0.04, 0, baseDepth*0.15); railL.rotation.x = -0.22; group.add(railL);
  var railR = cyl(0.02,0.02, railH, railColor); railR.position.set(stepW/2+0.04, 0, baseDepth*0.15); railR.rotation.x = -0.22; group.add(railR);
}
// Zábradlí podél čela tribuny/terasy — trubkové sloupky + 2 madla.
function addRailing(group, width, y, z, color){
  var n = Math.max(2, Math.round(width/0.55));
  for (var i=0;i<=n;i++){
    var px = -width/2 + i*(width/n);
    var post = cyl(0.018,0.018,0.42,color); post.position.set(px, y+0.21, z); group.add(post);
  }
  var railTop = box(width,0.03,0.03,color); railTop.position.set(0,y+0.4,z); group.add(railTop);
  var railMid = box(width,0.03,0.03,color); railMid.position.set(0,y+0.24,z); group.add(railMid);
}
function intToHex(v){ return '#' + (v>>>0).toString(16).padStart(6,'0'); }
// v22 (bod 3 zadání) — opak intToHex(): "#rrggbb" (z <input type=color>)
// zpátky na int, jak ho čekají box()/cyl()/shadeInt().
function hexStrToInt(hex){
  if (!hex) return 0;
  var h = hex.charAt(0) === '#' ? hex.slice(1) : hex;
  var v = parseInt(h, 16);
  return isNaN(v) ? 0 : v;
}
function shadeInt(color, amt){
  var r = Math.max(0,Math.min(255, ((color>>16)&255)+amt));
  var g = Math.max(0,Math.min(255, ((color>>8)&255)+amt));
  var b = Math.max(0,Math.min(255, (color&255)+amt));
  return (r<<16)|(g<<8)|b;
}
function textPanelTexture(lines, bg, fg){
  var cnv = document.createElement('canvas'); cnv.width=256; cnv.height=128;
  var g = cnv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0,0,256,128);
  g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth=4; g.strokeRect(4,4,248,120);
  g.fillStyle = fg; g.textAlign='center'; g.textBaseline='middle'; g.font='800 30px sans-serif';
  g.fillText(lines[0]||'', 128, lines[1]?46:64);
  if (lines[1]){ g.font='700 20px sans-serif'; g.fillText(lines[1], 128, 84); }
  var t = new THREE.CanvasTexture(cnv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* --------------------------------------------------------------------
   14a-ter) ŽIVÁ TABULE SE SKÓRE (v22, bod 3 zadání) — "reálně zobrazovat
   aktuální čas a stav zápasu". Stadium Tycoon nemá vlastní enginu
   zápasu, takže tabule zobrazuje lehkou vizuální simulaci (běžící minuta
   + příležitostné góly) — ne mrtvý statický text "0 : 0" jako dřív.
   Jedna sdílená canvas textura (viz getLiveScoreTexture) se překresluje
   přímo na místě (texture.needsUpdate), takže ji automaticky použije
   úplně každá postavená tabule bez zvláštní evidence jednotlivých mesh.
   -------------------------------------------------------------------- */
var OPPONENT_NAMES = ['SK Dolní Lhota','FK Horní Bříza','TJ Sokol Kunčice','AC Nové Město','FC Slavoj Zbraslav','1. FK Přerov','SK Baník Karviná B','FK Union Cheb','TJ Spartak Vrchlabí','FC Viktoria Žižkov B'];
var matchSim = { minute:0, homeScore:0, awayScore:0, opponent:OPPONENT_NAMES[0], finished:false, holdMs:0, minuteMs:0 };
var liveScoreRedrawTimer = 0;
function resetMatchSim(){
  matchSim.minute = 0; matchSim.homeScore = 0; matchSim.awayScore = 0;
  matchSim.finished = false; matchSim.holdMs = 0; matchSim.minuteMs = 0;
  matchSim.opponent = OPPONENT_NAMES[Math.floor(Math.random()*OPPONENT_NAMES.length)];
}
resetMatchSim();
var MATCH_SIM_MINUTE_MS = 1400; // ~90 simulovaných minut za ~2 min reálného času
function advanceMatchSim(dtMs){
  if (matchSim.finished){
    matchSim.holdMs += dtMs;
    if (matchSim.holdMs > 6000) resetMatchSim();
    return;
  }
  matchSim.minuteMs += dtMs;
  while (matchSim.minuteMs >= MATCH_SIM_MINUTE_MS && !matchSim.finished){
    matchSim.minuteMs -= MATCH_SIM_MINUTE_MS;
    matchSim.minute += 1;
    if (Math.random() < 0.055) matchSim.homeScore += 1;
    else if (Math.random() < 0.045) matchSim.awayScore += 1;
    if (matchSim.minute >= 90){ matchSim.finished = true; matchSim.minute = 90; }
  }
}
var liveScoreCanvas = null, liveScoreCtx = null, liveScoreTexture = null;
function getLiveScoreTexture(){
  if (!liveScoreTexture){
    liveScoreCanvas = document.createElement('canvas'); liveScoreCanvas.width = 256; liveScoreCanvas.height = 128;
    liveScoreCtx = liveScoreCanvas.getContext('2d');
    liveScoreTexture = new THREE.CanvasTexture(liveScoreCanvas);
    liveScoreTexture.colorSpace = THREE.SRGBColorSpace;
    redrawLiveScoreCanvas();
  }
  return liveScoreTexture;
}
function redrawLiveScoreCanvas(){
  if (!liveScoreCtx) return;
  var g = liveScoreCtx;
  g.fillStyle = '#05070c'; g.fillRect(0,0,256,128);
  g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 4; g.strokeRect(4,4,248,120);
  g.fillStyle = '#39ff8c'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 32px sans-serif';
  g.fillText(matchSim.homeScore + ' : ' + matchSim.awayScore, 128, 44);
  var oppShort = matchSim.opponent.length > 16 ? matchSim.opponent.slice(0,15) + '…' : matchSim.opponent;
  g.fillStyle = '#e9edf3'; g.font = '700 14px sans-serif';
  g.fillText('FC BAŽANTI — ' + oppShort, 128, 78);
  g.fillStyle = '#ffd35a'; g.font = '700 15px sans-serif';
  g.fillText(matchSim.finished ? 'KONEC ZÁPASU' : (matchSim.minute + "'"), 128, 102);
  if (liveScoreTexture) liveScoreTexture.needsUpdate = true;
}

var MODEL_BUILDERS = {

  standTiered: function(p, fw, fd){
    var group = new THREE.Group();
    var width = fw - 0.3, baseDepth = Math.max(1.5, fd - 0.2);
    var tiers = Math.max(1, p.tiers||1);
    var tierH = 0.46, stepDepth = baseDepth/tiers;
    var topY = 0;
    // Podpůrná konstrukce (sloupy) pod tribunou — vidět je zespodu/z boku.
    var supN = Math.max(2, Math.round(width/1.1));
    for (var su=0; su<=supN; su++){
      var sux = -width/2 + su*(width/supN);
      var sup = box(0.09, tierH*tiers*0.9, 0.09, 0x3a3d44);
      sup.position.set(sux, -0.02, -baseDepth/2+0.12); group.add(sup);
    }
    for (var t=0;t<tiers;t++){
      var boxDepth = baseDepth - stepDepth*t;
      var yTop = tierH*(t+1);
      var m = box(width, tierH, boxDepth, shadeInt(p.color, -t*10));
      m.position.set(0, tierH*t, -baseDepth/2 + boxDepth/2);
      group.add(m);
      // Hrana schodu — světlejší pruh na okraji patra pro vizuální hloubku.
      var edge = box(width, 0.03, 0.06, shadeInt(p.color, 22));
      edge.position.set(0, yTop, -baseDepth/2 + boxDepth - 0.03); group.add(edge);
      if (p.seat){
        seatRow(group, width*0.94, yTop+0.08, -baseDepth/2 + boxDepth - 0.2, p.seat, 1);
      }
      topY = yTop;
    }
    if (tiers >= 2) addStairway(group, tiers, tierH, stepDepth, baseDepth, 0x8a8f99);
    addRailing(group, width*0.98, topY, -baseDepth/2 + 0.05, 0x6b7280);
    // v6 (bod 1 zadání) — X-Ray: zastřešení tribuny se natrvalo nestaví,
    // ať je stadion vždy shora otevřený.
    if (p.roofed && !XRAY_ROOFS){
      var ridgeH = 0.62;
      var roof = box(width*1.1, 0.1, baseDepth*0.92, shadeInt(p.color,-30));
      roof.rotation.x = -0.12;
      roof.position.set(0, topY+ridgeH, -baseDepth*0.18);
      group.add(roof);
      // Příhradová konstrukce (trussy) pod střechou — víc než dva jednoduché sloupy.
      var trussN = Math.max(2, Math.round(width/1.6));
      for (var tr=0; tr<=trussN; tr++){
        var tx = -width/2 + tr*(width/trussN);
        var postH = topY + ridgeH - 0.05;
        var post = cyl(0.055,0.06, postH, 0x3a3a42); post.position.set(tx, 0, baseDepth/2-0.15); group.add(post);
        var brace = box(0.04, 0.04, baseDepth*0.7, 0x4a4a54);
        brace.rotation.x = -0.3; brace.position.set(tx, postH*0.7, baseDepth*0.05); group.add(brace);
      }
      var fascia = box(width*1.1, 0.14, 0.06, shadeInt(p.color,-40));
      fascia.position.set(0, topY+ridgeH-0.08, baseDepth/2*0.92); group.add(fascia);
      topY += ridgeH + 0.1;
    }
    return { group:group, topY: topY };
  },

  vipBox: function(p, fw, fd){
    var group = new THREE.Group();
    var width = fw-0.3, depth = fd-0.3;
    var base = box(width, 1.0, depth, p.color); group.add(base);
    var floorTrim = box(width*1.02, 0.06, depth*1.02, 0x1c1c24); floorTrim.position.y = 1.0+0.03; group.add(floorTrim);
    var upper = box(width*0.92, 0.7, depth*0.82, shadeInt(p.color,14)); upper.position.y = 1.0+0.35; group.add(upper);
    // Prosklená fasáda s viditelnými sloupky (mullions) místo jedné tabule.
    var glassY = 1.0+0.32;
    var mullN = Math.max(2, Math.round(width/0.45));
    for (var gi=0; gi<mullN; gi++){
      var gx0 = -width*0.82/2 + (gi+0.5)*(width*0.82/mullN);
      var pane = box(width*0.82/mullN*0.9, 0.46, 0.035, p.glass, {transparent:true, opacity:0.52});
      pane.position.set(gx0, glassY, depth/2*0.82); group.add(pane);
    }
    for (var mi=0; mi<=mullN; mi++){
      var mx = -width*0.82/2 + mi*(width*0.82/mullN);
      var mull = box(0.025, 0.5, 0.04, 0x1c1c24); mull.position.set(mx, glassY, depth/2*0.82+0.005); group.add(mull);
    }
    // Interiér — pár siluet sedacích souprav a barový pult naznačují luxus.
    var sofa = box(width*0.5, 0.18, 0.22, 0x2b2b36); sofa.position.set(0, 1.0+0.1, -depth*0.18); group.add(sofa);
    var bar = box(width*0.3, 0.32, 0.16, 0x1c1c24); bar.position.set(width*0.28, 1.0+0.16, -depth*0.3); group.add(bar);
    // v6 (bod 1 zadání) — X-Ray: bez plochého stropu nad lóží.
    if (!XRAY_ROOFS){ var roof = box(width*1.08, 0.09, depth*1.08, 0x2b2b36); roof.position.y = 1.0+0.7+0.05; group.add(roof); }
    var canopy = box(width*1.14, 0.05, depth*0.22, shadeInt(p.color,10)); canopy.rotation.x = -0.18; canopy.position.set(0, 1.0+0.62, depth/2+0.05); group.add(canopy);
    return { group:group, topY: 1.0+0.7+0.1 };
  },

  // v17 (bod 1 zadání) — "žádné krabice": stánky teď jsou skutečné malé
  // MOBILNÍ VOZÍKY na kolech (podle referenční fotky reálného prodejního
  // vozíku), ne budka se stříškou na sloupcích. Vlastní tělo vozíku je
  // nízké (sedí na kolech), má pruhovaný nátěr, prosklenou výdejní
  // vitrínu vepředu a plátěnou stříšku na dvou tenkých tyčích nahoře.
  foodStall: function(p, fw, fd){
    var group = new THREE.Group();
    var width = Math.min(fw-0.35, 1.3), depth = Math.min(fd-0.45, 0.85);
    var bodyH = 0.56, bodyY = 0.32;

    // -- Kola: dvě velká zadní (viditelná, se špicemi náboje) + dvě malá
    // přední kolečka — vozík skutečně stojí na kolech, ne na podlaze.
    var wheelR = 0.155;
    [-1,1].forEach(function(side){
      var wheel = cyl(wheelR, wheelR, 0.055, 0x17171b, null, 14);
      wheel.rotation.z = Math.PI/2;
      wheel.position.set(side*(width*0.5-wheelR*0.55), wheelR, depth*0.5-0.03);
      group.add(wheel);
      var hub = cyl(wheelR*0.32, wheelR*0.32, 0.07, 0xc3c8d1, null, 8);
      hub.rotation.z = Math.PI/2;
      hub.position.copy(wheel.position);
      group.add(hub);
      var caster = cyl(0.055,0.055,0.045,0x1a1a20,null,8);
      caster.rotation.z = Math.PI/2;
      caster.position.set(side*(width*0.5-0.09), 0.055, -depth*0.5+0.07);
      group.add(caster);
    });

    // -- Tělo vozíku (nízká skříň s pruhovaným nátěrem) --
    var body = box(width, bodyH, depth, p.color);
    body.position.y = bodyY + bodyH/2; group.add(body);
    var stripeN = 5, stripeW = width/stripeN;
    for (var si=0; si<stripeN; si+=2){
      var stripeF = box(stripeW*0.82, bodyH*0.96, 0.02, 0xf4f4f6);
      stripeF.position.set(-width/2+stripeW*(si+0.5), bodyY+bodyH/2, depth/2+0.011);
      group.add(stripeF);
      var stripeK = box(stripeW*0.82, bodyH*0.96, 0.02, 0xf4f4f6);
      stripeK.position.set(-width/2+stripeW*(si+0.5), bodyY+bodyH/2, -depth/2-0.011);
      group.add(stripeK);
    }
    // Pracovní deska nahoře + prosklená výdejní vitrína vepředu.
    var counterTop = box(width*1.04, 0.045, depth*1.1, 0xeef0f3); counterTop.position.y = bodyY+bodyH+0.0225; group.add(counterTop);
    var glassFront = box(width*0.72, bodyH*0.5, 0.025, C.glass, {transparent:true, opacity:0.42});
    glassFront.position.set(0, bodyY+bodyH*0.46, depth/2+0.02); group.add(glassFront);
    var glassFrame = box(width*0.76, 0.03, 0.03, 0x3a3a42); glassFrame.position.set(0, bodyY+bodyH*0.7, depth/2+0.02); group.add(glassFrame);

    var topDeckY = bodyY+bodyH+0.045; // rovina nad pracovní deskou, kam sedí kopečky/kávovar/kelímky
    // Nabídkový panel se jménem stánku (texturovaný, ne emoji), zavěšený
    // pod okrajem stříšky vepředu.
    var menuTex = textPanelTexture([(p.label||'STÁNEK').toUpperCase().slice(0,13),''], '#101018', intToHex(p.roof));
    var menu = new THREE.Mesh(new THREE.PlaneGeometry(width*0.62, 0.15), new THREE.MeshBasicMaterial({map:menuTex}));
    menu.position.set(0, bodyY+bodyH+0.2, depth/2+0.021); group.add(menu);

    // v14 (bod 2 zadání) — "žádné nudné krabice": zmrzlinový vozík (p.iceCream)
    // dostane prosklenou vitrínu s barevnými kopečky a stojan na kornoutky,
    // kávový stánek (p.coffee) skutečný pákový kávovar s napěněným mlékem
    // a stohem kelímků — teď posazené na horní desce skutečného vozíku.
    if (p.iceCream){
      var tub = box(width*0.66, 0.13, depth*0.7, C.glass, {transparent:true, opacity:0.4});
      tub.position.set(0, topDeckY+0.085, 0); group.add(tub);
      var scoopColors = [0xffb6c1, 0xfff2b0, 0x8a5a2b, 0x9de0ff, 0x39c96b];
      for (var ic=0; ic<5; ic++){
        var scx = -width*0.28 + ic*(width*0.56/4);
        var scoop = new THREE.Mesh(new THREE.SphereGeometry(0.06,8,7), mat(scoopColors[ic]));
        scoop.position.set(scx, topDeckY+0.15, 0); group.add(scoop);
      }
      var coneStand = cyl(0.03,0.05,0.14,0xd9a35a); coneStand.position.set(width*0.34, topDeckY+0.07, depth*0.28); group.add(coneStand);
      for (var cn=0; cn<3; cn++){
        var cone = new THREE.Mesh(new THREE.ConeGeometry(0.025,0.09,8), mat(0xd9a35a));
        cone.position.set(width*0.34 + Math.sin(cn*2.1)*0.03, topDeckY+0.16, depth*0.28 + Math.cos(cn*2.1)*0.03);
        group.add(cone);
      }
    }
    if (p.coffee){
      var machine = box(width*0.32, 0.28, depth*0.5, 0x2a2a30);
      machine.position.set(-width*0.2, topDeckY+0.14, -depth*0.1); group.add(machine);
      var machineTop = box(width*0.32, 0.03, depth*0.5, 0x8a8f99);
      machineTop.position.set(-width*0.2, topDeckY+0.28+0.015, -depth*0.1); group.add(machineTop);
      var portafilter = cyl(0.012,0.012,0.09,0x8a8f99); portafilter.position.set(-width*0.2, topDeckY+0.18, -depth*0.1+depth*0.2); group.add(portafilter);
      var steamWand = cyl(0.008,0.008,0.1,0x8a8f99); steamWand.rotation.z=0.3; steamWand.position.set(-width*0.29, topDeckY+0.2, -depth*0.1); group.add(steamWand);
      var cupStack = cyl(0.05,0.06,0.1,0xffffff,null,10); cupStack.position.set(width*0.24, topDeckY+0.05, depth*0.15); group.add(cupStack);
      var cupStack2 = cyl(0.05,0.05,0.08,0xffffff,null,10); cupStack2.position.set(width*0.24, topDeckY+0.14, depth*0.15); group.add(cupStack2);
      var steam = new THREE.Mesh(new THREE.SphereGeometry(0.035,6,6), mat(0xffffff,{transparent:true,opacity:0.55}));
      steam.position.set(-width*0.2, topDeckY+0.38, -depth*0.1); group.add(steam);
    }

    // -- Plátěná stříška na dvou tenkých tyčích (podle referenční fotky
    // reálného prodejního vozíku) — vždy vykreslená (na rozdíl od starých
    // "budek" tu jde o slunečník/stříšku vozíku, ne o zastřešení budovy,
    // takže se nevypíná spolu s XRAY_ROOFS pro ostatní stavby).
    var poleH = 0.62;
    var postL = cyl(0.032,0.032,poleH,0x8a8f99); postL.position.set(-width*0.3, bodyY+bodyH+poleH/2+0.02, -depth*0.02); group.add(postL);
    var postR = cyl(0.032,0.032,poleH,0x8a8f99); postR.position.set(width*0.3, bodyY+bodyH+poleH/2+0.02, -depth*0.02); group.add(postR);
    var canopyY = bodyY+bodyH+poleH+0.02;
    var canopy = box(width*1.22, 0.05, depth*1.45, p.roof); canopy.position.set(0, canopyY, -depth*0.02); group.add(canopy);
    var canopyStripeN = 4, canopyStripeD = (depth*1.45)/canopyStripeN;
    for (var cs=0; cs<canopyStripeN; cs+=2){
      var cst = box(width*1.22, 0.054, canopyStripeD*0.86, 0xf4f4f6);
      cst.position.set(0, canopyY, -depth*1.45/2 + canopyStripeD*(cs+0.5) - depth*0.02);
      group.add(cst);
    }
    var fascia = box(width*1.22, 0.1, 0.03, shadeInt(p.roof,-30)); fascia.position.set(0, canopyY-0.09, depth*0.7); group.add(fascia);

    return { group:group, topY: canopyY+0.06 };
  },

  pizzeria: function(p, fw, fd){
    var group = new THREE.Group();
    var width = Math.min(fw-0.25, 2.3), depth = Math.min(fd-0.25, 2.3);
    var bodyH = 1.35, wallT = 0.08;
    // v15 (bod 4 zadání) — viz kiosk() výš: v místnostním slotu (p.inRoom)
    // zdi má už místnost, jen tenký podlahový akcent.
    if (!p.inRoom){
      var floorPad = box(width, 0.05, depth, 0xcf8f52); floorPad.position.y = 0.025; group.add(floorPad);
      var backWall = box(width, bodyH, wallT, p.color); backWall.position.set(0, bodyH/2, -depth/2+wallT/2); group.add(backWall);
      var leftWall = box(wallT, bodyH, depth, shadeInt(p.color,-6)); leftWall.position.set(-width/2+wallT/2, bodyH/2, 0); group.add(leftWall);
      var rightWall = box(wallT, bodyH, depth, shadeInt(p.color,-6)); rightWall.position.set(width/2-wallT/2, bodyH/2, 0); group.add(rightWall);
    } else {
      var floorPad = box(width*0.94, 0.03, depth*0.94, 0xcf8f52); floorPad.position.y = 0.015; group.add(floorPad);
    }
    // Zděná pec na dřevo v rohu — kupolovitý tvar + žáravý otvor.
    var ovenBase = cyl(width*0.26, width*0.3, 0.5, 0xb0603a, null, 12); ovenBase.position.set(-width*0.28, 0.25, -depth*0.22); group.add(ovenBase);
    var ovenDome = new THREE.Mesh(new THREE.SphereGeometry(width*0.27, 12, 8, 0, Math.PI*2, 0, Math.PI*0.55), mat(0xc97a4a));
    ovenDome.position.set(-width*0.28, 0.5, -depth*0.22); group.add(ovenDome);
    var ovenMouth = box(0.28, 0.22, 0.05, 0x2a1108, {emissive:0x5a1a05}); ovenMouth.position.set(-width*0.28, 0.32, -depth*0.22+width*0.3-0.02); group.add(ovenMouth);
    var chimney = cyl(0.05,0.06,0.35,0x8a8f99); chimney.position.set(-width*0.28, 0.5+width*0.24, -depth*0.22); group.add(chimney);
    // Přípravný pult s prosklenou vitrínou.
    var counter = box(width*0.6, bodyH*0.36, depth*0.24, shadeInt(p.color,12));
    counter.position.set(width*0.16, bodyH*0.18, depth/2-depth*0.14); group.add(counter);
    var counterTop = box(width*0.6, 0.04, depth*0.26, 0x2a2a30);
    counterTop.position.set(width*0.16, bodyH*0.36+0.02, depth/2-depth*0.14); group.add(counterTop);
    var glassCase = box(width*0.4, 0.2, depth*0.2, C.glass, {transparent:true, opacity:0.4});
    glassCase.position.set(width*0.16, bodyH*0.36+0.02+0.12, depth/2-depth*0.14); group.add(glassCase);
    var sign = box(width*0.62, 0.16, 0.03, shadeInt(p.roof,-10));
    sign.position.set(0, bodyH+0.08, depth/2-0.02); group.add(sign);
    var signTex = textPanelTexture([(p.label||'PIZZERIA').toUpperCase().slice(0,16), ''], '#0c0c12', intToHex(shadeInt(p.roof,60)));
    var signPlate = new THREE.Mesh(new THREE.PlaneGeometry(width*0.6,0.14), new THREE.MeshBasicMaterial({map:signTex}));
    signPlate.position.set(0, bodyH+0.08, depth/2-0.003); group.add(signPlate);
    if (!XRAY_ROOFS){
      var roofL = box(width*0.75, 0.08, depth*0.62, p.roof); roofL.rotation.x = 0.42; roofL.position.set(0, bodyH+0.22, depth*0.22); group.add(roofL);
      var roofR = box(width*0.75, 0.08, depth*0.62, shadeInt(p.roof,-16)); roofR.rotation.x = -0.42; roofR.position.set(0, bodyH+0.22, -depth*0.22); group.add(roofR);
    }
    for (var ti=0; ti<2; ti++){
      var tx = (ti===0? -1:1) * width*0.32;
      var tbl = cyl(0.16,0.16,0.32, 0x8a5a2b, null, 10); tbl.position.set(tx, 0, depth/2+0.5); group.add(tbl);
      var chairA = box(0.14,0.28,0.14,0x3a3a42); chairA.position.set(tx-0.24,0,depth/2+0.5); group.add(chairA);
      var chairB = box(0.14,0.28,0.14,0x3a3a42); chairB.position.set(tx+0.24,0,depth/2+0.5); group.add(chairB);
    }
    return { group:group, topY: bodyH+0.4 };
  },
  sushiBar: function(p, fw, fd){
    var group = new THREE.Group();
    var width = Math.min(fw-0.25, 2.3), depth = Math.min(fd-0.25, 2.3);
    var bodyH = 1.2, wallT = 0.07;
    // v15 (bod 4 zadání) — viz kiosk() výš.
    if (!p.inRoom){
      var floorPad = box(width, 0.05, depth, 0x1c2a2a); floorPad.position.y = 0.025; group.add(floorPad);
      var backWall = box(width, bodyH, wallT, p.color); backWall.position.set(0, bodyH/2, -depth/2+wallT/2); group.add(backWall);
      var leftWall = box(wallT, bodyH, depth, shadeInt(p.color,-6)); leftWall.position.set(-width/2+wallT/2, bodyH/2, 0); group.add(leftWall);
      var rightWall = box(wallT, bodyH, depth, shadeInt(p.color,-6)); rightWall.position.set(width/2-wallT/2, bodyH/2, 0); group.add(rightWall);
    } else {
      var floorPad = box(width*0.94, 0.03, depth*0.94, 0x1c2a2a); floorPad.position.y = 0.015; group.add(floorPad);
    }
    // Dlouhý bar-pult přes celou šířku s proslenou chladicí vitrínou.
    var counter = box(width*0.88, bodyH*0.42, depth*0.26, shadeInt(p.color,10));
    counter.position.set(0, bodyH*0.21, depth/2-depth*0.16); group.add(counter);
    var counterTop = box(width*0.88, 0.04, depth*0.28, 0x14141c);
    counterTop.position.set(0, bodyH*0.42+0.02, depth/2-depth*0.16); group.add(counterTop);
    var displayCase = box(width*0.82, 0.16, depth*0.2, C.glass, {transparent:true, opacity:0.38});
    displayCase.position.set(0, bodyH*0.42+0.02+0.1, depth/2-depth*0.16); group.add(displayCase);
    var sushiColors = [0xff5a5a, 0xffd35a, 0xffffff, 0xff9a3a];
    for (var s=0;s<6;s++){
      var sx = -width*0.36 + s*(width*0.72/5);
      var piece = box(0.08, 0.05, 0.08, sushiColors[s%sushiColors.length]);
      piece.position.set(sx, bodyH*0.42+0.02+0.06, depth/2-depth*0.16); group.add(piece);
    }
    for (var st=0; st<3; st++){
      var stx = -width*0.3 + st*(width*0.3);
      var stool = cyl(0.09,0.09,0.42,0x2a2a30); stool.position.set(stx, 0.21, depth/2-depth*0.02); group.add(stool);
    }
    var sign = box(width*0.62, 0.16, 0.03, shadeInt(p.roof,-10));
    sign.position.set(0, bodyH+0.08, depth/2-0.02); group.add(sign);
    var signTex = textPanelTexture([(p.label||'SUSHI BAR').toUpperCase().slice(0,16), ''], '#0c0c12', intToHex(shadeInt(p.roof,60)));
    var signPlate = new THREE.Mesh(new THREE.PlaneGeometry(width*0.6,0.14), new THREE.MeshBasicMaterial({map:signTex}));
    signPlate.position.set(0, bodyH+0.08, depth/2-0.003); group.add(signPlate);
    if (!XRAY_ROOFS){
      var roofL = box(width*0.75, 0.08, depth*0.62, p.roof); roofL.rotation.x = 0.42; roofL.position.set(0, bodyH+0.22, depth*0.22); group.add(roofL);
      var roofR = box(width*0.75, 0.08, depth*0.62, shadeInt(p.roof,-16)); roofR.rotation.x = -0.42; roofR.position.set(0, bodyH+0.22, -depth*0.22); group.add(roofR);
    }
    return { group:group, topY: bodyH+0.4 };
  },

  kiosk: function(p, fw, fd){
    var group = new THREE.Group();
    var big = !!p.big, small = !!p.small;
    // v19 (bod 2 zadani) - "zadne male osamocene stanky ve velkych
    // mistnostech": stavba uvnitr pripraveneho slotu (p.inRoom) pouzije
    // skoro celou plochu slotu, ne stary pevny strop (drive max 2.6) -
    // vybaveni (pult, regaly, genericky vyplnovy nabytek nize) tak
    // skutecne vyplni celou mistnost podle jeji skutecne velikosti.
    var width = p.inRoom ? (fw - 0.3) : Math.min(fw-0.25, big?2.6:(small?1.0:1.7));
    var depth = p.inRoom ? (fd - 0.3) : Math.min(fd-0.25, big?2.6:(small?1.0:1.4));
    var bodyH = big?1.5:(small?0.85:1.1);
    // v6 (bod 1 zadání) — X-Ray: místo plné krychle otevřená "skořápka"
    // (podlaha + zadní a boční stěny), přední strana zůstává volná kolem
    // pultu, ať je dovnitř vidět na pracující obsluhu (viz buildStaffFigures).
    var wallT = 0.07;
    // v15 (bod 4 zadání) — v předpřipraveném místnostním slotu (p.inRoom)
    // má zdi už místnost sama (viz buildRoomSlotsGroup) — tady se staví
    // jen tenký podlahový akcent pod pultem, žádná další barevná krabice.
    if (p.openCounter){
      // v18 (bod 3 zadání) — "pokladna podle airport check-in přepážek":
      // otevřený pult BEZ obklopujících stěn (skořápka) — jen nízká
      // přední/boční deska, ať jde vidět skrz jako na referenčních
      // check-in přepážkách, plus prosklený boční panel místo plné zdi.
      var floorPad = box(width, 0.04, depth, shadeInt(p.color,-30)); floorPad.position.y = 0.02; group.add(floorPad);
      var sidePanel = box(wallT, bodyH*0.62, depth*0.5, C.glass, {transparent:true, opacity:0.35});
      sidePanel.position.set(-width/2+wallT/2, bodyH*0.31, depth*0.08); group.add(sidePanel);
    } else if (!p.inRoom){
      var floorPad = box(width, 0.05, depth, shadeInt(p.color,-30)); floorPad.position.y = 0.025; group.add(floorPad);
      var backWall = box(width, bodyH, wallT, p.color); backWall.position.set(0, bodyH/2, -depth/2+wallT/2); group.add(backWall);
      var leftWall = box(wallT, bodyH, depth, shadeInt(p.color,-6)); leftWall.position.set(-width/2+wallT/2, bodyH/2, 0); group.add(leftWall);
      var rightWall = box(wallT, bodyH, depth, shadeInt(p.color,-6)); rightWall.position.set(width/2-wallT/2, bodyH/2, 0); group.add(rightWall);
    } else {
      var floorPad = box(width*0.94, 0.03, depth*0.94, shadeInt(p.color,20)); floorPad.position.y = 0.015; group.add(floorPad);
    }
    var counter = box(width*0.86, bodyH*0.4, depth*0.22, shadeInt(p.color,10));
    counter.position.set(0, bodyH*0.2, depth/2-depth*0.14); group.add(counter);
    var counterTop = box(width*0.86, 0.04, depth*0.24, 0x2a2a30);
    counterTop.position.set(0, bodyH*0.4+0.02, depth/2-depth*0.14); group.add(counterTop);
    // v8 (bod 3 zadání) — fanshop/merch kiosek (p.shop) dostane skutečné
    // rozeznatelné zboží místo prázdného pultu: skládané dresy na regálu u
    // zadní stěny, šály zavěšené na tyči a míče v koši — ne jednobarevná
    // krabice, ale konkrétní produkty poznatelné i bez cedule.
    if (p.shop){
      var shelfY = bodyH*0.42;
      var shelf = box(width*0.7, 0.03, depth*0.16, 0x6b4a2b); shelf.position.set(-width*0.12, shelfY, -depth/2+wallT+depth*0.12); group.add(shelf);
      var jerseyColors = [0xd93a3a, 0xffffff, 0x1c2c52, 0xffd35a];
      for (var jc=0; jc<4; jc++){
        var jersey = box(width*0.14, 0.025, depth*0.13, jerseyColors[jc]);
        jersey.position.set(-width*0.32 + jc*width*0.115, shelfY+0.02+jc*0.001, -depth/2+wallT+depth*0.12);
        group.add(jersey);
        var sleeve = box(width*0.16, 0.02, depth*0.03, shadeInt(jerseyColors[jc],-14));
        sleeve.position.set(-width*0.32 + jc*width*0.115, shelfY+0.035, -depth/2+wallT+depth*0.06);
        group.add(sleeve);
      }
      var rackH = bodyH*0.72;
      var rackPost = cyl(0.012,0.012, rackH, 0x8a8f99); rackPost.position.set(width*0.34, rackH/2, -depth*0.06); group.add(rackPost);
      var rackBar = box(width*0.26, 0.012, 0.012, 0x8a8f99); rackBar.position.set(width*0.24, rackH*0.94, -depth*0.06); group.add(rackBar);
      var scarfColors = [0xd93a3a, 0xffd35a, 0x1c2c52];
      for (var sc=0; sc<3; sc++){
        var scarf = box(0.035, 0.26, 0.012, scarfColors[sc]);
        scarf.position.set(width*0.16 + sc*width*0.075, rackH*0.94-0.14, -depth*0.06);
        group.add(scarf);
      }
      var ballBasket = cyl(width*0.14, width*0.11, 0.16, 0x8a5a2b, null, 10); ballBasket.position.set(width*0.22, 0.08, depth*0.22); group.add(ballBasket);
      var ballColors = [0xffffff, 0x39ff8c, 0xffd35a];
      for (var bl=0; bl<3; bl++){
        var ball = new THREE.Mesh(new THREE.SphereGeometry(0.055,8,7), mat(ballColors[bl%ballColors.length]));
        ball.position.set(width*0.22 + Math.sin(bl*2.1)*0.06, 0.2+bl*0.02, depth*0.22 + Math.cos(bl*2.1)*0.06);
        group.add(ball);
      }
    }
    // v9 (bod 4 zadání) — "žádné nudné barevné krabice": zdravotní
    // stanoviště (p.medical, medicalPost/firstAidPost) dostane skříňku s
    // léky (červený kříž), lehátko a lékárničku na pultu místo prázdného
    // interiéru sdíleného kiosku.
    if (p.medical){
      var cabinet = box(width*0.34, bodyH*0.6, depth*0.16, 0xf4f4f7);
      cabinet.position.set(-width*0.24, bodyH*0.3, -depth/2+wallT+depth*0.09); group.add(cabinet);
      var crossV = box(width*0.05, bodyH*0.24, 0.012, 0xd94848); crossV.position.set(-width*0.24, bodyH*0.32, -depth/2+wallT+depth*0.09+0.09); group.add(crossV);
      var crossH = box(width*0.14, bodyH*0.07, 0.012, 0xd94848); crossH.position.set(-width*0.24, bodyH*0.32, -depth/2+wallT+depth*0.09+0.09); group.add(crossH);
      var cot = box(width*0.3, 0.16, depth*0.55, 0xe9edf3); cot.position.set(width*0.22, 0.08, depth*0.02); group.add(cot);
      var cotPillow = box(width*0.28, 0.06, depth*0.12, 0x8fd3ff); cotPillow.position.set(width*0.22, 0.19, depth*0.02-depth*0.2); group.add(cotPillow);
      var kitBox = box(0.16,0.1,0.12, 0xf4f4f7); kitBox.position.set(0, bodyH*0.4+0.07, depth/2-depth*0.14); group.add(kitBox);
      var kitCross = box(0.07,0.022,0.02, 0xd94848); kitCross.position.set(0, bodyH*0.4+0.07, depth/2-depth*0.14+0.061); group.add(kitCross);
      var kitCross2 = box(0.022,0.07,0.02, 0xd94848); kitCross2.position.set(0, bodyH*0.4+0.07, depth/2-depth*0.14+0.061); group.add(kitCross2);
    }
    // Dětský koutek (p.kids, familyZone) — skluzavka, bazének s míčky a
    // nízký stolek se židličkami místo prázdné krychle.
    if (p.kids){
      var slideBase = box(width*0.26, 0.32, depth*0.3, 0xffd35a); slideBase.position.set(-width*0.26, 0.16, -depth*0.18); group.add(slideBase);
      var slideRamp = box(width*0.26, 0.04, depth*0.42, 0x3b6fb0); slideRamp.rotation.x = -0.5; slideRamp.position.set(-width*0.26, 0.24, depth*0.06); group.add(slideRamp);
      var pit = cyl(width*0.24, width*0.26, 0.18, 0x8a4fd9, null, 12); pit.position.set(width*0.24, 0.09, depth*0.14); group.add(pit);
      var ballColorsK = [0xffd35a, 0x39c96b, 0xd94848, 0x8fd3ff];
      for (var kb=0; kb<7; kb++){
        var kball = new THREE.Mesh(new THREE.SphereGeometry(0.045,8,7), mat(ballColorsK[kb%ballColorsK.length]));
        kball.position.set(width*0.24 + Math.sin(kb*1.7)*width*0.14, 0.2+ (kb%3)*0.03, depth*0.14 + Math.cos(kb*1.7)*depth*0.1);
        group.add(kball);
      }
      var kidsTable = cyl(width*0.14,width*0.14,0.2, 0xffffff, null, 10); kidsTable.position.set(0, 0.1, -depth*0.02); group.add(kidsTable);
      for (var kc=0; kc<2; kc++){
        var kchair = box(0.1,0.16,0.1, kc===0?0x39c96b:0xd94848); kchair.position.set((kc===0?-1:1)*width*0.16, 0.08, -depth*0.02+ (kc===0?0.16:-0.16)); group.add(kchair);
      }
    }
    // v14 (bod 2 zadání) — pokladna (p.tickets, ticketOffice) dostane
    // skutečný monitor se svítícím displejem, kotouč lístků a kasu s
    // hotovostí na pultu místo prázdné desky.
    if (p.tickets){
      var monitor = box(width*0.2, 0.17, 0.02, 0x14141a); monitor.position.set(-width*0.16, bodyH*0.4+0.02+0.1, -depth/2+wallT+depth*0.1); group.add(monitor);
      var screenGlow = box(width*0.16, 0.12, 0.006, 0x39ff8c, {emissive:0x0e3d22}); screenGlow.position.set(-width*0.16, bodyH*0.4+0.02+0.1, -depth/2+wallT+depth*0.1+0.011); group.add(screenGlow);
      var monitorStand = cyl(0.015,0.02,0.06,0x2a2a30); monitorStand.position.set(-width*0.16, bodyH*0.4+0.02+0.03, -depth/2+wallT+depth*0.1); group.add(monitorStand);
      var ticketRoll = cyl(0.05,0.05,0.07,0xffffff,null,12); ticketRoll.rotation.z = Math.PI/2; ticketRoll.position.set(width*0.08, bodyH*0.4+0.02+0.06, depth/2-depth*0.14); group.add(ticketRoll);
      var ticketRollStripe = cyl(0.051,0.051,0.008,0xd94848,null,12); ticketRollStripe.rotation.z = Math.PI/2; ticketRollStripe.position.set(width*0.08+0.035, bodyH*0.4+0.02+0.06, depth/2-depth*0.14); group.add(ticketRollStripe);
      var cashTray = box(width*0.22, 0.03, depth*0.14, 0xd9a83a); cashTray.position.set(width*0.3, bodyH*0.4+0.02+0.015, depth/2-depth*0.14); group.add(cashTray);
      for (var cbi=0; cbi<3; cbi++){
        var cashBill = box(width*0.06, 0.008, depth*0.1, [0x39c96b,0xffd35a,0x8fd3ff][cbi]);
        cashBill.position.set(width*0.24+cbi*width*0.06, bodyH*0.4+0.02+0.03+cbi*0.004, depth/2-depth*0.14); group.add(cashBill);
      }
      // v18 (bod 3 zadání) — zavěšená svítící přepážková cedule na dvou
      // tyčích (jako "CHECK-IN" tabule na letišti) + dvojice zábranových
      // sloupků s páskou před pultem, uzavírající frontu.
      var headerPoleH = 0.5;
      var hpL = cyl(0.02,0.02,headerPoleH,0x8a8f99); hpL.position.set(-width*0.3, bodyH+headerPoleH/2, depth/2-depth*0.1); group.add(hpL);
      var hpR = cyl(0.02,0.02,headerPoleH,0x8a8f99); hpR.position.set(width*0.3, bodyH+headerPoleH/2, depth/2-depth*0.1); group.add(hpR);
      var headerY = bodyH+headerPoleH+0.05;
      var headerBoard = box(width*0.7, 0.1, 0.04, 0x0e1116); headerBoard.position.set(0, headerY, depth/2-depth*0.1); group.add(headerBoard);
      var headerTex = textPanelTexture(['POKLADNA'], '#0e1116', '#39ff8c');
      var headerPlate = new THREE.Mesh(new THREE.PlaneGeometry(width*0.66,0.08), new THREE.MeshBasicMaterial({map:headerTex}));
      headerPlate.position.set(0, headerY, depth/2-depth*0.1+0.021); group.add(headerPlate);
      [-1,1].forEach(function(qs){
        var stan = cyl(0.025,0.03,0.42,0x8a8f99); stan.position.set(qs*width*0.42, 0.21, depth/2+0.22); group.add(stan);
        var stanTop = new THREE.Mesh(new THREE.SphereGeometry(0.035,8,7), mat(0x8a8f99)); stanTop.position.set(qs*width*0.42, 0.42, depth/2+0.22); group.add(stanTop);
      });
      var strap = box(width*0.84, 0.03, 0.008, 0xd94848); strap.position.set(0, 0.38, depth/2+0.22); group.add(strap);
    }
    // v16 (bod 2 zadání) — manažerská místnost dostane skutečné stoly s
    // počítači (monitor + klávesnice) a kancelářské židle místo prázdného
    // pultu — přesně jak žádalo zadání ("manažerská místnost stoly a
    // počítače").
    if (p.managerOffice){
      var deskPositions = [[-width*0.22, -depth*0.06],[width*0.2, depth*0.12]];
      for (var mo=0; mo<deskPositions.length; mo++){
        var dpx = deskPositions[mo][0], dpz = deskPositions[mo][1];
        var desk = box(width*0.34, 0.05, depth*0.26, 0x8a6a3f); desk.position.set(dpx, bodyH*0.34, dpz); group.add(desk);
        var legA = box(0.02, bodyH*0.34, 0.02, 0x3a3a42); legA.position.set(dpx-width*0.14, bodyH*0.17, dpz-depth*0.1); group.add(legA);
        var legB = box(0.02, bodyH*0.34, 0.02, 0x3a3a42); legB.position.set(dpx+width*0.14, bodyH*0.17, dpz-depth*0.1); group.add(legB);
        var mon = box(width*0.16, 0.13, 0.015, 0x14141a); mon.position.set(dpx, bodyH*0.34+0.09, dpz-depth*0.08); group.add(mon);
        var monGlow = box(width*0.13, 0.09, 0.006, 0x8fd3ff, {emissive:0x0e3a5a}); monGlow.position.set(dpx, bodyH*0.34+0.09, dpz-depth*0.08+0.009); group.add(monGlow);
        var kb = box(width*0.1, 0.012, depth*0.06, 0xe9edf3); kb.position.set(dpx, bodyH*0.34+0.03, dpz+depth*0.03); group.add(kb);
        var chair = cyl(0.09,0.09,0.05,0x2a2a30,null,12); chair.position.set(dpx, 0.34, dpz+depth*0.18); group.add(chair);
        var chairBack = box(0.16,0.24,0.03,0x2a2a30); chairBack.position.set(dpx, 0.5, dpz+depth*0.18+0.08); group.add(chairBack);
      }
      var board = box(width*0.36, 0.24, 0.02, 0xe9edf3); board.position.set(0, bodyH*0.75, -depth/2+wallT+0.01); group.add(board);
      var boardFrame = box(width*0.38, 0.02, 0.015, 0x3a3a42); boardFrame.position.set(0, bodyH*0.75+0.13, -depth/2+wallT+0.012); group.add(boardFrame);
    }
    // v16 (bod 2 zadání) — kamerová/bezpečnostní místnost dostane stěnu
    // s obrazovkami sledujícími kamery + řídicí pult, přesně jak žádalo
    // zadání ("kamerová místnost obrazovky s kamerami").
    if (p.cameraRoom){
      var screenCols = 3, screenRows = 2;
      for (var sr=0; sr<screenRows; sr++){
        for (var sc=0; sc<screenCols; sc++){
          var scx = -width*0.26 + sc*(width*0.26);
          var scy = bodyH*0.78 - sr*(bodyH*0.28);
          var scr = box(width*0.2, bodyH*0.22, 0.02, 0x101014); scr.position.set(scx, scy, -depth/2+wallT+0.012); group.add(scr);
          var scrGlow = box(width*0.17, bodyH*0.17, 0.008, [0x39ff8c,0x8fd3ff,0xffd35a][(sr*screenCols+sc)%3], {emissive:0x0e2a1a}); scrGlow.position.set(scx, scy, -depth/2+wallT+0.024); group.add(scrGlow);
        }
      }
      var ctrlDesk = box(width*0.62, 0.05, depth*0.24, 0x2a2a30); ctrlDesk.position.set(0, bodyH*0.32, depth*0.06); group.add(ctrlDesk);
      var ctrlChair = cyl(0.1,0.1,0.05,0x1a1a20,null,12); ctrlChair.position.set(0, 0.34, depth*0.26); group.add(ctrlChair);
      var ctrlChairBack = box(0.18,0.26,0.03,0x1a1a20); ctrlChairBack.position.set(0, 0.5, depth*0.26+0.09); group.add(ctrlChairBack);
      var joyL = box(0.04,0.08,0.04,0x3a3a42); joyL.position.set(-width*0.14, bodyH*0.32+0.06, depth*0.06); group.add(joyL);
      var joyR = box(0.04,0.08,0.04,0x3a3a42); joyR.position.set(width*0.14, bodyH*0.32+0.06, depth*0.06); group.add(joyR);
    }
    // v16 (bod 2 zadání) — šatny (p.lockers) dostanou řadu skutečných
    // skříněk podél zdi a lavici před nimi místo prázdné krabice.
    if (p.lockers){
      var lockerN = Math.max(3, Math.round(width/0.32));
      var lockerColors = [0x2c5aa0, 0x1c2c52, 0x2c5aa0];
      for (var lk=0; lk<lockerN; lk++){
        var lx = -width/2 + (lk+0.5)*(width/lockerN);
        var locker = box(width/lockerN-0.02, bodyH*0.86, 0.16, lockerColors[lk%lockerColors.length]); locker.position.set(lx, bodyH*0.43, -depth/2+wallT+0.08); group.add(locker);
        var lockerHandle = box(0.012,0.05,0.012, 0xd9d9e0); lockerHandle.position.set(lx+width/lockerN*0.3, bodyH*0.43, -depth/2+wallT+0.08+0.081); group.add(lockerHandle);
      }
      var bench = box(width*0.7, 0.05, depth*0.22, 0x8a6a3f); bench.position.set(0, 0.22, depth*0.02); group.add(bench);
      var benchLegA = box(0.03,0.22,0.03,0x3a3a42); benchLegA.position.set(-width*0.3, 0.11, depth*0.02); group.add(benchLegA);
      var benchLegB = box(0.03,0.22,0.03,0x3a3a42); benchLegB.position.set(width*0.3, 0.11, depth*0.02); group.add(benchLegB);
    }
    // v16 (bod 1 zadání) — bankomat dostane skutečnou obrazovku, klávesnici
    // a výdejní/vkladní štěrbinu na přední stěně, ne prázdný pult.
    if (p.atmMachine){
      var atmBody = box(width*0.5, bodyH*0.7, 0.08, 0x2a2a30); atmBody.position.set(0, bodyH*0.4, depth/2-0.06); group.add(atmBody);
      var atmScreen = box(width*0.3, bodyH*0.24, 0.01, 0x101014); atmScreen.position.set(0, bodyH*0.62, depth/2-0.015); group.add(atmScreen);
      var atmGlow = box(width*0.26, bodyH*0.19, 0.006, 0x8fd3ff, {emissive:0x0e3a5a}); atmGlow.position.set(0, bodyH*0.62, depth/2-0.008); group.add(atmGlow);
      var atmPad = box(width*0.16, 0.1, 0.012, 0x3a3a42); atmPad.position.set(0, bodyH*0.4, depth/2-0.014); group.add(atmPad);
      var atmSlot = box(width*0.22, 0.02, 0.01, 0x101014); atmSlot.position.set(0, bodyH*0.22, depth/2-0.014); group.add(atmSlot);
    }
    // v16 (bod 1 zadání) — informační stánek dostane monitor s mapou
    // areálu + stojan s letáky/mapami, ne prázdný pult.
    if (p.infoKiosk){
      var infoScreen = box(width*0.34, 0.22, 0.015, 0x101014); infoScreen.position.set(-width*0.14, bodyH*0.6, -depth/2+wallT+0.015); group.add(infoScreen);
      var infoGlow = box(width*0.29, 0.17, 0.007, 0xffd35a, {emissive:0x5a3d0e}); infoGlow.position.set(-width*0.14, bodyH*0.6, -depth/2+wallT+0.023); group.add(infoGlow);
      var rackPostI = cyl(0.012,0.012, bodyH*0.6, 0x8a8f99); rackPostI.position.set(width*0.26, bodyH*0.3, depth*0.1); group.add(rackPostI);
      var leafletColors = [0xd94848, 0x39c96b, 0xffd35a];
      for (var lf=0; lf<3; lf++){
        var leaflet = box(width*0.12, 0.16, 0.01, leafletColors[lf]);
        leaflet.position.set(width*0.26, bodyH*0.18+lf*0.16, depth*0.1);
        leaflet.rotation.x = -0.15;
        group.add(leaflet);
      }
    }
    // v16 (bod 1 zadání) — klubové muzeum dostane prosklenou vitrínu s
    // trofejemi a pamětní deskou místo prázdné krychle.
    if (p.museum){
      var vitrine = box(width*0.5, bodyH*0.62, depth*0.3, C.glass, {transparent:true, opacity:0.35});
      vitrine.position.set(0, bodyH*0.34, -depth/2+wallT+depth*0.16); group.add(vitrine);
      var pedestalColors = [0xffd35a, 0xd9d9e0, 0xd9a35a];
      for (var tr=0; tr<3; tr++){
        var px = -width*0.16 + tr*width*0.16;
        var pedestal = cyl(0.05,0.06,0.12, 0x3a3a42); pedestal.position.set(px, 0.06+bodyH*0.02, -depth/2+wallT+depth*0.16); group.add(pedestal);
        var cupBowl = new THREE.Mesh(new THREE.SphereGeometry(0.05,8,7,0,Math.PI*2,0,Math.PI*0.6), mat(pedestalColors[tr], {emissive: tr===0?0x3a2a00:0}));
        cupBowl.rotation.x = Math.PI; cupBowl.position.set(px, 0.12+bodyH*0.02+0.05, -depth/2+wallT+depth*0.16); group.add(cupBowl);
        var cupStem = cyl(0.012,0.02,0.06, pedestalColors[tr]); cupStem.position.set(px, 0.12+bodyH*0.02, -depth/2+wallT+depth*0.16); group.add(cupStem);
      }
      var plaque = box(width*0.4, 0.14, 0.02, 0x8a6a3f); plaque.position.set(0, bodyH*0.85, -depth/2+wallT+0.02); group.add(plaque);
    }
    // v19 (bod 2 zadání) — generický "výplňový" nábytek pro velké
    // místnosti bez vlastního bespoke vybavení výš (p.shop/medical/kids/
    // tickets/managerOffice/cameraRoom/lockers/atmMachine/infoKiosk/
    // museum/openCounter) — bez něj by byla u obyčejné (neoznačené)
    // provozovny ve velkém slotu vidět jen pult a zbytek holé podlahy.
    // Počet řad/sloupků je odvozený ze skutečné velikosti místnosti (víc
    // u větších slotů), ne pevný.
    var hasBespokeFurnishing = p.shop||p.medical||p.kids||p.tickets||p.managerOffice||p.cameraRoom||p.lockers||p.atmMachine||p.infoKiosk||p.museum||p.openCounter;
    if (p.inRoom && !hasBespokeFurnishing && width > 2.3 && depth > 1.5){
      var fillCols = Math.max(2, Math.floor(width / 1.15));
      var fillRows = Math.max(1, Math.floor((depth*0.55) / 0.9));
      var fillZ0 = -depth/2 + wallT + 0.35;
      var fillZSpan = depth*0.5;
      for (var fr=0; fr<fillRows; fr++){
        var frz = fillZ0 + (fr+0.5)*(fillZSpan/fillRows);
        for (var fc=0; fc<fillCols; fc++){
          var fcx = -width/2 + (fc+0.5)*(width/fillCols);
          var fillKind = (fr+fc) % 3;
          if (fillKind === 0){
            var frShelf = box(width/fillCols*0.72, bodyH*0.5, depth/fillRows*0.34, shadeInt(p.color,4));
            frShelf.position.set(fcx, bodyH*0.25, frz); group.add(frShelf);
            var frShelfTop = box(width/fillCols*0.76, 0.03, depth/fillRows*0.4, 0x2a2a30);
            frShelfTop.position.set(fcx, bodyH*0.5+0.015, frz); group.add(frShelfTop);
          } else if (fillKind === 1){
            var frTbl = cyl(0.13,0.13,0.28, 0x8a5a2b, null, 10); frTbl.position.set(fcx, 0, frz); group.add(frTbl);
            var frCloth = cyl(0.135,0.135,0.012, 0xe9edf3, null, 10); frCloth.position.set(fcx, 0.286, frz); group.add(frCloth);
          } else {
            var frRack = box(width/fillCols*0.5, bodyH*0.62, depth/fillRows*0.22, shadeInt(p.color,-8));
            frRack.position.set(fcx, bodyH*0.31, frz); group.add(frRack);
          }
        }
      }
    }
    // Vývěsní cedule se jménem provozovny nad vchodem — čitelný název,
    // ne jen barevná krabička, ať jsou stavby na první pohled rozeznatelné.
    var sign = box(width*0.62, 0.16, 0.03, shadeInt(p.roof,-10));
    sign.position.set(0, bodyH+0.08, depth/2-0.02); group.add(sign);
    var signTex = textPanelTexture([(p.label||'OBCHOD').toUpperCase().slice(0,16), ''], '#0c0c12', intToHex(shadeInt(p.roof,60)));
    var signPlate = new THREE.Mesh(new THREE.PlaneGeometry(width*0.6,0.14), new THREE.MeshBasicMaterial({map:signTex}));
    signPlate.position.set(0, bodyH+0.08, depth/2-0.003); group.add(signPlate);
    var ridgeH = 0.4;
    if (!XRAY_ROOFS){
      var roofL = box(width*0.75, 0.08, depth*0.62, p.roof);
      roofL.rotation.x = 0.42; roofL.position.set(0, bodyH+ridgeH*0.55, depth*0.22); group.add(roofL);
      var roofR = box(width*0.75, 0.08, depth*0.62, shadeInt(p.roof,-16));
      roofR.rotation.x = -0.42; roofR.position.set(0, bodyH+ridgeH*0.55, -depth*0.22); group.add(roofR);
    }
    if (big && !p.inRoom){
      // Velké provozovny mají navíc venkovní stolky (terasu) — jen mimo
      // místnost (v19: uvnitř zdí by stůl trčel skrz stěnu do chodby,
      // "terasa" tam nedává smysl). v14 (bod 2 zadání) — prostřené stoly
      // (talíř + sklenice), ne jen holé desky.
      for (var ti=0; ti<2; ti++){
        var tx = (ti===0? -1:1) * width*0.32;
        var tbl = cyl(0.16,0.16,0.32, 0x8a5a2b, null, 10); tbl.position.set(tx, 0, depth/2+0.5); group.add(tbl);
        var cloth = cyl(0.165,0.165,0.015, 0xe9edf3, null, 10); cloth.position.set(tx, 0.325, depth/2+0.5); group.add(cloth);
        var plate = cyl(0.05,0.05,0.01, 0xffffff, null, 12); plate.position.set(tx-0.06, 0.335, depth/2+0.5); group.add(plate);
        var glass = cyl(0.018,0.022,0.05, C.glass, {transparent:true,opacity:0.5}, 8); glass.position.set(tx+0.07, 0.36, depth/2+0.5); group.add(glass);
        var chairA = box(0.14,0.28,0.14,0x3a3a42); chairA.position.set(tx-0.24,0,depth/2+0.5); group.add(chairA);
        var chairB = box(0.14,0.28,0.14,0x3a3a42); chairB.position.set(tx+0.24,0,depth/2+0.5); group.add(chairB);
      }
    }
    return { group:group, topY: bodyH+ridgeH };
  },

  restroom: function(p, fw, fd){
    // v7 (bod 2 zadání) — stejná otevřená skořápka jako kiosk/foodStall
    // (podlaha + zadní/bocíní stěny, přední strana volná) místo dřívějšího
    // plného bloku — předtím nebylo bez střechy vidět vůbec nic (plotový
    // box nemá interiér), teď jsou vidět umyvadla, zrcadla a kabinky shora.
    var group = new THREE.Group();
    var width = Math.min(fw-0.3,1.1), depth = Math.min(fd-0.3,1.1);
    var h = 0.78, wallT = 0.06;
    // v15 (bod 4 zadání) — viz kiosk() výš. Dělicí příčka mezi kabinkami
    // (divider) je vnitřní vybavení, zůstává vždy, i v místnosti.
    if (!p.inRoom){
      var floorPad = box(width, 0.04, depth, 0xd8d8de); floorPad.position.y = 0.02; group.add(floorPad);
      var backWall = box(width, h, wallT, p.color); backWall.position.set(0, h/2, -depth/2+wallT/2); group.add(backWall);
      var leftWall = box(wallT, h, depth, shadeInt(p.color,-6)); leftWall.position.set(-width/2+wallT/2, h/2, 0); group.add(leftWall);
      var rightWall = box(wallT, h, depth, shadeInt(p.color,-6)); rightWall.position.set(width/2-wallT/2, h/2, 0); group.add(rightWall);
    } else {
      var floorPad = box(width*0.94, 0.03, depth*0.94, 0xd8d8de); floorPad.position.y = 0.015; group.add(floorPad);
    }
    var divider = box(wallT, h*0.82, depth*0.6, shadeInt(p.color,-14)); divider.position.set(0, h*0.41, -depth*0.08); group.add(divider);
    [-1,1].forEach(function(side){
      var sink = box(width*0.26, 0.1, depth*0.2, 0xe8ecef);
      sink.position.set(side*width*0.25, 0.34, depth*0.28); group.add(sink);
      var mirror = box(width*0.22, 0.2, 0.02, 0x9fd7ff, {transparent:true, opacity:0.55});
      mirror.position.set(side*width*0.25, 0.56, -depth/2+wallT+0.015); group.add(mirror);
      var stallDoor = box(0.04, h*0.7, depth*0.3, side>0?0x2a3a4a:0x4a2a3a);
      stallDoor.position.set(side*width*0.4, h*0.35, -depth*0.02); group.add(stallDoor);
    });
    var vent = box(width*0.3,0.12,0.03,0x1c1c24); vent.position.set(0, h-0.1, -depth/2+wallT+0.015); group.add(vent);
    if (!XRAY_ROOFS){ var roof = box(width*1.15, 0.09, depth*1.15, p.roof); roof.position.y = h+0.05; roof.rotation.x = 0.08; group.add(roof); }
    return { group:group, topY: h+0.12 };
  },

  securityBooth: function(p, fw, fd){
    // v7 (bod 2 zadání) — otevřená budka místo plného bloku: nyní je
    // shora vidět pracovní stůl s monitorem, na kterém ostraha sedí.
    var group = new THREE.Group();
    var small = !!p.small;
    var width = Math.min(fw-0.3, small?0.7:0.9), depth = Math.min(fd-0.3, small?0.7:0.9);
    var h = small?0.7:0.95, wallT = 0.05;
    var glassColor = p.glass || 0x9fd7ff;
    var floorPad = box(width, 0.04, depth, shadeInt(p.color,-30)); floorPad.position.y = 0.02; group.add(floorPad);
    var backWall = box(width, h, wallT, p.color); backWall.position.set(0, h/2, -depth/2+wallT/2); group.add(backWall);
    var leftWall = box(wallT, h*0.55, depth, shadeInt(p.color,-6)); leftWall.position.set(-width/2+wallT/2, h*0.275, 0); group.add(leftWall);
    var rightWall = box(wallT, h*0.55, depth, shadeInt(p.color,-6)); rightWall.position.set(width/2-wallT/2, h*0.275, 0); group.add(rightWall);
    var win = box(width*0.72,0.3,0.04, glassColor, {transparent:true, opacity:0.6});
    win.position.set(0,h*0.55,depth/2-0.06); group.add(win);
    var leftWin = box(wallT+0.01, 0.26, depth*0.5, glassColor, {transparent:true, opacity:0.5});
    leftWin.position.set(-width/2+wallT, h*0.55, 0); group.add(leftWin);
    var rightWin = box(wallT+0.01, 0.26, depth*0.5, glassColor, {transparent:true, opacity:0.5});
    rightWin.position.set(width/2-wallT, h*0.55, 0); group.add(rightWin);
    var desk = box(width*0.7, 0.28, depth*0.3, 0x2a2a30); desk.position.set(0, 0.14, -depth*0.12); group.add(desk);
    var monitor = box(0.16,0.15,0.02, 0x14141c); monitor.position.set(0, 0.31, -depth*0.2); group.add(monitor);
    var monScreen = box(0.12,0.1,0.01, 0x1a2a3a, {emissive:0x0a1a2a}); monScreen.position.set(0, 0.31, -depth*0.2+0.011); group.add(monScreen);
    var stool = cyl(0.09,0.09,0.3,0x3a3a42); stool.position.set(0, 0.15, depth*0.1); group.add(stool);
    if (!XRAY_ROOFS){ var roof = box(width*1.12,0.07,depth*1.12, shadeInt(p.color,-20)); roof.position.y = h+0.04; group.add(roof); }
    var beacon = cyl(0.03,0.03,0.1, 0xff5a5a, {emissive:0x8a1a1a}); beacon.position.y = h+0.13; group.add(beacon);
    return { group:group, topY: h+0.18 };
  },

  turnstile: function(p, fw, fd){
    var group = new THREE.Group();
    var h = 1.0;
    var postL = cyl(0.08,0.08,h,p.color); postL.position.x = -0.35; group.add(postL);
    var postR = cyl(0.08,0.08,h,p.color); postR.position.x = 0.35; group.add(postR);
    var lintel = box(0.8,0.08,0.08, shadeInt(p.color,-18)); lintel.position.y = h; group.add(lintel);
    // Čtečka karet / terminál na sloupku — namísto jen holé tyče.
    var reader = box(0.1,0.16,0.05, 0x1c1c24); reader.position.set(-0.35, h*0.55, 0.14); group.add(reader);
    var readerScreen = box(0.06,0.06,0.01, 0x39ff8c, {emissive:0x1a6b3f}); readerScreen.position.set(-0.35, h*0.58, 0.17); group.add(readerScreen);
    var hub = cyl(0.05,0.05,0.12,0x2a2a30); hub.position.y = h*0.42; group.add(hub);
    for (var a=0;a<3;a++){
      var armGroup = new THREE.Group();
      var arm = box(0.5,0.05,0.05, 0xb9c2cc); arm.position.x = 0.25; armGroup.add(arm);
      armGroup.position.y = h*0.42;
      armGroup.rotation.y = a*(Math.PI/3*2/3*1.5) + a*(Math.PI/3);
      group.add(armGroup);
    }
    var base = box(0.9,0.06,0.3, 0x2a2a30); base.position.y = 0.03; group.add(base);
    return { group:group, topY: h+0.1 };
  },

  securityScanner: function(p, fw, fd){
    // Rámový detektor kovů (walk-through) + RTG pás na zavazadla, jako na letišti.
    var group = new THREE.Group();
    var frameW = 0.62, frameH = 1.15, frameD = 0.1;
    var frameColor = p.color || C.steel;
    var legL = box(frameD, frameH, frameD, frameColor); legL.position.x = -frameW/2; group.add(legL);
    var legR = box(frameD, frameH, frameD, frameColor); legR.position.x = frameW/2; group.add(legR);
    var top = box(frameW+frameD, frameD, frameD, frameColor); top.position.y = frameH; group.add(top);
    var lightStrip = box(frameW*0.9, 0.03, 0.02, 0x39ff8c, {emissive:0x1a6b3f}); lightStrip.position.y = frameH-0.1; group.add(lightStrip);
    var panel = box(0.16,0.22,0.05, 0x1c1c24); panel.position.set(frameW/2+0.1, frameH*0.55, 0); group.add(panel);
    // RTG pás na zavazadla vedle rámu.
    var belt = box(0.5, 0.32, 0.9, 0x2a2a30); belt.position.set(-frameW*1.05, 0, 0.15); group.add(belt);
    var beltTop = box(0.46, 0.03, 0.86, 0x14141c); beltTop.position.set(-frameW*1.05, 0.32+0.015, 0.15); group.add(beltTop);
    var monitor = box(0.28,0.2,0.03, 0x1c1c24); monitor.position.set(-frameW*1.05, 0.6, -0.2); monitor.rotation.x = -0.25; group.add(monitor);
    var monScreen = box(0.24,0.16,0.01, 0x1a2a3a, {emissive:0x0a1a2a}); monScreen.position.set(-frameW*1.05, 0.6, -0.185); monScreen.rotation.x = -0.25; group.add(monScreen);
    return { group:group, topY: frameH+0.1 };
  },

  escalator: function(p, fw, fd){
    // Nakloněná řada schodů mezi dvěma patry, s bočními madly (pás naznačen
    // texturovanými pruhy) — vizuálně čitelné coby eskalátor, ne kvádr.
    var group = new THREE.Group();
    var width = Math.min(fw-0.2, 1.0);
    var runLen = Math.max(1.6, fd-0.1);
    var totalH = 1.6;
    var steps = 9;
    for (var i=0;i<steps;i++){
      var t = i/(steps-1);
      var stepY = t*totalH;
      var stepZ = -runLen/2 + t*runLen;
      var step = box(width*0.86, 0.12, runLen/steps*1.05, 0x555a63);
      step.position.set(0, stepY, stepZ); group.add(step);
      var riser = box(width*0.86, 0.14, 0.03, 0x3a3d44);
      riser.position.set(0, stepY-0.07, stepZ - runLen/steps/2); group.add(riser);
    }
    var railColor = 0x232a5c;
    var railL = box(0.04, 0.05, runLen*1.04, railColor); railL.position.set(-width/2, totalH*0.5+0.42, 0); railL.rotation.x = Math.atan2(totalH,runLen); group.add(railL);
    var railR = box(0.04, 0.05, runLen*1.04, railColor); railR.position.set(width/2, totalH*0.5+0.42, 0); railR.rotation.x = Math.atan2(totalH,runLen); group.add(railR);
    var baseL = box(0.08, totalH*0.5, runLen*1.02, 0x2a2a30); baseL.position.set(-width/2, totalH*0.25, 0); baseL.rotation.x = Math.atan2(totalH,runLen)*0.001; group.add(baseL);
    var baseR = box(0.08, totalH*0.5, runLen*1.02, 0x2a2a30); baseR.position.set(width/2, totalH*0.25, 0); group.add(baseR);
    return { group:group, topY: totalH+0.5 };
  },

  parkingGarage: function(p, fw, fd){
    // Vícepodlažní parkovací dům — rampa, pruhované podlaží, nosné sloupy.
    var group = new THREE.Group();
    var width = fw-0.2, depth = fd-0.2;
    var levels = 2, levelH = 0.7;
    for (var lv=0; lv<levels; lv++){
      var slab = box(width, 0.08, depth, 0xaab0ba); slab.position.y = lv*levelH; group.add(slab);
      var railFront = box(width*0.98, 0.32, 0.04, 0xffd35a); railFront.position.set(0, lv*levelH+0.2, depth/2-0.02); group.add(railFront);
      var colN = 3;
      for (var c=0;c<=colN;c++){
        var cx = -width/2 + c*(width/colN);
        var col = box(0.1, levelH, 0.1, 0x8a8f99); col.position.set(cx, lv*levelH+levelH/2, -depth/2+0.1); group.add(col);
      }
      // Pruhované parkovací čáry na horní palubě.
      if (lv === levels-1){
        for (var s=0;s<3;s++){
          var lineStripe = box(0.03, 0.01, depth*0.6, 0xffffff);
          lineStripe.position.set(-width/2+ (s+1)*(width/4), 0.09+lv*levelH, 0); group.add(lineStripe);
        }
      }
    }
    var ramp = box(width*0.32, levelH*0.06, depth*0.9, 0x9aa0ac); ramp.rotation.x = -0.3; ramp.position.set(width/2-width*0.18, levelH*0.5, 0); group.add(ramp);
    var topRoofRail = box(width*0.98, 0.28, 0.04, 0xff5a5a); topRoofRail.position.set(0, levels*levelH+0.14, -depth/2+0.02); group.add(topRoofRail);
    return { group:group, topY: levels*levelH+0.3 };
  },

  ledPanel: function(p, fw, fd){
    // Velká reklamní LED obrazovka na dvou nohách, s rámem a animovaným obsahem.
    var group = new THREE.Group();
    var w = Math.min(fw-0.2, 1.8), h = 1.0;
    var legL = box(0.08, h*0.55, 0.08, 0x2a2a30); legL.position.set(-w*0.3, 0, 0); group.add(legL);
    var legR = box(0.08, h*0.55, 0.08, 0x2a2a30); legR.position.set(w*0.3, 0, 0); group.add(legR);
    var frame = box(w, h, 0.06, 0x14141c); frame.position.y = h*0.55+h/2; group.add(frame);
    var tex = textPanelTexture(['FC BAŽANTI', 'PARTNER'], '#050810', '#39ff8c');
    var screen = new THREE.Mesh(new THREE.PlaneGeometry(w*0.92,h*0.8), new THREE.MeshBasicMaterial({map:tex}));
    screen.position.set(0, h*0.55+h/2, 0.032); group.add(screen);
    group.userData.ledScreen = screen;
    return { group:group, topY: h*0.55+h+0.1 };
  },

  cctvPole: function(p, fw, fd){
    var group = new THREE.Group();
    var h = p.tall?1.9:1.2;
    var pole = cyl(0.055,0.07,h,p.color); group.add(pole);
    var arm = box(0.28,0.06,0.06, shadeInt(p.color,20)); arm.position.set(0.16,h-0.05,0); group.add(arm);
    var cam = box(0.16,0.13,0.2, 0x151515); cam.position.set(0.3,h-0.08,0); group.add(cam);
    var lensMat = mat(p.glow?0x39ff8c:0x66d9ff, { emissive: p.glow?0x39ff8c:0x2a7fb3 });
    var lens = new THREE.Mesh(new THREE.CircleGeometry(0.045,10), lensMat);
    lens.position.set(0.4,h-0.08,0); lens.rotation.y = Math.PI/2; group.add(lens);
    return { group:group, topY: h+0.1 };
  },

  fence: function(p, fw, fd){
    var group = new THREE.Group();
    var width = fw-0.15;
    var h = p.tall?0.9:0.55;
    var n = Math.max(2, Math.round(width/0.5));
    for (var i=0;i<=n;i++){
      var px = -width/2 + i*(width/n);
      var post = box(0.06,h,0.06, p.color); post.position.x = px; group.add(post);
      var footing = box(0.1,0.05,0.1, 0x6b7280); footing.position.set(px,0.02,0); group.add(footing);
    }
    var rail1 = box(width,0.05,0.05, p.color); rail1.position.y = h*0.85; group.add(rail1);
    var rail2 = box(width,0.05,0.05, p.color); rail2.position.y = h*0.35; group.add(rail2);
    // Jemné pletivo mezi sloupky (tenké svislé dráty) — místo prázdné mezery.
    var meshN = Math.max(4, Math.round(width/0.14));
    for (var mi=1; mi<meshN; mi++){
      var mx = -width/2 + mi*(width/meshN);
      var wire = box(0.012, h*0.62, 0.012, shadeInt(p.color,20)); wire.position.set(mx, h*0.58, 0); group.add(wire);
    }
    return { group:group, topY: h+0.1 };
  },

  flowerbed: function(p, fw, fd){
    var group = new THREE.Group();
    var soil = box(fw*0.72, 0.14, fd*0.72, 0x5a3d24); group.add(soil);
    var flowerColors = [0xff5a7a, 0xffd35a, 0xffffff, 0xb84fd9];
    for (var i=0;i<5;i++){
      var fx = (Math.sin(i*2.1)*0.28), fz = (Math.cos(i*1.7)*0.28);
      var stem = cyl(0.015,0.02,0.12,0x2f8a49); stem.position.set(fx,0.14,fz); group.add(stem);
      var bloom = new THREE.Mesh(new THREE.SphereGeometry(0.06,6,5), mat(flowerColors[i%flowerColors.length]));
      bloom.position.set(fx,0.14+0.12,fz); group.add(bloom);
    }
    return { group:group, topY: 0.34 };
  },

  bush: function(p, fw, fd){
    var group = new THREE.Group();
    var colors = [0x2f8a49,0x3a9d54,0x276f3d];
    for (var i=0;i<3;i++){
      var bx = (i-1)*0.24, s = 0.28 - Math.abs(i-1)*0.04;
      var b = new THREE.Mesh(new THREE.SphereGeometry(s,7,6), mat(colors[i%colors.length]));
      b.position.set(bx, s*0.85, 0); group.add(b);
    }
    return { group:group, topY: 0.58 };
  },

  tree: function(p, fw, fd){
    var group = new THREE.Group();
    var trunkH = 0.55;
    var trunk = cyl(0.07,0.1,trunkH,0x6b4a2b); group.add(trunk);
    var c1 = new THREE.Mesh(new THREE.SphereGeometry(0.36,8,7), mat(0x2f8a49)); c1.position.y = trunkH+0.28; group.add(c1);
    var c2 = new THREE.Mesh(new THREE.SphereGeometry(0.24,7,6), mat(0x3a9d54)); c2.position.set(0.2,trunkH+0.15,0.1); group.add(c2);
    var c3 = new THREE.Mesh(new THREE.SphereGeometry(0.22,7,6), mat(0x276f3d)); c3.position.set(-0.18,trunkH+0.12,-0.12); group.add(c3);
    return { group:group, topY: trunkH+0.64 };
  },

  bench: function(p, fw, fd){
    var group = new THREE.Group();
    var seat = box(0.9,0.06,0.32,0x8a5a2b); seat.position.y = 0.32; group.add(seat);
    var back = box(0.9,0.32,0.05,0x8a5a2b); back.position.set(0,0.5,-0.14); group.add(back);
    var legL = box(0.06,0.32,0.28,0x3a3a42); legL.position.set(-0.38,0.16,0); group.add(legL);
    var legR = box(0.06,0.32,0.28,0x3a3a42); legR.position.set(0.38,0.16,0); group.add(legR);
    return { group:group, topY: 0.66 };
  },

  flag: function(p, fw, fd){
    var group = new THREE.Group();
    var h = 1.6;
    var pole = cyl(0.035,0.045,h,0xc9c9d4); group.add(pole);
    var flagGeo = new THREE.PlaneGeometry(0.5,0.32,4,2);
    var flagM = new THREE.Mesh(flagGeo, mat(p.color, { transparent:true, opacity:0.96 }));
    flagM.position.set(0.28, h-0.28, 0);
    group.add(flagM);
    group.userData.waveMesh = flagM;
    return { group:group, topY: h };
  },

  scoreboard: function(p, fw, fd){
    var group = new THREE.Group();
    var postL = cyl(0.06,0.07,1.3,0x3a3a42); postL.position.x=-0.55; group.add(postL);
    var postR = cyl(0.06,0.07,1.3,0x3a3a42); postR.position.x=0.55; group.add(postR);
    var panel = box(1.3,0.65,0.08,p.color); panel.position.y = 1.5; group.add(panel);
    var tex = getLiveScoreTexture(); // v22 (bod 3 zadání) — živá minuta/skóre místo mrtvého "0 : 0"
    var screen = new THREE.Mesh(new THREE.PlaneGeometry(1.14,0.5), new THREE.MeshBasicMaterial({map:tex}));
    screen.position.set(0,1.5,0.05); group.add(screen);
    return { group:group, topY: 1.85 };
  },

  // v21 (bod 2 zadání) — velká volně stojící tabule se skóre, výrazně
  // větší než MODEL_BUILDERS.scoreboard (ta zůstává beze změny, stojí u
  // hřiště od začátku hry) — samostatný model na vlastní příhradové věži,
  // dvoustranná obrazovka (vidět z obou stran), pro velkoarénu.
  bigScoreboard: function(p, fw, fd){
    var group = new THREE.Group();
    var h = 2.6;
    var w = Math.max(1.6, fw - 0.3);
    var pillar = box(0.22, h, 0.22, 0x2a2e36);
    pillar.position.set(0, h/2, 0); group.add(pillar);
    // Příhradová výztuha kolem sloupu — stejná vizuální řeč jako u
    // floodlight, ať tabule vypadá jako reálná ocelová konstrukce.
    for (var bi=0; bi<5; bi++){
      var by = h*0.14 + bi*(h*0.62/5);
      var brace = box(0.34,0.03,0.03, 0x3a3f48);
      brace.position.y = by; brace.rotation.z = (bi%2===0)?0.55:-0.55; group.add(brace);
    }
    var frame = box(w, 1.05, 0.14, 0x14161c);
    frame.position.y = h + 0.35; group.add(frame);
    var tex = getLiveScoreTexture(); // v22 (bod 3 zadání) — živá minuta/skóre místo mrtvého "0 : 0"
    var screenF = new THREE.Mesh(new THREE.PlaneGeometry(w-0.14,0.86), new THREE.MeshBasicMaterial({map:tex}));
    screenF.position.set(0, h+0.35, 0.071); group.add(screenF);
    var screenB = new THREE.Mesh(new THREE.PlaneGeometry(w-0.14,0.86), new THREE.MeshBasicMaterial({map:tex}));
    screenB.position.set(0, h+0.35, -0.071); screenB.rotation.y = Math.PI; group.add(screenB);
    return { group:group, topY: h+0.9 };
  },

  banner: function(p, fw, fd){
    var group = new THREE.Group();
    var big = !!p.big;
    var w = big?2.0:1.1, h = big?0.7:0.5;
    var postL = cyl(0.05,0.06,h+0.4,0x3a3a42); postL.position.x=-w/2+0.1; group.add(postL);
    var postR = cyl(0.05,0.06,h+0.4,0x3a3a42); postR.position.x=w/2-0.1; group.add(postR);
    var panel = box(w,h,0.06,p.color); panel.position.y = h/2+0.42; group.add(panel);
    var tex = textPanelTexture([big?'FC BAŽANTI':'SPONZOR', big?'STADION':''], '#101018', '#ffd35a');
    var screen = new THREE.Mesh(new THREE.PlaneGeometry(w*0.9,h*0.8), new THREE.MeshBasicMaterial({map:tex}));
    screen.position.set(0,h/2+0.42,0.04); group.add(screen);
    return { group:group, topY: h+0.42 };
  },

  gate: function(p, fw, fd){
    var group = new THREE.Group();
    var width = fw-0.3;
    var h = 1.5;
    var pL = box(0.24,h,0.24,p.color); pL.position.x = -width/2+0.12; group.add(pL);
    var pR = box(0.24,h,0.24,p.color); pR.position.x = width/2-0.12; group.add(pR);
    var lintel = box(width,0.26,0.24, shadeInt(p.color,-16)); lintel.position.y = h+0.13; group.add(lintel);
    var tex = textPanelTexture(['FC BAŽANTI','ARÉNA'], '#101018', '#39ff8c');
    var sign = new THREE.Mesh(new THREE.PlaneGeometry(width*0.55,0.32), new THREE.MeshBasicMaterial({map:tex}));
    sign.position.set(0, h+0.5, 0.13); group.add(sign);
    // Postranní pěší turnikety u hlavní brány — realistický vstupní komplex.
    for (var side=-1; side<=1; side+=2){
      var boothX = side*(width/2+0.35);
      var boothW = 0.4;
      var booth = box(boothW, 0.9, 0.45, shadeInt(p.color,-10)); booth.position.set(boothX, 0, 0); group.add(booth);
      var boothGlass = box(boothW*0.7,0.32,0.03, 0x9fd7ff, {transparent:true,opacity:0.55}); boothGlass.position.set(boothX,0.55,0.24); group.add(boothGlass);
    }
    return { group:group, topY: h+0.7 };
  },

  // v21 (bod 2 zadání) — logistika: solární panely na sklopném rámu.
  // `p.big` (Střešní solární elektrárna) = víc řad panelů přes celou
  // buňku, jinak menší volně stojící pole (Solární panely — malé pole).
  solarPanel: function(p, fw, fd){
    var group = new THREE.Group();
    var big = !!p.big;
    var w = Math.max(0.9, fw - 0.2), d = Math.max(0.7, fd - 0.2);
    var legH = big ? 0.5 : 0.32;
    for (var side=-1; side<=1; side+=2){
      var leg = box(0.05, legH, 0.05, 0x4a4f58);
      leg.position.set(side*(w/2-0.08), legH/2, d/2-0.08); group.add(leg);
      var legBack = box(0.05, legH*1.5, 0.05, 0x4a4f58);
      legBack.rotation.x = -0.35;
      legBack.position.set(side*(w/2-0.08), legH*0.7, -d/2+0.1); group.add(legBack);
    }
    var frame = box(w, 0.04, d, p.color || C.steel);
    frame.rotation.x = -0.3; frame.position.y = legH + 0.1; group.add(frame);
    var panelMat = mat(p.panel || 0x1c3f66, { emissive: 0x0a1c30 });
    var cols = big ? 4 : 2, rows = big ? 3 : 2;
    var pw = (w-0.06)/cols, pd = (d-0.06)/rows;
    for (var ci=0; ci<cols; ci++){
      for (var ri=0; ri<rows; ri++){
        var cell = new THREE.Mesh(new THREE.BoxGeometry(pw-0.02, 0.02, pd-0.02), panelMat);
        cell.rotation.x = -0.3;
        var lx = -w/2 + pw/2 + ci*pw;
        var lz = -d/2 + pd/2 + ri*pd;
        // stejná rotace jako rám -> promítni lokální (x,z) do skloněné roviny
        cell.position.set(lx, legH + 0.11 + lz*Math.sin(0.3), lz*Math.cos(0.3));
        group.add(cell);
      }
    }
    return { group:group, topY: legH + 0.35 };
  },

  // v21 (bod 2 zadání) — bateriové úložiště: skříň s indikátorem stavu
  // nabití, doplňuje solární panely.
  batteryUnit: function(p, fw, fd){
    var group = new THREE.Group();
    var box1 = box(0.6, 0.85, 0.4, p.color || C.darkPanel);
    box1.position.y = 0.425; group.add(box1);
    var vents = mat(0x14161c);
    for (var i=0;i<3;i++){
      var vent = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.03,0.02), vents);
      vent.position.set(0, 0.62+i*0.08, 0.21); group.add(vent);
    }
    var led = new THREE.Mesh(new THREE.CircleGeometry(0.035,8), mat(0x39ff8c,{emissive:0x1a6b3f}));
    led.position.set(0.2, 0.75, 0.201); group.add(led);
    return { group:group, topY: 0.85 };
  },

  floodlight: function(p, fw, fd){
    var group = new THREE.Group();
    var small = !!p.small;
    var h = small?1.1:2.2;
    var pole = cyl(0.05,0.08,h,p.color); group.add(pole);
    if (p.antenna){
      var rod = cyl(0.015,0.02,0.4,0x8a8a94); rod.position.y = h+0.2; group.add(rod);
      var ball = new THREE.Mesh(new THREE.SphereGeometry(0.05,6,6), mat(0x39ff8c,{emissive:0x1a6b3f})); ball.position.y = h+0.42; group.add(ball);
      return { group:group, topY: h+0.5 };
    }
    // Příhradový stožár (X-výztuhy) místo hladké tyče u vysokých reflektorů.
    if (!small){
      var braceN = 4;
      for (var bi=0;bi<braceN;bi++){
        var by0 = (h*0.15) + bi*(h*0.6/braceN);
        var brace = box(0.16,0.02,0.02, shadeInt(p.color,-10));
        brace.position.y = by0; brace.rotation.z = (bi%2===0)?0.5:-0.5; group.add(brace);
      }
    }
    var headFrame = box(0.46,0.3,0.14, 0x2a2a30); headFrame.position.y = h+0.06; group.add(headFrame);
    var head = box(0.4,0.22,0.1, 0x1c1c22); head.position.y = h+0.05; group.add(head);
    var glow = mat(0xfff2c9, { emissive:0xffdf8a });
    for (var row=0; row<2; row++){
      for (var i=0;i<3;i++){
        var l = new THREE.Mesh(new THREE.CircleGeometry(0.04,8), glow);
        l.position.set(-0.12+i*0.12, h+0.01+row*0.09, 0.051); group.add(l);
      }
    }
    return { group:group, topY: h+0.2 };
  },

  statue: function(p, fw, fd){
    var group = new THREE.Group();
    var base = box(0.6,0.22,0.6,0x8a8a94); group.add(base);
    var body = box(0.26,0.6,0.2,p.color); body.position.y = 0.22+0.3; group.add(body);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.14,8,7), mat(p.color)); head.position.y = 0.22+0.6+0.14; group.add(head);
    var armL = box(0.09,0.35,0.09,p.color); armL.position.set(-0.19,0.22+0.42,0); armL.rotation.z = 0.35; group.add(armL);
    var armR = box(0.09,0.35,0.09,p.color); armR.position.set(0.19,0.22+0.5,0); armR.rotation.z = -0.55; group.add(armR);
    return { group:group, topY: 0.22+0.6+0.28 };
  },

  fountain: function(p, fw, fd){
    var group = new THREE.Group();
    var base = cyl(0.55,0.6,0.22,0xb9b9c2,null,14); group.add(base);
    var water = new THREE.Mesh(new THREE.CircleGeometry(0.48,16), mat(p.color, {transparent:true, opacity:0.75}));
    water.rotation.x = -Math.PI/2; water.position.y = 0.23; group.add(water);
    var mid = cyl(0.14,0.18,0.4,0xb9b9c2,null,10); mid.position.y = 0.22; group.add(mid);
    var top = new THREE.Mesh(new THREE.SphereGeometry(0.09,8,7), mat(p.color,{emissive:0x0a2a3a})); top.position.y = 0.66; group.add(top);
    return { group:group, topY: 0.78 };
  },

  /* ===================== EXTERIÉR — parkoviště, chodníky, fasáda ===================== */
  parkingBay: function(p, fw, fd){
    // Vymalované/hliněné parkovací stání s 1-2 zaparkovanými auty. `p.dirt`
    // (bod 2 zadání — "hliněné parkoviště hned od začátku") přepne povrch
    // z asfaltu na udusanou hlínu se slabšími vyznačenými čárami.
    var group = new THREE.Group();
    var width = fw-0.15, depth = fd-0.15;
    var surfaceColor = p.dirt ? 0x8a6b45 : 0x2c2e33;
    var lineColor = p.dirt ? 0xcbb27a : 0xdddde2;
    var asphalt = box(width, 0.03, depth, surfaceColor); asphalt.position.y = 0.015; group.add(asphalt);
    var carColors = [p.color || C.blue, shadeInt(p.color||C.blue, 26), 0xd9d9e0];
    var slots = Math.max(1, Math.round(width/1.05));
    for (var i=0;i<slots;i++){
      var sx = -width/2 + (i+0.5)*(width/slots);
      var line = box(0.04, 0.012, depth*0.82, lineColor); line.position.set(sx-width/(slots*2)*0.9, 0.032, 0); group.add(line);
      if (i < slots-0 && Math.random() < 0.7){
        var car = new THREE.Group();
        var bodyC = carColors[i%carColors.length];
        var chassis = box(0.42, 0.16, 0.85, bodyC); chassis.position.y = 0.11; car.add(chassis);
        var cabin = box(0.36, 0.14, 0.42, shadeInt(bodyC,-10)); cabin.position.set(0,0.24,-0.02); car.add(cabin);
        var wheelZ = 0.28;
        [-1,1].forEach(function(sgn){
          [-1,1].forEach(function(sgn2){
            var wheel = cyl(0.08,0.08,0.06,0x1a1a20); wheel.rotation.z = Math.PI/2;
            wheel.position.set(sgn*0.21, 0.08, sgn2*wheelZ); car.add(wheel);
          });
        });
        car.position.set(sx, 0, 0);
        group.add(car);
      }
    }
    var lineEnd = box(width*0.98,0.012,0.03,lineColor); lineEnd.position.set(0,0.032,-depth/2+0.03); group.add(lineEnd);
    return { group:group, topY: 0.5 };
  },

  sign: function(p, fw, fd){
    // Vlastní cedule (bod 6 zadání) — text se dá kdykoliv přepsat klepnutím
    // na postavenou ceduli (viz openSignEditor/updateSignLabel).
    var group = new THREE.Group();
    var postH = 1.3;
    var post = cyl(0.05, 0.06, postH, C.woodDk);
    post.position.y = postH/2; group.add(post);
    var panelW = Math.max(0.9, fw*0.85), panelH = 0.42;
    var tex = textPanelTexture([p.label || 'FC Bažanti'], '#1c2230', '#e9edf3');
    var panelMat = new THREE.MeshLambertMaterial({ map:tex });
    var panel = new THREE.Mesh(new THREE.BoxGeometry(panelW, panelH, 0.05), panelMat);
    panel.position.set(0, postH*0.86, 0);
    panel.userData.isSignPanel = true;
    group.add(panel);
    return { group:group, topY: postH+0.1 };
  },

  facadePanel: function(p, fw, fd){
    // Modulární obkladový panel fasády — vizuálně "zazdívá" exteriér stadionu.
    // v22 (bod 3 zadání) — p.customColor/customText/customPhotoUrl nechají
    // hráče přebarvit obklad a nahradit klubové logo vlastním textem/fotkou
    // (viz openFacadeEditor/saveFacadeEditor, uloženo per-placement).
    var group = new THREE.Group();
    var mainColor = p.customColor ? hexStrToInt(p.customColor) : p.color;
    var width = fw-0.1, h = 2.6, depth = Math.min(fd-0.1, 0.5);
    var base = box(width, h, depth, mainColor); group.add(base);
    var panelN = Math.max(2, Math.round(width/0.55));
    for (var i=0;i<panelN;i++){
      var px = -width/2 + (i+0.5)*(width/panelN);
      var seam = box(0.02, h*0.94, depth+0.01, shadeInt(mainColor,-26)); seam.position.set(px-width/(panelN*2),0,0); group.add(seam);
      if (i % 2 === 0){
        var glassStrip = box(width/panelN*0.72, h*0.32, 0.03, C.glass, {transparent:true, opacity:0.45});
        glassStrip.position.set(px, h*0.2, depth/2+0.016); group.add(glassStrip);
      }
    }
    var crown = box(width*1.02, 0.16, depth*1.3, shadeInt(mainColor,20)); crown.position.y = h*0.5+0.08; group.add(crown);
    var logoTex;
    if (p.customPhotoUrl){
      logoTex = new THREE.TextureLoader().load(p.customPhotoUrl);
      logoTex.colorSpace = THREE.SRGBColorSpace;
    } else if (p.customText){
      logoTex = textPanelTexture([p.customText], '#0c0c12', intToHex(C.gold));
    } else {
      logoTex = textPanelTexture(['FC', 'BAŽANTI'], '#0c0c12', intToHex(C.gold));
    }
    var logo = new THREE.Mesh(new THREE.PlaneGeometry(width*0.5,0.4), new THREE.MeshBasicMaterial({map:logoTex}));
    logo.position.set(0, h*0.2, depth/2+0.03); group.add(logo);
    return { group:group, topY: h+0.16 };
  },

  busStop: function(p, fw, fd){
    var group = new THREE.Group();
    var w = Math.min(fw-0.2, 1.6), h = 1.05;
    var backWall = box(0.04, h, 0.9, p.color || C.steel); backWall.position.set(-w/2+0.02, 0, 0); group.add(backWall);
    if (!XRAY_ROOFS){ var roof = box(w, 0.05, 0.95, shadeInt(p.color||C.steel,-14)); roof.position.set(0, h, 0); group.add(roof); }
    var glassBack = box(0.02, h*0.7, 0.86, C.glass, {transparent:true, opacity:0.4}); glassBack.position.set(-w/2+0.045, h*0.36, 0); group.add(glassBack);
    var bench = box(w*0.7, 0.08, 0.24, C.woodDk); bench.position.set(0.05, 0.32, 0.28); group.add(bench);
    var postL = cyl(0.03,0.03,h,0x8a8f99); postL.position.set(w/2-0.05,0,0.45); group.add(postL);
    var postR = cyl(0.03,0.03,h,0x8a8f99); postR.position.set(w/2-0.05,0,-0.45); group.add(postR);
    var signTex = textPanelTexture(['MHD',''], '#101018', '#ffd35a');
    var sign = new THREE.Mesh(new THREE.PlaneGeometry(0.22,0.14), new THREE.MeshBasicMaterial({map:signTex}));
    sign.position.set(-w/2+0.05, h*0.85, 0.3); sign.rotation.y = Math.PI/2; group.add(sign);
    return { group:group, topY: h+0.1 };
  },

  /* Panoramatický výtah pro návštěvníky — prosklená šachta s kabinou, která
     se pomalu pohybuje nahoru/dolů (viz animateScenery -> userData.elevatorCab). */
  elevator: function(p, fw, fd){
    // Prosklená výtahová šachta se samostatnou kabinou, která pomalu jezdí
    // nahoru/dolů (viz animateScenery -> userData.elevatorCab). Stejná
    // konvence jako ostatní buildery: základna na y=0, model roste nahoru.
    var group = new THREE.Group();
    var h = p.vip ? 3.2 : 2.6;
    var w = Math.min(fw-0.2, 1.0), d = Math.min(fd-0.2, 1.0);
    var frameColor = p.color || C.steel;
    // Rohové nosné sloupy šachty.
    [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(function(c){
      var post = box(0.07, h, 0.07, frameColor);
      post.position.x = c[0]*(w/2-0.04); post.position.z = c[1]*(d/2-0.04);
      group.add(post);
    });
    // Prosklené stěny šachty ze všech čtyř stran.
    var glassColor = p.glass || C.glass;
    [0,1,2,3].forEach(function(side){
      var pane = box(side%2===0?w*0.86:0.03, h*0.94, side%2===0?0.03:d*0.86, glassColor, {transparent:true, opacity:0.42});
      pane.position.y = h*0.47;
      if (side===0) pane.position.z = d/2-0.02;
      else if (side===1) pane.position.x = w/2-0.02;
      else if (side===2) pane.position.z = -d/2+0.02;
      else pane.position.x = -w/2+0.02;
      group.add(pane);
    });
    // Vodicí kolejnice pro kabinu.
    var railL = box(0.04,h,0.04, shadeInt(frameColor,-16)); railL.position.x = -0.16; group.add(railL);
    var railR = box(0.04,h,0.04, shadeInt(frameColor,-16)); railR.position.x = 0.16; group.add(railR);
    // Kabina — samostatný mesh, animovaný nahoru/dolů v animateScenery().
    var cabH = h*0.24;
    var cab = box(w*0.72, cabH, d*0.72, p.vip ? C.gold : shadeInt(frameColor,20), {transparent:true, opacity:0.94});
    cab.position.y = cabH/2 + 0.08;
    group.add(cab);
    // v16 (bod 3 zadání) — "realny vytah ktery fakt jezdi... a oni se
    // oteviraji dvere a zaviraji a oni nastupuji a vystupuji": dřívější
    // jedna pevná deska nahrazena dvěma posuvnými křídly (viz
    // elevatorCyclePhase/animateScenery), + malá siluetová postava uvnitř
    // kabiny, viditelná jen ve fázi "dveře otevřené" (nástup/výstup).
    // v16 (bod 3 zadání) — "realny vytah ktery fakt jezdi... a oni se
    // oteviraji dvere a zaviraji a oni nastupuji a vystupuji": dřívější
    // jedna pevná deska nahrazena dvěma posuvnými křídly + malou
    // siluetovou postavou uvnitř kabiny (viditelnou jen ve fázi "dveře
    // otevřené"). Dveře i postava jsou DĚTI kabiny (cab.add), takže
    // automaticky jezdí nahoru/dolů spolu s ní (viz animateScenery
    // -> elevatorCyclePhase), beze změny vlastní logiky pohybu kabiny.
    var doorTravel = w*0.27;
    var cabDoorL = box(w*0.25, cabH*0.78, 0.02, 0x1a1a20);
    cabDoorL.position.set(-w*0.13, 0, d/2-0.015);
    cab.add(cabDoorL);
    var cabDoorR = box(w*0.25, cabH*0.78, 0.02, 0x1a1a20);
    cabDoorR.position.set(w*0.13, 0, d/2-0.015);
    cab.add(cabDoorR);
    var rider = new THREE.Group();
    var riderBody = box(0.09, cabH*0.9, 0.06, p.vip ? 0x8a4fd9 : 0x3b6fb0); riderBody.position.y = cabH*0.45; rider.add(riderBody);
    var riderHead = new THREE.Mesh(new THREE.SphereGeometry(0.05,8,7), mat(0xe9c9a0)); riderHead.position.y = cabH*0.98; rider.add(riderHead);
    rider.position.set(0, -cabH/2, 0);
    rider.visible = false;
    cab.add(rider);
    group.userData.elevatorCab = cab;
    group.userData.elevatorBaseY = cab.position.y;
    group.userData.elevatorRange = Math.max(0.2, h - cabH - 0.3);
    group.userData.elevatorDoorL = cabDoorL;
    group.userData.elevatorDoorR = cabDoorR;
    group.userData.elevatorDoorLBaseX = -w*0.13;
    group.userData.elevatorDoorRBaseX = w*0.13;
    group.userData.elevatorDoorTravel = doorTravel;
    group.userData.elevatorRider = rider;
    // Základna + přístřešek nahoře.
    var base = box(w*1.06, 0.08, d*1.06, shadeInt(frameColor,-24));
    group.add(base);
    if (!XRAY_ROOFS){ var roof = box(w*1.1, 0.08, d*1.1, shadeInt(frameColor,-10)); roof.position.y = h + 0.04; group.add(roof); }
    if (p.vip){
      var beacon = new THREE.Mesh(new THREE.SphereGeometry(0.05,6,6), mat(0xffd35a,{emissive:0x8a5a00}));
      beacon.position.y = h + 0.14; group.add(beacon);
    }
    return { group:group, topY: h + 0.2 };
  },

  // v11 (bod 5 zadani) - placovatelny asfaltovy pas: hrac jich polozi
  // nekolik za sebou od kraje pozemku k parkovisti a auta po nich pak
  // skutecne jezdi (viz carRoadRoute v sekci navstevniku).
  roadSegment: function(p, fw, fd){
    var group = new THREE.Group();
    var width = fw - 0.06, depth = fd - 0.06;
    var asphalt = box(width, 0.04, depth, p.color || 0x2f3136); asphalt.position.y = 0.02; group.add(asphalt);
    var stripe = box(width*0.06, 0.041, depth*0.6, 0xe8e8ee); stripe.position.y = 0.021; group.add(stripe);
    var curbColor = 0x9aa0ac;
    var curbL = box(0.06, 0.07, depth, curbColor); curbL.position.set(-width/2-0.02, 0.035, 0); group.add(curbL);
    var curbR = box(0.06, 0.07, depth, curbColor); curbR.position.set(width/2+0.02, 0.035, 0); group.add(curbR);
    return { group:group, topY: 0.12 };
  },

  // Zavora na vjezdu parkoviste - rameno se realisticky zvedne/sklopi
  // (viz animateScenery -> userData.barrierArmPivot), obsluzna budka s
  // pultem pro prirazenou obsluhu (viz interiorSeatPoint/isServicePostItem).
  barrierGate: function(p, fw, fd){
    var group = new THREE.Group();
    var postH = 0.9;
    var post = box(0.12, postH, 0.12, p.color || C.orange); post.position.set(-fw*0.28, postH/2, 0); group.add(post);
    var boothColor = shadeInt(p.color || C.orange, -55);
    var booth = box(0.34, 0.5, 0.34, boothColor); booth.position.set(fw*0.28, 0.25, -fd*0.16); group.add(booth);
    var boothGlass = box(0.26, 0.2, 0.03, 0x9fd7ff, {transparent:true, opacity:0.55}); boothGlass.position.set(fw*0.28, 0.4, -fd*0.16+0.18); group.add(boothGlass);
    var desk = box(0.26, 0.16, 0.16, 0x2a2a30); desk.position.set(fw*0.28, 0.08, -fd*0.16+0.2); group.add(desk);
    var armLen = fw*0.85;
    var armPivot = new THREE.Group();
    armPivot.position.set(-fw*0.28, postH*0.82, 0);
    var arm = box(armLen, 0.06, 0.07, 0xe8e8ee); arm.position.set(armLen/2, 0, 0); armPivot.add(arm);
    var stripeCount = 5;
    for (var s=0; s<stripeCount; s++){
      if (s % 2 === 1) continue;
      var st = box(armLen/stripeCount*0.9, 0.062, 0.072, 0xd94848);
      st.position.set((s+0.5)*(armLen/stripeCount), 0, 0);
      armPivot.add(st);
    }
    group.add(armPivot);
    var beacon = cyl(0.03,0.03,0.08, 0xff5a5a, {emissive:0x8a1a1a}); beacon.position.set(-fw*0.28, postH+0.05, 0); group.add(beacon);
    group.userData.barrierArmPivot = armPivot;
    return { group:group, topY: postH+0.15 };
  }
};

function buildBuildingGroup(item, pl){
  var fp = item.footprint || [1,1];
  var fw = fp[0]*TILE, fd = fp[1]*TILE;
  var builder = MODEL_BUILDERS[item.model.type];
  // Předáme název položky do model parametrů (p.label) — buildery jako
  // kiosk/foodStall ho použijí na cedule, aby byly stavby na první pohled
  // rozeznatelné jedna od druhé i když sdílejí stejný 3D tvar. v15 (bod 4
  // zadání) — navíc p.inRoom, když stavba stojí v předpřipraveném
  // místnostním slotu (viz pl.roomSlotId/ROOM_SLOTS) — builder pak
  // vynechá vlastní barevnou skořápku, zdi už má místnost sama.
  var modelParams = item.model;
  var inRoom = !!(pl && pl.roomSlotId);
  if (inRoom){
    // v20 — mistnostni sloty uz nemaji jednotnou velikost (viz
    // GROUND_ROOMS), takze vybaveni musi byt orezane na SKUTECNOU
    // velikost prirazeneho slotu, jinak by v malych mistnostech trcelo
    // skrz zdi.
    var roomSlot = roomSlotById(activeFloorId, pl.roomSlotId);
    if (roomSlot){ fw = roomSlot.w; fd = roomSlot.d; }
  }
  // v22 (bod 3 zadání) — vlastní barva/text/fotka fasády se uloží per-
  // placement (pl.facadeColor/facadeText/facadePhoto, viz
  // openFacadeEditor/saveFacadeEditor) a promítne se jen do TÉTO
  // konkrétní postavené fasády, ne do celého katalogu položek.
  var hasFacadeCustom = !!(pl && item.model && item.model.type === 'facadePanel' && (pl.facadeColor || pl.facadeText || pl.facadePhoto));
  if (modelParams && (!modelParams.hasOwnProperty('label') || inRoom || hasFacadeCustom)){
    modelParams = Object.create(item.model); // lehký clone se stejným prototypem — nemutuje originál v katalogu
    if (!item.model.hasOwnProperty('label')) modelParams.label = item.name;
    if (inRoom) modelParams.inRoom = true;
    if (hasFacadeCustom){
      if (pl.facadeColor) modelParams.customColor = pl.facadeColor;
      if (pl.facadeText) modelParams.customText = pl.facadeText;
      if (pl.facadePhoto) modelParams.customPhotoUrl = pl.facadePhoto;
    }
  }
  var res = builder ? builder(modelParams, fw, fd) : { group:new THREE.Group(), topY:0.4 };
  // Žádná trvale viditelná emoji bublina nad stavbou — model musí být
  // čitelný sám o sobě, jako u skutečného 3D stadionového komplexu. Malý
  // vektorový odznáček údržby/fronty (viz updateMaintenanceIcons, bod 15)
  // se objeví jen dočasně a jen když stavba skutečně potřebuje pozornost.
  res.group.userData.itemId = item.id;
  res.group.userData.topY = (res.topY !== undefined) ? res.topY : 1.4;
  res.group.scale.setScalar(BUILDING_SCALE);
  if (hasEntryExitMarkers(item)) addEntryExitMarkers(res.group, item.footprint || [1,1]);
  return res.group;
}
var NO_ENTRY_EXIT_MARKER_TYPES = {
  fence:1, flowerbed:1, bush:1, tree:1, bench:1, flag:1, scoreboard:1, banner:1,
  statue:1, fountain:1, ledPanel:1, cctvPole:1, floodlight:1, facadePanel:1,
  sign:1, busStop:1, gate:1, roadSegment:1, barrierGate:1
};
function hasEntryExitMarkers(item){
  // v16 (bod 1 zadání) — "vstup a východ u jednotlivých obchodů úplně
  // zrušit": jednotlivé stavby už nedostávají zelený/červený vstup-výstup
  // dekal na podlaze, ten teď existuje jen jednou, u hlavního vchodu
  // (viz buildArenaEnclosure -> threshold), ne u každého kiosku zvlášť.
  return false;
}
var _entryExitTexCache = {};
function entryExitMarkerTexture(kind){
  if (_entryExitTexCache[kind]) return _entryExitTexCache[kind];
  var cnv = document.createElement('canvas'); cnv.width = 96; cnv.height = 96;
  var g = cnv.getContext('2d');
  var isIn = kind === 'in';
  g.beginPath(); g.arc(48,48,38,0,Math.PI*2);
  g.fillStyle = isIn ? 'rgba(57,255,140,0.88)' : 'rgba(224,86,86,0.88)'; g.fill();
  g.lineWidth = 5; g.strokeStyle = isIn ? '#0e3d22' : '#3a0a0a'; g.stroke();
  g.fillStyle = isIn ? '#0e3d22' : '#3a0a0a';
  g.beginPath();
  if (isIn){ g.moveTo(48,26); g.lineTo(66,50); g.lineTo(54,50); g.lineTo(54,70); g.lineTo(42,70); g.lineTo(42,50); g.lineTo(30,50); }
  else { g.moveTo(48,70); g.lineTo(30,46); g.lineTo(42,46); g.lineTo(42,26); g.lineTo(54,26); g.lineTo(54,46); g.lineTo(66,46); }
  g.closePath(); g.fill();
  var tex = new THREE.CanvasTexture(cnv);
  _entryExitTexCache[kind] = tex;
  return tex;
}
// v16 (bod 2 zadání) — prázdný/nekoupený místnostní slot má být na první
// pohled čitelný jako "zavřeno / k pronájmu", ne holá šedá krabice bez
// kontextu (viz reference — prázdné gaty v Airport Manageru mají pásku
// přes vchod a cedulku). Diagonální výstražný pruh, jednou vygenerovaný
// a cachovaný stejně jako ostatní canvas textury v souboru.
var _closedShutterTex = null;
function closedShutterTexture(){
  if (_closedShutterTex) return _closedShutterTex;
  var cnv = document.createElement('canvas'); cnv.width = 128; cnv.height = 96;
  var g = cnv.getContext('2d');
  g.fillStyle = 'rgba(58,58,66,0.88)'; g.fillRect(0,0,128,96);
  g.strokeStyle = 'rgba(255,211,90,0.9)'; g.lineWidth = 10;
  for (var i=-96; i<160; i+=26){
    g.beginPath(); g.moveTo(i,96); g.lineTo(i+96,0); g.stroke();
  }
  g.strokeStyle = 'rgba(20,22,28,0.9)'; g.lineWidth = 4;
  g.strokeRect(4,4,120,88);
  var tex = new THREE.CanvasTexture(cnv);
  _closedShutterTex = tex;
  return tex;
}
function addEntryExitMarkers(group, fp){
  var extra = 0.22;
  var dist = (fp[1]*TILE/2 + extra) / BUILDING_SCALE;
  var wide = fp[0] >= 2;
  var lateral = (wide ? (fp[0]*TILE)/2*0.55 : 0.22) / BUILDING_SCALE;
  var size = 0.32 / BUILDING_SCALE;
  function place(kind, lx){
    var plane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: entryExitMarkerTexture(kind), transparent:true, depthWrite:false }));
    plane.rotation.x = -Math.PI/2;
    plane.position.set(lx, 0.02/BUILDING_SCALE, dist);
    plane.renderOrder = 4;
    group.add(plane);
  }
  place('in', -lateral);
  place('out', lateral);
}

/* --------------------------------------------------------------------
   14) GRID <-> SVĚT, KOLIZE, SPRÁVA PATRA
   -------------------------------------------------------------------- */

function gridOrigin(floor){ return { x:-(floor.gridW*TILE)/2, z:-(floor.gridD*TILE)/2 }; }
function gridToWorld(floor, gx, gy, w, d){
  var o = gridOrigin(floor);
  return { x:o.x + (gx + w/2)*TILE, z:o.z + (gy + d/2)*TILE };
}
function worldToGridContinuous(floor, wx, wz){
  var o = gridOrigin(floor);
  return { gx:(wx-o.x)/TILE, gy:(wz-o.z)/TILE };
}
// v12 (bod 2 zadani) — "modularni system slotu": komercni/servisni
// moduly (stanky, obcerstveni, toalety, pokladny, turnikety/ramy...) se
// pri pokladani/presouvani PRICHYTAVAJI na mrizku (stejnou, jakou uz od
// zacatku hry tise kresli grid linky v buildGroundTexture) misto zcela
// volneho spojiteho umisteni (to zustava pro dekorace, viz bod 4 zadani).
// Rotace se navic prichytava na 90 stupnu, at moduly pusobi jako uhledne
// srovnane "zaliv"/sloty, presne jak ukazuji referencni screenshoty.
// v15 (bod 4 zadání) — "žádné barevné krabice": kiosk/pizzeria/sushiBar/
// restroom teď musí stát v předpřipraveném místnostním slotu se skutečnými
// zdmi (viz ROOM_SLOTS/computeRoomSlots/buildRoomSlotsGroup níže) — jejich
// vlastní barevná skořápka (viz MODEL_BUILDERS.kiosk aj.) se u nich už
// nestaví (p.inRoom). Pokladna (model.tickets) je výmluvná výjimka —
// zůstává volně na mřížce v hale u vstupu, ne v obchodní místnosti.
// v21 (bod 6 zadání) — "všechna ostatní patra na stejném principu jako
// přízemí": dřív platilo jen pro přízemí/zázemí (rf===0||-1), teď
// stejné místnostní chování běží na VŠECH patrech s reálnými stěnami
// (viz generatePerimeterRooms), jen ne na Exteriéru (volná plocha, žádné
// místnosti — viz computeRoomSlots).
var ROOM_MODEL_TYPES = { kiosk:true, pizzeria:true, sushiBar:true, restroom:true };
function isRoomItem(item){
  var rf = item && (item.floor||0);
  return !!(item && item.model && ROOM_MODEL_TYPES[item.model.type] && !item.model.tickets && rf !== EXTERIOR_FLOOR_ID);
}
var ROOM_ITEM_COLLISION_SCALE = 0.6;
var SLOT_MODEL_TYPES = {
  kiosk:true, foodStall:true, pizzeria:true, sushiBar:true, restroom:true,
  securityBooth:true, turnstile:true, securityScanner:true, gate:true
};
function isSlotItem(item){
  if (!item || !item.model) return false;
  if (isRoomItem(item)) return false; // řeší se samostatně přes místnostní sloty (viz níže)
  return !!SLOT_MODEL_TYPES[item.model.type];
}
function snapToGridCenter(floor, x, z, fpW, fpD){
  var o = gridOrigin(floor);
  var gx = Math.round((x - o.x)/TILE - fpW/2);
  var gy = Math.round((z - o.z)/TILE - fpD/2);
  return gridToWorld(floor, gx, gy, fpW, fpD);
}
function snapRotToRightAngle(rot){ return Math.round(rot / (Math.PI/2)) * (Math.PI/2); }
function rectsOverlap(ax,ay,aw,ad,bx,by,bw,bd){
  return ax < bx+bw && ax+aw > bx && ay < by+bd && ay+ad > by;
}
/* --------------------------------------------------------------------
   14a) VOLNÉ POKLÁDÁNÍ (bod 4 zadání) — žádná mřížka. Umístění mají
   spojité světové souřadnice (x,z) + libovolnou rotaci (rot, radiány).
   Kolize řešíme jako OBB-vs-OBB (orientované obdélníky) přes SAT
   (separating axis theorem) — funguje pro libovolné natočení, objekty se
   smí "namáčknout" těsně vedle sebe (malá epsilon rezerva -0.02).
   -------------------------------------------------------------------- */
// v18 (bod 4 zadání) — "stavět i venku mimo hlavní budovu, spojitě": na
// přízemí (floor.id===0) je teď kolizně povolený i úzký prstenec HNED ZA
// obvodovou zdí (viz buildArenaEnclosure — ta zůstává přesně na svém
// místě, tahle funkce jen rozšiřuje hranici pro POKLÁDÁNÍ staveb, ne
// polohu zdi samotné). Venkovní katalogové položky (cat:'exterier', teď
// floor:0 místo dřívějšího floor:4 — viz SHOP_ITEMS) se tak dají stavět
// přímo v souvislé ploše obtáčející halu, ne jen na oddělené záložce.
var EXT_BUILD_RING = 9.0; // world units — hloubka nového venkovního prstence
function floorHalfExtents(floor){
  var ring = (floor.id === 0) ? EXT_BUILD_RING : 0;
  return { hw: floor.gridW*TILE/2 + ring, hd: floor.gridD*TILE/2 + ring };
}
function pitchWorldRect(floor){
  var o = gridOrigin(floor);
  var pr = pitchRectCells();
  return {
    x0: o.x + pr.x0*TILE, z0: o.z + pr.y0*TILE,
    x1: o.x + (pr.x1+1)*TILE, z1: o.z + (pr.y1+1)*TILE
  };
}
function obbCorners(x, z, hw, hd, rot){
  var cs = Math.cos(rot||0), sn = Math.sin(rot||0);
  var loc = [[-hw,-hd],[hw,-hd],[hw,hd],[-hw,hd]];
  var out = [];
  for (var i=0;i<4;i++){
    var lx = loc[i][0], lz = loc[i][1];
    out.push({ x: x + lx*cs + lz*sn, z: z - lx*sn + lz*cs });
  }
  return out;
}
function satOverlap(cornersA, cornersB){
  var polys = [cornersA, cornersB];
  for (var p=0; p<2; p++){
    var poly = polys[p];
    for (var i=0;i<4;i++){
      var p1 = poly[i], p2 = poly[(i+1)%4];
      var edgeX = p2.x-p1.x, edgeZ = p2.z-p1.z;
      var axisX = -edgeZ, axisZ = edgeX;
      var len = Math.hypot(axisX,axisZ) || 1;
      axisX/=len; axisZ/=len;
      var minA=Infinity,maxA=-Infinity,minB=Infinity,maxB=-Infinity;
      for (var j=0;j<4;j++){ var dp=cornersA[j].x*axisX+cornersA[j].z*axisZ; if(dp<minA)minA=dp; if(dp>maxA)maxA=dp; }
      for (var k=0;k<4;k++){ var dq=cornersB[k].x*axisX+cornersB[k].z*axisZ; if(dq<minB)minB=dq; if(dq>maxB)maxB=dq; }
      if (maxA < minB || maxB < minA) return false;
    }
  }
  return true;
}
// v6 update (bod 4 zadání) — "Cesty mají vlastní kolize – nelze na ně nic
// postavit." Každý nakreslený úsek cesty se pro účely kolize chová jako
// tenký OBB (obdélník o šířce povrchu + malá rezerva) — znovu použije
// stejný obbCorners/satOverlap aparát jako kolize budov výš.
function pathSegmentObb(a, b, surfWidth){
  var dx = b.x-a.x, dz = b.z-a.z, len = Math.hypot(dx,dz);
  if (len < 0.001) return null;
  var midx = (a.x+b.x)/2, midz = (a.z+b.z)/2;
  var rot = Math.atan2(dx, dz); // stejná konvence jako buildPathSegmentMesh
  return obbCorners(midx, midz, surfWidth/2, len/2, rot);
}
function overlapsAnyPath(floorId, corners, marginOverride){
  var list = (state.paths && state.paths[floorId]) || [];
  var margin = marginOverride===undefined ? PATH_COLLISION_MARGIN : marginOverride;
  for (var p=0; p<list.length; p++){
    var path = list[p];
    var surf = PATH_SURFACES[path.surface] || PATH_SURFACES.dirt;
    for (var j=0; j<path.points.length-1; j++){
      var segCorners = pathSegmentObb(path.points[j], path.points[j+1], surf.width + margin);
      if (segCorners && satOverlap(corners, segCorners)) return true;
    }
  }
  return false;
}
// Je volné umístění fw×fd (world jednotky) v bodě x,z s rotací rot? ignoreIdx
// vynechá placement na daném indexu (přesun nástrojem lopatičky, bod 5).
function spotFree(floorId, x, z, rot, fw, fd, ignoreIdx, collisionScale, onPathMode){
  var floor = floorById(floorId);
  var fx = floorHalfExtents(floor);
  // v7 (bod 4 zadani) - kolize podle skutecne (zmensene) velikosti
  // modelu (BUILDING_SCALE), ne podle plne velikosti mrizkove bunky,
  // aby slo stavet bez zbytecnych mezer. v8 (bod 6 zadání) — navíc
  // per-typový collisionScale (viz MODEL_COLLISION_SCALE) pro štíhlé
  // dekorace, ať jejich box odpovídá reálnému tvaru, ne celé buňce.
  var cs = collisionScale || 1;
  var hw = (fw*BUILDING_SCALE*cs)/2 - 0.02, hd = (fd*BUILDING_SCALE*cs)/2 - 0.02;
  var corners = obbCorners(x, z, hw, hd, rot);
  for (var i=0;i<4;i++){
    if (corners[i].x < -fx.hw || corners[i].x > fx.hw || corners[i].z < -fx.hd || corners[i].z > fx.hd) return false;
  }
  if (floor.pitch){
    var pr = pitchWorldRect(floor);
    var pitchCorners = [ {x:pr.x0,z:pr.z0},{x:pr.x1,z:pr.z0},{x:pr.x1,z:pr.z1},{x:pr.x0,z:pr.z1} ];
    if (satOverlap(corners, pitchCorners)) return false;
  }
  // v9 (bod 3 zadání) — "některé prvky se pokládají přímo na cestu":
  // turnikety/rámy (onPathMode) smí, a pokud patro už nějakou cestu má, i
  // MUSÍ ležet na její vozovce — přesný opak běžných staveb (else větev),
  // které na cestu nikdy nesmí.
  if (onPathMode){
    var hasAnyPath = ((state.paths && state.paths[floorId]) || []).length > 0;
    if (hasAnyPath && !overlapsAnyPath(floorId, corners, PATH_ONMOUNT_MARGIN)) return false;
  } else if (overlapsAnyPath(floorId, corners)) return false; // bod 4 zadání — na cestu nelze nic postavit
  var list = state.placements[floorId] || [];
  for (var i2=0;i2<list.length;i2++){
    if (i2 === ignoreIdx) continue;
    var pl = list[i2];
    var pi = itemById(pl.itemId);
    if (!pi || !pi.footprint) continue;
    var oScale = itemCollisionScale(pi);
    var ohw = (pi.footprint[0]*TILE*BUILDING_SCALE*oScale)/2 - 0.02, ohd = (pi.footprint[1]*TILE*BUILDING_SCALE*oScale)/2 - 0.02;
    var oCorners = obbCorners(pl.x, pl.z, ohw, ohd, pl.rot||0);
    if (satOverlap(corners, oCorners)) return false;
  }
  return true;
}
function referenceZoneWorld(floorId){
  var floor = floorById(floorId);
  var fx = floorHalfExtents(floor);
  if (floor.pitch){
    var pr = pitchWorldRect(floor);
    return { x0:pr.x0, x1:pr.x1, z0:pr.z0, z1:pr.z1 };
  }
  var mx = fx.hw*0.44, mz = fx.hd*0.44;
  return { x0:-mx, x1:mx, z0:-mz, z1:mz };
}
function computeFacingAngleXZ(floorId, x, z){
  var zone = referenceZoneWorld(floorId);
  var dirX = 0, dirZ = 0;
  if (x < zone.x0) dirX = 1; else if (x > zone.x1) dirX = -1;
  if (z < zone.z0) dirZ = 1; else if (z > zone.z1) dirZ = -1;
  if (dirX === 0 && dirZ === 0){
    var toX0 = x - zone.x0, toX1 = zone.x1 - x, toZ0 = z - zone.z0, toZ1 = zone.z1 - z;
    var minD = Math.min(toX0, toX1, toZ0, toZ1);
    if (minD === toX0) dirX = -1; else if (minD === toX1) dirX = 1;
    else if (minD === toZ0) dirZ = -1; else dirZ = 1;
  }
  return Math.atan2(dirX, dirZ);
}
// Hledání první volné pozice pro čerstvě otevřený placement mode — hrubě
// prohledá plochu po kroku TILE (jen jako rozumný startovní bod, hráč pak
// stavbu přetáhne úplně kamkoliv — viz startPlacement/moveGhostToPointer).
function findFirstFreeSpotOnPath(floorId, fw, fd, collisionScale){
  // v9 (bod 3 zadání) — pro prvky, které MUSÍ ležet na cestě (turnikety,
  // rámy), hledáme volné místo podél existující sítě cest (vzorkujeme
  // každý úsek po 0.5m, ve dvou orientacích — podél a napříč cesty), ne
  // po pravidelné mřížce jako běžné budovy — ta by cestu skoro nikdy
  // netrefila přesně.
  var list = (state.paths && state.paths[floorId]) || [];
  var STEP = 0.5;
  for (var p=0;p<list.length;p++){
    var pts = list[p].points || [];
    for (var j=0;j<pts.length-1;j++){
      var a = pts[j], b = pts[j+1];
      var dx = b.x-a.x, dz = b.z-a.z, len = Math.hypot(dx,dz);
      if (len < 0.05) continue;
      var rot = Math.atan2(dx, dz);
      var steps = Math.max(1, Math.floor(len/STEP));
      for (var s=0; s<=steps; s++){
        var t = s/steps;
        var x = a.x + dx*t, z = a.z + dz*t;
        if (spotFree(floorId, x, z, rot, fw, fd, -1, collisionScale, true)) return { x:x, z:z, rot:rot };
        var rot2 = rot + Math.PI/2;
        if (spotFree(floorId, x, z, rot2, fw, fd, -1, collisionScale, true)) return { x:x, z:z, rot:rot2 };
      }
    }
  }
  return null;
}
function findFirstFreeSpot(floorId, fw, fd, collisionScale, onPathMode){
  if (onPathMode){
    var hasAnyPath = ((state.paths && state.paths[floorId]) || []).length > 0;
    if (hasAnyPath){
      var onPathSpot = findFirstFreeSpotOnPath(floorId, fw, fd, collisionScale);
      if (onPathSpot) return onPathSpot;
    }
  }
  var floor = floorById(floorId);
  var fx = floorHalfExtents(floor);
  for (var z=-fx.hd+fd/2; z<=fx.hd-fd/2+0.001; z+=TILE){
    for (var x=-fx.hw+fw/2; x<=fx.hw-fw/2+0.001; x+=TILE){
      var rot = computeFacingAngleXZ(floorId, x, z);
      if (spotFree(floorId, x, z, rot, fw, fd, -1, collisionScale, onPathMode)) return { x:x, z:z, rot:rot };
    }
  }
  return null;
}
function constructionDurationMs(item){
  var fp = item.footprint || [1,1];
  var area = fp[0]*fp[1];
  if (item.noPlacement || area < 4) return 0;
  return Math.min(240000, 25000 + area*9000);
}
function constructionReadyAt(item){
  var dur = constructionDurationMs(item);
  return dur > 0 ? (Date.now() + dur) : 0;
}
function buildConstructionSiteGroup(fw, fd){
  var group = new THREE.Group();
  var baseH = 0.06;
  var base = box(fw*0.96, baseH, fd*0.96, 0x5a4a32);
  base.position.y = baseH/2; group.add(base);
  var cnv = document.createElement('canvas'); cnv.width = 64; cnv.height = 64;
  var cg = cnv.getContext('2d');
  cg.fillStyle = '#e8b23a'; cg.fillRect(0,0,64,64);
  cg.strokeStyle = 'rgba(30,20,5,0.55)'; cg.lineWidth = 11;
  for (var i=-64;i<128;i+=22){ cg.beginPath(); cg.moveTo(i,64); cg.lineTo(i+64,0); cg.stroke(); }
  var tarpTex = new THREE.CanvasTexture(cnv);
  tarpTex.wrapS = tarpTex.wrapT = THREE.RepeatWrapping;
  tarpTex.repeat.set(Math.max(1,fw/1.6), Math.max(1,fd/1.6));
  var tarpH = Math.min(1.6, 0.5 + Math.max(fw,fd)*0.14);
  var tarp = new THREE.Mesh(new THREE.BoxGeometry(fw*0.92, tarpH, fd*0.92), new THREE.MeshLambertMaterial({ map:tarpTex }));
  tarp.position.y = baseH + tarpH/2;
  group.add(tarp);
  [[-1,-1],[1,-1],[1,1],[-1,1]].forEach(function(c){
    var pole = cyl(0.05,0.07,0.5,0xff7a1f);
    pole.position.set(c[0]*fw*0.46, 0.25, c[1]*fd*0.46);
    group.add(pole);
  });
  group.userData.topY = baseH + tarpH + 0.1;
  return group;
}

/* --------------------------------------------------------------------
   14b) AUTOMATICKÁ ORIENTACE STAVEB
   Každý model je modelován tak, že jeho "přední" (otevřená/vstupní) strana
   směřuje po ose lokálního +Z (viz konvence v MODEL_BUILDERS — sedačky,
   pulty, dveře a vitríny jsou vždy na straně +Z). Aby tribuny, stánky
   i doplňky vždy logicky navazovaly na okolí (žádné náhodné otočení),
   spočítáme pro každou umístěnou stavbu úhel natočení tak, aby přední
   strana mířila směrem k referenčnímu bodu — středu hřiště na přízemí,
   nebo středu patra na ostatních podlažích. Buňky mimo referenční
   obdélník v obou osách (rohy) dostanou diagonální natočení (45°), takže
   rohové tribuny plynule navazují na obě sousední řady místo trčení
   jedním směrem.
   -------------------------------------------------------------------- */
function referenceZone(floorId){
  var floor = floorById(floorId);
  if (floor.pitch){
    var pr = pitchRectCells();
    return { x0:pr.x0, x1:pr.x1+1, y0:pr.y0, y1:pr.y1+1 };
  }
  // Bez hřiště: referenční zóna je centrální třetina patra — stavby na
  // obvodu se tak přirozeně natočí dovnitř, k sobě navzájem.
  var mx = floor.gridW*0.28, my = floor.gridD*0.28;
  return { x0:mx, x1:floor.gridW-mx, y0:my, y1:floor.gridD-my };
}
function computeFacingAngle(floorId, gx, gy, w, d){
  var zone = referenceZone(floorId);
  var bx = gx + w/2, by = gy + d/2;
  var dirX = 0, dirY = 0;
  if (bx < zone.x0) dirX = 1; else if (bx > zone.x1) dirX = -1;
  if (by < zone.y0) dirY = 1; else if (by > zone.y1) dirY = -1;
  if (dirX === 0 && dirY === 0){
    // Uvnitř referenční zóny (nebo přesně na hraně) — najdi nejbližší okraj.
    var toX0 = bx - zone.x0, toX1 = zone.x1 - bx, toY0 = by - zone.y0, toY1 = zone.y1 - by;
    var minD = Math.min(toX0, toX1, toY0, toY1);
    if (minD === toX0) dirX = -1; else if (minD === toX1) dirX = 1;
    else if (minD === toY0) dirY = -1; else dirY = 1;
  }
  return Math.atan2(dirX, dirY);
}

function disposeObject3D(obj){
  obj.traverse(function(o){
    // THREE.Sprite sdílí jednu statickou geometrii napříč VŠEMI instancemi
    // v celém three.js modulu (viz badge odznáčky, bod 15) — zahodit ji by
    // rozbilo vykreslování všech ostatních sprite objektů ve hře, ne jen
    // tenhle. Sdílené badge textury (_badgeTexCache) ze stejného důvodu
    // taky nikdy nemažeme.
    if (o.isSprite) return;
    if (o.geometry) o.geometry.dispose();
    if (o.material && o.material.map && o.material.map.dispose && o.material.__ownTexture) o.material.map.dispose();
  });
}

var activeFloorId = 0;
var floorRoot = new THREE.Group(); scene.add(floorRoot);
var groundMesh = null;
var buildingsGroup = new THREE.Group(); floorRoot.add(buildingsGroup);
var roadConnectorsGroup = null; // v24 (bod 5 zadání) — automatické přípojky parkovišť k hlavní silnici, viz buildParkingRoadConnectors
var visitorsGroup = new THREE.Group(); floorRoot.add(visitorsGroup); // viz bod 15) NÁVŠTĚVNÍCI
var groundTexCache = {};
var placedGroups = []; // paralelní pole k state.placements[activeFloorId], THREE.Group instance

function clearGroundCache(){
  for (var k in groundTexCache){ groundTexCache[k].dispose(); }
  groundTexCache = {};
}
var lastTierId = -1;

/* --------------------------------------------------------------------
   14a-bis) BRANKY NA HŘIŠTI (v22, bod 3 zadání) — vykreslí se přímo na
   obou brankových čarách (viz pitchRectCells), ne jako grid placement.
   Vždy je vidět aspoň základní (tier 0, zdarma) pár branek, ať hřiště
   nikdy nevypadá rozestavěné; nejvyšší vlastněná úroveň z GOAL_ITEMS
   (goalTraining/goalClub/goalPremium/goalPro) přebije vzhled obou branek
   najednou. Rozměry jsou autorské ve "finální" velikosti (stejná
   konvence jako fanFigure) — group se přidává přímo do buildingsGroup
   BEZ BUILDING_SCALE, stejně jako fanFigure ve visitorsGroup.
   -------------------------------------------------------------------- */
var GOAL_TIER_STYLE = {
  0: { postColor:0xd7dbe2, sponsor:false, led:false, label:null },
  1: { postColor:0xe9edf3, sponsor:false, led:false, label:null },
  2: { postColor:0xffffff, sponsor:false, led:false, label:null },
  3: { postColor:0xffd35a, sponsor:true,  led:false, label:'SPONZOR' },
  4: { postColor:0x39ff8c, sponsor:true,  led:true,  label:'VAR LINE' }
};
function buildGoalGroup(tierRank, faceSign){
  var style = GOAL_TIER_STYLE[tierRank] || GOAL_TIER_STYLE[0];
  var group = new THREE.Group();
  var goalW = 2.0, goalH = 0.72, netDepth = faceSign * 0.55;
  var postL = cyl(0.035,0.035, goalH, style.postColor); postL.position.set(-goalW/2, goalH/2, 0); group.add(postL);
  var postR = cyl(0.035,0.035, goalH, style.postColor); postR.position.set(goalW/2, goalH/2, 0); group.add(postR);
  var bar = box(goalW+0.07, 0.045, 0.045, style.postColor); bar.position.set(0, goalH, 0); group.add(bar);
  var netOpts = { transparent:true, opacity:0.38 };
  var backNet = box(goalW, goalH, 0.015, 0xf4f6fa, netOpts);
  backNet.position.set(0, goalH/2, netDepth); group.add(backNet);
  var topNet = box(goalW, Math.abs(netDepth)*1.05, 0.015, 0xf4f6fa, netOpts);
  topNet.position.set(0, goalH*0.98, netDepth*0.5);
  topNet.rotation.x = faceSign>0 ? -0.55 : 0.55;
  group.add(topNet);
  var sideNetL = box(Math.abs(netDepth)*1.05, goalH, 0.015, 0xf4f6fa, netOpts);
  sideNetL.position.set(-goalW/2, goalH/2, netDepth*0.5); sideNetL.rotation.y = Math.PI/2; group.add(sideNetL);
  var sideNetR = box(Math.abs(netDepth)*1.05, goalH, 0.015, 0xf4f6fa, netOpts);
  sideNetR.position.set(goalW/2, goalH/2, netDepth*0.5); sideNetR.rotation.y = Math.PI/2; group.add(sideNetR);
  if (style.sponsor){
    var tex = textPanelTexture([style.label||'SPONZOR',''], '#0c0c12', intToHex(C.gold));
    var plate = new THREE.Mesh(new THREE.PlaneGeometry(goalW*0.55,0.16), new THREE.MeshBasicMaterial({map:tex}));
    plate.position.set(0, goalH+0.14, 0); group.add(plate);
  }
  if (style.led){
    var led = box(goalW+0.1, 0.02, 0.05, 0x39ff8c, { transparent:true, opacity:0.9 });
    led.position.set(0, 0.015, faceSign*0.03); group.add(led);
  }
  return group;
}
function ownedGoalTierRank(){
  var p = state && state.purchases;
  if (!p) return 0;
  if (p.goalPro > 0) return 4;
  if (p.goalPremium > 0) return 3;
  if (p.goalClub > 0) return 2;
  if (p.goalTraining > 0) return 1;
  return 0;
}
var pitchGoalsGroup = null;
function updatePitchGoals(){
  if (pitchGoalsGroup){ buildingsGroup.remove(pitchGoalsGroup); disposeObject3D(pitchGoalsGroup); pitchGoalsGroup = null; }
  if (activeFloorId !== 0) return;
  var floor = floorById(0);
  if (!floor || !floor.pitch) return;
  var rank = ownedGoalTierRank();
  var o = gridOrigin(floor);
  var pr = pitchRectCells();
  var cx = o.x + ((pr.x0 + pr.x1 + 1)/2) * TILE;
  var zNorth = o.z + pr.y0 * TILE;
  var zSouth = o.z + (pr.y1 + 1) * TILE;
  var group = new THREE.Group();
  var gN = buildGoalGroup(rank, -1); gN.position.set(cx, 0, zNorth); group.add(gN);
  var gS = buildGoalGroup(rank, 1); gS.position.set(cx, 0, zSouth); group.add(gS);
  buildingsGroup.add(group);
  pitchGoalsGroup = group;
}

/* --------------------------------------------------------------------
   13c) v23 (bod 5 zadání) — DVEŘE HLAVNÍHO VCHODU. Stejný princip jako
   buildGoalGroup/updatePitchGoals výš — mimo běžný placement systém
   (noPlacement), přidává se přímo do buildingsGroup a přepočítává na
   konci rebuildBuildings() podle nejvyšší vlastněné úrovně. Portál v
   jižní zdi (viz buildArenaEnclosure/GATE_HALF) zůstává jako pevný
   rám/sloupky — tahle skupina do něj jen vloží pohyblivá křídla.
   -------------------------------------------------------------------- */
var ENTRANCE_DOOR_TIERS = ['entranceDoorWood','entranceDoorGlass','entranceDoorPremium'];
function ownedEntranceDoorTierRank(){
  var p = state && state.purchases;
  if (!p) return 0;
  if (p.entranceDoorPremium > 0) return 3;
  if (p.entranceDoorGlass > 0) return 2;
  if (p.entranceDoorWood > 0) return 1;
  return 0;
}
function buildEntranceDoorGroup(tierRank){
  var GATE_HALF = 2.6, portalH = 3.9, postT = 0.32;
  var group = new THREE.Group();
  var leaves = [];
  if (tierRank === 1){
    // Dřevěná dvoukřídlá vrata — každé křídlo se otáčí kolem svého sloupku.
    var leafW = GATE_HALF - postT*0.55, leafH = portalH*0.8;
    [-1,1].forEach(function(side){
      var pivot = new THREE.Group();
      pivot.position.set(side*postT*0.5, 0, 0);
      var leaf = box(leafW, leafH, 0.08, C.woodDk);
      leaf.position.set(side*leafW/2, leafH/2, 0);
      var plank = box(leafW*0.92, leafH*0.06, 0.09, shadeInt(C.woodDk,-14));
      plank.position.set(side*leafW/2, leafH*0.55, 0.01); leaf.add(plank);
      pivot.add(leaf);
      group.add(pivot);
      leaves.push({ pivot:pivot, type:'swing', openSign:-side });
    });
  } else if (tierRank === 2){
    var slideW = GATE_HALF*0.92, leafH2 = portalH*0.86;
    [-1,1].forEach(function(side){
      var leaf = box(slideW, leafH2, 0.05, C.glass, { transparent:true, opacity:0.5 });
      var frameTop = box(slideW, 0.05, 0.09, C.steel);
      frameTop.position.y = leafH2/2; leaf.add(frameTop);
      leaf.position.set(side*slideW*0.5, leafH2/2, 0);
      group.add(leaf);
      leaves.push({ mesh:leaf, type:'slide', baseX: side*slideW*0.5, dir:side, travel: slideW*0.9 });
    });
  } else if (tierRank >= 3){
    var slideW3 = GATE_HALF*0.92, leafH3 = portalH*0.9;
    [-1,1].forEach(function(side){
      var leaf = box(slideW3, leafH3, 0.08, C.darkPanel);
      var led = box(slideW3*0.88, 0.05, 0.02, C.green, { transparent:true, opacity:0.9 });
      led.position.set(0, leafH3*0.42, 0.05); leaf.add(led);
      var led2 = led.clone(); led2.position.y = leafH3*0.15; leaf.add(led2);
      leaf.position.set(side*slideW3*0.5, leafH3/2, 0);
      group.add(leaf);
      leaves.push({ mesh:leaf, type:'slide', baseX: side*slideW3*0.5, dir:side, travel: slideW3*0.95 });
    });
  }
  return { group:group, leaves:leaves };
}
var entranceDoorGroup = null;
var entranceDoorAnim = { leaves:null, openAmt:0, doorZ:0 };
function updateEntranceDoor(){
  if (entranceDoorGroup){ buildingsGroup.remove(entranceDoorGroup); disposeObject3D(entranceDoorGroup); entranceDoorGroup = null; }
  entranceDoorAnim.leaves = null;
  if (activeFloorId !== 0) return;
  var tierRank = ownedEntranceDoorTierRank();
  if (tierRank <= 0) return;
  var floor = floorById(0);
  if (!floor) return;
  var halfD = floor.gridD*TILE/2, offset = 1.0;
  var built = buildEntranceDoorGroup(tierRank);
  built.group.position.set(0, 0, halfD+offset);
  buildingsGroup.add(built.group);
  entranceDoorGroup = built.group;
  entranceDoorAnim.leaves = built.leaves;
  entranceDoorAnim.doorZ = halfD+offset;
}
// Otevře se, když se libovolné auto/chodec (návštěvník) přiblíží k
// portálu, zavře se zase s malým zpožděním poté, co odejde — stejná
// plynulá lerp animace jako u zavory (viz animateScenery/barrierArmPivot).
function tickEntranceDoor(dtSec){
  if (!entranceDoorAnim.leaves || !entranceDoorAnim.leaves.length) return;
  var doorZ = entranceDoorAnim.doorZ;
  var near = false;
  for (var i=0;i<visitors.length;i++){
    var v = visitors[i];
    if (v.car && Math.abs(v.car.position.z-doorZ) < 3.5 && Math.abs(v.car.position.x) < 4){ near = true; break; }
    if (v.person && v.person.visible && Math.abs(v.person.position.z-doorZ) < 3 && Math.abs(v.person.position.x) < 3.5){ near = true; break; }
  }
  var target = near ? 1 : 0;
  var wasClosed = entranceDoorAnim.openAmt < 0.05;
  var wasOpen = entranceDoorAnim.openAmt > 0.95;
  entranceDoorAnim.openAmt += (target-entranceDoorAnim.openAmt) * Math.min(1, dtSec*3.2);
  if (target === 1 && wasClosed) AudioSys.playSfx('doorOpen');
  if (target === 0 && wasOpen) AudioSys.playSfx('doorClose');
  var amt = entranceDoorAnim.openAmt;
  for (var j=0;j<entranceDoorAnim.leaves.length;j++){
    var lf = entranceDoorAnim.leaves[j];
    if (lf.type === 'swing') lf.pivot.rotation.y = lf.openSign * amt * 1.35;
    else if (lf.type === 'slide') lf.mesh.position.x = lf.baseX + lf.dir*amt*lf.travel;
  }
}


/* --------------------------------------------------------------------
   v39 (2026-09-29, pre-App-Store perf audit) — STATIC MESH BAKING.
   Measured on a level-14+ save: ~13 800 separate THREE.Mesh objects (each with its OWN
   geometry) = ~10 800 WebGL draw calls per frame; ~11 600 of them came from the ~520
   placed buildings alone (~22 tiny boxes/cylinders per building). Mobile GPUs/drivers are
   bound by draw-call count, not triangles (whole scene is only ~190k tris), so this is
   what made the stadium stutter as the player built more. bakeStaticMeshes() merges every
   plain static Mesh of one building into ONE mesh per (material, attribute layout) — same
   materials, same look, same picking (raycast still walks up to the building Group), but
   typically 22 draw calls -> 3-6. Anything the game animates or edits later is left alone:
   objects referenced from any userData (elevator cab/doors, barrier arm, wave mesh,
   sign panel, LED screen…), everything under them, meshes carrying their own userData,
   sprites, skinned/instanced meshes and multi-material meshes.
   -------------------------------------------------------------------- */
var _bakeVCMat = null;
function _bakeSharedVCMaterial(){
  if (!_bakeVCMat) _bakeVCMat = new THREE.MeshLambertMaterial({ vertexColors:true, flatShading:true });
  return _bakeVCMat;
}
// "Plain" = exactly what mat() produces for an opaque box/cylinder: flat-shaded Lambert, no texture,
// no emissive, fully opaque. Those can share ONE vertex-coloured material (colour baked per vertex),
// so a whole building collapses to ~1 draw call instead of one per distinct colour.
function _bakeIsPlain(m){
  return !!(m && m.isMeshLambertMaterial && m.flatShading && !m.vertexColors && !m.map && !m.alphaMap && !m.emissiveMap &&
    !m.transparent && m.opacity === 1 && m.side === THREE.FrontSide && !m.wireframe && m.emissive && m.emissive.getHex() === 0 && m.visible !== false);
}
var _bakeMat = new THREE.Matrix4(), _bakeInv = new THREE.Matrix4(), _bakeNrm = new THREE.Matrix3(), _bakeV = new THREE.Vector3();
function bakeStaticMeshes(root){
  if (!root) return root;
  root.updateMatrixWorld(true);
  _bakeInv.copy(root.matrixWorld).invert();

  // 1) protected = everything the game keeps a handle on (+ descendants)
  var protectedSet = new Set();
  var protect = function(o){ o.traverse(function(x){ protectedSet.add(x); }); };
  root.traverse(function(o){
    var ud = o.userData;
    if (!ud) return;
    for (var k in ud){
      var v = ud[k];
      if (v && v.isObject3D) protect(v);
    }
  });

  // 2) collect bakeable meshes grouped by material + layout
  var buckets = {}, order = [];
  var bakeable = [];
  root.traverse(function(o){
    if (o === root || !o.isMesh || o.isSkinnedMesh || o.isInstancedMesh) return;
    if (protectedSet.has(o)) return;
    if (Array.isArray(o.material) || !o.material || !o.geometry) return;
    if (o.userData && Object.keys(o.userData).length) return;
    var geo = o.geometry, pos = geo.attributes && geo.attributes.position;
    if (!pos || pos.itemSize !== 3 || pos.isInterleavedBufferAttribute) return;
    // (BoxGeometry/CylinderGeometry carry per-face `groups`; with a single material they are ignored by the renderer, so they are safe to merge)
    // every ancestor up to root must be visible (invisible sub-trees stay as they are)
    var a = o, vis = true;
    while (a && a !== root){ if (!a.visible){ vis = false; break; } a = a.parent; }
    if (!vis) return;
    var sig = '';
    for (var name in geo.attributes){
      var at = geo.attributes[name];
      if (at.isInterleavedBufferAttribute || !(at.array instanceof Float32Array)) return;
      sig += name + at.itemSize + ',';
    }
    if (geo.morphAttributes && Object.keys(geo.morphAttributes).length) return;
    var plain = _bakeIsPlain(o.material);
    if (plain) sig = 'VC';
    var key = (plain ? 'VC' : o.material.uuid) + '|' + sig + (geo.index ? 'i' : 'n') + '|' + o.renderOrder + '|' + (o.frustumCulled ? 1 : 0);
    if (!buckets[key]){ buckets[key] = { material:(plain ? _bakeSharedVCMaterial() : o.material), plain:plain, sig:sig, indexed:!!geo.index, renderOrder:o.renderOrder, meshes:[] }; order.push(key); }
    buckets[key].meshes.push(o);
    bakeable.push(o);
  });
  if (bakeable.length < 2) return root;

  // 3) merge each bucket
  for (var bi=0; bi<order.length; bi++){
    var b = buckets[order[bi]];
    if (b.meshes.length < 2) continue; // nothing to gain
    var names = b.plain ? ['position','color'] : Object.keys(b.meshes[0].geometry.attributes);
    var vCount = 0, iCount = 0;
    for (var mi=0; mi<b.meshes.length; mi++){
      var g0 = b.meshes[mi].geometry;
      vCount += g0.attributes.position.count;
      iCount += b.indexed ? g0.index.count : 0;
    }
    var outAttr = {};
    for (var ni=0; ni<names.length; ni++){
      var srcA = b.meshes[0].geometry.attributes[names[ni]] || { itemSize:3, normalized:false };
      outAttr[names[ni]] = { size:srcA.itemSize, arr:new Float32Array(vCount * srcA.itemSize), norm:srcA.normalized };
    }
    var outIdx = b.indexed ? (vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount)) : null;
    var vOff = 0, iOff = 0;
    for (var mj=0; mj<b.meshes.length; mj++){
      var m = b.meshes[mj], geo = m.geometry;
      _bakeMat.multiplyMatrices(_bakeInv, m.matrixWorld);
      _bakeNrm.getNormalMatrix(_bakeMat);
      var flip = _bakeMat.determinant() < 0;
      var cnt = geo.attributes.position.count;
      for (var nj=0; nj<names.length; nj++){
        var nm = names[nj], dst = outAttr[nm].arr;
        if (nm === 'color' && b.plain){
          var mc = m.material.color, cb = (vOff)*3;
          for (var ci=0; ci<cnt; ci++){ dst[cb+ci*3] = mc.r; dst[cb+ci*3+1] = mc.g; dst[cb+ci*3+2] = mc.b; }
          continue;
        }
        var sa = geo.attributes[nm], sz = sa.itemSize;
        if (nm === 'position' || nm === 'normal'){
          for (var vi=0; vi<cnt; vi++){
            _bakeV.set(sa.getX(vi), sa.getY(vi), sa.getZ(vi));
            if (nm === 'position') _bakeV.applyMatrix4(_bakeMat); else _bakeV.applyMatrix3(_bakeNrm).normalize();
            var o3 = (vOff+vi)*3; dst[o3] = _bakeV.x; dst[o3+1] = _bakeV.y; dst[o3+2] = _bakeV.z;
          }
        } else {
          dst.set(sa.array.subarray(0, cnt*sz), vOff*sz);
        }
      }
      if (b.indexed){
        var ia = geo.index.array, ic = geo.index.count;
        for (var ti=0; ti<ic; ti+=3){
          var i0 = ia[ti], i1 = ia[ti+1], i2 = ia[ti+2];
          if (flip){ var tmp = i1; i1 = i2; i2 = tmp; }
          outIdx[iOff++] = i0 + vOff; outIdx[iOff++] = i1 + vOff; outIdx[iOff++] = i2 + vOff;
        }
      } else if (flip){
        // non-indexed mirrored mesh: swap vertices 1<->2 of every triangle in the merged range
        for (var nk=0; nk<names.length; nk++){
          var d2 = outAttr[names[nk]].arr, s2 = outAttr[names[nk]].size;
          for (var t2=0; t2+2<cnt; t2+=3){
            for (var c=0;c<s2;c++){
              var A = (vOff+t2+1)*s2+c, B = (vOff+t2+2)*s2+c, tt = d2[A]; d2[A] = d2[B]; d2[B] = tt;
            }
          }
        }
      }
      vOff += cnt;
    }
    var merged = new THREE.BufferGeometry();
    for (var nn=0; nn<names.length; nn++){
      merged.setAttribute(names[nn], new THREE.BufferAttribute(outAttr[names[nn]].arr, outAttr[names[nn]].size, outAttr[names[nn]].norm));
    }
    if (outIdx) merged.setIndex(new THREE.BufferAttribute(outIdx, 1));
    merged.computeBoundingSphere();
    var mm = new THREE.Mesh(merged, b.material);
    mm.renderOrder = b.renderOrder;
    mm.matrixAutoUpdate = false; mm.updateMatrix();
    mm.userData.bakedStatic = true;
    root.add(mm);
    // remove originals
    for (var ri=0; ri<b.meshes.length; ri++){
      var old = b.meshes[ri];
      if (old.parent) old.parent.remove(old);
      old.geometry.dispose();
    }
  }
  return root;
}

function rebuildBuildings(){
  // v23 (bod 1 zadání) — navigační mřížka (viz buildNavGrid) se počítá z
  // aktuálních state.placements, takže kdykoliv se něco postaví/zboří/
  // přesune, musí se zahodit a přepočítat — jinak by chodci/auta obcházely
  // budovy, které už neexistují, nebo procházely nově postavenými.
  invalidateNavGrid(activeFloorId);
  // v7 (bod 1 zadání) — kdykoliv se mění postavené budovy, přegenerovat
  // automatické spojovací cesty na přízemí (viz regenerateAutoConnectorPaths)
  // a obnovit síť/mesh cest, ať návštěvníci vždy najdou cestu bez chozíní
  // přes trávník.
  // v15 (bod 3 zadání) — cesty jsou úplně zrušené (žádná "předepsaná
  // trasa", viz beginRoute/rebuildPaths níže) — už se negenerují ani
  // automatické spojovací cesty, jen se pro jistotu obnoví (prázdný)
  // vizuál cest, ať staré uložené hry nemají viditelný pozůstatek.
  if (activeFloorId === 0 && state){
    rebuildPaths();
  }
  // v22 (bod 2+4 zadání) — spokojenost teď řídí počet REÁLNÝCH návštěvníků
  // (viz computeVisitorMax), ne hustotu fake postaviček v tribunách.
  for (var i=0;i<placedGroups.length;i++){ buildingsGroup.remove(placedGroups[i]); disposeObject3D(placedGroups[i]); }
  placedGroups = [];
  var floor = floorById(activeFloorId);
  var list = state.placements[activeFloorId] || [];
  for (var j=0;j<list.length;j++){
    var pl = list[j];
    var item = itemById(pl.itemId);
    if (!item || !item.model) continue;
    var fp = item.footprint || [1,1];
    if (pl.x === undefined || pl.z === undefined){
      // Pojistka pro data, která by si nějak obešla migrateState().
      var wpLegacy = gridToWorld(floor, pl.gx||0, pl.gy||0, fp[0], fp[1]);
      pl.x = wpLegacy.x; pl.z = wpLegacy.z; pl.rot = pl.rot || 0;
    }
    var underConstruction = !!(pl.readyAt && pl.readyAt > Date.now());
    var csw = fp[0]*TILE, csd = fp[1]*TILE;
    if (pl.roomSlotId){ var csSlot = roomSlotById(activeFloorId, pl.roomSlotId); if (csSlot){ csw = csSlot.w; csd = csSlot.d; } }
    var g = underConstruction ? buildConstructionSiteGroup(csw, csd) : buildBuildingGroup(item, pl);
    g.userData.itemId = item.id;
    if (g.userData.topY === undefined) g.userData.topY = 1.4;
    try { bakeStaticMeshes(g); } catch(bakeErr){ if (window.console) console.warn('[stadium] bakeStaticMeshes failed, keeping unmerged building:', bakeErr); } // v39 — merge ~22 tiny meshes per building into a few draw calls (see bakeStaticMeshes)
    g.position.set(pl.x, 0, pl.z);
    g.rotation.y = pl.rot || 0;
    if (!underConstruction && item.model.type === 'sign') updateSignLabel(g, pl, item);
    buildingsGroup.add(g);
    placedGroups.push(g);
  }
  buildStaffFigures(); // v6 (bod 5 zadání) — najatý personál se ukáže na svých postech, viz níže
  updatePitchGoals(); // v22 (bod 3 zadání) — branky na hřišti podle nejvyšší vlastněné úrovně
  updateEntranceDoor(); // v23 (bod 5 zadání) — dveře hlavního vchodu podle nejvyšší vlastněné úrovně
  // v24 (bod 5 zadání) — automatická přípojka ke každému parkovišti, znovu
  // vykreslená po každé koupi/prodeji/přesunu (ne v rebuildGround(), ať se
  // kvůli tomu nemusí předělávat celé drahé okolí/les/silnice).
  if (roadConnectorsGroup){ floorRoot.remove(roadConnectorsGroup); disposeObject3D(roadConnectorsGroup); roadConnectorsGroup = null; }
  if (activeFloorId === 0 && lastRoadNet){
    roadConnectorsGroup = buildParkingRoadConnectors(lastRoadNet);
    floorRoot.add(roadConnectorsGroup);
  }
}

/* --------------------------------------------------------------------
   14e) PERSONÁL NA POSTECH (v6, bod 5 zadání) — jakmile hráč v obchodě
   koupí Personál (viz STAFF_ITEMS/staffCounts, kategorie 'personal'), musí
   se reálně objevit na svých místech a vypadat, že tam pracuje — ne zůstat
   jen neviditelným číslem v ekonomice, jako dosud. Čistě vizuální
   nadstavba: staffCounts() a jeho efekty (rychlejší fronty, rychlejší
   applyWear regenerace) zůstávají úplně beze změny, jen se lidé, za které
   hráč zaplatil, konečně vidí — v jiném oblečení než fanoušci a s jemnou
   animací (viz animateScenery), ne jako socha.
   -------------------------------------------------------------------- */
var staffGroup = null;
var STAFF_ROLE_COLORS = { service:0xffb347, security:0x1c2c52, clean:0x2f9d5c };

/* --------------------------------------------------------------------
   14g) PŘIŘAZENÍ PERSONÁLU NA KONKRÉTNÍ STAVBU + HLÍDKUJÍCÍ OSTRAHA (v9,
   bod 2 zadání) — "Hráč musí moci obsluze určit, kde bude pracovat" a
   "Ostraha musí aktivně chodit po cestách a hlídkovat". Každá najatá
   jednotka role service/security má 0-based index (stejná konvence jako
   v8 Lokalizovat/Propustit, viz staffIndex) a smí být ručně PŘIŘAZENA ke
   konkrétní postavené budově (state.staffAssign[role][empIdx] = uid té
   stavby) klepnutím na ni v #objectPanel (viz renderObjectStaffSection).
   Bez ručního přiřazení: ostraha aktivně hlídkuje po síti nakreslených
   cest (viz updateStaffPatrol), obsluha zůstává na starém kolečkovém
   rozestavění "před budovou" (v6-v8 chování), ať staré uložené hry i
   nadbytek personálu pořád mají personál viditelně někde rozmístěný.
   -------------------------------------------------------------------- */
function ensurePlacementUid(pl){
  if (!pl.uid) pl.uid = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2,8);
  return pl.uid;
}
function findPlacementByUid(floorId, uid){
  var list = (state.placements && state.placements[floorId]) || [];
  for (var i=0;i<list.length;i++){ if (list[i].uid === uid) return { pl:list[i], idx:i, item:itemById(list[i].itemId) }; }
  return null;
}
function isServicePostItem(item){
  return !!(item && (item.cat==='obcerstveni' || (item.model && item.model.type==='kiosk') || (item.id==='parkingBarrier')));
}
// Je KONKRETNI postaveni (podle uid) obsazeno prirazenou obsluhou dane role?
// (viz state.staffAssign, v9 bod 2 zadani) - pouziva se u obcerstveni
// (samoobsluzne placeni bez klikani) i u zavory (bod 5 zadani).
function isPlacementStaffed(role, pl){
  if (!pl || !pl.uid || !state.staffAssign || !state.staffAssign[role]) return false;
  var bucket = state.staffAssign[role];
  for (var k in bucket){ if (bucket[k] === pl.uid) return true; }
  return false;
}
function restroomPaperLevel(pl){
  if (!pl || !pl.uid || !state.restroomPaper || state.restroomPaper[pl.uid]===undefined) return 100;
  return state.restroomPaper[pl.uid];
}
function isSecurityPostItem(item){
  if (!item) return false;
  if (item.model && item.model.type === 'turnstile') return true; // pokrývá i expressTurnstileGold
  return item.id==='ticketOffice' || item.id==='guardBooth' || item.id==='securityScannerGate';
}
function ensureStaffAssign(){
  if (!state.staffAssign) state.staffAssign = {};
  if (!state.staffAssign.service) state.staffAssign.service = {};
  if (!state.staffAssign.security) state.staffAssign.security = {};
}
function staffAssignedUid(role, empIdx){
  ensureStaffAssign();
  var bucket = state.staffAssign[role];
  return (bucket && bucket[empIdx]) || null;
}
function staffAssignedPlacement(role, empIdx){
  var uid = staffAssignedUid(role, empIdx);
  if (!uid) return null;
  var found = findPlacementByUid(0, uid);
  if (!found){ delete state.staffAssign[role][empIdx]; return null; } // mezitím prodáno
  return found;
}
function pruneStaffAssignments(role){
  ensureStaffAssign();
  var bucket = state.staffAssign[role];
  if (!bucket) return;
  var headcount = staffHeadcount(role);
  for (var k in bucket){ if (Number(k) >= headcount) delete bucket[k]; }
}
function pickAssignableEmpIdx(role){
  var headcount = staffHeadcount(role);
  if (headcount <= 0) return -1;
  ensureStaffAssign();
  var bucket = state.staffAssign[role];
  for (var i=0;i<headcount;i++){ if (!bucket[i]) return i; }
  return 0; // všichni už jinde přiřazeni — přehodíme prvního
}
function assignStaffToPlacement(role, floorId, idx){
  if (floorId !== 0) return false;
  var pl = getPlacement(floorId, idx);
  if (!pl) return false;
  var item = itemById(pl.itemId);
  var ok = role==='service' ? isServicePostItem(item) : isSecurityPostItem(item);
  if (!ok) return false;
  var empIdx = pickAssignableEmpIdx(role);
  if (empIdx === -1) return false;
  ensureStaffAssign();
  var uid = ensurePlacementUid(pl);
  var bucket = state.staffAssign[role];
  for (var k in bucket){ if (bucket[k] === uid) delete bucket[k]; }
  bucket[empIdx] = uid;
  saveState();
  rebuildBuildings();
  return true;
}
function unassignStaffFromPlacement(role, floorId, idx){
  var pl = getPlacement(floorId, idx);
  if (!pl || !pl.uid) return false;
  ensureStaffAssign();
  var bucket = state.staffAssign[role];
  var changed = false;
  for (var k in bucket){ if (bucket[k] === pl.uid){ delete bucket[k]; changed = true; } }
  if (changed){ saveState(); rebuildBuildings(); }
  return changed;
}
// Bod uvnitř skořápky u pultu (opak placementFrontPoint, který míří VEN
// před budovu) — stejná lokální-Z konvence, jen záporná vzdálenost směrem
// k zadní stěně, ať obsluha sedí za pultem, ne před ním na ulici.
function interiorSeatPoint(pl, item){
  var fp = item.footprint || [1,1];
  var rot = pl.rot || 0;
  var dist = (fp[1]*TILE*BUILDING_SCALE)/2 * 0.32;
  return { x: pl.x - Math.sin(rot)*dist, z: pl.z - Math.cos(rot)*dist, rot: rot };
}
// Hlídkující ostraha (bez ručního přiřazení) — perzistentní stav MIMO
// staffGroup (ten se při každém rebuildBuildings() zahazuje a staví znovu
// od nuly), ať hlídka při přestavbě/koupi něčeho jiného neteleportuje zpět
// na start. Klíčováno stejným 0-based staffIndex jako figurka samotná.
var securityPatrolState = {};
var SECURITY_PATROL_SPEED = 0.85;
function securityPatrolSpawnPoint(){
  // v15 (bod 3 zadání) — ostraha už nezávisí na síti nakreslených cest
  // (ta je pryč) — hlídkuje po náhodných volných bodech celé haly.
  return randomFreeFloorPoint(0);
}
function ensurePatrolState(empIdx){
  var st = securityPatrolState[empIdx];
  if (!st){
    var sp = securityPatrolSpawnPoint();
    st = securityPatrolState[empIdx] = { x: sp?sp.x:0, z: sp?sp.z:0, route:null, routeIdx:0, pauseLeft:1+Math.random()*2, hasSpawn:!!sp };
  }
  return st;
}
function updateStaffPatrol(dtMs){
  if (activeFloorId !== 0 || !staffGroup) return;
  var dtSec = Math.min(0.25, dtMs/1000);
  for (var i=0;i<staffGroup.children.length;i++){
    var fig = staffGroup.children[i];
    if (!fig.userData.isPatrolling) continue;
    var st = ensurePatrolState(fig.userData.staffIndex);
    if (!st.hasSpawn) continue;
    if (st.pauseLeft > 0){ st.pauseLeft -= dtSec; continue; }
    if (!st.route || !st.route.length){
      // v15 (bod 3 zadání) — bez sítě cest: nový náhodný volný bod +
      // stejná objížďka hřiště jako u návštěvníků (computeFreeRoute).
      var target = randomFreeFloorPoint(0);
      var r = computeFreeRoute(0, { x:st.x, z:st.z }, target);
      st.route = (r && r.length) ? r : [target];
      st.routeIdx = 0;
    }
    if (st.route && st.route.length){
      var wp = st.route[st.routeIdx];
      var posObj = { x:st.x, z:st.z };
      faceToward(fig, posObj, wp);
      if (moveToward(posObj, wp, SECURITY_PATROL_SPEED, dtSec)){
        st.routeIdx++;
        if (st.routeIdx >= st.route.length){ st.route = null; st.pauseLeft = 2+Math.random()*3; }
      }
      st.x = posObj.x; st.z = posObj.z;
      fig.position.x = st.x; fig.position.z = st.z;
    }
  }
}
// v8 (bod 4 zadání) — "Postavy musí být mnohem detailnější a
// realističtější. Ostraha: modrá uniforma, čepice, viditelná výbavá/zbraň.
// Obsluha: unikátní pracovní oblečení podle pozice." Sdílená kostra
// (stejná jako dřív), ale každá role teď dostává vlastní sadu doplňků
// (pokrývka hlavy, opasek/výbava, zástěra…), ať je na první pohled
// rozeznatelná od návštěvníků i mezi sebou, ne jen jinou barvou trička.
function staffFigure(x, y, z, rot, role, seed, seated){
  var g = new THREE.Group();
  var uniform = STAFF_ROLE_COLORS[role] || 0x888888;
  var pantsColor = role==='security' ? 0x14141c : (role==='clean' ? 0x3a4550 : 0x22242a);
  var skin = 0xe8b98a;
  var legL = box(0.055, 0.18, 0.065, pantsColor); legL.position.set(-0.04, 0.09, 0); g.add(legL);
  var legR = box(0.055, 0.18, 0.065, pantsColor); legR.position.set(0.04, 0.09, 0); g.add(legR);
  var torso = box(0.18, 0.22, 0.12, uniform); torso.position.y = 0.29; g.add(torso);
  var armL = box(0.05, 0.17, 0.055, uniform); armL.position.set(-0.115, 0.28, 0); g.add(armL);
  var armR = box(0.05, 0.17, 0.055, uniform); armR.position.set(0.115, 0.28, 0); g.add(armR);
  var head = new THREE.Mesh(new THREE.SphereGeometry(0.078,8,7), mat(skin)); head.position.y = 0.48; g.add(head);
  // Barevný odznak role na hrudi — bez emoji (viz zásada "žádná emoji v
  // UI"), jen vizuální odlišení od návštěvníků (viz fanFigure).
  var badge = box(0.05, 0.05, 0.012, role==='security'?0xffd35a:0xffffff); badge.position.set(0.05, 0.33, 0.061); g.add(badge);

  if (role === 'security'){
    // Modrá uniforma (torso/paže výš), tmavá služební čepice s kšiltem,
    // opasek s výbavou (obušek + vysílačka) a neprůstřelná vesta (světlejší
    // pruh přes hruď), ať je ostraha na první pohled rozeznatelná i zdálky.
    var cap = new THREE.Mesh(new THREE.SphereGeometry(0.082,8,7,0,Math.PI*2,0,Math.PI*0.56), mat(0x0d1024)); cap.position.y = 0.535; g.add(cap);
    var visor = box(0.1,0.018,0.05, 0x0d1024); visor.position.set(0,0.5,0.075); g.add(visor);
    var vest = box(0.185,0.15,0.125, 0x3a4a6b); vest.position.y = 0.33; g.add(vest);
    var vestStrap = box(0.06,0.22,0.128, 0xffd35a); vestStrap.position.set(0,0.29,0); g.add(vestStrap);
    var belt = box(0.185,0.045,0.13, 0x14141c); belt.position.y = 0.185; g.add(belt);
    var baton = cyl(0.012,0.012,0.22,0x1a1a20); baton.rotation.z = Math.PI/2; baton.position.set(-0.1,0.18,0.05); g.add(baton);
    var radio = box(0.035,0.06,0.03, 0x1a1a20); radio.position.set(0.105,0.32,0.06); g.add(radio);
    var antenna = cyl(0.004,0.004,0.09,0x2a2a30); antenna.position.set(0.105,0.4,0.06); g.add(antenna);
  } else if (role === 'service'){
    // Zástěra přes uniformu + jednoduchá bandana/čepice v barvě provozovny,
    // jmenovka na hrudi — vypadá jako skutečná obsluha stánku, ne fanoušek.
    var apron = box(0.165,0.19,0.02, 0xf4efe4); apron.position.set(0,0.26,0.061); g.add(apron);
    var apronTieL = box(0.02,0.1,0.015,0xf4efe4); apronTieL.position.set(-0.08,0.36,0.061); apronTieL.rotation.z=0.35; g.add(apronTieL);
    var apronTieR = box(0.02,0.1,0.015,0xf4efe4); apronTieR.position.set(0.08,0.36,0.061); apronTieR.rotation.z=-0.35; g.add(apronTieR);
    var cap2 = box(0.16,0.05,0.15, shadeInt(uniform,-20)); cap2.position.y = 0.5; g.add(cap2);
    var capBrim = box(0.16,0.014,0.06, shadeInt(uniform,-30)); capBrim.position.set(0,0.478,0.09); g.add(capBrim);
    var nameTag = box(0.03,0.018,0.01, 0xffffff); nameTag.position.set(-0.05,0.33,0.062); g.add(nameTag);
  } else if (role === 'clean'){
    // Pracovní kombinéza (jednodílná, po kolena světlejší) + gumové
    // rukavice a jednoduchá kšiltovka; košťátko/hadr naznačené v ruce.
    var coverallShin = box(0.058, 0.08, 0.068, shadeInt(uniform,-10)); coverallShin.position.set(-0.04,0.045,0); g.add(coverallShin);
    var coverallShinR = box(0.058, 0.08, 0.068, shadeInt(uniform,-10)); coverallShinR.position.set(0.04,0.045,0); g.add(coverallShinR);
    var gloveL = box(0.06,0.06,0.06, 0xffd35a); gloveL.position.set(-0.115,0.205,0); g.add(gloveL);
    var gloveR = box(0.06,0.06,0.06, 0xffd35a); gloveR.position.set(0.115,0.205,0); g.add(gloveR);
    var cap3 = box(0.15,0.045,0.14, shadeInt(uniform,-24)); cap3.position.y = 0.495; g.add(cap3);
    var mopHandle = cyl(0.012,0.012,0.42,0xc9a876); mopHandle.position.set(0.13,0.24,0.02); mopHandle.rotation.z = -0.18; g.add(mopHandle);
    var mopHead = box(0.05,0.07,0.04, 0xe9e9ef); mopHead.position.set(0.165,0.03,0.02); g.add(mopHead);
  }
  if (seated && role === 'service'){
    // v9 (bod 2 zadání) — sedící obsluha za pultem uvnitř budovy: nízká
    // stolička pod postavou, ať je na první pohled vidět, že "pracuje
    // uvnitř", ne jen postává jako u fronty.
    var stool = cyl(0.085,0.09,0.26,0x2a2a30); stool.position.set(0,0.13,0); g.add(stool);
  }

  g.position.set(x, y, z); g.rotation.y = rot || 0;
  g.userData.isStaffFigure = true; g.userData.staffBobSeed = seed || 0;
  return g;
}
function buildStaffFigures(){
  if (staffGroup){ buildingsGroup.remove(staffGroup); disposeObject3D(staffGroup); staffGroup = null; }
  staffGroup = new THREE.Group();
  buildingsGroup.add(staffGroup);
  if (!state || activeFloorId !== 0) return;
  var counts = staffCounts();
  var list = state.placements[0] || [];
  // v9 (bod 5+2 zadání) — zahodit přiřazení mířící na index nad aktuální
  // najatý počet (propuštění), ať #objectPanel i tenhle rebuild vidí
  // konzistentní data.
  pruneStaffAssignments('service'); pruneStaffAssignments('security');
  function frontPost(pl, item, inward){
    var fp = item.footprint || [1,1];
    var rot = pl.rot || 0;
    var dist = Math.max(0.1, (fp[1]*TILE)/2 - inward);
    return { x: pl.x + Math.sin(rot)*dist, z: pl.z + Math.cos(rot)*dist, rot: rot };
  }
  function placeRole(role, count, pred, seedBase){
    if (count <= 0) return;
    var pool = [];
    for (var i=0;i<list.length;i++){
      var item = itemById(list[i].itemId);
      if (item && pred(item) && !(list[i].readyAt && list[i].readyAt > Date.now())) pool.push({ pl:list[i], item:item });
    }
    for (var k=0;k<count;k++){
      // v9 (bod 2 zadání) — "hráč musí moci obsluze určit, kde bude
      // pracovat": ručně přiřazená jednotka (viz assignStaffToPlacement,
      // volané z #objectPanel) obchází kolečkový výběr z `pool` a jde
      // rovnou k/dovnitř TÉ konkrétní budovy — u obsluhy dokonce INSIDE
      // (interiorSeatPoint), ne jen postávat před ní.
      var assigned = staffAssignedPlacement(role, k);
      if (assigned && pred(assigned.item)){
        var seatFig;
        if (role === 'service'){
          var seat = interiorSeatPoint(assigned.pl, assigned.item);
          seatFig = staffFigure(seat.x, 0, seat.z, seat.rot, role, seedBase+k, true);
        } else {
          var post = frontPost(assigned.pl, assigned.item, 0.32);
          seatFig = staffFigure(post.x, 0, post.z, post.rot, role, seedBase+k, false);
        }
        seatFig.userData.staffRole = role; seatFig.userData.staffIndex = k;
        staffGroup.add(seatFig);
        continue;
      }
      // Ostraha bez ručního přiřazení aktivně hlídkuje po cestách (bod 2
      // zadání) místo nudného postávání — viz updateStaffPatrol(). Obsluha
      // bez přiřazení zůstává na starém kolečkovém rozestavění "před
      // budovou" (v6-v8 chování), ať staré uložené hry i přebytek
      // personálu pořád mají viditelný personál někde rozmístěný.
      if (role === 'security'){
        var pst = ensurePatrolState(k);
        var pfig = staffFigure(pst.x, 0, pst.z, 0, role, seedBase+k, false);
        pfig.userData.staffRole = role; pfig.userData.staffIndex = k; pfig.userData.isPatrolling = true;
        staffGroup.add(pfig);
        continue;
      }
      if (!pool.length) continue;
      var target = pool[k % pool.length];
      var pos = frontPost(target.pl, target.item, 0.32);
      // Víc lidí na stejné budově (víc najatých, než je vhodných postů) —
      // rozestavit vedle sebe, ať nestojí jeden v druhém.
      var lane = Math.floor(k / pool.length);
      var lateral = lane===0 ? 0 : ((lane%2===1?1:-1) * Math.ceil(lane/2) * 0.34);
      var cs = Math.cos(pos.rot), sn = Math.sin(pos.rot);
      var fig = staffFigure(pos.x + lateral*cs, 0, pos.z - lateral*sn, pos.rot, role, seedBase+k, false);
      // v8 (bod 5 zadání) — Správa personálu: každá figurka si nese svou
      // roli a pořadový index (0-based), ať ji jde z panelu #staffPanel
      // dohledat (viz locateStaff) přesně tou samou postavičkou.
      fig.userData.staffRole = role;
      fig.userData.staffIndex = k;
      staffGroup.add(fig);
    }
  }
  placeRole('security', counts.security, isSecurityPostItem, 100);
  placeRole('service', counts.service, isServicePostItem, 300);
  // Uklízeč — u toalet a tribun (beze změny, mimo rozsah v9 bodu 2).
  placeRole('clean', counts.clean, function(it){
    return it.id==='restroom' || it.cat==='tribuny';
  }, 500);
}

/* --------------------------------------------------------------------
   13b) OKOLÍ STADIONU — statická scenérie kolem hrací plochy patra
   (silnice s vodorovným značením, chodník, vzdálená městská silueta),
   aby okolí nebylo jen prázdná plocha. Nemá vliv na ekonomiku/placementy,
   je to čistě vizuální dekorace jednoho patra.
   -------------------------------------------------------------------- */
/* --------------------------------------------------------------------
   13b) NEKONEČNÉ OKOLÍ — les, silniční síť s křižovatkou a projíždějící
   auta, kompletní uzavření arény. Volané z buildSurroundings() jen pro
   přízemí/exteriér (na patrech výš by pohled z okna nedával smysl).
   -------------------------------------------------------------------- */

// Aktuálně animovaná auta na silnici (viz buildRoadNetwork/animateRoadCars).
// Resetuje se na každé buildSurroundings(), ať po přepnutí patra
// neanimujeme mesh, který už byl disposeObject3D() zahozen.
var roadCars = [];

// Poslední postavená silniční síť (viz buildRoadNetwork) — uložená globálně,
// aby ji mohl číst visitor sim (bod 15) k umístění vjezdu/odjezdu aut
// návštěvníků. Null, pokud aktuální patro žádnou síť nemá (VIP/komerční/
// střecha).
var lastRoadNet = null;

// Hustý les — recykluje MODEL_BUILDERS.tree (stejný model, jaký hráč staví
// jako "Zelený pás kolem chodníku"), rozeseté do husté souvislé masy hned
// za hranicí stadionu, ne jen do řídkého pásu daleko v dálce. `net`
// (viz buildRoadNetwork) se použije k vynechání/přeskočení shluků, které by
// jinak vyrostly přímo v silnici.
function nearRoadLine(px, pz, net, margin){
  if (!net) return false;
  var half = net.armLen/2, w = net.roadW/2 + margin;
  // x-rameno: konstantní z = net.cz, x v [cx-half,cx+half]
  if (Math.abs(pz - net.cz) < w && px > net.cx-half && px < net.cx+half) return true;
  // z-rameno: konstantní x = net.cx, z v [cz-half,cz+half]
  if (Math.abs(px - net.cx) < w && pz > net.cz-half && pz < net.cz+half) return true;
  return false;
}
function buildForestBelt(edge, outer, net){
  var group = new THREE.Group();
  var clusters = 30;
  var placed = 0;
  for (var c=0; c<clusters; c++){
    var cang = (c/clusters)*Math.PI*2 + 0.31;
    // Hustší kruhy blízko stadionu, řidší a rozeseté dál k obzoru.
    var ringPick = c % 4;
    var crad = edge*1.08 + ringPick*(outer*0.62);
    var cx = Math.cos(cang)*crad, cz = Math.sin(cang)*crad;
    if (nearRoadLine(cx, cz, net, 2.1)) continue; // nechat u silnice volno
    placed++;
    var n = 6 + (c%5);
    for (var t=0; t<n; t++){
      var jx = Math.sin(c*7.13 + t*3.31) * (1.9 + ringPick*0.9);
      var jz = Math.cos(c*5.29 + t*2.17) * (1.9 + ringPick*0.9);
      var tx = cx+jx, tz = cz+jz;
      if (nearRoadLine(tx, tz, net, 1.3)) continue;
      var tt = MODEL_BUILDERS.tree(null, 1, 1).group;
      var s = 0.6 + ((c*3+t)%5) * 0.22;
      tt.scale.setScalar(s);
      tt.position.set(tx, 0, tz);
      tt.rotation.y = (c*13+t*7) % 6.28;
      group.add(tt);
    }
  }
  return group;
}

// Rovná silnice se středovou přerušovanou čárou a chodníky po stranách,
// vycentrovaná na [cx,0,cz] a natočená podle jednotkového směru [dirX,dirZ].
function buildStraightRoad(dirX, dirZ, length, cx, cz, roadW){
  var group = new THREE.Group();
  var ang = Math.atan2(dirX, dirZ);
  var road = box(roadW, 0.012, length, 0x2a2c31);
  road.rotation.y = ang; road.position.set(cx, 0.0015, cz);
  group.add(road);
  var dashN = Math.max(6, Math.round(length/0.85));
  for (var d=0; d<dashN; d+=2){
    var t = (d/dashN - 0.5) * length * 0.97;
    var dash = box(0.09, 0.016, 0.42, 0xf2d24a);
    dash.position.set(cx + dirX*t, 0.0025, cz + dirZ*t);
    dash.rotation.y = ang;
    group.add(dash);
  }
  [-1,1].forEach(function(side){
    var px = -dirZ*side, pz = dirX*side; // kolmý směr k silnici
    var offs = roadW/2 + 0.45;
    var walk = box(0.5, 0.01, length, 0x8a8f99);
    walk.position.set(cx + px*offs, 0.001, cz + pz*offs);
    walk.rotation.y = ang;
    group.add(walk);
  });
  return group;
}

// Dvě "nekonečně dlouhé" silnice s křižovatkou hned za stadionem (nahrazují
// starou okružní dráhu) — dvě kolmé silnice, stopčáry a semaforové sloupy na
// dvou rozích. Křižovatka je posazená do diagonálního rohu ve vzdálenosti
// edge*1.15, takže ani jedno rameno (konstantní x, resp. z) nikdy neprotne
// obdélníkový půdorys stadionu (halfW/halfD < edge*1.15), bez ohledu na to,
// jak dlouhá ramena jsou — můžou se tedy prodloužit "do nekonečna" (dozní až
// v mlze, viz applyTierAtmosphere). Vrací i souřadnice středu a rozměry, aby
// na ní mohla jezdit auta (buildRoadCars) i chodit návštěvníci (visitor sim).
function buildRoadNetwork(edge, outer){
  var group = new THREE.Group();
  var roadW = 1.8;
  var cx = edge*1.4, cz = edge*1.4; // v16 (bod 4 zadání) — silnice odsunuta dál od stadionu (dřív 1.15)
  var armLen = outer*7; // dlouhé rameno + mlha = dojem nekonečné silnice

  group.add(buildStraightRoad(1,0, armLen, cx, cz, roadW));
  group.add(buildStraightRoad(0,1, armLen, cx, cz, roadW));

  // Stopčáry ve všech čtyřech směrech křižovatky.
  [[1,0],[-1,0],[0,1],[0,-1]].forEach(function(dir){
    var off = roadW*0.62;
    var stop = box(roadW*0.9, 0.017, 0.12, 0xe8e8ee);
    stop.position.set(cx+dir[0]*off, 0.003, cz+dir[1]*off);
    stop.rotation.y = dir[0]!==0 ? Math.PI/2 : 0;
    group.add(stop);
  });
  // Semafory na dvou protilehlých rozích křižovatky.
  [[1,1],[-1,-1]].forEach(function(dir){
    var poleX = cx + dir[0]*(roadW/2+0.6), poleZ = cz + dir[1]*(roadW/2+0.6);
    var pole = cyl(0.045,0.045,1.7,0x2a2a30);
    pole.position.set(poleX,0,poleZ); group.add(pole);
    var head = box(0.12,0.32,0.1,0x151515); head.position.set(poleX,1.55,poleZ); group.add(head);
    var lampColors = [0xff5a5a,0xffd35a,0x39ff8c];
    for (var li=0; li<3; li++){
      var lamp = new THREE.Mesh(new THREE.CircleGeometry(0.035,8), mat(lampColors[li], li===0?{emissive:0x8a1a1a}:undefined));
      lamp.position.set(poleX, 1.68-li*0.11, poleZ+0.051);
      group.add(lamp);
    }
  });

  return { group:group, cx:cx, cz:cz, armLen:armLen, roadW:roadW };
}

// Jednoduché autíčko — sdílený model pro projíždějící auta na křižovatce
// (buildRoadCars) i pro auta návštěvníků (visitor sim, bod 15). Postavené
// s délkou podél lokální osy +Z (viz konvence u rotation.y níže/u aut sítě).
var CAR_COLORS = [C.blue, C.red, 0xd9d9e0, C.gold, 0x3a3a42, C.green, 0xffffff, 0x8a4fd9];
function buildCarMesh(bodyC){
  var carGroup = new THREE.Group();
  var chassis = box(0.34, 0.14, 0.62, bodyC); chassis.position.y = 0.1; carGroup.add(chassis);
  var cabin = box(0.28, 0.12, 0.32, shadeInt(bodyC,-14)); cabin.position.set(0,0.21,-0.03); carGroup.add(cabin);
  [-1,1].forEach(function(s1){ [-1,1].forEach(function(s2){
    var wheel = cyl(0.065,0.065,0.05,0x15151a); wheel.rotation.z = Math.PI/2;
    wheel.position.set(s1*0.16,0.065,s2*0.21); carGroup.add(wheel);
  }); });
  var lightL = box(0.06,0.05,0.02,0xfff6d9,{emissive:0xffe8a0}); lightL.position.set(-0.12,0.12,0.315); carGroup.add(lightL);
  var lightR = box(0.06,0.05,0.02,0xfff6d9,{emissive:0xffe8a0}); lightR.position.set(0.12,0.12,0.315); carGroup.add(lightR);
  return carGroup;
}

// Pár jednoduchých autíček, která nekonečně krouží po obou ramenou
// křižovatky (viz animateRoadCars) — vlastní silueta, ne 3D model shopu.
function buildRoadCars(net){
  var group = new THREE.Group();
  roadCars = [];
  var specs = [
    { axis:'x', lane: 1, speed: 2.6 },
    { axis:'x', lane:-1, speed:-2.0 },
    { axis:'z', lane: 1, speed: 1.9 },
    { axis:'z', lane:-1, speed:-2.3 }
  ];
  specs.forEach(function(sp, i){
    var bodyC = CAR_COLORS[i % CAR_COLORS.length];
    var carGroup = buildCarMesh(bodyC);
    var laneOffset = net.roadW*0.26*sp.lane;
    // Auto je postavené s délkou podél lokální osy Z (viz chassis/cabin box
    // níže) — natočit ho tak, aby lokální Z mířilo ve směru jízdy (stejná
    // konvence rotation.y jako u silnic, viz buildStraightRoad).
    if (sp.axis === 'x'){ carGroup.rotation.y = sp.speed<0 ? -Math.PI/2 : Math.PI/2; }
    else { carGroup.rotation.y = sp.speed<0 ? Math.PI : 0; }
    group.add(carGroup);
    roadCars.push({ mesh:carGroup, axis:sp.axis, lane:laneOffset, speed:sp.speed, cx:net.cx, cz:net.cz, half: net.armLen/2 - 1.2 });
  });
  return group;
}

// Volané každý snímek z animateScenery() — posouvá auta po jejich rameni
// křižovatky. Časová báze je přímo `ts` (ms), ne akumulované dt, takže
// pohyb je deterministický a nezávislý na FPS.
function animateRoadCars(ts){
  for (var i=0;i<roadCars.length;i++){
    var rc = roadCars[i];
    var span = rc.half*2;
    var raw = ((ts*0.001*rc.speed) % span + span) % span;
    var pos = raw - rc.half;
    if (rc.axis === 'x') rc.mesh.position.set(rc.cx+pos, 0, rc.cz+rc.lane);
    else rc.mesh.position.set(rc.cx+rc.lane, 0, rc.cz+pos);
  }
}

/* --------------------------------------------------------------------
   14i) v15 (bod 4 zadání) — PŘEDPŘIPRAVENÉ MÍSTNOSTNÍ SLOTY pro obchody/
   restaurace/toalety na hlavní hale, se skutečnými (neutrálními,
   architektonickými) zdmi hned od začátku hry — ne barevná krabice
   postavená kolem KAŽDÉ jednotlivé stavby zvlášť (viz MODEL_BUILDERS.kiosk
   aj., p.inRoom). Dvě řady místností podél levé a pravé obvodové zdi haly
   (mimo hřiště, mimo vchodovou mezeru na jižní straně — viz
   buildArenaEnclosure), přesně jak ukazují referenční screenshoty z
   Airport Manageru (B1-B4/C1-C4…). Layout je pevně svázaný se ZÁKLADNÍM
   (ne aktuálním) rozměrem haly (floor.baseGridW/baseGridD), aby pozdější
   "Rozšíření pozemku" (plotExpansion) sloty nepřesunulo pod už postavené
   obchody — jen přidá víc volné plochy mezi sloty a rostoucí obvodovou
   zdí.
   ------------------------------------------------------------------- */
// v17 (bod 2 zadání) — "místnosti jsou různě velké, ne jedna uniformní
// řada stejných krabic": podle uživatelova papírového nákresu (očíslované
// zóny 1-31 v různě velkých blocích podél stěn) teď sloty cyklicky střídají
// pět různých rozměrů (kompaktní/střední/velké bloky) místo jednoho
// pevného ROOM_SLOT_SIZE_Z. Minimální rozměr (2.8) je vědomě ponechaný
// dost velký na to, aby se do něj vešel i největší "big" model (kiosk
// max 2.6, viz MODEL_BUILDERS.kiosk) bez ořezu do zdí — sloty se totiž
// nepřiřazují podle velikosti položky (nearestFreeRoomSlot bere prostě
// nejbližší volný), takže i nejmenší slot musí bezpečně pojmout
// jakoukoliv místnostní stavbu z katalogu.
var ROOM_SLOT_PATTERN = [
  { w:2.8, d:3.0 },  // kompaktní (např. toalety, šatní skříňky, bankomat)
  { w:2.8, d:3.0 },  // kompaktní
  { w:3.6, d:3.4 },  // střední (kiosek, dětský koutek, ošetřovna)
  { w:2.8, d:3.2 },  // kompaktní-střední
  { w:5.0, d:4.4 }   // velký blok (restaurace, supermarket, VIP, muzeum)
];
var ROOM_SLOT_GAP = 0.3;
var ROOM_SLOT_MARGIN_Z = 2.6; // odstup od rohů haly — dál používá jen podzemí (-1), viz computeRoomSlots
var roomSlotsCache = {};

// v20b (oprava po zpětné vazbě uživatele, stejné kolo) — PŘESNÉ ROZLOŽENÍ 21
// MÍSTNOSTÍ PODLE NÁKRESU, přepočítané z nuly pixel-přesnou analýzou obrázku
// (automatická detekce barevných tahů v Pythonu/PIL/numpy — černá=zeď,
// červená=otevřený průchod, modrá=obvod haly/hřiště — + ruční ověření na
// přiblížených výřezech s mřížkou), protože první verze (viz smazaný
// komentář výše v historii) přesně neodpovídala nákresu.
//
// Otočení: nákres má "Hlavní vchod" vyznačený na SVÉ západní stěně, ale
// reálná hra má pevný vchodový portál na JIŽNÍ stěně (viz
// buildArenaEnclosure/GATE_HALF, zavedený v15, nedá se přesunout bez
// zásahu do parkoviště/silnice/turniketů). Mapování nákres→svět proto
// NENÍ identita, ale otočení o 90° tak, aby západní (vchodová) strana
// nákresu odpovídala jižní (vchodové) straně haly — sketch-X (vodorovně)
// řídí world Z, sketch-Y (svisle) řídí world X, viz X = (cy-pz)*scaleX,
// Z = (cx-px)*scaleZ v návrhovém skriptu. Díky tomu místnosti 5-8 (hned
// vedle vchodové značky v nákresu) vyšly hned vedle skutečné vchodové
// brány a žádný posun/hack kolem GATE_HALF už není potřeba (ověřeno
// programově — žádná místnost nezasahuje do x∈[-2.6,2.6] u jižní zdi).
//
// Souřadnice ověřené mimo hru Node/Python skriptem (stejná metodika jako
// v17-v19): 0 kolizí mezi místnostmi (mimo úmyslně zalomené páry 1/2,
// 3/4, 12/10, 12/11), 0 přesahů do hřiště (PITCH_RECT), 0 přesahů mimo
// halu, všechny nábytkové safe-rect (x/z/w/d) uvnitř polygonu místnosti.
// SVG/PNG vizuální náhled potvrdil shodu topologie s nákresem.
//
// x/z/w/d/rot u každé místnosti je bezpečný VNITŘNÍ obdélník pro
// nábytek/vybavení (u zalomených/zkosených místností jen hlavní část, ne
// celý opsaný obdélník) — viz buildBuildingGroup (fw/fd se ořezávají na
// SKUTEČNOU velikost přiřazeného slotu, ne jen na katalogové footprint).
var GROUND_ROOMS = [
  {id:'1', poly:[{x:22.800,z:20.400},{x:22.800,z:14.837},{x:17.918,z:14.837},{x:17.918,z:17.871},{x:14.405,z:17.871},{x:14.405,z:20.400}], doorEdges:[4], wallEdges:[0,1,2,3,5], x:20.359, z:17.619, w:4.882, d:5.563, rot:0, side:1},
  {id:'2', poly:[{x:17.918,z:17.871},{x:17.918,z:14.837},{x:14.405,z:14.837},{x:14.405,z:17.871}], doorEdges:[2], wallEdges:[0,1,3], x:16.162, z:16.354, w:3.513, d:3.034, rot:0, side:1},
  {id:'3', poly:[{x:22.800,z:14.837},{x:22.800,z:5.735},{x:18.288,z:5.735},{x:18.288,z:8.870},{x:14.220,z:8.870},{x:14.220,z:13.219},{x:14.220,z:14.837}], doorEdges:[5], wallEdges:[0,1,2,3,4,6], x:18.510, z:11.854, w:8.580, d:5.967, rot:0, side:1},
  {id:'4', poly:[{x:18.288,z:8.870},{x:18.288,z:5.735},{x:10.891,z:5.735},{x:10.891,z:9.173},{x:14.220,z:9.173}], doorEdges:[3], wallEdges:[0,1,2,4], x:14.590, z:7.302, w:7.397, d:3.135, rot:0, side:1},
  {id:'5', poly:[{x:4.974,z:15.950},{x:4.974,z:13.826},{x:-0.573,z:13.826},{x:-0.573,z:15.950}], doorEdges:[3], wallEdges:[0,1,2], x:2.200, z:14.888, w:5.547, d:2.124, rot:0, side:1},
  {id:'6', poly:[{x:4.974,z:13.826},{x:4.974,z:11.500},{x:1.276,z:11.500},{x:1.276,z:13.826}], doorEdges:[1], wallEdges:[0,2,3], x:3.125, z:12.663, w:3.698, d:2.326, rot:0, side:1},
  {id:'7', poly:[{x:1.276,z:13.826},{x:1.276,z:11.500},{x:-0.573,z:11.500},{x:-0.573,z:13.826}], doorEdges:[1], wallEdges:[0,2,3], x:0.351, z:12.663, w:1.849, d:2.326, rot:0, side:1},
  {id:'8', poly:[{x:-0.573,z:13.826},{x:-0.573,z:11.500},{x:-4.272,z:11.500},{x:-4.272,z:13.826}], doorEdges:[2], wallEdges:[0,1,3], x:-2.422, z:12.663, w:3.698, d:2.326, rot:0, side:1},
  {id:'9', poly:[{x:-13.517,z:13.826},{x:-13.517,z:12.814},{x:-13.517,z:9.780},{x:-13.517,z:5.735},{x:-22.800,z:5.735},{x:-22.800,z:13.826},{x:-20.914,z:13.826},{x:-18.880,z:13.826}], doorEdges:[1,6], wallEdges:[0,2,3,4,5,7], x:-18.159, z:9.780, w:9.283, d:8.091, rot:0, side:1},
  {id:'10', poly:[{x:-13.517,z:5.735},{x:-13.517,z:4.723},{x:-17.216,z:4.723},{x:-17.216,z:5.735}], doorEdges:[0], wallEdges:[1,2,3], x:-15.366, z:5.229, w:3.698, d:1.011, rot:0, side:1},
  {id:'11', poly:[{x:-13.517,z:4.723},{x:-13.517,z:2.903},{x:-17.216,z:2.903},{x:-17.216,z:4.723}], doorEdges:[0], wallEdges:[1,2,3], x:-15.366, z:3.813, w:3.698, d:1.821, rot:0, side:1},
  {id:'12', poly:[{x:-17.216,z:5.735},{x:-17.216,z:2.903},{x:-13.517,z:2.903},{x:-13.517,z:1.689},{x:-13.517,z:-0.334},{x:-13.517,z:-2.357},{x:-22.800,z:-2.357},{x:-22.800,z:5.735}], doorEdges:[3], wallEdges:[0,1,2,4,5,6,7], x:-18.159, z:0.273, w:9.283, d:5.259, rot:0, side:1},
  {id:'13', poly:[{x:-13.517,z:-0.334},{x:-13.517,z:-0.839},{x:-13.517,z:-2.357},{x:-13.517,z:-4.177},{x:-22.800,z:-4.177},{x:-22.800,z:-0.334}], doorEdges:[1], wallEdges:[0,2,3,4,5], x:-18.159, z:-2.255, w:9.283, d:3.843, rot:0, side:1},
  {id:'14', poly:[{x:-13.517,z:-4.177},{x:-13.517,z:-4.379},{x:-13.517,z:-6.200},{x:-13.517,z:-7.312},{x:-22.800,z:-7.312},{x:-22.800,z:-4.177}], doorEdges:[1], wallEdges:[0,2,3,4,5], x:-18.159, z:-5.745, w:9.283, d:3.135, rot:0, side:1},
  {id:'15', poly:[{x:-13.517,z:-7.312},{x:-19.065,z:-14.493},{x:-22.800,z:-14.493},{x:-22.800,z:-7.312}], doorEdges:[0], wallEdges:[1,2,3], x:-20.932, z:-10.903, w:3.735, d:7.181, rot:0, side:1},
  {id:'16', poly:[{x:-19.065,z:-14.493},{x:-19.065,z:-16.314},{x:-22.800,z:-16.314},{x:-22.800,z:-14.493}], doorEdges:[0], wallEdges:[1,2,3], x:-20.932, z:-15.404, w:3.735, d:1.821, rot:0, side:1},
  {id:'17', poly:[{x:-19.065,z:-16.415},{x:-19.065,z:-18.539},{x:-22.800,z:-18.539},{x:-22.800,z:-16.415}], doorEdges:[0], wallEdges:[1,2,3], x:-20.932, z:-17.477, w:3.735, d:2.124, rot:0, side:1},
  {id:'18', poly:[{x:4.419,z:-9.538},{x:4.419,z:-11.358},{x:4.419,z:-13.887},{x:4.419,z:-16.011},{x:1.091,z:-16.011},{x:-2.607,z:-16.011},{x:-4.456,z:-16.011},{x:-4.456,z:-13.988},{x:-4.456,z:-11.358},{x:-4.456,z:-9.538},{x:-1.683,z:-9.538},{x:2.016,z:-9.538}], doorEdges:[1,4,7,10], wallEdges:[0,2,3,5,6,8,9,11], x:-0.018, z:-12.774, w:7.766, d:5.866, rot:0, side:1},
  {id:'19', poly:[{x:22.800,z:3.752},{x:22.800,z:-2.357},{x:14.590,z:-2.357},{x:14.590,z:-0.334},{x:14.590,z:0.576},{x:14.590,z:3.752}], doorEdges:[3], wallEdges:[0,1,2,4,5], x:18.695, z:0.698, w:8.210, d:6.109, rot:0, side:1},
  {id:'20', poly:[{x:22.800,z:-2.357},{x:22.800,z:-10.246},{x:14.590,z:-10.246},{x:14.590,z:-5.795},{x:14.590,z:-4.076},{x:14.590,z:-2.357}], doorEdges:[3], wallEdges:[0,1,2,4,5], x:18.695, z:-6.301, w:8.210, d:7.889, rot:0, side:1},
  {id:'21', poly:[{x:22.800,z:-10.246},{x:22.800,z:-14.392},{x:21.801,z:-14.392},{x:17.918,z:-12.471},{x:17.918,z:-10.246}], doorEdges:[2], wallEdges:[0,1,3,4], x:20.359, z:-11.358, w:4.882, d:2.225, rot:0, side:1}
];
function computeGroundRoomLayout(floor){
  // GROUND_ROOMS je předpočítaný pro skutečné (base) rozměry FLOORS[0]
  // (19x17 buněk, TILE=2.4 -> halfW=22.8, halfD=20.4). "Rozšíření
  // pozemku" (plotExpansion) mění jen aktuální gridW/gridD, ne
  // baseGridW/baseGridD, takže statická data zůstávají platná i po jeho
  // koupi (stejný princip jako u v17-v19).
  return GROUND_ROOMS;
}

// v21 (bod 6 zadání) — "všechna ostatní patra musí fungovat a vypadat na
// naprosto stejném principu a logice jako přízemí": obecný generátor
// OBVODOVÝCH místností — skutečné polygony se dveřním otvorem přesně na
// vnitřní hraně (doorEdges) a zdmi jinde (wallEdges), STEJNÁ datová
// struktura jako GROUND_ROOMS a STEJNÝ renderer (buildPolyRoomGroup),
// jen algoritmicky generovaná (pro tahle patra neexistuje žádný ruční
// nákres jako pro přízemí) — obdélníkové místnosti různé šířky podél
// všech 4 stěn haly, rohy haly zůstávají volné (žádné kolize mezi
// sousedícími stěnami).
var PERIMETER_ROOM_WIDTHS = [2.2, 3.0, 1.8, 2.6, 3.4, 2.0, 2.8];
function generatePerimeterRooms(floor){
  var baseW = floor.baseGridW || floor.gridW, baseD = floor.baseGridD || floor.gridD;
  var halfW = baseW*TILE/2, halfD = baseD*TILE/2;
  var depth = Math.max(1.6, Math.min(2.6, Math.min(halfW,halfD)*0.18));
  var corner = depth + 0.4; // volný roh — sousední stěny si tu nikdy nekolidují
  var rooms = [];
  var counter = 1;
  function buildWall(along, sign, wallHalf, spanHalf){
    var usable = spanHalf*2 - corner*2;
    if (usable < 1.2) return;
    var seq = [], span = 0, pi = 0;
    while (span < usable - 0.01){
      var w = PERIMETER_ROOM_WIDTHS[pi % PERIMETER_ROOM_WIDTHS.length];
      if (span + w > usable) w = usable - span;
      if (w < 0.9) break;
      seq.push(w); span += w; pi++;
    }
    var cursor = -span/2;
    for (var i=0;i<seq.length;i++){
      var w = seq[i];
      var c0 = cursor, c1 = cursor + w;
      cursor = c1;
      var poly;
      if (along === 'z'){
        // sever (sign=+1, z=+wallHalf) / jih (sign=-1) — místnost se táhne podél X.
        var zOuter = sign*wallHalf, zInner = sign*(wallHalf-depth);
        poly = [ {x:c0,z:zOuter}, {x:c1,z:zOuter}, {x:c1,z:zInner}, {x:c0,z:zInner} ];
      } else {
        // východ (sign=+1, x=+wallHalf) / západ (sign=-1) — místnost se táhne podél Z.
        var xOuter = sign*wallHalf, xInner = sign*(wallHalf-depth);
        poly = [ {x:xOuter,z:c0}, {x:xOuter,z:c1}, {x:xInner,z:c1}, {x:xInner,z:c0} ];
      }
      // Ve VŠECH 4 případech je edge index 2 (třetí hrana v poli) ta
      // vnitřní — otevřená do haly = dveřní otvor, 0/1/3 jsou skutečné
      // zdi (viz pořadí bodů poly výš — [outerA,outerB,innerB,innerA]).
      var minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
      poly.forEach(function(p){ minX=Math.min(minX,p.x); maxX=Math.max(maxX,p.x); minZ=Math.min(minZ,p.z); maxZ=Math.max(maxZ,p.z); });
      rooms.push({
        id: String(counter++),
        poly: poly, doorEdges:[2], wallEdges:[0,1,3],
        x:(minX+maxX)/2, z:(minZ+maxZ)/2, w:maxX-minX, d:maxZ-minZ, rot:0, side:sign
      });
    }
  }
  buildWall('z', 1, halfD, halfW);  // sever
  buildWall('z', -1, halfD, halfW); // jih
  buildWall('x', 1, halfW, halfD);  // východ
  buildWall('x', -1, halfW, halfD); // západ
  return rooms;
}
function computeRoomSlots(floor){
  if (floor.exterior) return []; // Exteriér zůstává volnou stavební plochou, žádné místnosti.
  if (roomSlotsCache[floor.id]) return roomSlotsCache[floor.id];
  if (floor.id === 0){
    roomSlotsCache[floor.id] = computeGroundRoomLayout(floor);
    return roomSlotsCache[floor.id];
  }
  var list = generatePerimeterRooms(floor);
  if (floor.id === -1){
    // v20 — dva volně stojící polygonové "ostrůvky" uprostřed haly zázemí,
    // mimo obvodovou sekvenci výš (ta teď sahá k |x|/|z| dál od středu než
    // dřív, viz generatePerimeterRooms, takže se s ostrůvky nikdy nepotká).
    list.push({
      id:'C1',
      poly:[{x:-8,z:-11},{x:-2,z:-11},{x:-2,z:-8},{x:-5,z:-8},{x:-5,z:-5},{x:-8,z:-5}],
      doorEdges:[2], wallEdges:[0,1,3,4,5],
      x:-5, z:-9.5, w:6, d:3, rot:0, side:-1
    });
    list.push({
      id:'C2',
      poly:[{x:2,z:3},{x:7,z:3},{x:7,z:9},{x:2,z:9}],
      doorEdges:[0], wallEdges:[1,2,3],
      x:4.5, z:6, w:5, d:6, rot:0, side:1
    });
  }
  roomSlotsCache[floor.id] = list;
  return list;
}
// Je daný slot obsazený existující stavbou (viz pl.roomSlotId, přiřazené
// v placeBuilding/confirmPlacement)? ignoreIdx vynechá placement na daném
// indexu (přesun nástrojem lopatičky — vlastní starý slot se počítá jako
// volný, ať jde stavbu přesunout i "na stejné místo").
function roomSlotOccupant(floorId, slotId, ignoreIdx){
  var list = state.placements[floorId] || [];
  for (var i=0;i<list.length;i++){
    if (i === ignoreIdx) continue;
    if (list[i].roomSlotId === slotId) return i;
  }
  return -1;
}
function nearestFreeRoomSlot(floorId, x, z, ignoreIdx){
  var slots = computeRoomSlots(floorById(floorId));
  var best = null, bestD = Infinity;
  for (var i=0;i<slots.length;i++){
    var s = slots[i];
    if (roomSlotOccupant(floorId, s.id, ignoreIdx) !== -1) continue;
    var d = Math.hypot(s.x-x, s.z-z);
    if (d < bestD){ bestD = d; best = s; }
  }
  return best;
}
// v20 — jednoduché vyhledání slotu podle id (na rozdíl od
// nearestFreeRoomSlot bez ohledu na obsazenost) — potřeba pro fw/fd
// ořez ve buildBuildingGroup (viz níže), protože sloty teď mají velmi
// různou velikost podle nákresu, ne jednotnou jako v17-v19.
function roomSlotById(floorId, slotId){
  var slots = computeRoomSlots(floorById(floorId));
  for (var i=0;i<slots.length;i++) if (slots[i].id === slotId) return slots[i];
  return null;
}
// Skutečná (trvalá, neutrálně obarvená — ne barva konkrétního obchodu)
// geometrie všech místnostních slotů — staví se VŽDY spolu s obvodovou
// zdí (viz buildArenaEnclosure), ne až když si hráč něco koupí, přesně
// jak žádá zadání ("od začátku připravené").
function buildRoomSlotsGroup(floor, tier){
  var group = new THREE.Group();
  var slots = computeRoomSlots(floor);
  var wallColor = tier.night ? 0x4a4f58 : 0xd7dbe2;
  var wallH = 2.35, wallT = 0.12;
  for (var i=0;i<slots.length;i++){
    var s = slots[i];
    // v20 — slot s polygonem (viz GROUND_ROOMS/computeGroundRoomLayout)
    // se vykresluje generickým hranovým rendererem (buildPolyRoomGroup),
    // ne starým box+1-otevřená-strana modelem — umí skutečné nepravidelné
    // tvary (L, zkosený roh…) přesně podle nákresu. Podzemí (staré sloty
    // bez .poly) beze změny.
    if (s.poly){ group.add(buildPolyRoomGroup(floor, s, wallColor, wallH, wallT, tier)); continue; }
    var g = new THREE.Group();
    var floorPad = box(s.w-0.06, 0.04, s.d-0.06, tier.night ? 0x33363e : 0xf1f2f5);
    floorPad.position.set(0, 0.02, 0); g.add(floorPad);
    // Zadní zeď (u obvodu haly, lokální -X) + dvě boční — čtvrtá strana
    // (do haly, lokální +X) zůstává otevřená jako vchod do obchodu.
    var backWall = box(wallT, wallH, s.w, wallColor); backWall.position.set(-s.d/2+wallT/2, wallH/2, 0); g.add(backWall);
    var sideA = box(s.d, wallH, wallT, shadeInt(wallColor,-10)); sideA.position.set(0, wallH/2, -s.w/2+wallT/2); g.add(sideA);
    var sideB = box(s.d, wallH, wallT, shadeInt(wallColor,-10)); sideB.position.set(0, wallH/2, s.w/2-wallT/2); g.add(sideB);
    // Cedule s kódem místnosti nad vchodem (i prázdná místnost je hned
    // čitelná — "A3", "B1"… stejný duch jako gate/checkpoint značení
    // v referenčních screenshotech).
    var signTex = textPanelTexture([s.id], '#14161c', '#e9edf3');
    var signPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.7,0.32), new THREE.MeshBasicMaterial({map:signTex}));
    signPlate.position.set(s.d/2-0.02, wallH+0.05, 0);
    signPlate.rotation.y = Math.PI/2;
    g.add(signPlate);
    // v16 (bod 2 zadání) — dokud si hráč do slotu nic nekoupil, vchod
    // překryje výstražná roleta + cedulka "K PRONÁJMU" (viz
    // closedShutterTexture výš) — místo prázdné díry ve zdi je hned
    // jasné, že jde o připravený, zatím nevyužitý prostor k pronájmu.
    if (roomSlotOccupant(floor.id, s.id, -1) === -1){
      var shutter = new THREE.Mesh(new THREE.PlaneGeometry(s.w-0.08, wallH*0.86), new THREE.MeshBasicMaterial({ map: closedShutterTexture(), transparent:true, opacity:0.94, side:THREE.DoubleSide }));
      shutter.position.set(s.d/2-0.05, wallH*0.44, 0);
      shutter.rotation.y = Math.PI/2;
      g.add(shutter);
      var rentTex = textPanelTexture(['K PRONÁJMU'], '#3a3a42', '#ffd35a');
      var rentPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.64,0.22), new THREE.MeshBasicMaterial({map:rentTex}));
      rentPlate.position.set(s.d/2-0.01, wallH*0.44, 0);
      rentPlate.rotation.y = Math.PI/2;
      g.add(rentPlate);
    }
    g.rotation.y = s.rot;
    g.position.set(s.x, 0, s.z);
    group.add(g);
  }
  return group;
}
// v20 — pomocník: hrana polygonu (a->b, absolutní world XZ) -> střed,
// délka, Y-rotace potřebná k zarovnání box() (jehož dlouhá osa je
// lokální X) s touto hranou. Použito jak pro zdi, tak pro cedule/roletu
// na dveřní hraně (stejná pozice/rotace, jen jiná "výplň").
function edgeSegment(a, b){
  var dx = b.x-a.x, dz = b.z-a.z;
  var len = Math.hypot(dx,dz);
  var angle = Math.atan2(-dz, dx);
  return { mx:(a.x+b.x)/2, mz:(a.z+b.z)/2, len:len, angle:angle };
}
// v20 (bod 1 zadání) — OBECNÝ POLYGONOVÝ RENDERER místnosti přesně podle
// nákresu: skutečný (i nepravidelný/zalomený) polygon, ne jen obdélník.
// Zdi se staví jen na hranách v s.wallEdges (černé v nákresu), dveřní
// hrany v s.doorEdges (červené/otevřené v nákresu) zůstávají bez zdi —
// jen cedule s číslem místnosti a (pokud je slot volný) roleta
// "K PROMÁJMU" přes celou šířku průchodu, stejný vizuální jazyk jako u
// starého box modelu výš. s.poly je už v ABSOLUTNÍCH world souřadnicích
// (na rozdíl od starého box modelu se tu nic dál neposouvá/nerotuje přes
// g.position/g.rotation).
function buildPolyRoomGroup(floor, s, wallColor, wallH, wallT, tier){
  var group = new THREE.Group();
  var poly = s.poly, n = poly.length;
  var shape = new THREE.Shape();
  poly.forEach(function(pt,i){ if (i===0) shape.moveTo(pt.x,pt.z); else shape.lineTo(pt.x,pt.z); });
  shape.closePath();
  var floorGeo = new THREE.ShapeGeometry(shape);
  floorGeo.rotateX(Math.PI/2); // shape je v lokální XY -> do vodorovné world XZ roviny
  var floorColor = tier.night ? 0x33363e : 0xf1f2f5;
  var floorMat = new THREE.MeshLambertMaterial({ color: floorColor, flatShading:true, side:THREE.DoubleSide }); // vlastní (necachovaný) materiál — nepravidelný tvar, boční viditelnost jistější než u obdélníkových podlah
  var floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = 0.02;
  group.add(floorMesh);
  (s.wallEdges||[]).forEach(function(ei){
    var a = poly[ei], b = poly[(ei+1)%n];
    var seg = edgeSegment(a,b);
    if (seg.len < 0.02) return;
    var wall = box(seg.len, wallH, wallT, wallColor);
    wall.rotation.y = seg.angle;
    wall.position.set(seg.mx, wallH/2, seg.mz);
    group.add(wall);
  });
  var occIdx = roomSlotOccupant(floor.id, s.id, -1);
  var vacant = occIdx === -1;
  // v21 (bod 4 zadání) — "u záchodů přidej viditelné dveře, přesně
  // srovnané s otvorem místnosti": zjistíme, jestli je tenhle konkrétní
  // slot obsazený stavbou 'restroom' (toalety), ne jen jestli je
  // vůbec obsazený — ostatní obchody/služby dál mají jen otevřený
  // průchod jako dřív (beze změny).
  var occItem = null;
  if (!vacant){
    var occList = state.placements[floor.id] || [];
    var occPl = occList[occIdx];
    if (occPl) occItem = itemById(occPl.itemId);
  }
  var isWcRoom = !!(occItem && occItem.id === 'restroom');
  var signTex = textPanelTexture([s.id], '#14161c', '#e9edf3');
  var rentTex = vacant ? textPanelTexture(['K PRONÁJMU'], '#3a3a42', '#ffd35a') : null;
  var wcTex = isWcRoom ? textPanelTexture(['WC'], '#1b3a5c', '#bfe6ff') : null;
  (s.doorEdges||[]).forEach(function(ei){
    var a = poly[ei], b = poly[(ei+1)%n];
    var seg = edgeSegment(a,b);
    if (seg.len < 0.02) return;
    var signPlate = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(0.7,seg.len*0.5),0.32), new THREE.MeshBasicMaterial({map:signTex}));
    signPlate.position.set(seg.mx, wallH+0.05, seg.mz);
    signPlate.rotation.y = seg.angle;
    group.add(signPlate);
    if (vacant){
      var shutter = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(0.1,seg.len-0.08), wallH*0.86), new THREE.MeshBasicMaterial({ map: closedShutterTexture(), transparent:true, opacity:0.94, side:THREE.DoubleSide }));
      shutter.position.set(seg.mx, wallH*0.44, seg.mz);
      shutter.rotation.y = seg.angle;
      group.add(shutter);
      var rentPlate = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(0.64,seg.len*0.5),0.22), new THREE.MeshBasicMaterial({map:rentTex}));
      rentPlate.position.set(seg.mx, wallH*0.44, seg.mz);
      rentPlate.rotation.y = seg.angle;
      group.add(rentPlate);
    } else if (isWcRoom){
      // v24 (bod 1 zadání) — dveře u místností ÚPLNĚ ODSTRANĚNY (vypadaly
      // divně); průchod zůstává čistě otevřený, jen cedulka "WC" nad ním.
      var wcPlate = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(0.5,seg.len*0.4),0.24), new THREE.MeshBasicMaterial({map:wcTex}));
      wcPlate.position.set(seg.mx, wallH*0.9, seg.mz);
      wcPlate.rotation.y = seg.angle;
      group.add(wcPlate);
    }
  });
  return group;
}

/* --------------------------------------------------------------------
   // Nízká obvodová zeď hlavní haly (viz ENCLOSURE_ITEMS) — stavíme VŽDY od
// začátku hry, nezávisle na koupi 'arenaEnclosure' (v12). ŽÁDNÁ střecha/
// kopule se už nevykresluje v žádné variantě (v13, na uživatelův výslovný
// požadavek — hra musí zůstat trvale v otevřeném pohledu shora, "cutaway"
// styl jako Airport Manager/Simulator). Nákup arenaEnclosure a navazující
// ENCLOSURE_ITEMS (skleněná fasáda, noční nasvícení, moderní nosníky) řídí
// jen kosmetické detaily zdi/nosníků, ne existenci nebo krytí komplexu.
*/
// v19 (bod 3 zadání) — "moderní fasáda jako v referenci (Allianz Arena),
// ne nudné šedé krabice": druhá, vnější "kůže" z kosočtvercových panelů
// před nosnou zdí, stejný vizuální princip jako skutečné ETFE polštáře
// v diamantovém rastru — červená přes den, červeně nasvícená v noci.
// VŽDY viditelná (není vázaná na koupi enclosurePanoramicFacade/
// enclosureNightGlow — ty dál řídí jen doplňkové skleněné výplně/zářící
// pruh na samotné nosné zdi, beze změny). THREE.InstancedMesh (jedna
// geometrie/materiál, stovky instancí) kvůli výkonu — stovky
// samostatných Mesh objektů by zbytečně znásobily draw cally.
var FACADE_PANEL = 1.15, FACADE_GAP = 0.07, FACADE_OFFSET = 0.78;
var _facadeDiamondGeo = null;
function facadeDiamondGeometry(){
  if (!_facadeDiamondGeo) _facadeDiamondGeo = new THREE.BoxGeometry(FACADE_PANEL-FACADE_GAP, FACADE_PANEL-FACADE_GAP, 0.05);
  return _facadeDiamondGeo;
}
function buildDiamondFacade(cx, cz, len, axis, wallHParam, tier){
  var rows = Math.max(2, Math.round(wallHParam/FACADE_PANEL));
  var cols = Math.max(1, Math.round(len/FACADE_PANEL));
  var count = rows*cols;
  if (count < 1) return new THREE.Group();
  var baseCol = tier.night ? 0x7a1f1c : 0xb8342e;
  var m = new THREE.MeshLambertMaterial({ color: baseCol, emissive: tier.night?0xff3b30:0x000000, emissiveIntensity: tier.night?0.85:0, flatShading:true });
  var inst = new THREE.InstancedMesh(facadeDiamondGeometry(), m, count);
  var outSign = axis==='x' ? (cz<0?-1:1) : (cx<0?-1:1);
  var dummy = new THREE.Object3D();
  var colorObj = new THREE.Color();
  var idx = 0;
  for (var r=0; r<rows; r++){
    var py = 0.32 + r*(FACADE_PANEL*0.92);
    for (var c=0; c<cols; c++){
      var t = (c+0.5)/cols - 0.5;
      var px = axis==='x' ? cx + t*len : cx;
      var pz = axis==='z' ? cz + t*len : cz;
      if (axis==='x') pz += outSign*FACADE_OFFSET; else px += outSign*FACADE_OFFSET;
      dummy.position.set(px, py, pz);
      dummy.rotation.set(0, axis==='x'?0:Math.PI/2, Math.PI/4);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      var shadeAmt = ((r+c)%3===0) ? 16 : (((r+c)%3===1) ? -12 : 0);
      colorObj.setHex(shadeInt(baseCol, shadeAmt));
      inst.setColorAt(idx, colorObj);
      idx++;
    }
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  return inst;
}
function buildArenaEnclosure(floor, tier){
  var group = new THREE.Group();
  // v15 (bod 2 zadání) — "skutečné, pevné a vysoké obvodové stěny, ne
  // divné oddělené sloupky, ale ucelená aréna": dřívější KRUHOVÁ zeď
  // (opsaná kolem hranaté haly) nahrazena REÁLNOU OBDÉLNÍKOVOU zdí přesně
  // podle skutečného (větší, viz FLOORS[0]) půdorysu haly, se skutečnou
  // mezerou pro hlavní vchod na jižní straně (u příjezdu od parkoviště —
  // viz ensureStarterPlacements, startovní parkoviště/pokladna vždy na
  // kladné straně Z).
  var halfW = floor.gridW*TILE/2, halfD = floor.gridD*TILE/2;
  var offset = 1.0, wallT = 0.34, wallH = 3.0;
  var wx = halfW + offset, wz = halfD + offset;
  var glassed = state.purchases.enclosurePanoramicFacade > 0;
  var nightGlow = state.purchases.enclosureNightGlow > 0 && tier.night;
  var modernRoof = state.purchases.enclosureRoofModern > 0;
  var wallColor = glassed ? 0x555d68 : 0x6b7280;
  var GATE_HALF = 2.6; // world units — polovina šířky hlavní vchodové mezery

  // Segmentovaná rovná zeď (víc kratších boxů kvůli jemnému stínování +
  // volitelným skleněným výplním/nasvícení — stejná dekorace jako dřívější
  // kruhová verze, jen teď podél rovné hrany, ne kolem oblouku).
  // v16 (bod 4 zadání) — "at ty steny udela nejak zajimavejc, ne nudna
  // rovna cara": zed uz neni jedna plocha, ale stridajici se BLOKY, ktere
  // jsou po skupinach segmentu vysazene vic ven / zatazene vic dovnitr
  // (jako skutecna clenita fasada), plus kazdy treti blok dostane jinou
  // vysku (mirne vyssi/nizsi hrana), at siluteta neni jedna rovna cara.
  var BULGE_DEPTH = 0.42, BULGE_GROUP = 3;
  function wallRun(cx, cz, len, axis){
    var segLen = 1.4, segN = Math.max(1, Math.round(len/segLen));
    var actualSegLen = len/segN;
    var outSign = axis==='x' ? (cz<0?-1:1) : (cx<0?-1:1);
    for (var s=0; s<segN; s++){
      var t = (s+0.5)/segN - 0.5;
      var blockIdx = Math.floor(s/BULGE_GROUP);
      var bulge = (blockIdx % 2 === 1) ? BULGE_DEPTH : 0;
      var blockSegH = wallH + ((blockIdx % 3 === 2) ? 0.5 : 0);
      var segCx = axis==='x' ? cx + t*len : cx + outSign*bulge;
      var segCz = axis==='z' ? cz + t*len : cz + outSign*bulge;
      if (axis==='x') segCz += outSign*bulge; else segCx += 0;
      var w = axis==='x' ? actualSegLen : wallT;
      var d = axis==='z' ? actualSegLen : wallT;
      var seg = box(w, blockSegH, d, shadeInt(wallColor, (s%2===0)?0:-8));
      seg.position.set(segCx, 0, segCz);
      group.add(seg);
      if (glassed && s % 2 === 0){
        var paneW = axis==='x' ? actualSegLen*0.6 : wallT*0.5;
        var paneD = axis==='z' ? actualSegLen*0.6 : wallT*0.5;
        var pane = box(Math.max(paneW,0.05), blockSegH*0.5, Math.max(paneD,0.05), C.glass, {transparent:true, opacity:0.45});
        pane.position.set(segCx, blockSegH*0.42, segCz);
        group.add(pane);
      }
      if (nightGlow){
        var glowW = axis==='x' ? actualSegLen*0.86 : 0.08;
        var glowD = axis==='z' ? actualSegLen*0.86 : 0.08;
        var glow = box(glowW, 0.08, glowD, 0xfff2c9, {emissive:0xffdf8a});
        glow.position.set(segCx, 0.12, segCz);
        group.add(glow);
      }
    }
  }

  wallRun(0, -wz, wx*2, 'x');  // severní zeď (bez mezery)
  group.add(buildDiamondFacade(0, -wz, wx*2, 'x', wallH, tier));
  wallRun(-wx, 0, wz*2, 'z');  // západní zeď (bez mezery — sloty jsou uvnitř, viz buildRoomSlotsGroup)
  group.add(buildDiamondFacade(-wx, 0, wz*2, 'z', wallH, tier));
  wallRun(wx, 0, wz*2, 'z');   // východní zeď (bez mezery)
  group.add(buildDiamondFacade(wx, 0, wz*2, 'z', wallH, tier));
  // Jižní zeď (u parkoviště) — dvě části s mezerou uprostřed pro hlavní
  // vchod (viz portál níže).
  var southHalfLen = wx - GATE_HALF;
  if (southHalfLen > 0.3){
    wallRun(-(GATE_HALF+southHalfLen/2), wz, southHalfLen, 'x');
    group.add(buildDiamondFacade(-(GATE_HALF+southHalfLen/2), wz, southHalfLen, 'x', wallH, tier));
    wallRun(GATE_HALF+southHalfLen/2, wz, southHalfLen, 'x');
    group.add(buildDiamondFacade(GATE_HALF+southHalfLen/2, wz, southHalfLen, 'x', wallH, tier));
  }

  // Rohové sloupky — mírně vyšší, ať je obvod čitelný jako skutečná
  // uzavřená budova, ne jen řada boxů poskládaných za sebou.
  [[-wx,-wz],[wx,-wz],[-wx,wz],[wx,wz]].forEach(function(c){
    var pillar = box(wallT*1.4, wallH+0.4, wallT*1.4, shadeInt(wallColor,-16));
    pillar.position.set(c[0], 0.2, c[1]); group.add(pillar);
  });

  // v15 (bod 2 zadání) — HLAVNÍ VCHOD: reálný portál (rám + překlad +
  // cedule + prahová značka) v mezeře jižní zdi, na straně příjezdu od
  // parkoviště — u kterého bude v budoucnu možné dokupovat různé typy
  // dveří (zatím pevný otevřený rám, funkčně průchozí).
  var portalH = 3.9, postT = 0.32;
  [-1,1].forEach(function(side){
    var post = box(postT, portalH, postT, shadeInt(wallColor,-22));
    post.position.set(side*GATE_HALF, portalH/2, wz);
    group.add(post);
  });
  var lintel = box(GATE_HALF*2+postT, 0.34, postT*1.3, shadeInt(wallColor,-30));
  lintel.position.set(0, portalH-0.17, wz);
  group.add(lintel);
  var entranceLabel = floor.staffOnly ? 'JEN PRO PERSONÁL' : 'HLAVNÍ VCHOD'; // v16 — podzemí má vlastní popisek
  var entranceSignTex = textPanelTexture([entranceLabel], '#14161c', floor.staffOnly ? '#ffb84d' : '#39ff8c');
  var entranceSignPlate = new THREE.Mesh(new THREE.PlaneGeometry(GATE_HALF*1.5,0.32), new THREE.MeshBasicMaterial({map:entranceSignTex}));
  entranceSignPlate.position.set(0, portalH-0.55, wz-postT*0.7);
  group.add(entranceSignPlate);
  // Prahová podlahová značka (zelená šipka dovnitř) — stejný vizuální
  // jazyk jako addEntryExitMarkers, ať je vchod jasně čitelný, ne jen
  // díra ve zdi.
  var thresholdTex = entryExitMarkerTexture('in');
  var threshold = new THREE.Mesh(new THREE.PlaneGeometry(0.9,0.9), new THREE.MeshBasicMaterial({map:thresholdTex, transparent:true}));
  threshold.rotation.x = -Math.PI/2;
  threshold.position.set(0, 0.02, wz-0.9);
  group.add(threshold);

  // v13 — STŘECHA/KOPULE ÚPLNĚ ODSTRANĚNA (na uživatelův výslovný
  // požadavek po v12 regresi). Hra musí zůstat TRVALE v otevřeném
  // "cutaway"/X-Ray pohledu shora (viz Airport Manager/Airport Simulator
  // reference) — žádná varianta (zdarma, moderní, zatahovací) nevykresluje
  // žádnou souvislou plochu nad hledištěm. Radiální nosníky u moderní
  // (koupené) varianty zůstávají jako tenké (6 cm) trámy, teď nad
  // obdélníkovým půdorysem, ne kruhovým.
  var roofY = wallH + 0.15;
  if (modernRoof){
    var trussN = 10;
    for (var tI=0; tI<trussN; tI++){
      var beam = box(0.06, 0.06, wz*2, 0x2a2a30);
      beam.position.set(-wx + (tI+0.5)*(wx*2/trussN), roofY+0.5, 0);
      group.add(beam);
    }
  }
  return group;
}

function buildSurroundings(floor, tier){
  var group = new THREE.Group();
  var halfW = floor.gridW*TILE/2, halfD = floor.gridD*TILE/2;
  var edge = Math.max(halfW, halfD);
  var outer = edge + 16; // v16 (bod 4 zadání) — víc volného prostoru mezi stadionem a horizontem
  roadCars = []; // viz komentář u deklarace — vyčistit i pro patra bez silnic
  lastRoadNet = null; // viz visitor sim (bod 15) — bez sítě žádní návštěvníci

  // Široký terénní prstenec kolem stadionu, ať plocha nepůsobí jako ostrov —
  // na přízemí/exteriéru sahá mnohem dál, ať je pod čím "stát" les i
  // silniční síť s křižovatkou (viz níže); na patrech výš zůstává úsporný.
  // Žádná okružní silnice ani vzdálená kvádrová "městská silueta" tu už
  // není (na výslovnou žádost — působilo to jako podivný prstenec a kameny
  // kolem stadionu) — okolí teď tvoří jen terén, hustý les a dvě rovné
  // "nekonečné" silnice s křižovatkou, viz níže.
  var ringColor = floor.exterior ? 0x2f3238 : (tier.night ? 0x14161d : shadeInt(tier.ground, tier.night?-6:14));
  var terrainOuter = (floor.id === 0 || floor.exterior) ? outer*2.6 : outer;
  // Čtvercová (ne kruhová) terénní podložka — kruhový prstenec tu dřív
  // nechával v rozích obdélníkového hřiště viditelné bílé "srpky" (kruh
  // je užší než úhlopříčka obdélníku, takže v rozích nebyl čím zakrytý),
  // což na výslovnou žádost vypadalo jako podivná bílá plošina/pódium pod
  // hřištěm. Velký čtverec vždy plně překryje celý obdélníkový ground bez
  // jakéhokoliv švu, ať hráč kouká z libovolného úhlu.
  var terrainPlane = new THREE.Mesh(new THREE.PlaneGeometry(terrainOuter*2, terrainOuter*2), mat(ringColor));
  terrainPlane.rotation.x = -Math.PI/2; terrainPlane.position.y = -0.015; group.add(terrainPlane);

  // Přízemí a exteriér mají navíc silniční síť s křižovatkou a auty a hustý
  // les kolem celého areálu — na patrech výš (VIP/komerční/střecha) by
  // pohled na ulici z okna nedával smysl, tam necháváme jen terén.
  if (floor.id === 0 || floor.exterior){
    // Silniční síť s křižovatkou hned za stadionem (nahrazuje starou okružní
    // dráhu) + projíždějící auta — postavit dřív než les, ať les ví, kudy
    // silnice vede, a nevyroste přímo v ní.
    var net = buildRoadNetwork(edge, outer);
    lastRoadNet = net;
    group.add(bakeStaticMeshes(net.group)); // v39 — static asphalt/markings: merge into a few draw calls
    group.add(buildRoadCars(net));

    // Hustý les mezi stadionem a obzorem — vyplňuje celé okolí místo
    // jednoho řídkého vzdáleného pásu, s výjimkou koridoru kolem silnice.
    // v18 — les začíná až za novým venkovním stavebním prstencem
    // (EXT_BUILD_RING), ať tam hráč má na parkoviště/závoru/cestu čisté
    // místo bez procedurálně vysazených stromů co by do staveb zasahovaly.
    var forestStartEdge = (floor.id === 0) ? edge + EXT_BUILD_RING + 1.5 : edge;
    group.add(bakeStaticMeshes(buildForestBelt(forestStartEdge, outer, net))); // v39 — hundreds of static trees -> few draw calls

    // v12 — uzavreny plast (viz buildArenaEnclosure) patri jen k hlavni
    // hale na prizemi (floor.id===0). Samostatne patro "Exterier"
    // (floor.exterior) je vyslovne VENKOVNI prostor — jen prijezdova
    // silnice, zavora a parkoviste, zadne zdi (bod 1 zadani: "Venku
    // zustane primarne pouze prijezdova silnice, zavora a parkoviste").
    if (floor.id === 0 || floor.staffOnly){
      group.add(buildArenaEnclosure(floor, tier));
      group.add(buildRoomSlotsGroup(floor, tier)); // v15/v16 (bod 4 zadání) — předpřipravené místnostní sloty, teď i na podzemí
    }
  }
  return group;
}

/* --------------------------------------------------------------------
   15) NÁVŠTĚVNÍCI — přijíždějí autem, zaparkují (na postaveném parkovišti,
   nebo provizorně na trávě, když žádné není), projdou vstupem/ostrahou
   (pokud je postavená — fronta se zpomalí bez najatého Personálu, viz
   CATS 'personal'), stráví čas na tribuně / na záchodě / u stánku a
   odjíždí — s malým vektorovým odznáčkem spokojenosti (usměv/neutrál/
   mrzutý — kreslený na canvas, ne emoji, ve stylu zbytku UI). Čistě
   vizuální nadstavba: nemění economy state (income/capacity/satisfaction
   počítá pořád jen recompute()), jen ji "oživuje". Běží jen na přízemí
   (activeFloorId===0), kde existuje silniční síť (lastRoadNet, viz
   buildRoadNetwork) a všechny placementy pro parkování/vstup/aktivity.
   Kvalita/opotřebení jednotlivých staveb (viz applyWear, bod 2 z
   [[stadium_tycoon_v2_features]]) navíc pohání malé vektorové odznáčky
   údržby nad špinavými/rozbitými stavbami a frontami — updateMaintenanceIcons()
   dole.
   -------------------------------------------------------------------- */
var visitors = [];
// v22 (bod 2 zadání) — kolik reálných návštěvníků smí být naráz na
// pozemku teď roste s postavenou kapacitou stadionu (velikostí) i se
// spokojeností (reputací) — viz computeVisitorMax(), volané při každém
// pokusu o spawn v updateVisitors().
var VISITOR_MAX_BASE = 9;
function computeVisitorMax(){
  var cap = (derived && derived.capacity) || 80;
  var repFactor = 0.55 + Math.max(0, Math.min(100, state.satisfaction)) / 100; // 0.55..1.55
  var sizeBonus = Math.max(0, cap - 80) / 42; // roste s kapacitou nad startovní základnu
  return Math.max(VISITOR_MAX_BASE, Math.min(60, Math.round((VISITOR_MAX_BASE + sizeBonus) * repFactor)));
}
var visitorSpawnTimer = 1200;
var gateQueues = {}; // key "gx,gy" -> { count }
var GATE_QUEUE_WARN = 3;
// v11 (bod 3 zadani) - fronta "hladovych zakazniku" u obcerstveni BEZ
// prirazene obsluhy (viz isPlacementStaffed) - stejna konvence jako
// gateQueues, jen samostatny jmenny prostor. Runtime-only, nezapisuje se.
var serviceQueues = {};
var _badgeTexCache = {};

function floorPlacementKey(idx){ return 'p' + idx; }
// v7 (bod 3 zadání) — Správa personálu: každá najatá role má základní
// hodinový plat a hráč ji může v novém panelu (#staffPanel,
// viz openStaffPanel/renderStaffPanel) navyšovat po úrovních — každá
// úroveň navýšení stále trochu zrychlí práci dané čety (efektivita v
// staffCounts() níž), ale taky přidá skutečný průběžný náklad — na rozdíl
// od jednorázového "Školení" tedy není navyšování platu zadarmo. Základní
// plat (úroveň 0) nic nestáví navrch — stejné chování/ekonomika jako před
// tímto kolem, dokud hráč plat aktivně nezvýší.
var STAFF_BASE_WAGE = { clean:6, security:8, service:7 };
var STAFF_WAGE_MAX_LEVEL = 5;
var STAFF_WAGE_STEP = 0.15;     // +15 % základního platu za úroveň (náklad navrch)
var STAFF_WAGE_EFF_STEP = 0.12; // +12 % efektivity dané čety za úroveň
var STAFF_ROLE_LABELS = { clean:'Ukliděč', security:'Ostraha', service:'Obsluha' };
var STAFF_ROLE_PURCHASE_KEY = { clean:'staffCleaner', security:'staffSecurity', service:'staffService' };
function staffWageLevel(role){
  return (state.staffWageLevel && state.staffWageLevel[role]) || 0;
}
function staffHourlyWage(role){
  return STAFF_BASE_WAGE[role] * (1 + staffWageLevel(role) * STAFF_WAGE_STEP);
}
function staffWageEfficiency(role){
  return 1 + staffWageLevel(role) * STAFF_WAGE_EFF_STEP;
}
function staffHeadcount(role){
  var p = state.purchases || {};
  return p[STAFF_ROLE_PURCHASE_KEY[role]] || 0;
}
// Provozní náklad navrch (nad rámec základního platu) za hodinu, součet přes
// všechny role — čte se z economyTick()/applyOfflineEarnings() stejným způsobem
// jako ostatní hodinové přírůstky (dtHours).
function staffWageExtraCostPerHour(){
  var total = 0;
  for (var role in STAFF_BASE_WAGE){
    var lvl = staffWageLevel(role);
    if (lvl <= 0) continue;
    total += staffHeadcount(role) * STAFF_BASE_WAGE[role] * STAFF_WAGE_STEP * lvl;
  }
  return total;
}
function setStaffWageLevel(role, level){
  if (!STAFF_BASE_WAGE[role]) return;
  if (!state.staffWageLevel) state.staffWageLevel = {};
  state.staffWageLevel[role] = Math.max(0, Math.min(STAFF_WAGE_MAX_LEVEL, level));
  recompute();
  saveState();
  renderStaffPanel();
  renderHud();
}
function staffCounts(){
  // Personál (CATS 'personal') — "efektivní" počet lidí v každé roli, kde
  // jednorázové "Školení"/"Výcvik" položky násobí přínos existující čety
  // místo dalšího najímání, a navýšený plat (viz výš STAFF_WAGE_EFF_STEP) ji
  // dále násobí (bod 3 zadání: "navýšit plat, čímž se jim zrychlí práce").
  // Nemá vliv na to, jestli se návštěvníci objeví, jen jak rychle je stadion
  // obsluhuje (fronty) a jak rychle se opravuje opotřebení (viz applyWear).
  var p = state.purchases || {};
  return {
    clean: (p.staffCleaner||0) * (p.staffCleanerTraining>0 ? 2 : 1) * staffWageEfficiency('clean'),
    security: (p.staffSecurity||0) * (p.staffSecurityTraining>0 ? 2 : 1) * staffWageEfficiency('security'),
    service: (p.staffService||0) * (p.staffServiceTraining>0 ? 2 : 1) * staffWageEfficiency('service')
  };
}

function groundPlacementsOfType(pred){
  var out = [];
  var list = (state.placements && state.placements[0]) || [];
  for (var i=0;i<list.length;i++){
    var pl = list[i];
    var item = itemById(pl.itemId);
    if (item && pred(item)) out.push({ pl:pl, item:item, idx:i });
  }
  return out;
}
function placementWorldPoint(pl, item){
  return { x: pl.x, z: pl.z };
}
// Bod "před" stavbou — lokální +Z = přední/vstupní strana (stejná
// konvence jako dřív u computeFacingAngle), teď čte přímo pl.rot místo
// dopočítávání z grid pozice.
function placementFrontPoint(pl, item, extra){
  var fp = item.footprint || [1,1];
  var rot = pl.rot || 0;
  var dist = (fp[1]*TILE)/2 + (extra===undefined?0.55:extra);
  return { x: pl.x + Math.sin(rot)*dist, z: pl.z + Math.cos(rot)*dist };
}
// v11 (bod 1 zadani) - "u kazde budovy zaznac, kde ma vchod a kde vychod".
// placementFrontPoint vys zustava sdileny "predni" bod (historicky cil
// chuze), ale ted navic umi vratit DVA samostatne body na teze predni
// hrane - vchod (leva strana) a vychod (prava strana), stejnou konvenci
// rotace jako obbCorners (viz local->world vys). U uzkych (1-bunkovych)
// staveb s jednemi dvermi (kiosek/stanek/pokladna/toaleta) lezi oba body
// tesne vedle sebe na teze fasade - porad ale dva ODLISENE body (viz
// addEntryExitMarkers), ne jeden sdileny. U sirsich staveb (tribuny,
// parkoviste, garaz, 2+ bunek na sirku) lezi na opacnych koncich predni
// hrany, aby slo pozdeji (bod 5 zadani - fronta na zavore/turniketu)
// rozlisit smer "dovnitr" od "ven".
function placementSideFrontPoint(pl, item, extra, lateralSign){
  var fp = item.footprint || [1,1];
  var rot = pl.rot || 0;
  var dist = (fp[1]*TILE)/2 + (extra===undefined?0.55:extra);
  var wide = fp[0] >= 2;
  var lateral = lateralSign * (wide ? (fp[0]*TILE)/2*0.55 : 0.22);
  var cs = Math.cos(rot), sn = Math.sin(rot);
  return { x: pl.x + lateral*cs + dist*sn, z: pl.z - lateral*sn + dist*cs };
}
function placementEntryPoint(pl, item, extra){ return placementSideFrontPoint(pl, item, extra, -1); }
function placementExitPoint(pl, item, extra){ return placementSideFrontPoint(pl, item, extra, 1); }
function pointInsideAnyBuilding(floorId, x, z, pad){
  pad = pad===undefined ? 0.05 : pad;
  var list = (state.placements && state.placements[floorId]) || [];
  for (var i=0;i<list.length;i++){
    var pl = list[i], item = itemById(pl.itemId);
    if (!item || !item.footprint) continue;
    var fp = item.footprint;
    var oScale = itemCollisionScale(item);
    var hw = (fp[0]*TILE*BUILDING_SCALE*oScale)/2 + pad, hd = (fp[1]*TILE*BUILDING_SCALE*oScale)/2 + pad;
    var rot = pl.rot||0, cs = Math.cos(rot), sn = Math.sin(rot);
    var dx = x-pl.x, dz = z-pl.z;
    var lx = dx*cs - dz*sn, lz = dx*sn + dz*cs;
    if (Math.abs(lx) <= hw && Math.abs(lz) <= hd) return { pl:pl, item:item, idx:i };
  }
  return null;
}
function nearestEntryExitPoint(floorId, x, z, maxDist){
  var list = (state.placements && state.placements[floorId]) || [];
  var best = null, bestD = maxDist;
  for (var i=0;i<list.length;i++){
    var pl = list[i], item = itemById(pl.itemId);
    if (!item || !item.footprint) continue;
    var cands = [ placementEntryPoint(pl,item,0.15), placementExitPoint(pl,item,0.15) ];
    for (var c=0;c<cands.length;c++){
      var cp = cands[c];
      var d = Math.hypot(cp.x-x, cp.z-z);
      if (d < bestD){ bestD = d; best = cp; }
    }
  }
  return best;
}

// Skutečná parkovací STÁNÍ (bod 2 zadání) — auta parkují na konkrétním
// vymalovaném/vyznačeném místě uvnitř postaveného parkoviště/garáže, ne
// kdekoliv na trávě. parkingOccupancy je čistě runtime mapa (neukládá se)
// "klíč stání" -> obsazeno; když nejsou volná žádná stání, návštěvník
// prostě nepřijede (viz makeVisitor) — žádné provizorní stání na trávě.
var parkingOccupancy = {};
function parkingLotSlotWorldPoints(pl, item){
  var fp = item.footprint || [3,2];
  var fw = fp[0]*TILE, fd = fp[1]*TILE;
  var width = fw - 0.15;
  var slots = Math.max(1, Math.round(width/1.05)); // stejný vzorec jako MODEL_BUILDERS.parkingBay
  // v24 (bod 6 zadání) — vylepšením parkoviště přibudou další ŘADY aut do
  // hloubky (pokud na to footprint stačí), skutečná fyzická kapacita roste,
  // ne jen číslo ve statistikách — auta se pak reálně vejdou/nevejdou.
  var upDef = getUpgradeDef(item);
  var upLvl = upgradeLevel(pl);
  var maxRowsByDepth = Math.max(1, Math.floor((fd - 0.3) / 0.95));
  var rows = (upDef && upDef.slotsAdd) ? Math.min(1 + upLvl, maxRowsByDepth) : 1;
  var rowSpacing = rows > 1 ? (fd - 0.4) / (rows - 1) : 0;
  var out = [];
  var cs = Math.cos(pl.rot||0), sn = Math.sin(pl.rot||0);
  var n = 0;
  for (var r=0;r<rows;r++){
    var rz = rows > 1 ? (r - (rows-1)/2) * rowSpacing : 0;
    for (var i=0;i<slots;i++){
      var sx = -width/2 + (i+0.5)*(width/slots);
      out.push({ x: pl.x + sx*cs + rz*sn, z: pl.z - sx*sn + rz*cs, idx:n });
      n++;
    }
  }
  return out;
}
function parkingGarageSlotWorldPoints(pl, item){
  var fp = item.footprint || [3,3];
  var n = 6;
  var rot = pl.rot||0;
  var frontDist = (fp[1]*TILE)/2 + 0.7;
  var out = [];
  for (var i=0;i<n;i++){
    var lateral = (i - (n-1)/2) * 0.9;
    out.push({
      x: pl.x + Math.sin(rot)*frontDist + Math.cos(rot)*lateral,
      z: pl.z + Math.cos(rot)*frontDist - Math.sin(rot)*lateral,
      idx:i
    });
  }
  return out;
}
function findFreeParkingSlot(){
  var bays = groundPlacementsOfType(function(it){ return it.model && it.model.type==='parkingBay'; });
  for (var i=0;i<bays.length;i++){
    var pts = parkingLotSlotWorldPoints(bays[i].pl, bays[i].item);
    for (var s=0;s<pts.length;s++){
      var key = 'b' + bays[i].idx + ':' + s;
      if (!parkingOccupancy[key]) return { key:key, point:pts[s] };
    }
  }
  var garages = groundPlacementsOfType(function(it){ return it.id==='parkingGarage'; });
  for (var g=0;g<garages.length;g++){
    var gpts = parkingGarageSlotWorldPoints(garages[g].pl, garages[g].item);
    for (var s2=0;s2<gpts.length;s2++){
      var key2 = 'g' + garages[g].idx + ':' + s2;
      if (!parkingOccupancy[key2]) return { key:key2, point:gpts[s2] };
    }
  }
  return null;
}
// Vstup s pokladnou (ticketOffice) má u tohoto systému přednost — tam
// hráč lidi AKTIVNĚ odbavuje (bod 2 zadání, viz tryProcessCheckIn). Jiné
// bezpečnostní vstupy (turnikety/rámy/vrátnice) fungují jako dřív, jen
// automaticky.
// v24 (bod 2 zadání) — "pokud je k dispozici víc pokladen nebo turniketů,
// návštěvníci se chytře rozdělí": výběr už nejde jen podle nejbližší
// vzdálenosti (to by při dvou vchodech vždy nahnalo všechny do jednoho,
// bližšího), ale podle "skóre" = vzdálenost + penalizace za už čekající
// frontu (gateQueues, viz updateVisitors). Krátká fronta u vzdálenějšího
// vchodu tak snadno vyhraje nad dlouhou frontou u bližšího — přesně to,
// co by udělal skutečný člověk, který vidí obě fronty.
var QUEUE_LENGTH_PENALTY = 55; // world-units "ekvivalent vzdálenosti" za jednoho čekajícího v frontě
function pickBestGate(pool, fromPoint){
  if (!pool.length) return null;
  var best = null, bestScore = Infinity;
  for (var i=0;i<pool.length;i++){
    var wp = placementWorldPoint(pool[i].pl, pool[i].item);
    var dist = Math.hypot(wp.x-fromPoint.x, wp.z-fromPoint.z);
    var key = floorPlacementKey(pool[i].idx);
    var qLen = (gateQueues[key] && gateQueues[key].count) || 0;
    var score = dist + qLen * QUEUE_LENGTH_PENALTY;
    if (score < bestScore){ bestScore = score; best = pool[i]; }
  }
  return best;
}
// Vstup s pokladnou (ticketOffice) má u tohoto systému přednost — tam
// hráč lidi AKTIVNĚ odbavuje (bod 2 zadání, viz tryProcessCheckIn). Jiné
// bezpečnostní vstupy (turnikety/rámy/vrátnice) fungují jako dřív, jen
// automaticky.
function pickEntrance(fromPoint){
  var ticketGates = groundPlacementsOfType(function(it){ return it.id === 'ticketOffice'; });
  var pool = ticketGates.length ? ticketGates : groundPlacementsOfType(function(it){
    return it.id==='turnstile' || it.id==='securityScannerGate' || it.id==='guardBooth';
  });
  return pickBestGate(pool, fromPoint);
}
// v9 (bod 1 zadání) — "nejprve lístek v pokladně, pak turniket": po
// odbavení u pokladny (viz afterTicketPurchase) hledáme nejbližší
// POSTAVENÝ turniket k aktuální pozici chodce, ne k autu/parkovišti — ať
// návštěvník neběhá zbytečně přes celý stadion, jen k nejbližšímu vstupu.
// v24 (bod 2 zadání) — teď taky chytře rozdělené mezi víc turniketů
// (viz pickBestGate výš), ne jen "vždy ten nejbližší".
function nearestTurnstile(fromPoint){
  var pool = groundPlacementsOfType(function(it){ return it.model && it.model.type === 'turnstile'; });
  return pickBestGate(pool, fromPoint);
}
// v11 (bod 5 zadani) - nejblizsi postavena zavora na parkovisti (viz
// nearestTurnstile vys, stejny vzor).
function nearestBarrier(fromPoint){
  var pool = groundPlacementsOfType(function(it){ return it.id === 'parkingBarrier'; });
  if (!pool.length) return null;
  var best = null, bestD = Infinity;
  for (var i=0;i<pool.length;i++){
    var wp = placementWorldPoint(pool[i].pl, pool[i].item);
    var d = (wp.x-fromPoint.x)*(wp.x-fromPoint.x) + (wp.z-fromPoint.z)*(wp.z-fromPoint.z);
    if (d < bestD){ bestD = d; best = pool[i]; }
  }
  return best;
}
// Uvolni auto na cele fronty zavory - otevre rameno (viz animateScenery ->
// userData.barrierArmPivot), auto pokracuje k parkovacimu mistu.
function resolveBarrierPass(v){
  if (v.barrierKey && gateQueues[v.barrierKey]) gateQueues[v.barrierKey].count = Math.max(0, gateQueues[v.barrierKey].count-1);
  if (v.barrierPl && placedGroups[v.barrierPl.idx]){
    var g = placedGroups[v.barrierPl.idx];
    g.userData.barrierOpen = true;
    g.userData.barrierCloseAt = Date.now() + 1800;
  }
  v.barrierKey = null;
  v.route = null;
  v.phase = 'driveToPark';
}
// v24 (bod 5 zadání) — "Zruš samostatné políčko silnice v obchodě. Když si
// hráč koupí parkoviště, automaticky se k němu připojí malá cesta, která
// se rovnou plynule napojí na hlavní silnici." Nahrazuje dřívější ruční
// pokládání jednotlivých úseků `accessRoad` — auto teď najde parkoviště,
// ke kterému skutečně patří (nejbližší k cíli), spočítá nejbližší bod na
// hlavní "nekonečné" silnici (viz buildRoadNetwork) a jede přesně po téže
// přípojce, jakou vidí hráč vykreslenou (viz buildParkingRoadConnectors).
function nearestPointOnRoadNet(net, x, z){
  var half = net.armLen/2;
  var xArmPt = { x: Math.max(net.cx-half, Math.min(net.cx+half, x)), z: net.cz };
  var zArmPt = { x: net.cx, z: Math.max(net.cz-half, Math.min(net.cz+half, z)) };
  var dX = Math.hypot(xArmPt.x-x, xArmPt.z-z), dZ = Math.hypot(zArmPt.x-x, zArmPt.z-z);
  return dX <= dZ ? xArmPt : zArmPt;
}
// Bod na obvodu (natočeného) obdélníku stavby, ve směru k `tx,tz` — stejná
// local/world konvence jako standLocalToWorld/pointInsideAnyBuilding výš.
// Použito na najetí přípojky přesně na hranu parkoviště, ne do jeho středu.
function boxEdgePointToward(cx, cz, hw, hd, rot, tx, tz){
  var cs = Math.cos(rot||0), sn = Math.sin(rot||0);
  var dx = tx-cx, dz = tz-cz;
  var lx = dx*cs - dz*sn, lz = dx*sn + dz*cs;
  var len = Math.hypot(lx,lz) || 1;
  var ux = lx/len, uz = lz/len;
  var tX = (Math.abs(ux) > 1e-6) ? hw/Math.abs(ux) : Infinity;
  var tZ = (Math.abs(uz) > 1e-6) ? hd/Math.abs(uz) : Infinity;
  var t = Math.min(tX, tZ);
  var elx = ux*t, elz = uz*t;
  return { x: cx + elx*cs + elz*sn, z: cz - elx*sn + elz*cs };
}
function nearestParkingLotTo(pt){
  var lots = groundPlacementsOfType(function(it){ return (it.model && it.model.type==='parkingBay') || it.id==='parkingGarage'; });
  var best = null, bestD = Infinity;
  for (var i=0;i<lots.length;i++){
    var d = Math.hypot(lots[i].pl.x-pt.x, lots[i].pl.z-pt.z);
    if (d < bestD){ bestD = d; best = lots[i]; }
  }
  return best;
}
function carRoadRoute(fromPos, toPos){
  var net = lastRoadNet;
  var lot = net ? nearestParkingLotTo(toPos) : null;
  if (!net || !lot) return [ { x:toPos.x, z:toPos.z } ];
  var fp = lot.item.footprint || [3,2];
  var hw = (fp[0]*TILE)/2, hd = (fp[1]*TILE)/2;
  var anchor = nearestPointOnRoadNet(net, lot.pl.x, lot.pl.z);
  var edgePt = boxEdgePointToward(lot.pl.x, lot.pl.z, hw, hd, lot.pl.rot||0, anchor.x, anchor.z);
  return [ anchor, edgePt, { x:toPos.x, z:toPos.z } ];
}
// Vykreslí tutéž automatickou přípojku (viz carRoadRoute výš) jako
// skutečnou dlážděnou cestu ve scéně — jedna přípojka na každé postavené
// parkoviště/parkovací dům, přímo napojená na hlavní silnici. Volané z
// rebuildBuildings() (ne z buildSurroundings(), ať se nemusí kvůli
// koupi/prodeji parkoviště předělávat celé drahé okolí/les) — používá
// lastRoadNet, který nastavuje buildSurroundings() při posledním rebuildu
// podlahy.
function buildParkingRoadConnectors(net){
  var group = new THREE.Group();
  if (!net) return group;
  var lots = groundPlacementsOfType(function(it){ return (it.model && it.model.type==='parkingBay') || it.id==='parkingGarage'; });
  for (var i=0;i<lots.length;i++){
    var pl = lots[i].pl, item = lots[i].item;
    var fp = item.footprint || [3,2];
    var hw = (fp[0]*TILE)/2, hd = (fp[1]*TILE)/2;
    var anchor = nearestPointOnRoadNet(net, pl.x, pl.z);
    var edgePt = boxEdgePointToward(pl.x, pl.z, hw, hd, pl.rot||0, anchor.x, anchor.z);
    var dx = anchor.x-edgePt.x, dz = anchor.z-edgePt.z, len = Math.hypot(dx,dz);
    if (len < 0.3) continue;
    var mx = (anchor.x+edgePt.x)/2, mz = (anchor.z+edgePt.z)/2;
    group.add(buildStraightRoad(dx/len, dz/len, len, mx, mz, 1.3));
  }
  return group;
}
// Návštěvníci už nechodí náhodně přes hřiště (bod 2 zadání) — pokud by
// rovná trasa procházela obdélníkem hrací plochy, vloží se jedna
// zajížďka přes nejbližší roh hřiště.
function segmentHitsPitch(a, b, floor){
  if (!floor.pitch) return false;
  var pr = pitchWorldRect(floor);
  var mx = (a.x+b.x)/2, mz = (a.z+b.z)/2, pad = 0.6;
  return mx > pr.x0-pad && mx < pr.x1+pad && mz > pr.z0-pad && mz < pr.z1+pad;
}
function routeAroundPitch(a, b){
  var floor = floorById(0);
  if (!segmentHitsPitch(a,b,floor)) return [b];
  var pr = pitchWorldRect(floor), pad = 1.0;
  var corners = [
    { x:pr.x0-pad, z:pr.z0-pad }, { x:pr.x1+pad, z:pr.z0-pad },
    { x:pr.x1+pad, z:pr.z1+pad }, { x:pr.x0-pad, z:pr.z1+pad }
  ];
  var best = corners[0], bestD = Infinity;
  for (var i=0;i<corners.length;i++){
    var d = Math.hypot(a.x-corners[i].x,a.z-corners[i].z) + Math.hypot(b.x-corners[i].x,b.z-corners[i].z);
    if (d < bestD){ bestD = d; best = corners[i]; }
  }
  return [best, b];
}

/* --------------------------------------------------------------------
   14f) SÍŤ CEST — chůze výhradně po nakreslených cestách (v6, bod 4
   zadání). Z bodů každého nakresleného úseku (viz state.paths, ruční
   kreslení v sekci 16c) postavíme jednoduchý graf (uzly = body, hrany =
   segmenty mezi nimi, délka jako váha) a nejkratší cestu mezi dvěma uzly
   hledáme Dijkstrou — graf má v praxi řádově desítky uzlů, není potřeba nic
   sofistikovanějšího. Poslední/první krok (od skutečné pozice k nejbližšímu
   uzlu sítě, resp. od sítě k cíli uvnitř/u budovy) zůstává rovná "spojka" —
   viz zadání bod 4, kde se cesta má na budovu jen napojit, ne vést skrz ni.
   -------------------------------------------------------------------- */
var pathGraphCache = {}; // { floorId: {nodes, adj} } — invalidováno v rebuildPaths()
function buildPathGraph(floorId){
  var list = (state.paths && state.paths[floorId]) || [];
  var nodes = [];
  var adj = [];
  var NODE_MERGE_DIST = 0.5;
  function nodeIndexFor(pt){
    for (var i=0;i<nodes.length;i++){
      if (Math.hypot(nodes[i].x-pt.x, nodes[i].z-pt.z) < NODE_MERGE_DIST) return i;
    }
    nodes.push({ x:pt.x, z:pt.z }); adj.push([]);
    return nodes.length-1;
  }
  function addEdge(a, b){
    var dx = nodes[b].x-nodes[a].x, dz = nodes[b].z-nodes[a].z, len = Math.hypot(dx,dz);
    adj[a].push({ to:b, len:len }); adj[b].push({ to:a, len:len });
  }
  for (var p=0; p<list.length; p++){
    var pts = list[p].points || [];
    var prevIdx = -1;
    for (var j=0; j<pts.length; j++){
      var idx = nodeIndexFor(pts[j]);
      if (prevIdx !== -1 && prevIdx !== idx) addEdge(prevIdx, idx);
      prevIdx = idx;
    }
  }
  return { nodes:nodes, adj:adj };
}
function getPathGraph(floorId){
  if (!pathGraphCache[floorId]) pathGraphCache[floorId] = buildPathGraph(floorId);
  return pathGraphCache[floorId];
}
function invalidatePathGraph(floorId){ delete pathGraphCache[floorId]; }
function nearestPathNode(graph, pt){
  if (!graph || !graph.nodes.length) return -1;
  var best = -1, bestD = Infinity;
  for (var i=0;i<graph.nodes.length;i++){
    var d = Math.hypot(graph.nodes[i].x-pt.x, graph.nodes[i].z-pt.z);
    if (d < bestD){ bestD = d; best = i; }
  }
  return best;
}
function graphShortestPath(graph, startIdx, endIdx){
  if (startIdx === endIdx) return [startIdx];
  var n = graph.nodes.length;
  var dist = new Array(n).fill(Infinity); dist[startIdx] = 0;
  var prev = new Array(n).fill(-1);
  var visited = new Array(n).fill(false);
  for (var iter=0; iter<n; iter++){
    var u = -1, ud = Infinity;
    for (var i=0;i<n;i++){ if (!visited[i] && dist[i] < ud){ ud = dist[i]; u = i; } }
    if (u === -1) break;
    visited[u] = true;
    if (u === endIdx) break;
    var neighbors = graph.adj[u] || [];
    for (var k=0;k<neighbors.length;k++){
      var e = neighbors[k], nd = dist[u] + e.len;
      if (nd < dist[e.to]){ dist[e.to] = nd; prev[e.to] = u; }
    }
  }
  if (dist[endIdx] === Infinity) return null;
  var path = [endIdx], cur = endIdx;
  while (cur !== startIdx){ cur = prev[cur]; if (cur === -1) return null; path.push(cur); }
  path.reverse();
  return path;
}
// Vrátí pole waypointů po síti nakreslených cest od `from` k `to`, nebo
// null, pokud dané patro ještě žádné cesty nemá (viz beginRoute — pak se
// použije starý fallback, ať hra nezůstane bez pohybu úplně od začátku).
function computeWalkRoute(floorId, from, to){
  var graph = getPathGraph(floorId);
  if (!graph || !graph.nodes.length) return null;
  // v8 (bod 1 zadání) — "vynucená inteligence chodců": pokud návštěvník
  // stojí mimo síť cest (spawn bod, staré save, odchýlení), první krok
  // trasy musí vždy vést na NEJBLIŽŠÍ BOD sítě — kolmý průmět na nejbližší
  // úsek (nearestPointOnPathNetwork), ne jen na nejbližší uzel — teprve
  // odsud se pokračuje po síti. Díky tomu se každý nový beginRoute() sám
  // "vrátí na cestu", i kdyby chodec ze záhadného důvodu skončil na trávě.
  var startProj = nearestPointOnPathNetwork(floorId, from);
  var sIdx = nearestPathNode(graph, startProj || from);
  var eIdx = nearestPathNode(graph, to);
  if (sIdx === -1 || eIdx === -1) return null;
  var nodePath = graphShortestPath(graph, sIdx, eIdx);
  if (!nodePath) return null;
  var route = [];
  if (startProj && Math.hypot(startProj.x-from.x, startProj.z-from.z) > 0.08) route.push({ x:startProj.x, z:startProj.z });
  for (var i=0;i<nodePath.length;i++) route.push({ x:graph.nodes[nodePath[i]].x, z:graph.nodes[nodePath[i]].z });
  route.push({ x:to.x, z:to.z }); // krátká "spojka" ze sítě k reálnému cíli (dveře/auto)
  return route;
}

// -------------------------------------------------------------------
// v7 (bod 1 zadani) - "Musi chodit vyhradne po vytvorenych cestach. Pokud
// cesta nevede k cili, musi hledat trasu po siti cest." computeWalkRoute()
// vys uz umel chodit po nakreslene siti, ale posledni usek ("spojka" ze
// site k realnemu cili) mohl byt libovolne dlouhy primy usek pres travnik,
// kdyz cesta k dane budove nedosahovala - to byl zdroj "chozeni halabala".
// Reseni: kdykoliv se neco postavi/presune/zboura, pro kazdou budovu, ke
// ktere chodi navstevnici (vstup, tribuny, wc, obcerstveni, parkoviste),
// automaticky dokreslime kratkou spojovaci cestu z nejblizsiho bodu
// existujici site k jejimu vstupnimu bodu - stejna konvence jako
// snapPathEndpoint/finishDrawingPath u rucne kreslenych cest, jen
// automaticky. Diky tomu je "spojka" v computeWalkRoute vzdy jen par
// desitek centimetru (kousek od dveri k siti), nikdy napric celym hristem.
function isVisitorRelevantItem(item){
  if (!item) return false;
  // v9 — isSecurityPostItem (viz níže u personálu) navíc správně pokrývá i
  // expressTurnstileGold (dřív chybělo, kontrolovalo se jen doslovné
  // item.id==='turnstile'), takže i zlaté turnikety teď dostanou
  // automatickou spojovací cestu.
  if (isSecurityPostItem(item)) return true;
  if (item.id === 'restroom' || item.id === 'parkingGarage') return true;
  if (item.cat === 'tribuny' || item.cat === 'obcerstveni') return true;
  if (item.model && item.model.type === 'parkingBay') return true;
  return false;
}
function closestPointOnSegment(a, b, p){
  var dx = b.x-a.x, dz = b.z-a.z;
  var lenSq = dx*dx + dz*dz;
  if (lenSq < 1e-6) return { x:a.x, z:a.z };
  var t = ((p.x-a.x)*dx + (p.z-a.z)*dz) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return { x:a.x + t*dx, z:a.z + t*dz };
}
function nearestPointOnPathNetwork(floorId, pt){
  var list = (state.paths && state.paths[floorId]) || [];
  var best = null, bestD = Infinity;
  for (var p=0;p<list.length;p++){
    var pts = list[p].points || [];
    if (pts.length === 1){
      var d1 = Math.hypot(pts[0].x-pt.x, pts[0].z-pt.z);
      if (d1 < bestD){ bestD = d1; best = { x:pts[0].x, z:pts[0].z }; }
      continue;
    }
    for (var j=0;j<pts.length-1;j++){
      var proj = closestPointOnSegment(pts[j], pts[j+1], pt);
      var d = Math.hypot(proj.x-pt.x, proj.z-pt.z);
      if (d < bestD){ bestD = d; best = proj; }
    }
  }
  return best;
}
var AUTO_PATH_CONNECT_DIST = 0.5; // pod touto vzdalenosti je budova uz "u cesty", spojka zbytecna

/* --------------------------------------------------------------------
   14f-2) v23 (bod 1 zadani) - SKUTECNA KOLIZNI NAVIGACE: chodci i auta
   nesmi prochazet zdmi budov ani hristem. Runtime mrizka (navgrid) nad
   pudorysem patra, kde je bunka "blokovana", pokud ji prekryva jakakoliv
   postavena budova (stejna kolizni obalka jako spotFree/BUILDING_SCALE)
   nebo hraci plocha. A* nad touto mrizkou + string-pulling (zjednoduseni
   na par rovnych useku) da hladkou trasu, ktera budovy VZDY obchazi a
   dovnitr vstupuje jen skrz volny bod pred vchodem (viz
   placementFrontPoint/placementEntryPoint - ty uz lezi mimo blokovanou
   zonu, protoze se pocitaji s odstupem od fasady). Pouziva se v
   beginRoute/computeFreeRoute (chodci, hlidkujici ostraha) a pro
   posledni useky autoparkovaci trasy (driveToPark) - nahrazuje drivejsi
   "primka + jen hriste se obchazi" chovani z v15-v22.
   -------------------------------------------------------------------- */
// v24 (bod 2 zadání) — navigační mřížka přepracovaná: jemnější buňky
// (0.5 m místo 1.2 m), budovy se blokují PŘESNĚ podle svého natočeného
// půdorysu (OBB), ne hrubým opsaným čtvercem, a hlavně se do mřížky nově
// zapisují i ZDI — obvodová zeď haly (s otvorem hlavního vchodu) a zdi
// všech místností (jen hrany ve wallEdges, dveřní otvory zůstávají
// průchozí). Dřív mřížka o zdech vůbec nevěděla, proto lidé procházeli
// zdmi místností. Každá blokovaná buňka si pamatuje "vlastníka" (index
// stavby / zeď / hřiště) — když cíl leží uvnitř stavby (pult stánku,
// sedadlo tribuny), hledá se nejbližší volná buňka jen PŘES TUTÉŽ stavbu,
// nikdy přes cizí zeď. Ploché věci (parkoviště, silnice, cesty) a stavby
// uvnitř místností (ty ohraničují zdi místnosti) chůzi neblokují.
var NAV_CELL = 0.5; // world jednotky na buňku navigační mřížky
var NAV_OWNER_FREE = -1, NAV_OWNER_WALL = -2, NAV_OWNER_PITCH = -3;
var NAV_FLAT_TYPES = { parkingBay:1, roadSegment:1, turnstile:1, securityScanner:1, gate:1, barrierGate:1 }; // ploché nebo PRŮCHOZÍ (turniket/rám se prochází, ne obchází)
var navGridCache = {};
function navFloorWallSegments(floor){
  // Seznam úseček zdí [{ax,az,bx,bz,t}] pro dané patro.
  var segs = [];
  if (floor.id === 0 || floor.staffOnly){
    var halfW = floor.gridW*TILE/2, halfD = floor.gridD*TILE/2;
    var wx = halfW + 1.0, wz = halfD + 1.0, GATE_HALF = 2.6, t = 0.34 + 0.42; // + vysazené bloky fasády
    segs.push({ ax:-wx, az:-wz, bx:wx, bz:-wz, t:t });
    segs.push({ ax:-wx, az:-wz, bx:-wx, bz:wz, t:t });
    segs.push({ ax:wx, az:-wz, bx:wx, bz:wz, t:t });
    segs.push({ ax:-wx, az:wz, bx:-GATE_HALF, bz:wz, t:t });
    segs.push({ ax:GATE_HALF, az:wz, bx:wx, bz:wz, t:t });
  }
  var slots = (typeof computeRoomSlots === 'function') ? computeRoomSlots(floor) : [];
  for (var i=0;i<slots.length;i++){
    var s = slots[i];
    if (s.poly){
      var n = s.poly.length;
      (s.wallEdges||[]).forEach(function(ei){
        var a = s.poly[ei], b = s.poly[(ei+1)%n];
        segs.push({ ax:a.x, az:a.z, bx:b.x, bz:b.z, t:0.12 });
      });
    } else if (s.w && s.d){
      var cs = Math.cos(s.rot||0), sn = Math.sin(s.rot||0);
      var L = function(lx, lz){ return { x: s.x + lx*cs + lz*sn, z: s.z - lx*sn + lz*cs }; };
      var p1 = L(-s.d/2, -s.w/2), p2 = L(-s.d/2, s.w/2), p3 = L(s.d/2, -s.w/2), p4 = L(s.d/2, s.w/2);
      segs.push({ ax:p1.x, az:p1.z, bx:p2.x, bz:p2.z, t:0.12 });
      segs.push({ ax:p1.x, az:p1.z, bx:p3.x, bz:p3.z, t:0.12 });
      segs.push({ ax:p2.x, az:p2.z, bx:p4.x, bz:p4.z, t:0.12 });
    }
  }
  return segs;
}
function navItemBlocks(item, pl){
  if (!item || !item.footprint || !item.model) return false;
  if (item.noPlacement) return false;           // branky/tabule — nejsou fyzická překážka na zemi
  if (NAV_FLAT_TYPES[item.model.type]) return false;
  if (pl && pl.roomSlotId) return false;        // obchod v místnosti — ohraničují ho zdi místnosti
  return true;
}
function buildNavGrid(floorId){
  var floor = floorById(floorId);
  var fx = floorHalfExtents(floor);
  var cols = Math.max(2, Math.ceil((fx.hw*2)/NAV_CELL));
  var rows = Math.max(2, Math.ceil((fx.hd*2)/NAV_CELL));
  var ox = -fx.hw, oz = -fx.hd;
  var blocked = new Uint8Array(cols*rows);
  var owner = new Int16Array(cols*rows); owner.fill(NAV_OWNER_FREE);
  function cellRange(x0,z0,x1,z1){
    return {
      c0: Math.max(0, Math.floor((x0-ox)/NAV_CELL)), c1: Math.min(cols-1, Math.floor((x1-ox)/NAV_CELL)),
      r0: Math.max(0, Math.floor((z0-oz)/NAV_CELL)), r1: Math.min(rows-1, Math.floor((z1-oz)/NAV_CELL))
    };
  }
  function mark(c, r, who){ var k = r*cols+c; if (!blocked[k] || who === NAV_OWNER_WALL){ blocked[k] = 1; owner[k] = who; } }
  var list = (state.placements && state.placements[floorId]) || [];
  var PAD = 0.18;
  for (var i=0;i<list.length;i++){
    var pl = list[i], item = itemById(pl.itemId);
    if (!navItemBlocks(item, pl)) continue;
    var fp = item.footprint, oScale = itemCollisionScale(item);
    var hw = (fp[0]*TILE*BUILDING_SCALE*oScale)/2 + PAD, hd = (fp[1]*TILE*BUILDING_SCALE*oScale)/2 + PAD;
    var rot = pl.rot||0, cs = Math.cos(rot), sn = Math.sin(rot);
    var rr = Math.hypot(hw,hd);
    var rg = cellRange(pl.x-rr, pl.z-rr, pl.x+rr, pl.z+rr);
    for (var r=rg.r0;r<=rg.r1;r++) for (var c=rg.c0;c<=rg.c1;c++){
      var px = ox+(c+0.5)*NAV_CELL - pl.x, pz = oz+(r+0.5)*NAV_CELL - pl.z;
      var lx = px*cs - pz*sn, lz = px*sn + pz*cs;
      if (Math.abs(lx) <= hw && Math.abs(lz) <= hd) mark(c, r, i);
    }
  }
  if (floor.pitch){
    var pr = pitchWorldRect(floor);
    var prg = cellRange(pr.x0-0.2, pr.z0-0.2, pr.x1+0.2, pr.z1+0.2);
    for (var r2=prg.r0;r2<=prg.r1;r2++) for (var c2=prg.c0;c2<=prg.c1;c2++) mark(c2, r2, NAV_OWNER_PITCH);
  }
  var walls = navFloorWallSegments(floor);
  for (var w=0; w<walls.length; w++){
    var sg = walls[w], half = sg.t/2 + 0.26;
    var wrg = cellRange(Math.min(sg.ax,sg.bx)-half, Math.min(sg.az,sg.bz)-half, Math.max(sg.ax,sg.bx)+half, Math.max(sg.az,sg.bz)+half);
    for (var r3=wrg.r0;r3<=wrg.r1;r3++) for (var c3=wrg.c0;c3<=wrg.c1;c3++){
      var cp = closestPointOnSegment({x:sg.ax,z:sg.az},{x:sg.bx,z:sg.bz},{ x:ox+(c3+0.5)*NAV_CELL, z:oz+(r3+0.5)*NAV_CELL });
      if (Math.hypot(cp.x-(ox+(c3+0.5)*NAV_CELL), cp.z-(oz+(r3+0.5)*NAV_CELL)) <= half) mark(c3, r3, NAV_OWNER_WALL);
    }
  }
  return { cols:cols, rows:rows, ox:ox, oz:oz, blocked:blocked, owner:owner };
}
function getNavGrid(floorId){
  if (!navGridCache[floorId]) navGridCache[floorId] = buildNavGrid(floorId);
  return navGridCache[floorId];
}
function invalidateNavGrid(floorId){ delete navGridCache[floorId]; if (typeof invalidateLotConnectors === 'function') invalidateLotConnectors(); }
function navCellIndex(grid, x, z){
  var c = Math.floor((x-grid.ox)/NAV_CELL), r = Math.floor((z-grid.oz)/NAV_CELL);
  if (c<0) c=0; if (c>=grid.cols) c=grid.cols-1;
  if (r<0) r=0; if (r>=grid.rows) r=grid.rows-1;
  return { c:c, r:r };
}
function navCellBlocked(grid, c, r){
  if (c<0||r<0||c>=grid.cols||r>=grid.rows) return true;
  return grid.blocked[r*grid.cols+c] === 1;
}
// Je bod ve světě na blokované buňce (zeď/budova/hřiště)? Použito i pro
// korekce při vzájemném odtlačování lidí — nikdo nesmí být "vtlačen" do zdi.
function navPointBlocked(floorId, x, z){
  var grid = getNavGrid(floorId);
  var c = Math.floor((x-grid.ox)/NAV_CELL), r = Math.floor((z-grid.oz)/NAV_CELL);
  if (c<0||r<0||c>=grid.cols||r>=grid.rows) return false; // mimo mřížku = volná krajina/silnice
  return grid.blocked[r*grid.cols+c] === 1 && grid.owner[r*grid.cols+c] === NAV_OWNER_WALL;
}
// Nejbližší volná buňka k (c0,r0). Leží-li výchozí buňka uvnitř překážky,
// prohledává se (BFS) jen skrz buňky TÉŽE překážky — z pultu stánku se tedy
// "vyjde" jeho vlastní přední stranou, nikdy ne skrz sousední zeď.
function nearestFreeNavCell(grid, c0, r0){
  if (!navCellBlocked(grid, c0, r0)) return { c:c0, r:r0 };
  var cols = grid.cols, rows = grid.rows;
  var startOwner = grid.owner[r0*cols+c0];
  var passOwn = startOwner >= 0; // uvnitř budovy smíme projít jejím vlastním půdorysem
  var seen = new Uint8Array(cols*rows);
  var q = [r0*cols+c0]; seen[r0*cols+c0] = 1;
  var head = 0, fallback = null;
  while (head < q.length && head < 6000){
    var k = q[head++], r = Math.floor(k/cols), c = k - r*cols;
    var N = [[1,0],[-1,0],[0,1],[0,-1]];
    for (var d=0; d<4; d++){
      var nc = c+N[d][0], nr = r+N[d][1];
      if (nc<0||nr<0||nc>=cols||nr>=rows) continue;
      var nk = nr*cols+nc;
      if (seen[nk]) continue;
      seen[nk] = 1;
      if (!grid.blocked[nk]) return { c:nc, r:nr };
      if (!passOwn || grid.owner[nk] === startOwner) q.push(nk);
      else if (!fallback && grid.owner[nk] !== NAV_OWNER_WALL) fallback = nk;
    }
  }
  // Uzavřeno (hodně natěsnané stavby) — záložní prohledání bez omezení vlastníka.
  for (var rad=1; rad<=40; rad++){
    for (var dr=-rad; dr<=rad; dr++) for (var dc=-rad; dc<=rad; dc++){
      if (Math.max(Math.abs(dc),Math.abs(dr)) !== rad) continue;
      if (!navCellBlocked(grid, c0+dc, r0+dr)) return { c:c0+dc, r:r0+dr };
    }
  }
  return { c:c0, r:r0 };
}
function navLineClear(grid, ax, az, bx, bz){
  var dx = bx-ax, dz = bz-az, len = Math.hypot(dx,dz);
  if (len < 1e-6) return true;
  var steps = Math.max(1, Math.ceil(len/(NAV_CELL*0.3)));
  for (var s=0; s<=steps; s++){
    var t = s/steps, x = ax+dx*t, z = az+dz*t;
    var c = Math.floor((x-grid.ox)/NAV_CELL), r = Math.floor((z-grid.oz)/NAV_CELL);
    if (c<0||r<0||c>=grid.cols||r>=grid.rows) continue; // mimo mřížku (silnice/les) = volno
    if (grid.blocked[r*grid.cols+c]) return false;
  }
  return true;
}
// A* nad mřížkou s binární haldou (dřív lineární hledání minima — při
// jemnější mřížce by to bylo zbytečně pomalé). Diagonální krok je povolen
// jen tehdy, když jsou volné OBĚ sousední ortogonální buňky — nikdo tedy
// "neproklouzne" šikmo přes roh zdi.
function navAStar(grid, startC, startR, goalC, goalR){
  var cols = grid.cols, rows = grid.rows, total = cols*rows;
  var gScore = new Float32Array(total); gScore.fill(Infinity);
  var came = new Int32Array(total); came.fill(-1);
  var closed = new Uint8Array(total);
  var heapK = [], heapF = [];
  function push(k, f){
    heapK.push(k); heapF.push(f);
    var i = heapK.length-1;
    while (i > 0){
      var p = (i-1)>>1; if (heapF[p] <= heapF[i]) break;
      var tk = heapK[p]; heapK[p] = heapK[i]; heapK[i] = tk;
      var tf = heapF[p]; heapF[p] = heapF[i]; heapF[i] = tf; i = p;
    }
  }
  function pop(){
    var top = heapK[0], lk = heapK.pop(), lf = heapF.pop();
    if (heapK.length){
      heapK[0] = lk; heapF[0] = lf;
      var i = 0, n = heapK.length;
      while (true){
        var l = i*2+1, r = l+1, m = i;
        if (l < n && heapF[l] < heapF[m]) m = l;
        if (r < n && heapF[r] < heapF[m]) m = r;
        if (m === i) break;
        var tk = heapK[m]; heapK[m] = heapK[i]; heapK[i] = tk;
        var tf = heapF[m]; heapF[m] = heapF[i]; heapF[i] = tf; i = m;
      }
    }
    return top;
  }
  var sk = startR*cols+startC, gk = goalR*cols+goalC;
  gScore[sk] = 0; push(sk, 0);
  var DIRS = [[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.4142],[1,-1,1.4142],[-1,1,1.4142],[-1,-1,1.4142]];
  var iterCap = 30000;
  while (heapK.length && iterCap-- > 0){
    var ck = pop();
    if (closed[ck]) continue;
    if (ck === gk){
      var path = [], back = ck;
      while (back !== -1){ var rr = Math.floor(back/cols); path.push({ c: back-rr*cols, r: rr }); back = came[back]; }
      path.reverse();
      return path;
    }
    closed[ck] = 1;
    var cr = Math.floor(ck/cols), cc = ck - cr*cols;
    for (var d=0; d<8; d++){
      var nc = cc+DIRS[d][0], nr = cr+DIRS[d][1];
      if (navCellBlocked(grid, nc, nr)) continue;
      if (d >= 4 && (navCellBlocked(grid, cc+DIRS[d][0], cr) || navCellBlocked(grid, cc, cr+DIRS[d][1]))) continue;
      var nk = nr*cols+nc;
      if (closed[nk]) continue;
      var ng = gScore[ck] + DIRS[d][2];
      if (ng < gScore[nk]){
        gScore[nk] = ng; came[nk] = ck;
        var dxh = Math.abs(goalC-nc), dzh = Math.abs(goalR-nr);
        push(nk, ng + (dxh+dzh) + (1.4142-2)*Math.min(dxh,dzh)); // oktilová heuristika
      }
    }
  }
  return null;
}
function computeAvoidRoute(floorId, from, to){
  var grid = getNavGrid(floorId);
  if (navLineClear(grid, from.x, from.z, to.x, to.z)) return [ { x:to.x, z:to.z } ];
  var s0 = navCellIndex(grid, from.x, from.z), e0 = navCellIndex(grid, to.x, to.z);
  var s = nearestFreeNavCell(grid, s0.c, s0.r), e = nearestFreeNavCell(grid, e0.c, e0.r);
  var cellPath = navAStar(grid, s.c, s.r, e.c, e.r);
  if (!cellPath || !cellPath.length) return null;
  var pts = [ { x:from.x, z:from.z } ];
  for (var i=0;i<cellPath.length;i++){
    pts.push({ x: grid.ox + (cellPath[i].c+0.5)*NAV_CELL, z: grid.oz + (cellPath[i].r+0.5)*NAV_CELL });
  }
  pts.push({ x:to.x, z:to.z });
  // String-pulling — zjednoduší schodovitou buněčnou trasu na pár rovných
  // úseků, ale jen tam, kde je přímka opravdu volná (první/poslední bod
  // může ležet uvnitř vlastní stavby, proto se k nim vždy jde přes
  // nejbližší volnou buňku, viz výš).
  var simplified = [pts[0]];
  var idx = 0;
  while (idx < pts.length-1){
    var next = idx+1;
    var startInside = (idx === 0) && !navLineClear(grid, pts[0].x, pts[0].z, pts[0].x, pts[0].z);
    if (!startInside){
      for (var look=pts.length-1; look>idx+1; look--){
        if (navLineClear(grid, pts[idx].x, pts[idx].z, pts[look].x, pts[look].z)){ next = look; break; }
      }
    }
    simplified.push(pts[next]);
    idx = next;
  }
  simplified.shift();
  return simplified;
}
function avoidRouteThroughPoints(floorId, startPos, pts){
  var out = [];
  var cur = startPos;
  for (var i=0;i<pts.length;i++){
    var seg = computeAvoidRoute(floorId, cur, pts[i]);
    if (seg){ for (var j=0;j<seg.length;j++) out.push(seg[j]); }
    else out.push({ x:pts[i].x, z:pts[i].z });
    cur = pts[i];
  }
  return out;
}
// Znovu vygeneruje VSECHNY automaticke spojovaci cesty pro dane patro (od
// nuly, podle aktualnich state.placements) - jednodussi a bezpecnejsi nez
// spravovat spojky per-index pri presunu/prodeji (indexy placementu se pri
// prodeji preskladaji). Rucni (hracem nakreslene) cesty zustavaji netknute
// (filtrujeme jen ty s priznakem auto:true).
function regenerateAutoConnectorPaths(floorId){
  if (!state || !state.paths) return;
  var kept = (state.paths[floorId] || []).filter(function(p){ return !p.auto; });
  state.paths[floorId] = kept;
  var placements = state.placements[floorId] || [];
  for (var i=0;i<placements.length;i++){
    var pl = placements[i];
    var item = itemById(pl.itemId);
    if (!isVisitorRelevantItem(item)) continue;
    var anchor = placementEntryPoint(pl, item, 0.1);
    var net = nearestPointOnPathNetwork(floorId, anchor);
    if (!net) continue; // patro jeste nema vubec zadnou cestu - spojit nemame s cim
    if (Math.hypot(net.x-anchor.x, net.z-anchor.z) < AUTO_PATH_CONNECT_DIST) continue; // uz dost blizko
    // v9 (bod 3 zadání) — "cesty nepůjdou divně napříč, povedou hezky kolem
    // hřiště": stejná objížďka přes nejbližší roh hřiště (routeAroundPitch),
    // jakou dřív používal jen nouzový fallback chůze bez cesty (beginRoute),
    // teď i tady — ať se auto-spojka nikdy nekreslí šikmo přes trávník.
    var connectorRest = routeAroundPitch({ x:net.x, z:net.z }, anchor);
    state.paths[floorId].push({ points:[ {x:net.x,z:net.z} ].concat(connectorRest), surface:'dirt', auto:true });
  }
}
function beginRoute(v, fromPos, toTarget){
  // v23 (bod 1 zadání) — "žádné chození skrz zdi": trasa teď vždy obchází
  // VŠECHNY postavené budovy (ne jen hřiště jako v15-v22), přes navgrid/A*
  // (viz computeAvoidRoute výš). K cíli se jde jen posledním úsekem k jeho
  // vstupnímu bodu (ten už leží mimo blokovanou zónu, viz
  // placementFrontPoint/placementEntryPoint), takže návštěvník fyzicky
  // "vejde dveřmi", ne stěnou.
  var avoided = computeAvoidRoute(activeFloorId, fromPos, toTarget);
  if (avoided){ v.route = avoided; v.routeIdx = 0; return; }
  // Fallback (A* mřížka výjimečně trasu nenašla — přehuštěná mapa): stará
  // objížďka jen kolem hřiště, ať se pohyb aspoň nezastaví úplně.
  var floor = floorById(activeFloorId);
  if (!segmentHitsPitch(fromPos, toTarget, floor)){
    v.route = [ { x:toTarget.x, z:toTarget.z } ];
    v.routeIdx = 0;
    return;
  }
  v.route = routeAroundPitch(fromPos, toTarget);
  v.routeIdx = 0;
}
// Sdílená pomůcka pro cokoliv, co dřív chodilo po síti cest (ostraha na
// hlídce apod.) — stejné pravidlo jako beginRoute výš, jen bez vlastního
// stavu vizitora.
function computeFreeRoute(floorId, from, to){
  var avoided = computeAvoidRoute(floorId, from, to);
  if (avoided) return avoided;
  var floor = floorById(floorId);
  if (!segmentHitsPitch(from, to, floor)) return [{ x:to.x, z:to.z }];
  return routeAroundPitch(from, to);
}
// Náhodný volný bod na podlaze patra (mimo hřiště, mimo interiéry
// postavených budov) — v15 nahrazuje dřívější "náhodný uzel sítě cest"
// všude, kde už žádná síť cest neexistuje (hlídkující ostraha níže).
function randomFreeFloorPoint(floorId){
  var floor = floorById(floorId);
  var fx = floorHalfExtents(floor);
  for (var tries=0; tries<20; tries++){
    var x = (Math.random()*2-1) * (fx.hw*0.86);
    var z = (Math.random()*2-1) * (fx.hd*0.86);
    if (floor.pitch){
      var pr = pitchWorldRect(floor);
      if (x > pr.x0-0.6 && x < pr.x1+0.6 && z > pr.z0-0.6 && z < pr.z1+0.6) continue;
    }
    if (pointInsideAnyBuilding(floorId, x, z)) continue;
    return { x:x, z:z };
  }
  return { x:0, z: fx.hd*0.6 };
}
function advanceRoute(v, obj, posObj, speed, dtSec){
  if (!v.route || !v.route.length) return true;
  var target = v.route[v.routeIdx];
  faceToward(obj, posObj, target);
  if (moveToward(posObj, target, speed, dtSec)){
    v.routeIdx++;
    if (v.routeIdx >= v.route.length){ v.route = null; return true; }
  }
  return false;
}
// Malá "+X €" bublinka nad pokladnou při aktivním odbavení (bod 2 zadání)
// — vizuální potvrzení, že klepnutí právě vydělalo peníze.
var moneyPopups = [];
function spawnMoneyPopup(worldX, worldZ, amount){
  var tex = textPanelTexture(['+' + Math.round(amount) + ' €'], '#123018', '#39ff8c');
  var spr = new THREE.Sprite(new THREE.SpriteMaterial({ map:tex, transparent:true, depthTest:false }));
  spr.scale.set(1.1, 0.42, 1);
  spr.position.set(worldX, 1.5, worldZ);
  spr.renderOrder = 1000;
  buildingsGroup.add(spr);
  moneyPopups.push({ sprite:spr, life:1100 });
}
function updateMoneyPopups(dtMs){
  for (var i=moneyPopups.length-1;i>=0;i--){
    var p = moneyPopups[i];
    p.life -= dtMs;
    p.sprite.position.y += dtMs*0.0011;
    p.sprite.material.opacity = Math.max(0, p.life/1100);
    if (p.life <= 0){ buildingsGroup.remove(p.sprite); disposeObject3D(p.sprite); moneyPopups.splice(i,1); }
  }
}
// Aktivní odbavení fronty u pokladny (bod 2 zadání) — klepnutí na
// postavenou pokladnu s čekající frontou odbaví JEDNOHO (nejdéle
// čekajícího) návštěvníka, hráč za to okamžitě dostane peníze. Bez
// klepání fronta u pokladny sama neodbavuje (jen nepatrně, má-li klub
// najatou ostrahu — viz updateVisitors) — proto je aktivní odbavování
// skutečně potřeba, přesně jak žádá zadání.
function tryProcessCheckIn(floorId, idx){
  if (floorId !== 0) return false;
  var pl = getPlacement(floorId, idx);
  if (!pl) return false;
  var item = itemById(pl.itemId);
  if (!item || item.id !== 'ticketOffice') return false;
  var key = floorPlacementKey(idx);
  var q = gateQueues[key];
  if (!q || q.count <= 0) return false;
  var best = null;
  for (var i=0;i<visitors.length;i++){
    var v = visitors[i];
    if (v.phase === 'queue' && v.queueKey === key){
      if (!best || (v.queueJoinedAt||0) < (best.queueJoinedAt||0)) best = v;
    }
  }
  if (!best) return false;
  q.count = Math.max(0, q.count-1);
  best.queueKey = null;
  var reward = Math.round(3 + state.level * 0.45);
  state.money += reward;
  state.totalEarned += reward;
  spawnMoneyPopup(pl.x, pl.z, reward);
  AudioSys.playSfx('cash'); hapticBridge('light');
  // v9 (bod 1 zadání) — lístek koupen, teď musí ještě projít turniketem
  // (viz afterTicketPurchase), ne rovnou na tribunu/stánek.
  afterTicketPurchase(best);
  saveState(); renderHud();
  return true;
}
// v11 (bod 3 zadani) - "pokud chybi obsluha, vyskoci ikona s casem a hrac
// ji musi kliknutim obslouzit": klepnuti na KONKRETNI obcerstveni s
// cekajici frontou (viz serviceQueues, updateVisitors) odbavi jednoho
// navstevnika a hrac za to hned dostane penize - stejny vzor jako
// tryProcessCheckIn u pokladny.
function tryServeVisitor(floorId, idx){
  if (floorId !== 0) return false;
  var pl = getPlacement(floorId, idx);
  if (!pl) return false;
  var item = itemById(pl.itemId);
  if (!item || item.cat !== 'obcerstveni') return false;
  var key = floorPlacementKey(idx);
  var q = serviceQueues[key];
  if (!q || q.count <= 0) return false;
  var best = null;
  for (var i=0;i<visitors.length;i++){
    var v = visitors[i];
    if (v.phase === 'activity' && v.serviceKey === key){ best = v; break; }
  }
  if (!best) return false;
  q.count = Math.max(0, q.count-1);
  best.serviceKey = null;
  best.activityLeft = 1.2 + Math.random()*0.8;
  var reward = Math.round(2 + state.level*0.3);
  state.money += reward; state.totalEarned += reward;
  spawnMoneyPopup(pl.x, pl.z, reward);
  AudioSys.playSfx('cash'); hapticBridge('light');
  saveState(); renderHud();
  return true;
}
// Dojde-li na toaletach papir (viz restroomPaperLevel), hrac ji doplni
// klepnutim (bez najateho uklizece se nedoplnuje sama, viz
// updateMaintenanceIcons).
function tryRestockPaper(floorId, idx){
  if (floorId !== 0) return false;
  var pl = getPlacement(floorId, idx);
  if (!pl) return false;
  var item = itemById(pl.itemId);
  if (!item || item.id !== 'restroom') return false;
  if (restroomPaperLevel(pl) > 0) return false;
  ensurePlacementUid(pl);
  if (!state.restroomPaper) state.restroomPaper = {};
  state.restroomPaper[pl.uid] = 100;
  saveState(); renderHud();
  return true;
}
// v11 (bod 5 zadani) - klepnuti na zavoru s cekajicim autem (viz
// queueAtBarrier) ho hned odbavi a otevre - stejny vzor jako
// tryProcessCheckIn/tryServeVisitor vys. S prirazenou obsluhou (viz
// isPlacementStaffed) se auto odbavi samo bez klikani (viz updateVisitors).
function tryProcessBarrier(floorId, idx){
  if (floorId !== 0) return false;
  var pl = getPlacement(floorId, idx);
  if (!pl) return false;
  var item = itemById(pl.itemId);
  if (!item || item.id !== 'parkingBarrier') return false;
  var key = 'barrier:' + idx;
  var q = gateQueues[key];
  if (!q || q.count <= 0) return false;
  var best = null;
  for (var i=0;i<visitors.length;i++){
    var v = visitors[i];
    if (v.phase === 'queueAtBarrier' && v.barrierKey === key){
      if (!best || (v.barrierJoinedAt||0) < (best.barrierJoinedAt||0)) best = v;
    }
  }
  if (!best) return false;
  var reward = Math.round(2 + state.level*0.25);
  state.money += reward; state.totalEarned += reward;
  spawnMoneyPopup(pl.x, pl.z, reward);
  resolveBarrierPass(best);
  saveState(); renderHud();
  return true;
}
function pickActivity(seed){
  var roll = seed % 10;
  var kind = roll < 6 ? 'tribuny' : (roll < 8 ? 'wc' : 'obcerstveni');
  var pool;
  if (kind==='tribuny') pool = groundPlacementsOfType(function(it){ return it.cat==='tribuny'; });
  else if (kind==='wc') pool = groundPlacementsOfType(function(it){ return it.id==='restroom'; });
  else pool = groundPlacementsOfType(function(it){ return it.cat==='obcerstveni'; });
  if (!pool.length) return null;
  return pool[seed % pool.length];
}
// v9 (bod 1 zadání) — sdílený "co dál po odbavení u vstupu" krok, volaný
// ze DVOU míst (aktivní klepnutí tryProcessCheckIn i pasivní odbavení v
// 'queue' fázi), ať se logika nezdvojuje.
// v11 (bod 3 zadani) - navstevnik uz nestoji jen "pred" provozovnou (viz
// puvodni placementFrontPoint), ale skutecne dojde AZ K NI - k pultu
// obcerstveni (interiorSeatPoint, stejny bod jako sedici obsluha), kus
// dovnitr sektoru tribuny (misto pred jeji hranou), jinak zustava puvodni
// pristupovy bod. Volny pohyb mimo travnik (viz beginRoute, bod 4 zadani)
// dovoluje jit rovnou tam, bez nutnosti mit tam nakreslenou cestu.
function activityWorldTarget(act){
  if (!act) return null;
  var cat = act.item.cat;
  if (cat === 'obcerstveni') return interiorSeatPoint(act.pl, act.item);
  if (cat === 'tribuny'){
    var fp = act.item.footprint || [1,1];
    var rot = act.pl.rot || 0;
    var dist = (fp[1]*TILE)/2 * 0.35;
    return { x: act.pl.x + Math.sin(rot)*dist, z: act.pl.z + Math.cos(rot)*dist };
  }
  return placementFrontPoint(act.pl, act.item, 0.55);
}
// v21 (bod 5 zadání) — "diváci musí po schodech reálně vyjít nahoru na
// tribuny": local->world transform pro geometrii uvnitř postavené
// stavby, STEJNÁ konvence rotace jako placementSideFrontPoint/
// parkingGarageSlotWorldPoints výš (lateral = lokální X, depth = lokální Z).
function standLocalToWorld(pl, localX, localZ){
  var rot = pl.rot || 0, cs = Math.cos(rot), sn = Math.sin(rot);
  return { x: pl.x + localX*cs + localZ*sn, z: pl.z - localX*sn + localZ*cs };
}
// Vypočte skutečnou trasu chůze po schodech tribuny (MODEL_BUILDERS.
// standTiered) až na konkrétní patro/sedadlo — STEJNÉ vzorce (tierH,
// stepDepth, yTop, seat Z) jako samotný 3D model tribuny výš, takže
// návštěvník doopravdy vystoupá přesně tam, kde jsou vykreslená sedadla,
// ne jen k patě tribuny. Schodiště v modelu stojí uprostřed šířky
// (lokální x=0) a jeho patka je u přední hrany (lokální z=-baseDepth/2),
// stejná pozice se používá i tady.
function standClimbWaypoints(pl, item, seed){
  var model = item.model || {};
  var fp = item.footprint || [1,1];
  var fw = fp[0]*TILE, fd = fp[1]*TILE;
  var width = fw - 0.3, baseDepth = Math.max(1.5, fd - 0.2);
  var tiers = Math.max(1, model.tiers||1);
  var tierH = 0.46, stepDepth = baseDepth/tiers;
  var tt = seed % tiers; // cílové patro (0-indexováno), stejné patra jako addStairway/seatRow
  var stairZ = -baseDepth/2 + 0.15;
  var pts = [];
  var foot = standLocalToWorld(pl, 0, stairZ); foot.y = 0;
  pts.push(foot);
  for (var t=1; t<=tt+1; t++){
    var wp = standLocalToWorld(pl, 0, stairZ); wp.y = tierH*t;
    pts.push(wp);
  }
  var boxDepth = baseDepth - stepDepth*tt;
  var seatLocalZ = -baseDepth/2 + boxDepth - 0.2;
  var seatLocalX = ((seed % 97)/97 - 0.5) * width * 0.8;
  var seatWp = standLocalToWorld(pl, seatLocalX, seatLocalZ);
  seatWp.y = tierH*(tt+1) + 0.08;
  pts.push(seatWp);
  return pts;
}
// Sdílený start příchodu na aktivitu (volané jak při prvním výběru, tak
// při přechodu na další zápis v témže vysílání) — u tribuny s reálnými
// patry (standTiered) navstevník nejdřív dojde po zemi k patě schodiště
// (beginRoute, respektuje hřiště/objížďky jako dřív), pak teprve VYSTOUPÁ
// (viz 'climbStairs' fáze v updateVisitors), ne rovnou "teleportem" na
// abstraktní bod uvnitř sektoru jako dřív.
function beginActivityApproach(v, act){
  v.activityPick = act;
  // v21 (bod 5 zadání) — vždy nejdřív zahoď případnou starou trasu po
  // schodech z PŘEDCHOZÍ návštěvy tribuny — jinak by ji o pár řádků dál
  // (viz 'activity' fáze, dokončení aktivity) mylně použila i NEtribunová
  // aktivita, která nikdy nevystoupala.
  v.standClimbRoute = null;
  if (!act){
    // v21 — dvě různá volající místa (po odbavení u vstupu / bez
    // postavené pokladny vůbec) mají různý bezpečný výchozí bod podle
    // toho, jestli v.entranceTarget vůbec existuje.
    v.activityTarget = v.entranceTarget
      ? { x: v.entranceTarget.x, z: v.entranceTarget.z*0.4 }
      : { x:0, z: -Math.max(2,pitchRectCells().y0) };
    beginRoute(v, v.person.position, v.activityTarget);
    v.climbPending = false;
    v.phase = 'walkToActivity';
    return;
  }
  if (act.item.cat === 'tribuny' && act.item.model && act.item.model.type === 'standTiered'){
    v.standClimbRoute = standClimbWaypoints(act.pl, act.item, v.seed + (v.visitsLeft||0)*13);
    v.activityTarget = v.standClimbRoute[0];
    v.climbPending = true;
  } else {
    v.activityTarget = activityWorldTarget(act);
    v.climbPending = false;
  }
  beginRoute(v, v.person.position, v.activityTarget);
  v.phase = 'walkToActivity';
}
// v21 (bod 5 zadání) — "co dál" po dokončení jedné návštěvy (další
// aktivita, nebo k autu) — sdílené voláním jak přímo (žádné schody), tak
// odloženě po dokončení sestupu (viz 'descendStairs' výš).
function finishVisitAndMoveOn(v){
  v.visitsLeft = (v.visitsLeft||1) - 1;
  if (v.visitsLeft > 0){
    var nextAct = pickActivity(v.seed + v.visitsLeft*7);
    if (nextAct && nextAct.pl.quality !== undefined && nextAct.pl.quality < 55) v.penalty += 6;
    beginActivityApproach(v, nextAct);
  } else {
    beginRoute(v, v.person.position, v.parkPos);
    v.phase = 'walkToCar';
  }
}
function startActivityRoute(v){
  v.visitsLeft = 1 + (v.seed % 3);
  var act = pickActivity(v.seed);
  if (act && act.pl.quality !== undefined && act.pl.quality < 55) v.penalty += 14;
  beginActivityApproach(v, act);
}
// Lístek u pokladny sám o sobě nestačí — pokud je postavený turniket, musí
// jím návštěvník ještě projít (walkToTurnstile/passTurnstile ve
// updateVisitors); bez turniketu (starý save, hráč ho zatím nepostavil)
// jde rovnou na aktivitu jako dřív.
function afterTicketPurchase(v){
  var t = nearestTurnstile(v.person.position);
  if (t){
    v.turnstileTarget = placementFrontPoint(t.pl, t.item, 0.05);
    v.turnstileGate = t;
    beginRoute(v, v.person.position, v.turnstileTarget);
    v.phase = 'walkToTurnstile';
  } else {
    startActivityRoute(v);
  }
}

// v24 (bod 2 zadání) — "musí reálně stát ve frontě": společná pomůcka pro
// pokladnu i turniket — spočítá pořadí (rank) mezi všemi návštěvníky se
// stejným queueKey (podle kdy se zařadili) a jemně dotáhne návštěvníka na
// jeho místo v řadě, odsazené od cílového bodu (front) směrem ZPÁTKY od
// stavby (opak vstupního směru), ať fronta vizuálně "roste" dozadu, ne
// nahromaděná na jednom místě (stejný princip jako queueAtBarrier u aut).
var QUEUE_SLOT_SPACING = 0.62;
function queueStandInLine(v, targetPoint, gate, queueKey, dtSec){
  if (!targetPoint || !gate || !queueKey) return;
  var rank = 0;
  var joinedAt = queueKey===v.queueKey ? v.queueJoinedAt : v.turnstileJoinedAt;
  for (var i=0;i<visitors.length;i++){
    var ov = visitors[i];
    if (ov === v) continue;
    var ovKey = (ov.queueKey===queueKey) ? ov.queueKey : (ov.turnstileQueueKey===queueKey ? ov.turnstileQueueKey : null);
    if (!ovKey) continue;
    var ovJoined = (ov.queueKey===queueKey) ? ov.queueJoinedAt : ov.turnstileJoinedAt;
    if ((ovJoined||0) < (joinedAt||0)) rank++;
  }
  if (rank <= 0) return; // v čele fronty stojí přímo na cílovém bodě, beze změny
  var gp = placementWorldPoint(gate.pl, gate.item);
  var dx = targetPoint.x-gp.x, dz = targetPoint.z-gp.z;
  var len = Math.hypot(dx,dz) || 1;
  var slot = { x: targetPoint.x + (dx/len)*rank*QUEUE_SLOT_SPACING, z: targetPoint.z + (dz/len)*rank*QUEUE_SLOT_SPACING };
  faceToward(v.person, v.person.position, targetPoint);
  moveToward(v.person.position, slot, 1.6, dtSec);
}

function moveToward(pos, target, speed, dtSec){
  var dx = target.x-pos.x, dz = target.z-pos.z;
  // v21 (bod 5 zadání) — volitelná výšková složka (schodiště na tribuně,
  // viz standClimbWaypoints) — beze změny chování všude jinde, protože
  // žádné jiné volání target.y nenastavuje.
  var hasY = target.y !== undefined;
  var dy = hasY ? (target.y-pos.y) : 0;
  var dist = Math.sqrt(dx*dx+dz*dz+dy*dy);
  if (dist < 0.05) return true;
  var step = speed*dtSec;
  if (step >= dist){ pos.x = target.x; pos.z = target.z; if (hasY) pos.y = target.y; return true; }
  pos.x += dx/dist*step; pos.z += dz/dist*step; if (hasY) pos.y += dy/dist*step;
  return false;
}
function faceToward(obj3d, fromPos, toPos){
  var dx = toPos.x-fromPos.x, dz = toPos.z-fromPos.z;
  if (Math.abs(dx) < 0.001 && Math.abs(dz) < 0.001) return;
  obj3d.rotation.y = Math.atan2(dx, dz);
}

// Malé vektorové odznáčky (canvas -> Sprite, vždy natočené ke kameře) —
// vykřičník pro údržbu, hodiny pro frontu, obličej pro hodnocení odjíždějícího
// návštěvníka. Kreslené primitivy, ne emoji znaky (viz zásada "žádná emoji v UI").
function badgeTexture(kind){
  if (_badgeTexCache[kind]) return _badgeTexCache[kind];
  var cnv = document.createElement('canvas'); cnv.width = 64; cnv.height = 64;
  var g = cnv.getContext('2d');
  function circle(fill){
    g.beginPath(); g.arc(32,32,25,0,Math.PI*2); g.fillStyle = fill; g.fill();
    g.lineWidth = 4; g.strokeStyle = 'rgba(20,20,25,0.55)'; g.stroke();
  }
  if (kind === 'warn'){
    circle('#f2b23a');
    g.fillStyle = '#2a1e06'; g.font = '800 36px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('!', 32, 34);
  } else if (kind === 'queue'){
    circle('#3fa6e0');
    g.strokeStyle = '#0d2233'; g.lineWidth = 3.6; g.lineCap = 'round';
    g.beginPath(); g.arc(32,33,13,0,Math.PI*2); g.stroke();
    g.beginPath(); g.moveTo(32,33); g.lineTo(32,24); g.stroke();
    g.beginPath(); g.moveTo(32,33); g.lineTo(39,36); g.stroke();
  } else {
    var faceBg = kind === 'happy' ? '#3fd67a' : kind === 'sad' ? '#e05656' : '#e0c93f';
    circle(faceBg);
    g.fillStyle = 'rgba(20,20,25,0.62)';
    g.beginPath(); g.arc(23,27,3.1,0,Math.PI*2); g.fill();
    g.beginPath(); g.arc(41,27,3.1,0,Math.PI*2); g.fill();
    g.strokeStyle = 'rgba(20,20,25,0.62)'; g.lineWidth = 3.4; g.lineCap = 'round'; g.beginPath();
    if (kind === 'happy') g.arc(32,31,10,0.15*Math.PI,0.85*Math.PI);
    else if (kind === 'sad') g.arc(32,45,10,1.15*Math.PI,1.85*Math.PI);
    else { g.moveTo(23,39); g.lineTo(41,39); }
    g.stroke();
  }
  var tex = new THREE.CanvasTexture(cnv);
  _badgeTexCache[kind] = tex;
  return tex;
}
function makeBadgeSprite(kind, scale){
  var spr = new THREE.Sprite(new THREE.SpriteMaterial({ map:badgeTexture(kind), transparent:true, depthTest:false }));
  spr.scale.set(scale, scale, 1);
  spr.renderOrder = 999;
  return spr;
}

function makeVisitor(){
  var net = lastRoadNet;
  if (!net) return null;
  // Žádné parkovací místo volné -> žádné náhodné stání na trávě (bod 2
  // zadání) — návštěvník prostě ještě nepřijede.
  var slot = findFreeParkingSlot();
  if (!slot) return null;
  var seed = Math.floor(Math.random()*1e6) + 1;
  var axis = (seed % 2 === 0) ? 'x' : 'z';
  var endSign = (Math.floor(seed/2) % 2 === 0) ? 1 : -1;
  var lane = net.roadW * -0.26;
  var roadPos, nearPos;
  if (axis === 'x'){
    roadPos = { x: net.cx + endSign*(net.armLen*0.5-2), z: net.cz+lane };
    nearPos = { x: net.cx + endSign*3.4, z: net.cz+lane };
  } else {
    roadPos = { x: net.cx+lane, z: net.cz + endSign*(net.armLen*0.5-2) };
    nearPos = { x: net.cx+lane, z: net.cz + endSign*3.4 };
  }

  var car = buildCarMesh(CAR_COLORS[seed % CAR_COLORS.length]);
  car.position.set(roadPos.x, 0, roadPos.z);
  faceToward(car, roadPos, nearPos);
  visitorsGroup.add(car);

  var wrap = new THREE.Group();
  wrap.add(fanFigure(0,0,0, seed));
  wrap.visible = false;
  visitorsGroup.add(wrap);

  parkingOccupancy[slot.key] = true;

  return {
    seed:seed, phase:'driveIn', pauseLeft:0, waitLeft:0, activityLeft:0, penalty:0, visitsLeft:1,
    car:car, person:wrap,
    from:roadPos, to:nearPos, farOut:roadPos, parkPos:slot.point, parkSlotKey:slot.key,
    queueKey:null, queueJoinedAt:0, route:null, routeIdx:0
  };
}

function updateVisitors(dtMs){
  if (!visitorsGroup) return;
  if (activeFloorId !== 0 || !lastRoadNet){
    if (visitors.length){
      for (var d=0; d<visitors.length; d++){
        disposeObject3D(visitors[d].car); disposeObject3D(visitors[d].person);
        visitorsGroup.remove(visitors[d].car); visitorsGroup.remove(visitors[d].person);
      }
      visitors = []; gateQueues = {}; parkingOccupancy = {}; serviceQueues = {};
    }
    return;
  }
  var dtSec = Math.min(0.25, dtMs/1000);
  var CAR_SPEED = 3.3, CAR_SLOW = 1.5, WALK_SPEED = 1.1;
  var staff = staffCounts();

  visitorSpawnTimer -= dtMs;
  if (visitorSpawnTimer <= 0){
    // v22 (bod 2 zadání) — čím větší postavený stadion (derived.capacity) a
    // čím vyšší spokojenost/reputace, tím častěji (a ve větším počtu, viz
    // computeVisitorMax) fanoušci přijíždějí — velký oblíbený stadion má
    // viditelně nabitější příjezdy než malý/prázdný.
    var capBonus = Math.min(1400, Math.max(0, ((derived && derived.capacity) || 80) - 80) * 0.55);
    var base = 3600 - Math.min(3200, state.satisfaction*15 + Math.min(state.level,22)*45 + capBonus);
    visitorSpawnTimer = Math.max(350, base) + Math.random()*1200;
    var vmax = computeVisitorMax();
    if (visitors.length < vmax){
      var nv = makeVisitor();
      if (nv) visitors.push(nv);
    }
  }

  for (var i=visitors.length-1; i>=0; i--){
    var v = visitors[i];
    if (v.phase === 'driveIn'){
      faceToward(v.car, v.car.position, v.to);
      if (moveToward(v.car.position, v.to, CAR_SPEED, dtSec)){
        // v11 (bod 5 zadani) - je-li na pozemku postavena zavora, auto k ni
        // nejdriv zajede a pocka na zaplaceni/otevreni (viz
        // queueAtBarrier); bez zavory (stary save / hrac ji nema) jede
        // rovnou parkovat presne jako drive.
        var barrier = nearestBarrier(v.car.position);
        if (barrier){
          v.barrierTarget = placementFrontPoint(barrier.pl, barrier.item, 0.55);
          v.barrierPl = barrier;
          v.phase = 'driveToBarrier';
        } else {
          v.phase = 'driveToPark';
        }
      }
    } else if (v.phase === 'driveToBarrier'){
      faceToward(v.car, v.car.position, v.barrierTarget);
      if (moveToward(v.car.position, v.barrierTarget, CAR_SLOW, dtSec)){
        var bkey = 'barrier:' + v.barrierPl.idx;
        var bq = gateQueues[bkey] || (gateQueues[bkey] = { count:0 });
        bq.count++;
        v.barrierKey = bkey;
        v.barrierJoinedAt = Date.now();
        v.barrierWaitLeft = isPlacementStaffed('service', v.barrierPl.pl) ? 1.4+Math.random() : Infinity;
        v.phase = 'queueAtBarrier';
      }
    } else if (v.phase === 'queueAtBarrier'){
      // "auta jezdi hezky po jednom" (bod 5 zadani) - poradi podle casu
      // prijezdu k zavore; kdo neni prvni, stoji kus za sebou na pristupove
      // ceste, ne nahromadeny na jednom miste.
      var rank = 0;
      for (var qi=0; qi<visitors.length; qi++){
        var ov = visitors[qi];
        if (ov !== v && ov.barrierKey === v.barrierKey && (ov.phase==='queueAtBarrier') && (ov.barrierJoinedAt||0) < v.barrierJoinedAt) rank++;
      }
      if (rank > 0){
        var dx0 = v.barrierTarget.x - v.to.x, dz0 = v.barrierTarget.z - v.to.z;
        var back = Math.hypot(dx0,dz0) || 1;
        var slot = { x: v.barrierTarget.x - (dx0/back)*rank*0.85, z: v.barrierTarget.z - (dz0/back)*rank*0.85 };
        faceToward(v.car, v.car.position, slot);
        moveToward(v.car.position, slot, CAR_SLOW, dtSec);
      } else if (v.barrierWaitLeft !== Infinity){
        v.barrierWaitLeft -= dtSec;
        if (v.barrierWaitLeft <= 0) resolveBarrierPass(v);
      }
    } else if (v.phase === 'driveToPark'){
      // v11 (bod 5 zadani) - existuji-li postavene prijezdove silnice (viz
      // accessRoad), auto k parkovacimu mistu jede PO NICH (v poradi podle
      // projekce na smer jizdy), ne primo vzduchem - viz carRoadRoute.
      // v.route/v.routeIdx jsou sdilene s peskou trasou (advanceRoute), ale
      // v case se nikdy neprekryvaji (auto ma vlastni fazi drivim, ne
      // chuzi), takze staci lazy inicializace pri vstupu do teto faze.
      if (!v.route){ v.route = avoidRouteThroughPoints(0, v.car.position, carRoadRoute(v.car.position, v.parkPos)); v.routeIdx = 0; }
      if (advanceRoute(v, v.car, v.car.position, CAR_SLOW, dtSec)){ v.phase='parked'; v.pauseLeft=0.4+Math.random()*0.5; v.route=null; }
    } else if (v.phase === 'parked'){
      v.pauseLeft -= dtSec;
      if (v.pauseLeft <= 0){
        v.person.position.set(v.car.position.x+0.35, 0, v.car.position.z+0.35);
        v.person.visible = true;
        popInGroup(v.person, 260); // v23 (bod 4 zadání) — návštěvník "vystoupí" s jemnou animací, ne skokem
        var ent = pickEntrance(v.car.position);
        if (ent){
          v.entranceTarget = placementFrontPoint(ent.pl, ent.item, 0.85);
          v.entranceGate = ent;
          beginRoute(v, v.person.position, v.entranceTarget);
          v.phase = 'walkToEntrance';
        } else {
          // v21 (bod 5 zadání) — stejná pomůcka jako startActivityRoute,
          // ať i tahle (bez postavené pokladny/vstupu) větev umí dojít po
          // schodech na tribunu, ne jen tenhle jeden výchozí případ.
          var act0 = pickActivity(v.seed);
          beginActivityApproach(v, act0);
        }
      }
    } else if (v.phase === 'walkToEntrance'){
      if (advanceRoute(v, v.person, v.person.position, WALK_SPEED, dtSec)){
        var key = floorPlacementKey(v.entranceGate.idx);
        var q = gateQueues[key] || (gateQueues[key] = { count:0 });
        q.count++;
        v.queueKey = key;
        v.queueJoinedAt = Date.now();
        var isTicketOffice = v.entranceGate.item.id === 'ticketOffice';
        if (isTicketOffice){
          // Bod 2 zadání — u pokladny čeká, dokud ho hráč aktivně
          // neodbaví (viz tryProcessCheckIn). Malá pasivní "samoobsluha"
          // jen s najatou ostrahou, ať fronta úplně nezamrzne bez klikání.
          v.waitLeft = staff.security > 0 ? Math.max(4, 15 - staff.security*2.2) : Infinity;
        } else {
          var perPerson = Math.max(0.35, 0.95 - staff.security*0.22);
          v.waitLeft = 1.0 + (q.count-1)*perPerson;
        }
        if (q.count >= GATE_QUEUE_WARN) v.penalty += 16;
        v.phase = 'queue';
      }
    } else if (v.phase === 'queue'){
      // v24 (bod 2 zadání) — "lidi musí reálně stát ve frontě": pozice ve
      // frontě se přepočítává každý snímek podle pořadí příchodu
      // (queueJoinedAt) — kdo přišel dřív, stojí blíž vpředu; nováčci se
      // řadí za ně, v zákrytu, ne nahromadění na jednom bodě (stejný
      // princip jako u zavory na parkovišti, viz queueAtBarrier výš).
      queueStandInLine(v, v.entranceTarget, v.entranceGate, v.queueKey, dtSec);
      v.waitLeft -= dtSec;
      if (v.waitLeft <= 0){
        if (v.queueKey && gateQueues[v.queueKey]) gateQueues[v.queueKey].count = Math.max(0, gateQueues[v.queueKey].count-1);
        v.queueKey = null;
        // v9 (bod 1 zadání) — i tenhle pasivní (bez klepnutí, jen s najatou
        // ostrahou) odbavovací případ musí projít turniketem, pokud vstupem
        // byla pokladna — jinak (turniket/rám/vrátnice byly vstupem samy)
        // je odbaveno, jde rovnou na aktivitu jako dřív.
        if (v.entranceGate && v.entranceGate.item && v.entranceGate.item.id === 'ticketOffice'){
          afterTicketPurchase(v);
        } else {
          startActivityRoute(v);
        }
      }
    } else if (v.phase === 'walkToTurnstile'){
      if (advanceRoute(v, v.person, v.person.position, WALK_SPEED, dtSec)){
        var tkey = 'turn:' + v.turnstileGate.idx;
        var tq = gateQueues[tkey] || (gateQueues[tkey] = { count:0 });
        tq.count++;
        v.turnstileQueueKey = tkey;
        v.turnstileJoinedAt = Date.now();
        // Krátká pauza průchodu jedním turniketem — s frontou před sebou
        // musí každý počkat, až projdou ti dřívější (jedno po druhém).
        var rank0 = 0;
        for (var tqi=0; tqi<visitors.length; tqi++){
          var otv = visitors[tqi];
          if (otv !== v && otv.turnstileQueueKey === tkey && (otv.turnstileJoinedAt||0) < v.turnstileJoinedAt) rank0++;
        }
        v.turnstilePause = (rank0+1) * (0.5 + Math.random()*0.25);
        v.phase = 'passTurnstile';
      }
    } else if (v.phase === 'passTurnstile'){
      queueStandInLine(v, v.turnstileTarget, v.turnstileGate, v.turnstileQueueKey, dtSec);
      v.turnstilePause -= dtSec;
      if (v.turnstilePause <= 0){
        if (v.turnstileQueueKey && gateQueues[v.turnstileQueueKey]) gateQueues[v.turnstileQueueKey].count = Math.max(0, gateQueues[v.turnstileQueueKey].count-1);
        v.turnstileQueueKey = null;
        startActivityRoute(v);
      }
    } else if (v.phase === 'walkToActivity'){
      if (advanceRoute(v, v.person, v.person.position, WALK_SPEED, dtSec)){
        var act1 = v.activityPick;
        var kind = act1 ? act1.item.cat : 'tribuny';
        // v21 (bod 5 zadání) — tribuna se skutečnými patry: teď došel jen
        // k PATĚ schodiště, ještě musí reálně vystoupat (viz 'climbStairs'
        // níže) — až tam se teprve nastaví activityLeft/fáze 'activity'.
        if (v.climbPending){
          v.climbIdx = 1; // waypoint 0 (pata schodiště) je přesně tam, kam došel
          v.phase = 'climbStairs';
        } else if (kind === 'obcerstveni' && act1 && !isPlacementStaffed('service', act1.pl)){
          // v11 (bod 3 zadani) - obcerstveni BEZ prirazene obsluhy u KONKRETNI
          // provozovny ceka, dokud ho hrac neodbavi klepnutim (viz
          // tryServeVisitor) - s prirazenou obsluhou probehne samoobsluzne
          // casovacem jako drive.
          var skey = floorPlacementKey(act1.idx);
          var sq = serviceQueues[skey] || (serviceQueues[skey] = { count:0 });
          sq.count++;
          v.serviceKey = skey;
          v.autoRewardPending = false;
          v.activityLeft = Infinity;
          v.phase = 'activity';
        } else {
          v.activityLeft = kind === 'tribuny' ? 6+Math.random()*5 : (kind === 'obcerstveni' ? 3+Math.random()*2.4 : 2.5+Math.random()*2.5);
          v.autoRewardPending = (kind === 'obcerstveni');
          v.phase = 'activity';
        }
      }
    } else if (v.phase === 'climbStairs'){
      // v21 (bod 5 zadání) — "diváci musí po schodech reálně vyjít nahoru
      // na tribuny": postupný výstup po waypointech standClimbWaypoints
      // (stejná geometrie jako vykreslené schodiště/sedadla), o něco
      // pomaleji než normální chůze po rovině, ať je stoupání vidět.
      var climbWp = v.standClimbRoute[v.climbIdx];
      faceToward(v.person, v.person.position, climbWp);
      if (moveToward(v.person.position, climbWp, WALK_SPEED*0.7, dtSec)){
        v.climbIdx++;
        if (v.climbIdx >= v.standClimbRoute.length){
          v.seatY = v.person.position.y; // výška SEDADLA — fandění (níž) se odehrává tady, ne na zemi
          v.climbPending = false;
          v.activityLeft = 6+Math.random()*5;
          v.autoRewardPending = false;
          v.phase = 'activity';
        }
      }
    } else if (v.phase === 'descendStairs'){
      // v21 (bod 5 zadání) — a stejně tak dolů — cesta zpátky ke schodům
      // dřív, než se návštěvník rozejde jinam (jinak by "plaval" ve
      // vzduchu ve výšce sedadla, protože obyčejná chůze po zemi výšku
      // vůbec nemění, viz moveToward).
      var descWp = v.descendRoute[v.descendIdx];
      faceToward(v.person, v.person.position, descWp);
      if (moveToward(v.person.position, descWp, WALK_SPEED*0.7, dtSec)){
        v.descendIdx++;
        if (v.descendIdx >= v.descendRoute.length){
          v.person.position.y = 0;
          v.seatY = undefined;
          var after = v.afterDescend; v.afterDescend = null;
          if (after) after(v);
        }
      }
    } else if (v.phase === 'activity'){
      if (v.activityLeft !== Infinity) v.activityLeft -= dtSec;
      var actKind = v.activityPick ? v.activityPick.item.cat : 'tribuny';
      if (actKind === 'tribuny'){
        // v11 (bod 3 zadani) - "posadi se nebo tam stoji a fandi": vyraznejsi
        // poskakovani/vlneni nez u ostatnich kategorii, at je fandeni videt.
        // v21 (bod 5 zadání) — bázová výška je teď výška SEDADLA (v.seatY,
        // dřív vždy 0), ať fandění probíhá nahoře na tribuně, ne na zemi.
        var cheerBaseY = v.seatY || 0;
        v.person.position.y = cheerBaseY + Math.abs(Math.sin(performance.now()*0.006 + v.seed)) * 0.05;
        if (v.person.userData.cheerBaseRotY === undefined) v.person.userData.cheerBaseRotY = v.person.rotation.y;
        v.person.rotation.y = v.person.userData.cheerBaseRotY + Math.sin(performance.now()*0.0032 + v.seed) * 0.22;
      } else {
        v.person.position.y = Math.sin(performance.now()*0.004 + v.seed) * 0.01;
      }
      if (v.activityLeft <= 0){
        if (v.seatY === undefined) v.person.position.y = 0;
        var finishedPick = v.activityPick;
        if (finishedPick){
          if (finishedPick.item.cat === 'obcerstveni' && v.autoRewardPending){
            // v11 (bod 3 zadani) - "pri odchodu zaplati" - s prirazenou
            // obsluhou automaticky, bez klikani hrace (bez ni viz
            // tryServeVisitor vys, kde uz platba probehla driv).
            var costR = Math.round(1 + state.level*0.15);
            state.money += costR; state.totalEarned += costR;
            spawnMoneyPopup(finishedPick.pl.x, finishedPick.pl.z, costR);
            v.autoRewardPending = false;
          } else if (finishedPick.item.id === 'restroom'){
            // v11 (bod 3 zadani) - spotrebovava se toaletni papir; dochazi-li,
            // zadne spropitne a maly postih spokojenosti, dokud hrac
            // nedoplni (tryRestockPaper) nebo to neudela pasivne uklizec
            // (viz updateMaintenanceIcons).
            ensurePlacementUid(finishedPick.pl);
            if (!state.restroomPaper) state.restroomPaper = {};
            var lvl = state.restroomPaper[finishedPick.pl.uid]; if (lvl===undefined) lvl = 100;
            if (lvl > 0){
              state.restroomPaper[finishedPick.pl.uid] = Math.max(0, lvl - (12+Math.random()*10));
              var tip = Math.round(1+Math.random()*2);
              state.money += tip; state.totalEarned += tip;
              spawnMoneyPopup(finishedPick.pl.x, finishedPick.pl.z, tip);
            } else {
              v.penalty += 5;
            }
          }
        }
        // v21 (bod 5 zadání) — "co dál" (další aktivita, nebo k autu) se
        // volá VŽDY přes stejnou pomůcku (finishVisitAndMoveOn), jen s
        // odloženým voláním AŽ PO sestupu ze schodů, byl-li návštěvník
        // nahoře na tribuně (v.seatY!==undefined před chvílí).
        if (v.standClimbRoute && v.standClimbRoute.length > 1){
          v.descendRoute = v.standClimbRoute.slice(0, -1).reverse();
          v.descendIdx = 0;
          v.afterDescend = finishVisitAndMoveOn;
          v.standClimbRoute = null;
          v.phase = 'descendStairs';
        } else {
          finishVisitAndMoveOn(v);
        }
      }
    } else if (v.phase === 'walkToCar'){
      if (advanceRoute(v, v.person, v.person.position, WALK_SPEED, dtSec)){
        v.person.visible = false;
        var moodScore = Math.max(0, Math.min(100, state.satisfaction - v.penalty));
        var mood = moodScore >= 65 ? 'happy' : (moodScore >= 35 ? 'neutral' : 'sad');
        var badge = makeBadgeSprite(mood, 0.5);
        badge.position.set(0, 0.75, 0);
        v.car.add(badge);
        v.ratingBadge = badge;
        if (v.parkSlotKey){ delete parkingOccupancy[v.parkSlotKey]; v.parkSlotKey = null; }
        v.phase = 'driveOut1';
      }
    } else if (v.phase === 'driveOut1'){
      faceToward(v.car, v.car.position, v.to);
      if (moveToward(v.car.position, v.to, CAR_SLOW, dtSec)){ v.phase = 'driveOut2'; }
    } else if (v.phase === 'driveOut2'){
      faceToward(v.car, v.car.position, v.farOut);
      if (moveToward(v.car.position, v.farOut, CAR_SPEED, dtSec)){ v.phase = 'done'; }
    }

    if (v.phase === 'done'){
      if (v.queueKey && gateQueues[v.queueKey]) gateQueues[v.queueKey].count = Math.max(0, gateQueues[v.queueKey].count-1);
      if (v.parkSlotKey) delete parkingOccupancy[v.parkSlotKey];
      disposeObject3D(v.car); disposeObject3D(v.person);
      visitorsGroup.remove(v.car); visitorsGroup.remove(v.person);
      visitors.splice(i,1);
    }
  }
}

// v23 (bod 1 zadání, "collision i těm lidem a autům, ať nemůžou být
// bugnutý v sobě") — jednoduché odpuzení: kdykoliv jsou dva pohyblivé
// objekty (chodci, auta, hlídkující ostraha) blíž, než je součet jejich
// "osobních" poloměrů, jemně se od sebe odtlačí. Jde jen o korekci
// pozice — trasa/cíl chůze (v.route/v.routeIdx) se vůbec nemění, další
// snímek prostě pokračuje k cíli odtud dál, takže se to nikdy nepere s
// pathfindingem (viz computeAvoidRoute výš).
var SEP_PERSON_R = 0.26, SEP_CAR_R = 0.55;
function applyCrowdSeparation(dtSec){
  var ents = [];
  for (var i=0;i<visitors.length;i++){
    var v = visitors[i];
    if (v.person && v.person.visible) ents.push({ pos:v.person.position, r:SEP_PERSON_R });
    if (v.car) ents.push({ pos:v.car.position, r:SEP_CAR_R });
  }
  if (staffGroup){
    for (var s=0;s<staffGroup.children.length;s++){
      var fig = staffGroup.children[s];
      if (fig.userData.isPatrolling) ents.push({ pos:fig.position, r:SEP_PERSON_R });
    }
  }
  var n = ents.length;
  var pushStep = Math.min(1, dtSec*6);
  for (var a=0; a<n; a++){
    for (var b=a+1; b<n; b++){
      var ea = ents[a], eb = ents[b];
      var dx = eb.pos.x-ea.pos.x, dz = eb.pos.z-ea.pos.z;
      var dist = Math.hypot(dx,dz);
      var minD = ea.r + eb.r;
      if (dist > 1e-4 && dist < minD){
        var push = (minD-dist)/dist*0.5*pushStep;
        var px = dx*push, pz = dz*push;
        ea.pos.x -= px; ea.pos.z -= pz;
        eb.pos.x += px; eb.pos.z += pz;
      } else if (dist <= 1e-4){
        ea.pos.x -= 0.01; eb.pos.x += 0.01;
      }
    }
  }
}

// Malé vektorové odznáčky nad stavbami, které potřebují pozornost — buď
// nízká kvalita (opotřebení, viz applyWear/bod 2), nebo dlouhá fronta
// návštěvníků u vstupu/ostrahy (viz gateQueues výš). Kliknutí na samotnou
// stavbu (existující handleStageTap/openObjectPanel) ji nechá opravit —
// odznáček je čistě indikace, ne nový klikací prvek.
var maintCheckTimer = 0;
function updateMaintenanceIcons(dtMs){
  maintCheckTimer -= dtMs;
  if (maintCheckTimer > 0) return;
  maintCheckTimer = 700;
  // v11 (bod 3 zadani) - najaty uklizec pasivne doplnuje dochazejici
  // toaletni papir na VSECH toaletach (uklizec neni jmenovite prirazovany
  // ke konkretni stavbe, viz v9 poznamky - jen agregovany pocet), stejny
  // periodicky tik jako zbytek udrzby.
  if (activeFloorId === 0){
    var cleanCount = staffCounts().clean;
    if (cleanCount > 0){
      var rlist = groundPlacementsOfType(function(it){ return it.id === 'restroom'; });
      if (!state.restroomPaper) state.restroomPaper = {};
      for (var ri=0; ri<rlist.length; ri++){
        var rpl = rlist[ri].pl;
        ensurePlacementUid(rpl);
        var cur = state.restroomPaper[rpl.uid]; if (cur===undefined) cur = 100;
        if (cur < 100) state.restroomPaper[rpl.uid] = Math.min(100, cur + cleanCount*1.5);
      }
    }
  }
  var list = state.placements[activeFloorId] || [];
  for (var i=0;i<placedGroups.length && i<list.length;i++){
    var g = placedGroups[i], pl = list[i];
    var pItem = itemById(pl.itemId);
    var qKey = floorPlacementKey(i);
    var needWarn = (pl.quality !== undefined && pl.quality < 55)
      || !!(serviceQueues[qKey] && serviceQueues[qKey].count > 0)
      || (!!pItem && pItem.id === 'restroom' && restroomPaperLevel(pl) <= 0);
    var needQueue = !needWarn && !!(gateQueues[qKey] && gateQueues[qKey].count >= GATE_QUEUE_WARN);
    var want = needWarn ? 'warn' : (needQueue ? 'queue' : null);
    if (want){
      if (g.userData.maintIconKind !== want){
        if (g.userData.maintIcon) g.remove(g.userData.maintIcon);
        var spr = makeBadgeSprite(want, 0.5);
        spr.position.set(0, (g.userData.topY||1.2)+0.32, 0);
        g.add(spr);
        g.userData.maintIcon = spr;
        g.userData.maintIconKind = want;
      }
    } else if (g.userData.maintIcon){
      g.remove(g.userData.maintIcon);
      g.userData.maintIcon = null;
      g.userData.maintIconKind = null;
    }
  }
}

// Stavební plachta (bod 4 zadání) — velké stavby se po umístění chvíli
// staví, tady jen hlídáme, jestli mezitím nevypršel čas (nebo hráč
// nezaplatil za okamžité dostavění — viz finishConstructionNow), a pokud
// ano, jednou přestavíme viditelné modely (plachta -> hotová budova).
var constructionCheckTimer = 0;
function checkConstructionCompletion(){
  constructionCheckTimer -= 1000/60;
  if (constructionCheckTimer > 0) return;
  constructionCheckTimer = 1000;
  var list = state.placements[activeFloorId] || [];
  var now = Date.now();
  var anyDone = false;
  for (var i=0;i<list.length;i++){
    if (list[i].readyAt && list[i].readyAt <= now && list[i]._wasBuilding !== false){
      list[i]._wasBuilding = false;
      anyDone = true;
    }
  }
  if (anyDone) rebuildBuildings();
}
function finishConstructionNow(floorId, idx){
  var pl = getPlacement(floorId, idx);
  if (!pl || !pl.readyAt || pl.readyAt <= Date.now()) return false;
  var cost = Math.max(1, Math.ceil((pl.readyAt - Date.now())/1000) * 4);
  if (!canAffordCost(cost)) return false;
  state.money -= cost;
  pl.readyAt = 0;
  saveState();
  if (floorId === activeFloorId) rebuildBuildings();
  recompute(); renderHud();
  return true;
}

var surroundingsGroup = null;
// Obloha/mlha podle vizuálního tieru (TIERS[].sky/fog — dřív definovaná,
// ale nikdy nepoužitá pole). Mlha zjemní ostrý okraj nekonečného okolí
// (les/silnice/silueta) do dálky, ať scéna nepůsobí jako uzavřený box.
/* --------------------------------------------------------------------
   16c) RUČNĚ KRESLENÉ CESTY (bod 6 zadání) — tažením prstu/myši po
   ploše. Začíná se hliněnou cestou zdarma; hezčí povrchy odemčené v
   obchodě (pathStone/pathAsphalt) mění jen barvu NOVĚ kreslených úseků,
   starší úseky si drží povrch, se kterým byly nakresleny.
   -------------------------------------------------------------------- */
var PATH_SURFACES = {
  dirt:    { color:0x8a6b45, width:0.85 },
  stone:   { color:0x9aa0ac, width:0.95 },
  asphalt: { color:0x3a3d42, width:1.0 }
};
var currentPathSurface = 'dirt';
var pathToolActive = false;
var eraseToolActive = false;
var drawingPath = null;
var pathsGroup = null;
var liveDrawGroup = null;

function setPathToolActive(on){
  pathToolActive = !!on;
  var btn = document.getElementById('pathToolBtn');
  if (btn) btn.classList.toggle('active', pathToolActive);
  if (!pathToolActive) drawingPath = null;
  if (pathToolActive && eraseToolActive) setEraseToolActive(false);
}
function togglePathTool(){
  if (placing) cancelPlacement();
  if (moveToolActive) setMoveToolActive(false);
  setPathToolActive(!pathToolActive);
}
// v8 (bod 1 zadání) — MAZÁNÍ CEST: aktivní nástroj (guma) smaže úsek cesty,
// kterého se prst/kurzor při tažení dotkne (v okruhu ERASE_RADIUS od jeho
// nejbližšího bodu — closestPointOnSegment, stejná projekce jako jinde u
// sítě cest). Cesta se rozdělí na přeživší kusy (>=2 body), krátké zbytky
// zaniknou. Po puštění prstu se přepočítá pathGraph (invalidatePathGraph
// v rebuildPaths()) i auto-spojky (viz rebuildBuildings), ať se chůze hned
// přizpůsobí nové síti.
var ERASE_RADIUS = 0.5;
function setEraseToolActive(on){
  eraseToolActive = !!on;
  var btn = document.getElementById('eraseToolBtn');
  if (btn) btn.classList.toggle('active', eraseToolActive);
  if (eraseToolActive && pathToolActive) setPathToolActive(false);
}
function toggleEraseTool(){
  if (placing) cancelPlacement();
  if (moveToolActive) setMoveToolActive(false);
  setEraseToolActive(!eraseToolActive);
}
function eraseAtPoint(x, z){
  var list = state.paths[activeFloorId] || [];
  var changed = false;
  var nextList = [];
  for (var p=0; p<list.length; p++){
    var path = list[p];
    var pts = path.points || [];
    if (pts.length < 2){
      if (pts.length === 1 && Math.hypot(pts[0].x-x, pts[0].z-z) < ERASE_RADIUS){ changed = true; continue; }
      nextList.push(path); continue;
    }
    var chain = [pts[0]];
    for (var j=0;j<pts.length-1;j++){
      var a = pts[j], b = pts[j+1];
      var closest = closestPointOnSegment(a, b, { x:x, z:z });
      var hit = Math.hypot(closest.x-x, closest.z-z) < ERASE_RADIUS;
      if (hit){
        changed = true;
        if (chain.length >= 2) nextList.push({ points:chain, surface:path.surface, auto:path.auto });
        chain = [b];
      } else {
        chain.push(b);
      }
    }
    if (chain.length >= 2) nextList.push({ points:chain, surface:path.surface, auto:path.auto });
  }
  if (changed){
    state.paths[activeFloorId] = nextList;
    rebuildPaths();
  }
  return changed;
}
function buildPathSegmentMesh(a, b, surface){
  var s = PATH_SURFACES[surface] || PATH_SURFACES.dirt;
  var dx = b.x-a.x, dz = b.z-a.z;
  var len = Math.hypot(dx,dz);
  if (len < 0.001) return null;
  var seg = box(s.width, 0.03, len+s.width*0.5, s.color);
  seg.position.set((a.x+b.x)/2, 0.017, (a.z+b.z)/2);
  seg.rotation.y = Math.atan2(dx, dz);
  return seg;
}
function refreshLiveDraw(){
  if (liveDrawGroup){ floorRoot.remove(liveDrawGroup); disposeObject3D(liveDrawGroup); liveDrawGroup = null; }
  if (!drawingPath || drawingPath.points.length < 2) return;
  liveDrawGroup = new THREE.Group();
  for (var j=0;j<drawingPath.points.length-1;j++){
    var seg = buildPathSegmentMesh(drawingPath.points[j], drawingPath.points[j+1], drawingPath.surface);
    if (seg) liveDrawGroup.add(seg);
  }
  floorRoot.add(liveDrawGroup);
}
function addPathPoint(x, z){
  if (!drawingPath) drawingPath = { points:[], surface: currentPathSurface };
  var pts = drawingPath.points;
  var last = pts.length ? pts[pts.length-1] : null;
  if (last && Math.hypot(x-last.x, z-last.z) < 0.4) return;
  var floor = floorById(activeFloorId);
  if (floor.pitch){
    var pr = pitchWorldRect(floor);
    if (x > pr.x0-0.3 && x < pr.x1+0.3 && z > pr.z0-0.3 && z < pr.z1+0.3) return;
  }
  if (pointInsideAnyBuilding(activeFloorId, x, z)){
    var snap = nearestEntryExitPoint(activeFloorId, x, z, 2.4);
    if (!snap) return;
    x = snap.x; z = snap.z;
    if (last && Math.hypot(x-last.x, z-last.z) < 0.15) return;
  }
  pts.push({ x:x, z:z });
  refreshLiveDraw();
}
// v6 (bod 4 zadání) — "Pokud cestu přitáhnete blízko k budově/vstupu,
// automaticky se na ni napojí, ale nevede skrz ni." Konec nakreslené cesty
// se přichytí na nejbližší "přední" bod postavené budovy (stejný bod, kam
// míří i chůze návštěvníků — viz placementFrontPoint), pokud je dost
// blízko — ten bod už z definice leží těsně PŘED vstupem, ne uvnitř
// budovy, takže se cesta nikdy nenapojí skrz ni.
function snapPathEndpoint(pt){
  var snap = nearestEntryExitPoint(activeFloorId, pt.x, pt.z, 1.8);
  return snap || pt;
}
function finishDrawingPath(){
  if (drawingPath && drawingPath.points.length >= 2){
    var pts = drawingPath.points;
    pts[0] = snapPathEndpoint(pts[0]);
    pts[pts.length-1] = snapPathEndpoint(pts[pts.length-1]);
    state.paths[activeFloorId] = state.paths[activeFloorId] || [];
    state.paths[activeFloorId].push(drawingPath);
    saveState();
  }
  drawingPath = null;
  if (liveDrawGroup){ floorRoot.remove(liveDrawGroup); disposeObject3D(liveDrawGroup); liveDrawGroup = null; }
  rebuildPaths();
}
// v15 (bod 3 zadání) — "úplně smaž všechny staré cesty": cesty (ručně
// kreslené i staré auto-spojky ze starých uložených her) se už VŮBEC
// nevykreslují — fanoušci i personál chodí volně po celé dlážděné
// podlaze (viz beginRoute/computeFreeRoute a randomFreeFloorPoint níže),
// jediné omezení zůstává hřiště. Funkce zůstává (prázdná skupina), ať
// zbytek kódu (invalidatePathGraph aj.) nemusí měnit signaturu.
function rebuildPaths(){
  if (pathsGroup){ floorRoot.remove(pathsGroup); disposeObject3D(pathsGroup); }
  pathsGroup = new THREE.Group();
  floorRoot.add(pathsGroup);
  invalidatePathGraph(activeFloorId); // bod 4 zadání — síť cest se změnila, přepočítat graf pro chůzi
}

/* --------------------------------------------------------------------
   16d) VLASTNÍ CEDULE (bod 6 zadání) — text se dá po klepnutí na
   postavenou ceduli přepsat; uloží se do placementu (pl.signText) a
   vykreslí stejnou textPanelTexture(), jakou už používají kiosky/stánky.
   -------------------------------------------------------------------- */
function updateSignLabel(g, pl, item){
  var text = pl.signText || item.name;
  if (g.userData.signText === text) return;
  g.userData.signText = text;
  g.traverse(function(o){
    if (o.userData && o.userData.isSignPanel){
      var tex = textPanelTexture([text], '#1c2230', '#e9edf3');
      if (o.material.map) o.material.map.dispose();
      o.material.map = tex;
      o.material.needsUpdate = true;
    }
  });
}
var signEditState = null;
function openSignEditor(floorId, idx){
  var pl = getPlacement(floorId, idx);
  if (!pl) return;
  signEditState = { floorId:floorId, idx:idx };
  var input = document.getElementById('signTextInput');
  var it = itemById(pl.itemId);
  if (input) input.value = pl.signText || (it ? it.name : '') || '';
  var overlay = document.getElementById('signEditOverlay');
  if (overlay) overlay.classList.remove('hidden');
}
function closeSignEditor(){
  signEditState = null;
  var overlay = document.getElementById('signEditOverlay');
  if (overlay) overlay.classList.add('hidden');
}
function saveSignEditor(){
  if (!signEditState) return;
  var pl = getPlacement(signEditState.floorId, signEditState.idx);
  var input = document.getElementById('signTextInput');
  if (pl && input){
    pl.signText = (input.value || '').slice(0, 40) || null;
    saveState();
    if (signEditState.floorId === activeFloorId) rebuildBuildings();
  }
  closeSignEditor();
}

/* --------------------------------------------------------------------
   16e) VLASTNÍ VZHLED FASÁDY (v22, bod 3 zadání) — barva obkladu + volitelně
   vlastní text nebo fotka na panelu místo klubového loga, uložené per-
   placement (pl.facadeColor/facadeText/facadePhoto). Stejný vzor jako
   16d) výše (VLASTNÍ CEDULE), jen navíc s barvou a volitelnou fotkou
   (zmenšenou/zkomprimovanou na klientu přes canvas, ať se uložená hra v
   localStorage zbytečně nenafoukne syrovými fotkami z mobilu).
   -------------------------------------------------------------------- */
var facadeEditState = null;
var facadeEditPendingPhoto = undefined; // undefined = beze změny, null = smazat, string = nová data URL
function openFacadeEditor(floorId, idx){
  var pl = getPlacement(floorId, idx);
  if (!pl) return;
  facadeEditState = { floorId:floorId, idx:idx };
  facadeEditPendingPhoto = undefined;
  var colorInput = document.getElementById('facadeColorInput');
  var textInput = document.getElementById('facadeTextInput');
  var preview = document.getElementById('facadePhotoPreview');
  var clearBtn = document.getElementById('facadePhotoClearBtn');
  var it = itemById(pl.itemId);
  if (colorInput) colorInput.value = pl.facadeColor || (it && it.model && it.model.color !== undefined ? intToHex(it.model.color) : '#9aa0ac');
  if (textInput) textInput.value = pl.facadeText || '';
  if (preview){
    if (pl.facadePhoto){ preview.src = pl.facadePhoto; preview.classList.remove('hidden'); }
    else { preview.removeAttribute('src'); preview.classList.add('hidden'); }
  }
  if (clearBtn) clearBtn.classList.toggle('hidden', !pl.facadePhoto);
  var overlay = document.getElementById('facadeEditOverlay');
  if (overlay) overlay.classList.remove('hidden');
}
function closeFacadeEditor(){
  facadeEditState = null;
  facadeEditPendingPhoto = undefined;
  var overlay = document.getElementById('facadeEditOverlay');
  if (overlay) overlay.classList.add('hidden');
}
function saveFacadeEditor(){
  if (!facadeEditState) return;
  var pl = getPlacement(facadeEditState.floorId, facadeEditState.idx);
  var colorInput = document.getElementById('facadeColorInput');
  var textInput = document.getElementById('facadeTextInput');
  if (pl){
    pl.facadeColor = (colorInput && colorInput.value) || null;
    pl.facadeText = ((textInput && textInput.value) || '').slice(0,24) || null;
    if (facadeEditPendingPhoto !== undefined) pl.facadePhoto = facadeEditPendingPhoto;
    saveState();
    if (facadeEditState.floorId === activeFloorId) rebuildBuildings();
  }
  closeFacadeEditor();
}
// Zmenší a zkomprimuje nahranou fotku na klientu (max 256×256, JPEG),
// ať se do localStorage neukládají desítky MB syrových fotek z mobilu.
function loadAndDownscalePhoto(file, cb){
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function(e){
    var img = new Image();
    img.onload = function(){
      var maxDim = 256;
      var scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      var cw = Math.max(1, Math.round(img.width*scale)), ch = Math.max(1, Math.round(img.height*scale));
      var cnv = document.createElement('canvas'); cnv.width = cw; cnv.height = ch;
      var ctx = cnv.getContext('2d');
      ctx.drawImage(img, 0, 0, cw, ch);
      cb(cnv.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = function(){ /* neplatný soubor, tiše ignorovat */ };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function applyTierAtmosphere(tier, floor){
  var skyColor = (tier.sky && tier.sky[tier.night?0:1]) || tier.fog || 0x8fd0ec;
  try{ renderer.setClearColor(skyColor, 1); }catch(e){}
  var edge = Math.max(floor.gridW*TILE/2, floor.gridD*TILE/2);
  // Mlha škáluje podle velikosti patra, ať začíná vždy až za hřištěm/
  // tribunami a dozní až v dálce za silnicí a městskou siluetou.
  scene.fog = new THREE.Fog(tier.fog || skyColor, edge*1.8, edge*6.2);
}

function rebuildGround(){
  var floor = floorById(activeFloorId);
  var tier = tierForLevel(state.level);
  if (groundMesh){ floorRoot.remove(groundMesh); groundMesh.geometry.dispose(); }
  if (surroundingsGroup){ floorRoot.remove(surroundingsGroup); disposeObject3D(surroundingsGroup); surroundingsGroup = null; }
  var matKey = (state.floorMaterial && state.floorMaterial[floor.id]) || '';
  var key = floor.id + '|' + tier.id + '|' + matKey;
  var tex = groundTexCache[key];
  if (!tex){ tex = buildGroundTexture(floor, tier); groundTexCache[key] = tex; }
  var _ringWorld = (floor.id === 0) ? EXT_BUILD_RING : 0;
  var geo = new THREE.PlaneGeometry(floor.gridW*TILE + _ringWorld*2, floor.gridD*TILE + _ringWorld*2);
  var m = new THREE.MeshLambertMaterial({ map:tex });
  groundMesh = new THREE.Mesh(geo, m);
  groundMesh.rotation.x = -Math.PI/2;
  groundMesh.name = 'ground';
  floorRoot.add(groundMesh);
  surroundingsGroup = buildSurroundings(floor, tier);
  floorRoot.add(surroundingsGroup);
  rebuildPaths();
  applyTierAtmosphere(tier, floor);
  lastTierId = tier.id;
}

var lastInteriorFloorId = 0;
function switchFloor(floorId){
  if (placing) cancelPlacement();
  if (activeFloorId !== EXTERIOR_FLOOR_ID) lastInteriorFloorId = activeFloorId;
  activeFloorId = floorId;
  rebuildGround();
  rebuildBuildings();
  camTarget.set(0,0,0);
  camZoom = 0.6; // v16 — stejný přiblížený základ i při přepnutí patra
  updateCameraProjection();
  renderFloorSwitcher();
  closeObjectPanel();
  closeSlotBuildMenu(); // v14 — pozice slotu se vázala na staré patro, zavřeme, ať nezůstane viset
}
// v22 (bod 1 zadání) — samostatný přepínač Vnitřní/Vnější v HUD byl
// odstraněný jako zbytečný (toggleExteriorView zrušeno); exteriér
// (EXTERIOR_FLOOR_ID) zůstává dostupný přes #floorSwitcher jako každé
// jiné patro.

/* --------------------------------------------------------------------
   14c) DETAIL STAVBY — boční panel (bod 2 zadání)
   Klepnutí na postavenou budovu (handleStageTap) otevře boční panel s
   3D náhledem zblízka (vlastní mini-renderer, nezávislý na hlavní scéně),
   kvalitou/opotřebením, výdělkem a možností opravy/prodeje.
   -------------------------------------------------------------------- */
var objectPanelState = null; // { floorId, idx }

var previewRenderer = null, previewScene = null, previewCamera = null;
var previewGroup = null, previewRAF = null, previewSpin = 0;

function ensurePreviewScene(){
  if (previewRenderer) return;
  var cnv = document.getElementById('objPreviewCanvas');
  previewRenderer = new THREE.WebGLRenderer({ canvas:cnv, antialias:true, alpha:true });
  previewRenderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  previewRenderer.outputColorSpace = THREE.SRGBColorSpace;
  previewScene = new THREE.Scene();
  var h = new THREE.HemisphereLight(0xffffff, 0x33422b, 1.05); previewScene.add(h);
  var s = new THREE.DirectionalLight(0xffffff, 1.25); s.position.set(3,5,4); previewScene.add(s);
  var f = new THREE.DirectionalLight(0xaecbff, 0.4); f.position.set(-3,2,-3); previewScene.add(f);
  previewCamera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);
}
function resizePreview(){
  if (!previewRenderer) return;
  var wrap = document.getElementById('objPreviewWrap');
  var w = wrap.clientWidth, hgt = wrap.clientHeight;
  if (!w || !hgt) return;
  previewCamera.aspect = w/hgt;
  previewCamera.updateProjectionMatrix();
  previewRenderer.setSize(w, hgt, false);
}
function startObjectPreview(item){
  ensurePreviewScene();
  if (previewGroup){ previewScene.remove(previewGroup); disposeObject3D(previewGroup); previewGroup = null; }
  previewGroup = buildBuildingGroup(item);
  previewScene.add(previewGroup);
  var box3 = new THREE.Box3().setFromObject(previewGroup);
  var center = box3.getCenter(new THREE.Vector3());
  var size = box3.getSize(new THREE.Vector3());
  previewGroup.position.x -= center.x;
  previewGroup.position.z -= center.z;
  var radius = Math.max(0.6, size.length()*0.5);
  var dist = radius / Math.sin(THREE.MathUtils.degToRad(previewCamera.fov*0.5)) * 1.25;
  previewCamera.position.set(dist*0.6, dist*0.52, dist*0.68);
  previewCamera.lookAt(0, size.y*0.32, 0);
  resizePreview();
  previewSpin = 0;
  if (!previewRAF) previewLoop();
}
function previewLoop(){
  previewRAF = requestAnimationFrame(previewLoop);
  var panel = document.getElementById('objectPanel');
  if (!panel || !panel.classList.contains('open')){ cancelAnimationFrame(previewRAF); previewRAF = null; return; }
  if (previewGroup) previewGroup.rotation.y = (previewSpin += 0.007);
  previewRenderer.render(previewScene, previewCamera);
}
function stopObjectPreview(){
  if (previewRAF){ cancelAnimationFrame(previewRAF); previewRAF = null; }
}

function openObjectPanel(floorId, idx){
  var pl = getPlacement(floorId, idx);
  if (!pl) return;
  var item = itemById(pl.itemId);
  if (!item) return;
  closeSlotBuildMenu(); // v14 — panel detailu stavby a pop-up výběru slotu se nepřekrývají
  objectPanelState = { floorId:floorId, idx:idx };
  document.getElementById('objectPanel').classList.add('open');
  renderObjectPanel();
  startObjectPreview(item);
  if (tutorial.active) tutorialSignal('objectOpened:' + item.id); // v10
}
function closeObjectPanel(){
  objectPanelState = null;
  var panel = document.getElementById('objectPanel');
  if (panel) panel.classList.remove('open');
  stopObjectPreview();
}
function renderObjectPanel(){
  if (!objectPanelState) return;
  var pl = getPlacement(objectPanelState.floorId, objectPanelState.idx);
  if (!pl){ closeObjectPanel(); return; }
  var item = itemById(pl.itemId);
  if (!item){ closeObjectPanel(); return; }

  var repairBtn = document.getElementById('objRepairBtn');
  var sellBtn = document.getElementById('objSellBtn');
  var finishBtn = document.getElementById('objFinishBtn');
  var moveBtn = document.getElementById('objMoveBtn');
  var signBtn = document.getElementById('objSignBtn');
  document.getElementById('objPanelName').textContent = item.name;

  var underConstruction = !!(pl.readyAt && pl.readyAt > Date.now());
  if (underConstruction){
    // Stavební plachta (bod 4 zadání) — panel ukáže odpočet a možnost
    // zaplatit za okamžité dostavění místo čekání.
    var remainMs = Math.max(0, pl.readyAt - Date.now());
    document.getElementById('objConditionLabel').textContent = 'Ve výstavbě…';
    var pctEl0 = document.getElementById('objConditionPct');
    pctEl0.textContent = Math.ceil(remainMs/1000) + ' s';
    pctEl0.className = 'objConditionPct';
    document.getElementById('objQualityFill').style.width = '0%';
    document.getElementById('objQualityFill').className = 'objQualityFill';
    document.getElementById('objIncomeVal').textContent = '—';
    document.getElementById('objBuiltVal').textContent = 'Staví se';
    if (repairBtn){ repairBtn.classList.add('disabled'); repairBtn.textContent = 'Ve výstavbě'; }
    if (sellBtn) sellBtn.classList.add('disabled');
    if (finishBtn){
      finishBtn.classList.remove('hidden');
      var finishCost = Math.max(1, Math.ceil(remainMs/1000) * 4);
      finishBtn.innerHTML = 'Dokončit ihned — ' + fmtMoney(finishCost);
      finishBtn.classList.toggle('disabled', !canAffordCost(finishCost));
    }
  } else {
    var q = placementQuality(pl);
    var cond = conditionInfo(q);
    document.getElementById('objConditionLabel').textContent = cond.text;
    var pctEl = document.getElementById('objConditionPct');
    pctEl.textContent = Math.round(q) + ' %';
    pctEl.className = 'objConditionPct ' + cond.cls;
    document.getElementById('objQualityFill').style.width = Math.max(2,Math.round(q)) + '%';
    document.getElementById('objQualityFill').className = 'objQualityFill ' + cond.cls;

    var income = placementIncome(item, pl);
    document.getElementById('objIncomeVal').textContent = income > 0 ? ('+' + fmtNum(income) + ' €/h') : '—';

    var builtAt = pl.builtAt || Date.now();
    var ageDays = Math.max(0, Math.floor((Date.now()-builtAt) / (1000*60*60*24)));
    document.getElementById('objBuiltVal').textContent = ageDays <= 0 ? 'Dnes' : (ageDays + ' ' + (ageDays===1?'den':(ageDays<5?'dny':'dní')));

    var rCost = repairCost(item, pl);
    if (repairBtn){
      if (rCost <= 0){
        repairBtn.classList.remove('disabled');
        repairBtn.classList.add('disabled');
        repairBtn.textContent = 'Bez závad';
      } else {
        repairBtn.classList.remove('disabled');
        repairBtn.innerHTML = 'Opravit — ' + fmtMoney(rCost);
        if (!canAffordCost(rCost)) repairBtn.classList.add('disabled');
      }
    }
    if (sellBtn){
      sellBtn.classList.remove('disabled');
      var value = sellValue(item, pl);
      sellBtn.innerHTML = 'Prodat — ' + fmtMoney(value);
    }
    if (finishBtn) finishBtn.classList.add('hidden');
  }

  // Přesun (lopatička, bod 5 zadání) jde spustit i přímo z panelu, ne jen
  // přes globální nástroj v horní liště.
  if (moveBtn) moveBtn.classList.remove('hidden');
  // Vlastní text (bod 6 zadání) jen u cedulí.
  if (signBtn) signBtn.classList.toggle('hidden', !(item.model && item.model.type === 'sign'));
  // v22 (bod 3 zadání) — vlastní barva/text/fotka fasády jen u fasádních panelů.
  var facadeBtn = document.getElementById('objFacadeBtn');
  if (facadeBtn) facadeBtn.classList.toggle('hidden', !(item.model && item.model.type === 'facadePanel'));
  renderObjectUpgradeSection(item, pl, underConstruction); // v24 (bod 6 zadání)
  renderObjectStaffSection(item, pl, underConstruction, objectPanelState.floorId); // v9 (bod 2 zadání)
}
// v24 (bod 6 zadání) — vylepšení vybraných staveb přímo z detail-panelu.
function renderObjectUpgradeSection(item, pl, underConstruction){
  var sec = document.getElementById('objUpgradeSection');
  if (!sec) return;
  var def = getUpgradeDef(item);
  if (!def || underConstruction){ sec.classList.add('hidden'); return; }
  sec.classList.remove('hidden');
  var lvl = upgradeLevel(pl);
  document.getElementById('objUpgradeLabel').textContent = def.label + ' — úroveň ' + lvl + '/' + def.max;
  var btn = document.getElementById('objUpgradeBtn');
  var descEl = document.getElementById('objUpgradeDesc');
  if (lvl >= def.max){
    descEl.textContent = 'Maximální úroveň vylepšení dosažena.';
    btn.textContent = 'Vylepšeno na max';
    btn.disabled = true;
  } else {
    var bits = [];
    if (def.capacityAdd) bits.push('+' + def.capacityAdd + ' kapacita');
    if (def.incomeAdd) bits.push('+' + fmtMoney(def.incomeAdd) + '/h');
    if (def.satisfactionAdd) bits.push('+' + def.satisfactionAdd + ' spokojenost');
    if (def.slotsAdd) bits.push('další fyzická parkovací místa');
    descEl.textContent = 'Další úroveň: ' + bits.join(', ') + '.';
    var cost = upgradeCost(item, pl);
    btn.textContent = 'Vylepšit — ' + fmtMoney(cost);
    btn.disabled = !canAffordCost(cost);
  }
}
// v9 (bod 2 zadání) — "hráč musí moci obsluze určit, kde bude pracovat":
// přiřazení/odebrání konkrétního zaměstnance (obsluha a/nebo ostraha —
// pokladna umí obojí zároveň) přímo z detail-panelu tapnuté stavby.
function renderObjectStaffSection(item, pl, underConstruction, floorId){
  var wrap = document.getElementById('objStaffSection');
  if (!wrap) return;
  wrap.innerHTML = '';
  if (underConstruction) return;
  // v9 — personál (patrol/interiér) existuje jen na přízemí (viz
  // buildStaffFigures), takže přiřazení na jiném patře nemá kde se
  // reálně projevit — na patrech 1+ tuhle sekci vůbec nezobrazujeme.
  if (floorId !== 0) return;
  var roles = [];
  if (isServicePostItem(item)) roles.push('service');
  if (isSecurityPostItem(item)) roles.push('security');
  if (!roles.length) return;
  ensureStaffAssign();
  var title = document.createElement('div');
  title.className = 'objStaffTitle';
  title.textContent = 'Personál';
  wrap.appendChild(title);
  roles.forEach(function(role){
    var already = null;
    var bucket = state.staffAssign[role];
    for (var ek in bucket){ if (bucket[ek] === pl.uid){ already = Number(ek); break; } }
    var row = document.createElement('div');
    row.className = 'staffEmpRow objStaffAssignRow';
    var label = document.createElement('div');
    label.className = 'staffEmpLabel';
    var freeIdx = already===null ? pickAssignableEmpIdx(role) : -1;
    if (already !== null) label.textContent = STAFF_ROLE_LABELS[role] + ' #' + (already+1) + ' pracuje tady';
    else if (freeIdx === -1) label.textContent = 'Žádná volná role „' + STAFF_ROLE_LABELS[role] + '“ (najmi v Obchodu)';
    else label.textContent = 'Volná pozice — ' + STAFF_ROLE_LABELS[role];
    row.appendChild(label);
    if (already !== null){
      var unBtn = document.createElement('div');
      unBtn.className = 'staffEmpBtn staffEmpBtnUnhire';
      unBtn.innerHTML = svgIcon('unhire',13) + '<span>Odebrat</span>';
      unBtn.onclick = function(){
        if (objectPanelState && unassignStaffFromPlacement(role, objectPanelState.floorId, objectPanelState.idx)) renderObjectPanel();
      };
      row.appendChild(unBtn);
    } else if (freeIdx !== -1){
      var asBtn = document.createElement('div');
      asBtn.className = 'staffEmpBtn staffEmpBtnLocate';
      asBtn.innerHTML = svgIcon('people',13) + '<span>Přiřadit</span>';
      asBtn.onclick = function(){
        if (objectPanelState && assignStaffToPlacement(role, objectPanelState.floorId, objectPanelState.idx)){
          renderObjectPanel();
          if (tutorial.active) tutorialSignal('staffAssigned:' + role); // v10
        }
      };
      row.appendChild(asBtn);
    }
    wrap.appendChild(row);
  });
}
document.getElementById('closeObjectPanel').onclick = closeObjectPanel;
document.getElementById('objRepairBtn').onclick = function(){
  if (!objectPanelState) return;
  if (repairPlacement(objectPanelState.floorId, objectPanelState.idx)){
    renderObjectPanel(); renderHud(); renderStats();
  }
};
document.getElementById('objSellBtn').onclick = function(){
  if (!objectPanelState) return;
  var st = objectPanelState;
  if (sellPlacement(st.floorId, st.idx)){
    closeObjectPanel();
    renderShop(); renderHud(); renderStats();
  }
};
(function(){
  var finishEl = document.getElementById('objFinishBtn');
  if (finishEl) finishEl.onclick = function(){
    if (!objectPanelState) return;
    if (finishConstructionNow(objectPanelState.floorId, objectPanelState.idx)){
      renderObjectPanel(); renderShop();
    }
  };
  var moveEl = document.getElementById('objMoveBtn');
  if (moveEl) moveEl.onclick = function(){
    if (!objectPanelState) return;
    var st = objectPanelState;
    closeObjectPanel();
    startMovePlacement(st.floorId, st.idx);
  };
  var signEl = document.getElementById('objSignBtn');
  if (signEl) signEl.onclick = function(){
    if (!objectPanelState) return;
    var st = objectPanelState;
    closeObjectPanel();
    openSignEditor(st.floorId, st.idx);
  };
  var facadeEl = document.getElementById('objFacadeBtn');
  if (facadeEl) facadeEl.onclick = function(){
    if (!objectPanelState) return;
    var st = objectPanelState;
    closeObjectPanel();
    openFacadeEditor(st.floorId, st.idx);
  };
  var upgradeEl = document.getElementById('objUpgradeBtn');
  if (upgradeEl) upgradeEl.onclick = function(){
    if (!objectPanelState) return;
    if (upgradePlacement(objectPanelState.floorId, objectPanelState.idx)){
      renderObjectPanel(); renderHud(); renderStats();
    }
  };
  var moveToolEl = document.getElementById('moveToolBtn');
  if (moveToolEl) moveToolEl.onclick = toggleMoveTool;
  var pathToolEl = document.getElementById('pathToolBtn');
  if (pathToolEl) pathToolEl.onclick = togglePathTool;
  var eraseToolEl = document.getElementById('eraseToolBtn');
  if (eraseToolEl) eraseToolEl.onclick = toggleEraseTool;
  // v21 (bod 4 zadání) — krokové otočení kamery o 45° s plynulou animací
  // (viz rotateCameraStep/tickCameraYawAnim).
  var camRotLEl = document.getElementById('camRotateLeftBtn');
  if (camRotLEl) camRotLEl.onclick = function(){ rotateCameraStep(-Math.PI/4); };
  var camRotREl = document.getElementById('camRotateRightBtn');
  if (camRotREl) camRotREl.onclick = function(){ rotateCameraStep(Math.PI/4); };
  var rotateEl = document.getElementById('placeRotate');
  if (rotateEl) rotateEl.onclick = function(){ rotatePlacing(Math.PI/4); };
  var signSaveEl = document.getElementById('signSaveBtn');
  if (signSaveEl) signSaveEl.onclick = saveSignEditor;
  var signCloseEl = document.getElementById('signCloseBtn');
  if (signCloseEl) signCloseEl.onclick = closeSignEditor;
  var facadeSaveEl = document.getElementById('facadeSaveBtn');
  if (facadeSaveEl) facadeSaveEl.onclick = saveFacadeEditor;
  var facadeCloseEl = document.getElementById('facadeCloseBtn');
  if (facadeCloseEl) facadeCloseEl.onclick = closeFacadeEditor;
  var facadePhotoInputEl = document.getElementById('facadePhotoInput');
  if (facadePhotoInputEl) facadePhotoInputEl.onchange = function(){
    var file = facadePhotoInputEl.files && facadePhotoInputEl.files[0];
    if (!file) return;
    loadAndDownscalePhoto(file, function(dataUrl){
      facadeEditPendingPhoto = dataUrl;
      var preview = document.getElementById('facadePhotoPreview');
      var clearBtn = document.getElementById('facadePhotoClearBtn');
      if (preview){ preview.src = dataUrl; preview.classList.remove('hidden'); }
      if (clearBtn) clearBtn.classList.remove('hidden');
    });
  };
  var facadePhotoClearEl = document.getElementById('facadePhotoClearBtn');
  if (facadePhotoClearEl) facadePhotoClearEl.onclick = function(){
    facadeEditPendingPhoto = null;
    var preview = document.getElementById('facadePhotoPreview');
    if (preview){ preview.removeAttribute('src'); preview.classList.add('hidden'); }
    facadePhotoClearEl.classList.add('hidden');
  };
})();
window.addEventListener('resize', resizePreview);

/* --------------------------------------------------------------------
   15) KAMERA — projekce, pan, zoom
   -------------------------------------------------------------------- */

var BASE_FRUSTUM = 15.5;
function updateCameraProjection(){
  var w = window.innerWidth, h = window.innerHeight;
  var aspect = w / Math.max(1,h);
  var halfH = (BASE_FRUSTUM/2) * camZoom;
  var halfW = halfH * aspect;
  camera.left = -halfW; camera.right = halfW; camera.top = halfH; camera.bottom = -halfH;
  camera.near = 0.1; camera.far = 300;
  // v21 (bod 4 zadání) — camDir se přepočítává z aktuálního camYaw při
  // KAŽDÉM volání (kliknutí na otočná tlačítka, gesto dvěma prsty i
  // resize), takže otočení kamery se hned promítne i do panování
  // (groundXZBasis() čte přímo camDir.x/z).
  camDir.copy(computeCamDir(camYaw));
  camera.position.copy(camTarget).addScaledVector(camDir, camDistance);
  camera.lookAt(camTarget);
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
function resizeAll(){ updateCameraProjection(); }

function groundXZBasis(){
  var forwardXZ = new THREE.Vector3(camDir.x, 0, camDir.z).normalize();
  var rightXZ = new THREE.Vector3(forwardXZ.z, 0, -forwardXZ.x);
  return { forwardXZ:forwardXZ, rightXZ:rightXZ };
}
function panCamera(dxPix, dyPix){
  var h = window.innerHeight;
  var halfH = (BASE_FRUSTUM/2) * camZoom;
  var scale = (2*halfH)/Math.max(1,h);
  var basis = groundXZBasis();
  camTarget.addScaledVector(basis.rightXZ, -dxPix*scale);
  camTarget.addScaledVector(basis.forwardXZ, dyPix*scale);
  var floor = floorById(activeFloorId);
  // v19 (bod 4 zadání) — posuvný limit kamery musí počítat i s novým
  // venkovním stavebním prstencem (EXT_BUILD_RING, viz floorHalfExtents)
  // na přízemí, jinak by hráč nemohl kameru vůbec dostat až k okraji
  // nové stavební plochy, i když se tam už dá stavět (v18) a i vidět
  // (v19 groundMesh fix výš).
  var _fx = floorHalfExtents(floor);
  var maxX = _fx.hw*1.24, maxZ = _fx.hd*1.24;
  camTarget.x = Math.max(-maxX, Math.min(maxX, camTarget.x));
  camTarget.z = Math.max(-maxZ, Math.min(maxZ, camTarget.z));
  updateCameraProjection();
}

var raycaster = new THREE.Raycaster();
function raycastGround(clientX, clientY){
  if (!groundMesh) return null;
  var rect = canvas.getBoundingClientRect();
  var ndcX = ((clientX-rect.left)/rect.width)*2-1;
  var ndcY = -((clientY-rect.top)/rect.height)*2+1;
  raycaster.setFromCamera({x:ndcX,y:ndcY}, camera);
  var hits = raycaster.intersectObject(groundMesh);
  return hits.length ? hits[0].point : null;
}

/* --------------------------------------------------------------------
   15b) v14 (bod 1 zadání) — KLEPNUTÍ NA PRÁZDNÝ SLOT → POP-UP VÝBĚR
   STAVBY (přesně jako v Airport Manageru). Dřív klepnutí na prázdnou
   dlaždici (žádný zásah do placedGroups) v handleStageTap prostě nic
   neudělalo — teď otevře #slotMenuPanel s katalogem "slotových" staveb
   (pokladny, turnikety, stánky, toalety…, viz SLOT_MODEL_TYPES/isSlotItem)
   dostupných na aktivním patře, přesně na tom místě, kam hráč klepl.
   Výběr rovnou zavolá startPlacement(item, x, z) se STEJNOU mřížkovou/
   kolizní/rotační logikou jako běžný nákup z obchodu (v12) a rovnou
   potvrdí stavbu, je-li místo volné — jedno klepnutí, žádné tažení.
   -------------------------------------------------------------------- */
var slotMenuState = null; // { floorId, x, z }
var slotMenuCat = null;
function slotMenuEligibleItems(floorId, roomContext){
  return SHOP_ITEMS.filter(function(it){
    if ((it.floor||0) !== floorId) return false;
    // v15 (bod 4 zadání) — klepnutí na volný místnostní slot nabídne jen
    // obchody/restaurace/toalety PRO TEN SLOT (isRoomItem), klepnutí
    // kdekoliv jinde v hale jen volně stojící mřížkové prvky (pokladny,
    // turnikety, rámy, stánky…) — přesně jak funguje referenční Airport
    // Manager (klik na prázdný box -> katalog pro ten box).
    return roomContext ? isRoomItem(it) : isSlotItem(it);
  });
}
function slotMenuCatsAvailable(floorId, roomContext){
  var have = {};
  var list = slotMenuEligibleItems(floorId, roomContext);
  for (var i=0;i<list.length;i++) have[list[i].cat] = true;
  var out = [];
  for (var c=0;c<CATS.length;c++) if (have[CATS[c].id]) out.push(CATS[c].id);
  return out;
}
function openSlotBuildMenu(floorId, x, z){
  if (tutorial && tutorial.active) return; // interaktivní tutoriál má vlastní scénář přes obchod, ať se nekříží
  // v15 (bod 4 zadání) — je klepnutí dost blízko nějakému VOLNÉMU
  // místnostnímu slotu? Pak nabídneme obchody pro tenhle slot, jinak
  // běžný mřížkový katalog (pokladny/turnikety/rámy/stánky…).
  var roomContext = false;
  var roomSlots = computeRoomSlots(floorById(floorId));
  for (var rs=0; rs<roomSlots.length; rs++){
    var rslot = roomSlots[rs];
    if (roomSlotOccupant(floorId, rslot.id) !== -1) continue;
    if (Math.hypot(rslot.x-x, rslot.z-z) < Math.max(rslot.w, rslot.d)*0.8){ roomContext = true; break; }
  }
  var cats = slotMenuCatsAvailable(floorId, roomContext);
  if (!cats.length) return; // na tomhle patře zatím není v katalogu nic "slotového"/místnostního
  closeObjectPanel(); // v14 — pop-up výběru slotu a panel detailu stavby se nepřekrývají
  slotMenuState = { floorId:floorId, x:x, z:z, roomContext:roomContext };
  slotMenuCat = cats.indexOf(slotMenuCat) !== -1 ? slotMenuCat : cats[0];
  var panel = document.getElementById('slotMenuPanel');
  if (panel) panel.classList.add('open');
  renderSlotMenu();
}
function closeSlotBuildMenu(){
  slotMenuState = null;
  var panel = document.getElementById('slotMenuPanel');
  if (panel) panel.classList.remove('open');
}
function chooseSlotMenuItem(item){
  if (!slotMenuState) return;
  if (itemLocked(item) || itemMaxed(item)) return;
  if (!canAffordCost(itemCost(item))) return;
  var pos = slotMenuState;
  closeSlotBuildMenu();
  startPlacement(item, pos.x, pos.z);
  // Klepnutá pozice je skoro vždy platná (je to prázdný slot) — v tom
  // případě rovnou postavíme, ať to je jedno klepnutí→jedna stavba jako
  // v referenčním Airport Manageru. Když by náhodou nevyšla (mezitím
  // postavené něco jiného, kraj plochy…), ghost i tak zůstane vidět s
  // běžným banerem/Zrušit, hráč ho jen o kousek posune a potvrdí sám.
  if (placing && placing.valid) confirmPlacement();
}
function renderSlotMenuTabs(){
  if (!slotMenuState) return;
  var wrap = document.getElementById('slotMenuCatTabs');
  if (!wrap) return;
  wrap.innerHTML = '';
  var cats = slotMenuCatsAvailable(slotMenuState.floorId, slotMenuState.roomContext);
  for (var i=0;i<cats.length;i++){
    var c = catById(cats[i]);
    var el = document.createElement('div');
    el.className = 'catTab' + (c.id===slotMenuCat ? ' active':'');
    el.innerHTML = svgIcon(c.svgIcon, 14) + '<span>' + c.name + '</span>';
    el.onclick = (function(id){ return function(){ slotMenuCat = id; renderSlotMenu(); }; })(c.id);
    wrap.appendChild(el);
  }
}
function renderSlotMenuList(){
  if (!slotMenuState) return;
  var list = document.getElementById('slotMenuList');
  if (!list) return;
  list.innerHTML = '';
  var items = slotMenuEligibleItems(slotMenuState.floorId, slotMenuState.roomContext).filter(function(it){ return it.cat === slotMenuCat; });
  if (!items.length){
    var empty = document.createElement('div');
    empty.className = 'shopEmpty';
    empty.innerHTML = svgIcon('search', 22) + '<div>V téhle kategorii zatím nic není</div>';
    list.appendChild(empty);
    return;
  }
  for (var i=0;i<items.length;i++){
    var item = items[i];
    var locked = itemLocked(item);
    var maxed = itemMaxed(item);
    var owned = itemOwned(item);
    var cost = itemCost(item);

    var row = document.createElement('div');
    row.className = 'shopItem' + (locked||maxed? ' locked':'');

    var icon = document.createElement('div');
    icon.className = 'shopIcon';
    icon.innerHTML = svgIcon(catById(item.cat).svgIcon, 19);
    row.appendChild(icon);

    var info = document.createElement('div');
    info.className = 'shopInfo';
    var nameEl = document.createElement('div');
    nameEl.className = 'shopName';
    nameEl.textContent = item.name + (item.max===1 ? '' : (owned>0 ? '  •  ' + owned + 'x' : ''));
    var descEl = document.createElement('div');
    descEl.className = 'shopDesc';
    descEl.textContent = locked
      ? ((item.floor && !floorUnlocked(item.floor)) ? ('Vyžaduje patro: ' + floorById(item.floor).name) : ('Odemyká se na levelu ' + item.minLevel))
      : item.desc;
    info.appendChild(nameEl); info.appendChild(descEl);
    row.appendChild(info);

    var btn = document.createElement('button');
    btn.className = 'shopBuy';
    var lockLabel = shopButtonLabel(item, locked, maxed, cost);
    if (lockLabel){
      btn.classList.add('disabled');
      btn.textContent = lockLabel;
    } else {
      var afford = state.money >= cost;
      var creditOk = !afford && (state.money - cost) >= -debtLimit(state.level);
      if (!afford && !creditOk){
        btn.classList.add('disabled');
        btn.innerHTML = fmtMoney(cost) + '<span class="req">chybí ' + fmtMoney(cost - state.money) + '</span>';
      } else {
        if (creditOk) btn.classList.add('credit');
        btn.innerHTML = fmtMoney(cost) + (creditOk ? '<span class="req">na dluh</span>' : '<span class="req">postavit</span>');
        btn.onclick = (function(it){ return function(){ chooseSlotMenuItem(it); }; })(item);
      }
    }
    row.appendChild(btn);
    list.appendChild(row);
  }
}
function renderSlotMenu(){ renderSlotMenuTabs(); renderSlotMenuList(); }
(function(){
  var closeSlotMenuEl = document.getElementById('closeSlotMenu');
  if (closeSlotMenuEl){
    closeSlotMenuEl.innerHTML = svgIcon('close',15);
    closeSlotMenuEl.onclick = closeSlotBuildMenu;
  }
})();

// Klepnutí (ne tažení) na již postavenou budovu na ploše -> otevře boční
// detail-panel (viz bod 2 zadání / sekce 17b níže). Klepnutí na PRÁZDNOU
// dlaždici uvnitř komplexu (žádný zásah) nově otevře výběrové pop-up menu
// staveb pro ten slot (v14 bod 1 zadání) místo dřívějšího "nic se nestane".
function handleStageTap(clientX, clientY){
  if (placing) return;
  var rect = canvas.getBoundingClientRect();
  var ndcX = ((clientX-rect.left)/rect.width)*2-1;
  var ndcY = -((clientY-rect.top)/rect.height)*2+1;
  raycaster.setFromCamera({x:ndcX,y:ndcY}, camera);
  if (placedGroups.length){
    var hits = raycaster.intersectObjects(placedGroups, true);
    if (hits.length){
      var obj = hits[0].object;
      while (obj && obj.userData.itemId === undefined && obj.parent) obj = obj.parent;
      if (obj && obj.userData.itemId !== undefined){
        var idx = placedGroups.indexOf(obj);
        if (idx !== -1){
          // Nástroj přesunu (lopatička, bod 5 zadání) — klepnutí "zvedne" stavbu.
          if (moveToolActive){ startMovePlacement(activeFloorId, idx); return; }
          // Aktivní odbavení fronty u pokladny (bod 2 zadání) má přednost před
          // otevřením detail-panelu, pokud u dané stavby zrovna někdo čeká.
          if (tryProcessCheckIn(activeFloorId, idx)) return;
          if (tryServeVisitor(activeFloorId, idx)) return;
          if (tryRestockPaper(activeFloorId, idx)) return;
          if (tryProcessBarrier(activeFloorId, idx)) return;
          openObjectPanel(activeFloorId, idx);
          return;
        }
      }
    }
  }
  // Nic postaveného nebylo zasaženo — zkusíme prázdnou dlaždici (v14 bod 1).
  if (moveToolActive || pathToolActive || eraseToolActive) return;
  var pt = raycastGround(clientX, clientY);
  if (!pt) return;
  var floor = floorById(activeFloorId);
  if (floor.pitch){
    var pr = pitchWorldRect(floor);
    if (pt.x >= pr.x0 && pt.x <= pr.x1 && pt.z >= pr.z0 && pt.z <= pr.z1) return; // hřiště — nestavíme
  }
  openSlotBuildMenu(activeFloorId, pt.x, pt.z);
}

/* --------------------------------------------------------------------
   16) REŽIM UMÍSŤOVÁNÍ (placement mode)
   -------------------------------------------------------------------- */

var placing = null; // { item, ghost, gx, gy, w, d, valid }

function makeGhost(item){
  var g = buildBuildingGroup(item);
  g.traverse(function(o){
    if (o.isMesh){ o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.62; }
    else if (o.isSprite){ o.material = o.material.clone(); o.material.opacity = 0.8; }
  });
  return g;
}
function setGhostValidity(g, valid){
  g.traverse(function(o){
    if (o.isMesh){
      o.material.color.setHex(valid ? 0x39ff8c : 0xff5a5a);
      if (o.material.emissive) o.material.emissive.setHex(valid ? 0x0e3d22 : 0x3a0a0a);
    }
  });
}

function startPlacement(item, presetX, presetZ){
  if (placing) cancelPlacement();
  if (moveToolActive) setMoveToolActive(false);
  if (pathToolActive) setPathToolActive(false);
  if (eraseToolActive) setEraseToolActive(false);
  var fp = item.footprint || [1,1];
  var floorId = item.floor || 0;
  if (floorId !== activeFloorId && floorUnlocked(floorId)) switchFloor(floorId);
  var ghost = makeGhost(item);
  buildingsGroup.add(ghost);
  var fw = fp[0]*TILE, fd = fp[1]*TILE;
  var startX, startZ, startRot;
  var startRoomSlotId = null;
  if (isRoomItem(item)){
    // v15 (bod 4 zadání) — místnostní stavby vždy startují na nejbližším
    // VOLNÉM předpřipraveném slotu (viz ROOM_SLOTS) — nemají žádnou
    // vlastní volnou/mřížkovou pozici, tu má vždy jen slot.
    var hintX = presetX !== undefined ? presetX : 0, hintZ = presetZ !== undefined ? presetZ : 0;
    var slot0 = nearestFreeRoomSlot(activeFloorId, hintX, hintZ, -1);
    if (slot0){ startX = slot0.x; startZ = slot0.z; startRot = slot0.rot; startRoomSlotId = slot0.id; fw = slot0.w; fd = slot0.d; }
    else { startX = 0; startZ = 0; startRot = 0; } // žádný volný slot — ghost se ukáže neplatný
  } else if (presetX !== undefined && presetZ !== undefined){
    // v14 (bod 1 zadání) — pozice je už vybraná klepnutím na prázdný slot
    // (viz openSlotBuildMenu/chooseSlotMenuItem), nehledáme náhodně "první
    // volné místo" po celé ploše, jen doplníme rozumnou výchozí orientaci.
    startX = presetX; startZ = presetZ;
    startRot = computeFacingAngleXZ(activeFloorId, presetX, presetZ);
  } else {
    var first = findFirstFreeSpot(activeFloorId, fw, fd, itemCollisionScale(item), itemOnPath(item)) || { x:0, z:0, rot:0 };
    startRot = first.rot;
    startX = first.x; startZ = first.z;
  }
  if (isSlotItem(item)){
    // v12 bod 2 — i prvni navrzena pozice/rotace uz startuje zarovnana na
    // mrizku/pravy uhel, at hrac hned vidi "slotovy" vzhled, ne nahodny
    // uhel z computeFacingAngleXZ (ten pocita spojity smer k referencni
    // zone). Pokud by se tim pozice dostala do kolize, ghost to jen
    // ukaze cervene (jako drive) a hrac ji o kousek posune/potvrdi jinam.
    startRot = snapRotToRightAngle(startRot);
    var snappedStart = snapToGridCenter(floorById(activeFloorId), startX, startZ, fp[0], fp[1]);
    startX = snappedStart.x; startZ = snappedStart.z;
  }
  placing = { item:item, ghost:ghost, x:startX, z:startZ, rot:startRot, w:fw, d:fd, valid:false, movingIndex:-1, roomSlotId:startRoomSlotId };
  updateGhostTransform();
  showPlaceBanner(item);
  setShopInteractable(false);
}
// Volné pokládání (bod 4 zadání) — žádný snap na mřížku, stavba jde
// umístit přesně tam, kam ukazuje prst/kurzor, a před potvrzením otočit
// (viz rotatePlacing / tlačítko #placeRotate).
function updateGhostTransform(){
  if (!placing) return;
  placing.ghost.position.set(placing.x, 0, placing.z);
  placing.ghost.rotation.y = placing.rot;
  placing.valid = spotFree(activeFloorId, placing.x, placing.z, placing.rot, placing.w, placing.d, placing.movingIndex, itemCollisionScale(placing.item), itemOnPath(placing.item));
  setGhostValidity(placing.ghost, placing.valid);
}
function moveGhostToPointer(clientX, clientY){
  if (!placing) return;
  var pt = raycastGround(clientX, clientY);
  if (!pt) return;
  var floor = floorById(activeFloorId);
  var fx = floorHalfExtents(floor);
  var px = pt.x, pz = pt.z;
  // v15 (bod 4 zadání) — místnostní stavby (viz isRoomItem) se netáhnou
  // spojitě ani po mřížce — vždy "přeskočí" na nejbližší VOLNÝ
  // předpřipravený slot k místu, kam hráč táhne, se zamčenou rotací
  // danou tou místností.
  if (isRoomItem(placing.item)){
    var slot = nearestFreeRoomSlot(activeFloorId, px, pz, placing.movingIndex);
    if (slot){
      placing.x = slot.x; placing.z = slot.z; placing.rot = slot.rot; placing.roomSlotId = slot.id;
      placing.w = slot.w; placing.d = slot.d;
      updateGhostTransform();
    }
    return;
  }
  // v12 (bod 2 zadani) — komercni/servisni moduly se chytaji na mrizku
  // (viz isSlotItem/snapToGridCenter), dekorace (lavicky, cedule,
  // vlajky, stromy...) zustavaji volne spojite jako drive (bod 4 zadani).
  if (isSlotItem(placing.item)){
    var fp = placing.item.footprint || [1,1];
    var snapped = snapToGridCenter(floor, px, pz, fp[0], fp[1]);
    px = snapped.x; pz = snapped.z;
  }
  placing.x = Math.max(-fx.hw+0.02, Math.min(fx.hw-0.02, px));
  placing.z = Math.max(-fx.hd+0.02, Math.min(fx.hd-0.02, pz));
  updateGhostTransform();
}
function rotatePlacing(deltaRad){
  if (!placing) return;
  if (isRoomItem(placing.item)) return; // v15 — rotaci místnostní stavby dává slot, neotáčí se ručně
  placing.rot += deltaRad;
  if (isSlotItem(placing.item)) placing.rot = snapRotToRightAngle(placing.rot); // v12 bod 2 — uhledne "zalivy" po 90 stupnich
  updateGhostTransform();
}
function confirmPlacement(){
  if (!placing || !placing.valid) return;
  var item = placing.item;
  if (placing.movingIndex >= 0){
    // Nástroj přesunu (bod 5 zadání) — zdarma, okamžitě, beze stavební plachty.
    var mvPl = getPlacement(activeFloorId, placing.movingIndex);
    if (mvPl){
      mvPl.x = placing.x; mvPl.z = placing.z; mvPl.rot = placing.rot;
      if (isRoomItem(item)) mvPl.roomSlotId = placing.roomSlotId || null; // v15 — přesun mezi místnostními sloty
    }
    buildingsGroup.remove(placing.ghost); disposeObject3D(placing.ghost);
    placing = null;
    hidePlaceBanner();
    setShopInteractable(true);
    setMoveToolActive(false);
    rebuildBuildings();
    if (isRoomItem(item)) rebuildGround(); // v16 — starý slot se ukáže zavřený, nový obsazený, ihned po přesunu
    saveState();
    renderHud();
    return;
  }
  var cost = itemCost(item);
  if (!canAffordCost(cost)) return;
  if (!chargeAndOwn(item)) return;
  placeBuilding(item, activeFloorId, placing.x, placing.z, placing.rot, placing.roomSlotId);
  buildingsGroup.remove(placing.ghost); disposeObject3D(placing.ghost);
  placing = null;
  hidePlaceBanner();
  setShopInteractable(true);
  rebuildBuildings();
  var justBuiltGroup = placedGroups[placedGroups.length-1]; // v23 (bod 4 zadání) — nově postavené vyskočí "pop-in"
  if (justBuiltGroup) popInGroup(justBuiltGroup, 380);
  AudioSys.playSfx('build'); hapticBridge('medium');
  if (isRoomItem(item)) rebuildGround(); // v16 — slot ihned přestane vypadat "zavřeně" (viz buildRoomSlotsGroup)
  saveState();
  renderShop(); renderHud(); renderStats();
  if (tutorial.active) tutorialSignal('placed:' + item.id); // v10 — interaktivní tutoriál čeká na reálné umístění
}
function cancelPlacement(){
  if (!placing) return;
  var wasMoving = placing.movingIndex >= 0;
  buildingsGroup.remove(placing.ghost); disposeObject3D(placing.ghost);
  placing = null;
  hidePlaceBanner();
  setShopInteractable(true);
  if (wasMoving){ setMoveToolActive(false); rebuildBuildings(); }
}

/* --------------------------------------------------------------------
   16b) NÁSTROJ PŘESUNU (lopatička, bod 5 zadání) — zdarma a okamžitě
   přemístí už postavenou věc. Znovu použije stejný freeform ghost-flow
   jako nová koupě, jen si pamatuje movingIndex místo účtování peněz a
   nikdy nenasazuje stavební plachtu (viz confirmPlacement výš).
   -------------------------------------------------------------------- */
var moveToolActive = false;
function setMoveToolActive(on){
  moveToolActive = !!on;
  var btn = document.getElementById('moveToolBtn');
  if (btn) btn.classList.toggle('active', moveToolActive);
}
function toggleMoveTool(){
  if (placing) cancelPlacement();
  if (pathToolActive) setPathToolActive(false);
  if (eraseToolActive) setEraseToolActive(false);
  setMoveToolActive(!moveToolActive);
}
function startMovePlacement(floorId, idx){
  var pl = getPlacement(floorId, idx);
  if (!pl) return;
  var item = itemById(pl.itemId);
  if (!item || !item.model) return;
  if (placing) cancelPlacement();
  if (floorId !== activeFloorId) switchFloor(floorId);
  closeObjectPanel();
  var fp = item.footprint || [1,1];
  var ghost = makeGhost(item);
  buildingsGroup.add(ghost);
  if (placedGroups[idx]) placedGroups[idx].visible = false;
  // v15 — bez tohle by přesun místnostní stavby (lopatička), kterou
  // hráč potvrdí BEZ přetažení (žádné moveGhostToPointer volání), smazal
  // její roomSlotId (viz confirmPlacement -> placing.roomSlotId || null)
  // a uvolnil by tak její vlastní slot pro další stavbu i přesto, že se
  // nikam nehnula.
  placing = { item:item, ghost:ghost, x:pl.x, z:pl.z, rot:pl.rot||0, w:fp[0]*TILE, d:fp[1]*TILE, valid:true, movingIndex:idx, roomSlotId: pl.roomSlotId || null };
  updateGhostTransform();
  showPlaceBanner(item);
  setShopInteractable(false);
}

/* --------------------------------------------------------------------
   17) POINTER / DOTYKOVÉ OVLÁDÁNÍ (pan, pinch-zoom, placement)
   -------------------------------------------------------------------- */

var pointers = new Map();
var dragMode = null; // 'pan' | 'ghost' | 'pinch'
var panStartPt = null;
var pinchStart = null;
var tapStartPt = null, tapStartTime = 0, tapMoved = false;
var TAP_MOVE_THRESHOLD = 9, TAP_MAX_MS = 420;
var UI_SELECTOR = '#hudTop,#hudBottom,#shopPanel,#statsPanel,#floorPanel,#objectPanel,#slotMenuPanel,#placeBanner,.overlay,#levelBar,#floorSwitcher,#debtBanner';

function dist2(a,b){ return Math.hypot(a.x-b.x, a.y-b.y); }
function midpoint(a,b){ return { x:(a.x+b.x)/2, y:(a.y+b.y)/2 }; }

function onPointerDown(e){
  if (e.target.closest && e.target.closest(UI_SELECTOR)) return;
  try{ canvas.setPointerCapture(e.pointerId); }catch(err){}
  pointers.set(e.pointerId, { x:e.clientX, y:e.clientY });
  if (pointers.size === 1){
    if (pathToolActive){
      dragMode = 'path';
      var pt0 = raycastGround(e.clientX, e.clientY);
      if (pt0) addPathPoint(pt0.x, pt0.z);
    } else if (eraseToolActive){
      dragMode = 'erase';
      var pte0 = raycastGround(e.clientX, e.clientY);
      if (pte0) eraseAtPoint(pte0.x, pte0.z);
    } else if (placing){ dragMode = 'ghost'; moveGhostToPointer(e.clientX, e.clientY); }
    else {
      dragMode = 'pan'; panStartPt = { x:e.clientX, y:e.clientY };
      tapStartPt = { x:e.clientX, y:e.clientY }; tapStartTime = Date.now(); tapMoved = false;
    }
  } else if (pointers.size === 2){
    dragMode = 'pinch';
    var pts = Array.from(pointers.values());
    // v21 (bod 4 zadání) — gesto dvěma prsty teď umí kromě zoomu
    // (vzdálenost prstů) i OTOČIT kameru (úhel mezi prsty) — přirozené
    // "twist" gesto stejné jako v mapových aplikacích.
    camYawAnim = null; // ruční gesto přebírá kontrolu, přeruší rozjetou animaci tlačítka
    pinchStart = { dist: dist2(pts[0],pts[1]), zoom: camZoom, angle: Math.atan2(pts[1].y-pts[0].y, pts[1].x-pts[0].x), yaw: camYaw };
  }
}
function onPointerMove(e){
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x:e.clientX, y:e.clientY });
  if (dragMode === 'pan' && pointers.size === 1 && panStartPt){
    if (tapStartPt && !tapMoved){
      var td = Math.hypot(e.clientX-tapStartPt.x, e.clientY-tapStartPt.y);
      if (td > TAP_MOVE_THRESHOLD) tapMoved = true;
    }
    var dx = e.clientX - panStartPt.x, dy = e.clientY - panStartPt.y;
    panCamera(dx, dy);
    panStartPt.x = e.clientX; panStartPt.y = e.clientY;
  } else if (dragMode === 'ghost' && pointers.size === 1){
    moveGhostToPointer(e.clientX, e.clientY);
  } else if (dragMode === 'path' && pointers.size === 1){
    var ptm = raycastGround(e.clientX, e.clientY);
    if (ptm) addPathPoint(ptm.x, ptm.z);
  } else if (dragMode === 'erase' && pointers.size === 1){
    var pteM = raycastGround(e.clientX, e.clientY);
    if (pteM) eraseAtPoint(pteM.x, pteM.z);
  } else if (dragMode === 'pinch' && pointers.size === 2 && pinchStart){
    var pts2 = Array.from(pointers.values());
    var d = Math.max(1, dist2(pts2[0], pts2[1]));
    var newZoom = pinchStart.zoom * (pinchStart.dist / d);
    camZoom = Math.max(CAM_ZOOM_MIN, Math.min(CAM_ZOOM_MAX, newZoom));
    // v21 (bod 4 zadání) — úhel mezi prsty vůči úhlu při dotknutí -> přímé
    // otočení kamery (camYaw), žádné snapování, plynule podle gesta.
    var angleNow = Math.atan2(pts2[1].y-pts2[0].y, pts2[1].x-pts2[0].x);
    camYaw = pinchStart.yaw + (angleNow - pinchStart.angle);
    updateCameraProjection();
  }
}
function onPointerUp(e){
  var wasGhost = dragMode === 'ghost' && pointers.has(e.pointerId);
  var wasPath = dragMode === 'path' && pointers.has(e.pointerId);
  var wasErase = dragMode === 'erase' && pointers.has(e.pointerId);
  var wasTap = dragMode === 'pan' && pointers.has(e.pointerId) && tapStartPt && !tapMoved && (Date.now()-tapStartTime) < TAP_MAX_MS;
  var tapX = e.clientX, tapY = e.clientY;
  if (pointers.has(e.pointerId)) pointers.delete(e.pointerId);
  if (wasGhost && pointers.size === 0){
    confirmPlacement();
    dragMode = null;
  } else if (wasPath && pointers.size === 0){
    finishDrawingPath();
    dragMode = null;
  } else if (wasErase && pointers.size === 0){
    saveState(); // v8 (bod 1 zadání) — jeden save po celém tahu gumou, ne po každém bodě
    dragMode = null;
  } else if (wasTap && pointers.size === 0){
    dragMode = null; panStartPt = null; pinchStart = null; tapStartPt = null;
    handleStageTap(tapX, tapY);
  } else if (pointers.size === 0){
    dragMode = null; panStartPt = null; pinchStart = null;
  } else if (pointers.size === 1){
    dragMode = pathToolActive ? 'path' : (eraseToolActive ? 'erase' : (placing ? 'ghost' : 'pan'));
    var remaining = Array.from(pointers.values())[0];
    panStartPt = { x:remaining.x, y:remaining.y };
  }
}
function onWheel(e){
  e.preventDefault();
  var factor = Math.exp(e.deltaY * 0.0012);
  camZoom = Math.max(CAM_ZOOM_MIN, Math.min(CAM_ZOOM_MAX, camZoom * factor));
  updateCameraProjection();
}

canvas.addEventListener('pointerdown', onPointerDown, { passive:true });
window.addEventListener('pointermove', onPointerMove, { passive:true });
window.addEventListener('pointerup', onPointerUp, { passive:true });
window.addEventListener('pointercancel', onPointerUp, { passive:true });
canvas.addEventListener('wheel', onWheel, { passive:false });

/* --------------------------------------------------------------------
   18) AUTO-BUILD
   -------------------------------------------------------------------- */

function autoBuildTick(){
  // v37 — auto-build fully disabled per user request (caused lag / unresponsive UI).
  // Left as a no-op stub so the existing timer call site in the main loop stays cheap
  // and harmless without needing to touch loop wiring.
  return;
}

/* --------------------------------------------------------------------
   19) UI RENDER — HUD, OBCHOD, PATRA, STATISTIKY
   -------------------------------------------------------------------- */

function fmtMoney(v){
  var neg = v < 0;
  var av = Math.abs(Math.round(v));
  var s = av.toLocaleString('cs-CZ');
  return (neg? '-':'') + s + ' €';
}
function fmtNum(v){ return Math.round(v).toLocaleString('cs-CZ'); }

function renderHud(){
  var moneyEl = document.getElementById('moneyVal');
  var pillMoney = document.getElementById('pillMoney');
  moneyEl.textContent = fmtMoney(state.money);
  pillMoney.classList.toggle('negative', state.money < 0);
  document.getElementById('incomeVal').textContent = fmtNum(derived.incomePerHour) + ' €/h';
  document.getElementById('capacityVal').textContent = fmtNum(derived.capacity);
  document.getElementById('securityVal').textContent = Math.round(derived.security) + '%';
  document.getElementById('satisfactionVal').textContent = Math.round(state.satisfaction) + '%';

  var need = xpToNext(state.level);
  var pct = Math.max(0, Math.min(100, (state.xp/need)*100));
  document.getElementById('xpFill').style.width = pct + '%';
  document.getElementById('levelBadge').textContent = state.level;
  document.getElementById('levelName').textContent = levelTitle(state.level);

  // Časově omezená záchranná nabídka (viz debtChallengeTick) — samotné
  // zobrazení/skrytí banneru řeší renderDebtBanner(), voláno z tick smyčky.

  document.getElementById('autoBuildBtn').classList.toggle('active', !!state.autoBuild);
  document.getElementById('autoBuildSwitch').classList.toggle('on', !!state.autoBuild);
}

var activeCat = 'tribuny';
var shopSearchQuery = '';
function stripDiacritics(s){
  return (s||'').normalize ? s.normalize('NFD').replace(/[̀-ͯ]/g,'') : s;
}
function normalizeSearch(s){ return stripDiacritics((s||'').toLowerCase()); }

function renderCatTabs(){
  var wrap = document.getElementById('catTabs');
  wrap.innerHTML = '';
  for (var i=0;i<CATS.length;i++){
    var c = CATS[i];
    var el = document.createElement('div');
    el.className = 'catTab' + (c.id===activeCat && !shopSearchQuery ? ' active':'');
    el.setAttribute('data-cat', c.id); // v10 — cíl pro interaktivní tutoriál (zvýraznění kategorie)
    el.innerHTML = svgIcon(c.svgIcon, 14) + '<span>' + c.name + '</span>';
    el.onclick = (function(id){ return function(){
      activeCat = id; shopSearchQuery = '';
      var input = document.getElementById('shopSearchInput'); if (input) input.value = '';
      renderCatTabs(); renderShop();
      if (tutorial.active) tutorialSignal('cat:' + id);
    }; })(c.id);
    wrap.appendChild(el);
  }
}

function shopButtonLabel(item, locked, maxed, cost){
  if (locked){
    if (item.floor && !floorUnlocked(item.floor)) return floorById(item.floor).name;
    if (item.requires && !(state.purchases[item.requires] > 0)) return 'Vyžaduje';
    return 'Lvl ' + item.minLevel;
  }
  if (maxed) return 'Max';
  return null;
}

function renderShop(){
  var list = document.getElementById('shopList');
  list.innerHTML = '';
  var q = normalizeSearch(shopSearchQuery);
  var searching = q.length > 0;
  var items = searching
    ? SHOP_ITEMS.filter(function(it){ return normalizeSearch(it.name).indexOf(q) !== -1; })
    : SHOP_ITEMS.filter(function(it){ return it.cat === activeCat; });

  if (searching && !items.length){
    var empty = document.createElement('div');
    empty.className = 'shopEmpty';
    empty.innerHTML = svgIcon('search', 22) + '<div>Nic nenalezeno pro "' + shopSearchQuery + '"</div>';
    list.appendChild(empty);
    return;
  }

  for (var i=0;i<items.length;i++){
    var item = items[i];
    var locked = itemLocked(item);
    var maxed = itemMaxed(item);
    var owned = itemOwned(item);
    var cost = itemCost(item);

    var row = document.createElement('div');
    row.className = 'shopItem' + (locked? ' locked':'');
    row.setAttribute('data-shop-item', item.id); // v10 — cíl pro interaktivní tutoriál

    var icon = document.createElement('div');
    icon.className = 'shopIcon';
    icon.innerHTML = svgIcon(catById(item.cat).svgIcon, 19);
    row.appendChild(icon);

    var info = document.createElement('div');
    info.className = 'shopInfo';
    var nameEl = document.createElement('div');
    nameEl.className = 'shopName';
    nameEl.textContent = item.name + (item.max===1 ? '' : (owned>0 ? '  •  ' + owned + 'x' : ''));
    var descEl = document.createElement('div');
    descEl.className = 'shopDesc';
    if (locked){
      descEl.textContent = (item.floor && !floorUnlocked(item.floor)) ? ('Vyžaduje patro: ' + floorById(item.floor).name)
        : (item.requires && !(state.purchases[item.requires] > 0)) ? ('Vyžaduje: ' + (itemById(item.requires) ? itemById(item.requires).name : ''))
        : ('Odemyká se na levelu ' + item.minLevel);
    } else {
      descEl.textContent = item.desc;
    }
    var effEl = document.createElement('div');
    effEl.className = 'shopEffects';
    var effParts = [];
    var eff = item.effects || {};
    if (eff.income) effParts.push('+' + eff.income + ' €/h');
    if (eff.capacity) effParts.push('+' + eff.capacity + ' kapacita');
    if (eff.security) effParts.push('+' + eff.security + ' bezpečnost');
    if (eff.satisfaction) effParts.push('+' + eff.satisfaction + ' spokojenost');
    if (eff.energySave) effParts.push('-' + eff.energySave + ' €/h energie');
    if (item.wcServes) effParts.push('obslouží ~' + item.wcServes + ' diváků');
    effEl.textContent = effParts.join('  ·  ');
    info.appendChild(nameEl); info.appendChild(descEl); info.appendChild(effEl);
    if (searching){
      var catTag = document.createElement('div');
      catTag.className = 'shopCatTag';
      catTag.textContent = catById(item.cat).name;
      info.appendChild(catTag);
    }
    row.appendChild(info);

    var btn = document.createElement('button');
    btn.className = 'shopBuy';
    var lockLabel = shopButtonLabel(item, locked, maxed, cost);
    if (lockLabel){
      btn.classList.add('disabled');
      btn.textContent = lockLabel;
    } else {
      var afford = state.money >= cost;
      var creditOk = !afford && (state.money - cost) >= -debtLimit(state.level);
      if (!afford && !creditOk){
        btn.classList.add('disabled');
        btn.innerHTML = fmtMoney(cost) + '<span class="req">chybí ' + fmtMoney(cost - state.money) + '</span>';
      } else {
        if (creditOk) btn.classList.add('credit');
        btn.innerHTML = fmtMoney(cost) + (creditOk ? '<span class="req">na dluh</span>' : (item.noPlacement ? '' : '<span class="req">umístit</span>'));
        btn.onclick = (function(it){ return function(){
          if (it.noPlacement){
            if (chargeAndOwn(it)){
              renderShop(); renderHud(); renderStats();
              if (tutorial.active) tutorialSignal('bought:' + it.id); // v10
              if (it.cat === 'podlahy'){ state.floorMaterial = state.floorMaterial || {}; state.floorMaterial[activeFloorId] = it.id; saveState(); rebuildGround(); }
              if (it.id === 'pathStone') currentPathSurface = 'stone';
              if (it.id === 'pathAsphalt') currentPathSurface = 'asphalt';
              // v6 (bod 3 zadání) — rozšíření pozemku mění gridW/gridD hned,
              // ať parkoviště/silnice/les i mřížka pro pokládání reagují
              // okamžitě, ne až po dalším přepnutí patra.
              if (it.id === 'plotExpansion'){ applyPlotExpansion(); rebuildGround(); rebuildBuildings(); }
              // v6 (bod 5 zadání) — nově najatý personál se má hned objevit
              // na svém postu, ne až při dalším rebuildBuildings().
              if (it.cat === 'personal') buildStaffFigures();
            }
          } else {
            setTab('home');
            startPlacement(it);
            if (tutorial.active) tutorialSignal('buy:' + it.id); // v10
          }
        }; })(item);
      }
    }
    row.appendChild(btn);
    list.appendChild(row);
  }
}

function renderFloorSwitcher(){
  var wrap = document.getElementById('floorSwitcher');
  wrap.innerHTML = '';
  // Dokud hráč nemá odemčené žádné další patro kromě přízemí, přepínání
  // pater ho zbytečně nezatěžuje — celý ovládací prvek se nezobrazuje.
  // Objeví se až po první koupi rozšíření v panelu "Patra".
  if (!state || state.unlockedFloors.length <= 1) return;
  for (var i=0;i<FLOORS.length;i++){
    var f = FLOORS[i];
    var unlocked = floorUnlocked(f.id);
    if (!unlocked) continue;
    var el = document.createElement('div');
    el.className = 'floorBtn' + (f.id===activeFloorId?' active':'') + (f.exterior?' exteriorBtn':'');
    el.innerHTML = '<span class="fic">' + svgIcon(f.svgIcon, 12) + '</span>' + f.name;
    el.onclick = (function(fid){ return function(){ switchFloor(fid); }; })(f.id);
    wrap.appendChild(el);
  }
}

function renderFloorPanel(){
  var list = document.getElementById('floorList');
  list.innerHTML = '';
  for (var i=0;i<FLOORS.length;i++){
    var f = FLOORS[i];
    var unlocked = floorUnlocked(f.id);
    var card = document.createElement('div');
    card.className = 'floorCard';
    var nameRow = document.createElement('div');
    nameRow.className = 'fName';
    nameRow.innerHTML = svgIcon(f.svgIcon, 16) + '<span>' + f.name + '</span>';
    var desc = document.createElement('div');
    desc.className = 'fDesc';
    if (f.auto){
      desc.textContent = unlocked
        ? ('Odemčeno automaticky · plocha ' + f.gridW + '×' + f.gridD + ' políček')
        : ('Stadion se uzavře do velkoarény a exteriér se odemkne zdarma na levelu ' + f.unlockLevel + '.');
    } else {
      desc.textContent = unlocked
        ? ('Odemčeno · plocha ' + f.gridW + '×' + f.gridD + ' políček')
        : ('Odemkne se na levelu ' + f.unlockLevel + ' za ' + fmtMoney(f.unlockCost) + '.');
    }
    var btn = document.createElement('button');
    btn.className = 'fBtn';
    if (unlocked){
      btn.classList.add('active');
      btn.innerHTML = (f.id===activeFloorId) ? (svgIcon('check',13) + '<span>Aktivní patro</span>') : 'Přepnout sem';
      btn.onclick = (function(fid){ return function(){ switchFloor(fid); setTab('home'); }; })(f.id);
    } else if (f.auto){
      btn.classList.add('disabled');
      btn.textContent = 'Vyžaduje level ' + f.unlockLevel;
    } else if (state.level < f.unlockLevel){
      btn.classList.add('disabled');
      btn.textContent = 'Vyžaduje level ' + f.unlockLevel;
    } else if (!canAffordCost(f.unlockCost)){
      btn.classList.add('disabled');
      btn.textContent = 'Odemknout za ' + fmtMoney(f.unlockCost);
    } else {
      btn.textContent = 'Odemknout za ' + fmtMoney(f.unlockCost);
      btn.onclick = (function(fid){ return function(){ if (unlockFloor(fid)){ renderFloorPanel(); renderFloorSwitcher(); renderHud(); } }; })(f.id);
    }
    card.appendChild(nameRow); card.appendChild(desc); card.appendChild(btn);
    list.appendChild(card);
  }
}

function renderStats(){
  var list = document.getElementById('statsList');
  var rows = [
    { ic:'trend', label:'Příjem za hodinu', val: fmtNum(derived.incomePerHour) + ' €/h', cls:'accent' },
    // v21 (bod 2 zadání) — provozní náklady na energii, viditelně odečtené
    // od zisku, ať je jasné, že solární panely/LED/baterie reálně šetří.
    { ic:'sun', label:'Provozní náklady (energie)', val: '-' + fmtNum(derived.energyCostPerHour) + ' €/h', cls: derived.energyCostPerHour>0 ? 'danger':'accent' },
    { ic:'money', label:'Aktuální zůstatek', val: fmtMoney(state.money), cls: state.money<0 ? 'danger':'gold' },
    { ic:'ticket', label:'Kapacita stadionu', val: fmtNum(derived.capacity) + ' míst', cls:'' },
    { ic:'shield', label:'Bezpečnost', val: Math.round(derived.security) + ' %', cls: derived.security>=60?'accent':(derived.security<25?'danger':'') },
    { ic:'smile', label:'Spokojenost fanoušků', val: Math.round(state.satisfaction) + ' %', cls: state.satisfaction>=60?'accent':(state.satisfaction<30?'danger':'') },
    { ic:'bank', label:'Hodnota klubu', val: fmtNum(derived.clubValue) + ' €', cls:'gold' },
    { ic:'people', label:'Celková návštěvnost', val: fmtNum(state.attendanceTotal) + ' diváků', cls:'' },
    { ic:'building', label:'Postavených vylepšení', val: fmtNum(state.buildingsBuilt), cls:'' },
    { ic:'stadium', label:'Odemčená patra', val: state.unlockedFloors.length + ' / ' + FLOORS.length, cls:'' },
    { ic:'coins', label:'Celkem vyděláno', val: fmtNum(state.totalEarned) + ' €', cls:'' },
    { ic:'star', label:'Level', val: state.level + ' — ' + levelTitle(state.level), cls:'' }
  ];
  list.innerHTML = '';
  for (var i=0;i<rows.length;i++){
    var r = rows[i];
    var el = document.createElement('div');
    el.className = 'statRow';
    el.innerHTML = '<div class="statLabel"><span class="ic">'+svgIcon(r.ic,16)+'</span>'+r.label+'</div><div class="statVal '+r.cls+'">'+r.val+'</div>';
    list.appendChild(el);
  }
}

function renderAll(){ renderHud(); renderShop(); renderStats(); renderFloorPanel(); }
function rebuildFloorUI(){ renderFloorSwitcher(); renderFloorPanel(); }

/* --------------------------------------------------------------------
   14d) STADIUM PASS — časová osa odměn za level (bod 3 zadání). Otevírá
   se kliknutím na #levelBarInner v HUD; není součástí spodních 4 tabů,
   proto má vlastní open/close pár jako #objectPanel, ale sdílí stejný
   slide-up vzhled/CSS jako shop/stats/floors panel (viz stadium_tycoon.html).
   -------------------------------------------------------------------- */
function openPassPanel(){
  setTab('home'); // zavře shop/stats/floors, ať se bottom-sheet panely nepřekrývají
  document.getElementById('passPanel').classList.add('open');
  renderPassPanel();
}
function closePassPanel(){
  var panel = document.getElementById('passPanel');
  if (panel) panel.classList.remove('open');
}
function renderPassPanel(){
  var list = document.getElementById('passList');
  if (!list) return;
  list.innerHTML = '';
  var curLevel = state.level;
  var topLevel = Math.max(STADIUM_PASS_HORIZON, curLevel + 6);
  for (var lvl=1; lvl<=topLevel; lvl++){
    var info = levelRewardInfo(lvl);
    var reached = curLevel >= lvl;
    var isCurrent = curLevel === lvl;
    var row = document.createElement('div');
    row.className = 'passRow' + (reached?' reached':'') + (isCurrent?' current':'');
    var dot = document.createElement('div');
    dot.className = 'passDot';
    dot.innerHTML = reached ? svgIcon('check', 12) : String(lvl);
    row.appendChild(dot);
    var body = document.createElement('div');
    body.className = 'passBody';
    var head = document.createElement('div');
    head.className = 'passHead';
    head.innerHTML = '<span class="passLvl">Level ' + lvl + '</span><span class="passTitle">' + levelTitle(lvl) + '</span>';
    body.appendChild(head);
    var reward = document.createElement('div');
    reward.className = 'passReward';
    reward.innerHTML = svgIcon('money', 13) + '<span>+' + fmtMoney(info.money) + '</span>';
    body.appendChild(reward);
    if (info.unlocks.length){
      var unl = document.createElement('div');
      unl.className = 'passUnlocks';
      unl.textContent = info.unlocks.join(' · ');
      body.appendChild(unl);
    }
    var status = document.createElement('div');
    status.className = 'passStatus';
    status.textContent = reached ? 'Získáno' : ('Zbývá ' + (lvl - curLevel) + ' ' + (lvl-curLevel===1?'level':'levely'));
    body.appendChild(status);
    row.appendChild(body);
    list.appendChild(row);
  }
}
document.getElementById('levelBarInner').onclick = openPassPanel;
document.getElementById('closePass').onclick = closePassPanel;

/* --------------------------------------------------------------------
   14g) SPRÁVA PERSONÁLU (bod 3 zadání) — ikonka v horní liště
   (#staffMgmtBtn) otevírá přehled všech najatých rolí s hodinovým platem,
   pozicí a možností plat navýšit (viz setStaffWageLevel/staffCounts výš).
   Sdílí stejný slide-up vzhled/CSS jako shop/stats/floors/pass panel.
   -------------------------------------------------------------------- */
function openStaffPanel(){
  setTab('home');
  document.getElementById('staffPanel').classList.add('open');
  renderStaffPanel();
}
// v8 (bod 5 zadání) — "Unhire/Propustit" a "Locate/Lokalizovat" u každého
// zaměstnance. Propustit sníží skutečný najatý počet dané role o 1 (na
// paměti nemá dopad na plat/úroveň té role); Lokalizovat najde přesně tu
// figurku (viz fig.userData.staffIndex výš) a na pár vteřin ji výrazně
// podsvítí přímo na mapě (viz locateHighlights/updateLocateHighlights).
function unhireStaff(role){
  var key = STAFF_ROLE_PURCHASE_KEY[role];
  if (!key) return;
  var cur = (state.purchases && state.purchases[key]) || 0;
  if (cur <= 0) return;
  state.purchases[key] = cur - 1;
  recompute();
  saveState();
  rebuildBuildings();
  renderStaffPanel();
  renderHud();
}
var locateHighlights = [];
function locateStaff(role, index){
  function doHighlight(){
    if (!staffGroup) return false;
    var target = null;
    for (var i=0;i<staffGroup.children.length;i++){
      var f = staffGroup.children[i];
      if (f.userData.staffRole === role && f.userData.staffIndex === index){ target = f; break; }
    }
    if (!target) return false;
    var ringGeo = new THREE.RingGeometry(0.001, 0.34, 20);
    var ringMat = new THREE.MeshBasicMaterial({ color:0x39ff8c, transparent:true, opacity:0.9, side:THREE.DoubleSide, depthTest:false });
    var ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI/2;
    ring.position.set(target.position.x, 0.04, target.position.z);
    ring.renderOrder = 999;
    buildingsGroup.add(ring);
    // Vlastní (necachovaná) MeshBasicMaterial s depthTest:false — sdílená
    // mat() cache v box() helperu depthTest vůbec nezná/nepředává, takže by
    // paprsek zůstal schovaný za bližší budovou. Tady chceme, aby "výrazně
    // podsvítil" i skrz stavby, proto mesh stavíme ručně stejně jako ring výš.
    var beamGeo = new THREE.BoxGeometry(0.05, 1.6, 0.05);
    var beamMat = new THREE.MeshBasicMaterial({ color:0x39ff8c, transparent:true, opacity:0.85, depthTest:false });
    var beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(target.position.x, 0.8, target.position.z);
    beam.renderOrder = 999;
    buildingsGroup.add(beam);
    locateHighlights.push({ ring:ring, beam:beam, life:2600, total:2600, target:target });
    return true;
  }
  // switchFloor() volá rebuildBuildings() synchronně (viz definice výš),
  // takže staffGroup je hned po přepnutí patra aktuální — není potřeba
  // žádný setTimeout/čekání.
  if (activeFloorId !== 0) switchFloor(0);
  doHighlight();
  closeStaffPanel();
}
function updateLocateHighlights(dtMs){
  for (var i=locateHighlights.length-1;i>=0;i--){
    var h = locateHighlights[i];
    h.life -= dtMs;
    var t = Math.max(0, h.life/h.total);
    // pulzující kruh + paprsek, ať je najatý na první pohled vidět i
    // v přeplněném stadionu.
    var pulse = 1 + Math.sin((h.total-h.life)*0.012)*0.12;
    h.ring.scale.setScalar(pulse);
    h.ring.material.opacity = 0.5 + 0.5*t;
    h.beam.material.opacity = (0.5 + 0.5*t) * 0.85;
    if (h.target && h.target.parent){
      h.ring.position.set(h.target.position.x, 0.04, h.target.position.z);
      h.beam.position.set(h.target.position.x, 0.8, h.target.position.z);
    }
    if (h.life <= 0){
      // ring/beam mají vlastní (necachovanou) materiál instanci — na
      // rozdíl od box()/cyl() přes mat()-cache je bezpečné ji tady rovnou
      // zahodit (disposeObject3D by materiály z principu nechávala být,
      // protože jinde ve hře jsou skoro vždy sdílené).
      buildingsGroup.remove(h.ring); disposeObject3D(h.ring); h.ring.material.dispose();
      buildingsGroup.remove(h.beam); disposeObject3D(h.beam); h.beam.material.dispose();
      locateHighlights.splice(i,1);
    }
  }
}
function closeStaffPanel(){
  var panel = document.getElementById('staffPanel');
  if (panel) panel.classList.remove('open');
}
function renderStaffPanel(){
  var list = document.getElementById('staffList');
  if (!list) return;
  list.innerHTML = '';
  var roles = ['security','service','clean'];
  var anyHired = false;
  for (var ri=0; ri<roles.length; ri++){
    (function(role){
      var headcount = staffHeadcount(role);
      if (headcount > 0) anyHired = true;
      var lvl = staffWageLevel(role);
      var wage = staffHourlyWage(role);
      var eff = staffWageEfficiency(role);
      var row = document.createElement('div');
      row.className = 'staffRow' + (headcount<=0 ? ' staffRowEmpty' : '');
      var top = document.createElement('div');
      top.className = 'staffRowTop';
      var badge = lvl>0 ? ('<div class="staffRowBadge">+' + Math.round((eff-1)*100) + ' % rychlost</div>') : '';
      top.innerHTML = '<span class="ic">' + svgIcon('people',16) + '</span>' +
        '<div class="staffRowInfo"><b>' + STAFF_ROLE_LABELS[role] + '</b><span>' +
        (headcount>0 ? (headcount + '× najato') : 'Nikdo zatím najat (koupit v Obchodu → Personál)') + '</span></div>' + badge;
      row.appendChild(top);
      var wageRow = document.createElement('div');
      wageRow.className = 'staffWageRow';
      var minus = document.createElement('div');
      minus.className = 'staffWageBtn' + ((lvl<=0||headcount<=0) ? ' disabled' : '');
      minus.textContent = '−';
      minus.onclick = function(){ if (headcount>0 && lvl>0) setStaffWageLevel(role, lvl-1); };
      var val = document.createElement('div');
      val.className = 'staffWageVal';
      val.innerHTML = Math.round(wage) + ' €/h<small>' + (lvl>0 ? ('úroveň ' + lvl + ' / ' + STAFF_WAGE_MAX_LEVEL) : 'základní plat') + '</small>';
      var plus = document.createElement('div');
      plus.className = 'staffWageBtn' + ((lvl>=STAFF_WAGE_MAX_LEVEL||headcount<=0) ? ' disabled' : '');
      plus.textContent = '+';
      plus.onclick = function(){ if (headcount>0 && lvl<STAFF_WAGE_MAX_LEVEL) setStaffWageLevel(role, lvl+1); };
      wageRow.appendChild(minus); wageRow.appendChild(val); wageRow.appendChild(plus);
      row.appendChild(wageRow);
      // v8 (bod 5 zadání) — jmenovitý seznam najatých kusů dané role, každý
      // se svým "Lokalizovat" (podsvítí figurku na mapě) a "Propustit"
      // (sníží najatý počet o 1) tlačítkem.
      if (headcount > 0){
        var empList = document.createElement('div');
        empList.className = 'staffEmpList';
        for (var e=0; e<headcount; e++){
          (function(empIdx){
            var erow = document.createElement('div');
            erow.className = 'staffEmpRow';
            var elabel = document.createElement('div');
            elabel.className = 'staffEmpLabel';
            elabel.textContent = STAFF_ROLE_LABELS[role] + ' #' + (empIdx+1);
            erow.appendChild(elabel);
            var locBtn = document.createElement('div');
            locBtn.className = 'staffEmpBtn staffEmpBtnLocate';
            locBtn.innerHTML = svgIcon('locate', 13) + '<span>Lokalizovat</span>';
            locBtn.onclick = function(){ locateStaff(role, empIdx); };
            erow.appendChild(locBtn);
            var unhBtn = document.createElement('div');
            unhBtn.className = 'staffEmpBtn staffEmpBtnUnhire';
            unhBtn.innerHTML = svgIcon('unhire', 13) + '<span>Propustit</span>';
            unhBtn.onclick = function(){ unhireStaff(role); };
            erow.appendChild(unhBtn);
            empList.appendChild(erow);
          })(e);
        }
        row.appendChild(empList);
      }
      list.appendChild(row);
    })(roles[ri]);
  }
  var mgr = itemById('staffManager');
  var mgrHired = (state.purchases.staffManager || 0) > 0;
  if (mgr){
    var mrow = document.createElement('div');
    mrow.className = 'staffRow staffManagerRow' + (mgrHired ? '' : ' staffRowEmpty');
    mrow.innerHTML = '<div class="staffRowTop"><span class="ic">' + svgIcon('star',16) + '</span>' +
      '<div class="staffRowInfo"><b>' + mgr.name + '</b><span>' + (mgrHired ? mgr.desc : 'Nekoupeno (Obchod → Personál)') + '</span></div></div>';
    list.appendChild(mrow);
  }
  if (!anyHired && !mgrHired){
    var empty = document.createElement('div');
    empty.className = 'staffEmptyHint';
    empty.textContent = 'Zatím nemáš najatý žádný personál — najímáš v Obchodu, kategorie Personál.';
    list.appendChild(empty);
  }
}

var staffMgmtBtnEl = document.getElementById('staffMgmtBtn');
if (staffMgmtBtnEl) staffMgmtBtnEl.onclick = openStaffPanel;
var closeStaffPanelEl = document.getElementById('closeStaffPanel');
if (closeStaffPanelEl) closeStaffPanelEl.onclick = closeStaffPanel;


function showLevelToast(){
  var t = document.getElementById('levelToast');
  document.getElementById('levelToastText').textContent = 'Level ' + state.level + ' — ' + levelTitle(state.level);
  var rewardEl = document.getElementById('levelToastReward');
  if (rewardEl) rewardEl.textContent = '+' + fmtMoney(lastLevelRewardMoney) + ' odměna ze Stadium Passu';
  t.classList.add('show');
  setTimeout(function(){ t.classList.remove('show'); }, 2200);
}

function showPlaceBanner(item){
  document.getElementById('placeIcon').innerHTML = svgIcon(catById(item.cat).svgIcon, 18);
  document.getElementById('placeText').innerHTML = 'Umísti: ' + item.name + '<small>Přetáhni kamkoliv na plochu, otoč a potvrď</small>';
  document.getElementById('placeBanner').classList.add('show');
}
function hidePlaceBanner(){ document.getElementById('placeBanner').classList.remove('show'); }

function setShopInteractable(on){
  var panel = document.getElementById('shopPanel');
  panel.style.opacity = on ? '1' : '0.35';
  panel.style.pointerEvents = on ? 'auto' : 'none';
  document.getElementById('hudBottom').style.pointerEvents = on ? 'auto' : 'none';
  document.getElementById('hudBottom').style.opacity = on ? '1' : '0.5';
}

/* --------------------------------------------------------------------
   20) TABY / MODALY / TLAČÍTKA
   -------------------------------------------------------------------- */

// Statické ikony, které se nemění mezi překreslením — nastaví se jednou při startu.
function renderStaticIcons(){
  document.querySelector('#pillMoney .ic').innerHTML = svgIcon('money',13);
  document.querySelector('#pillIncome .ic').innerHTML = svgIcon('trend',11);
  document.querySelector('#pillCapacity .ic').innerHTML = svgIcon('ticket',11);
  document.querySelector('#pillSecurity .ic').innerHTML = svgIcon('shield',11);
  document.querySelector('#pillSatisfaction .ic').innerHTML = svgIcon('smile',11);
  document.getElementById('autoBuildBtn').innerHTML = svgIcon('auto',17);
  document.getElementById('pauseBtn').innerHTML = svgIcon('pause',15);
  var moveToolIconEl = document.getElementById('moveToolBtn'); if (moveToolIconEl) moveToolIconEl.innerHTML = svgIcon('move',16);
  var pathToolIconEl = document.getElementById('pathToolBtn'); if (pathToolIconEl) pathToolIconEl.innerHTML = svgIcon('road',16);
  var eraseToolIconEl = document.getElementById('eraseToolBtn'); if (eraseToolIconEl) eraseToolIconEl.innerHTML = svgIcon('eraser',16);
  var placeRotateEl = document.getElementById('placeRotate'); if (placeRotateEl) placeRotateEl.innerHTML = svgIcon('rotate',15);
  var staffMgmtIconEl = document.getElementById('staffMgmtBtn'); if (staffMgmtIconEl) staffMgmtIconEl.innerHTML = svgIcon('people',16);
  var muteBtnIconEl = document.getElementById('muteBtn'); if (muteBtnIconEl){ muteBtnIconEl.innerHTML = svgIcon(AudioSys.isMuted()?'speakerMute':'speaker',16); muteBtnIconEl.classList.toggle('muted', AudioSys.isMuted()); }
  // v21 (bod 4 zadání) — otočení kamery.
  var camRotLIconEl = document.getElementById('camRotateLeftBtn'); if (camRotLIconEl) camRotLIconEl.innerHTML = svgIcon('rotate',16);
  var camRotRIconEl = document.getElementById('camRotateRightBtn'); if (camRotRIconEl) camRotRIconEl.innerHTML = svgIcon('rotate',16);
  var closeStaffPanelIconEl = document.getElementById('closeStaffPanel'); if (closeStaffPanelIconEl) closeStaffPanelIconEl.innerHTML = svgIcon('close',15);
  var objMoveIconBtn = document.getElementById('objMoveBtn'); if (objMoveIconBtn) objMoveIconBtn.textContent = 'Přesunout';
  var objSignIconBtn = document.getElementById('objSignBtn'); if (objSignIconBtn) objSignIconBtn.textContent = 'Upravit nápis';
  document.getElementById('debtIcon').innerHTML = svgIcon('clock',15);
  document.getElementById('tabIconHome').innerHTML = svgIcon('stadium',17);
  document.getElementById('tabIconShop').innerHTML = svgIcon('cart',17);
  document.getElementById('tabIconFloors').innerHTML = svgIcon('building',17);
  document.getElementById('tabIconStats').innerHTML = svgIcon('chart',17);
  document.getElementById('closeShop').innerHTML = svgIcon('close',15);
  document.getElementById('closeStats').innerHTML = svgIcon('close',15);
  document.getElementById('closeFloors').innerHTML = svgIcon('close',15);
  document.getElementById('closeObjectPanel').innerHTML = svgIcon('close',15);
  document.getElementById('onboardIcon').innerHTML = svgIcon('stadium',36);
  document.getElementById('welcomeIcon').innerHTML = svgIcon('trend',36);
  var quick = document.getElementById('exchangeQuick');
  var quickDefs = [['25%',0.25],['50%',0.5],['Vše',1]];
  for (var qi=0; qi<quickDefs.length; qi++){
    var chip = document.createElement('div');
    chip.className = 'suggestChip';
    chip.textContent = quickDefs[qi][0];
    chip.onclick = (function(frac){ return function(){
      var amt = Math.max(0, Math.floor((state.coins||0) * frac));
      document.getElementById('exchangeInput').value = amt || '';
    }; })(quickDefs[qi][1]);
    quick.appendChild(chip);
  }
}

var tabs = document.querySelectorAll('.tabBtn');
var shopPanel = document.getElementById('shopPanel');
var statsPanel = document.getElementById('statsPanel');
var floorPanel = document.getElementById('floorPanel');

function setTab(name){
  for (var i=0;i<tabs.length;i++){ tabs[i].classList.toggle('active', tabs[i].getAttribute('data-tab') === name); }
  shopPanel.classList.toggle('open', name === 'shop');
  statsPanel.classList.toggle('open', name === 'stats');
  floorPanel.classList.toggle('open', name === 'floors');
  closePassPanel(); // bottom-sheet panely a Stadium Pass se nikdy nepřekrývají
  closeStaffPanel(); // ani správa personálu
  closeSlotBuildMenu(); // v14 — ani pop-up výběr stavby pro klepnutý slot
  if (name === 'shop') renderShop();
  if (name === 'stats') renderStats();
  if (name === 'floors') renderFloorPanel();
  if (tutorial.active) tutorialSignal('tab:' + name); // v10 — interaktivní tutoriál čeká na reálný klik na záložku
}
for (var ti=0; ti<tabs.length; ti++){
  tabs[ti].addEventListener('click', function(){ setTab(this.getAttribute('data-tab')); });
}
document.getElementById('closeShop').onclick = function(){ setTab('home'); };
document.getElementById('closeStats').onclick = function(){ setTab('home'); };
document.getElementById('closeFloors').onclick = function(){ setTab('home'); };

// Vyhledávání v obchodě (bod 5 zadání) — hledá napříč všemi kategoriemi.
document.querySelector('#shopSearchRow .ic').innerHTML = svgIcon('search', 14);
var shopSearchInputEl = document.getElementById('shopSearchInput');
shopSearchInputEl.addEventListener('input', function(e){
  shopSearchQuery = e.target.value;
  renderCatTabs();
  renderShop();
});
document.getElementById('shopSearchClear').onclick = function(){
  shopSearchQuery = '';
  shopSearchInputEl.value = '';
  renderCatTabs(); renderShop();
};
document.getElementById('placeCancel').onclick = function(){ cancelPlacement(); };

document.getElementById('debtChallengeBtn').onclick = claimDebtChallenge;

function toggleAutoBuild(){
  // v37 — auto-build removed; toggle is now inert (button/switch also hidden in HTML).
  state.autoBuild = false;
}
document.getElementById('autoBuildBtn').onclick = toggleAutoBuild;
document.getElementById('autoBuildSwitch').onclick = toggleAutoBuild;

// Pauza
var pauseOverlay = document.getElementById('pauseOverlay');
var paused = false;
document.getElementById('pauseBtn').onclick = function(){
  paused = true;
  document.getElementById('pauseStadName').textContent = state.club || 'Stadion';
  pauseOverlay.classList.remove('hidden');
  saveState();
};
document.getElementById('resumeBtn').onclick = function(){
  paused = false;
  lastTick = Date.now();
  pauseOverlay.classList.add('hidden');
  tutorialManagerTryFlush(); // v11
};
document.getElementById('restartInfoBtn').onclick = function(){
  // v10 — dřív odkaz na fcbazanti.cz, teď znovuspuštění interaktivního
  // průvodce (manažera) přímo z pauza menu (bod 3 zadání). Chytré: pokud
  // hráč už má postavenou pokladnu i turniket, startTutorialGuide(false)
  // sama vybere zkrácenou rekapitulaci místo celé stavební fáze.
  pauseOverlay.classList.add('hidden');
  paused = false;
  lastTick = Date.now();
  startTutorialGuide(false);
};
document.getElementById('exitBtn').onclick = function(){
  saveState();
  cloudSync(true);
  try{ window.parent.postMessage({ type:'EXIT' }, '*'); }catch(e){}
};

// Onboarding
var onboardOverlay = document.getElementById('onboardOverlay');
var nameInput = document.getElementById('nameInput');
(function(){
  var row = document.getElementById('suggestRow');
  for (var i=0;i<STADIUM_NAME_SUGGESTIONS.length;i++){
    var chip = document.createElement('div');
    chip.className = 'suggestChip';
    chip.textContent = STADIUM_NAME_SUGGESTIONS[i];
    chip.onclick = (function(n){ return function(){ nameInput.value = n; }; })(STADIUM_NAME_SUGGESTIONS[i]);
    row.appendChild(chip);
  }
})();
document.getElementById('startBtn').onclick = function(){
  var name = (nameInput.value || '').trim();
  if (!name) name = STADIUM_NAME_SUGGESTIONS[0];
  state.club = name;
  state.title = name;
  state.onboarded = true;
  onboardOverlay.classList.add('hidden');
  saveState();
  recompute();
  renderAll();
  startTutorialGuide(true); // v10 — interaktivní tutoriál/průvodce se spustí hned po založení stadionu
};

// Welcome back (offline earnings)
var welcomeOverlay = document.getElementById('welcomeOverlay');
document.getElementById('collectBtn').onclick = function(){
  welcomeOverlay.classList.add('hidden');
  saveState();
  tutorialManagerTryFlush(); // v11
};

/* --------------------------------------------------------------------
   20b) SMĚNÁRNA MĚN — coiny z Bažant Soccer <-> eura stadionu (kurz 1:1)
   -------------------------------------------------------------------- */
var exchangeOverlay = document.getElementById('exchangeOverlay');
function renderExchangeBalances(){
  document.getElementById('exCoinsVal').textContent = fmtNum(state.coins||0);
  document.getElementById('exEurosVal').textContent = fmtMoney(state.money);
  var rateNote = document.getElementById('exchangeRateNote');
  if (rateNote){
    var rate = state.exchangeRate || 1;
    var rateStr = (Math.round(rate * 100) / 100).toString().replace('.', ',');
    rateNote.textContent = 'Aktuální kurz: 1 coin = ' + rateStr + ' €';
  }
}
function openExchangeModal(){
  renderExchangeBalances();
  document.getElementById('exchangeInput').value = '';
  exchangeOverlay.classList.remove('hidden');
}
function closeExchangeModal(){ exchangeOverlay.classList.add('hidden'); }
document.getElementById('pillMoney').onclick = openExchangeModal;
document.getElementById('exchangeCloseBtn').onclick = function(){ closeExchangeModal(); tutorialManagerTryFlush(); }; // v11
document.getElementById('exchangeConfirmBtn').onclick = function(){
  var raw = document.getElementById('exchangeInput').value;
  var amount = Math.floor(Number(raw));
  if (!amount || amount <= 0) return;
  amount = Math.min(amount, Math.floor(state.coins||0));
  if (amount <= 0) return;
  // Optimistická lokální aktualizace — skutečné odečtení coinů z hlavní hry
  // provede rodičovská aplikace (Firestore) a případně korigujeme dalším SYNC_COINS.
  state.coins = Math.max(0, (state.coins||0) - amount);
  state.money += amount * (state.exchangeRate || 1);
  recompute();
  saveState();
  renderHud(); renderStats();
  renderExchangeBalances();
  document.getElementById('exchangeInput').value = '';
  try{ window.parent.postMessage({ type:'EXCHANGE_COINS', payload:{ amount:amount } }, '*'); }catch(e){}
};

/* --------------------------------------------------------------------
   21) MOST DO HLAVNÍ APLIKACE (postMessage)
   -------------------------------------------------------------------- */

window.addEventListener('message', function(e){
  var msg = e.data;
  if (!msg || !msg.type) return;
  if (msg.type === 'SYNC_COINS' && msg.payload && typeof msg.payload.coins === 'number'){
    state.coins = msg.payload.coins;
    saveState();
    if (!exchangeOverlay.classList.contains('hidden')) renderExchangeBalances();
  }
  if (msg.type === 'SYNC_EXCHANGE_RATE' && msg.payload && typeof msg.payload.rate === 'number' && isFinite(msg.payload.rate) && msg.payload.rate >= 0){
    state.exchangeRate = msg.payload.rate;
    saveState();
    renderExchangeBalances();
  }
  if (msg.type === 'GET_STATE'){
    try{ window.parent.postMessage({ type:'STATE_UPDATE', payload: state }, '*'); }catch(err){}
  }
});
/* --------------------------------------------------------------------
   21b) v23 (body 2+3 zadání) — ZVUK (SFX) + HAPTIKA + VLASTNÍ CHILLOVÁ
   HUDBA. Stadium Tycoon běží v izolovaném same-origin iframu (viz
   komentář na začátku stadium-tycoon.tsx) — nemá přímý přístup ani k
   @capacitor/haptics (to je JS modul hlavní React aplikace, ne prostý
   <script>), ani k žádným zvukovým souborům hlavní hry. Řešení:
   1) zvuky/hudba jsou čistě SYNTETIZOVANÉ přes Web Audio API — žádné
      mp3 soubory, žádná závislost na síti ani na balíčcích, funguje i
      offline; hudba je vlastní/licenčně čistá, generovaná za běhu.
   2) haptika jde přes STEJNÝ postMessage most, který už používá
      SYNC_COINS/EXIT výš — rodičovská stránka (StadiumTycoonScreen.tsx)
      zprávu typu HAPTIC zachytí a zavolá skutečné @capacitor/haptics
      (hapticLight/Medium/Heavy/Vibrate z src/lib/haptics.ts).
   3) rodičovská stránka navíc na mount/unmount této obrazovky ztlumí a
      obnoví hudbu hlavní hry "Bažant Soccer" (viz stopBackgroundMusic/
      playBackgroundMusic v audio-provider.tsx) — v tomhle souboru s tím
      nejde nic dělat (jiný document/origin okna), proto je to řešené
      tam, ne tady.
   -------------------------------------------------------------------- */
function hapticBridge(style){
  try{ window.parent.postMessage({ type:'HAPTIC', payload:{ style: style||'light' } }, '*'); }catch(e){}
}
var AudioSys = (function(){
  var ctx = null, master = null, musicGain = null, sfxGain = null;
  var unlocked = false, musicStarted = false, muted = false;
  var MUTE_KEY = 'stadium_tycoon_audio_muted';
  try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch(e){}

  function ensureCtx(){
    if (ctx) return ctx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = muted ? 0 : 1; master.connect(ctx.destination);
      musicGain = ctx.createGain(); musicGain.gain.value = 0.5; musicGain.connect(master);
      sfxGain = ctx.createGain(); sfxGain.gain.value = 0.55; sfxGain.connect(master);
    } catch(e){ ctx = null; }
    return ctx;
  }

  function env(gainNode, t0, attack, hold, release, peak){
    gainNode.gain.cancelScheduledValues(t0);
    gainNode.gain.setValueAtTime(0.0001, t0);
    gainNode.gain.exponentialRampToValueAtTime(peak, t0+attack);
    gainNode.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak*0.6), t0+attack+hold);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t0+attack+hold+release);
  }
  function tone(freq, t0, dur, type, peak, glideTo){
    if (!ctx) return;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t0+dur);
    osc.connect(g); g.connect(sfxGain);
    env(g, t0, Math.min(0.02,dur*0.15), dur*0.35, dur*0.55, peak===undefined?0.5:peak);
    osc.start(t0); osc.stop(t0+dur+0.05);
  }
  function noiseBurst(t0, dur, peak, cutoff){
    if (!ctx) return;
    var bufLen = Math.max(1, Math.floor(ctx.sampleRate*dur));
    var buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i=0;i<bufLen;i++) d[i] = (Math.random()*2-1) * (1-i/bufLen);
    var src = ctx.createBufferSource(); src.buffer = buf;
    var filt = ctx.createBiquadFilter(); filt.type = 'highpass'; filt.frequency.value = cutoff || 900;
    var g = ctx.createGain();
    src.connect(filt); filt.connect(g); g.connect(sfxGain);
    env(g, t0, 0.005, dur*0.3, dur*0.6, peak===undefined?0.4:peak);
    src.start(t0);
  }
  var SFX = {
    click:     function(t){ tone(720, t, 0.06, 'sine', 0.22); },
    build:     function(t){ tone(220, t, 0.16, 'triangle', 0.4, 330); noiseBurst(t+0.02, 0.08, 0.18, 1400); },
    sell:      function(t){ tone(300, t, 0.14, 'sine', 0.3, 180); },
    deny:      function(t){ tone(160, t, 0.16, 'square', 0.22, 110); },
    cash:      function(t){ tone(880, t, 0.09, 'sine', 0.3); tone(1180, t+0.06, 0.12, 'sine', 0.26); },
    repair:    function(t){ tone(500, t, 0.05, 'square', 0.18); tone(700, t+0.07, 0.05, 'square', 0.18); },
    levelup:   function(t){ [523,659,784,1047].forEach(function(f,i){ tone(f, t+i*0.08, 0.22, 'triangle', 0.32); }); },
    doorOpen:  function(t){ noiseBurst(t, 0.22, 0.16, 900); tone(180, t, 0.22, 'sine', 0.14, 260); },
    doorClose: function(t){ noiseBurst(t, 0.16, 0.18, 700); tone(240, t, 0.14, 'sine', 0.16, 140); }
  };
  var lastSfxAt = {};
  function playSfx(name){
    if (!unlocked || muted || !ctx) return;
    var now = ctx.currentTime;
    if (lastSfxAt[name] !== undefined && now - lastSfxAt[name] < 0.05) return; // proti "kulometnému" spouštění
    lastSfxAt[name] = now;
    var fn = SFX[name];
    if (fn) fn(now);
  }

  // v24 (bod 4 zadání) — NOVÁ klidná lo-fi / chill hudba pro budovatelskou
  // hru. Původní v23 pad měnil akordy přes setTargetAtTime na FREKVENCI
  // trvale znějících oscilátorů → tóny mezi akordy pomalu "klouzaly"
  // nahoru a dolů (glissando), což znělo přesně jako kvílení sirény.
  // Nová hudba NIKDY neklouže: každá nota je samostatný krátký tón s
  // pevnou výškou a přirozeným doznivem (jako elektrické piano), plus
  // měkká basa, velmi jemný bicí "brush" groove (70 BPM, swing), řídká
  // pentatonická melodie se zpožďovací ozvěnou a malý generovaný dozvuk.
  // Vše je vlastní, generované za běhu (žádné mp3, funguje offline).
  var BPM = 70, STEP = 60/BPM/2;                 // krok = osminová nota
  var SWING = 0.18;                               // lehký swing osmin
  // Fmaj9 – Em7 – Dm9 – Cmaj7(add9) — klasický klidný lo-fi sestup.
  var PROG = [
    { root: 87.31,  notes: [174.61, 220.00, 261.63, 329.63, 392.00] },
    { root: 82.41,  notes: [164.81, 196.00, 246.94, 293.66, 369.99] },
    { root: 73.42,  notes: [146.83, 174.61, 220.00, 261.63, 329.63] },
    { root: 65.41,  notes: [130.81, 164.81, 196.00, 246.94, 293.66] }
  ];
  // C dur pentatonika (2 oktávy) — melodie nikdy "nesedne vedle".
  var PENTA = [523.25, 587.33, 659.25, 783.99, 880.00, 1046.5, 1174.7, 1318.5];
  var musicBus = null, reverbIn = null, delayIn = null;
  var scheduleTimer = null, nextStepAt = 0, stepIdx = 0, lastMelIdx = 3;

  function makeImpulse(seconds, decay){
    var len = Math.floor(ctx.sampleRate*seconds);
    var buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var ch=0; ch<2; ch++){
      var d = buf.getChannelData(ch);
      for (var i=0;i<len;i++) d[i] = (Math.random()*2-1) * Math.pow(1-i/len, decay);
    }
    return buf;
  }
  function buildMusicGraph(){
    // teplý lowpass + jemný kompresor na celé hudbě
    var tone = ctx.createBiquadFilter(); tone.type='lowpass'; tone.frequency.value = 3200; tone.Q.value = 0.4;
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22; comp.ratio.value = 3; comp.attack.value = 0.02; comp.release.value = 0.3;
    tone.connect(comp); comp.connect(musicGain);
    musicBus = tone;
    // dozvuk (malá "místnost")
    try {
      var conv = ctx.createConvolver(); conv.buffer = makeImpulse(2.6, 3.2);
      var wet = ctx.createGain(); wet.gain.value = 0.28;
      conv.connect(wet); wet.connect(musicBus);
      reverbIn = conv;
    } catch(e){ reverbIn = null; }
    // ozvěna pro melodii (tempo-synchronní, tečkovaná osmina)
    var dl = ctx.createDelay(2); dl.delayTime.value = STEP*1.5;
    var fb = ctx.createGain(); fb.gain.value = 0.32;
    var dlf = ctx.createBiquadFilter(); dlf.type='lowpass'; dlf.frequency.value = 1800;
    dl.connect(dlf); dlf.connect(fb); fb.connect(dl);
    var dOut = ctx.createGain(); dOut.gain.value = 0.35;
    dlf.connect(dOut); dOut.connect(musicBus);
    delayIn = dl;
  }
  function out(node, rev){
    node.connect(musicBus);
    if (reverbIn && rev){ var s = ctx.createGain(); s.gain.value = rev; node.connect(s); s.connect(reverbIn); }
  }
  // Elektrické piano — sinus + tichý 2. harmonický, rychlý náběh, dlouhý doznívající konec.
  function epNote(f, t0, vel, dur){
    var o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), g2 = ctx.createGain();
    o1.type = 'sine'; o2.type = 'sine';
    o1.frequency.value = f; o2.frequency.value = f*2; o2.detune.value = 3;
    g2.gain.value = 0.18;
    o1.connect(g); o2.connect(g2); g2.connect(g);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vel, t0+0.012);
    g.gain.exponentialRampToValueAtTime(vel*0.35, t0+0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t0+dur);
    out(g, 0.55);
    o1.start(t0); o2.start(t0); o1.stop(t0+dur+0.05); o2.stop(t0+dur+0.05);
  }
  function bassNote(f, t0, dur){
    var o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
    o.type = 'triangle'; o.frequency.value = f;
    lp.type = 'lowpass'; lp.frequency.value = 320;
    o.connect(lp); lp.connect(g);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.30, t0+0.02);
    g.gain.exponentialRampToValueAtTime(0.12, t0+dur*0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t0+dur);
    out(g, 0);
    o.start(t0); o.stop(t0+dur+0.05);
  }
  function kick(t0){
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(95, t0);
    o.frequency.exponentialRampToValueAtTime(42, t0+0.16);  // 160 ms "tup", žádné kvílení
    o.connect(g);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.42, t0+0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0+0.32);
    out(g, 0);
    o.start(t0); o.stop(t0+0.36);
  }
  var noiseBuf = null;
  function softNoise(t0, dur, vel, type, freq, rev){
    if (!noiseBuf){
      noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate*0.5), ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i=0;i<d.length;i++) d[i] = Math.random()*2-1;
    }
    var src = ctx.createBufferSource(); src.buffer = noiseBuf;
    var f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = 0.8;
    var g = ctx.createGain();
    src.connect(f); f.connect(g);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vel, t0+0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0+dur);
    out(g, rev||0);
    src.start(t0, Math.random()*0.3); src.stop(t0+dur+0.02);
  }
  function melodyNote(t0){
    // krokování po stupnici (většinou malé kroky) → zpěvná, klidná linka
    var move = [-2,-1,-1,0,1,1,2][Math.floor(Math.random()*7)];
    lastMelIdx = Math.max(0, Math.min(PENTA.length-1, lastMelIdx+move));
    var f = PENTA[lastMelIdx];
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f;
    o.connect(g);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.075, t0+0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0+1.2);
    out(g, 0.5);
    if (delayIn) g.connect(delayIn);
    o.start(t0); o.stop(t0+1.25);
  }
  // 1 takt = 8 osmin; akord se mění každé 2 takty (16 kroků) → smyčka ~27 s,
  // náhodné drobnosti (melodie, přírazy) zajistí, že se neomrzí.
  function scheduleStep(i, t){
    var inBar = i % 8, chordIx = Math.floor(i/16) % PROG.length;
    var ch = PROG[chordIx], barOfChord = Math.floor(i/8) % 2;
    var tt = t + ((i % 2) ? STEP*SWING : 0);  // swing na lichých osminách
    if (inBar === 0){
      // arpeggiované ("strum") měkké akordy
      for (var n=0; n<ch.notes.length; n++) epNote(ch.notes[n], tt + n*0.028, 0.085 - n*0.006, 3.4);
      bassNote(ch.root, tt, STEP*3.5);
    }
    if (inBar === 5 && Math.random() < 0.6){
      for (var m=1; m<4; m++) epNote(ch.notes[m], tt + m*0.02, 0.045, 1.6);
    }
    if (inBar === 4) bassNote(barOfChord ? ch.root*1.5 : ch.root, tt, STEP*2.5);
    // jemný groove
    if (inBar === 0 || (inBar === 5 && Math.random()<0.5)) kick(tt);
    if (inBar === 2 || inBar === 6) softNoise(tt, 0.16, 0.05, 'bandpass', 1900, 0.35); // měkký "rim/brush"
    softNoise(tt, 0.045, (i%2) ? 0.012 : 0.02, 'highpass', 7000, 0);                     // tichý hi-hat
    // melodie — spíš řídká, víc na začátku akordu
    var pMel = (inBar % 2 === 0) ? 0.34 : 0.14;
    if (Math.floor(i/64) % 2 === 1) pMel *= 0.35;   // každých ~27 s pár taktů "oddechu"
    if (Math.random() < pMel) melodyNote(tt);
  }
  function musicTick(){
    if (!ctx || muted || !musicBus) return;
    var now = ctx.currentTime, lookahead = 0.35;
    if (nextStepAt < now) nextStepAt = now + 0.05;   // po uspání/záseku nedohánět zmeškané noty
    while (nextStepAt < now + lookahead){
      scheduleStep(stepIdx, nextStepAt);
      nextStepAt += STEP; stepIdx++;
    }
  }
  function startMusic(){
    if (musicStarted || !ctx) return;
    musicStarted = true;
    buildMusicGraph();
    musicGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    musicGain.gain.exponentialRampToValueAtTime(0.5, ctx.currentTime + 3); // pomalé zesílení na začátku
    nextStepAt = ctx.currentTime + 0.15;
    scheduleTimer = setInterval(musicTick, 100);
  }
  // Při přepnutí aplikace / zhasnutí displeje hudbu uspat, po návratu obnovit.
  document.addEventListener('visibilitychange', function(){
    if (!ctx) return;
    try { if (document.hidden) ctx.suspend(); else if (unlocked) ctx.resume(); } catch(e){}
  });

  function unlock(){
    if (unlocked) return;
    var c = ensureCtx();
    if (!c) return;
    unlocked = true;
    if (c.state === 'suspended') c.resume().catch(function(){});
    startMusic();
  }
  function setMuted(m){
    muted = !!m;
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch(e){}
    if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.08);
  }
  function isMuted(){ return muted; }

  return { unlock:unlock, playSfx:playSfx, setMuted:setMuted, isMuted:isMuted };
})();

['pointerdown','touchstart','click'].forEach(function(ev){
  window.addEventListener(ev, function unlockAudioOnce(){ AudioSys.unlock(); }, { passive:true });
});
var muteBtnEl2 = document.getElementById('muteBtn');
if (muteBtnEl2){
  muteBtnEl2.onclick = function(){
    AudioSys.setMuted(!AudioSys.isMuted());
    muteBtnEl2.classList.toggle('muted', AudioSys.isMuted());
    muteBtnEl2.innerHTML = svgIcon(AudioSys.isMuted() ? 'speakerMute' : 'speaker', 16);
  };
}
// v23 (bod 4 zadání, "pěkné animace... při interakcích") — jemný klik +
// lehká haptika na KAŽDÉ tlačítko v HUD/panelech (id končící na "Btn",
// nebo třída obsahující "btn"/"Btn" — stejná konvence jako zbytek téhle
// codebase, viz btnPrimary/btnGhost/btnDanger, pathToolBtn, sellBtn…).
// Konkrétní akce (stavba/prodej/nákup…) navíc hrají svůj vlastní
// výraznější zvuk (viz chargeAndOwn/confirmPlacement/sellPlacement níže)
// — obě vrstvy dohromady dají "cvak + potvrzující zvuk", ne jen ticho.
document.addEventListener('click', function(e){
  var el = e.target && e.target.closest ? e.target.closest('button, [id$="Btn"], [class*="btn"], [class*="Btn"]') : null;
  if (!el || el.id === 'muteBtn') return;
  AudioSys.playSfx('click');
  hapticBridge('light');
}, true);

// v23 (bod 4 zadání) — malá "pop-in" animace (škálování z nuly s lehkým
// pružinovým přestřelením) pro nově postavené budovy a příchozí
// návštěvníky (viz confirmPlacement/updateVisitors níže) — animuje se
// jen scale, nikdy pozice/route, takže se to nikdy nepere s pohybem.
var popAnimations = [];
function popInGroup(g, dur){
  g.scale.set(0.001,0.001,0.001);
  popAnimations.push({ g:g, t0: performance.now(), dur: dur||380 });
}
function updatePopAnimations(ts){
  for (var i=popAnimations.length-1; i>=0; i--){
    var p = popAnimations[i];
    var t = Math.min(1, (ts - p.t0)/p.dur);
    var e = 1 - Math.pow(1-t, 3);
    var s = t<1 ? (e * (1 + 0.12*Math.sin(t*Math.PI))) : 1;
    p.g.scale.set(s,s,s);
    if (t >= 1){ p.g.scale.set(1,1,1); popAnimations.splice(i,1); }
  }
}

function notifyParentState(){
  try{ window.parent.postMessage({ type:'STATE_UPDATE', payload: {
    club: state.club, level: state.level, money: Math.round(state.money), incomePerHour: derived.incomePerHour
  } }, '*'); }catch(e){}
}

/* --------------------------------------------------------------------
   22) HLAVNÍ SMYČKA + INIT
   -------------------------------------------------------------------- */

var hudTimer = 0, autosaveTimer = 0, notifyTimer = 0, autoBuildTimer = 0, economyTimer = 0, crowdSepTimer = 0;
var prevFrameTime = null;

// v16 (bod 3 zadání) — skutečný cyklus výtahu (ne plynulá sinusovka):
// stojí dole se dveřmi otevřenými (nástup), dveře se zavřou, vyjede
// nahoru, dveře se otevřou (výstup/nástup), zavřou se, sjede dolů, znovu
// od začátku. t je fáze 0..1 v rámci jednoho cyklu. Použito smoothstep
// (u*u*(3-2u)) pro jízdu kabiny, ať nezačíná/nekončí trhaně.
function elevatorCyclePhase(t){
  var dOpenB=0.16, dCloseB=0.22, riseEnd=0.46, dOpenT=0.62, dCloseT=0.68, descEnd=0.92;
  var lift, doorOpen, riding;
  if (t < dOpenB){ lift=0; doorOpen=1; riding=true; }
  else if (t < dCloseB){ var u=(t-dOpenB)/(dCloseB-dOpenB); lift=0; doorOpen=1-u; riding=false; }
  else if (t < riseEnd){ var u2=(t-dCloseB)/(riseEnd-dCloseB); lift=u2*u2*(3-2*u2); doorOpen=0; riding=false; }
  else if (t < dOpenT){ lift=1; doorOpen=Math.min(1,(t-riseEnd)/0.05); riding=true; }
  else if (t < dCloseT){ var u3=(t-dOpenT)/(dCloseT-dOpenT); lift=1; doorOpen=1-u3; riding=false; }
  else if (t < descEnd){ var u4=(t-dCloseT)/(descEnd-dCloseT); lift=1-u4*u4*(3-2*u4); doorOpen=0; riding=false; }
  else { lift=0; doorOpen=Math.min(1,(t-descEnd)/0.04); riding=true; }
  return { lift:lift, doorOpen:doorOpen, riding:riding };
}
var ELEVATOR_CYCLE_MS = 9000;
function animateScenery(ts){
  for (var i=0;i<placedGroups.length;i++){
    var g = placedGroups[i];
    if (g.userData.waveMesh){
      g.userData.waveMesh.rotation.y = Math.sin(ts*0.004 + i) * 0.18;
    }
    if (g.userData.elevatorCab){
      var phaseT = ((ts + i*2300) % ELEVATOR_CYCLE_MS) / ELEVATOR_CYCLE_MS;
      var ep = elevatorCyclePhase(phaseT);
      g.userData.elevatorCab.position.y = g.userData.elevatorBaseY + ep.lift * g.userData.elevatorRange;
      if (g.userData.elevatorDoorL){
        g.userData.elevatorDoorL.position.x = g.userData.elevatorDoorLBaseX - ep.doorOpen * g.userData.elevatorDoorTravel;
        g.userData.elevatorDoorR.position.x = g.userData.elevatorDoorRBaseX + ep.doorOpen * g.userData.elevatorDoorTravel;
      }
      if (g.userData.elevatorRider) g.userData.elevatorRider.visible = ep.riding;
    }
    // v11 (bod 5 zadani) - rameno zavory se plynule (ne skokem) otevre,
    // kdyz updateVisitors nastavi userData.barrierOpen (viz
    // resolveBarrierPass), a samo se zase zavre po barrierCloseAt.
    if (g.userData.barrierArmPivot){
      if (g.userData.barrierOpen && g.userData.barrierCloseAt && Date.now() > g.userData.barrierCloseAt) g.userData.barrierOpen = false;
      var targetRot = g.userData.barrierOpen ? -1.35 : 0;
      g.userData.barrierArmPivot.rotation.z += (targetRot - g.userData.barrierArmPivot.rotation.z) * 0.12;
    }
  }
  animateRoadCars(ts);
  // v6 (bod 5 zadání) — personál "aktivně pracuje" na svém postu: jemné
  // pokyvování/otáčení hlavy, ne strnulá socha.
  if (staffGroup){
    for (var si=0; si<staffGroup.children.length; si++){
      var fig = staffGroup.children[si];
      var seed = fig.userData.staffBobSeed || 0;
      if (fig.userData.isPatrolling){
        // v9 (bod 2 zadání) — hlídkující ostraha se otáčí podle směru
        // chůze (viz updateStaffPatrol/faceToward), ne podle idle
        // pokyvování jako stojící personál — jen jemný svislý poskok chůze.
        fig.position.y = Math.abs(Math.sin(ts*0.006 + seed)) * 0.02;
        continue;
      }
      fig.rotation.y = (fig.userData.baseRotY===undefined ? (fig.userData.baseRotY=fig.rotation.y) : fig.userData.baseRotY) + Math.sin(ts*0.0013 + seed) * 0.28;
      fig.position.y = Math.abs(Math.sin(ts*0.003 + seed)) * 0.015;
    }
  }
}

function loop(ts){
  if (prevFrameTime === null) prevFrameTime = ts;
  var dt = ts - prevFrameTime; prevFrameTime = ts;

  if (!paused && state && state.onboarded){
    var nowMs = Date.now();
    // v38 — economyTick() (pres applyWear) a recompute() prochazi VSECHNY
    // postavene placementy na VSECH patrech; delat to 60x/s bylo zbytecne
    // (peníze/opotřebení se pořád počítají správně podle skutečného dt,
    // jen se to teď přepočítává max ~4x/s misto 60x/s) a je to presne to,
    // co s vetsim/vyssim levelem (víc postaveno) nejvíc zpomalovalo.
    // Kazda akce, ktera cokoliv koupi/prodá/opraví, uz stejně volá
    // recompute() rovnou na svém místě (viz volání recompute() v buy/sell/
    // repair handlerech) — tenhle throttlovaný tik je jen pro plynulý
    // pribyvajici prijem/opotrebeni v čase, ne pro reakci na klik.
    economyTimer += dt;
    if (economyTimer > 260){
      economyTimer = 0;
      economyTick(nowMs);
      recompute();
    }
    // v39 — renderHud() rewrote ~7 DOM text nodes every frame (60x/s) even though nothing changes that fast;
    // throttled to ~6x/s (every action that changes state still calls renderHud() directly).
    hudTimer += dt;
    if (hudTimer > 160){ hudTimer = 0; renderHud(); }

    debtCheckTimer += dt;
    if (debtCheckTimer > 900){ debtCheckTimer = 0; debtChallengeTick(nowMs); }

    autoBuildTimer += dt;
    if (autoBuildTimer > 2200){ autoBuildTimer = 0; autoBuildTick(); }

    autosaveTimer += dt;
    if (autosaveTimer > AUTOSAVE_MS){ autosaveTimer = 0; saveState(); }
    notifyTimer += dt;
    if (notifyTimer > 4000){ notifyTimer = 0; notifyParentState(); }

    updateVisitors(dt);
    tickEntranceDoor(Math.min(0.25, dt/1000)); // v23 (bod 5 zadání) — otevírání/zavírání dveří hlavního vchodu
    if (activeFloorId === 0){
      // v22 (bod 3 zadání) — tabule se aktualizuje jen když je co ukazovat
      // (přízemí, kde tabule stojí), aby se canvas zbytečně nepřekresloval
      // i na jiných patrech.
      advanceMatchSim(dt);
      liveScoreRedrawTimer += dt;
      if (liveScoreRedrawTimer > 1000){ liveScoreRedrawTimer = 0; redrawLiveScoreCanvas(); }
    }
    updateStaffPatrol(dt); // v9 (bod 2 zadání) — ostraha bez ručního přiřazení aktivně hlídkuje
    // v38 — O(n^2) porovnání kazdeho navstevnika/auta/hlidkujiciho se
    // vsemi ostatnimi bylo taky na kazdem framu; s vice navstevniky (vyssi
    // level = vyssi kapacita = vic lidi) to rostlo kvadraticky. Beh na
    // throttlovanem tiku dal vypada plynule (odstrkovani je pomale gesto,
    // ne nic snimek-presneho), jen s mnohem nizsi CPU zatezi.
    crowdSepTimer += dt;
    if (crowdSepTimer > 90){
      var crowdDt = crowdSepTimer/1000;
      crowdSepTimer = 0;
      applyCrowdSeparation(Math.min(0.25, crowdDt)); // v23 (bod 1 zadání) — lidé/auta se navzájem neprolínají
    }
    updateMaintenanceIcons(dt);
    updateMoneyPopups(dt);
    checkConstructionCompletion();
  }
  updateLocateHighlights(dt); // v8 (bod 5 zadání) — i pod pauzou ať dobliká ven hezky

  // v21 (bod 4 zadání) — plynulá animace otočení kamery po klepnutí na
  // tlačítko (viz rotateCameraStep) — gesto dvěma prsty naproti tomu mění
  // camYaw přímo a volá updateCameraProjection() samo (viz onPointerMove).
  if (tickCameraYawAnim(ts)) updateCameraProjection();

  animateScenery(ts);
  updatePopAnimations(ts); // v23 (bod 4 zadání) — dohrání pop-in animací staveb/návštěvníků
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

/* --------------------------------------------------------------------
   22) INTERAKTIVNÍ TUTORIÁL / PRŮVODCE — manažer stadionu (v10)
   Nový, plně interaktivní onboarding. Spustí se automaticky hned po
   založení stadionu (viz startBtn.onclick) a kdykoliv znovu z pauza
   menu (#restartInfoBtn, přejmenováno na "Spustit průvodce").

   Každý krok buď jen vysvětluje (karta uprostřed obrazovky, žádný
   cíl), nebo navíc REÁLNĚ zvýrazní konkrétní prvek v UI — spotlight
   (#tutorialSpot) se přesune přesně na getBoundingClientRect() cíle
   pomocí obřího box-shadow (žádný blokující fullscreen overlay div,
   takže klik na zvýrazněný prvek i tažení po 3D ploše funguje úplně
   normálně skrz). Krok se posune dál buď ručním kliknutím na "Další"
   (karta), nebo automaticky, jakmile hráč doopravdy provede danou akci
   — drobné signální hooky (tutorialSignal(key)) jsou zapojené přímo do
   existujících míst v kódu: setTab (otevření Obchodu/záložky),
   renderCatTabs (výběr kategorie), tlačítko Koupit v obchodě,
   confirmPlacement (skutečné umístění stavby), openObjectPanel
   (klepnutí na postavenou budovu) a přiřazení personálu.

   Chytrý restart (bod 3 zadání): pokud hráč už vlastní aspoň jednu
   pokladnu (ticketOffice) i turniket (turnstile), startTutorialGuide()
   vybere zkrácenou rekapitulaci (TUT_RECAP_STEPS) místo celé stavební
   fáze (TUT_FULL_STEPS) — hráče tedy znovu netrápí stavěním, jen mu
   shrne základní informace.
   -------------------------------------------------------------------- */

var tutorialOverlayEl = document.getElementById('tutorialOverlay');
var tutorialSpotEl = document.getElementById('tutorialSpot');
var tutorialCardEl = document.getElementById('tutorialCard');
var tutorialTitleEl = document.getElementById('tutorialTitle');
var tutorialTextEl = document.getElementById('tutorialText');
var tutorialDotsEl = document.getElementById('tutorialDots');
var tutorialNextBtnEl = document.getElementById('tutorialNextBtn');
var tutorialSecondaryBtnEl = document.getElementById('tutorialSecondaryBtn');
var tutorialWaitHintEl = document.getElementById('tutorialWaitHint');
var tutorialSkipXEl = document.getElementById('tutorialSkipX');

var tutorial = { active:false, steps:[], index:0 };

function hasStarterEntrance(){
  return (state.purchases.ticketOffice||0) > 0 && (state.purchases.turnstile||0) > 0;
}

function TUT_FULL_STEPS(){
  return [
    { id:'intro',
      title:'Ahoj, jsem Marek!',
      text:'Jsem tvůj provozní manažer a od teď tě povedu úplně vším kolem stavby stadionu — krok za krokem, ať ti nic neuteče.' },
    { id:'money', target:'#pillMoney',
      title:'Rozpočet klubu',
      text:'Tady nahoře vlevo vidíš svoje eura — aktuální rozpočet stadionu. Klepnutím na tuhle pilulku kdykoliv otevřeš směnárnu a doplníš eura z coinů, které vyděláš v Bažant Soccer.' },
    { id:'income', target:'#pillIncome',
      title:'Příjem za hodinu',
      text:'Tahle číslovka ukazuje, kolik ti stadion vydělá každou hodinu — i offline, dokud budeš pryč. Čím víc funkčních staveb, tím vyšší příjem.' },
    { id:'capacity', target:'#pillCapacity',
      title:'Kapacita diváků',
      text:'Kolik fanoušků se na stadion celkem vejde. Roste s tribunami a dalšími stavbami — víc kapacity znamená víc placených vstupů.' },
    { id:'security', target:'#pillSecurity',
      title:'Bezpečnost',
      text:'Ukazuje, jak bezpečně a plynule fanoušci projdou vstupem. Přesně tohle za chvíli společně vyřešíme — pokladnou a turniketem.' },
    { id:'satisfaction', target:'#pillSatisfaction',
      title:'Spokojenost fanoušků',
      text:'Spokojení fanoušci se vrací a víc utrácí. Ovlivňuje ji stav staveb, obsluha i to, jak rychle se dostanou dovnitř.' },
    { id:'level', target:'#levelBarInner',
      title:'Level a Stadium Pass',
      text:'Za každý nákup získáváš zkušenosti. Každý nový level ti odemkne nové stavby, patra a přinese peněžní odměnu ze Stadium Passu — klepnutím sem uvidíš celou časovou osu odměn.' },
    { id:'pause', target:'#pauseBtn',
      title:'Pauza a nápověda',
      text:'Tímhle tlačítkem kdykoliv hru pozastavíš. A kdybys mě někdy chtěl znovu poslechnout, najdeš mě přímo tam v menu pauzy pod tlačítkem „Spustit průvodce“.' },
    { id:'tabs', target:'#hudBottom',
      title:'Spodní menu',
      text:'Dole se přepínáš mezi pohledem na Stadion, Obchodem (nákup a stavba všeho), Patry stadionu a Statistikami klubu.' },
    { id:'goal', target:null,
      title:'První a nejdůležitější úkol',
      text:'Než na stadion vůbec někoho vpustíš, potřebuješ funkční vstup: aspoň jednu <b>Pokladnu</b> (prodej lístků) a jeden <b>Turniket</b> (kontrola a průchod). Bez nich se provoz vůbec nerozjede. Ať máš na rozjezd i něco navíc, dávám ti od vedení klubu startovní bonus zkušeností!',
      onEnter: function(){
        if (!state.tutorialBonusGiven){
          state.tutorialBonusGiven = true;
          addXP(120);
          saveState();
        }
      } },
    { id:'openShop1', target:'[data-tab="shop"]', waitFor:'tab:shop',
      title:'Otevři Obchod',
      text:'Klepni na zvýrazněnou záložku <b>Obchod</b> dole.' },
    { id:'catSluzby', target:function(){ return document.querySelector('[data-cat="sluzby"]'); }, waitFor:'cat:sluzby',
      title:'Kategorie Služby',
      text:'Teď přepni na kategorii <b>Služby</b> — tam najdeš Pokladny.' },
    { id:'buyTicketOffice', target:function(){ return document.querySelector('[data-shop-item="ticketOffice"] .shopBuy'); }, waitFor:'buy:ticketOffice',
      title:'Pokladna',
      text:'Tohle je Pokladna — tady si fanoušci koupí lístek. Klepni na cenu a rovnou ji koupíš.' },
    { id:'placeTicketOffice', target:'#placeBanner', waitFor:'placed:ticketOffice',
      title:'Umísti pokladnu',
      text:'Teď stavbu doopravdy postav: přetáhni ji prstem/myší kamkoliv na volnou plochu u hřiště, kolečkem vpravo ji podle potřeby otoč, a jakmile pustíš na zeleném (volném) místě, pokladna se postaví.' },
    { id:'openShop2', target:'[data-tab="shop"]', waitFor:'tab:shop',
      title:'Otevři Obchod znovu',
      text:'Obchod se po zahájení stavby zavřel — to je normální. Otevři ho znovu, přidáme ještě turniket.' },
    { id:'catBezpecnost', target:function(){ return document.querySelector('[data-cat="bezpecnost"]'); }, waitFor:'cat:bezpecnost',
      title:'Kategorie Bezpečnost',
      text:'Přepni na kategorii <b>Bezpečnost</b> — tam najdeš Turnikety.' },
    { id:'buyTurnstile', target:function(){ return document.querySelector('[data-shop-item="turnstile"] .shopBuy'); }, waitFor:'buy:turnstile',
      title:'Turniket',
      text:'Turniket kontroluje a propouští fanoušky dovnitř poté, co projdou pokladnou. Klepni na cenu a postav ho.' },
    { id:'placeTurnstile', target:'#placeBanner', waitFor:'placed:turnstile',
      title:'Umísti turniket',
      text:'Umísti ho poblíž pokladny, ať na sebe fanoušci navazují — přetáhni, případně otoč, a pusť na zeleném místě.' },
    { id:'entranceDone', target:null,
      title:'Vstup je hotový!',
      text:'Teď máš funkční vstup: fanoušci si koupí lístek u pokladny a projdou turniketem dovnitř. Provoz se může naplno rozjet.' },
    { id:'tapTicketOffice', target:null, optionalWaitFor:'objectOpened:ticketOffice',
      title:'Detail stavby',
      text:'Zkus si to hned: klepni prstem/myší přímo na svoji novou pokladnu na hřišti — otevře se ti její detailní panel se stavem, výdělkem i personálem.' },
    { id:'staffExplain',
      target:function(){
        var sec = document.getElementById('objStaffSection');
        return (sec && sec.offsetParent) ? sec : null;
      },
      title:'Personál',
      text:'V sekci <b>Personál</b> přiřadíš konkrétní zaměstnance ke konkrétní stavbě. Nejdřív je ale musíš najmout — v Obchodu, kategorie <b>Personál</b> (odemyká se na 2. levelu). Pak se sem vrať a tlačítkem <b>Přiřadit</b> je pošleš pracovat přímo sem. Pokladna umí přijmout obsluhu i ostrahu zároveň.' },
    // v11 — rozšířená prohlídka zbytku obchodu (bod 2 zadání): aréna/tribuny,
    // stánky + obsluha zákazníků, parkoviště, financování, statistiky. Čistě
    // vysvětlující kroky (bez waitFor) jsou v novém přísném režimu zamčené
    // úplně (viz tutorialGuardClick) — hráč se jen podívá a klikne Pokračovat,
    // aby si omylem nekoupil zvýrazněnou položku.
    { id:'tourIntro', target:null,
      title:'Ještě rychlá prohlídka',
      text:'Skvělá práce! Než tě pustím úplně samotného, pojďme si rychle projít zbytek obchodu — ať víš, co všechno na stadionu můžeš stavět a spravovat.' },
    { id:'tourOpenShop', target:'[data-tab="shop"]', waitFor:'tab:shop',
      title:'Otevři znovu Obchod',
      text:'Klepni na zvýrazněnou záložku <b>Obchod</b>.' },
    { id:'tourCatTribuny', target:function(){ return document.querySelector('[data-cat="tribuny"]'); }, waitFor:'cat:tribuny',
      title:'Kategorie Tribuny',
      text:'Přepni na kategorii <b>Tribuny</b>.' },
    { id:'tourArena', target:function(){ return document.querySelector('[data-shop-item="standTerrace"]'); },
      title:'Stavba arény',
      text:'Tribuny jsou základ celé arény — každá přidává kapacitu diváků. S rostoucím levelem odemykáš čím dál větší a lepší tribuny, až po velké patrové sektory. Stavěj jich postupně víc, ať mají fanoušci kde sedět.' },
    { id:'tourCatObcerstveni', target:function(){ return document.querySelector('[data-cat="obcerstveni"]'); }, waitFor:'cat:obcerstveni',
      title:'Kategorie Občerstvení',
      text:'Teď přepni na kategorii <b>Občerstvení</b> — stánky s jídlem a pitím.' },
    { id:'tourStalls', target:function(){ return document.querySelector('[data-shop-item="stallSausage"]'); },
      title:'Stánky a obsluha zákazníků',
      text:'Stánky vydělávají navíc každou hodinu. Přiřaď jim personál stejně jako u pokladny — klepni na postavený stánek na hřišti a v jeho panelu použij <b>Personál → Přiřadit</b>. Obsloužení fanoušci jsou spokojenější a fronta u stánku odbaví rychleji.' },
    { id:'tourCatParking', target:function(){ return document.querySelector('[data-cat="sluzby"]'); }, waitFor:'cat:sluzby',
      title:'Zpátky do Služeb',
      text:'Vrať se do kategorie <b>Služby</b> — najdeš tam i správu parkoviště.' },
    { id:'tourParking', target:function(){ return document.querySelector('[data-shop-item="parkingLot"]'); },
      title:'Správa parkoviště',
      text:'Parkoviště přidává kapacitu pro návštěvníky s autem. Přilož k němu <b>Příjezdovou silnici</b>, ať auta reálně dojedou od kraje pozemku, a <b>Závoru</b> u vjezdu, která je zpomalí a pustí dál jedno po druhém — funguje to stejně jako pokladna s turniketem u hlavního vstupu.' },
    { id:'tourFinance', target:'#pillMoney',
      title:'Financování stadionu',
      text:'Klepnutím na rozpočet nahoře kdykoliv otevřeš směnárnu a doplníš eura z coinů z Bažant Soccer. Na levelovací liště zase najdeš celý <b>Stadium Pass</b> s časovou osou odměn. A kdyby ti někdy došly peníze, občas naskočí časově omezená záchranná nabídka — stačí ji včas přijmout.' },
    { id:'tourOpenStats', target:'[data-tab="stats"]', waitFor:'tab:stats',
      title:'Otevři Statistiky',
      text:'Na závěr klepni na záložku <b>Statistiky</b>.' },
    { id:'tourStats', target:'#statsList',
      title:'Přehled klubu',
      text:'Tady vidíš kompletní přehled výkonu stadionu — příjem, hodnotu klubu, celkovou návštěvnost i kolik jsi už za celou dobu vydělal. Občas se sem vyplatí podívat.' },
    { id:'wrapup', target:null,
      title:'To je od základů vše!',
      text:'Dál už je to na tobě — stavěj, vylepšuj stadion, najímej personál a sleduj, jak roste tvoje fanouškovská základna. Kdykoliv si mě budeš chtít znovu poslechnout, najdeš mě v menu pauzy pod tlačítkem „Spustit průvodce“. Hodně štěstí! 🏟️' }
  ];
}

function TUT_RECAP_STEPS(){
  return [
    { id:'recapIntro', target:null,
      title:'Vítej zpět!',
      text:'Vstup už máš postavený, takže tě nebudu znovu zdržovat stavěním — jen rychle shrnu to hlavní.' },
    { id:'recapHud', target:'#hudTop',
      title:'Horní lišta',
      text:'Rozpočet, příjem za hodinu, kapacita, bezpečnost a spokojenost fanoušků — všechno průběžně sleduj tady nahoře.' },
    { id:'recapTabs', target:'#hudBottom',
      title:'Spodní menu',
      text:'V Obchodu nakupuješ a stavíš, v Patrech odemykáš další podlaží a ve Statistikách vidíš čísla klubu do detailu.' },
    { id:'recapStaff', target:'#staffMgmtBtn',
      title:'Personál',
      text:'Zaměstnance najímáš v Obchodu (kategorie Personál) a přiřazuješ je ke konkrétní stavbě klepnutím na ni na hřišti a tlačítkem Přiřadit v jejím panelu.' },
    { id:'recapPause', target:'#pauseBtn',
      title:'Kdykoliv se vrátím',
      text:'Mě znovu najdeš tady v menu pauzy pod tlačítkem „Spustit průvodce“. Hodně štěstí! 🏟️' }
  ];
}

function tutorialCurrentStep(){ return tutorial.steps[tutorial.index] || null; }

function tutorialResolveTarget(step){
  if (!step || !step.target) return null;
  if (typeof step.target === 'function') return step.target();
  return document.querySelector(step.target);
}

function tutorialPositionSpot(target){
  if (!target){
    tutorialSpotEl.classList.remove('on');
    var vw = window.innerWidth, vh = window.innerHeight;
    tutorialSpotEl.style.left = (vw/2) + 'px';
    tutorialSpotEl.style.top = (vh/2) + 'px';
    tutorialSpotEl.style.width = '0px';
    tutorialSpotEl.style.height = '0px';
    return null;
  }
  var r = target.getBoundingClientRect();
  var pad = 8;
  tutorialSpotEl.classList.add('on');
  tutorialSpotEl.style.left = Math.max(0, r.left - pad) + 'px';
  tutorialSpotEl.style.top = Math.max(0, r.top - pad) + 'px';
  tutorialSpotEl.style.width = (r.width + pad*2) + 'px';
  tutorialSpotEl.style.height = (r.height + pad*2) + 'px';
  return r;
}

function tutorialPositionCard(rect){
  var vw = window.innerWidth, vh = window.innerHeight;
  var cw = tutorialCardEl.offsetWidth || 320, ch = tutorialCardEl.offsetHeight || 160;
  var left, top;
  if (!rect){
    left = (vw - cw) / 2;
    top = (vh - ch) / 2;
  } else {
    left = rect.left + rect.width/2 - cw/2;
    left = Math.max(12, Math.min(vw - cw - 12, left));
    var spaceBelow = vh - rect.bottom;
    var spaceAbove = rect.top;
    if (spaceBelow >= ch + 24 || spaceBelow >= spaceAbove){
      top = Math.min(vh - ch - 12, rect.bottom + 16);
    } else {
      top = Math.max(12, rect.top - ch - 16);
    }
  }
  tutorialCardEl.style.left = Math.max(12, left) + 'px';
  tutorialCardEl.style.top = Math.max(12, top) + 'px';
}

function tutorialReposition(){
  var step = tutorialCurrentStep();
  if (!step) return;
  var target = tutorialResolveTarget(step);
  var rect = tutorialPositionSpot(target);
  tutorialPositionCard(rect);
}

function tutorialRenderStep(){
  var step = tutorialCurrentStep();
  if (!step){ tutorialEnd(true); return; }
  if (step.onEnter && !step._entered){ step._entered = true; step.onEnter(); }
  tutorialTitleEl.textContent = step.title || '';
  tutorialTextEl.innerHTML = step.text || '';
  tutorialDotsEl.innerHTML = '';
  for (var i=0;i<tutorial.steps.length;i++){
    var dot = document.createElement('span');
    if (i===tutorial.index) dot.className = 'on';
    tutorialDotsEl.appendChild(dot);
  }
  var hardWait = !!step.waitFor;
  tutorialNextBtnEl.classList.toggle('hidden', hardWait);
  tutorialWaitHintEl.classList.toggle('hidden', !hardWait && !step.optionalWaitFor);
  tutorialSecondaryBtnEl.classList.toggle('hidden', !hardWait);
  tutorialReposition();
  // Některé cíle (např. #placeBanner nebo panely, co se zasouvají CSS
  // přechodem) nejsou na své konečné pozici hned — jeden dodatečný
  // přepočet o chvíli později zaručí, že spotlight/karta doladí polohu
  // na skutečně usazený prvek, ne na tu uprostřed animace.
  setTimeout((function(stepRef){ return function(){
    if (tutorial.active && tutorialCurrentStep() === stepRef) tutorialReposition();
  }; })(step), 320);
}

function tutorialGo(delta){
  tutorial.index += delta;
  if (tutorial.index < 0) tutorial.index = 0;
  if (tutorial.index >= tutorial.steps.length){ tutorialEnd(true); return; }
  tutorialRenderStep();
}

function tutorialSignal(key){
  if (!tutorial.active) return;
  var step = tutorialCurrentStep();
  if (!step) return;
  if (step.waitFor === key || step.optionalWaitFor === key) tutorialGo(1);
}

function tutorialReflow(){ if (tutorial.active) tutorialReposition(); }

/* ------------------------------------------------------------------
   v11 — PŘÍSNÝ ZAMČENÝ REŽIM (bod 1 zadání): dokud je tutoriál aktivní,
   kliknutí kamkoliv MIMO skutečný cíl aktuálního kroku (a mimo samotnou
   kartu průvodce) se zachytí v CAPTURE fázi na document a úplně se zruší
   (preventDefault + stopPropagation) — cílový prvek tak svůj onclick
   vůbec nedostane. Nepotřebuje to žádný blokující fullscreen div: karta
   (#tutorialCard) i „skutečný" cíl (element, na který krok čeká přes
   waitFor/optionalWaitFor) jsou z blokování vyjmuté kontrolou .contains(),
   takže tažení po 3D ploše (placení staveb) i scrollování seznamů funguje
   normálně dál — blokují se jen KLIKY na cizí tlačítka/záložky/položky.
   Čistě vysvětlující kroky (bez waitFor/optionalWaitFor) tak zamykají
   úplně všechno kromě tlačítka „Pokračovat" na kartě, i když daný prvek
   sám zůstává vizuálně zvýrazněný (spotlight) — hráč si ho jen prohlédne,
   ale omylem na něj neklikne (typicky nekoupí zvýrazněnou položku).
   Krok s tvrdým waitFor navíc pořád nabízí únikový „Přeskočit krok".
   -------------------------------------------------------------------- */
function tutorialGuardClick(e){
  if (!tutorial.active) return;
  var step = tutorialCurrentStep();
  if (!step) return;
  if (tutorialCardEl.contains(e.target)) return; // karta a její tlačítka fungují vždy
  var allowedEl = (step.waitFor || step.optionalWaitFor) ? tutorialResolveTarget(step) : null;
  if (allowedEl && (allowedEl === e.target || (allowedEl.contains && allowedEl.contains(e.target)))) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  tutorialNudge();
}
document.addEventListener('click', tutorialGuardClick, true);

function tutorialNudge(){
  tutorialCardEl.classList.remove('tutShake');
  void tutorialCardEl.offsetWidth; // restart CSS animace
  tutorialCardEl.classList.add('tutShake');
}

/* ------------------------------------------------------------------
   v11 — MANAŽERSKÉ OKNO PŘI POSTUPU NA LEVEL (bod 3 zadání): stejný
   Marek se ozve i mimo vedený tutoriál, kdykoliv hráč doopravdy postoupí
   na nový level (viz addXP), a shrne odměnu + co se nově odemklo. Fronta
   (managerPopupQueue) čeká, dokud běží tutoriál nebo je otevřený jiný
   fullscreen overlay (uvítací/pauza/směnárna/onboarding), aby se okna
   nikdy nepřekryla — flush se zkouší při každém zavření takového okna
   (viz collectBtn/resumeBtn/exchangeCloseBtn/tutorialEnd) i po zavření
   sebe sama, kdyby mezitím přibyl další level do fronty.
   -------------------------------------------------------------------- */
var managerPopupQueue = [];
function tutorialAnyBlockingOverlayOpen(){
  var ids = ['onboardOverlay','welcomeOverlay','pauseOverlay','exchangeOverlay','levelUpMgrOverlay'];
  for (var i=0;i<ids.length;i++){
    var el = document.getElementById(ids[i]);
    if (el && !el.classList.contains('hidden')) return true;
  }
  return false;
}
function queueManagerLevelUpPopup(fromLevel, toLevel, totalReward, unlocks){
  managerPopupQueue.push({ from: fromLevel, to: toLevel, reward: totalReward, unlocks: unlocks });
  tutorialManagerTryFlush();
}
function tutorialManagerTryFlush(){
  if (!managerPopupQueue.length) return;
  if (tutorial.active) return;
  if (tutorialAnyBlockingOverlayOpen()) return;
  showManagerLevelUpPopup(managerPopupQueue.shift());
}
function showManagerLevelUpPopup(data){
  document.getElementById('levelUpMgrLevel').textContent = 'Level ' + data.to + ' — ' + levelTitle(data.to);
  document.getElementById('levelUpMgrReward').textContent = '+' + fmtMoney(data.reward) + ' odměna ze Stadium Passu';
  var list = document.getElementById('levelUpMgrUnlocks');
  list.innerHTML = '';
  if (data.unlocks && data.unlocks.length){
    for (var i=0;i<data.unlocks.length;i++){
      var row = document.createElement('div');
      row.className = 'lvlUpUnlockRow';
      row.innerHTML = '<span class="ic">' + svgIcon('check', 12) + '</span><span>' + data.unlocks[i] + '</span>';
      list.appendChild(row);
    }
  } else {
    var empty = document.createElement('div');
    empty.className = 'lvlUpUnlockRow';
    empty.textContent = 'Zatím nic nového k odemčení — ale za pár levelů určitě bude!';
    list.appendChild(empty);
  }
  document.getElementById('levelUpMgrOverlay').classList.remove('hidden');
  AudioSys.playSfx('levelup'); hapticBridge('heavy'); // v23 (bod 3 zadání)
}
document.getElementById('levelUpMgrBtn').onclick = function(){
  document.getElementById('levelUpMgrOverlay').classList.add('hidden');
  tutorialManagerTryFlush(); // kdyby mezitím naskočilo víc levelů najednou
};

function tutorialEnd(markCompleted){
  tutorial.active = false;
  tutorialOverlayEl.classList.add('hidden');
  window.removeEventListener('resize', tutorialReflow);
  if (markCompleted){ state.tutorialCompleted = true; saveState(); }
  tutorialManagerTryFlush(); // v11 — fronta manažerských oken mohla čekat na konec tutoriálu
}

function startTutorialGuide(fresh){
  var full = !!fresh || !hasStarterEntrance();
  tutorial.steps = full ? TUT_FULL_STEPS() : TUT_RECAP_STEPS();
  tutorial.index = 0;
  tutorial.active = true;
  tutorialOverlayEl.classList.remove('hidden');
  window.addEventListener('resize', tutorialReflow);
  tutorialRenderStep();
}

tutorialNextBtnEl.onclick = function(){ tutorialGo(1); };
tutorialSecondaryBtnEl.onclick = function(){ tutorialGo(1); };
tutorialSkipXEl.onclick = function(){ tutorialEnd(true); };

function init(){
  renderStaticIcons();
  updateCameraProjection();
  window.addEventListener('resize', resizeAll);
  window.addEventListener('orientationchange', function(){ setTimeout(resizeAll, 200); });
  document.getElementById('rotateOverlay').classList.add('enabled');
  try{ if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function(){}); }catch(e){}

  var loaded = loadState();
  // v24 (databázový sync) — pokud rodičovská aplikace poslala BOOT s uloženým
  // stavem z Firestore (viz __remoteBootState níže) a je novější než ten
  // lokální (nebo lokální vůbec neexistuje — nové zařízení / smazaná data),
  // použijeme ho místo lokálního. Vždy si ho zároveň uložíme i lokálně, ať
  // je to od teď zdroj pravdy pro localStorage taky.
  var remoteBoot = window.__remoteBootState || null;
  if (remoteBoot && typeof remoteBoot.money === 'number'){
    try{
      var remoteState = migrateState(remoteBoot);
      if (!loaded || (remoteState.lastSaved||0) > (loaded.lastSaved||0)){
        loaded = remoteState;
      }
    }catch(e){ /* poškozený/neplatný remote stav — ignorujeme, jedeme s lokálním */ }
  }
  var offlineResult = null;
  if (loaded){ state = loaded; recompute(); offlineResult = applyOfflineEarnings(); saveState(); }
  else { state = defaultState(); ensureStarterPlacements(state); }
  autoUnlockFloors(); // pro staré uložené hry, které už level 9 mají, ale patro Exteriér ještě ne
  recompute();

  activeFloorId = 0;
  rebuildGround();
  rebuildBuildings();
  renderCatTabs();
  renderAll();
  renderFloorSwitcher();

  document.getElementById('loadingScreen').classList.add('hidden');

  if (!state.onboarded){
    onboardOverlay.classList.remove('hidden');
  } else if (offlineResult && offlineResult.euros > 0){
    var hrs = offlineResult.ms / 3600000;
    var hrsTxt = hrs < 1 ? Math.round(offlineResult.ms/60000) + ' min' : (Math.round(hrs*10)/10) + ' h';
    document.getElementById('earnedVal').textContent = '+' + fmtMoney(offlineResult.euros);
    document.getElementById('earnedSub').textContent = 'Zatímco jste byli offline (' + hrsTxt + '), váš stadion vydělal ' + fmtMoney(offlineResult.euros) + '.';
    welcomeOverlay.classList.remove('hidden');
  }

  saveState();
  lastTick = Date.now();
  requestAnimationFrame(loop);

  try{ window.parent.postMessage({ type:'READY' }, '*'); }catch(e){}
}

document.addEventListener('visibilitychange', function(){
  if (document.hidden){ saveState(); cloudSync(true); }
  else { lastTick = Date.now(); }
});
window.addEventListener('beforeunload', function(){ saveState(); cloudSync(true); });
window.addEventListener('pagehide', function(){ saveState(); cloudSync(true); });

// v24 (databázový sync) — hru nespouštíme okamžitě: počkáme (krátce) na
// BOOT zprávu od rodiče (StadiumTycoonScreen.tsx), která nese případný
// uložený stav z Firestore (playerData.stadiumTycoon). Rodič ji posílá
// hned po načtení iframu, takže žádné síťové zpoždění se nečeká — jen se
// vyhneme startu hry dřív, než tahle zpráva stihne dorazit. Když aplikace
// běží mimo náš React wrapper (např. přímé otevření souboru při vývoji),
// žádná BOOT zpráva nikdy nedorazí — proto je tu záložní timeout, aby hra
// naběhla i tak, čistě z localStorage.
var __booted = false;
function bootOnce(remoteState){
  if (__booted) return;
  __booted = true;
  window.__remoteBootState = remoteState || null;
  init();
}
window.addEventListener('message', function(e){
  var msg = e.data;
  if (msg && msg.type === 'BOOT'){
    bootOnce(msg.payload && msg.payload.remoteState);
  }
});
setTimeout(function(){ bootOnce(null); }, 400);
