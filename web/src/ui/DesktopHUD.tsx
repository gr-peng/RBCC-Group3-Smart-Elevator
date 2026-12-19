import { useVision } from '../services/backend/notebook';
import { MissionMenu } from './MissionMenu';
import { VisionPanel } from './VisionPanel';
import { SpotConfirmFlash } from './SpotConfirmFlash';
import { useNetworkStore } from '../store/useNetworkStore';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Accessibility,
  ArrowDown,
  Box,
  Briefcase,
  Eye,
  Pause,
  RotateCcw,
  ScanLine,
  SlidersHorizontal,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  deriveNextAction,
  describeStopEvent,
  useGameStore,
} from '../store/useGameStore';
import { getScenarioDefinition } from '../engine/scenarioGenerator';
import { soundEngine } from '../engine/soundEngine';
import type { HallRequestType } from '../types/contract';
import type { CameraMode } from '../types/fleet';
import { SettingsSheet } from './SettingsSheet';
import { LIFT_LABEL, pad2 } from './copy';

const CAMERAS: { id: CameraMode; label: string; shortLabel: string; Icon: typeof Eye }[] = [
  { id: 'first_person', label: 'First-Person', shortLabel: '1st', Icon: Eye },
  { id: 'cutaway', label: 'Cutaway', shortLabel: 'Cutaway', Icon: Box },
  { id: 'overhead_tof', label: 'ToF', shortLabel: 'ToF', Icon: ScanLine },
];

const HALL_PADS: {
  id: HallRequestType;
  label: string;
  Icon: typeof User;
}[] = [
  { id: 'comfort', label: 'Standard', Icon: User },
  { id: 'luggage', label: 'Luggage / Stroller', Icon: Briefcase },
  { id: 'wheelchair', label: 'Wheelchair', Icon: Accessibility },
];

