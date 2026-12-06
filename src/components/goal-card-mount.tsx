'use client';

import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import FcCard from '@/components/fc-card';

let current: Root | null = null;

/** Zeštíhlená karta pro posílání online (bez zbytečností). */
export function slimCard(c: any) {
  if (!c) return undefined;
  const keep = ['id', 'name', 'overall', 'position', 'nationality', 'edition', 'templateId', 'imageUrl', 'actionPhotoUrl', 'photoTf', 'actionTf', 'clubId', 'stats', 'attack', 'defense', 'foot', 'weakFoot', 'skillMoves', 'lastName', 'nameSuffix', 'isGoalkeeper'];
  const o: any = {};
  keep.forEach(k => { if (c[k] !== undefined && c[k] !== null) o[k] = c[k]; });
  return JSON.parse(JSON.stringify(o));
}

/** Vykreslí skutečnou kartu hráče (animovanou, bez popisků) do prvku — použito při gólu. */
export function mountGoalCard(el: HTMLElement | null, card: any) {
  if (!el || !card) return false;
  try { const old = current; current = null; if (old) setTimeout(() => old.unmount(), 0); } catch {}
  const root = createRoot(el);
  current = root;
  root.render(<div style={{ width: '100%' }}><FcCard card={card} variant="mini" animated /></div>);
  el.classList.add('real'); el.parentElement?.classList.add('has-real-card');
  return true;
}

let _lineupRoots: Root[] = [];
/** Úvodní soupiska: vykreslí skutečné (nové) karty hráčů do připravených prvků. */
export function mountLineupCards(items: { el: HTMLElement; card: any }[]) {
  const old = _lineupRoots; _lineupRoots = [];
  setTimeout(() => old.forEach(r => { try { r.unmount(); } catch {} }), 0);
  for (const it of items) {
    if (!it.el || !it.card) continue;
    try {
      const root = createRoot(it.el);
      _lineupRoots.push(root);
      root.render(<div style={{ width: '100%' }}><FcCard card={it.card} variant="mini" animated={false} /></div>);
    } catch {}
  }
}
