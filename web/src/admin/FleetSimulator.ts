import { getLiftSpec, type LiftClassId } from '../engine/liftSpecs';
import { solveCabinGuidance } from '../engine/localSolver';
import {
  createNpcEntity,
  generateScenarioConfig,
  SCENARIO_CATALOG,
} from '../engine/scenarioGenerator';
import { stepNpcSteering } from '../engine/npcSteering';
import {
  ARCHETYPE_SPECS,
  personaToArchetype,
  personaToHallRequest,
  type PlayerPersona,
  type RiderEntity,
  type ScenarioConfig,
  type ScenarioId,
} from '../types/contract';
import type {
  AdminCommandAction,
  CameraMode,
  ClientDeviceMode,
  DeviceTelemetry,
  GamePhase,
} from '../types/fleet';

interface SimBotInstance {
  deviceId: string;
  deviceName: string;
  mode: ClientDeviceMode;
  connectedAt: number;
  paused: boolean;
  cameraMode: CameraMode;
  scenario: ScenarioConfig;
  liftType: LiftClassId;
  phase: GamePhase;
  currentFloor: number;
  visualFloor: number;
  doorOpenProgress: number;
  preArrivalSec: number;
  phaseTimerSec: number;
  guidanceEnabled: boolean;
  complianceRate: number;
  playerPersona: PlayerPersona;
  playerInCabin: boolean;
  playerXcm: number;
  playerYcm: number;
  playerTargetXcm: number;
  playerTargetYcm: number;
  playerYawRad: number;
  playerPitchRad: number;
  riders: RiderEntity[];
  activeHint: string | null;
  tickPhase: number;
}

const DEMO_FLEET_PRESETS: {
  name: string;
  mode: ClientDeviceMode;
  scenarioId: ScenarioId;
  liftType: LiftClassId;
  persona: PlayerPersona;
  startFloor: number;
  guidance: boolean;
}[] = [
  {
    name: 'Judge-VR-01 (iPhone)',
    mode: 'mobile-vr-stereo',
    scenarioId: 'vienna_door_hog',
    liftType: 'standard',
    persona: 'wheelchair',
    startFloor: 10,
    guidance: true,
  },
  {
    name: 'Booth-iPad-02',
    mode: 'mobile-touch',
    scenarioId: 'two_way_exchange',
    liftType: 'large',
    persona: 'stroller',
    startFloor: 11,
    guidance: true,
  },
  {
    name: 'Clinic-Test-03',
    mode: 'desktop-3d',
    scenarioId: 'trapped_exit',
    liftType: 'compact',
    persona: 'elderly',
    startFloor: 9,
    guidance: true,
  },
  {
    name: 'Airport-Demo-04',
    mode: 'desktop-3d',
    scenarioId: 'bulky_luggage_cart',
    liftType: 'huge',
    persona: 'luggage',
    startFloor: 12,
    guidance: true,
  },
];

/**
 * Autonomous Multi-Device Fleet Simulator for `/admin`.
 * Lets operators test the entire multi-device monitoring wall, 60 FPS Live 3D POV Spectator,
 * and single/broadcast remote overrides immediately on one laptop alongside real connected phones!
 */
export class FleetSimulator {
  private bots = new Map<string, SimBotInstance>();
  private botCounter = 0;

