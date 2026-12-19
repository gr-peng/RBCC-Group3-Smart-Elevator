import { DEFAULT_LIFT_SPEC, type LiftClassId, type LiftClassSpec } from '../engine/liftSpecs';

export type { LiftClassId, LiftClassSpec };

/**
 * Anonymous 3-Icon Hall Pad categories (zero identity/login).
 * - comfort: Everyday riders maximizing personal spacing
 * - luggage: Bulky suitcases, fragile models, families with child/stroller, carts
 * - wheelchair: Priority mobility (wheelchair users, elderly with cane/walker)
 */
export type HallRequestType = 'comfort' | 'luggage' | 'wheelchair';

/**
 * Rich diverse rider & prop archetypes modeled in 3D and solved in localSolver.ts
 */
export type RiderArchetype =
  | 'commuter'
  | 'luggage'
  | 'fragile_model'
  | 'parent_child'
  | 'stroller'
  | 'elderly_cane'
  | 'elderly_walker'
  | 'wheelchair'
  | 'delivery_cart';

/** Playable player personas (rollable randomly or manually selectable) */
export type PlayerPersona =
  | 'commuter'
  | 'luggage'
  | 'parent_child'
  | 'stroller'
  | 'elderly'
  | 'wheelchair';

export type InputMode = 'sim' | 'cv_fullscale' | 'cv_tabletop' | 'cv_replay' | 'hybrid';

export type MilestoneTag = 'S1' | 'S2.1' | 'S2.2' | 'S3';

export type ExternalLobbyState = 'idle' | 'waiting' | 'departed_cancelled';

export type InterventionMode = 'reallocate' | 'standby_no_intervention';

export type LobbyStatus = 'CLEAR' | 'SHIFTING' | 'EXITING' | 'FULL';

export type SolverPhaseMode = 'boarding' | 'alighting' | 'exchange';

export type ScenarioId =
  | 's1_no_intervention'
  | 'empty_light'
  | 'vienna_door_hog'
  | 'step_out_back'
  | 'fragile_delivery'
  | 'trapped_exit'
  | 'two_way_exchange'
  | 'mid_ride_wheelchair'
  | 'elderly_handrail'
  | 'family_stroller'
  | 'bulky_luggage_cart'
  | 'partial_compliance'
  | 'truly_full_wait_next'
  | 'skip_full_onboard'
  | 'skip_empty_lobby'
  | 'jev_adaptive_75';

export interface ArchetypeSpec {
  id: RiderArchetype;
  label: string;
  hallRequestType: HallRequestType;
  radius_cm: number;
  lane_width_cm: number;
  eye_height_m: number;
  walk_speed_mps: number;
  max_shift_cm: number;
  prefer_handrail: boolean;
  needs_panel_access: boolean;
  extra_clearance_cm: number;
}

