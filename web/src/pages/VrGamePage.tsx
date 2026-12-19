import { VisionPanel } from '../ui/VisionPanel';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { createXRStore, XR } from '@react-three/xr';
import { Compass, Crosshair, LogOut, Sliders, Volume2, VolumeX } from 'lucide-react';
import { SceneRecovery } from '../scene/SceneRecovery';
import { deriveNextAction, useGameStore } from '../store/useGameStore';
import { getScenarioDefinition } from '../engine/scenarioGenerator';
import { soundEngine } from '../engine/soundEngine';
import { useElevatorAudio } from '../engine/useElevatorAudio';
import { ElevatorWorld } from '../scene/ElevatorWorld';
import { PracticeRing } from '../scene/FloorProjection';
import { getLiftSpec } from '../engine/liftSpecs';
import { DeliveryModel, taskSpot } from '../scene/DeliveryModel';
import { CameraRig } from '../scene/CameraRig';
import {
  CardboardStereoRig,
  requestGyroPermission,
  type VrOpticsConfig,
} from '../vr/CardboardStereoRig';
import { GazeReticle, type GazeState } from '../vr/GazeReticle';
import { detectScreenFit, GAP_STEP, screenChoice, screenNames, stereoLayout, type ScreenChoice } from '../vr/screenFit';
import { useScreenGap } from '../vr/useScreenGap';
import { goFullscreenSync, MobileEntryOverlay, type VrLaunchMode } from '../ui/MobileEntryOverlay';
import { rides, useVrRides } from '../vr/useVrRides';
import { useNextAction } from '../ui/useNextAction';
import { TouchControls } from '../ui/TouchControls';
import { DebriefModal } from '../ui/DebriefModal';
import { SpotConfirmFlash } from '../ui/SpotConfirmFlash';
import { usePlayerFleetSync } from '../services/sync/usePlayerFleetSync';

