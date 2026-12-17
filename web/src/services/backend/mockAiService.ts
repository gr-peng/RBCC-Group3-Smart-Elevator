import type {
  DebriefResponse,
  RunTelemetrySummary,
  ScenarioId,
  TriageObjectResponse,
} from '../../types/contract';
import { getLiftSpec } from '../../engine/liftSpecs';

/**
 * Sample / Mock AI Intelligence Edge (mirrors Plan 01 `/api/ai/triage-object` & `/api/ai/debrief`).
 * Clearly marked `is_sample: true` so the frontend is 100% playable before FastAPI + Gemini/Qwen integration.
 */
export function getMockVlmTagsForScenario(scenarioId: ScenarioId): TriageObjectResponse[] {
  switch (scenarioId) {
    case 'bulky_luggage_cart':
      return [
        {
          object_label: 'Fragile Architectural Scale Model',
          footprint_class: 'bulky_fragile',
          extra_clearance_cm: 20,
          preferred_zone: 'back_corner',
          quiet_lobby_cue: 'Clearing wide back-right protective pocket (6s)',
        },
        {
          object_label: 'Utility / Airport Baggage Cart',
          footprint_class: 'service_cart',
          extra_clearance_cm: 15,
          preferred_zone: 'deep_bay',
          quiet_lobby_cue: 'Reserving deep service bay (6s)',
        },
      ];
    case 'family_stroller':
    case 'two_way_exchange':
      return [
        {
          object_label: 'Baby Stroller & Family Group',
          footprint_class: 'family_stroller',
          extra_clearance_cm: 12,
          preferred_zone: 'back_corner',
          quiet_lobby_cue: 'Holding bonded family pocket clear of doors (7s)',
        },
      ];
    case 'elderly_handrail':
    case 'trapped_exit':
      return [
        {
          object_label: 'Rollator Walker / Walking Cane',
          footprint_class: 'mobility_aid',
          extra_clearance_cm: 12,
          preferred_zone: 'handrail_wall',
          quiet_lobby_cue: 'Anchoring handrail wall spot — calm 8s clearance',
        },
      ];
    case 'mid_ride_wheelchair':
      return [
        {
          object_label: 'Wheelchair Chassis (75 × 110 cm)',
          footprint_class: 'mobility_aid',
          extra_clearance_cm: 15,
          preferred_zone: 'door_to_panel',
          quiet_lobby_cue: 'Clearing 85 cm door-to-panel corridor (6s)',
        },
      ];
    default:
      return [];
  }
}

export async function generateMockDebrief(
  telemetry: RunTelemetrySummary,
): Promise<DebriefResponse> {
  const spec = getLiftSpec(telemetry.lift_type);
  const score = telemetry.space_score;

  let headline = 'Smooth, Low-Discomfort Space Allocation';
  if (!telemetry.guidance_enabled) {
    headline = 'Unguided Baseline Ride — Doorway Friction Observed';
  } else if (score >= 88) {
    headline = 'Exemplary Cooperative Boarding & Clearance';
  } else if (score >= 70) {
    headline = 'Effective Floor-Ring Guidance Under Mixed Compliance';
  } else {
    headline = 'Tight Cabin Congestion — Honest Wait-Next Protected Flow';
  }

  const exitNote =
    telemetry.total_exits > 0
      ? ` Exit-first parting cleared ${telemetry.exits_unblocked}/${telemetry.total_exits} back-row alighting path(s) without doorway gridlock.`
      : '';

  const summary = telemetry.guidance_enabled
    ? `Across ${telemetry.floors_traversed} floors in the ${spec.name}, subtle <=${Math.round(Math.max(35, telemetry.max_shift_cm))} cm floor-ring shifts kept mean doorway clearance at ${Math.round(telemetry.avg_doorway_clearance_cm)} cm and personal spacing at ${Math.round(telemetry.avg_spacing_cm)} cm (${Math.round(telemetry.compliance_rate * 100)}% compliance).${exitNote} ${telemetry.wheelchair_or_priority_boarded ? 'Priority mobility riders boarded on the first car without awkward delays.' : 'Quiet floor-light cues prevented door-hog bottlenecks without voice alerts.'}`
    : `With Space Matters Guidance turned OFF in the ${spec.name}, doorway clustering reduced effective entry width to ${Math.round(telemetry.avg_doorway_clearance_cm)} cm and compressed average spacing to ${Math.round(telemetry.avg_spacing_cm)} cm. Flipping Guidance ON typically unlocks +22 cm nearest-neighbor spacing and >84% first-car priority boarding.`;

  return {
    space_score: score,
    headline,
    summary,
    baseline_delta_spacing_cm: telemetry.guidance_enabled ? 22.1 : 0,
    baseline_delta_boarding_pct: telemetry.guidance_enabled ? 56 : 0,
    is_sample: true,
  };
}
