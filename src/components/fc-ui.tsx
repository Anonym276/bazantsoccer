'use client';

/**
 * FC design system (EA SPORTS FC Mobile styl) — sdílené stavební kameny pro obrazovky.
 * Čistě prezentační; styly jsou v src/app/globals.css (třídy .fc-*).
 */
import * as React from 'react';
import { motion } from 'motion/react';
import { ChevronLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { hapticLight } from '@/lib/haptics';

/** Pozadí obrazovky (tmavé + neonové pruhy). Vložit jako první dítě relativního kontejneru. */
export function FcBackground() {
  return <div className="fc-bg" aria-hidden />;
}

type FcButtonProps = Omit<React.ComponentProps<typeof motion.button>, 'ref'> & {
  variant?: 'primary' | 'ghost' | 'gold';
  shine?: boolean;
};

export const FcButton = React.forwardRef<HTMLButtonElement, FcButtonProps>(function FcButton(
  { variant = 'primary', shine, className, onClick, children, ...props },
  ref
) {
  return (
    <motion.button
      ref={ref}
      whileTap={{ scale: 0.96 }}
      className={cn(
        'fc-btn',
        variant === 'primary' && 'fc-btn-primary',
        variant === 'ghost' && 'fc-btn-ghost',
        variant === 'gold' && 'fc-btn-gold',
        shine && 'fc-shine overflow-hidden',
        className
      )}
      onClick={(e) => {
        hapticLight();
        onClick?.(e);
      }}
      {...props}
    >
      {children}
    </motion.button>
  );
});

export function FcPanel({
  className,
  accent,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { accent?: boolean }) {
  return (
    <div className={cn('fc-panel', accent && 'fc-panel-accent', className)} {...props}>
      {children}
    </div>
  );
}

/** Hlavička obrazovky: zpět + velký kurzívní nadpis + volitelný pravý slot. */
export function FcScreenHeader({
  title,
  subtitle,
  onBack,
  right,
  backTutorialId = 'back-button',
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
  backTutorialId?: string;
}) {
  return (
    <header
      className="relative flex items-center justify-between flex-shrink-0 px-6 pb-3 bg-gradient-to-b from-black/80 to-transparent"
      style={{
        paddingTop: 'calc(0.9rem + env(safe-area-inset-top))',
        paddingLeft: 'calc(1.5rem + env(safe-area-inset-left))',
        paddingRight: 'calc(1.5rem + env(safe-area-inset-right))',
      }}
    >
      <div className="flex items-center gap-4 min-w-0">
        {onBack && (
          <motion.button
            whileTap={{ scale: 0.92 }}
            data-tutorial-id={backTutorialId}
            onClick={() => { hapticLight(); onBack(); }}
            className="flex items-center justify-center w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white transition-colors"
            aria-label="Zpět"
          >
            <ChevronLeft className="w-7 h-7" />
          </motion.button>
        )}
        <div className="min-w-0">
          {subtitle && <div className="text-[0.8rem] font-bold tracking-[0.25em] uppercase text-[#00ff85]">{subtitle}</div>}
          <h2 className="fc-head text-3xl leading-none text-white truncate">{title}</h2>
        </div>
      </div>
      <div className="flex items-center gap-3">{right}</div>
    </header>
  );
}

/** Statistická dlaždice (číslo + popisek). */
export function FcStat({ label, value, accent }: { label: string; value: React.ReactNode; accent?: string }) {
  return (
    <div className="fc-panel px-4 py-3 text-center">
      <div className="fc-title text-3xl leading-none" style={{ color: accent || '#fff' }}>{value}</div>
      <div className="mt-1 text-[0.7rem] font-bold tracking-[0.18em] uppercase text-white/50">{label}</div>
    </div>
  );
}

/** Záložky (tabs) ve stylu FC — aktivní zelený rovnoběžník. */
export function FcTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { key: T; label: React.ReactNode; disabled?: boolean }[];
  value: T;
  onChange: (k: T) => void;
}) {
  return (
    <div className="flex gap-2">
      {tabs.map((tb) => (
        <button
          key={tb.key}
          disabled={tb.disabled}
          onClick={() => { if (!tb.disabled) { hapticLight(); onChange(tb.key); } }}
          className={cn(
            'fc-head flex-1 py-2.5 text-sm rounded-md border transition-all',
            value === tb.key ? 'bg-[#19d9d0]/20 border-[#19d9d0] text-white shadow-[0_0_14px_rgba(25,217,208,0.35)]' : 'bg-white/[0.05] border-white/10 text-white/55 hover:bg-white/10',
            tb.disabled && 'opacity-30 cursor-not-allowed'
          )}
        >
          {tb.label}
        </button>
      ))}
    </div>
  );
}

