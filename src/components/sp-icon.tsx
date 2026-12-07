import React from "react";

/** Signing Points — ikona podepsané smlouvy (pero + štít). */
export function SpIcon({ className = "w-[3vh] h-[3vh]", color = "#19d9ff" }: { className?: string; color?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-label="Signing Points">
      <defs><linearGradient id="spg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7df3ff" /><stop offset="1" stopColor={color} /></linearGradient></defs>
      <path d="M16 1.5 29 6v10.5c0 7-5.2 12.2-13 14-7.8-1.8-13-7-13-14V6z" fill="url(#spg)" stroke="#fff" strokeOpacity=".8" strokeWidth="1.2" />
      <path d="M9 21.5c1.5-4 3-7.5 5-7.5 1.6 0 .6 3.4 2 3.4 1.2 0 1.6-2 3.2-2 .8 0 .9.8 1.8.8" fill="none" stroke="#06283a" strokeWidth="1.7" strokeLinecap="round" />
      <path d="m18.5 8.5 3 3-6.4 6.4-3.7.7.7-3.7z" fill="#06283a" />
    </svg>
  );
}
