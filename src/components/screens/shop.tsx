
"use client";
import { FcBackground, FcScreenHeader, FcIcon } from "@/components/fc-ui";

import type { GameConfig, PlayerData, ShopOffer, User } from "@/lib/definitions";
import { rollBundle, bundleSummary } from "@/lib/rewards";
import { CARD_EDITIONS } from "@/lib/definitions";
import { editionLabel, useCustomTemplates } from "@/lib/card-templates";
import { useState, useMemo, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import Image from "next/image";
import { PlaceHolderImages } from "@/lib/placeholder-images";
import { Coins, Gift, BookCopy, Sparkles, Star } from "lucide-react";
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
} from "@/components/ui/alert-dialog";
import { useFirestore } from "@/firebase";
import { doc, runTransaction, Transaction, setDoc, updateDoc } from "firebase/firestore";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import Card3D from "../Card3D";
import PackOpening from "../pack-opening";
import { rollPackCards, editionLabel as edLbl } from "@/lib/pack-roll";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "motion/react";
import confetti from "canvas-confetti";
import type { Card as GameCard } from "@/lib/definitions";
import { useLanguage } from "@/lib/i18n-context";
import { hapticHeavy, hapticLight } from "@/lib/haptics";
import { CoinStack } from "@/components/daily-login";
import { SkillMovesShop } from "@/components/skill-moves-shop";

interface ShopScreenProps {
  playerData: PlayerData;
  gameConfig: GameConfig;
  user: User;
  setPlayerData: (data: PlayerData) => void;
  setCurrentScreen: (screen: any) => void;
  setIsLoading: (loading: boolean) => void;
}

