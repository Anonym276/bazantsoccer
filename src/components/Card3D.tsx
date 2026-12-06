"use client";

import React, { useState, useRef } from 'react';
import Image from 'next/image';
import { cn } from '@/lib/utils';
import type { Card as CardType } from '@/lib/definitions';
import FcCard from '@/components/fc-card';

interface Card3DProps {
  card: CardType | null;
  className?: string;
  owned?: boolean;
  children?: React.ReactNode;
  onClick?: () => void;
  interactive?: boolean;
  improvedStats?: { attack?: number; defense?: number; score?: number };
}

const Card3D = ({ card, owned = true, className, children, onClick, interactive = false, improvedStats }: Card3DProps) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [rotation, setRotation] = useState({ x: 0, y: 0 });
  const startPos = useRef({ x: 0, y: 0 });
  const startRotation = useRef({ x: 0, y: 0 });

  const handleInteractionStart = (clientX: number, clientY: number) => {
    if (!interactive || !card) return;
    setIsDragging(true);
    startPos.current = { x: clientX, y: clientY };
    startRotation.current = rotation;
    if (cardRef.current) {
        cardRef.current.style.transition = 'none';
    }
  };

  const handleInteractionMove = (clientX: number, clientY: number) => {
    if (!interactive || !isDragging || !card) return;
    const deltaX = clientX - startPos.current.x;
    const deltaY = clientY - startPos.current.y;
    
    const newRotationY = startRotation.current.y + deltaX * 0.5;
    const newRotationX = startRotation.current.x - deltaY * 0.5;

    setRotation({ x: newRotationX, y: newRotationY });
  };
  
  const handleInteractionEnd = () => {
    if (!interactive) return;
    setIsDragging(false);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    handleInteractionStart(e.clientX, e.clientY);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    handleInteractionMove(e.clientX, e.clientY);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
        handleInteractionStart(e.touches[0].clientX, e.touches[0].clientY);
    }
  };
  
  const handleTouchMove = (e: React.TouchEvent) => {
      if (e.touches.length === 1) {
          handleInteractionMove(e.touches[0].clientX, e.touches[0].clientY);
      }
  };

  const onDragStart = (e: React.DragEvent) => e.preventDefault();
  
  const effectiveRotation = interactive ? rotation : { x: 0, y: 0 };
  const isNewDesign = !!(card && (card.templateId || card.stats));
  const hasImprovements = improvedStats && ((improvedStats.attack || 0) > 0 || (improvedStats.defense || 0) > 0 || (improvedStats.score || 0) > 0);

  return (
    <div 
      className={cn("w-full", isNewDesign ? "aspect-[200/260]" : "aspect-[2/3]", interactive && "[transform-style:preserve-3d]", className)} 
      style={interactive ? { perspective: '1000px' } : {}}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleInteractionEnd}
      onMouseLeave={handleInteractionEnd}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleInteractionEnd}
      onTouchCancel={handleInteractionEnd}
      onClick={onClick}
      onDragStart={onDragStart}
    >
      <div
        ref={cardRef}
        className={cn(
          'relative h-full w-full rounded-lg shadow-lg',
          interactive && '[transform-style:preserve-3d] transition-transform duration-300',
          !owned && !isNewDesign && 'grayscale opacity-60'
        )}
        style={interactive ? {
            transform: `rotateX(${effectiveRotation.x}deg) rotateY(${effectiveRotation.y}deg)`,
        } : {}}
      >
        {/* Front Side */}
        <div className={cn("absolute h-full w-full", isNewDesign ? "" : "overflow-hidden rounded-lg border-4 border-primary/50 bg-zinc-800", interactive && "[backface-visibility:hidden]")}>
          {card && isNewDesign ? (
            <FcCard card={card} variant="mini" owned={owned} className="absolute inset-0 h-full w-full" />
          ) : card ? (
            <>
              {hasImprovements && (
                <div className="absolute top-1 right-1 z-30 flex gap-1">
                  {(improvedStats?.score || 0) > 0 && <span className="bg-green-500 text-white text-[8px] font-bold px-1 py-0.5 rounded shadow-sm opacity-90">+{(improvedStats?.score || 0)} OVR</span>}
                  {(improvedStats?.attack || 0) > 0 && <span className="bg-blue-500 text-white text-[8px] font-bold px-1 py-0.5 rounded shadow-sm opacity-90">+{(improvedStats?.attack || 0)} ATK</span>}
                  {(improvedStats?.defense || 0) > 0 && <span className="bg-yellow-500 text-black text-[8px] font-bold px-1 py-0.5 rounded shadow-sm opacity-90">+{(improvedStats?.defense || 0)} DEF</span>}
                </div>
              )}
              <Image 
                src={card.imageUrl} 
                alt={card.id} 
                fill
                className="object-contain"
                draggable="false"
                referrerPolicy="no-referrer"
                sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                unoptimized={card.imageUrl.startsWith('data:')}
                priority={interactive}
              />
            </>
          ) : (
             <div className="w-full h-full bg-muted border-4 border-dashed rounded-lg flex items-center justify-center">
                <div className="w-2 h-2 bg-white/20 rounded-full animate-pulse"></div>
             </div>
          )}
          {children}
        </div>
        
        {/* Back Side (only rendered for interactive cards) */}
        {interactive && (
          <div className="absolute h-full w-full overflow-hidden rounded-lg bg-zinc-900 [transform:rotateY(180deg)] [backface-visibility:hidden] flex items-center justify-center border-4 border-primary/20">
             <Image src="/logo.png" alt="Bažant Soccer Logo" fill className="object-contain p-4 opacity-80" unoptimized />
          </div>
        )}
      </div>
    </div>
  );
};

export default Card3D;
