import type { GuidanceFrame as Frame, XY } from '../../../../shared/v1';
import type { GameStoreState as Game } from '../../store/useGameStore';
import type { LiveWebSocketAdapter } from './liveWebSocketAdapter';
import { guidance } from './liveContract';

export function livePatch(s: Game, f: Frame): Partial<Game> {
  const frame = guidance(f);
  const me = f.riders.find(r => r.id === 'player');
  const stop = !!me && (f.phase === 'pre_arrival' || f.phase === 'exchange');
  const phase = stop ? 'mid_ride_shift' :
    f.phase === 'travel' ? 'riding' :
    f.phase === 'arrived' ? 'debrief' :
    f.phase === 'wait_next' ? 'wait_next' :
    f.phase === 'pre_arrival' ? 'pre_arrival' : 'doors_open';
  const decisions = f.decisions ?? [];
  const decision = decisions.find(d => d.floor === f.floor);
  const skips = decisions.filter(d => d.kind !== 'jev_stop');
  const current = stop ? s.scenario.mid_ride_stops.find(ev => ev.floor === f.floor) ?? null : null;
  const activeStopEvent = current && decision?.jevDecision ? { ...current, jev_decision: decision.jevDecision } : current;
  const score = f.metrics.doorway_clear === null ? s.spaceScore : Math.min(99, Math.round(
    (f.metrics.doorway_clear ? 40 : 12) + Math.max(8, Math.min(35, f.metrics.avg_spacing_cm * 35 / 72)) +
    (f.guidance_enabled ? 15 : 0) + (me && s.playerFollowedRing ? 10 : 4)));
  const patch: Partial<Game> = {
    activeBypassEvent: decision ? { ...decision, expiresAt: Date.now() + 4500 } : null,
    externalLobbyState: f.external_lobby ?? 'idle', skippedStops: skips.length,
    timeSavedSec: skips.reduce((sum, d) => sum + d.timeSavedSec, 0),
    totalExits: s.scenario.mid_ride_stops.reduce((n, st) => n + st.exiting_rider_ids.length, 0),
    phase, activeStopEvent, currentFloor: f.floor, elevatorVisualFloor: f.floor,
    preArrivalSec: f.pre_arrival_sec || f.wait_next_sec, riders: frame.riders, guidanceFrame: frame,
    midRideSubPhase: !stop ? 'done' : f.phase === 'pre_arrival' ? 'approaching' :
      f.exit_id ? 'exiting' : 'boarding',
    midShiftFollowed: !frame.shift_assignments.some(a => a.rider_id === 'player'),
    lockedSpot: f.phase === 'boarding' ? frame.incoming_spot : null,
    maxShiftObserved: Math.max(s.maxShiftObserved, ...f.shift_assignments.map(a => a.shift_cm)),
    skippedCars: f.phase === 'wait_next' ? 1 : s.skippedCars,
    spaceScore: score, playerInCabin: !!me,
    completedStopFloors: [...new Set([...skips.map(d => d.floor), ...f.telemetry.events.map(ev => ev.floor)])],
    wheelchairBoarded: f.telemetry.events.some(e => e.kind === 'wheelchair' && e.result === 'boarded'),
    exitsUnblocked: f.telemetry.events.filter(e => e.result === 'exited').length,
  };
  if (me && !s.snapTarget) {
    patch.playerXcm = me.x_cm;
    patch.playerYcm = me.y_cm;
    if (f.phase === 'select_floor') patch.playerFollowedRing = f.guidance_enabled;
  }
  if (s.phase === 'doors_open' && phase === 'riding') patch.yawAutoAlignTarget = Math.PI;
  return patch;
}

export function sendPose(client: LiveWebSocketAdapter, s: Game, xy: XY, floor?: number) {
  client.awaitingPose = client.send({
    event: 'player_state', in_cabin: true, x_cm: xy[0], y_cm: xy[1],
    yaw_rad: s.playerYawRad, pitch_rad: s.playerPitchRad, pressed_floor: floor,
  });
}

/** The client only interpolates the player's move. NPCs and phase changes require a server frame. */
export function liveAction(client: LiveWebSocketAdapter, s: Game, set: (p: Partial<Game>) => void, floor?: number) {
  const f = client.frame;
  if (!f || s.paused || s.restartPending) return;
  if (floor !== undefined) {
    if (f.phase !== 'boarding' && f.phase !== 'select_floor') return;
    if (floor < 1 || floor >= f.floor) return s.showToast('Choose a lower floor');
    set({ targetFloor: floor, pressedFloors: [floor], autoBoardHeld: false });
    if (f.phase === 'select_floor') {
      sendPose(client, s, [s.playerXcm, s.playerYcm], floor);
      return;
    }
    client.pendingFloor = floor;
  }
  if (s.snapTarget || client.awaitingPose) return;
  const shift = f.shift_assignments.find(assignment => assignment.rider_id === 'player');
  let path: XY[];
  if (shift && s.playerInCabin) {
    path = [shift.to_xy];
  } else if (f.phase === 'boarding' && f.lobby_status === 'CLEAR' && f.lane_path_cm.length) {
    const lane = f.lane_path_cm;
    path = [[lane[0][0], -30], ...lane];
  } else return;
  set({ snapTarget: path[0], snapQueue: path.slice(1), snapIsSpot: f.guidance_enabled });
}