export const ARCHETYPE_SPECS: Record<RiderArchetype, ArchetypeSpec> = {
  commuter: {
    id: 'commuter',
    label: 'Everyday Commuter',
    hallRequestType: 'comfort',
    radius_cm: 24,
    lane_width_cm: 55,
    eye_height_m: 1.62,
    walk_speed_mps: 1.25,
    max_shift_cm: 50,
    prefer_handrail: false,
    needs_panel_access: false,
    extra_clearance_cm: 0,
  },
  luggage: {
    id: 'luggage',
    label: 'Traveler with 28" Suitcase',
    hallRequestType: 'luggage',
    radius_cm: 33,
    lane_width_cm: 75,
    eye_height_m: 1.62,
    walk_speed_mps: 1.0,
    max_shift_cm: 40,
    prefer_handrail: false,
    needs_panel_access: false,
    extra_clearance_cm: 10,
  },
  fragile_model: {
    id: 'fragile_model',
    label: 'Fragile Architecture Model',
    hallRequestType: 'luggage',
    radius_cm: 36,
    lane_width_cm: 78,
    eye_height_m: 1.62,
    walk_speed_mps: 0.9,
    max_shift_cm: 35,
    prefer_handrail: false,
    needs_panel_access: false,
    extra_clearance_cm: 20,
  },
  parent_child: {
    id: 'parent_child',
    label: 'Parent with Young Child',
    hallRequestType: 'luggage',
    radius_cm: 32,
    lane_width_cm: 75,
    eye_height_m: 1.62,
    walk_speed_mps: 0.95,
    max_shift_cm: 40,
    prefer_handrail: false,
    needs_panel_access: false,
    extra_clearance_cm: 8,
  },
  stroller: {
    id: 'stroller',
    label: 'Parent with Baby Stroller',
    hallRequestType: 'luggage',
    radius_cm: 38,
    lane_width_cm: 80,
    eye_height_m: 1.60,
    walk_speed_mps: 0.85,
    max_shift_cm: 32,
    prefer_handrail: false,
    needs_panel_access: false,
    extra_clearance_cm: 12,
  },
  elderly_cane: {
    id: 'elderly_cane',
    label: 'Elderly Rider (Cane)',
    hallRequestType: 'wheelchair',
    radius_cm: 30,
    lane_width_cm: 70,
    eye_height_m: 1.50,
    walk_speed_mps: 0.65,
    max_shift_cm: 20,
    prefer_handrail: true,
    needs_panel_access: false,
    extra_clearance_cm: 10,
  },
  elderly_walker: {
    id: 'elderly_walker',
    label: 'Elderly Rider (Rollator Walker)',
    hallRequestType: 'wheelchair',
    radius_cm: 35,
    lane_width_cm: 75,
    eye_height_m: 1.48,
    walk_speed_mps: 0.58,
    max_shift_cm: 15,
    prefer_handrail: true,
    needs_panel_access: false,
    extra_clearance_cm: 12,
  },
  wheelchair: {
    id: 'wheelchair',
    label: 'Wheelchair Rider',
    hallRequestType: 'wheelchair',
    radius_cm: 40,
    lane_width_cm: 85,
    eye_height_m: 1.15,
    walk_speed_mps: 0.9,
    max_shift_cm: 20,
    prefer_handrail: false,
    needs_panel_access: true,
    extra_clearance_cm: 15,
  },
  delivery_cart: {
    id: 'delivery_cart',
    label: 'Hospital / Airport Service Cart',
    hallRequestType: 'luggage',
    radius_cm: 40,
    lane_width_cm: 85,
    eye_height_m: 1.62,
    walk_speed_mps: 0.8,
    max_shift_cm: 30,
    prefer_handrail: false,
    needs_panel_access: false,
    extra_clearance_cm: 15,
  },
};

export function personaToArchetype(persona: PlayerPersona): RiderArchetype {
  switch (persona) {
    case 'commuter':
      return 'commuter';
    case 'luggage':
      return 'fragile_model';
    case 'parent_child':
      return 'parent_child';
    case 'stroller':
      return 'stroller';
    case 'elderly':
      return 'elderly_cane';
    case 'wheelchair':
      return 'wheelchair';
  }
}

export function personaToHallRequest(persona: PlayerPersona): HallRequestType {
  return ARCHETYPE_SPECS[personaToArchetype(persona)].hallRequestType;
}

/**
 * Single Source of Truth Coordinate Conversion (Plan 03 Section 2).
 * Extended parametrically for all 4 Lift Classes while preserving exact
 * `(x_cm - 80) / 100` and `(70 - y_cm) / 100` for Standard 160x140 cm.
 */
export function cmToThree(
  x_cm: number,
  y_cm: number,
  spec: LiftClassSpec = DEFAULT_LIFT_SPEC,
): [number, number, number] {
  return [(x_cm - spec.width_cm / 2) / 100, 0, (spec.depth_cm / 2 - y_cm) / 100];
}

