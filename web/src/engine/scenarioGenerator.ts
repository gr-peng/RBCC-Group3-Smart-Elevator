import { getLiftSpec, type LiftClassId, type LiftClassSpec } from './liftSpecs';
import {
  ARCHETYPE_SPECS,
  type MidRideStopEvent,
  type PlayerPersona,
  type RiderArchetype,
  type RiderEntity,
  type ScenarioConfig,
  type ScenarioId,
} from '../types/contract';
import { getMockVlmTagsForScenario } from '../services/backend/mockAiService';

export interface ScenarioDefinition {
  id: ScenarioId;
  name: string;
  shortName: string;
  weight: number;
  defaultLiftType: LiftClassId;
  tagline: string;
  /** Lift classes this scenario reads well in (used by the auto-loop lift rotation). */
  liftFit: LiftClassId[];
  /** Two-word time-of-day framing for the run title card, e.g. "Lunch rush". */
  moment: string;
  /** One plain sentence a judge can read in two seconds. */
  hook: string;
  /** One-line result takeaway when guidance was ON. */
  takeaway: string;
}

export const SCENARIO_CATALOG: ScenarioDefinition[] = [
  {
    id: 'vienna_door_hog',
    name: 'Vienna 40%-Full Door-Hog Trap',
    shortName: 'Door-Hog Trap',
    weight: 15,
    defaultLiftType: 'standard',
    tagline: 'Front riders block doors while back half is empty; 6s pre-arrival shift opens clear lane.',
    liftFit: ['standard', 'large', 'huge'],
    moment: 'Lunch rush',
    hook: 'Riders crowd the door. A wheelchair user is waiting below.',
    takeaway: 'The rings moved riders back, so the doorway stayed clear.',
  },
  {
    id: 'trapped_exit',
    name: 'Trapped Back-Row Exit Shuffle',
    shortName: 'Back-Row Exit',
    weight: 12,
    defaultLiftType: 'standard',
    tagline: 'Elderly or luggage rider stuck at back needs to exit; floor rings part center aisle before doors open.',
    liftFit: ['standard', 'compact', 'large'],
    moment: 'Clinic hour',
    hook: 'Someone at the back needs to get out on the way down.',
    takeaway: 'The aisle opened before the doors did. Nobody had to squeeze past.',
  },
  {
    id: 'two_way_exchange',
    name: 'Two-Way Exchange (Exit + Stroller)',
    shortName: 'Two-Way Exchange',
    weight: 12,
    defaultLiftType: 'large',
    tagline: 'Riders exit at mid-floor while a parent with baby stroller boards immediately after.',
    liftFit: ['large', 'standard', 'huge'],
    moment: 'Mall rush',
    hook: 'Two riders get off as a stroller gets on.',
    takeaway: 'Exit first, then a stroller bay. No jam at the door.',
  },
  {
    id: 'mid_ride_wheelchair',
    name: 'Mid-Ride Wheelchair Pickup',
    shortName: 'Wheelchair Pickup',
    weight: 12,
    defaultLiftType: 'standard',
    tagline: 'Floor rings shift beneath your feet mid-descent to clear an 85 cm door-to-panel corridor.',
    liftFit: ['standard', 'large', 'huge'],
    moment: 'Class change',
    hook: 'A wheelchair user is waiting a few floors down.',
    takeaway: 'Small shifts opened an 85 cm lane from the door to the buttons.',
  },
  {
    id: 'elderly_handrail',
    name: 'Elderly Rider + Handrail Priority',
    shortName: 'Elderly Handrail',
    weight: 10,
    defaultLiftType: 'compact',
    tagline: 'Elderly rider with cane/walker anchored along handrail (<=20 cm shift) with calm 8s cue.',
    liftFit: ['compact', 'standard'],
    moment: 'Morning clinic',
    hook: 'An older rider holds the handrail. Everyone else moves around them.',
    takeaway: 'The handrail rider stayed put. Everyone else adjusted a little.',
  },
  {
    id: 'family_stroller',
    name: 'Family with Young Child & Stroller',
    shortName: 'Family & Stroller',
    weight: 10,
    defaultLiftType: 'large',
    tagline: 'Bonded parent + child group kept together safely inward away from closing doors.',
    liftFit: ['standard', 'large'],
    moment: 'Family outing',
    hook: 'A parent and child need to stay together, away from the doors.',
    takeaway: 'Parent and child stayed together, clear of the closing doors.',
  },
  {
    id: 'bulky_luggage_cart',
    name: 'Luggage, Fragile Model & Cart Rush',
    shortName: 'Luggage & Cart',
    weight: 8,
    defaultLiftType: 'huge',
    tagline: '28" suitcases, HKUST(GZ) fragile architecture model (+20 cm VLM buffer), and utility cart.',
    liftFit: ['large', 'huge', 'standard'],
    moment: 'Airport transfer',
    hook: 'Suitcases, a cart and a fragile model share the car.',
    takeaway: 'Bags and carts got the deep corners. The doorway stayed clear.',
  },
  {
    id: 'partial_compliance',
    name: 'Partial Compliance Stress Test',
    shortName: 'Partial Compliance',
    weight: 7,
    defaultLiftType: 'standard',
    tagline: 'Stubborn phone-staring commuters refuse to move; solver re-routes compliant riders dynamically.',
    liftFit: ['standard', 'large', 'compact', 'huge'],
    moment: 'Busy afternoon',
    hook: 'Some riders ignore the rings. The lift works around them.',
    takeaway: 'Even with riders ignoring the rings, the lane stayed open.',
  },
  {
    id: 'empty_light',
    name: 'Empty / Light Car',
    shortName: 'Light Car',
    weight: 8,
    defaultLiftType: 'standard',
    tagline: 'Lightly occupied car — instant CLEAR ACCESS and maximum personal spacing.',
    liftFit: ['standard', 'compact', 'large', 'huge'],
    moment: 'Quiet morning',
    hook: 'An almost empty car. The rings still give everyone room.',
    takeaway: 'Plenty of room, and the rings spread everyone out evenly.',
  },
  {
    id: 'truly_full_wait_next',
    name: 'Truly Full / Compact Squeeze (Wait Next)',
    shortName: 'Full — Wait Next',
    weight: 6,
    defaultLiftType: 'compact',
    tagline: 'Honest FULL — NEXT CAR signal on Lobby E-Ink before doors open awkwardly.',
    liftFit: ['compact', 'standard'],
    moment: 'Peak hour',
    hook: 'The first car is full. The lobby sign tells you to wait for the next.',
    takeaway: 'An honest "full" sign saved an awkward squeeze at the door.',
  },
];

