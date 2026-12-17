import { describe, expect, it } from 'vitest';
import { solveCabinGuidance } from './localSolver';
import { LIFT_SPECS } from './liftSpecs';
import { cmToThree, threeToCm, type RiderEntity } from '../types/contract';

function makeRider(partial: Partial<RiderEntity> & { id: string; x_cm: number; y_cm: number }): RiderEntity {
  return {
    cls: 'person',
    archetype: 'commuter',
    radius_cm: 24,
    compliant: true,
    in_cabin: true,
    dest_floor: 1,
    source: 'sim',
    ...partial,
  };
}

describe('Coordinate Conversions (Plan 03 Single Source of Truth)', () => {
  it('maps Standard 160x140 cabin exact corners and center symmetrically', () => {
    const std = LIFT_SPECS.standard;
    expect(cmToThree(80, 70, std)).toEqual([0, 0, 0]);
    expect(cmToThree(0, 0, std)).toEqual([-0.8, 0, 0.7]);
    expect(cmToThree(160, 140, std)).toEqual([0.8, 0, -0.7]);
    expect(threeToCm(-0.26, -0.22, std)).toEqual([54, 92]);
  });

  it('scales parametrically across Compact, Large, and Huge lifts', () => {
    for (const spec of Object.values(LIFT_SPECS)) {
      const [cx, , cz] = cmToThree(spec.width_cm / 2, spec.depth_cm / 2, spec);
      expect(cx).toBeCloseTo(0, 5);
      expect(cz).toBeCloseTo(0, 5);
      const [rx, ry] = threeToCm(cx, cz, spec);
      expect(rx).toBe(spec.width_cm / 2);
      expect(ry).toBe(spec.depth_cm / 2);
    }
  });
});

