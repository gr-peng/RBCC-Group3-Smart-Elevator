import { getLiftSpec, type LiftClassId, type LiftClassSpec } from './liftSpecs';
import {
  ARCHETYPE_SPECS,
  type GuidanceFrame,
  type HallRequestType,
  type IncomingSpot,
  type InputMode,
  type InterventionMode,
  type LobbyStatus,
  type RiderArchetype,
  type RiderEntity,
  type ShiftAssignment,
  type SolverPhaseMode,
} from '../types/contract';

export interface SolverInput {
  liftType: LiftClassId;
  riders: RiderEntity[];
  requestType: HallRequestType | null;
  incomingArchetype?: RiderArchetype;
  guidanceEnabled: boolean;
  phaseMode?: SolverPhaseMode;
  preArrivalSec?: number;
  source?: InputMode;
  includePrivacyGrid?: boolean;
}

interface CandidateSpot {
  x_cm: number;
  y_cm: number;
  nearHandrail: boolean;
  inCorridor: boolean;
}

const INF = 1e9;

function dist2D(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function requiredLaneWidth(
  requestType: HallRequestType | null,
  archetype?: RiderArchetype,
  spec?: LiftClassSpec,
): number {
  let req = 55;
  if (archetype) {
    req = ARCHETYPE_SPECS[archetype].lane_width_cm;
  } else if (requestType === 'wheelchair') {
    req = 85;
  } else if (requestType === 'luggage') {
    req = 75;
  }
  if (spec) {
    // Cap required corridor slightly below the physical door opening on compact lifts
    req = Math.min(req, spec.door_width_cm - 4);
  }
  return req;
}

function incomingFootprintRadius(
  requestType: HallRequestType | null,
  archetype?: RiderArchetype,
): number {
  if (archetype) return ARCHETYPE_SPECS[archetype].radius_cm;
  if (requestType === 'wheelchair') return 38;
  if (requestType === 'luggage') return 32;
  return 24;
}

/**
 * Exact O(n^3) Hungarian algorithm for rectangular cost matrix (rows <= cols).
 * Returns column index assigned to each row.
 */
function hungarianMinCost(costMatrix: number[][]): number[] {
  const n = costMatrix.length;
  if (n === 0) return [];
  const m = costMatrix[0].length;
  if (m < n) return new Array(n).fill(-1);

  const u = new Float64Array(n + 1);
  const v = new Float64Array(m + 1);
  const p = new Int32Array(m + 1);
  const way = new Int32Array(m + 1);

  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(m + 1).fill(INF);
    const used = new Uint8Array(m + 1);

    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = INF;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (!used[j]) {
          const cur = costMatrix[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) {
            minv[j] = cur;
            way[j] = j0;
          }
          if (minv[j] < delta) {
            delta = minv[j];
            j1 = j;
          }
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const assignment = new Array<number>(n).fill(-1);
  for (let j = 1; j <= m; j++) {
    if (p[j] > 0) {
      assignment[p[j] - 1] = j - 1;
    }
  }
  return assignment;
}

/**
 * Compute cell-level clearance radius (cm) to nearest rider footprint or side/rear wall.
 */
function buildClearanceGrid(
  spec: LiftClassSpec,
  inCabinRiders: { x_cm: number; y_cm: number; radius_cm: number }[],
): { clearance: number[][]; occupiedCount: number } {
  const { rows, cols, cell_cm, width_cm, depth_cm } = spec;
  const clearance: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  let occupiedCount = 0;

  for (let r = 0; r < rows; r++) {
    const cy = (r + 0.5) * cell_cm;
    for (let c = 0; c < cols; c++) {
      const cx = (c + 0.5) * cell_cm;

      // Wall distance (doorway wall y=0 is open along door span)
      const inDoorSpan = cx >= spec.door_x_min_cm && cx <= spec.door_x_max_cm;
      let minDist = Math.min(cx, width_cm - cx, depth_cm - cy);
      if (!inDoorSpan) {
        minDist = Math.min(minDist, cy);
      }

      for (let k = 0; k < inCabinRiders.length; k++) {
        const rider = inCabinRiders[k];
        const d = dist2D(cx, cy, rider.x_cm, rider.y_cm) - rider.radius_cm;
        if (d < minDist) minDist = d;
      }

      if (minDist <= 0) {
        clearance[r][c] = 0;
        occupiedCount++;
      } else {
        clearance[r][c] = minDist;
      }
    }
  }
  return { clearance, occupiedCount };
}

/**
 * BFS from doorway threshold traversing cells with clearance >= minHalfWidthCm.
 */
function runCorridorBFS(
  spec: LiftClassSpec,
  clearance: number[][],
  minHalfWidthCm: number,
): {
  reachable: boolean[][];
  reachableCount: number;
  maxThresholdClearanceCm: number;
  bestLandingCell: { r: number; c: number; score: number } | null;
} {
  const { rows, cols, cell_cm, door_x_min_cm, door_x_max_cm } = spec;
  const reachable: boolean[][] = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false));
  const queue: [number, number][] = [];
  let maxThresholdClearanceCm = 0;

  // Threshold row r=0 inside door span
  const passHalf = Math.max(16, minHalfWidthCm * 0.62);
  for (let c = 0; c < cols; c++) {
    const cx = (c + 0.5) * cell_cm;
    if (cx >= door_x_min_cm + 5 && cx <= door_x_max_cm - 5) {
      const clr = clearance[0][c];
      if (clr * 2 > maxThresholdClearanceCm) maxThresholdClearanceCm = clr * 2;
      if (clr >= passHalf) {
        reachable[0][c] = true;
        queue.push([0, c]);
      }
    }
  }

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  let head = 0;
  let reachableCount = 0;
  let bestLandingCell: { r: number; c: number; score: number } | null = null;

  while (head < queue.length) {
    const [r, c] = queue[head++];
    reachableCount++;
    const cy = (r + 0.5) * cell_cm;
    const clr = clearance[r][c];
    // Valid interior landing cell must be at least 30 cm inside the doorway
    if (cy >= 30 && clr >= Math.max(15, passHalf * 0.92)) {
      const score = clr * 1.8 + cy * 0.15;
      if (!bestLandingCell || score > bestLandingCell.score) {
        bestLandingCell = { r, c, score };
      }
    }

    for (let d = 0; d < 4; d++) {
      const nr = r + dirs[d][0];
      const nc = c + dirs[d][1];
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      if (reachable[nr][nc]) continue;
      if (clearance[nr][nc] >= passHalf) {
        reachable[nr][nc] = true;
        queue.push([nr, nc]);
      }
    }
  }

  return { reachable, reachableCount, maxThresholdClearanceCm, bestLandingCell };
}

