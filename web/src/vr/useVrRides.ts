import { useEffect, useRef, useState } from 'react';
import { SCENARIO_CATALOG } from '../engine/scenarioGenerator';
import { useGameStore } from '../store/useGameStore';
import { ADVANCE_MS, nextRideIndex, RideCountdown } from './rideSelection';

export const rides = SCENARIO_CATALOG;

export function useVrRides(enabled: boolean, settings: boolean) {
  const id = useGameStore(s => s.scenario.id);
  const run = useGameStore(s => s.runNumber);
  const finished = useGameStore(s => s.phase === 'debrief');
  const index = Math.max(0, rides.findIndex(ride => ride.id === id));
  const nextIndex = nextRideIndex(index, rides.length);
  const suspended = useRef(settings);
  suspended.current = settings;
  const [seconds, setSeconds] = useState(ADVANCE_MS / 1000);
  useEffect(() => {
    setSeconds(ADVANCE_MS / 1000);
    if (!enabled || !finished) return;
    const clock = new RideCountdown();
    let last = performance.now();
    const resetTime = () => { last = performance.now(); };
    const timer = window.setInterval(() => {
      const s = useGameStore.getState();
      const now = performance.now();
      const elapsed = now - last;
      last = now;
      // An operator command takes precedence even if it arrives on the final tick.
      if (s.runNumber !== run || s.scenario.id !== id || s.phase !== 'debrief' ||
          s.restartPending || s.paused || suspended.current || document.hidden) return;
      setSeconds(clock.tick(elapsed, () => {
        const ride = rides[nextIndex];
        void s.startNewRun({scenarioId: ride.id, liftType: ride.defaultLiftType, preferMission: true});
      }));
    }, 100);
    document.addEventListener('visibilitychange', resetTime);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', resetTime);
    };
  }, [enabled, finished, id, run, nextIndex]);
  return {index, nextIndex, seconds};
}
