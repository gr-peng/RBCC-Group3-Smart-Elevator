import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Crosshair,
  Maximize2,
  QrCode,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import { LocalRelayAdapter } from '../services/sync/localRelayAdapter';
import {
  backendSessionToTelemetry,
  fetchBackendStatus,
  type BackendHealthSnapshot,
} from '../services/backend/adminBackendMonitor';
import { isHostedLive } from '../services/backend/notebook';
import { SCENARIO_CATALOG } from '../engine/scenarioGenerator';
import { useFleetStore } from '../store/useFleetStore';
import type { ScenarioId } from '../types/contract';
import type { AdminCommandAction, FleetDeviceRecord } from '../types/fleet';
import { DeviceCard } from './DeviceCard';
import { SpectatorModal } from './SpectatorModal';
import { QRCodeSVG } from 'qrcode.react';
import { QrJoinModal } from './QrJoinModal';
import { FleetSimulator } from './FleetSimulator';
import { QwenVisionPanel } from './QwenVisionPanel';
import { JudgeSwapBar } from './JudgeSwapBar';
import { PhoneMirror } from '../pages/PhoneMirror';

const QUICK_SCENARIOS: { id: ScenarioId; label: string }[] = [
  { id: 'vienna_door_hog', label: 'S1 · Space Reallocation' },
  { id: 'step_out_back', label: 'Step Out, Step Back' },
  { id: 'fragile_delivery', label: 'The Fragile Delivery' },
  { id: 's1_no_intervention', label: 'S1 · Clear Standby' },
];

