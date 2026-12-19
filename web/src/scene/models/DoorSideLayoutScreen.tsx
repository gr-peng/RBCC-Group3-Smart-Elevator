import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LiftClassSpec } from '../../engine/liftSpecs';
import { useGameStore } from '../../store/useGameStore';
import type {
  IncomingSpot,
  LobbyStatus,
  RiderEntity,
  ShiftAssignment,
} from '../../types/contract';
import type { GamePhase } from '../../types/fleet';

export interface DoorSideLayoutScreenProps {
  spec: LiftClassSpec;
  phase: GamePhase;
  currentFloor: number;
  doorOpenProgress?: number;
  guidanceEnabled: boolean;
  lobbyStatus: LobbyStatus;
  riders: RiderEntity[];
  shiftAssignments: ShiftAssignment[];
  incomingSpot: IncomingSpot | null;
  clearCorridorPoly: [number, number][];
  exitCorridorPoly?: [number, number][];
  playerXcm: number;
  playerYcm: number;
  playerYawRad: number;
  playerInCabin: boolean;
  standbyQuiet?: boolean;
  widthM: number;
  heightM: number;
  position: [number, number, number];
  rotation?: [number, number, number];
  variant: 'lobby' | 'cabin';
  onClickSpot?: () => void;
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

const CANVAS_W = 320;
const CANVAS_H = 400;

/**
 * Architectural Door-Side Live Top-Down Cabin Layout LCD Screen.
 * Shows exact cabin occupancy, riders, clear corridor, shift arrows,
 * live player position, and the pulsing yellow target spot where incoming
 * or shifting riders should move.
 */
const DEFAULT_ROT: [number, number, number] = [0, 0, 0];

export const DoorSideLayoutScreen: React.FC<DoorSideLayoutScreenProps> = React.memo(({
  spec,
  phase,
  currentFloor,
  doorOpenProgress,
  guidanceEnabled,
  lobbyStatus,
  riders,
  shiftAssignments,
  incomingSpot,
  clearCorridorPoly,
  exitCorridorPoly,
  playerXcm,
  playerYcm,
  playerYawRad,
  playerInCabin,
  standbyQuiet = false,
  widthM,
  heightM,
  position,
  rotation = DEFAULT_ROT,
  variant,
  onClickSpot,
}) => {
  const accumRef = useRef(1); // redraw immediately on first frame

  const { canvas, texture } = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = CANVAS_W;
    c.height = CANVAS_H;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 2;
    return { canvas: c, texture: t };
  }, []);

  useEffect(() => {
    return () => {
      texture.dispose();
    };
  }, [texture]);

