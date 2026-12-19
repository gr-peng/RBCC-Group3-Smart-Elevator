import React, { useMemo, useState } from 'react';
import * as THREE from 'three';
import type { LiftClassSpec } from '../../engine/liftSpecs';
import type {
  HallRequestType,
  IncomingSpot,
  LobbyStatus,
  RiderEntity,
  ShiftAssignment,
} from '../../types/contract';
import type { CameraMode, GamePhase } from '../../types/fleet';
import { Geo, matStd } from './AvatarModels';
import { DoorSideLayoutScreen } from './DoorSideLayoutScreen';
import {
  getCopButtonTexture,
  getCopHeaderScreenTexture,
  getEInkStripTexture,
  getHallCallButtonTexture,
  getHallPadIconTexture,
} from '../textures/proceduralTextures';

interface HardwareFixturesProps {
  spec: LiftClassSpec;
  cameraMode: CameraMode;
  lobbyStatus: LobbyStatus;
  preArrivalSec: number;
  hallRequestSelected: HallRequestType | null;
  callActive: boolean;
  pressedFloors: number[];
  currentFloor: number;
  einkSubtitle?: string;
  copStatusBanner?: string;
  standbyNoIntervention?: boolean;
  einkPassByMode?: boolean;
  section?: 'all' | 'lobby' | 'cabin';
  phase?: GamePhase;
  doorOpenProgress?: number;
  guidanceEnabled?: boolean;
  riders?: RiderEntity[];
  shiftAssignments?: ShiftAssignment[];
  incomingSpot?: IncomingSpot | null;
  clearCorridorPoly?: [number, number][];
  exitCorridorPoly?: [number, number][];
  playerXcm?: number;
  playerYcm?: number;
  playerYawRad?: number;
  playerInCabin?: boolean;
  standbyQuiet?: boolean;
  onClickSpot?: () => void;
  onSelectHallRequest: (req: HallRequestType) => void;
  onPressHallCall: () => void;
  onPressInteriorFloor: (floor: number) => void;
  onPressDoorControl: (action: 'open' | 'close') => void;
}

interface TactileKeycapProps {
  x: number;
  y: number;
  baseZ: number;
  width: number;
  height: number;
  depth?: number;
  texture: THREE.CanvasTexture;
  active: boolean;
  hovered: boolean;
  glowIntensity?: number;
  vrLabel: string;
  rideAction?: 'press' | 'call';
  onTrigger: () => void;
  onHoverChange: (hovered: boolean) => void;
}

const FLOORS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/**
 * Tactile 3D elevator hardware button (zero per-button useFrame hooks, shared Geo/matStd,
 * lightweight meshBasicMaterial keycap face for crisp readable legends at 60 FPS).
 */
