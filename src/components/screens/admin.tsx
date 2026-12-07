
"use client";

import { BundleEditor, emptyBundle, bundleIsEmpty } from '@/components/admin/bundle-editor';
import { bundleSummary, parseBundleCsv, type RewardBundle } from '@/lib/rewards';
import type { Card, GameConfig, GiftCode, Quest, Tournament, ShopOffer, GameSettings, TournamentOpponent, LiveEvent, ExchangeOffer, ChallengeMode, League, DailyReward, CardEdition, Situation } from "@/lib/definitions";
import { CARD_EDITIONS } from "@/lib/definitions";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card as UICard, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import Image from "next/image";
import { Coins, Package, Trash2, Copy, CheckCircle, XCircle, Edit, Calendar, BarChart3, Settings, Trophy, Medal, Target, Flag, Layers, ShoppingCart, Gift, Radio, Repeat, Award, Shield, CalendarDays, ListChecks, KeyRound } from "lucide-react";
const NAV_ICONS: Record<string, any> = { BarChart3, Settings, Trophy, Medal, Target, Flag, Layers, ShoppingCart, Gift, Radio, Repeat, Award, Shield, CalendarDays, ListChecks, KeyRound };
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "../ui/textarea";
import { Checkbox } from "../ui/checkbox";
import { useFirestore, useStorage, useUser, FirestorePermissionError, errorEmitter } from "@/firebase";
import { where, getDoc, doc, setDoc, deleteDoc, runTransaction, Firestore, collection, query, orderBy, limit, getDocs, Timestamp } from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../ui/accordion";
import { cn } from "@/lib/utils";
import CardManager from "@/components/admin/card-manager";
import NewShopPanel from "@/components/admin/shop-panel";
import { suggestedCardPrice, editionPrice, ratingPrice } from "@/lib/card-prices";

const BUILTIN_ADMINS = ['tpriklenk@gmail.com', 'buk113.buukk1@gmail.com', 'admin44@admin.cz'];
// Live eventy smí zakládat jen vlastníci (ne běžní admini)
const LIVE_EVENT_OWNERS = ['tpriklenk@gmail.com', 'buk113.buukk1@gmail.com'];
const ADMIN_PERMS: [string, string][] = [['settings', 'Nastavení'], ['leagues', 'Ligy'], ['tournaments', 'Turnaje'], ['situations', 'Situace'], ['reported-situations', 'Nahlášené situace'], ['cards', 'Karty'], ['shop', 'Obchod'], ['starter', 'Starter Pack'], ['exchange', 'Exchange'], ['challenges', 'Challenge Mode'], ['daily', 'Denní odměny'], ['quests', 'Úkoly'], ['giftcodes', 'Dárkové kódy']];

function AdminsPanel({ firestore }: { firestore: Firestore | null }) {
    const { toast } = useToast();
    const [rows, setRows] = useState<{ id: string; email: string; name: string; permissions: string[] }[]>([]);
    const [email, setEmail] = useState('');
    const [busy, setBusy] = useState(false);
    const load = async () => {
        if (!firestore) return;
        try {
            const snap = await getDocs(collection(firestore, 'roles_admin'));
            setRows(snap.docs.map(d => { const x = d.data() as any; return { id: d.id, email: x.email || '', name: x.name || '', permissions: Array.isArray(x.permissions) ? x.permissions : ADMIN_PERMS.map(p => p[0]) }; }));
        } catch { toast({ variant: 'destructive', title: 'Chyba', description: 'Seznam adminů se nepodařilo načíst.' }); }
    };
    useEffect(() => { load(); }, [firestore]);
    const add = async () => {
        if (!firestore || !email.trim()) return;
        setBusy(true);
        try {
            const q = await getDocs(query(collection(firestore, 'users'), where('profile.email', '==', email.trim().toLowerCase())));
            if (q.empty) { toast({ variant: 'destructive', title: 'Nenalezeno', description: 'Uživatel s tímto e-mailem se ještě nepřihlásil do hry.' }); return; }
            const d = q.docs[0]; const pr = (d.data() as any).profile || {};
            await setDoc(doc(firestore, 'roles_admin', d.id), { email: email.trim().toLowerCase(), name: pr.displayName || '', permissions: ADMIN_PERMS.map(p => p[0]), createdAt: Timestamp.now() });
            setEmail(''); toast({ title: 'Admin přidán' }); await load();
        } catch (e) { toast({ variant: 'destructive', title: 'Chyba', description: 'Přidání se nezdařilo.' }); } finally { setBusy(false); }
    };
    const toggle = async (r: { id: string; permissions: string[] }, key: string) => {
        if (!firestore) return;
        const next = r.permissions.includes(key) ? r.permissions.filter(k => k !== key) : [...r.permissions, key];
        await setDoc(doc(firestore, 'roles_admin', r.id), { permissions: next }, { merge: true }); await load();
    };
    const remove = async (id: string) => { if (!firestore) return; await deleteDoc(doc(firestore, 'roles_admin', id)); toast({ title: 'Admin odebrán' }); await load(); };
    return (
        <UICard><CardContent className="pt-6 space-y-5">
            <div><h3 className="text-lg font-medium">Admini</h3><p className="text-sm text-muted-foreground">Kdo má přístup do admin panelu a do kterých sekcí. Zakladatelské účty níže nelze odebrat.</p></div>
            <div className="space-y-2">
                {BUILTIN_ADMINS.map(e => <div key={e} className="flex items-center justify-between rounded-md border p-2 text-sm"><span>{e}</span><span className="text-xs rounded bg-primary/15 text-primary px-2 py-0.5">Vlastník · vše</span></div>)}
            </div>
            <div className="flex gap-2"><Input placeholder="E-mail hráče (musí být přihlášen ve hře)" value={email} onChange={e => setEmail(e.target.value)} /><Button onClick={add} disabled={busy}>Přidat admina</Button></div>
            {rows.map(r => (
                <div key={r.id} className="rounded-md border p-3 space-y-2">
                    <div className="flex items-center justify-between"><div><div className="font-semibold text-sm">{r.name || r.email}</div><div className="text-xs text-muted-foreground">{r.email}</div></div>
                        <Button variant="destructive" size="sm" onClick={() => remove(r.id)}><Trash2 className="h-4 w-4" /></Button></div>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-1">
                        {ADMIN_PERMS.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><Checkbox checked={r.permissions.includes(k)} onCheckedChange={() => toggle(r, k)} />{l}</label>)}
                    </div>
                </div>
            ))}
            {!rows.length && <div className="text-sm text-muted-foreground">Zatím žádní další admini.</div>}
        </CardContent></UICard>
    );
}

interface AdminScreenProps {
    gameConfig: GameConfig;
    setCurrentScreen: (screen: any) => void;
    setIsLoading: (loading: boolean) => void;
    firestore: Firestore | null;
}

function ImageUpload({ 
    label, 
    imageUrl, 
    onUploadSuccess,
    onFileSelect,
    folder = 'general' 
}: { 
    label: string, 
    imageUrl: string, 
    onUploadSuccess?: (url: string) => void,
    onFileSelect?: (file: File | null) => void,
    folder?: string
}) {
    const storage = useStorage();
    const [uploading, setUploading] = useState(false);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const { toast } = useToast();

    // Cleanup preview URL
    useEffect(() => {
        return () => {
            if (previewUrl && previewUrl.startsWith('blob:')) {
                URL.revokeObjectURL(previewUrl);
            }
        };
    }, [previewUrl]);

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) {
            if (onFileSelect) onFileSelect(null);
            setPreviewUrl(null);
            return;
        }

        // Show local preview
        const localUrl = URL.createObjectURL(file);
        setPreviewUrl(localUrl);

        if (onFileSelect) {
            onFileSelect(file);
        } else if (onUploadSuccess) {
            // Legacy behavior: upload immediately
            setUploading(true);
            try {
                const storageRef = ref(storage, `${folder}/${Date.now()}_${file.name}`);
                const snapshot = await uploadBytes(storageRef, file);
                const url = await getDownloadURL(snapshot.ref);
                onUploadSuccess(url);
                toast({ title: "Úspěch", description: "Obrázek byl nahrán." });
            } catch (error) {
                console.error("Upload error:", error);
                toast({ variant: "destructive", title: "Chyba", description: "Nahrávání obrázku se nezdařilo." });
            } finally {
                setUploading(false);
            }
        }
    };

    const currentImage = previewUrl || imageUrl;

    return (
        <div className="space-y-2">
            <Label>{label}</Label>
            <Input type="file" onChange={handleFileChange} accept="image/*" disabled={uploading} />
            {uploading && <p className="text-xs text-muted-foreground animate-pulse">Nahrávání...</p>}
            {currentImage && (
                <div className="mt-2 relative w-full aspect-video rounded-md overflow-hidden bg-muted border border-primary/20">
                    <Image src={currentImage} alt="Preview" fill className="object-cover" referrerPolicy="no-referrer" />
                </div>
            )}
        </div>
    );
}

export default function AdminScreen({ gameConfig: initialGameConfig, setCurrentScreen, setIsLoading, firestore }: AdminScreenProps) {
    const [gameConfig, setGameConfig] = useState(initialGameConfig);
    const { toast } = useToast();
    const { user: authUser } = useUser();
    const [perms, setPerms] = useState<string[] | null>(null); // null = plný přístup
    useEffect(() => {
        if (!firestore || !authUser) return;
        if (BUILTIN_ADMINS.includes(authUser.email || '')) { setPerms(null); return; }
        getDoc(doc(firestore, 'roles_admin', authUser.uid)).then(sn => {
            const p = sn.exists() ? (sn.data() as any).permissions : null;
            setPerms(Array.isArray(p) ? p : null);
        }).catch(() => {});
    }, [firestore, authUser]);

    const handleSaveConfig = async (newConfig: GameConfig, successMessage: string) => {
        setIsLoading(true);
        try {
            if (!firestore) {
                 toast({ variant: "destructive", title: "Chyba", description: "Databáze není k dispozici." });
                 setIsLoading(false);
                 return;
            }
            const configRef = doc(firestore, 'game', 'config');
            const { cards, ...configToSave } = newConfig;

            // Firestore odmítá hodnoty undefined (např. nevyplněný popis/obrázek u nabídky) → odstranit je
            const cleanConfig = JSON.parse(JSON.stringify(configToSave));
            await setDoc(configRef, cleanConfig);
            setGameConfig(newConfig); // Update local state to reflect saved config
            toast({ title: "Úspěch", description: successMessage });
        } catch (error: any) {
            console.error("Failed to save config:", error);
            const contextualError = new FirestorePermissionError({
                path: 'game/config',
                operation: 'write',
                requestResourceData: newConfig,
            });
            errorEmitter.emit('permission-error', contextualError);
            const isPerm = String(error?.code || '').includes('permission');
            toast({ variant: "destructive", title: isPerm ? "Chyba oprávnění" : "Chyba ukládání", description: isPerm ? "Nepodařilo se uložit konfiguraci. Zkontrolujte pravidla databáze." : `Nepodařilo se uložit konfiguraci: ${error?.message || 'neznámá chyba'}` });
        } finally {
            setIsLoading(false);
        }
    };
    
    const GROUPS: { title: string; items: [string, string, string][] }[] = [
        { title: 'Přehled', items: [['overview', 'Přehled', 'BarChart3']] },
        { title: 'Hra', items: [['settings', 'Nastavení', 'Settings'], ['leagues', 'Ligy', 'Trophy'], ['tournaments', 'Turnaje', 'Medal'], ['situations', 'Situace', 'Target'], ['reported-situations', 'Nahlášené situace', 'Flag']] },
        { title: 'Obsah', items: [['cards', 'Karty', 'Layers'], ['shop', 'Obchod', 'ShoppingCart'], ['starter', 'Starter Pack', 'Gift'], ['liveevents', 'Live eventy', 'Radio'], ['exchange', 'Exchange', 'Repeat'], ['challenges', 'Challenge Mode', 'Award']] },
        { title: 'Správa', items: [['admins', 'Admini', 'Shield']] },
        { title: 'Odměny', items: [['daily', 'Denní odměny', 'CalendarDays'], ['quests', 'Úkoly', 'ListChecks'], ['giftcodes', 'Dárkové kódy', 'KeyRound']] },
    ];
    const [tab, setTab] = useState('overview');
    const visibleGroups = GROUPS.map(g => ({ ...g, items: g.items.filter(([k]) => k !== 'liveevents' || LIVE_EVENT_OWNERS.includes(authUser?.email || '')).filter(([k]) => k === 'overview' || (k === 'admins' ? perms === null : (perms === null || perms.includes(k)))) })).filter(g => g.items.length);
    const cnt = (o: any) => Object.keys(o || {}).length;
    const stats: [string, number, string][] = [
        ['Karty', cnt(gameConfig.cards), 'cards'], ['Nabídky v obchodě', (gameConfig.shopOffers || []).length, 'shop'],
        ['Úkoly', cnt(gameConfig.quests), 'quests'], ['Live eventy', cnt(gameConfig.liveEvents), 'liveevents'],
        ['Turnaje', cnt(gameConfig.tournaments), 'tournaments'], ['Dárkové kódy', cnt(gameConfig.giftCodes), 'giftcodes'],
        ['Ligy', cnt(gameConfig.leagues), 'leagues'], ['Situace', cnt((gameConfig as any).situations), 'situations'],
    ];
    return (
        <div className="screen">
            <div className="screen-header">
                <h2 className="text-2xl font-bold">Admin Panel</h2>
                <Button variant="secondary" onClick={() => setCurrentScreen('menu')}>Zpět</Button>
            </div>
            <div className="screen-content bg-muted/40">
                <div className="flex gap-4 items-start">
                    <nav className="w-52 shrink-0 sticky top-0 rounded-lg border bg-card p-2 space-y-3 max-h-[85vh] overflow-y-auto">
                        {visibleGroups.map(g => (
                            <div key={g.title}>
                                <div className="px-2 pb-1 text-[0.65rem] font-bold uppercase tracking-widest text-muted-foreground">{g.title}</div>
                                {g.items.map(([k, l, ic]) => (
                                    <button key={k} onClick={() => setTab(k)} className={cn('w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-left transition-colors', tab === k ? 'bg-primary text-primary-foreground font-semibold' : 'hover:bg-muted')}>
                                        <span className="w-5 flex justify-center">{(() => { const I = NAV_ICONS[ic]; return I ? <I className="h-4 w-4" /> : null; })()}</span>{l}
                                    </button>
                                ))}
                            </div>
                        ))}
                    </nav>
                    <div className="flex-1 min-w-0">
                <Tabs value={tab} onValueChange={setTab} className="w-full">
                    <TabsContent value="overview">
                        <UICard><CardContent className="pt-6 space-y-4">
                            <div><h3 className="text-lg font-medium">Přehled hry</h3><p className="text-sm text-muted-foreground">Rychlý stav obsahu. Klikni na dlaždici pro správu dané sekce.</p></div>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                                {stats.map(([l, n, k]) => (
                                    <button key={k} onClick={() => setTab(k)} className="rounded-lg border bg-muted/50 p-4 text-left hover:border-primary transition-colors">
                                        <div className="text-3xl font-bold">{n}</div><div className="text-sm text-muted-foreground">{l}</div>
                                    </button>
                                ))}
                            </div>
                            <div className="text-sm text-muted-foreground rounded-md border p-3">
                                <b>Tipy:</b> Live eventy mají šablonu (Rivals / Scout). Úkoly lze zařadit do záložek Day 1/2/3. Obrázky nahrávej v doporučeném poměru 16:9 (eventy) nebo 3:4 (karty a balíčky).
                            </div>
                        </CardContent></UICard>
                    </TabsContent>
                    <TabsContent value="settings">
                        <SettingsPanel localConfig={gameConfig} onSave={handleSaveConfig} />
                    </TabsContent>
                    <TabsContent value="leagues">
                        <LeaguesPanel localConfig={gameConfig} onSave={handleSaveConfig} />
                    </TabsContent>
                    <TabsContent value="cards">
                        <CardManager liveEvents={gameConfig.liveEvents as any} cards={gameConfig.cards || {}} customEditions={gameConfig.customEditions} hiddenEditions={(gameConfig as any).hiddenEditions} firestore={firestore} setIsLoading={setIsLoading} />
                        <details className="mt-8 rounded-lg border p-3">
                            <summary className="cursor-pointer text-sm text-muted-foreground">Starý editor karet (původní formulář, čištění edic) — jen pro výjimky</summary>
                            <div className="mt-4"><CardsPanel localConfig={gameConfig} firestore={firestore} setIsLoading={setIsLoading} /></div>
                        </details>
                    </TabsContent>
                    <TabsContent value="shop">
                        <NewShopPanel localConfig={gameConfig} onSave={handleSaveConfig} />
                    </TabsContent>
                    <TabsContent value="starter">
                        <StarterPanel localConfig={gameConfig} onSave={handleSaveConfig} />
                    </TabsContent>
                    <TabsContent value="giftcodes">
                        <GiftCodesPanel localConfig={gameConfig} onSave={handleSaveConfig} />
                    </TabsContent>
                    <TabsContent value="quests">
                        <QuestsPanel localConfig={gameConfig} onSave={handleSaveConfig} />
                    </TabsContent>
                    <TabsContent value="tournaments">
                        <TournamentsPanel localConfig={gameConfig} onSave={handleSaveConfig} />
                    </TabsContent>
                    <TabsContent value="liveevents">
                        {!LIVE_EVENT_OWNERS.includes(authUser?.email || '') ? <p className="p-4 text-sm text-muted-foreground">Live eventy mohou spravovat jen vlastníci.</p> : null}
                        {LIVE_EVENT_OWNERS.includes(authUser?.email || '') && <LiveEventsPanel localConfig={gameConfig} onSave={handleSaveConfig} />}
                    </TabsContent>
                    <TabsContent value="challenges">
                        <ChallengePanel localConfig={gameConfig} onSave={handleSaveConfig} />
                    </TabsContent>
                    <TabsContent value="exchange">
                        <ExchangePanel localConfig={gameConfig} onSave={handleSaveConfig} />
                    </TabsContent>
                    <TabsContent value="daily">
                        <DailyRewardsPanel localConfig={gameConfig} firestore={firestore} setIsLoading={setIsLoading} />
                    </TabsContent>
                    <TabsContent value="situations">
                        <SituationsPanel localConfig={gameConfig} onSave={handleSaveConfig} setIsLoading={setIsLoading} />
                    </TabsContent>
                    <TabsContent value="admins">
                        <AdminsPanel firestore={firestore} />
                    </TabsContent>
                    <TabsContent value="reported-situations">
                        <ReportedSituationsPanel firestore={firestore} setIsLoading={setIsLoading} />
                    </TabsContent>
                </Tabs>
                    </div>
                </div>
            </div>
        </div>
    );
}

