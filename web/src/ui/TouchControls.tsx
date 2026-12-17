import { useNetworkStore } from '../store/useNetworkStore';
import React, { useRef, useState } from 'react';
import { Compass, Crosshair, Glasses, LogOut, RotateCcw } from 'lucide-react';
import { useGameStore } from '../store/useGameStore';
import { useNextAction } from './useNextAction';
import { pad2 } from './copy';

interface TouchControlsProps {
  moveVecRef: React.MutableRefObject<{ x: number; y: number }>;
  gyroEnabled: boolean;
  onToggleGyro: () => void;
  onRecenter: () => void;
  onSwitchToStereo: () => void;
  onExitToMenu: () => void;
}

/**
 * Clean, Minimal Handheld Mobile Controls (Single Undistorted Screen).
 * Top bar: Floor pill | VR Lenses, Guide, conditional Gyro/Recenter, Reset, Menu.
 * Bottom: Virtual thumbstick + 1 single contextual primary action button.
 */
export const TouchControls: React.FC<TouchControlsProps> = ({
  moveVecRef,
  gyroEnabled,
  onToggleGyro,
  onRecenter,
  onSwitchToStereo,
  onExitToMenu,
}) => {
  const padRef = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const isSecure = typeof window === 'undefined' ? true : window.isSecureContext;

  const phase = useGameStore((s) => s.phase);
  const currentFloor = useGameStore((s) => s.currentFloor);
  const guidanceEnabled = useGameStore((s) => s.guidanceEnabled);
  const live = useNetworkStore(s => s.connectionStatus === 'live_sim');
  const lobbyStatus = useGameStore((s) => s.guidanceFrame?.lobby_status ?? 'CLEAR');
  const autoBoardTimerSec = useGameStore((s) => s.autoBoardTimerSec);

  const setGuidanceEnabled = useGameStore((s) => s.setGuidanceEnabled);
  const performNextAction = useGameStore((s) => s.performNextAction);
  const restartNow = useGameStore((s) => s.restartNow);
  const notePlayerActivity = useGameStore((s) => s.notePlayerActivity);

  const view = useNextAction('touch');

  const handleStickMove = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > maxR) {
      dx = (dx / len) * maxR;
      dy = (dy / len) * maxR;
    }
    setKnob({ x: dx, y: dy });
    moveVecRef.current = { x: dx / maxR, y: -dy / maxR };
  };

  const resetStick = () => {
    setKnob({ x: 0, y: 0 });
    moveVecRef.current = { x: 0, y: 0 };
  };

  const countdownSec =
    phase === 'doors_open' && autoBoardTimerSec !== null
      ? Math.max(1, Math.ceil(autoBoardTimerSec))
      : view.assistInSec;

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-3">
      {/* Slim Top Bar */}
      <div className="pointer-events-auto flex items-center justify-between gap-2">
        <div className="sm-surface-dark flex h-9 items-center gap-2 px-3 font-mono text-xs">
          <span className="font-bold text-signal tabular-nums">F{pad2(currentFloor)} ↓</span>
          <span className="text-concrete/80">{live ? 'SIM · ' : ''}{lobbyStatus}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSwitchToStereo}
            className="sm-btn flex h-9 items-center gap-1.5 border border-ink bg-slatefloor px-2.5 text-xs font-bold text-signal"
            title="Switch live into Cardboard Stereo VR"
          >
            <Glasses className="h-3.5 w-3.5" />
            <span>VR Lenses</span>
          </button>

          <button
            type="button"
            onClick={() => setGuidanceEnabled(!guidanceEnabled)}
            className={`sm-btn flex h-9 items-center px-2.5 text-xs font-bold border border-ink ${
              guidanceEnabled ? 'bg-signal text-ink' : 'bg-concrete/95 text-ink'
            }`}
          >
            Guide {guidanceEnabled ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={onToggleGyro}
            aria-label="Toggle gyroscope"
            title={
              !isSecure
                ? 'Gyroscope (requires HTTPS on phones — click to enable/check)'
                : gyroEnabled
                  ? 'Turn off handheld gyro'
                  : 'Turn on handheld gyro'
            }
            className={`sm-btn flex h-9 items-center gap-1 border border-ink px-2 text-xs font-bold ${
              gyroEnabled ? 'bg-signal text-ink' : 'bg-concrete/95 text-ink'
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            {gyroEnabled && <span className="hidden sm:inline">Gyro</span>}
          </button>

          {gyroEnabled && (
            <button
              type="button"
              onClick={onRecenter}
              aria-label="Recenter view"
              title="Recenter forward view toward doors"
              className="sm-btn flex h-9 w-9 items-center justify-center border border-ink bg-concrete/95 text-ink"
            >
              <Crosshair className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => restartNow()}
            aria-label="New run"
            title="Start fresh randomized run"
            className="sm-btn flex h-9 w-9 items-center justify-center border border-ink bg-concrete/95 text-ink"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onExitToMenu}
            aria-label="Back to menu"
            title="Back to VR / Handheld menu"
            className="sm-btn flex h-9 w-9 items-center justify-center border border-ink bg-concrete/95 text-ink"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Bottom Row: Virtual Thumbstick + Single Contextual Action */}
      {phase !== 'debrief' && (
        <div className="flex items-end justify-between gap-3">
          <div
            ref={padRef}
            onPointerDown={(e) => {
              notePlayerActivity('action');
              (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
              handleStickMove(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (e.buttons > 0 || e.pressure > 0) handleStickMove(e.clientX, e.clientY);
            }}
            onPointerUp={resetStick}
            onPointerCancel={resetStick}
            className="pointer-events-auto relative h-24 w-24 touch-none rounded-full border border-ink bg-concrete/80"
          >
            <div
              className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-ink bg-signal"
              style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }}
            />
            <span className="pointer-events-none absolute inset-x-0 bottom-1.5 text-center font-mono text-[9px] font-bold text-ink/55">
              MOVE
            </span>
          </div>

          <div className="pointer-events-auto flex flex-col items-end gap-1.5">
            {view.actionable ? (
              <button
                type="button"
                onClick={() => performNextAction()}
                className="sm-btn sm-action flex min-h-[48px] items-center gap-2.5 px-5 py-3 text-sm font-bold text-ink"
              >
                <span>{view.title}</span>
                {countdownSec !== null && (
                  <span className="border-l border-ink/25 pl-2 font-mono text-[11px] text-ink/75 tabular-nums">
                    {countdownSec}s
                  </span>
                )}
              </button>
            ) : (
              <div className="sm-surface-dark flex items-center gap-2 px-3.5 py-2 text-xs font-bold">
                <span className="h-2 w-2 shrink-0 bg-signal" aria-hidden />
                <div className="flex flex-col">
                  <span>{view.title}</span>
                  {view.detail && (
                    <span className="font-normal text-concrete/70">{view.detail}</span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
