'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import FcCard from '@/components/fc-card';
import type { Card } from '@/lib/definitions';
import { RankPips, TrainBar, DEFAULT_RANK_COLORS } from '@/components/card-ui';
import { SHAPE_LABEL, type LayoutItem, type ShapeKind, type CardTemplate, type CardElement, type LayoutKey, type ElementAnim } from '@/lib/card-templates';

const sel = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';
const LAYOUT_LABEL: Record<LayoutKey, string> = { ovr: 'OVR + pozice', pos: 'Pozice', name: 'Jméno', row: 'Vlajka + klub', badge: 'Odznak levelu' };
const ANIMS: [ElementAnim, string][] = [['none', 'žádná'], ['pulse', 'blikání'], ['float', 'vznášení'], ['spin', 'rotace'], ['twinkle', 'jiskření'], ['shine', 'záblesk']];

type Sel = { kind: 'layout'; key: LayoutKey } | { kind: 'el'; id: string } | null;

/** výchozí obdélník (střed + velikost) pro prvky layoutu v prostoru 200×260 */
function layoutBox(k: LayoutKey, t: CardTemplate): [number, number, number, number] {
  if (t.frameImage) {
    const fb = t.frameBadge || { x: 100, y: 240, s: 1 };
    switch (k) {
      case 'ovr': return [51, 57, 38, 34];
      case 'pos': return [51, 77, 30, 14];
      case 'name': return [100, 189, 150, 20];
      case 'row': return [100, 209, 52, 20];
      case 'badge': return [fb.x, fb.y, 28 * fb.s, 28 * fb.s];
      default: return [51, 57, 38, 34];
    }
  }
  switch (k) {
    case 'ovr': return [30, 50, 36, 44];
    case 'name': return [100, 186, 150, 22];
    case 'row': return [100, 208, 70, 22];
    case 'pos': return [30, 68, 26, 12];
    case 'badge': return [100, 241, 30, 30];
    default: return [30, 50, 36, 44];
  }
}
const uid = () => Math.random().toString(36).slice(2, 8);

async function fileToDataUrl(f: File, max = 256): Promise<string> {
  const url = URL.createObjectURL(f);
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  return c.toDataURL('image/png');
}