type BaseOptics = Omit<VrOpticsConfig, 'eyeSepPct'>;
function loadSavedOptics(): BaseOptics {
  const defaults = { ipdMm: 64, lensStrength: 0.45, vrFov: 104 };
  if (typeof window === 'undefined') return defaults;
  try {
    const lens = parseFloat(window.localStorage.getItem('sm.vr.lens') ?? '');
    const fov = parseFloat(window.localStorage.getItem('sm.vr.fov') ?? '');
    const ipd = parseFloat(window.localStorage.getItem('sm.vr.ipd') ?? '');
    return {
      lensStrength: Number.isFinite(lens) ? Math.max(-0.8, Math.min(1.6, lens)) : defaults.lensStrength,
      vrFov: Number.isFinite(fov) ? Math.max(78, Math.min(128, fov)) : defaults.vrFov,
      ipdMm: Number.isFinite(ipd) ? Math.max(56, Math.min(72, ipd)) : defaults.ipdMm,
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
  const [baseOptics, setOptics] = useState(loadSavedOptics);
  // Collapsed by default so the stereo goggles view stays completely unobstructed!
  const [showStereoHud, setShowStereoHud] = useState(false);
  const [muted, setMuted] = useState(soundEngine.muted);
  const [gaze, setGaze] = useState<GazeState>({ targetLabel: null, progress: 0 });
  const touchMoveRef = useRef({ x: 0, y: 0 });
  const [iphone] = useState(() => new URLSearchParams(location.search).get('iphone') === '1');
  const [detectedFit] = useState(() => iphone || /iPhone/.test(navigator.userAgent)
    ? detectScreenFit(screen.width, screen.height, window.devicePixelRatio) : 'standard');
  const [choice, setChoice] = useState<ScreenChoice>(() => {
    try { return screenChoice(localStorage.getItem('sm.vr.screen')); }
    catch { return 'auto'; }
  });
  const fit = choice === 'auto' ? detectedFit : choice;
  const gap = useScreenGap(fit);
  const optics = {...baseOptics, eyeSepPct: gap.status.pct};
  const layout = stereoLayout(fit, optics.eyeSepPct);
  const screenControl = (
    <select aria-label="Screen fit" value={choice}
      className="pointer-events-auto rounded-none border border-ink bg-white px-2 py-1.5 text-xs font-bold text-ink"
      onChange={e => {
        const value = screenChoice(e.target.value);
        setChoice(value);
        try { localStorage.setItem('sm.vr.screen', value); } catch { /* Session only */ }
      }}>
      <option value="auto">Auto · {screenNames[detectedFit]}</option>
      <option value="17">iPhone 17</option>
      <option value="14pm">iPhone 14 Pro Max</option>
    </select>
  );
  const vrGazeActive = launchedMode === 'stereo' || launchedMode === 'webxr';
  const {index: rideIndex, nextIndex, seconds} = useVrRides(vrGazeActive, showStereoHud);
  const run = useGameStore(s => s.runNumber);
  const [launchRun] = useState(run);
  // Capture each run's spawn once, including replays with a different lift.
  const practiceSpot = useMemo<[number, number]>(() => {
    const s = useGameStore.getState();
    return [s.playerXcm + 100, s.playerYcm + 35];
  }, [run]);
  const firstRideLobby = useGameStore(s => vrGazeActive &&
    s.scenario.id === 'vienna_door_hog' && !s.playerInCabin &&
    (s.phase === 'lobby' || s.phase === 'pre_arrival' || s.phase === 'doors_open'));
  const boarding = iphone && run === launchRun && firstRideLobby;
  const [practicedRun, setPracticedRun] = useState<number | null>(null);
  const walking = useGameStore(s => !!s.snapTarget);
  const gazeMoveTo = useGameStore(s => s.gazeMoveTo);
  const practicing = firstRideLobby && practicedRun !== run;
  const practiceTime = useRef(0);
  useEffect(() => { practiceTime.current = 10000; }, [run]);
  useEffect(() => {
    if (!practicing) return;
    if (walking) {
      setPracticedRun(run);
      return;
    }
    if (showStereoHud) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const s = useGameStore.getState();
      if (!document.hidden && !s.paused && !s.restartPending) {
        practiceTime.current -= Math.min(now - last, 250);
        if (practiceTime.current <= 0) setPracticedRun(run);
      }
      last = now;
    }, 100);
    return () => window.clearInterval(timer);
  }, [run, practicing, walking, showStereoHud]);
  const readyToBoard = useGameStore(s => !s.restartPending && !s.paused && !s.snapTarget &&
    (s.phase === 'lobby' || (s.doorOpenProgress > .85 && deriveNextAction(s) === 'glide' &&
      s.guidanceFrame?.lobby_status === 'CLEAR')));
  useEffect(() => {
    if (!boarding || !readyToBoard || showStereoHud) return;
    const s = useGameStore.getState();
    if (s.phase === 'lobby') s.callLift();
    else if (!practicing && !s.snapTarget && !s.playerInCabin) s.snapPlayerToSpot();
  }, [boarding, readyToBoard, showStereoHud, practicing]);
  const pauseGaze = () => (boarding && !practicing) || showStereoHud || (launchedMode === 'stereo' && !receivingGyro);
  const next = useNextAction(vrGazeActive ? 'gaze' : 'touch');
  const task = useGameStore(s => s.task);
  const stereoLabel = practicing ? 'Look down to your right' :
    !boarding && next.actionable && next.kind !== 'restart' ? next.title : null;
  const buttonHint = practicing ? 'Gaze at the floor ring to move' :
    next.kind === 'call' ? 'CALL below the icons' :
    next.kind === 'press' ? '1 on the side panel' : null;
  const xrStore = useMemo(() => createXRStore(), []);
  useElevatorAudio();

  useEffect(() => soundEngine.subscribe(setMuted), []);

  const syncMode =
    launchedMode === 'webxr'
      ? 'mobile-webxr'
      : launchedMode === 'stereo'
        ? 'mobile-vr-stereo'
        : 'mobile-touch';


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
  const playerInCabin = useGameStore(s => s.playerInCabin);
  const cabinShaftYOffsetM = useGameStore(s => s.cabinShaftYOffsetM);
  const transomCarFloor = useGameStore(s => s.transomCarFloor);
  const animateShaftPassby = useGameStore(s => Boolean(s.scenario.animate_shaft_passby));
  const spaceScore = useGameStore((s) => s.spaceScore);
  const debrief = useGameStore((s) => s.debrief);
  const operatorToast = useGameStore((s) => s.operatorToast);
  const remoteRecenterNonce = useGameStore((s) => s.remoteRecenterNonce);

  // Allow judges on /admin to remotely recenter VR gyro during the 2:00 headset swap
  useEffect(() => {
    if (remoteRecenterNonce > 0) {
      setRecenterNonce((n) => n + 1);
    }
  }, [remoteRecenterNonce]);

  const [audioRunning, setAudioRunning] = useState(false);
  useEffect(() => {
    if (!vrGazeActive) return;
    const update = () => setAudioRunning(soundEngine.running);
    update();
    const timer = window.setInterval(update, 750);
    return () => window.clearInterval(timer);
  }, [vrGazeActive, muted]);
  const { adminWatching, publishPreview } = usePlayerFleetSync(syncMode, vrGazeActive ? {
    practiceSpot: practicing ? practiceSpot : undefined,
    title: showStereoHud ? 'Headset settings' :
      phase === 'debrief' ? 'Ride complete · ' + spaceScore + ' PTS' :
      task?.hit ? 'Model bumped · −5' : task?.label ?? stereoLabel,
    detail: practicing ? 'Gaze at the floor ring for 1s to move' : phase === 'debrief' ?
      'Next in ' + seconds + 's · ' + rides[nextIndex].shortName : stereoLabel ? 'Follow the arrow · Hold gaze for 1s' : '',
    gaze: gaze.targetLabel, progress: gaze.progress, fov: optics.vrFov,
    audio: muted ? 'muted' : audioRunning ? 'running' : 'waiting',
  } : undefined, launchedMode === 'stereo' || (!launchedMode && iphone) ? gap : undefined);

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

  useEffect(() => {
    if (!vrGazeActive) return;
    holdLoop('vr-gaze', Infinity);
    return () => releaseLoop('vr-gaze');
  }, [vrGazeActive, holdLoop, releaseLoop]);

  useEffect(() => {
    if (launchedMode && launchedMode !== 'stereo') return;
    function settings(e: TouchEvent) {
      if (e.touches.length !== 2) return;
      e.preventDefault();
      setShowStereoHud(v => !v);
    }
    window.addEventListener('touchstart', settings, {capture:true, passive:false});
    return () => window.removeEventListener('touchstart', settings, true);
  }, [launchedMode]);

  const updateOptics = (patch: Partial<VrOpticsConfig>) => {
    if (patch.eyeSepPct !== undefined) gap.set(patch.eyeSepPct);
    if (patch.ipdMm === undefined && patch.vrFov === undefined && patch.lensStrength === undefined) return;
    setOptics((prev) => {
      const next: BaseOptics = {
        lensStrength: Math.max(
          -0.8,
          Math.min(1.6, Math.round((patch.lensStrength ?? prev.lensStrength) * 100) / 100),
        ),
        vrFov: Math.max(78, Math.min(128, patch.vrFov ?? prev.vrFov)),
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
  };

  const handleLaunch = (mode: VrLaunchMode, gyroGranted: boolean) => {
    soundEngine.unlock();
    setCameraMode('first_person');
    // Enable gyro automatically in BOTH Stereo VR & Handheld Magic Window when permitted
    setGyroEnabled(gyroGranted);
    setLaunchedMode(mode);
    setShowStereoHud(false);
    setRecenterNonce((n) => n + 1);
    if (!gyroGranted && (window.isSecureContext || mode !== 'stereo')) {
      useGameStore
        .getState()
        .showToast(
          window.isSecureContext
            ? 'Gyroscope blocked — tap ENABLE GYRO in settings'
            : 'Head tracking requires a trusted HTTPS connection.',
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
    if (gyroEnabled) {
      goFullscreenSync();
      handleLaunch('stereo', true);
      return;
    }
    const permission = requestGyroPermission();
    goFullscreenSync();
    permission.then((res) => handleLaunch('stereo', res.granted));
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
      <SceneRecovery>
      <Canvas
        style={{pointerEvents: vrGazeActive ? 'none' : 'auto'}}
        dpr={[1, 1.25]}
        camera={{ fov: 72, near: 0.08, far: 50 }}
        gl={{
          antialias: !iphone,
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
            guidanceEnabled={task?.action === 'move' || guidanceEnabled}
            lobbyStatus={task ? 'CLEAR' : guidanceFrame?.lobby_status ?? 'CLEAR'}
            hallRequestSelected={hallRequestSelected}
            pressedFloors={pressedFloors}
            playerPersona={playerPersona}
            playerXcm={0}
            playerYcm={0}
            playerYawRad={0}
            riders={riders}
            shiftAssignments={guidanceFrame?.shift_assignments ?? []}
            incomingSpot={task ? taskSpot(task) : guidanceFrame?.incoming_spot ?? null}
            clearCorridorPoly={guidanceFrame?.clear_corridor_poly ?? []}
            exitCorridorPoly={guidanceFrame?.exit_corridor_poly}
            einkSubtitle={scenarioSubtitle}
            externalLobbyState={externalLobbyState}
            copStatusBanner={copStatusBanner}
            standbyNoIntervention={standbyNoIntervention}
            standbyQuiet={standbyQuiet && !task}
            cabinShaftYOffsetM={cabinShaftYOffsetM}
            transomCarFloor={transomCarFloor ?? currentFloor}
            playerInCabin={playerInCabin}
            einkPassByMode={animateShaftPassby}
            vrGazeActive={vrGazeActive && !task}
            onSelectHallRequest={selectHallRequest}
            onPressHallCall={handlePressHallCall}
            onPressInteriorFloor={pressInteriorFloor}
            onPressDoorControl={pressDoorControl}
            onClickSpot={snapPlayerToSpot}
          />
          {practicing && <PracticeRing spec={getLiftSpec(liftType)} spot={practiceSpot} onMove={gazeMoveTo} />}
          {task?.delivery && <DeliveryModel task={task} />}
          <CameraRig
            inputEnabled={launchedMode === 'touch'}
            touchMoveRef={touchMoveRef}
            gyroEnabled={gyroEnabled && receivingGyro}
            capturePreviewActive={adminWatching}
            onCapturePreview={publishPreview}
          />
          <CardboardStereoRig
            stereoActive={launchedMode === 'stereo'}
            gyroActive={gyroEnabled}
            optics={{...optics, ...layout}}
            recenterNonce={recenterNonce}
            onGyroStateChange={setReceivingGyro}
          />
          <GazeReticle
            enabled={vrGazeActive}
            practicing={practicing}
            isBlocked={pauseGaze}
            dwellSeconds={1}
            onGazeStateChange={setGaze}
          />
        </XR>
      </Canvas>
      </SceneRecovery>
      {iphone && showStereoHud && <div className="fixed inset-0 z-10 bg-black/20" />}

      {!launchedMode && (
        <MobileEntryOverlay
          screenControl={screenControl}
          advanced={showStereoHud}
          onReturn={() => setShowStereoHud(false)}
          optics={optics}
          onChangeOptics={updateOptics}
          onLaunch={handleLaunch}
        />
      )}

      {/* Stereo VR Unobstructed Goggles View + Collapsible Corner Optics Controls */}
      {launchedMode === 'stereo' && (
        <>
          <div className="pointer-events-none fixed inset-y-0 left-1/2 z-30 w-[2px] -translate-x-1/2 bg-white/10" />
          {iphone && !showStereoHud && !muted && !audioRunning && soundEngine.supported && (
            <button type="button" onClick={() => soundEngine.testSound()}
              className="fixed inset-x-0 bottom-3 z-40 mx-auto w-fit border border-signal bg-slatefloor px-3 py-2 text-xs font-bold text-signal">
              Tap to enable sound
            </button>
          )}
          {!showStereoHud && (
            <div className="pointer-events-none fixed inset-0 z-30 grid grid-cols-2 items-center text-center text-concrete">
              {[0, 1].map(eye => (
                <div
                  key={eye}
                  data-eye={eye}
                  style={{ transform: `translateX(${(eye === 0 ? -1 : 1) * layout.offsetNdc * 25}vw)` }}
                  className="relative mx-auto flex w-[80%] max-w-[300px] flex-col items-center gap-1.5"
                >
                  {phase === 'debrief' ? (
                    <div data-ride-end="" className="w-full max-w-[250px] border border-signal bg-slatefloor/95 p-3">
                      <div className="font-mono text-[10px] font-bold tracking-wider text-signal">
                        RIDE {String(rideIndex+1).padStart(2,'0')} COMPLETE
                      </div>
                      <div className="my-1 text-3xl font-bold leading-none text-signal tabular-nums">{spaceScore}</div>
                      <div className="text-[11px] font-bold leading-snug">{debrief?.headline ?? scenarioDef.takeaway}</div>
                      {task && <div className="mt-1 font-mono text-[10px] text-concrete">{debrief?.summary}</div>}
                      <div className="mt-2 border-t border-white/20 pt-2 text-xs font-bold text-signal">
                        Next in {seconds}s · {rides[nextIndex].shortName}
                      </div>
                    </div>
                  ) : (
                    <div className="absolute bottom-full mb-[17vh] flex w-full flex-col items-center gap-1.5">
                      {gaze.targetLabel && !task && (
                        <div data-gaze-target="" className="min-w-[128px] border border-signal bg-slatefloor/90 px-2 py-1 text-[11px] font-bold text-signal">
                          {gaze.targetLabel}
                          <div className="mt-1 h-0.5 bg-white/25">
                            <div className="h-full bg-signal" style={{width:(gaze.progress*100)+'%'}} />
                          </div>
                        </div>
                      )}
                      {activeBypassEvent && (
                        <div className="border border-signal bg-slatefloor/90 px-2 py-1 text-[11px] font-bold text-signal">
                          {activeBypassEvent.headline}
                          {activeBypassEvent.jevDecision && <div className="text-[10px] text-concrete">
                            Occupancy {activeBypassEvent.jevDecision.occupancyPct}% · {activeBypassEvent.jevDecision.recommendation.toUpperCase()}
                          </div>}
                        </div>
                      )}
                      {task ? (
                        <div data-ride-prompt="" data-step={task.index} data-action={task.action}
                          data-ready={next.actionable ? 'yes' : 'no'} data-score={task.score}
                          className={`max-w-[242px] border bg-slatefloor/95 px-3 py-1.5 text-center leading-tight ${task.hit ? 'border-red-400' : 'border-black'}`}>
                          <div className="text-[12px] font-bold text-signal">
                            <span className="mr-1 font-mono text-[10px] text-concrete">F{currentFloor}</span>
                            {task.hit ? 'Model bumped · −5' : task.label}
                          </div>
                          {gaze.targetLabel ? <div className="mt-1">
                            <div data-gaze-target="" className="text-[10px] text-concrete">{gaze.targetLabel}</div>
                            <div className="mt-1 h-0.5 bg-white/25">
                              <div className="h-full bg-signal" style={{width:(gaze.progress*100)+'%'}} />
                            </div>
                          </div> : next.actionable ? <div className="mt-0.5 text-[10px] text-concrete">
                            {buttonHint ?? (task.action === 'move' ? 'Gaze at the ring' : 'Look down at the model')} · Hold 1s
                          </div> : <div className="font-mono text-[10px] text-concrete">
                            {task.score} PTS{task.bumps > 0 ? ' · Contacts '+task.bumps : ''}
                          </div>}
                        </div>
                      ) : stereoLabel && !gaze.targetLabel && (
                        <div data-ride-prompt="" className="border border-black bg-slatefloor/90 px-2.5 py-1 text-xs font-bold leading-tight text-signal">
                          {stereoLabel}
                          <div className="mt-0.5 text-[10px] text-concrete">
                            {buttonHint && buttonHint + ' · '}Hold 1s
                          </div>
                        </div>
                      )}
                      {iphone && !receivingGyro &&
                        <span className="bg-black/70 px-2 py-0.5 text-[10px]">
                          {!window.isSecureContext ? 'Head tracking needs HTTPS' : gyroEnabled ? 'Waiting for motion' : 'Two-finger tap to enable motion'}
                        </span>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Tiny Corner Sliders Toggle + Optional One-Tap ENABLE GYRO Pill */}
          {(!iphone || showStereoHud) && <div className="fixed right-2 top-2 z-40 flex flex-wrap items-center justify-end gap-1">
            {window.isSecureContext && !receivingGyro && (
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
                <button
                  type="button"
                  onClick={() => {
                    if (muted) soundEngine.testSound();
                    else soundEngine.muted = true;
                  }}
                  aria-pressed={muted}
                  className={`sm-btn flex items-center gap-1 border border-ink px-2 py-1 font-mono text-[10px] font-bold ${
                    muted ? 'bg-slatefloor text-concrete/80' : 'bg-concrete/95 text-ink'
                  }`}
                  title={muted ? 'Unmute elevator sound' : 'Mute elevator sound'}
                >
                  {muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                  {muted ? 'SFX OFF' : 'SFX ON'}
                </button>
                <button type="button" onClick={() => soundEngine.testSound()}
                  className="sm-btn border border-ink bg-signal px-2 py-1 font-mono text-[10px] font-bold text-ink">
                  TEST SOUND
                </button>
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
          </div>}

          {/* Collapsible Live Cardboard Lens & World-Scale Nudge Bar */}
          {showStereoHud && (
            <div className="fixed inset-x-0 bottom-2 z-40 flex flex-wrap items-center justify-center gap-1.5 px-2 font-mono text-[10px] font-bold">
              {screenControl}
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
                  FOV +
                </button>
                <span className="border-x border-white/15 px-2 py-1 text-signal">
                  {optics.vrFov}°
                </span>
                <button
                  type="button"
                  onClick={() => updateOptics({ vrFov: optics.vrFov - 4 })}
                  className="px-2 py-1 hover:bg-signal hover:text-ink"
                >
                  FOV −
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

              <div className="flex border border-black bg-slatefloor/90 text-concrete">
                <button
                  type="button"
                  onClick={() => gap.set(optics.eyeSepPct - GAP_STEP)}
                  className="px-2 py-1 hover:bg-signal hover:text-ink"
                >
                  Gap −
                </button>
                <span className="border-x border-white/15 px-2 py-1 text-signal">
                  {optics.eyeSepPct}%
                </span>
                <button
                  type="button"
                  onClick={() => gap.set(optics.eyeSepPct + GAP_STEP)}
                  className="px-2 py-1 hover:bg-signal hover:text-ink"
                >
                  Gap +
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  updateOptics({ ipdMm: 64, lensStrength: 0.45, vrFov: 104, eyeSepPct: 4 })
                }
                className="border border-black bg-concrete/95 px-2 py-1 text-ink hover:bg-signal"
              >
                Reset
              </button>
            </div>
          )}
        </>
      )}

      {launchedMode === 'touch' && (
        <>
          <VisionPanel compact />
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
        </>
      )}

      {launchedMode && launchedMode !== 'stereo' && phase !== 'debrief' && (
        <div className="pointer-events-none fixed inset-x-0 top-1/2 z-40 flex -translate-y-1/2 flex-col items-center gap-2 px-4 text-center">
          {launchedMode === 'touch' && <SpotConfirmFlash variant="compact" />}
          {operatorToast && (
            <div className="sm-surface-dark border-signal px-3 py-1.5 font-mono text-xs text-signal">
              {operatorToast.message}
            </div>
          )}
          {launchedMode === 'touch' && activeBypassEvent && (
            <div className="sm-surface-dark border-signal px-3 py-1.5 font-mono text-[11px]">
              <div className="font-bold text-signal">{activeBypassEvent.headline}</div>
              <div className="text-[10px] text-concrete/80">{activeBypassEvent.detail}</div>
            </div>
          )}
          {launchedMode === 'touch' && !next.actionable && !activeBypassEvent && (
            <div className="sm-surface-dark px-3.5 py-2 text-xs font-bold">
              {next.title}
              {next.detail && <div className="font-normal text-concrete/70">{next.detail}</div>}
            </div>
          )}
        </div>
      )}

      {launchedMode === 'touch' && <DebriefModal />}
    </div>
  );
};
