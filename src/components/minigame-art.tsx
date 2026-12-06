// Original themed poster art for minigames (no photos). Portrait 340x740, slice-scaled.
const Ball = ({ x, y, r = 34 }: { x: number; y: number; r?: number }) => (
  <g transform={`translate(${x} ${y})`}>
    <circle r={r} fill="#fff" stroke="#111" strokeWidth="2" />
    <polygon points={`0,${-r * 0.45} ${r * 0.43},${-r * 0.14} ${r * 0.26},${r * 0.36} ${-r * 0.26},${r * 0.36} ${-r * 0.43},${-r * 0.14}`} fill="#111" />
    <path d={`M0 ${-r * 0.45} L0 ${-r} M${r * 0.43} ${-r * 0.14} L${r * 0.95} ${-r * 0.3} M${r * 0.26} ${r * 0.36} L${r * 0.55} ${r * 0.85} M${-r * 0.26} ${r * 0.36} L${-r * 0.55} ${r * 0.85} M${-r * 0.43} ${-r * 0.14} L${-r * 0.95} ${-r * 0.3}`} stroke="#111" strokeWidth="2" />
  </g>
);

const Goal = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => (
  <g>
    <rect x={x} y={y} width={w} height={h} fill="rgba(255,255,255,.07)" />
    {Array.from({ length: 9 }).map((_, i) => <line key={'v' + i} x1={x + (w / 8) * i} y1={y} x2={x + (w / 8) * i} y2={y + h} stroke="rgba(255,255,255,.35)" />)}
    {Array.from({ length: 6 }).map((_, i) => <line key={'h' + i} x1={x} y1={y + (h / 5) * i} x2={x + w} y2={y + (h / 5) * i} stroke="rgba(255,255,255,.35)" />)}
    <path d={`M${x} ${y + h} V${y} H${x + w} V${y + h}`} fill="none" stroke="#fff" strokeWidth="7" />
  </g>
);

const Pitch = ({ c1, c2 }: { c1: string; c2: string }) => (
  <g>
    <rect y="380" width="340" height="360" fill={c1} />
    {[0, 1, 2, 3, 4, 5].map(i => <rect key={i} y={380 + i * 60} width="340" height="30" fill={c2} opacity=".5" />)}
    <path d="M0 380 H340" stroke="#fff" strokeWidth="3" opacity=".7" />
  </g>
);

