import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { createXRStore, XR } from '@react-three/xr';
import { Compass, Crosshair, LogOut, Sliders } from 'lucide-react';
import { useGameStore } from '../store/useGameStore';
import { getScenarioDefinition } from '../engine/scenarioGenerator';
import { ElevatorWorld } from '../scene/ElevatorWorld';
import { CameraRig } from '../scene/CameraRig';
import {
  CardboardStereoRig,
  requestGyroPermission,
  type VrOpticsConfig,
} from '../vr/CardboardStereoRig';
import { GazeReticle, type GazeState } from '../vr/GazeReticle';
import { goFullscreenSync, MobileEntryOverlay, type VrLaunchMode } from '../ui/MobileEntryOverlay';
import { useLaptopInput } from '../vr/useLaptopInput';
import { listenRemote, readBindings, type Bindings, type Command } from '../vr/shinecon';
import { useNextAction } from '../ui/useNextAction';
import { TouchControls } from '../ui/TouchControls';
import { DebriefModal } from '../ui/DebriefModal';
import { SpotConfirmFlash } from '../ui/SpotConfirmFlash';
import { usePlayerFleetSync } from '../services/sync/usePlayerFleetSync';

function loadSavedOptics(): VrOpticsConfig {
  const defaults: VrOpticsConfig = { ipdMm: 64, lensStrength: 0.5, vrFov: 104 };
  if (typeof window === 'undefined') return defaults;
  try {
    const lens = parseFloat(window.localStorage.getItem('sm.vr.lens') ?? '');
    const fov = parseFloat(window.localStorage.getItem('sm.vr.fov') ?? '');
    const ipd = parseFloat(window.localStorage.getItem('sm.vr.ipd') ?? '');
    return {
      lensStrength: !Number.isNaN(lens) ? lens : defaults.lensStrength,
      vrFov: !Number.isNaN(fov) ? fov : defaults.vrFov,
      ipdMm: !Number.isNaN(ipd) ? ipd : defaults.ipdMm,
    };
  } catch {
    return defaults;
  }
}

