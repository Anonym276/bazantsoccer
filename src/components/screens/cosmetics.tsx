
"use client";
import { FcBackground, FcScreenHeader } from "@/components/fc-ui";

import type { PlayerCosmetics, PlayerData, User } from "@/lib/definitions";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useFirestore } from "@/firebase";
import { doc, setDoc } from "firebase/firestore";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Shirt, Circle, Type, Image as ImageIcon, ChevronLeft } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { KIT_PATTERNS } from "@/match3d/kits";
import { KitSvg } from "@/components/kit-svg";

interface CosmeticsScreenProps {
    user: User;
    playerData: PlayerData;
    setPlayerData: (data: PlayerData) => void;
    setIsLoading: (loading: boolean) => void;
    setCurrentScreen: (screen: any) => void;
}


type KitPreviewProps = { shirt: string; pants: string; pattern?: string; c2?: string; trim?: string };
function KitPreview({ shirt, pants, pattern = "plain", c2 = "#ffffff", trim }: KitPreviewProps) {
    return <KitSvg shirt={shirt} pants={pants} pattern={pattern} c2={c2} trim={trim} className="w-full h-full drop-shadow-[0_12px_24px_rgba(0,0,0,0.55)]" />;
}

const KIT_PRESETS: { name: string; shirt: string; pants: string; pattern: string; c2: string; trim?: string }[] = [
    { name: "Classic", shirt: "#cc1111", pants: "#ffffff", pattern: "plain", c2: "#ffffff", trim: "#ffffff" },
    { name: "Albiceleste", shirt: "#6eb4db", pants: "#001166", pattern: "stripes", c2: "#ffffff", trim: "#001166" },
    { name: "Checker", shirt: "#cc1111", pants: "#ffffff", pattern: "checker", c2: "#ffffff", trim: "#001166" },
    { name: "Hoops", shirt: "#1a7a1a", pants: "#ffffff", pattern: "hoops", c2: "#ffffff", trim: "#1a7a1a" },
    { name: "Sash", shirt: "#f5f5f5", pants: "#001166", pattern: "sash", c2: "#cc1111", trim: "#001166" },
    { name: "Midnight", shirt: "#1a1a1a", pants: "#1a1a1a", pattern: "shoulders", c2: "#ffdd00", trim: "#ffdd00" },
];

