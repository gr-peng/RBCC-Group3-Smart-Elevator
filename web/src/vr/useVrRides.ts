import { useCallback, useEffect, useRef, useState } from 'react';
import { SCENARIO_CATALOG } from '../engine/scenarioGenerator';
import { useGameStore } from '../store/useGameStore';
import { RideSelection, type RideView, type Side, wrapRide } from './rideSelection';

export const rides = SCENARIO_CATALOG;
const blank: RideView = {held:null,progress:0,choice:null,seconds:0};

export function useVrRides(enabled: boolean, settings: boolean) {
  const id = useGameStore(s => s.scenario.id);
  const restarting = useGameStore(s => s.restartPending);
  const index = Math.max(0, rides.findIndex(ride => ride.id === id));
  const control = useRef<RideSelection>();
  const last = useRef(0);
  const gazeAfter = useRef(0);
  const confirmAfter = useRef(0);
  const [view, setView] = useState(blank);
  const refresh = useCallback(() => {
    const c = control.current;
    if (!c) return;
    const now = performance.now();
    const game = useGameStore.getState();
    if (game.phase === 'debrief') c.finish();
    const suspended = document.hidden || settings || game.paused || game.restartPending;
    if (suspended) c.cancelHold();
    const v = c.tick(suspended ? 0 : now - last.current);
    last.current = now;
    setView(old => old.progress === v.progress && old.choice === v.choice &&
      old.held === v.held && old.seconds === v.seconds ? old : v);
  }, [settings]);

  useEffect(() => {
    setView(blank);
    gazeAfter.current = confirmAfter.current = 0;
    if (!enabled || restarting) return;
    last.current = performance.now();
    control.current = new RideSelection(index, rides.length, destination => {
      const ride = rides[destination];
      const s = useGameStore.getState();
      if (!s.restartPending) void s.startNewRun({
        scenarioId:ride.id, liftType:ride.defaultLiftType, preferMission:true,
      });
    });
    return () => { control.current = undefined; };
  }, [enabled, index, restarting]);

  useEffect(() => {
    if (!enabled) return;
    const cancel = () => {
      last.current = performance.now();
      control.current?.cancelHold();
      refresh();
    };
    cancel();
    const timer = window.setInterval(refresh, 80);
    document.addEventListener('visibilitychange',cancel);
    window.addEventListener('blur',cancel);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',cancel);
      window.removeEventListener('blur',cancel);
    };
  },[enabled,refresh]);

  // Guard the handoff in both directions, including a fast flick between two frames.
  const gazeBlocked = useCallback(() => Boolean(control.current?.busy) || performance.now() < gazeAfter.current, []);
  const gazeTriggered = useCallback(() => { confirmAfter.current = performance.now() + 350; }, []);
  const perform = useCallback(() => {
    if (performance.now() >= confirmAfter.current) useGameStore.getState().performNextAction();
  }, []);

  const confirm = useCallback(() => {
    const c = control.current;
    const game = useGameStore.getState();
    if (game.restartPending || settings) return;
    gazeAfter.current = performance.now() + 350;
    if (!c) return perform();
    refresh();
    c.confirm(perform);
  },[refresh,settings,perform]);

  const side = useCallback((dir: Side | 0) => {
    if (settings || document.hidden) return;
    gazeAfter.current = performance.now() + 350;
    refresh();
    control.current?.side(dir, perform);
    refresh();
  },[refresh,settings,perform]);

  const choosing = useCallback(() => Boolean(control.current?.selecting),[]);
  return {index, nextIndex:wrapRide(index + 1,rides.length), view, side, confirm, choosing, gazeBlocked, gazeTriggered};
}