/**
 * Generates an anonymized rows x cols 0..255 Gaussian depth/blob occupancy grid.
 */
export function buildPrivacyBlobGrid(
  spec: LiftClassSpec,
  riders: RiderEntity[],
): number[][] {
  const { rows, cols, cell_cm } = spec;
  const grid: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  const inCabin = riders.filter((r) => r.in_cabin);

  for (let r = 0; r < rows; r++) {
    const cy = (r + 0.5) * cell_cm;
    for (let c = 0; c < cols; c++) {
      const cx = (c + 0.5) * cell_cm;
      let val = 0;
      for (let i = 0; i < inCabin.length; i++) {
        const p = inCabin[i];
        const sigma = Math.max(16, p.radius_cm * 0.72);
        const d2 = (cx - p.x_cm) ** 2 + (cy - p.y_cm) ** 2;
        val += 255 * Math.exp(-d2 / (2 * sigma * sigma));
      }
      grid[r][c] = Math.min(255, Math.round(val));
    }
  }
  return grid;
}

function computeAvgNearestNeighbor(
  riders: { x_cm: number; y_cm: number }[],
  spec: LiftClassSpec,
): number {
  if (riders.length <= 1) return Math.round(Math.min(spec.width_cm, spec.depth_cm) * 0.65);
  let sum = 0;
  for (let i = 0; i < riders.length; i++) {
    let best = INF;
    for (let j = 0; j < riders.length; j++) {
      if (i === j) continue;
      const d = dist2D(riders[i].x_cm, riders[i].y_cm, riders[j].x_cm, riders[j].y_cm);
      if (d < best) best = d;
    }
    sum += best;
  }
  return Math.round((sum / riders.length) * 10) / 10;
}

