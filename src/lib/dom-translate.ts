// ============================================================
//  Překladač zbylých natvrdo psaných textů (FC Mobile redesign).
//  Slovník src/locales/phrases.ts mapuje [cs,en,es,de]. Překládá textové uzly a
//  atributy placeholder/title/aria-label přímo v DOM (in-place nodeValue, takže React
//  zůstane konzistentní). Texty ze slovníku t() se nijak nemění.
// ============================================================
import { PHRASES as P1 } from '@/locales/phrases';
import { PHRASES2 } from '@/locales/phrases2';
import { PHRASES3 } from '@/locales/phrases3';
const PHRASES = [...P1, ...PHRASES2, ...PHRASES3];
import type { Lang } from '@/locales/translations';

const IDX: Record<Lang, number> = { cs: 0, en: 1, es: 2, de: 3 };
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

type Pat = { re: RegExp; names: string[]; tuple: readonly string[] };
let EXACT: Map<string, readonly string[]> | null = null;
let LOWER: Map<string, readonly string[]> = new Map();
let PATS: Pat[] = [];
const CACHE = new Map<string, string | null>();

function build() {
  EXACT = new Map(); LOWER = new Map(); PATS = [];
  for (const tup of PHRASES) {
    for (let li = 0; li < 4; li++) {
      const v = tup[li]; if (!v) continue;
      if (v.includes('{')) {
        const names = [...v.matchAll(/\{(\w+)\}/g)].map(m => m[1]);
        const src = norm(v).replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '(.+?)');
        try { PATS.push({ re: new RegExp('^' + src + '$'), names, tuple: tup }); } catch { /* */ }
      } else {
        const k = norm(v);
        if (!EXACT.has(k)) EXACT.set(k, tup);
        const lk = k.toLowerCase(); if (!LOWER.has(lk)) LOWER.set(lk, tup);
      }
    }
  }
}

export function translatePhrase(src: string, lang: Lang): string | null {
  if (!EXACT) build();
  const k = norm(src);
  if (!k || k.length < 2) return null;
  const ck = lang + '|' + k;
  if (CACHE.has(ck)) return CACHE.get(ck)!;
  const idx = IDX[lang];
  let res: string | null = null;
  const tup = EXACT!.get(k);
  if (tup) res = tup[idx] ?? null;
  else {
    const lt = LOWER.get(k.toLowerCase());
    if (lt && lt[idx]) res = k === k.toUpperCase() && /[A-Za-zÀ-ž]/.test(k) ? lt[idx].toUpperCase() : lt[idx];
    else {
      for (const p of PATS) {
        const m = k.match(p.re);
        if (!m) continue;
        const out = p.tuple[idx]; if (!out) break;
        const vals: Record<string, string> = {}; p.names.forEach((n, i) => { vals[n] = m[i + 1]; });
        res = out.replace(/\{(\w+)\}/g, (_, n) => vals[n] ?? '');
        break;
      }
    }
  }
  if (res == null && k.includes(' ') && k.length < 48) {
    // složenina z jednotlivých známých slov (např. "Neon Green Stripes", "FOREST KIT")
    const parts = k.split(' '); let ok = parts.length >= 2 && parts.length <= 4; const outp: string[] = [];
    for (const w of parts) {
      if (!ok) break;
      const t1 = EXACT!.get(w) || LOWER.get(w.toLowerCase());
      if (t1 && t1[idx] && !t1[idx].includes(' ')) outp.push(w === w.toUpperCase() ? t1[idx].toUpperCase() : t1[idx]);
      else ok = false;
    }
    if (ok) res = outp.join(' ');
  }
  if (CACHE.size > 5000) CACHE.clear();
  CACHE.set(ck, res);
  return res;
}

const origText = new WeakMap<Text, string>();
const lastSet = new WeakMap<Text, string>();
const ATTRS = ['placeholder', 'title', 'aria-label'];
const origAttr = new WeakMap<Element, Record<string, { o: string; s: string }>>();
let curLang: Lang = 'cs';
let obs: MutationObserver | null = null;
let pending = false;
const queue = new Set<Node>();

const skip = (el: Element | null) => {
  for (let e = el; e; e = e.parentElement) {
    const tag = e.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'CODE' || tag === 'NOSCRIPT') return true;
    if ((e as HTMLElement).dataset?.notranslate !== undefined || (e as HTMLElement).isContentEditable) return true;
  }
  return false;
};

function doText(n: Text) {
  const cur = n.nodeValue || '';
  let orig = origText.get(n);
  if (orig === undefined || lastSet.get(n) !== cur) { orig = cur; origText.set(n, cur); lastSet.delete(n); }
  if (!/[A-Za-zÀ-ž]/.test(orig)) return;
  if (skip(n.parentElement)) return;
  const tr = translatePhrase(orig, curLang);
  const lead = orig.match(/^\s*/)![0], trail = orig.match(/\s*$/)![0];
  const next = tr == null ? orig : lead + tr + trail;
  if (next !== cur) { n.nodeValue = next; }
  lastSet.set(n, next);
}

function doAttrs(el: Element) {
  let rec = origAttr.get(el);
  for (const a of ATTRS) {
    const v = el.getAttribute(a); if (v == null) continue;
    if (!rec) { rec = {}; origAttr.set(el, rec); }
    let r = rec[a];
    if (!r || r.s !== v) { r = { o: v, s: v }; rec[a] = r; }
    const tr = translatePhrase(r.o, curLang);
    const next = tr == null ? r.o : tr;
    if (next !== v) el.setAttribute(a, next);
    r.s = next;
  }
}

function walk(root: Node) {
  if (root.nodeType === 3) { doText(root as Text); return; }
  if (root.nodeType !== 1) return;
  const el = root as Element;
  if (skip(el)) return;
  doAttrs(el);
  const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n: Node | null = tw.nextNode();
  while (n) { if (n.nodeType === 3) doText(n as Text); else doAttrs(n as Element); n = tw.nextNode(); }
}

function flush() {
  pending = false;
  const items = [...queue]; queue.clear();
  for (const n of items) { try { if (n.isConnected) walk(n); } catch { /* */ } }
}

export function startDomTranslate(lang: Lang) {
  if (typeof document === 'undefined') return;
  curLang = lang;
  if (!obs) {
    obs = new MutationObserver(muts => {
      for (const m of muts) {
        if (m.type === 'characterData') queue.add(m.target);
        else if (m.type === 'attributes') queue.add(m.target);
        else m.addedNodes.forEach(n => queue.add(n));
      }
      if (!pending) { pending = true; requestAnimationFrame(flush); }
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  walk(document.body);
}

export function stopDomTranslate() { obs?.disconnect(); obs = null; }