export default function CosmeticsScreen({ user, playerData, setPlayerData, setIsLoading, setCurrentScreen }: CosmeticsScreenProps) {
    const { toast } = useToast();
    const firestore = useFirestore();
    const { t } = useLanguage();

    const [cosmetics, setCosmetics] = useState<PlayerCosmetics>(playerData.cosmetics || {
        shirtColor: "#ff0000",
        pantsColor: "#ff0000",
        sleeveLength: "short",
        sponsorText: "",
        selectedBall: "classic",
        selectedBoots: "classic-black"
    });

    const handleUpdateField = (field: keyof PlayerCosmetics, value: string) => {
        setCosmetics(prev => ({ ...prev, [field]: value }));
    };

    const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            if (file.size > 500 * 1024) {
                toast({ variant: "destructive", title: t("common.error"), description: t("cosmetics.imageTooBig") });
                return;
            }
            const reader = new FileReader();
            reader.onloadend = () => {
                handleUpdateField("sponsorLogoUrl", reader.result as string);
            };
            reader.readAsDataURL(file);
        }
    };

    const handleSaveCosmetics = async () => {
        setIsLoading(true);
        try {
            if (!firestore) {
                toast({ variant: "destructive", title: t("common.error"), description: t("shop.dbNotAvailable") });
                return;
            }
            const playerDocRef = doc(firestore, 'users', user.id);
            await setDoc(playerDocRef, { cosmetics }, { merge: true });

            // Update local state
            setPlayerData({ ...playerData, cosmetics });

            toast({ title: t("common.success"), description: t("cosmetics.saved") });
        } catch (error) {
            console.error("Save cosmetics error:", error);
            toast({ variant: "destructive", title: t("common.error"), description: t("cosmetics.saveFail") });
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="flex-1 flex flex-col h-full overflow-hidden relative">
            <FcBackground />
            <FcScreenHeader title={t('cosmetics.title')} subtitle="Locker room" onBack={() => setCurrentScreen('menu')} />
            <div className="flex-1 overflow-y-auto p-4 md:p-8 relative z-10">
                <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-6 pb-12">
                    
                    {/* Jersey Colors */}
                    <Card className="border-white/10 bg-black/40 backdrop-blur text-white">
                        <CardHeader className="pb-3 text-white">
                            <CardTitle className="flex items-center gap-2 text-lg uppercase font-black">
                                <Shirt className="w-5 h-5 text-primary" /> {t('cosmetics.jerseyColors')}
                            </CardTitle>
                            <CardDescription className="text-white/60">{t('cosmetics.jerseyColorsSub')}</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <Label className="text-white font-bold uppercase text-[10px] tracking-widest">{t('cosmetics.shirt')}</Label>
                                    <div className="flex items-center gap-2">
                                        <Input 
                                            type="color" 
                                            value={cosmetics.shirtColor} 
                                            onChange={(e) => handleUpdateField("shirtColor", e.target.value)}
                                            className="h-10 w-full cursor-pointer p-1 bg-white/10 border-white/20"
                                        />
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <Label className="text-white font-bold uppercase text-[10px] tracking-widest">{t('cosmetics.shorts')}</Label>
                                    <div className="flex items-center gap-2">
                                        <Input 
                                            type="color" 
                                            value={cosmetics.pantsColor} 
                                            onChange={(e) => handleUpdateField("pantsColor", e.target.value)}
                                            className="h-10 w-full cursor-pointer p-1 bg-white/10 border-white/20"
                                        />
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Kit design (FC Mobile style) */}
                    <Card className="md:col-span-2 border-white/10 bg-black/40 backdrop-blur text-white">
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2 text-lg uppercase font-black italic">
                                <Shirt className="w-5 h-5 text-primary" /> KIT DESIGN
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-6 items-start">
                                <div className="mx-auto w-[200px] h-[260px] rounded-2xl bg-gradient-to-b from-white/10 to-black/40 border border-white/10 p-3">
                                    <KitPreview shirt={cosmetics.shirtColor} pants={cosmetics.pantsColor} pattern={cosmetics.kitPattern} c2={cosmetics.kitColor2} trim={cosmetics.kitTrim} />
                                </div>
                                <div className="space-y-4">
                                    <div>
                                        <Label className="text-white font-bold uppercase text-[10px] tracking-widest">PRESETS</Label>
                                        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                                            {KIT_PRESETS.map(p => (
                                                <button key={p.name} onClick={() => setCosmetics(prev => ({ ...prev, shirtColor: p.shirt, pantsColor: p.pants, kitPattern: p.pattern, kitColor2: p.c2, kitTrim: p.trim }))}
                                                    className="shrink-0 w-[68px] h-[84px] rounded-lg border border-white/15 bg-white/5 hover:border-primary p-1">
                                                    <KitPreview shirt={p.shirt} pants={p.pants} pattern={p.pattern} c2={p.c2} trim={p.trim} />
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div>
                                        <Label className="text-white font-bold uppercase text-[10px] tracking-widest">PATTERN</Label>
                                        <div className="mt-2 flex flex-wrap gap-2">
                                            {KIT_PATTERNS.map(p => (
                                                <button key={p.id} onClick={() => handleUpdateField("kitPattern", p.id)}
                                                    className={`px-3 py-2 text-xs font-black uppercase italic rounded-md border-2 transition-all ${ (cosmetics.kitPattern || "plain") === p.id ? "border-primary bg-primary/20" : "border-white/10 bg-white/5 hover:border-white/30"}`}>
                                                    {p.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div className="space-y-2">
                                            <Label className="text-white font-bold uppercase text-[10px] tracking-widest">SECONDARY</Label>
                                            <Input type="color" value={cosmetics.kitColor2 || "#ffffff"} onChange={(e) => handleUpdateField("kitColor2", e.target.value)} className="h-10 w-full cursor-pointer p-1 bg-white/10 border-white/20" />
                                        </div>
                                        <div className="space-y-2">
                                            <Label className="text-white font-bold uppercase text-[10px] tracking-widest">COLLAR &amp; CUFFS</Label>
                                            <Input type="color" value={cosmetics.kitTrim || "#ffffff"} onChange={(e) => handleUpdateField("kitTrim", e.target.value)} className="h-10 w-full cursor-pointer p-1 bg-white/10 border-white/20" />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Ball Selection */}
                    <Card className="border-white/10 bg-black/40 backdrop-blur text-white">
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2 text-lg uppercase font-black">
                                <Circle className="w-5 h-5 text-primary" /> {t('cosmetics.ballSelect')}
                            </CardTitle>
                            <CardDescription className="text-white/60">{t('cosmetics.ballSelectSub')}</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <Select
                                value={cosmetics.selectedBall}
                                onValueChange={(v) => handleUpdateField("selectedBall", v as any)}
                            >
                                <SelectTrigger className="bg-white/10 border-white/20 text-white font-bold">
                                    <SelectValue placeholder={t('cosmetics.selectBallTitle')} />
                                </SelectTrigger>
                                <SelectContent className="bg-zinc-900 border-white/10 text-white">
                                    <SelectItem value="classic">{t('cosmetics.ballClassic')}</SelectItem>
                                    <SelectItem value="euro_2024">{t('cosmetics.ballEuro2024')}</SelectItem>
                                    <SelectItem value="champions">{t('cosmetics.ballChampions')}</SelectItem>
                                    <SelectItem value="neon_winter">{t('cosmetics.ballNeonWinter')}</SelectItem>
                                    <SelectItem value="retro_leather">{t('cosmetics.ballRetroLeather')}</SelectItem>
                                    <SelectItem value="fire_ball">{t('cosmetics.ballFireBall')}</SelectItem>
                                </SelectContent>
                            </Select>
                        </CardContent>
                    </Card>

                    {/* Boots Selection */}
                    <Card className="border-white/10 bg-black/40 backdrop-blur text-white">
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2 text-lg uppercase font-black">
                                👟 {t('cosmetics.boots')}
                            </CardTitle>
                            <CardDescription className="text-white/60">{t('cosmetics.bootsSub')}</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <div className="grid grid-cols-2 gap-3">
                                {[
                                    { value: 'classic-black', label: t('cosmetics.ballRetro'), desc: t('cosmetics.ballRetroDesc') },
                                    { value: 'speed-neon',   label: t('cosmetics.ballNeon'), desc: t('cosmetics.ballNeonDesc') },
                                    { value: 'fire-gold',    label: t('cosmetics.ballGold'), desc: t('cosmetics.ballGoldDesc') },
                                    { value: 'ocean-blue',   label: t('cosmetics.ballBlueFlash'), desc: t('cosmetics.ballBlueFlashDesc') },
                                ].map(b => (
                                    <button
                                        key={b.value}
                                        onClick={() => handleUpdateField("selectedBoots", b.value as any)}
                                        className={`p-3 rounded-xl border-2 text-left transition-all ${
                                            cosmetics.selectedBoots === b.value
                                                ? 'border-primary bg-primary/20'
                                                : 'border-white/10 bg-white/5 hover:border-white/30'
                                        }`}
                                    >
                                        <div className="font-black text-sm">{b.label}</div>
                                        <div className="text-[10px] text-white/50 mt-0.5">{b.desc}</div>
                                    </button>
                                ))}
                            </div>
                        </CardContent>
                    </Card>

                    {/* Sponsor Branding */}
                    <Card className="md:col-span-2 border-white/10 bg-black/40 backdrop-blur text-white">
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2 text-lg uppercase font-black">
                                <Type className="w-5 h-5 text-primary" /> {t('cosmetics.sponsor')}
                            </CardTitle>
                            <CardDescription className="text-white/60">{t('cosmetics.sponsorSub')}</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div className="space-y-2">
                                    <Label htmlFor="sponsor-text" className="text-white font-bold uppercase text-[10px] tracking-widest">{t('cosmetics.sponsorText')}</Label>
                                    <Input
                                        id="sponsor-text"
                                        placeholder={t('cosmetics.sponsorTextPlaceholder')}
                                        value={cosmetics.sponsorText} 
                                        onChange={(e) => handleUpdateField("sponsorText", e.target.value)}
                                        maxLength={15}
                                        className="bg-white/10 border-white/20 text-white font-bold"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="sponsor-logo" className="text-white font-bold uppercase text-[10px] tracking-widest">{t('cosmetics.sponsorLogo')}</Label>
                                    <div className="flex gap-2">
                                        <Input 
                                            id="sponsor-logo" 
                                            type="file" 
                                            accept="image/*" 
                                            onChange={handleLogoUpload}
                                            className="cursor-pointer bg-white/10 border-white/20 text-white"
                                        />
                                        {cosmetics.sponsorLogoUrl && (
                                            <Button 
                                                variant="outline" 
                                                size="icon" 
                                                onClick={() => handleUpdateField("sponsorLogoUrl", "")}
                                                className="shrink-0 border-white/20 text-white hover:bg-white/10"
                                            >
                                                <ImageIcon className="w-4 h-4" />
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Preview Area (Simple) */}
                            <div className="p-4 rounded-xl bg-black/40 flex flex-col items-center justify-center border border-white/10">
                                <span className="text-[10px] uppercase text-white/40 font-black tracking-widest mb-4">{t('cosmetics.chestPreview')}</span>
                                <div className="relative w-48 h-24 bg-white/5 rounded-lg flex items-center justify-center overflow-hidden border-2 border-primary/40 shadow-inner">
                                    <div className="absolute inset-0 opacity-20 bg-gradient-to-br from-primary to-transparent"></div>
                                    {cosmetics.sponsorLogoUrl ? (
                                        <img src={cosmetics.sponsorLogoUrl} alt="Logo Preview" className="max-w-full max-h-full object-contain relative z-10 p-2" />
                                    ) : (
                                        <span className="font-black text-2xl italic tracking-tighter text-white drop-shadow-2xl relative z-10">
                                            {cosmetics.sponsorText || t('cosmetics.sponsorLogoLabel')}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    <div className="md:col-span-2 pt-4">
                        <Button onClick={handleSaveCosmetics} className="w-full h-16 text-xl font-black uppercase tracking-tighter shadow-2xl bg-blue-600 hover:bg-blue-500 text-white rounded-2xl transition-all hover:scale-[1.02] active:scale-95">
                            {t('cosmetics.saveButton')}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    );
}

