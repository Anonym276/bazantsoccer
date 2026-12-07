"use client";

import React, { useMemo, useRef, useState } from 'react';
import { doc, setDoc, deleteDoc, updateDoc, deleteField, type Firestore } from 'firebase/firestore';
import { useClubs, type Club } from '@/lib/clubs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import FcCard from '@/components/fc-card';
import { TemplateCanvas } from '@/components/admin/template-canvas';
import { CARD_EDITIONS, type Card } from '@/lib/definitions';
import { PLAYER_PRESETS, type PlayerPreset } from '@/lib/player-presets';
import { STAT_KEYS, STAT_LABEL, statLabelOf, STAT_CAP, posCategory, deriveOverall, deriveAttack, deriveDefense, getCardStats, footStarsOf, type CardStats, type Foot, type Stars } from '@/lib/card-model';
import { BUILTIN_TEMPLATES, EDITION_TO_TEMPLATE, allTemplates, newBlankTemplate, resolveTemplate, CARD_FRAMES, CARD_FX, CARD_PATTERNS, EVENT_EDITIONS, editionLabel, linkedTemplate, getEditionNames, type CardFrame, type CardFx, useCustomTemplates, type CardTemplate, type CardPattern, type CardOrnament, type CardShape, type CardTier } from '@/lib/card-templates';

const POSITIONS = ['GK', 'CB', 'LB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'LF', 'RF', 'CF', 'ST'];
const SIL = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 170"><circle cx="75" cy="52" r="30" fill="#d9b58f"/><path d="M20 170C20 108 44 92 75 92C106 92 130 108 130 170Z" fill="#3b5bdb"/></svg>`)}`;
const sel = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';

/** Zmenší nahraný obrázek (fotka hráče / erb) a vrátí data URL — drží dokument ve Firestore malý. */
async function fileToDataUrl(file: File, maxW: number, maxH: number, type = 'image/webp', q = 0.86): Promise<string> {
  const src = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(file); });
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new window.Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const k = Math.min(1, maxW / img.width, maxH / img.height);
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL(type, q);
}


/** Odstraní jednobarevné pozadí loga: zaplavení od okrajů barvou rohů (bílé/jednobarevné pozadí) + jemné vyhlazení hran. Už průhledné logo nechá být. */
async function removeLogoBackground(dataUrl: string, tol = 54): Promise<string> {
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new window.Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
  const w = img.width, h = img.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d')!; ctx.drawImage(img, 0, 0);
  const im = ctx.getImageData(0, 0, w, h); const d = im.data;
  const at = (x: number, y: number) => (y * w + x) * 4;
  const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
  if (corners.every(i => d[i + 3] < 12)) return dataUrl;                       // už je průhledné
  let br = 0, bg = 0, bb = 0; corners.forEach(i => { br += d[i]; bg += d[i + 1]; bb += d[i + 2]; }); br /= 4; bg /= 4; bb /= 4;
  const dist = (i: number) => Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
  const gone = new Uint8Array(w * h); const stack: number[] = [];
  const push = (x: number, y: number) => { const k = y * w + x; if (!gone[k] && dist(k * 4) < tol) { gone[k] = 1; stack.push(k); } };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (stack.length) {
    const k = stack.pop()!; const x = k % w, y = (k / w) | 0;
    if (x > 0) push(x - 1, y); if (x < w - 1) push(x + 1, y); if (y > 0) push(x, y - 1); if (y < h - 1) push(x, y + 1);
  }
  for (let k = 0; k < w * h; k++) if (gone[k]) d[k * 4 + 3] = 0;
  // jemné hrany: pixely sousedící s odstraněným pozadím, které se barvou blíží pozadí, zprůhlední částečně
  const out = new Uint8ClampedArray(d);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const k = y * w + x; if (gone[k]) continue;
    if (gone[k - 1] || gone[k + 1] || gone[k - w] || gone[k + w]) {
      const dd = dist(k * 4); if (dd < tol * 2) out[k * 4 + 3] = Math.round(Math.max(0, Math.min(255, ((dd - tol) / tol) * 255)));
    }
  }
  im.data.set(out); ctx.putImageData(im, 0, 0);
  return c.toDataURL('image/png');
}

const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Zmenší logo na max 160 px a uloží jako průhledné WebP — dokument game/config ve Firestore má limit 1 MB na všechny kluby dohromady. */
async function shrinkLogo(dataUrl: string, max = 160): Promise<string> {
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new window.Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
  const k = Math.min(1, max / img.width, max / img.height);
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.85);
}

type Draft = Card;
const blankDraft = (): Draft => ({
  id: '', name: '', imageUrl: '', attack: 10, defense: 10, overall: 10, price: 100, edition: 'basic',
  position: 'CM', foot: 'R', weakFoot: 3, leftFoot: 3, rightFoot: 5, skillMoves: 2, nationality: 'cz', templateId: '', photoFit: 'whole',
  stats: { pace: 20, shooting: 20, passing: 20, dribbling: 20, defending: 20, stamina: 25, strength: 20 },
});

function recompute(d: Draft): Draft {
  const stats = d.stats || getCardStats(d);
  const isGK = d.position === 'GK';
  const cat = posCategory(d.position, isGK);
  const auto = deriveOverall(stats, cat);
  const nm = d.lastName ? `${d.lastName}${d.nameSuffix ? ' ' + d.nameSuffix : ''}` : d.name;
  return { ...d, name: nm, stats, isGoalkeeper: isGK, overall: d.ovrLocked ? d.overall : auto, attack: deriveAttack(stats), defense: deriveDefense(stats) };
}