export function threeToCm(
  x_m: number,
  z_m: number,
  spec: LiftClassSpec = DEFAULT_LIFT_SPEC,
): [number, number] {
  return [
    Math.round(x_m * 100 + spec.width_cm / 2),
    Math.round(spec.depth_cm / 2 - z_m * 100),
  ];
}

// ============================================================================
// Shared Plan 03 Channel A (WebSocket) & Channel B (REST) Data Contracts
// ============================================================================

export interface RiderEntity {
  id: string;
  /** Plan 03 base class for CV compatibility */
  cls: 'person' | 'luggage' | 'wheelchair';
  /** Rich frontend archetype */
  archetype: RiderArchetype;
  label?: string;
  x_cm: number;
  y_cm: number;
  target_x_cm?: number;
  target_y_cm?: number;
  yaw_rad?: number;
  radius_cm: number;
  extra_clearance_cm?: number;
  compliant: boolean;
  /** True when non-compliant rider stares down at phone */
  staring_phone?: boolean;
  /** True if rider is in the cabin vs waiting in lobby */
  in_cabin: boolean;
  /** Floor where this rider plans to exit */
  dest_floor: number;
  /** Optional bonded group id (e.g. parent + young child never split) */
  group_id?: string;
  /** Visual garment tone index */
  color_variant?: number;
  /** Optional backpack prop for commuters */
  has_backpack?: boolean;
  source: InputMode;
  is_player?: boolean;
  exiting_now?: boolean;
}

export interface ShiftAssignment {
  rider_id: string;
  from_xy: [number, number];
  to_xy: [number, number];
  shift_cm: number;
  reason?: 'make_room' | 'exit_part' | 'handrail_anchor' | 'group_keep';
  group_id?: string;
}

export interface IncomingSpot {
  x_cm: number;
  y_cm: number;
  radius_cm: number;
  label: string;
  corridor_width_cm: number;
  archetype?: RiderArchetype;
}

export interface GuidanceMetrics {
  occupancy_pct: number;
  doorway_clear: boolean;
  doorway_clearance_cm: number;
  avg_spacing_cm: number;
  exit_lane_clear: boolean;
}

export interface JevDecisionPayload {
  occupancyPct: number;
  trafficLevel: 'normal' | 'moderate' | 'peak';
  usableSpaceCm: number;
  boardingNeedLabel: string;
  boardingBenefitScore: number;
  onboardDelayCostSec: number;
  onboardRiderCount: number;
  jevScore: number;
  recommendation: 'stop' | 'skip';
  reason: string;
}

export interface BypassEventBanner {
  floor: number;
  kind: 'skip_full' | 'skip_empty_lobby' | 'lobby_full_passby' | 'jev_skip' | 'jev_stop';
  headline: string;
  detail: string;
  timeSavedSec: number;
  jevDecision?: JevDecisionPayload;
  expiresAt: number;
}

export interface GuidanceFrame {
  event: 'guidance_frame';
  source: InputMode;
  timestamp_ms: number;
  solver_latency_ms: number;
  lift_type: LiftClassId;
  phase_mode: SolverPhaseMode;
  lobby_status: LobbyStatus;
  intervention_mode: InterventionMode;
  pre_arrival_sec: number;
  riders: RiderEntity[];
  shift_assignments: ShiftAssignment[];
  incoming_spot: IncomingSpot | null;
  clear_corridor_poly: [number, number][];
  exit_corridor_poly?: [number, number][];
  metrics: GuidanceMetrics;
  /** Compact rows x cols array of 0-255 anonymized ToF occupancy intensities */
  privacy_blob_grid: number[][] | null;
}

export interface HallRequestEvent {
  event: 'hall_request';
  session_id: string;
  floor: number;
  direction: 'down' | 'up';
  request_type: HallRequestType;
  archetype?: RiderArchetype;
  lift_type?: LiftClassId;
  timestamp_ms: number;
}

