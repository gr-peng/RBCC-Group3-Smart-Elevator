import type { GuidanceFrame as WireFrame } from '../../../../shared/v1';
import { getScenarioDefinition } from '../../engine/scenarioGenerator';
import { ARCHETYPE_SPECS, type BypassEventBanner, type ScenarioId } from '../../types/contract';
import type {
  CabinScanResult,
  DeviceTelemetry,
  GamePhase,
  QwenDetectionTelemetry,
} from '../../types/fleet';
import { cases, guidance } from './liveContract';

export interface BackendSessionSummary {
  session_id: string;
  clients: number;
  has_driver: boolean;
  title: string | null;
  milestone_tag?: DeviceTelemetry['milestoneTag'];
  frame: WireFrame;
}

export interface BackendHealthSnapshot {
  online: boolean;
  inputMode?: string;
  npcPolicy?: string;
  model?: string;
  qwenState?: string;
  fps?: number;
  sessionCount: number;
  sessions: BackendSessionSummary[];
  detections: QwenDetectionTelemetry[];
  cabinScans: CabinScanResult[];
  checkedAt: number;
}

/**
 * Polls FastAPI `/api/health`, `/api/sessions`, `/api/ai/detections`, and `/api/ai/cabin-scans`.
 * Silently reports offline if the Python backend is not running so `/admin`
 * continues operating smoothly in local multi-tab or demo-fleet mode.
 */
export async function fetchBackendStatus(signal?: AbortSignal): Promise<BackendHealthSnapshot> {
  const checkedAt = Date.now();
  try {
    let [healthRes, sessionsRes, detectionsRes, scansRes] = await Promise.all([
      fetch('/api/health', { signal, cache: 'no-store' }),
      fetch('/api/sessions', { signal, cache: 'no-store' }),
      fetch('/api/ai/detections', { signal, cache: 'no-store' }),
      fetch('/api/ai/cabin-scans', { signal, cache: 'no-store' }),
    ]);

    // The paired LAN gateway exposes only the game health endpoint.
    if (healthRes.status === 404) {
      healthRes = await fetch('/health', { signal, cache: 'no-store' });
    }
    if (!healthRes.ok) {
      return { online: false, sessionCount: 0, sessions: [], detections: [], cabinScans: [], checkedAt };
    }

    const healthJson = await healthRes.json().catch(() => null);
    if (!healthJson || healthJson.ok !== true) {
      return { online: false, sessionCount: 0, sessions: [], detections: [], cabinScans: [], checkedAt };
    }

    let sessions: BackendSessionSummary[] = [];
    if (sessionsRes.ok) {
      const sessionsJson = await sessionsRes.json().catch(() => null);
      if (Array.isArray(sessionsJson?.sessions)) {
        sessions = sessionsJson.sessions;
      }
    }

    let detections: QwenDetectionTelemetry[] = [];
    if (detectionsRes.ok) {
      const detectionsJson = await detectionsRes.json().catch(() => null);
      if (Array.isArray(detectionsJson?.detections)) {
        detections = detectionsJson.detections;
      }
    }

    let cabinScans: CabinScanResult[] = [];
    if (scansRes.ok) {
      const scansJson = await scansRes.json().catch(() => null);
      if (Array.isArray(scansJson?.scans)) {
        cabinScans = scansJson.scans;
      }
    }

    return {
      online: true,
      inputMode: typeof healthJson.input_mode === 'string' ? healthJson.input_mode : 'sim',
      npcPolicy: typeof healthJson.npc_policy === 'string' ? healthJson.npc_policy : 'rules',
      model: typeof healthJson.model === 'string' ? healthJson.model : undefined,
      qwenState: typeof healthJson.qwen_state === 'string' ? healthJson.qwen_state : undefined,
      fps: typeof healthJson.fps === 'number' ? healthJson.fps : undefined,
      sessionCount: typeof healthJson.sessions === 'number' ? healthJson.sessions : sessions.length,
      sessions,
      detections,
      cabinScans,
      checkedAt,
    };
  } catch {
    return { online: false, sessionCount: 0, sessions: [], detections: [], cabinScans: [], checkedAt };
  }
}

/**
 * Converts a live FastAPI `Room` frame into a `DeviceTelemetry` record so `/admin`
 * can monitor direct/headless backend sessions alongside browser `/ws/relay` clients.
 */
