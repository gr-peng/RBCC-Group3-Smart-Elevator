import React, { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { getLiftSpec } from '../engine/liftSpecs';
import { cmToThree } from '../types/contract';
import type { CameraMode, DeviceTelemetry } from '../types/fleet';
import { ElevatorWorld } from './ElevatorWorld';
import { PracticeRing } from './FloorProjection';
import { DeliveryModel, taskSpot } from './DeliveryModel';

interface SpectatorCameraSyncProps {
  telemetry: DeviceTelemetry;
  viewMode: CameraMode;
}

const SPEC_EULER = new THREE.Euler(0, 0, 0, 'YXZ');
const SPEC_POS_TMP = new THREE.Vector3();
const SPEC_QUAT_TMP = new THREE.Quaternion();

const SpectatorCameraSync: React.FC<SpectatorCameraSyncProps> = ({ telemetry, viewMode }) => {
  const { camera } = useThree();
  const spec = getLiftSpec(telemetry.liftType);

  const previousRun = useRef<string>();
  const run = [telemetry.deviceId, telemetry.scenarioId, telemetry.runNumber].join('/');
  useFrame((_, dt) => {
    const blend = previousRun.current === run ? 1 - Math.exp(-20 * dt) : 1;
    previousRun.current = run;
    if (viewMode === 'first_person') {
      const [px, , pz] = cmToThree(telemetry.playerXcm, telemetry.playerYcm, spec);
      SPEC_POS_TMP.set(px, telemetry.playerEyeHeightM, pz);
      camera.position.lerp(SPEC_POS_TMP, blend);
      SPEC_EULER.set(telemetry.playerPitchRad, telemetry.playerYawRad, telemetry.playerRollRad ?? 0, 'YXZ');
      SPEC_QUAT_TMP.setFromEuler(SPEC_EULER);
      camera.quaternion.slerp(SPEC_QUAT_TMP, blend);
    }
  });

  if (viewMode === 'cutaway' || viewMode === 'overhead_tof') {
    const span = Math.max(spec.width_cm, spec.depth_cm) / 100;
    return (
      <OrbitControls
        makeDefault
        enableDamping
        target={[0, viewMode === 'overhead_tof' ? 0 : 0.75, viewMode === 'overhead_tof' ? 0 : 0.15]}
        position={
          viewMode === 'overhead_tof'
            ? [0, span * 2.1 + 1.0, 0.01]
            : [-span * 1.4, span * 1.45 + 0.4, span * 1.5]
        }
      />
    );
  }
  return null;
};

export function SpectatorWorld({ telemetry, viewMode }: SpectatorCameraSyncProps) {
  const standbyNoIntervention =
    telemetry.scenarioId === 's1_no_intervention' &&
    telemetry.interventionMode === 'standby_no_intervention' &&
    !telemetry.activeBypassEvent;
  const standbyQuiet =
    (standbyNoIntervention && telemetry.shiftAssignments.length === 0) ||
    telemetry.phase === 'riding';

  let copStatusBanner: string | undefined;
  if (telemetry.activeBypassEvent) {
    const f = String(telemetry.activeBypassEvent.floor).padStart(2, '0');
    if (telemetry.activeBypassEvent.kind === 'skip_full') copStatusBanner = `SKIP F${f} · CAR FULL`;
    else if (telemetry.activeBypassEvent.kind === 'lobby_full_passby') copStatusBanner = `BYPASS F${f} · FULL`;
    else if (telemetry.activeBypassEvent.kind === 'skip_empty_lobby') copStatusBanner = `CANCEL F${f} · EMPTY`;
    else if (telemetry.activeBypassEvent.kind === 'jev_skip') copStatusBanner = `JEV SKIP · F${f}`;
    else copStatusBanner = `JEV STOP · F${f}`;
  } else if (telemetry.externalLobbyState === 'waiting') {
    copStatusBanner = 'EXT CAM · SCANNING';
  } else if (standbyNoIntervention) {
    copStatusBanner = 'PATH CLEAR · STANDBY';
  }

  return <>
    <ElevatorWorld
      liftType={telemetry.liftType}
      cameraMode={viewMode}
      phase={telemetry.phase}
      currentFloor={telemetry.currentFloor}
      doorOpenProgress={telemetry.doorOpenProgress}
      preArrivalSec={telemetry.preArrivalSec}
      guidanceEnabled={telemetry.guidanceEnabled}
      lobbyStatus={telemetry.lobbyStatus}
      hallRequestSelected={telemetry.hallRequestSelected ?? null}
      pressedFloors={telemetry.pressedFloors ?? [telemetry.targetFloor]}
      playerPersona={telemetry.playerPersona}
      playerXcm={telemetry.playerXcm}
      playerYcm={telemetry.playerYcm}
      playerYawRad={telemetry.playerYawRad}
      riders={telemetry.riders}
      shiftAssignments={telemetry.shiftAssignments}
      incomingSpot={telemetry.task ? taskSpot(telemetry.task) : telemetry.incomingSpot}
      einkSubtitle={telemetry.einkSubtitle}
      clearCorridorPoly={telemetry.clearCorridorPoly}
      exitCorridorPoly={telemetry.exitCorridorPoly}
      externalLobbyState={telemetry.externalLobbyState}
      copStatusBanner={copStatusBanner}
      standbyNoIntervention={standbyNoIntervention}
      standbyQuiet={standbyQuiet}
      cabinShaftYOffsetM={telemetry.cabinShaftYOffsetM ?? 0}
      transomCarFloor={telemetry.transomCarFloor ?? telemetry.currentFloor}
      playerInCabin={telemetry.playerInCabin}
      einkPassByMode={telemetry.scenarioId === 'truly_full_wait_next'}
      forceShowPlayerAvatar={viewMode !== 'first_person'}
    />
    {telemetry.vr?.practiceSpot && <PracticeRing spec={getLiftSpec(telemetry.liftType)} spot={telemetry.vr.practiceSpot} />}
    {telemetry.task?.delivery && <DeliveryModel task={telemetry.task} viewer={telemetry} />}
    <SpectatorCameraSync telemetry={telemetry} viewMode={viewMode} />
  </>;
}
