"use client";
import { useMemo, useRef, useState } from 'react';
import type { GameConfig, ShopOffer } from '@/lib/definitions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card as UICard, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useStorage } from '@/firebase';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { bundleSummary, type RewardBundle, type ResourceKind } from '@/lib/rewards';
import { ACTIVE_EDITIONS, editionLabel, packPool, recommendedPackPrice } from '@/lib/pack-roll';

const CATEGORIES: { id: string; label: string; hint: string }[] = [
  { id: 'packs', label: 'Balíčky karet', hint: 'Balíčky s kartami podle šancí edic' },
  { id: 'daily', label: 'Denní / náhodné zdroje', hint: 'Náhodné coiny, síla, rank-up body — ideálně s denním limitem' },
  { id: 'resources', label: 'Zdroje', hint: 'Coiny, síla, rank-up body za coiny' },
  { id: 'special', label: 'Speciální', hint: 'Eventové a časově omezené nabídky' },
];
const catOf = (o: ShopOffer) => o.category || (o.type === 'pack' ? 'packs' : o.type === 'coins' ? 'resources' : 'special');

/** Ořez obrázku nabídky s náhledem — výsledek se upeče do 600×800 WebP. */
function OfferImage({ value, onFile, onClear }: { value: string; onFile: (f: File) => void; onClear: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [s, setS] = useState(1); const [x, setX] = useState(0); const [y, setY] = useState(0);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drag = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);
  const pick = (f?: File | null) => { if (!f) return; const r = new FileReader(); r.onload = () => { setSrc(r.result as string); setS(1); setX(0); setY(0); }; r.readAsDataURL(f); };
  const bake = async () => {
    if (!src) return;
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new window.Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const W = 600, H = 800; const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d')!; ctx.fillStyle = '#0b1b33'; ctx.fillRect(0, 0, W, H);
    const base = Math.max(W / img.width, H / img.height) * s; const dw = img.width * base, dh = img.height * base;
    ctx.drawImage(img, (W - dw) / 2 + x * W / 100, (H - dh) / 2 + y * H / 100, dw, dh);
    const blob: Blob = await new Promise(res => c.toBlob(b => res(b!), 'image/webp', 0.88));
    onFile(new File([blob], `offer_${Date.now()}.webp`, { type: 'image/webp' })); setSrc(null);
  };
  return (
    <div className="space-y-2">
      <Label>Obrázek nabídky (volitelný)</Label>
      <Input type="file" accept="image/*" onChange={e => pick(e.target.files?.[0])} />
      {!src && value && <div className="flex items-center gap-3"><img src={value} alt="" className="h-24 rounded border object-cover" /><Button variant="outline" size="sm" onClick={onClear}>Odebrat obrázek</Button></div>}
      {src && (
        <div className="space-y-2 rounded-md border p-3">
          <p className="text-xs text-muted-foreground">Náhled přesně tak, jak se obrázek zobrazí. Táhni myší, velikost měň posuvníkem.</p>
          <div className="relative mx-auto h-64 w-48 cursor-move overflow-hidden rounded bg-[#0b1b33] touch-none"
            onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { px: e.clientX, py: e.clientY, ox: x, oy: y }; }}
            onPointerMove={e => { const d = drag.current; if (d) { setX(d.ox + (e.clientX - d.px) / 1.92); setY(d.oy + (e.clientY - d.py) / 2.56); } }}
            onPointerUp={() => { drag.current = null; }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img ref={imgRef} src={src} alt="" draggable={false} className="absolute left-1/2 top-1/2 max-w-none select-none"
              style={{ minWidth: '100%', minHeight: '100%', transform: `translate(calc(-50% + ${x}%), calc(-50% + ${y}%)) scale(${s})`, objectFit: 'cover' }} />
          </div>
          <div className="grid grid-cols-[70px_1fr_44px] items-center gap-2 text-xs">
            <span>Velikost</span><input type="range" min={0.3} max={3} step={0.01} value={s} onChange={e => setS(Number(e.target.value))} /><span>{s.toFixed(2)}</span>
            <span>Posun X</span><input type="range" min={-100} max={100} step={1} value={x} onChange={e => setX(Number(e.target.value))} /><span>{Math.round(x)}</span>
            <span>Posun Y</span><input type="range" min={-100} max={100} step={1} value={y} onChange={e => setY(Number(e.target.value))} /><span>{Math.round(y)}</span>
          </div>
          <div className="flex gap-2"><Button size="sm" onClick={bake}>Použít ořez</Button><Button size="sm" variant="outline" onClick={() => setSrc(null)}>Zrušit</Button></div>
        </div>
      )}
    </div>
  );
}

