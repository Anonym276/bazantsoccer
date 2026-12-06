// @ts-nocheck
/* eslint-disable */
import { bootItem } from '@/lib/catalog';
import * as THREE from 'three';
import { cloneCharacter, getMaterialsByName, findBone, BONES, MATERIAL_NAMES, getModelScale } from './mixamo-loader';
import { createAnimController } from './player-anim';

export const JERSEY_PRESETS = {
  home: { shirt: 0xff0000, pants: 0xff0000 },
  away: { shirt: 0x0000ff, pants: 0x0000ff },
  gk:   { shirt: 0x00ff00, pants: 0x00ff00 },
  ref:  { shirt: 0x14171c, pants: 0x14171c },
};

// If the Mixamo model appears to be facing backward once you see it in-game, flip this
// to Math.PI (engine.ts always drives `mesh.rotation.y` from the movement/facing vector;
// this constant is a one-time corrective offset baked into the model's own wrapper so we
// don't have to touch any of that facing logic).
const FACING_OFFSET = 0;

function seededRng(id) {
  const seed = id ? String(id).split('').reduce((a, b) => a + b.charCodeAt(0), 0) : 42;
  return (off = 0) => { const x = Math.sin(seed + off) * 10000; return x - Math.floor(x); };
}

const BOOT_PRESETS: Record<string, any> = {
  'classic-black': { color: 0x1a1a1a, shininess: 25 },
  'speed-neon':    { color: 0x00ff44, shininess: 60, emissive: 0x00cc22, emissiveIntensity: 0.25 },
  'fire-gold':     { color: 0xffd700, shininess: 90, emissive: 0x000000 },
  'ocean-blue':    { color: 0x00aaff, shininess: 45 },
};
const BOOT_COLORS = [0x1a1a1a, 0xdd2222, 0x2222cc, 0xee9900, 0xffffff];

// 2026-09-23 (EMERGENCY RESET, user request): the hard fallback below used to
// force-recolor every unmatched non-skin material when the shirt alias never matched,
// flattening the WHOLE body (including the parts of a shared skin+jersey material that
// were never actually jersey) to a solid color — combined with the FBX still loading
// under a throttled connection, that read on screen as fully invisible "ghost" players.
// Re-enabled now that the fallback (see tintGarmentTexture() below) paints team color only
// onto the actual jersey/shorts/socks/shoes UV footprint of a canvas-cloned texture instead
// of nuking material.map site-wide, so a real human face/hair/skin always survives even on
// a single-mesh export. Flip back to false if jersey coloring ever needs to be isolated
// again — no other code needs to change.
const COSMETICS_ENABLED = true;

// Simple hex-number -> "#rrggbb" CSS color string, used by tintGarmentTexture()'s canvas
// fillStyle below.
function hexToCss(hex: number): string {
  return '#' + (hex >>> 0).toString(16).padStart(6, '0').slice(-6);
}

// Cache of already-painted canvas textures, keyed by the SOURCE geometry (shared across
// every player clone — cloneCharacter() only clones bones/materials, not geometry, so all
// 22+ players/GKs of the same base model point at the literal same BufferGeometry object)
// plus the exact shirt/shorts color pair, so same-team players reuse one baked texture
// instead of re-rasterizing the whole mesh per player.
const _tintedTextureCache = new Map<string, THREE.CanvasTexture>();

// 2026-09-23 (user request, "FINÁLNÍ NEPRŮSTŘELNÉ OBARVENÍ DRESŮ"): this player_model.fbx
// export is a single mesh sharing ONE material across skin + jersey + shorts + socks +
// shoes, so recoloring "the shirt material" the normal way (m.color = ...) either misses
// entirely or — via the hard fallback this replaces — recolors the WHOLE body including the
// face. Instead: clone the mesh's existing baked texture onto an offscreen canvas, then for
// every triangle whose vertices sit in the jersey/shorts/socks/shoes height band of the
// model (same bind-pose Y-fraction bands mixamo-loader.ts's normalizeGarmentMaterialNames()
// classifies by), clip to that triangle's actual UV footprint and multiply-blend the team
// color on top — so folds/shading in the original texture stay visible under the color,
// and every pixel outside those UV triangles (face, hair, eyes, real skin, boot leather)
// is left byte-for-byte untouched. Returns true if it could paint (mesh had usable
// position+uv attributes), false otherwise so the caller can fall back to the simple path.
function tintGarmentTexture(mesh: any, material: any, bands: Array<{ min: number; max: number; hex: number }>): boolean {
  const tex = material.map;
  if (!tex || !tex.image || !mesh.geometry) return false;
  const geo = mesh.geometry;
  const posAttr = geo.attributes && geo.attributes.position;
  const uvAttr = geo.attributes && geo.attributes.uv;
  if (!posAttr || !uvAttr) return false;

  const cacheKey = `${geo.uuid}|${bands.map((b) => b.hex).join(',')}`;
  let cached = _tintedTextureCache.get(cacheKey);
  if (!cached) {
    const img = tex.image;
    const w = img.width || 1024, h = img.height || 1024;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    try { ctx.drawImage(img, 0, 0, w, h); } catch (e) { return false; }

    geo.computeBoundingBox();
    const minY = geo.boundingBox.min.y, maxY = geo.boundingBox.max.y;
    const totalH = Math.max(0.001, maxY - minY);

    const index = geo.index ? geo.index.array : null;
    const triCount = index ? index.length / 3 : Math.floor(posAttr.count / 3);

    const paintTri = (i0: number, i1: number, i2: number, hex: number) => {
      const ux0 = uvAttr.getX(i0) * w, uy0 = (1 - uvAttr.getY(i0)) * h;
      const ux1 = uvAttr.getX(i1) * w, uy1 = (1 - uvAttr.getY(i1)) * h;
      const ux2 = uvAttr.getX(i2) * w, uy2 = (1 - uvAttr.getY(i2)) * h;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ux0, uy0); ctx.lineTo(ux1, uy1); ctx.lineTo(ux2, uy2);
      ctx.closePath();
      ctx.clip();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = hexToCss(hex);
      const bx0 = Math.min(ux0, ux1, ux2), bx1 = Math.max(ux0, ux1, ux2);
      const by0 = Math.min(uy0, uy1, uy2), by1 = Math.max(uy0, uy1, uy2);
      ctx.fillRect(bx0 - 1, by0 - 1, (bx1 - bx0) + 2, (by1 - by0) + 2);
      ctx.restore();
    };

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index[t * 3] : t * 3;
      const i1 = index ? index[t * 3 + 1] : t * 3 + 1;
      const i2 = index ? index[t * 3 + 2] : t * 3 + 2;
      const y0 = posAttr.getY(i0), y1 = posAttr.getY(i1), y2 = posAttr.getY(i2);
      const centerFrac = ((y0 + y1 + y2) / 3 - minY) / totalH;
      const band = bands.find((b) => centerFrac >= b.min && centerFrac < b.max);
      if (band) paintTri(i0, i1, i2, band.hex);
    }

    cached = new THREE.CanvasTexture(canvas);
    cached.flipY = tex.flipY;
    cached.wrapS = tex.wrapS; cached.wrapT = tex.wrapT;
    if ('colorSpace' in tex) (cached as any).colorSpace = (tex as any).colorSpace;
    _tintedTextureCache.set(cacheKey, cached);
  }
  material.map = cached;
  material.needsUpdate = true;
  return true;
}