/* ---------- úprava fotky přímo v náhledu karty (posun / zoom / rotace) ---------- */
function PhotoStage({ draft, upd, tpl }: { draft: Draft; upd: (p: Partial<Draft>) => void; tpl: CardTemplate }) {
  const isAct = !!tpl.actionPhoto && !!draft.actionPhotoUrl;
  const key = isAct ? 'actionTf' : 'photoTf';
  const tf = (draft as any)[key] || { x: 0, y: 0, s: 1, r: 0 };
  const set = (p: Partial<typeof tf>) => upd({ [key]: { ...tf, ...p } } as any);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; k: number } | null>(null);
  return (
    <div className="space-y-2">
      <div className="mx-auto w-[300px] cursor-move touch-none select-none rounded-lg ring-1 ring-border"
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); const w = e.currentTarget.getBoundingClientRect().width; drag.current = { x: e.clientX, y: e.clientY, tx: tf.x, ty: tf.y, k: 200 / w }; }}
        onPointerMove={e => { const d = drag.current; if (d) set({ x: Math.round(d.tx + (e.clientX - d.x) * d.k), y: Math.round(d.ty + (e.clientY - d.y) * d.k) }); }}
        onPointerUp={() => { drag.current = null; }}>
        <FcCard card={{ ...draft, imageUrl: draft.photoUrl || draft.imageUrl || SIL }} variant="full" level={12} />
      </div>
      <p className="text-center text-xs text-muted-foreground">Táhni fotku myší/prstem v náhledu, velikost měň posuvníkem · „Celá fotka“ nic neořízne{isAct ? ' · upravuješ akční fotku' : ''}</p>
      <div className="grid grid-cols-[70px_1fr_40px] items-center gap-2 text-xs">
        <span>Velikost</span><input type="range" min={0.1} max={4} step={0.01} value={tf.s} onChange={e => set({ s: Number(e.target.value) })} /><span>{tf.s.toFixed(2)}</span>
        <span>Rotace</span><input type="range" min={-45} max={45} step={1} value={tf.r} onChange={e => set({ r: Number(e.target.value) })} /><span>{tf.r}°</span>
        <span>Posun X</span><input type="range" min={-200} max={200} step={1} value={tf.x} onChange={e => set({ x: Number(e.target.value) })} /><span>{tf.x}</span>
        <span>Posun Y</span><input type="range" min={-200} max={200} step={1} value={tf.y} onChange={e => set({ y: Number(e.target.value) })} /><span>{tf.y}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant={draft.photoFit === 'whole' ? 'default' : 'outline'} size="sm" onClick={() => upd({ photoFit: 'whole' } as any)}>Celá fotka (neořezávat)</Button>
        <Button variant={draft.photoFit !== 'whole' ? 'default' : 'outline'} size="sm" onClick={() => upd({ photoFit: 'fill' } as any)}>Vyplnit okno (ořez)</Button>
        <Button variant="outline" size="sm" onClick={() => upd({ [key]: undefined } as any)}>Obnovit původní pozici</Button>
      </div>
    </div>
  );
}

