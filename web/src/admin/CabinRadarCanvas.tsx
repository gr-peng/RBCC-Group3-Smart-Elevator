import React, { useEffect, useRef } from 'react';
import { getLiftSpec } from '../engine/liftSpecs';
import { ARCHETYPE_SPECS } from '../types/contract';
import type { DeviceTelemetry } from '../types/fleet';

interface CabinRadarCanvasProps {
  telemetry: DeviceTelemetry;
  width?: number;
  height?: number;
  playerView?: boolean;
}

const ARCHETYPE_COLORS: Record<string, string> = {
  commuter: '#e5e7eb',
  luggage: '#fb923c',
  fragile_model: '#f59e0b',
  parent_child: '#38bdf8',
  stroller: '#0ea5e9',
  elderly_cane: '#c084fc',
  elderly_walker: '#a855f7',
  wheelchair: '#4ade80',
  delivery_cart: '#f43f5e',
};

/**
 * Crisp 2D Metric Cabin Floorplan Radar for `/admin` device cards.
 * Renders exact Lift Class proportions (`110×130` -> `240×220`), doorway opening,
 * luminous `#FAF089` clear/exit corridors, shift vectors, NPC archetypes,
 * and the live Player position + directional FOV viewing cone!
 */
export const CabinRadarCanvas: React.FC<CabinRadarCanvasProps> = ({
  telemetry,
  width = 280,
  height = 170,
  playerView = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const spec = getLiftSpec(telemetry.liftType);
    const padTop = 14;
    const padBottom = playerView ? 40 : 34; // room for lobby space below y = 0
    const padX = 16;

    const availW = width - padX * 2;
    const availH = height - padTop - padBottom;
    const scale = Math.min(availW / spec.width_cm, availH / spec.depth_cm);

    const cabinW = spec.width_cm * scale;
    const cabinH = spec.depth_cm * scale;
    const originX = (width - cabinW) / 2;
    // y_cm = 0 (doors) at bottom of cabin rect; y_cm = depth_cm (rear wall) at top!
    const doorLineY = padTop + cabinH;

    const toPx = (x_cm: number, y_cm: number): [number, number] => [
      originX + x_cm * scale,
      doorLineY - y_cm * scale,
    ];

    // Background
    ctx.fillStyle = '#121214';
    ctx.fillRect(0, 0, width, height);

    // Lobby zone band below doors (+ External Lobby Camera sensing footprint when active)
    const extState = telemetry.externalLobbyState ?? 'idle';
    ctx.fillStyle = '#252528';
    ctx.fillRect(originX - 18, doorLineY, cabinW + 36, padBottom);
    if (extState !== 'idle') {
      const [zMinX] = toPx(Math.max(0, spec.door_x_min_cm - 22), 0);
      const [zMaxX] = toPx(Math.min(spec.width_cm, spec.door_x_max_cm + 22), 0);
      const isCancelled = extState === 'departed_cancelled';
      ctx.fillStyle = isCancelled ? 'rgba(16,185,129,0.22)' : 'rgba(245,158,11,0.24)';
      ctx.fillRect(zMinX, doorLineY + 2, zMaxX - zMinX, padBottom - 4);
      ctx.strokeStyle = isCancelled ? '#10b981' : '#f59e0b';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(zMinX, doorLineY + 2, zMaxX - zMinX, padBottom - 4);
      ctx.fillStyle = isCancelled ? '#6ee7b7' : '#fcd34d';
      ctx.font = 'bold 8px "JetBrains Mono", monospace';
      ctx.fillText(isCancelled ? 'EXT CAM: EMPTY (CANCELLED)' : 'EXT CAM: WAITING', zMinX + 4, height - 6);
    }

    // Cabin interior slate
    ctx.fillStyle = '#191a1d';
    ctx.fillRect(originX, padTop, cabinW, cabinH);

    // 10 cm metric grid
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    for (let c = 0; c <= spec.cols; c++) {
      const x = originX + c * spec.cell_cm * scale;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, doorLineY);
      ctx.stroke();
    }
    for (let r = 0; r <= spec.rows; r++) {
      const y = doorLineY - r * spec.cell_cm * scale;
      ctx.beginPath();
      ctx.moveTo(originX, y);
      ctx.lineTo(originX + cabinW, y);
      ctx.stroke();
    }

    const standbyQuiet =
      telemetry.phase === 'riding' ||
      (telemetry.scenarioId === 's1_no_intervention' &&
        telemetry.interventionMode === 'standby_no_intervention' &&
        telemetry.shiftAssignments.length === 0);

    // Clear corridor polygon
    if (telemetry.guidanceEnabled && !standbyQuiet && telemetry.clearCorridorPoly.length >= 3) {
      ctx.fillStyle =
        telemetry.lobbyStatus === 'FULL'
          ? 'rgba(239,68,68,0.22)'
          : 'rgba(250,240,137,0.20)';
      ctx.beginPath();
      telemetry.clearCorridorPoly.forEach(([x, y], idx) => {
        const [px, py] = toPx(x, y);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
    }

    // Exit corridor polygon when parting
    if (telemetry.guidanceEnabled && telemetry.exitCorridorPoly && telemetry.lobbyStatus === 'EXITING') {
      ctx.fillStyle = 'rgba(253,224,71,0.28)';
      ctx.beginPath();
      telemetry.exitCorridorPoly.forEach(([x, y], idx) => {
        const [px, py] = toPx(x, y);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
    }

    // Cabin walls border
    ctx.strokeStyle = '#d4d4d0';
    ctx.lineWidth = 2;
    ctx.strokeRect(originX, padTop, cabinW, cabinH);

    // Door opening gap along bottom wall
    const [dMinX] = toPx(spec.door_x_min_cm, 0);
    const [dMaxX] = toPx(spec.door_x_max_cm, 0);
    ctx.strokeStyle = telemetry.doorOpenProgress > 0.3 ? '#4ade80' : '#faf089';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(dMinX, doorLineY);
    ctx.lineTo(dMaxX, doorLineY);
    ctx.stroke();

    // Target shift arrows & rings
    if (telemetry.guidanceEnabled && !standbyQuiet) {
      for (const sh of telemetry.shiftAssignments) {
        const [fx, fy] = toPx(sh.from_xy[0], sh.from_xy[1]);
        const [tx, ty] = toPx(sh.to_xy[0], sh.to_xy[1]);
        ctx.strokeStyle = '#faf089';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(tx, ty);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(tx, ty, sh.rider_id === 'player' && playerView ? 11 : 8, 0, Math.PI * 2);
        ctx.stroke();
        if (playerView && sh.rider_id === 'player') {
          ctx.save();
          ctx.translate(tx, ty);
          ctx.rotate(Math.atan2(ty - fy, tx - fx));
          ctx.strokeStyle = '#faf089';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(-19, -5);
          ctx.lineTo(-12, 0);
          ctx.lineTo(-19, 5);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Incoming YOUR SPOT ring
      if (telemetry.incomingSpot && telemetry.lobbyStatus !== 'FULL') {
        const [sx, sy] = toPx(telemetry.incomingSpot.x_cm, telemetry.incomingSpot.y_cm);
        ctx.strokeStyle = '#faf089';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(8, telemetry.incomingSpot.radius_cm * scale * 0.72), 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // NPC Riders (+ metric 2D detection bounding boxes & Qwen clearance envelopes in admin radar mode)
    const propTags: Record<string, string> = {
      luggage: 'BAG',
      fragile_model: 'MOD',
      stroller: 'STR',
      wheelchair: 'WCH',
      delivery_cart: 'CART',
      elderly_cane: 'ELD',
      elderly_walker: 'WLK',
      parent_child: 'FAM',
    };
    const qwenExtraCm = telemetry.qwenDetection?.extra_clearance_cm ?? 0;

    for (const r of telemetry.riders) {
      const clampedY = Math.max(playerView ? -34 : -28, r.y_cm);
      const [rx, ry] = toPx(r.x_cm, clampedY);
      const rad = Math.max(4.5, r.radius_cm * scale * 0.62);
      const color = r.staring_phone ? '#ef4444' : ARCHETYPE_COLORS[r.archetype] ?? '#e5e7eb';

      if (!playerView) {
        const archSpec = ARCHETYPE_SPECS[r.archetype];
        const halfW = Math.max(r.radius_cm, archSpec.radius_cm) * scale * 0.78;
        const halfD = Math.max(r.radius_cm, archSpec.radius_cm + archSpec.extra_clearance_cm * 0.4) * scale * 0.85;
        const isProp = r.archetype in propTags;
        const extra =
          (r.archetype === 'luggage' || r.archetype === 'fragile_model') && qwenExtraCm > 0
            ? qwenExtraCm * scale * 0.35
            : isProp
              ? 3
              : 0;

        // Dashed Qwen clearance buffer envelope around detected props/priority riders
        if (isProp) {
          ctx.save();
          ctx.strokeStyle = 'rgba(250, 240, 137, 0.72)';
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 2]);
          ctx.strokeRect(
            rx - halfW - extra,
            ry - halfD - extra,
            (halfW + extra) * 2,
            (halfD + extra) * 2,
          );
          ctx.restore();
        }

        // Solid 2D metric bounding box
        ctx.strokeStyle = r.staring_phone ? '#ef4444' : color;
        ctx.lineWidth = isProp ? 1.4 : 0.9;
        ctx.strokeRect(rx - halfW, ry - halfD, halfW * 2, halfD * 2);

        const tag = propTags[r.archetype];
        if (tag) {
          ctx.fillStyle = color;
          ctx.font = 'bold 7px "JetBrains Mono", monospace';
          ctx.fillText(tag, rx - halfW, ry - halfD - 2);
        }
      }

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Player Position + Directional Look FOV Cone ("What they're looking at!")
    const clampedPY = Math.max(-26, telemetry.playerYcm);
    const [px, py] = toPx(telemetry.playerXcm, clampedPY);
    // yaw=0 looks straight into cabin (up on radar = -PI/2 in canvas coords)
    const lookAngle = -Math.PI / 2 - telemetry.playerYawRad;
    ctx.fillStyle = 'rgba(250, 240, 137, 0.30)';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, 32, lookAngle - 0.45, lookAngle + 0.45);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#faf089';
    ctx.beginPath();
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Subtle metric corner caption (stays left of top-right POV/RADAR pill)
    ctx.fillStyle = 'rgba(242,241,236,0.78)';
    ctx.font = 'bold 9px "JetBrains Mono", monospace';
    if (playerView) {
      ctx.fillText(`${spec.width_cm}×${spec.depth_cm}cm`, 6, 11);
      ctx.textAlign = 'right';
      ctx.fillText('F' + telemetry.currentFloor + '  ' + (telemetry.doorOpenProgress > .3 ? 'OPEN' : 'CLOSED'), width - 6, 11);
      ctx.textAlign = 'left';
    } else ctx.fillText(
      `${spec.width_cm}×${spec.depth_cm} · OCC ${telemetry.metrics.occupancy_pct}% · CLR ${telemetry.metrics.doorway_clearance_cm}cm`,
      6,
      11,
    );
  }, [telemetry, width, height, playerView]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      aria-label="Live simulated cabin map"
      className={playerView ? 'block h-auto w-full bg-slatefloor' : 'block h-[170px] w-full bg-slatefloor'}
    />
  );
};