const TactileKeycap: React.FC<TactileKeycapProps> = React.memo(({
  x,
  y,
  baseZ,
  width,
  height,
  depth = 0.014,
  texture,
  active,
  hovered,
  vrLabel,
  rideAction,
  onTrigger,
  onHoverChange,
}) => {
  const zPos = active ? baseZ - 0.003 : hovered ? baseZ + 0.004 : baseZ;
  const housingMat = matStd(active ? '#faf089' : hovered ? '#464852' : '#24252b', 0.34, {
    metalness: 0.55,
  });

  return (
    <group
      position={[x, y, zPos]}
      userData={{
        vrInteract: {
          rideAction,
          label: vrLabel,
          onTrigger,
        },
      }}
      onClick={(e) => {
        e.stopPropagation();
        onTrigger();
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHoverChange(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        onHoverChange(false);
        document.body.style.cursor = 'default';
      }}
    >
      <mesh geometry={Geo.box(width, height, depth)} material={housingMat} />
      <mesh position={[0, 0, depth / 2 + 0.0008]} geometry={Geo.plane(width - 0.003, height - 0.003)}>
        <meshBasicMaterial
          map={texture}
          color={active || hovered ? '#ffffff' : '#e4e4e7'}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
});

/**
 * Interactive 3D Hardware Fixtures (Lobby + Interior Cabin).
 */
export const HardwareFixtures: React.FC<HardwareFixturesProps> = React.memo(({
  spec,
  cameraMode,
  lobbyStatus,
  preArrivalSec,
  hallRequestSelected,
  callActive,
  pressedFloors,
  currentFloor,
  einkSubtitle,
  copStatusBanner,
  standbyNoIntervention = false,
  einkPassByMode = false,
  section = 'all',
  phase = 'lobby',
  doorOpenProgress,
  guidanceEnabled = true,
  riders = [],
  shiftAssignments = [],
  incomingSpot = null,
  clearCorridorPoly = [],
  exitCorridorPoly,
  playerXcm = 0,
  playerYcm = 0,
  playerYawRad = 0,
  playerInCabin = false,
  standbyQuiet = false,
  onClickSpot,
  onSelectHallRequest,
  onPressHallCall,
  onPressInteriorFloor,
  onPressDoorControl,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const handleHover = (id: string, hovered: boolean) => {
    setHoveredId((prev) => (hovered ? id : prev === id ? null : prev));
  };

  const W = spec.width_cm / 100;
  const D = spec.depth_cm / 100;
  const halfW = W / 2;
  const halfD = D / 2;
  const doorMinX = (spec.door_x_min_cm - spec.width_cm / 2) / 100;
  const doorMaxX = (spec.door_x_max_cm - spec.width_cm / 2) / 100;
  const doorCenterX = (doorMinX + doorMaxX) / 2;
  const doorH = 2.08;

  const isOverhead = cameraMode === 'overhead_tof';

  const einkTex = useMemo(
    () =>
      getEInkStripTexture(
        lobbyStatus,
        preArrivalSec,
        einkSubtitle,
        standbyNoIntervention,
        einkPassByMode,
      ),
    [lobbyStatus, preArrivalSec, einkSubtitle, standbyNoIntervention, einkPassByMode],
  );
  const comfortTex = useMemo(
    () => getHallPadIconTexture('comfort', hallRequestSelected === 'comfort'),
    [hallRequestSelected],
  );
  const luggageTex = useMemo(
    () => getHallPadIconTexture('luggage', hallRequestSelected === 'luggage'),
    [hallRequestSelected],
  );
  const wheelchairTex = useMemo(
    () => getHallPadIconTexture('wheelchair', hallRequestSelected === 'wheelchair'),
    [hallRequestSelected],
  );
  const hallCallTex = useMemo(
    () => getHallCallButtonTexture(callActive || hoveredId === 'hall_call'),
    [callActive, hoveredId],
  );
  const copHeaderTex = useMemo(
    () =>
      getCopHeaderScreenTexture(
        currentFloor,
        pressedFloors.some((f) => f < currentFloor)
          ? 'down'
          : pressedFloors.some((f) => f > currentFloor)
            ? 'up'
            : 'idle',
        spec.shortLabel,
        copStatusBanner,
      ),
    [currentFloor, pressedFloors, spec.shortLabel, copStatusBanner],
  );

  if (isOverhead) return null;

  const hallPadX = doorMaxX + 0.34;
  const hallPadZ = halfD + 0.145;

  const renderCopPanel = (side: 'right' | 'left') => {
    const isRight = side === 'right';
    const xPos = isRight ? halfW - 0.012 : -halfW + 0.012;
    const rotY = isRight ? -Math.PI / 2 : Math.PI / 2;
    const zPos = halfD - 0.32;

    const openHover = hoveredId === `cop_${side}_open`;
    const closeHover = hoveredId === `cop_${side}_close`;
    const openTex = getCopButtonTexture('◄►', openHover, false);
    const closeTex = getCopButtonTexture('►◄', closeHover, true);

    return (
      <group position={[xPos, 1.18, zPos]} rotation={[0, rotY, 0]} key={side} userData={{ vrPanel: 'cabin' }}>
        {/* Brushed stainless architectural outer mounting bezel */}
        <mesh position={[0, 0, -0.004]}>
          <boxGeometry args={[0.31, 0.704, 0.014]} />
          <meshStandardMaterial color="#969ca4" metalness={0.82} roughness={0.28} />
        </mesh>

        {/* Brushed-black anodized COP faceplate */}
        <mesh position={[0, 0, 0.004]}>
          <boxGeometry args={[0.288, 0.68, 0.022]} />
          <meshStandardMaterial color="#131417" metalness={0.58} roughness={0.34} />
        </mesh>

        {/* Top Glowing OLED Floor Readout Screen */}
        <group position={[0, 0.258, 0.016]}>
          <mesh position={[0, 0, -0.002]}>
            <boxGeometry args={[0.236, 0.084, 0.008]} />
            <meshStandardMaterial color="#25272e" metalness={0.7} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0, 0.003]}>
            <planeGeometry args={[0.224, 0.072]} />
            <meshBasicMaterial map={copHeaderTex} />
          </mesh>
        </group>

        {/* Crisp horizontal satin steel divider */}
        <mesh position={[0, 0.2, 0.016]}>
          <boxGeometry args={[0.24, 0.004, 0.003]} />
          <meshStandardMaterial color="#6e737b" metalness={0.8} roughness={0.28} />
        </mesh>

        {/* Floor buttons 1–12 in tactile 3×4 Swiss grid (wheelchair-reachable 0.92–1.35 m!) */}
        {FLOORS.map((f, idx) => {
          const col = idx % 3;
          const row = Math.floor(idx / 3);
          const bx = (col - 1) * 0.076;
          const by = -0.145 + row * 0.094;
          const isPressed = pressedFloors.includes(f);
          const isHovered = hoveredId === `cop_${side}_${f}`;
          const btnTex = getCopButtonTexture(String(f), isPressed, f === 1);

          return (
            <TactileKeycap
              key={f}
              x={bx}
              y={by}
              baseZ={0.018}
              width={0.064}
              height={0.064}
              depth={0.014}
              texture={btnTex}
              active={isPressed}
              hovered={isHovered}
              glowIntensity={0.72}
              vrLabel={`Floor ${f}`}
              rideAction={f === 1 ? 'press' : undefined}
              onTrigger={() => onPressInteriorFloor(f)}
              onHoverChange={(h) => handleHover(`cop_${side}_${f}`, h)}
            />
          );
        })}

        {/* Lower horizontal satin steel divider */}
        <mesh position={[0, -0.205, 0.016]}>
          <boxGeometry args={[0.24, 0.003, 0.003]} />
          <meshStandardMaterial color="#4e5259" metalness={0.75} roughness={0.32} />
        </mesh>

        {/* Tactile ◄► (Open) and ►◄ (Close) Door Control Keycaps */}
        <TactileKeycap
          x={-0.058}
          y={-0.258}
          baseZ={0.018}
          width={0.104}
          height={0.06}
          depth={0.014}
          texture={openTex}
          active={false}
          hovered={openHover}
          glowIntensity={0.5}
          vrLabel="Hold Doors Open"
          onTrigger={() => onPressDoorControl('open')}
          onHoverChange={(h) => handleHover(`cop_${side}_open`, h)}
        />
        <TactileKeycap
          x={0.058}
          y={-0.258}
          baseZ={0.018}
          width={0.104}
          height={0.06}
          depth={0.014}
          texture={closeTex}
          active={false}
          hovered={closeHover}
          glowIntensity={0.55}
          vrLabel="Close Doors & Depart"
          onTrigger={() => onPressDoorControl('close')}
          onHoverChange={(h) => handleHover(`cop_${side}_close`, h)}
        />
      </group>
    );
  };

  return (
    <group name={`interactive-hardware-fixtures-${section}`}>
      {section !== 'cabin' && (
        <>
          {/* 1. Lobby E-Ink Status Strip (mounted cleanly above hoistway portal) */}
          <group position={[doorCenterX, doorH + 0.36, halfD + 0.14]}>
        {/* Outer brushed aluminum structural trim */}
        <mesh position={[0, 0, -0.006]}>
          <boxGeometry args={[Math.min(1.48, spec.door_width_cm / 100 + 0.35), 0.264, 0.024]} />
          <meshStandardMaterial color="#8f959e" metalness={0.8} roughness={0.3} />
        </mesh>
        {/* Matte-black recessed display bezel */}
        <mesh>
          <boxGeometry args={[Math.min(1.45, spec.door_width_cm / 100 + 0.32), 0.24, 0.032]} />
          <meshStandardMaterial color="#111113" roughness={0.42} metalness={0.45} />
        </mesh>
        <mesh position={[0, 0, 0.0175]}>
          <planeGeometry args={[Math.min(1.38, spec.door_width_cm / 100 + 0.25), 0.205]} />
          <meshBasicMaterial map={einkTex} />
        </mesh>
      </group>

      {/* 2. Anonymous 3-Icon Hall Pad + Physical CALL ▼ Button (Right of Lobby Doors) */}
      <group position={[hallPadX, 1.15, hallPadZ]} userData={{ vrPanel: 'lobby' }}>
        {/* Subtle brushed stainless steel rear bezel */}
        <mesh position={[0, 0, -0.014]}>
          <boxGeometry args={[0.464, 0.504, 0.018]} />
          <meshStandardMaterial color="#90969f" metalness={0.82} roughness={0.28} />
        </mesh>

        {/* Chamfered matte-black anodized monolith housing (stepped back + front plate) */}
        <mesh position={[0, 0, 0]}>
          <boxGeometry args={[0.442, 0.482, 0.032]} />
          <meshStandardMaterial color="#16171b" roughness={0.38} metalness={0.52} />
        </mesh>
        <mesh position={[0, 0, 0.014]}>
          <boxGeometry args={[0.422, 0.462, 0.016]} />
          <meshStandardMaterial color="#111215" roughness={0.34} metalness={0.56} />
        </mesh>

        {/* Subtle brushed-steel top accent line */}
        <mesh position={[0, 0.204, 0.023]}>
          <boxGeometry args={[0.36, 0.004, 0.003]} />
          <meshStandardMaterial color="#6e737b" metalness={0.8} roughness={0.28} />
        </mesh>

        {/* 3 Anonymous Capacitive Pictogram Tiles + Thin #FAF089 Active Indicator Bar */}
        {(
          [
            { type: 'comfort' as const, tex: comfortTex, x: -0.132, label: 'Everyday Comfort' },
            { type: 'luggage' as const, tex: luggageTex, x: 0, label: 'Bulky / Family / Stroller' },
            { type: 'wheelchair' as const, tex: wheelchairTex, x: 0.132, label: 'Priority Mobility' },
          ] as const
        ).map((tile) => {
          const isSelected = hallRequestSelected === tile.type;
          const isHovered = hoveredId === `pad_${tile.type}`;
          return (
            <React.Fragment key={tile.type}>
              <TactileKeycap
                x={tile.x}
                y={0.088}
                baseZ={0.028}
                width={0.118}
                height={0.148}
                depth={0.014}
                texture={tile.tex}
                active={isSelected}
                hovered={isHovered}
                glowIntensity={0.48}
                vrLabel={`Call Lift: ${tile.label}`}
                onTrigger={() => onSelectHallRequest(tile.type)}
                onHoverChange={(h) => handleHover(`pad_${tile.type}`, h)}
              />
              {/* Thin #FAF089 active indicator LED bar directly underneath chosen tile */}
              <mesh position={[tile.x, -0.008, 0.025]}>
                <boxGeometry args={[0.1, 0.01, 0.006]} />
                <meshStandardMaterial
                  color={isSelected ? '#faf089' : '#26272e'}
                  emissive={isSelected ? '#faf089' : '#000000'}
                  emissiveIntensity={isSelected ? 1.45 : 0}
                  roughness={0.3}
                />
              </mesh>
            </React.Fragment>
          );
        })}

        {/* Machined divider bar between pictogram tiles and physical CALL button */}
        <mesh position={[0, -0.042, 0.024]}>
          <boxGeometry args={[0.37, 0.004, 0.003]} />
          <meshStandardMaterial color="#3c3e46" metalness={0.7} roughness={0.35} />
        </mesh>

        {/* Recessed brushed steel collar around primary physical CALL ▼ button */}
        <mesh position={[0, -0.128, 0.024]}>
          <boxGeometry args={[0.318, 0.118, 0.01]} />
          <meshStandardMaterial color="#7d838c" metalness={0.82} roughness={0.3} />
        </mesh>

        {/* Primary Physical Hall Call Button (`CALL ▼`) with Illuminated Arrow Texture */}
        <TactileKeycap
          x={0}
          y={-0.128}
          baseZ={0.032}
          width={0.3}
          height={0.102}
          depth={0.016}
          texture={hallCallTex}
          active={callActive}
          hovered={hoveredId === 'hall_call'}
          glowIntensity={0.78}
          vrLabel="Call Elevator Down"
          rideAction="call"
          onTrigger={onPressHallCall}
          onHoverChange={(h) => handleHover('hall_call', h)}
        />
      </group>
      {/* 2b. Lobby Door-Side Live Top-Down Layout Screen (Left of Doors) */}
      <DoorSideLayoutScreen
        spec={spec}
        phase={phase}
        currentFloor={currentFloor}
        doorOpenProgress={doorOpenProgress}
        guidanceEnabled={guidanceEnabled}
        lobbyStatus={lobbyStatus}
        riders={riders}
        shiftAssignments={shiftAssignments}
        incomingSpot={incomingSpot}
        clearCorridorPoly={clearCorridorPoly}
        exitCorridorPoly={exitCorridorPoly}
        playerXcm={playerXcm}
        playerYcm={playerYcm}
        playerYawRad={playerYawRad}
        playerInCabin={playerInCabin}
        standbyQuiet={standbyQuiet}
        widthM={0.44}
        heightM={0.55}
        position={[doorMinX - 0.35, 1.48, halfD + 0.145]}
        rotation={[0, 0, 0]}
        variant="lobby"
        onClickSpot={onClickSpot}
      />
        </>
      )}

      {/* 3. Interior Cabin Control Operating Panels (Primary Right + Dual Left on Large/Huge) */}
      {section !== 'lobby' && (
        <>
          {renderCopPanel('right')}
          {spec.dual_cop && renderCopPanel('left')}

          {/* 3b. In-Cabin Door-Side Top-Down Layout Screen above Right COP (all lift sizes) */}
          <DoorSideLayoutScreen
            spec={spec}
            phase={phase}
            currentFloor={currentFloor}
            doorOpenProgress={doorOpenProgress}
            guidanceEnabled={guidanceEnabled}
            lobbyStatus={lobbyStatus}
            riders={riders}
            shiftAssignments={shiftAssignments}
            incomingSpot={incomingSpot}
            clearCorridorPoly={clearCorridorPoly}
            exitCorridorPoly={exitCorridorPoly}
            playerXcm={playerXcm}
            playerYcm={playerYcm}
            playerYawRad={playerYawRad}
            playerInCabin={playerInCabin}
            standbyQuiet={standbyQuiet}
            widthM={0.3}
            heightM={0.38}
            position={[halfW - 0.012, 1.78, halfD - 0.32]}
            rotation={[0, -Math.PI / 2, 0]}
            variant="cabin"
          />

          {/* 3c. Front Door-Side Return Wall Top-Down Layout Screen facing into cabin */}
          {doorMinX + halfW >= 0.32 && (
            <DoorSideLayoutScreen
              spec={spec}
              phase={phase}
              currentFloor={currentFloor}
              doorOpenProgress={doorOpenProgress}
              guidanceEnabled={guidanceEnabled}
              lobbyStatus={lobbyStatus}
              riders={riders}
              shiftAssignments={shiftAssignments}
              incomingSpot={incomingSpot}
              clearCorridorPoly={clearCorridorPoly}
              exitCorridorPoly={exitCorridorPoly}
              playerXcm={playerXcm}
              playerYcm={playerYcm}
              playerYawRad={playerYawRad}
              playerInCabin={playerInCabin}
              standbyQuiet={standbyQuiet}
              widthM={Math.min(0.32, doorMinX + halfW - 0.06)}
              heightM={0.4}
              position={[(-halfW + doorMinX) / 2, 1.54, halfD - 0.025]}
              rotation={[0, Math.PI, 0]}
              variant="cabin"
            />
          )}
        </>
      )}
    </group>
  );
});