/* ======================= HRÁČI / KARTY ======================= */
function PlayersTab({ cards, customEditions, firestore, setIsLoading }: Props) {
  const { toast } = useToast();
  const custom = useCustomTemplates();
  const clubs = useClubs();
  const [q, setQ] = useState('');
  const [fEdition, setFEdition] = useState('');
  const [fPos, setFPos] = useState('');
  const [fFormat, setFFormat] = useState<'' | 'new' | 'old'>('');
  const [shown, setShown] = useState(48);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [presetQ, setPresetQ] = useState('');
  const oldCards = useMemo(() => Object.values(cards).filter(c => !(c.templateId || c.stats)).sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id)), [cards]);

  const editions = useMemo(() => Array.from(new Set([...CARD_EDITIONS, ...EVENT_EDITIONS, ...(customEditions || []), ...Object.keys(custom)])), [customEditions, custom]);
  const list = useMemo(() => Object.values(cards)
    .filter(c => (!q || `${c.name} ${c.id}`.toLowerCase().includes(q.toLowerCase())) && (!fEdition || (c.edition || 'basic') === fEdition)
      && (!fPos || c.position === fPos || (fPos === 'GK' && c.isGoalkeeper)) && !!(c.templateId || c.stats))
    .sort((a, b) => (b.overall || 0) - (a.overall || 0)), [cards, q, fEdition, fPos, fFormat]);

  const open = (c: Card) => { setIsNew(false); const r: any = undefined; const full = (r?.name || c.name || c.id).replace(/[-_]+/g, ' ').trim(); const parts = full.split(/\s+/); const lastN = c.lastName || (parts.length > 1 ? parts.slice(1).join(' ') : parts[0]); const firstN = c.firstName ?? (parts.length > 1 ? parts[0] : ''); setDraft(recompute({ ...c, firstName: firstN, lastName: lastN, name: c.name || c.id, position: r?.position || c.position || (c.isGoalkeeper ? 'GK' : 'CM'), foot: c.foot || 'R', weakFoot: c.weakFoot || 3, leftFoot: footStarsOf(c as any).L, rightFoot: footStarsOf(c as any).R, skillMoves: c.skillMoves || 2, photoUrl: c.photoUrl || c.imageUrl, ...(r || {}), stats: r?.stats || getCardStats(c as any), ...(!(c.templateId || c.stats) ? { photoUrl: undefined, imageUrl: undefined, actionPhotoUrl: undefined } : {}) } as any)); };
  const upd = (patch: Partial<Draft>) => setDraft(d => (d ? recompute({ ...d, ...patch }) : d));
  const setStat = (k: keyof CardStats, v: number) => setDraft(d => d && recompute({ ...d, stats: { ...(d.stats as CardStats), [k]: Math.max(1, Math.min(STAT_CAP, v || 1)) } }));

  const applyPreset = (pid: string) => {
    const pr: PlayerPreset | undefined = PLAYER_PRESETS.find(x => x.id === pid);
    if (!pr) return;
    const clubMatch = pr.club ? Object.values(clubs).find(c => fold(c.name.trim()) === fold(pr.club!.trim())) : undefined;
    const R = pr.rightFoot ?? 3, L = pr.leftFoot ?? 3;
    const st: any = {}; if (pr.stats) STAT_KEYS.forEach((k, i) => (st[k] = Math.max(1, Math.min(STAT_CAP, pr.stats![i]))));
    setDraft(d => d && recompute({
      ...d, id: pr.id, firstName: pr.firstName, lastName: pr.lastName, nameSuffix: '', name: pr.name,
      position: pr.position || d.position, nationality: pr.nationality || d.nationality,
      rightFoot: R as Stars, leftFoot: L as Stars, foot: L > R ? 'L' : 'R', weakFoot: Math.min(L, R) as Stars,
      skillMoves: (pr.skillMoves || d.skillMoves) as Stars,
      edition: pr.edition || d.edition || 'basic', templateId: '',
      clubId: clubMatch?.id, age: pr.age, heightCm: pr.heightCm, weightKg: pr.weightKg,
      ...(pr.stats ? { stats: st } : {}),
      ...(pr.overall ? { overall: pr.overall, ovrLocked: true } : { ovrLocked: false }),
    } as any));
  };

  const save = async () => {
    if (!draft || !firestore) return;
    const id = draft.id.trim();
    if (!id || !(draft.lastName || draft.name || '').trim()) { toast({ variant: 'destructive', title: 'Chyba', description: 'Vyplň ID a jméno.' }); return; }
    if (!draft.photoUrl && !draft.imageUrl) { toast({ variant: 'destructive', title: 'Chyba', description: 'Nahraj fotku hráče.' }); return; }
    if (isNew && cards[id]) { toast({ variant: 'destructive', title: 'Chyba', description: 'Karta s tímto ID už existuje.' }); return; }
    setIsLoading(true);
    try {
      const out: Card = { ...draft, id, imageUrl: draft.photoUrl || draft.imageUrl, templateId: draft.templateId || EDITION_TO_TEMPLATE[draft.edition || 'basic'] || draft.edition || 'common' };
      Object.keys(out).forEach(k => (out as any)[k] === undefined && delete (out as any)[k]);
      await setDoc(doc(firestore, 'cards', id), out);
      toast({ title: 'Uloženo', description: `Karta ${draft.name} (OVR ${out.overall}) byla uložena.` });
      setDraft(null);
    } catch (e) { console.error(e); toast({ variant: 'destructive', title: 'Chyba', description: 'Uložení se nepovedlo.' }); }
    finally { setIsLoading(false); }
  };
  const remove = async () => {
    if (!draft || !firestore) return;
    setIsLoading(true);
    try { await deleteDoc(doc(firestore, 'cards', draft.id)); toast({ title: 'Smazáno', description: draft.name }); setDraft(null); }
    catch { toast({ variant: 'destructive', title: 'Chyba', description: 'Smazání se nepovedlo.' }); }
    finally { setIsLoading(false); }
  };

  if (draft) {
    const tpl = resolveTemplate(draft.templateId || draft.edition, custom);
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Button variant="outline" onClick={() => setDraft(null)}>← Zpět na seznam</Button>
          <div className="flex gap-2">
            {!isNew && <Button variant="outline" onClick={() => { setIsNew(true); setDraft(d => d && { ...d, id: `${d.id}_kopie`, name: `${d.name} kopie` }); }}>Duplikovat</Button>}
            {!isNew && (
              <AlertDialog>
                <AlertDialogTrigger asChild><Button variant="destructive">Smazat</Button></AlertDialogTrigger>
                <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Smazat kartu {draft.name}?</AlertDialogTitle>
                  <AlertDialogDescription>Hráči, kteří ji vlastní, o ni přijdou ze sestav. Nejde vrátit zpět.</AlertDialogDescription></AlertDialogHeader>
                  <AlertDialogFooter><AlertDialogCancel>Zrušit</AlertDialogCancel><AlertDialogAction onClick={remove}>Smazat</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
              </AlertDialog>)}
            <Button onClick={save}>Uložit kartu</Button>
          </div>
        </div>
        <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
          <div className="space-y-5">
            {isNew && (
              <div className="rounded-lg border border-dashed p-3">
                <Label>Předvyplnit staty podle hráče (jméno, staty, výška, váha, klub… — bez fotky, ID si můžeš změnit)</Label>
<Input value={presetQ} onChange={e => setPresetQ(e.target.value)} placeholder="hledat jméno hráče…" />
                {presetQ.trim() && (
                  <div className="mt-2 max-h-56 overflow-y-auto rounded border">
                    {PLAYER_PRESETS.filter(x => fold(`${x.name} ${x.id}`).includes(fold(presetQ))).slice(0, 30).map(x => (
                      <button key={x.id} type="button" onClick={() => { applyPreset(x.id); setPresetQ(''); }} className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted">
                        <span>{x.name}</span>
                        <span className="text-xs text-muted-foreground">{x.position || ''}{x.overall ? ` · OVR ${x.overall}` : ''}</span>
                      </button>))}
                    {!PLAYER_PRESETS.some(x => fold(`${x.name} ${x.id}`).includes(fold(presetQ))) && <div className="px-3 py-2 text-sm text-muted-foreground">Nic nenalezeno</div>}
                  </div>)}
              </div>)}
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>ID karty</Label><Input value={draft.id} disabled={!isNew} onChange={e => upd({ id: e.target.value.replace(/\s+/g, '_') })} placeholder="messi_toty" /></div>
              <div><Label>Jméno (malé, jen v detailu)</Label><Input value={draft.firstName || ''} onChange={e => upd({ firstName: e.target.value })} placeholder="Tomáš" /></div>
              <div><Label>Příjmení (velké – na kartě a v zápase)</Label><Input value={draft.lastName || ''} onChange={e => upd({ lastName: e.target.value })} placeholder="Přikleňk" /></div>
              <div><Label>Doplněk za příjmením (volitelné, např. „T.“)</Label><Input value={draft.nameSuffix || ''} onChange={e => upd({ nameSuffix: e.target.value })} placeholder="T." /></div>
              <div className="flex items-end text-sm text-muted-foreground">Zobrazí se jako: <b className="ml-2 text-foreground">{(draft.name || '—').toUpperCase()}</b></div>
              <div><Label>Pozice</Label><select className={sel} value={draft.position} onChange={e => upd({ position: e.target.value })}>{POSITIONS.map(p => <option key={p}>{p}</option>)}</select></div>
              <div><Label>Národnost (ISO-2, např. cz, de, br)</Label><Input value={draft.nationality || ''} maxLength={2} onChange={e => upd({ nationality: e.target.value.toLowerCase() })} /></div>
              <div><Label>Edice</Label><select className={sel} value={draft.edition || 'basic'} onChange={e => upd({ edition: e.target.value })}>{editions.map(x => <option key={x} value={x}>{editionLabel(x, custom)}</option>)}</select></div>
              <div><Label>Design (šablona)</Label><select className={sel} value={draft.templateId || ''} onChange={e => upd({ templateId: e.target.value })}>
                <option value="">podle edice ({tpl.name})</option>{allTemplates(custom).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
              <div><Label>Levá noha (1–5 ★)</Label><select className={sel} value={draft.leftFoot ?? 3} onChange={e => { const L = Number(e.target.value) as Stars; const R = (draft.rightFoot ?? 3) as Stars; upd({ leftFoot: L, foot: L > R ? 'L' : 'R', weakFoot: Math.min(L, R) as Stars }); }}>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{'★'.repeat(n)}</option>)}</select></div>
              <div><Label>Pravá noha (1–5 ★) · silnější se určí sama</Label><select className={sel} value={draft.rightFoot ?? 3} onChange={e => { const R = Number(e.target.value) as Stars; const L = (draft.leftFoot ?? 3) as Stars; upd({ rightFoot: R, foot: L > R ? 'L' : 'R', weakFoot: Math.min(L, R) as Stars }); }}>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{'★'.repeat(n)}</option>)}</select></div>
              <div><Label>Skill moves (1–5 ★)</Label><select className={sel} value={draft.skillMoves} onChange={e => upd({ skillMoves: Number(e.target.value) as Stars })}>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{'★'.repeat(n)}</option>)}</select></div>
              <div><Label>Výška (cm) · určuje velikost hráče v zápase</Label><Input type="number" min={100} max={230} placeholder="např. 175" value={draft.heightCm ?? ''} onChange={e => upd({ heightCm: e.target.value ? Number(e.target.value) : undefined })} /></div>
              <div><Label>Věk</Label><Input type="number" min={5} max={60} value={draft.age ?? ''} onChange={e => upd({ age: e.target.value ? Number(e.target.value) : undefined })} /></div>
              <div><Label>Váha (kg)</Label><Input type="number" min={20} max={150} value={draft.weightKg ?? ''} onChange={e => upd({ weightKg: e.target.value ? Number(e.target.value) : undefined })} /></div>
              <div><Label>Cena v obchodě (coiny)</Label><Input type="number" value={draft.price} onChange={e => upd({ price: Number(e.target.value) })} /></div>
              <div><Label>Fotka hráče (ideálně výřez bez pozadí)</Label><Input type="file" accept="image/*" onChange={async e => { const f = e.target.files?.[0]; if (f) upd({ photoUrl: await fileToDataUrl(f, 420, 480) }); }} /></div>
              <div><Label>Klub (na kartě logo, v detailu hráče logo + název)</Label><select className={sel} value={draft.clubId || ''} onChange={e => upd({ clubId: e.target.value || undefined })}><option value="">— bez klubu —</option>{Object.values(clubs).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
              <div><Label>Akční fotka (pro edice s akční fotkou)</Label><Input type="file" accept="image/*" onChange={async e => { const f = e.target.files?.[0]; if (f) upd({ actionPhotoUrl: await fileToDataUrl(f, 560, 560) }); }} /></div>
            </div>
            <div className="rounded-lg border p-3 space-y-2">
              <div className="flex items-center justify-between"><b>Staty (1–{STAT_CAP})</b><span className="text-sm">OVR <b>{draft.overall}</b> · ATK {draft.attack} · DEF {draft.defense} </span></div>
              <div className="flex items-center gap-3 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={!!draft.ovrLocked} onChange={e => upd({ ovrLocked: e.target.checked })} /> zadat OVR ručně (1–30)</label>{draft.ovrLocked && <Input type="number" min={1} max={30} className="h-8 w-20 px-2" value={draft.overall} onChange={e => upd({ overall: Math.max(1, Math.min(30, Number(e.target.value) || 1)) })} />}{!draft.ovrLocked && <span className="text-muted-foreground">OVR se počítá automaticky ze statů a pozice</span>}</div>
              {STAT_KEYS.map(k => (
                <div key={k} className="grid grid-cols-[130px_1fr_64px] items-center gap-3">
                  <span className="text-sm">{statLabelOf(k, draft)}</span>
                  <input type="range" min={1} max={STAT_CAP} value={draft.stats![k]} onChange={e => setStat(k, Number(e.target.value))} />
                  <Input type="number" min={1} max={STAT_CAP} value={draft.stats![k]} onChange={e => setStat(k, Number(e.target.value))} className="h-8 px-2" />
                </div>))}
            </div>
          </div>
          <div className="space-y-3 lg:sticky lg:top-4 self-start">
            <PhotoStage draft={draft} upd={upd} tpl={tpl} />
            <div className="mx-auto w-[150px]"><FcCard card={{ ...draft, imageUrl: draft.photoUrl || draft.imageUrl || SIL }} variant="mini" /></div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[200px] flex-1"><Label>Hledat hráče</Label><Input value={q} onChange={e => { setQ(e.target.value); setShown(48); }} placeholder="jméno nebo ID…" /></div>
        <div><Label>Edice</Label><select className={sel} value={fEdition} onChange={e => setFEdition(e.target.value)}><option value="">všechny</option>{editions.map(x => <option key={x} value={x}>{editionLabel(x, custom)}</option>)}</select></div>
        <div><Label>Pozice</Label><select className={sel} value={fPos} onChange={e => setFPos(e.target.value)}><option value="">všechny</option>{POSITIONS.map(x => <option key={x}>{x}</option>)}</select></div>
        <Button onClick={() => { setIsNew(true); setDraft(recompute(blankDraft())); }}>+ Nová karta</Button>
      </div>
      <div className="rounded-lg border p-3">
        <b className="text-sm">Hráči pro předvyplnění nové karty ({PLAYER_PRESETS.length}) — klikni na jméno, vyplní se staty a údaje (bez fotky)</b>
        <div className="mt-2 grid max-h-72 grid-cols-2 gap-1 overflow-y-auto sm:grid-cols-3 lg:grid-cols-4">
          {PLAYER_PRESETS.filter(x => !q || fold(`${x.name} ${x.id}`).includes(fold(q))).map(x => (
            <button key={x.id} type="button" onClick={() => { setIsNew(true); setDraft(recompute(blankDraft())); setTimeout(() => applyPreset(x.id), 0); }} className="flex items-center justify-between gap-2 rounded border px-2 py-1.5 text-left text-sm hover:bg-muted">
              <span className="truncate">{x.name}</span><span className="shrink-0 text-xs text-muted-foreground">{x.position || ''}{x.overall ? ` · ${x.overall}` : ''}</span>
            </button>))}
          {!PLAYER_PRESETS.some(x => !q || fold(`${x.name} ${x.id}`).includes(fold(q))) && <div className="col-span-full text-sm text-muted-foreground">Nikdo nenalezen</div>}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{list.length} karet</p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
        {list.slice(0, shown).map(c => (
          <button key={c.id} onClick={() => open(c)} className="text-left rounded-lg p-1 hover:bg-muted/50 transition">
            {c.templateId || c.stats
              ? <FcCard card={c} variant="mini" animated={false} />
              : <div className="aspect-[200/260] overflow-hidden rounded-lg border bg-zinc-800"><img src={c.imageUrl} alt={c.name} className="h-full w-full object-contain" /></div>}
            <div className="mt-1 truncate text-xs font-medium">{c.name || c.id}</div>
            <div className="text-[11px] text-muted-foreground">{c.edition || 'basic'} · OVR {c.overall}{!(c.templateId || c.stats) && ' · starý'}</div>
          </button>))}
      </div>
      {shown < list.length && <Button variant="outline" onClick={() => setShown(s => s + 48)}>Zobrazit dalších 48</Button>}
    </div>
  );
}

