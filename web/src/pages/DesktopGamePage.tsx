import React, { useCallback, useEffect } from 'react';
import { Canvas } from '@react-three/fiber';
import { useNavigate } from 'react-router-dom';
import { useGameStore } from '../store/useGameStore';
import { ElevatorWorld } from '../scene/ElevatorWorld';
import { DeliveryModel, taskSpot } from '../scene/DeliveryModel';
import { CameraRig } from '../scene/CameraRig';
import { DesktopHUD } from '../ui/DesktopHUD';
import { DebriefModal } from '../ui/DebriefModal';
import { usePlayerFleetSync } from '../services/sync/usePlayerFleetSync';
import { useElevatorAudio } from '../engine/useElevatorAudio';

export const DesktopGamePage: React.FC = () => {
  const navigate = useNavigate();
  const { adminWatching, publishPreview } = usePlayerFleetSync('desktop-3d');
  useElevatorAudio();

  // Discreet Backdoor Operator Shortcut: Shift+Alt+A
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.shiftKey && e.altKey && e.code === 'KeyA') {
        e.preventDefault();
        navigate('/admin');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  const liftType = useGameStore((s) => s.liftType);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const phase = useGameStore((s) => s.phase);
  const currentFloor = useGameStore((s) => s.currentFloor);
  const preArrivalSec = useGameStore((s) => Math.ceil(s.preArrivalSec));
  const guidanceEnabled = useGameStore((s) => s.guidanceEnabled);
  const task = useGameStore(s => s.task);
  const hallRequestSelected = useGameStore((s) => s.hallRequestSelected);
  const pressedFloors = useGameStore((s) => s.pressedFloors);
  const playerPersona = useGameStore((s) => s.playerPersona);
  const showPlayerAvatar = cameraMode !== 'first_person';
  const playerXcm = useGameStore((s) => (cameraMode !== 'first_person' ? s.playerXcm : 0));
  const playerYcm = useGameStore((s) => (cameraMode !== 'first_person' ? s.playerYcm : 0));
  const playerYawRad = useGameStore((s) => (cameraMode !== 'first_person' ? s.playerYawRad : 0));
  const riders = useGameStore((s) => s.riders);
  const guidanceFrame = useGameStore((s) => s.guidanceFrame);
  const scenarioId = useGameStore((s) => s.scenario.id);
  const scenarioSubtitle = useGameStore((s) => s.scenario.vlm_tags?.[0]?.quiet_lobby_cue);
  const externalLobbyState = useGameStore((s) => s.externalLobbyState);
  const activeBypassEvent = useGameStore((s) => s.activeBypassEvent);
  const playerInCabin = useGameStore((s) => s.playerInCabin);
  const cabinShaftYOffsetM = useGameStore((s) => s.cabinShaftYOffsetM);
  const transomCarFloor = useGameStore((s) => s.transomCarFloor);
  const animateShaftPassby = useGameStore((s) => Boolean(s.scenario.animate_shaft_passby));

  const standbyNoIntervention =
    scenarioId === 's1_no_intervention' &&
    guidanceFrame?.intervention_mode === 'standby_no_intervention' &&
    !activeBypassEvent;
  const standbyQuiet =
    (standbyNoIntervention && (guidanceFrame?.shift_assignments.length ?? 0) === 0) ||
    phase === 'riding';

  let copStatusBanner: string | undefined;
  if (activeBypassEvent) {
    const f = String(activeBypassEvent.floor).padStart(2, '0');
    if (activeBypassEvent.kind === 'skip_full') copStatusBanner = `SKIP F${f} · CAR FULL`;
    else if (activeBypassEvent.kind === 'lobby_full_passby') copStatusBanner = `BYPASS F${f} · FULL`;
    else if (activeBypassEvent.kind === 'skip_empty_lobby') copStatusBanner = `CANCEL F${f} · EMPTY`;
    else if (activeBypassEvent.kind === 'jev_skip') copStatusBanner = `JEV SKIP · F${f}`;
    else copStatusBanner = `JEV STOP · F${f}`;
  } else if (externalLobbyState === 'waiting') {
    copStatusBanner = 'EXT CAM · SCANNING';
  } else if (standbyNoIntervention && scenarioId === 's1_no_intervention') {
    copStatusBanner = 'PATH CLEAR · STANDBY';
  }

  const selectHallRequest = useGameStore((s) => s.selectHallRequest);
  const callLift = useGameStore((s) => s.callLift);
  const pressInteriorFloor = useGameStore((s) => s.pressInteriorFloor);
  const pressDoorControl = useGameStore((s) => s.pressDoorControl);
  const snapPlayerToSpot = useGameStore((s) => s.snapPlayerToSpot);

  const handlePressHallCall = useCallback(() => callLift(), [callLift]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-concrete">
      <Canvas
        dpr={[1, 1.5]}
        camera={{ fov: 66, near: 0.08, far: 60 }}
        gl={{
          antialias: true,
          preserveDrawingBuffer: false,
          powerPreference: 'high-performance',
          stencil: false,
        }}
      >
        <ElevatorWorld
          liftType={liftType}
          cameraMode={cameraMode}
          phase={phase}
          currentFloor={currentFloor}
          preArrivalSec={preArrivalSec}
          guidanceEnabled={guidanceEnabled}
          lobbyStatus={guidanceFrame?.lobby_status ?? 'CLEAR'}
          hallRequestSelected={hallRequestSelected}
          pressedFloors={pressedFloors}
          playerPersona={playerPersona}
          playerXcm={playerXcm}
          playerYcm={playerYcm}
          playerYawRad={playerYawRad}
          riders={riders}
          shiftAssignments={guidanceFrame?.shift_assignments ?? []}
          incomingSpot={task ? taskSpot(task) : guidanceFrame?.incoming_spot ?? null}
          clearCorridorPoly={guidanceFrame?.clear_corridor_poly ?? []}
          exitCorridorPoly={guidanceFrame?.exit_corridor_poly}
          privacyBlobGrid={guidanceFrame?.privacy_blob_grid}
          einkSubtitle={scenarioSubtitle}
          externalLobbyState={externalLobbyState}
          copStatusBanner={copStatusBanner}
          standbyNoIntervention={standbyNoIntervention}
          standbyQuiet={standbyQuiet}
          cabinShaftYOffsetM={cabinShaftYOffsetM}
          transomCarFloor={transomCarFloor ?? currentFloor}
          playerInCabin={playerInCabin}
          einkPassByMode={animateShaftPassby}
          forceShowPlayerAvatar={showPlayerAvatar}
          onSelectHallRequest={selectHallRequest}
          onPressHallCall={handlePressHallCall}
          onPressInteriorFloor={pressInteriorFloor}
          onPressDoorControl={pressDoorControl}
          onClickSpot={snapPlayerToSpot}
        />
        {task?.delivery && <DeliveryModel task={task} />}
        <CameraRig
          capturePreviewActive={adminWatching}
          onCapturePreview={publishPreview}
        />
      </Canvas>

      <DesktopHUD />
      <DebriefModal />
    </div>
  );
};