// Applies the game's cosmetic system (dres/trenýrky/štulpny/kopačky) to the named
// materials baked into player_model.fbx. Keeps the SAME public shape (team/isGK/isRef/
// cosmetics/awayCosmetics) the old procedural build used, so nothing calling
// createPlayerMesh() needs to know the model changed underneath it.
// Case-insensitive / partial-name matcher for a material's baked name against one of our
// MATERIAL_NAMES wants ("Ch38_Shirt" etc). Falls back to a substring match (e.g. "dres",
// "jersey", "shirt") in case the exporter used different naming on some export.
function materialMatches(matName, wanted) {
  if (!matName) return false;
  const a = matName.toLowerCase();
  const b = wanted.toLowerCase();
  if (a === b) return true;
  return a.includes(b) || b.includes(a);
}

// 2026-09-23 (ROOT CAUSE FOUND, "hráči jsou pořád šediví" — verified by actually parsing
// player_model.fbx in isolation): this export's 5 body-region meshes — the ones literally
// named "Ch38_Shirt", "Ch38_Shorts", "Ch38_Socks", "Ch38_Body", "Ch38_Shoes" — do NOT each
// carry their own material. All 5 share the exact same material, and that material's OWN
// name is "Ch38_body" (lowercase b) on every single one of them — confirmed via a direct
// FBXLoader.parse() dump, not guessed. Every previous pass here (including the canvas-UV
// tint fallback) matched on the MATERIAL name, so `isSkinMaterial("Ch38_body")` fired on
// the Shirt/Shorts/Socks/Shoes meshes too (their material is *also* named "Ch38_body") and
// added them to `seen` before the garment check ever ran — the game was quietly treating
// the jersey as skin and refusing to touch it, on every pass. The MESH's own name is the
// only reliable, unambiguous signal for which garment a given piece of geometry is.
// cloneCharacter() (mixamo-loader.ts) already clones a fresh material PER MESH before this
// ever runs, so recoloring by mesh identity here can never bleed onto a sibling mesh
// (skin included) even though they started from one shared material.
function garmentCategoryOf(meshName) {
  if (!meshName) return null;
  if (GARMENT_ALIASES.shirt.some((w) => materialMatches(meshName, w))) return 'shirt';
  if (GARMENT_ALIASES.shorts.some((w) => materialMatches(meshName, w))) return 'shorts';
  if (GARMENT_ALIASES.socks.some((w) => materialMatches(meshName, w))) return 'socks';
  if (GARMENT_ALIASES.shoes.some((w) => materialMatches(meshName, w))) return 'shoes';
  return null;
}

const GARMENT_ALIASES = {
  shirt: ['shirt', 'jersey', 'dres'],
  shorts: ['shorts', 'short', 'pant', 'trenýrky', 'trenyrky'],
  socks: ['socks', 'sock', 'štulpny', 'stulpny'],
  shoes: ['shoes', 'shoe', 'boot', 'kopačky', 'kopacky'],
};

// Skin/hair/eyes must NEVER be recolored — confirmed baked material names on
// player_model.fbx are Ch38_Body, Ch38_Hair, Ch38_Eyelashes (2026-09-23). Matched with the
// same materialMatches() substring test as the garments above so a real human face, hair
// and eyes always show through, even a differently-exported model that used near-name
// variants. Checked FIRST in applyCosmetics()'s traversal (before any garment match) and
// again as an exclusion in the hard fallback below, so a garment-detection miss can never
// turn a face into a flat plastic color.
const SKIN_ALIASES = ['body', 'skin', 'face', 'head', 'hair', 'eye', 'lash', 'brow', 'teeth', 'tongue', 'cornea'];
function isSkinMaterial(matName) {
  if (!matName) return false;
  return SKIN_ALIASES.some((w) => materialMatches(matName, w));
}

