import type { GuidanceFrame as Frame, HallRequestEvent, Mission, Persona, Rider } from '../../../../shared/v1';
import { getScenarioDefinition, type GenerateScenarioOptions } from '../../engine/scenarioGenerator';
import {
  ARCHETYPE_SPECS, personaToHallRequest, type GuidanceFrame, type PlayerPersona,
  type RiderEntity, type RiderArchetype, type MidRideStopEvent, type ScenarioConfig, type ScenarioId, type HallRequestType,
} from '../../types/contract';

export const cases: ScenarioId[] = [
  'empty_light', 'vienna_door_hog', 'trapped_exit', 'two_way_exchange',
  'mid_ride_wheelchair', 'elderly_handrail', 'family_stroller', 'bulky_luggage_cart',
  'partial_compliance', 'truly_full_wait_next',
];

const actors: Record<Persona, RiderArchetype> = {
  comfort: 'commuter', family: 'parent_child', cart: 'delivery_cart', elderly: 'elderly_cane',
  luggage: 'luggage', wheelchair: 'wheelchair', stroller: 'stroller',
};
const players: Record<Persona, PlayerPersona> = {
  comfort: 'commuter', family: 'parent_child', cart: 'luggage', elderly: 'elderly',
  luggage: 'luggage', wheelchair: 'wheelchair', stroller: 'stroller',
};
export const persona = (p: PlayerPersona): Persona =>
  p === 'commuter' ? 'comfort' : p === 'parent_child' ? 'family' : p;

// Preserve the precise footprint for the selected pad, e.g. stroller vs. suitcase.
export function selectedPlayer(p: PlayerPersona, pad: HallRequestType): PlayerPersona {
  return personaToHallRequest(p) === pad ? p : players[pad];
}

export const missions = [
  { key: 's1', id: 'vienna_door_hog', tag: 'S1', label: 'Make room', note: 'F8 · Step left for the wheelchair when prompted.' },
  { key: 'step', id: 'step_out_back', tag: 'S1', label: 'Step Out, Step Back', note: 'F8 · Step aside for two riders. F5 · Make room for a stroller.' },
  { key: 'delivery', id: 'fragile_delivery', tag: 'S1', label: 'The Fragile Delivery', note: 'Turn the model to fit the gap and deliver it at F1.' },
  { key: 'clear', id: 's1_no_intervention', tag: 'S1', label: 'Clear path', note: 'The door is clear. Watch for a ride without any cues.' },
  { key: 's2', id: 'skip_full_onboard', tag: 'S2.1', label: 'Full car', note: 'F8 · Check for space. F5 · Let a rider out.' },
  { key: 'wait', id: 'truly_full_wait_next', tag: 'S2.1', label: 'Wait for next', note: 'Wait in the lobby until the next car arrives.' },
  { key: 'empty', id: 'skip_empty_lobby', tag: 'S2.2', label: 'Caller leaves', note: 'Watch the waiting zone outside the lift at F8.' },
  { key: 's3', id: 'jev_adaptive_75', tag: 'S3', label: 'JEV decisions', note: 'F8 · Suitcase. F5 · Wheelchair. JEV uses a simulated 75% load.' },
] as const satisfies ReadonlyArray<{ key: string; id: Mission; tag: string; label: string; note: string }>;

export type Preset = {
  mission?: Mission; spawn?: [number, number]; milestone_tag?: ScenarioConfig['milestone_tag'];
  scenario_id: number; title: string; story: string; floor: number; lift_type: Frame['lift_type'];
  persona: Persona; compliance_rate: number; seed: number; hall_request: HallRequestEvent;
  riders: Array<Pick<Rider, 'id' | 'persona' | 'x_cm' | 'y_cm' | 'destination' | 'compliant' | 'group_id'>>;
  stops: { floor: number; kind?: MidRideStopEvent['kind']; exiting: string[]; boarding: Persona[] }[];
};

export function scenarioBody(opts: GenerateScenarioOptions, seed?: number) {
  return {
    scenario_id: opts.scenarioId ? cases.indexOf(opts.scenarioId) + 1 : undefined,
    floor: opts.startFloor, lift_type: opts.liftType, compliance_rate: opts.complianceRate,
    persona: opts.persona && persona(opts.persona), seed,
  };
}

