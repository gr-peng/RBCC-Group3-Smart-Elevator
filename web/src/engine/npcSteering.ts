import { getLiftSpec, type LiftClassId } from './liftSpecs';
import { ARCHETYPE_SPECS, type RiderEntity } from '../types/contract';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Smoothly steps all NPC riders toward their assigned (target_x_cm, target_y_cm)
 * with realistic archetype speeds (slower for elderly/stroller/wheelchair) and
 * soft collision separation so riders never clip into each other or cabin walls.
 */
export function stepNpcSteering(
  riders: RiderEntity[],
  liftType: LiftClassId,
  dt: number,
  playerPos?: { inCabin: boolean; x_cm: number; y_cm: number },
  doorsOpen = true,
): RiderEntity[] {
  const spec = getLiftSpec(liftType);
  const clampedDt = Math.min(0.08, Math.max(0.001, dt));
  let anyChanged = false;

  const next = riders.map((r) => {
    const enteringFromLobby = r.in_cabin && !r.exiting_now && r.y_cm < 14;
    // Wait until doors actually open before crossing the threshold in either direction
    if (!doorsOpen && ((r.exiting_now && r.y_cm <= 26) || enteringFromLobby)) {
      return r;
    }

    const tx = r.target_x_cm ?? r.x_cm;
    const ty = r.target_y_cm ?? r.y_cm;
    const dx = tx - r.x_cm;
    const dy = ty - r.y_cm;
    const dist = Math.hypot(dx, dy);

    if (dist < 0.35) {
      // Gently face toward the doorway (yaw = 0) when stationary inside the cabin
      const desiredYaw = r.in_cabin ? 0 : Math.PI;
      const currentYaw = r.yaw_rad ?? desiredYaw;
      const yawDiff = Math.atan2(Math.sin(desiredYaw - currentYaw), Math.cos(desiredYaw - currentYaw));
      if (Math.abs(yawDiff) > 0.02) {
        anyChanged = true;
        return { ...r, yaw_rad: currentYaw + yawDiff * Math.min(1, clampedDt * 5) };
      }
      return r;
    }

    anyChanged = true;
    const arch = ARCHETYPE_SPECS[r.archetype];
    const speedCmPerSec = arch.walk_speed_mps * 100 * 0.85;
    const maxStep = speedCmPerSec * clampedDt;
    const step = Math.min(dist, maxStep);

    let nx = r.x_cm + (dx / dist) * step;
    let ny = r.y_cm + (dy / dist) * step;

    // Gentle separation from player if already inside cabin interior
    if (r.in_cabin && !r.exiting_now && r.y_cm >= 14 && playerPos?.inCabin) {
      const pdx = nx - playerPos.x_cm;
      const pdy = ny - playerPos.y_cm;
      const pd = Math.hypot(pdx, pdy);
      const minSep = r.radius_cm + 20;
      if (pd > 0.1 && pd < minSep) {
        const push = (minSep - pd) * 0.25;
        nx += (pdx / pd) * push;
        ny += (pdy / pd) * push;
      }
    }

    if (r.in_cabin && !r.exiting_now) {
      if (r.y_cm >= 14) {
        nx = clamp(nx, 18, spec.width_cm - 18);
        ny = clamp(ny, 20, spec.depth_cm - 18);
      } else {
        // Walking in from the lobby: steer through the open doorway without teleporting ny
        nx = clamp(nx, spec.door_x_min_cm + 14, spec.door_x_max_cm - 14);
      }
    }

    // Face direction of movement in Three.js coordinates (+X right, -Z deeper into cabin)
    const moveYaw = Math.atan2(dx, -dy);
    const prevYaw = r.yaw_rad ?? 0;
    const yawDiff = Math.atan2(Math.sin(moveYaw - prevYaw), Math.cos(moveYaw - prevYaw));

    return {
      ...r,
      x_cm: nx,
      y_cm: ny,
      yaw_rad: prevYaw + yawDiff * Math.min(1, clampedDt * 8),
    };
  });

  // Soft pairwise separation for in-cabin interior non-exiting riders
  for (let i = 0; i < next.length; i++) {
    const a = next[i];
    if (!a.in_cabin || a.exiting_now || a.y_cm < 14) continue;
    for (let j = i + 1; j < next.length; j++) {
      const b = next[j];
      if (!b.in_cabin || b.exiting_now || b.y_cm < 14) continue;
      const dx = b.x_cm - a.x_cm;
      const dy = b.y_cm - a.y_cm;
      const d = Math.hypot(dx, dy);
      const minSep = (a.radius_cm + b.radius_cm) * 0.72;
      if (d > 0.05 && d < minSep) {
        anyChanged = true;
        const push = (minSep - d) * 0.16;
        const ux = dx / d;
        const uy = dy / d;
        next[i] = {
          ...next[i],
          x_cm: clamp(next[i].x_cm - ux * push, 18, spec.width_cm - 18),
          y_cm: clamp(next[i].y_cm - uy * push, 20, spec.depth_cm - 18),
        };
        next[j] = {
          ...next[j],
          x_cm: clamp(next[j].x_cm + ux * push, 18, spec.width_cm - 18),
          y_cm: clamp(next[j].y_cm + uy * push, 20, spec.depth_cm - 18),
        };
      }
    }
  }

  return anyChanged ? next : riders;
}
