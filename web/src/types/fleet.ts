import type { ScreenFit } from '../vr/screenFit';
import type {
  HallRequestType,
  BypassEventBanner,
  ExternalLobbyState,
  GuidanceMetrics,
  InputMode,
  InterventionMode,
  LiftClassId,
  LobbyStatus,
  MilestoneTag,
  PlayerPersona,
  RiderArchetype,
  RiderEntity,
  ScenarioId,
  ShiftAssignment,
  IncomingSpot,
  SolverPhaseMode,
} from './contract';

export type ClientDeviceMode =
  | 'desktop-3d'
  | 'mobile-touch'
  | 'mobile-vr-stereo'
  | 'mobile-webxr'
  | 'sim-bot';

export type GamePhase =
  | 'lobby'
  | 'pre_arrival'
  | 'wait_next'
  | 'doors_open'
  | 'boarding'
  | 'riding'
  | 'mid_ride_shift'
  | 'debrief';

export type CameraMode = 'first_person' | 'cutaway' | 'overhead_tof';

export interface QwenDetectionTelemetry {
  id?: string;
  timestamp_ms?: number;
  provider: string;
  model?: string | null;
  fallback_reason?: string | null;
  item?: string;
  object_label: string;
  footprint_class?: string;
  extra_clearance_cm: number;
  applied_clearance_cm?: number;
  preferred_zone?: string;
  quiet_lobby_cue?: string;
  bbox_2d?: [number, number, number, number];
  bbox_source?: 'qwen' | 'sprite_contour' | 'estimated';
  confidence?: number;
  latency_ms?: number;
  width_cm?: number;
  height_cm?: number;
  image_data_url?: string | null;
}

export interface CabinDetectedObject {
  label: string;
  category: 'person' | 'elderly' | 'wheelchair' | 'stroller' | 'luggage' | 'model' | 'cart' | 'unknown';
  bbox_2d: [number, number, number, number];
  confidence: number;
  extra_clearance_cm: number;
}

export interface CabinScanResult {
  id: string;
  timestamp_ms: number;
  device_id?: string | null;
  scenario_id?: string | null;
  lift_type: LiftClassId;
  floor: number;
  objects: CabinDetectedObject[];
  doorway_clear?: boolean | null;
  summary?: string | null;
  latency_ms: number;
  image_data_url: string;
  provider: string;
  model?: string | null;
  fallback_reason?: string | null;
}

export interface DeviceTelemetry {
  screenGap?: { fit: ScreenFit; pct: number; configured: boolean };
  runNumber?: number;
  playerRollRad?: number;
  hallRequestSelected?: HallRequestType | null;
  pressedFloors?: number[];
  einkSubtitle?: string;
  task?: import('../engine/interactiveRide').TaskView | null;
  vr?: {
    practiceSpot?: [number, number];
    title: string | null;
    detail?: string | null;
    gaze: string | null;
    progress: number;
    audio: 'muted' | 'running' | 'waiting';
    fov: number;
  };
  deviceId: string;
  deviceName: string;
  mode: ClientDeviceMode;
  isSimulated?: boolean;
  isBackendDirect?: boolean;
  backendStatus?: 'live_sim' | 'local_engine' | 'connecting' | 'disconnected';
  backendSessionId?: string;
  solverLatencyMs?: number;
  connectedAt: number;
  updatedAt: number;
  fps: number;
  paused: boolean;
  cameraMode: CameraMode;
  inputMode: InputMode;
  liftType: LiftClassId;
  scenarioId: ScenarioId;
  scenarioName: string;
  milestoneTag?: MilestoneTag;
  phase: GamePhase;
  phaseMode: SolverPhaseMode;
  lobbyStatus: LobbyStatus;
  interventionMode?: InterventionMode;
  externalLobbyState?: ExternalLobbyState;
  activeBypassEvent?: BypassEventBanner | null;
  skippedStops?: number;
  timeSavedSec?: number;
  cabinShaftYOffsetM?: number;
  transomCarFloor?: number;
  preArrivalSec: number;
  currentFloor: number;
  targetFloor: number;
  doorOpenProgress: number;
  guidanceEnabled: boolean;
  complianceRate: number;
  playerPersona: PlayerPersona;
  playerInCabin: boolean;
  playerXcm: number;
  playerYcm: number;
  playerYawRad: number;
  playerPitchRad: number;
  playerEyeHeightM: number;
  spaceScore: number;
  riders: RiderEntity[];
  shiftAssignments: ShiftAssignment[];
  incomingSpot: IncomingSpot | null;
  clearCorridorPoly: [number, number][];
  exitCorridorPoly?: [number, number][];
  metrics: GuidanceMetrics;
  activeHint?: string | null;
  qwenDetection?: QwenDetectionTelemetry | null;
}

export interface DevicePreviewFrame {
  imageDataUrl: string;
  updatedAt: number;
}

export interface FleetDeviceRecord {
  telemetry: DeviceTelemetry;
  preview: DevicePreviewFrame | null;
}

export type GapCommand =
  | { kind: 'adjust_vr_gap'; fit: ScreenFit; direction: -1 | 1 }
  | { kind: 'restore_vr_gap'; fit: ScreenFit; pct: number };

export type AdminCommandAction =
  | GapCommand
  | {
      kind: 'force_scenario';
      scenarioId: ScenarioId;
      liftType?: LiftClassId;
      persona?: PlayerPersona;
      startFloor?: number;
      preferMission?: boolean;
    }
  | {
      kind: 'set_lift_class';
      liftType: LiftClassId;
    }
  | {
      kind: 'set_persona';
      persona: PlayerPersona;
    }
  | {
      kind: 'set_guidance';
      enabled: boolean;
    }
  | {
      kind: 'set_compliance';
      complianceRate: number;
    }
  | {
      kind: 'set_camera';
      cameraMode: CameraMode;
    }
  | {
      kind: 'new_run';
    }
  | {
      kind: 'pause';
      paused: boolean;
    }
  | {
      kind: 'inject_event';
      eventType:
        | 'wheelchair_pickup'
        | 'stroller_pickup'
        | 'elderly_pickup'
        | 'trapped_exit'
        | 'fragile_model'
        | 'service_cart'
        | 'stubborn_npc';
    }
  | {
      kind: 'send_toast';
      message: string;
    }
  | {
      kind: 'rename_device';
      deviceName: string;
    }
  | {
      kind: 'recenter_vr';
    };

export interface AdminCommandMessage {
  type: 'admin_command';
  commandId: string;
  targetDeviceId: string; // specific deviceId or 'ALL'
  sentAt: number;
  action: AdminCommandAction;
}

export interface FleetLogEntry {
  id: string;
  timestamp: number;
  deviceId: string;
  deviceName: string;
  category: 'join' | 'leave' | 'command' | 'milestone' | 'debrief';
  summary: string;
}

export interface InjectedObstacleMeta {
  archetype: RiderArchetype;
  label: string;
}