// Recolors the game's cosmetic system (dres/trenýrky/štulpny/kopačky) onto whichever
// named materials are baked into player_model.fbx (Mixamo "Ch38_*" skin set). We
// traverse the ACTUAL mesh tree here instead of going through a name→material lookup
// map: cloneCharacter() (mixamo-loader.ts) gives every mesh its OWN cloned material
// instance so team colors don't leak across player clones — which means several
// sub-meshes can legitimately share the same material NAME (e.g. torso + sleeves both
// named "Ch38_Shirt") while being entirely separate objects. A name-keyed map collapses
// those duplicates and only recolors whichever one happened to be visited last, leaving
// the rest of the garment on its default (grey) material — traversing and recoloring
// every matching mesh material directly is what actually reaches all of them.

// ── Kit pattern shader (2026-11-23): stripes/hoops/checker/sash/halves/shoulders + collar &
// sleeve-cuff trim, computed from the vertex's model-space position (no UV layout needed).
const KIT_PAT_ID: Record<string, number> = { plain: 0, stripes: 1, hoops: 2, checker: 3, sash: 4, halves: 5, shoulders: 6, pinstripes: 7, gradient: 8, chevron: 9, shoulderstripes: 10, diagonal: 11, band: 12 };
const BOOT_PAT_ID: Record<string, number> = { plain: 0, stripe: 1, twotone: 2, gradient: 3, camo: 4, hex: 5, zebra: 6, flame: 7 };
function applyBootShader(mat: any, mesh: any, trimHex: number, pattern: string) {
  const pat = BOOT_PAT_ID[pattern || 'plain'] || 0;
  const geo = mesh?.geometry; if (!mat || !geo || pat === 0) return;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox; const tc = new THREE.Color(trimHex);
  mat.onBeforeCompile = (shader: any) => {
    shader.uniforms.uBMin = { value: bb.min.clone() }; shader.uniforms.uBMax = { value: bb.max.clone() };
    shader.uniforms.uBTrim = { value: new THREE.Vector3(tc.r, tc.g, tc.b) }; shader.uniforms.uBPat = { value: pat };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBootPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBootPos = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBootPos; uniform vec3 uBMin; uniform vec3 uBMax; uniform vec3 uBTrim; uniform float uBPat;\nfloat bH(vec2 q){ return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }\nfloat bN(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(bH(i), bH(i + vec2(1,0)), f.x), mix(bH(i + vec2(0,1)), bH(i + vec2(1,1)), f.x), f.y); }')
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 sz = max(uBMax - uBMin, vec3(0.001)); vec3 n = (vBootPos - uBMin) / sz;
  // podélná osa = nejdelší rozměr
  float L = sz.x > sz.z ? n.x : n.z; float W = sz.x > sz.z ? n.z : n.x; float H = n.y;
  vec3 base = diffuseColor.rgb; vec3 c = base; float m = 0.0;
  if (uBPat < 1.5) m = smoothstep(0.46, 0.5, W) * (1.0 - smoothstep(0.58, 0.62, W));
  else if (uBPat < 2.5) m = smoothstep(0.48, 0.52, L);
  else if (uBPat < 3.5) { c = mix(base, uBTrim, smoothstep(0.2, 1.0, L)); m = 0.0; }
  else if (uBPat < 4.5) m = step(0.55, bN(vec2(L, W) * 7.0 + H * 3.0));
  else if (uBPat < 5.5) { vec2 q = vec2(L * 14.0, W * 14.0 + floor(L * 14.0) * 0.5); vec2 f = abs(fract(q) - 0.5); m = step(0.32, max(f.x * 0.866 + f.y * 0.5, f.y)); }
  else if (uBPat < 6.5) m = step(0.5, bN(vec2(L * 5.0 + W * 9.0, W * 3.0)) + 0.3 * sin(L * 28.0 + W * 6.0));
  else m = smoothstep(0.0, 0.4, 0.5 + 0.5 * sin(L * 14.0 - W * 10.0)) * smoothstep(0.5, 1.0, L);
  c = mix(c, uBTrim, m);
  diffuseColor.rgb = c;
}`);
  };
  mat.customProgramCacheKey = () => 'boot-shader-v1';
  mat.needsUpdate = true;
}

function applyKitShader(mat: any, mesh: any, kit: { pattern?: string; c2?: string; trim?: string; sleeve?: string; tone?: number }) {
  if (!mat || !kit) return;
  const pat = KIT_PAT_ID[kit.pattern || 'plain'] || 0;
  // vždy přidáme látkovou texturu a stínování švů, i u jednobarevného dresu bez lemů
  const geo = mesh.geometry;
  if (!geo) return;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const c2 = new THREE.Color(kit.c2 || '#ffffff');
  const trim = new THREE.Color(kit.trim || kit.c2 || '#ffffff');
  const hasTrim = kit.trim ? 1 : 0;
  const sl = new THREE.Color(kit.sleeve || '#000000'); const hasSl = kit.sleeve ? 1 : 0; const tone = kit.tone || 0;
  let hh = 7; for (const ch of String(kit.c2 || '') + String(kit.trim || '') + String(kit.pattern || '')) hh = (hh * 31 + ch.charCodeAt(0)) >>> 0; const crestId = hh % 6;
  mat.onBeforeCompile = (shader: any) => {
    shader.uniforms.uKMin = { value: bb.min.clone() };
    shader.uniforms.uKMax = { value: bb.max.clone() };
    shader.uniforms.uKC2 = { value: new THREE.Vector3(c2.r, c2.g, c2.b) };
    shader.uniforms.uKTrim = { value: new THREE.Vector3(trim.r, trim.g, trim.b) };
    shader.uniforms.uKPat = { value: pat };
    shader.uniforms.uKHasTrim = { value: hasTrim };
    shader.uniforms.uKSl = { value: new THREE.Vector3(sl.r, sl.g, sl.b) };
    shader.uniforms.uKHasSl = { value: hasSl };
    shader.uniforms.uKTone = { value: tone };
    shader.uniforms.uKCrest = { value: crestId };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vKitPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKitPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vKitPos; uniform vec3 uKMin; uniform vec3 uKMax; uniform vec3 uKC2; uniform vec3 uKTrim; uniform float uKPat; uniform float uKHasTrim; uniform vec3 uKSl; uniform float uKHasSl; uniform float uKTone; uniform float uKCrest;
float kPar(float v){ return mod(floor(v) + 1000.0, 2.0); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 p = vKitPos; vec3 base = diffuseColor.rgb; vec3 c = base;
  float yMid = (uKMin.y + uKMax.y) * 0.5;
  float halfW = max(abs(uKMin.x), abs(uKMax.x));
  float hgt = max(uKMax.y - uKMin.y, 1.0);
  float aa = 0.6;
  // vzory s vyhlazenými hranami (bez zubatých pruhů)
  if (uKPat > 0.5 && uKPat < 1.5) { float t = abs(fract(p.x / 15.0) - 0.5) * 15.0; c = mix(uKC2, base, smoothstep(3.75 - aa, 3.75 + aa, t)); }
  else if (uKPat > 1.5 && uKPat < 2.5) { float t = abs(fract(p.y / 13.0) - 0.5) * 13.0; c = mix(uKC2, base, smoothstep(3.25 - aa, 3.25 + aa, t)); }
  else if (uKPat > 2.5 && uKPat < 3.5) { c = mod(kPar(p.x / 7.0) + kPar(p.y / 7.0), 2.0) < 0.5 ? base : uKC2; }
  else if (uKPat > 3.5 && uKPat < 4.5) { float d = (p.x + (p.y - yMid)) * 0.7071; c = mix(uKC2, base, smoothstep(8.0 - aa, 8.0 + aa, abs(d))); }
  else if (uKPat > 4.5 && uKPat < 5.5) { c = mix(base, uKC2, smoothstep(-aa, aa, p.x)); }
  else if (uKPat > 5.5 && uKPat < 6.5) { c = mix(base, uKC2, smoothstep(uKMax.y - 15.0 - aa, uKMax.y - 15.0 + aa, p.y)); }
  else if (uKPat > 6.5 && uKPat < 7.5) { float t = abs(fract(p.x / 4.0) - 0.5) * 4.0; c = mix(uKC2, base, smoothstep(0.55 - 0.3, 0.55 + 0.3, t)); c = mix(base, c, 0.85); }
  else if (uKPat > 7.5 && uKPat < 8.5) { float g = clamp((uKMax.y - p.y) / hgt, 0.0, 1.0); c = mix(base, uKC2, smoothstep(0.25, 1.0, g)); }
  else if (uKPat > 8.5 && uKPat < 9.5) { float d = abs(p.x) * 0.9 + (yMid + hgt * 0.18 - p.y) * 0.0; float v = p.y - (yMid + hgt * 0.1 - abs(p.x) * 0.75); c = abs(v) < 6.0 ? uKC2 : (abs(v + 16.0) < 3.0 ? uKC2 : base); }
  else if (uKPat > 9.5 && uKPat < 10.5) { float sh = step(halfW * 0.55, abs(p.x)); float t = abs(fract((p.y - uKMax.y) / 7.0) - 0.5) * 7.0; c = mix(base, uKC2, sh * (1.0 - smoothstep(1.0 - aa, 1.0 + aa, t)) * step(uKMax.y - 24.0, p.y)); }
  else if (uKPat > 10.5 && uKPat < 11.5) { float d = (p.x + p.y) * 0.7071; float t = abs(fract(d / 14.0) - 0.5) * 14.0; c = mix(uKC2, base, smoothstep(3.5 - aa, 3.5 + aa, t)); }
  else if (uKPat > 11.5) { float b = smoothstep(-aa, aa, 10.0 - abs(p.y - (yMid + hgt * 0.12))); c = mix(base, uKC2, b); }
  if (uKHasSl > 0.5) c = mix(c, uKSl, smoothstep(halfW * 0.45 - aa, halfW * 0.45 + aa, abs(p.x)));
  if (uKTone > 0.5) {
    float tv = 0.0;
    if (uKTone < 1.5) tv = smoothstep(0.35, 0.65, abs(fract((p.x + p.y) / 4.0) - 0.5) * 2.0);
    else if (uKTone < 2.5) tv = smoothstep(0.4, 0.6, abs(fract((p.x + p.y) / 6.0) - 0.5) + abs(fract((p.x - p.y) / 6.0) - 0.5));
    else tv = smoothstep(0.3, 0.7, sin(p.x * 0.9 + sin(p.y * 0.5) * 2.0) * 0.5 + 0.5);
    c *= 0.93 + 0.1 * tv;
  }
  float zMid = (uKMin.z + uKMax.z) * 0.5;
  float front = step(zMid + 0.5, p.z);
  if (uKHasTrim > 0.5) {
    // límec jen kolem krku (dřív zabíral celé ramena)
    float neck = 1.0 - smoothstep(halfW * 0.10, halfW * 0.125, abs(p.x));
    if (p.y > uKMax.y - 6.0) c = mix(c, uKTrim, neck);
    // lem dole na sukni dresu
    c = mix(c, uKTrim, 0.85 * (1.0 - smoothstep(uKMin.y + 2.2, uKMin.y + 3.0, p.y)) * step(abs(p.x), halfW * 0.5));
    if (abs(p.x) > halfW * 0.82) c = uKTrim;                              // manžety rukávů
  }
  // znak klubu / země na levé straně hrudi (vpředu)
  {
    vec2 cc = vec2(halfW * 0.115, uKMax.y - hgt * 0.30); float R = hgt * 0.046;
    vec2 u = (vec2(p.x, p.y) - cc) / R;
    float hw = u.y > -0.2 ? 0.9 : 0.9 * (1.0 - (-0.2 - u.y) / 1.1);
    float ea = aa / R;
    float inside = (1.0 - smoothstep(hw - ea, hw, abs(u.x))) * (1.0 - smoothstep(1.0 - ea, 1.0, u.y)) * smoothstep(-1.3 - ea, -1.3, u.y);
    float inner2 = (1.0 - smoothstep(hw - 0.2 - ea, hw - 0.2, abs(u.x))) * (1.0 - smoothstep(0.8 - ea, 0.8, u.y)) * smoothstep(-1.1 - ea, -1.1, u.y);
    vec3 edge = mix(uKTrim, vec3(1.0), 0.6); vec3 fieldA = mix(uKC2, base, 0.1); vec3 fieldB = mix(edge, base, 0.15);
    float ch = 0.0;
    if (uKCrest < 0.5) ch = step(0.0, u.x);
    else if (uKCrest < 1.5) ch = step(abs(u.y + 0.05), 0.32);
    else if (uKCrest < 2.5) ch = step(abs(u.x + u.y * 0.9), 0.3);
    else if (uKCrest < 3.5) ch = step(abs(u.y - (0.25 - abs(u.x) * 0.8)), 0.2);
    else if (uKCrest < 4.5) ch = 1.0 - smoothstep(0.38 - ea, 0.38, length(u - vec2(0.0, 0.05)));
    else ch = step(abs(abs(u.x) - 0.45), 0.17) * step(-0.9, u.y);
    vec3 crest = mix(edge, mix(fieldA, fieldB, ch), inner2);
    c = mix(c, crest, inside * front);
  }
  // jemná pletená textura látky a stínování švů (realističtější než plochá barva)
  float weave = sin(p.x * 2.6) * sin(p.y * 2.6) * 0.5 + 0.5;
  c *= 0.965 + 0.05 * weave;
  float seam = smoothstep(halfW * 0.34, halfW * 0.38, abs(p.x)) * (1.0 - smoothstep(halfW * 0.38, halfW * 0.42, abs(p.x)));
  c *= 1.0 - 0.1 * seam;
  float hem = 1.0 - smoothstep(uKMin.y, uKMin.y + 6.0, p.y);
  c *= 1.0 - 0.12 * hem;
  diffuseColor.rgb = c;
}`);
  };
  mat.customProgramCacheKey = () => 'kit-shader-v6';
  mat.needsUpdate = true;
}

