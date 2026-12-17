import { getLiftSpec, type LiftClassId } from '../../engine/liftSpecs';
import type { RiderEntity } from '../../types/contract';

/**
 * Generates sample pre-recorded overhead camera track frames (`cv_replay` mode)
 * so judges and developers can test the Overhead ToF / Live CV Replay mode
 * before plugging in the real OpenCV/YOLO backend (Plan 01).
 */
export function sampleCvReplayRiders(liftType: LiftClassId, elapsedSec: number): RiderEntity[] {
  const spec = getLiftSpec(liftType);
  const W = spec.width_cm;
  const D = spec.depth_cm;
  const t = (elapsedSec % 14) / 14; // 14-second loop

  // Smooth step-back wave mimicking Day 2 full-scale floor-tape camera recording
  const shiftPhase = t < 0.25 ? 0 : t < 0.55 ? (t - 0.25) / 0.3 : t < 0.85 ? 1 : 1 - (t - 0.85) / 0.15;
  const ease = shiftPhase * shiftPhase * (3 - 2 * shiftPhase);

  return [
    {
      id: 'cv_track_1',
      cls: 'person',
      archetype: 'commuter',
      label: 'CV Track #1 (Replay)',
      x_cm: Math.round(W * 0.36 - ease * (W * 0.14)),
      y_cm: Math.round(D * 0.28 + ease * (D * 0.38)),
      radius_cm: 24,
      compliant: true,
      in_cabin: true,
      dest_floor: 1,
      color_variant: 0,
      source: 'cv_replay',
    },
    {
      id: 'cv_track_2',
      cls: 'person',
      archetype: 'commuter',
      label: 'CV Track #2 (Replay)',
      x_cm: Math.round(W * 0.62 + ease * (W * 0.16)),
      y_cm: Math.round(D * 0.30 + ease * (D * 0.42)),
      radius_cm: 24,
      compliant: true,
      in_cabin: true,
      dest_floor: 1,
      color_variant: 2,
      source: 'cv_replay',
    },
    {
      id: 'cv_obj_3',
      cls: 'luggage',
      archetype: 'fragile_model',
      label: 'Fragile Architectural Model (VLM +20cm)',
      x_cm: Math.round(W * 0.24),
      y_cm: Math.round(D * 0.74),
      radius_cm: 36,
      extra_clearance_cm: 20,
      compliant: true,
      in_cabin: true,
      dest_floor: 1,
      color_variant: 3,
      source: 'cv_replay',
    },
    {
      id: 'cv_wc_4',
      cls: 'wheelchair',
      archetype: 'wheelchair',
      label: 'Wheelchair Proxy (Replay)',
      x_cm: Math.round(W * 0.54 + Math.sin(t * Math.PI * 2) * 6),
      y_cm: Math.round(t > 0.48 && t < 0.88 ? D * 0.42 : -55),
      radius_cm: 40,
      compliant: true,
      in_cabin: t > 0.48 && t < 0.88,
      dest_floor: 1,
      color_variant: 4,
      source: 'cv_replay',
    },
  ];
}