export function backendSessionToTelemetry(session: BackendSessionSummary): DeviceTelemetry {
  const f = session.frame;
  const g = guidance(f);
  const scenarioId: ScenarioId =
    f.mission ?? (f.scenario_id != null ? cases[f.scenario_id - 1] : undefined) ?? 'empty_light';
  const def = getScenarioDefinition(scenarioId);
  const me = f.riders.find((r) => r.id === 'player');
  const stop = Boolean(me) && (f.phase === 'pre_arrival' || f.phase === 'exchange');
  const phase: GamePhase =
    f.phase === 'idle'
      ? 'lobby'
      : stop
        ? 'mid_ride_shift'
        : f.phase === 'travel'
          ? 'riding'
          : f.phase === 'arrived'
            ? 'debrief'
            : f.phase === 'wait_next'
              ? 'wait_next'
              : f.phase === 'pre_arrival'
                ? 'pre_arrival'
                : 'doors_open';

  const decisions = f.decisions ?? [];
  const decision = decisions.find((d) => d.floor === f.floor);
  const skips = decisions.filter((d) => d.kind !== 'jev_stop');
  const now = Date.now();
  let activeBypassEvent: BypassEventBanner | null = decision
    ? { ...decision, expiresAt: now + 4500 }
    : null;
  if (!activeBypassEvent && scenarioId === 'truly_full_wait_next' && f.phase === 'wait_next') {
    const fStr = String(f.floor).padStart(2, '0');
    activeBypassEvent = {
      floor: f.floor,
      kind: 'lobby_full_passby',
      headline: `F${fStr} BYPASSED · FULL CAR 1 PASSING`,
      detail: 'Full car gliding past without stopping · Car 2 dispatched',
      timeSavedSec: 12,
      expiresAt: now + 4500,
    };
  }

  const spaceScore =
    f.metrics.doorway_clear === null
      ? 72
      : Math.min(
          99,
          Math.round(
            (f.metrics.doorway_clear ? 40 : 12) +
              Math.max(8, Math.min(35, (f.metrics.avg_spacing_cm * 35) / 72)) +
              (f.guidance_enabled ? 15 : 0) +
              (me ? 8 : 4),
          ),
        );

  const playerPersona: DeviceTelemetry['playerPersona'] =
    me?.persona === 'comfort'
      ? 'commuter'
      : me?.persona === 'family'
        ? 'parent_child'
        : me?.persona === 'cart'
          ? 'luggage'
          : (me?.persona ?? 'commuter');

  const arch =
    playerPersona === 'parent_child'
      ? 'parent_child'
      : playerPersona === 'elderly'
        ? 'elderly_cane'
        : playerPersona;

  return {
    deviceId: `fastapi-${session.session_id}`,
    deviceName: `FastAPI · ${session.session_id}`,
    mode: 'desktop-3d',
    isBackendDirect: true,
    backendStatus: 'live_sim',
    backendSessionId: session.session_id,
    solverLatencyMs: f.solver_latency_ms,
    connectedAt: f.timestamp_ms || now,
    updatedAt: now,
    fps: 15,
    paused: false,
    cameraMode: 'cutaway',
    inputMode: 'sim',
    liftType: f.lift_type,
    scenarioId,
    scenarioName: session.title || def.name,
    milestoneTag: session.milestone_tag ?? def.milestoneTag,
    phase,
    phaseMode: g.phase_mode,
    lobbyStatus: g.lobby_status,
    interventionMode: g.intervention_mode,
    externalLobbyState: f.external_lobby ?? 'idle',
    activeBypassEvent,
    skippedStops: skips.length,
    timeSavedSec: skips.reduce((sum, d) => sum + d.timeSavedSec, 0),
    cabinShaftYOffsetM: 0,
    transomCarFloor: f.floor,
    preArrivalSec: Math.ceil(f.pre_arrival_sec || f.wait_next_sec || 0),
    currentFloor: f.floor,
    targetFloor: 1,
    doorOpenProgress: f.doors_open ? 1 : 0,
    guidanceEnabled: f.guidance_enabled,
    complianceRate: f.compliance_rate,
    playerPersona,
    playerInCabin: Boolean(me),
    playerXcm: Math.round(me?.x_cm ?? 80),
    playerYcm: Math.round(me?.y_cm ?? -80),
    playerYawRad: f.player_view?.yaw_rad ?? (me ? Math.PI : 0),
    playerPitchRad: f.player_view?.pitch_rad ?? 0,
    playerEyeHeightM: ARCHETYPE_SPECS[arch].eye_height_m,
    spaceScore,
    riders: g.riders,
    shiftAssignments: g.shift_assignments,
    incomingSpot: g.incoming_spot,
    clearCorridorPoly: g.clear_corridor_poly,
    exitCorridorPoly: g.exit_corridor_poly,
    metrics: g.metrics,
    activeHint: session.has_driver ? 'Live FastAPI session (driver connected)' : 'Read-only FastAPI session',
  };
}