// 2026-11-26: rukávy / střih / délka štulpen (Locker Room → APPEARANCE). Model má dres i štulpny jako samostatné meshe
// v bind pose (paže podél osy X), takže délku řešíme discardem fragmentů v lokálních souřadnicích a střih
// mírným rozšířením trupu ve vertex shaderu. Navazuje na případný dřívější onBeforeCompile (kit shader).
function applyGarmentOptions(mat: any, mesh: any, o: { kind: 'shirt' | 'socks'; sleeve?: string; fit?: string; sock?: string }) {
  if (!mat || !mesh || !mesh.geometry) return;
  const geo = mesh.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const sleeveCut = 0; // krátké rukávy zrušeny (model má jen dlouhý rukáv)
  const fit = o.kind === 'shirt' ? (o.fit === 'tight' ? 0.93 : o.fit === 'loose' ? 1.1 : 1) : 1;
  const yFrac = 1; // délka ponožek zrušena
  if (!sleeveCut && fit === 1 && yFrac === 1) return;
  const halfW = Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x));
  const yCut = bb.min.y + (bb.max.y - bb.min.y) * yFrac;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (shader: any, renderer: any) => {
    if (prev) prev(shader, renderer);
    shader.uniforms.uGSleeve = { value: sleeveCut };
    shader.uniforms.uGFit = { value: fit };
    shader.uniforms.uGHalfW = { value: halfW };
    shader.uniforms.uGYCut = { value: yFrac < 1 ? yCut : 1e9 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGarPos; uniform float uGFit; uniform float uGHalfW;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vGarPos = position;
if (uGFit != 1.0 && abs(position.x) < uGHalfW * 0.34) { transformed.x *= uGFit; transformed.z *= uGFit; }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGarPos; uniform float uGSleeve; uniform float uGHalfW; uniform float uGYCut;')
      .replace('#include <color_fragment>', `#include <color_fragment>
if ((uGSleeve > 0.0 && abs(vGarPos.x) > uGHalfW * uGSleeve) || vGarPos.y > uGYCut) { diffuseColor.rgb = vec3(0.80, 0.56, 0.41); }`);
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey.call(mat) : '') + `|g${sleeveCut}_${fit}_${yFrac}`;
  mat.side = THREE.DoubleSide;
  mat.needsUpdate = true;
}