  private buildBot(preset?: (typeof DEMO_FLEET_PRESETS)[number]): SimBotInstance {
    this.botCounter += 1;
    const scenario = generateScenarioConfig(
      preset
        ? {
            scenarioId: preset.scenarioId,
            liftType: preset.liftType,
            persona: preset.persona,
            startFloor: preset.startFloor,
          }
        : {},
    );
    const spec = getLiftSpec(scenario.lift_type);
    const doorCX = Math.round((spec.door_x_min_cm + spec.door_x_max_cm) / 2);

    return {
      deviceId: `SIM-${String(this.botCounter).padStart(2, '0')}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      deviceName: preset?.name ?? `Sim-Rider-${String(this.botCounter).padStart(2, '0')}`,
      mode: preset?.mode ?? 'sim-bot',
      connectedAt: Date.now(),
      paused: false,
      cameraMode: 'first_person',
      scenario,
      liftType: scenario.lift_type,
      phase: 'pre_arrival',
      currentFloor: scenario.start_floor,
      visualFloor: scenario.start_floor + 1.1,
      doorOpenProgress: 0,
      preArrivalSec: 4.5,
      phaseTimerSec: 0,
      guidanceEnabled: preset?.guidance ?? true,
      complianceRate: 0.75,
      playerPersona: scenario.player_persona,
      playerInCabin: false,
      playerXcm: doorCX,
      playerYcm: -82,
      playerTargetXcm: doorCX,
      playerTargetYcm: -82,
      playerYawRad: 0,
      playerPitchRad: -0.04,
      riders: [...scenario.initial_cabin_riders, ...scenario.lobby_companions],
      activeHint: null,
      tickPhase: Math.random() * 10,
    };
  }

  public spawnSingleBot(): DeviceTelemetry {
    const idx = this.botCounter % DEMO_FLEET_PRESETS.length;
    const preset = DEMO_FLEET_PRESETS[idx];
    const bot = this.buildBot({
      ...preset,
      name: `${preset.name.split(' ')[0]}-${this.botCounter + 1}`,
    });
    this.bots.set(bot.deviceId, bot);
    return this.toTelemetry(bot);
  }

  public spawnDemoFleet(): DeviceTelemetry[] {
    const out: DeviceTelemetry[] = [];
    for (const preset of DEMO_FLEET_PRESETS) {
      const bot = this.buildBot(preset);
      this.bots.set(bot.deviceId, bot);
      out.push(this.toTelemetry(bot));
    }
    return out;
  }

  public clearAllBots(): string[] {
    const ids = Array.from(this.bots.keys());
    this.bots.clear();
    return ids;
  }

  public hasBot(deviceId: string): boolean {
    return this.bots.has(deviceId);
  }

  public applyCommand(targetDeviceId: string, action: AdminCommandAction): void {
    const targets =
      targetDeviceId === 'ALL'
        ? Array.from(this.bots.values())
        : this.bots.has(targetDeviceId)
          ? [this.bots.get(targetDeviceId)!]
          : [];

    for (const bot of targets) {
      const spec = getLiftSpec(bot.liftType);
      const doorCX = Math.round((spec.door_x_min_cm + spec.door_x_max_cm) / 2);

      switch (action.kind) {
        case 'force_scenario': {
          const next = generateScenarioConfig({
            scenarioId: action.scenarioId,
            liftType: action.liftType ?? bot.liftType,
            persona: action.persona ?? bot.playerPersona,
            startFloor: action.startFloor,
            complianceRate: bot.complianceRate,
          });
          this.resetBotToScenario(bot, next);
          break;
        }
        case 'set_lift_class': {
          const next = generateScenarioConfig({
            scenarioId: bot.scenario.id,
            liftType: action.liftType,
            persona: bot.playerPersona,
            complianceRate: bot.complianceRate,
          });
          this.resetBotToScenario(bot, next);
          break;
        }
        case 'set_persona':
          bot.playerPersona = action.persona;
          break;
        case 'set_guidance':
          bot.guidanceEnabled = action.enabled;
          break;
        case 'set_compliance':
          bot.complianceRate = action.complianceRate;
          bot.riders = bot.riders.map((r, i) => ({
            ...r,
            compliant: (i % 4) / 4 < action.complianceRate,
            staring_phone: r.archetype === 'commuter' && (i % 4) / 4 >= action.complianceRate,
          }));
          break;
        case 'set_camera':
          bot.cameraMode = action.cameraMode;
          break;
        case 'new_run': {
          const randomDef = SCENARIO_CATALOG[Math.floor(Math.random() * SCENARIO_CATALOG.length)];
          const next = generateScenarioConfig({ scenarioId: randomDef.id });
          this.resetBotToScenario(bot, next);
          break;
        }
        case 'pause':
          bot.paused = action.paused;
          break;
        case 'rename_device':
          bot.deviceName = action.deviceName;
          break;
        case 'send_toast':
          bot.activeHint = action.message;
          break;
        case 'inject_event': {
          const arch =
            action.eventType === 'wheelchair_pickup'
              ? 'wheelchair'
              : action.eventType === 'stroller_pickup'
                ? 'stroller'
                : action.eventType === 'elderly_pickup'
                  ? 'elderly_walker'
                  : action.eventType === 'fragile_model'
                    ? 'fragile_model'
                    : action.eventType === 'service_cart'
                      ? 'delivery_cart'
                      : 'commuter';
          if (action.eventType === 'trapped_exit') {
            if (bot.riders[0]) {
              bot.riders[0].exiting_now = true;
              bot.riders[0].y_cm = spec.depth_cm - 24;
            }
          } else {
            bot.riders.push(
              createNpcEntity({
                prefix: 'sim_inj',
                archetype: arch,
                x_cm: doorCX,
                y_cm: 40,
                spec,
                in_cabin: true,
                compliant: action.eventType !== 'stubborn_npc',
                staring_phone: action.eventType === 'stubborn_npc',
              }),
            );
          }
          break;
        }
      }
    }
  }

  private resetBotToScenario(bot: SimBotInstance, next: ScenarioConfig) {
    const spec = getLiftSpec(next.lift_type);
    const doorCX = Math.round((spec.door_x_min_cm + spec.door_x_max_cm) / 2);
    bot.scenario = next;
    bot.liftType = next.lift_type;
    bot.playerPersona = next.player_persona;
    bot.currentFloor = next.start_floor;
    bot.visualFloor = next.start_floor + 1.0;
    bot.phase = 'pre_arrival';
    bot.preArrivalSec = 4.5;
    bot.doorOpenProgress = 0;
    bot.playerInCabin = false;
    bot.playerXcm = doorCX;
    bot.playerYcm = -80;
    bot.playerTargetXcm = doorCX;
    bot.playerTargetYcm = -80;
    bot.playerYawRad = 0;
    bot.riders = [...next.initial_cabin_riders, ...next.lobby_companions];
  }

  public tick(dt: number): DeviceTelemetry[] {
    const out: DeviceTelemetry[] = [];

    for (const bot of this.bots.values()) {
      if (!bot.paused) {
        bot.tickPhase += dt;
        const spec = getLiftSpec(bot.liftType);
        const doorCX = Math.round((spec.door_x_min_cm + spec.door_x_max_cm) / 2);

        // Gentle natural head-look sweep so 3D POV spectator feels alive!
        const baseYaw = bot.playerInCabin ? Math.PI : 0;
        bot.playerYawRad = baseYaw + Math.sin(bot.tickPhase * 0.7) * 0.34;
        bot.playerPitchRad = -0.08 + Math.sin(bot.tickPhase * 0.45) * 0.06;

        // Smoothly walk simulated player toward target spot
        const pdx = bot.playerTargetXcm - bot.playerXcm;
        const pdy = bot.playerTargetYcm - bot.playerYcm;
        const pd = Math.hypot(pdx, pdy);
        if (pd > 1.5) {
          const step = Math.min(pd, 95 * dt);
          bot.playerXcm += (pdx / pd) * step;
          bot.playerYcm += (pdy / pd) * step;
          if (bot.playerYcm >= 10) bot.playerInCabin = true;
        }

        // Advance simplified realistic game loop
        if (bot.phase === 'pre_arrival') {
          bot.preArrivalSec = Math.max(0, bot.preArrivalSec - dt);
          const frame = this.solveForBot(bot);
          if (bot.guidanceEnabled && frame.shift_assignments.length > 0) {
            const map = new Map(frame.shift_assignments.map((s) => [s.rider_id, s.to_xy]));
            bot.riders = bot.riders.map((r) => {
              const to = map.get(r.id);
              return to ? { ...r, target_x_cm: to[0], target_y_cm: to[1] } : r;
            });
          }
          if (bot.preArrivalSec <= 0) {
            bot.phase = 'doors_open';
            bot.phaseTimerSec = 3.6;
            if (frame.incoming_spot) {
              bot.playerTargetXcm = frame.incoming_spot.x_cm;
              bot.playerTargetYcm = frame.incoming_spot.y_cm;
            } else {
              bot.playerTargetXcm = doorCX;
              bot.playerTargetYcm = Math.round(spec.depth_cm * 0.45);
            }
          }
        } else if (bot.phase === 'doors_open') {
          bot.doorOpenProgress = Math.min(1, bot.doorOpenProgress + dt * 1.2);
          bot.phaseTimerSec -= dt;
          if (bot.phaseTimerSec <= 0) {
            bot.phase = 'boarding';
          }
        } else if (bot.phase === 'boarding') {
          bot.doorOpenProgress = Math.max(0, bot.doorOpenProgress - dt * 1.3);
          if (bot.doorOpenProgress <= 0.01) {
            bot.phase = 'riding';
          }
        } else if (bot.phase === 'riding') {
          bot.visualFloor = Math.max(1, bot.visualFloor - dt * 0.48);
          bot.currentFloor = Math.max(1, Math.ceil(bot.visualFloor - 0.1));
          if (bot.currentFloor === Math.max(4, bot.scenario.start_floor - 3) && bot.phaseTimerSec > -5) {
            bot.phase = 'mid_ride_shift';
            bot.preArrivalSec = 4.0;
            bot.phaseTimerSec = -10;
            if (bot.scenario.id === 'trapped_exit' && bot.riders[0]) {
              bot.riders[0].exiting_now = true;
            }
          } else if (bot.visualFloor <= 1.05) {
            bot.phase = 'debrief';
            bot.doorOpenProgress = 1;
            bot.phaseTimerSec = 3.5;
          }
        } else if (bot.phase === 'mid_ride_shift') {
          bot.preArrivalSec = Math.max(0, bot.preArrivalSec - dt);
          if (bot.preArrivalSec <= 0) {
            bot.doorOpenProgress = Math.min(1, bot.doorOpenProgress + dt * 1.2);
            if (bot.doorOpenProgress >= 0.99) {
              bot.riders = bot.riders.filter((r) => !r.exiting_now);
              bot.phase = 'boarding';
            }
          }
        } else if (bot.phase === 'debrief') {
          bot.phaseTimerSec -= dt;
          if (bot.phaseTimerSec <= 0) {
            const nextSc = generateScenarioConfig({
              scenarioId: bot.scenario.id,
              liftType: bot.liftType,
              persona: bot.playerPersona,
            });
            this.resetBotToScenario(bot, nextSc);
          }
        }

        bot.riders = stepNpcSteering(bot.riders, bot.liftType, dt, {
          inCabin: bot.playerInCabin,
          x_cm: bot.playerXcm,
          y_cm: bot.playerYcm,
        });
      }

      out.push(this.toTelemetry(bot));
    }

    return out;
  }

  private solveForBot(bot: SimBotInstance) {
    const arch = personaToArchetype(bot.playerPersona);
    const hasExit = bot.riders.some((r) => r.exiting_now);
    return solveCabinGuidance({
      liftType: bot.liftType,
      riders: bot.riders,
      requestType: hasExit ? null : personaToHallRequest(bot.playerPersona),
      incomingArchetype: arch,
      guidanceEnabled: bot.guidanceEnabled,
      phaseMode: hasExit ? 'alighting' : 'boarding',
      preArrivalSec: Math.ceil(bot.preArrivalSec),
    });
  }

  private toTelemetry(bot: SimBotInstance): DeviceTelemetry {
    const frame = this.solveForBot(bot);
    const arch = personaToArchetype(bot.playerPersona);
    const score = Math.min(
      99,
      Math.max(
        36,
        Math.round(
          (frame.metrics.doorway_clear ? 42 : 16) +
            Math.min(34, (frame.metrics.avg_spacing_cm / 72) * 34) +
            (bot.guidanceEnabled ? 18 : 0),
        ),
      ),
    );

    return {
      deviceId: bot.deviceId,
      deviceName: bot.deviceName,
      mode: bot.mode,
      isSimulated: true,
      connectedAt: bot.connectedAt,
      updatedAt: Date.now(),
      fps: 60,
      paused: bot.paused,
      cameraMode: bot.cameraMode,
      inputMode: 'sim',
      liftType: bot.liftType,
      scenarioId: bot.scenario.id,
      scenarioName: bot.scenario.name,
      phase: bot.phase,
      phaseMode: frame.phase_mode,
      lobbyStatus: frame.lobby_status,
      preArrivalSec: Math.ceil(bot.preArrivalSec),
      currentFloor: bot.currentFloor,
      targetFloor: 1,
      doorOpenProgress: bot.doorOpenProgress,
      guidanceEnabled: bot.guidanceEnabled,
      complianceRate: bot.complianceRate,
      playerPersona: bot.playerPersona,
      playerInCabin: bot.playerInCabin,
      playerXcm: Math.round(bot.playerXcm),
      playerYcm: Math.round(bot.playerYcm),
      playerYawRad: Math.round(bot.playerYawRad * 1000) / 1000,
      playerPitchRad: Math.round(bot.playerPitchRad * 1000) / 1000,
      playerEyeHeightM: ARCHETYPE_SPECS[arch].eye_height_m,
      spaceScore: score,
      riders: bot.riders,
      shiftAssignments: frame.shift_assignments,
      incomingSpot: frame.incoming_spot,
      clearCorridorPoly: frame.clear_corridor_poly,
      exitCorridorPoly: frame.exit_corridor_poly,
      metrics: frame.metrics,
      activeHint: bot.activeHint,
    };
  }
}
