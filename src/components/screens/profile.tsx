    
"use client";
import { FcBackground, FcScreenHeader } from "@/components/fc-ui";

import type { PlayerData, User } from "@/lib/definitions";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { BarChart2, Coins, Gamepad2, Trophy, Trash2, Star } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { useAuth, useFirestore } from "@/firebase";
import { deleteUser } from "firebase/auth";
import { doc, setDoc, deleteDoc } from "firebase/firestore";
import { useLanguage } from "@/lib/i18n-context";

interface ProfileScreenProps {
    user: User;
    playerData: PlayerData;
    setPlayerData: (data: PlayerData) => void;
    onLogout: () => void;
    setIsLoading: (loading: boolean) => void;
    setCurrentScreen: (screen: any) => void;
}

const StatItem = ({ label, value, icon: Icon }: { label: string, value: number, icon: React.ElementType }) => (
    <div className="flex flex-col items-center justify-center p-4 bg-muted rounded-lg text-center shadow-inner">
        <Icon className="h-8 w-8 text-primary mb-2" />
        <div className="text-3xl font-bold">{value}</div>
        <div className="text-sm text-muted-foreground">{label}</div>
    </div>
);

export default function ProfileScreen({ user, playerData, setPlayerData, onLogout, setIsLoading, setCurrentScreen }: ProfileScreenProps) {
    const { t } = useLanguage();
    const [displayName, setDisplayName] = useState(playerData?.profile?.displayName || user.displayName);
    const [teamLogoUrl, setTeamLogoUrl] = useState(playerData?.profile?.teamLogoUrl || "");
    const { toast } = useToast();
    const auth = useAuth();
    const firestore = useFirestore();
    const playerStats = playerData.stats || { matchesPlayed: 0, matchesWon: 0, leaguesCompleted: 0, level: 0 };
    const playerLevel = playerStats.level || 0;

    const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            if (file.size > 20 * 1024 * 1024) {
                toast({ variant: "destructive", title: t('common.error'), description: t('profile.imageTooBig') });
                return;
            }
            // Libovolně velký obrázek se zmenší na max 384 px (PNG kvůli průhlednosti), aby se vešel do Firestore.
            const reader = new FileReader();
            reader.onloadend = () => {
                const src = reader.result as string;
                const img = new window.Image();
                img.onload = () => {
                    const max = 384;
                    const k = Math.min(1, max / Math.max(img.width, img.height));
                    const c = document.createElement('canvas');
                    c.width = Math.max(1, Math.round(img.width * k));
                    c.height = Math.max(1, Math.round(img.height * k));
                    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
                    let out = c.toDataURL('image/png');
                    if (out.length > 380 * 1024) out = c.toDataURL('image/jpeg', 0.85);
                    setTeamLogoUrl(out);
                };
                img.onerror = () => toast({ variant: "destructive", title: t('common.error'), description: t('profile.imageTooBig') });
                img.src = src;
            };
            reader.readAsDataURL(file);
        }
    };

    const handleUpdateProfile = async () => {
        if (!displayName.trim()) {
            toast({ variant: "destructive", title: t('common.error'), description: t('profile.nameEmpty') });
            return;
        }
        setIsLoading(true);
        try {
            if (!firestore) {
                toast({ variant: "destructive", title: t('common.error'), description: t('shop.dbNotAvailable') });
                return;
            }
            const playerDocRef = doc(firestore, 'users', user.id);
            await setDoc(playerDocRef, {
                profile: {
                    displayName: displayName.trim(),
                    email: user.email,
                    teamLogoUrl: teamLogoUrl.trim()
                }
            }, { merge: true });
            toast({ title: t('common.success'), description: t('profile.savedDesc') });
        } catch (error) {
            console.error("Update profile error:", error);
            toast({ variant: "destructive", title: t('common.error'), description: t('profile.saveFail') });
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeleteAccount = async () => {
        setIsLoading(true);
        if (!auth) {
            toast({ variant: 'destructive', title: t('common.error'), description: t('profile.authNotAvailable') });
            setIsLoading(false);
            return;
        }
        const currentUser = auth.currentUser;
        if (!currentUser || currentUser.uid !== user.id) {
            toast({ variant: 'destructive', title: t('common.error'), description: t('profile.notLoggedInProperly') });
            setIsLoading(false);
            return;
        }

        try {
             if (!firestore) {
                toast({ variant: 'destructive', title: t('common.error'), description: t('shop.dbNotAvailable') });
                return;
            }
            const playerDocRef = doc(firestore, 'users', user.id);
            await deleteDoc(playerDocRef);

            await deleteUser(currentUser);

            toast({ title: t('profile.deletedTitle'), description: t('profile.deletedDesc') });
            // onLogout will be called by the auth state listener in Home
        } catch (error: any) {
            console.error('Delete account error:', error);
            if (error.code === 'auth/requires-recent-login') {
                toast({ variant: 'destructive', title: t('common.error'), description: t('profile.requiresRecentLogin')});
            } else {
                toast({ variant: 'destructive', title: t('profile.serverErrorTitle'), description: t('profile.deleteFail') });
            }
        } finally {
            setIsLoading(false);
        }
    }
    
    const inputCls = "w-full bg-black/50 border border-white/25 px-3 py-2 text-[2.2vh] text-white outline-none focus:border-[#19e08a]";
    const Tile = ({ label, value, icon: Icon }: { label: string; value: number; icon: React.ElementType }) => (
        <div className="bg-black/50 border border-white/15 px-3 py-2 flex items-center gap-3" style={{ clipPath: "polygon(0 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%)" }}>
            <Icon className="h-[4.4vh] w-[4.4vh] text-[#19d9d0] shrink-0" />
            <div className="min-w-0"><div className="fc-title text-[3.6vh] leading-none text-white">{value}</div><div className="text-[1.6vh] text-white/60 uppercase tracking-wider truncate">{label}</div></div>
        </div>
    );
    return (
        <div className="screen relative">
      <FcBackground />
      <FcScreenHeader title={t('profile.title')} onBack={() => setCurrentScreen('menu')} />
      <div className="screen-content relative z-10 text-white">
        <div className="max-w-5xl mx-auto grid gap-3 md:grid-cols-2">
          <div className="bg-black/45 border border-white/15 p-4 space-y-3" data-tutorial-id="profile-info">
            <div className="fc-head text-[2.4vh] text-[#19d9d0] tracking-wide">{t('profile.playerInfo')}</div>
            <div className="flex items-center gap-3">
              <div className="w-[12vh] h-[12vh] shrink-0 border border-white/25 bg-black/50 flex items-center justify-center overflow-hidden">
                {teamLogoUrl ? <img src={teamLogoUrl} alt={t('profile.teamLogoPreviewAlt')} className="w-full h-full object-contain" /> : <Star className="h-[5vh] w-[5vh] text-white/30" />}
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <label htmlFor="profile-name" className="text-[1.6vh] uppercase tracking-wider text-white/60">{t('profile.teamName')}</label>
                <input id="profile-name" className={inputCls} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="profile-logo" className="text-[1.6vh] uppercase tracking-wider text-white/60">{t('profile.teamLogo')}</label>
              <div className="flex items-center gap-3">
                <input id="profile-logo" type="file" accept="image/*" onChange={handleLogoUpload} className="flex-1 min-w-0 text-[1.8vh] text-white/80 file:mr-3 file:border-0 file:bg-white/15 file:text-white file:px-3 file:py-1" />
                {teamLogoUrl && <button onClick={() => setTeamLogoUrl("")} className="text-[1.8vh] text-red-400 fc-head">{t('profile.removeLogo')}</button>}
              </div>
            </div>
            <button onClick={handleUpdateProfile} className="w-full h-[7vh] bg-[#19e08a] text-black fc-head text-[2.8vh]" style={{ clipPath: "polygon(0 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%)" }}>{t('profile.saveProfile')}</button>
          </div>
          <div className="space-y-3">
            <div className="bg-black/45 border border-white/15 p-4" data-tutorial-id="profile-info">
              <div className="fc-head text-[2.4vh] text-[#19d9d0] tracking-wide mb-2">{t('profile.stats')}</div>
              <div className="grid grid-cols-2 gap-2">
                <Tile label={t('common.level')} value={playerLevel} icon={Star} />
                <Tile label={t('profile.matchesPlayed')} value={playerStats.matchesPlayed} icon={Gamepad2} />
                <Tile label={t('profile.wins')} value={playerStats.matchesWon} icon={Trophy} />
                <Tile label={t('profile.leaguesCompleted')} value={playerStats.leaguesCompleted} icon={BarChart2} />
                <Tile label={t('profile.totalCoins')} value={playerData.coins || 0} icon={Coins} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button onClick={onLogout} className="h-[7vh] bg-white/10 border border-white/25 text-white fc-head text-[2.4vh]">{t('profile.signOut')}</button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <button className="h-[7vh] bg-red-600/20 border border-red-500/60 text-red-300 fc-head text-[2.2vh] flex items-center justify-center gap-2"><Trash2 className="h-[2.6vh] w-[2.6vh]" /> {t('profile.deleteAccount')}</button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t('profile.deleteConfirmTitle')}</AlertDialogTitle>
                    <AlertDialogDescription>{t('profile.deleteConfirmDesc')}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                    <AlertDialogAction onClick={handleDeleteAccount}>{t('profile.deleteAccount')}</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>
        </div>
      </div>
    </div>
    );
}