/* ======================= ŠABLONY (DESIGNY) ======================= */
function ColorRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <label className="flex items-center justify-between gap-2 text-sm"><span>{label}</span><span className="flex items-center gap-1"><input type="color" value={value} onChange={e => onChange(e.target.value)} className="h-7 w-10 cursor-pointer" /><Input className="h-7 w-24 px-1 text-xs" value={value} onChange={e => onChange(e.target.value)} /></span></label>;
}

function TemplatesTab({ firestore, setIsLoading, liveEvents, customEditions }: Pick<Props, 'firestore' | 'setIsLoading' | 'liveEvents' | 'customEditions'>) {
  const { toast } = useToast();
  const custom = useCustomTemplates();
  const [t, setT] = useState<CardTemplate | null>(null);
  const [isNewTpl, setIsNewTpl] = useState(false);
  const up = (p: Partial<CardTemplate>) => setT(x => (x ? { ...x, ...p } : x));
  const tuple = <K extends 'bg' | 'border'>(k: K, i: number, v: string) => setT(x => { if (!x) return x; const a = [...x[k]] as any; a[i] = v; return { ...x, [k]: a }; });
  const sample: Card = { id: 'preview', name: 'Příklad', overall: 27, imageUrl: SIL, attack: 20, defense: 12, price: 0, position: 'ST', nationality: 'cz', stats: { pace: 46, shooting: 50, passing: 38, dribbling: 44, defending: 12, stamina: 33, strength: 29 } };

  const save = async () => {
    if (!t || !firestore) return;
    setIsLoading(true);
    try {
      let ed = t.editionId ?? '';
      let eds = customEditions || [];
      if (ed === '__new__') { ed = slugEd(t.name); while (allEditionIds(eds).includes(ed)) ed += '_2'; eds = [...eds, ed]; }
      if (ed) { await linkEdition(firestore, t, ed, t.name, custom); await writeEditionConfig(firestore, eds, { ...getEditionNames(), [ed]: t.name }); }
      else await setDoc(doc(firestore, 'cardTemplates', t.id), JSON.parse(JSON.stringify({ ...t, editionId: '' })));
      toast({ title: 'Šablona uložena', description: `${t.name} — karty se přepíšou hned, bez update aplikace.` }); setT(null);
    } catch (e) { console.error(e); toast({ variant: 'destructive', title: 'Chyba', description: 'Uložení šablony se nepovedlo (zkontroluj Firestore pravidla pro cardTemplates).' }); }
    finally { setIsLoading(false); }
  };
  const del = async () => {
    if (!t || !firestore) return;
    setIsLoading(true);
    try { await deleteDoc(doc(firestore, 'cardTemplates', t.id)); toast({ title: 'Šablona smazána', description: BUILTIN_TEMPLATES.some(b => b.id === t.id) ? 'Vrátila se vestavěná verze.' : t.name }); setT(null); }
    catch { toast({ variant: 'destructive', title: 'Chyba', description: 'Smazání se nepovedlo.' }); }
    finally { setIsLoading(false); }
  };

  if (t) return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={() => setT(null)}>← Zpět na šablony</Button>
        <div className="flex gap-2">
          {!isNewTpl && custom[t.id] && <Button variant="destructive" onClick={del}>{BUILTIN_TEMPLATES.some(b => b.id === t.id) ? 'Vrátit výchozí' : 'Smazat'}</Button>}
          <Button onClick={save}>Uložit šablonu</Button>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 rounded-lg border p-3">
            <div><Label>Název</Label><Input value={t.name} onChange={e => up({ name: e.target.value })} /></div>
            <div><Label>ID (použij ho v edici/kartě)</Label><Input value={t.id} disabled={!isNewTpl} onChange={e => up({ id: e.target.value.replace(/\s+/g, '_').toLowerCase() })} /></div>
            <div><Label>Edice (propojení – název se synchronizuje)</Label><select className={sel} value={t.editionId ?? editionOfTemplate(t, custom, customEditions)} onChange={e => up({ editionId: e.target.value })}>
              <option value="">— žádná edice —</option><option value="__new__">+ nová edice (podle názvu šablony)</option>
              {allEditionIds(customEditions).map(x => <option key={x} value={x}>{editionLabel(x, custom)}</option>)}</select></div>
            <div><Label>Tvar karty</Label><select className={sel} value={t.shape} onChange={e => up({ shape: e.target.value as CardShape })}><option value="classic">Klasický (špička)</option><option value="rounded">Zaoblený</option></select></div>
            <div><Label>Tloušťka rámečku ({t.borderWidth ?? 4})</Label><input type="range" min={2} max={8} step={0.5} className="w-full" value={t.borderWidth ?? 4} onChange={e => up({ borderWidth: Number(e.target.value) })} /></div>
          </div>
          <div className="space-y-2 rounded-lg border p-3">
            <b className="text-sm">Barvy</b>
            <ColorRow label="Pozadí – nahoře" value={t.bg[0]} onChange={v => tuple('bg', 0, v)} />
            <ColorRow label="Pozadí – střed" value={t.bg[1]} onChange={v => tuple('bg', 1, v)} />
            <ColorRow label="Pozadí – dole" value={t.bg[2]} onChange={v => tuple('bg', 2, v)} />
            <ColorRow label="Rámeček – světlá" value={t.border[0]} onChange={v => tuple('border', 0, v)} />
            <ColorRow label="Rámeček – tmavá" value={t.border[1]} onChange={v => tuple('border', 1, v)} />
            <ColorRow label="Text (OVR, jméno)" value={t.text} onChange={v => up({ text: v })} />
            <ColorRow label="Text (staty)" value={t.subText} onChange={v => up({ subText: v })} />
          </div>
          <div className="space-y-2 rounded-lg border p-3">
            <b className="text-sm">Vzor a ozdoby</b>
            <div><Label>Vzor pozadí</Label><select className={sel} value={t.pattern} onChange={e => up({ pattern: e.target.value as CardPattern })}>{CARD_PATTERNS.map(x => <option key={x}>{x}</option>)}</select></div>
            <ColorRow label="Barva vzoru" value={t.patternColor} onChange={v => up({ patternColor: v })} />
            <div><Label>Průhlednost vzoru ({t.patternOpacity.toFixed(2)})</Label><input type="range" min={0} max={1} step={0.01} className="w-full" value={t.patternOpacity} onChange={e => up({ patternOpacity: Number(e.target.value) })} /></div>
            <div><Label>Rám / ozdoba</Label><select className={sel} value={t.frame || 'plain'} onChange={e => up({ frame: e.target.value as CardFrame })}>{CARD_FRAMES.map(x => <option key={x}>{x}</option>)}</select></div>
            <ColorRow label="Barva ozdob (akcent)" value={t.accent || t.border[0]} onChange={v => up({ accent: v })} />
            <div><Label>Barvy podle (přebije barvy výše)</Label><select className={sel} value={t.dynamic || ''} onChange={e => up({ dynamic: (e.target.value || undefined) as any })}><option value="">— vlastní barvy —</option><option value="nation">vlajky země karty</option><option value="club">barev klubu karty</option></select></div>
            <div className="space-y-1 rounded border border-dashed p-2">
              <Label>Hotové pozadí z obrázku (přes celou kartu)</Label>
              {t.bgImage && <img src={t.bgImage} alt="" className="h-24 rounded border" />}
              <div className="flex gap-2">
                <label className="cursor-pointer rounded border px-2 py-1 text-sm">Nahrát obrázek<input type="file" accept="image/*" hidden onChange={async e => {
                  const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
                  const url = URL.createObjectURL(f);
                  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
                  const k = Math.min(1, 560 / img.width); const c = document.createElement('canvas');
                  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
                  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
                  up({ bgImage: c.toDataURL('image/jpeg', 0.86) });
                }} /></label>
                {t.bgImage && <button type="button" className="rounded border px-2 py-1 text-sm" onClick={() => up({ bgImage: undefined })}>Odebrat</button>}
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!t.actionPhoto} onChange={e => up({ actionPhoto: e.target.checked })} /> akční fotka (velká, mírně nakloněná)</label>
          </div>
          <div className="space-y-2 rounded-lg border p-3">
            <b className="text-sm">Efekty</b>
            <ColorRow label="Záře kolem karty" value={t.glow || '#000000'} onChange={v => up({ glow: v })} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!t.glow} onChange={e => up({ glow: e.target.checked ? (t.glow && t.glow !== '#000000' ? t.glow : '#ffd75a') : undefined })} /> zapnout záři</label>
            <div className="grid grid-cols-2 gap-1">{CARD_FX.map(f => <label key={f} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!t.fx?.includes(f)} onChange={e => up({ fx: e.target.checked ? [...(t.fx || []), f] : (t.fx || []).filter(x => x !== f) })} /> {f}</label>)}</div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!t.holo} onChange={e => up({ holo: e.target.checked })} /> duhový holo povrch</label>
            <div><Label>Světlo za fotkou ({(t.spotlight ?? 0.3).toFixed(2)})</Label><input type="range" min={0} max={0.8} step={0.01} className="w-full" value={t.spotlight ?? 0.3} onChange={e => up({ spotlight: Number(e.target.value) })} /></div>
          </div>
        </div>
        <div className="space-y-3 lg:sticky lg:top-4 self-start">
          <details className="rounded-lg border p-3" open><summary className="cursor-pointer text-sm font-bold">Editor rozložení a prvků (jako Canva)</summary><div className="pt-3"><TemplateCanvas t={t} up={up} sample={sample} /></div></details>
          <div className="mx-auto w-[240px]"><FcCard card={{ ...sample, actionPhotoUrl: SIL }} template={t} variant="full" level={30} rank={3} /></div>
          <div className="mx-auto w-[130px]"><FcCard card={{ ...sample, overall: 22, position: 'CB' }} template={t} variant="mini" /></div>
        </div>
      </div>
    </div>
  );

  const list = allTemplates(custom);
  const missingEv = Object.values(liveEvents || {}).filter(e => !list.some(x => x.id === `ev_${e.id}`));
  const makeEventTemplates = async () => {
    if (!firestore || !missingEv.length) return;
    setIsLoading(true);
    try {
      const base = BUILTIN_TEMPLATES.find(x => x.tier === 'event') || BUILTIN_TEMPLATES.find(x => x.id === 'gold')!;
      for (const [i, e] of missingEv.entries()) {
        const tpl: CardTemplate = { ...base, id: `ev_${e.id}`, name: e.name, tier: 'event', accent: ['#ff5ea8', '#5affb0', '#4aa8ff', '#ffd24a', '#c06cff'][i % 5] };
        await setDoc(doc(firestore, 'cardTemplates', tpl.id), JSON.parse(JSON.stringify(tpl)));
      }
      toast({ title: 'Šablony vytvořeny', description: `${missingEv.length}× — uprav je v editoru a přiřaď kartám jako edici „ev_…“.` });
    } catch { toast({ variant: 'destructive', title: 'Chyba', description: 'Vytvoření šablon se nepovedlo.' }); }
    finally { setIsLoading(false); }
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">Šablona = vzhled karty (barvy, rámeček, vzor). Nová šablona se objeví ve hře hned, bez update na App Store. Zvolíš ji u edice nebo u konkrétní karty.</p>
        <div className="flex gap-2">{missingEv.length > 0 && <Button variant="outline" onClick={makeEventTemplates}>Šablony pro live eventy ({missingEv.length})</Button>}<Button onClick={() => { setIsNewTpl(true); setT(newBlankTemplate()); }}>+ Nová šablona</Button></div>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
        {list.map(x => (
          <div key={x.id} className="rounded-lg p-1 space-y-1">
            <button className="block w-full" onClick={() => { setIsNewTpl(false); setT(x); }}><FcCard card={{ ...sample, templateId: x.id }} template={x} variant="mini" animated={false} /></button>
            <div className="flex items-center justify-between gap-1 text-xs"><span className="truncate font-medium">{x.name}{custom[x.id] && ' (upraveno)'}</span>
              <button className="text-muted-foreground underline" onClick={() => { setIsNewTpl(true); setT(newBlankTemplate(x)); }}>kopie</button></div>
          </div>))}
      </div>
    </div>
  );
}