export function getScenarioDefinition(id: ScenarioId): ScenarioDefinition {
  return SCENARIO_CATALOG.find((s) => s.id === id) ?? SCENARIO_CATALOG[0];
}

/**
 * Auto-loop picker: weighted-random scenario that never repeats the last two runs,
 * paired with the lift class (from the scenario's fit list) used least recently,
 * so consecutive booth runs always feel different.
 */
export function pickLoopScenario(
  recentScenarios: ScenarioId[],
  recentLifts: LiftClassId[],
): { scenarioId: ScenarioId; liftType: LiftClassId } {
  const avoid = new Set(recentScenarios.slice(-2));
  let pool = SCENARIO_CATALOG.filter((s) => !avoid.has(s.id));
  if (pool.length === 0) pool = SCENARIO_CATALOG.filter((s) => s.id !== recentScenarios[recentScenarios.length - 1]);
  if (pool.length === 0) pool = SCENARIO_CATALOG;

  const total = pool.reduce((acc, s) => acc + s.weight, 0);
  let r = Math.random() * total;
  let def = pool[pool.length - 1];
  for (const s of pool) {
    r -= s.weight;
    if (r <= 0) {
      def = s;
      break;
    }
  }

  const lastLift = recentLifts[recentLifts.length - 1];
  const ranked = def.liftFit
    .map((id) => {
      const lastIdx = recentLifts.lastIndexOf(id);
      // Never-used lifts rank best; then least-recently used; tiny jitter breaks ties.
      const recency = lastIdx === -1 ? -1 : lastIdx;
      return { id, score: recency + Math.random() * 0.1 + (id === lastLift ? 100 : 0) };
    })
    .sort((a, b) => a.score - b.score);

  return { scenarioId: def.id, liftType: ranked[0]?.id ?? def.defaultLiftType };
}

