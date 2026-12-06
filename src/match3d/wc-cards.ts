// World Cup player goal-cards.
// 1) Real photos: add entries to WC_PLAYER_PHOTOS (key = player name as in world-cup-data, uppercase or
//    original case; value = image URL or /public path, ideally a transparent/cropped head+shoulders cutout).
// 2) Without a photo, an FC-Mobile-style card (tier colour by OVR, ovr, position, flag code, surname) is
//    generated as an SVG data URL so the goal sequence always shows a proper card.
import { WC_PHOTO_DATA } from './wc-photos';
export const WC_PLAYER_PHOTOS: Record<string, string> = {
  // 'Lionel Messi': '/players/messi.png',
};

const esc = (s: string) => s.replace(/[<>&"]/g, '');

/** DB names carry artefacts: a doubled last letter ("Messii"), a trailing one-letter echo ("Neymar r") and tags ("Kim CB"). */
export function wcCleanName(raw: string): string {
  let n = String(raw || '').trim().replace(/\s+(GK|CB|LB|RB|CM|ST|RW|LW|CAM|COL|URU|ARG|GHA|PAN)$/i, '').trim();
  const w = n.split(/\s+/);
  if (w.length > 1 && w[w.length - 1].length === 1) w.pop();
  n = w.join(' ');
  if (/([A-Za-zÀ-ž])\1$/i.test(n) && n.length > 3) n = n.slice(0, -1);
  return n;
}

export function wcShortName(name: string): string {
  const n = wcCleanName(name);
  const parts = n.split(/\s*[-–]\s*/);          // "A - B" -> use the part after the dash
  const base = parts.length > 1 ? parts[parts.length - 1] : n;
  const w = base.split(/\s+/);
  return (w.length > 1 && w[w.length - 1].length > 2 ? w[w.length - 1] : base).toUpperCase();
}

export function wcPlayerImage(name: string, ovr: number, pos: string, teamCode: string, shirt = '#d8dde3', num = 0, shorts = '#ffffff'): string {
  const pk = `${String(teamCode || '').toLowerCase()}|${name}`;
  const ph = (WC_PHOTO_DATA as Record<string, { f: string }>)[pk];
  if (ph) return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(ph.f)}?width=300`;
  const key = Object.keys(WC_PLAYER_PHOTOS).find(k => k.toLowerCase() === String(name).toLowerCase());
  if (key) return WC_PLAYER_PHOTOS[key];
  // No photo → neutral silhouette wearing the team's shirt with the player's squad number
  const sh = esc(shirt);
  // Studio portrait look: spot-lit dark backdrop, rim-lit head+shoulders, fabric folds, outlined squad number.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 300">
<defs>
<radialGradient id="bg" cx=".5" cy=".3" r=".85"><stop offset="0" stop-color="#46586e"/><stop offset=".55" stop-color="#16202c"/><stop offset="1" stop-color="#060a10"/></radialGradient>
<radialGradient id="spot" cx=".5" cy=".18" r=".5"><stop offset="0" stop-color="#ffffff" stop-opacity=".28"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>
<linearGradient id="skin" x1="0" x2="1"><stop offset="0" stop-color="#d9a98a"/><stop offset=".55" stop-color="#b98466"/><stop offset="1" stop-color="#6e4634"/></linearGradient>
<linearGradient id="neck" x1="0" x2="1"><stop offset="0" stop-color="#b98466"/><stop offset="1" stop-color="#5a3a2c"/></linearGradient>
<linearGradient id="shirt" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>
<linearGradient id="hair" x1="0" x2="1"><stop offset="0" stop-color="#3a2a22"/><stop offset="1" stop-color="#0c0806"/></linearGradient>
<radialGradient id="vig" cx=".5" cy=".5" r=".75"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></radialGradient>
<filter id="blur"><feGaussianBlur stdDeviation="9"/></filter>
<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 .09 0"/></filter>
</defs>
<rect width="240" height="300" fill="url(#bg)"/>
<g filter="url(#blur)" opacity=".55"><circle cx="40" cy="60" r="16" fill="#9fd6ff"/><circle cx="196" cy="86" r="12" fill="#ffe6a8"/><circle cx="214" cy="40" r="9" fill="#ffffff"/><circle cx="24" cy="130" r="9" fill="#ffd0a0"/></g>
<rect width="240" height="300" fill="url(#spot)"/>
<path d="M-4 300c4-86 38-150 124-150s120 64 124 150z" fill="${sh}"/>
<path d="M-4 300c4-86 38-150 124-150s120 64 124 150z" fill="url(#shirt)"/>
<path d="M30 300c3-52 14-92 34-118l16 10c-12 26-18 64-20 108zM210 300c-3-52-14-92-34-118l-16 10c12 26 18 64 20 108z" fill="#000" fill-opacity=".16"/>
<path d="M92 160c8 22 20 34 28 34s20-12 28-34" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="5" stroke-linecap="round"/>
<path d="M96 156c8 20 18 30 24 30s16-10 24-30c-5-3-12-5-24-5s-19 2-24 5z" fill="url(#neck)"/>
<path d="M104 150l10 22c4 3 8 3 12 0l10-22" fill="#000" fill-opacity=".18"/>
<rect x="104" y="116" width="32" height="40" rx="10" fill="url(#neck)"/>
<ellipse cx="82" cy="92" rx="6" ry="11" fill="#b07c5f"/><ellipse cx="158" cy="92" rx="6" ry="11" fill="#6a4332"/>
<path d="M84 74c0-30 16-48 36-48s36 18 36 48c0 36-14 58-36 58S84 110 84 74z" fill="url(#skin)"/>
<path d="M82 70c-2-34 14-52 38-52s40 18 38 52c-6-14-14-22-22-26-18 8-40 8-54 0-4 8-5 18-0 26z" fill="url(#hair)"/>
<path d="M98 84q8-5 16 0M126 84q8-5 16 0" stroke="#2a1a12" stroke-opacity=".5" stroke-width="2.4" fill="none" stroke-linecap="round"/>
<path d="M120 90l-4 16q4 3 8 0" stroke="#000" stroke-opacity=".22" stroke-width="2.4" fill="none"/>
<path d="M107 118q13 8 26 0" stroke="#4a2a20" stroke-opacity=".5" stroke-width="3" fill="none" stroke-linecap="round"/>
<path d="M84 74c0 36 14 58 36 58 6 0 10-1 14-3-10-8-18-24-18-50 0-22 4-38 10-48-6-4-12-6-20-6-14 0-22 18-22 49z" fill="#fff" fill-opacity=".1"/>
<path d="M152 40c6 12 6 40-2 62-6 16-14 24-22 28 18-4 30-24 30-56 0-14-2-26-6-34z" fill="#000" fill-opacity=".28"/>
${num ? `<text x="120" y="258" text-anchor="middle" font-family="Arial Black,Arial" font-weight="900" font-size="74" fill="#fff" fill-opacity=".92" stroke="#000" stroke-opacity=".5" stroke-width="3" paint-order="stroke">${num}</text>` : ''}
<rect width="240" height="300" fill="url(#vig)"/>
<rect width="240" height="300" filter="url(#grain)"/>
</svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}