function applyCosmetics(root, { team, isGK, isRef, cosmetics, awayCosmetics, rng }) {
  const shirtHex = isRef ? JERSEY_PRESETS.ref.shirt
                 : isGK  ? JERSEY_PRESETS.gk.shirt
                 : team === 'H' ? (cosmetics?.shirtColor ? new THREE.Color(cosmetics.shirtColor).getHex() : JERSEY_PRESETS.home.shirt)
                 : (awayCosmetics?.shirtColor ? new THREE.Color(awayCosmetics.shirtColor).getHex() : JERSEY_PRESETS.away.shirt);
  const pantsHex = isRef ? JERSEY_PRESETS.ref.pants
                 : isGK  ? JERSEY_PRESETS.gk.pants
                 : team === 'H' ? (cosmetics?.pantsColor ? new THREE.Color(cosmetics.pantsColor).getHex() : JERSEY_PRESETS.home.pants)
                 : (awayCosmetics?.pantsColor ? new THREE.Color(awayCosmetics.pantsColor).getHex() : JERSEY_PRESETS.away.pants);

  const bootPreset = (team === 'H' && cosmetics?.selectedBoots)
    ? (BOOT_PRESETS[cosmetics.selectedBoots] || (() => { const b = bootItem(cosmetics.selectedBoots); return { color: new THREE.Color(b.main).getHex(), shininess: b.shininess, emissive: b.emissive ? new THREE.Color(b.main).getHex() : 0x000000, emissiveIntensity: b.emissive, trim: new THREE.Color(b.trim).getHex(), pattern: b.pattern || 'plain' }; })())
    : null;
  const randomBootHex = BOOT_COLORS[Math.floor(rng(5) * BOOT_COLORS.length)];

  const found = { shirt: false, shorts: false, socks: false, shoes: false };
  const seen = new Set(); // don't recolor the same shared material object twice

  // 2026-09-23 (CHIRURGICKÁ OPRAVA — Textil vs. Kůže): the previous "wide Y-span"
  // exception below used to let a material that matched isSkinMaterial() (e.g. the
  // single shared "Ch38_Body" material, which on THIS export covers real skin —
  // face/neck/hands/lower legs peeking out of the garments, not the garments
  // themselves) through to tintGarmentTexture() whenever the mesh carrying it spanned
  // more than half the character's height. That's exactly backwards: a skin mesh that
  // stretches from the head down to the hands/feet is BY DEFINITION wide, so the
  // exception fired on almost every real skin mesh, canvas-painting jersey/shorts/
  // sock/boot colors straight onto skin UV regions (hands ending up near-black from
  // the boot band) — and because tintGarmentTexture() returned true, it also set
  // found.shirt=true, which SKIPPED the real fallback pass further down that would
  // have painted the actual textile mesh. Net effect: skin got tinted, the real
  // dres/kraťasy mesh was left in its default (white) material — precisely the bug
  // reported from the screenshot. Fix: skin is excluded ALWAYS, full stop, no span
  // heuristic — and the untouched fallback below (which only ever considers
  // NON-skin, NOT-yet-matched materials) is what now actually reaches and paints the
  // real jersey/shorts/socks/shoes material.
  const bands = [
    { min: 0.55, max: 0.82, hex: shirtHex },
    { min: 0.35, max: 0.55, hex: pantsHex },
    { min: 0.13, max: 0.35, hex: 0xffffff }, // socks
    { min: -Infinity, max: 0.13, hex: bootPreset ? bootPreset.color : randomBootHex },
  ];

  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => {
      if (!m || seen.has(m)) return;
      seen.add(m);

      // Classify primarily by the MESH's own name (garmentCategoryOf() above) — see the
      // comment on that function for why this export can only be told apart this way (its
      // shirt/shorts/socks/shoes/body meshes all share one material, itself literally named
      // "Ch38_body"). Fall back to the material name for a differently-exported model that
      // *does* give each garment its own material.
      //
      // IMPORTANT: the garment check MUST run before the skin check, not after. This
      // model's material is named "Ch38_body" on every single garment mesh too (that's
      // the whole reason mesh-name classification is needed at all) — so checking
      // isSkinMaterial(m.name) unconditionally would match "body" on the Shirt/Shorts/
      // Socks/Shoes meshes exactly as it wrongly did before this fix, since their
      // material's name is indistinguishable from the real skin mesh's. Skin is only the
      // right conclusion when NEITHER name resolves to a real garment category.
      const cat = garmentCategoryOf(o.name) || garmentCategoryOf(m.name);
      if (!cat && (isSkinMaterial(o.name) || isSkinMaterial(m.name))) {
        // 2026-11-23: per-player skin tone variation (multiply tint) so players don't all look
        // identical. Only the body/skin mesh; hair/eyes/teeth are never touched.
        if (!isRef && /body|skin/i.test(o.name + ' ' + m.name) && !/hair|eye|lash|brow|teeth|tongue|cornea/i.test(o.name + ' ' + m.name) && m.color) {
          const tones = [0xffffff, 0xffffff, 0xf2d6c0, 0xe0b48f, 0xc99472, 0x9a6a4a, 0x6f4a35];
          m.color = new THREE.Color(tones[Math.floor(rng(11) * tones.length)]);
        }
        // 2026-11-27: vlasy (Ch38_hair) jsou v difuzní textuře skoro černé (průměr RGB ~11) a Phong materiál
        // z FBXLoaderu nemá lesk → ve hře vypadaly jako plochá černá čepice. Barvu/texturu nemění, jen přidává
        // teplý odlesk + jemné hnědé nasvícení (jako v Mixamo prohlížeči) a ostřejší okraj vlasů bez průhledných artefaktů.
        if (/hair/i.test(o.name + ' ' + m.name)) { // materiál 'Ch38_hair' sdílí vlasy i řasy (stačí jednou)
          if ('specular' in m) { m.specular = new THREE.Color(0x6b5a4c); m.shininess = 28; }
          if ('emissive' in m) { m.emissive = new THREE.Color(0x2b1d14); m.emissiveIntensity = 0.9; }
          m.transparent = false; m.alphaTest = 0.45; m.depthWrite = true; m.side = THREE.DoubleSide; m.needsUpdate = true;
        }
        return; // real face/hair/eyes — never touch
      }
      if (cat === 'shirt') {
        m.color = new THREE.Color(shirtHex);
        if (m.map) m.map = null; // avoid a baked placeholder texture muddying the flat team color
        if (!isGK && !isRef) {
          const kc = team === 'H' ? cosmetics : awayCosmetics;
          const kit = (kc?.kitPattern ? { pattern: kc.kitPattern, c2: kc.kitColor2, trim: kc.kitTrim, sleeve: kc.kitSleeve, tone: kc.kitTone } : null) || kc?.kit || null;
          applyKitShader(m, o, kit || { pattern: 'plain' });
        }
        if (team === 'H' && !isGK && !isRef && cosmetics) applyGarmentOptions(m, o, { kind: 'shirt', sleeve: cosmetics.sleeveLength, fit: (cosmetics as any).jerseyFit });
        found.shirt = true;
      } else if (cat === 'shorts') {
        m.color = new THREE.Color(pantsHex);
        if (m.map) m.map = null;
        found.shorts = true;
      } else if (cat === 'socks') {
        m.color = new THREE.Color(0xffffff);
        if (m.map) m.map = null;
        if (team === 'H' && !isGK && !isRef && cosmetics) applyGarmentOptions(m, o, { kind: 'socks', sock: (cosmetics as any).sockLength });
        found.socks = true;
      } else if (cat === 'shoes') {
        if (bootPreset) {
          m.color = new THREE.Color(bootPreset.color);
          if ('shininess' in m) m.shininess = bootPreset.shininess;
          if ('emissive' in m && bootPreset.emissive) {
            m.emissive = new THREE.Color(bootPreset.emissive);
            m.emissiveIntensity = bootPreset.emissiveIntensity ?? 1;
          }
          if ((bootPreset as any).pattern && (bootPreset as any).pattern !== 'plain') { try { applyBootShader(m, o, (bootPreset as any).trim, (bootPreset as any).pattern); } catch { /* */ } }
        } else {
          m.color = new THREE.Color(randomBootHex);
        }
        found.shoes = true;
      }
    });
  });

  if (typeof console !== 'undefined') {
    const missing = Object.keys(found).filter((k) => !found[k]);
    if (missing.length) console.warn(`[player-assets] no material matched for: ${missing.join(', ')} — jersey colors on player_model.fbx may need MATERIAL_NAMES/GARMENT_ALIASES updated`);
  }

  // FALLBACK (2026-09-23, canvas-tint rewrite): if the shirt (the main team-color tell)
  // never matched any material name/alias above -- this player_model.fbx export bakes ONE
  // shared material across the whole body, so there's no separate "shirt" material to
  // recolor at all -- paint the team/short/sock/boot colors straight onto a per-region UV
  // footprint of that shared material's own texture instead of recoloring the whole mesh
  // (see tintGarmentTexture() above for why). Bands match mixamo-loader.ts's
  // normalizeGarmentMaterialNames() classification (torso/shorts/socks/shoes by bind-pose
  // Y-fraction) so both stay in sync if that heuristic is ever retuned.
  if (!found.shirt) {
    // `bands` already computed once above -- no need to redeclare it here. Skin is
    // excluded unconditionally (see comment above the traversal loop), so this pass
    // only ever considers whatever non-skin material actually IS the jersey/shorts/
    // socks/shoes mesh — which is exactly the material that needs the canvas tint.
    let paintedAny = false;
    root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => {
        if (!m || seen.has(m)) return;
        if (isSkinMaterial(m.name)) { seen.add(m); return; } // never touch a face/hair/eye material
        seen.add(m);
        if (tintGarmentTexture(o, m, bands)) paintedAny = true;
      });
    });
    if (typeof console !== 'undefined') {
      console.info(paintedAny
        ? '[player-assets] shirt material never matched — canvas-tinted jersey/shorts/socks/boots directly onto the shared texture instead.'
        : '[player-assets] shirt material never matched and no mesh had a usable texture/UVs to canvas-tint — body left in its original (uncolored) Mixamo material.');
    }
  }

  // Sleeve length (long/short) can't be represented on the baked Mixamo shirt mesh
  // (no separate short/long-sleeve geometry) — sleeves always follow the jersey color
  // above, which is the visible part of this cosmetic that still applies.

  return found;
}