export const AdminDashboard: React.FC = () => {
  const relayRef = useRef<LocalRelayAdapter | null>(null);
  const simRef = useRef<FleetSimulator | null>(null);
  const unmatchedBackendSinceRef = useRef<Map<string, number>>(new Map());
  const [showQr, setShowQr] = useState(false);
  const [phoneLink, setPhoneLink] = useState<string>();
  const [adminQr, setAdminQr] = useState(() => new URLSearchParams(location.search).get('lan') === '1');
  const [copyStatus, setCopyStatus] = useState('Copy admin link');
  const adminLink = phoneLink && phoneLink + '#admin';
  useEffect(() => {
    if (!['localhost', '127.0.0.1'].includes(location.hostname)) return;
    fetch('/connect-info').then(r => r.ok ? r.json() : null)
      .then(info => setPhoneLink(info?.secure)).catch(() => {});
  }, []);
  const [backendHealth, setBackendHealth] = useState<BackendHealthSnapshot>({
    online: false,
    sessionCount: 0,
    sessions: [],
    detections: [],
    cabinScans: [],
    checkedAt: 0,
  });

  const devicesMap = useFleetStore((s) => s.devices);
  const selectedDeviceId = useFleetStore((s) => s.selectedDeviceId);
  const spectatingDeviceId = useFleetStore((s) => s.spectatingDeviceId);
  const globalCardView = useFleetStore((s) => s.globalCardView);

  const setTransport = useFleetStore((s) => s.setTransport);
  const applySnapshot = useFleetStore((s) => s.applySnapshot);
  const upsertTelemetry = useFleetStore((s) => s.upsertTelemetry);
  const updatePreview = useFleetStore((s) => s.updatePreview);
  const removeDevice = useFleetStore((s) => s.removeDevice);
  const pruneStaleDevices = useFleetStore((s) => s.pruneStaleDevices);
  const setSelectedDeviceId = useFleetStore((s) => s.setSelectedDeviceId);
  const setSpectatingDeviceId = useFleetStore((s) => s.setSpectatingDeviceId);
  const setGlobalCardView = useFleetStore((s) => s.setGlobalCardView);
  const recordCommandLog = useFleetStore((s) => s.recordCommandLog);

  const refreshBackendStatus = async () => {
    const snap = await fetchBackendStatus();
    setBackendHealth(snap);
  };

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

    // Poll FastAPI backend health & direct room sessions every 2.5s
    const abortCtrl = new AbortController();
    const pollBackend = async () => {
      const snap = await fetchBackendStatus(abortCtrl.signal);
      if (!abortCtrl.signal.aborted) setBackendHealth(snap);
    };
    void pollBackend();
    const backendTimer = window.setInterval(pollBackend, 2500);

    return () => {
      abortCtrl.abort();
      window.clearInterval(backendTimer);
      window.clearInterval(simTimer);
      relay.disconnect();
      relayRef.current = null;
      simRef.current = null;
    };
  }, [applySnapshot, pruneStaleDevices, removeDevice, setTransport, updatePreview, upsertTelemetry]);

  const directBackendRecords = useMemo<FleetDeviceRecord[]>(() => {
    const now = Date.now();
    const devices = Object.values(devicesMap);
    const anyRelayConnecting = devices.some((d) => d.telemetry.backendStatus === 'connecting');
    const relaySessionIds = new Set(
      devices
        .map((d) => d.telemetry.backendSessionId)
        .filter((id): id is string => Boolean(id)),
    );
    const activeIds = new Set(backendHealth.sessions.map((s) => s.session_id));
    for (const id of Array.from(unmatchedBackendSinceRef.current.keys())) {
      if (!activeIds.has(id) || relaySessionIds.has(id)) {
        unmatchedBackendSinceRef.current.delete(id);
      }
    }
    return backendHealth.sessions
      .filter((s) => {
        if (relaySessionIds.has(s.session_id)) return false;
        const firstSeen = unmatchedBackendSinceRef.current.get(s.session_id);
        if (firstSeen === undefined) {
          unmatchedBackendSinceRef.current.set(s.session_id, now);
          return false;
        }
        return !anyRelayConnecting && now - firstSeen >= 4000;
      })
      .map((s) => ({ telemetry: backendSessionToTelemetry(s), preview: null }));
  }, [backendHealth.sessions, devicesMap]);

  const deviceList = useMemo(
    () =>
      [...Object.values(devicesMap), ...directBackendRecords].sort(
        (a, b) =>
          a.telemetry.connectedAt - b.telemetry.connectedAt ||
          a.telemetry.deviceId.localeCompare(b.telemetry.deviceId),
      ),
    [devicesMap, directBackendRecords],
  );

  const headset = deviceList.find(d => d.telemetry.mode === 'mobile-vr-stereo' || d.telemetry.mode === 'mobile-webxr')?.telemetry.deviceId;
  useEffect(() => {
    if (headset) setShowQr(false);
  }, [headset]);
  // Keep selected device pinned so 2-user cards and cameras never bounce unpredictably
  useEffect(() => {
    if (deviceList.length && !deviceList.some(d => d.telemetry.deviceId === selectedDeviceId)) {
      setSelectedDeviceId(headset ?? deviceList[0].telemetry.deviceId);
    }
  }, [headset, deviceList, selectedDeviceId, setSelectedDeviceId]);

  const selectedRecord = selectedDeviceId
    ? deviceList.find((d) => d.telemetry.deviceId === selectedDeviceId) ?? deviceList[0] ?? null
    : deviceList[0] ?? null;
  const spectatingRecord = spectatingDeviceId
    ? deviceList.find((d) => d.telemetry.deviceId === spectatingDeviceId) ?? null
    : null;

  const dispatchCommand = (targetDeviceId: string, action: AdminCommandAction) => {
    // Route to both real connected relay clients AND local simulated fleet bots
    relayRef.current?.sendAdminCommand(targetDeviceId, action);
    simRef.current?.applyCommand(targetDeviceId, action);
    recordCommandLog(targetDeviceId, action);
  };

  const pushQuickScenario = (scenarioId: ScenarioId) => {
    if (!selectedRecord) return;
    const def = SCENARIO_CATALOG.find((s) => s.id === scenarioId);
    dispatchCommand(selectedRecord.telemetry.deviceId, {
      kind: 'force_scenario',
      scenarioId,
      liftType: def?.defaultLiftType ?? selectedRecord.telemetry.liftType,
      startFloor: 10,
      preferMission: true,
    });
  };

  const spawnDemoFleet = () => {
    const frames = simRef.current?.spawnDemoFleet() ?? [];
    for (const f of frames) upsertTelemetry(f);
  };

  const clearSimBots = () => {
    const ids = simRef.current?.clearAllBots() ?? [];
    for (const id of ids) removeDevice(id);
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
  const avgOccupancy =
    deviceList.length > 0
      ? Math.round(
          deviceList.reduce((acc, d) => acc + d.telemetry.metrics.occupancy_pct, 0) /
            deviceList.length,
        )
      : 0;
  const hasSimBots = deviceList.some((d) => d.telemetry.isSimulated);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-concrete text-ink">
      {/* TOP OPERATOR HEADER */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink bg-slatefloor px-4 py-2 text-concrete">
        <div className="flex items-center gap-2.5">
          <Link
            to="/"
            className="flex items-center gap-1 border border-concrete/30 px-2 py-1 text-xs font-bold hover:border-signal hover:text-signal"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Game
          </Link>
          <div className="flex items-center gap-1.5">
            <Shield className="h-4 w-4 text-signal" />
            <span className="text-sm font-bold tracking-tight">SPACE MATTERS · ADMIN</span>
          </div>
          <span
            className={`flex items-center gap-1.5 border px-2 py-0.5 font-mono text-[10px] font-bold ${
              backendHealth.online
                ? 'border-emerald-400/70 bg-emerald-950/70 text-emerald-300'
                : 'border-concrete/30 bg-black/30 text-concrete/60'
            }`}
            title={
              backendHealth.online
                ? `FastAPI (${backendHealth.inputMode ?? 'sim'} / ${backendHealth.npcPolicy ?? 'rules'}) · Qwen: ${backendHealth.qwenState ?? 'idle'}`
                : 'Start backend (python run_live.py) to enable FastAPI live sessions'
            }
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                backendHealth.online ? 'bg-emerald-400' : 'bg-concrete/40'
              }`}
            />
            {backendHealth.online
              ? `FASTAPI ONLINE (${backendHealth.sessionCount})`
              : 'LOCAL ONLY'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <a
            href={isHostedLive ? '/' : '/?backend=live&ai=1'}
            target="_blank"
            rel="noreferrer"
            className="swiss-btn flex items-center gap-1 bg-emerald-300 px-2.5 py-1 text-ink"
            title="Open a new player tab connected to FastAPI + Qwen3-VL"
          >
            Open Live Player
          </a>
          <button
            onClick={spawnDemoFleet}
            className="swiss-btn flex items-center gap-1 bg-signal px-2.5 py-1 text-ink"
          >
            <Users className="h-3.5 w-3.5" />
            Demo Fleet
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
          {adminLink && <button className="swiss-btn flex items-center gap-1 bg-signal px-2.5 py-1 text-ink"
            onClick={() => { setAdminQr(true); setCopyStatus('Copy admin link'); }}>
            <QrCode className="h-3.5 w-3.5" /> LAN Admin
          </button>}
        </div>
      </header>

      {/* SLIM KPI TELEMETRY BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink bg-white px-4 py-1.5 font-mono text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            DEVICES <strong className="ml-1 text-sm">{deviceList.length}</strong>
          </div>
          <div>
            VR <strong className="ml-1 text-sm">{vrCount}</strong>
          </div>
          <div>
            AVG OCC <strong className="ml-1 text-sm">{avgOccupancy}%</strong>
          </div>
          <div>
            AVG LANE <strong className="ml-1 text-sm">{avgClearance} cm</strong>
          </div>
          <div>
            SCORE <strong className="ml-1 bg-signal px-1.5 py-0.5 text-sm">{avgScore}</strong>
          </div>
        </div>

        <div className="flex items-center gap-1 text-[11px]">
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

      {/* 4-JUDGE 2-MIN + 2-MIN HEADSET SWAP & SCOREBOARD (Collapsed by default) */}
      <JudgeSwapBar devices={deviceList} selectedDeviceId={selectedDeviceId} onDispatchCommand={dispatchCommand} />

      {/* MAIN 2-COLUMN SPLIT: OVERHEAD CAMS + DEVICES (LEFT) | LARGE LIVE PLAYER VIEW (RIGHT) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_minmax(480px,48%)] lg:overflow-hidden">
        {/* Left Column: Overhead Vision Panel + Connected Device Cards */}
        <div className="flex min-h-0 flex-col lg:overflow-y-auto">
          <QwenVisionPanel
            backendHealth={backendHealth}
            autoScanOnVr={Boolean(phoneLink)}
            devices={deviceList.map((d) => d.telemetry)}
            selectedDevice={selectedRecord?.telemetry ?? null}
            onSelectDevice={setSelectedDeviceId}
            suspendWebGL={Boolean(spectatingRecord)}
            onScanComplete={() => void refreshBackendStatus()}
          />

          <div className="p-3">
            {deviceList.length === 0 ? (
              <div className="flex flex-col items-center justify-center border-2 border-dashed border-ink/40 bg-white/60 p-6 text-center">
                <Users className="h-8 w-8 text-ink/40" />
                <h2 className="mt-2 text-sm font-bold">No Active Players Connected</h2>
                <p className="mt-1 max-w-sm text-xs text-ink/70">
                  Open <code>/</code> or <code>/vr</code> on a device, scan the Join QR, or launch a
                  demo fleet.
                </p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <button
                    onClick={spawnDemoFleet}
                    className="swiss-btn bg-signal px-3 py-1.5 text-xs font-bold"
                  >
                    Launch Demo Fleet
                  </button>
                  <button
                    onClick={() => setShowQr(true)}
                    className="swiss-btn bg-white px-3 py-1.5 text-xs font-bold"
                  >
                    Join QR
                  </button>
                  <a
                    href={isHostedLive ? '/' : '/?backend=live&ai=1'}
                    target="_blank"
                    rel="noreferrer"
                    className="swiss-btn bg-emerald-300 px-3 py-1.5 text-xs font-bold text-ink"
                  >
                    Open Live Player
                  </a>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                {deviceList.map((rec) => (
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
        </div>

        {/* Right Column: Large Dedicated Live Player View */}
        <section className="flex min-h-[380px] flex-col overflow-hidden border-t-2 border-ink bg-slatefloor lg:min-h-0 lg:border-l-2 lg:border-t-0">
          {/* Slim top control bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-black/35 px-3 py-1.5 text-concrete">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="shrink-0 font-mono text-[10px] font-bold tracking-widest text-signal">
                PLAYER VIEW
              </span>
              {deviceList.length >= 2 && (
                <div className="flex flex-wrap items-center gap-1 font-mono text-[10px] font-bold">
                  {deviceList.map((rec) => {
                    const active = selectedRecord?.telemetry.deviceId === rec.telemetry.deviceId;
                    return (
                      <button
                        key={rec.telemetry.deviceId}
                        type="button"
                        onClick={() => setSelectedDeviceId(rec.telemetry.deviceId)}
                        className={`max-w-[140px] truncate border px-1.5 py-0.5 ${
                          active
                            ? 'border-signal bg-signal text-ink'
                            : 'border-white/25 bg-white/5 text-concrete/80 hover:border-signal hover:text-signal'
                        }`}
                      >
                        {rec.telemetry.deviceName}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {selectedRecord && (
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-bold">
                <select
                  aria-label="Switch scenario for selected player"
                  value={selectedRecord.telemetry.scenarioId}
                  disabled={Boolean(selectedRecord.telemetry.isBackendDirect)}
                  onChange={(e) => pushQuickScenario(e.target.value as ScenarioId)}
                  className="max-w-[190px] border border-white/30 bg-slatefloor px-1.5 py-1 text-[10px] font-bold text-concrete disabled:opacity-40"
                  title={
                    selectedRecord.telemetry.isBackendDirect
                      ? 'Scenario switch requires a /ws/relay player tab'
                      : 'Switch scenario for selected player'
                  }
                >
                  {SCENARIO_CATALOG.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.shortName}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={Boolean(selectedRecord.telemetry.isBackendDirect)}
                  onClick={() =>
                    dispatchCommand(selectedRecord.telemetry.deviceId, { kind: 'recenter_vr' })
                  }
                  className="flex items-center gap-1 border border-white/30 bg-white/10 px-2 py-1 text-concrete hover:border-signal hover:text-signal disabled:opacity-40"
                  title="Recenter selected player's VR view"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  Recenter
                </button>
                <button
                  type="button"
                  onClick={() => setSpectatingDeviceId(selectedRecord.telemetry.deviceId)}
                  className="flex items-center gap-1 border border-signal bg-signal px-2 py-1 text-ink hover:brightness-95"
                  title="Expand 3D Spectator modal"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  Expand
                </button>
              </div>
            )}
          </div>

          {selectedRecord && (
            <div className="grid grid-cols-2 gap-1 border-b border-white/15 bg-black/25 px-3 py-1.5 font-mono text-[10px] font-bold sm:grid-cols-4">
              {QUICK_SCENARIOS.map((item) => {
                const active = selectedRecord.telemetry.scenarioId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={Boolean(selectedRecord.telemetry.isBackendDirect)}
                    onClick={() => pushQuickScenario(item.id)}
                    className={`truncate border px-2 py-1 text-center transition-colors disabled:opacity-40 ${
                      active
                        ? 'border-signal bg-signal text-ink'
                        : 'border-white/25 bg-white/5 text-concrete hover:border-signal hover:text-signal'
                    }`}
                    title={item.label}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Large Live 3D Mirror area */}
          <div className="relative min-h-0 flex-1">
            {selectedRecord && !spectatingRecord ? (
              <PhoneMirror live={selectedRecord.telemetry} />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center text-concrete">
                {spectatingRecord ? (
                  <div className="font-mono text-sm font-bold text-signal">3D Spectator modal open</div>
                ) : phoneLink ? (
                  <>
                    <QRCodeSVG value={phoneLink} size={200} marginSize={4} />
                    <div>
                      <div className="text-sm font-bold">Scan to join VR</div>
                      <div className="mt-1 text-xs text-concrete/75">
                        Hold the iPhone sideways and tap to enter with sound.
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-sm font-bold">Waiting for a player</div>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowQr(true)}
                        className="swiss-btn bg-white px-3 py-1.5 text-xs font-bold text-ink"
                      >
                        Join QR
                      </button>
                      <button
                        type="button"
                        onClick={spawnDemoFleet}
                        className="swiss-btn bg-signal px-3 py-1.5 text-xs font-bold text-ink"
                      >
                        Launch Demo Fleet
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Modals */}
      {spectatingRecord && (
        <SpectatorModal
          telemetry={spectatingRecord.telemetry}
          fallbackDetection={backendHealth.detections[0] ?? null}
          onClose={() => setSpectatingDeviceId(null)}
          onSendCommand={(action) =>
            dispatchCommand(spectatingRecord.telemetry.deviceId, action)
          }
        />
      )}

      {adminQr && adminLink && <div className="fixed inset-0 z-[110] grid place-items-center bg-black/70">
        <section role="dialog" aria-label="LAN Admin" className="max-h-[95vh] w-[min(94vw,400px)] space-y-3 overflow-auto border-2 border-ink bg-white p-5 text-center text-ink">
          <h2 className="font-bold">Open admin on another device</h2>
          <QRCodeSVG className="mx-auto" value={adminLink} size={260} marginSize={4}/>
          <p className="text-sm">Use the same Wi-Fi. This private link grants control until the server restarts.</p>
          <input aria-label="Private admin link" readOnly value={adminLink} onFocus={e => e.currentTarget.select()} className="w-full border p-2 text-sm" />
          <div className="flex justify-center gap-2">
            <button className="swiss-btn bg-signal p-2" onClick={async () => {
              try { await navigator.clipboard.writeText(adminLink); setCopyStatus('Copied'); }
              catch { setCopyStatus('Select link above'); }
            }}>{copyStatus}</button>
            <button className="swiss-btn p-2" onClick={() => setAdminQr(false)}>Close</button>
          </div>
        </section>
      </div>}
      {showQr && phoneLink && <div className="fixed inset-0 z-[110] grid place-items-center bg-black/70">
        <section className="space-y-3 border-2 border-ink bg-white p-5 text-center text-ink">
          <h2 className="font-bold">Join VR · Head tracking</h2>
          <QRCodeSVG value={phoneLink} size={260} marginSize={4}/>
          <button className="swiss-btn bg-signal p-2" onClick={() => setShowQr(false)}>Close</button>
        </section>
      </div>}
      {showQr && !phoneLink && <QrJoinModal onClose={() => setShowQr(false)} backendOnline={backendHealth.online} />}
    </div>
  );
};