  useFrame((state, dt) => {
    accumRef.current += dt;
    if (accumRef.current < 0.125) return; // ~8 Hz live LCD refresh
    accumRef.current = 0;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // On playable Desktop/VR views ElevatorWorld passes (0, 0, 0); pull live store pose without React re-renders.
    const useLiveStore = playerXcm === 0 && playerYcm === 0 && doorOpenProgress === undefined;
    const gs = useLiveStore ? useGameStore.getState() : null;
    const pX = gs ? gs.playerXcm : playerXcm;
    const pY = gs ? gs.playerYcm : playerYcm;
    const pYaw = gs ? gs.playerYawRad : playerYawRad;
    const pInCabin = gs ? gs.playerInCabin : playerInCabin;
    const doorsOpen = gs ? gs.doorOpenProgress : (doorOpenProgress ?? 0);
    const pulse = 0.72 + 0.28 * Math.sin(state.clock.getElapsedTime() * 4.2);

    // Background slate bezel fill
    ctx.fillStyle = '#0f1014';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Outer Swiss hairline border
    ctx.strokeStyle = '#33363f';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, CANVAS_W - 8, CANVAS_H - 8);

    // Header bar
    ctx.fillStyle = '#181a20';
    ctx.fillRect(6, 6, CANVAS_W - 12, 46);
    ctx.strokeStyle = '#2d3039';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(6, 52);
    ctx.lineTo(CANVAS_W - 6, 52);
    ctx.stroke();

    const occCount = riders.filter((r) => r.in_cabin).length + (pInCabin ? 1 : 0);
    const occPct = Math.min(100, Math.round((occCount / Math.max(1, Math.round((spec.width_cm * spec.depth_cm) / 3500))) * 100));

    ctx.fillStyle = '#f2f1ec';
    ctx.font = 'bold 14px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`LAYOUT · F${String(currentFloor).padStart(2, '0')}`, 16, 26);

    ctx.fillStyle = '#a1a1aa';
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.fillText(`${spec.width_cm}×${spec.depth_cm}cm · ~${occPct}%`, 16, 43);

    // Status pill top-right
    const statusLabel = standbyQuiet
      ? 'STANDBY'
      : lobbyStatus === 'FULL'
        ? 'FULL'
        : lobbyStatus === 'SHIFTING'
          ? 'SHIFT'
          : lobbyStatus === 'EXITING'
            ? 'EXIT'
            : 'CLEAR';
    const statusBg =
      lobbyStatus === 'FULL'
        ? '#dc2626'
        : lobbyStatus === 'SHIFTING' || lobbyStatus === 'EXITING'
          ? '#faf089'
          : standbyQuiet
            ? '#475569'
            : '#22c55e';
    const statusFg = lobbyStatus === 'FULL' || standbyQuiet ? '#ffffff' : '#111113';

    ctx.fillStyle = statusBg;
    ctx.fillRect(CANVAS_W - 92, 14, 76, 26);
    ctx.fillStyle = statusFg;
    ctx.font = 'bold 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(statusLabel, CANVAS_W - 54, 32);
    ctx.textAlign = 'left';

    // Top-down cabin coordinate frame
    const padX = 28;
    const mapTop = 72;
    const footerH = 54;
    const lobbyBandH = 44;
    const mapBottomLimit = CANVAS_H - footerH - lobbyBandH;
    const availW = CANVAS_W - padX * 2;
    const availH = mapBottomLimit - mapTop;
    const scale = Math.min(availW / spec.width_cm, availH / spec.depth_cm);

    const cabinW = spec.width_cm * scale;
    const cabinH = spec.depth_cm * scale;
    const originX = (CANVAS_W - cabinW) / 2;
    const doorLineY = mapTop + (availH - cabinH) / 2 + cabinH;
    const cabinTopY = doorLineY - cabinH;

    const toPx = (xCm: number, yCm: number): [number, number] => [
      originX + xCm * scale,
      doorLineY - yCm * scale,
    ];

    // Lobby threshold band below doors
    ctx.fillStyle = '#1b1d24';
    ctx.fillRect(originX - 14, doorLineY, cabinW + 28, lobbyBandH);

    // Cabin interior fill
    ctx.fillStyle = '#14161b';
    ctx.fillRect(originX, cabinTopY, cabinW, cabinH);

    // Subtle 10 cm metric grid
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    for (let c = 0; c <= spec.cols; c++) {
      const gx = originX + c * spec.cell_cm * scale;
      ctx.beginPath();
      ctx.moveTo(gx, cabinTopY);
      ctx.lineTo(gx, doorLineY);
      ctx.stroke();
    }
    for (let r = 0; r <= spec.rows; r++) {
      const gy = doorLineY - r * spec.cell_cm * scale;
      ctx.beginPath();
      ctx.moveTo(originX, gy);
      ctx.lineTo(originX + cabinW, gy);
      ctx.stroke();
    }

    // Clear / Exit corridor polygons
    if (guidanceEnabled && !standbyQuiet && clearCorridorPoly.length >= 3) {
      ctx.fillStyle =
        lobbyStatus === 'FULL' ? 'rgba(239,68,68,0.22)' : 'rgba(250,240,137,0.22)';
      ctx.beginPath();
      clearCorridorPoly.forEach(([cx, cy], idx) => {
        const [qx, qy] = toPx(cx, cy);
        if (idx === 0) ctx.moveTo(qx, qy);
        else ctx.lineTo(qx, qy);
      });
      ctx.closePath();
      ctx.fill();
    }

    if (guidanceEnabled && exitCorridorPoly && exitCorridorPoly.length >= 3 && lobbyStatus === 'EXITING') {
      ctx.fillStyle = 'rgba(253,224,71,0.3)';
      ctx.beginPath();
      exitCorridorPoly.forEach(([cx, cy], idx) => {
        const [qx, qy] = toPx(cx, cy);
        if (idx === 0) ctx.moveTo(qx, qy);
        else ctx.lineTo(qx, qy);
      });
      ctx.closePath();
      ctx.fill();
    }

    // Cabin structural walls border
    ctx.strokeStyle = '#d4d4d0';
    ctx.lineWidth = 3;
    ctx.strokeRect(originX, cabinTopY, cabinW, cabinH);

    // Door opening gap indicator along bottom edge
    const [dMinX] = toPx(spec.door_x_min_cm, 0);
    const [dMaxX] = toPx(spec.door_x_max_cm, 0);
    const doorMidX = (dMinX + dMaxX) / 2;
    ctx.strokeStyle = doorsOpen > 0.35 ? '#4ade80' : '#faf089';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(dMinX, doorLineY);
    ctx.lineTo(dMaxX, doorLineY);
    ctx.stroke();

    ctx.fillStyle = 'rgba(242,241,236,0.6)';
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(doorsOpen > 0.35 ? 'DOORS OPEN' : 'DOORS', doorMidX, doorLineY + lobbyBandH - 8);

    // Shift arrows and target rings
    const playerShift = shiftAssignments.find((a) => a.rider_id === 'player');
    if (guidanceEnabled && !standbyQuiet) {
      for (const sh of shiftAssignments) {
        const [fx, fy] = toPx(sh.from_xy[0], sh.from_xy[1]);
        const [tx, ty] = toPx(sh.to_xy[0], sh.to_xy[1]);
        const isMe = sh.rider_id === 'player';

        ctx.strokeStyle = '#faf089';
        ctx.lineWidth = isMe ? 3.5 : 2;
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(tx, ty);
        ctx.stroke();

        // Arrowhead
        const ang = Math.atan2(ty - fy, tx - fx);
        ctx.fillStyle = '#faf089';
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx - Math.cos(ang - 0.5) * 9, ty - Math.sin(ang - 0.5) * 9);
        ctx.lineTo(tx - Math.cos(ang + 0.5) * 9, ty - Math.sin(ang + 0.5) * 9);
        ctx.closePath();
        ctx.fill();

        // Pulsing target ring
        ctx.beginPath();
        ctx.arc(tx, ty, (isMe ? 15 : 10) * pulse, 0, Math.PI * 2);
        ctx.stroke();

        if (isMe) {
          ctx.fillStyle = '#faf089';
          ctx.font = 'bold 10px "JetBrains Mono", monospace';
          ctx.fillText('MOVE HERE', tx, ty - 18);
        }
      }

      // Boarding dashed path & pulsing YOUR SPOT target ring
      if (incomingSpot && lobbyStatus !== 'FULL' && !pInCabin) {
        const [sx, sy] = toPx(incomingSpot.x_cm, incomingSpot.y_cm);
        const startY = doorLineY + 18;

        ctx.save();
        ctx.strokeStyle = '#faf089';
        ctx.lineWidth = 3;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(doorMidX, startY);
        ctx.quadraticCurveTo(doorMidX, (startY + sy) / 2, sx, sy);
        ctx.stroke();
        ctx.restore();

        const spotR = Math.max(15, incomingSpot.radius_cm * scale * 0.72) * pulse;
        ctx.fillStyle = 'rgba(250,240,137,0.22)';
        ctx.beginPath();
        ctx.arc(sx, sy, spotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#faf089';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(sx, sy, spotR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#faf089';
        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        ctx.fillText('YOUR SPOT', sx, sy - spotR - 6);
      }
    }

    // Existing riders inside (or waiting right outside)
    for (const r of riders) {
      if (r.y_cm < -42) continue;
      const [rx, ry] = toPx(r.x_cm, Math.max(-34, r.y_cm));
      const rad = Math.max(7, r.radius_cm * scale * 0.62);
      ctx.fillStyle = r.staring_phone ? '#ef4444' : ARCHETYPE_COLORS[r.archetype] ?? '#e5e7eb';
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#09090b';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Player live YOU dot + facing cone
    const [px, py] = toPx(pX, Math.max(-32, Math.min(spec.depth_cm - 10, pY)));
    const lookAngle = -Math.PI / 2 - pYaw;
    ctx.fillStyle = 'rgba(250, 240, 137, 0.30)';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, 28, lookAngle - 0.42, lookAngle + 0.42);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#faf089';
    ctx.beginPath();
    ctx.arc(px, py, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#111113';
    ctx.font = 'bold 8px "JetBrains Mono", monospace';
    ctx.fillText('YOU', px, py + 3);

    // Bottom instruction bar
    ctx.fillStyle = '#181a20';
    ctx.fillRect(6, CANVAS_H - footerH, CANVAS_W - 12, footerH - 6);
    ctx.strokeStyle = '#2d3039';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(6, CANVAS_H - footerH);
    ctx.lineTo(CANVAS_W - 6, CANVAS_H - footerH);
    ctx.stroke();

    let cue = 'PATH CLEAR · BOARD FREELY';
    if (lobbyStatus === 'FULL') cue = 'CAR FULL · WAIT FOR NEXT';
    else if (phase === 'riding') cue = 'IN TRANSIT · HOLD POSITION';
    else if (playerShift && pInCabin) cue = 'STEP TO THE YELLOW RING';
    else if (incomingSpot && !pInCabin && guidanceEnabled && !standbyQuiet) cue = 'MOVE TO YOUR SPOT INSIDE';
    else if (lobbyStatus === 'EXITING') cue = 'LET EXITING RIDERS OUT FIRST';
    else if (standbyQuiet) cue = 'NO SHIFT NEEDED · STANDBY';

    ctx.fillStyle = lobbyStatus === 'FULL' ? '#fca5a5' : '#faf089';
    ctx.font = 'bold 13px "JetBrains Mono", monospace';
    ctx.fillText(cue, CANVAS_W / 2, CANVAS_H - 28);

    ctx.fillStyle = '#9ca3af';
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.fillText(
      variant === 'lobby' ? 'DOOR-SIDE GUIDANCE DISPLAY' : 'IN-CABIN LIVE FLOORPLAN',
      CANVAS_W / 2,
      CANVAS_H - 12,
    );
    ctx.textAlign = 'left';

    texture.needsUpdate = true;
  });

