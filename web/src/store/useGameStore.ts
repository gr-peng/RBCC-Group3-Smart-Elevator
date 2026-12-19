import { useVision } from '../services/backend/notebook';
import { create } from 'zustand';
import { doorFacingYaw, getLiftSpec, type LiftClassId } from '../engine/liftSpecs';
import {
  ARCHETYPE_SPECS,
  personaToArchetype,
  personaToHallRequest,
  type BacktestDataset,
  type BypassEventBanner,
  type DebriefResponse,
  type ExternalLobbyState,
  type GuidanceFrame,
  type HallRequestType,
  type IncomingSpot,
  type MidRideStopEvent,
  type PlayerPersona,
  type RiderEntity,
  type RunTelemetrySummary,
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
import {
  advanceScenarioPlaylist,
  createNpcEntity,
  createShuffledScenarioPlaylist,
  generateScenarioConfig,
  type GenerateScenarioOptions,
} from '../engine/scenarioGenerator';
import { stepNpcSteering } from '../engine/npcSteering';
import { soundEngine } from '../engine/soundEngine';
import { sampleCvReplayRiders } from '../services/backend/mockCvReplay';
import { params, useNetworkStore } from './useNetworkStore';
import { guidance, missions, selectedPlayer } from '../services/backend/liveContract';
import { InteractiveRide, isInteractive, type TaskView } from '../engine/interactiveRide';
import { livePatch, liveAction, sendPose } from '../services/backend/liveRide';
import type { GuidanceFrame as WireFrame } from '../../../shared/v1';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function shortestAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  // Break exact 180° tie consistently so turning to face doors feels smooth and predictable
  if (Math.abs(Math.abs(d) - Math.PI) < 0.001) return Math.PI;
  return d;
}