let uidCounter = 1;
function nextId(prefix: string): string {
  uidCounter += 1;
  return `${prefix}_${uidCounter}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function toBaseClass(archetype: RiderArchetype): 'person' | 'luggage' | 'wheelchair' {
  if (archetype === 'wheelchair') return 'wheelchair';
  if (
    archetype === 'luggage' ||
    archetype === 'fragile_model' ||
    archetype === 'stroller' ||
    archetype === 'delivery_cart'
  ) {
    return 'luggage';
  }
  return 'person';
}

export function createNpcEntity(params: {
  prefix?: string;
  archetype: RiderArchetype;
  x_cm: number;
  y_cm: number;
  spec: LiftClassSpec;
  in_cabin: boolean;
  compliant?: boolean;
  staring_phone?: boolean;
  dest_floor?: number;
  group_id?: string;
  color_variant?: number;
  has_backpack?: boolean;
  exiting_now?: boolean;
  label?: string;
}): RiderEntity {
  const arch = ARCHETYPE_SPECS[params.archetype];
  const x = params.in_cabin
    ? clamp(Math.round(params.x_cm), 20, params.spec.width_cm - 20)
    : Math.round(params.x_cm);
  const y = params.in_cabin
    ? clamp(Math.round(params.y_cm), 22, params.spec.depth_cm - 20)
    : Math.round(params.y_cm);

  return {
    id: nextId(params.prefix ?? params.archetype),
    cls: toBaseClass(params.archetype),
    archetype: params.archetype,
    label: params.label ?? arch.label,
    x_cm: x,
    y_cm: y,
    target_x_cm: x,
    target_y_cm: y,
    yaw_rad: params.in_cabin ? 0 : Math.PI,
    radius_cm: arch.radius_cm,
    extra_clearance_cm: arch.extra_clearance_cm,
    compliant: params.compliant ?? true,
    staring_phone: params.staring_phone ?? false,
    in_cabin: params.in_cabin,
    dest_floor: params.dest_floor ?? 1,
    group_id: params.group_id,
    color_variant: params.color_variant ?? Math.floor(Math.random() * 5),
    has_backpack: params.has_backpack ?? (params.archetype === 'commuter' && Math.random() < 0.45),
    source: 'sim',
    exiting_now: params.exiting_now ?? false,
  };
}

export function rollWeightedScenario(): ScenarioId {
  const total = SCENARIO_CATALOG.reduce((acc, s) => acc + s.weight, 0);
  let r = Math.random() * total;
  for (const s of SCENARIO_CATALOG) {
    r -= s.weight;
    if (r <= 0) return s.id;
  }
  return 'vienna_door_hog';
}

export function rollWeightedPersona(): PlayerPersona {
  const r = Math.random();
  if (r < 0.35) return 'commuter';
  if (r < 0.55) return 'luggage';
  if (r < 0.63) return 'parent_child';
  if (r < 0.70) return 'stroller';
  if (r < 0.85) return 'elderly';
  return 'wheelchair';
}

export function rollRandomLiftClass(): LiftClassId {
  const r = Math.random();
  if (r < 0.20) return 'compact';
  if (r < 0.60) return 'standard';
  if (r < 0.82) return 'large';
  return 'huge';
}

export interface GenerateScenarioOptions {
  scenarioId?: ScenarioId;
  liftType?: LiftClassId;
  persona?: PlayerPersona;
  startFloor?: number;
  complianceRate?: number;
}

export function generateScenarioConfig(options: GenerateScenarioOptions = {}): ScenarioConfig {
  const scenarioId = options.scenarioId ?? rollWeightedScenario();
  const def = SCENARIO_CATALOG.find((s) => s.id === scenarioId) ?? SCENARIO_CATALOG[0];
  const liftType: LiftClassId = options.liftType ?? def.defaultLiftType;
  const spec = getLiftSpec(liftType);
  const startFloor = options.startFloor ?? (8 + Math.floor(Math.random() * 5)); // F8..F12
  const complianceRate = options.complianceRate ?? 0.75;
  const W = spec.width_cm;
  const D = spec.depth_cm;
  const doorCX = (spec.door_x_min_cm + spec.door_x_max_cm) / 2;

  const isComp = (force?: boolean) => (force !== undefined ? force : Math.random() < complianceRate);

  // Pick context-appropriate default persona unless user/admin chose one
  let playerPersona: PlayerPersona = options.persona ?? rollWeightedPersona();
  if (!options.persona) {
    if (scenarioId === 'bulky_luggage_cart') playerPersona = 'luggage';
    else if (scenarioId === 'elderly_handrail') playerPersona = 'elderly';
    else if (scenarioId === 'family_stroller') playerPersona = Math.random() < 0.5 ? 'stroller' : 'parent_child';
    else if (scenarioId === 'mid_ride_wheelchair') playerPersona = 'commuter';
  }

  const initialCabin: RiderEntity[] = [];
  const lobbyCompanions: RiderEntity[] = [];
  const midRideStops: MidRideStopEvent[] = [];
  let startsFullWaitNext = false;
  let story = '';

  const stopFloorHigh = Math.max(4, startFloor - 2);
  const stopFloorLow = Math.max(2, stopFloorHigh - 3);

  switch (scenarioId) {
    case 'empty_light': {
      story = `09:42 AM Quiet Morning — Floor ${startFloor} (${spec.name}). Nearly empty car approaching with maximum personal spacing.`;
      initialCabin.push(
        createNpcEntity({
          archetype: 'commuter',
          x_cm: W * 0.25,
          y_cm: D * 0.72,
          spec,
          in_cabin: true,
          dest_floor: 1,
        }),
      );
      midRideStops.push({
        floor: stopFloorLow,
        title: `Floor ${stopFloorLow} — Student with Backpack Boarding`,
        kind: 'pickup',
        exiting_rider_ids: [],
        boarding_riders: [
          createNpcEntity({
            archetype: 'commuter',
            x_cm: doorCX,
            y_cm: -60,
            spec,
            in_cabin: false,
            has_backpack: true,
            dest_floor: 1,
          }),
        ],
        request_type: 'comfort',
        pre_arrival_sec: 5,
      });
      break;
    }

    case 'vienna_door_hog': {
      story = `12:08 PM Lunch Rush — Floor ${startFloor} (${spec.name}). 40%-full car with riders hugging the front doors while the rear half sits empty.`;
      const count = liftType === 'compact' ? 2 : liftType === 'huge' ? 5 : 3;
      const spreadX = Math.min(W * 0.55, spec.door_width_cm * 0.9);
      for (let i = 0; i < count; i++) {
        const frac = i / Math.max(1, count - 1);
        const comp = isComp(i === 0 ? true : undefined);
        initialCabin.push(
          createNpcEntity({
            archetype: i === count - 1 && liftType !== 'compact' ? 'luggage' : 'commuter',
            x_cm: doorCX - spreadX / 2 + frac * spreadX,
            y_cm: 30 + (i % 2) * 14,
            spec,
            in_cabin: true,
            compliant: comp,
            staring_phone: !comp,
            dest_floor: i === 0 ? stopFloorLow : 1,
          }),
        );
      }
      lobbyCompanions.push(
        createNpcEntity({
          archetype: 'commuter',
          x_cm: doorCX + 58,
          y_cm: -85,
          spec,
          in_cabin: false,
          dest_floor: 1,
        }),
      );
      midRideStops.push({
        floor: stopFloorHigh,
        title: `Floor ${stopFloorHigh} — Priority Wheelchair Pickup`,
        kind: 'pickup',
        exiting_rider_ids: [],
        boarding_riders: [
          createNpcEntity({
            archetype: 'wheelchair',
            x_cm: doorCX,
            y_cm: -75,
            spec,
            in_cabin: false,
            dest_floor: 1,
          }),
        ],
        request_type: 'wheelchair',
        pre_arrival_sec: 6,
      });
      break;
    }

    case 'trapped_exit': {
      story = `02:15 PM Clinic & Studio Flow — Floor ${startFloor} (${spec.name}). An elderly passenger in the back needs to exit at Floor ${stopFloorHigh} while front door-hogs block the aisle.`;
      const trappedElder = createNpcEntity({
        prefix: 'exiting_elder',
        archetype: 'elderly_cane',
        x_cm: doorCX,
        y_cm: D - 28,
        spec,
        in_cabin: true,
        compliant: true,
        dest_floor: stopFloorHigh,
      });
      initialCabin.push(trappedElder);
      initialCabin.push(
        createNpcEntity({
          archetype: 'commuter',
          x_cm: doorCX - 20,
          y_cm: 36,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
        }),
        createNpcEntity({
          archetype: 'commuter',
          x_cm: doorCX + 22,
          y_cm: 44,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
        }),
      );
      if (liftType === 'large' || liftType === 'huge') {
        initialCabin.push(
          createNpcEntity({
            archetype: 'luggage',
            x_cm: W * 0.78,
            y_cm: D * 0.62,
            spec,
            in_cabin: true,
            dest_floor: 1,
          }),
        );
      }
      midRideStops.push({
        floor: stopFloorHigh,
        title: `Floor ${stopFloorHigh} — Back-Row Elderly Rider Exiting!`,
        kind: 'trapped_exit',
        exiting_rider_ids: [trappedElder.id],
        boarding_riders: [],
        request_type: 'comfort',
        pre_arrival_sec: 6,
      });
      break;
    }

    case 'two_way_exchange': {
      story = `04:30 PM Mall / Transit Rush — Floor ${startFloor} (${spec.name}). Simultaneous exit & boarding exchange: 2 riders depart at Floor ${stopFloorHigh} as a parent with baby stroller boards.`;
      const exitA = createNpcEntity({
        prefix: 'exit_a',
        archetype: 'commuter',
        x_cm: W * 0.34,
        y_cm: D * 0.78,
        spec,
        in_cabin: true,
        dest_floor: stopFloorHigh,
      });
      const exitB = createNpcEntity({
        prefix: 'exit_b',
        archetype: 'luggage',
        x_cm: W * 0.68,
        y_cm: D * 0.74,
        spec,
        in_cabin: true,
        dest_floor: stopFloorHigh,
      });
      initialCabin.push(
        exitA,
        exitB,
        createNpcEntity({
          archetype: 'commuter',
          x_cm: doorCX - 16,
          y_cm: 38,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
        }),
        createNpcEntity({
          archetype: 'commuter',
          x_cm: doorCX + 24,
          y_cm: 42,
          spec,
          in_cabin: true,
          compliant: isComp(),
          dest_floor: 1,
        }),
      );
      midRideStops.push({
        floor: stopFloorHigh,
        title: `Floor ${stopFloorHigh} — Two-Way Exchange (2 Exiting, Baby Stroller Boarding)`,
        kind: 'two_way_exchange',
        exiting_rider_ids: [exitA.id, exitB.id],
        boarding_riders: [
          createNpcEntity({
            archetype: 'stroller',
            x_cm: doorCX,
            y_cm: -75,
            spec,
            in_cabin: false,
            dest_floor: 1,
          }),
        ],
        request_type: 'luggage',
        pre_arrival_sec: 7,
      });
      break;
    }

    case 'mid_ride_wheelchair': {
      story = `11:15 AM Lecture Changeover — Floor ${startFloor} (${spec.name}). Board comfortably, then shift <=45 cm mid-ride when Floor ${stopFloorHigh} requests Wheelchair button-panel access.`;
      initialCabin.push(
        createNpcEntity({
          archetype: 'commuter',
          x_cm: W * 0.32,
          y_cm: D * 0.42,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
        }),
        createNpcEntity({
          archetype: 'commuter',
          x_cm: W * 0.68,
          y_cm: D * 0.46,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
        }),
      );
      midRideStops.push({
        floor: stopFloorHigh,
        title: `Floor ${stopFloorHigh} — Wheelchair Access Request (85 cm to Panel)`,
        kind: 'pickup',
        exiting_rider_ids: [],
        boarding_riders: [
          createNpcEntity({
            archetype: 'wheelchair',
            x_cm: doorCX,
            y_cm: -75,
            spec,
            in_cabin: false,
            dest_floor: 1,
          }),
        ],
        request_type: 'wheelchair',
        pre_arrival_sec: 7,
      });
      break;
    }

    case 'elderly_handrail': {
      story = `10:20 AM Residential & Clinic Lift — Floor ${startFloor} (${spec.name}). Elderly rider with rollator walker anchored along handrail (<=20 cm shift cap); younger commuters adjust around them.`;
      initialCabin.push(
        createNpcEntity({
          archetype: 'elderly_walker',
          x_cm: 28,
          y_cm: D * 0.56,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
        }),
        createNpcEntity({
          archetype: 'commuter',
          x_cm: doorCX + 12,
          y_cm: 36,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
        }),
      );
      if (liftType !== 'compact') {
        initialCabin.push(
          createNpcEntity({
            archetype: 'commuter',
            x_cm: W * 0.72,
            y_cm: 44,
            spec,
            in_cabin: true,
            compliant: true,
            dest_floor: 1,
          }),
        );
      }
      midRideStops.push({
        floor: stopFloorLow,
        title: `Floor ${stopFloorLow} — Elderly Rider with Cane Boarding (8s Calm Cue)`,
        kind: 'pickup',
        exiting_rider_ids: [],
        boarding_riders: [
          createNpcEntity({
            archetype: 'elderly_cane',
            x_cm: doorCX,
            y_cm: -70,
            spec,
            in_cabin: false,
            dest_floor: 1,
          }),
        ],
        request_type: 'wheelchair',
        pre_arrival_sec: 8,
      });
      break;
    }

    case 'family_stroller': {
      story = `01:40 PM Family Mall / Residential Descent — Floor ${startFloor} (${spec.name}). Parent + young child pair stays bonded (never split across cabin) with protective clearance away from doors.`;
      const famGroup = 'fam_pair_1';
      initialCabin.push(
        createNpcEntity({
          archetype: 'commuter',
          x_cm: doorCX - 18,
          y_cm: 34,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
        }),
        createNpcEntity({
          archetype: 'commuter',
          x_cm: doorCX + 22,
          y_cm: 38,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
        }),
        createNpcEntity({
          archetype: 'parent_child',
          x_cm: W * 0.28,
          y_cm: D * 0.68,
          spec,
          in_cabin: true,
          compliant: true,
          group_id: famGroup,
          dest_floor: 1,
        }),
      );
      lobbyCompanions.push(
        createNpcEntity({
          archetype: 'stroller',
          x_cm: doorCX - 62,
          y_cm: -90,
          spec,
          in_cabin: false,
          dest_floor: 1,
        }),
      );
      midRideStops.push({
        floor: stopFloorHigh,
        title: `Floor ${stopFloorHigh} — Parent + Child Boarding Together`,
        kind: 'pickup',
        exiting_rider_ids: [],
        boarding_riders: [
          createNpcEntity({
            archetype: 'parent_child',
            x_cm: doorCX,
            y_cm: -75,
            spec,
            in_cabin: false,
            group_id: 'fam_pair_2',
            dest_floor: 1,
          }),
        ],
        request_type: 'luggage',
        pre_arrival_sec: 6,
      });
      break;
    }

    case 'bulky_luggage_cart': {
      story = `05:10 PM Studio Jury & Airport Transfer — Floor ${startFloor} (${spec.name}). Suitcases, fragile HKUST(GZ) foamcore architecture model (+20 cm VLM buffer), and utility service cart sharing deep cabin bays.`;
      initialCabin.push(
        createNpcEntity({
          archetype: 'luggage',
          x_cm: doorCX - 24,
          y_cm: 44,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
        }),
        createNpcEntity({
          archetype: 'fragile_model',
          x_cm: W * 0.74,
          y_cm: D * 0.68,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
          label: 'Fragile Architectural Model',
        }),
      );
      if (liftType === 'large' || liftType === 'huge') {
        initialCabin.push(
          createNpcEntity({
            archetype: 'delivery_cart',
            x_cm: W * 0.24,
            y_cm: D * 0.72,
            spec,
            in_cabin: true,
            compliant: true,
            dest_floor: 1,
          }),
        );
      }
      midRideStops.push({
        floor: stopFloorHigh,
        title: `Floor ${stopFloorHigh} — Traveler with 28" Suitcase Boarding`,
        kind: 'pickup',
        exiting_rider_ids: [],
        boarding_riders: [
          createNpcEntity({
            archetype: 'luggage',
            x_cm: doorCX,
            y_cm: -75,
            spec,
            in_cabin: false,
            dest_floor: 1,
          }),
        ],
        request_type: 'luggage',
        pre_arrival_sec: 6,
      });
      break;
    }

    case 'partial_compliance': {
      story = `03:05 PM Distracted Commuter Test — Floor ${startFloor} (${spec.name}). Stubborn phone-staring riders ignore floor rings; solver re-routes compliant passengers around them in <50 ms.`;
      initialCabin.push(
        createNpcEntity({
          prefix: 'stubborn_phone',
          archetype: 'commuter',
          x_cm: doorCX - 14,
          y_cm: 36,
          spec,
          in_cabin: true,
          compliant: false,
          staring_phone: true,
          dest_floor: 1,
          label: 'Non-Compliant Rider (Phone)',
        }),
        createNpcEntity({
          archetype: 'commuter',
          x_cm: doorCX + 26,
          y_cm: 38,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
        }),
        createNpcEntity({
          archetype: 'commuter',
          x_cm: W * 0.24,
          y_cm: 50,
          spec,
          in_cabin: true,
          compliant: true,
          dest_floor: 1,
        }),
      );
      if (liftType === 'large' || liftType === 'huge') {
        initialCabin.push(
          createNpcEntity({
            prefix: 'stubborn_phone_2',
            archetype: 'commuter',
            x_cm: doorCX + 56,
            y_cm: 44,
            spec,
            in_cabin: true,
            compliant: false,
            staring_phone: true,
            dest_floor: 1,
            label: 'Non-Compliant Rider (Phone)',
          }),
        );
      }
      midRideStops.push({
        floor: stopFloorHigh,
        title: `Floor ${stopFloorHigh} — Rerouting Around Phone-Staring Rider`,
        kind: 'pickup',
        exiting_rider_ids: [],
        boarding_riders: [
          createNpcEntity({
            archetype: 'luggage',
            x_cm: doorCX,
            y_cm: -75,
            spec,
            in_cabin: false,
            dest_floor: 1,
          }),
        ],
        request_type: 'luggage',
        pre_arrival_sec: 6,
      });
      break;
    }

    case 'truly_full_wait_next': {
      startsFullWaitNext = true;
      story = `08:55 AM Peak Overload — Floor ${startFloor} (${spec.name}). First arriving car has zero valid entry corridor; Lobby E-Ink signals FULL — NEXT CAR (8s) before doors open awkwardly.`;
      const cols = liftType === 'compact' ? 2 : liftType === 'huge' ? 4 : 3;
      const rows = liftType === 'compact' ? 3 : liftType === 'huge' ? 4 : 3;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = 24 + (c / Math.max(1, cols - 1)) * (W - 48);
          const y = 28 + (r / Math.max(1, rows - 1)) * (D - 52);
          initialCabin.push(
            createNpcEntity({
              archetype: r === rows - 1 && c === 0 ? 'luggage' : 'commuter',
              x_cm: x,
              y_cm: y,
              spec,
              in_cabin: true,
              compliant: false,
              dest_floor: 1,
            }),
          );
        }
      }
      break;
    }
  }

  return {
    id: scenarioId,
    name: def.name,
    story,
    lift_type: liftType,
    start_floor: startFloor,
    destination_floor: 1,
    player_persona: playerPersona,
    recommended_compliance: complianceRate,
    lobby_companions: lobbyCompanions,
    initial_cabin_riders: initialCabin,
    mid_ride_stops: midRideStops,
    starts_full_wait_next: startsFullWaitNext,
    vlm_tags: getMockVlmTagsForScenario(scenarioId),
  };
}