export default function ShopScreen({
  playerData,
  gameConfig,
  user,
  setPlayerData,
  setCurrentScreen,
  setIsLoading,
}: ShopScreenProps) {
  const { toast } = useToast();
  const { t } = useLanguage();
  const firestore = useFirestore();
  const [currentTab, setCurrentTab] = useState<'foryou' | 'cards' | 'packs' | 'gifts' | 'album' | 'skills'>('foryou');
  const [sortOption, setSortOption] = useState('newest');
  const [albumSortOption, setAlbumSortOption] = useState('best');
  const [giftCode, setGiftCode] = useState('');
  const [awardedCards, setAwardedCards] = useState<string[]>([]);
  const [isOpeningPack, setIsOpeningPack] = useState(false);
  const [ratingFilter, setRatingFilter] = useState<string>('');
  const [positionFilter, setPositionFilter] = useState<string>('all');
  const [editionFilter, setEditionFilter] = useState<string>('all');

  const tplMap = useCustomTemplates();

  const availableEditions = useMemo(() => Array.from(new Set([...CARD_EDITIONS, ...(gameConfig.customEditions || [])])).filter(e => !((gameConfig as any).hiddenEditions || []).includes(e)), [gameConfig.customEditions]);

  const defaultOfferImage = PlaceHolderImages.find((p) => p.id === 'default_offer_image');

  const applyFilters = (card: GameCard | null) => {
      if (!card) return true; // Only apply filters if it's a card
      if (ratingFilter && ratingFilter.trim() !== '') {
          const rating = parseInt(ratingFilter);
          if (!isNaN(rating) && card.overall !== rating) return false;
      }
      if (positionFilter !== 'all') {
          const attack = card.attack;
          const defense = card.defense;
          if (positionFilter === 'attacker') {
              if (!(attack > defense + 2 && !card.isGoalkeeper)) return false;
          } else if (positionFilter === 'midfielder') {
              if (!(Math.abs(attack - defense) <= 2 && !card.isGoalkeeper)) return false;
          } else if (positionFilter === 'defender') {
              if (!(defense > attack + 2 && !card.isGoalkeeper)) return false;
          } else if (positionFilter === 'goalkeeper') {
              if (!card.isGoalkeeper) return false;
          }
      }
      if (editionFilter !== 'all') {
          if ((card.edition || 'basic') !== editionFilter) return false;
      }
      return true;
  };

  const [confirmOffer, setConfirmOffer] = useState<ShopOffer | null>(null);
  const handlePurchase = async (offer: ShopOffer) => {
    // Kritický moment (otevření balíčku / nákup) → silnější hmatová odezva.
    // Čistě kosmetické, na WEBu bez nativního Capacitoru je to no-op.
    hapticHeavy();
    setIsLoading(true);
    try {
      if (!firestore) {
        throw new Error(t('shop.dbNotAvailable'));
      }
      const playerDocRef = doc(firestore, 'users', user.id);

      await runTransaction(firestore, async (transaction: Transaction) => {
        const playerDocSnap = await transaction.get(playerDocRef);
        if (!playerDocSnap.exists()) {
          throw new Error(t('shop.playerNotFound'));
        }

        const currentPlayerData = playerDocSnap.data() as PlayerData;

        if (currentPlayerData.coins < offer.price) {
          throw new Error(t('shop.notEnoughCoins'));
        }

        const ownedCards = currentPlayerData.ownedCards || [];
        if (offer.type === 'card' && ownedCards.includes(offer.itemId)) {
          throw new Error(t('shop.alreadyOwnCard', { id: offer.itemId }));
        }

        const newPlayerData = { ...currentPlayerData };
        newPlayerData.coins -= offer.price;
        if (offer.purchaseLimit && offer.purchaseLimit > 0) {
          const per = offer.limitPeriod === 'day' ? 86400000 : offer.limitPeriod === 'week' ? 604800000 : Infinity;
          const rec = (currentPlayerData.shopPurchases || {})[offer.id];
          const fresh = !rec || (per !== Infinity && Date.now() - rec.since >= per);
          const used = fresh ? 0 : rec!.count;
          if (used >= offer.purchaseLimit) throw new Error('Limit nákupů pro tuto nabídku je vyčerpán.');
          newPlayerData.shopPurchases = { ...(currentPlayerData.shopPurchases || {}), [offer.id]: { count: used + 1, since: fresh ? Date.now() : rec!.since } };
        }

        let toastDescription = '';
        let cardsToAward: string[] = [];

        if (offer.type === 'pack') {
          const cardCount = offer.cardCount || 1;
          cardsToAward = rollPackCards(gameConfig.cards, offer.editions as string[] | undefined, cardCount);
          if (cardsToAward.length === 0) {
            throw new Error(t('shop.noNewCardsObtained'));
          }

          newPlayerData.ownedCards = [...ownedCards, ...cardsToAward];
          // For quests
          if (!newPlayerData.stats) newPlayerData.stats = { matchesPlayed: 0, matchesWon: 0, leaguesCompleted: 0, level: 0 };
          newPlayerData.stats.packsOpened = (newPlayerData.stats.packsOpened || 0) + 1;
          (newPlayerData as any).power = ((currentPlayerData as any).power || 0) + 3 + cardsToAward.length;
          if (Math.random() < 0.12) (newPlayerData as any).rankPoints = ((currentPlayerData as any).rankPoints || 0) + 1;

          toastDescription = t('shop.obtainedCards', { list: cardsToAward.join(', ') });

        } else if (offer.type === 'bundle' && offer.bundle) {
          const res = rollBundle(offer.bundle, gameConfig.cards, ownedCards);
          newPlayerData.coins += res.coins;
          (newPlayerData as any).power = ((currentPlayerData as any).power || 0) + res.power;
          (newPlayerData as any).rankPoints = ((currentPlayerData as any).rankPoints || 0) + res.rankPoints;
          if (res.cardIds.length) { newPlayerData.ownedCards = [...ownedCards, ...res.cardIds]; cardsToAward = res.cardIds; }
          toastDescription = res.summary.join(' + ') || bundleSummary(offer.bundle);
        } else if (offer.type === 'card') {
          newPlayerData.ownedCards = [...ownedCards, offer.itemId];
          cardsToAward = [offer.itemId];
          toastDescription = t('shop.cardAddedToCollection', { id: offer.itemId });
        } else if (offer.type === 'coins' && offer.amount) {
          // Note: Real-world coin purchases should be handled via a secure backend process.
          // This is a simplified client-side implementation for demo purposes.
          // We assume 'price' for coins is 0 or handled differently.
          const currentCoins = currentPlayerData.coins;
          const updatedCoins = currentCoins - offer.price + offer.amount;

          newPlayerData.coins = updatedCoins;
          toastDescription = t('shop.creditedCoins', { amount: offer.amount });
        }

        transaction.set(playerDocRef, newPlayerData);

        return { description: toastDescription, cards: cardsToAward };
      }).then((result) => {
        if (result.cards && result.cards.length > 0) {
          setAwardedCards(result.cards);
          setIsOpeningPack(true);
        } else {
          toast({ title: t('shop.purchaseSuccess'), description: result.description });
        }
      });

    } catch (error: any) {
      console.error("Purchase error:", error);
      toast({ variant: "destructive", title: t('common.error'), description: error.message || t('shop.purchaseError') });
    } finally {
      setIsLoading(false);
    }
  };

  // Skill purchase functions removed — skills system eliminated

  const sortedOffers = useMemo(() => {
    let offers = gameConfig.shopOffers.filter(offer => {
        if ((offer.type as string) === 'card') return false; // karty se v obchodě neprodávají, jen balíčky
        if (currentTab === 'cards') {
            if ((offer.type as string) !== 'card') return false;
            if (!applyFilters(gameConfig.cards[offer.itemId])) return false;
            // Hide card offers if the user already owns the card
            return !playerData.ownedCards.includes(offer.itemId);
        }
        if (currentTab === 'packs') return offer.type === 'pack' || offer.type === 'bundle';
        return false;
    });

    switch (sortOption) {
        case 'price_asc':
            offers.sort((a, b) => a.price - b.price);
            break;
        case 'price_desc':
            offers.sort((a, b) => b.price - a.price);
            break;
        case 'rating_desc':
            if (currentTab === 'cards') {
                offers.sort((a, b) => (gameConfig.cards[b.itemId]?.overall || 0) - (gameConfig.cards[a.itemId]?.overall || 0));
            }
            break;
        case 'rating_asc':
            if (currentTab === 'cards') {
                offers.sort((a, b) => (gameConfig.cards[a.itemId]?.overall || 0) - (gameConfig.cards[b.itemId]?.overall || 0));
            }
            break;
        case 'newest':
        default:
            // Assuming offer.id is a timestamp or sequential
            offers.sort((a, b) => (b.id > a.id ? 1 : -1));
            break;
    }
    return offers;
  }, [currentTab, sortOption, gameConfig.shopOffers, gameConfig.cards, playerData.ownedCards, ratingFilter, positionFilter, editionFilter]);

  const renderOffer = (offer: ShopOffer, isFirst: boolean) => {
    const card = offer.type === 'card' ? gameConfig.cards[offer.itemId] : null;
    const imageUrl = offer.imageUrl || card?.imageUrl || (offer.type === 'card' ? defaultOfferImage?.imageUrl : "") || "";
    const ownedCards = playerData.ownedCards || [];
    const owned = offer.type === 'card' && ownedCards.includes(offer.itemId);
    const poor = playerData.coins < offer.price;
    const isPack = offer.type === 'pack' || offer.type === 'bundle';
    const tint = isPack ? 'linear-gradient(160deg,#00c46a,#1a8cff 70%,#0a3d8f)' : offer.type === 'coins' ? 'linear-gradient(160deg,#ffd45a,#a85a00)' : (card && card.overall >= 85) ? 'linear-gradient(160deg,#19f0c0,#0a4a5a)' : (card && card.overall >= 75) ? 'linear-gradient(160deg,#f5d36a,#6a4a10)' : 'linear-gradient(160deg,#9aa6b8,#2a3340)';
    const title = offer.type === 'bundle' ? (offer.title || bundleSummary(offer.bundle)) : card ? card.name : isPack ? t('shop.packLabel') : offer.type === 'coins' ? `${(offer.amount ?? 0).toLocaleString()} COINS` : t('shop.unknownOffer');
    return (
      <button key={offer.id} onClick={() => { if (!owned) { hapticLight(); setConfirmOffer(offer); } }}
        data-tutorial-id={isFirst ? 'shop-purchase-button' : undefined}
        className={cn('relative flex flex-col text-left overflow-hidden border border-white/20 active:scale-[0.97] transition-transform', owned && 'opacity-60')}
        style={{ background: 'rgba(6,22,30,.92)' }}>
        <div className="relative aspect-[3/4] w-full" style={{ background: tint }}>
          {!imageUrl && isPack && <img src="/logo.png" alt="" className="absolute inset-0 m-auto w-[62%] h-[62%] object-contain drop-shadow-[0_1vh_2vh_rgba(0,0,0,.5)]" />}
          {!imageUrl && !isPack && <FcIcon name={offer.type === 'coins' ? 'coins' : 'card-exchange'} className="absolute inset-0 m-auto w-[55%] h-[55%] text-white/90 drop-shadow-[0_1vh_2vh_rgba(0,0,0,.5)]" />}
          {imageUrl && <Image src={imageUrl} alt={title} fill sizes="20vw" className={cn(card ? 'object-cover object-top' : 'object-contain p-2', 'drop-shadow-[0_4px_8px_rgba(0,0,0,.5)]')} />}
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/80 to-transparent" />
          {card && <div className="absolute top-1 left-1 fc-head text-[2.8vh] leading-none bg-black/60 px-1.5 py-0.5 text-white">{card.overall}</div>}
          {isPack && <div className="absolute top-1 right-1 bg-[#00ff85] text-black fc-head text-[2.2vh] px-1.5 rounded-sm">{offer.cardCount}×</div>}
          {owned && <div className="absolute inset-0 flex items-center justify-center bg-black/55 fc-head text-[2.6vh] text-[#00ff85]">✓ OWNED</div>}
        </div>
        <div className="px-2 pt-1.5 pb-2">
          <div className="fc-head text-[2.2vh] leading-tight truncate text-white">{title}</div>
          <div className={cn('mt-1 flex items-center justify-center gap-1.5 py-1 fc-head text-[2.4vh]', poor ? 'bg-white/10 text-white/50' : 'text-[#2a2008]')} style={poor ? undefined : { background: 'linear-gradient(180deg,#f8edc0,#d8bd72)' }}>
            <CoinStack coins={offer.price} className="w-[3.2vh] h-[2.6vh]" />{offer.price.toLocaleString()}
          </div>
        </div>
      </button>
    );
  };

  const renderConfirm = () => {
    const o = confirmOffer; if (!o) return null;
    const card = o.type === 'card' ? gameConfig.cards[o.itemId] : null;
    const img = o.imageUrl || card?.imageUrl || (o.type === 'card' ? defaultOfferImage?.imageUrl : '') || '';
    const after = playerData.coins - o.price; const poor = after < 0;
    const label = card ? card.name : o.type === 'pack' ? `${t('shop.packLabel')} ${o.cardCount ?? ''}×` : `${(o.amount ?? 0).toLocaleString()} COINS`;
    return (
      <div className="fixed inset-0 z-[320] flex items-center justify-center bg-black/70" onClick={() => setConfirmOffer(null)}>
        <div className="fc-panel flex gap-[3vh] p-[2.4vh] w-[78vw] max-w-[110vh]" onClick={e => e.stopPropagation()}>
          <div className="relative w-[22vh] aspect-[3/4] shrink-0 border border-white/20 bg-black/40">{img ? <Image src={img} alt="" fill sizes="30vw" className={card ? 'object-cover object-top' : 'object-contain p-2'} /> : <FcIcon name={o.type === 'coins' ? 'coins' : 'card-exchange'} className="absolute inset-0 m-auto w-[70%] h-[70%] text-white/90" />}</div>
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="fc-title text-[4.2vh] leading-none text-white truncate">{label}</div>
            {card && <div className="text-[2.2vh] text-white/70 mt-1">OVR {card.overall} · ATT {card.attack} · DEF {card.defense}</div>}
            {o.type === 'pack' && <div className="text-[2.2vh] text-white/70 mt-1">{t('shop.randomCardsCount', { count: o.cardCount ?? 0 })}</div>}
            {o.type === 'pack' && <div className="text-[2vh] text-white/80 mt-1">Edice: {(o.editions && o.editions.length ? (o.editions as string[]).map(e => edLbl(e)).join(' · ') : 'všechny')}</div>}
            {o.purchaseLimit ? <div className="text-[1.9vh] text-[#ffb400] mt-1">Limit: {o.purchaseLimit}× {o.limitPeriod === 'day' ? 'denně' : o.limitPeriod === 'week' ? 'týdně' : 'na hráče'}</div> : null}
            <div className="mt-auto text-[2.3vh] space-y-1">
              <div className="flex justify-between text-white/70"><span>Zůstatek</span><b className="flex items-center gap-1 text-white"><CoinStack coins={1} className="w-[3vh] h-[2.4vh]" />{playerData.coins.toLocaleString()}</b></div>
              <div className="flex justify-between text-white/70"><span>Cena</span><b className="text-[#ffc83d]">−{o.price.toLocaleString()}</b></div>
              <div className="flex justify-between border-t border-white/15 pt-1"><span className="text-white/70">Po nákupu</span><b className={poor ? 'text-red-400' : 'text-[#00ff85]'}>{after.toLocaleString()}</b></div>
            </div>
            <div className="flex gap-[2vh] mt-[2vh]">
              <button className="fc-btn fc-btn-ghost flex-1 min-h-[6vh] text-[2.4vh]" onClick={() => setConfirmOffer(null)}>{t('common.cancel')}</button>
              <button className="fc-btn fc-btn-primary flex-1 min-h-[6vh] text-[2.4vh]" disabled={poor} onClick={() => { const x = o; setConfirmOffer(null); handlePurchase(x); }}>{poor ? 'NEDOSTATEK MINCÍ' : t('shop.buyButton')}</button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const handleRedeem = async () => {
    if (!giftCode) {
        toast({ variant: "destructive", title: t('common.error'), description: t('shop.enterCodeToast') });
        return;
    }

    const codeData = gameConfig.giftCodes[giftCode];
    if (!codeData) {
        toast({ variant: "destructive", title: t('common.error'), description: t('shop.invalidCode') });
        return;
    }

    if (codeData.redeemedBy && codeData.redeemedBy.length > 0) {
        toast({ variant: "destructive", title: t('common.error'), description: t('shop.codeAlreadyUsed') });
        return;
    }

    if (codeData.reward.type === 'card' && codeData.reward.cardId && playerData.ownedCards.includes(codeData.reward.cardId)) {
        toast({ variant: "destructive", title: t('common.error'), description: t('shop.alreadyOwnCard', { id: codeData.reward.cardId }) });
        return;
    }

    setIsLoading(true);
    try {
        if (!firestore) {
             toast({ variant: "destructive", title: t('common.error'), description: t('shop.dbNotAvailable') });
             setIsLoading(false);
             return;
        }

        const playerDocRef = doc(firestore, 'users', user.id);
        const configDocRef = doc(firestore, 'game', 'config');

        const newPlayerData = { ...playerData };
        const newGameConfig = { ...gameConfig };

        let bundleCards: string[] = [];
        if (codeData.reward.type === 'bundle' && codeData.reward.bundle) {
            const res = rollBundle(codeData.reward.bundle, gameConfig.cards, newPlayerData.ownedCards || []);
            newPlayerData.coins = newPlayerData.coins + res.coins;
            (newPlayerData as any).power = ((newPlayerData as any).power || 0) + res.power;
            (newPlayerData as any).rankPoints = ((newPlayerData as any).rankPoints || 0) + res.rankPoints;
            newPlayerData.ownedCards = [...(newPlayerData.ownedCards || []), ...res.cardIds];
            bundleCards = res.cardIds;
        } else if (codeData.reward.type === 'card' && codeData.reward.cardId) {
            newPlayerData.ownedCards = [...newPlayerData.ownedCards, codeData.reward.cardId];
        } else if (codeData.reward.type === 'coins' && codeData.reward.amount) {
            newPlayerData.coins = newPlayerData.coins + codeData.reward.amount;
        } else if (codeData.reward.type === 'power' && codeData.reward.amount) {
            (newPlayerData as any).power = ((newPlayerData as any).power || 0) + codeData.reward.amount;
        } else if (codeData.reward.type === 'signingPoints' && codeData.reward.amount) {
            (newPlayerData as any).signingPoints = ((newPlayerData as any).signingPoints || 0) + codeData.reward.amount;
        } else if (codeData.reward.type === 'rankPoints' && codeData.reward.amount) {
            (newPlayerData as any).rankPoints = ((newPlayerData as any).rankPoints || 0) + codeData.reward.amount;
        }

        const updatedGiftCode = { ...codeData, redeemedBy: [user.id] };
        newGameConfig.giftCodes[giftCode] = updatedGiftCode;

        await setDoc(playerDocRef, {
            coins: newPlayerData.coins,
            ownedCards: newPlayerData.ownedCards,
            power: (newPlayerData as any).power || 0,
            rankPoints: (newPlayerData as any).rankPoints || 0,
            signingPoints: (newPlayerData as any).signingPoints || 0,
        }, { merge: true });

        await setDoc(configDocRef, {
            giftCodes: newGameConfig.giftCodes
        }, { merge: true });
        
        toast({ title: t('shop.successTitle'), description: t('shop.rewardRedeemed') });
        setGiftCode('');
        if (bundleCards.length) { setAwardedCards(bundleCards); setIsOpeningPack(true); }

    } catch (e) {
        console.error("Redeem gift code error:", e);
        toast({ variant: "destructive", title: t('common.error'), description: t('shop.failedToRedeemCode') });
    } finally {
        setIsLoading(false);
    }
  };

  const redeemedCodes = Object.values(gameConfig.giftCodes || {}).filter(gc =>
    gc.redeemedBy?.includes(user.id)
  );

  const ownedCardIds = new Set(playerData.ownedCards);
  const ownedCount = ownedCardIds.size;
  const totalCount = Object.keys(gameConfig.cards).length;

  const sortedAlbumCards = useMemo(() => {
    let allCards = Object.values(gameConfig.cards).filter(applyFilters);
    switch (albumSortOption) {
        case 'worst':
            return allCards.sort((a, b) => a.overall - b.overall);
        case 'newest':
            return allCards.sort((a, b) => b.id.localeCompare(a.id));
        case 'oldest':
            return allCards.sort((a, b) => a.id.localeCompare(b.id));
        case 'best':
        default:
            return allCards.sort((a, b) => b.overall - a.overall);
    }
  }, [gameConfig.cards, albumSortOption, ratingFilter, positionFilter, editionFilter]);

  return (
    <div className="screen relative">
      <FcBackground />
      <FcScreenHeader title={t('mainMenu.shop')} onBack={() => setCurrentScreen('menu')} />
      <div className="screen-content relative z-10 text-white">
        <Tabs value={currentTab} onValueChange={(value) => setCurrentTab(value as any)} className="flex gap-3 items-start">
                      <TabsList data-tutorial-id="shop-tabs" className="bg-black/40 p-0 h-auto gap-0 rounded-none flex flex-col w-[17vw] shrink-0 border border-white/10 items-stretch">
              <TabsTrigger value="foryou" className="fc-head rounded-none justify-start px-4 py-3 text-[2.6vh] tracking-wide text-white/70 border-l-4 border-transparent border-b border-b-white/10 data-[state=active]:bg-[#00ff85] data-[state=active]:text-black data-[state=active]:border-l-[#fff] data-[state=active]:shadow-none">FOR YOU</TabsTrigger>
              <TabsTrigger value="cards" style={{ display: 'none' }} className="fc-head rounded-none justify-start px-4 py-3 text-[2.6vh] tracking-wide text-white/70 border-l-4 border-transparent border-b border-b-white/10 data-[state=active]:bg-[#00ff85] data-[state=active]:text-black data-[state=active]:border-l-[#fff] data-[state=active]:shadow-none">{t('shop.tabCards')}</TabsTrigger>
              <TabsTrigger value="packs" className="fc-head rounded-none justify-start px-4 py-3 text-[2.6vh] tracking-wide text-white/70 border-l-4 border-transparent border-b border-b-white/10 data-[state=active]:bg-[#00ff85] data-[state=active]:text-black data-[state=active]:border-l-[#fff] data-[state=active]:shadow-none">{t('shop.tabPacks')}</TabsTrigger>
              <TabsTrigger value="skills" className="fc-head rounded-none justify-start px-4 py-3 text-[2.6vh] tracking-wide text-white/70 border-l-4 border-transparent border-b border-b-white/10 data-[state=active]:bg-[#00ff85] data-[state=active]:text-black data-[state=active]:border-l-[#fff] data-[state=active]:shadow-none">SKILL MOVES</TabsTrigger>
              <TabsTrigger value="gifts" className="fc-head rounded-none justify-start px-4 py-3 text-[2.6vh] tracking-wide text-white/70 border-l-4 border-transparent border-b border-b-white/10 data-[state=active]:bg-[#00ff85] data-[state=active]:text-black data-[state=active]:border-l-[#fff] data-[state=active]:shadow-none">{t('shop.tabGifts')}</TabsTrigger>
              <TabsTrigger value="album" className="fc-head rounded-none justify-start px-4 py-3 text-[2.6vh] tracking-wide text-white/70 border-l-4 border-transparent border-b border-b-white/10 data-[state=active]:bg-[#00ff85] data-[state=active]:text-black data-[state=active]:border-l-[#fff] data-[state=active]:shadow-none">{t('shop.tabAlbum')}</TabsTrigger>
            </TabsList>
          <div className="flex-1 min-w-0">
          <div className="flex justify-between items-center mb-4">

            <div className="flex items-center gap-4">
                {(currentTab === 'cards' || currentTab === 'album') && (
                    <>
                        <Input
                            placeholder={t('shop.ratingEllipsis')}
                            value={ratingFilter}
                            onChange={(e: any) => setRatingFilter(e.target.value)}
                            className="w-32 bg-white/5 border-white/10 placeholder:text-white/30 h-10 rounded-md"
                        />
                        <Select value={positionFilter} onValueChange={setPositionFilter}>
                            <SelectTrigger className="w-40 bg-white/5 border-white/10 h-10 rounded-md">
                                <SelectValue placeholder={t('shop.positionPlaceholder')} />
                            </SelectTrigger>
                            <SelectContent className="bg-background border-border">
                                <SelectItem value="all">{t('team.allPositions')}</SelectItem>
                                <SelectItem value="attacker">{t('team.forward')}</SelectItem>
                                <SelectItem value="midfielder">{t('team.midfielder')}</SelectItem>
                                <SelectItem value="defender">{t('team.defender')}</SelectItem>
                                <SelectItem value="goalkeeper">{t('team.goalkeeper')}</SelectItem>
                            </SelectContent>
                        </Select>
                        <Select value={editionFilter} onValueChange={setEditionFilter}>
                            <SelectTrigger className="w-40 bg-white/5 border-white/10 h-10 rounded-md">
                                <SelectValue placeholder={t('shop.allEditions')} />
                            </SelectTrigger>
                            <SelectContent className="bg-background border-border">
                                <SelectItem value="all">{t('shop.allEditions')}</SelectItem>
                                {availableEditions.map(ed => (
                                    <SelectItem key={ed} value={ed}>{editionLabel(ed, tplMap)}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </>
                )}
                {(currentTab === 'cards' || currentTab === 'packs') && (
                  <div className="w-48">
                    <Select value={sortOption} onValueChange={setSortOption}>
                      <SelectTrigger className="h-10">
                        <SelectValue placeholder={t('shop.sortByPlaceholder')} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="newest">{t('shop.sortNewest')}</SelectItem>
                        <SelectItem value="price_asc">{t('shop.sortPriceAsc')}</SelectItem>
                        <SelectItem value="price_desc">{t('shop.sortPriceDesc')}</SelectItem>
                        {currentTab === 'cards' && <>
                            <SelectItem value="rating_desc">{t('shop.sortRatingDesc')}</SelectItem>
                            <SelectItem value="rating_asc">{t('shop.sortRatingAsc')}</SelectItem>
                        </>}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {currentTab === 'album' && (
                    <div className="w-48">
                        <Select value={albumSortOption} onValueChange={setAlbumSortOption}>
                            <SelectTrigger className="h-10">
                                <SelectValue placeholder={t('shop.sortByPlaceholder')} />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="best">{t('shop.sortBest')}</SelectItem>
                                <SelectItem value="worst">{t('shop.sortWorst')}</SelectItem>
                                <SelectItem value="newest">{t('shop.sortNewest')}</SelectItem>
                                <SelectItem value="oldest">{t('shop.sortOldest')}</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                )}
            </div>
          </div>
          <TabsContent value="foryou">
            <div className="grid grid-cols-3 gap-3">
              {([
                { t: 'SKILL MOVES', sub: 'Vylepši kličky svých hráčů', tab: 'skills', kind: 'gift', g: 'linear-gradient(160deg,#ffd45a,#c8501a)' },
                { t: 'PACKS', sub: 'Balíčky s hráči', tab: 'packs', kind: 'packs', g: 'linear-gradient(160deg,#00c46a,#1a8cff 70%,#0a3d8f)' },
              ] as const).map(c => {
                const best = Object.values(gameConfig.cards || {}).sort((x, y) => y.overall - x.overall).slice(0, 3);
                const packImgs = (gameConfig.shopOffers || []).filter(o => o.type === 'pack').map(o => o.imageUrl).filter(Boolean).slice(0, 3) as string[];
                const fan = (c.kind as string) === 'cards' ? best.map(x => x.imageUrl) : c.kind === 'packs' ? (packImgs.length ? packImgs : best.map(x => x.imageUrl)) : [];
                return (
                <button key={c.t} onClick={() => setCurrentTab(c.tab as any)} className="relative h-[52vh] overflow-hidden border border-white/20 text-left active:scale-[0.98] transition-transform" style={{ background: c.g }}>
                  <div className="absolute inset-0 opacity-25" style={{ backgroundImage: 'linear-gradient(120deg,transparent 40%,rgba(255,255,255,.8) 41% 44%,transparent 45%)' }} />
                  {c.kind === 'gift' && <FcIcon name="open-treasure-chest" className="absolute left-1/2 top-[8vh] -translate-x-1/2 w-[26vh] h-[26vh] text-[#fff2b0] drop-shadow-[0_1vh_2vh_rgba(0,0,0,.5)]" />}
                  {fan.map((u, i) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={i} src={u} alt="" className="absolute object-cover object-top border border-white/40 shadow-[0_1vh_2vh_rgba(0,0,0,.55)]" style={{ width: '10vh', height: '14vh', left: `calc(50% + ${(i - 1) * 9}vh - 5vh)`, top: `${7 + Math.abs(i - 1) * 2}vh`, transform: `rotate(${(i - 1) * 9}deg)`, zIndex: i === 1 ? 2 : 1 }} />
                  ))}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
                  <div className="absolute bottom-0 inset-x-0 p-3">
                    <div className="fc-title text-[4vh] leading-none text-white drop-shadow">{c.t}</div>
                    <div className="text-[2vh] text-white/80 font-bold">{c.sub}</div>
                    <div className="mt-2 inline-block px-4 py-1 rounded-full text-[2.2vh] font-black text-[#2a2008]" style={{ background: 'linear-gradient(180deg,#f8edc0,#d8bd72)' }}>GO NOW</div>
                  </div>
                </button>
              ); })}
            </div>
          </TabsContent>
          <TabsContent value="cards">
            <div className="grid grid-cols-4 lg:grid-cols-5 gap-3">
              {sortedOffers.map((offer, index) => renderOffer(offer, index === 0))}
            </div>
            {sortedOffers.length === 0 && <p className="text-center text-muted-foreground py-16">{t('shop.noCardsForSale')}</p>}
          </TabsContent>
          <TabsContent value="packs">
            {([['packs', 'BALÍČKY'], ['daily', 'DENNÍ NABÍDKY'], ['resources', 'ZDROJE'], ['special', 'SPECIÁL']] as const).map(([cat, label]) => {
              const group = sortedOffers.filter(o => ((o as any).category || 'packs') === cat);
              if (!group.length) return null;
              return (
                <div key={cat} className="mb-4">
                  <div className="fc-head text-[2.4vh] text-[#19d9d0] mb-2">{label}</div>
                  <div className="grid grid-cols-4 lg:grid-cols-5 gap-3">{group.map((offer, index) => renderOffer(offer, index === 0))}</div>
                </div>
              );
            })}
            {sortedOffers.length === 0 && <p className="text-center text-muted-foreground py-16">{t('shop.noPacksForSale')}</p>}
          </TabsContent>
          <TabsContent value="skills">
            <SkillMovesShop playerData={playerData} gameConfig={gameConfig} user={user} setPlayerData={setPlayerData} />
          </TabsContent>
          <TabsContent value="gifts">
            <div className="grid md:grid-cols-2 gap-8">
                <Card data-tutorial-id="giftcodes-redeem">
                    <CardHeader>
                        <CardTitle>{t('shop.enterGiftCode')}</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="giftcode-input">{t('shop.codeLabel')}</Label>
                            <Input id="giftcode-input" value={giftCode} onChange={e => setGiftCode(e.target.value.toUpperCase())} placeholder={t('shop.enterCodePlaceholder')} />
                        </div>
                        <Button className="w-full" onClick={handleRedeem}>{t('shop.redeemCode')}</Button>
                    </CardContent>
                </Card>
                <Card className="md:col-span-2">
                    <CardHeader>
                        <CardTitle>{t('shop.yourRedeemedCodes')}</CardTitle>
                    </CardHeader>
                    <CardContent>
                        {redeemedCodes.length > 0 ? (
                            <ul className="space-y-2">
                                {redeemedCodes.map(gc => (
                                    <li key={gc.code} className="p-3 bg-muted rounded-md text-sm">
                                        <p className="font-bold">{gc.code}</p>
                                        <p className="text-muted-foreground">
                                            {t('tournaments.rewardLabel')} {gc.reward.type === 'coins' ? t('shop.coinsAmount', { amount: gc.reward.amount ?? 0 }) : t('shop.rewardCardLabel', { cardId: gc.reward.cardId ?? '' })}
                                        </p>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-center text-muted-foreground">{t('shop.noRedeemedCodes')}</p>
                        )}
                    </CardContent>
                </Card>
            </div>
          </TabsContent>
          <TabsContent value="album">
            <Card className="mb-6">
                <CardHeader>
                    <CardTitle>{t('shop.collectionProgress')}</CardTitle>
                    <CardDescription>
                        {t('shop.collectionCount', { owned: ownedCount, total: totalCount })}
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Progress value={totalCount > 0 ? (ownedCount / totalCount) * 100 : 0} />
                </CardContent>
            </Card>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8 gap-4" data-tutorial-id="album-grid">
                {sortedAlbumCards.map(card => (
                    <Card3D key={card.id} card={card} owned={ownedCardIds.has(card.id)} />
                ))}
            </div>
          </TabsContent>
          </div>
        </Tabs>
      </div>
      {renderConfirm()}
      <AnimatePresence>
        {isOpeningPack && (
            <PackOpening key="pack-opening"
                cards={awardedCards.map(id => gameConfig.cards[id]).filter(Boolean)} 
                onClose={() => {
                    setIsOpeningPack(false);
                    setAwardedCards([]);
                }} 
            />
        )}
      </AnimatePresence>
    </div>
  );
}
