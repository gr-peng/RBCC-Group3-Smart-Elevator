import React, { useState } from 'react';
import {
  Check,
  Edit3,
  Eye,
  Pause,
  Play,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import type { AdminCommandAction, FleetDeviceRecord } from '../types/fleet';
import { CabinRadarCanvas } from './CabinRadarCanvas';

interface DeviceCardProps {
  record: FleetDeviceRecord;
  selected: boolean;
  defaultView: 'pov' | 'radar';
  onSelect: () => void;
  onInspect3D: () => void;
  onSendCommand: (action: AdminCommandAction) => void;
}

export const DeviceCard: React.FC<DeviceCardProps> = ({
  record,
  selected,
  defaultView,
  onSelect,
  onInspect3D,
  onSendCommand,
}) => {
  const { telemetry, preview } = record;
  const [viewMode, setViewMode] = useState<'pov' | 'radar' | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(telemetry.deviceName);

  const activeView = viewMode ?? defaultView;
  const hasPovImg = Boolean(preview?.imageDataUrl);

  const commitRename = () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== telemetry.deviceName) {
      onSendCommand({ kind: 'rename_device', deviceName: trimmed });
    }
    setEditingName(false);
  };

  const modeBadge =
    telemetry.mode === 'mobile-vr-stereo' || telemetry.mode === 'mobile-webxr'
      ? 'VR'
      : telemetry.mode === 'mobile-touch'
        ? 'PHONE'
        : telemetry.mode === 'sim-bot'
          ? 'SIM'
          : 'DESK';

  return (
    <div
      onClick={onSelect}
      className={`cursor-pointer border-2 bg-white transition-colors ${
        selected ? 'border-ink shadow-[4px_4px_0px_#000]' : 'border-ink/60 hover:border-ink'
      }`}
    >
      {/* Top Identity Row */}
      <div className="flex items-center justify-between gap-2 border-b border-ink bg-concrete px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`px-1.5 py-0.5 font-mono text-[10px] font-bold ${
              modeBadge === 'VR'
                ? 'bg-signal text-ink'
                : modeBadge === 'SIM'
                  ? 'bg-slatefloor/15 text-ink'
                  : 'bg-slatefloor text-signal'
            }`}
          >
            {modeBadge}
          </span>

          {editingName ? (
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && commitRename()}
                className="w-28 border border-ink bg-white px-1 py-0.5 text-xs font-bold"
                autoFocus
              />
              <button onClick={commitRename} className="border border-ink bg-signal p-0.5">
                <Check className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setDraftName(telemetry.deviceName);
                setEditingName(true);
              }}
              className="group flex min-w-0 items-center gap-1 truncate text-xs font-bold"
              title="Click to rename device"
            >
              <span className="truncate">{telemetry.deviceName}</span>
              <Edit3 className="h-3 w-3 shrink-0 opacity-40 group-hover:opacity-100" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[10px]">
          <span className="font-bold">F{String(telemetry.currentFloor).padStart(2, '0')}↓</span>
          <span className="text-ink/60">{telemetry.fps}fps</span>
        </div>
      </div>

      {/* Live Viewport Preview ("What They're Seeing") OR 2D Cabin Radar */}
      <div className="relative bg-slatefloor">
        {activeView === 'pov' && hasPovImg ? (
          <img
            src={preview!.imageDataUrl}
            alt={`${telemetry.deviceName} live POV`}
            className="block h-[170px] w-full object-cover"
          />
        ) : (
          <CabinRadarCanvas telemetry={telemetry} />
        )}

        {/* Top-Right View Mode Pill */}
        <div
          className="absolute right-1.5 top-1.5 flex border border-black bg-slatefloor/90 font-mono text-[9px] font-bold"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => setViewMode('pov')}
            className={`px-1.5 py-0.5 ${
              activeView === 'pov' ? 'bg-signal text-ink' : 'text-concrete/80'
            }`}
            title={hasPovImg ? 'Live Screen POV Stream' : 'POV stream active for real browser clients (click Inspect 3D POV for simulated bots!)'}
          >
            POV
          </button>
          <button
            onClick={() => setViewMode('radar')}
            className={`px-1.5 py-0.5 ${
              activeView === 'radar' ? 'bg-signal text-ink' : 'text-concrete/80'
            }`}
          >
            RADAR
          </button>
        </div>

        {/* Bottom-Left Status Overlay */}
        <div className="pointer-events-none absolute bottom-1.5 left-1.5 flex items-center gap-1 font-mono text-[9px] font-bold">
          <span
            className={`px-1.5 py-0.5 ${
              telemetry.lobbyStatus === 'FULL'
                ? 'bg-red-600 text-white'
                : telemetry.lobbyStatus === 'SHIFTING' || telemetry.lobbyStatus === 'EXITING'
                  ? 'bg-signal text-ink'
                  : 'bg-slatefloor/90 text-concrete'
            }`}
          >
            {telemetry.lobbyStatus}
            {telemetry.preArrivalSec > 0 ? ` ${telemetry.preArrivalSec}s` : ''}
          </span>
          <span className="bg-slatefloor/85 px-1.5 py-0.5 text-concrete">
            {telemetry.phase.replace(/_/g, ' ').toUpperCase()}
          </span>
        </div>

        {/* Paused Scrim */}
        {telemetry.paused && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/55 font-mono text-xs font-bold text-signal">
            PAUSED
          </div>
        )}
      </div>

      {/* Telemetry Summary Strip */}
      <div className="flex items-center justify-between border-t border-ink/20 px-2.5 py-1.5 text-[11px]">
        <div className="min-w-0 truncate">
          <span className="font-bold uppercase">{telemetry.liftType}</span> ·{' '}
          <span className="text-ink/75">{telemetry.playerPersona.replace('_', '+')}</span>
          <div className="truncate font-mono text-[10px] text-ink/60">{telemetry.scenarioName}</div>
        </div>
        <div className="ml-2 shrink-0 text-right font-mono">
          <div className="text-xs font-bold">SC {telemetry.spaceScore}</div>
          <div className="text-[10px] text-ink/60">
            {Math.round(telemetry.complianceRate * 100)}% cmp
          </div>
        </div>
      </div>

      {/* Quick Action Bar */}
      <div
        className="grid grid-cols-4 border-t border-ink bg-concrete text-[10px] font-bold"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onInspect3D}
          className="flex items-center justify-center gap-1 bg-signal py-1.5 text-ink hover:brightness-95"
          title="Open 60 FPS Live 3D Spectator Mirror"
        >
          <Eye className="h-3 w-3" />
          3D POV
        </button>
        <button
          onClick={() => onSendCommand({ kind: 'set_guidance', enabled: !telemetry.guidanceEnabled })}
          className={`border-l border-ink py-1.5 ${
            telemetry.guidanceEnabled ? 'bg-slatefloor text-signal' : 'bg-white text-ink'
          }`}
        >
          G:{telemetry.guidanceEnabled ? 'ON' : 'OFF'}
        </button>
        <button
          onClick={() => onSendCommand({ kind: 'pause', paused: !telemetry.paused })}
          className="flex items-center justify-center border-l border-ink bg-white py-1.5 hover:bg-black/5"
          title="Pause or Resume player"
        >
          {telemetry.paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
        </button>
        <button
          onClick={() => onSendCommand({ kind: 'new_run' })}
          className="flex items-center justify-center gap-1 border-l border-ink bg-white py-1.5 hover:bg-black/5"
          title="Force New Run on this device"
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
      </div>
    </div>
  );
};
