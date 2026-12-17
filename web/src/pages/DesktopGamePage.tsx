import React, { useCallback, useEffect } from 'react';
import { Canvas } from '@react-three/fiber';
import { useNavigate } from 'react-router-dom';
import { useGameStore } from '../store/useGameStore';
import { ElevatorWorld } from '../scene/ElevatorWorld';
import { CameraRig } from '../scene/CameraRig';
import { DesktopHUD } from '../ui/DesktopHUD';
import { DebriefModal } from '../ui/DebriefModal';
import { SpotConfirmFlash } from '../ui/SpotConfirmFlash';
import { usePlayerFleetSync } from '../services/sync/usePlayerFleetSync';

export const DesktopGamePage: React.FC = () => {
  const navigate = useNavigate();
  const { adminWatching, publishPreview } = usePlayerFleetSync('desktop-3d');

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
  const hallRequestSelected = useGameStore((s) => s.hallRequestSelected);
  const pressedFloors = useGameStore((s) => s.pressedFloors);
  const playerPersona = useGameStore((s) => s.playerPersona);
  const showPlayerAvatar = cameraMode !== 'first_person';
  const playerXcm = useGameStore((s) => (cameraMode !== 'first_person' ? s.playerXcm : 0));
  const playerYcm = useGameStore((s) => (cameraMode !== 'first_person' ? s.playerYcm : 0));
  const playerYawRad = useGameStore((s) => (cameraMode !== 'first_person' ? s.playerYawRad : 0));
  const riders = useGameStore((s) => s.riders);
  const guidanceFrame = useGameStore((s) => s.guidanceFrame);
  const scenarioSubtitle = useGameStore((s) => s.scenario.vlm_tags?.[0]?.quiet_lobby_cue);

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
          incomingSpot={guidanceFrame?.incoming_spot ?? null}
          clearCorridorPoly={guidanceFrame?.clear_corridor_poly ?? []}
          exitCorridorPoly={guidanceFrame?.exit_corridor_poly}
          privacyBlobGrid={guidanceFrame?.privacy_blob_grid}
          einkSubtitle={scenarioSubtitle}
          forceShowPlayerAvatar={showPlayerAvatar}
          onSelectHallRequest={selectHallRequest}
          onPressHallCall={handlePressHallCall}
          onPressInteriorFloor={pressInteriorFloor}
          onPressDoorControl={pressDoorControl}
          onClickSpot={snapPlayerToSpot}
        />
        <CameraRig
          capturePreviewActive={adminWatching}
          onCapturePreview={publishPreview}
        />
      </Canvas>

      <DesktopHUD />
      <SpotConfirmFlash />
      <DebriefModal />
    </div>
  );
};
