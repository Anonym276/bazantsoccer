'use client';

import React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { bundleSummary, RESOURCE_LABEL, type RewardBundle, type ResourceKind } from '@/lib/rewards';

const num = (v: string) => Math.max(0, Number(v) || 0);
const KINDS: ResourceKind[] = ['coins', 'power', 'rankPoints'];

/** Formulář pro libovolnou kombinaci odměn (obchod i dárkové kódy). */
export function BundleEditor({ value, onChange }: { value: RewardBundle; onChange: (b: RewardBundle) => void }) {
  const set = (p: Partial<RewardBundle>) => onChange({ ...value, ...p });
  const rc = value.randomCards, rr = value.randomResources;
  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="grid grid-cols-3 gap-2">
        <div><Label>Coiny</Label><Input type="number" value={value.coins || 0} onChange={e => set({ coins: num(e.target.value) })} /></div>
        <div><Label>Síla</Label><Input type="number" value={value.power || 0} onChange={e => set({ power: num(e.target.value) })} /></div>
        <div><Label>Rank-up body</Label><Input type="number" value={value.rankPoints || 0} onChange={e => set({ rankPoints: num(e.target.value) })} /></div>
      </div>
      <div><Label>Konkrétní karty (ID oddělená čárkou)</Label>
        <Input value={(value.cardIds || []).join(', ')} onChange={e => set({ cardIds: e.target.value.split(',').map(x => x.trim()).filter(Boolean) })} placeholder="player_01, player_02" /></div>

      <div className="space-y-1">
        <Label>Náhodné nové karty</Label>
        <div className="grid grid-cols-4 gap-2">
          <Input type="number" placeholder="počet" value={rc?.count || ''} onChange={e => set({ randomCards: { ...(rc || { count: 0 }), count: num(e.target.value) } })} />
          <Input type="number" placeholder="min OVR" value={rc?.minOvr || ''} onChange={e => set({ randomCards: { ...(rc || { count: 1 }), minOvr: num(e.target.value) || undefined } })} />
          <Input type="number" placeholder="max OVR" value={rc?.maxOvr || ''} onChange={e => set({ randomCards: { ...(rc || { count: 1 }), maxOvr: num(e.target.value) || undefined } })} />
          <Input placeholder="edice (volit.)" value={rc?.edition || ''} onChange={e => set({ randomCards: { ...(rc || { count: 1 }), edition: e.target.value || undefined } })} />
        </div>
      </div>

      <div className="space-y-1">
        <Label>Náhodné resources (každý hod = náhodný druh a množství)</Label>
        <div className="grid grid-cols-3 gap-2">
          <Input type="number" placeholder="počet hodů" value={rr?.rolls || ''} onChange={e => set({ randomResources: { kinds: ['coins'], min: 1, max: 1, ...(rr || {}), rolls: num(e.target.value) } as any })} />
          <Input type="number" placeholder="min" value={rr?.min || ''} onChange={e => set({ randomResources: { rolls: 1, kinds: ['coins'], max: 1, ...(rr || {}), min: num(e.target.value) } as any })} />
          <Input type="number" placeholder="max" value={rr?.max || ''} onChange={e => set({ randomResources: { rolls: 1, kinds: ['coins'], min: 1, ...(rr || {}), max: num(e.target.value) } as any })} />
        </div>
        <div className="flex gap-3">
          {KINDS.map(k => (
            <label key={k} className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={!!rr?.kinds?.includes(k)} onChange={e => {
                const cur = rr?.kinds || [];
                const kinds = e.target.checked ? [...cur, k] : cur.filter(x => x !== k);
                set({ randomResources: { rolls: 1, min: 1, max: 1, ...(rr || {}), kinds } as any });
              }} /> {RESOURCE_LABEL[k]}
            </label>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Výsledek: {bundleSummary(value)}</p>
    </div>
  );
}

export const emptyBundle = (): RewardBundle => ({});
export const bundleIsEmpty = (b: RewardBundle) => !b.coins && !b.power && !b.rankPoints && !b.cardIds?.length && !b.randomCards?.count && !b.randomResources?.rolls;