const Glove = ({ x, y, rot = 0 }: { x: number; y: number; rot?: number }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot})`}>
    <rect x="-34" y="10" width="68" height="40" rx="8" fill="#ff7a2a" />
    {[-27, -9, 9, 27].map((fx, i) => <rect key={i} x={fx - 7} y={-40 + Math.abs(i - 1.5) * 8} width="14" height={56 - Math.abs(i - 1.5) * 8} rx="7" fill="#ffd33a" stroke="#c46a00" strokeWidth="2" />)}
    <rect x="-34" y="40" width="68" height="12" rx="4" fill="#111" />
  </g>
);

function Scene({ id }: { id: string }) {
  switch (id) {
    case 'penalty':
      return (<g>
        <rect width="340" height="740" fill="url(#sky-a)" />
        <Pitch c1="#1b8a3f" c2="#157033" />
        <Goal x={40} y={200} w={260} h={150} />
        <circle cx="170" cy="560" r="7" fill="#fff" />
        <path d="M170 560 Q210 420 120 262" stroke="#ffe27a" strokeWidth="5" strokeDasharray="12 10" fill="none" />
        <circle cx="120" cy="262" r="22" fill="none" stroke="#ff3b4d" strokeWidth="5" />
        <circle cx="120" cy="262" r="8" fill="#ff3b4d" />
        <Ball x={170} y={540} r={30} />
      </g>);
    case 'goalkeeper':
      return (<g>
        <rect width="340" height="740" fill="url(#sky-b)" />
        <Pitch c1="#1a7a46" c2="#146238" />
        <Goal x={30} y={180} w={280} h={190} />
        <Ball x={250} y={240} r={26} />
        <path d="M250 240 Q300 200 330 150" stroke="rgba(255,255,255,.5)" strokeWidth="4" strokeDasharray="8 8" fill="none" />
        <Glove x={120} y={400} rot={-18} />
        <Glove x={220} y={380} rot={22} />
      </g>);
    case 'striker':
      return (<g>
        <rect width="340" height="740" fill="url(#sky-c)" />
        <Pitch c1="#16803c" c2="#106a31" />
        {[0, 1, 2].map(i => (
          <g key={i} transform={`translate(${70 + i * 100} ${230 + (i % 2) * 40})`}>
            <circle r="42" fill="#fff" /><circle r="30" fill="#ff3b4d" /><circle r="18" fill="#fff" /><circle r="7" fill="#ff3b4d" />
          </g>
        ))}
        <Ball x={170} y={600} r={34} />
        <path d="M170 570 Q120 420 70 272" stroke="#ffe27a" strokeWidth="5" strokeDasharray="12 10" fill="none" />
      </g>);
    case 'head-soccer':
      return (<g>
        <rect width="340" height="740" fill="url(#sky-d)" />
        <rect y="560" width="340" height="180" fill="#1d6b36" />
        <rect y="560" width="340" height="8" fill="#fff" opacity=".6" />
        <g transform="translate(110 400)">
          <circle r="92" fill="#ffd9a8" stroke="#a5683a" strokeWidth="4" />
          <path d="M-88 -20 Q-70 -100 0 -96 Q74 -100 88 -20 Q40 -60 -88 -20Z" fill="#5a2d10" />
          <circle cx="-30" cy="-6" r="18" fill="#fff" /><circle cx="34" cy="-6" r="18" fill="#fff" />
          <circle cx="-24" cy="-4" r="8" fill="#111" /><circle cx="40" cy="-4" r="8" fill="#111" />
          <path d="M-34 44 Q2 70 40 44" stroke="#7a1f1f" strokeWidth="6" fill="none" strokeLinecap="round" />
          <rect x="-40" y="86" width="80" height="60" fill="#2f6bf0" />
        </g>
        <Ball x={256} y={470} r={36} />
        <path d="M205 430 L256 470" stroke="rgba(255,255,255,.4)" strokeWidth="4" strokeDasharray="6 8" />
      </g>);
    case 'training':
      return (<g>
        <rect width="340" height="740" fill="url(#sky-e)" />
        <Pitch c1="#2a8a3d" c2="#1f742f" />
        {[[70, 470], [140, 540], [210, 470], [280, 540]].map(([x, y], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            <ellipse cy="26" rx="26" ry="8" fill="#000" opacity=".3" />
            <polygon points="0,-34 -20,24 20,24" fill="#ff7a2a" /><rect x="-12" y="-4" width="24" height="8" fill="#fff" />
          </g>
        ))}
        <path d="M60 640 Q120 600 80 520 T180 470 T300 540" stroke="#ffe27a" strokeWidth="5" strokeDasharray="12 10" fill="none" />
        <Ball x={60} y={650} r={28} />
        <g transform="translate(170 230)" fill="none" stroke="#fff" strokeWidth="5" opacity=".85">
          <circle r="70" /><circle r="42" /><circle r="12" fill="#fff" />
        </g>
      </g>);
    case 'situations':
      return (<g>
        <rect width="340" height="740" fill="#0b2a1b" />
        <rect x="24" y="170" width="292" height="420" fill="#1b7a42" stroke="#fff" strokeWidth="3" opacity=".95" />
        <path d="M24 380 H316" stroke="#fff" strokeWidth="3" /><circle cx="170" cy="380" r="46" fill="none" stroke="#fff" strokeWidth="3" />
        <rect x="100" y="170" width="140" height="60" fill="none" stroke="#fff" strokeWidth="3" /><rect x="100" y="530" width="140" height="60" fill="none" stroke="#fff" strokeWidth="3" />
        {[[90, 470], [170, 440], [250, 480], [130, 300], [220, 280]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="14" fill={i < 3 ? '#2f6bf0' : '#ff3b4d'} stroke="#fff" strokeWidth="3" />)}
        <path d="M90 470 L150 380 L210 290" stroke="#ffe27a" strokeWidth="5" markerEnd="url(#arr)" fill="none" strokeDasharray="10 8" />
        <path d="M250 480 Q270 400 232 300" stroke="#fff" strokeWidth="4" fill="none" strokeDasharray="6 8" />
        <Ball x={210} y={270} r={16} />
      </g>);
    default: // stadium
      return (<g>
        <rect width="340" height="740" fill="url(#sky-f)" />
        <ellipse cx="170" cy="480" rx="150" ry="100" fill="#22303f" />
        <ellipse cx="170" cy="470" rx="120" ry="72" fill="#1b8a3f" />
        <ellipse cx="170" cy="470" rx="120" ry="72" fill="none" stroke="#fff" strokeWidth="2" opacity=".6" />
        <path d="M20 470 Q20 360 170 345 Q320 360 320 470 L300 470 Q300 380 170 368 Q40 380 40 470Z" fill="#46586d" />
        <path d="M20 470 Q20 560 170 585 Q320 560 320 470 L300 470 Q300 545 170 562 Q40 545 40 470Z" fill="#5a6e86" />
        {[80, 130, 210, 260].map((x, i) => <g key={i}><rect x={x - 3} y="250" width="6" height="110" fill="#8a97a8" /><rect x={x - 14} y="232" width="28" height="20" fill="#ffe27a" /></g>)}
        <path d="M60 640 H280" stroke="#ffd33a" strokeWidth="8" strokeLinecap="round" />
        <path d="M80 670 H260" stroke="#ffd33a" strokeWidth="5" strokeLinecap="round" opacity=".6" />
      </g>);
  }
}

export function MinigameArt({ id, className = 'absolute inset-0 w-full h-full', fit = 'slice' }: { id: string; className?: string; fit?: 'slice' | 'meet' }) {
  return (
    <svg viewBox="0 0 340 740" preserveAspectRatio={`xMidYMid ${fit}`} className={className} aria-hidden>
      <defs>
        <linearGradient id="sky-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0a1a3d" /><stop offset="1" stopColor="#2f6bf0" /></linearGradient>
        <linearGradient id="sky-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3a1366" /><stop offset="1" stopColor="#ff7a2a" /></linearGradient>
        <linearGradient id="sky-c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5a0f2a" /><stop offset="1" stopColor="#ff3b4d" /></linearGradient>
        <linearGradient id="sky-d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1a2a6c" /><stop offset="1" stopColor="#6c3bd8" /></linearGradient>
        <linearGradient id="sky-e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#06384a" /><stop offset="1" stopColor="#19e08a" /></linearGradient>
        <linearGradient id="sky-f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0b1a3a" /><stop offset="1" stopColor="#ffb02a" /></linearGradient>
        <marker id="arr" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8Z" fill="#ffe27a" /></marker>
      </defs>
      <Scene id={id} />
    </svg>
  );
}