export interface PlayerStateEvent {
  event: 'player_state';
  in_cabin: boolean;
  x_cm: number;
  y_cm: number;
  yaw_rad: number;
  pitch_rad?: number;
  persona: PlayerPersona;
  pressed_floor: number | null;
}

export interface ControlConfigEvent {
  event: 'control_config';
  input_mode: InputMode;
  guidance_enabled: boolean;
  compliance_rate: number;
  lift_type?: LiftClassId;
}

export interface MidRideStopEvent {
  floor: number;
  title: string;
  kind:
    | 'pickup'
    | 'trapped_exit'
    | 'two_way_exchange'
    | 'skip_full'
    | 'skip_empty_lobby'
    | 'jev_adaptive';
  exiting_rider_ids: string[];
  boarding_riders: Omit<RiderEntity, 'in_cabin'>[];
  request_type: HallRequestType;
  pre_arrival_sec: number;
  jev_decision?: JevDecisionPayload;
  caller_leaves_before_arrival?: boolean;
}

export interface ScenarioConfig {
  id: ScenarioId;
  name: string;
  story: string;
  lift_type: LiftClassId;
  start_floor: number;
  destination_floor: number;
  player_persona: PlayerPersona;
  recommended_compliance: number;
  lobby_companions: RiderEntity[];
  initial_cabin_riders: RiderEntity[];
  mid_ride_stops: MidRideStopEvent[];
  starts_full_wait_next?: boolean;
  animate_shaft_passby?: boolean;
  starts_in_cabin?: boolean;
  player_spawn_cm?: [number, number];
  default_camera_mode?: 'first_person' | 'cutaway' | 'overhead_tof';
  milestone_tag?: MilestoneTag;
  vlm_tags?: TriageObjectResponse[];
}

export interface TriageObjectResponse {
  object_label: string;
  footprint_class: 'bulky_standard' | 'bulky_fragile' | 'family_stroller' | 'mobility_aid' | 'service_cart';
  extra_clearance_cm: number;
  preferred_zone: 'back_corner' | 'handrail_wall' | 'door_to_panel' | 'deep_bay';
  quiet_lobby_cue: string;
}

export interface RunTelemetrySummary {
  scenario_id: ScenarioId;
  scenario_name: string;
  lift_type: LiftClassId;
  player_persona: PlayerPersona;
  guidance_enabled: boolean;
  compliance_rate: number;
  floors_traversed: number;
  stops_completed: number;
  player_followed_ring: boolean;
  avg_doorway_clearance_cm: number;
  avg_spacing_cm: number;
  max_shift_cm: number;
  wheelchair_or_priority_boarded: boolean;
  exits_unblocked: number;
  total_exits: number;
  skipped_cars: number;
  skipped_stops: number;
  time_saved_sec: number;
  space_score: number;
}

export interface DebriefResponse {
  provider?: string;
  shift_cm?: number;
  space_score: number;
  headline: string;
  summary: string;
  baseline_delta_spacing_cm: number;
  baseline_delta_boarding_pct: number;
  is_sample: boolean;
}

export interface BacktestComplianceBucket {
  compliance_pct: number;
  everyday_spacing_baseline_cm: number;
  everyday_spacing_guided_cm: number;
  luggage_clear_baseline_pct: number;
  luggage_clear_guided_pct: number;
  wheelchair_fit_baseline_pct: number;
  wheelchair_fit_guided_pct: number;
  exit_unblocked_baseline_pct: number;
  exit_unblocked_guided_pct: number;
}

export interface BacktestDataset {
  is_sample: boolean;
  note: string;
  trials_per_bucket: number;
  generated_at: string;
  buckets: BacktestComplianceBucket[];
  by_lift_class: {
    lift_type: LiftClassId;
    label: string;
    baseline_first_car_pct: number;
    guided_first_car_pct: number;
  }[];
}
