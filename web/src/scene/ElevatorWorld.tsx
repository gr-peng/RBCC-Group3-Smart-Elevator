import React, { useEffect, useMemo } from 'react';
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
  cabinShaftYOffsetM?: number;
  transomCarFloor?: number;
  playerInCabin?: boolean;
  einkPassByMode?: boolean;
  forceShowPlayerAvatar?: boolean;
  vrGazeActive?: boolean;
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
  cabinShaftYOffsetM = 0,
  transomCarFloor,
  playerInCabin,
  einkPassByMode = false,
  forceShowPlayerAvatar = false,
  vrGazeActive = false,
  onSelectHallRequest = NOOP,
  onPressHallCall = NOOP,
  onPressInteriorFloor = NOOP,
  onPressDoorControl = NOOP,
  onClickSpot,
}) => {
  const spec = getLiftSpec(liftType);
  const shaftActive = Math.abs(cabinShaftYOffsetM) > 0.02 || phase === 'wait_next';
  const isMoving =
    phase === 'riding' || (phase === 'mid_ride_shift' && preArrivalSec > 0) || shaftActive;
  const showPlayerAvatar = forceShowPlayerAvatar || cameraMode !== 'first_person';
  const effectivePlayerInCabin = playerInCabin ?? playerYcm >= 10;

  const inCabinRiders = useMemo(() => riders.filter((r) => r.in_cabin), [riders]);
  const lobbyRiders = useMemo(() => riders.filter((r) => !r.in_cabin), [riders]);

  return (
    <group name="space-matters-world">
      <color attach="background" args={[cameraMode === 'overhead_tof' ? '#101013' : '#e8e6df']} />
      <WebGLContextGuard />
      <StudioEnvironment cabinHeightM={spec.height_cm / 100} />

      {/* Moving Elevator Car Assembly (translates vertically during lobby pass-by / arrival!) */}
      <group name="elevator-car-carriage" position={[0, cabinShaftYOffsetM, 0]}>
        <CabinArchitecture
          spec={spec}
          doorOpenProgress={doorOpenProgress}
          cameraMode={cameraMode}
          currentFloor={transomCarFloor ?? currentFloor}
          isMoving={isMoving}
        />

        <HardwareFixtures
          spec={spec}
          cameraMode={cameraMode}
          lobbyStatus={lobbyStatus}
          preArrivalSec={preArrivalSec}
          hallRequestSelected={hallRequestSelected}
          callActive={phase === 'pre_arrival' || phase === 'wait_next'}
          pressedFloors={pressedFloors}
          currentFloor={transomCarFloor ?? currentFloor}
          einkSubtitle={einkSubtitle}
          copStatusBanner={copStatusBanner}
          standbyNoIntervention={standbyNoIntervention}
          einkPassByMode={einkPassByMode}
          phase={phase}
          doorOpenProgress={doorOpenProgress}
          guidanceEnabled={guidanceEnabled}
          riders={inCabinRiders}
          shiftAssignments={shiftAssignments}
          incomingSpot={incomingSpot}
          clearCorridorPoly={clearCorridorPoly}
          exitCorridorPoly={exitCorridorPoly}
          playerXcm={playerXcm}
          playerYcm={playerYcm}
          playerYawRad={playerYawRad}
          playerInCabin={effectivePlayerInCabin}
          standbyQuiet={standbyQuiet}
          onClickSpot={onClickSpot}
          section="cabin"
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
          vrGazeActive={vrGazeActive}
          phase={phase}
          playerInCabin={effectivePlayerInCabin}
          onClickSpot={onClickSpot}
        />

        <RiderAvatars
          spec={spec}
          riders={inCabinRiders}
          showPlayerAvatar={showPlayerAvatar && effectivePlayerInCabin}
          playerPersona={playerPersona}
          playerXcm={playerXcm}
          playerYcm={playerYcm}
          playerYawRad={playerYawRad}
        />
      </group>

      {/* Stationary Lobby Architecture, Hall Controls & Waiting Passengers */}
      <LobbyArchitecture
        spec={spec}
        currentFloor={currentFloor}
        transomCarFloor={transomCarFloor}
        isMoving={isMoving}
        cameraMode={cameraMode}
        externalLobbyState={externalLobbyState}
        shaftActive={shaftActive}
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
        einkPassByMode={einkPassByMode}
        phase={phase}
        doorOpenProgress={doorOpenProgress}
        guidanceEnabled={guidanceEnabled}
        riders={riders}
        shiftAssignments={shiftAssignments}
        incomingSpot={incomingSpot}
        clearCorridorPoly={clearCorridorPoly}
        exitCorridorPoly={exitCorridorPoly}
        playerXcm={playerXcm}
        playerYcm={playerYcm}
        playerYawRad={playerYawRad}
        playerInCabin={effectivePlayerInCabin}
        standbyQuiet={standbyQuiet}
        onClickSpot={onClickSpot}
        section="lobby"
        onSelectHallRequest={onSelectHallRequest}
        onPressHallCall={onPressHallCall}
        onPressInteriorFloor={onPressInteriorFloor}
        onPressDoorControl={onPressDoorControl}
      />

      <RiderAvatars
        spec={spec}
        riders={lobbyRiders}
        showPlayerAvatar={showPlayerAvatar && !effectivePlayerInCabin}
        playerPersona={playerPersona}
        playerXcm={playerXcm}
        playerYcm={playerYcm}
        playerYawRad={playerYawRad}
      />
    </group>
  );
});
