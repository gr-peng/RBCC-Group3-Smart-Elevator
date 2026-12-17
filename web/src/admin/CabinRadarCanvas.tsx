import React, { useEffect, useRef } from 'react';
import { getLiftSpec } from '../engine/liftSpecs';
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

    // Lobby zone band below doors
    ctx.fillStyle = '#252528';
    ctx.fillRect(originX - 18, doorLineY, cabinW + 36, padBottom);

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

    // Clear corridor polygon
    if (telemetry.guidanceEnabled && telemetry.clearCorridorPoly.length >= 3) {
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
    if (telemetry.guidanceEnabled) {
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

    // NPC Riders
    for (const r of telemetry.riders) {
      const clampedY = Math.max(playerView ? -34 : -28, r.y_cm);
      const [rx, ry] = toPx(r.x_cm, clampedY);
      const rad = Math.max(4.5, r.radius_cm * scale * 0.62);
      ctx.fillStyle = r.staring_phone ? '#ef4444' : ARCHETYPE_COLORS[r.archetype] ?? '#e5e7eb';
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

    // Subtle metric corner caption
    ctx.fillStyle = 'rgba(242,241,236,0.75)';
    ctx.font = 'bold 9px "JetBrains Mono", monospace';
    ctx.fillText(`${spec.width_cm}×${spec.depth_cm}cm`, 6, 11);
    if (playerView) {
      ctx.textAlign = 'right';
      ctx.fillText('F' + telemetry.currentFloor + '  ' + (telemetry.doorOpenProgress > .3 ? 'OPEN' : 'CLOSED'), width - 6, 11);
      ctx.textAlign = 'left';
    } else ctx.fillText(`CLR ${telemetry.metrics.doorway_clearance_cm}cm`, width - 66, 11);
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