/** Profesionální vektorová ikona (game-icons.net, CC BY 3.0) — barva přes currentColor. */
import { FC_ICON_PATHS, type FcIconName } from '@/lib/fc-icons';
export function FcIcon({ name, className, style }: { name: FcIconName; className?: string; style?: React.CSSProperties }) {
  return <svg viewBox="0 0 512 512" fill="currentColor" className={className} style={style} aria-hidden dangerouslySetInnerHTML={{ __html: FC_ICON_PATHS[name] }} />;
}

/** Štítek OVR přesně ve stylu FC Mobile: červený štít s hranatou hlavou a zkosením, světlý lem, zlaté postranní „křídla“ a V na spodku. Barva podle OVR. */
export function tierOf(ovr: number) {
  if (ovr >= 23) return { key: 'diamond', a: '#b58cff', b: '#6a35d0', c: '#3a1590', lit: '#d9c4ff', g1: '#e8f6ff', g2: '#8fb4d9', g3: '#4f7396' };
  if (ovr >= 20) return { key: 'red', a: '#e2565a', b: '#c0272f', c: '#8f1620', lit: '#ff8d85', g1: '#fff0a8', g2: '#d9b84a', g3: '#8a6a14' };
  if (ovr >= 14) return { key: 'gold', a: '#f6cf55', b: '#d29a14', c: '#8f6208', lit: '#fff0a0', g1: '#fff6c8', g2: '#e0bd55', g3: '#8f6a1a' };
  if (ovr >= 8) return { key: 'silver', a: '#d9e1ea', b: '#9fadbd', c: '#5f6e82', lit: '#ffffff', g1: '#ffffff', g2: '#b9c4d1', g3: '#6d7a8b' };
  return { key: 'bronze', a: '#d99a62', b: '#a95f27', c: '#6a3510', lit: '#f6c79b', g1: '#ffe0bd', g2: '#c58a52', g3: '#7a4817' };
}
export function TierBadge({ ovr, className, label = true }: { ovr: number; className?: string; label?: boolean }) {
  const tr = tierOf(ovr);
  const id = `tb-${tr.key}`;
  const digits = String(ovr).length;
  return (
    <svg viewBox="0 0 100 104" className={className} aria-label={`OVR ${ovr}`}>
      <defs>
        <linearGradient id={id + 'g'} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={tr.g1} /><stop offset=".5" stopColor={tr.g2} /><stop offset="1" stopColor={tr.g3} /></linearGradient>
        <linearGradient id={id + 'f'} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={tr.a} /><stop offset=".6" stopColor={tr.b} /><stop offset="1" stopColor={tr.c} /></linearGradient>
        <linearGradient id={id + 'l'} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset=".5" stopColor="#f3d9d6" stopOpacity=".9" /><stop offset="1" stopColor="#fff" stopOpacity=".95" /></linearGradient>
      </defs>
      {/* zlatá křídla po stranách */}
      <path d="M6 26 L14 18 L14 66 L6 58 Z" fill={`url(#${id}g)`} />
      <path d="M94 26 L86 18 L86 66 L94 58 Z" fill={`url(#${id}g)`} />
      <path d="M10 36 L14 32 L14 62 L10 57 Z M90 36 L86 32 L86 62 L90 57 Z" fill="#000" opacity=".14" />
      {/* zlaté V dole */}
      <path d="M13 60 L50 97 L87 60 L87 70 L50 103 L13 70 Z" fill={`url(#${id}g)`} />
      <path d="M13 60 L50 97 L87 60" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1" />
      {/* světlý lem štítu */}
      <path d="M17 10 H83 V64 L50 92 L17 64 Z" fill={`url(#${id}l)`} />
      {/* červená výplň */}
      <path d="M22 15 H78 V61 L50 86 L22 61 Z" fill={`url(#${id}f)`} />
      <path d="M22 15 H26 V60 L22 61 Z M78 15 H74 V60 L78 61 Z" fill={tr.lit} opacity=".45" />
      {/* zkosení dole */}
      <path d="M22 55 L50 80 L78 55 V61 L50 86 L22 61 Z" fill={tr.lit} opacity=".38" />
      <path d="M22 61 L50 86 L78 61 L50 80 Z" fill="#000" opacity=".12" />
      {label && <text x="50" y="35" textAnchor="middle" fontFamily="Montserrat, 'Arial Black', Arial, sans-serif" fontWeight="600" fontSize="13" fill="#fff">OVR</text>}
      <text x="50" y={label ? 68 : 62} textAnchor="middle" fontFamily="Montserrat, 'Arial Black', Arial, sans-serif" fontWeight="800" fontSize={digits > 2 ? 33 : 42} letterSpacing="-1" fill="#fff">{ovr}</text>
    </svg>
  );
}