/** Výška hráče z karty (admin → „Výška (cm)“) → měřítko modelu. Jedno společné měřítko pro všechny hráče:
 *  REF_HEIGHT_CM = výška, při které má model své základní velikosti (1.0). Šířka postavy sleduje výšku jen z části. */
export const REF_HEIGHT_CM = 175;
export function bodyScaleFromHeight(heightCm?: number): { h: number; w: number } | null {
  const cm = Number(heightCm);
  if (!cm || cm < 80 || cm > 240) return null;
  const h = Math.max(0.72, Math.min(1.22, cm / REF_HEIGHT_CM));
  return { h, w: Math.pow(h, 0.4) };
}

export function createPlayerMesh({ team, isGK, role, scene, isRef, data, cosmetics, awayCosmetics }) {
  const rng = seededRng(data?.id);

  const root = cloneCharacter();
  root.rotation.y = FACING_OFFSET;
  // 2026-11-23: distinct body builds — height & width vary per player (seeded by id), keepers a bit taller
  if (!isRef) {
    const fromCard = bodyScaleFromHeight(data?.card?.heightCm ?? data?.heightCm);
    // výška z karty má přednost; bez ní (soupeři, staré karty) zůstává původní náhodná variace podle id
    const hh = fromCard ? fromCard.h : (isGK ? 1.03 : 0.95) + rng(21) * 0.1, ww = fromCard ? fromCard.w : 0.95 + rng(22) * 0.11;
    root.scale.set(root.scale.x * ww, root.scale.y * hh, root.scale.z * ww);
  }

  // Outer wrapper is what engine.ts treats as `p.mesh` — it sets position/position.y
  // (bob/lift) and rotation.y (facing) on it every frame, exactly like the old rig's
  // outer `group`.
  const group = new THREE.Group();
  group.add(root);
  group.visible = true;
  scene.add(group);

  if (COSMETICS_ENABLED) applyCosmetics(root, { team, isGK, isRef, cosmetics, awayCosmetics, rng });

  // ── Bone lookups — these are handed back under the SAME field names the old
  //    procedural rig used (lArm/rLeg/lKnee/...), so the thousands of lines of existing
  //    per-frame pose code in engine.ts (idle/run sway, kicks, slide tackle, all ~16
  //    procedural skill moves, GK dive tilt, celebrations, ...) keep working completely
  //    unchanged — they're just rotating real Mixamo bones now instead of primitive
  //    cylinder groups. ──
  const body   = findBone(root, BONES.spine);
  const head   = findBone(root, BONES.head);
  const lArm   = findBone(root, BONES.leftArm);
  const rArm   = findBone(root, BONES.rightArm);
  const lElbow = findBone(root, BONES.leftForeArm);
  const rElbow = findBone(root, BONES.rightForeArm);
  const lLeg   = findBone(root, BONES.leftUpLeg);
  const rLeg   = findBone(root, BONES.rightUpLeg);
  const lKnee  = findBone(root, BONES.leftLeg);
  const rKnee  = findBone(root, BONES.rightLeg);
  const lBoot  = findBone(root, BONES.leftFoot);
  const rBoot  = findBone(root, BONES.rightFoot);
  const spine1 = findBone(root, BONES.spine1);

  // Player number (back of shirt) + sponsor logo/text (front of shirt) — small decal
  // planes parented to the upper-spine bone, compensated for the model's auto-scale so
  // they read as a sensible real-world size regardless of the FBX's native units.
  const scaleComp = 1 / (getModelScale() || 1);
  let numberMesh = null;
  let sponsorMesh = null;
  function attachNumber(texture) {
    if (!spine1) return;
    if (numberMesh) { numberMesh.material.map = texture; numberMesh.material.needsUpdate = true; return; }
    const mat = new THREE.MeshLambertMaterial({ map: texture, transparent: true, alphaTest: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    // curved plane so the print wraps the back like a real shirt
    const geo = new THREE.PlaneGeometry(0.46 * scaleComp, 0.5 * scaleComp, 12, 1);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i) / scaleComp; pos.setZ(i, -(x * x * 0.6) * scaleComp); }
    geo.computeVertexNormals();
    numberMesh = new THREE.Mesh(geo, mat);
    numberMesh.position.set(0, 0.0 * scaleComp, -0.25 * scaleComp); numberMesh.renderOrder = 5;
    numberMesh.rotation.y = Math.PI;
    spine1.add(numberMesh);
  }
  if (team === 'H' && !isRef && !isGK && cosmetics && (cosmetics.sponsorLogoUrl || cosmetics.sponsorText) && spine1) {
    const can = document.createElement('canvas');
    can.width = 256; can.height = 128;
    const ctx = can.getContext('2d');
    if (ctx) {
      const shirtHex = cosmetics.shirtColor || '#ff0000';
      ctx.fillStyle = shirtHex;
      ctx.fillRect(0, 0, 256, 128);
      const logoTex = new THREE.CanvasTexture(can);
      const mat = new THREE.MeshBasicMaterial({ map: logoTex, transparent: true });
      sponsorMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.4 * scaleComp, 0.2 * scaleComp), mat);
      sponsorMesh.position.set(0, 0.12 * scaleComp, 0.15 * scaleComp);
      spine1.add(sponsorMesh);
      if (cosmetics.sponsorLogoUrl) {
        const img = new Image();
        img.src = cosmetics.sponsorLogoUrl;
        img.onload = () => {
          const asp = img.width / img.height, h = 80, w = h * asp;
          ctx.drawImage(img, 128 - w / 2, 64 - h / 2, w, h);
          logoTex.needsUpdate = true;
        };
      } else if (cosmetics.sponsorText) {
        ctx.fillStyle = 'white';
        ctx.font = 'bold 38px Arial';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(cosmetics.sponsorText.toUpperCase(), 128, 64);
        logoTex.needsUpdate = true;
      }
    }
  }

  const anim = createAnimController(root, isGK);

  return {
    group,
    root,
    body, head,
    lArm, rArm, lElbow, rElbow,
    lLeg, rLeg, lKnee, rKnee,
    // no separate calf bone in the Mixamo rig (shin IS the knee->ankle bone) — aliased so
    // any existing reference to lCalf/rCalf keeps a valid (harmless) object.
    lCalf: lKnee, rCalf: rKnee,
    lBoot, rBoot,
    anim,
    mixer: anim.mixer,
    animations: {},
    attachNumber,
  };
}

// Kept for compatibility (currently unused elsewhere) — recolors an already-built
// player's jersey/pants materials directly.
export function applyJerseyColor(rootOrGroup, colors) {
  const mats = getMaterialsByName(rootOrGroup);
  if (mats[MATERIAL_NAMES.shirt]) mats[MATERIAL_NAMES.shirt].color = new THREE.Color(colors.shirt);
  if (mats[MATERIAL_NAMES.shorts]) mats[MATERIAL_NAMES.shorts].color = new THREE.Color(colors.pants);
}