function isNearHandrail(x_cm: number, y_cm: number, spec: LiftClassSpec): boolean {
  const nearLeft = x_cm <= 32 && y_cm >= 30;
  const nearRight = x_cm >= spec.width_cm - 32 && y_cm >= 30;
  const nearRear = y_cm >= spec.depth_cm - 32;
  return nearLeft || nearRight || nearRear;
}

function pickOptimalIncomingSpot(
  spec: LiftClassSpec,
  occupiedRiders: { x_cm: number; y_cm: number; radius_cm: number }[],
  requestType: HallRequestType | null,
  archetype: RiderArchetype | undefined,
  reachable: boolean[][],
  clearance: number[][],
): IncomingSpot | null {
  if (!requestType && !archetype) return null;

  const { rows, cols, cell_cm, width_cm, depth_cm, panel_zone } = spec;
  const reqRadius = incomingFootprintRadius(requestType, archetype);
  const archSpec = archetype ? ARCHETYPE_SPECS[archetype] : null;
  const needsPanel = requestType === 'wheelchair' || archSpec?.needs_panel_access;
  const preferHandrail = archSpec?.prefer_handrail ?? false;
  const preferCorner =
    requestType === 'luggage' ||
    archetype === 'luggage' ||
    archetype === 'fragile_model' ||
    archetype === 'stroller' ||
    archetype === 'delivery_cart';

  let best: { x_cm: number; y_cm: number; score: number; clearanceCm: number } | null = null;

  for (let r = 2; r < rows - 1; r++) {
    const cy = (r + 0.5) * cell_cm;
    for (let c = 1; c < cols - 1; c++) {
      const cx = (c + 0.5) * cell_cm;
      if (!reachable[r][c]) continue;

      // Keep minimum physical margin from walls
      const wallMargin = Math.min(cx, width_cm - cx, depth_cm - cy);
      if (wallMargin < Math.min(reqRadius * 0.78, 24)) continue;

      // Verify zero overlap with current/shifted riders
      let minRiderGap = INF;
      let overlaps = false;
      for (let k = 0; k < occupiedRiders.length; k++) {
        const o = occupiedRiders[k];
        const gap = dist2D(cx, cy, o.x_cm, o.y_cm) - (o.radius_cm * 0.92 + reqRadius * 0.78);
        if (gap < 0) {
          overlaps = true;
          break;
        }
        if (gap < minRiderGap) minRiderGap = gap;
      }
      if (overlaps) continue;

      let score = Math.min(minRiderGap, 85) * 1.4 + clearance[r][c] * 0.8;

      if (needsPanel) {
        // Wheelchair needs clear reach to button panel and comfortable front-right/center turn pocket
        const dPanel = dist2D(cx, cy, panel_zone.x_cm - 22, Math.max(48, panel_zone.y_cm + 15));
        score += Math.max(0, 110 - dPanel) * 1.5;
        if (cy >= 42 && cy <= Math.min(depth_cm - 32, 95)) score += 30;
      } else if (preferHandrail) {
        if (isNearHandrail(cx, cy, spec)) score += 65;
        // Elderly prefers calm mid-depth spot rather than far back corner squeeze
        score -= Math.abs(cy - depth_cm * 0.52) * 0.3;
      } else if (preferCorner) {
        // Bulky luggage / fragile model / stroller prefers protective back/side corner clear of door beam
        const cornerBonus = cy > depth_cm * 0.55 ? 42 : 0;
        const sideBonus = cx < width_cm * 0.34 || cx > width_cm * 0.66 ? 24 : 0;
        score += cornerBonus + sideBonus;
      } else {
        // Everyday commuter maximizes personal spacing & slight rear/side preference
        score += cy * 0.25;
      }

      if (!best || score > best.score) {
        best = { x_cm: Math.round(cx), y_cm: Math.round(cy), score, clearanceCm: clearance[r][c] * 2 };
      }
    }
  }

  if (!best) return null;

  let label = 'YOUR SPOT';
  if (needsPanel) label = 'PANEL ACCESS SPOT';
  else if (preferHandrail) label = 'HANDRAIL SPOT';
  else if (archetype === 'fragile_model') label = 'PROTECTED MODEL BAY';
  else if (archetype === 'stroller') label = 'STROLLER BAY';
  else if (archetype === 'parent_child') label = 'FAMILY SPOT';
  else if (archetype === 'delivery_cart') label = 'CART BAY';

  return {
    x_cm: best.x_cm,
    y_cm: best.y_cm,
    radius_cm: Math.max(26, Math.round(reqRadius * 0.95)),
    label,
    corridor_width_cm: Math.round(best.clearanceCm),
    archetype,
  };
}

