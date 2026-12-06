import type {NextConfig} from 'next';

// OFFLINE FIX (2026-08-23): `assetPrefix: './'` shazovalo start aplikace (dev i build)
// s chybou next/font: "assetPrefix must start with a leading slash or be an absolute URL".
// next/font při inicializaci validuje assetPrefix a relativní './' cestu odmítá — musí buď
// chybět (výchozí kořenové "/" cesty), začínat lomítkem, nebo být absolutní http(s) URL.
// Kapacitor (iOS/Android) servíruje 'out/' přes lokální origin (capacitor://localhost,
// resp. http://localhost na Androidu), takže výchozí kořenové cesty ("/_next/...") fungují
// bez problémů — žádný custom assetPrefix tedy není potřeba pro mobilní build.
// Pokud v budoucnu přibude Electron balíček načítaný přímo přes file://, bude potřeba
// assetPrefix nastavit podmíněně jen pro tu buildovou variantu (Electron typicky
// vyžaduje relativní cesty k assetům) — např. přes vlastní env proměnnou v buildovém skriptu.
const nextConfig: NextConfig = {
  /* config options here */
  output: "export",
  trailingSlash: true,
  // STADIUM TYCOON 404 FIX (2026-09-21): s `output: "export"` + `trailingSlash: true`
  // next dev/next start automaticky přesměrovávalo JAKÝKOLIV request na cestu končící
  // ".html" (i na reálný statický soubor v public/, jako public/stadium_tycoon.html)
  // na jeho "trailing slash" tvar bez přípony (/stadium_tycoon.html -> /stadium_tycoon/),
  // který pak logicky 404oval (žádná taková route/soubor neexistuje). Ověřeno přímo
  // v prohlížeči — adresní řádek se sám přepsal a skončil na Next.js 404 stránce.
  // `skipTrailingSlashRedirect` je oficiální Next.js volba přesně pro tenhle případ:
  // vypne POUZE automatické přesměrování (server i client-side), `trailingSlash` beze
  // změny dál řídí, jak se generují soubory při `next build`/exportu pro Capacitor.
  skipTrailingSlashRedirect: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'placehold.co',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'storage.googleapis.com',
        port: '',
        pathname: '/**',
      },
    ],
  },

  webpack: (config) => {
    config.module.rules.push({
      test: /\.(fbx|obj|gltf|glb)$/,
      type: 'asset/resource',
      generator: {
        filename: 'static/chunks/[name].[hash][ext]',
      },
    });
    return config;
  },
};

export default nextConfig;
