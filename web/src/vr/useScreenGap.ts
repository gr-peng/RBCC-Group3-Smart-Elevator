import { useEffect, useState } from 'react';
import type { GapCommand } from '../types/fleet';
import { clampGap, DEFAULT_GAP, GAP_STEP, readGap, type ScreenFit } from './screenFit';

export function useScreenGap(fit: ScreenFit) {
  const [gaps, setGaps] = useState(() => {
    const values = {
      '17': readGap('sm.vr.sep.17'),
      '14pm': readGap('sm.vr.sep.14pm'),
      standard: readGap('sm.vr.sep.standard'),
    };
    // The old unscoped value belongs only to the profile active during migration.
    values[fit] ??= readGap('sm.vr.sep');
    return values;
  });
  const value = gaps[fit];
  useEffect(() => {
    if (value === undefined) return;
    try {
      localStorage.setItem('sm.vr.sep.' + fit, String(value));
      localStorage.removeItem('sm.vr.sep');
    } catch { /* Keep the session value if storage is blocked. */ }
  }, [fit, value]);

  function onCommand(action: GapCommand) {
    if (action.fit !== fit) return;
    setGaps(prev => {
      if (action.kind === 'restore_vr_gap') {
        if (prev[fit] !== undefined || !Number.isFinite(action.pct)) return prev;
        return {...prev, [fit]: clampGap(action.pct)};
      }
      if (action.direction !== 1 && action.direction !== -1) return prev;
      return {...prev, [fit]: clampGap((prev[fit] ?? DEFAULT_GAP) + action.direction * GAP_STEP)};
    });
  }

  return {
    status: {fit, pct: value ?? DEFAULT_GAP, configured: value !== undefined},
    set: (pct: number) => setGaps(prev => ({...prev, [fit]: clampGap(pct)})),
    onCommand,
  };
}
