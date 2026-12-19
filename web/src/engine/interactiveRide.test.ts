import { afterEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from './soundEngine';
import { useGameStore } from '../store/useGameStore';
import { InteractiveRide } from './interactiveRide';
import { SCENARIO_CATALOG } from './scenarioGenerator';

function advance(seconds: number) {
  for (let i=0; i<Math.ceil(seconds*20); i++) useGameStore.getState().tickSimulation(.05);
}

describe('player-paced rides', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('inserts two rides between the original opening and Clear Standby', () => {
    expect(SCENARIO_CATALOG.slice(0,4).map(s => s.id)).toEqual([
      'vienna_door_hog', 'step_out_back', 'fragile_delivery', 's1_no_intervention',
    ]);
  });
  for (const scenarioId of ['step_out_back','fragile_delivery'] as const) {
    it('completes '+scenarioId+' with mixed input and no idle assistance', async () => {
      const state = useGameStore.getState;
      const spots = vi.spyOn(soundEngine,'playSpotConfirm');
      const cues = vi.spyOn(soundEngine,'playSoftShiftCue');
      state().setAutoLoopEnabled(false);
      await state().startNewRun({scenarioId});
      expect(state().riders).toHaveLength(scenarioId === 'step_out_back' ? 7 : 6);
      expect(state().playerYawRad).toBe(0);
      state().performNextAction();
      advance(3);
      expect(state().task?.index).toBe(1);
      advance(11);
      expect(state().task?.index).toBe(1);
      expect(state().spaceScore).toBeLessThan(100);
      const seen = new Set<number>();
      for (let turn=0; turn<18 && state().phase !== 'debrief'; turn++) {
        const task = state().task!;
        seen.add(task.index);
        if (task.action === 'move' && task.index === 1) {
          for (let i=0;i<32;i++) state().movePlayer(0,5);
        } else if (task.action === 'move' && task.index % 2 === 0) {
          state().gazeMoveTo(...task.to!);
        } else if (task.action === 'press') {
          state().pressInteriorFloor(2);
          expect(state().task?.index).toBe(task.index);
          state().pressInteriorFloor(1);
        } else {
          state().performNextAction();
        }
        advance(6.2);
        expect(state().task!.index).toBeGreaterThan(task.index);
      }
      expect(state().phase).toBe('debrief');
      expect(spots).toHaveBeenCalledTimes(scenarioId === 'step_out_back' ? 5 : 3);
      expect(cues).toHaveBeenCalledTimes(scenarioId === 'step_out_back' ? 1 : 2);
      expect(state().currentFloor).toBe(1);
      expect(state().task?.bumps).toBe(0);
      expect(state().task?.turns).toBe(scenarioId === 'fragile_delivery' ? 3 : 0);
      expect(state().playerInCabin).toBe(scenarioId === 'step_out_back');
      expect(state().riders.some(r => r.archetype === (scenarioId === 'step_out_back' ? 'stroller' : 'luggage'))).toBe(true);
      expect(seen.size).toBeGreaterThan(6);
      await state().startNewRun({scenarioId:'s1_no_intervention'});
      expect(state().task).toBeNull();
      expect(state().phase).toBe('lobby');
    });
  }

  it('blocks contact, penalizes once and recovers from an off-centre walk', () => {
    const ride = new InteractiveRide('fragile_delivery');
    ride.call();
    for (let i=0;i<60;i++) ride.tick(.05);
    expect(ride.free([120,45])).toBe(false);
    ride.confirm();
    for (let i=0;i<12;i++) ride.tick(.05);
    expect(ride.free([120,45])).toBe(true);
    ride.walk(-60,0);
    ride.walk(0,110);
    ride.walk(0,110);
    expect(ride.view().score).toBe(95);
    expect(ride.xy).toEqual([60,-105]);
    ride.confirm();
    for (let i=0;i<90;i++) ride.tick(.05);
    expect(ride.stage?.action).toBe('press');
    expect(ride.xy).toEqual([120,61]);
  });

  it('leaves only the service aisle clear until the back rider exits', () => {
    const ride = new InteractiveRide('step_out_back');
    expect(ride.free([105,52])).toBe(true);
    expect(ride.free([40,132])).toBe(false);
    expect(ride.free([176,132])).toBe(false);
  });

  it('fits the delivery between the rows but cannot back into a passenger', () => {
    const ride = new InteractiveRide('fragile_delivery');
    ride.call();
    for (let i=0;i<60;i++) ride.tick(.05);
    ride.confirm();
    expect(ride.free([120,115],true)).toBe(true);
    expect(ride.free([120,150])).toBe(false);
    expect(ride.free([55,115],true)).toBe(true);
  });

  it('moves into the centre aisle before exiting with the model at F1', () => {
    for (const dt of [1/60, 1/30, .079]) {
      const ride = new InteractiveRide('fragile_delivery');
      ride.call();
      while (ride.index < 13) {
        const prev = ride.index;
        for (let i=0;i<10/dt && ride.index === prev;i++) {
          ride.confirm();
          ride.tick(dt);
        }
        expect(ride.index).toBeGreaterThan(prev);
      }
      for (let i=0;i<8/dt && ride.index === 13;i++) {
        ride.confirm();
        ride.tick(dt);
        if (ride.xy[1] < 115) expect(ride.xy[0]).toBe(120);
        expect(ride.free(ride.xy)).toBe(true);
      }
      expect(ride.stage?.action).toBe('done');
    }
  });
});