/* ======================= EDICE ↔ ŠABLONY (propojení + synchronizace názvů) ======================= */
const slugEd = (n: string) => n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `ed_${Date.now().toString(36)}`;
const allEditionIds = (custom?: string[]) => Array.from(new Set<string>([...CARD_EDITIONS, ...EVENT_EDITIONS, ...(custom || [])]));
/** Šablona, ke které edice míří (explicitně přiřazená, jinak podle výchozího mapování). */
function templateOfEdition(ed: string, custom: Record<string, CardTemplate>): CardTemplate | undefined {
  return linkedTemplate(ed, custom) || (custom[EDITION_TO_TEMPLATE[ed] || ed] || BUILTIN_TEMPLATES.find(t => t.id === (EDITION_TO_TEMPLATE[ed] || ed)));
}
/** Edice, která se při otevření šablony nabídne jako propojená. */
function editionOfTemplate(t: CardTemplate, custom: Record<string, CardTemplate>, customEditions?: string[]): string {
  if (t.editionId !== undefined) return t.editionId;
  const ids = allEditionIds(customEditions);
  return ids.find(e => linkedTemplate(e, custom)?.id === t.id) || ids.find(e => !linkedTemplate(e, custom) && (EDITION_TO_TEMPLATE[e] || e) === t.id) || '';
}
async function writeEditionConfig(firestore: Firestore, customEditions: string[], names: Record<string, string>, hiddenEditions?: string[]) {
  await setDoc(doc(firestore, 'game', 'config'), { customEditions, editionNames: names, ...(hiddenEditions ? { hiddenEditions } : {}) }, { merge: true });
}
const clean = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
/** Propojí šablonu s edicí: odpojí jiné šablony od téže edice a synchronizuje název obou. */
async function linkEdition(firestore: Firestore, t: CardTemplate, ed: string, name: string, custom: Record<string, CardTemplate>) {
  for (const o of Object.values(custom)) if (o.editionId === ed && o.id !== t.id) await setDoc(doc(firestore, 'cardTemplates', o.id), clean({ ...o, editionId: '' }));
  await setDoc(doc(firestore, 'cardTemplates', t.id), clean({ ...t, name, editionId: ed }));
}