/** Realistický fotbalový míč (SVG s odleskem) – na PLAY dlaždici se točí a občas zableskne. */
export function RealBall({ className, style }: { className?: string; style?: React.CSSProperties }) {
  const pent = (cx: number, cy: number, r: number, rot: number) =>
    Array.from({ length: 5 }).map((_, i) => { const t = ((i * 72 + rot) * Math.PI) / 180; return `${(cx + r * Math.sin(t)).toFixed(1)},${(cy - r * Math.cos(t)).toFixed(1)}`; }).join(' ');
  return (
    <svg viewBox="0 0 100 100" className={className} style={style} aria-hidden>
      <defs>
        <radialGradient id="rb-s" cx=".35" cy=".3" r=".85"><stop offset="0" stopColor="#fff" /><stop offset=".55" stopColor="#e4e8ee" /><stop offset="1" stopColor="#8d96a3" /></radialGradient>
        <radialGradient id="rb-h" cx=".3" cy=".25" r=".3"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        <clipPath id="rb-c"><circle cx="50" cy="50" r="46" /></clipPath>
      </defs>
      <circle cx="52" cy="56" r="46" fill="#000" opacity=".25" />
      <circle cx="50" cy="50" r="46" fill="url(#rb-s)" />
      <g clipPath="url(#rb-c)" fill="#14181f" stroke="#14181f" strokeWidth="1.2" strokeLinejoin="round">
        <polygon points={pent(50, 50, 13, 0)} />
        <polygon points={pent(50, 4, 12, 36)} /><polygon points={pent(96, 38, 12, 72)} /><polygon points={pent(78, 94, 12, 0)} />
        <polygon points={pent(22, 94, 12, 0)} /><polygon points={pent(4, 38, 12, 72)} />
        <g fill="none" strokeWidth="1.1" opacity=".75">
          <path d="M50 37 L50 16 M61 44 L84 38 M57 62 L70 84 M43 62 L30 84 M39 44 L16 38" />
        </g>
      </g>
      <circle cx="50" cy="50" r="46" fill="none" stroke="#000" strokeOpacity=".25" strokeWidth="1.5" />
      <circle cx="50" cy="50" r="46" fill="url(#rb-h)" />
    </svg>
  );
}
