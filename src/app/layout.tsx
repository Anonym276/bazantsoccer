import type { Metadata, Viewport } from 'next';
import { Inter, Source_Code_Pro, Barlow_Condensed } from 'next/font/google';
import './globals.css';
import { Toaster } from '@/components/ui/toaster';
import { FirebaseClientProvider } from '@/firebase';
import { OnboardingProvider } from '@/hooks/use-onboarding';
import OnboardingGuide from '@/components/onboarding-guide';
import { AudioProvider } from '@/components/audio-provider';
import { AppErrorBoundary } from '@/components/app-error-boundary';
import { LanguageProvider } from '@/lib/i18n-context';

// OFFLINE FIX: Fonty se dřív načítaly za běhu z https://fonts.googleapis.com
// pomocí <link> tagů v <head>. V letadle / bez signálu tento request nikdy
// nedoběhne, takže UI viselo na cizím zdroji, který v offline režimu nikdy
// nedorazí. next/font/google fonty STÁHNE PŘI BUILDU a uloží je jako lokální
// statické soubory přímo v appce — za běhu už není potřeba žádné síťové
// připojení, funguje identicky online i offline (v letadle, v tunelu…).
// `latin-ext` je nutný pro české znaky s diakritikou (ř, š, č, ě, ý...).
const inter = Inter({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

const sourceCodePro = Source_Code_Pro({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-source-code-pro',
  display: 'swap',
});

// EA FC-style headline font (kurzíva, kondenzovaná, tučná) — self-hosted při buildu jako ostatní fonty.
const barlowCondensed = Barlow_Condensed({
  subsets: ['latin', 'latin-ext'],
  weight: ['600', '700', '800'],
  style: ['normal', 'italic'],
  variable: '--font-fc',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#000000',
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'Bazant Soccer',
  description: 'Akční fotbalová hra, ve které střílíte góly a překonáváte rekordy.',
  manifest: '/manifest.json',
  icons: {
    icon: '/icons/icon-512.png',
    apple: '/icons/icon-512.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Bazant Soccer',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="cs" className={`${inter.variable} ${sourceCodePro.variable} ${barlowCondensed.variable}`}>
      <head>
        {/* Fonty jsou teď self-hosted přes next/font/google (viz import výše) —
            žádné externí <link> na fonts.googleapis.com už není potřeba ani
            žádoucí, aby offline start nečekal na cizí síťový zdroj. */}
        <link rel="preload" href="/loading.jpg" as="image" />
      </head>
      <body className="font-body antialiased">
        {/* Poslední záchranná síť: jakákoliv neošetřená chyba při renderu
            (offline start, chybějící data, ...) se zachytí zde místo pádu
            celé aplikace na bílou/černou obrazovku. */}
        <LanguageProvider>
          <AppErrorBoundary>
            <FirebaseClientProvider>
              <AudioProvider>
                <OnboardingProvider>
                  {children}
                  <OnboardingGuide />
                </OnboardingProvider>
              </AudioProvider>
            </FirebaseClientProvider>
            <Toaster />
          </AppErrorBoundary>
        </LanguageProvider>
      </body>
    </html>
  );
}
