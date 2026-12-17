import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useGameStore } from '../store/useGameStore';

interface SpotConfirmFlashProps {
  variant?: 'full' | 'compact';
}

/**
 * The success beat: when the player lands in YOUR SPOT (or their new mid-ride ring),
 * a yellow ring blooms and a short confirmation appears. Sound comes from soundEngine.
 */
export const SpotConfirmFlash: React.FC<SpotConfirmFlashProps> = ({ variant = 'full' }) => {
  const nonce = useGameStore((s) => s.spotConfirmNonce);
  const phase = useGameStore((s) => s.phase);
  const firstNonce = useRef(nonce);
  const [shown, setShown] = useState<number | null>(null);

  useEffect(() => {
    if (nonce === firstNonce.current) return;
    setShown(nonce);
    const t = window.setTimeout(() => setShown(null), 1700);
    return () => window.clearTimeout(t);
  }, [nonce]);

  if (shown === null) return null;
  const text = phase === 'mid_ride_shift' || phase === 'riding' ? 'Nice. You made room' : "You're in your spot";

  if (variant === 'compact') {
    return (
      <div key={shown} className="sm-anim-confirm flex items-center gap-1.5 border border-ink bg-signal px-2.5 py-1 text-[12px] font-bold text-ink">
        <Check className="h-3.5 w-3.5" strokeWidth={3} />
        {text}
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[58%] z-30 flex justify-center" role="status" aria-live="polite">
      <div key={shown} className="relative flex flex-col items-center">
        <span
          className="sm-anim-ring absolute h-24 w-24 rounded-full border-[3px] border-signal"
          style={{ top: '50%', left: '50%', marginTop: -48, marginLeft: -48 }}
        />
        <div className="sm-anim-confirm relative flex items-center gap-2 border border-ink bg-signal px-4 py-2 text-base font-bold text-ink">
          <Check className="h-4 w-4" strokeWidth={3} />
          {text}
        </div>
      </div>
    </div>
  );
};
