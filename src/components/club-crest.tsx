"use client";

export function Crest({ name, color, size = '9vh' }: { name: string; color: string; size?: string }) {
  // Originální (vlastní) erby: tvar, pruhy a symbol se odvodí z názvu klubu — skutečné
  // znaky klubů jsou ochranné známky, proto je nekopírujeme.
  const ini = name.replace(/^(FC|AC|SC|AS|SV|VfB|1\.)\s+/i, '').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  let h = 0; for (let k = 0; k < name.length; k++) h = (h * 31 + name.charCodeAt(k)) >>> 0;
  const shape = h % 4, deco = (h >> 3) % 5, sym = (h >> 6) % 4;
  const hex = color.replace('#', ''); const n = parseInt(hex.length === 3 ? hex.split('').map(c => c + c).join('') : hex, 16);
  const lum = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
  const c2 = lum > 150 ? '#14202e' : '#ffffff', c3 = lum > 150 ? '#0b1420' : '#f2c744';
  const id = 'c' + h.toString(36);
  const paths = ['M8 6 H92 V52 C92 78 70 92 50 98 C30 92 8 78 8 52 Z', 'M50 4 A46 46 0 1 1 49.9 4 Z', 'M10 10 H90 L90 56 L50 98 L10 56 Z', 'M8 12 Q50 -2 92 12 V54 C92 78 70 92 50 98 C30 92 8 78 8 54 Z'];
  const d = paths[shape];
  return (
    <svg viewBox="0 0 100 104" style={{ width: size, height: size }} className="drop-shadow-[0_0.4vh_0.6vh_rgba(0,0,0,.6)] shrink-0">
      <defs><clipPath id={id}><path d={d} /></clipPath>
        <linearGradient id={id + 'g'} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".35" /><stop offset=".5" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".3" /></linearGradient></defs>
      <path d={d} fill={color} />
      <g clipPath={`url(#${id})`}>
        {deco === 0 && [0, 1, 2].map(k => <rect key={k} x={22 + k * 28} y="0" width="13" height="110" fill={c2} opacity=".9" />)}
        {deco === 1 && <rect x="0" y="40" width="100" height="22" fill={c2} opacity=".9" />}
        {deco === 2 && <path d="M0 30 L50 62 L100 30 V50 L50 82 L0 50 Z" fill={c2} opacity=".9" />}
        {deco === 3 && <rect x="50" y="0" width="50" height="110" fill={c2} opacity=".85" />}
        {deco === 4 && <path d="M0 0 L100 0 L100 34 Q50 52 0 34 Z" fill={c2} opacity=".9" />}
        <path d={d} fill={`url(#${id}g)`} />
      </g>
      <path d={d} fill="none" stroke={c3} strokeWidth="4" />
      {sym === 0 && <circle cx="50" cy="52" r="17" fill="#0b1420" stroke={c3} strokeWidth="2.5" />}
      {sym === 1 && <path d="M50 30 L57 46 L74 47 L61 58 L65 75 L50 66 L35 75 L39 58 L26 47 L43 46 Z" fill="#0b1420" stroke={c3} strokeWidth="2.5" />}
      {sym === 2 && <rect x="33" y="36" width="34" height="34" rx="8" fill="#0b1420" stroke={c3} strokeWidth="2.5" transform="rotate(45 50 53)" />}
      {sym === 3 && <ellipse cx="50" cy="52" rx="21" ry="15" fill="#0b1420" stroke={c3} strokeWidth="2.5" />}
      <text x="50" y="59" textAnchor="middle" fontSize="19" fontWeight="900" fill="#fff" style={{ fontFamily: 'inherit' }}>{ini}</text>
    </svg>
  );
}