function buildCorridorPolygon(
  spec: LiftClassSpec,
  targetX: number,
  targetY: number,
  laneWidthCm: number,
): [number, number][] {
  const half = clamp(laneWidthCm / 2, 24, spec.door_width_cm / 2);
  const doorCenterX = (spec.door_x_min_cm + spec.door_x_max_cm) / 2;
  const x0L = clamp(doorCenterX - half, spec.door_x_min_cm, spec.door_x_max_cm - 20);
  const x0R = clamp(doorCenterX + half, spec.door_x_min_cm + 20, spec.door_x_max_cm);
  const txL = clamp(targetX - half * 0.85, 10, spec.width_cm - 30);
  const txR = clamp(targetX + half * 0.85, 30, spec.width_cm - 10);
  const ty = clamp(targetY, 26, spec.depth_cm - 12);

  return [
    [Math.round(x0L), 0],
    [Math.round(x0R), 0],
    [Math.round(txR), Math.round(ty)],
    [Math.round(txL), Math.round(ty)],
  ];
}

/**
 * Browser-native parametric Space Matters spatial solver.
 * Mirrors backend/solver/{grid,corridor,optimizer}.py and adds:
 * - Parametric 4-lift-class support (Compact 11x13 -> Huge 24x22)
 * - Exit-first parting for trapped back-row alighting riders
 * - Low-mobility handrail anchoring (<=20 cm shift) for elderly riders
 * - Bonded group cohesion (parent + young child never separated)
 */
