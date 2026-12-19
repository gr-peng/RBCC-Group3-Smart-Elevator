import React, { useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Camera, Compass, Eye, RotateCcw, Send, X } from 'lucide-react';
import { getLiftSpec, LIFT_CLASS_LIST, type LiftClassId } from '../engine/liftSpecs';
import type { AdminCommandAction, CameraMode, DeviceTelemetry, QwenDetectionTelemetry } from '../types/fleet';
import { SpectatorWorld } from '../scene/SpectatorWorld';
import { BoundingBoxPreview } from './QwenVisionPanel';

interface SpectatorModalProps {
  telemetry: DeviceTelemetry;
  fallbackDetection?: QwenDetectionTelemetry | null;
  onClose: () => void;
  onSendCommand: (action: AdminCommandAction) => void;
}

/**
 * Full-Size 60 FPS Synchronized 3D Live POV Spectator Modal.
 * Renders the selected player's exact 3D scene locally from their live coordinates,
 * head yaw/pitch, eye height, doors, NPCs, and floor rings — zero heavy video streaming!
 */
export const SpectatorModal: React.FC<SpectatorModalProps> = ({
  telemetry,
  fallbackDetection = null,
  onClose,
  onSendCommand,
}) => {
  const activeDetection = telemetry.qwenDetection ?? fallbackDetection;
  const [viewMode, setViewMode] = useState<CameraMode>(() =>
    telemetry.scenarioId === 'skip_empty_lobby' || telemetry.scenarioId === 'truly_full_wait_next'
      ? 'cutaway'
      : 'first_person',
  );
  const [toastText, setToastText] = useState('');
  const spec = getLiftSpec(telemetry.liftType);

  const sendHint = () => {
    const trimmed = toastText.trim();
    if (!trimmed) return;
    onSendCommand({ kind: 'send_toast', message: trimmed });
    setToastText('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="swiss-panel flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink bg-slatefloor px-4 py-3 text-concrete">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 bg-signal px-2 py-0.5 font-mono text-xs font-bold text-ink">
              <Eye className="h-3.5 w-3.5" />
              LIVE 3D MIRROR
            </span>
            <div>
              <div className="text-sm font-bold">{telemetry.deviceName}</div>
              <div className="font-mono text-[11px] text-concrete/70">
                F{String(telemetry.currentFloor).padStart(2, '0')} ↓ · {spec.shortLabel} ·{' '}
                {telemetry.playerPersona.replace('_', '+')} ({telemetry.playerEyeHeightM}m eye) ·{' '}
                {telemetry.scenarioName}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Mirror Camera Switcher */}
            <div className="flex border border-concrete/30 bg-black/40 p-0.5 text-xs font-bold">
              {(
                [
                  { id: 'first_person' as CameraMode, label: 'Exact Player POV' },
                  { id: 'cutaway' as CameraMode, label: '3/4 Cutaway' },
                  { id: 'overhead_tof' as CameraMode, label: 'Overhead ToF' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  onClick={() => setViewMode(c.id)}
                  className={`flex items-center gap-1 px-2.5 py-1 ${
                    viewMode === c.id ? 'bg-signal text-ink' : 'text-concrete/80 hover:text-white'
                  }`}
                >
                  {c.id === 'first_person' ? (
                    <Compass className="h-3.5 w-3.5" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                  {c.label}
                </button>
              ))}
            </div>

            <button
              onClick={onClose}
              className="border border-concrete/40 p-1.5 text-concrete hover:bg-signal hover:text-ink"
              aria-label="Close spectator"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 60 FPS Live 3D Canvas */}
        <div className="relative flex-1 bg-slatefloor">
          <Canvas
            dpr={[1, 1.25]}
            gl={{
              antialias: true,
              preserveDrawingBuffer: false,
              powerPreference: 'high-performance',
              stencil: false,
            }}
            camera={{
              fov: 68,
              near: 0.08,
              far: 55,
              position:
                viewMode === 'cutaway'
                  ? [-2.6, 2.8, 2.8]
                  : viewMode === 'overhead_tof'
                    ? [0, 4.2, 0.01]
                    : [0, telemetry.playerEyeHeightM, 1.5],
            }}
          >
            <SpectatorWorld telemetry={telemetry} viewMode={viewMode} />
          </Canvas>

          {/* Live HUD Metrics Overlay inside Spectator */}
          <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-2 font-mono text-xs">
            {telemetry.milestoneTag && (
              <div className="border border-black bg-signal px-2.5 py-1 font-bold text-ink">
                {telemetry.milestoneTag}
              </div>
            )}
            <div
              className={`border border-black px-2.5 py-1 font-bold ${
                telemetry.backendStatus === 'live_sim'
                  ? 'bg-emerald-950/90 text-emerald-300'
                  : 'bg-slatefloor/90 text-concrete/80'
              }`}
            >
              {telemetry.backendStatus === 'live_sim' ? 'FASTAPI' : 'LOCAL'}
              {typeof telemetry.solverLatencyMs === 'number' && telemetry.solverLatencyMs > 0
                ? ` · ${telemetry.solverLatencyMs.toFixed(1)}ms`
                : ''}
            </div>
            <div className="border border-black bg-slatefloor/90 px-2.5 py-1 text-signal">
              STATUS: <strong>{telemetry.lobbyStatus}</strong>
            </div>
            <div className="border border-black bg-slatefloor/90 px-2.5 py-1 text-concrete">
              OCC: <strong>{telemetry.metrics.occupancy_pct}%</strong>
            </div>
            <div className="border border-black bg-slatefloor/90 px-2.5 py-1 text-concrete">
              LANE: <strong>{telemetry.metrics.doorway_clearance_cm}cm</strong>
            </div>
            <div className="border border-black bg-slatefloor/90 px-2.5 py-1 text-concrete">
              SPACING: <strong>{telemetry.metrics.avg_spacing_cm}cm</strong>
            </div>
            {(telemetry.skippedStops ?? 0) > 0 && (
              <div className="border border-black bg-emerald-950/90 px-2.5 py-1 text-emerald-300">
                SKIPPED: <strong>{telemetry.skippedStops} (+{telemetry.timeSavedSec ?? 0}s)</strong>
              </div>
            )}
            {telemetry.externalLobbyState && telemetry.externalLobbyState !== 'idle' && (
              <div className="border border-black bg-slatefloor/90 px-2.5 py-1 text-amber-300">
                EXT CAM: <strong>{telemetry.externalLobbyState.toUpperCase()}</strong>
              </div>
            )}
            <div className="border border-black bg-slatefloor/90 px-2.5 py-1 text-signal">
              SCORE: <strong>{telemetry.spaceScore}</strong>
            </div>
          </div>

          {/* Compact Qwen3-VL Bounding Box Mini-Overlay inside Spectator */}
          {activeDetection && (
            <div className="pointer-events-none absolute bottom-4 right-4 z-10 border-2 border-ink bg-slatefloor/95 p-1.5 shadow-[4px_4px_0_#000]">
              <div className="mb-1 flex items-center justify-between gap-2 font-mono text-[9px] font-bold text-emerald-300">
                <span>{activeDetection.provider === 'qwen' ? 'QWEN3-VL BBOX' : 'FALLBACK BOX'}</span>
                {activeDetection.latency_ms ? <span>{activeDetection.latency_ms}ms</span> : null}
              </div>
              <BoundingBoxPreview detection={activeDetection} size="sm" />
            </div>
          )}

          {/* Live AI / JEV / External Camera Decision Card inside Spectator */}
          {telemetry.activeBypassEvent && (
            <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4">
              <div className="border-2 border-signal bg-slatefloor/95 px-4 py-2 text-center font-mono text-xs text-concrete shadow-[4px_4px_0_#000]">
                <div className="font-bold text-signal">{telemetry.activeBypassEvent.headline}</div>
                {telemetry.activeBypassEvent.jevDecision ? (
                  <div className="mt-0.5 text-[11px] text-concrete/85">
                    Occ {telemetry.activeBypassEvent.jevDecision.occupancyPct}% · Traffic{' '}
                    {telemetry.activeBypassEvent.jevDecision.trafficLevel.toUpperCase()} · Space{' '}
                    {telemetry.activeBypassEvent.jevDecision.usableSpaceCm}cm · Delay{' '}
                    {telemetry.activeBypassEvent.jevDecision.onboardDelayCostSec}s (
                    {telemetry.activeBypassEvent.jevDecision.onboardRiderCount} pax) · JEV{' '}
                    {telemetry.activeBypassEvent.jevDecision.jevScore >= 0 ? '+' : ''}
                    {telemetry.activeBypassEvent.jevDecision.jevScore} →{' '}
                    {telemetry.activeBypassEvent.jevDecision.recommendation.toUpperCase()}
                  </div>
                ) : (
                  <div className="mt-0.5 text-[11px] text-concrete/80">
                    {telemetry.activeBypassEvent.detail}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Instant Live Operator Controls Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-ink bg-concrete px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() =>
                onSendCommand({ kind: 'set_guidance', enabled: !telemetry.guidanceEnabled })
              }
              disabled={Boolean(telemetry.isBackendDirect)}
              className={`swiss-btn px-2.5 py-1 font-bold disabled:opacity-40 ${
                telemetry.guidanceEnabled ? 'bg-signal text-ink' : 'bg-white text-ink'
              }`}
            >
              Guidance: {telemetry.guidanceEnabled ? 'ON' : 'OFF'}
            </button>

            <select
              value={telemetry.liftType}
              disabled={Boolean(telemetry.isBackendDirect)}
              onChange={(e) =>
                onSendCommand({ kind: 'set_lift_class', liftType: e.target.value as LiftClassId })
              }
              className="border border-ink bg-white px-2 py-1 font-bold disabled:opacity-40"
            >
              {LIFT_CLASS_LIST.map((l) => (
                <option key={l.id} value={l.id}>
                  Lift: {l.shortLabel}
                </option>
              ))}
            </select>

            <button
              onClick={() => onSendCommand({ kind: 'inject_event', eventType: 'wheelchair_pickup' })}
              disabled={telemetry.backendStatus === 'live_sim' || Boolean(telemetry.isBackendDirect)}
              title={
                telemetry.backendStatus === 'live_sim'
                  ? 'Mid-ride obstacle injection is only supported in local simulation mode'
                  : 'Inject Wheelchair Pickup'
              }
              className="swiss-btn bg-white px-2.5 py-1 font-bold hover:bg-signal disabled:cursor-not-allowed disabled:opacity-35"
            >
              + Wheelchair
            </button>
            <button
              onClick={() => onSendCommand({ kind: 'inject_event', eventType: 'stroller_pickup' })}
              disabled={telemetry.backendStatus === 'live_sim' || Boolean(telemetry.isBackendDirect)}
              title={
                telemetry.backendStatus === 'live_sim'
                  ? 'Mid-ride obstacle injection is only supported in local simulation mode'
                  : 'Inject Baby Stroller Pickup'
              }
              className="swiss-btn bg-white px-2.5 py-1 font-bold hover:bg-signal disabled:cursor-not-allowed disabled:opacity-35"
            >
              + Stroller
            </button>
            <button
              onClick={() => onSendCommand({ kind: 'inject_event', eventType: 'trapped_exit' })}
              disabled={telemetry.backendStatus === 'live_sim' || Boolean(telemetry.isBackendDirect)}
              title={
                telemetry.backendStatus === 'live_sim'
                  ? 'Mid-ride obstacle injection is only supported in local simulation mode'
                  : 'Inject Back-Row Exit'
              }
              className="swiss-btn bg-white px-2.5 py-1 font-bold hover:bg-signal disabled:cursor-not-allowed disabled:opacity-35"
            >
              + Back-Row Exit
            </button>
            <button
              onClick={() => onSendCommand({ kind: 'new_run' })}
              disabled={Boolean(telemetry.isBackendDirect)}
              className="swiss-btn flex items-center gap-1 bg-white px-2.5 py-1 font-bold disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={toastText}
              onChange={(e) => setToastText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendHint()}
              placeholder="Send live hint to player HUD..."
              className="w-52 border border-ink bg-white px-2 py-1 text-xs"
            />
            <button
              onClick={sendHint}
              className="swiss-btn flex items-center gap-1 bg-slatefloor px-2.5 py-1 font-bold text-signal"
            >
              <Send className="h-3 w-3" />
              Send
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