export function TemplateCanvas({ t, up, sample }: { t: CardTemplate; up: (p: Partial<CardTemplate>) => void; sample: Card }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [s, setS] = useState<Sel>(null);
  const [url, setUrl] = useState('');
  const els = t.elements || [];
  const setEls = (e: CardElement[]) => up({ elements: e });
  const patchEl = (id: string, p: Partial<CardElement>) => setEls(els.map(x => (x.id === id ? { ...x, ...p } : x)));
  const patchLay = (k: LayoutKey, p: Partial<LayoutItem>) => up({ layout: { ...(t.layout || {}), [k]: { ...(t.layout?.[k] || {}), ...p } } });
  const selEl = s?.kind === 'el' ? els.find(e => e.id === s.id) : undefined;

  // klávesy: Delete/Backspace = smazat (vlastní prvek) nebo skrýt (prvek karty); šipky = posun (Shift = větší krok)
  const kbRef = useRef<(e: KeyboardEvent) => void>(() => {});
  kbRef.current = (e: KeyboardEvent) => {
    if (!s) return;
    const tg = e.target as HTMLElement | null;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable)) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (s.kind === 'el') { setEls(els.filter(x => x.id !== s.id)); setS(null); } else patchLay(s.key, { hide: true });
      return;
    }
    const st = e.shiftKey ? 2 : 0.5; const d = e.key === 'ArrowLeft' ? [-st, 0] : e.key === 'ArrowRight' ? [st, 0] : e.key === 'ArrowUp' ? [0, -st] : e.key === 'ArrowDown' ? [0, st] : null;
    if (!d) return;
    e.preventDefault();
    if (s.kind === 'el') { const el = els.find(x => x.id === s.id); if (el) patchEl(el.id, { x: el.x + d[0], y: el.y + d[1] }); }
    else { const l = t.layout?.[s.key]; patchLay(s.key, { dx: (l?.dx || 0) + d[0], dy: (l?.dy || 0) + d[1] }); }
  };
  useEffect(() => { const h = (e: KeyboardEvent) => kbRef.current(e); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);

  const toSvg = (ev: React.PointerEvent) => {
    const svg = svgRef.current!; const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    const m = svg.getScreenCTM()!.inverse(); const r = pt.matrixTransform(m); return [r.x, r.y] as const;
  };
  const startDrag = (ev: React.PointerEvent, sl: NonNullable<Sel>) => {
    ev.preventDefault(); ev.stopPropagation(); setS(sl);
    (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
    const [sx, sy] = toSvg(ev);
    let ox = 0, oy = 0;
    if (sl.kind === 'layout') { const l = t.layout?.[sl.key]; ox = l?.dx || 0; oy = l?.dy || 0; }
    else { const e = els.find(x => x.id === sl.id)!; ox = e.x; oy = e.y; }
    const mv = (e: PointerEvent) => {
      const pt = svgRef.current!.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      const r = pt.matrixTransform(svgRef.current!.getScreenCTM()!.inverse());
      const nx = Math.round((ox + r.x - sx) * 2) / 2, ny = Math.round((oy + r.y - sy) * 2) / 2;
      if (sl.kind === 'layout') patchLayRef.current(sl.key, { dx: nx, dy: ny }); else patchElRef.current(sl.id, { x: nx, y: ny });
    };
    const end = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', end); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', end);
  };
  // aktuální verze patch funkcí (drag běží přes window listenery)
  const patchLayRef = useRef(patchLay); patchLayRef.current = patchLay;
  const patchElRef = useRef(patchEl); patchElRef.current = patchEl;

  const add = (e: Partial<CardElement>) => { const n: CardElement = { id: uid(), type: 'spark', x: 100, y: 100, w: 24, h: 24, anim: 'twinkle', layer: 'front', ...e }; setEls([...els, n]); setS({ kind: 'el', id: n.id }); };

  const box = (k: LayoutKey) => {
    const [cx, cy, w, h] = layoutBox(k, t); const l = t.layout?.[k]; const sc = l?.s ?? 1;
    return { x: cx + (l?.dx || 0) - (w * sc) / 2, y: cy + (l?.dy || 0) - (h * sc) / 2, w: w * sc, h: h * sc };
  };
  const elBox = (e: CardElement) => { const w = e.type === 'text' ? Math.max(12, (e.text || '').length * e.w * 0.6) : e.w; const h = e.type === 'text' ? e.w : e.type === 'spark' ? e.w : e.h; return { x: e.x - w / 2, y: e.y - h / 2, w, h }; };
  const outline = (b: { x: number; y: number; w: number; h: number }, on: boolean) => ({ x: b.x, y: b.y, width: b.w, height: b.h, fill: 'rgba(80,160,255,0.06)', stroke: on ? '#2f9bff' : 'rgba(255,255,255,.55)', strokeWidth: on ? 1.4 : 0.8, strokeDasharray: on ? undefined : '3 2', style: { cursor: 'move' as const } });

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Táhni rámečky na kartě (OVR, pozice, jméno, vlajka/klub, odznak) nebo vlastní prvky. Klávesa Delete smaže vybraný prvek, šipky ho posouvají (Shift = větší krok). Změny se ukládají tlačítkem „Uložit šablonu“ — u vestavěné šablony se přepíše výchozí vzhled (tlačítko „Vrátit výchozí“ vrátí původní).</p>
      <div className="relative mx-auto w-[300px] select-none touch-none">
        <FcCard card={{ ...sample, actionPhotoUrl: undefined }} template={t} variant="mini" level={30} rank={3} animated />
        <svg ref={svgRef} viewBox="0 0 200 260" className="absolute inset-0 h-full w-full" style={{ overflow: 'visible' }} onPointerDown={() => setS(null)}>
          {(['ovr', 'pos', 'name', 'row', 'badge'] as LayoutKey[]).map(k => !t.layout?.[k]?.hide && <rect key={k} {...outline(box(k), s?.kind === 'layout' && s.key === k)} onPointerDown={e => startDrag(e, { kind: 'layout', key: k })} />)}
          {els.map(e => <rect key={e.id} {...outline(elBox(e), s?.kind === 'el' && s.id === e.id)} onPointerDown={ev => startDrag(ev, { kind: 'el', id: e.id })} />)}
        </svg>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => add({ type: 'spark', w: 22, color: '#ffffff', anim: 'twinkle' })}>+ Jiskra</Button>
        <Button size="sm" variant="outline" onClick={() => add({ type: 'text', text: 'TEXT', w: 14, color: '#ffffff', anim: 'none' })}>+ Text</Button>
        <label className="inline-flex h-9 cursor-pointer items-center rounded-md border px-3 text-sm">+ Obrázek (soubor)
          <input type="file" accept="image/*" hidden onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) add({ type: 'image', href: await fileToDataUrl(f), w: 40, h: 40, anim: 'none' }); }} />
        </label>
      </div>
      <div className="flex gap-2">
        <Input placeholder="URL obrázku z internetu (https://…)" value={url} onChange={e => setUrl(e.target.value)} />
        <Button size="sm" variant="outline" disabled={!/^https?:\/\//.test(url)} onClick={() => { add({ type: 'image', href: url, w: 40, h: 40, anim: 'none' }); setUrl(''); }}>Přidat</Button>
      </div>

      {s?.kind === 'layout' && (() => { const l = t.layout?.[s.key]; const isText = s.key === 'ovr' || s.key === 'pos' || s.key === 'name'; const R = (label: string, v: number, min: number, max: number, step: number, k: keyof LayoutItem, def: number) => (
        <div><Label>{label} ({v.toFixed(2)})</Label><input type="range" min={min} max={max} step={step} className="w-full" value={v} onChange={e => patchLay(s.key, { [k]: Number(e.target.value) } as Partial<LayoutItem>)} onDoubleClick={() => patchLay(s.key, { [k]: def } as Partial<LayoutItem>)} /></div>); return (
        <div className="space-y-2 rounded-lg border p-3">
          <b className="text-sm">{LAYOUT_LABEL[s.key]}</b>
          {s.key === 'pos' && <p className="text-xs text-muted-foreground">Pozice se hýbe spolu s OVR, tady ji posuneš navíc.</p>}
          {R('Velikost', l?.s ?? 1, 0.2, 3, 0.05, 's', 1)}
          {R('Šířka (roztažení)', l?.sx ?? 1, 0.2, 3, 0.05, 'sx', 1)}
          {R('Výška (roztažení)', l?.sy ?? 1, 0.2, 3, 0.05, 'sy', 1)}
          {R('Natočení °', l?.rot ?? 0, -180, 180, 1, 'rot', 0)}
          {R('Průhlednost', l?.opacity ?? 1, 0.05, 1, 0.05, 'opacity', 1)}
          {isText && <div className="flex items-center gap-2"><Label>Barva textu</Label><input type="color" value={l?.color || t.text} onChange={e => patchLay(s.key, { color: e.target.value })} /><Button size="sm" variant="outline" onClick={() => patchLay(s.key, { color: undefined })}>podle šablony</Button></div>}
          {s.key === 'badge' && (
            <div className="space-y-2 border-t pt-2">
              <div><Label>Tvar odznaku</Label><select className={sel} value={t.badgeShape || 'hex'} onChange={e => up({ badgeShape: e.target.value as ShapeKind })}>{(Object.keys(SHAPE_LABEL) as ShapeKind[]).map(k => <option key={k} value={k}>{SHAPE_LABEL[k]}</option>)}</select></div>
              <div className="flex flex-wrap items-center gap-2">
                <Label>Okraj</Label><input type="color" value={t.badgeRing || '#e6b84a'} onChange={e => up({ badgeRing: e.target.value })} /><Button size="sm" variant="outline" onClick={() => up({ badgeRing: undefined })}>zlatý</Button>
                <Label>Výplň</Label><input type="color" value={t.badgeFill || '#1fbf5a'} onChange={e => up({ badgeFill: e.target.value })} /><Button size="sm" variant="outline" onClick={() => up({ badgeFill: undefined })}>podle ranku</Button>
                <Label>Číslo</Label><input type="color" value={t.badgeNum || '#fff8e0'} onChange={e => up({ badgeNum: e.target.value })} />
              </div>
              <div><Label>Velikost čísla ({t.badgeNumSize || 10.5})</Label><input type="range" min={6} max={18} step={0.5} className="w-full" value={t.badgeNumSize || 10.5} onChange={e => up({ badgeNumSize: Number(e.target.value) })} /></div>
            </div>)}
          <div className="flex flex-wrap gap-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!l?.hide} onChange={e => patchLay(s.key, { hide: e.target.checked })} /> skrýt</label>
            <Button size="sm" variant="outline" onClick={() => { const n = { ...(t.layout || {}) }; delete n[s.key]; up({ layout: n }); }}>Vrátit výchozí</Button>
            <Button size="sm" variant="destructive" onClick={() => patchLay(s.key, { hide: true })}>Smazat (Delete)</Button>
          </div>
        </div>); })()}

      {selEl && (
        <div className="space-y-2 rounded-lg border p-3">
          <b className="text-sm">Prvek: {selEl.type === 'image' ? 'obrázek' : selEl.type === 'text' ? 'text' : 'jiskra'}</b>
          {selEl.type === 'text' && <div><Label>Text</Label><Input value={selEl.text || ''} onChange={e => patchEl(selEl.id, { text: e.target.value })} /></div>}
          {selEl.type === 'image' && <div><Label>URL obrázku</Label><Input value={selEl.href?.startsWith('data:') ? '(nahraný soubor)' : selEl.href || ''} disabled={!!selEl.href?.startsWith('data:')} onChange={e => patchEl(selEl.id, { href: e.target.value })} /></div>}
          <div><Label>Velikost ({selEl.w})</Label><input type="range" min={6} max={160} className="w-full" value={selEl.w} onChange={e => { const w = Number(e.target.value); patchEl(selEl.id, selEl.type === 'image' ? { w, h: Math.round(w * (selEl.h / (selEl.w || 1))) } : { w }); }} /></div>
          <div><Label>Natočení ({selEl.rot || 0}°)</Label><input type="range" min={-180} max={180} className="w-full" value={selEl.rot || 0} onChange={e => patchEl(selEl.id, { rot: Number(e.target.value) })} /></div>
          <div><Label>Průhlednost ({(selEl.opacity ?? 1).toFixed(2)})</Label><input type="range" min={0.05} max={1} step={0.05} className="w-full" value={selEl.opacity ?? 1} onChange={e => patchEl(selEl.id, { opacity: Number(e.target.value) })} /></div>
          {selEl.type !== 'image' && <div className="flex items-center gap-2"><Label>Barva</Label><input type="color" value={selEl.color || '#ffffff'} onChange={e => patchEl(selEl.id, { color: e.target.value })} /></div>}
          <div className="grid grid-cols-2 gap-2">
            <div><Label>Animace</Label><select className={sel} value={selEl.anim || 'none'} onChange={e => patchEl(selEl.id, { anim: e.target.value as ElementAnim })}>{ANIMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div><Label>Vrstva</Label><select className={sel} value={selEl.layer || 'front'} onChange={e => patchEl(selEl.id, { layer: e.target.value as 'back' | 'front' })}><option value="front">nad vším</option><option value="back">pod texty a rámečkem</option></select></div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => add({ ...selEl, id: uid(), x: selEl.x + 8, y: selEl.y + 8 })}>Duplikovat</Button>
            <Button size="sm" variant="destructive" onClick={() => { setEls(els.filter(x => x.id !== selEl.id)); setS(null); }}>Smazat</Button>
          </div>
        </div>
      )}

      {(['ovr', 'pos', 'name', 'row', 'badge'] as LayoutKey[]).some(k => t.layout?.[k]?.hide) && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2 text-xs">
          <span className="text-muted-foreground">Skryté prvky:</span>
          {(['ovr', 'pos', 'name', 'row', 'badge'] as LayoutKey[]).filter(k => t.layout?.[k]?.hide).map(k => <Button key={k} size="sm" variant="outline" onClick={() => { patchLay(k, { hide: false }); setS({ kind: 'layout', key: k }); }}>+ {LAYOUT_LABEL[k]}</Button>)}
        </div>)}

      {t.frameImage && (() => { const W = t.frameWindow || { x: 28, y: 25, w: 145, h: 200 }; const fb = t.frameBadge || { x: 100, y: 240, s: 1 };
        const num = (label: string, v: number, min: number, max: number, step: number, set: (n: number) => void) => (<div><Label>{label} ({v})</Label><input type="range" min={min} max={max} step={step} className="w-full" value={v} onChange={e => set(Number(e.target.value))} /></div>);
        return (
          <details className="rounded-lg border p-3" open>
            <summary className="cursor-pointer text-sm font-semibold">Rám, okno fotky a základní poloha odznaku</summary>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {num('Okno X', W.x, 0, 100, 0.5, n => up({ frameWindow: { ...W, x: n } }))}
              {num('Okno Y', W.y, 0, 120, 0.5, n => up({ frameWindow: { ...W, y: n } }))}
              {num('Okno šířka', W.w, 40, 200, 0.5, n => up({ frameWindow: { ...W, w: n } }))}
              {num('Okno výška', W.h, 40, 240, 0.5, n => up({ frameWindow: { ...W, h: n } }))}
              {num('Odznak X', fb.x, 60, 140, 0.5, n => up({ frameBadge: { ...fb, x: n } }))}
              {num('Odznak Y', fb.y, 180, 260, 0.5, n => up({ frameBadge: { ...fb, y: n } }))}
              {num('Odznak velikost', fb.s, 0.4, 2.5, 0.05, n => up({ frameBadge: { ...fb, s: n } }))}
            </div>
            <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={!!t.photoAbove} onChange={e => up({ photoAbove: e.target.checked })} /> fotka nad rámem (pro rámy s plným oknem)</label>
          </details>); })()}

      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-semibold">Ukazatele v detailu hráče (rank up, trénink)</summary>
        <div className="mt-2 space-y-3">
          <div>
            <Label>Tvar rank-up značek</Label>
            <select className={sel} value={t.rankShape || 'tridown'} onChange={e => up({ rankShape: e.target.value as ShapeKind })}>{(Object.keys(SHAPE_LABEL) as ShapeKind[]).map(k => <option key={k} value={k}>{SHAPE_LABEL[k]}</option>)}</select>
            <div className="mt-2 flex flex-wrap items-center gap-2">{[0, 1, 2, 3, 4].map(i => <input key={i} type="color" title={`rank ${i + 1}`} value={t.rankColors?.[i] || DEFAULT_RANK_COLORS[i]} onChange={e => { const c = [...(t.rankColors?.length ? t.rankColors : DEFAULT_RANK_COLORS)]; c[i] = e.target.value; up({ rankColors: c }); }} />)}<Button size="sm" variant="outline" onClick={() => up({ rankColors: undefined })}>výchozí barvy</Button></div>
            <div><Label>Velikost ({(t.rankSize ?? 1).toFixed(2)}×)</Label><input type="range" min={0.5} max={2} step={0.05} className="w-full" value={t.rankSize ?? 1} onChange={e => up({ rankSize: Number(e.target.value) })} /></div>
            <div className="mt-1 rounded bg-black/60 p-2"><RankPips t={t} rank={3} max={5} size={26} /></div>
          </div>
          <div>
            <Label>Ukazatel tréninku</Label>
            <div className="grid grid-cols-2 gap-2">
              <select className={sel} value={t.trainStyle || 'bar'} onChange={e => up({ trainStyle: e.target.value as 'bar' | 'segments' | 'dots' })}><option value="bar">pruh</option><option value="segments">segmenty</option><option value="dots">tvary</option></select>
              <select className={sel} value={t.trainShape || 'circle'} disabled={(t.trainStyle || 'bar') !== 'dots'} onChange={e => up({ trainShape: e.target.value as ShapeKind })}>{(Object.keys(SHAPE_LABEL) as ShapeKind[]).map(k => <option key={k} value={k}>{SHAPE_LABEL[k]}</option>)}</select>
            </div>
            <div className="mt-2 flex items-center gap-2"><Label>Barva</Label><input type="color" value={t.trainColor || '#00ff85'} onChange={e => up({ trainColor: e.target.value })} /></div>
            <div className="mt-1 rounded bg-black/60 p-2 text-white"><TrainBar t={t} level={18} max={30} /></div>
          </div>
        </div>
      </details>
    </div>
  );
}
