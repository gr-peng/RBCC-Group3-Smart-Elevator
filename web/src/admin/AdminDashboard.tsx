import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Bot,
  Download,
  Lock,
  QrCode,
  Radio,
  Shield,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import { LocalRelayAdapter } from '../services/sync/localRelayAdapter';
import { useFleetStore } from '../store/useFleetStore';
import type { AdminCommandAction } from '../types/fleet';
import { DeviceCard } from './DeviceCard';
import { FleetControlsDrawer } from './FleetControlsDrawer';
import { SpectatorModal } from './SpectatorModal';
import { QrJoinModal } from './QrJoinModal';
import { FleetSimulator } from './FleetSimulator';

export const AdminDashboard: React.FC = () => {
  const relayRef = useRef<LocalRelayAdapter | null>(null);
  const simRef = useRef<FleetSimulator | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [milestoneFilter, setMilestoneFilter] = useState<'ALL' | 'S1' | 'S2.1' | 'S2.2' | 'S3'>('ALL');
  const [pinAttempt, setPinAttempt] = useState('');
  const [pinError, setPinError] = useState(false);

  const transport = useFleetStore((s) => s.transport);
  const devicesMap = useFleetStore((s) => s.devices);
  const selectedDeviceId = useFleetStore((s) => s.selectedDeviceId);
  const spectatingDeviceId = useFleetStore((s) => s.spectatingDeviceId);
  const globalCardView = useFleetStore((s) => s.globalCardView);
  const eventLogs = useFleetStore((s) => s.eventLogs);
  const pinLockEnabled = useFleetStore((s) => s.pinLockEnabled);
  const pinUnlocked = useFleetStore((s) => s.pinUnlocked);

  const setTransport = useFleetStore((s) => s.setTransport);
  const applySnapshot = useFleetStore((s) => s.applySnapshot);
  const upsertTelemetry = useFleetStore((s) => s.upsertTelemetry);
  const updatePreview = useFleetStore((s) => s.updatePreview);
  const removeDevice = useFleetStore((s) => s.removeDevice);
  const pruneStaleDevices = useFleetStore((s) => s.pruneStaleDevices);
  const setSelectedDeviceId = useFleetStore((s) => s.setSelectedDeviceId);
  const setSpectatingDeviceId = useFleetStore((s) => s.setSpectatingDeviceId);
  const setGlobalCardView = useFleetStore((s) => s.setGlobalCardView);
  const setPinLockEnabled = useFleetStore((s) => s.setPinLockEnabled);
  const unlockWithPin = useFleetStore((s) => s.unlockWithPin);
  const recordCommandLog = useFleetStore((s) => s.recordCommandLog);

  // Connect Admin Dashboard to Vite `/ws/relay` + BroadcastChannel + Simulated Fleet Tick
  useEffect(() => {
    const relay = new LocalRelayAdapter();
    const sim = new FleetSimulator();
    relayRef.current = relay;
    simRef.current = sim;

    relay.connect('admin', `admin-${Date.now()}`, {
      onTransportChange: setTransport,
      onSnapshot: applySnapshot,
      onDeviceTelemetry: upsertTelemetry,
      onDevicePreview: updatePreview,
      onDeviceDisconnected: removeDevice,
    });

    const simTimer = window.setInterval(() => {
      const botFrames = sim.tick(0.25);
      for (const frame of botFrames) {
        upsertTelemetry(frame);
      }
      pruneStaleDevices(15000);
    }, 250);

    return () => {
      window.clearInterval(simTimer);
      relay.disconnect();
      relayRef.current = null;
      simRef.current = null;
    };
  }, [applySnapshot, pruneStaleDevices, removeDevice, setTransport, updatePreview, upsertTelemetry]);

  const deviceList = useMemo(
    () =>
      Object.values(devicesMap).sort((a, b) => a.telemetry.connectedAt - b.telemetry.connectedAt),
    [devicesMap],
  );

  const selectedRecord = selectedDeviceId ? devicesMap[selectedDeviceId] : deviceList[0] ?? null;
  const spectatingRecord = spectatingDeviceId ? devicesMap[spectatingDeviceId] : null;

  const dispatchCommand = (targetDeviceId: string, action: AdminCommandAction) => {
    // Route to both real connected relay clients AND local simulated fleet bots
    relayRef.current?.sendAdminCommand(targetDeviceId, action);
    simRef.current?.applyCommand(targetDeviceId, action);
    recordCommandLog(targetDeviceId, action);
  };

  const spawnDemoFleet = () => {
    const frames = simRef.current?.spawnDemoFleet() ?? [];
    for (const f of frames) upsertTelemetry(f);
  };

  const spawnSingleSim = () => {
    const frame = simRef.current?.spawnSingleBot();
    if (frame) upsertTelemetry(frame);
  };

  const clearSimBots = () => {
    const ids = simRef.current?.clearAllBots() ?? [];
    for (const id of ids) removeDevice(id);
  };

  const exportFleetJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      activeDevices: deviceList.map((d) => d.telemetry),
      eventLogs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `space-matters-fleet-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // KPI Aggregates
  const vrCount = deviceList.filter(
    (d) => d.telemetry.mode === 'mobile-vr-stereo' || d.telemetry.mode === 'mobile-webxr',
  ).length;
  const avgScore =
    deviceList.length > 0
      ? Math.round(
          deviceList.reduce((acc, d) => acc + d.telemetry.spaceScore, 0) / deviceList.length,
        )
      : 0;
  const avgClearance =
    deviceList.length > 0
      ? Math.round(
          deviceList.reduce((acc, d) => acc + d.telemetry.metrics.doorway_clearance_cm, 0) /
            deviceList.length,
        )
      : 0;
  const guidedCount = deviceList.filter((d) => d.telemetry.guidanceEnabled).length;
  const avgOccupancy =
    deviceList.length > 0
      ? Math.round(
          deviceList.reduce((acc, d) => acc + d.telemetry.metrics.occupancy_pct, 0) /
            deviceList.length,
        )
      : 0;
  const totalSkippedStops = deviceList.reduce((acc, d) => acc + (d.telemetry.skippedStops ?? 0), 0);
  const totalTimeSavedSec = deviceList.reduce((acc, d) => acc + (d.telemetry.timeSavedSec ?? 0), 0);
  const filteredDevices =
    milestoneFilter === 'ALL'
      ? deviceList
      : deviceList.filter((d) => d.telemetry.milestoneTag === milestoneFilter);
  const hasSimBots = deviceList.some((d) => d.telemetry.isSimulated);

  // Optional Demo Day PIN Gate
  if (pinLockEnabled && !pinUnlocked) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slatefloor p-4">
        <div className="swiss-panel w-full max-w-sm p-6">
          <div className="flex items-center gap-2 font-mono text-xs font-bold">
            <Lock className="h-4 w-4" />
            BACKDOOR OPERATOR ACCESS
          </div>
          <h1 className="mt-1 text-xl font-bold">Enter Operator PIN</h1>
          <p className="mt-1 text-xs text-ink/70">Default Demo Day PIN: 2026</p>
          <input
            type="password"
            value={pinAttempt}
            onChange={(e) => {
              setPinAttempt(e.target.value);
              setPinError(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !unlockWithPin(pinAttempt)) setPinError(true);
            }}
            className="mt-3 w-full border-2 border-ink bg-white px-3 py-2 font-mono text-lg tracking-widest"
            placeholder="••••"
            autoFocus
          />
          {pinError && <div className="mt-1.5 text-xs font-bold text-red-700">Incorrect PIN.</div>}
          <div className="mt-4 flex justify-between gap-2">
            <Link to="/" className="swiss-btn bg-white px-3 py-2 text-xs font-bold">
              Back to Game
            </Link>
            <button
              onClick={() => {
                if (!unlockWithPin(pinAttempt)) setPinError(true);
              }}
              className="swiss-btn flex-1 bg-signal py-2 text-xs font-bold"
            >
              Unlock Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-concrete text-ink">
      {/* TOP OPERATOR HEADER */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink bg-slatefloor px-4 py-2.5 text-concrete">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="flex items-center gap-1 border border-concrete/30 px-2 py-1 text-xs font-bold hover:border-signal hover:text-signal"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Game
          </Link>
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-signal" />
            <span className="text-sm font-bold tracking-tight">
              SPACE MATTERS · BACKDOOR OPERATOR DASHBOARD
            </span>
          </div>
          <span className="flex items-center gap-1.5 border border-signal/50 bg-black/40 px-2 py-0.5 font-mono text-[10px] text-signal">
            <Radio className="h-3 w-3" />
            {transport === 'ws_relay'
              ? 'WS RELAY (/ws/relay)'
              : transport === 'broadcast_channel'
                ? 'LOCAL MULTI-TAB SYNC'
                : 'OFFLINE'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <button
            onClick={spawnSingleSim}
            className="swiss-btn flex items-center gap-1 bg-white px-2.5 py-1 text-ink"
          >
            <Bot className="h-3.5 w-3.5" />
            + Sim Player
          </button>
          <button
            onClick={spawnDemoFleet}
            className="swiss-btn flex items-center gap-1 bg-signal px-2.5 py-1 text-ink"
          >
            <Users className="h-3.5 w-3.5" />
            Launch 4-Device Demo Fleet
          </button>
          {hasSimBots && (
            <button
              onClick={clearSimBots}
              className="swiss-btn flex items-center gap-1 bg-white px-2 py-1 text-red-700"
              title="Remove simulated fleet players"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            onClick={() => setShowQr(true)}
            className="swiss-btn flex items-center gap-1 bg-white px-2.5 py-1 text-ink"
          >
            <QrCode className="h-3.5 w-3.5" />
            Join QR
          </button>
          <button
            onClick={exportFleetJson}
            className="swiss-btn flex items-center gap-1 bg-white px-2.5 py-1 text-ink"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            onClick={() => setPinLockEnabled(!pinLockEnabled)}
            className="border border-concrete/30 p-1.5 text-concrete/80 hover:border-signal hover:text-signal"
            title={pinLockEnabled ? 'Disable PIN Lock' : 'Enable Demo Day PIN Lock (2026)'}
          >
            {pinLockEnabled ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {/* FLEET KPI TELEMETRY BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink bg-white px-4 py-2 font-mono text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            DEVICES <strong className="ml-1 text-sm">{deviceList.length}</strong>
          </div>
          <div>
            VR <strong className="ml-1 text-sm">{vrCount}</strong>
          </div>
          <div>
            GUIDED <strong className="ml-1 text-sm">{guidedCount}/{deviceList.length}</strong>
          </div>
          <div>
            AVG OCC <strong className="ml-1 text-sm">{avgOccupancy}%</strong>
          </div>
          <div>
            AVG LANE <strong className="ml-1 text-sm">{avgClearance} cm</strong>
          </div>
          <div>
            SKIPS <strong className="ml-1 text-sm">{totalSkippedStops}</strong>
          </div>
          <div>
            SAVED <strong className="ml-1 text-sm text-emerald-700">~{totalTimeSavedSec}s</strong>
          </div>
          <div>
            SCORE <strong className="ml-1 bg-signal px-1.5 py-0.5 text-sm">{avgScore}</strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <div className="flex items-center border border-ink">
            {(['ALL', 'S1', 'S2.1', 'S2.2', 'S3'] as const).map((tag, idx) => (
              <button
                key={tag}
                onClick={() => setMilestoneFilter(tag)}
                className={`px-2 py-0.5 font-bold ${idx > 0 ? 'border-l border-ink' : ''} ${
                  milestoneFilter === tag ? 'bg-slatefloor text-signal' : 'bg-white text-ink hover:bg-black/5'
                }`}
              >
                {tag}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <span className="text-ink/60">VIEW:</span>
            <button
              onClick={() => setGlobalCardView('pov')}
              className={`border border-ink px-2 py-0.5 font-bold ${
                globalCardView === 'pov' ? 'bg-signal text-ink' : 'bg-white'
              }`}
            >
              Screen POV
            </button>
            <button
              onClick={() => setGlobalCardView('radar')}
              className={`border border-ink px-2 py-0.5 font-bold ${
                globalCardView === 'radar' ? 'bg-signal text-ink' : 'bg-white'
              }`}
            >
              2D Radar
            </button>
          </div>
        </div>
      </div>

      {/* MAIN SPLIT: LIVE MULTI-DEVICE WALL + RIGHT FLEET ORCHESTRATOR DRAWER */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left/Center: Device Wall + Event Log */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4">
            {deviceList.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center border-2 border-dashed border-ink/40 bg-white/60 p-8 text-center">
                <Users className="h-10 w-10 text-ink/40" />
                <h2 className="mt-3 text-lg font-bold">No Active Player Devices Connected Yet</h2>
                <p className="mt-1 max-w-md text-xs text-ink/70">
                  Open <code>/</code> or <code>/vr</code> in another tab or scan the QR code on a
                  smartphone to see live gameplay here — or launch a 4-device simulated demo fleet
                  instantly to test multi-device monitoring & remote overrides.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    onClick={spawnDemoFleet}
                    className="swiss-btn bg-signal px-4 py-2 text-xs font-bold"
                  >
                    Launch 4-Device Demo Fleet
                  </button>
                  <button
                    onClick={() => setShowQr(true)}
                    className="swiss-btn bg-white px-4 py-2 text-xs font-bold"
                  >
                    Open Mobile VR Join QR
                  </button>
                  <a
                    href="/"
                    target="_blank"
                    rel="noreferrer"
                    className="swiss-btn bg-slatefloor px-4 py-2 text-xs font-bold text-signal"
                  >
                    Open Player Tab (/)
                  </a>
                </div>
              </div>
            ) : filteredDevices.length === 0 ? (
              <div className="flex h-48 flex-col items-center justify-center border border-dashed border-ink/40 bg-white/70 p-6 text-center text-xs">
                <div className="font-bold">No connected devices match Milestone {milestoneFilter}</div>
                <button
                  onClick={() => setMilestoneFilter('ALL')}
                  className="swiss-btn mt-2 bg-signal px-3 py-1 font-bold"
                >
                  Show All Devices ({deviceList.length})
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {filteredDevices.map((rec) => (
                  <DeviceCard
                    key={rec.telemetry.deviceId}
                    record={rec}
                    selected={selectedRecord?.telemetry.deviceId === rec.telemetry.deviceId}
                    defaultView={globalCardView}
                    onSelect={() => setSelectedDeviceId(rec.telemetry.deviceId)}
                    onInspect3D={() => setSpectatingDeviceId(rec.telemetry.deviceId)}
                    onSendCommand={(action) => dispatchCommand(rec.telemetry.deviceId, action)}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Bottom Chronological Fleet Event Log */}
          <div className="h-32 shrink-0 overflow-y-auto border-t-2 border-ink bg-slatefloor px-4 py-2 font-mono text-[11px] text-concrete">
            <div className="mb-1 flex items-center justify-between text-[10px] text-signal">
              <span>LIVE FLEET TELEMETRY LOG ({eventLogs.length})</span>
              <span>REAL-TIME MULTI-DEVICE AUDIT STREAM</span>
            </div>
            {eventLogs.length === 0 ? (
              <div className="text-concrete/50">Waiting for device joins, hall calls, or operator commands...</div>
            ) : (
              <div className="space-y-0.5">
                {eventLogs.slice(0, 30).map((log) => (
                  <div key={log.id} className="flex gap-2">
                    <span className="shrink-0 text-concrete/45">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                    <span className="shrink-0 font-bold text-signal">[{log.deviceName}]</span>
                    {log.category === 'milestone' && (
                      <span className="shrink-0 bg-emerald-500/20 px-1 text-[10px] font-bold text-emerald-300">
                        MILESTONE
                      </span>
                    )}
                    <span className="truncate text-concrete/90">{log.summary}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Fleet Management Drawer */}
        <aside className="w-80 shrink-0">
          <FleetControlsDrawer
            selectedDevice={selectedRecord?.telemetry ?? null}
            totalDevices={deviceList.length}
            onDispatchCommand={dispatchCommand}
          />
        </aside>
      </div>

      {/* Modals */}
      {spectatingRecord && (
        <SpectatorModal
          telemetry={spectatingRecord.telemetry}
          onClose={() => setSpectatingDeviceId(null)}
          onSendCommand={(action) =>
            dispatchCommand(spectatingRecord.telemetry.deviceId, action)
          }
        />
      )}

      {showQr && <QrJoinModal onClose={() => setShowQr(false)} />}
    </div>
  );
};