function defaultDeviceId(): string {
  if (typeof window === 'undefined') return 'dev-ssr';
  const key = 'space_matters_device_id';
  let id = window.sessionStorage.getItem(key);
  if (!id) {
    id = `SM-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    window.sessionStorage.setItem(key, id);
  }
  return id;
}

const SESSION_CONNECTED_AT = Date.now();

function defaultDeviceLabel(mode: ClientDeviceMode): string {
  if (typeof navigator === 'undefined') return 'Desktop-01';
  const ua = navigator.userAgent;
  const tag = /iPhone/i.test(ua)
    ? 'iPhone'
    : /iPad/i.test(ua)
      ? 'iPad'
      : /Android/i.test(ua)
        ? 'Android'
        : /Mac/i.test(ua)
          ? 'Mac'
          : 'Win';
  const prefix = mode.startsWith('mobile-vr')
    ? 'VR'
    : mode === 'mobile-touch'
      ? 'MOB'
      : 'DESK';
  const suffix = defaultDeviceId().slice(-4);
  return `${prefix}-${tag}-${suffix}`;
}

/* ------------------------------------------------------------------------------------------------
 * GAME LOOP DESIGN (auto-looping booth game)
 *
 *   lobby ──call──▶ pre_arrival ──▶ (wait_next ▶) doors_open ──glide/press 1──▶ boarding
 *     ▲                                                                            │
 *     │                                                                            ▼
 *   debrief ◀──arrive F1── riding ◀──────▶ mid_ride_shift (exit / pickup / exchange)
 *     │
 *     └── countdown (8 s desktop · 6 s VR) ──▶ startNewRun() with a rotated scenario + lift class
 *
 * Every step that needs the player has an idle timer: a gentle hint first, then auto-assist
 * (auto-call, auto-glide into YOUR SPOT, auto-press 1, auto-step into the new ring).
 * Any player input resets the idle timer. A run that finishes with zero input flips the
 * game into attract mode (faster assists, shorter debrief) until somebody touches it.
 * A watchdog force-advances any phase that overstays its cap, so the loop never sticks.
 * ---------------------------------------------------------------------------------------------- */

export type NextActionKind =
  | 'paused'
  | 'call'
  | 'arriving'
  | 'full'
  | 'glide'
  | 'gliding'
  | 'press'
  | 'closing'
  | 'ride'
  | 'shift'
  | 'watch'
  | 'restart'
  | 'restarting';

/** Plain-language label for the ONE next thing the player should do (judges read it in 2 s). */
export const NEXT_ACTION_TEXT: Record<NextActionKind, string> = {
  paused: 'Paused by the operator',
  call: 'Call the lift',
  arriving: 'Lift arriving',
  full: 'This car is full. Next one is coming',
  glide: 'Step into YOUR SPOT',
  gliding: 'Moving to your spot',
  press: 'Press 1 to go down',
  closing: 'Doors closing',
  ride: 'Going down',
  shift: 'Step to your new ring',
  watch: 'Riders are making room',
  restart: 'Ride again',
  restarting: 'Loading the next ride',
};

type AssistKind = 'call' | 'glide' | 'press' | 'shift';

export const LOOP_TIMING = {
  /** Seconds of idle (per step) before the hint appears / before auto-assist acts. */
  assist: {
    call: { hint: 5, act: 10 },
    glide: { hint: 3, act: 7 },
    press: { hint: 2.5, act: 5 },
    shift: { hint: 1, act: 2.5 },
  } as Record<AssistKind, { hint: number; act: number }>,
  /** Attract mode (unattended screen) runs assists faster. */
  attractScale: 0.55,
  /** Debrief countdown before the next run auto-starts. */
  restartSec: { desktop: 8, vr: 6, attract: 6 },
  /** Hold safety limits so a resting cursor or a forgotten panel can never freeze the booth. */
  holdMs: { hover: 12000, stay: 60000, settings: 90000, details: 60000 },
  /** Hard caps per phase (seconds) — the watchdog force-advances anything stuck past these. */
  watchdogSec: {
    pre_arrival: 25,
    wait_next: 25,
    doors_open: 40,
    boarding: 12,
    riding: 75,
    mid_ride_shift: 30,
  } as Partial<Record<GamePhase, number>>,
};

export function isVrDeviceMode(mode: ClientDeviceMode): boolean {
  return mode === 'mobile-vr-stereo' || mode === 'mobile-webxr';
}

/** Short callout for a mid-ride stop (shown in the HUD and mirrored to fleet telemetry). */
export function describeStopEvent(ev: MidRideStopEvent): string {
  const f = `Floor ${ev.floor}`;
  if (ev.kind === 'skip_full') return `${f} · Full car bypass (onboard stops kept)`;
  if (ev.kind === 'skip_empty_lobby') return `${f} · External camera: lobby empty, stop cancelled`;
  if (ev.kind === 'jev_adaptive') {
    return ev.jev_decision?.recommendation === 'skip'
      ? `${f} · JEV skipped stop (delay > benefit)`
      : `${f} · JEV stop + shift for wheelchair`;
  }
  if (ev.kind === 'trapped_exit') return `${f} · Rider at the back is getting off`;
  if (ev.kind === 'two_way_exchange') {
    const n = ev.exiting_rider_ids.length;
    const who = ev.boarding_riders[0]?.archetype === 'stroller' ? 'a stroller' : 'a rider';
    return `${f} · ${n} getting off, ${who} getting on`;
  }
  switch (ev.boarding_riders[0]?.archetype) {
    case 'wheelchair':
      return `${f} · Wheelchair boarding. Make room`;
    case 'elderly_cane':
    case 'elderly_walker':
      return `${f} · Older rider boarding`;
    case 'stroller':
      return `${f} · Stroller boarding`;
    case 'parent_child':
      return `${f} · Parent and child boarding`;
    case 'luggage':
      return `${f} · Suitcase boarding`;
    case 'delivery_cart':
      return `${f} · Service cart boarding`;
    case 'fragile_model':
      return `${f} · Fragile model boarding`;
    default:
      return `${f} · New rider boarding`;
  }
}

export interface GameStoreState {
  task: TaskView | null;
  deviceId: string;
  deviceName: string;
  deviceMode: ClientDeviceMode;
  fps: number;
  paused: boolean;

  scenario: ScenarioConfig;
  liftType: LiftClassId;
  phase: GamePhase;
  currentFloor: number;
  elevatorVisualFloor: number;
  targetFloor: number;
  pressedFloors: number[];
  doorOpenProgress: number;
  preArrivalSec: number;
  phaseTimerSec: number;
  elapsedSimSec: number;

  guidanceEnabled: boolean;
  complianceRate: number;
  cameraMode: CameraMode;

  playerPersona: PlayerPersona;
  hallRequestSelected: HallRequestType | null;
  playerInCabin: boolean;
  playerXcm: number;
  playerYcm: number;
  playerYawRad: number;
  playerPitchRad: number;
  playerRollRad: number;
  snapTarget: [number, number] | null;

  riders: RiderEntity[];
  guidanceFrame: GuidanceFrame | null;
  activeStopEvent: MidRideStopEvent | null;
  completedStopFloors: number[];
  midRideSubPhase: 'approaching' | 'exiting' | 'boarding' | 'done';
  activeBypassEvent: BypassEventBanner | null;
  externalLobbyState: ExternalLobbyState;
  cabinShaftYOffsetM: number;
  transomCarFloor: number | null;
  car2SpawnedInWaitNext: boolean;

  // Run telemetry accumulators
  doorwayClearanceSamples: number[];
  spacingSamples: number[];
  maxShiftObserved: number;
  playerFollowedRing: boolean;
  exitsUnblocked: number;
  totalExits: number;
  skippedCars: number;
  skippedStops: number;
  timeSavedSec: number;
  wheelchairBoarded: boolean;
  spaceScore: number;

  debrief: DebriefResponse | null;
  backtest: BacktestDataset | null;
  operatorToast: { message: string; expiresAt: number } | null;

  // ---- Auto-loop / attract / auto-assist ----
  /** Auto-restart a fresh run after the debrief countdown (default ON). */
  autoLoopEnabled: boolean;
  /** Idle hints + auto-assist in every phase that needs the player (default ON). */
  autoAssistEnabled: boolean;
  /** Rotate scenarios + lift classes between runs (OFF = replay the current setup). */
  rotateScenarios: boolean;
  /** True once a full run completed with no human input; cleared by any input. */
  attractMode: boolean;
  humanInputThisRun: boolean;
  /** Seconds the current step has waited for the player. */
  idleSec: number;
  /** The step the idle timer is counting for. */
  assistKind: NextActionKind | null;
  /** Whole seconds until auto-assist acts (only set inside the hint window). */
  assistInSec: number | null;
  /** Brief note after auto-assist acted ("Lift called for you"). */
  assistNotice: { message: string; expiresAt: number } | null;
  /** Debrief countdown (seconds, float) — null outside debrief or when auto-loop is off. */
  restartCountdownSec: number | null;
  restartTotalSec: number;
  restartPending: boolean;
  /** Public auto-restart countdown seconds (starts at 8.0s upon entering debrief). */
  debriefAutoRestartSec: number;
  /** True when the user (or benchmark view) pauses the debrief auto-restart countdown. */
  autoRestartPaused: boolean;
  /** Gentle 2.4s auto-depart countdown once the player steps inside during doors_open. */
  autoBoardTimerSec: number | null;
  /** Set when the player explicitly taps Hold/Open door during boarding/doors_open. */
  autoBoardHeld: boolean;
  /** Target yaw (Math.PI) for smooth post-boarding turn toward doors (disabled in gyro VR). */
  yawAutoAlignTarget: number | null;
  /** True while phone gyroscope is actively driving camera orientation. */
  gyroActive: boolean;
  /** Active loop holds (source -> expiry ms). Any hold freezes assist + countdown. */
  loopHolds: Record<string, number>;
  loopHeld: boolean;
  /** Increments every run (UI keys the title card on it). */
  runNumber: number;
  /** Increments each time the player lands in YOUR SPOT / their new ring. */
  spotConfirmNonce: number;
  remoteRecenterNonce: number;
  midShiftFollowed: boolean;
  /** Spot captured when the doors open, so YOUR SPOT stays put once the player is inside. */
  lockedSpot: IncomingSpot | null;
  snapQueue: [number, number][];
  snapIsSpot: boolean;
  phaseElapsedSec: number;
  loopPhase: GamePhase;
  recentScenarioIds: ScenarioId[];
  recentLiftTypes: LiftClassId[];
  scenarioPlaylist: ScenarioId[];

  // Actions
  setDeviceMode: (mode: ClientDeviceMode) => void;
  setDeviceName: (name: string) => void;
  setFps: (fps: number) => void;
  setPaused: (paused: boolean) => void;
  setCameraMode: (mode: CameraMode) => void;
  setGuidanceEnabled: (enabled: boolean) => void;
  setComplianceRate: (rate: number) => void;
  setPlayerPersona: (persona: PlayerPersona) => void;
  setLiftType: (liftType: LiftClassId) => void;

  startNewRun: (options?: GenerateScenarioOptions) => Promise<void>;
  selectHallRequest: (req: HallRequestType) => void;
  callLift: (req?: HallRequestType) => void;
  pressInteriorFloor: (floor: number) => void;
  pressDoorControl: (action: 'open' | 'close') => void;
  movePlayer: (dxCm: number, dyCm: number) => void;
  setPlayerPose: (xCm: number, yCm: number, yawRad?: number, pitchRad?: number, rollRad?: number) => void;
  rotatePlayerLook: (dYaw: number, dPitch: number) => void;
  snapPlayerToSpot: () => void;
  gazeMoveTo: (xCm: number, yCm: number) => void;
  dismissToast: () => void;
  showToast: (message: string, durationMs?: number) => void;

  recomputeGuidance: () => void;
  tickSimulation: (dt: number) => void;
  applyAdminCommand: (action: AdminCommandAction) => void;
  loadBacktestDataset: () => Promise<void>;
  buildTelemetrySnapshot: () => DeviceTelemetry;

  // Loop actions (new)
  setAutoLoopEnabled: (enabled: boolean) => void;
  setAutoAssistEnabled: (enabled: boolean) => void;
  setRotateScenarios: (enabled: boolean) => void;
  /** 'action' resets the idle timer; 'presence' only marks a human as present. */
  notePlayerActivity: (kind?: 'action' | 'presence') => void;
  /** The single contextual action (E / Space / tap / gamepad A). */
  performNextAction: () => void;
  /** Skip the debrief countdown and start the next run now. */
  restartNow: () => void;
  toggleAutoRestartPause: () => void;
  setAutoRestartPaused: (paused: boolean) => void;
  setGyroActive: (active: boolean) => void;
  holdLoop: (source: string, ms?: number) => void;
  releaseLoop: (source: string) => void;
}

/** Pure: what the player should do next, derived from the current state. */
export function deriveNextAction(s: GameStoreState): NextActionKind {
  if (s.paused) return 'paused';
  if (s.task && s.phase !== 'debrief') {
    if (s.task.moving) return 'gliding';
    switch (s.task.action) {
      case 'call': return 'call';
      case 'press': return 'press';
      case 'rotate':
      case 'move': return 'shift';
      default: return 'watch';
    }
  }
  switch (s.phase) {
    case 'lobby':
      return 'call';
    case 'pre_arrival':
      return 'arriving';
    case 'wait_next':
      return 'full';
    case 'doors_open': {
      if (s.snapTarget) return 'gliding';
      if (!s.playerInCabin) return 'glide';
      const hasSpot = s.guidanceEnabled && Boolean(s.lockedSpot ?? s.guidanceFrame?.incoming_spot);
      if (hasSpot && !s.playerFollowedRing) return 'glide';
      return 'press';
    }
    case 'boarding':
      return 'closing';
    case 'riding':
      return 'ride';
    case 'mid_ride_shift': {
      if (s.snapTarget) return 'gliding';
      const needsShift =
        s.guidanceEnabled &&
        s.playerInCabin &&
        !s.midShiftFollowed &&
        s.midRideSubPhase !== 'done' &&
        Boolean(s.guidanceFrame?.shift_assignments.some((a) => a.rider_id === 'player'));
      return needsShift ? 'shift' : 'watch';
    }
    case 'debrief':
      return s.restartPending ? 'restarting' : 'restart';
    default:
      return 'watch';
  }
}

const initialScenario = generateScenarioConfig({
  scenarioId: 'vienna_door_hog',
  liftType: 'standard',
  startFloor: 10,
  persona: 'commuter',
});

function createPlayerSpawn(liftType: LiftClassId): { x_cm: number; y_cm: number } {
  const spec = getLiftSpec(liftType);
  return {
    x_cm: Math.round((spec.door_x_min_cm + spec.door_x_max_cm) / 2),
    y_cm: -105,
  };
}

function buildPlayerEntityForSolver(state: GameStoreState): RiderEntity {
  const arch = personaToArchetype(state.playerPersona);
  const archSpec = ARCHETYPE_SPECS[arch];
  return {
    id: 'player',
    cls: arch === 'wheelchair' ? 'wheelchair' : archSpec.hallRequestType === 'luggage' ? 'luggage' : 'person',
    archetype: arch,
    label: 'You',
    x_cm: Math.round(state.playerXcm),
    y_cm: Math.round(state.playerYcm),
    radius_cm: archSpec.radius_cm,
    extra_clearance_cm: archSpec.extra_clearance_cm,
    compliant: true,
    in_cabin: state.playerInCabin,
    dest_floor: state.targetFloor,
    source: 'sim',
    is_player: true,
  };
}

/** While > 0, store actions are being driven by auto-assist / admin, not by a human. */
let autoDepth = 0;
function asAuto<T>(fn: () => T): T {
  autoDepth += 1;
  try {
    return fn();
  } finally {
    autoDepth -= 1;
  }
}

/** Guards against overlapping startNewRun() calls (countdown + click + admin). */
let runToken = 0;

/** High-frequency continuous accumulators kept off React/Zustand state to prevent 60 FPS re-render storms. */
let simElapsedAcc = 0;
let phaseElapsedAcc = 0;
let idleAcc = 0;
let debriefLastPublishedSec = -1;

const ASSIST_NOTICE: Record<AssistKind, string> = {
  call: 'Lift called for you',
  glide: 'Guided you to your spot',
  press: 'Pressed 1 for you',
  shift: 'Stepped you to the new ring',
};

export const useGameStore = create<GameStoreState>((set, get) => {
  const spawn = createPlayerSpawn(initialScenario.lift_type);
  const initialRiders = [
    ...initialScenario.initial_cabin_riders,
    ...initialScenario.lobby_companions,
  ];
  const initialAdapter = useNetworkStore.getState().adapter;
  const live = useNetworkStore.getState().live;
  let interactive: InteractiveRide | undefined;
  const publishRide = () => {
    const ride = interactive;
    if (!ride) return;
    const s = get();
    const task = ride.view();
    const phase = task.action === 'call' ? 'lobby' : task.action === 'arrive' ? 'pre_arrival' :
      task.action === 'travel' ? 'riding' : task.action === 'done' ? 'debrief' : 'doors_open';
    if (s.phase !== phase && phase === 'doors_open') soundEngine.playDoorSlide();
    if (task.hit && !s.task?.hit) {
      soundEngine.playButtonClick();
      if (typeof navigator !== 'undefined') navigator.vibrate?.(45);
    }
    const [x,y] = ride.xy;
    const pressed = ride.index > ride.pressIndex;
    const patch: Partial<GameStoreState> = {
      task, phase, currentFloor: ride.floor, elevatorVisualFloor: ride.floor,
      playerXcm: x, playerYcm: y, playerInCabin: y >= 0, riders: ride.people,
      doorOpenProgress: ride.door, spaceScore: task.score,
      preArrivalSec: phase === 'pre_arrival' ? Math.max(0,2-ride.seconds) : 0,
    };
    if (pressed && !s.pressedFloors.length) patch.pressedFloors = [1];
    // Only a completed step should sound. Live frames repeat the same step
    // throughout walking, waiting and turning.
    if (s.task && task.index === s.task.index + 1 && task.action !== 'done') {
      if (s.task.action === 'move') {
        soundEngine.playSpotConfirm();
        patch.spotConfirmNonce = s.spotConfirmNonce + 1;
      } else if (task.action === 'move' && (s.task.action === 'exit' || s.task.action === 'rotate')) {
        soundEngine.playSoftShiftCue();
      }
    }
    if (phase === 'debrief' && !s.debrief) {
      patch.debrief = {
        headline: task.label, summary: (task.delivery ? 'Model contacts · '+task.bumps+'   ' : '') +
          'Extra wait · '+task.delay+'s', space_score: task.score, is_sample: false,
        baseline_delta_spacing_cm: 0, baseline_delta_boarding_pct: 0, shift_cm: 0,
      };
    }
    if ((Object.keys(patch) as (keyof GameStoreState)[]).some(k => patch[k] !== s[k])) set(patch);
  };
  const initialGuidance = live ? null : initialAdapter.solveFrame({
    liftType: initialScenario.lift_type,
    riders: initialRiders,
    requestType: personaToHallRequest(initialScenario.player_persona),
    incomingArchetype: personaToArchetype(initialScenario.player_persona),
    guidanceEnabled: true,
    preArrivalSec: 0,
    includePrivacyGrid: true,
  });

  const devId = defaultDeviceId();

  const track = (kind: 'action' | 'presence' = 'action') => {
    if (autoDepth === 0) get().notePlayerActivity(kind);
  };

  const playerWalkSpeedCmS = (s: GameStoreState) =>
    ARCHETYPE_SPECS[personaToArchetype(s.playerPersona)].walk_speed_mps * 145;

  /**
   * Glide the player to `target`, routing through the doorway when crossing from lobby to cabin
   * (no clipping through the hoistway wall). Returns the path length in cm.
   */
  const glideTo = (target: [number, number], isSpot: boolean): number => {
    const s = get();
    const spec = getLiftSpec(s.liftType);
    const path: [number, number][] = [];
    if (s.playerYcm < 10 && target[1] >= 10) {
      const dMin = spec.door_x_min_cm + 18;
      const dMax = Math.max(dMin, spec.door_x_max_cm - 18);
      path.push([clamp(s.playerXcm, dMin, dMax), -22], [clamp(target[0], dMin, dMax), 26]);
    }
    path.push([Math.round(target[0]), Math.round(target[1])]);
    let len = 0;
    let px = s.playerXcm;
    let py = s.playerYcm;
    for (const [x, y] of path) {
      len += Math.hypot(x - px, y - py);
      px = x;
      py = y;
    }
    set({ snapTarget: path[0], snapQueue: path.slice(1), snapIsSpot: isSpot });
    return len;
  };

  const confirmSpot = () => {
    soundEngine.playSpotConfirm();
    set((s) => ({ spotConfirmNonce: s.spotConfirmNonce + 1 }));
  };

  const defaultCabinSpot = (liftType: LiftClassId): [number, number] => {
    const spec = getLiftSpec(liftType);
    return [Math.round(spec.width_cm / 2), Math.round(spec.depth_cm * 0.55)];
  };

  const receiveFrame = (f: WireFrame) => {
    if (!live) return;
    const s = get();
    if (s.phase === 'debrief') return;
    if (interactive) {
      interactive.receive(f, guidance(f).riders);
      return publishRide();
    }
    const patch = livePatch(s, f);
    if (f.riders.some(r => r.id === 'player')) live.awaitingPose = false;
    if (f.phase === 'select_floor' && live.pendingFloor !== undefined) {
      sendPose(live, s, [patch.playerXcm ?? s.playerXcm, patch.playerYcm ?? s.playerYcm], live.pendingFloor);
      live.pendingFloor = undefined;
    }
    if (f.solver_latency_ms) useNetworkStore.getState().setLastLatency(f.solver_latency_ms);
    if (s.phase !== patch.phase && patch.phase === 'doors_open') soundEngine.playDoorSlide();
    if (f.lobby_status === 'SHIFTING' && s.guidanceFrame?.lobby_status !== 'SHIFTING') {
      soundEngine.playSoftShiftCue();
    }
    set(patch);
    if (f.phase !== 'arrived') return;
    const token = runToken;
    const total = f.telemetry.npc_shift_cm;
    const count = (result: string) => f.telemetry.events.filter(e => e.result === result).length;
    const headline = f.mission === 's1_no_intervention' ? 'Clear path · no intervention' :
      f.mission === 'truly_full_wait_next' ? (f.telemetry.boarded_first_car ? 'First car' : 'Boarded the next car') :
      f.mission === 'skip_empty_lobby' ? 'Empty lobby · pickup cancelled' : useVision.getState().showcase ?
      count('boarded') + (count('boarded') === 1 ? ' rider boarded · ' : ' riders boarded · ') + count('exited') + ' exited' + (count('blocked') ? ' · ' + count('blocked') + ' blocked' : '') :
      f.telemetry.boarded_first_car ? 'Boarded the first car' : 'Boarded the next car';
    const choices = (f.decisions ?? []).map(d => {
      const jev = d.jevDecision;
      return d.headline + (jev ? ' · JEV ' + (jev.jevScore >= 0 ? '+' : '') + jev.jevScore + ' → ' + jev.recommendation : ' · skipped') + '.';
    });
    const outcomes = [...choices, ...f.telemetry.events.map(e => {
      const rider = e.kind === 'comfort' ? 'rider' : e.kind + ' rider';
      return 'F' + e.floor + ' · ' + rider + ' ' + (e.result === 'blocked' ? 'could not pass' : e.result) + '.';
    })].join(' ');
    const summary = ('Riders moved ' + total + ' cm in total to make room. ' + outcomes).trim();
    const base = { headline, summary, space_score: get().spaceScore, is_sample: false,
      baseline_delta_spacing_cm: 0, baseline_delta_boarding_pct: 0, shift_cm: total };
    set({ debrief: base });
    live.report().then(result => {
      if (!result || token !== runToken) return;
      set({ debrief: { ...base, summary: (outcomes + ' ' + result.text).trim(), provider: result.provider } });
    }).catch(() => { /* Retain measured trip data if the optional text endpoint is down. */ });
  };

  const finishDebrief = () => {
    const finalState = get();
    const avgClr =
      finalState.doorwayClearanceSamples.length > 0
        ? finalState.doorwayClearanceSamples.reduce((a, b) => a + b, 0) /
          finalState.doorwayClearanceSamples.length
        : finalState.guidanceFrame?.metrics.doorway_clearance_cm ?? 78;
    const avgSpc =
      finalState.spacingSamples.length > 0
        ? finalState.spacingSamples.reduce((a, b) => a + b, 0) / finalState.spacingSamples.length
        : finalState.guidanceFrame?.metrics.avg_spacing_cm ?? 58;

    const summary: RunTelemetrySummary = {
      scenario_id: finalState.scenario.id,
      scenario_name: finalState.scenario.name,
      lift_type: finalState.liftType,
      player_persona: finalState.playerPersona,
      guidance_enabled: finalState.guidanceEnabled,
      compliance_rate: finalState.complianceRate,
      floors_traversed: Math.max(1, finalState.scenario.start_floor - finalState.targetFloor),
      stops_completed: finalState.completedStopFloors.length + 1,
      player_followed_ring: finalState.playerFollowedRing,
      avg_doorway_clearance_cm: avgClr,
      avg_spacing_cm: avgSpc,
      max_shift_cm: finalState.maxShiftObserved,
      wheelchair_or_priority_boarded: finalState.wheelchairBoarded || finalState.guidanceEnabled,
      exits_unblocked: finalState.exitsUnblocked,
      total_exits: finalState.totalExits,
      skipped_cars: finalState.skippedCars,
      skipped_stops: finalState.skippedStops,
      time_saved_sec: finalState.timeSavedSec,
      space_score: finalState.spaceScore,
    };

    const { adapter } = useNetworkStore.getState();
    const token = runToken;
    adapter
      .fetchDebrief(summary)
      .then((debrief) => {
        // Ignore late responses that land after the next run already started
        if (token === runToken && get().phase === 'debrief') set({ debrief });
      })
      .catch(() => {});
    finalState.loadBacktestDataset().catch(() => {});
  };

  /** Phase state machine (unchanged choreography; loop logic lives in stepLoop). */
  const simulatePhase = (clampedDt: number) => {
    const state = get();
    const { inputMode } = useNetworkStore.getState();

    // Clear expired operator toast / assist notice / bypass banner
    if (state.operatorToast && Date.now() > state.operatorToast.expiresAt) {
      set({ operatorToast: null });
    }
    if (state.assistNotice && Date.now() > state.assistNotice.expiresAt) {
      set({ assistNotice: null });
    }
    if (state.activeBypassEvent && Date.now() > state.activeBypassEvent.expiresAt) {
      set({ activeBypassEvent: null });
    }

    const prevElapsed = simElapsedAcc;
    const nextElapsed = prevElapsed + clampedDt;
    simElapsedAcc = nextElapsed;

    // Live CV Replay Mode: drive riders directly from sample recorded camera tracks
    if (inputMode === 'cv_replay') {
      const replayRiders = sampleCvReplayRiders(state.liftType, nextElapsed);
      set({
        riders: replayRiders,
        doorOpenProgress: 1,
      });
      if (Math.floor(nextElapsed * 6) !== Math.floor(prevElapsed * 6)) {
        get().recomputeGuidance();
      }
      return;
    }

    // Smooth player snap-glide toward assigned spot (via doorway waypoints)
    let nextPX = state.playerXcm;
    let nextPY = state.playerYcm;
    let nextSnap = state.snapTarget;
    let nextInCabin = state.playerInCabin;
    let nextYaw = state.playerYawRad;
    let nextYawAlignTarget = state.yawAutoAlignTarget;
    const allowYawEase = !isVrDeviceMode(state.deviceMode) && !state.gyroActive;
    if (!allowYawEase) {
      nextYawAlignTarget = null;
    }
    if (nextSnap) {
      const dx = nextSnap[0] - nextPX;
      const dy = nextSnap[1] - nextPY;
      const dist = Math.hypot(dx, dy);
      const manualShift = live && state.phase === 'mid_ride_shift' && useVision.getState().showcase;
      const speed = manualShift ? 46 : playerWalkSpeedCmS(state);
      if (dist <= speed * clampedDt + 1.5) {
        nextPX = nextSnap[0];
        nextPY = nextSnap[1];
        const queue = state.snapQueue;
        if (queue.length > 0) {
          nextSnap = queue[0];
          set({ snapQueue: queue.slice(1) });
        } else {
          nextSnap = null;
          if (state.snapIsSpot) {
            set({ snapIsSpot: false });
            confirmSpot();
          }
        }
      } else {
        nextPX += (dx / dist) * speed * clampedDt;
        nextPY += (dy / dist) * speed * clampedDt;
      }
      if (nextPY >= 10) nextInCabin = true;
    }

    // Smoothly ease player yaw toward the doors once doors begin closing after boarding
    if (
      allowYawEase &&
      nextYawAlignTarget !== null &&
      nextInCabin &&
      !nextSnap &&
      ((state.phase === 'boarding' && state.phaseTimerSec <= 0.4) || state.phase === 'riding')
    ) {
      const diff = shortestAngleDelta(nextYaw, nextYawAlignTarget);
      if (Math.abs(diff) <= 0.015) {
        nextYaw = nextYawAlignTarget;
        nextYawAlignTarget = null;
      } else {
        const step = clamp(diff * Math.min(1, clampedDt * 4.2), -3.4 * clampedDt, 3.4 * clampedDt);
        nextYaw += step;
      }
    }

    if (live) {
      const open = live.frame?.doors_open ? 1 : 0;
      const door = state.doorOpenProgress;
      const progress = door + clamp(open - door, -clampedDt * 2, clampedDt * 2);
      if (state.snapTarget && !nextSnap && nextPY >= 0) {
        // Never commit half a footprint or ask Python to walk through the doors.
        sendPose(live, state, [nextPX, nextPY], live.pendingFloor);
        live.pendingFloor = undefined;
      }
      if (state.snapTarget || nextYaw !== state.playerYawRad || progress !== door) {
        set({ playerXcm: nextPX, playerYcm: nextPY, snapTarget: nextSnap,
          playerYawRad: nextYaw, yawAutoAlignTarget: nextYawAlignTarget, doorOpenProgress: progress });
      }
      return;
    }

    // Smoothly steer NPC riders toward their targets (holding threshold crossings until doors open)
    const doorsOpenForNpc =
      state.phase === 'mid_ride_shift' || state.phase === 'doors_open' || state.phase === 'boarding'
        ? state.doorOpenProgress >= 0.45
        : true;
    const steeredRiders = stepNpcSteering(
      state.riders,
      state.liftType,
      clampedDt,
      {
        inCabin: nextInCabin,
        x_cm: nextPX,
        y_cm: nextPY,
      },
      doorsOpenForNpc,
    );

    const spec = getLiftSpec(state.liftType);
    const doorCX = Math.round((spec.door_x_min_cm + spec.door_x_max_cm) / 2);

    // Phase state machine
    if (state.phase === 'pre_arrival') {
      const nextCountdown = Math.max(0, state.preArrivalSec - clampedDt);
      const isPassBy = Boolean(state.scenario.animate_shaft_passby);
      const preDuration = isPassBy ? 4.2 : 5.5;
      const arriveFrac = clamp(1 - nextCountdown / preDuration, 0, 1);
      const targetVisFloor = state.currentFloor + (1 - arriveFrac) * (isPassBy ? 2.0 : 1.4);
      const nextShaftY = isPassBy ? Math.pow(1 - arriveFrac, 1.15) * 3.0 : 0;
      const nextTransomFloor = isPassBy
        ? Math.max(state.currentFloor, Math.round(targetVisFloor))
        : state.transomCarFloor;

      set({
        preArrivalSec: nextCountdown,
        elevatorVisualFloor: targetVisFloor,
        cabinShaftYOffsetM: nextShaftY,
        transomCarFloor: nextTransomFloor,
        riders: steeredRiders,
        playerXcm: nextPX,
        playerYcm: nextPY,
        snapTarget: nextSnap,
        playerInCabin: nextInCabin,
      });

      // Periodically refresh solver metrics as NPCs move
      if (Math.floor(nextElapsed * 4) !== Math.floor(prevElapsed * 4)) {
        get().recomputeGuidance();
      }

      if (nextCountdown <= 0) {
        get().recomputeGuidance();
        const frame = get().guidanceFrame;
        // Honest FULL -> Car 1 passes straight past your floor, then Car 2 arrives!
        if (state.scenario.starts_full_wait_next || (frame?.lobby_status === 'FULL' && state.guidanceEnabled)) {
          soundEngine.playSoftShiftCue();
          const fPad = String(state.currentFloor).padStart(2, '0');
          set({
            phase: 'wait_next',
            preArrivalSec: isPassBy ? 6.8 : 5.5,
            car2SpawnedInWaitNext: false,
            cabinShaftYOffsetM: 0,
            transomCarFloor: state.currentFloor,
            skippedCars: state.skippedCars + 1,
            skippedStops: state.skippedStops + 1,
            timeSavedSec: state.timeSavedSec + 12,
            activeBypassEvent: {
              floor: state.currentFloor,
              kind: 'lobby_full_passby',
              headline: `F${fPad} BYPASSED · FULL CAR 1 PASSING`,
              detail: 'Zero usable space — Car 1 glides past without stopping · Car 2 dispatched',
              timeSavedSec: 12,
              expiresAt: Date.now() + 5600,
            },
          });
        } else {
          soundEngine.playArrivalChime();
          soundEngine.playDoorSlide();
          set((s) => ({
            phase: 'doors_open',
            preArrivalSec: 0,
            cabinShaftYOffsetM: 0,
            transomCarFloor: null,
            lockedSpot: frame?.incoming_spot ?? null,
            doorwayClearanceSamples: [
              ...s.doorwayClearanceSamples,
              frame?.metrics.doorway_clearance_cm ?? 70,
            ],
            spacingSamples: [...s.spacingSamples, frame?.metrics.avg_spacing_cm ?? 52],
          }));

          // Let lobby companions step inside if room exists
          const updatedCompanions = steeredRiders.map((r, idx) => {
            if (!r.in_cabin) {
              return {
                ...r,
                in_cabin: true,
                target_x_cm: clamp(doorCX + (idx % 2 === 0 ? -36 : 36), 24, spec.width_cm - 24),
                target_y_cm: clamp(Math.round(spec.depth_cm * 0.72), 45, spec.depth_cm - 24),
              };
            }
            return r;
          });
          set({ riders: updatedCompanions });
        }
      }
      return;
    }

    if (state.phase === 'wait_next') {
      const nextCountdown = Math.max(0, state.preArrivalSec - clampedDt);
      const isPassBy = Boolean(state.scenario.animate_shaft_passby);

      if (isPassBy) {
        if (nextCountdown > 3.5) {
          // Segment A: Full Car 1 keeps gliding down past Floor 10 without opening doors!
          const passFrac = clamp((6.8 - nextCountdown) / 3.3, 0, 1);
          const nextShaftY = -passFrac * 3.5;
          const passVisFloor = Math.max(1, state.currentFloor - passFrac * 2.4);
          set({
            preArrivalSec: nextCountdown,
            elevatorVisualFloor: passVisFloor,
            cabinShaftYOffsetM: nextShaftY,
            transomCarFloor: Math.max(1, Math.round(passVisFloor)),
            riders: steeredRiders,
            playerXcm: nextPX,
            playerYcm: nextPY,
            snapTarget: nextSnap,
            playerInCabin: nextInCabin,
          });
          return;
        }

        // Segment B transition: swap to roomy Car 2 descending from above
        let activeRiders = steeredRiders;
        let car2Spawned = state.car2SpawnedInWaitNext;
        let nextScenario = state.scenario;
        if (!car2Spawned) {
          const waitingCompanions = steeredRiders.filter((r) => !r.in_cabin);
          const car2Rider = createNpcEntity({
            archetype: 'commuter',
            x_cm: Math.round(spec.width_cm * 0.25),
            y_cm: Math.round(spec.depth_cm * 0.75),
            spec,
            in_cabin: true,
            dest_floor: 1,
          });
          activeRiders = [car2Rider, ...waitingCompanions];
          car2Spawned = true;
          nextScenario = { ...state.scenario, starts_full_wait_next: false };
        }

        const arrFrac = clamp((3.5 - nextCountdown) / 3.5, 0, 1);
        const nextShaftY = Math.pow(1 - arrFrac, 1.4) * 3.1;
        const arrVisFloor = state.currentFloor + (1 - arrFrac) * 2.0;
        set({
          scenario: nextScenario,
          car2SpawnedInWaitNext: car2Spawned,
          preArrivalSec: nextCountdown,
          elevatorVisualFloor: arrVisFloor,
          cabinShaftYOffsetM: nextShaftY,
          transomCarFloor: Math.max(state.currentFloor, Math.round(arrVisFloor)),
          riders: activeRiders,
          playerXcm: nextPX,
          playerYcm: nextPY,
          snapTarget: nextSnap,
          playerInCabin: nextInCabin,
        });

        if (nextCountdown <= 0) {
          soundEngine.playArrivalChime();
          soundEngine.playDoorSlide();
          const boardedRiders = activeRiders.map((r, idx) =>
            !r.in_cabin
              ? {
                  ...r,
                  in_cabin: true,
                  target_x_cm: clamp(doorCX + (idx % 2 === 0 ? -34 : 34), 24, spec.width_cm - 24),
                  target_y_cm: clamp(Math.round(spec.depth_cm * 0.7), 45, spec.depth_cm - 24),
                }
              : r,
          );
          set({
            riders: boardedRiders,
            phase: 'doors_open',
            preArrivalSec: 0,
            cabinShaftYOffsetM: 0,
            transomCarFloor: null,
            lockedSpot: null,
          });
          get().recomputeGuidance();
          set({ lockedSpot: get().guidanceFrame?.incoming_spot ?? null });
        }
        return;
      }

      set({
        preArrivalSec: nextCountdown,
        elevatorVisualFloor: state.currentFloor + (nextCountdown / 5.5) * 2.2,
        riders: steeredRiders,
        playerXcm: nextPX,
        playerYcm: nextPY,
        snapTarget: nextSnap,
        playerInCabin: nextInCabin,
      });
      if (nextCountdown <= 0) {
        // Second arriving car has comfortable room!
        const freshCarRiders = [
          createNpcEntity({
            archetype: 'commuter',
            x_cm: Math.round(spec.width_cm * 0.25),
            y_cm: Math.round(spec.depth_cm * 0.75),
            spec,
            in_cabin: true,
            dest_floor: 1,
          }),
        ];
        soundEngine.playArrivalChime();
        soundEngine.playDoorSlide();
        set({
          scenario: { ...state.scenario, starts_full_wait_next: false },
          riders: freshCarRiders,
          phase: 'doors_open',
          preArrivalSec: 0,
          cabinShaftYOffsetM: 0,
          transomCarFloor: null,
          lockedSpot: null,
        });
        get().recomputeGuidance();
        set({ lockedSpot: get().guidanceFrame?.incoming_spot ?? null });
      }
      return;
    }

    if (state.phase === 'doors_open') {
      const nextDoors = Math.min(1, state.doorOpenProgress + clampedDt * 1.15);
      let nextAutoBoard = state.autoBoardTimerSec;
      let shouldAutoDepart = false;

      if (nextInCabin && !nextSnap && nextDoors >= 0.7 && !state.autoBoardHeld) {
        if (nextAutoBoard === null) {
          nextAutoBoard = 2.4;
        } else if (!state.loopHeld) {
          nextAutoBoard = Math.max(0, nextAutoBoard - clampedDt);
          if (nextAutoBoard <= 0) {
            shouldAutoDepart = true;
            nextAutoBoard = null;
          }
        }
      } else if (!nextInCabin || state.autoBoardHeld) {
        nextAutoBoard = null;
      }

      set({
        doorOpenProgress: nextDoors,
        riders: steeredRiders,
        playerXcm: nextPX,
        playerYcm: nextPY,
        playerYawRad: nextYaw,
        yawAutoAlignTarget: nextYawAlignTarget,
        snapTarget: nextSnap,
        playerInCabin: nextInCabin,
        autoBoardTimerSec: nextAutoBoard,
      });
      if (nextInCabin !== state.playerInCabin) get().recomputeGuidance();
      if (shouldAutoDepart) {
        asAuto(() => get().pressInteriorFloor(1));
      }
      return;
    }

    if (state.phase === 'boarding') {
      const nextTimer = state.phaseTimerSec - clampedDt;
      const nextDoors = nextTimer <= 0 ? Math.max(0, state.doorOpenProgress - clampedDt * 1.2) : state.doorOpenProgress;
      set({
        phaseTimerSec: nextTimer,
        doorOpenProgress: nextDoors,
        riders: steeredRiders,
        playerXcm: nextPX,
        playerYcm: nextPY,
        playerYawRad: nextYaw,
        yawAutoAlignTarget: nextYawAlignTarget,
        snapTarget: nextSnap,
        playerInCabin: nextInCabin,
        autoBoardTimerSec: null,
      });

      if (nextTimer <= 0 && nextDoors <= 0.01) {
        // Safety: never let the doors close with the player left in the lobby
        const s = get();
        if (!s.playerInCabin || s.playerYcm < 15 || s.snapTarget) {
          const spot = s.lockedSpot ?? s.guidanceFrame?.incoming_spot;
          const [fx, fy] = spot ? [spot.x_cm, spot.y_cm] : defaultCabinSpot(s.liftType);
          set({ playerXcm: fx, playerYcm: Math.max(20, fy), playerInCabin: true, snapTarget: null, snapQueue: [] });
        }
        set({
          phase: 'riding',
          doorOpenProgress: 0,
          phaseTimerSec: 0,
          // Keep smooth yaw easing finishing naturally if not already aligned (never snaps or fights gyro)
          yawAutoAlignTarget:
            allowYawEase && Math.abs(shortestAngleDelta(nextYaw, Math.PI)) > 0.04
              ? Math.PI
              : nextYawAlignTarget,
        });
        get().recomputeGuidance();
      }
      return;
    }

    if (state.phase === 'riding') {
      // Smooth descent at ~0.55 floors/sec (calm, anti-motion-sickness)
      const nextVisFloor = Math.max(state.targetFloor, state.elevatorVisualFloor - clampedDt * 0.55);
      const discreteFloor = Math.max(state.targetFloor, Math.ceil(nextVisFloor - 0.15));

      let nextRiders = steeredRiders;
      let nextExtLobbyState = state.externalLobbyState;

      // S2.2 External Lobby Camera: spawn & animate hallway caller walking away before arrival
      const emptyLobbyStop = state.scenario.mid_ride_stops.find(
        (st) =>
          st.kind === 'skip_empty_lobby' &&
          !state.completedStopFloors.includes(st.floor),
      );
      if (emptyLobbyStop) {
        const phantomId = `phantom_caller_${emptyLobbyStop.floor}`;
        const hasPhantom = nextRiders.some((r) => r.id === phantomId);
        if (nextVisFloor <= emptyLobbyStop.floor + 2.35 && nextVisFloor > emptyLobbyStop.floor + 1.45) {
          if (!hasPhantom) {
            nextRiders = [
              ...nextRiders,
              createNpcEntity({
                prefix: phantomId,
                archetype: 'commuter',
                x_cm: doorCX,
                y_cm: -76,
                spec,
                in_cabin: false,
                dest_floor: 1,
                label: 'Lobby Caller',
              }),
            ];
            // Normalize exact id so we can update and clean up cleanly
            nextRiders[nextRiders.length - 1] = {
              ...nextRiders[nextRiders.length - 1],
              id: phantomId,
              yaw_rad: Math.PI,
            };
          }
          if (nextExtLobbyState !== 'waiting') nextExtLobbyState = 'waiting';
        } else if (nextVisFloor <= emptyLobbyStop.floor + 1.45 && hasPhantom) {
          nextRiders = nextRiders.map((r) =>
            r.id === phantomId
              ? {
                  ...r,
                  target_x_cm: spec.width_cm + 118,
                  target_y_cm: -108,
                  label: 'Caller Leaving',
                }
              : r,
          );
        }
      }

      // Clean up departed phantom callers once elevator has safely passed that floor
      if (
        nextRiders.some(
          (r) =>
            r.id.startsWith('phantom_caller_') &&
            nextVisFloor <= Number(r.id.replace('phantom_caller_', '')) - 0.85,
        )
      ) {
        nextRiders = nextRiders.filter(
          (r) =>
            !r.id.startsWith('phantom_caller_') ||
            nextVisFloor > Number(r.id.replace('phantom_caller_', '')) - 0.85,
        );
        if (nextExtLobbyState === 'departed_cancelled') nextExtLobbyState = 'idle';
      }

      set({
        elevatorVisualFloor: nextVisFloor,
        currentFloor: discreteFloor,
        riders: nextRiders,
        externalLobbyState: nextExtLobbyState,
        playerXcm: nextPX,
        playerYcm: nextPY,
        playerYawRad: nextYaw,
        yawAutoAlignTarget: nextYawAlignTarget,
        snapTarget: nextSnap,
        playerInCabin: nextInCabin,
      });

      // Check if approaching a scheduled mid-ride stop (~1.1 floors before!)
      const upcomingStop = state.scenario.mid_ride_stops.find(
        (st) =>
          !state.completedStopFloors.includes(st.floor) &&
          st.floor > state.targetFloor &&
          nextVisFloor <= st.floor + 0.9,
      );

      if (upcomingStop) {
        const shouldSkip =
          state.guidanceEnabled &&
          upcomingStop.exiting_rider_ids.length === 0 &&
          (upcomingStop.kind === 'skip_full' ||
            upcomingStop.kind === 'skip_empty_lobby' ||
            (upcomingStop.kind === 'jev_adaptive' &&
              upcomingStop.jev_decision?.recommendation === 'skip'));

        if (shouldSkip) {
          soundEngine.playSoftShiftCue();
          const savedSec = 12;
          const kind: BypassEventBanner['kind'] =
            upcomingStop.kind === 'skip_full'
              ? 'skip_full'
              : upcomingStop.kind === 'skip_empty_lobby'
                ? 'skip_empty_lobby'
                : 'jev_skip';
          const headline =
            kind === 'skip_full'
              ? `F${String(upcomingStop.floor).padStart(2, '0')} SKIPPED · CAR FULL`
              : kind === 'skip_empty_lobby'
                ? `F${String(upcomingStop.floor).padStart(2, '0')} CANCELLED · LOBBY EMPTY`
                : `F${String(upcomingStop.floor).padStart(2, '0')} JEV SKIPPED · DELAY > BENEFIT`;
          const detail =
            kind === 'skip_full'
              ? 'Zero usable boarding pocket — onboard destinations preserved'
              : kind === 'skip_empty_lobby'
                ? 'External camera confirmed 0 riders waiting — skipped wasted stop'
                : upcomingStop.jev_decision?.reason ?? 'Peak delay exceeded boarding gain';

          set((s) => ({
            completedStopFloors: [...s.completedStopFloors, upcomingStop.floor],
            skippedStops: s.skippedStops + 1,
            timeSavedSec: s.timeSavedSec + savedSec,
            externalLobbyState:
              upcomingStop.kind === 'skip_empty_lobby' ? 'departed_cancelled' : s.externalLobbyState,
            activeBypassEvent: {
              floor: upcomingStop.floor,
              kind,
              headline,
              detail,
              timeSavedSec: savedSec,
              jevDecision: upcomingStop.jev_decision,
              expiresAt: Date.now() + 5200,
            },
          }));
          return;
        }

        soundEngine.playSoftShiftCue();
        // Mark exiting riders and spawn waiting boarding riders visibly in the lobby
        const exitingSet = new Set(upcomingStop.exiting_rider_ids);
        const hasPlannedExits = exitingSet.size > 0;
        const markedRiders = nextRiders.map((r) =>
          exitingSet.has(r.id) ? { ...r, exiting_now: true } : r,
        );
        const existingIds = new Set(markedRiders.map((r) => r.id));
        const waitingLobbyRiders: RiderEntity[] = upcomingStop.boarding_riders
          .filter((br) => !existingIds.has(br.id))
          .map((br, idx) => {
            const wx = hasPlannedExits ? doorCX + 46 + idx * 24 : doorCX + idx * 26;
            const wy = hasPlannedExits ? -88 - idx * 28 : -88 - idx * 32;
            return {
              ...br,
              in_cabin: false,
              x_cm: wx,
              y_cm: wy,
              target_x_cm: wx,
              target_y_cm: wy,
              yaw_rad: Math.PI,
            };
          });

        const jevStopBanner: BypassEventBanner | null =
          upcomingStop.kind === 'jev_adaptive' && upcomingStop.jev_decision
            ? {
                floor: upcomingStop.floor,
                kind: 'jev_stop',
                headline: `F${String(upcomingStop.floor).padStart(2, '0')} JEV STOP · REALLOCATING`,
                detail: upcomingStop.jev_decision.reason,
                timeSavedSec: 0,
                jevDecision: upcomingStop.jev_decision,
                expiresAt: Date.now() + 6500,
              }
            : state.activeBypassEvent;

        set({
          phase: 'mid_ride_shift',
          activeStopEvent: upcomingStop,
          midRideSubPhase: 'approaching',
          midShiftFollowed: false,
          preArrivalSec: upcomingStop.pre_arrival_sec,
          riders: [...markedRiders, ...waitingLobbyRiders],
          activeBypassEvent: jevStopBanner,
          totalExits: state.totalExits + upcomingStop.exiting_rider_ids.length,
        });

        get().recomputeGuidance();
        const frame = get().guidanceFrame;
        if (frame && state.guidanceEnabled && frame.shift_assignments.length > 0) {
          const shiftMap = new Map(frame.shift_assignments.map((s) => [s.rider_id, s.to_xy]));
          const maxShift = Math.max(
            state.maxShiftObserved,
            ...frame.shift_assignments.map((s) => s.shift_cm),
          );
          set((s) => ({
            maxShiftObserved: maxShift,
            riders: s.riders.map((r) => {
              const to = shiftMap.get(r.id);
              return to ? { ...r, target_x_cm: to[0], target_y_cm: to[1] } : r;
            }),
          }));
        }
        return;
      }

      // Reached destination floor (Floor 1)!
      if (nextVisFloor <= state.targetFloor + 0.02) {
        const vr = isVrDeviceMode(state.deviceMode);
        const baseTotal = vr ? LOOP_TIMING.restartSec.vr : LOOP_TIMING.restartSec.desktop;
        const total =
          state.attractMode || !state.humanInputThisRun
            ? Math.min(baseTotal, LOOP_TIMING.restartSec.attract)
            : baseTotal;
        soundEngine.playArrivalChime();
        soundEngine.playDoorSlide();
        set({
          currentFloor: state.targetFloor,
          elevatorVisualFloor: state.targetFloor,
          doorOpenProgress: 1,
          phase: 'debrief',
          debriefAutoRestartSec: total,
          autoRestartPaused: false,
          restartCountdownSec: state.autoLoopEnabled ? total : null,
          restartTotalSec: total,
          yawAutoAlignTarget: null,
          debrief: null,
        });
        finishDebrief();
      }
      return;
    }

    if (state.phase === 'mid_ride_shift' && state.activeStopEvent) {
      const stopEv = state.activeStopEvent;
      if (state.midRideSubPhase === 'approaching') {
        const nextCountdown = Math.max(0, state.preArrivalSec - clampedDt);
        const nextVis =
          stopEv.floor + (nextCountdown / Math.max(1, stopEv.pre_arrival_sec)) * 0.85;
        set({
          preArrivalSec: nextCountdown,
          elevatorVisualFloor: nextVis,
          currentFloor: Math.max(stopEv.floor, Math.ceil(nextVis - 0.1)),
          riders: steeredRiders,
          playerXcm: nextPX,
          playerYcm: nextPY,
          snapTarget: nextSnap,
          playerInCabin: nextInCabin,
        });
        if (Math.floor(nextElapsed * 3) !== Math.floor(prevElapsed * 3)) {
          get().recomputeGuidance();
        }

        if (nextCountdown <= 0) {
          soundEngine.playArrivalChime();
          soundEngine.playDoorSlide();
          const hasExits = stopEv.exiting_rider_ids.length > 0;
          const frame = get().guidanceFrame;

          // Stagger exiting riders straight out the doorway to the left side of the lobby
          let exitIdx = 0;
          const updatedForExit = steeredRiders.map((r) => {
            if (!r.exiting_now) return r;
            const ex = doorCX - 16 - exitIdx * 30;
            const ey = -135 + exitIdx * 18;
            exitIdx += 1;
            return { ...r, target_x_cm: ex, target_y_cm: ey };
          });

          set((s) => ({
            currentFloor: stopEv.floor,
            elevatorVisualFloor: stopEv.floor,
            midRideSubPhase: hasExits ? 'exiting' : 'boarding',
            phaseTimerSec: hasExits ? 3.2 : 3.6,
            riders: updatedForExit,
            exitsUnblocked:
              s.exitsUnblocked +
              (hasExits && (frame?.metrics.exit_lane_clear || s.guidanceEnabled)
                ? stopEv.exiting_rider_ids.length
                : 0),
            doorwayClearanceSamples: [
              ...s.doorwayClearanceSamples,
              frame?.metrics.doorway_clearance_cm ?? 72,
            ],
            spacingSamples: [...s.spacingSamples, frame?.metrics.avg_spacing_cm ?? 56],
          }));

          // If directly boarding (no exits), promote waiting lobby riders into the doorway & cabin
          if (!hasExits && stopEv.boarding_riders.length > 0) {
            const spot = frame?.incoming_spot;
            const boardingIds = new Set(stopEv.boarding_riders.map((b) => b.id));
            const tx = spot ? spot.x_cm : doorCX;
            const ty = spot ? spot.y_cm : Math.round(spec.depth_cm * 0.45);
            const currentRiders = get().riders;
            const presentIds = new Set(currentRiders.map((r) => r.id));
            const promoted = currentRiders.map((r) =>
              boardingIds.has(r.id)
                ? { ...r, in_cabin: true, target_x_cm: tx, target_y_cm: ty }
                : r,
            );
            const missing: RiderEntity[] = stopEv.boarding_riders
              .filter((br) => !presentIds.has(br.id))
              .map((br, idx) => ({
                ...br,
                in_cabin: true,
                x_cm: doorCX + idx * 26,
                y_cm: -86 - idx * 32,
                target_x_cm: tx,
                target_y_cm: ty,
              }));
            const allBoarding = [...promoted.filter((r) => boardingIds.has(r.id)), ...missing];
            set({
              riders: [...promoted, ...missing],
              wheelchairBoarded:
                get().wheelchairBoarded ||
                allBoarding.some(
                  (b) =>
                    b.archetype === 'wheelchair' ||
                    b.archetype === 'elderly_cane' ||
                    b.archetype === 'elderly_walker',
                ),
            });
          }
        }
        return;
      }

      if (state.midRideSubPhase === 'exiting') {
        const nextDoors = Math.min(1, state.doorOpenProgress + clampedDt * 1.8);
        const nextTimer = state.phaseTimerSec - clampedDt;
        set({
          doorOpenProgress: nextDoors,
          phaseTimerSec: nextTimer,
          riders: steeredRiders,
          playerXcm: nextPX,
          playerYcm: nextPY,
          snapTarget: nextSnap,
        });
        if (nextTimer <= 0) {
          // Remove exited riders
          const remaining = steeredRiders.filter((r) => !r.exiting_now);
          set({ riders: remaining });
          get().recomputeGuidance();

          if (stopEv.boarding_riders.length > 0) {
            const spot = get().guidanceFrame?.incoming_spot;
            const boardingIds = new Set(stopEv.boarding_riders.map((b) => b.id));
            const tx = spot ? spot.x_cm : doorCX;
            const ty = spot ? spot.y_cm : Math.round(spec.depth_cm * 0.48);
            const presentIds = new Set(remaining.map((r) => r.id));
            const promoted = remaining.map((r) =>
              boardingIds.has(r.id)
                ? { ...r, in_cabin: true, target_x_cm: tx, target_y_cm: ty }
                : r,
            );
            const missing: RiderEntity[] = stopEv.boarding_riders
              .filter((br) => !presentIds.has(br.id))
              .map((br, idx) => ({
                ...br,
                in_cabin: true,
                x_cm: doorCX + 46 + idx * 24,
                y_cm: -86 - idx * 28,
                target_x_cm: tx,
                target_y_cm: ty,
              }));
            const allBoarding = [...promoted.filter((r) => boardingIds.has(r.id)), ...missing];
            set({
              riders: [...promoted, ...missing],
              midRideSubPhase: 'boarding',
              phaseTimerSec: 3.6,
              wheelchairBoarded:
                get().wheelchairBoarded ||
                allBoarding.some(
                  (b) =>
                    b.archetype === 'wheelchair' ||
                    b.archetype === 'elderly_cane' ||
                    b.archetype === 'elderly_walker',
                ),
            });
          } else {
            soundEngine.playDoorSlide();
            set({ midRideSubPhase: 'done', phaseTimerSec: 0.9 });
          }
        }
        return;
      }

      if (state.midRideSubPhase === 'boarding') {
        const nextDoors = Math.min(1, state.doorOpenProgress + clampedDt * 1.8);
        const nextTimer = state.phaseTimerSec - clampedDt;
        set({
          doorOpenProgress: nextDoors,
          phaseTimerSec: nextTimer,
          riders: steeredRiders,
          playerXcm: nextPX,
          playerYcm: nextPY,
          snapTarget: nextSnap,
        });
        if (nextTimer <= 0) {
          soundEngine.playDoorSlide();
          set({ midRideSubPhase: 'done', phaseTimerSec: 0.9 });
        }
        return;
      }

      if (state.midRideSubPhase === 'done') {
        const nextDoors = Math.max(0, state.doorOpenProgress - clampedDt * 1.3);
        set({
          doorOpenProgress: nextDoors,
          riders: steeredRiders,
          playerXcm: nextPX,
          playerYcm: nextPY,
          snapTarget: nextSnap,
        });
        if (nextDoors <= 0.01) {
          set((s) => ({
            phase: 'riding',
            doorOpenProgress: 0,
            activeStopEvent: null,
            completedStopFloors: [...s.completedStopFloors, stopEv.floor],
          }));
          get().recomputeGuidance();
        }
        return;
      }
    }

    // Default lobby / debrief idle steering: skip store write completely if nothing moved
    if (
      steeredRiders !== state.riders ||
      nextPX !== state.playerXcm ||
      nextPY !== state.playerYcm ||
      nextYaw !== state.playerYawRad ||
      nextYawAlignTarget !== state.yawAutoAlignTarget ||
      nextSnap !== state.snapTarget ||
      nextInCabin !== state.playerInCabin
    ) {
      set({
        riders: steeredRiders,
        playerXcm: nextPX,
        playerYcm: nextPY,
        playerYawRad: nextYaw,
        yawAutoAlignTarget: nextYawAlignTarget,
        snapTarget: nextSnap,
        playerInCabin: nextInCabin,
      });
    }
  };

  /** Force-advance a phase that overstayed its cap (or is in an impossible state). */
  const runWatchdog = (s: GameStoreState) => {
    const cap = LOOP_TIMING.watchdogSec[s.phase];
    const brokenMidRide = s.phase === 'mid_ride_shift' && !s.activeStopEvent;
    if (!brokenMidRide && (cap === undefined || phaseElapsedAcc < cap)) return;

    switch (s.phase) {
      case 'pre_arrival':
      case 'wait_next':
        set({ preArrivalSec: 0 });
        break;
      case 'doors_open':
        if (s.autoAssistEnabled) asAuto(() => get().pressInteriorFloor(1));
        break;
      case 'boarding':
        set({ phaseTimerSec: 0, doorOpenProgress: 0 });
        break;
      case 'riding':
        set({ elevatorVisualFloor: s.targetFloor + 0.01 });
        break;
      case 'mid_ride_shift':
        set((st) => ({
          phase: 'riding',
          doorOpenProgress: 0,
          midRideSubPhase: 'done',
          riders: st.riders.filter((r) => !r.exiting_now),
          activeStopEvent: null,
          completedStopFloors: st.activeStopEvent
            ? [...st.completedStopFloors, st.activeStopEvent.floor]
            : st.completedStopFloors,
        }));
        get().recomputeGuidance();
        break;
      default:
        break;
    }
    phaseElapsedAcc = 0;
  };

  /** Auto-loop: holds, idle hints, auto-assist, debrief countdown, watchdog. */
  const stepLoop = (dt: number) => {
    if (useNetworkStore.getState().inputMode === 'cv_replay') return;
    const s = get();
    const now = Date.now();
    const patch: Partial<GameStoreState> = {};

    // 1. Expire loop holds (safety: nothing can freeze the booth forever)
    let holds = s.loopHolds;
    for (const [k, exp] of Object.entries(s.loopHolds)) {
      if (exp <= now) {
        if (holds === s.loopHolds) holds = { ...s.loopHolds };
        delete holds[k];
      }
    }
    if (holds !== s.loopHolds) patch.loopHolds = holds;
    const held = Object.keys(holds).length > 0;
    if (held !== s.loopHeld) patch.loopHeld = held;

    // 2. Phase dwell time (tracked off-store for the watchdog)
    phaseElapsedAcc = s.phase === s.loopPhase ? phaseElapsedAcc + (held ? 0 : dt) : 0;
    if (s.phase !== s.loopPhase) patch.loopPhase = s.phase;

    // 3. Idle timer + auto-assist for the current step (idleAcc kept off-store)
    const kind = deriveNextAction(s);
    idleAcc = kind === s.assistKind ? idleAcc + (held ? 0 : dt) : 0;
    if (kind !== s.assistKind) patch.assistKind = kind;
    let assistIn: number | null = null;
    let fire: AssistKind | null = null;

    const manualStep = kind === 'shift' && live && useVision.getState().showcase;
    const assistable = !manualStep && (kind === 'call' || kind === 'glide' || kind === 'press' || kind === 'shift');
    const holdPressAssist = kind === 'press' && (s.autoBoardHeld || s.autoBoardTimerSec !== null);
    if (s.autoAssistEnabled && assistable && !holdPressAssist) {
      const base = LOOP_TIMING.assist[kind];
      const scale = s.attractMode ? LOOP_TIMING.attractScale : 1;
      let act = base.act * scale;
      const hint = base.hint * scale;
      if (kind === 'shift' && s.midRideSubPhase === 'approaching') {
        // Make sure the player is in the new ring before the doors open
        act = Math.min(act, Math.max(0.6, s.preArrivalSec - 1.8));
      }
      if (!held && idleAcc >= act) {
        fire = kind;
        idleAcc = -2; // cool-down: if the step does not change, retry after 2 s + act
      } else if (idleAcc >= Math.min(hint, act - 0.5)) {
        assistIn = Math.max(1, Math.ceil(act - idleAcc));
      }
    }
    if (assistIn !== s.assistInSec) patch.assistInSec = assistIn;

    // 4. Debrief countdown -> next run (countdown tracked continuously, published at ~10 Hz)
    if (s.phase === 'debrief' && s.autoLoopEnabled && !s.restartPending) {
      let total = s.restartTotalSec;
      let c = s.restartCountdownSec;
      const initialized = c === null;
      if (c === null) {
        const vr = isVrDeviceMode(s.deviceMode);
        total = vr ? LOOP_TIMING.restartSec.vr : LOOP_TIMING.restartSec.desktop;
        if (s.attractMode || !s.humanInputThisRun) total = Math.min(total, LOOP_TIMING.restartSec.attract);
        c = total;
        debriefLastPublishedSec = c;
        patch.restartTotalSec = total;
      } else if (!held && !s.autoRestartPaused) {
        c = (debriefLastPublishedSec >= 0 ? debriefLastPublishedSec : c) - dt;
      } else if (debriefLastPublishedSec >= 0) {
        c = debriefLastPublishedSec;
      }
      debriefLastPublishedSec = c;
      const clampedC = Math.max(0, c);
      const stepped = Math.round(clampedC * 10) / 10;
      const prevStepped = Math.round((s.debriefAutoRestartSec ?? 0) * 10) / 10;
      if (initialized || c <= 0 || stepped !== prevStepped) {
        patch.restartCountdownSec = stepped;
        patch.debriefAutoRestartSec = stepped;
      }
      if (Object.keys(patch).length > 0) set(patch);
      if (c <= 0) {
        debriefLastPublishedSec = -1;
        set({ restartCountdownSec: 0, debriefAutoRestartSec: 0 });
        asAuto(() => {
          void get().startNewRun();
        });
      }
      return;
    }
    if (s.phase !== 'debrief') debriefLastPublishedSec = -1;
    if (s.phase !== 'debrief' && s.restartCountdownSec !== null) patch.restartCountdownSec = null;
    if (s.phase === 'debrief' && !s.autoLoopEnabled && s.restartCountdownSec !== null) {
      patch.restartCountdownSec = null;
    }

    if (Object.keys(patch).length > 0) set(patch);

    // 5. Fire auto-assist
    if (fire) {
      const f = fire;
      asAuto(() => {
        const st = get();
        if (f === 'call') st.callLift();
        else if (f === 'glide' || f === 'shift') st.snapPlayerToSpot();
        else if (f === 'press') st.pressInteriorFloor(1);
      });
      set({ assistNotice: { message: ASSIST_NOTICE[f], expiresAt: Date.now() + 2200 }, assistInSec: null });
    }

    // 6. Watchdog (auto-loop only, never while held)
    if (!live && s.autoLoopEnabled && !held) runWatchdog(get());
  };

  return {
    deviceId: devId,
    task: null,
    deviceName: defaultDeviceLabel('desktop-3d'),
    deviceMode: 'desktop-3d',
    fps: 60,
    paused: false,

    scenario: initialScenario,
    liftType: initialScenario.lift_type,
    phase: 'lobby',
    currentFloor: initialScenario.start_floor,
    elevatorVisualFloor: initialScenario.start_floor + 1.6,
    targetFloor: initialScenario.destination_floor,
    pressedFloors: [],
    doorOpenProgress: 0,
    preArrivalSec: 0,
    phaseTimerSec: 0,
    elapsedSimSec: 0,

    guidanceEnabled: !live || params.get('guidance') !== '0',
    complianceRate: live ? 1 : initialScenario.recommended_compliance,
    cameraMode: live && params.get('view') === 'cutaway' ? 'cutaway' : 'first_person',

    playerPersona: initialScenario.player_persona,
    hallRequestSelected: personaToHallRequest(initialScenario.player_persona),
    playerInCabin: false,
    playerXcm: spawn.x_cm,
    playerYcm: spawn.y_cm,
    playerYawRad: 0,
    playerPitchRad: -0.05,
    playerRollRad: 0,
    snapTarget: null,

    riders: initialRiders,
    guidanceFrame: initialGuidance,
    activeStopEvent: null,
    completedStopFloors: [],
    midRideSubPhase: 'done',
    activeBypassEvent: null,
    externalLobbyState: 'idle',
    cabinShaftYOffsetM: 0,
    transomCarFloor: null,
    car2SpawnedInWaitNext: false,

    doorwayClearanceSamples: [],
    spacingSamples: [],
    maxShiftObserved: 0,
    playerFollowedRing: false,
    exitsUnblocked: 0,
    totalExits: 0,
    skippedCars: 0,
    skippedStops: 0,
    timeSavedSec: 0,
    wheelchairBoarded: false,
    spaceScore: 92,

    debrief: null,
    backtest: null,
    operatorToast: null,

    autoLoopEnabled: !live || params.get('loop') !== '0',
    autoAssistEnabled: !live || params.get('assist') !== '0',
    rotateScenarios: !live || (!params.has('case') && !params.has('mission') && params.get('loop') !== '0'),
    attractMode: false,
    humanInputThisRun: false,
    idleSec: 0,
    assistKind: null,
    assistInSec: null,
    assistNotice: null,
    restartCountdownSec: null,
    restartTotalSec: LOOP_TIMING.restartSec.desktop,
    restartPending: false,
    debriefAutoRestartSec: 8.0,
    autoRestartPaused: false,
    autoBoardTimerSec: null,
    autoBoardHeld: false,
    yawAutoAlignTarget: null,
    gyroActive: false,
    loopHolds: {},
    loopHeld: false,
    runNumber: 1,
    spotConfirmNonce: 0,
    remoteRecenterNonce: 0,
    midShiftFollowed: false,
    lockedSpot: null,
    snapQueue: [],
    snapIsSpot: false,
    phaseElapsedSec: 0,
    loopPhase: 'lobby',
    recentScenarioIds: [initialScenario.id],
    recentLiftTypes: [initialScenario.lift_type],
    scenarioPlaylist: createShuffledScenarioPlaylist(initialScenario.id),

    setDeviceMode: (mode) => {
      const currentName = get().deviceName;
      const shouldUpdateDefault =
        currentName.startsWith('DESK-') ||
        currentName.startsWith('MOB-') ||
        currentName.startsWith('VR-');
      set({
        deviceMode: mode,
        deviceName: shouldUpdateDefault ? defaultDeviceLabel(mode) : currentName,
      });
    },

    setDeviceName: (deviceName) => set({ deviceName }),
    setFps: (fps) => set({ fps }),
    setPaused: (paused) => set({ paused }),
    setCameraMode: (cameraMode) => {
      track('presence');
      set({ cameraMode });
    },

    setGuidanceEnabled: (guidanceEnabled) => {
      track('presence');
      if (live) {
        if (get().snapTarget || live.awaitingPose) return;
        set({ guidanceEnabled });
        live.send({ event: 'control_config', guidance_enabled: guidanceEnabled });
        return;
      }
      set({ guidanceEnabled });
      const { adapter, inputMode } = useNetworkStore.getState();
      adapter.sendControlConfig({
        event: 'control_config',
        input_mode: inputMode,
        guidance_enabled: guidanceEnabled,
        compliance_rate: get().complianceRate,
        lift_type: get().liftType,
      });
      get().recomputeGuidance();
    },

    setComplianceRate: (complianceRate) => {
      const clamped = clamp(complianceRate, 0.5, 1.0);
      if (live) {
        if (get().snapTarget || live.awaitingPose) return;
        set({ complianceRate: clamped });
        live.send({ event: 'control_config', compliance_rate: clamped });
        return;
      }
      const updatedRiders = get().riders.map((r) => {
        if (!r.in_cabin || r.is_player) return r;
        // Deterministic hash so sliding compliance smoothly flips NPCs rather than flickering
        let hash = 0;
        for (let i = 0; i < r.id.length; i++) hash = (hash * 31 + r.id.charCodeAt(i)) % 100;
        const compliant = hash / 100 < clamped;
        return {
          ...r,
          compliant,
          staring_phone: r.archetype === 'commuter' && !compliant,
        };
      });
      set({ complianceRate: clamped, riders: updatedRiders });
      get().recomputeGuidance();
    },

    setPlayerPersona: (playerPersona) => {
      if (live) {
        const s = get();
        void s.startNewRun({ scenarioId: s.scenario.id, liftType: s.liftType, persona: playerPersona });
        return;
      }
      set({
        playerPersona,
        hallRequestSelected: personaToHallRequest(playerPersona),
      });
      get().recomputeGuidance();
    },

    setLiftType: (liftType) => {
      const current = get().scenario;
      get().startNewRun({
        scenarioId: current.id,
        liftType,
        persona: get().playerPersona,
        complianceRate: get().complianceRate,
      });
    },

    startNewRun: async (options) => {
      const token = ++runToken;
      set({ restartPending: true });
      const s0 = get();
      const hasExplicitOption = Boolean(
        options &&
          (options.scenarioId !== undefined ||
            options.liftType !== undefined ||
            options.persona !== undefined ||
            options.startFloor !== undefined),
      );
      let opts: GenerateScenarioOptions;
      let nextPlaylist = s0.scenarioPlaylist;
      const usedPlaylist = (!hasExplicitOption || !options?.scenarioId) && s0.rotateScenarios;
      if (usedPlaylist) {
        const pick = advanceScenarioPlaylist(s0.scenarioPlaylist, s0.recentLiftTypes, s0.scenario.id);
        nextPlaylist = pick.nextQueue;
        opts = {
          scenarioId: pick.scenarioId,
          liftType: options?.liftType ?? pick.liftType,
          ...(options ?? {}),
        };
      } else if (hasExplicitOption && options) {
        opts = options;
        if (options.scenarioId) {
          const remaining = s0.scenarioPlaylist.filter((id) => id !== options.scenarioId);
          nextPlaylist = remaining.length > 0 ? remaining : s0.scenarioPlaylist;
        }
      } else {
        opts = { scenarioId: s0.scenario.id, liftType: s0.liftType, persona: s0.playerPersona };
      }

      let scenario: ScenarioConfig;
      if (live) {
        const seed = Number(params.get('seed') ?? 42);
        const randomize = usedPlaylist;
        const selected: GenerateScenarioOptions = {
          ...opts,
          preferMission:
            opts.preferMission ??
            (randomize && missions.some((m) => m.id === opts.scenarioId)),
        };
        const config = await live.start({
          complianceRate: s0.complianceRate, ...selected,
          startFloor: selected.startFloor ?? 10,
        }, randomize ? undefined : (Number.isSafeInteger(seed) ? seed : 42), receiveFrame, message => {
          const s = get();
          if (!s.playerInCabin) {
            const pos = createPlayerSpawn(s.liftType);
            set({ playerXcm: pos.x_cm, playerYcm: pos.y_cm, snapTarget: null, snapQueue: [] });
          }
          s.showToast(message);
        });
        if (!config) return;
        scenario = config;
        if (selected.liftType && scenario.lift_type !== selected.liftType) {
          s0.showToast('Using the supported ' + scenario.lift_type + ' lift for this scenario');
        }
      } else {
        try {
          const { adapter } = useNetworkStore.getState();
          scenario = await adapter.fetchScenario({ complianceRate: s0.complianceRate, ...opts });
        } catch {
          scenario = generateScenarioConfig({ complianceRate: s0.complianceRate, ...opts });
        }
      }
      // A newer startNewRun() superseded this one
      if (token !== runToken) return;

      const s = get();
      const spec = getLiftSpec(scenario.lift_type);
      interactive = isInteractive(scenario.id) ? new InteractiveRide(scenario.id, live ? event => {
        const state = get();
        live.send({ ...event, yaw_rad: state.playerYawRad, pitch_rad: state.playerPitchRad });
      } : undefined) : undefined;
      const startsInCabin = Boolean(scenario.starts_in_cabin);
      const spawnPos = interactive ? { x_cm: interactive.xy[0], y_cm: interactive.xy[1] } : startsInCabin
        ? {
            x_cm: scenario.player_spawn_cm?.[0] ?? Math.round(spec.width_cm * 0.5),
            y_cm: scenario.player_spawn_cm?.[1] ?? Math.round(spec.depth_cm * 0.78),
          }
        : createPlayerSpawn(scenario.lift_type);
      const allRiders = [...scenario.initial_cabin_riders, ...scenario.lobby_companions];
      const reqType = personaToHallRequest(scenario.player_persona);
      const finishedUnattended = s.phase === 'debrief' && !s.humanInputThisRun;
      const initialPressed = startsInCabin
        ? Array.from(
            new Set([
              scenario.destination_floor,
              ...scenario.mid_ride_stops
                .filter((st) => st.exiting_rider_ids.length > 0)
                .map((st) => st.floor),
            ]),
          )
        : [];
      const nextCamMode =
        !isVrDeviceMode(s.deviceMode) && scenario.default_camera_mode
          ? scenario.default_camera_mode
          : s.cameraMode;

      simElapsedAcc = 0;
      phaseElapsedAcc = 0;
      idleAcc = 0;
      debriefLastPublishedSec = -1;

      set({
        scenario,
        task: interactive?.view() ?? null,
        liftType: scenario.lift_type,
        complianceRate: live ? scenario.recommended_compliance : s.complianceRate,
        guidanceFrame: live || interactive ? null : s.guidanceFrame,
        cameraMode: nextCamMode,
        phase: startsInCabin ? 'riding' : 'lobby',
        currentFloor: scenario.start_floor,
        elevatorVisualFloor: startsInCabin ? scenario.start_floor : scenario.start_floor + 1.5,
        targetFloor: scenario.destination_floor,
        pressedFloors: initialPressed,
        doorOpenProgress: 0,
        preArrivalSec: 0,
        phaseTimerSec: 0,
        playerPersona: scenario.player_persona,
        hallRequestSelected: reqType,
        playerInCabin: startsInCabin,
        playerXcm: spawnPos.x_cm,
        playerYcm: spawnPos.y_cm,
        playerYawRad: doorFacingYaw(spec, spawnPos.x_cm, spawnPos.y_cm),
        playerPitchRad: -0.04,
        playerRollRad: 0,
        snapTarget: null,
        snapQueue: [],
        snapIsSpot: false,
        riders: allRiders,
        activeStopEvent: null,
        completedStopFloors: [],
        midRideSubPhase: 'done',
        activeBypassEvent: null,
        externalLobbyState: 'idle',
        cabinShaftYOffsetM: scenario.animate_shaft_passby ? 3.0 : 0,
        transomCarFloor: scenario.animate_shaft_passby ? scenario.start_floor + 2 : null,
        car2SpawnedInWaitNext: false,
        doorwayClearanceSamples: [],
        spacingSamples: [],
        maxShiftObserved: 0,
        playerFollowedRing: startsInCabin,
        exitsUnblocked: 0,
        totalExits: 0,
        skippedCars: 0,
        skippedStops: 0,
        timeSavedSec: 0,
        wheelchairBoarded: false,
        spaceScore: 92,
        debrief: null,

        // loop bookkeeping
        restartPending: false,
        restartCountdownSec: null,
        debriefAutoRestartSec: LOOP_TIMING.restartSec.desktop,
        autoRestartPaused: false,
        autoBoardTimerSec: null,
        autoBoardHeld: false,
        yawAutoAlignTarget: null,
        attractMode: !live && (s.attractMode || finishedUnattended),
        humanInputThisRun: false,
        idleSec: 0,
        assistKind: null,
        assistInSec: null,
        assistNotice: null,
        midShiftFollowed: false,
        lockedSpot: null,
        phaseElapsedSec: 0,
        loopPhase: startsInCabin ? 'riding' : 'lobby',
        runNumber: s.runNumber + 1,
        recentScenarioIds: [...s.recentScenarioIds, scenario.id].slice(-4),
        recentLiftTypes: [...s.recentLiftTypes, scenario.lift_type].slice(-4),
        scenarioPlaylist: nextPlaylist,
        loopHolds: Object.fromEntries(
          Object.entries(s.loopHolds).filter(([k]) => !k.startsWith('debrief')),
        ),
      });

      if (live && startsInCabin) {
        live.call(scenario.player_persona, s.guidanceEnabled, scenario.recommended_compliance);
      }
      get().recomputeGuidance();
    },

    selectHallRequest: (req) => {
      track('action');
      soundEngine.playButtonClick();
      set({ hallRequestSelected: req });
      const { phase } = get();
      if (phase === 'lobby') {
        get().callLift(req);
      } else {
        get().recomputeGuidance();
      }
    },

    callLift: (reqOverride) => {
      track('action');
      const state = get();
      if (state.phase !== 'lobby') return;
      soundEngine.playButtonClick();
      if (interactive) {
        if (state.restartPending || (live && !live.call('commuter', state.guidanceEnabled, 1))) return;
        interactive.call();
        return publishRide();
      }
      const req = reqOverride ?? state.hallRequestSelected ?? personaToHallRequest(state.playerPersona);
      if (live) {
        if (state.restartPending || useNetworkStore.getState().connectionStatus === 'disconnected') return;
        const playerPersona = useVision.getState().showcase ? 'commuter' : selectedPlayer(state.playerPersona, req);
        if (playerPersona === 'wheelchair' && state.liftType === 'compact') {
          state.showToast('A wheelchair needs a wider doorway. Choose a larger lift.');
          return;
        }
        if (live.call(playerPersona, state.guidanceEnabled, state.complianceRate)) {
          set({ hallRequestSelected: req, playerPersona, phase: 'pre_arrival',
            preArrivalSec: playerPersona === 'elderly' ? 8 : 6 });
        }
        return;
      }
      const { adapter, sessionId } = useNetworkStore.getState();

      adapter.sendHallRequest({
        event: 'hall_request',
        session_id: sessionId,
        floor: state.currentFloor,
        direction: 'down',
        request_type: req,
        archetype: personaToArchetype(state.playerPersona),
        lift_type: state.liftType,
        timestamp_ms: Date.now(),
      });

      const countdown = state.scenario.animate_shaft_passby
        ? 4.2
        : state.playerPersona === 'elderly'
          ? 7.5
          : 5.5;
      set({
        hallRequestSelected: req,
        phase: 'pre_arrival',
        preArrivalSec: countdown,
        phaseTimerSec: 0,
      });

      get().recomputeGuidance();

      // Apply solver shift targets immediately so compliant inside riders start smoothly shifting!
      const frame = get().guidanceFrame;
      if (frame && state.guidanceEnabled && frame.shift_assignments.length > 0) {
        soundEngine.playSoftShiftCue();
        const shiftMap = new Map(frame.shift_assignments.map((s) => [s.rider_id, s.to_xy]));
        const maxShift = Math.max(
          state.maxShiftObserved,
          ...frame.shift_assignments.map((s) => s.shift_cm),
        );
        set({
          maxShiftObserved: maxShift,
          riders: state.riders.map((r) => {
            const to = shiftMap.get(r.id);
            return to ? { ...r, target_x_cm: to[0], target_y_cm: to[1] } : r;
          }),
        });
      }
    },

    pressInteriorFloor: (floor) => {
      track('action');
      const state = get();
      if (interactive && (floor !== 1 || interactive.stage?.action !== 'press')) return;
      soundEngine.playButtonClick();
      if (interactive) {
        interactive.confirm();
        return publishRide();
      }
      if (live) return liveAction(live, state, set, floor);
      if (!state.pressedFloors.includes(floor)) {
        set({ pressedFloors: [...state.pressedFloors, floor], targetFloor: floor });
      } else {
        set({ targetFloor: floor });
      }

      // If doors are open and player is boarding, begin closing doors & descending!
      if (state.phase === 'doors_open' || state.phase === 'boarding') {
        let grace = 1.1; // short pause before doors slide shut
        if (!state.playerInCabin || state.playerYcm < 15) {
          // Glide the player in through the doorway first, and hold the doors until they are inside
          const spot = state.lockedSpot ?? state.guidanceFrame?.incoming_spot;
          const target: [number, number] = spot ? [spot.x_cm, spot.y_cm] : defaultCabinSpot(state.liftType);
          const len = glideTo(target, Boolean(spot));
          if (spot) set({ playerFollowedRing: true });
          grace = Math.max(grace, len / Math.max(40, playerWalkSpeedCmS(state)) + 0.5);
        }
        set({
          phase: 'boarding',
          phaseTimerSec: grace,
          autoBoardTimerSec: null,
          autoBoardHeld: false,
          yawAutoAlignTarget: !isVrDeviceMode(state.deviceMode) && !state.gyroActive ? Math.PI : null,
        });
        soundEngine.playDoorSlide();
      }
    },

    pressDoorControl: (action) => {
      if (interactive) return;
      track('action');
      const state = get();
      soundEngine.playButtonClick();
      if (live) {
        if (action === 'close') state.pressInteriorFloor(state.targetFloor);
        else if (state.phase === 'doors_open') {
          live.pendingFloor = undefined;
          set({ autoBoardHeld: true });
        }
        return;
      }
      if (action === 'close' && (state.phase === 'doors_open' || state.phase === 'boarding')) {
        if (state.playerInCabin) {
          soundEngine.playDoorSlide();
          set({
            phase: 'boarding',
            phaseTimerSec: Math.max(0.25, state.snapTarget ? 1.2 : 0.25),
            autoBoardTimerSec: null,
            autoBoardHeld: false,
            yawAutoAlignTarget: !isVrDeviceMode(state.deviceMode) && !state.gyroActive ? Math.PI : null,
          });
        } else {
          state.showToast('Step inside first', 2500);
        }
      } else if (action === 'open' && (state.phase === 'boarding' || state.phase === 'doors_open')) {
        set({
          phase: 'doors_open',
          doorOpenProgress: 1,
          phaseTimerSec: 0,
          autoBoardTimerSec: null,
          autoBoardHeld: true,
          yawAutoAlignTarget: null,
        });
      }
    },

    movePlayer: (dxCm, dyCm) => {
      const state = get();
      if (state.paused || state.phase === 'debrief') return;
      track('action');
      if (interactive) {
        interactive.walk(dxCm,dyCm);
        return publishRide();
      }
      const spec = getLiftSpec(state.liftType);

      let nx = state.playerXcm + dxCm;
      let ny = state.playerYcm + dyCm;
      const doorsPassable = state.doorOpenProgress > 0.65;
      const inDoorSpan = nx >= spec.door_x_min_cm + 10 && nx <= spec.door_x_max_cm - 10;

      if (live) {
        if (state.snapTarget || live.awaitingPose) return;
        const remote = isVrDeviceMode(state.deviceMode) && Boolean(state.loopHolds['vr-remote']);
        if (state.playerInCabin) {
          if (remote) {
            live.walk(dxCm, dyCm, spec.width_cm, spec.depth_cm, state.playerYawRad, state.playerPitchRad);
            return;
          }
          if (state.phase === 'mid_ride_shift' && !useVision.getState().showcase) state.snapPlayerToSpot();
          return;
        }
        if (!remote && doorsPassable && inDoorSpan && ny >= -18 && dyCm > 0) return state.snapPlayerToSpot();
        set({ playerXcm: clamp(nx, -110, spec.width_cm + 110), playerYcm: clamp(ny, -170, -18) });
        return;
      }
      if (state.playerInCabin) {
        // Inside cabin: stay inside walls (can only walk back out if doors are open & in doorway)
        nx = clamp(nx, 20, spec.width_cm - 20);
        if (doorsPassable && inDoorSpan && ny < 8 && state.phase === 'doors_open') {
          ny = clamp(ny, -140, spec.depth_cm - 20);
        } else {
          ny = clamp(ny, 18, spec.depth_cm - 20);
        }
      } else {
        // In lobby: stay inside lobby hall; can cross y >= 0 ONLY when doors are open & in doorway
        nx = clamp(nx, -110, spec.width_cm + 110);
        if (doorsPassable && inDoorSpan && ny >= -12) {
          ny = clamp(ny, -170, spec.depth_cm - 20);
        } else {
          ny = clamp(ny, -170, -18);
        }
      }

      const nowInCabin = ny >= 10;
      let followed = state.playerFollowedRing;
      let midFollowed = state.midShiftFollowed;
      const spot = state.lockedSpot ?? state.guidanceFrame?.incoming_spot;
      if (
        nowInCabin &&
        spot &&
        (state.phase === 'doors_open' || state.phase === 'boarding') &&
        Math.hypot(nx - spot.x_cm, ny - spot.y_cm) < 34
      ) {
        if (!followed) confirmSpot();
        followed = true;
      }
      if (nowInCabin && state.phase === 'mid_ride_shift' && !midFollowed) {
        const ps = state.guidanceFrame?.shift_assignments.find((a) => a.rider_id === 'player');
        if (ps && Math.hypot(nx - ps.to_xy[0], ny - ps.to_xy[1]) < 26) {
          midFollowed = true;
          confirmSpot();
        }
      }

      set({
        playerXcm: nx,
        playerYcm: ny,
        playerInCabin: nowInCabin,
        snapTarget: null, // manual movement cancels auto-snap
        snapQueue: [],
        snapIsSpot: false,
        playerFollowedRing: followed,
        midShiftFollowed: midFollowed,
        // Give manual walkers breathing room inside the cabin before auto-depart triggers
        autoBoardTimerSec:
          state.phase === 'doors_open'
            ? nowInCabin
              ? state.autoBoardTimerSec !== null && state.autoBoardTimerSec < 1.5
                ? 1.8
                : state.autoBoardTimerSec
              : null
            : state.autoBoardTimerSec,
      });

      if (nowInCabin !== state.playerInCabin) {
        get().recomputeGuidance();
      }
    },

    setPlayerPose: (xCm, yCm, yawRad, pitchRad, rollRad) => {
      set((s) => ({
        playerXcm: xCm,
        playerYcm: yCm,
        playerInCabin: live ? s.playerInCabin : yCm >= 10,
        playerYawRad: yawRad ?? s.playerYawRad,
        playerPitchRad: pitchRad ?? s.playerPitchRad,
        playerRollRad: rollRad ?? s.playerRollRad,
      }));
    },

    rotatePlayerLook: (dYaw, dPitch) => {
      track('presence');
      set((s) => ({
        playerYawRad: s.playerYawRad + dYaw,
        playerPitchRad: clamp(s.playerPitchRad + dPitch, -1.15, 1.05),
        yawAutoAlignTarget: null, // manual look immediately cancels auto-turn
      }));
    },

    snapPlayerToSpot: () => {
      track('action');
      const state = get();
      if (state.phase === 'lobby') {
        state.callLift();
        return;
      }
      if (interactive) {
        if (state.paused || state.restartPending) return;
        if (interactive.stage?.action === 'rotate') soundEngine.playButtonClick();
        interactive.confirm();
        return publishRide();
      }
      if (state.phase === 'debrief') return;
      const frame = state.guidanceFrame;
      if (live) return liveAction(live, state, set);
      // If inside cabin during a mid-ride shift and solver gave 'player' a shift assignment, glide there!
      const playerShift = frame?.shift_assignments.find((s) => s.rider_id === 'player');
      if (state.playerInCabin && playerShift && state.phase !== 'doors_open') {
        glideTo(playerShift.to_xy, true);
        set({ playerFollowedRing: true, midShiftFollowed: true });
        return;
      }
      // If doors are open and we have an incoming YOUR SPOT, glide into the cabin spot!
      const spot = state.lockedSpot ?? frame?.incoming_spot;
      if ((state.phase === 'doors_open' || state.phase === 'boarding') && spot) {
        glideTo([spot.x_cm, spot.y_cm], true);
        set({ playerFollowedRing: true });
        return;
      }
      if (state.phase === 'doors_open' && !spot) {
        const spec = getLiftSpec(state.liftType);
        glideTo([Math.round(spec.width_cm / 2), Math.round(spec.depth_cm * 0.45)], false);
      }
    },

    gazeMoveTo: (xCm, yCm) => {
      track('action');
      const state = get();
      if (state.paused || state.restartPending || state.snapTarget || state.phase === 'debrief') return;
      if (interactive) {
        interactive.glide([xCm,yCm]);
        return publishRide();
      }
      const spec = getLiftSpec(state.liftType);

      if (live) {
        if (!state.playerInCabin && state.phase === 'doors_open' && yCm >= -12) {
          state.snapPlayerToSpot();
          return;
        }
        if (state.playerInCabin) {
          if (state.phase === 'mid_ride_shift' && state.guidanceFrame?.shift_assignments.some(a => a.rider_id === 'player')) {
            state.snapPlayerToSpot();
          } else {
            live.moveTo(xCm, yCm, spec.width_cm, spec.depth_cm, state.playerYawRad, state.playerPitchRad);
          }
          return;
        }
        set({
          snapTarget: [
            clamp(Math.round(xCm), -110, spec.width_cm + 110),
            clamp(Math.round(yCm), -165, -20),
          ],
          snapQueue: [],
          snapIsSpot: false,
        });
        return;
      }

      if (!state.playerInCabin) {
        if (
          (state.phase === 'doors_open' || state.phase === 'boarding') &&
          state.doorOpenProgress > 0.5 &&
          yCm >= -5
        ) {
          const spot = state.lockedSpot ?? state.guidanceFrame?.incoming_spot;
          if (spot && Math.hypot(xCm - spot.x_cm, yCm - spot.y_cm) <= 42) {
            glideTo([spot.x_cm, spot.y_cm], true);
            set({ playerFollowedRing: true });
            return;
          }
          glideTo(
            [
              clamp(Math.round(xCm), 20, spec.width_cm - 20),
              clamp(Math.round(yCm), 18, spec.depth_cm - 20),
            ],
            false,
          );
          return;
        }
        glideTo(
          [
            clamp(Math.round(xCm), -110, spec.width_cm + 110),
            clamp(Math.round(yCm), -165, -20),
          ],
          false,
        );
        return;
      }

      const playerShift = state.guidanceFrame?.shift_assignments.find(
        (a) => a.rider_id === 'player',
      );
      if (
        playerShift &&
        Math.hypot(xCm - playerShift.to_xy[0], yCm - playerShift.to_xy[1]) <= 45
      ) {
        glideTo(playerShift.to_xy, true);
        set({ playerFollowedRing: true, midShiftFollowed: true });
        return;
      }
      glideTo(
        [
          clamp(Math.round(xCm), 20, spec.width_cm - 20),
          clamp(Math.round(yCm), 16, spec.depth_cm - 20),
        ],
        false,
      );
    },

    dismissToast: () => set({ operatorToast: null }),
    showToast: (message, durationMs = 4200) => {
      set({ operatorToast: { message, expiresAt: Date.now() + durationMs } });
    },

    recomputeGuidance: () => {
      if (live || interactive) return;
      const state = get();
      const { adapter, inputMode, setLastLatency } = useNetworkStore.getState();

      // Include player inside solver riders when player is already riding inside cabin
      const solverRiders = state.playerInCabin
        ? [...state.riders, buildPlayerEntityForSolver(state)]
        : state.riders;

      let reqType: HallRequestType | null = state.hallRequestSelected;
      let incomingArch = personaToArchetype(state.playerPersona);
      let phaseMode: 'boarding' | 'alighting' | 'exchange' = 'boarding';

      if (state.phase === 'mid_ride_shift' && state.activeStopEvent) {
        const ev = state.activeStopEvent;
        if (ev.kind === 'trapped_exit') {
          phaseMode = 'alighting';
          reqType = null;
        } else if (ev.kind === 'two_way_exchange') {
          phaseMode = state.midRideSubPhase === 'boarding' ? 'boarding' : 'exchange';
          reqType = ev.request_type;
          incomingArch = ev.boarding_riders[0]?.archetype ?? 'stroller';
        } else {
          phaseMode = 'boarding';
          reqType = ev.request_type;
          incomingArch = ev.boarding_riders[0]?.archetype ?? 'wheelchair';
        }
      } else if (state.playerInCabin && state.phase === 'riding') {
        reqType = null;
      }

      const solved = adapter.solveFrame({
        liftType: state.liftType,
        riders: solverRiders,
        requestType: reqType,
        incomingArchetype: incomingArch,
        guidanceEnabled: state.guidanceEnabled,
        phaseMode,
        preArrivalSec: Math.max(0, Math.ceil(state.preArrivalSec)),
        source: inputMode,
        includePrivacyGrid: true,
      });

      // Keep YOUR SPOT anchored where it was when the doors opened, even once the player is inside
      const frame =
        state.lockedSpot &&
        state.guidanceEnabled &&
        state.playerInCabin &&
        (state.phase === 'doors_open' || state.phase === 'boarding')
          ? { ...solved, incoming_spot: state.lockedSpot }
          : solved;

      setLastLatency(frame.solver_latency_ms);

      // Compute running live Space Score
      const clearFactor = frame.metrics.doorway_clear ? 40 : 12;
      const spacingFactor = clamp((frame.metrics.avg_spacing_cm / 72) * 35, 8, 35);
      const guidanceBonus = state.guidanceEnabled ? 15 : 0;
      const followBonus = state.playerFollowedRing ? 10 : 4;
      const liveScore = Math.round(clamp(clearFactor + spacingFactor + guidanceBonus + followBonus, 24, 99));

      set({
        guidanceFrame: frame,
        spaceScore: liveScore,
      });
    },

    tickSimulation: (dt) => {
      const state = get();
      if (state.paused || (live && (state.restartPending || useNetworkStore.getState().connectionStatus !== 'live_sim'))) return;
      const clampedDt = Math.min(0.08, Math.max(0.001, dt));
      if (interactive) {
        interactive.tick(clampedDt);
        publishRide();
        if (get().phase === 'debrief') stepLoop(clampedDt);
        return;
      }
      simulatePhase(clampedDt);
      stepLoop(clampedDt);
    },

    applyAdminCommand: (action) => {
      asAuto(() => {
        const state = get();
        const spec = getLiftSpec(state.liftType);
        const doorCX = Math.round((spec.door_x_min_cm + spec.door_x_max_cm) / 2);

        if (live && (action.kind === 'inject_event' || action.kind === 'pause')) {
          state.showToast('FastAPI v1 does not support this operator command');
          return;
        }
        switch (action.kind) {
          case 'force_scenario':
            state.startNewRun({
              scenarioId: action.scenarioId,
              liftType: action.liftType,
              persona: action.persona,
              startFloor: action.startFloor,
              complianceRate: state.complianceRate,
              preferMission: action.preferMission,
            });
            state.showToast(`Operator loaded scenario: ${action.scenarioId.replace(/_/g, ' ')}`);
            break;
          case 'set_lift_class':
            state.setLiftType(action.liftType);
            state.showToast(`Operator switched cabin to ${getLiftSpec(action.liftType).name}`);
            break;
          case 'set_persona':
            state.setPlayerPersona(action.persona);
            state.showToast(`Operator changed rider persona to ${action.persona}`);
            break;
          case 'set_guidance':
            state.setGuidanceEnabled(action.enabled);
            state.showToast(`Operator turned Space Matters Guidance ${action.enabled ? 'ON' : 'OFF'}`);
            break;
          case 'set_compliance':
            state.setComplianceRate(action.complianceRate);
            state.showToast(`Operator set compliance to ${Math.round(action.complianceRate * 100)}%`);
            break;
          case 'set_camera':
            state.setCameraMode(action.cameraMode);
            break;
          case 'new_run':
            state.startNewRun();
            state.showToast('Operator started a fresh randomized run');
            break;
          case 'pause':
            state.setPaused(action.paused);
            break;
          case 'rename_device':
            state.setDeviceName(action.deviceName);
            break;
          case 'recenter_vr':
            set((s) => ({ remoteRecenterNonce: s.remoteRecenterNonce + 1 }));
            state.showToast('Operator recentered VR view');
            break;
          case 'send_toast':
            state.showToast(action.message, 6000);
            break;
          case 'inject_event': {
            const mapArchetype = () => {
              switch (action.eventType) {
                case 'wheelchair_pickup':
                  return { arch: 'wheelchair' as const, label: 'Injected Wheelchair Rider', req: 'wheelchair' as const };
                case 'stroller_pickup':
                  return { arch: 'stroller' as const, label: 'Injected Baby Stroller', req: 'luggage' as const };
                case 'elderly_pickup':
                  return { arch: 'elderly_walker' as const, label: 'Injected Elderly Rider (Walker)', req: 'wheelchair' as const };
                case 'fragile_model':
                  return { arch: 'fragile_model' as const, label: 'Injected Fragile Architecture Model', req: 'luggage' as const };
                case 'service_cart':
                  return { arch: 'delivery_cart' as const, label: 'Injected Service Cart', req: 'luggage' as const };
                case 'stubborn_npc':
                  return { arch: 'commuter' as const, label: 'Injected Stubborn Phone Rider', req: 'comfort' as const };
                default:
                  return { arch: 'elderly_cane' as const, label: 'Back-Row Exiting Rider', req: 'comfort' as const };
              }
            };
            const meta = mapArchetype();

            if (action.eventType === 'trapped_exit') {
              const existingRear = state.riders.find((r) => r.in_cabin);
              if (existingRear) {
                set({
                  riders: state.riders.map((r) =>
                    r.id === existingRear.id
                      ? { ...r, y_cm: spec.depth_cm - 24, target_y_cm: spec.depth_cm - 24, exiting_now: true }
                      : r,
                  ),
                });
              }
              get().recomputeGuidance();
              state.showToast('Operator injected: Trapped Back-Row Exit!');
              break;
            }

            if (action.eventType === 'stubborn_npc' || action.eventType === 'fragile_model' || action.eventType === 'service_cart') {
              const injected = createNpcEntity({
                prefix: 'inj',
                archetype: meta.arch,
                x_cm: doorCX + (Math.random() > 0.5 ? 12 : -12),
                y_cm: 36,
                spec,
                in_cabin: true,
                compliant: action.eventType !== 'stubborn_npc',
                staring_phone: action.eventType === 'stubborn_npc',
                label: meta.label,
              });
              set({ riders: [...state.riders, injected] });
              get().recomputeGuidance();
              state.showToast(`Operator injected: ${meta.label}`);
            } else {
              // Schedule immediate mid-ride pickup if riding, or spawn into cabin
              const nextFloor = Math.max(2, state.currentFloor - 1);
              const stop: MidRideStopEvent = {
                floor: nextFloor,
                title: `Operator Event: ${meta.label} at F${nextFloor}`,
                kind: 'pickup',
                exiting_rider_ids: [],
                boarding_riders: [
                  createNpcEntity({
                    prefix: 'inj',
                    archetype: meta.arch,
                    x_cm: doorCX,
                    y_cm: -70,
                    spec,
                    in_cabin: false,
                    label: meta.label,
                  }),
                ],
                request_type: meta.req,
                pre_arrival_sec: 5,
              };
              set((s) => ({
                scenario: { ...s.scenario, mid_ride_stops: [...s.scenario.mid_ride_stops, stop] },
              }));
              state.showToast(`Operator scheduled ${meta.label} at Floor ${nextFloor}`);
            }
            break;
          }
        }
      });
    },

    loadBacktestDataset: async () => {
      if (live || get().backtest) return;
      const { adapter } = useNetworkStore.getState();
      const dataset = await adapter.fetchBacktestDataset();
      set({ backtest: dataset });
    },

    buildTelemetrySnapshot: (): DeviceTelemetry => {
      const s = get();
      const { inputMode, connectionStatus, sessionId, lastSolverLatencyMs } = useNetworkStore.getState();
      const vision = useVision.getState();
      const arch = personaToArchetype(s.playerPersona);
      const qwenDetection: DeviceTelemetry['qwenDetection'] = vision.result
        ? {
            ...vision.result,
            applied_clearance_cm: vision.applied,
            latency_ms: vision.result.latency_ms ?? Math.round(vision.elapsed * 1000),
          }
        : null;
      const backendStatus: DeviceTelemetry['backendStatus'] =
        connectionStatus === 'live_sim'
          ? 'live_sim'
          : connectionStatus === 'connecting'
            ? 'connecting'
            : connectionStatus === 'disconnected'
              ? 'disconnected'
              : 'local_engine';
      const kind = deriveNextAction(s);
      const loopHint =
        s.phase === 'mid_ride_shift' && s.activeStopEvent
          ? describeStopEvent(s.activeStopEvent)
          : s.phase === 'debrief' && s.restartCountdownSec !== null
            ? s.autoRestartPaused
              ? 'Debrief paused'
              : `Next ride in ${Math.ceil(s.restartCountdownSec)}s`
            : s.phase === 'doors_open' && s.autoBoardTimerSec !== null
              ? `Departing in ${Math.max(1, Math.ceil(s.autoBoardTimerSec))}s`
              : s.assistInSec !== null
                ? `${NEXT_ACTION_TEXT[kind]} (auto in ${s.assistInSec}s)`
                : null;
      return {
        deviceId: s.deviceId,
        deviceName: s.deviceName,
        mode: s.deviceMode,
        backendStatus,
        backendSessionId: connectionStatus === 'live_sim' && sessionId ? sessionId : undefined,
        solverLatencyMs: lastSolverLatencyMs,
        connectedAt: SESSION_CONNECTED_AT,
        updatedAt: Date.now(),
        fps: s.fps,
        paused: s.paused,
        cameraMode: s.cameraMode,
        inputMode,
        liftType: s.liftType,
        scenarioId: s.scenario.id,
        scenarioName: s.scenario.name,
        milestoneTag: s.scenario.milestone_tag,
        phase: s.phase,
        phaseMode: s.guidanceFrame?.phase_mode ?? 'boarding',
        lobbyStatus: s.guidanceFrame?.lobby_status ?? 'CLEAR',
        interventionMode: s.guidanceFrame?.intervention_mode ?? 'reallocate',
        externalLobbyState: s.externalLobbyState,
        activeBypassEvent: s.activeBypassEvent,
        skippedStops: s.skippedStops,
        timeSavedSec: s.timeSavedSec,
        cabinShaftYOffsetM: Math.round(s.cabinShaftYOffsetM * 100) / 100,
        transomCarFloor: s.transomCarFloor ?? s.currentFloor,
        preArrivalSec: Math.ceil(s.preArrivalSec),
        currentFloor: s.currentFloor,
        targetFloor: s.targetFloor,
        doorOpenProgress: s.doorOpenProgress,
        guidanceEnabled: s.guidanceEnabled,
        complianceRate: s.complianceRate,
        playerPersona: s.playerPersona,
        playerInCabin: s.playerInCabin,
        playerXcm: Math.round(s.playerXcm),
        playerYcm: Math.round(s.playerYcm),
        playerYawRad: Math.round(s.playerYawRad * 1000) / 1000,
        playerPitchRad: Math.round(s.playerPitchRad * 1000) / 1000,
        playerRollRad: s.gyroActive ? Math.round(s.playerRollRad * 1000) / 1000 : 0,
        runNumber: s.runNumber,
        hallRequestSelected: s.hallRequestSelected,
        pressedFloors: s.pressedFloors,
        task: s.task,
        einkSubtitle: s.scenario.vlm_tags?.[0]?.quiet_lobby_cue,
        playerEyeHeightM: ARCHETYPE_SPECS[arch].eye_height_m,
        spaceScore: s.spaceScore,
        riders: s.riders,
        shiftAssignments: s.guidanceFrame?.shift_assignments ?? [],
        incomingSpot: s.guidanceFrame?.incoming_spot ?? null,
        clearCorridorPoly: s.guidanceFrame?.clear_corridor_poly ?? [],
        exitCorridorPoly: s.guidanceFrame?.exit_corridor_poly,
        metrics: s.guidanceFrame?.metrics ?? {
          occupancy_pct: 0,
          doorway_clear: true,
          doorway_clearance_cm: 90,
          avg_spacing_cm: 65,
          exit_lane_clear: true,
        },
        activeHint: s.operatorToast?.message ?? s.activeBypassEvent?.headline ?? loopHint,
        qwenDetection,
      };
    },

    setAutoLoopEnabled: (autoLoopEnabled) =>
      set((s) => ({ autoLoopEnabled, restartCountdownSec: autoLoopEnabled ? s.restartCountdownSec : null })),
    setAutoAssistEnabled: (autoAssistEnabled) => set({ autoAssistEnabled, assistInSec: null }),
    setRotateScenarios: (rotateScenarios) => set({ rotateScenarios }),

    notePlayerActivity: (kind = 'action') => {
      if (autoDepth > 0) return;
      const s = get();
      const patch: Partial<GameStoreState> = {};
      if (!s.humanInputThisRun) patch.humanInputThisRun = true;
      if (s.attractMode) patch.attractMode = false;
      if (kind === 'action') {
        idleAcc = 0;
        if (s.idleSec !== 0) patch.idleSec = 0;
        if (s.assistInSec !== null) patch.assistInSec = null;
      }
      if (Object.keys(patch).length > 0) set(patch);
    },

    performNextAction: () => {
      const s = get();
      track('action');
      switch (deriveNextAction(s)) {
        case 'call':
          s.callLift();
          break;
        case 'glide':
        case 'shift':
          s.snapPlayerToSpot();
          break;
        case 'press':
          s.pressInteriorFloor(1);
          break;
        case 'restart':
          s.restartNow();
          break;
        default:
          break;
      }
    },

    restartNow: () => {
      track('action');
      if (get().restartPending) return;
      void get().startNewRun();
    },

    toggleAutoRestartPause: () => {
      track('presence');
      set((s) => ({ autoRestartPaused: !s.autoRestartPaused }));
    },

    setAutoRestartPaused: (autoRestartPaused) => {
      set({ autoRestartPaused });
    },

    setGyroActive: (gyroActive) => {
      set((s) => ({
        gyroActive,
        yawAutoAlignTarget: gyroActive ? null : s.yawAutoAlignTarget,
      }));
    },

    holdLoop: (source, ms) => {
      const fallback = LOOP_TIMING.holdMs[source as keyof typeof LOOP_TIMING.holdMs] ?? 60000;
      const dur = ms ?? fallback;
      set((s) => ({
        loopHolds: { ...s.loopHolds, [source]: dur === Infinity ? Number.MAX_SAFE_INTEGER : Date.now() + dur },
        loopHeld: true,
      }));
    },

    releaseLoop: (source) => {
      const s = get();
      if (!(source in s.loopHolds)) return;
      const next = { ...s.loopHolds };
      delete next[source];
      set({ loopHolds: next, loopHeld: Object.keys(next).length > 0 });
    },
  };
});