type Kind = 'pack' | 'coins' | 'power' | 'rank' | 'random';
const KINDS: { id: Kind; label: string; cat: string; hint: string }[] = [
  { id: 'pack', label: 'Balíček karet', cat: 'packs', hint: 'Hráč dostane náhodné karty z vybraných edic' },
  { id: 'coins', label: 'Coiny', cat: 'resources', hint: 'Pevný počet coinů' },
  { id: 'power', label: 'Síla', cat: 'resources', hint: 'Pevný počet Síly (na trénink)' },
  { id: 'rank', label: 'Rank-up body', cat: 'resources', hint: 'Pevný počet rank-up bodů' },
  { id: 'random', label: 'Náhodné zdroje', cat: 'daily', hint: 'Několik hodů: každý dá náhodný druh zdroje v zadaném rozsahu' },
];
const RES: { id: ResourceKind; label: string }[] = [{ id: 'coins', label: 'Coiny' }, { id: 'power', label: 'Síla' }, { id: 'rankPoints', label: 'Rank-up body' }];
const kindOf = (o: ShopOffer): Kind => o.type === 'pack' ? 'pack' : o.type === 'coins' ? 'coins' : o.bundle?.randomResources?.rolls ? 'random' : o.bundle?.rankPoints && !o.bundle.power && !o.bundle.coins ? 'rank' : o.bundle?.power && !o.bundle.rankPoints && !o.bundle.coins ? 'power' : o.bundle?.coins ? 'coins' : 'random';

type Form = {
  id?: string; kind: Kind; category: string; title: string; description: string; price: number;
  cardCount: number; editions: string[]; amount: number; rolls: number; rmin: number; rmax: number; rkinds: ResourceKind[];
  limit: number; limitPeriod: 'day' | 'week' | 'once'; imageUrl: string;
};
const blank = (): Form => ({ kind: 'pack', category: 'packs', title: '', description: '', price: 100, cardCount: 1, editions: [], amount: 100, rolls: 3, rmin: 50, rmax: 300, rkinds: ['coins'], limit: 0, limitPeriod: 'day', imageUrl: '' });