function EditionsTab({ firestore, setIsLoading, customEditions, hiddenEditions }: Pick<Props, 'firestore' | 'setIsLoading' | 'customEditions' | 'hiddenEditions'>) {
  const { toast } = useToast();
  const custom = useCustomTemplates();
  const names = getEditionNames();
  const hidden = hiddenEditions || [];
  const ids = allEditionIds(customEditions).filter(x => !hidden.includes(x));
  const [edits, setEdits] = useState<Record<string, { name?: string; tpl?: string }>>({});
  const [nName, setNName] = useState('');
  const [nTpl, setNTpl] = useState('__new__');
  const tpls = allTemplates(custom);

  const saveRow = async (ed: string) => {
    if (!firestore) return;
    const e = edits[ed] || {};
    const name = (e.name ?? editionLabel(ed, custom)).trim(); if (!name) return;
    setIsLoading(true);
    try {
      const nm = { ...names, [ed]: name };
      const tid = e.tpl ?? templateOfEdition(ed, custom)?.id;
      const t = tpls.find(x => x.id === tid);
      if (t) await linkEdition(firestore, t, ed, name, custom);
      await writeEditionConfig(firestore, customEditions || [], nm);
      setEdits(x => { const c = { ...x }; delete c[ed]; return c; });
      toast({ title: 'Edice uložena', description: `${name}${t ? ` ↔ šablona ${t.name}` : ''} — názvy jsou synchronizované.` });
    } catch (err) { console.error(err); toast({ variant: 'destructive', title: 'Chyba', description: 'Uložení edice se nepovedlo.' }); }
    finally { setIsLoading(false); }
  };
  const create = async () => {
    if (!firestore || !nName.trim()) return;
    setIsLoading(true);
    try {
      const name = nName.trim(); let id = slugEd(name); while (ids.includes(id)) id += '_2';
      let t = tpls.find(x => x.id === nTpl);
      if (!t) { const b = newBlankTemplate(); t = { ...b, id: `tpl_${id}`, name }; }
      await linkEdition(firestore, t, id, name, custom);
      await writeEditionConfig(firestore, [...(customEditions || []), id], { ...names, [id]: name });
      setNName(''); setNTpl('__new__');
      toast({ title: 'Edice vytvořena', description: `${name} — vyber ji u karet; šablonu můžeš dál upravit v záložce Designy.` });
    } catch (err) { console.error(err); toast({ variant: 'destructive', title: 'Chyba', description: 'Vytvoření edice se nepovedlo.' }); }
    finally { setIsLoading(false); }
  };
  const remove = async (ed: string) => {
    if (!firestore) return;
    setIsLoading(true);
    try {
      const nm = { ...names }; delete nm[ed];
      const t = linkedTemplate(ed, custom); if (t) await setDoc(doc(firestore, 'cardTemplates', t.id), clean({ ...t, editionId: '' }));
      const isCustom = (customEditions || []).includes(ed);
      await writeEditionConfig(firestore, (customEditions || []).filter(x => x !== ed), nm, isCustom ? undefined : Array.from(new Set([...hidden, ed])));
      toast({ title: 'Edice odebrána', description: 'Karty s touto edicí se zobrazí podle výchozí šablony.' });
    } catch { toast({ variant: 'destructive', title: 'Chyba', description: 'Odebrání se nepovedlo.' }); }
    finally { setIsLoading(false); }
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Edice a šablona jsou spojené: vyber u edice šablonu (nebo u šablony edici) a změna názvu jedné se automaticky přepíše i u druhé.</p>
      <div className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_auto] items-end">
        <div><Label>Nová edice – název</Label><Input value={nName} onChange={e => setNName(e.target.value)} placeholder="např. Zimní hvězdy" /></div>
        <div><Label>Propojit se šablonou</Label><select className={sel} value={nTpl} onChange={e => setNTpl(e.target.value)}><option value="__new__">+ nová šablona (kopie Gold)</option>{tpls.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
        <Button onClick={create} disabled={!nName.trim()}>+ Přidat edici</Button>
      </div>
      {hidden.length > 0 && <div className="flex items-center gap-2 text-xs text-muted-foreground">Skryté edice: {hidden.join(', ')} <Button size="sm" variant="outline" onClick={async () => { if (firestore) { await writeEditionConfig(firestore, customEditions || [], names, []); toast({ title: 'Skryté edice obnoveny' }); } }}>Obnovit</Button></div>}
      <div className="space-y-2">
        {ids.map(ed => {
          const e = edits[ed] || {}; const cur = templateOfEdition(ed, custom);
          const dirty = e.name !== undefined || e.tpl !== undefined;
          return (
            <div key={ed} className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[60px_1fr_1fr_auto_auto] items-center">
              <div className="w-[56px]">{cur && <FcCard card={{ id: 'p', name: 'X', overall: 27, imageUrl: SIL, attack: 1, defense: 1, price: 0, position: 'ST', templateId: cur.id } as Card} template={cur} variant="mini" animated={false} />}</div>
              <div><Label className="text-xs">Název edice <span className="text-muted-foreground">({ed})</span></Label><Input value={e.name ?? editionLabel(ed, custom)} onChange={ev => setEdits(x => ({ ...x, [ed]: { ...x[ed], name: ev.target.value } }))} /></div>
              <div><Label className="text-xs">Šablona</Label><select className={sel} value={e.tpl ?? cur?.id ?? ''} onChange={ev => setEdits(x => ({ ...x, [ed]: { ...x[ed], tpl: ev.target.value } }))}>{!cur && <option value="">—</option>}{tpls.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
              <Button size="sm" disabled={!dirty} onClick={() => saveRow(ed)}>Uložit</Button>
              <Button size="sm" variant="destructive" onClick={() => remove(ed)}>Smazat</Button>
            </div>);
        })}
      </div>
    </div>
  );
}

/* ======================= VSTUP ======================= */
/* ======================= KLUBY (bažantí týmy) ======================= */
function ClubsTab({ firestore, setIsLoading }: { firestore: Firestore | null; setIsLoading: (b: boolean) => void }) {
  const [pending, setPending] = useState<{ orig: string; cut: string } | null>(null);
  const [tolBg, setTolBg] = useState(54);
  const { toast } = useToast();
  const clubs = useClubs();
  const [draft, setDraft] = useState<Club | null>(null);
  const save = async () => {
    if (!draft || !firestore) return;
    const name = draft.name.trim(); if (!name || !draft.logo) { toast({ variant: 'destructive', title: 'Chyba', description: 'Vyplň název a nahraj logo.' }); return; }
    const id = draft.id || name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `klub_${Date.now()}`;
    setIsLoading(true);
    try {
      const logo = draft.logo.startsWith('data:') && draft.logo.length > 40000 ? await shrinkLogo(draft.logo) : draft.logo;
      // každý klub = vlastní dokument v kolekci `clubs` (game/config má limit 1 MB na všechno)
      await setDoc(doc(firestore, 'clubs', id), { id, name, logo, colors: draft.colors || ['#0a7a3a', '#ffd23d'] });
      toast({ title: 'Klub uložen', description: name }); setDraft(null);
    }
    catch (e: any) { console.error(e); toast({ variant: 'destructive', title: 'Chyba', description: `Uložení se nepovedlo: ${e?.code || e?.message || 'neznámá chyba'}` }); }
    finally { setIsLoading(false); }
  };
  const remove = async (c: Club) => {
    if (!firestore) return; setIsLoading(true);
    try { await deleteDoc(doc(firestore, 'clubs', c.id)); try { await updateDoc(doc(firestore, 'game', 'config'), { [`clubs.${c.id}`]: deleteField() }); } catch { /* nebyl ve starém configu */ } toast({ title: 'Klub smazán', description: c.name }); setDraft(null); }
    catch { toast({ variant: 'destructive', title: 'Chyba', description: 'Smazání se nepovedlo.' }); }
    finally { setIsLoading(false); }
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><p className="text-sm text-muted-foreground">Bažantí kluby: název + logo. Na kartě se zobrazí jen logo (vedle vlajky země).</p><Button onClick={() => setDraft({ id: '', name: '', logo: '' })}>+ Nový klub</Button></div>
      {pending && (
        <div className="space-y-3 rounded-lg border-2 border-primary p-3">
          <b className="text-sm">Náhled loga — zkontroluj, než se uloží</b>
          <div className="flex flex-wrap items-center gap-4">
            {[{ t: 'Původní', src: pending.orig }, { t: 'Bez pozadí', src: pending.cut }].map(x => (
              <div key={x.t} className="text-center text-xs">
                <div className="h-28 w-28 rounded border" style={{ background: 'repeating-conic-gradient(#bbb 0% 25%, #fff 0% 50%) 50% / 14px 14px' }}><img src={x.src} alt="" className="h-full w-full object-contain" /></div>{x.t}
              </div>))}
            <div className="min-w-[200px] flex-1 text-xs">
              <Label>Citlivost odstranění ({tolBg})</Label>
              <input type="range" min={10} max={140} value={tolBg} className="w-full" onChange={async e => { const v = Number(e.target.value); setTolBg(v); try { setPending(p => p && p); const cut = await removeLogoBackground(pending.orig, v); setPending(p => p && { ...p, cut }); } catch { /* */ } }} />
              <span className="text-muted-foreground">Víc = ukousne víc podobných barev; míň = ponechá víc okolí.</span>
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={async () => { const lg = await shrinkLogo(pending.cut); if (draft) setDraft({ ...draft, logo: lg }); setPending(null); }}>Použít bez pozadí</Button>
            <Button variant="outline" onClick={async () => { const lg = await shrinkLogo(pending.orig); if (draft) setDraft({ ...draft, logo: lg }); setPending(null); }}>Použít původní</Button>
            <Button variant="ghost" onClick={() => setPending(null)}>Zrušit</Button>
          </div>
        </div>)}
      {draft && (
        <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_90px_auto] items-end">
          <div><Label>Název klubu</Label><Input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></div>
          <div><Label>Logo (PNG)</Label><Input type="file" accept="image/*" onChange={async e => { const f = e.target.files?.[0]; if (!f) return; const orig = await fileToDataUrl(f, 240, 240, 'image/png'); let cut = orig; try { cut = await removeLogoBackground(orig, tolBg); } catch { /* */ } setPending({ orig, cut }); e.target.value = ''; }} /></div>
          <div className="flex h-20 w-20 items-center justify-center rounded-md border bg-zinc-800">{draft.logo ? <img src={draft.logo} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted-foreground">logo</span>}</div>
          <div className="flex items-center gap-2 text-xs"><span>Barvy</span><input type="color" value={draft.colors?.[0] || '#0a7a3a'} onChange={e => setDraft({ ...draft, colors: [e.target.value, draft.colors?.[1] || '#ffd23d'] })} /><input type="color" value={draft.colors?.[1] || '#ffd23d'} onChange={e => setDraft({ ...draft, colors: [draft.colors?.[0] || '#0a7a3a', e.target.value] })} /></div>
          <div className="flex gap-2"><Button onClick={save}>Uložit</Button><Button variant="outline" onClick={() => setDraft(null)}>Zrušit</Button></div>
        </div>)}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {Object.values(clubs).map(c => (
          <div key={c.id} className="rounded-lg border p-2 text-center">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-md bg-zinc-800"><img src={c.logo} alt={c.name} className="max-h-full max-w-full object-contain" /></div>
            <div className="mt-1 text-sm font-medium">{c.name}</div>
            <div className="mt-1 flex justify-center gap-1"><Button size="sm" variant="outline" onClick={() => setDraft(c)}>Upravit</Button><Button size="sm" variant="destructive" onClick={() => remove(c)}>Smazat</Button></div>
          </div>))}
        {!Object.keys(clubs).length && <p className="col-span-full text-sm text-muted-foreground">Zatím žádný klub.</p>}
      </div>
    </div>
  );
}

interface Props { liveEvents?: Record<string, { id: string; name: string }>; cards: Record<string, Card>; customEditions?: string[]; hiddenEditions?: string[]; firestore: Firestore | null; setIsLoading: (b: boolean) => void }

export default function CardManager(props: Props) {
  const [tab, setTab] = useState<'players' | 'templates' | 'editions' | 'clubs'>('players');
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Button variant={tab === 'players' ? 'default' : 'outline'} onClick={() => setTab('players')}>Hráči / karty</Button>
        <Button variant={tab === 'templates' ? 'default' : 'outline'} onClick={() => setTab('templates')}>Designy (šablony)</Button>
        <Button variant={tab === 'editions' ? 'default' : 'outline'} onClick={() => setTab('editions')}>Edice</Button>
        <Button variant={tab === 'clubs' ? 'default' : 'outline'} onClick={() => setTab('clubs')}>Kluby</Button>
      </div>
      {tab === 'players' ? <PlayersTab {...props} /> : tab === 'editions' ? <EditionsTab firestore={props.firestore} setIsLoading={props.setIsLoading} customEditions={props.customEditions} hiddenEditions={props.hiddenEditions} /> : tab === 'clubs' ? <ClubsTab firestore={props.firestore} setIsLoading={props.setIsLoading} /> : <TemplatesTab liveEvents={props.liveEvents} customEditions={props.customEditions} firestore={props.firestore} setIsLoading={props.setIsLoading} />}
    </div>
  );
}
