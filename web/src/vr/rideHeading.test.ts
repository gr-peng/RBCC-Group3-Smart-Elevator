import { describe, expect, it } from 'vitest';
import { doorFacingYaw, LIFT_CLASS_LIST } from '../engine/liftSpecs';
import { useGameStore } from '../store/useGameStore';

describe('Ride spawn heading', () => {
  it('looks at the door center from either side of every lift', () => {
    for (const spec of LIFT_CLASS_LIST) {
      const center = (spec.door_x_min_cm + spec.door_x_max_cm) / 2;
      expect(doorFacingYaw(spec, center, -105)).toBe(0);
      expect(doorFacingYaw(spec, center, 40)).toBeCloseTo(Math.PI);
      for (const x of [center - 25, center + 25]) {
        for (const y of [-105, 40]) {
          const yaw = doorFacingYaw(spec, x, y);
          const distance = Math.hypot(center - x, y);
          expect(x - distance * Math.sin(yaw)).toBeCloseTo(center);
          expect(y + distance * Math.cos(yaw)).toBeCloseTo(0);
        }
      }
    }
  });

  it('resets the view for an off-center cabin spawn, replay and return to the lobby', async () => {
    const game = useGameStore.getState;
    const run = game().runNumber;
    for (const id of ['two_way_exchange', 'two_way_exchange', 'vienna_door_hog'] as const) {
      game().rotatePlayerLook(1.5, -0.3);
      await game().startNewRun({ scenarioId:id, liftType:'large' });
      const s = game();
      expect(s.playerInCabin).toBe(id === 'two_way_exchange');
      const d = Math.hypot(105 - s.playerXcm, s.playerYcm);
      expect(s.playerXcm - d * Math.sin(s.playerYawRad)).toBeCloseTo(105);
      expect(s.playerYcm + d * Math.cos(s.playerYawRad)).toBeCloseTo(0);
    }
    expect(game().runNumber).toBe(run+3);
  });
});
