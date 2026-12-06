import { useState } from 'react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, sendPasswordResetEmail } from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc } from 'firebase/firestore';
import type { GameConfig, PlayerData, PlayerStats, PlayerLeague, PlayerProfile, PlayerChemistry, Squad, StarterPack } from '@/lib/definitions';
import { useLanguage } from '@/lib/i18n-context';
import LanguageFlagMenu from '@/components/language-flag-menu';

export default function AuthForm({ onAuthSuccess }: { onAuthSuccess?: (user: any, playerData: any) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [isReset, setIsReset] = useState(false);
  const { toast } = useToast();
  const { t, lang } = useLanguage();

  const authError = (e: any): string => {
    const c = String(e?.code || '');
    if (/invalid-credential|wrong-password|user-not-found/.test(c)) return t('auth.errInvalidCredential');
    if (c.includes('email-already-in-use')) return t('auth.errEmailInUse');
    if (c.includes('weak-password')) return t('auth.errWeakPassword');
    if (c.includes('invalid-email')) return t('auth.errInvalidEmail');
    if (c.includes('too-many-requests')) return t('auth.errTooMany');
    if (c.includes('network')) return t('auth.errNetwork');
    return t('auth.somethingWrong');
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      const auth = getAuth();
      auth.languageCode = lang;
      await sendPasswordResetEmail(auth, email.trim());
      toast({ title: t('auth.resetSentTitle'), description: t('auth.resetSentDesc') });
      setIsReset(false);
    } catch (error: any) {
      // user-not-found neprozrazujeme (ochrana před zjišťováním účtů) – chováme se jako úspěch
      if (String(error?.code || '').includes('user-not-found')) {
        toast({ title: t('auth.resetSentTitle'), description: t('auth.resetSentDesc') });
        setIsReset(false);
      } else {
        toast({ variant: 'destructive', title: t('common.error'), description: authError(error) });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    const auth = getAuth();

    try {
      if (isSignUp) {
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        const user = userCredential.user;
        
        await updateProfile(user, { displayName: name });

        const db = getFirestore();

        // Fetch game configuration
        const gameConfigRef = doc(db, "game", "config"); // Using the /game/config path as defined in firestore.rules
        const gameConfigSnap = await getDoc(gameConfigRef);

        let starterPack: StarterPack = { cardIds: [], coins: 0 };
        if (gameConfigSnap.exists()) {
          const gameConfig = gameConfigSnap.data() as GameConfig;
          starterPack = gameConfig.starterPack;
        } else {
          console.error("GameConfig document not found! Cannot assign starter pack.");
          // Potentially handle this more gracefully, e.g., throw an error or assign a default empty starter pack.
        }

        const initialSquad: Squad = starterPack.cardIds.slice(0, 11).concat(Array(Math.max(0, 11 - starterPack.cardIds.length)).fill(null));

        await setDoc(doc(db, "users", user.uid), {
          name: name,
          email: email,
          createdAt: new Date(),
          coins: starterPack.coins,
          ownedCards: starterPack.cardIds,
          squad: initialSquad,
          formation: "4-4-2", // Default formation
          stats: {
            matchesPlayed: 0,
            matchesWon: 0,
            leaguesCompleted: 0,
            level: 1,
          },
          league: {
            active: false,
            level: 0, // Liga 1
            matchesPlayed: 0,
            wins: 0,
            losses: 0,
            draws: 0,
            goalsScored: 0,
            goalsConceded: 0,
            fouls: 0,
            corners: 0,
            opponents: [],
            status: 'completed',
          },
          profile: {
            displayName: name,
            email: email,
          },
          chemistry: {
            points: [],
            matchesPlayed: 0,
            lastSquad: [],
          },
          trainingStatus: { ongoing: false, currentExercise: null, remainingTime: 0 },
          activeIndividualTrainings: [],
          improvedPlayers: {},
          tournaments: {},
          giftCodesRedeemed: [],
          completedQuests: [],
          questProgress: {},
          tactics: "balanced",
          tacticsBonus: 0,
          dailyStreak: 0,
          streak: 0,
          lastDailyClaim: null,
          situationsProgress: {},
        });
        toast({
          title: t('auth.accountCreatedTitle'),
          description: t('auth.loginSuccessDesc'),
        });
      } else {
        await signInWithEmailAndPassword(auth, email, password);
        toast({
          title: t('auth.loginSuccessTitle'),
          description: t('auth.welcomeBack'),
        });
      }
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: authError(error),
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4 relative">
      <div className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 z-10"><LanguageFlagMenu /></div>
       <div className="absolute inset-0 bg-[url('/background.jpg')] bg-cover bg-center -z-10 brightness-50"></div>
      <Card className="w-full max-w-md bg-black/80 text-white border-white/20 backdrop-blur-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl text-center">
            {isReset ? t('auth.forgotTitle') : isSignUp ? t('auth.createAccount') : t('auth.login')}
          </CardTitle>
          <CardDescription className="text-center text-white/70">
            {isReset ? t('auth.forgotDesc') : isSignUp
              ? t('auth.enterEmailSignup')
              : t('auth.enterEmailLogin')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={isReset ? handleReset : handleSubmit} className="space-y-4">
            <div className="space-y-2">
              {isSignUp && (
                <div className="space-y-2">
                  <Input
                    id="name"
                    type="text"
                    placeholder={t('auth.name')}
                    value={name}
                    onChange={e => setName(e.target.value)}
                    required
                    className="bg-white/10 border-white/20 text-white placeholder:text-white/50"
                  />
                </div>
              )}
              <Input
                id="email"
                type="email"
                placeholder={t('auth.email')}
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                className="bg-white/10 border-white/20 text-white placeholder:text-white/50"
              />
            </div>
            {!isReset && <div className="space-y-2">
              <Input
                id="password"
                type="password"
                placeholder={t('auth.password')}
                autoComplete={isSignUp ? 'new-password' : 'current-password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                className="bg-white/10 border-white/20 text-white placeholder:text-white/50"
              />
            </div>}
            <Button
              className="w-full bg-blue-600 hover:bg-blue-700 text-white"
              type="submit"
              disabled={isLoading}
            >
              {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isReset ? t('auth.sendResetLink') : isSignUp ? t('auth.createAccountCta') : t('auth.loginCta')}
            </Button>
          </form>

          <div className="mt-4 text-center text-sm space-y-2">
            {!isSignUp && !isReset && (
              <div><button type="button" onClick={() => setIsReset(true)} className="text-white/70 hover:text-white underline underline-offset-4">{t('auth.forgotPassword')}</button></div>
            )}
            {isReset && (
              <div><button type="button" onClick={() => setIsReset(false)} className="text-blue-400 hover:text-blue-300 underline underline-offset-4">{t('auth.backToLogin')}</button></div>
            )}
            {!isReset && <button
              type="button"
              onClick={() => setIsSignUp(!isSignUp)}
              className="text-blue-400 hover:text-blue-300 underline underline-offset-4"
            >
              {isSignUp
                ? t('auth.haveAccount')
                : t('auth.noAccount')}
            </button>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