export function solveCabinGuidance(input: SolverInput): GuidanceFrame {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const spec = getLiftSpec(input.liftType);
  const phaseMode: SolverPhaseMode = input.phaseMode ?? 'boarding';
  const inCabinRiders = input.riders.filter((r) => r.in_cabin);
  const exitingRiders = inCabinRiders.filter((r) => r.exiting_now);
  const stayingRiders = inCabinRiders.filter((r) => !r.exiting_now);

  const reqLane = requiredLaneWidth(input.requestType, input.incomingArchetype, spec);
  const doorCenterX = (spec.door_x_min_cm + spec.door_x_max_cm) / 2;

  // Step 1: Evaluate baseline (current positions without shifting)
  const baseFootprints = inCabinRiders.map((r) => ({
    x_cm: r.x_cm,
    y_cm: r.y_cm,
    radius_cm: r.radius_cm + (r.extra_clearance_cm ? Math.round(r.extra_clearance_cm * 0.35) : 0),
  }));
  const baseGrid = buildClearanceGrid(spec, baseFootprints);
  const baseBFS = runCorridorBFS(spec, baseGrid.clearance, reqLane / 2);

  // Check if any exiting rider is currently blocked by another rider between them and the door
  let exitBlocked = false;
  let deepestExitRider: RiderEntity | null = null;
  for (const ex of exitingRiders) {
    if (!deepestExitRider || ex.y_cm > deepestExitRider.y_cm) deepestExitRider = ex;
    for (const st of stayingRiders) {
      if (st.y_cm < ex.y_cm - 8 && Math.abs(st.x_cm - doorCenterX) < Math.max(36, reqLane * 0.52)) {
        exitBlocked = true;
      }
    }
  }

  const baseSpot = pickOptimalIncomingSpot(
    spec,
    baseFootprints,
    input.requestType,
    input.incomingArchetype,
    baseBFS.reachable,
    baseGrid.clearance,
  );

  // If Guidance is OFF: zero shifts, report honest baseline state
  if (!input.guidanceEnabled) {
    const occupancyPct = Math.min(100, Math.round((baseGrid.occupiedCount / (spec.rows * spec.cols)) * 100));
    const hasAccess = Boolean(baseSpot);
    const status: LobbyStatus =
      exitingRiders.length > 0 && exitBlocked
        ? 'EXITING'
        : hasAccess || !input.requestType
          ? 'CLEAR'
          : 'FULL';

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      event: 'guidance_frame',
      source: input.source ?? 'sim',
      timestamp_ms: Date.now(),
      solver_latency_ms: Math.max(0.4, Math.round((t1 - t0) * 10) / 10),
      lift_type: spec.id,
      phase_mode: phaseMode,
      lobby_status: status,
      intervention_mode:
        !exitBlocked && status === 'CLEAR' && baseBFS.maxThresholdClearanceCm >= reqLane + 8
          ? 'standby_no_intervention'
          : 'reallocate',
      pre_arrival_sec: input.preArrivalSec ?? 0,
      riders: input.riders,
      shift_assignments: [],
      incoming_spot: baseSpot,
      clear_corridor_poly: baseSpot ? buildCorridorPolygon(spec, baseSpot.x_cm, baseSpot.y_cm, reqLane) : [],
      exit_corridor_poly: deepestExitRider
        ? buildCorridorPolygon(spec, deepestExitRider.x_cm, deepestExitRider.y_cm, 62)
        : undefined,
      metrics: {
        occupancy_pct: occupancyPct,
        doorway_clear: hasAccess && !exitBlocked,
        doorway_clearance_cm: Math.round(baseBFS.maxThresholdClearanceCm),
        avg_spacing_cm: computeAvgNearestNeighbor(inCabinRiders, spec),
        exit_lane_clear: !exitBlocked,
      },
      privacy_blob_grid: input.includePrivacyGrid ? buildPrivacyBlobGrid(spec, input.riders) : null,
    };
  }

  // Step 2: Determine if we need to shift compliant staying riders
  // Trigger shift when:
  // (a) Exiting rider is blocked in the back, OR
  // (b) Doorway corridor/landing spot is blocked, OR
  // (c) Door-hog clustering detected (riders standing near y < 52 while back half > 75% empty)
  const frontRiders = stayingRiders.filter(
    (r) => r.y_cm < Math.min(62, spec.depth_cm * 0.45) && Math.abs(r.x_cm - doorCenterX) < spec.door_width_cm * 0.58,
  );
  const rearRiders = stayingRiders.filter((r) => r.y_cm >= spec.depth_cm * 0.58);
  const doorHogging = frontRiders.length >= 2 && rearRiders.length <= Math.floor(stayingRiders.length / 3);

  const needsShift =
    exitBlocked ||
    (input.requestType !== null && !baseSpot) ||
    (input.requestType !== null && doorHogging) ||
    (input.requestType === 'wheelchair' && baseBFS.maxThresholdClearanceCm < 82);

  // Build candidate interior lattice spots for compliant staying riders
  const shiftAssignments: ShiftAssignment[] = [];
  const finalPositions = new Map<string, { x_cm: number; y_cm: number }>();
  for (const r of inCabinRiders) {
    finalPositions.set(r.id, { x_cm: r.x_cm, y_cm: r.y_cm });
  }

  if (needsShift && stayingRiders.length > 0) {
    const compliantMovers = stayingRiders.filter((r) => r.compliant);
    const fixedObstacles = stayingRiders.filter((r) => !r.compliant);

    if (compliantMovers.length > 0) {
      // Reserve corridor zone depending on mode (alighting vs boarding)
      const reserveHalfWidth = exitBlocked
        ? Math.max(32, Math.min(42, spec.door_width_cm * 0.42))
        : Math.max(34, Math.min(spec.width_cm * 0.44, spec.door_width_cm * 0.58));
      const reserveDepth = exitBlocked
        ? Math.min(spec.depth_cm - 14, (deepestExitRider?.y_cm ?? spec.depth_cm * 0.78) + 8)
        : input.requestType === 'wheelchair'
          ? Math.min(spec.depth_cm * 0.56, 76)
          : Math.min(spec.depth_cm * 0.50, 70);

      // Generate fine candidate target spots across cabin so <=50cm steps find exact perimeter/rear pockets
      const candidates: CandidateSpot[] = [];
      const stepX = spec.width_cm <= 120 ? 10 : 12;
      const stepY = 10;
      for (let y = 22; y <= spec.depth_cm - 20; y += stepY) {
        for (let x = 20; x <= spec.width_cm - 20; x += stepX) {
          // Skip spots overlapping fixed non-compliant obstacles
          let blockedByFixed = false;
          for (const fx of fixedObstacles) {
            if (dist2D(x, y, fx.x_cm, fx.y_cm) < fx.radius_cm + 20) {
              blockedByFixed = true;
              break;
            }
          }
          if (blockedByFixed) continue;

          const inDoorLane =
            y <= reserveDepth && Math.abs(x - doorCenterX) < reserveHalfWidth;
          // For wheelchair incoming, also keep right front panel zone clear
          const inPanelZone =
            input.requestType === 'wheelchair' &&
            dist2D(x, y, spec.panel_zone.x_cm - 20, spec.panel_zone.y_cm + 14) < 34;

          candidates.push({
            x_cm: x,
            y_cm: y,
            nearHandrail: isNearHandrail(x, y, spec),
            inCorridor: inDoorLane || inPanelZone,
          });
        }
      }

      // Ensure every mover also has their current spot as a valid fallback candidate
      for (const m of compliantMovers) {
        candidates.push({
          x_cm: m.x_cm,
          y_cm: m.y_cm,
          nearHandrail: isNearHandrail(m.x_cm, m.y_cm, spec),
          inCorridor:
            m.y_cm <= reserveDepth && Math.abs(m.x_cm - doorCenterX) < reserveHalfWidth,
        });
      }

      // Build cost matrix for Hungarian assignment
      const costMatrix: number[][] = compliantMovers.map((rider) => {
        const archSpec = ARCHETYPE_SPECS[rider.archetype];
        const maxShift = archSpec.max_shift_cm;
        const isElderly = rider.archetype === 'elderly_cane' || rider.archetype === 'elderly_walker';
        const isChildGroup = Boolean(rider.group_id);

        return candidates.map((spot) => {
          const d = dist2D(rider.x_cm, rider.y_cm, spot.x_cm, spot.y_cm);
          // Positive baseline preserves all negative rewards (rear tuck, handrail) without clamping to 0
          let cost = 5000 + d * d * 0.22;

          // Enforce humane single-step cap (<=50 cm commuters, <=20 cm elderly/wheelchair!)
          if (d > maxShift + 2) {
            cost += 22000 + (d - maxShift) * 800;
          }

          // Smooth penalty inside reserved doorway/exit cone + hard penalty right in front of door
          if (spot.inCorridor) {
            const centerProximity = Math.max(0, 1 - Math.abs(spot.x_cm - doorCenterX) / (reserveHalfWidth + 12));
            const frontProximity = Math.max(0, 1 - spot.y_cm / (reserveDepth + 12));
            cost += isElderly ? 450 : 6500 + (centerProximity + frontProximity) * 3200;
          }

          // During boarding, never encourage stepping CLOSER to the doorway (real riders step inward/back!)
          if (!exitBlocked && spot.y_cm < rider.y_cm - 4) {
            cost += 4200 + (rider.y_cm - spot.y_cm) * 60;
          }

          // Elderly riders strongly rewarded for handrail-adjacent spots without scrambling
          if (isElderly && spot.nearHandrail) {
            cost -= 620;
          }

          // Reward tucking cleanly toward rear & side perimeter walls when clearing doorway
          if (!exitBlocked) {
            const sideDist = Math.min(spot.x_cm, spec.width_cm - spot.x_cm);
            const rearProgress = spot.y_cm / spec.depth_cm;
            cost -= rearProgress * 1450;
            cost += sideDist * 4.5;
          }

          // In exit-first parting, reward parting toward the nearest side wall
          if (exitBlocked) {
            const sideDist = Math.min(spot.x_cm, spec.width_cm - spot.x_cm);
            cost += sideDist * 7.5;
          }

          // Keep family children safely inward away from front doors
          if (isChildGroup && spot.y_cm < 48) {
            cost += 2000;
          }

          return Math.max(1, cost);
        });
      });

      // Greedy spacing-aware Hungarian post-pass: ensure assigned candidates stay >= 34 cm apart
      const assignedCols = hungarianMinCost(costMatrix);
      const takenSpots: { x_cm: number; y_cm: number }[] = fixedObstacles.map((f) => ({
        x_cm: f.x_cm,
        y_cm: f.y_cm,
      }));

      // Apply assignments & enforce bonded group cohesion (parent + child within <= 42 cm)
      const groupTargets = new Map<string, { x_cm: number; y_cm: number }>();

      for (let i = 0; i < compliantMovers.length; i++) {
        const rider = compliantMovers[i];
        let colIdx = assignedCols[i];
        if (colIdx < 0 || colIdx >= candidates.length) continue;

        // If two movers picked spots within 32 cm (due to fine lattice), pick next lowest-cost non-overlapping spot
        const tooCloseToTaken = (cand: CandidateSpot) =>
          takenSpots.some((t) => dist2D(cand.x_cm, cand.y_cm, t.x_cm, t.y_cm) < 34);

        if (tooCloseToTaken(candidates[colIdx])) {
          let bestAlt = colIdx;
          let bestAltCost = INF;
          for (let j = 0; j < candidates.length; j++) {
            if (tooCloseToTaken(candidates[j])) continue;
            if (costMatrix[i][j] < bestAltCost) {
              bestAltCost = costMatrix[i][j];
              bestAlt = j;
            }
          }
          colIdx = bestAlt;
        }

        let tx = candidates[colIdx].x_cm;
        let ty = candidates[colIdx].y_cm;

        // Clamp exact movement distance to archetype's humane max shift
        const maxShift = ARCHETYPE_SPECS[rider.archetype].max_shift_cm;
        const d = dist2D(rider.x_cm, rider.y_cm, tx, ty);
        if (d > maxShift && d > 0.1) {
          const ratio = maxShift / d;
          tx = Math.round(rider.x_cm + (tx - rider.x_cm) * ratio);
          ty = Math.round(rider.y_cm + (ty - rider.y_cm) * ratio);
        }

        // Bonded group cohesion: keep second member tethered within 36 cm of anchor
        if (rider.group_id) {
          const anchor = groupTargets.get(rider.group_id);
          if (!anchor) {
            groupTargets.set(rider.group_id, { x_cm: tx, y_cm: ty });
          } else {
            const gd = dist2D(anchor.x_cm, anchor.y_cm, tx, ty);
            if (gd > 40) {
              const offsetX = anchor.x_cm > spec.width_cm / 2 ? -30 : 30;
              tx = clamp(anchor.x_cm + offsetX, 22, spec.width_cm - 22);
              ty = clamp(Math.max(48, anchor.y_cm + 6), 28, spec.depth_cm - 22);
            }
          }
        }

        tx = clamp(Math.round(tx), 20, spec.width_cm - 20);
        ty = clamp(Math.round(ty), 22, spec.depth_cm - 20);
        takenSpots.push({ x_cm: tx, y_cm: ty });
        finalPositions.set(rider.id, { x_cm: tx, y_cm: ty });

        const actualShift = Math.round(dist2D(rider.x_cm, rider.y_cm, tx, ty) * 10) / 10;
        if (actualShift >= 8) {
          const isElderly =
            rider.archetype === 'elderly_cane' || rider.archetype === 'elderly_walker';
          shiftAssignments.push({
            rider_id: rider.id,
            from_xy: [Math.round(rider.x_cm), Math.round(rider.y_cm)],
            to_xy: [tx, ty],
            shift_cm: actualShift,
            reason: exitBlocked
              ? 'exit_part'
              : isElderly
                ? 'handrail_anchor'
                : rider.group_id
                  ? 'group_keep'
                  : 'make_room',
            group_id: rider.group_id,
          });
        }
      }
    }
  }

  // Step 3: Re-evaluate post-shift clearance (excluding exiting riders once exit lane is cleared in exchange mode)
  const postRidersForBoarding = stayingRiders.map((r) => {
    const pos = finalPositions.get(r.id) ?? { x_cm: r.x_cm, y_cm: r.y_cm };
    return {
      x_cm: pos.x_cm,
      y_cm: pos.y_cm,
      radius_cm: r.radius_cm + (r.extra_clearance_cm ? Math.round(r.extra_clearance_cm * 0.32) : 0),
    };
  });

  const postGrid = buildClearanceGrid(spec, postRidersForBoarding);
  const postBFS = runCorridorBFS(spec, postGrid.clearance, reqLane / 2);
  const incomingSpot = pickOptimalIncomingSpot(
    spec,
    postRidersForBoarding,
    input.requestType,
    input.incomingArchetype,
    postBFS.reachable,
    postGrid.clearance,
  );

  // Check post-shift exit clearance
  let exitClearPost = true;
  if (deepestExitRider) {
    for (const st of stayingRiders) {
      const pos = finalPositions.get(st.id) ?? { x_cm: st.x_cm, y_cm: st.y_cm };
      if (pos.y_cm < deepestExitRider.y_cm - 8 && Math.abs(pos.x_cm - doorCenterX) < 30) {
        exitClearPost = false;
      }
    }
  }

  // Determine honest lobby status
  const occupancyPct = Math.min(
    100,
    Math.round((postGrid.occupiedCount / (spec.rows * spec.cols)) * 100),
  );
  let lobbyStatus: LobbyStatus = 'CLEAR';
  if (exitingRiders.length > 0 && (phaseMode === 'alighting' || exitBlocked)) {
    lobbyStatus = 'EXITING';
  } else if (input.requestType !== null && !incomingSpot) {
    lobbyStatus = 'FULL';
  } else if (shiftAssignments.length > 0 && (input.preArrivalSec ?? 0) > 1.2) {
    lobbyStatus = 'SHIFTING';
  } else {
    lobbyStatus = 'CLEAR';
  }

  const clearCorridorPoly = incomingSpot
    ? buildCorridorPolygon(spec, incomingSpot.x_cm, incomingSpot.y_cm, reqLane)
    : [];
  const exitCorridorPoly = deepestExitRider
    ? buildCorridorPolygon(spec, deepestExitRider.x_cm, deepestExitRider.y_cm, 62)
    : undefined;

  const interventionMode: InterventionMode =
    shiftAssignments.length === 0 &&
    !exitBlocked &&
    lobbyStatus === 'CLEAR' &&
    postBFS.maxThresholdClearanceCm >= reqLane + 8
      ? 'standby_no_intervention'
      : 'reallocate';

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    event: 'guidance_frame',
    source: input.source ?? 'sim',
    timestamp_ms: Date.now(),
    solver_latency_ms: Math.max(0.4, Math.round((t1 - t0) * 10) / 10),
    lift_type: spec.id,
    phase_mode: phaseMode,
    lobby_status: lobbyStatus,
    intervention_mode: interventionMode,
    pre_arrival_sec: input.preArrivalSec ?? 0,
    riders: input.riders,
    shift_assignments: shiftAssignments,
    incoming_spot: lobbyStatus === 'FULL' ? null : incomingSpot,
    clear_corridor_poly: clearCorridorPoly,
    exit_corridor_poly: exitCorridorPoly,
    metrics: {
      occupancy_pct: occupancyPct,
      doorway_clear: lobbyStatus !== 'FULL' && Boolean(incomingSpot || !input.requestType),
      doorway_clearance_cm: Math.round(postBFS.maxThresholdClearanceCm),
      avg_spacing_cm: computeAvgNearestNeighbor(
        postRidersForBoarding.length > 0 ? postRidersForBoarding : inCabinRiders,
        spec,
      ),
      exit_lane_clear: exitClearPost,
    },
    privacy_blob_grid: input.includePrivacyGrid ? buildPrivacyBlobGrid(spec, input.riders) : null,
  };
}
