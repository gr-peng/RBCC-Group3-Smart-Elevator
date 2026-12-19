import { useEffect, useRef } from 'react';
import { useGameStore } from '../store/useGameStore';
import type { GamePhase } from '../types/fleet';
import { soundEngine, type AmbientMode } from './soundEngine';

function phaseToAmbient(phase: GamePhase, paused: boolean): AmbientMode {
  if (paused || phase === 'debrief') return 'silent';
  if (phase === 'lobby' || phase === 'wait_next') return 'waiting';
  if (phase === 'pre_arrival') return 'approaching';
  if (phase === 'riding') return 'riding';
  return 'cabin_idle';
}

const BYPASS_WHOOSH_KINDS = new Set([
  'lobby_full_passby',
  'skip_full',
  'jev_skip',
  'skip_empty_lobby',
]);

/**
 * Reactively drives `soundEngine` from `useGameStore` across Desktop 3D, Phone Touch,
 * and Phone VR. Unlocks Web Audio on the first user gesture and silences ambient audio
 * cleanly when unmounting (e.g., when navigating to `/admin`).
 */
export function useElevatorAudio(): void {
  const phase = useGameStore((s) => s.phase);
  const currentFloor = useGameStore((s) => s.currentFloor);
  const paused = useGameStore((s) => s.paused);
  const activeBypassEvent = useGameStore((s) => s.activeBypassEvent);
  const spaceScore = useGameStore((s) => s.spaceScore);

  const prevPhaseRef = useRef<GamePhase>(phase);
  const prevFloorRef = useRef<number>(currentFloor);
  const prevBypassKeyRef = useRef<string | null>(null);

  // Unlock Web Audio on first user interaction anywhere in the page
  useEffect(() => {
    const unlock = () => soundEngine.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
      soundEngine.setAmbient('silent');
    };
  }, []);

  // Continuous ambient bed selection
  useEffect(() => {
    soundEngine.setAmbient(phaseToAmbient(phase, paused));
  }, [phase, paused]);

  // Phase-transition one-shot SFX
  useEffect(() => {
    const prevPhase = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    if (prevPhase === phase) return;

    if (prevPhase === 'pre_arrival' && phase === 'doors_open') {
      soundEngine.playLiftDingDing();
    } else if (prevPhase === 'riding' && (phase === 'doors_open' || phase === 'mid_ride_shift')) {
      soundEngine.playArrivalChime();
    } else if (
      (prevPhase === 'doors_open' || prevPhase === 'boarding' || prevPhase === 'mid_ride_shift') &&
      phase === 'riding'
    ) {
      soundEngine.playDoorSlide(false);
    } else if (prevPhase !== 'wait_next' && phase === 'wait_next') {
      soundEngine.playPassByWhoosh();
    } else if (prevPhase !== 'debrief' && phase === 'debrief') {
      soundEngine.playDebriefChime(spaceScore >= 75);
    } else if (prevPhase === 'debrief' && phase === 'lobby') {
      soundEngine.onNewCycle();
    }
  }, [phase, spaceScore]);

  // Floor-passing blip during descent
  useEffect(() => {
    const prevFloor = prevFloorRef.current;
    prevFloorRef.current = currentFloor;
    if (phase === 'riding' && currentFloor !== prevFloor) {
      soundEngine.playFloorPassTick(currentFloor);
    }
  }, [currentFloor, phase]);

  // Full-car bypass / skip whoosh
  useEffect(() => {
    const key = activeBypassEvent ? `${activeBypassEvent.floor}:${activeBypassEvent.kind}` : null;
    if (!key) {
      prevBypassKeyRef.current = null;
      return;
    }
    if (key === prevBypassKeyRef.current) return;
    prevBypassKeyRef.current = key;
    if (BYPASS_WHOOSH_KINDS.has(activeBypassEvent!.kind)) {
      soundEngine.playPassByWhoosh();
    }
  }, [activeBypassEvent]);
}