/** One contextual action for the current step. */
const ActionPill: React.FC = () => {
  const phase = useGameStore((s) => s.phase);
  const liveStatus = useGameStore(s => useNetworkStore.getState().live ? s.guidanceFrame?.lobby_status : null);
  const paused = useGameStore((s) => s.paused);
  const nextKind = useGameStore((s) => deriveNextAction(s));
  const currentFloor = useGameStore((s) => s.currentFloor);
  const targetFloor = useGameStore((s) => s.targetFloor);
  const startFloor = useGameStore((s) => s.scenario.start_floor);
  const preArrivalSec = useGameStore((s) => Math.ceil(s.preArrivalSec));
  const doorOpenProgress = useGameStore((s) => s.doorOpenProgress);
  const guidanceEnabled = useGameStore((s) => s.guidanceEnabled);
  const hallRequestSelected = useGameStore((s) => s.hallRequestSelected);
  const playerInCabin = useGameStore((s) => s.playerInCabin);
  const playerFollowedRing = useGameStore((s) => s.playerFollowedRing);
  const snapTarget = useGameStore((s) => s.snapTarget);
  const activeStopEvent = useGameStore((s) => s.activeStopEvent);
  const autoBoardTimerSec = useGameStore((s) => s.autoBoardTimerSec);
  const autoBoardHeld = useGameStore((s) => s.autoBoardHeld);
  const assistInSec = useGameStore((s) => s.assistInSec);
  const assistNotice = useGameStore((s) => s.assistNotice?.message ?? null);
  const attractMode = useGameStore((s) => s.attractMode);

  const selectHallRequest = useGameStore((s) => s.selectHallRequest);
  const snapPlayerToSpot = useGameStore((s) => s.snapPlayerToSpot);
  const pressInteriorFloor = useGameStore((s) => s.pressInteriorFloor);
  const pressDoorControl = useGameStore((s) => s.pressDoorControl);

  const showcase = useVision(s => s.showcase);
  const task = useGameStore(s => s.task);
  const mission = useVision(s => s.mission);
  const stopAction = useVision(s => s.action);
  const playerStep = useGameStore(s => s.guidanceFrame?.shift_assignments.find(a => a.rider_id === 'player'));
  React.useEffect(() => {
    if (task || !showcase || phase !== 'doors_open' || snapTarget || paused) return;
    const timer = window.setTimeout(() => pressInteriorFloor(1), 850);
    return () => window.clearTimeout(timer);
  }, [task, showcase, phase, snapTarget, paused, playerInCabin, pressInteriorFloor]);

  if (phase === 'debrief') return null;
  if (task && !paused) {
    const enabled = nextKind === 'call' || nextKind === 'press' || nextKind === 'shift';
    return <button type="button" disabled={!enabled} onClick={() => useGameStore.getState().performNextAction()}
      className={`sm-btn pointer-events-auto gap-3 px-5 py-3 font-bold ${enabled ? 'sm-action' : 'sm-surface-dark'}`}>
      {task.hit ? 'Model bumped · −5' : task.label} {enabled && <kbd className="sm-key">E</kbd>}
    </button>;
  }
  if (showcase && !paused && phase === 'lobby') return (
    <button type="button" onClick={() => selectHallRequest('comfort')}
      className="sm-btn sm-action pointer-events-auto flex items-center gap-3 px-5 py-3 text-[15px] font-bold">
      <ArrowDown className="h-5 w-5" /> Start demo ride <kbd className="sm-key">E</kbd>
    </button>
  );
  if (showcase && !paused && phase === 'doors_open') return (
    <div className="sm-surface-dark px-4 py-3 text-sm font-bold">Boarding at F10 · Next stop {mission === 'vienna_door_hog' ? 'F8' : mission ? 'F1' : 'F7'}</div>
  );

  if (showcase && !paused && phase === 'mid_ride_shift' && playerStep) {
    const direction = Math.abs(playerStep.to_xy[0] - playerStep.from_xy[0]) < 1 ? 'back'
      : playerStep.to_xy[0] < playerStep.from_xy[0] ? 'left' : 'right';
    return (
      <button type="button" onClick={snapPlayerToSpot} disabled={!!snapTarget}
        className="sm-btn sm-action sm-anim-enter pointer-events-auto flex items-center gap-4 px-5 py-3 text-left">
        <kbd className="sm-key !h-8 !min-w-8">E</kbd>
        <span className="flex flex-col">
          <span className="text-base font-bold">{snapTarget ? 'Moving to the ring…' :
            'Step ' + direction + ' ' + playerStep.shift_cm + ' cm'}</span>
          <span className="text-[12px] font-medium">F{currentFloor} · Clear the entrance for the {mission ? 'wheelchair' : 'traveler'}</span>
        </span>
      </button>
    );
  }
  if (paused) {
    return (
      <div role="status" className="sm-surface-dark flex items-center gap-2 px-4 py-2 text-sm font-bold">
        <Pause className="h-4 w-4 text-signal" />
        Paused by operator
      </div>
    );
  }

  let content: React.ReactNode = null;

  if (phase === 'lobby') {
    const activeReq = hallRequestSelected ?? 'comfort';
    content = (
      <div className="sm-surface sm-anim-enter pointer-events-auto flex flex-col items-center gap-1.5 px-2.5 py-2">
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {HALL_PADS.map(({ id, label, Icon }) => {
            const isSelected = activeReq === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => selectHallRequest(id)}
                className={`sm-btn flex items-center gap-2 border border-ink px-3 py-2 text-[13px] font-bold ${
                  isSelected
                    ? `sm-action ${assistInSec !== null ? 'sm-anim-breathe' : ''}`
                    : 'bg-white text-ink hover:bg-signal/40'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
                {isSelected && <kbd className="sm-key !h-5 !min-w-5 !text-[10px]">E</kbd>}
              </button>
            );
          })}
        </div>
        {assistInSec !== null && (
          <div className="font-mono text-[11px] text-ink/65">
            Call lift · auto in {assistInSec}s
          </div>
        )}
      </div>
    );
  } else if (phase === 'pre_arrival' || phase === 'wait_next') {
    const isFull = phase === 'wait_next';
    content = (
      <div
        role="status"
        aria-live="polite"
        className="sm-surface-dark sm-anim-enter flex items-center gap-3 px-4 py-2.5"
      >
        <span className="h-2.5 w-2.5 shrink-0 bg-signal" aria-hidden />
        <div className="flex items-baseline gap-2.5">
          <span className="text-[14px] font-bold">
            {isFull ? 'Car 1 full & passing — Car 2 arriving' : 'Lift arriving'}
          </span>
          <span className="font-mono text-[13px] font-bold text-signal tabular-nums">
            {Math.max(1, preArrivalSec)}s
          </span>
          <span className="hidden text-[12px] text-concrete/70 sm:inline">
            {isFull
              ? 'Zero stop wasted — roomy car next'
              : guidanceEnabled
                ? liveStatus === 'CLEAR' ? 'Path is clear' : 'Riders inside making room'
                : 'Guidance off'}
          </span>
        </div>
      </div>
    );
  } else if (phase === 'doors_open') {
    if (snapTarget) {
      content = (
        <div role="status" className="sm-surface-dark sm-anim-enter flex items-center gap-2.5 px-4 py-2.5 text-[14px] font-bold">
          <span className="h-2 w-2 bg-signal" aria-hidden />
          Moving into YOUR SPOT…
        </div>
      );
    } else {
      const needsSpot = !playerInCabin || (guidanceEnabled && !playerFollowedRing);
      const departCountdown = autoBoardTimerSec !== null ? Math.max(1, Math.ceil(autoBoardTimerSec)) : null;

      content = (
        <div className="sm-anim-enter pointer-events-auto flex flex-wrap items-center justify-center gap-2">
          {needsSpot && (
            <button
              type="button"
              onClick={() => snapPlayerToSpot()}
              className={`sm-btn sm-action flex items-center gap-2.5 px-4 py-2.5 text-[14px] font-bold ${
                assistInSec !== null ? 'sm-anim-breathe' : ''
              }`}
            >
              <kbd className="sm-key !h-6 !min-w-6 !text-[10px]">Space</kbd>
              <span>Step Into YOUR SPOT</span>
              {assistInSec !== null && (
                <span className="border-l border-ink/25 pl-2 font-mono text-[11px] text-ink/70">
                  {assistInSec}s
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => pressInteriorFloor(1)}
            className={`sm-btn flex items-center gap-2.5 border border-ink px-4 py-2.5 text-[14px] font-bold ${
              needsSpot
                ? 'bg-concrete/95 text-ink hover:bg-white'
                : 'sm-action'
            }`}
          >
            <kbd className="sm-key !h-6 !min-w-6 !text-[10px]">E</kbd>
            <span>Depart to F{pad2(targetFloor)}</span>
            {departCountdown !== null && (
              <span className="border-l border-ink/25 pl-2 font-mono text-[11px] text-ink/75 tabular-nums">
                {departCountdown}s
              </span>
            )}
          </button>

          {playerInCabin && !autoBoardHeld && (
            <button
              type="button"
              onClick={() => pressDoorControl('open')}
              className="sm-btn sm-surface px-3 py-2.5 font-mono text-[11px] font-bold text-ink hover:bg-white"
              title="Hold doors open"
            >
              Hold
            </button>
          )}
          {autoBoardHeld && (
            <span className="sm-surface-dark px-2.5 py-2 font-mono text-[11px] text-signal">
              Doors held
            </span>
          )}
        </div>
      );
    }
  } else if (phase === 'boarding') {
    content = (
      <div className="sm-surface-dark sm-anim-enter pointer-events-auto flex items-center gap-3 px-4 py-2">
        <span className="h-2 w-2 bg-signal" aria-hidden />
        <span className="text-[14px] font-bold">
          Doors closing · Heading to F{pad2(targetFloor)}
        </span>
        {doorOpenProgress > 0.15 && (
          <button
            type="button"
            onClick={() => pressDoorControl('open')}
            className="sm-btn border border-concrete/40 px-2 py-0.5 font-mono text-[11px] font-bold text-concrete hover:border-signal hover:text-signal"
          >
            Hold
          </button>
        )}
      </div>
    );
  } else if (phase === 'riding') {
    const totalFloors = Math.max(1, startFloor - targetFloor);
    const doneFloors = Math.max(0, startFloor - currentFloor);
    const pct = Math.min(100, Math.round((doneFloors / totalFloors) * 100));
    content = (
      <div
        role="status"
        className="sm-surface-dark sm-anim-enter flex flex-col gap-1.5 px-4 py-2"
      >
        <div className="flex items-center gap-2.5 font-mono text-[12px]">
          <span className="font-bold text-signal tabular-nums">
            F{pad2(currentFloor)} ↓
          </span>
          <span className="text-concrete/70">→ F{pad2(targetFloor)}</span>
          <span className="text-concrete/60">· Descending</span>
        </div>
        <div className="h-1 w-44 overflow-hidden bg-white/15">
          <div
            className="h-full bg-signal transition-[width] duration-300"
            style={{ width: `${Math.max(8, pct)}%` }}
          />
        </div>
      </div>
    );
  } else if (phase === 'mid_ride_shift') {
    const callout = showcase && stopAction ? 'F' + currentFloor + ' · ' + stopAction : activeStopEvent ? describeStopEvent(activeStopEvent) : 'Mid-ride stop';
    if (nextKind === 'shift') {
      content = (
        <button
          type="button"
          onClick={() => snapPlayerToSpot()}
          className={`sm-btn sm-action sm-anim-enter pointer-events-auto flex items-center gap-3 px-4 py-2.5 text-left ${
            assistInSec !== null ? 'sm-anim-breathe' : ''
          }`}
        >
          <kbd className="sm-key !h-6 !min-w-6 !text-[10px]">Space</kbd>
          <span className="flex flex-col">
            <span className="text-[15px] font-bold leading-tight">Shift Into Yellow Ring</span>
            <span className="text-[12px] leading-snug text-ink/75">{callout}</span>
          </span>
          {assistInSec !== null && (
            <span className="border-l border-ink/25 pl-2.5 font-mono text-[11px] text-ink/70 tabular-nums">
              {assistInSec}s
            </span>
          )}
        </button>
      );
    } else {
      content = (
        <div
          role="status"
          aria-live="polite"
          className="sm-surface-dark sm-anim-enter flex items-center gap-3 px-4 py-2.5"
        >
          <span className="h-2 w-2 shrink-0 bg-signal" aria-hidden />
          <div className="flex flex-col">
            <span className="text-[14px] font-bold leading-tight">{callout}</span>
            {assistNotice && <span className="text-[12px] text-signal">{assistNotice}</span>}
          </div>
        </div>
      );
    }
  }

  return (
    <div className="flex flex-col items-center gap-1.5">
      {content}
      {assistNotice && phase !== 'mid_ride_shift' && (
        <div className="sm-surface-dark px-2.5 py-0.5 font-mono text-[11px] text-signal">
          {assistNotice}
        </div>
      )}
      {attractMode && (
        <div className="sm-surface px-2.5 py-0.5 text-[11px] font-bold text-ink/75">
          Auto-demo active · press any key to take over
        </div>
      )}
    </div>
  );
};

/**
 * Ultra-Clean Slim Desktop HUD — 90%+ unobstructed 3D viewport.
 * Top bar: Brand + Floor/Lift pill | 3-pill Camera Switcher | Guidance + New Run + Customize drawer.
 * Bottom center: Single contextual action pill.
 */
export const DesktopHUD: React.FC = () => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [muted, setMuted] = useState(soundEngine.muted);

  useEffect(() => soundEngine.subscribe(setMuted), []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'KeyM' || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      soundEngine.muted = !soundEngine.muted;
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const currentFloor = useGameStore((s) => s.currentFloor);
  const phase = useGameStore((s) => s.phase);
  const liftType = useGameStore((s) => s.liftType);
  const scenarioId = useGameStore((s) => s.scenario.id);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const guidanceEnabled = useGameStore((s) => s.guidanceEnabled);
  const operatorToast = useGameStore((s) => s.operatorToast?.message ?? null);
  const activeBypassEvent = useGameStore((s) => s.activeBypassEvent);
  const externalLobbyState = useGameStore((s) => s.externalLobbyState);
  const interventionMode = useGameStore((s) => s.guidanceFrame?.intervention_mode ?? 'reallocate');

  const setCameraMode = useGameStore((s) => s.setCameraMode);
  const setGuidanceEnabled = useGameStore((s) => s.setGuidanceEnabled);
  const restartNow = useGameStore((s) => s.restartNow);

  const live = useNetworkStore(s => s.connectionStatus === 'live_sim');
  const rawStatus = useGameStore(s => live ? s.guidanceFrame?.lobby_status : undefined);
  const phaseStatus = activeBypassEvent?.kind === 'skip_full' ? 'FULL' :
    activeBypassEvent?.kind === 'skip_empty_lobby' ? 'CANCELLED' :
    activeBypassEvent?.kind === 'jev_skip' ? 'SKIP' : phase === 'riding' ? 'IN TRANSIT' : rawStatus;
  const shift = useGameStore(s => live ? s.guidanceFrame?.shift_assignments[0] : undefined);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const def = getScenarioDefinition(scenarioId);
  const moving = phase === 'riding' || phase === 'mid_ride_shift';

  return (
    <div
      className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 sm:p-4"
      onPointerUp={(e) => {
        if (e.pointerType !== 'mouse' || drawerOpen) return;
        const el = document.activeElement as HTMLElement | null;
        if (el && el.tagName === 'BUTTON') el.blur();
      }}
    >
      {/* Ultra-Clean Slim 3-Zone Top Bar */}
      <header className="grid grid-cols-[1fr_auto_1fr] items-start gap-2">
        {/* Left: Brand mark + live floor & lift size pill */}
        <div className="pointer-events-auto flex items-center justify-self-start">
          <div className="sm-surface flex h-10 items-stretch overflow-hidden">
            <div className="hidden items-center gap-2 border-r border-ink/20 px-3 sm:flex">
              <span className="h-3 w-3 shrink-0 border border-ink bg-signal" aria-hidden />
              <span className="text-[12px] font-bold tracking-tight">SPACE MATTERS</span>
            </div>
            <div
              className="flex items-center gap-1 bg-slatefloor px-2.5 font-mono text-[14px] font-bold tabular-nums text-signal"
              aria-label={`Floor ${currentFloor}`}
            >
              F{pad2(currentFloor)}
              <ArrowDown
                aria-hidden
                className={`h-3.5 w-3.5 transition-opacity duration-300 ${moving ? 'opacity-100' : 'opacity-45'}`}
                strokeWidth={2.5}
              />
            </div>
            <div
              className="flex items-center px-2.5 text-[12px] font-bold text-ink"
              title={`${def.moment} — ${def.shortName}`}
            >
              <span>{LIFT_LABEL[liftType]}</span>
              <span className="hidden text-ink/55 xl:inline">&nbsp;· {def.shortName}</span>
            </div>
          </div>
        </div>

        {/* Center: Clean 3-pill Camera Switcher */}
        <div
          className="sm-surface pointer-events-auto flex h-10 justify-self-center"
          role="radiogroup"
          aria-label="Camera view"
        >
          {CAMERAS.map(({ id, label, shortLabel, Icon }, i) => {
            const active = cameraMode === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                title={`${label} (C)`}
                onClick={() => setCameraMode(id)}
                className={`sm-btn flex items-center gap-1.5 px-2.5 text-[12px] font-bold lg:px-3 ${
                  i > 0 ? 'border-l border-ink/20' : ''
                } ${active ? 'bg-slatefloor text-signal' : 'text-ink hover:bg-black/5'}`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden lg:inline">{label}</span>
                <span className="hidden md:inline lg:hidden">{shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Right: Guidance ON/OFF, New Run icon, Customize drawer toggle */}
        <div className="pointer-events-auto relative flex flex-col items-end gap-2 justify-self-end">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              role="switch"
              aria-checked={guidanceEnabled}
              onClick={() => setGuidanceEnabled(!guidanceEnabled)}
              title="Toggle Space Matters floor guidance (G)"
              className={`sm-btn flex h-10 items-center gap-1.5 border border-ink px-3 text-[12px] font-bold ${
                guidanceEnabled ? 'bg-signal text-ink' : 'bg-concrete/95 text-ink hover:bg-white'
              }`}
            >
              <span
                aria-hidden
                className={`h-2 w-2 rounded-full border border-ink ${guidanceEnabled ? 'bg-ink' : 'bg-transparent'}`}
              />
              <span>Guidance: {guidanceEnabled ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.muted = !muted;
              }}
              aria-label={muted ? 'Unmute elevator sound' : 'Mute elevator sound'}
              aria-pressed={muted}
              title={muted ? 'Unmute elevator sound (M)' : 'Mute elevator sound (M)'}
              className={`sm-btn flex h-10 w-10 items-center justify-center border border-ink hover:bg-white ${
                muted ? 'bg-slatefloor text-concrete/75 hover:bg-slatefloor/90' : 'bg-concrete/95 text-ink'
              }`}
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => restartNow()}
              aria-label="New run"
              title="Start a fresh randomized run"
              className="sm-btn flex h-10 w-10 items-center justify-center border border-ink bg-concrete/95 text-ink hover:bg-white"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              data-settings-trigger
              aria-expanded={drawerOpen}
              aria-controls="sm-settings"
              onClick={() => setDrawerOpen((v) => !v)}
              className={`sm-btn flex h-10 items-center gap-1.5 border border-ink px-3 text-[12px] font-bold ${
                drawerOpen ? 'bg-slatefloor text-signal' : 'bg-concrete/95 text-ink hover:bg-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Customize</span>
            </button>
          </div>

          {drawerOpen && <SettingsSheet onClose={closeDrawer} />}
        </div>
      </header>

      {live && (
        <div data-testid="server-status" className="sm-surface pointer-events-none absolute left-3 top-[64px] flex items-center gap-2 px-2.5 py-1.5 font-mono text-[11px] font-bold sm:left-4">
          <span className="h-2 w-2 rounded-full bg-emerald-600" />FastAPI · SIM
          {phaseStatus && <span className="border-l border-ink/30 pl-2">{phaseStatus}</span>}
          {shift && <span className="border-l border-ink/30 pl-2">{shift.rider_id === 'player' ? 'YOU' : 'NPC'} · {shift.shift_cm} cm</span>}
        </div>
      )}

      {live && <VisionPanel />}
      {live && !drawerOpen && phase !== 'debrief' && <MissionMenu />}

      <div className="pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2 flex-col items-center gap-2 px-4">
        <SpotConfirmFlash />
        {operatorToast && (
          <div role="status" className="sm-surface-dark sm-anim-enter max-w-lg px-4 py-2 text-center text-[13px] text-signal">
            {operatorToast}
          </div>
        )}

        {activeBypassEvent && phase !== 'debrief' && (
          <div
            role="status"
            className="sm-surface-dark sm-anim-enter max-w-xl border-signal px-3.5 py-2 text-center"
          >
            <div className="flex flex-wrap items-center justify-center gap-2 font-mono text-[11px] font-bold">
              <span
                className={`px-1.5 py-0.5 text-[10px] ${
                  activeBypassEvent.kind === 'jev_stop'
                    ? 'bg-emerald-400 text-ink'
                    : 'bg-signal text-ink'
                }`}
              >
                {activeBypassEvent.kind === 'jev_stop'
                  ? 'JEV · STOP & SHIFT'
                  : activeBypassEvent.kind === 'jev_skip'
                    ? 'JEV · ADAPTIVE SKIP'
                    : activeBypassEvent.kind === 'skip_empty_lobby'
                      ? 'EXT CAM · CANCELLED'
                      : activeBypassEvent.kind === 'lobby_full_passby'
                        ? 'FULL CAR · PASSED BY'
                        : 'FULL CAR · BYPASS'}
              </span>
              <span className="text-signal">{activeBypassEvent.headline}</span>
              {activeBypassEvent.timeSavedSec > 0 && (
                <span className="text-emerald-300">~{activeBypassEvent.timeSavedSec}s saved</span>
              )}
            </div>
            {activeBypassEvent.jevDecision ? (
              <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-concrete/85">
                <span>Sim load {activeBypassEvent.jevDecision.occupancyPct}%</span>
                <span>Traffic {activeBypassEvent.jevDecision.trafficLevel.toUpperCase()}</span>
                <span>Space {activeBypassEvent.jevDecision.usableSpaceCm}cm</span>
                <span>
                  Delay {activeBypassEvent.jevDecision.onboardDelayCostSec}s ({activeBypassEvent.jevDecision.onboardRiderCount} pax)
                </span>
                <span className="font-bold text-signal">
                  JEV {activeBypassEvent.jevDecision.jevScore >= 0 ? '+' : ''}
                  {activeBypassEvent.jevDecision.jevScore} → {activeBypassEvent.jevDecision.recommendation.toUpperCase()}
                </span>
              </div>
            ) : (
              <div className="mt-0.5 text-[11px] text-concrete/80">{activeBypassEvent.detail}</div>
            )}
          </div>
        )}

        {!activeBypassEvent && externalLobbyState === 'waiting' && phase !== 'debrief' && (
          <div className="sm-surface-dark sm-anim-enter flex items-center gap-2 px-3 py-1 font-mono text-[11px]">
            <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden />
            <span className="font-bold text-amber-300">EXT CAM</span>
            <span className="text-concrete/85">Monitoring caller in hallway…</span>
          </div>
        )}

        {!activeBypassEvent &&
          externalLobbyState === 'idle' &&
          scenarioId === 's1_no_intervention' &&
          interventionMode === 'standby_no_intervention' &&
          guidanceEnabled &&
          phase !== 'debrief' && (
            <div className="sm-surface flex items-center gap-2 px-3 py-1 font-mono text-[11px]">
              <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden />
              <span className="font-bold">PATH CLEAR</span>
              <span className="text-ink/70">Sufficient space · No intervention needed</span>
            </div>
          )}

        <ActionPill />
      </div>
    </div>
  );
};
