export type LiftClassId = 'compact' | 'standard' | 'large' | 'huge';

export type DoorStyle = 'side_telescopic' | 'center_biparting';

export interface LiftClassSpec {
  id: LiftClassId;
  name: string;
  shortLabel: string;
  context: string;
  width_cm: number;
  depth_cm: number;
  height_cm: number;
  cell_cm: number;
  cols: number;
  rows: number;
  door_style: DoorStyle;
  door_x_min_cm: number;
  door_x_max_cm: number;
  door_width_cm: number;
  rated_capacity: number;
  dual_cop: boolean;
  /** Primary interior Control Operating Panel (COP) reach zone in cm */
  panel_zone: {
    x_cm: number;
    y_cm: number;
  };
}

export const LIFT_SPECS: Record<LiftClassId, LiftClassSpec> = {
  compact: {
    id: 'compact',
    name: 'Compact Residential Lift',
    shortLabel: 'Compact 1.1×1.3m',
    context: 'Apartment · Clinic · Boutique Hotel',
    width_cm: 110,
    depth_cm: 130,
    height_cm: 225,
    cell_cm: 10,
    cols: 11,
    rows: 13,
    door_style: 'side_telescopic',
    door_x_min_cm: 12,
    door_x_max_cm: 92,
    door_width_cm: 80,
    rated_capacity: 5,
    dual_cop: false,
    panel_zone: { x_cm: 100, y_cm: 35 },
  },
  standard: {
    id: 'standard',
    name: 'Standard Campus / Office Lift',
    shortLabel: 'Standard 1.6×1.4m',
    context: 'HKUST(GZ) Academic Tower · Office',
    width_cm: 160,
    depth_cm: 140,
    height_cm: 230,
    cell_cm: 10,
    cols: 16,
    rows: 14,
    door_style: 'center_biparting',
    door_x_min_cm: 35,
    door_x_max_cm: 125,
    door_width_cm: 90,
    rated_capacity: 9,
    dual_cop: false,
    panel_zone: { x_cm: 145, y_cm: 35 },
  },
  large: {
    id: 'large',
    name: 'Large Mall / Transit Lift',
    shortLabel: 'Large 2.1×1.6m',
    context: 'Shopping Mall · Metro Hub · Dorm Rush',
    width_cm: 210,
    depth_cm: 160,
    height_cm: 245,
    cell_cm: 10,
    cols: 21,
    rows: 16,
    door_style: 'center_biparting',
    door_x_min_cm: 50,
    door_x_max_cm: 160,
    door_width_cm: 110,
    rated_capacity: 15,
    dual_cop: true,
    panel_zone: { x_cm: 192, y_cm: 38 },
  },
  huge: {
    id: 'huge',
    name: 'Huge Hospital / Airport Lift',
    shortLabel: 'Huge 2.4×2.2m',
    context: 'Hospital · Airport Terminal · Freight',
    width_cm: 240,
    depth_cm: 220,
    height_cm: 260,
    cell_cm: 10,
    cols: 24,
    rows: 22,
    door_style: 'center_biparting',
    door_x_min_cm: 55,
    door_x_max_cm: 185,
    door_width_cm: 130,
    rated_capacity: 22,
    dual_cop: true,
    panel_zone: { x_cm: 220, y_cm: 42 },
  },
};

export const DEFAULT_LIFT_SPEC: LiftClassSpec = LIFT_SPECS.standard;

export const LIFT_CLASS_LIST: LiftClassSpec[] = [
  LIFT_SPECS.compact,
  LIFT_SPECS.standard,
  LIFT_SPECS.large,
  LIFT_SPECS.huge,
];

export function getLiftSpec(id: LiftClassId): LiftClassSpec {
  return LIFT_SPECS[id] ?? DEFAULT_LIFT_SPEC;
}

/** The doorway is at y=0 in cabin coordinates. Three.js forward is (-sin yaw, cos yaw) in this plane. */
export function doorFacingYaw(spec: LiftClassSpec, xCm: number, yCm: number): number {
  const doorCenter = (spec.door_x_min_cm + spec.door_x_max_cm) / 2;
  return yCm === 0 && xCm === doorCenter ? 0 : Math.atan2(xCm - doorCenter, -yCm);
}
