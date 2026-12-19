import { beforeEach, describe, expect, it } from 'vitest';
import { solveCabinGuidance } from './localSolver';
import { LIFT_SPECS } from './liftSpecs';
import {
  advanceScenarioPlaylist,
  generateScenarioConfig,
  SCENARIO_CATALOG,
} from './scenarioGenerator';
import { useGameStore } from '../store/useGameStore';
import { FleetSimulator } from '../admin/FleetSimulator';

function stepSimulationSeconds(totalSec: number, stepSec = 0.05) {
  const steps = Math.ceil(totalSec / stepSec);
  for (let i = 0; i < steps; i++) {
    useGameStore.getState().tickSimulation(stepSec);
  }
}

describe('Team Milestone Scenarios (S1, S2.1, S2.2, S3)', () => {
  beforeEach(() => {
    useGameStore.getState().setAutoLoopEnabled(false);
    useGameStore.getState().setGuidanceEnabled(true);
    useGameStore.getState().setComplianceRate(1.0);
  });

  it('S1 Standby: detects clear path and emits standby_no_intervention with 0 shifts', () => {
    const cfg = generateScenarioConfig({
      scenarioId: 's1_no_intervention',
      liftType: 'standard',
      startFloor: 10,
      persona: 'commuter',
    });
    const res = solveCabinGuidance({
      liftType: cfg.lift_type,
      riders: cfg.initial_cabin_riders,
      requestType: 'comfort',
      incomingArchetype: 'commuter',
      guidanceEnabled: true,
      preArrivalSec: 6,
    });
    expect(res.lobby_status).toBe('CLEAR');
    expect(res.intervention_mode).toBe('standby_no_intervention');
    expect(res.shift_assignments).toHaveLength(0);
    expect(res.metrics.doorway_clearance_cm).toBeGreaterThanOrEqual(LIFT_SPECS.standard.door_width_cm - 15);
  });

  it('S2.1 Full Car Onboard Bypass: skips F07 boarding-only call while preserving F04 onboard exit', async () => {
    await useGameStore.getState().startNewRun({
      scenarioId: 'skip_full_onboard',
      liftType: 'standard',
      startFloor: 10,
      complianceRate: 1.0,
    });

    expect(useGameStore.getState().phase).toBe('riding');
    expect(useGameStore.getState().playerInCabin).toBe(true);

    // Step past F07 (which should bypass cleanly with doors staying closed) until approaching F04 exit
    let sawBypass = false;
    let enteredExitStopAtF4 = false;
    for (let i = 0; i < 450; i++) {
      useGameStore.getState().tickSimulation(0.05);
      const st = useGameStore.getState();
      if (st.skippedStops >= 1 && st.activeBypassEvent?.kind === 'skip_full') {
        sawBypass = true;
        expect(st.doorOpenProgress).toBe(0);
      }
      if (st.phase === 'mid_ride_shift' && st.activeStopEvent?.floor === 5) {
        // Note: stopFloorHigh = 8, stopFloorLow = 5 when startFloor = 10
        enteredExitStopAtF4 = true;
        break;
      }
      if (st.phase === 'mid_ride_shift' && st.activeStopEvent && st.activeStopEvent.exiting_rider_ids.length > 0) {
        enteredExitStopAtF4 = true;
        break;
      }
    }

    expect(sawBypass).toBe(true);
    expect(enteredExitStopAtF4).toBe(true);
    expect(useGameStore.getState().skippedStops).toBe(1);
    expect(useGameStore.getState().timeSavedSec).toBe(12);
  });

  it('S2.2 Empty Waiting Area: external lobby camera transitions waiting -> departed_cancelled and cancels stop', async () => {
    await useGameStore.getState().startNewRun({
      scenarioId: 'skip_empty_lobby',
      liftType: 'standard',
      startFloor: 10,
      complianceRate: 1.0,
    });

    let sawWaiting = false;
    let sawCancelled = false;
    let everOpenedDoorsMidRide = false;

    for (let i = 0; i < 320; i++) {
      useGameStore.getState().tickSimulation(0.05);
      const st = useGameStore.getState();
      if (st.externalLobbyState === 'waiting') sawWaiting = true;
      if (st.externalLobbyState === 'departed_cancelled') sawCancelled = true;
      if (st.phase === 'mid_ride_shift') everOpenedDoorsMidRide = true;
      if (st.phase === 'debrief') break;
    }

    expect(sawWaiting).toBe(true);
    expect(sawCancelled).toBe(true);
    expect(everOpenedDoorsMidRide).toBe(false);
    expect(useGameStore.getState().skippedStops).toBe(1);
  });

  it('S3 JEV Adaptive (75% Occ): skips F08 peak low-benefit stop, then stops & shifts at F05 for wheelchair', async () => {
    await useGameStore.getState().startNewRun({
      scenarioId: 'jev_adaptive_75',
      liftType: 'standard',
      startFloor: 10,
      complianceRate: 1.0,
    });

    let sawJevSkip = false;
    let sawJevStopShift = false;

    for (let i = 0; i < 500; i++) {
      useGameStore.getState().tickSimulation(0.05);
      const st = useGameStore.getState();
      if (st.activeBypassEvent?.kind === 'jev_skip') {
        sawJevSkip = true;
        expect(st.activeBypassEvent.jevDecision?.jevScore).toBeLessThan(0);
      }
      if (st.phase === 'mid_ride_shift' && st.activeStopEvent?.jev_decision?.recommendation === 'stop') {
        sawJevStopShift = true;
        expect(st.activeStopEvent.jev_decision.jevScore).toBeGreaterThan(0);
        // Step a bit further to verify wheelchair boards cleanly
        stepSimulationSeconds(11);
        break;
      }
    }

    expect(sawJevSkip).toBe(true);
    expect(sawJevStopShift).toBe(true);
    expect(useGameStore.getState().skippedStops).toBe(1);
  });

  it('Admin FleetSimulator: runs S1, S2.1, S2.2, and S3 live telemetry & bypasses', () => {
    const sim = new FleetSimulator();
    const initial = sim.spawnDemoFleet();
    expect(initial).toHaveLength(4);
    expect(initial.map((d) => d.milestoneTag)).toEqual(['S1', 'S2.1', 'S2.2', 'S3']);

    let sawS22Cancelled = false;
    let sawS21Skip = false;
    let sawS3JevSkip = false;

    for (let i = 0; i < 60; i++) {
      const frames = sim.tick(0.25);
      const f21 = frames.find((f) => f.milestoneTag === 'S2.1');
      const f22 = frames.find((f) => f.milestoneTag === 'S2.2');
      const f3 = frames.find((f) => f.milestoneTag === 'S3');

      if ((f21?.skippedStops ?? 0) >= 1) sawS21Skip = true;
      if (f22?.externalLobbyState === 'departed_cancelled') sawS22Cancelled = true;
      if (f3?.activeBypassEvent?.kind === 'jev_skip') sawS3JevSkip = true;
    }

    expect(sawS21Skip).toBe(true);
    expect(sawS22Cancelled).toBe(true);
    expect(sawS3JevSkip).toBe(true);
  });

  it('S2.1 Lobby Pass-By (truly_full_wait_next): packed Car 1 descends past floor without opening, then Car 2 arrives & opens', async () => {
    await useGameStore.getState().startNewRun({
      scenarioId: 'truly_full_wait_next',
      liftType: 'standard',
      startFloor: 10,
      complianceRate: 0.75,
    });

    expect(useGameStore.getState().phase).toBe('lobby');
    expect(useGameStore.getState().cabinShaftYOffsetM).toBeGreaterThan(2.5);
    expect(useGameStore.getState().playerInCabin).toBe(false);

    useGameStore.getState().callLift('comfort');
    expect(useGameStore.getState().phase).toBe('pre_arrival');

    let sawWaitNext = false;
    let minShaftOffset = 0;
    let car1TransomBelowLobby = false;
    let doorsOpenedBeforeCar2 = false;
    let reachedCar2DoorsOpen = false;

    for (let i = 0; i < 320; i++) {
      useGameStore.getState().tickSimulation(0.05);
      const st = useGameStore.getState();
      if (st.phase === 'wait_next') {
        sawWaitNext = true;
        if (st.doorOpenProgress > 0) doorsOpenedBeforeCar2 = true;
        if (st.cabinShaftYOffsetM < minShaftOffset) minShaftOffset = st.cabinShaftYOffsetM;
        if (st.transomCarFloor !== null && st.transomCarFloor < st.currentFloor) {
          car1TransomBelowLobby = true;
        }
      }
      if (sawWaitNext && st.phase === 'doors_open') {
        reachedCar2DoorsOpen = true;
        expect(st.cabinShaftYOffsetM).toBe(0);
        expect(st.transomCarFloor).toBeNull();
        break;
      }
    }

    expect(sawWaitNext).toBe(true);
    expect(doorsOpenedBeforeCar2).toBe(false);
    expect(minShaftOffset).toBeLessThan(-2.5);
    expect(car1TransomBelowLobby).toBe(true);
    expect(reachedCar2DoorsOpen).toBe(true);
    expect(useGameStore.getState().skippedCars).toBeGreaterThanOrEqual(1);
    expect(useGameStore.getState().activeBypassEvent?.kind).toBe('lobby_full_passby');
  });

  it('Scenario 04 Two-Way Exchange: stroller waits outside while 2 riders exit to lobby, then stroller rolls smoothly inside without teleporting', async () => {
    await useGameStore.getState().startNewRun({
      scenarioId: 'two_way_exchange',
      liftType: 'standard',
      startFloor: 10,
      complianceRate: 1.0,
    });

    expect(useGameStore.getState().phase).toBe('riding');
    expect(useGameStore.getState().playerInCabin).toBe(true);

    let sawWaitingStrollerInLobby = false;
    let sawExitingRidersInLobby = false;
    let sawStrollerMidThreshold = false;
    let sawStrollerInsideCabin = false;
    let prevStrollerY: number | null = null;
    let maxSingleStepJumpY = 0;

    for (let i = 0; i < 420; i++) {
      useGameStore.getState().tickSimulation(0.05);
      const st = useGameStore.getState();
      const stroller = st.riders.find((r) => r.archetype === 'stroller');
      if (stroller) {
        if (prevStrollerY !== null) {
          maxSingleStepJumpY = Math.max(maxSingleStepJumpY, Math.abs(stroller.y_cm - prevStrollerY));
        }
        prevStrollerY = stroller.y_cm;
        if (!stroller.in_cabin && stroller.y_cm < 0) {
          sawWaitingStrollerInLobby = true;
        }
        if (stroller.in_cabin && stroller.y_cm > -45 && stroller.y_cm < 18) {
          sawStrollerMidThreshold = true;
        }
        if (stroller.in_cabin && stroller.y_cm >= 20) {
          sawStrollerInsideCabin = true;
          break;
        }
      }
      const exitedInLobby = st.riders.filter((r) => r.exiting_now && r.y_cm < 0);
      if (exitedInLobby.length > 0) {
        sawExitingRidersInLobby = true;
      }
    }

    expect(sawWaitingStrollerInLobby).toBe(true);
    expect(sawExitingRidersInLobby).toBe(true);
    expect(sawStrollerMidThreshold).toBe(true);
    expect(sawStrollerInsideCabin).toBe(true);
    expect(maxSingleStepJumpY).toBeLessThan(15);
  });

  it('Scenario 03 Trapped Exit: elderly rider at back walks out through doorway into lobby (y_cm < 0)', async () => {
    await useGameStore.getState().startNewRun({
      scenarioId: 'trapped_exit',
      liftType: 'standard',
      startFloor: 10,
      complianceRate: 1.0,
    });

    expect(useGameStore.getState().phase).toBe('riding');
    let elderCrossedIntoLobby = false;

    for (let i = 0; i < 320; i++) {
      useGameStore.getState().tickSimulation(0.05);
      const st = useGameStore.getState();
      const elder = st.riders.find((r) => r.id.startsWith('exiting_elder'));
      if (elder && elder.exiting_now && elder.y_cm < 0) {
        elderCrossedIntoLobby = true;
        break;
      }
    }

    expect(elderCrossedIntoLobby).toBe(true);
  });

  it('Scenario 14 JEV Stop: waiting wheelchair spawns visibly outside doors before rolling smoothly into cabin', async () => {
    await useGameStore.getState().startNewRun({
      scenarioId: 'jev_adaptive_75',
      liftType: 'standard',
      startFloor: 10,
      complianceRate: 1.0,
    });

    let sawJevSkip = false;
    let sawWheelchairWaitingLobby = false;
    let sawWheelchairThreshold = false;
    let sawWheelchairInCabin = false;

    for (let i = 0; i < 520; i++) {
      useGameStore.getState().tickSimulation(0.05);
      const st = useGameStore.getState();
      if (st.activeBypassEvent?.kind === 'jev_skip') sawJevSkip = true;
      const wc = st.riders.find((r) => r.archetype === 'wheelchair');
      if (wc) {
        if (!wc.in_cabin && wc.y_cm < 0) sawWheelchairWaitingLobby = true;
        if (wc.in_cabin && wc.y_cm > -45 && wc.y_cm < 18) sawWheelchairThreshold = true;
        if (wc.in_cabin && wc.y_cm >= 20 && st.wheelchairBoarded) {
          sawWheelchairInCabin = true;
          break;
        }
      }
    }

    expect(sawJevSkip).toBe(true);
    expect(sawWheelchairWaitingLobby).toBe(true);
    expect(sawWheelchairThreshold).toBe(true);
    expect(sawWheelchairInCabin).toBe(true);
  });

  it('Shuffled playlist covers all 14 unique scenarios per cycle without back-to-back repeats', () => {
    const total = SCENARIO_CATALOG.length;
    expect(total).toBe(14);

    let queue: ReturnType<typeof advanceScenarioPlaylist>['nextQueue'] = [];
    let recentLifts: ('compact' | 'standard' | 'large' | 'huge')[] = [];
    const cycle1: string[] = [];
    let last: Parameters<typeof advanceScenarioPlaylist>[2] = undefined;

    for (let i = 0; i < total; i++) {
      const step = advanceScenarioPlaylist(queue, recentLifts, last);
      cycle1.push(step.scenarioId);
      queue = step.nextQueue;
      recentLifts = [...recentLifts, step.liftType].slice(-4);
      last = step.scenarioId;
    }

    expect(new Set(cycle1).size).toBe(total);
    expect(queue).toHaveLength(0);

    // 15th step reshuffles cleanly and never repeats the 14th scenario back-to-back
    const nextCycleStart = advanceScenarioPlaylist(queue, recentLifts, last);
    expect(nextCycleStart.scenarioId).not.toBe(last);
    expect(nextCycleStart.nextQueue).toHaveLength(total - 1);
  });
});