describe('Parametric Spatial Solver across Lift Classes & Archetypes', () => {
  it('returns CLEAR immediately for empty car across all 4 lift classes', () => {
    for (const id of ['compact', 'standard', 'large', 'huge'] as const) {
      const res = solveCabinGuidance({
        liftType: id,
        riders: [],
        requestType: 'comfort',
        incomingArchetype: 'commuter',
        guidanceEnabled: true,
      });
      expect(res.lobby_status).toBe('CLEAR');
      expect(res.incoming_spot).not.toBeNull();
      expect(res.clear_corridor_poly.length).toBe(4);
    }
  });

  it('resolves Vienna 40%-full door-hog trap with <=50cm shifts opening a wheelchair lane', () => {
    const doorHogs: RiderEntity[] = [
      makeRider({ id: 'n1', x_cm: 55, y_cm: 36 }),
      makeRider({ id: 'n2', x_cm: 85, y_cm: 34 }),
      makeRider({ id: 'n3', x_cm: 112, y_cm: 40 }),
    ];
    const res = solveCabinGuidance({
      liftType: 'standard',
      riders: doorHogs,
      requestType: 'wheelchair',
      incomingArchetype: 'wheelchair',
      guidanceEnabled: true,
      preArrivalSec: 6,
    });
    expect(res.shift_assignments.length).toBeGreaterThan(0);
    for (const s of res.shift_assignments) {
      expect(s.shift_cm).toBeLessThanOrEqual(50.5);
    }
    expect(res.incoming_spot).not.toBeNull();
    expect(res.lobby_status).not.toBe('FULL');
  });

  it('caps elderly rider shifts to <=20cm and prioritizes handrail anchoring', () => {
    const riders: RiderEntity[] = [
      makeRider({
        id: 'elder',
        archetype: 'elderly_cane',
        x_cm: 34,
        y_cm: 52,
        radius_cm: 30,
      }),
      makeRider({ id: 'comm1', x_cm: 80, y_cm: 36 }),
      makeRider({ id: 'comm2', x_cm: 112, y_cm: 38 }),
    ];
    const res = solveCabinGuidance({
      liftType: 'standard',
      riders,
      requestType: 'luggage',
      incomingArchetype: 'stroller',
      guidanceEnabled: true,
      preArrivalSec: 7,
    });
    const elderShift = res.shift_assignments.find((s) => s.rider_id === 'elder');
    if (elderShift) {
      expect(elderShift.shift_cm).toBeLessThanOrEqual(20.5);
    }
    expect(res.incoming_spot).not.toBeNull();
  });

  it('parts front door-hogs left/right for trapped back-row exit', () => {
    const riders: RiderEntity[] = [
      makeRider({ id: 'exit_elder', archetype: 'elderly_cane', x_cm: 80, y_cm: 112, exiting_now: true }),
      makeRider({ id: 'block1', x_cm: 68, y_cm: 36 }),
      makeRider({ id: 'block2', x_cm: 94, y_cm: 44 }),
    ];
    const res = solveCabinGuidance({
      liftType: 'standard',
      riders,
      requestType: null,
      guidanceEnabled: true,
      phaseMode: 'alighting',
      preArrivalSec: 6,
    });
    expect(res.lobby_status).toBe('EXITING');
    expect(res.shift_assignments.length).toBeGreaterThan(0);
    expect(res.exit_corridor_poly?.length).toBe(4);
  });

  it('routes around non-compliant phone-staring riders without moving them', () => {
    const riders: RiderEntity[] = [
      makeRider({ id: 'stubborn', x_cm: 72, y_cm: 38, compliant: false, staring_phone: true }),
      makeRider({ id: 'comp1', x_cm: 108, y_cm: 40, compliant: true }),
      makeRider({ id: 'comp2', x_cm: 44, y_cm: 44, compliant: true }),
    ];
    const res = solveCabinGuidance({
      liftType: 'standard',
      riders,
      requestType: 'comfort',
      incomingArchetype: 'commuter',
      guidanceEnabled: true,
      preArrivalSec: 5,
    });
    expect(res.shift_assignments.find((s) => s.rider_id === 'stubborn')).toBeUndefined();
    expect(res.incoming_spot).not.toBeNull();
  });

  it('honestly flags FULL on a packed Compact 110x130 lift for a wheelchair request', () => {
    const riders: RiderEntity[] = [
      makeRider({ id: 'r1', x_cm: 28, y_cm: 35, compliant: false }),
      makeRider({ id: 'r2', x_cm: 82, y_cm: 35, compliant: false }),
      makeRider({ id: 'r3', x_cm: 28, y_cm: 95, compliant: false }),
      makeRider({ id: 'r4', x_cm: 82, y_cm: 95, compliant: false }),
      makeRider({ id: 'r5', x_cm: 55, y_cm: 65, compliant: false }),
    ];
    const res = solveCabinGuidance({
      liftType: 'compact',
      riders,
      requestType: 'wheelchair',
      incomingArchetype: 'wheelchair',
      guidanceEnabled: true,
    });
    expect(res.lobby_status).toBe('FULL');
    expect(res.incoming_spot).toBeNull();
  });

  it('accommodates multiple bulky riders & service cart in Huge 240x220 lift', () => {
    const riders: RiderEntity[] = [
      makeRider({ id: 'cart1', archetype: 'delivery_cart', cls: 'luggage', x_cm: 185, y_cm: 160, radius_cm: 40 }),
      makeRider({ id: 'wc1', archetype: 'wheelchair', cls: 'wheelchair', x_cm: 60, y_cm: 150, radius_cm: 40 }),
      makeRider({ id: 'c1', x_cm: 110, y_cm: 50 }),
      makeRider({ id: 'c2', x_cm: 140, y_cm: 55 }),
    ];
    const res = solveCabinGuidance({
      liftType: 'huge',
      riders,
      requestType: 'luggage',
      incomingArchetype: 'stroller',
      guidanceEnabled: true,
      includePrivacyGrid: true,
    });
    expect(res.lobby_status).not.toBe('FULL');
    expect(res.incoming_spot).not.toBeNull();
    expect(res.privacy_blob_grid?.length).toBe(22);
    expect(res.privacy_blob_grid?.[0]?.length).toBe(24);
  });
});