function DailyRewardsPanel({ localConfig, firestore, setIsLoading }: { localConfig: GameConfig, firestore: Firestore | null, setIsLoading: (loading: boolean) => void }) {
    const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
    const [rewardType, setRewardType] = useState<'coins' | 'card' | 'pack' | 'power' | 'rankPoints' | 'signingPoints'>('coins');
    const [coinsAmount, setCoinsAmount] = useState(100);
    const [cardId, setCardId] = useState('');
    const [packType, setPackType] = useState('gold');
    const [imageUrl, setImageUrl] = useState('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [dailyRewards, setDailyRewards] = useState<Record<string, DailyReward>>({});
    const { toast } = useToast();
    const storage = useStorage();

    useEffect(() => {
        if (!firestore) return;
        const fetchRewards = async () => {
            try {
                const rewardsRef = collection(firestore, 'daily_rewards');
                const q = query(rewardsRef, orderBy('date', 'desc'), limit(30));
                const querySnapshot = await getDocs(q);
                const rewards: Record<string, DailyReward> = {};
                querySnapshot.forEach((doc) => {
                    rewards[doc.id] = doc.data() as DailyReward;
                });
                setDailyRewards(rewards);
            } catch (error) {
                console.error("Error fetching daily rewards:", error);
            }
        };
        fetchRewards();
    }, [firestore]);

    const handleSaveReward = async () => {
        if (!firestore) {
            console.error("Save daily reward failed: Firestore instance is null.");
            return;
        }

        // Validation
        if (!date) {
            toast({ variant: "destructive", title: "Chyba", description: "Musíte vybrat datum." });
            return;
        }

        if (rewardType === 'coins' && (coinsAmount <= 0)) {
            toast({ variant: "destructive", title: "Chyba", description: "Zadejte platné množství coinů." });
            return;
        }

        if (rewardType === 'card' && !cardId) {
            toast({ variant: "destructive", title: "Chyba", description: "Zadejte ID karty." });
            return;
        }

        if (rewardType === 'pack' && !packType) {
            toast({ variant: "destructive", title: "Chyba", description: "Zadejte typ balíčku." });
            return;
        }

        setIsLoading(true);
        try {
            // 1. Upload file if selected
            let finalImageUrl = imageUrl;
            if (selectedFile) {
                const storageRef = ref(storage, `daily-rewards/${Date.now()}_${selectedFile.name}`);
                const snapshot = await uploadBytes(storageRef, selectedFile);
                finalImageUrl = await getDownloadURL(snapshot.ref);
                setImageUrl(finalImageUrl);
                setSelectedFile(null); // Clear after upload
            }

            // 2. Prepare data
            const parsedDate = new Date(date);
            if (isNaN(parsedDate.getTime())) {
                throw new Error(`Neplatný formát data: ${date}`);
            }

            const reward: any = { type: rewardType };
            if (rewardType === 'coins') reward.amount = Number(coinsAmount);
            if (rewardType === 'card') reward.cardId = cardId;
            if (rewardType === 'pack') reward.packType = packType;

            const rewardData = {
                date,
                timestamp: Timestamp.fromDate(parsedDate),
                reward,
                imageUrl: finalImageUrl || null // Use null instead of undefined
            };

            console.log("Saving daily reward payload:", rewardData);

            // 3. Save to Firestore
            await setDoc(doc(firestore, 'daily_rewards', date), rewardData);
            
            // 4. Update local state and verify
            setDailyRewards(prev => ({ ...prev, [date]: rewardData as DailyReward }));
            toast({ title: "Úspěch", description: `Odměna pro den ${date} byla uložena.` });
        } catch (error: any) {
            console.error("Detailed error saving daily reward:", error);
            if (error.code) console.error("Firebase Error Code:", error.code);
            if (error.message) console.error("Firebase Error Message:", error.message);
            
            toast({ 
                variant: "destructive", 
                title: "Chyba při ukládání", 
                description: error.message || "Nepodařilo se uložit odměnu. Podrobnosti v konzoli." 
            });
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeleteReward = async (dateToDelete: string) => {
        if (!firestore) return;
        setIsLoading(true);
        try {
            await deleteDoc(doc(firestore, 'daily_rewards', dateToDelete));
            const newRewards = { ...dailyRewards };
            delete newRewards[dateToDelete];
            setDailyRewards(newRewards);
            toast({ title: "Úspěch", description: `Odměna pro den ${dateToDelete} byla smazána.` });
        } catch (error) {
            console.error("Error deleting daily reward:", error);
            toast({ variant: "destructive", title: "Chyba", description: "Nepodařilo se smazat odměnu." });
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                <div className="border-b pb-6">
                    <h3 className="text-lg font-medium">Nastavit denní odměnu</h3>
                    <div className="grid md:grid-cols-2 gap-4 mt-4">
                        <div className="space-y-2">
                            <Label htmlFor="reward-date">Datum</Label>
                            <Input id="reward-date" type="date" value={date} onChange={e => setDate(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="reward-type">Typ odměny</Label>
                            <Select value={rewardType} onValueChange={(v: any) => setRewardType(v)}>
                                <SelectTrigger><SelectValue/></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="coins">Coiny</SelectItem>
                                    <SelectItem value="card">Karta</SelectItem>
                                    <SelectItem value="pack">Balíček</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        {rewardType === 'coins' && (
                            <div className="space-y-2">
                                <Label htmlFor="reward-coins">Počet coinů</Label>
                                <Input id="reward-coins" type="number" value={coinsAmount} onChange={e => setCoinsAmount(Number(e.target.value || '0'))} />
                            </div>
                        )}
                        {rewardType === 'card' && (
                            <div className="space-y-2">
                                <Label htmlFor="reward-card">ID Karty</Label>
                                <Input id="reward-card" value={cardId} onChange={e => setCardId(e.target.value)} placeholder="player_01" />
                            </div>
                        )}
                        {rewardType === 'pack' && (
                            <div className="space-y-2">
                                <Label htmlFor="reward-pack">Typ balíčku</Label>
                                <Select value={packType} onValueChange={setPackType}>
                                    <SelectTrigger><SelectValue/></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="bronze">Bronzový</SelectItem>
                                        <SelectItem value="silver">Stříbrný</SelectItem>
                                        <SelectItem value="gold">Zlatý</SelectItem>
                                        <SelectItem value="premium">Prémiový</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                    </div>
                    <div className="mt-4">
                        <ImageUpload 
                            label="Obrázek odměny (volitelný - z zařízení)" 
                            imageUrl={imageUrl} 
                            onFileSelect={setSelectedFile}
                            folder="daily-rewards" 
                        />
                    </div>
                    <Button onClick={handleSaveReward} className="w-full mt-4">Uložit odměnu</Button>
                </div>

                <div>
                    <h3 className="text-lg font-medium mb-4">Plánované odměny (posledních 30 dní)</h3>
                    <div className="space-y-2 max-h-96 overflow-y-auto pr-2">
                        {Object.values(dailyRewards).sort((a, b) => b.date.localeCompare(a.date)).map(reward => (
                            <div key={reward.date} className="flex items-center justify-between bg-muted p-3 rounded-md">
                                <div>
                                    <p className="font-bold">{new Date(reward.date).toLocaleDateString('cs-CZ', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                                    <p className="text-sm text-muted-foreground">
                                        {reward.reward.type === 'coins' && `Odměna: ${reward.reward.amount} coinů`}
                                        {reward.reward.type === 'card' && `Odměna: Karta ${reward.reward.cardId}`}
                                        {reward.reward.type === 'pack' && `Odměna: Balíček (${reward.reward.packType})`}
                                    </p>
                                </div>
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="ghost" size="icon"><Trash2 className="h-4 w-4 text-destructive"/></Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Smazat odměnu?</AlertDialogTitle>
                                            <AlertDialogDescription>Odměna pro den {reward.date} bude smazána.</AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Zrušit</AlertDialogCancel>
                                            <AlertDialogAction onClick={() => handleDeleteReward(reward.date)}>Smazat</AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </div>
                        ))}
                        {Object.keys(dailyRewards).length === 0 && (
                            <p className="text-center text-muted-foreground py-8">Žádné naplánované odměny.</p>
                        )}
                    </div>
                </div>
            </CardContent>
        </UICard>
    );
}

function LeaguesPanel({ localConfig, onSave }: { localConfig: GameConfig, onSave: (config: GameConfig, msg: string) => void }) {
    const [editingId, setEditingId] = useState<string | null>(null);
    const [name, setName] = useState('');
    const [baseRating, setBaseRating] = useState(50);
    const [useBaseRating, setUseBaseRating] = useState(true);
    const [ratingRange, setRatingRange] = useState(5);
    const [rewardCoins, setRewardCoins] = useState(500);
    const [matchCount, setMatchCount] = useState(42);
    const [promoteWins, setPromoteWins] = useState(25);
    const [relegateWins, setRelegateWins] = useState(17);
    const { toast } = useToast();

    const handleCreateOrUpdateLeague = () => {
        if (!name) {
            toast({ variant: "destructive", title: "Chyba", description: "Zadejte název ligy." });
            return;
        }

        const leagueId = editingId || `league_${Date.now()}`;
        const newLeague: any = {
            id: leagueId,
            name,
            useBaseRating,
            ratingRange,
            rewardCoins,
            matchCount,
            promoteWins,
            relegateWins,
        };
        
        if (useBaseRating) {
            newLeague.baseRating = baseRating;
        }

        const newConfig = { ...localConfig };
        if (!newConfig.leagues) newConfig.leagues = {};
        newConfig.leagues[leagueId] = newLeague;
        
        onSave(newConfig, editingId ? `Liga '${name}' byla upravena.` : `Liga '${name}' byla vytvořena.`);
        resetForm();
    };

    const resetForm = () => {
        setEditingId(null);
        setName('');
        setBaseRating(50);
        setUseBaseRating(true);
        setRatingRange(5);
        setRewardCoins(500);
        setMatchCount(42);
        setPromoteWins(25);
        setRelegateWins(17);
    };

    const handleEditLeague = (league: League) => {
        setEditingId(league.id);
        setName(league.name);
        setBaseRating(league.baseRating || 50);
        setUseBaseRating(league.useBaseRating ?? true);
        setRatingRange(league.ratingRange);
        setRewardCoins(league.rewardCoins);
        setMatchCount(league.matchCount);
        setPromoteWins(league.promoteWins);
        setRelegateWins(league.relegateWins);
    };

    const handleDeleteLeague = (leagueId: string) => {
        const newConfig = { 
            ...localConfig,
            leagues: { ...(localConfig.leagues || {}) }
        };
        delete newConfig.leagues[leagueId];
        onSave(newConfig, 'Liga byla smazána.');
    };

    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                <div className="border-b pb-6">
                    <h3 className="text-lg font-medium">{editingId ? 'Upravit ligu' : 'Vytvořit novou ligu'}</h3>
                    <div className="grid md:grid-cols-2 gap-4 mt-4">
                        <div className="space-y-2">
                            <Label htmlFor="league-name">Název ligy</Label>
                            <Input id="league-name" value={name} onChange={e => setName(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="league-base-rating">Základní rating soupeřů</Label>
                            <div className="flex items-center gap-2">
                                <Input id="league-base-rating" type="number" value={baseRating} onChange={e => setBaseRating(Number(e.target.value || '0'))} disabled={!useBaseRating} />
                                <div className="flex items-center gap-1 whitespace-nowrap">
                                    <Checkbox id="use-base-rating" checked={useBaseRating} onCheckedChange={(checked) => setUseBaseRating(checked as boolean)} />
                                    <Label htmlFor="use-base-rating" className="text-xs">Použít</Label>
                                </div>
                            </div>
                            {!useBaseRating && <p className="text-[10px] text-muted-foreground">Rating se bude počítat podle hráče.</p>}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="league-rating-range">Rozptyl ratingu</Label>
                            <Input id="league-rating-range" type="number" value={ratingRange} onChange={e => setRatingRange(Number(e.target.value || '0'))} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="league-reward">Odměna za výhru v lize (coiny)</Label>
                            <Input id="league-reward" type="number" value={rewardCoins} onChange={e => setRewardCoins(Number(e.target.value || '0'))} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="league-matches">Počet zápasů</Label>
                            <Input id="league-matches" type="number" value={matchCount} onChange={e => setMatchCount(Number(e.target.value || '0'))} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="league-promote">Výhry pro postup</Label>
                            <Input id="league-promote" type="number" value={promoteWins} onChange={e => setPromoteWins(Number(e.target.value || '0'))} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="league-relegate">Výhry pro sestup</Label>
                            <Input id="league-relegate" type="number" value={relegateWins} onChange={e => setRelegateWins(Number(e.target.value || '0'))} />
                        </div>
                    </div>
                    <div className="flex gap-2 mt-4">
                        <Button onClick={handleCreateOrUpdateLeague} className="flex-1">{editingId ? 'Uložit změny' : 'Vytvořit ligu'}</Button>
                        {editingId && <Button variant="outline" onClick={resetForm}>Zrušit</Button>}
                    </div>
                </div>
                <div>
                    <h3 className="text-lg font-medium mb-4">Seznam lig</h3>
                    <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-2">
                        {Object.values(localConfig.leagues || {}).map(league => (
                            <div key={league.id} className="flex items-center justify-between bg-muted p-2 rounded-md">
                                <div>
                                    <p className="font-semibold">{league.name}</p>
                                    <p className="text-sm text-muted-foreground">
                                        Rating: {league.useBaseRating ? `${league.baseRating} (±${league.ratingRange})` : `Podle hráče (±${league.ratingRange})`}, 
                                        Zápasů: {league.matchCount}
                                    </p>
                                </div>
                                <div className="flex gap-1">
                                    <Button variant="ghost" size="icon" onClick={() => handleEditLeague(league)}><Edit className="h-4 w-4"/></Button>
                                    <AlertDialog>
                                        <AlertDialogTrigger asChild>
                                            <Button variant="ghost" size="icon"><Trash2 className="h-4 w-4 text-destructive"/></Button>
                                        </AlertDialogTrigger>
                                        <AlertDialogContent>
                                            <AlertDialogHeader>
                                                <AlertDialogTitle>Opravdu smazat ligu?</AlertDialogTitle>
                                                <AlertDialogDescription>
                                                    Tato akce je nevratná. Liga '{league.name}' bude smazána.
                                                </AlertDialogDescription>
                                            </AlertDialogHeader>
                                            <AlertDialogFooter>
                                                <AlertDialogCancel>Zrušit</AlertDialogCancel>
                                                <AlertDialogAction onClick={() => handleDeleteLeague(league.id)}>Smazat</AlertDialogAction>
                                            </AlertDialogFooter>
                                        </AlertDialogContent>
                                    </AlertDialog>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </CardContent>
        </UICard>
    );
}

function SituationsPanel({ localConfig, onSave, setIsLoading }: { localConfig: GameConfig, onSave: (config: GameConfig, msg: string) => void, setIsLoading: (loading: boolean) => void }) {
    const { toast } = useToast();
    const [importText, setImportText] = useState('');
    const [totalLevels, setTotalLevels] = useState(localConfig.totalSituationLevels || 500);

    const [rewardLevel, setRewardLevel] = useState<number>(10);
    const [rewardType, setRewardType] = useState<'coins' | 'card' | 'pack' | 'power' | 'rankPoints' | 'signingPoints'>('coins');
    const [rewardAmount, setRewardAmount] = useState<number>(100);
    const [rewardCardId, setRewardCardId] = useState<string>('');
    const [rewardPackType, setRewardPackType] = useState<string>('gold');

  const handleImport = async () => {
        if (!importText) {
            toast({ variant: 'destructive', title: 'Chyba', description: 'Vložte JSON se situacemi.' });
            return;
        }

        setIsLoading(true);
        try {
            const jsonSituations = JSON.parse(importText);
            if (!Array.isArray(jsonSituations)) throw new Error('JSON must be an array');
            const newConfig = { ...localConfig };
            newConfig.situationsPool = jsonSituations;
            onSave(newConfig, `Úspěšně naimportováno ${jsonSituations.length} situací (JSON).`);
            setImportText('');
        } catch (e) {
            console.error('JSON import error:', e);
            toast({ variant: 'destructive', title: 'Chyba', description: 'Neplatný JSON. Zkontrolujte formát.' });
        } finally {
            setIsLoading(false);
        }
  };

  // Delete all situations
  const handleDeleteAllSituations = async () => {
    const confirm = window.confirm("Opravdu chcete smazat všechny situace? Tato akce je nevratná.");
    if (!confirm) return;
    setIsLoading(true);
    try {
      const newConfig = { ...localConfig, situationsPool: [] };
      onSave(newConfig, "Všechny situace byly smazány.");
    } catch (error) {
      console.error("Error deleting all situations:", error);
      toast({ variant: "destructive", title: "Chyba", description: "Nelze smazat situace." });
    } finally {
      setIsLoading(false);
    }
  };

    const handleSaveLevels = () => {
        const newConfig = { ...localConfig };
        newConfig.totalSituationLevels = totalLevels;
        onSave(newConfig, `Celkový počet levelů nastaven na ${totalLevels}.`);
    };

    const handleAddReward = () => {
        if (!rewardLevel || rewardLevel <= 0 || rewardLevel > totalLevels) {
            toast({ variant: 'destructive', title: 'Chyba', description: 'Neplatný level odměny.' });
            return;
        }

        const reward: any = { type: rewardType };
        if (rewardType === 'coins' || rewardType === 'power' || rewardType === 'rankPoints' || rewardType === 'signingPoints') reward.amount = rewardAmount;
        if (rewardType === 'card') reward.cardId = rewardCardId;
        if (rewardType === 'pack') reward.packType = rewardPackType;

        const newConfig = { ...localConfig };
        if (!newConfig.situationRewards) newConfig.situationRewards = {};
        newConfig.situationRewards[rewardLevel] = { level: rewardLevel, reward };
        
        onSave(newConfig, `Odměna pro level ${rewardLevel} přidána.`);
    };

    const handleDeleteReward = (level: number) => {
        const newConfig = { ...localConfig };
        if (newConfig.situationRewards) {
            delete newConfig.situationRewards[level];
            onSave(newConfig, `Odměna pro level ${level} byla smazána.`);
        }
    };

    const rewards = Object.values(localConfig.situationRewards || {}).sort((a, b) => a.level - b.level);

    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                <div>
                    <h3 className="text-lg font-medium mb-4">Import Situací</h3>
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <Label>Vložit text přímo</Label>
                            <Textarea value={importText} onChange={e => setImportText(e.target.value)} placeholder="název: První zápas\nčas zápasu: 15:30\nsituace: Tým prohrává...\nodpovědi: Kopnout do levého rohu, Kopnout doprostřed...\nsprávná odpověď: Kopnout doprostřed" rows={6} />
                        </div>
            <Button onClick={handleImport} className="w-full mb-2">Načíst a rozparsovat situace</Button>
            <Button variant="destructive" onClick={handleDeleteAllSituations} className="w-full">Smazat všechny situace</Button>
                        <p className="text-sm text-muted-foreground text-center">
                            Aktuálně nahráno situací: <span className="font-bold">{localConfig.situationsPool?.length || 0}</span>
                        </p>
                    </div>
                </div>

                <div className="border-t pt-6">
                    <h3 className="text-lg font-medium mb-4">Nastavení Levelů a Odměn</h3>
                    <div className="grid md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <Label>Celkový počet levelů (např. 500)</Label>
                            <div className="flex gap-2">
                                <Input type="number" value={totalLevels} onChange={e => setTotalLevels(Number(e.target.value))} />
                                <Button onClick={handleSaveLevels}>Uložit</Button>
                            </div>
                        </div>
                    </div>

                    <div className="mt-6 p-4 border rounded-md">
                        <h4 className="font-medium mb-4">Přidat bonusovou odměnu</h4>
                        <div className="grid md:grid-cols-4 gap-4 items-end">
                            <div className="space-y-2">
                                <Label>Level</Label>
                                <Input type="number" value={rewardLevel} onChange={e => setRewardLevel(Number(e.target.value))} />
                            </div>
                            <div className="space-y-2">
                                <Label>Typ</Label>
                                <Select value={rewardType} onValueChange={(v: any) => setRewardType(v)}>
                                    <SelectTrigger><SelectValue/></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="coins">Coiny</SelectItem>
                                        <SelectItem value="power">Síla (trénink)</SelectItem>
                                        <SelectItem value="rankPoints">Rank-up body</SelectItem>
                                        <SelectItem value="signingPoints">Signing Points</SelectItem>
                                        <SelectItem value="card">Karta</SelectItem>
                                        <SelectItem value="pack">Balíček</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            {(rewardType === 'coins' || (rewardType as string) === 'power' || (rewardType as string) === 'rankPoints' || (rewardType as string) === 'signingPoints') && (
                                <div className="space-y-2">
                                    <Label>Počet</Label>
                                    <Input type="number" value={rewardAmount} onChange={e => setRewardAmount(Number(e.target.value))} />
                                </div>
                            )}
                            {rewardType === 'card' && (
                                <div className="space-y-2">
                                    <Label>ID Karty</Label>
                                    <Input value={rewardCardId} onChange={e => setRewardCardId(e.target.value)} />
                                </div>
                            )}
                            {rewardType === 'pack' && (
                                <div className="space-y-2">
                                    <Label>Typ balíčku</Label>
                                    <Select value={rewardPackType} onValueChange={setRewardPackType}>
                                        <SelectTrigger><SelectValue/></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="bronze">Bronzový</SelectItem>
                                            <SelectItem value="silver">Stříbrný</SelectItem>
                                            <SelectItem value="gold">Zlatý</SelectItem>
                                            <SelectItem value="premium">Prémiový</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            )}
                            <Button onClick={handleAddReward}>Přidat odměnu</Button>
                        </div>
                    </div>

                    <div className="mt-6 space-y-2">
                        <h4 className="font-medium">Seznam bonusových odměn</h4>
                        <div className="max-h-64 overflow-y-auto space-y-2 pr-2">
                            {rewards.length === 0 ? <p className="text-sm text-muted-foreground">Žádné bonusové odměny nejsou nastaveny.</p> : rewards.map(r => (
                                <div key={r.level} className="flex justify-between items-center p-2 bg-muted rounded-md">
                                    <div>
                                        <span className="font-bold mr-2">Level {r.level}</span>
                                        <span className="text-sm">
                                            {r.reward.type === 'coins' && `(${r.reward.amount} coinů)`}
                                            {r.reward.type === 'card' && `(Karta: ${r.reward.cardId})`}
                                            {r.reward.type === 'pack' && `(Balíček: ${r.reward.packType})`}
                                        </span>
                                    </div>
                                    <Button variant="ghost" size="icon" onClick={() => handleDeleteReward(r.level)}>
                                        <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </CardContent>
        </UICard>
    );
}

function SettingsPanel({ localConfig, onSave }: { localConfig: GameConfig, onSave: (config: GameConfig, msg: string) => void }) {
    const [settings, setSettings] = useState<GameSettings>(localConfig.settings);

    const handleSave = () => {
        const newConfig = { ...localConfig, settings };
        onSave(newConfig, "Herní nastavení bylo uloženo.");
    };
    
    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setSettings(prev => ({...prev, [name]: Number(value) }));
    };

    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                <h3 className="text-lg font-medium">Herní Nastavení</h3>
                <div className="grid md:grid-cols-2 gap-4">
                     <div className="space-y-2">
                        <Label htmlFor="leagueMatchCount">Počet zápasů v lize</Label>
                        <Input id="leagueMatchCount" name="leagueMatchCount" type="number" value={settings.leagueMatchCount} onChange={handleInputChange} />
                    </div>
                     <div className="space-y-2">
                        <Label htmlFor="matchRewardCoins">Odměna za výhru v zápase (coiny)</Label>
                        <Input id="matchRewardCoins" name="matchRewardCoins" type="number" value={settings.matchRewardCoins} onChange={handleInputChange} />
                    </div>
                     <div className="space-y-2">
                        <Label htmlFor="leagueWinRewardCoins">Bonus za výhru v lize (coiny)</Label>
                        <Input id="leagueWinRewardCoins" name="leagueWinRewardCoins" type="number" value={settings.leagueWinRewardCoins} onChange={handleInputChange} />
                    </div>
                     <div className="space-y-2">
                        <Label htmlFor="aiRatingRange">Rozptyl hodnocení AI soupeřů</Label>
                        <Input id="aiRatingRange" name="aiRatingRange" type="number" value={settings.aiRatingRange} onChange={handleInputChange} />
                    </div>
                     <div className="space-y-2">
                        <Label htmlFor="stadiumExchangeRate">Kurz směnárny — Stadion Tycoon (€ za 1 coin)</Label>
                        <Input id="stadiumExchangeRate" name="stadiumExchangeRate" type="number" step="0.01" min="0" value={settings.stadiumExchangeRate ?? 1} onChange={handleInputChange} />
                        <p className="text-[10px] text-muted-foreground">Kolik eur dostane hráč ve směnárně Stadionu za 1 coin z hlavní hry. Projeví se hned v aktivní směnárně.</p>
                    </div>
                </div>
                 <Button onClick={handleSave} className="w-full">Uložit nastavení</Button>
            </CardContent>
        </UICard>
    )
}


function CardsPanel({ localConfig, firestore, setIsLoading }: { localConfig: GameConfig, firestore: Firestore | null, setIsLoading: (loading: boolean) => void }) {
    const [cardId, setCardId] = useState('');
    const [attack, setAttack] = useState(50);
    const [defense, setDefense] = useState(50);
    const [overall, setOverall] = useState(50);
    const [price, setPrice] = useState(100);
    const [isGoalkeeper, setIsGoalkeeper] = useState(false);
    const [edition, setEdition] = useState<CardEdition>('basic');
    const [imagePreview, setImagePreview] = useState<string | null>(null);
    const [imageFile, setImageFile] = useState<File | null>(null);
    const { toast } = useToast();
    
    // Edition management state
    const [availableEditions, setAvailableEditions] = useState<CardEdition[]>(
        Array.from(new Set([...CARD_EDITIONS, ...(localConfig.customEditions || [])]))
    );
    const [newEdition, setNewEdition] = useState('');
    const [showEditionManager, setShowEditionManager] = useState(false);
    
    // Cleaning mode state
    const [cleaningMode, setCleaningMode] = useState(false);
    const [cardsWithoutEdition, setCardsWithoutEdition] = useState<Card[]>([]);
    const [currentCleaningIndex, setCurrentCleaningIndex] = useState(0);
    const [cleaningEdition, setCleaningEdition] = useState<CardEdition>('basic');
    const [loadingCards, setLoadingCards] = useState(false);

    const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            const file = e.target.files[0];
            setImageFile(file);
            const reader = new FileReader();
            reader.onloadend = () => {
                setImagePreview(reader.result as string);
            };
            reader.readAsDataURL(file);
        }
    };

    const handleSaveCard = async () => {
        if (!cardId || !imagePreview) {
            toast({ variant: 'destructive', title: 'Chyba', description: 'Vyplňte ID karty a vyberte obrázek.' });
            return;
        }
        if (!firestore) {
            toast({ variant: 'destructive', title: 'Chyba', description: 'Spojení s databází není dostupné.' });
            return;
        }
        
        setIsLoading(true);
        try {
            const cardRef = doc(firestore, 'cards', cardId);
            const newCard: Card = {
                id: cardId,
                name: cardId, // Added name property
                imageUrl: imagePreview, // saving as base64
                attack, defense, overall, price,
                isGoalkeeper,
                edition,
            };

            await setDoc(cardRef, newCard);
            toast({ title: 'Úspěch', description: `Karta ${cardId} byla uložena.` });

            // Reset form
            setCardId(''); setAttack(50); setDefense(50); setOverall(50); setPrice(100); setIsGoalkeeper(false); setEdition('basic'); setImagePreview(null); setImageFile(null);

        } catch (error) {
            console.error("Error saving card:", error);
            toast({ variant: "destructive", title: "Chyba", description: "Nepodařilo se uložit kartu." });
        } finally {
            setIsLoading(false);
        }
    };
    
    // Edition management functions
    const handleAddEdition = async () => {
        if (newEdition && !availableEditions.includes(newEdition as CardEdition)) {
            const editionToAdd = newEdition.toLowerCase().replace(/\s+/g, '_') as CardEdition;
            const updatedEditions = [...availableEditions, editionToAdd];
            
            if (firestore) {
                const configRef = doc(firestore, 'game', 'config');
                const customEditions = updatedEditions.filter(ed => !CARD_EDITIONS.includes(ed as any));
                await setDoc(configRef, { customEditions }, { merge: true });
            }

            setAvailableEditions(updatedEditions);
            setNewEdition('');
            toast({ title: 'Úspěch', description: `Edice ${editionToAdd} byla přidána a uložena.` });
        }
    };
    
    const handleDeleteEdition = async (editionToDelete: CardEdition) => {
        const updatedEditions = availableEditions.filter(e => e !== editionToDelete);
        
        if (firestore) {
            const configRef = doc(firestore, 'game', 'config');
            const customEditions = updatedEditions.filter(ed => !CARD_EDITIONS.includes(ed as any));
            await setDoc(configRef, { customEditions }, { merge: true });
        }

        setAvailableEditions(updatedEditions);
        toast({ title: 'Úspěch', description: `Edice ${editionToDelete} byla odebrána.` });
    };
    
    // Cleaning mode functions
    const startCleaningMode = async () => {
        if (!firestore) {
            toast({ variant: 'destructive', title: 'Chyba', description: 'Spojení s databází není dostupné.' });
            return;
        }
        
        setLoadingCards(true);
        try {
            const cardsRef = collection(firestore, 'cards');
            const snapshot = await getDocs(cardsRef);
            const cards: Card[] = [];
            
            snapshot.forEach((doc) => {
                const cardData = doc.data() as Card;
                if (!cardData.edition) {
                    cards.push(cardData);
                }
            });
            
            setCardsWithoutEdition(cards);
            setCurrentCleaningIndex(0);
            setCleaningMode(true);
            
            if (cards.length === 0) {
                toast({ title: 'Info', description: 'Všechny karty mají nastavenou edici.' });
            }
        } catch (error) {
            console.error("Error loading cards:", error);
            toast({ variant: 'destructive', title: 'Chyba', description: 'Nepodařilo se načíst karty.' });
        } finally {
            setLoadingCards(false);
        }
    };
    
    const handleSaveCleaningCard = async () => {
        if (!firestore || cardsWithoutEdition.length === 0) return;
        
        const currentCard = cardsWithoutEdition[currentCleaningIndex];
        
        setIsLoading(true);
        try {
            const cardRef = doc(firestore, 'cards', currentCard.id);
            await setDoc(cardRef, { ...currentCard, edition: cleaningEdition }, { merge: true });
            
            toast({ title: 'Úspěch', description: `Karta ${currentCard.id} byla aktualizována.` });
            
            // Move to next card
            const newCards = cardsWithoutEdition.filter((_, index) => index !== currentCleaningIndex);
            setCardsWithoutEdition(newCards);
            
            if (newCards.length === 0) {
                setCleaningMode(false);
                toast({ title: 'Hotovo', description: 'Všechny karty mají nyní nastavenou edici!' });
            }
        } catch (error) {
            console.error("Error updating card:", error);
            toast({ variant: "destructive", title: "Chyba", description: "Nepodařilo se aktualizovat kartu." });
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeleteCard = async (idToDelete: string) => {
        if (!firestore) {
            toast({ variant: 'destructive', title: 'Chyba', description: 'Spojení s databází není dostupné.' });
            return;
        }
        setIsLoading(true);

        const cardRef = doc(firestore, 'cards', idToDelete);
        const configRef = doc(firestore, 'game', 'config');

        try {
            await runTransaction(firestore, async (transaction) => {
                const configSnap = await transaction.get(configRef);
                if (!configSnap.exists()) {
                    throw "Game config not found!";
                }

                const configData = configSnap.data() as Omit<GameConfig, 'cards'>;
                
                configData.shopOffers = configData.shopOffers.filter(
                    offer => !(offer.type === 'card' && offer.itemId === idToDelete)
                );
                configData.starterPack.cardIds = configData.starterPack.cardIds.filter(
                    id => id !== idToDelete
                );

                transaction.update(configRef, { 
                    shopOffers: configData.shopOffers,
                    starterPack: configData.starterPack
                });

                transaction.delete(cardRef);
            });
            
            toast({ title: "Úspěch", description: `Karta ${idToDelete} byla smazána.` });
        } catch (error) {
            console.error("Error deleting card:", error);
            toast({ variant: "destructive", title: "Chyba", description: "Nepodařilo se smazat kartu." });
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                <div>
                    <h3 className="text-lg font-medium mb-4">Galerie karet</h3>
                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4 max-h-96 overflow-y-auto p-2 bg-muted rounded-md">
                        {Object.values(localConfig.cards).map(card => (
                            <div key={card.id} className="relative group aspect-[2/3] bg-card rounded-md overflow-hidden border">
                                <Image src={card.imageUrl} alt={card.id} fill className="object-contain" />
                                <div className="absolute bottom-0 w-full bg-black/70 text-white p-1 text-xs text-center font-bold">
                                    {card.id} (OVR: {card.overall}) {card.isGoalkeeper && '(GK)'}
                                </div>
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="destructive" size="icon" className="absolute top-1 right-1 h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity">
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Opravdu smazat kartu?</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                Tato akce je nevratná. Karta '{card.id}' bude permanentně smazána.
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Zrušit</AlertDialogCancel>
                                            <AlertDialogAction onClick={() => handleDeleteCard(card.id)}>Smazat</AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="border-t pt-6">
                    <h3 className="text-lg font-medium mb-4">Přidat novou kartu</h3>
                    <div className="grid md:grid-cols-2 gap-6">
                        <div className="space-y-4">
                            <div className="space-y-2">
                                <Label htmlFor="card-id">ID karty</Label>
                                <Input id="card-id" value={cardId} onChange={e => setCardId(e.target.value)} placeholder="player_01" />
                            </div>
                             <div className="space-y-2">
                                <Label htmlFor="card-image">Obrázek karty</Label>
                                <Input id="card-image" type="file" accept="image/*" onChange={handleImageChange} />
                            </div>
                            <div className="aspect-[2/3] w-full max-w-[200px] bg-muted rounded-md flex items-center justify-center overflow-hidden border-2 border-dashed">
                                {imagePreview ? <Image src={imagePreview} alt="Náhled" width={200} height={300} className="object-contain"/> : <span className="text-sm text-muted-foreground p-4 text-center">Náhled obrázku</span>}
                            </div>
                        </div>
                        <div className="space-y-4">
                             <div className="grid grid-cols-3 gap-4">
                                <div className="space-y-2">
                                    <Label htmlFor="card-attack">Útok</Label>
                                    <Input id="card-attack" type="number" value={attack} onChange={e => setAttack(Number(e.target.value || '0'))} />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="card-defense">Obrana</Label>
                                    <Input id="card-defense" type="number" value={defense} onChange={e => setDefense(Number(e.target.value || '0'))} />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="card-overall">Hodnocení</Label>
                                    <Input id="card-overall" type="number" value={overall} onChange={e => setOverall(Number(e.target.value || '0'))} />
                                </div>
                            </div>
                             <div className="space-y-2">
                                <Label htmlFor="card-price">Cena (coiny)</Label>
                                <Input id="card-price" type="number" value={price} onChange={e => setPrice(Number(e.target.value || '0'))} />
                            </div>
                            <div className="flex items-center space-x-2">
                                <Checkbox id="is-goalkeeper" checked={isGoalkeeper} onCheckedChange={(checked) => setIsGoalkeeper(checked as boolean)} />
                                <Label htmlFor="is-goalkeeper">Brankář</Label>
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="card-edition">Edice</Label>
                                <Select value={edition} onValueChange={(value) => setEdition(value as CardEdition)}>
                                    <SelectTrigger id="card-edition">
                                        <SelectValue placeholder="Vyberte edici" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {availableEditions.map((ed) => (
                                            <SelectItem key={ed} value={ed}>{ed}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                         <Button onClick={handleSaveCard} className="w-full">Uložit kartu</Button>
                         <Button onClick={startCleaningMode} variant="outline" className="w-full mt-2">Čistící mód</Button>
                         <Button onClick={() => setShowEditionManager(prev => !prev)} variant="secondary" className="w-full mt-2">Spravovat edice</Button>
                         <Button onClick={() => setShowEditionManager(prev => !prev)} variant="secondary" className="w-full mt-2">Spravovat edice</Button>
                            {cleaningMode && cardsWithoutEdition.length > 0 && (
                                <AlertDialog open={true} onOpenChange={() => setCleaningMode(false)}>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Čistící mód</AlertDialogTitle>
                                            <AlertDialogDescription>Karta {cardsWithoutEdition[currentCleaningIndex]?.id} nemá edici. Vyberte:</AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <Select value={cleaningEdition} onValueChange={(v) => setCleaningEdition(v as CardEdition)}>
                                            <SelectTrigger><SelectValue /></SelectTrigger>
                                            <SelectContent>
                                                {availableEditions.map(e => <SelectItem key={e} value={e}>{e}</SelectItem>)}
                                            </SelectContent>
                                        </Select>
                                        <AlertDialogFooter><Button onClick={handleSaveCleaningCard}>Uložit</Button></AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            )}
                            {/* Edition manager */}
                            {showEditionManager && (
                                <div className="mt-4 border-t pt-4">
                                    <h4 className="text-lg font-medium mb-2">Seznam edic</h4>
                                    <div className="space-y-2 max-h-48 overflow-y-auto mb-2">
                                        {availableEditions.map(ed => (
                                            <div key={ed} className="flex items-center justify-between bg-muted p-2 rounded-md">
                                                <span className="font-medium">{ed}</span>
                                                <Button variant="destructive" size="icon" onClick={() => handleDeleteEdition(ed)}>
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="flex space-x-2">
                                        <Input placeholder="Nová edice" value={newEdition} onChange={e => setNewEdition(e.target.value)} />
                                        <Button onClick={handleAddEdition}>Přidat</Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </CardContent>
        </UICard>
    );
}

function ShopPanel({ localConfig, onSave }: { localConfig: GameConfig, onSave: (config: GameConfig, msg: string) => void }) {
    const [offerType, setOfferType] = useState<'card' | 'coins' | 'pack' | 'bundle'>('card');
    const [bundle, setBundle] = useState<RewardBundle>(emptyBundle());
    const [offerTitle, setOfferTitle] = useState('');
    // Selected editions for pack offers (optional)
    const [selectedEditions, setSelectedEditions] = useState<CardEdition[]>([]);
    const [cardId, setCardId] = useState('');
    const [cardQ, setCardQ] = useState('');
    // jen nové karty (nový formát) — staré se v obchodě nenabízejí
    const shopCards = Object.values(localConfig.cards || {}).filter((c: any) => !!(c.templateId || c.stats));
    const pickCard = (id: string) => {
        const c: any = localConfig.cards[id]; if (!c) return;
        setCardId(id); setCardQ(c.name || id); setPrice(suggestedCardPrice(c));
    };
    const [coinsAmount, setCoinsAmount] = useState(100);
    const [packCardCount, setPackCardCount] = useState(3);
    const [price, setPrice] = useState(50);
    const [imageUrl, setImageUrl] = useState('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const { toast } = useToast();
    const storage = useStorage();

    const handleSaveOffer = async () => {
        let finalImageUrl = imageUrl;
        if (selectedFile) {
            try {
                const storageRef = ref(storage, `shop/${Date.now()}_${selectedFile.name}`);
                const snapshot = await uploadBytes(storageRef, selectedFile);
                finalImageUrl = await getDownloadURL(snapshot.ref);
                setImageUrl(finalImageUrl);
                setSelectedFile(null);
            } catch (error) {
                console.error("Shop image upload failed:", error);
                toast({ variant: "destructive", title: "Chyba", description: "Obrázek se nepodařilo nahrát." });
                return;
            }
        }

        let offer: ShopOffer;
        if (offerType === 'card') {
            if (!cardId || !localConfig.cards[cardId]) {
                toast({ variant: "destructive", title: "Chyba", description: "Zadejte platné ID karty." });
                return;
            }
            offer = { id: `offer_${Date.now()}`, type: 'card', itemId: cardId, price, imageUrl: finalImageUrl || null };
        } else if (offerType === 'pack') {
             offer = {
                 id: `offer_${Date.now()}`,
                 type: 'pack',
                 itemId: `pack_${packCardCount}`,
                 price,
                 cardCount: packCardCount,
                 imageUrl: finalImageUrl || null,
                 // Include selected editions if any were chosen
                 editions: selectedEditions.length > 0 ? selectedEditions : undefined,
             };
        } else if (offerType === 'bundle') {
            if (bundleIsEmpty(bundle)) { toast({ variant: "destructive", title: "Chyba", description: "Balíček odměn je prázdný." }); return; }
            offer = { id: `offer_${Date.now()}`, type: 'bundle', itemId: 'bundle', price, bundle, title: offerTitle || undefined, imageUrl: finalImageUrl || null };
        } else {
            offer = { id: `offer_${Date.now()}`, type: 'coins', amount: coinsAmount, price, itemId: 'coins', imageUrl: finalImageUrl || null };
        }

        const newConfig = { ...localConfig };
        newConfig.shopOffers.push(offer);
        onSave(newConfig, `Nabídka přidána do obchodu.`);
        // Reset form
        setCardId(''); setCardQ(''); setCoinsAmount(100); setPrice(50); setPackCardCount(3); setImageUrl(''); setSelectedFile(null);
    };

    const handleDeleteOffer = (offerId: string) => {
        const newConfig = { ...localConfig };
        newConfig.shopOffers = newConfig.shopOffers.filter(offer => offer.id !== offerId);
        onSave(newConfig, 'Nabídka byla odebrána z obchodu.');
    };

    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                 <div>
                    <div className="mb-4 flex items-center justify-between">
                        <h3 className="text-lg font-medium">Aktuální nabídky</h3>
                        <AlertDialog>
                            <AlertDialogTrigger asChild><Button variant="destructive" size="sm">Smazat všechny nabídky karet ({localConfig.shopOffers.filter(o => o.type === 'card').length})</Button></AlertDialogTrigger>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>Smazat všechny karty z obchodu?</AlertDialogTitle>
                                    <AlertDialogDescription>Odstraní se jen nabídky karet z obchodu. Karty ve hře, balíčky, coiny a vlastní odměny zůstanou.</AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                    <AlertDialogCancel>Zrušit</AlertDialogCancel>
                                    <AlertDialogAction onClick={() => { const nc = { ...localConfig }; nc.shopOffers = nc.shopOffers.filter(o => o.type !== 'card'); onSave(nc, 'Karty odebrány z obchodu.'); }}>Smazat</AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>
                    </div>
                    <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-2">
                        {localConfig.shopOffers.map(offer => (
                            <div key={offer.id} className="flex items-center justify-between bg-muted p-2 rounded-md">
                                <div className="flex items-center gap-2">
                                    {offer.type === 'pack' ? <Package className="h-5 w-5"/> : <Coins className="h-5 w-5"/>}
                                    <div>
                                        <p className="font-semibold">
                                            {offer.type === 'card' && `Karta: ${(localConfig.cards[offer.itemId] as any)?.name || offer.itemId}`}
                                            {offer.type === 'coins' && `${offer.amount} coinů`}
                                            {offer.type === 'pack' && `Balíček: ${offer.cardCount} karet`}
                                            {offer.type === 'bundle' && `${offer.title ? offer.title + ' — ' : ''}${bundleSummary(offer.bundle)}`}
                                        </p>
                                        <p className="text-sm text-muted-foreground">Cena: {offer.price} coinů</p>
                                    </div>
                                </div>
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="ghost" size="icon"><Trash2 className="h-4 w-4"/></Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Opravdu smazat nabídku?</AlertDialogTitle>
                                            <AlertDialogDescription>Tato akce je nevratná.</AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Zrušit</AlertDialogCancel>
                                            <AlertDialogAction onClick={() => handleDeleteOffer(offer.id)}>Smazat</AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="border-t pt-6">
                    <h3 className="text-lg font-medium mb-4">Přidat novou nabídku</h3>
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <Label>Typ nabídky</Label>
                            <Select value={offerType} onValueChange={(v: any) => setOfferType(v)}>
                                <SelectTrigger><SelectValue/></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="card">Karta</SelectItem>
                                    <SelectItem value="coins">Coiny</SelectItem>
                                    <SelectItem value="pack">Balíček karet</SelectItem>
                                    <SelectItem value="bundle">Vlastní odměny (Síla, rank-up, náhodné…)</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        {offerType === 'card' ? (
                            <div className="space-y-2">
                                <Label htmlFor="offer-card-id">Karta (hledej podle jména nebo ID)</Label>
                                <Input id="offer-card-id" value={cardQ} onChange={e => { setCardQ(e.target.value); setCardId(''); }} placeholder="např. Příklenk…"/>
                                {cardId && localConfig.cards[cardId] && <p className="text-sm text-green-500">Vybráno: {(localConfig.cards[cardId] as any).name} · {(localConfig.cards[cardId] as any).edition} · OVR {(localConfig.cards[cardId] as any).overall}</p>}
                                {!cardId && cardQ.trim() && (
                                    <div className="max-h-56 overflow-y-auto rounded-md border">
                                        {shopCards.filter(c => (((c as any).name || '') + ' ' + c.id).toLowerCase().includes(cardQ.trim().toLowerCase())).slice(0, 40).map(c => (
                                            <button key={c.id} type="button" className="flex w-full justify-between px-3 py-1.5 text-left text-sm hover:bg-muted" onClick={() => pickCard(c.id)}>
                                                <span>{(c as any).name}</span><span className="text-muted-foreground">{(c as any).edition} · OVR {(c as any).overall}</span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        ) : offerType === 'coins' ? (
                            <div className="space-y-2">
                                <Label htmlFor="offer-coins-amount">Počet coinů</Label>
                                <Input id="offer-coins-amount" type="number" value={coinsAmount} onChange={e => setCoinsAmount(Number(e.target.value || '0'))}/>
                            </div>
                        ) : offerType === 'bundle' ? (
                            <div className="space-y-2">
                                <Label>Název nabídky (volitelný)</Label>
                                <Input value={offerTitle} onChange={e => setOfferTitle(e.target.value)} placeholder="Tréninkový balíček" />
                                <BundleEditor value={bundle} onChange={setBundle} />
                            </div>
                        ) : (
                             <div className="space-y-2">
                                 <Label htmlFor="offer-pack-count">Počet karet v balíčku</Label>
                                 <Input id="offer-pack-count" type="number" value={packCardCount} onChange={e => setPackCardCount(Number(e.target.value || '0'))}/>
                             </div>
                        )}
                        {/* Edition selection for pack offers */}
                        {offerType === 'pack' && (
                            <div className="space-y-2">
                                <Label>Edice balíčku (volitelné)</Label>
                                <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                                    {CARD_EDITIONS.map(ed => (
                                        <div key={ed} className="flex items-center space-x-2">
                                            <Checkbox
                                                id={`edition-${ed}`}
                                                checked={selectedEditions.includes(ed)}
                                                onCheckedChange={checked => {
                                                    const isChecked = !!checked;
                                                    setSelectedEditions(prev =>
                                                        isChecked ? [...prev, ed] : prev.filter(e => e !== ed)
                                                    );
                                                }}
                                            />
                                            <Label htmlFor={`edition-${ed}`} className="cursor-pointer">{ed}</Label>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                        <div className="space-y-2">
                            <Label htmlFor="offer-price">Cena (coiny)</Label>
                            <Input id="offer-price" type="number" value={price} onChange={e => setPrice(Number(e.target.value || '0'))}/>
                            {offerType === 'card' && cardId && localConfig.cards[cardId] && <p className="text-xs text-muted-foreground">Podle tabulky: hodnocení {ratingPrice((localConfig.cards[cardId] as any).overall)} + edice {editionPrice((localConfig.cards[cardId] as any).edition)} = {suggestedCardPrice(localConfig.cards[cardId] as any)} (můžeš přepsat)</p>}
                        </div>
                        <ImageUpload 
                            label="Obrázek nabídky (volitelný - z zařízení)" 
                            imageUrl={imageUrl} 
                            onFileSelect={setSelectedFile}
                            folder="shop" 
                        />
                        <Button onClick={handleSaveOffer} className="w-full">Přidat nabídku</Button>
                    </div>
                </div>
            </CardContent>
        </UICard>
    );
}

function StarterPanel({ localConfig, onSave }: { localConfig: GameConfig, onSave: (config: GameConfig, msg: string) => void }) {
    const [cards, setCards] = useState(localConfig.starterPack.cardIds.join(', '));
    const [coins, setCoins] = useState(localConfig.starterPack.coins);
    const { toast } = useToast();
    
    const handleSaveStarterPack = () => {
        const cardIds = cards.split(',').map(id => id.trim()).filter(Boolean);
        for (const id of cardIds) {
            if (!localConfig.cards[id]) {
                toast({ variant: "destructive", title: "Chyba", description: `Karta s ID '${id}' neexistuje.`});
                return;
            }
        }
        
        const newConfig = { ...localConfig };
        newConfig.starterPack = { cardIds, coins };
        onSave(newConfig, 'Starter Pack byl uložen.');
    };

    return (
        <UICard>
            <CardContent className="pt-6 space-y-4">
                <h3 className="text-lg font-medium">Nastavit Starter Pack</h3>
                <div className="space-y-2">
                    <Label htmlFor="starter-cards">ID karet (oddělené čárkou)</Label>
                    <Input id="starter-cards" value={cards} onChange={e => setCards(e.target.value)} placeholder="card1, card2, card3"/>
                </div>
                 <div className="space-y-2">
                    <Label htmlFor="starter-coins">Počáteční coiny</Label>
                    <Input id="starter-coins" type="number" value={coins} onChange={e => setCoins(Number(e.target.value || '0'))}/>
                </div>
                <Button onClick={handleSaveStarterPack} className="w-full">Uložit Starter Pack</Button>
            </CardContent>
        </UICard>
    );
}

function GiftCodesPanel({ localConfig, onSave }: { localConfig: GameConfig, onSave: (config: GameConfig, msg: string) => void }) {
    const [rewardType, setRewardType] = useState<'card' | 'coins' | 'bundle'>('coins');
    const [bundle, setBundle] = useState<RewardBundle>(emptyBundle());
    const [csv, setCsv] = useState('');
    const [cardId, setCardId] = useState('');
    const [coinsAmount, setCoinsAmount] = useState(100);
    const { toast } = useToast();

    const handleGenerateCode = () => {
        let reward: any;
        if (rewardType === 'card') {
            if (!cardId || !localConfig.cards[cardId]) {
                toast({ variant: "destructive", title: "Chyba", description: "Zadejte platné ID karty." });
                return;
            }
            reward = { type: 'card', cardId };
        } else if (rewardType === 'bundle') {
            if (bundleIsEmpty(bundle)) { toast({ variant: "destructive", title: "Chyba", description: "Balíček odměn je prázdný." }); return; }
            reward = { type: 'bundle', bundle };
        } else {
            reward = { type: 'coins', amount: coinsAmount };
        }

        const code = 'GIFT' + Math.random().toString(36).substring(2, 10).toUpperCase();
        
        const newGiftCode: GiftCode = {
            code,
            reward,
            createdAt: Date.now(),
            redeemedBy: [], // Initialize with an empty array
        };
        
        const newConfig = { ...localConfig };
        if (!newConfig.giftCodes) newConfig.giftCodes = {};
        newConfig.giftCodes[code] = newGiftCode;
        
        onSave(newConfig, `Dárkový kód vygenerován: ${code}`);
    };

    const importCsv = () => {
        const rows = parseBundleCsv(csv);
        if (!rows.length) { toast({ variant: "destructive", title: "Chyba", description: "CSV je prázdné nebo má špatnou hlavičku." }); return; }
        const newConfig = { ...localConfig, giftCodes: { ...(localConfig.giftCodes || {}) } };
        rows.forEach(r => { newConfig.giftCodes[r.code] = { code: r.code, reward: { type: 'bundle', bundle: r.bundle }, createdAt: Date.now(), redeemedBy: [] }; });
        setCsv('');
        onSave(newConfig, `Naimportováno ${rows.length} dárkových kódů.`);
    };
    const CSV_TEMPLATE = 'code,coins,power,rankPoints,cardIds,randomCards,randomMinOvr,randomMaxOvr,randomEdition,randomRolls,randomKinds,randomMin,randomMax\nSPECIAL1,500,20,1,player_01;player_02,0,,,,0,,,\nLUCKY,0,0,0,,1,10,20,,3,coins;power;rankPoints,5,50';

    const handleCopyCode = (code: string) => {
        navigator.clipboard.writeText(code);
        toast({ title: 'Zkopírováno!', description: `Kód ${code} byl zkopírován do schránky.` });
    };

    const handleDeleteCode = (code: string) => {
        const newConfig = { 
            ...localConfig,
            giftCodes: { ...(localConfig.giftCodes || {}) }
        };
        delete newConfig.giftCodes[code];
        onSave(newConfig, 'Dárkový kód byl smazán.');
    };

    const handleDeactivateAllCodes = () => {
        const newConfig = { 
            ...localConfig,
            giftCodes: { ...(localConfig.giftCodes || {}) }
        };
        Object.keys(newConfig.giftCodes).forEach(code => {
            if (newConfig.giftCodes[code].redeemedBy.length === 0) {
                newConfig.giftCodes[code].redeemedBy = ['DEACTIVATED'];
            }
        });
        onSave(newConfig, 'Všechny nepoužité kódy byly deaktivovány.');
    };

    const handleResetCode = (code: string) => {
        const newConfig = { 
            ...localConfig,
            giftCodes: { ...(localConfig.giftCodes || {}) }
        };
        newConfig.giftCodes[code].redeemedBy = [];
        onSave(newConfig, `Kód ${code} byl resetován.`);
    };

    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                <div>
                    <h3 className="text-lg font-medium mb-4">Vytvořit dárkový kód</h3>
                    <div className="space-y-2">
                        <Label>Typ odměny</Label>
                        <Select value={rewardType} onValueChange={(v: 'card' | 'coins' | 'bundle') => setRewardType(v)}>
                            <SelectTrigger><SelectValue/></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="coins">Coiny</SelectItem>
                                <SelectItem value="card">Karta</SelectItem>
                                <SelectItem value="bundle">Vlastní odměny (Síla, rank-up, náhodné…)</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    {rewardType === 'bundle' ? (
                        <div className="mt-2"><BundleEditor value={bundle} onChange={setBundle} /></div>
                    ) : rewardType === 'card' ? (
                        <div className="space-y-2">
                            <Label htmlFor="gift-card-id">ID Karty</Label>
                            <Input id="gift-card-id" value={cardId} onChange={e => setCardId(e.target.value)} placeholder="player_01"/>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            <Label htmlFor="gift-coins-amount">Počet coinů</Label>
                            <Input id="gift-coins-amount" type="number" value={coinsAmount} onChange={e => setCoinsAmount(Number(e.target.value || '0'))}/>
                        </div>
                    )}
                    <Button onClick={handleGenerateCode} className="w-full mt-4">Vygenerovat kód</Button>
                </div>

                <div className="border-t pt-6 space-y-2">
                    <h3 className="text-lg font-medium">Hromadný import kódů (CSV)</h3>
                    <p className="text-xs text-muted-foreground">Každý řádek = jeden kód s vlastními odměnami. Vlož CSV (nebo si nech vygenerovat od Claudea podle zadání).</p>
                    <textarea className="w-full h-28 rounded-md border bg-background p-2 text-xs font-mono" value={csv} onChange={e => setCsv(e.target.value)} placeholder={CSV_TEMPLATE} />
                    <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => setCsv(CSV_TEMPLATE)}>Vložit vzor</Button>
                        <Button size="sm" onClick={importCsv} disabled={!csv.trim()}>Importovat kódy</Button>
                    </div>
                </div>

                <div className="border-t pt-6">
                    <div className="flex items-center justify-between mb-4">
                        <h3 className="text-lg font-medium">Existující dárkové kódy</h3>
                        <AlertDialog>
                            <AlertDialogTrigger asChild>
                                <Button variant="outline" size="sm" className="text-destructive border-destructive hover:bg-destructive hover:text-destructive-foreground">
                                    Deaktivovat všechny
                                </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>Deaktivovat všechny kódy?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                        Všechny aktuálně nepoužité dárkové kódy budou označeny jako použité a nepůjdou uplatnit.
                                    </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                    <AlertDialogCancel>Zrušit</AlertDialogCancel>
                                    <AlertDialogAction onClick={handleDeactivateAllCodes}>Deaktivovat</AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>
                    </div>
                    <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-2">
                         {Object.values(localConfig.giftCodes || {}).sort((a,b) => b.createdAt - a.createdAt).map(gc => {
                            const isRedeemed = gc.redeemedBy && gc.redeemedBy.length > 0;
                            return (
                                <div key={gc.code} className="flex items-center justify-between bg-muted p-2 rounded-md">
                                    <div>
                                        <p className="font-semibold font-mono">{gc.code}</p>
                                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                            <span>Odměna: {gc.reward.type === 'coins' ? `${gc.reward.amount} coinů` : gc.reward.type === 'bundle' ? bundleSummary(gc.reward.bundle) : `Karta ${gc.reward.cardId}`}</span>
                                            <span className={cn("flex items-center gap-1 text-xs", isRedeemed ? 'text-red-500' : 'text-green-600')}>
                                                {isRedeemed ? <XCircle className="h-3 w-3" /> : <CheckCircle className="h-3 w-3" />}
                                                {isRedeemed ? 'Použitý' : 'Nepoužitý'}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        {isRedeemed && (
                                            <Button variant="ghost" size="icon" onClick={() => handleResetCode(gc.code)} title="Resetovat kód">
                                                <CheckCircle className="h-4 w-4 text-green-600" />
                                            </Button>
                                        )}
                                        <Button variant="ghost" size="icon" onClick={() => handleCopyCode(gc.code)}>
                                            <Copy className="h-4 w-4" />
                                        </Button>
                                        <AlertDialog>
                                            <AlertDialogTrigger asChild>
                                                <Button variant="ghost" size="icon"><Trash2 className="h-4 w-4 text-destructive"/></Button>
                                            </AlertDialogTrigger>
                                            <AlertDialogContent>
                                                <AlertDialogHeader>
                                                    <AlertDialogTitle>Opravdu smazat kód?</AlertDialogTitle>
                                                    <AlertDialogDescription>
                                                        Tato akce je nevratná. Kód '{gc.code}' bude smazán.
                                                    </AlertDialogDescription>
                                                </AlertDialogHeader>
                                                <AlertDialogFooter>
                                                    <AlertDialogCancel>Zrušit</AlertDialogCancel>
                                                    <AlertDialogAction onClick={() => handleDeleteCode(gc.code)}>Smazat</AlertDialogAction>
                                                </AlertDialogFooter>
                                            </AlertDialogContent>
                                        </AlertDialog>
                                    </div>
                                </div>
                            )
                         })}
                         {Object.keys(localConfig.giftCodes || {}).length === 0 && (
                            <p className="text-center text-muted-foreground py-4">Žádné kódy nebyly vytvořeny.</p>
                         )}
                    </div>
                </div>
            </CardContent>
        </UICard>
    );
}

function QuestsPanel({ localConfig, onSave }: { localConfig: GameConfig, onSave: (config: GameConfig, msg: string) => void }) {
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [minLevel, setMinLevel] = useState(0);
    const [maxLevel, setMaxLevel] = useState(10);
    const [condition, setCondition] = useState('Play:3');
    const [rewardType, setRewardType] = useState<'coins' | 'card'>('coins');
    const [rewardAmount, setRewardAmount] = useState(50);
    const [rewardCardId, setRewardCardId] = useState('');
    const [rewardLevel, setRewardLevel] = useState(100);
    const [questDay, setQuestDay] = useState(0);
    const { toast } = useToast();

    const handleCreateQuest = () => {
        if (!name || !description || !condition) {
             toast({ variant: "destructive", title: "Chyba", description: "Vyplňte všechna povinná pole." });
             return;
        }

        let reward: any;
        if (rewardType === 'coins') {
            reward = { type: 'coins', amount: rewardAmount };
        } else {
            if (!rewardCardId || !localConfig.cards[rewardCardId]) {
                 toast({ variant: "destructive", title: "Chyba", description: "Zadejte platné ID karty." });
                return;
            }
            reward = { type: 'card', cardId: rewardCardId };
        }

        const questId = `quest_${Date.now()}`;
        const newQuest: Quest = {
            id: questId,
            name,
            description,
            minLevel,
            maxLevel,
            condition,
            reward,
            rewardLevel,
            ...(questDay > 0 ? { day: questDay } : {}),
            createdAt: Date.now(),
        };

        const newConfig = { ...localConfig };
        if (!newConfig.quests) newConfig.quests = {};
        newConfig.quests[questId] = newQuest;
        
        onSave(newConfig, `Úkol '${name}' byl vytvořen.`);
        setName(''); setDescription(''); setCondition('Play:3');
    };

    const handleDeleteQuest = (questId: string) => {
        const newConfig = { 
            ...localConfig,
            quests: { ...(localConfig.quests || {}) }
        };
        delete newConfig.quests[questId];
        onSave(newConfig, `Úkol byl smazán.`);
    };

    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                <div className="border-b pb-6">
                    <h3 className="text-lg font-medium mb-4">Vytvořit nový úkol</h3>
                    <div className="space-y-2">
                        <Label htmlFor="quest-name">Název úkolu</Label>
                        <Input id="quest-name" value={name} onChange={e => setName(e.target.value)} />
                    </div>
                    <div className="space-y-2 mt-4">
                        <Label htmlFor="quest-desc">Popis</Label>
                        <Textarea id="quest-desc" value={description} onChange={e => setDescription(e.target.value)} />
                    </div>
                    <div className="grid grid-cols-2 gap-4 mt-4">
                        <div className="space-y-2">
                            <Label htmlFor="quest-min-level">Min. level</Label>
                            <Input id="quest-min-level" type="number" value={minLevel} onChange={e => setMinLevel(Number(e.target.value || '0'))} />
                        </div>
                         <div className="space-y-2">
                            <Label htmlFor="quest-max-level">Max. level</Label>
                            <Input id="quest-max-level" type="number" value={maxLevel} onChange={e => setMaxLevel(Number(e.target.value || '0'))} />
                        </div>
                    </div>
                    <div className="space-y-2 mt-4">
                        <Label htmlFor="quest-condition">Podmínka</Label>
                        <Input id="quest-condition" value={condition} onChange={e => setCondition(e.target.value)} />
                        <Accordion type="single" collapsible className="w-full">
                          <AccordionItem value="item-1">
                            <AccordionTrigger className="text-sm py-2">Zobrazit všechny typy podmínek</AccordionTrigger>
                            <AccordionContent>
                              <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-1">
                                <li><code>Play:&lt;počet&gt;</code> - Odehrané zápasy (liga/přátelské). Příklad: <code>Play:10</code></li>
                                <li><code>Win:&lt;počet&gt;</code> - Vyhrané zápasy. Příklad: <code>Win:5</code></li>
                                <li><code>FriendlyMatchesPlayed:&lt;počet&gt;</code> - Odehrané zápasy proti kamarádům. Příklad: <code>FriendlyMatchesPlayed:5</code></li>
                                <li><code>LeaguesCompleted:&lt;počet&gt;</code> - Dokončené ligy. Příklad: <code>LeaguesCompleted:3</code></li>
                                <li><code>PlayerLevel:&lt;počet&gt;</code> - Dosáhni určitého levelu. Příklad: <code>PlayerLevel:10</code></li>
                                <li><code>FriendsCount:&lt;počet&gt;</code> - Měj určitý počet přátel. Příklad: <code>FriendsCount:5</code></li>
                                <li><code>GiftsRedeemed:&lt;počet&gt;</code> - Uplatni určitý počet dárkových kódů. Příklad: <code>GiftsRedeemed:3</code></li>
                                <li><code>Get:coins:&lt;počet&gt;</code> - Dosáhni určitého počtu coinů. Příklad: <code>Get:coins:1000</code></li>
                                <li><code>Get:card:&lt;id_karty&gt;</code> - Získej specifickou kartu. Příklad: <code>Get:card:player_99</code></li>
                                <li><code>Open:packs:&lt;počet&gt;</code> - Otevřené balíčky. Příklad: <code>Open:packs:3</code></li>
                                <li><code>Chemistry:&lt;úroveň&gt;</code> - Dosáhni úrovně chemie týmu. Příklad: <code>Chemistry:5</code></li>
                                <li><code>TeamRating:&lt;hodnocení&gt;</code> - Dosáhni hodnocení týmu. Příklad: <code>TeamRating:85</code></li>
                                <li><code>OwnCardRating:&lt;hodnocení&gt;</code> - Vlastni kartu s minimálním hodnocením. Příklad: <code>OwnCardRating:90</code></li>
                                <li><code>PenaltyGoals:&lt;počet&gt;</code> - Vstřelené góly v penaltách. Příklad: <code>PenaltyGoals:10</code></li>
                                <li><code>PenaltySaves:&lt;počet&gt;</code> - Chycené penalty. Příklad: <code>PenaltySaves:5</code></li>
                                <li><code>PenaltyGames:&lt;počet&gt;</code> - Odehrané penaltové rozstřely. Příklad: <code>PenaltyGames:3</code></li>
                                <li><code>GoalkeeperSaves:&lt;počet&gt;</code> - Chycené střely v módu Brankář. Příklad: <code>GoalkeeperSaves:20</code></li>
                                <li><code>StrikerGoals:&lt;počet&gt;</code> - Vstřelené góly v módu Útočník. Příklad: <code>StrikerGoals:15</code></li>
                              </ul>
                            </AccordionContent>
                          </AccordionItem>
                        </Accordion>
                    </div>
                     <div className="grid grid-cols-2 gap-4 mt-4">
                        <div className="space-y-2">
                            <Label>Typ odměny</Label>
                             <Select value={rewardType} onValueChange={(v: 'coins' | 'card') => setRewardType(v)}>
                                <SelectTrigger><SelectValue/></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="coins">Coiny</SelectItem>
                                    <SelectItem value="card">Karta</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="quest-reward-level">Level odměna</Label>
                            <Input id="quest-reward-level" type="number" value={rewardLevel} onChange={e => setRewardLevel(Number(e.target.value || '0'))} />
                        </div>
                     </div>
                    {rewardType === 'coins' ? (
                         <div className="space-y-2 mt-4">
                            <Label htmlFor="quest-reward-amount">Počet coinů</Label>
                            <Input id="quest-reward-amount" type="number" value={rewardAmount} onChange={e => setRewardAmount(Number(e.target.value || '0'))} />
                        </div>
                    ) : (
                        <div className="space-y-2 mt-4">
                            <Label htmlFor="quest-reward-card">ID Karty</Label>
                            <Input id="quest-reward-card" value={rewardCardId} onChange={e => setRewardCardId(e.target.value)} />
                        </div>
                    )}
                    <div className="space-y-2 mt-4">
                        <Label>Záložka dne</Label>
                        <Select value={String(questDay)} onValueChange={v => setQuestDay(Number(v))}>
                            <SelectTrigger><SelectValue/></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="0">Bez dne (vždy dostupný)</SelectItem>
                                <SelectItem value="1">Day 1</SelectItem>
                                <SelectItem value="2">Day 2</SelectItem>
                                <SelectItem value="3">Day 3</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <Button onClick={handleCreateQuest} className="w-full mt-4">Vytvořit úkol</Button>
                </div>
                 <div>
                    <h3 className="text-lg font-medium my-4">Seznam úkolů</h3>
                    <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-2">
                        {Object.values(localConfig.quests || {}).map(quest => (
                            <div key={quest.id} className="flex items-center justify-between bg-muted p-2 rounded-md">
                                <div>
                                    <p className="font-semibold">{quest.name}{quest.day ? <span className="ml-2 text-xs rounded bg-primary/20 px-1.5 py-0.5">Day {quest.day}</span> : null}</p>
                                    <p className="text-sm text-muted-foreground">{quest.description}</p>
                                </div>
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="ghost" size="icon"><Trash2 className="h-4 w-4 text-destructive"/></Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Opravdu smazat úkol?</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                Tato akce je nevratná. Úkol '{quest.name}' bude smazán.
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Zrušit</AlertDialogCancel>
                                            <AlertDialogAction onClick={() => handleDeleteQuest(quest.id)}>Smazat</AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </div>
                        ))}
                    </div>
                </div>
            </CardContent>
        </UICard>
    );
}

function TournamentsPanel({ localConfig, onSave }: { localConfig: GameConfig, onSave: (config: GameConfig, msg: string) => void }) {
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [endDate, setEndDate] = useState('');
    const [entryFee, setEntryFee] = useState(0);
    const [matchType, setMatchType] = useState<'match' | 'penalty' | 'classic'>('match');
    const [imageUrl, setImageUrl] = useState('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [opponents, setOpponents] = useState<{
        quarterFinal: TournamentOpponent;
        semiFinal: TournamentOpponent;
        final: TournamentOpponent;
    }>({
        quarterFinal: { name: '', rating: 50 },
        semiFinal: { name: '', rating: 60 },
        final: { name: '', rating: 70 },
    });
    const [rewardType, setRewardType] = useState<'coins' | 'card'>('coins');
    const [rewardAmount, setRewardAmount] = useState(500);
    const [rewardCardId, setRewardCardId] = useState('');
    const { toast } = useToast();
    const storage = useStorage();

    const handleOpponentChange = (round: keyof typeof opponents, field: keyof TournamentOpponent, value: string | number) => {
        setOpponents(prev => ({
            ...prev,
            [round]: {
                ...prev[round],
                [field]: value
            }
        }));
    };

    const handleCreateTournament = async () => {
        if (!name || !endDate || !opponents.quarterFinal.name || !opponents.semiFinal.name || !opponents.final.name) {
            toast({ variant: "destructive", title: "Chyba", description: "Vyplňte všechny názvy, datum a jména soupeřů." });
            return;
        }

        let finalImageUrl = imageUrl;
        if (selectedFile) {
            try {
                const storageRef = ref(storage, `tournaments/${Date.now()}_${selectedFile.name}`);
                const snapshot = await uploadBytes(storageRef, selectedFile);
                finalImageUrl = await getDownloadURL(snapshot.ref);
                setImageUrl(finalImageUrl);
                setSelectedFile(null);
            } catch (error) {
                console.error("Tournament image upload failed:", error);
                toast({ variant: "destructive", title: "Chyba", description: "Obrázek se nepodařilo nahrát." });
                return;
            }
        }

        let reward: any;
        if (rewardType === 'coins') {
            reward = { type: 'coins', amount: rewardAmount };
        } else {
            if (!rewardCardId || !localConfig.cards[rewardCardId]) {
                toast({ variant: "destructive", title: "Chyba", description: "Zadejte platné ID karty." });
                return;
            }
            reward = { type: 'card', cardId: rewardCardId };
        }

        const tournamentId = `tourney_${Date.now()}`;
        const newTournament: Tournament = {
            id: tournamentId,
            name,
            description,
            endDate: new Date(endDate).getTime(),
            entryFee,
            matchType: matchType,
            opponents,
            reward,
            createdAt: Date.now(),
            active: true,
            imageUrl: finalImageUrl || null,
        };

        const newConfig = { ...localConfig };
        if (!newConfig.tournaments) newConfig.tournaments = {};
        newConfig.tournaments[tournamentId] = newTournament;
        
        onSave(newConfig, `Turnaj '${name}' byl vytvořen.`);
        setName(''); setEndDate(''); setSelectedFile(null);
    };

    const handleDeleteTournament = (tournamentId: string) => {
        const newConfig = { 
            ...localConfig,
            tournaments: { ...(localConfig.tournaments || {}) }
        };
        delete newConfig.tournaments[tournamentId];
        onSave(newConfig, 'Turnaj byl smazán.');
    };

    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                <div className="border-b pb-6">
                    <h3 className="text-lg font-medium">Vytvořit nový turnaj</h3>
                    <div className="space-y-2 mt-4">
                        <Label htmlFor="tourney-name">Název turnaje</Label>
                        <Input id="tourney-name" value={name} onChange={e => setName(e.target.value)} />
                    </div>
                    <div className="space-y-2 mt-4">
                        <Label htmlFor="tourney-desc">Popis turnaje</Label>
                        <Input id="tourney-desc" value={description} onChange={e => setDescription(e.target.value)} />
                    </div>
                     <div className="grid grid-cols-2 gap-4 mt-4">
                        <div className="space-y-2">
                            <Label htmlFor="tourney-end-date">Datum a čas konce</Label>
                            <Input id="tourney-end-date" type="datetime-local" value={endDate} onChange={e => setEndDate(e.target.value)} />
                        </div>
                         <div className="space-y-2">
                            <Label htmlFor="tourney-fee">Vstupní poplatek</Label>
                            <Input id="tourney-fee" type="number" value={entryFee} onChange={e => setEntryFee(Number(e.target.value || '0'))} />
                        </div>
                    </div>

                    <div className="space-y-2 mt-4">
                        <Label>Typ turnaje</Label>
                        <Select value={matchType} onValueChange={(v: 'match' | 'penalty' | 'classic') => setMatchType(v)}>
                            <SelectTrigger><SelectValue/></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="match">Head Soccer</SelectItem>
                                <SelectItem value="classic">Klasický zápas</SelectItem>
                                <SelectItem value="penalty">Penalty</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    
                    <div className="space-y-4 border-t pt-4 mt-4">
                        <h4 className="font-medium">Soupeři v turnaji</h4>
                        {Object.keys(opponents).map(key => {
                            const roundKey = key as keyof typeof opponents;
                            const roundName = roundKey === 'quarterFinal' ? 'Čtvrtfinále' : roundKey === 'semiFinal' ? 'Semifinále' : 'Finále';
                            return (
                                <div key={roundKey} className="p-2 border rounded-md">
                                    <p className="font-semibold mb-2">{roundName}</p>
                                    <div className="grid grid-cols-2 gap-2">
                                         <div className="space-y-1">
                                            <Label htmlFor={`tourney-${roundKey}-name`}>Jméno</Label>
                                            <Input id={`tourney-${roundKey}-name`} value={opponents[roundKey].name} onChange={e => handleOpponentChange(roundKey, 'name', e.target.value)} />
                                        </div>
                                         <div className="space-y-1">
                                            <Label htmlFor={`tourney-${roundKey}-rating`}>
                                                {matchType === 'match' ? 'Obtížnost' : matchType === 'classic' ? 'Rating' : 'Info'}
                                            </Label>
                                            {matchType === 'match' ? (
                                                <Select 
                                                    value={opponents[roundKey].difficulty || 'medium'} 
                                                    onValueChange={(v: any) => handleOpponentChange(roundKey, 'difficulty', v)}
                                                >
                                                    <SelectTrigger id={`tourney-${roundKey}-rating`}><SelectValue/></SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="easy">Lehká</SelectItem>
                                                        <SelectItem value="medium">Střední</SelectItem>
                                                        <SelectItem value="hard">Těžká</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            ) : matchType === 'classic' ? (
                                                <Input id={`tourney-${roundKey}-rating`} type="number" value={opponents[roundKey].rating || 0} onChange={e => handleOpponentChange(roundKey, 'rating', Number(e.target.value || '0'))} />
                                            ) : (
                                                <div className="h-10 flex items-center text-xs text-muted-foreground italic">
                                                    Není vyžadováno
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )
                        })}
                    </div>

                    <div className="space-y-2 border-t pt-4 mt-4">
                        <Label>Typ odměny</Label>
                         <Select value={rewardType} onValueChange={(v: 'coins' | 'card') => setRewardType(v)}>
                            <SelectTrigger><SelectValue/></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="coins">Coiny</SelectItem>
                                <SelectItem value="card">Karta</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    {rewardType === 'coins' ? (
                         <div className="space-y-2 mt-4">
                            <Label htmlFor="tourney-reward-amount">Počet coinů</Label>
                            <Input id="tourney-reward-amount" type="number" value={rewardAmount} onChange={e => setRewardAmount(Number(e.target.value || '0'))} />
                        </div>
                    ) : (
                        <div className="space-y-2 mt-4">
                            <Label htmlFor="tourney-reward-card">ID Karty</Label>
                            <Input id="tourney-reward-card" value={rewardCardId} onChange={e => setRewardCardId(e.target.value)} />
                        </div>
                    )}
                    <div className="mt-4">
                        <ImageUpload 
                            label="Obrázek turnaje (z zařízení)" 
                            imageUrl={imageUrl} 
                            onFileSelect={setSelectedFile} 
                            folder="tournaments" 
                        />
                    </div>
                    <Button onClick={handleCreateTournament} className="w-full mt-4">Vytvořit turnaj</Button>
                </div>
                <div>
                    <h3 className="text-lg font-medium mb-4">Seznam turnajů</h3>
                    <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-2">
                        {Object.values(localConfig.tournaments || {}).map(tournament => (
                            <div key={tournament.id} className="flex items-center justify-between bg-muted p-2 rounded-md">
                                <div>
                                    <p className="font-semibold">{tournament.name} {tournament.matchType === 'penalty' && '(Penalty)'}</p>
                                    <p className="text-sm text-muted-foreground">Konec: {new Date(tournament.endDate).toLocaleDateString()}</p>
                                </div>
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="ghost" size="icon"><Trash2 className="h-4 w-4 text-destructive"/></Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Opravdu smazat turnaj?</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                Tato akce je nevratná. Turnaj '{tournament.name}' bude smazán.
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Zrušit</AlertDialogCancel>
                                            <AlertDialogAction onClick={() => handleDeleteTournament(tournament.id)}>Smazat</AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </div>
                        ))}
                    </div>
                </div>
            </CardContent>
        </UICard>
    );
}

interface ReportedSituation {
    id: string; // Document ID from Firestore
    level: number;
    reportedBy: string;
    timestamp: Timestamp;
    resolved: boolean;
    situation: Situation; // The actual reported situation object
}

function ReportedSituationsPanel({ firestore, setIsLoading }: { firestore: Firestore | null, setIsLoading: (loading: boolean) => void }) {
    const [reportedSituations, setReportedSituations] = useState<ReportedSituation[]>([]);
    const { toast } = useToast();

    useEffect(() => {
        if (!firestore) return;

        const fetchReports = async () => {
            setIsLoading(true);
            try {
                const q = query(collection(firestore, 'situationReports'), orderBy('timestamp', 'desc'));
                const querySnapshot = await getDocs(q);
                const reports: ReportedSituation[] = [];
                querySnapshot.forEach(doc => {
                    const data = doc.data();
                    reports.push({
                        id: doc.id,
                        level: data.level,
                        reportedBy: data.reportedBy,
                        timestamp: data.timestamp,
                        resolved: data.resolved,
                        situation: data.situation as Situation,
                    } as ReportedSituation);
                });
                setReportedSituations(reports);
            } catch (error) {
                console.error("Error fetching reported situations:", error);
                toast({ variant: "destructive", title: "Chyba", description: "Nepodařilo se načíst nahlášené situace." });
            } finally {
                setIsLoading(false);
            }
        };

        fetchReports();
    }, [firestore, setIsLoading, toast]);

    const handleResolveReport = async (reportId: string) => {
        if (!firestore) return;
        setIsLoading(true);
        try {
            await setDoc(doc(firestore, 'situationReports', reportId), { resolved: true }, { merge: true });
            setReportedSituations(prev => prev.filter(report => report.id !== reportId));
            toast({ title: "Úspěch", description: "Situace byla označena jako vyřešená." });
        } catch (error) {
            console.error("Error resolving report:", error);
            toast({ variant: "destructive", title: "Chyba", description: "Nepodařilo se označit situaci jako vyřešenou." });
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeleteReport = async (reportId: string) => {
        if (!firestore) return;
        setIsLoading(true);
        try {
            await deleteDoc(doc(firestore, 'situationReports', reportId));
            setReportedSituations(prev => prev.filter(report => report.id !== reportId));
            toast({ title: "Úspěch", description: "Nahlášená situace byla smazána." });
        } catch (error) {
            console.error("Error deleting report:", error);
            toast({ variant: "destructive", title: "Chyba", description: "Nepodařilo se smazat nahlášenou situaci." });
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                <h3 className="text-lg font-medium mb-4">Nahlášené situace</h3>
                <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-2">
                    {reportedSituations.length === 0 ? (
                        <p className="text-center text-muted-foreground py-8">Žádné nahlášené situace.</p>
                    ) : (
                        reportedSituations.filter(report => !report.resolved).map(report => (
                            <div key={report.id} className="border rounded-md p-4 bg-muted space-y-2">
                                <p className="font-semibold">Level: {report.level}</p>
                                <p className="text-sm text-muted-foreground">Nahlášeno uživatelem: {report.reportedBy} ({new Date(report.timestamp.toDate()).toLocaleString()})</p>
                                <p className="mt-2 font-medium">{report.situation.situation}</p>
                                <div className="space-y-1 mt-2">
                                    {report.situation.options.map((option, idx) => (
                                        <p key={idx} className={cn(
                                            "text-sm",
                                            idx === report.situation.correctOptionIndex ? "text-green-500 font-bold" : "text-gray-400"
                                        )}>
                                            {idx === report.situation.correctOptionIndex && <CheckCircle className="inline-block h-4 w-4 mr-1" />}
                                            {option}
                                        </p>
                                    ))}
                                </div>
                                <div className="flex gap-2 mt-4">
                                    <Button onClick={() => handleResolveReport(report.id)}>Vyřešit</Button>
                                    <AlertDialog>
                                        <AlertDialogTrigger asChild>
                                            <Button variant="destructive">Smazat</Button>
                                        </AlertDialogTrigger>
                                        <AlertDialogContent>
                                            <AlertDialogHeader>
                                                <AlertDialogTitle>Opravdu smazat nahlášenou situaci?</AlertDialogTitle>
                                                <AlertDialogDescription>
                                                    Tato akce smaže nahlášení. Situace z hlavní databáze zůstane zachována.
                                                </AlertDialogDescription>
                                            </AlertDialogHeader>
                                            <AlertDialogFooter>
                                                <AlertDialogCancel>Zrušit</AlertDialogCancel>
                                                <AlertDialogAction onClick={() => handleDeleteReport(report.id)}>Smazat nahlášení</AlertDialogAction>
                                            </AlertDialogFooter>
                                        </AlertDialogContent>
                                    </AlertDialog>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </CardContent>
        </UICard>
    );
}


// ───────── Live eventy (pozadí hlavního menu + karty v PLAY hubu) ─────────
function LiveEventsPanel({ localConfig, onSave }: { localConfig: GameConfig; onSave: (c: GameConfig, msg: string) => void }) {
    const [name, setName] = useState('');
    const [subtitle, setSubtitle] = useState('');
    const [screen, setScreen] = useState('tournaments');
    const [template, setTemplate] = useState<'rivals' | 'scout'>('rivals');
    const [endDate, setEndDate] = useState('');
    const [imageUrl, setImageUrl] = useState('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const { toast } = useToast();
    const storage = useStorage();

    const create = async () => {
        if (!name) { toast({ variant: 'destructive', title: 'Chyba', description: 'Zadejte název eventu.' }); return; }
        let finalUrl = imageUrl;
        if (selectedFile) {
            try {
                const r = ref(storage, `liveevents/${Date.now()}_${selectedFile.name}`);
                const snap = await uploadBytes(r, selectedFile);
                finalUrl = await getDownloadURL(snap.ref);
            } catch (e) {
                toast({ variant: 'destructive', title: 'Chyba', description: 'Obrázek se nepodařilo nahrát.' });
                return;
            }
        }
        if (!finalUrl) { toast({ variant: 'destructive', title: 'Chyba', description: 'Nahrajte obrázek nebo zadejte jeho URL.' }); return; }
        const id = `live_${Date.now()}`;
        const ev: LiveEvent = { id, name, subtitle, imageUrl: finalUrl, screen, template, active: true, endDate: endDate ? new Date(endDate).getTime() : undefined, createdAt: Date.now() };
        onSave({ ...localConfig, liveEvents: { ...(localConfig.liveEvents || {}), [id]: ev } }, `Live event '${name}' byl vytvořen.`);
        setName(''); setSubtitle(''); setEndDate(''); setImageUrl(''); setSelectedFile(null);
    };
    const toggle = (ev: LiveEvent) => onSave({ ...localConfig, liveEvents: { ...(localConfig.liveEvents || {}), [ev.id]: { ...ev, active: !ev.active } } }, 'Live event upraven.');
    const remove = (id: string) => {
        const le = { ...(localConfig.liveEvents || {}) }; delete le[id];
        onSave({ ...localConfig, liveEvents: le }, 'Live event smazán.');
    };
    const screens = [['tournaments', 'Turnaje'], ['world-cup', 'Mistrovství světa'], ['league', 'Liga'], ['friendly', 'Head to Head'], ['penalty', 'Penalty'], ['head-soccer', 'Head Soccer'], ['minigames', 'Minihry'], ['situations', 'Situace'], ['training', 'Trénink'], ['stadium', 'Stadion'], ['shop', 'Obchod']];
    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                <div className="border-b pb-6 space-y-3">
                    <h3 className="text-lg font-medium">Vytvořit live event</h3>
                    <p className="text-sm text-muted-foreground">Obrázek se zobrazí jako pozadí celého hlavního menu (doporučeno 16:9, např. 1920×1080) a v banneru. Když není žádný event, zobrazí se výchozí.</p>
                    <div className="space-y-2"><Label>Název</Label><Input value={name} onChange={e => setName(e.target.value)} /></div>
                    <div className="space-y-2"><Label>Podtitulek</Label><Input value={subtitle} onChange={e => setSubtitle(e.target.value)} /></div>
                    <div className="space-y-2"><Label>Po kliknutí otevřít</Label>
                        <Select value={screen} onValueChange={setScreen}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>{screens.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-2"><Label>Šablona hubu eventu</Label>
                        <Select value={template} onValueChange={(v: 'rivals' | 'scout') => setTemplate(v)}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="rivals">Rivals — přihlašovací odměny, týmy, denní výzvy, trivia</SelectItem>
                                <SelectItem value="scout">Scout — losování cen za body, kolekce, mise</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-2"><Label>Konec eventu (volitelné)</Label><Input type="datetime-local" value={endDate} onChange={e => setEndDate(e.target.value)} /></div>
                    <div className="space-y-2"><Label>URL obrázku (nebo nahrajte níže)</Label><Input value={imageUrl} onChange={e => setImageUrl(e.target.value)} placeholder="/events/golden-boot.svg" /></div>
                    <ImageUpload label="Obrázek eventu (z zařízení)" imageUrl={imageUrl} onFileSelect={setSelectedFile} folder="liveevents" />
                    <Button onClick={create} className="w-full">Vytvořit live event</Button>
                </div>
                <div>
                    <h3 className="text-lg font-medium mb-4">Seznam live eventů</h3>
                    <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-2">
                        {Object.values(localConfig.liveEvents || {}).map(ev => (
                            <div key={ev.id} className="flex items-center justify-between bg-muted p-2 rounded-md gap-3">
                                <img src={ev.imageUrl} alt="" className="h-10 w-16 object-cover rounded" />
                                <div className="flex-1">
                                    <p className="font-semibold">{ev.name} {!ev.active && '(vypnuto)'} <span className="ml-1 text-xs rounded bg-primary/20 px-1.5 py-0.5">{ev.template === 'scout' ? 'Scout' : 'Rivals'}</span></p>
                                    <p className="text-sm text-muted-foreground">{ev.subtitle} {ev.endDate ? `· do ${new Date(ev.endDate).toLocaleString()}` : ''}</p>
                                </div>
                                <Button variant="outline" size="sm" onClick={() => toggle(ev)}>{ev.active ? 'Vypnout' : 'Zapnout'}</Button>
                                <Button variant="ghost" size="icon" onClick={() => remove(ev.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                            </div>
                        ))}
                        {Object.keys(localConfig.liveEvents || {}).length === 0 && <p className="text-sm text-muted-foreground">Zatím žádný (zobrazuje se výchozí event).</p>}
                    </div>
                </div>
            </CardContent>
        </UICard>
    );
}


// ───────── Exchange (výměna hráčů za odměny — nabídky vidí hráči v EXCHANGE) ─────────
function ExchangePanel({ localConfig, onSave }: { localConfig: GameConfig; onSave: (c: GameConfig, msg: string) => void }) {
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [requireCount, setRequireCount] = useState('1');
    const [minOvr, setMinOvr] = useState('');
    const [maxOvr, setMaxOvr] = useState('');
    const [rewardType, setRewardType] = useState<'coins' | 'card'>('coins');
    const [rewardCoins, setRewardCoins] = useState('1000');
    const [rewardCardId, setRewardCardId] = useState('');
    const [maxClaims, setMaxClaims] = useState('');
    const [endDate, setEndDate] = useState('');
    const [imageUrl, setImageUrl] = useState('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const { toast } = useToast();
    const storage = useStorage();
    const cards = Object.values(localConfig.cards || {});
    const offers = Object.values(localConfig.exchangeOffers || {});
    const save = (map: Record<string, ExchangeOffer>, msg: string) => onSave({ ...localConfig, exchangeOffers: map }, msg);
    const create = async () => {
        if (!name) { toast({ variant: 'destructive', title: 'Chyba', description: 'Zadejte název nabídky.' }); return; }
        if (rewardType === 'card' && !rewardCardId) { toast({ variant: 'destructive', title: 'Chyba', description: 'Vyberte kartu jako odměnu.' }); return; }
        let finalUrl = imageUrl;
        if (selectedFile) {
            try {
                const r = ref(storage, `exchange/${Date.now()}_${selectedFile.name}`);
                const snap = await uploadBytes(r, selectedFile);
                finalUrl = await getDownloadURL(snap.ref);
            } catch { toast({ variant: 'destructive', title: 'Obrázek se nenahrál', description: 'Nabídka se vytvoří bez obrázku (zkontrolujte pravidla Firebase Storage).' }); }
        }
        const id = `ex_${Date.now()}`;
        const offer: ExchangeOffer = {
            id, name, description: description || undefined, imageUrl: finalUrl || undefined,
            requireCount: Math.max(1, parseInt(requireCount) || 1),
            minOvr: minOvr ? Number(minOvr) : undefined, maxOvr: maxOvr ? Number(maxOvr) : undefined,
            rewardType, rewardCoins: rewardType === 'coins' ? Number(rewardCoins) || 0 : undefined,
            rewardCardId: rewardType === 'card' ? rewardCardId : undefined,
            maxClaims: maxClaims ? Number(maxClaims) : undefined,
            active: true, endDate: endDate ? new Date(endDate).getTime() : undefined, createdAt: Date.now(),
        };
        save({ ...(localConfig.exchangeOffers || {}), [id]: offer }, `Exchange '${name}' vytvořen.`);
        setName(''); setDescription(''); setImageUrl(''); setSelectedFile(null); setEndDate('');
    };
    const toggle = (o: ExchangeOffer) => save({ ...(localConfig.exchangeOffers || {}), [o.id]: { ...o, active: !o.active } }, 'Nabídka upravena.');
    const remove = (id: string) => { const m = { ...(localConfig.exchangeOffers || {}) }; delete m[id]; save(m, 'Nabídka smazána.'); };
    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                <div className="border-b pb-6 space-y-3">
                    <h3 className="text-lg font-medium">Vytvořit Exchange nabídku</h3>
                    <p className="text-sm text-muted-foreground">Hráč odevzdá zadaný počet svých hráčů (mimo základní sestavu) a dostane odměnu. Nabídky se zobrazují v hlavním menu → EXCHANGE.</p>
                    <div className="space-y-2"><Label>Název</Label><Input value={name} onChange={e => setName(e.target.value)} /></div>
                    <div className="space-y-2"><Label>Popis</Label><Input value={description} onChange={e => setDescription(e.target.value)} /></div>
                    <div className="grid grid-cols-3 gap-2">
                        <div className="space-y-2"><Label>Počet hráčů</Label><Input type="number" value={requireCount} onChange={e => setRequireCount(e.target.value)} /></div>
                        <div className="space-y-2"><Label>Min OVR</Label><Input type="number" value={minOvr} onChange={e => setMinOvr(e.target.value)} /></div>
                        <div className="space-y-2"><Label>Max OVR</Label><Input type="number" value={maxOvr} onChange={e => setMaxOvr(e.target.value)} /></div>
                    </div>
                    <div className="space-y-2"><Label>Odměna</Label>
                        <Select value={rewardType} onValueChange={(v: 'coins' | 'card') => setRewardType(v)}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent><SelectItem value="coins">Mince</SelectItem><SelectItem value="card">Karta hráče</SelectItem></SelectContent>
                        </Select>
                    </div>
                    {rewardType === 'coins'
                        ? <div className="space-y-2"><Label>Počet mincí</Label><Input type="number" value={rewardCoins} onChange={e => setRewardCoins(e.target.value)} /></div>
                        : <div className="space-y-2"><Label>Karta</Label>
                            <Select value={rewardCardId} onValueChange={setRewardCardId}>
                                <SelectTrigger><SelectValue placeholder="Vyberte kartu" /></SelectTrigger>
                                <SelectContent>{cards.map(c => <SelectItem key={c.id} value={c.id}>{c.name} ({c.overall})</SelectItem>)}</SelectContent>
                            </Select></div>}
                    <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-2"><Label>Max výměn na hráče (volitelné)</Label><Input type="number" value={maxClaims} onChange={e => setMaxClaims(e.target.value)} /></div>
                        <div className="space-y-2"><Label>Konec (volitelné)</Label><Input type="datetime-local" value={endDate} onChange={e => setEndDate(e.target.value)} /></div>
                    </div>
                    <div className="space-y-2"><Label>URL obrázku (nebo nahrajte níže)</Label><Input value={imageUrl} onChange={e => setImageUrl(e.target.value)} /></div>
                    <ImageUpload label="Obrázek nabídky" imageUrl={imageUrl} onFileSelect={setSelectedFile} folder="exchange" />
                    <Button onClick={create} className="w-full">Vytvořit nabídku</Button>
                </div>
                <div>
                    <h3 className="text-lg font-medium mb-4">Seznam nabídek</h3>
                    <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-2">
                        {offers.map(o => (
                            <div key={o.id} className="flex items-center justify-between bg-muted p-2 rounded-md gap-3">
                                <div className="flex-1">
                                    <p className="font-semibold">{o.name} {!o.active && '(vypnuto)'}</p>
                                    <p className="text-sm text-muted-foreground">{o.requireCount}× hráč{o.minOvr != null ? ` (OVR ${o.minOvr}+)` : ''} → {o.rewardType === 'coins' ? `${o.rewardCoins} mincí` : (localConfig.cards?.[o.rewardCardId || '']?.name || 'karta')}</p>
                                </div>
                                <Button variant="outline" size="sm" onClick={() => toggle(o)}>{o.active ? 'Vypnout' : 'Zapnout'}</Button>
                                <Button variant="ghost" size="icon" onClick={() => remove(o.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                            </div>
                        ))}
                        {offers.length === 0 && <p className="text-sm text-muted-foreground">Zatím žádná nabídka.</p>}
                    </div>
                </div>
            </CardContent>
        </UICard>
    );
}

// ───────── Challenge Mode (výzvy po kolech s odměnami — v PLAY → Live events) ─────────
function ChallengePanel({ localConfig, onSave }: { localConfig: GameConfig; onSave: (c: GameConfig, msg: string) => void }) {
    const [name, setName] = useState('');
    const [subtitle, setSubtitle] = useState('');
    const [retries, setRetries] = useState('2');
    const [endDate, setEndDate] = useState('');
    const [roundsText, setRoundsText] = useState('ROUND 1|10|500\nQUARTER FINAL|12|800\nSEMI-FINALS|14|1200\nFINALS|16|2500');
    const [imageUrl, setImageUrl] = useState('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const { toast } = useToast();
    const storage = useStorage();
    const list = Object.values(localConfig.challenges || {});
    const save = (map: Record<string, ChallengeMode>, msg: string) => onSave({ ...localConfig, challenges: map }, msg);
    const create = async () => {
        if (!name) { toast({ variant: 'destructive', title: 'Chyba', description: 'Zadejte název.' }); return; }
        const rounds = roundsText.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
            const [label, ovr, coins, card] = l.split('|').map(x => x.trim());
            return { label: label || 'ROUND', opponentOvr: Number(ovr) || 10, rewardCoins: Number(coins) || 0, rewardCardId: card || undefined };
        });
        if (rounds.length === 0) { toast({ variant: 'destructive', title: 'Chyba', description: 'Zadejte aspoň jedno kolo.' }); return; }
        let finalUrl = imageUrl;
        if (selectedFile) {
            try {
                const r = ref(storage, `challenges/${Date.now()}_${selectedFile.name}`);
                const snap = await uploadBytes(r, selectedFile);
                finalUrl = await getDownloadURL(snap.ref);
            } catch { toast({ variant: 'destructive', title: 'Chyba', description: 'Obrázek se nepodařilo nahrát.' }); return; }
        }
        const id = `ch_${Date.now()}`;
        const c: ChallengeMode = { id, name, subtitle: subtitle || undefined, imageUrl: finalUrl || undefined, rounds, retries: Math.max(1, parseInt(retries) || 1), active: true, endDate: endDate ? new Date(endDate).getTime() : undefined, createdAt: Date.now() };
        save({ ...(localConfig.challenges || {}), [id]: c }, `Challenge '${name}' vytvořen.`);
        setName(''); setSubtitle(''); setImageUrl(''); setSelectedFile(null); setEndDate('');
    };
    const toggle = (c: ChallengeMode) => save({ ...(localConfig.challenges || {}), [c.id]: { ...c, active: !c.active } }, 'Challenge upraven.');
    const remove = (id: string) => { const m = { ...(localConfig.challenges || {}) }; delete m[id]; save(m, 'Challenge smazán.'); };
    return (
        <UICard>
            <CardContent className="pt-6 space-y-6">
                <div className="border-b pb-6 space-y-3">
                    <h3 className="text-lg font-medium">Vytvořit Challenge Mode</h3>
                    <p className="text-sm text-muted-foreground">Hráč prochází kola proti botovi dané síly. Za výhru dostane odměnu, za prohru ztratí pokus. Když žádný challenge není, zobrazí se tři výchozí.</p>
                    <div className="space-y-2"><Label>Název</Label><Input value={name} onChange={e => setName(e.target.value)} /></div>
                    <div className="space-y-2"><Label>Podtitulek</Label><Input value={subtitle} onChange={e => setSubtitle(e.target.value)} /></div>
                    <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-2"><Label>Počet pokusů</Label><Input type="number" value={retries} onChange={e => setRetries(e.target.value)} /></div>
                        <div className="space-y-2"><Label>Konec (volitelné)</Label><Input type="datetime-local" value={endDate} onChange={e => setEndDate(e.target.value)} /></div>
                    </div>
                    <div className="space-y-2"><Label>Kola (1 řádek = kolo: název|OVR soupeře|mince|ID karty (volitelné))</Label>
                        <textarea value={roundsText} onChange={e => setRoundsText(e.target.value)} rows={6} className="w-full rounded-md border bg-background p-2 text-sm font-mono" />
                    </div>
                    <div className="space-y-2"><Label>URL obrázku (nebo nahrajte níže)</Label><Input value={imageUrl} onChange={e => setImageUrl(e.target.value)} /></div>
                    <ImageUpload label="Obrázek challenge" imageUrl={imageUrl} onFileSelect={setSelectedFile} folder="challenges" />
                    <Button onClick={create} className="w-full">Vytvořit challenge</Button>
                </div>
                <div>
                    <h3 className="text-lg font-medium mb-4">Seznam challenge</h3>
                    <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-2">
                        {list.map(c => (
                            <div key={c.id} className="flex items-center justify-between bg-muted p-2 rounded-md gap-3">
                                {c.imageUrl && <img src={c.imageUrl} alt="" className="h-10 w-16 object-cover rounded" />}
                                <div className="flex-1">
                                    <p className="font-semibold">{c.name} {!c.active && '(vypnuto)'}</p>
                                    <p className="text-sm text-muted-foreground">{c.rounds.length} kol · {c.retries ?? 1} pokusů {c.endDate ? `· do ${new Date(c.endDate).toLocaleString()}` : ''}</p>
                                </div>
                                <Button variant="outline" size="sm" onClick={() => toggle(c)}>{c.active ? 'Vypnout' : 'Zapnout'}</Button>
                                <Button variant="ghost" size="icon" onClick={() => remove(c.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                            </div>
                        ))}
                        {list.length === 0 && <p className="text-sm text-muted-foreground">Zatím žádný (zobrazují se výchozí).</p>}
                    </div>
                </div>
            </CardContent>
        </UICard>
    );
}