export default function ShopPanel({ localConfig, onSave }: { localConfig: GameConfig; onSave: (config: GameConfig, msg: string) => void }) {
  const { toast } = useToast();
  const storage = useStorage();
  const [f, setF] = useState<Form>(blank());
  const [file, setFile] = useState<File | null>(null);
  const upd = (p: Partial<Form>) => setF(prev => ({ ...prev, ...p }));
  const offers = (localConfig.shopOffers || []).filter(o => o.type !== 'card');
  const legacy = (localConfig.shopOffers || []).filter(o => o.type === 'card').length;
  const cardsByEdition = useMemo(() => {
    const m: Record<string, number> = {};
    Object.values(localConfig.cards || {}).forEach((c: any) => { if (c.templateId || c.stats) m[c.edition || 'basic'] = (m[c.edition || 'basic'] || 0) + 1; });
    return m;
  }, [localConfig.cards]);
  const poolSize = packPool(localConfig.cards, f.editions).length;
  const recommended = f.kind === 'pack' ? recommendedPackPrice(localConfig.cards, f.editions, f.cardCount) : 0;
  const kindInfo = KINDS.find(k => k.id === f.kind)!;

  const offerTitle = (o: ShopOffer) => o.title || (o.type === 'pack' ? `Balíček ${o.cardCount}×` : o.type === 'coins' ? `${o.amount} coinů` : bundleSummary(o.bundle));
  const offerSub = (o: ShopOffer) => `Cena ${o.price}` + (o.type === 'pack' ? ` · edice: ${o.editions && o.editions.length ? (o.editions as string[]).map(editionLabel).join(', ') : 'všechny'}` : '') + (o.purchaseLimit ? ` · limit ${o.purchaseLimit}× ${o.limitPeriod === 'day' ? 'denně' : o.limitPeriod === 'week' ? 'týdně' : 'celkem'}` : '');

  const edit = (o: ShopOffer) => {
    const r = o.bundle?.randomResources;
    setF({
      id: o.id, kind: kindOf(o), category: o.category || (o.type === 'pack' ? 'packs' : 'resources'), title: o.title || '', description: o.description || '', price: o.price,
      cardCount: o.cardCount || 1, editions: (o.editions as string[]) || [], amount: o.type === 'coins' ? (o.amount || 100) : (o.bundle?.coins || o.bundle?.power || o.bundle?.rankPoints || 100),
      rolls: r?.rolls || 3, rmin: r?.min || 50, rmax: r?.max || 300, rkinds: r?.kinds || ['coins'],
      limit: o.purchaseLimit || 0, limitPeriod: o.limitPeriod || 'day', imageUrl: o.imageUrl || '',
    });
    setFile(null);
  };

  const save = async () => {
    let img = f.imageUrl;
    if (file) {
      try { const r = ref(storage, `shop/${Date.now()}_${file.name}`); img = await getDownloadURL((await uploadBytes(r, file)).ref); }
      catch {
        // Storage bucket není nastavený → obrázek (už zmenšený na 600×800 webp) uložíme přímo jako data URL
        try { img = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(file); }); }
        catch { toast({ variant: 'destructive', title: 'Chyba', description: 'Obrázek se nepodařilo nahrát.' }); return; }
      }
    }
    const base: any = { id: f.id || `offer_${Date.now()}`, price: Math.max(0, Math.round(f.price)), category: f.category, imageUrl: img || null,
      title: f.title || undefined, description: f.description || undefined, purchaseLimit: f.limit > 0 ? f.limit : undefined, limitPeriod: f.limit > 0 ? f.limitPeriod : undefined };
    let offer: ShopOffer;
    if (f.kind === 'pack') {
      if (!poolSize) { toast({ variant: 'destructive', title: 'Chyba', description: 'Ve vybraných edicích zatím nejsou žádné karty.' }); return; }
      offer = { ...base, type: 'pack', itemId: `pack_${f.cardCount}`, cardCount: f.cardCount, editions: f.editions.length ? f.editions : undefined };
    } else if (f.kind === 'coins') {
      if (f.amount <= 0) { toast({ variant: 'destructive', title: 'Chyba', description: 'Zadej počet coinů.' }); return; }
      offer = { ...base, type: 'coins', itemId: 'coins', amount: f.amount };
    } else if (f.kind === 'power' || f.kind === 'rank') {
      if (f.amount <= 0) { toast({ variant: 'destructive', title: 'Chyba', description: 'Zadej množství.' }); return; }
      offer = { ...base, type: 'bundle', itemId: 'bundle', bundle: f.kind === 'power' ? { power: f.amount } : { rankPoints: f.amount } };
    } else {
      if (!f.rkinds.length || f.rolls <= 0) { toast({ variant: 'destructive', title: 'Chyba', description: 'Zadej počet hodů a alespoň jeden druh zdroje.' }); return; }
      offer = { ...base, type: 'bundle', itemId: 'bundle', bundle: { randomResources: { rolls: f.rolls, kinds: f.rkinds, min: f.rmin, max: Math.max(f.rmin, f.rmax) } } };
    }
    const next = { ...localConfig, shopOffers: f.id ? (localConfig.shopOffers || []).map(o => o.id === f.id ? offer : o) : [...(localConfig.shopOffers || []), offer] };
    onSave(next, f.id ? 'Nabídka upravena.' : 'Nabídka přidána do obchodu.');
    setF(blank()); setFile(null);
  };
  const remove = (id: string) => onSave({ ...localConfig, shopOffers: (localConfig.shopOffers || []).filter(o => o.id !== id) }, 'Nabídka odebrána.');
  const removeLegacy = () => onSave({ ...localConfig, shopOffers: (localConfig.shopOffers || []).filter(o => o.type !== 'card') }, 'Karty odebrány z obchodu.');
  const num = (v: string) => Math.max(0, Number(v || 0));

  return (
    <UICard><CardContent className="space-y-8 pt-6">
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="text-lg font-medium">Aktuální nabídky</h3>
          {legacy > 0 && <Button variant="destructive" size="sm" onClick={removeLegacy}>Smazat staré nabídky karet ({legacy})</Button>}
        </div>
        {CATEGORIES.map(cat => {
          const list = offers.filter(o => catOf(o) === cat.id); if (!list.length) return null;
          return (
            <div key={cat.id} className="mb-4">
              <div className="mb-1 text-sm font-semibold">{cat.label} <span className="font-normal text-muted-foreground">· {cat.hint}</span></div>
              <div className="space-y-1">
                {list.map(o => (
                  <div key={o.id} className="flex items-center justify-between gap-2 rounded-md bg-muted p-2 text-sm">
                    <div className="min-w-0"><div className="truncate font-medium">{offerTitle(o)}</div><div className="truncate text-xs text-muted-foreground">{offerSub(o)}</div></div>
                    <div className="flex shrink-0 gap-1"><Button size="sm" variant="outline" onClick={() => edit(o)}>Upravit</Button><Button size="sm" variant="ghost" onClick={() => remove(o.id)}>Smazat</Button></div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
        {!offers.length && <p className="text-sm text-muted-foreground">Zatím žádné nabídky.</p>}
      </section>

      <section className="space-y-5 border-t pt-6">
        <div className="flex items-center justify-between"><h3 className="text-lg font-medium">{f.id ? 'Upravit nabídku' : 'Přidat novou nabídku'}</h3>{f.id && <Button size="sm" variant="outline" onClick={() => { setF(blank()); setFile(null); }}>Zrušit úpravu</Button>}</div>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1"><Label>Co se prodává</Label>
            <Select value={f.kind} onValueChange={(v: any) => upd({ kind: v, category: KINDS.find(k => k.id === v)!.cat })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{KINDS.map(k => <SelectItem key={k.id} value={k.id}>{k.label}</SelectItem>)}</SelectContent>
            </Select><p className="text-xs text-muted-foreground">{kindInfo.hint}</p></div>
          <div className="space-y-1"><Label>Kategorie v obchodě</Label>
            <Select value={f.category} onValueChange={v => upd({ category: v })}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{CATEGORIES.map(c => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1"><Label>Název (volitelný)</Label><Input value={f.title} onChange={e => upd({ title: e.target.value })} placeholder="např. Basic balíček" /></div>
        </div>

        {f.kind === 'pack' && (
          <div className="space-y-3 rounded-md border p-3">
            <div className="flex flex-wrap items-end gap-4">
              <div className="space-y-1"><Label>Počet karet v balíčku</Label><Input className="w-32" type="number" min={1} value={f.cardCount} onChange={e => upd({ cardCount: Math.max(1, Number(e.target.value || 1)) })} /></div>
              <p className="pb-2 text-xs text-muted-foreground">Basic balíčky klidně 20 karet — hráč pak uvidí jen nejlepších 5 a „+15“.</p>
            </div>
            <div>
              <Label>Z jakých edic se losuje</Label>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => upd({ editions: [] })} className={`rounded border px-3 py-1.5 text-sm ${f.editions.length === 0 ? 'border-sky-400 bg-sky-500/20' : 'border-border'}`}>Všechny aktivní edice</button>
                {ACTIVE_EDITIONS.map(e => {
                  const on = f.editions.includes(e.id);
                  return <button key={e.id} type="button" onClick={() => upd({ editions: on ? f.editions.filter(x => x !== e.id) : [...f.editions, e.id] })}
                    className={`rounded border px-3 py-1.5 text-sm ${on ? 'border-sky-400 bg-sky-500/20' : 'border-border'}`}>{e.label} <span className="text-xs text-muted-foreground">({cardsByEdition[e.id] || 0})</span></button>;
                })}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">V balíčku je {poolSize} karet k losování. Číslo v závorce = počet karet v edici.</p>
            </div>
          </div>
        )}

        {(f.kind === 'coins' || f.kind === 'power' || f.kind === 'rank') && (
          <div className="space-y-1"><Label>{f.kind === 'coins' ? 'Počet coinů' : f.kind === 'power' ? 'Počet Síly' : 'Počet rank-up bodů'}</Label>
            <Input className="w-40" type="number" min={0} value={f.amount} onChange={e => upd({ amount: num(e.target.value) })} /></div>
        )}

        {f.kind === 'random' && (
          <div className="space-y-3 rounded-md border p-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1"><Label>Počet hodů</Label><Input type="number" min={1} value={f.rolls} onChange={e => upd({ rolls: num(e.target.value) })} /></div>
              <div className="space-y-1"><Label>Minimum za hod</Label><Input type="number" min={0} value={f.rmin} onChange={e => upd({ rmin: num(e.target.value) })} /></div>
              <div className="space-y-1"><Label>Maximum za hod</Label><Input type="number" min={0} value={f.rmax} onChange={e => upd({ rmax: num(e.target.value) })} /></div>
            </div>
            <div><Label>Co může padnout</Label>
              <div className="mt-1 flex gap-4">{RES.map(r => (
                <label key={r.id} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={f.rkinds.includes(r.id)} onChange={e => upd({ rkinds: e.target.checked ? [...f.rkinds, r.id] : f.rkinds.filter(x => x !== r.id) })} /> {r.label}</label>
              ))}</div></div>
            <p className="text-xs text-muted-foreground">Každý hod vybere náhodný druh zdroje a množství mezi minimem a maximem.</p>
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1"><Label>Cena (coiny)</Label><Input type="number" value={f.price} onChange={e => upd({ price: Number(e.target.value || 0) })} />
            {f.kind === 'pack' && (recommended > 0
              ? <button type="button" className="text-xs text-sky-400 underline" onClick={() => upd({ price: recommended })}>Doporučená cena: {recommended.toLocaleString()} — použít</button>
              : <span className="text-xs text-muted-foreground">Doporučená cena se objeví, jakmile jsou v edicích karty.</span>)}
          </div>
          <div className="space-y-1"><Label>Limit nákupů na hráče (0 = bez limitu)</Label><Input type="number" min={0} value={f.limit} onChange={e => upd({ limit: num(e.target.value) })} /></div>
          <div className="space-y-1"><Label>Limit se obnovuje</Label>
            <Select value={f.limitPeriod} onValueChange={(v: any) => upd({ limitPeriod: v })}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="day">každý den</SelectItem><SelectItem value="week">každý týden</SelectItem><SelectItem value="once">nikdy (celkem)</SelectItem></SelectContent></Select></div>
        </div>

        <OfferImage value={file ? URL.createObjectURL(file) : f.imageUrl} onFile={setFile} onClear={() => { setFile(null); upd({ imageUrl: '' }); }} />
        <Button onClick={save}>{f.id ? 'Uložit změny' : 'Přidat do obchodu'}</Button>
      </section>
    </CardContent></UICard>
  );
}
