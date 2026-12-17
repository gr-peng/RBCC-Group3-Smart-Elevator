import type { PlayerPersona } from '../types/contract';
import type { CameraMode } from '../types/fleet';
import type { LiftClassId } from '../engine/liftSpecs';

export const PERSONA_LABEL: Record<PlayerPersona, string> = {
  commuter: 'Commuter',
  luggage: 'Traveller with luggage',
  parent_child: 'Parent with child',
  stroller: 'Parent with stroller',
  elderly: 'Older rider with cane',
  wheelchair: 'Wheelchair user',
};

/** Eye height matters: it is what makes the wheelchair persona land with judges. */
export const PERSONA_EYE: Record<PlayerPersona, string> = {
  commuter: '1.62 m',
  luggage: '1.62 m',
  parent_child: '1.62 m',
  stroller: '1.60 m',
  elderly: '1.50 m',
  wheelchair: '1.15 m',
};

export const PERSONA_ORDER: PlayerPersona[] = [
  'commuter',
  'luggage',
  'parent_child',
  'stroller',
  'elderly',
  'wheelchair',
];

export const LIFT_LABEL: Record<LiftClassId, string> = {
  compact: 'Compact',
  standard: 'Standard',
  large: 'Large',
  huge: 'Huge',
};

export const CAMERA_LABEL: Record<CameraMode, string> = {
  first_person: 'Your view',
  cutaway: 'Cutaway',
  overhead_tof: 'Ceiling sensor',
};

export function pad2(n: number): string {
  return String(Math.max(0, Math.round(n))).padStart(2, '0');
}
