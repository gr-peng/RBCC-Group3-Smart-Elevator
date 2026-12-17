import React, { useEffect } from 'react';
import { Environment, Lightformer } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { getLiftSpec, type LiftClassId } from '../engine/liftSpecs';
import type {
  ExternalLobbyState,
  HallRequestType,
  IncomingSpot,
  LobbyStatus,
  PlayerPersona,
  RiderEntity,
  ShiftAssignment,
} from '../types/contract';
import type { CameraMode, GamePhase } from '../types/fleet';
import { CabinArchitecture } from './models/CabinArchitecture';
import { LobbyArchitecture } from './models/LobbyArchitecture';
import { HardwareFixtures } from './models/HardwareFixtures';
import { FloorProjection } from './FloorProjection';
import { RiderAvatars } from './RiderAvatars';

export interface ElevatorWorldProps {
  liftType: LiftClassId;
  cameraMode: CameraMode;
  phase: GamePhase;
  currentFloor: number;
  doorOpenProgress?: number;
  preArrivalSec: number;
  guidanceEnabled: boolean;
  lobbyStatus: LobbyStatus;
  hallRequestSelected: HallRequestType | null;
  pressedFloors: number[];
  playerPersona: PlayerPersona;
  playerXcm: number;
  playerYcm: number;
  playerYawRad: number;
  riders: RiderEntity[];
  shiftAssignments: ShiftAssignment[];
  incomingSpot: IncomingSpot | null;
  clearCorridorPoly: [number, number][];
  exitCorridorPoly?: [number, number][];
  privacyBlobGrid?: number[][] | null;
  einkSubtitle?: string;
  externalLobbyState?: ExternalLobbyState;
  copStatusBanner?: string;
  standbyNoIntervention?: boolean;
  standbyQuiet?: boolean;
  forceShowPlayerAvatar?: boolean;
  onSelectHallRequest?: (req: HallRequestType) => void;
  onPressHallCall?: () => void;
  onPressInteriorFloor?: (floor: number) => void;
  onPressDoorControl?: (action: 'open' | 'close') => void;
  onClickSpot?: () => void;
}

const NOOP = () => {};

/** Prevents uncaught WebGL context loss from crashing the browser tab. */
const WebGLContextGuard: React.FC = () => {
  const { gl } = useThree();
  useEffect(() => {
    const canvas = gl.domElement;
    const onLost = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener('webglcontextlost', onLost, false);
    return () => canvas.removeEventListener('webglcontextlost', onLost, false);
  }, [gl]);
  return null;
};

/** Static offline studio reflection cubemap + balanced 3-light rig (renders cubemap once). */
const StudioEnvironment: React.FC<{ cabinHeightM: number }> = React.memo(({ cabinHeightM }) => (
  <>
    <Environment resolution={64} frames={1}>
      <Lightformer
        form="rect"
        intensity={2.4}
        position={[0, 4.2, 0]}
        rotation={[Math.PI / 2, 0, 0]}
        scale={[6.5, 6.5, 1]}
        color="#fffef6"
      />
      <Lightformer
        form="rect"
        intensity={1.5}
        position={[3.6, 2.2, 2.4]}
        rotation={[0, -Math.PI / 2, 0]}
        scale={[4.2, 3.2, 1]}
        color="#fff6e2"
      />
      <Lightformer
        form="rect"
        intensity={1.1}
        position={[-3.6, 2.1, -2.0]}
        rotation={[0, Math.PI / 2, 0]}
        scale={[4.2, 3.0, 1]}
        color="#d8e3ef"
      />
    </Environment>

    <hemisphereLight args={['#fffdf5', '#232429', 0.88]} />
    <directionalLight position={[3.2, 5.8, 3.8]} intensity={1.15} color="#fffaf0" />
    <pointLight
      position={[0, cabinHeightM - 0.14, 0.35]}
      intensity={1.75}
      distance={7.5}
      decay={1.6}
      color="#fffcf0"
    />
  </>
));

/**
 * Complete Architectural 3D Elevator World.
 * Pure prop-driven assembly so BOTH the playable Desktop/VR Game AND
 * the `/admin` 60 FPS Live 3D Spectator Modal render the exact same scene!
 */
export const ElevatorWorld: React.FC<ElevatorWorldProps> = React.memo(({
  liftType,
  cameraMode,
  phase,
  currentFloor,
  doorOpenProgress,
  preArrivalSec,
  guidanceEnabled,
  lobbyStatus,
  hallRequestSelected,
  pressedFloors,
  playerPersona,
  playerXcm,
  playerYcm,
  playerYawRad,
  riders,
  shiftAssignments,
  incomingSpot,
  clearCorridorPoly,
  exitCorridorPoly,
  privacyBlobGrid,
  einkSubtitle,
  externalLobbyState = 'idle',
  copStatusBanner,
  standbyNoIntervention = false,
  standbyQuiet = false,
  forceShowPlayerAvatar = false,
  onSelectHallRequest = NOOP,
  onPressHallCall = NOOP,
  onPressInteriorFloor = NOOP,
  onPressDoorControl = NOOP,
  onClickSpot,
}) => {
  const spec = getLiftSpec(liftType);
  const isMoving = phase === 'riding' || (phase === 'mid_ride_shift' && preArrivalSec > 0);
  const showPlayerAvatar = forceShowPlayerAvatar || cameraMode !== 'first_person';

  return (
    <group name="space-matters-world">
      <color attach="background" args={[cameraMode === 'overhead_tof' ? '#101013' : '#e8e6df']} />
      <WebGLContextGuard />
      <StudioEnvironment cabinHeightM={spec.height_cm / 100} />

      {/* Parametric Cabin + Lobby + Fixtures + Floor Projection + Avatars */}
      <CabinArchitecture
        spec={spec}
        doorOpenProgress={doorOpenProgress}
        cameraMode={cameraMode}
        currentFloor={currentFloor}
        isMoving={isMoving}
      />

      <LobbyArchitecture
        spec={spec}
        currentFloor={currentFloor}
        isMoving={isMoving}
        cameraMode={cameraMode}
        externalLobbyState={externalLobbyState}
      />

      <HardwareFixtures
        spec={spec}
        cameraMode={cameraMode}
        lobbyStatus={lobbyStatus}
        preArrivalSec={preArrivalSec}
        hallRequestSelected={hallRequestSelected}
        callActive={phase === 'pre_arrival' || phase === 'wait_next'}
        pressedFloors={pressedFloors}
        currentFloor={currentFloor}
        einkSubtitle={einkSubtitle}
        copStatusBanner={copStatusBanner}
        standbyNoIntervention={standbyNoIntervention}
        onSelectHallRequest={onSelectHallRequest}
        onPressHallCall={onPressHallCall}
        onPressInteriorFloor={onPressInteriorFloor}
        onPressDoorControl={onPressDoorControl}
      />

      <FloorProjection
        spec={spec}
        guidanceEnabled={guidanceEnabled}
        lobbyStatus={lobbyStatus}
        shiftAssignments={shiftAssignments}
        incomingSpot={incomingSpot}
        clearCorridorPoly={clearCorridorPoly}
        exitCorridorPoly={exitCorridorPoly}
        privacyBlobGrid={privacyBlobGrid}
        cameraMode={cameraMode}
        standbyQuiet={standbyQuiet}
        onClickSpot={onClickSpot}
      />

      <RiderAvatars
        spec={spec}
        riders={riders}
        showPlayerAvatar={showPlayerAvatar}
        playerPersona={playerPersona}
        playerXcm={playerXcm}
        playerYcm={playerYcm}
        playerYawRad={playerYawRad}
      />
    </group>
  );
});