  const interactiveLobby =
    variant === 'lobby' && phase === 'doors_open' && !playerInCabin && lobbyStatus !== 'FULL' && Boolean(onClickSpot);

  return (
    <group
      position={position}
      rotation={rotation}
      name={`door-side-layout-screen-${variant}`}
      userData={
        interactiveLobby
          ? {
              vrInteract: {
                label: 'Board Into Shown Spot',
                onTrigger: () => onClickSpot?.(),
              },
            }
          : undefined
      }
      onClick={
        interactiveLobby
          ? (e) => {
              e.stopPropagation();
              onClickSpot?.();
            }
          : undefined
      }
    >
      {/* Brushed stainless outer architectural bezel */}
      <mesh position={[0, 0, -0.008]}>
        <boxGeometry args={[widthM + 0.036, heightM + 0.036, 0.018]} />
        <meshStandardMaterial color="#8f959e" metalness={0.82} roughness={0.28} />
      </mesh>
      {/* Matte-black recessed display frame */}
      <mesh position={[0, 0, 0]}>
        <boxGeometry args={[widthM + 0.014, heightM + 0.014, 0.022]} />
        <meshStandardMaterial color="#121318" metalness={0.5} roughness={0.36} />
      </mesh>
      {/* Backlit LCD panel */}
      <mesh position={[0, 0, 0.0125]}>
        <planeGeometry args={[widthM, heightM]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  );
});
