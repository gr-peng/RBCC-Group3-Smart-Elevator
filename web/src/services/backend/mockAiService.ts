import type {
  DebriefResponse,
  JevDecisionPayload,
  RunTelemetrySummary,
  ScenarioId,
  TriageObjectResponse,
} from '../../types/contract';
import { getLiftSpec } from '../../engine/liftSpecs';

/**
 * Deterministic Mock JEV Decision Engine (Milestone Scenario 3 frontend stub).
 * Balances boarding need + usable floor pocket against collective onboard delay cost.
 */
export function evaluateMockJevDecision(params: {
  occupancyPct: number;
  trafficLevel: 'normal' | 'moderate' | 'peak';
  usableSpaceCm: number;
  boardingNeedLabel: string;
  boardingBenefitScore: number;
  onboardRiderCount: number;
}): JevDecisionPayload {
  const trafficWeight =
    params.trafficLevel === 'peak' ? 1.45 : params.trafficLevel === 'moderate' ? 1.0 : 0.8;
  const onboardDelayCostSec = Math.round(params.onboardRiderCount * 1.9 * trafficWeight);
  const spaceBonus = params.usableSpaceCm >= 70 ? 2.1 : -1.2;
  const delayPenalty = (onboardDelayCostSec / 2.2) * (params.occupancyPct >= 75 ? 1.08 : 0.9);
  const jevScore = Math.round((params.boardingBenefitScore + spaceBonus - delayPenalty) * 10) / 10;
  const recommendation: 'stop' | 'skip' = jevScore >= 0 ? 'stop' : 'skip';

  const reason =
    recommendation === 'skip'
      ? `${params.trafficLevel.toUpperCase()} traffic · ${params.onboardRiderCount} onboard delayed ${onboardDelayCostSec}s outweighs ${params.boardingNeedLabel.toLowerCase()} benefit`
      : `Rearrangeable ${params.usableSpaceCm}cm pocket + high need (${params.boardingNeedLabel.toLowerCase()}) outweighs ${onboardDelayCostSec}s delay`;

  return {
    occupancyPct: params.occupancyPct,
    trafficLevel: params.trafficLevel,
    usableSpaceCm: params.usableSpaceCm,
    boardingNeedLabel: params.boardingNeedLabel,
    boardingBenefitScore: params.boardingBenefitScore,
    onboardDelayCostSec,
    onboardRiderCount: params.onboardRiderCount,
    jevScore,
    recommendation,
    reason,
  };
}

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
    case 's1_no_intervention':
      return [
        {
          object_label: 'Unobstructed Doorway Zone',
          footprint_class: 'bulky_standard',
          extra_clearance_cm: 0,
          preferred_zone: 'door_to_panel',
          quiet_lobby_cue: 'Path already clear — no intervention needed',
        },
      ];
    case 'skip_full_onboard':
      return [
        {
          object_label: 'Zero Usable Boarding Pocket',
          footprint_class: 'service_cart',
          extra_clearance_cm: 0,
          preferred_zone: 'deep_bay',
          quiet_lobby_cue: 'Full cabin — bypassing boarding-only hall calls',
        },
      ];
    case 'skip_empty_lobby':
      return [
        {
          object_label: 'External Lobby Camera Scan',
          footprint_class: 'bulky_standard',
          extra_clearance_cm: 0,
          preferred_zone: 'door_to_panel',
          quiet_lobby_cue: 'External camera monitoring waiting caller',
        },
      ];
    case 'jev_adaptive_75':
      return [
        {
          object_label: '75% Intermediate Occupancy Load',
          footprint_class: 'mobility_aid',
          extra_clearance_cm: 12,
          preferred_zone: 'door_to_panel',
          quiet_lobby_cue: 'JEV adaptive engine weighing stop benefit vs delay',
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
  } else if (telemetry.scenario_id === 's1_no_intervention') {
    headline = 'Path Already Clear — Zero Unnecessary Intervention';
  } else if (telemetry.skipped_stops > 0) {
    headline = `Smart Dispatch Saved ~${telemetry.time_saved_sec}s (${telemetry.skipped_stops} Unnecessary Stop${telemetry.skipped_stops > 1 ? 's' : ''} Skipped)`;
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
  const skipNote =
    telemetry.skipped_stops > 0
      ? ` Skipped ${telemetry.skipped_stops} unnecessary intermediate stop(s), saving ~${telemetry.time_saved_sec}s while preserving every onboard destination.`
      : '';

  const summary = telemetry.guidance_enabled
    ? `Across ${telemetry.floors_traversed} floors in the ${spec.name}, subtle <=${Math.round(Math.max(35, telemetry.max_shift_cm))} cm floor-ring shifts kept mean doorway clearance at ${Math.round(telemetry.avg_doorway_clearance_cm)} cm and personal spacing at ${Math.round(telemetry.avg_spacing_cm)} cm (${Math.round(telemetry.compliance_rate * 100)}% compliance).${exitNote}${skipNote} ${telemetry.wheelchair_or_priority_boarded ? 'Priority mobility riders boarded on the first car without awkward delays.' : 'Quiet floor-light cues prevented door-hog bottlenecks without voice alerts.'}`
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