function avatar(r: Preset['riders'][number] & Partial<Rider>, i: number): RiderEntity {
  const archetype = actors[r.persona];
  const spec = ARCHETYPE_SPECS[archetype];
  return {
    id: r.id, archetype, cls: archetype === 'wheelchair' ? 'wheelchair' :
      spec.hallRequestType === 'luggage' ? 'luggage' : 'person',
    source: 'sim', x_cm: r.x_cm, y_cm: r.y_cm, radius_cm: r.radius_cm ?? spec.radius_cm,
    in_cabin: r.y_cm >= 0, yaw_rad: r.action === 'board' || r.action === 'wait' ? Math.PI : undefined,
    dest_floor: r.destination, compliant: r.compliant, group_id: r.group_id ?? undefined,
    staring_phone: !r.compliant && archetype === 'commuter', exiting_now: r.action === 'exit',
    color_variant: Number(r.id.split('_').pop()) || i,
  };
}

export function scenarioConfig(s: Preset): ScenarioConfig {
  const id = s.mission ?? cases[s.scenario_id - 1];
  if (!id || !s.hall_request || !s.stops || !s.riders) throw new Error('Unexpected scenario response');
  const def = getScenarioDefinition(id);
  return {
    starts_in_cabin: !!s.spawn, player_spawn_cm: s.spawn,
    milestone_tag: s.milestone_tag ?? def.milestoneTag,
    starts_full_wait_next: id === 'truly_full_wait_next',
    animate_shaft_passby: id === 'truly_full_wait_next',
    id, name: s.title || def.name, story: s.story, lift_type: s.lift_type, player_persona: players[s.persona],
    start_floor: s.floor, destination_floor: 1, recommended_compliance: s.compliance_rate,
    initial_cabin_riders: s.riders.map(avatar), lobby_companions: [],
    mid_ride_stops: s.stops.map(st => ({
      floor: st.floor, title: 'Stop at F' + st.floor,
      kind: st.kind ?? (st.exiting.length ? (st.boarding.length ? 'two_way_exchange' : 'trapped_exit') : 'pickup'),
      exiting_rider_ids: st.exiting, pre_arrival_sec: 6,
      request_type: personaToHallRequest(players[st.boarding[0] ?? 'comfort']),
      boarding_riders: st.boarding.map((p, i) => avatar({
        id: 'next_' + i, persona: p, x_cm: 0, y_cm: -80, destination: 1, compliant: true, group_id: null,
      }, i)),
    })),
  };
}

export function guidance(f: Frame): GuidanceFrame {
  const { occupancy_pct, avg_spacing_cm, doorway_clear } = f.metrics;
  return {
    event: 'guidance_frame', source: 'sim', timestamp_ms: f.timestamp_ms,
    solver_latency_ms: f.solver_latency_ms, lift_type: f.lift_type,
    intervention_mode: f.intervention_mode ?? 'reallocate',
    phase_mode: f.exit_id ? 'alighting' : 'boarding',
    lobby_status: f.exit_id && f.lobby_status === 'CLEAR' ? 'EXITING' : f.lobby_status,
    pre_arrival_sec: f.pre_arrival_sec,
    riders: f.riders.filter(r => r.id !== 'player').map((r, i) => {
      const target = f.shift_assignments.find(a => a.rider_id === r.id)?.to_xy;
      return { ...avatar(r, i), target_x_cm: target?.[0], target_y_cm: target?.[1] };
    }),
    shift_assignments: f.shift_assignments, incoming_spot: f.incoming_spot && f.phase !== 'boarding' && f.riders.some(r => r.id === 'player')
      ? { ...f.incoming_spot, label: 'BOARD HERE' } : f.incoming_spot,
    clear_corridor_poly: f.exit_id ? [] : f.clear_corridor_poly,
    exit_corridor_poly: f.exit_id ? f.clear_corridor_poly : undefined,
    privacy_blob_grid: null,
    metrics: {
      occupancy_pct, avg_spacing_cm, doorway_clear: doorway_clear === true,
      doorway_clearance_cm: doorway_clear ? f.lane_width_cm ?? 0 : 0,
      exit_lane_clear: !!f.exit_id && doorway_clear === true,
    },
  };
}