export const VrGamePage: React.FC = () => {
  const [launchedMode, setLaunchedMode] = useState<VrLaunchMode | null>(null);
  const [gyroEnabled, setGyroEnabled] = useState(false);
  const [receivingGyro, setReceivingGyro] = useState(false);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [optics, setOptics] = useState<VrOpticsConfig>(loadSavedOptics);
  // Collapsed by default so the stereo goggles view stays completely unobstructed!
  const [showStereoHud, setShowStereoHud] = useState(false);
  const [gaze, setGaze] = useState<GazeState>({ targetLabel: null, progress: 0 });
  const touchMoveRef = useRef({ x: 0, y: 0 });
  const remoteMoveRef = useRef({ x: 0, y: 0 });
  const [bindings, setBindings] = useState<Bindings>(readBindings);
  const [remoteEnabled, setRemoteEnabled] = useState(false);
  const manual = remoteEnabled && launchedMode === 'stereo';
  const next = useNextAction('touch');
  const runCommand = useCallback((command?: Command) => {
    const s = useGameStore.getState();
    if (command === 'next') s.performNextAction();
    if (command === 'guide') s.setGuidanceEnabled(!s.guidanceEnabled);
    if (command === 'center') {
      if (!s.gyroActive) s.rotatePlayerLook(-s.playerYawRad, -s.playerPitchRad);
      setRecenterNonce((n) => n + 1);
    }
  }, []);
  const laptop = useLaptopInput(!launchedMode, manual, remoteMoveRef, runCommand, setRemoteEnabled);
  const viaLaptop = Boolean(laptop);
  const lost = manual && laptop && laptop.status !== 'linked';
  const stereoLabel = lost ? 'Laptop link lost · reconnecting' : manual
    ? (next.actionable ? `Trigger · ${next.title}` : null)
    : gaze.targetLabel;
  const xrStore = useMemo(() => createXRStore(), []);

  const syncMode =
    launchedMode === 'webxr'
      ? 'mobile-webxr'
      : launchedMode === 'stereo'
        ? 'mobile-vr-stereo'
        : 'mobile-touch';
  const { adminWatching, publishPreview } = usePlayerFleetSync(syncMode);

  const liftType = useGameStore((s) => s.liftType);
  const phase = useGameStore((s) => s.phase);
  const currentFloor = useGameStore((s) => s.currentFloor);
  const preArrivalSec = useGameStore((s) => Math.ceil(s.preArrivalSec));
  const guidanceEnabled = useGameStore((s) => s.guidanceEnabled);
  const hallRequestSelected = useGameStore((s) => s.hallRequestSelected);
  const pressedFloors = useGameStore((s) => s.pressedFloors);
  const playerPersona = useGameStore((s) => s.playerPersona);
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
  const spaceScore = useGameStore((s) => s.spaceScore);
  const debrief = useGameStore((s) => s.debrief);
  const debriefAutoRestartSec = useGameStore((s) => s.debriefAutoRestartSec);
  const autoLoopEnabled = useGameStore((s) => s.autoLoopEnabled);
  const operatorToast = useGameStore((s) => s.operatorToast);

  const selectHallRequest = useGameStore((s) => s.selectHallRequest);
  const callLift = useGameStore((s) => s.callLift);
  const pressInteriorFloor = useGameStore((s) => s.pressInteriorFloor);
  const pressDoorControl = useGameStore((s) => s.pressDoorControl);
  const snapPlayerToSpot = useGameStore((s) => s.snapPlayerToSpot);
  const setCameraMode = useGameStore((s) => s.setCameraMode);
  const setGyroActive = useGameStore((s) => s.setGyroActive);
  const holdLoop = useGameStore((s) => s.holdLoop);
  const releaseLoop = useGameStore((s) => s.releaseLoop);

  const handlePressHallCall = useCallback(() => callLift(), [callLift]);

  // Inform game store when phone gyro is actively driving head orientation (so auto-yaw never fights gyro)
  useEffect(() => {
    setGyroActive(gyroEnabled && receivingGyro);
    return () => setGyroActive(false);
  }, [gyroEnabled, receivingGyro, setGyroActive]);

  // Keep the elevator waiting cleanly in the lobby while the mobile entry screen is visible
  useEffect(() => {
    if (!launchedMode) {
      holdLoop('vr-entry', Infinity);
      return () => releaseLoop('vr-entry');
    }
    releaseLoop('vr-entry');
    return undefined;
  }, [launchedMode, holdLoop, releaseLoop]);

  // Only the phone's stereo session consumes SC-B03 events. The lift still moves;
  // idle assist, automatic departure, replay and gaze must not race the trigger.
  useEffect(() => {
    if (!manual) return;
    holdLoop('vr-remote', Infinity);
    const stop = viaLaptop ? null : listenRemote(bindings, false,
      (_, cmd) => runCommand(cmd),
      (motion) => { remoteMoveRef.current = motion; },
    );
    return () => {
      stop?.();
      remoteMoveRef.current = { x: 0, y: 0 };
      releaseLoop('vr-remote');
    };
  }, [manual, bindings, viaLaptop, runCommand, holdLoop, releaseLoop]);

  const updateOptics = useCallback((patch: Partial<VrOpticsConfig>) => {
    setOptics((prev) => {
      const next: VrOpticsConfig = {
        lensStrength: Math.max(
          -0.8,
          Math.min(1.6, Math.round((patch.lensStrength ?? prev.lensStrength) * 10) / 10),
        ),
        vrFov: Math.max(78, Math.min(122, patch.vrFov ?? prev.vrFov)),
        ipdMm: Math.max(56, Math.min(72, patch.ipdMm ?? prev.ipdMm)),
      };
      try {
        window.localStorage.setItem('sm.vr.lens', String(next.lensStrength));
        window.localStorage.setItem('sm.vr.fov', String(next.vrFov));
        window.localStorage.setItem('sm.vr.ipd', String(next.ipdMm));
      } catch {
        // private browsing
      }
      return next;
    });
  }, []);

  const handleLaunch = (mode: VrLaunchMode, gyroGranted: boolean) => {
    setCameraMode('first_person');
    // Enable gyro automatically in BOTH Stereo VR & Handheld Magic Window when permitted
    setGyroEnabled(gyroGranted);
    setLaunchedMode(mode);
    setShowStereoHud(false);
    setRecenterNonce((n) => n + 1);
    if (!gyroGranted) {
      useGameStore
        .getState()
        .showToast(
          window.isSecureContext
            ? 'Gyroscope blocked — tap ENABLE GYRO or drag to look'
            : 'Phone gyroscope requires HTTPS (https://<LAN-IP>:5173/vr)',
          5000,
        );
    }
    if (mode === 'webxr') {
      xrStore.enterVR().catch(() => {
        setLaunchedMode('stereo');
      });
    }
  };

  const switchTouchToStereo = () => {
    // Keep iOS Safari ordering: synchronous fullscreen before DeviceOrientationEvent.requestPermission()
    goFullscreenSync();
    if (gyroEnabled) {
      handleLaunch('stereo', true);
      return;
    }
    requestGyroPermission().then((res) => handleLaunch('stereo', res.granted));
  };

  const handleEnableGyroClick = () => {
    requestGyroPermission().then((res) => {
      if (res.granted) {
        setGyroEnabled(true);
        setRecenterNonce((n) => n + 1);
        useGameStore.getState().showToast('Gyroscope enabled — move phone to look around', 3000);
      } else if (res.reason) {
        useGameStore.getState().showToast(res.reason, 5000);
      }
    });
  };

  const scenarioDef = getScenarioDefinition(scenarioId);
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

  return (
    <div className="relative h-full w-full overflow-hidden bg-black">
      {/* Mobile VR performance guardrail: clamp dpr to [1, 1.25] & disable preserveDrawingBuffer */}
      <Canvas
        data-remote-scene=""
        dpr={[1, 1.25]}
        camera={{ fov: 72, near: 0.08, far: 50 }}
        gl={{
          antialias: true,
          preserveDrawingBuffer: false,
          powerPreference: 'high-performance',
          stencil: false,
        }}
      >
        <XR store={xrStore}>
          <ElevatorWorld
            liftType={liftType}
            cameraMode="first_person"
            phase={phase}
            currentFloor={currentFloor}
            preArrivalSec={preArrivalSec}
            guidanceEnabled={guidanceEnabled}
            lobbyStatus={guidanceFrame?.lobby_status ?? 'CLEAR'}
            hallRequestSelected={hallRequestSelected}
            pressedFloors={pressedFloors}
            playerPersona={playerPersona}
            playerXcm={0}
            playerYcm={0}
            playerYawRad={0}
            riders={riders}
            shiftAssignments={guidanceFrame?.shift_assignments ?? []}
            incomingSpot={guidanceFrame?.incoming_spot ?? null}
            clearCorridorPoly={guidanceFrame?.clear_corridor_poly ?? []}
            exitCorridorPoly={guidanceFrame?.exit_corridor_poly}
            einkSubtitle={scenarioSubtitle}
            externalLobbyState={externalLobbyState}
            copStatusBanner={copStatusBanner}
            standbyNoIntervention={standbyNoIntervention}
            standbyQuiet={standbyQuiet}
            cabinShaftYOffsetM={cabinShaftYOffsetM}
            transomCarFloor={transomCarFloor ?? currentFloor}
            playerInCabin={playerInCabin}
            einkPassByMode={animateShaftPassby}
            onSelectHallRequest={selectHallRequest}
            onPressHallCall={handlePressHallCall}
            onPressInteriorFloor={pressInteriorFloor}
            onPressDoorControl={pressDoorControl}
            onClickSpot={snapPlayerToSpot}
          />
          <CameraRig
            inputEnabled={Boolean(launchedMode)}
            remoteMoveRef={manual ? remoteMoveRef : undefined}
            touchMoveRef={touchMoveRef}
            gyroEnabled={gyroEnabled && receivingGyro}
            capturePreviewActive={adminWatching}
            onCapturePreview={publishPreview}
          />
          <CardboardStereoRig
            stereoActive={launchedMode === 'stereo'}
            gyroActive={gyroEnabled}
            optics={optics}
            recenterNonce={recenterNonce}
            onGyroStateChange={setReceivingGyro}
          />
          <GazeReticle
            enabled={!manual && (launchedMode === 'stereo' || launchedMode === 'webxr')}
            dwellSeconds={1.2}
            onGazeStateChange={setGaze}
          />
        </XR>
      </Canvas>

      {!launchedMode && (
        <MobileEntryOverlay
          laptop={laptop}
          remote={{
            enabled: remoteEnabled, bindings,
            onChange: (enabled, updated) => {
              setRemoteEnabled(enabled);
              setBindings(updated);
            },
          }}
          optics={optics}
          onChangeOptics={updateOptics}
          onLaunch={handleLaunch}
        />
      )}

      {/* Stereo VR Unobstructed Goggles View + Collapsible Corner Optics Controls */}
      {launchedMode === 'stereo' && (
        <>
          <div className="pointer-events-none fixed inset-y-0 left-1/2 z-30 w-[2px] -translate-x-1/2 bg-white/10" />

          {/* Current input prompt mirrored at bottom of both eye halves */}
          {stereoLabel && phase !== 'debrief' && (
            <div className="pointer-events-none fixed inset-x-0 bottom-14 z-30 grid grid-cols-2">
              {[0, 1].map((eye) => (
                <div key={eye} className="flex justify-center">
                  <span className="border border-black bg-slatefloor/90 px-2 py-0.5 font-mono text-[10px] font-bold text-signal">
                    {stereoLabel}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Mirrored compact Bypass / JEV Verdict Card for Stereo VR */}
          {activeBypassEvent && phase !== 'debrief' && (
            <div className="pointer-events-none fixed inset-x-0 top-10 z-30 grid grid-cols-2">
              {[0, 1].map((eye) => (
                <div key={eye} className="flex justify-center px-3">
                  <div className="sm-surface-dark border-signal px-2.5 py-1 text-center">
                    <div className="font-mono text-[10px] font-bold text-signal">
                      {activeBypassEvent.headline}
                    </div>
                    {activeBypassEvent.jevDecision && (
                      <div className="font-mono text-[9px] text-concrete/80">
                        Occ {activeBypassEvent.jevDecision.occupancyPct}% ·{' '}
                        {activeBypassEvent.jevDecision.trafficLevel.toUpperCase()} · JEV{' '}
                        {activeBypassEvent.jevDecision.recommendation.toUpperCase()}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Dual-eye mirrored Stereo Debrief Card so goggles users see score cleanly & auto-loop hands-free */}
          {phase === 'debrief' && (
            <div className="pointer-events-none fixed inset-0 z-30 grid grid-cols-2 items-center">
              {[0, 1].map((eye) => (
                <div key={eye} className="flex justify-center px-3">
                  <div className="sm-surface-dark w-full max-w-[230px] border-signal p-3 text-center">
                    <div className="font-mono text-[9px] font-bold text-signal">
                      ARRIVED FLOOR 01
                    </div>
                    <div className="mt-1 font-mono text-3xl font-bold leading-none text-signal tabular-nums">
                      {spaceScore}
                    </div>
                    <div className="mt-1 text-[11px] font-bold leading-snug text-concrete">
                      {debrief?.headline ?? scenarioDef.takeaway}
                    </div>
                    {manual && (
                      <div className="mt-2 font-mono text-[11px] text-signal">
                        {lost ? 'Laptop link lost' : 'Trigger · Ride again'}
                      </div>
                    )}
                    {!manual && autoLoopEnabled && (
                      <div className="mt-2 font-mono text-[10px] text-concrete/70 tabular-nums">
                        Next ride in {Math.max(1, Math.ceil(debriefAutoRestartSec))}s…
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Tiny Corner Sliders Toggle + Optional One-Tap ENABLE GYRO Pill */}
          <div className="fixed right-2 top-2 z-40 flex flex-wrap items-center justify-end gap-1">
            {!receivingGyro && (
              <button
                type="button"
                onClick={handleEnableGyroClick}
                className="sm-btn flex items-center gap-1 border border-ink bg-signal px-2 py-1 font-mono text-[10px] font-bold text-ink"
                title="Request gyroscope permission / listen for head motion"
              >
                <Compass className="h-3 w-3" />
                {gyroEnabled ? 'GYRO WAITING' : 'ENABLE GYRO'}
              </button>
            )}
            {showStereoHud && (
              <>
                {manual && (
                  <button type="button" onClick={() => setRemoteEnabled(false)}
                    className="sm-btn border border-ink bg-signal px-2 py-1 font-mono text-[10px] font-bold text-ink">
                    USE GAZE
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setRecenterNonce((n) => n + 1)}
                  className="sm-btn flex items-center gap-1 border border-ink bg-concrete/95 px-2 py-1 font-mono text-[10px] font-bold text-ink"
                  title="Recenter head view toward elevator doors"
                >
                  <Crosshair className="h-3 w-3" />
                  RECENTER
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLaunchedMode('touch');
                    setShowStereoHud(false);
                    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
                  }}
                  className="sm-btn border border-ink bg-signal px-2 py-1 font-mono text-[10px] font-bold text-ink"
                >
                  NORMAL VIEW
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLaunchedMode(null);
                    setGyroEnabled(false);
                    setShowStereoHud(false);
                    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
                  }}
                  className="sm-btn flex items-center gap-1 border border-ink bg-concrete/95 px-2 py-1 font-mono text-[10px] font-bold text-ink"
                >
                  <LogOut className="h-3 w-3" />
                  MENU
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setShowStereoHud((v) => !v)}
              aria-label="Toggle stereo optics controls"
              aria-expanded={showStereoHud}
              className={`sm-btn border border-ink p-1.5 ${
                showStereoHud
                  ? 'bg-signal text-ink'
                  : 'bg-slatefloor/70 text-signal/85 hover:bg-slatefloor'
              }`}
              title="Toggle Stereo Optics Bar"
            >
              <Sliders className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Collapsible Live Cardboard Lens & World-Scale Nudge Bar */}
          {showStereoHud && (
            <div className="fixed inset-x-0 bottom-2 z-40 flex flex-wrap items-center justify-center gap-1.5 px-2 font-mono text-[10px] font-bold">
              <div className="flex border border-black bg-slatefloor/90 text-concrete">
                <button
                  type="button"
                  onClick={() => updateOptics({ lensStrength: optics.lensStrength - 0.1 })}
                  className="px-2 py-1 hover:bg-signal hover:text-ink"
                >
                  Lens −
                </button>
                <span className="border-x border-white/15 px-2 py-1 text-signal">
                  {Math.round(optics.lensStrength * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => updateOptics({ lensStrength: optics.lensStrength + 0.1 })}
                  className="px-2 py-1 hover:bg-signal hover:text-ink"
                >
                  Lens +
                </button>
              </div>

              <div className="flex border border-black bg-slatefloor/90 text-concrete">
                <button
                  type="button"
                  onClick={() => updateOptics({ vrFov: optics.vrFov + 4 })}
                  className="px-2 py-1 hover:bg-signal hover:text-ink"
                >
                  Size −
                </button>
                <span className="border-x border-white/15 px-2 py-1 text-signal">
                  {optics.vrFov}°
                </span>
                <button
                  type="button"
                  onClick={() => updateOptics({ vrFov: optics.vrFov - 4 })}
                  className="px-2 py-1 hover:bg-signal hover:text-ink"
                >
                  Size +
                </button>
              </div>

              <div className="flex border border-black bg-slatefloor/90 text-concrete">
                <button
                  type="button"
                  onClick={() => updateOptics({ ipdMm: optics.ipdMm - 1 })}
                  className="px-2 py-1 hover:bg-signal hover:text-ink"
                >
                  IPD −
                </button>
                <span className="border-x border-white/15 px-2 py-1 text-signal">
                  {optics.ipdMm}mm
                </span>
                <button
                  type="button"
                  onClick={() => updateOptics({ ipdMm: optics.ipdMm + 1 })}
                  className="px-2 py-1 hover:bg-signal hover:text-ink"
                >
                  IPD +
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {launchedMode === 'touch' && (
        <>
          <TouchControls
            moveVecRef={touchMoveRef}
            gyroEnabled={gyroEnabled}
            onToggleGyro={() => {
              if (!gyroEnabled) {
                requestGyroPermission().then((res) => {
                  if (res.granted) {
                    setGyroEnabled(true);
                    setRecenterNonce((n) => n + 1);
                  } else if (res.reason) {
                    useGameStore.getState().showToast(res.reason, 5000);
                  }
                });
              } else {
                setGyroEnabled(false);
              }
            }}
            onRecenter={() => setRecenterNonce((n) => n + 1)}
            onSwitchToStereo={switchTouchToStereo}
            onExitToMenu={() => {
              setLaunchedMode(null);
              setGyroEnabled(false);
            }}
          />
          <div className="pointer-events-none fixed inset-x-0 top-14 z-30 flex justify-center">
            <SpotConfirmFlash variant="compact" />
          </div>
        </>
      )}

      {operatorToast && launchedMode && (
        <div className="pointer-events-none fixed inset-x-0 top-12 z-40 flex justify-center px-4">
          <div className="sm-surface-dark border-signal px-3 py-1.5 font-mono text-xs text-signal">
            {operatorToast.message}
          </div>
        </div>
      )}

      {launchedMode === 'touch' && activeBypassEvent && (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-30 flex justify-center px-4">
          <div className="sm-surface-dark border-signal px-3 py-1.5 text-center font-mono text-[11px]">
            <div className="font-bold text-signal">{activeBypassEvent.headline}</div>
            <div className="text-[10px] text-concrete/80">{activeBypassEvent.detail}</div>
          </div>
        </div>
      )}

      {launchedMode && launchedMode !== 'stereo' && <DebriefModal />}
    </div>
  );
};
