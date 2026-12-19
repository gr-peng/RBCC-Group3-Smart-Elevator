import { create } from 'zustand';
import type {
  AdminCommandAction,
  DevicePreviewFrame,
  DeviceTelemetry,
  FleetDeviceRecord,
  FleetLogEntry,
} from '../types/fleet';
import type { SyncTransportKind } from '../services/sync/SessionSyncAdapter';

interface FleetStoreState {
  transport: SyncTransportKind;
  devices: Record<string, FleetDeviceRecord>;
  selectedDeviceId: string | null;
  spectatingDeviceId: string | null;
  globalCardView: 'pov' | 'radar';
  eventLogs: FleetLogEntry[];
  pinLockEnabled: boolean;
  pinCode: string;
  pinUnlocked: boolean;

  setTransport: (t: SyncTransportKind) => void;
  applySnapshot: (records: FleetDeviceRecord[]) => void;
  upsertTelemetry: (telemetry: DeviceTelemetry) => void;
  updatePreview: (deviceId: string, preview: DevicePreviewFrame) => void;
  removeDevice: (deviceId: string) => void;
  pruneStaleDevices: (maxAgeMs?: number) => void;
  setSelectedDeviceId: (id: string | null) => void;
  setSpectatingDeviceId: (id: string | null) => void;
  setGlobalCardView: (view: 'pov' | 'radar') => void;
  appendLog: (entry: Omit<FleetLogEntry, 'id' | 'timestamp'>) => void;
  clearLogs: () => void;
  setPinLockEnabled: (enabled: boolean) => void;
  unlockWithPin: (attempt: string) => boolean;
  recordCommandLog: (targetDeviceId: string, action: AdminCommandAction) => void;
}

export const useFleetStore = create<FleetStoreState>((set, get) => ({
  transport: 'disconnected',
  devices: {},
  selectedDeviceId: null,
  spectatingDeviceId: null,
  globalCardView: 'radar',
  eventLogs: [],
  pinLockEnabled: false,
  pinCode: '2026',
  pinUnlocked: true,

  setTransport: (transport) => set({ transport }),

  applySnapshot: (records) => {
    const next: Record<string, FleetDeviceRecord> = { ...get().devices };
    for (const rec of records) {
      if (rec?.telemetry?.deviceId) {
        const existing = next[rec.telemetry.deviceId];
        next[rec.telemetry.deviceId] = {
          telemetry: {
            ...rec.telemetry,
            connectedAt: existing?.telemetry.connectedAt ?? rec.telemetry.connectedAt,
          },
          preview: rec.preview ?? existing?.preview ?? null,
        };
      }
    }
    set({ devices: next });
  },

  upsertTelemetry: (telemetry) => {
    const prev = get().devices[telemetry.deviceId];
    const isNew = !prev;
    const prevT = prev?.telemetry;
    const phaseChanged = Boolean(prevT && prevT.phase !== telemetry.phase);
    const skipsIncreased = (telemetry.skippedStops ?? 0) > (prevT?.skippedStops ?? 0);
    const extChanged =
      prevT &&
      telemetry.externalLobbyState &&
      telemetry.externalLobbyState !== 'idle' &&
      prevT.externalLobbyState !== telemetry.externalLobbyState;
    const jevStopTriggered =
      telemetry.activeBypassEvent?.kind === 'jev_stop' &&
      prevT?.activeBypassEvent?.floor !== telemetry.activeBypassEvent.floor;

    set((s) => ({
      devices: {
        ...s.devices,
        [telemetry.deviceId]: {
          telemetry: {
            ...telemetry,
            connectedAt: prev?.telemetry.connectedAt ?? telemetry.connectedAt,
          },
          preview: prev?.preview ?? null,
        },
      },
    }));

    if (isNew) {
      get().appendLog({
        deviceId: telemetry.deviceId,
        deviceName: telemetry.deviceName,
        category: 'join',
        summary: `Joined ${telemetry.milestoneTag ? `[${telemetry.milestoneTag}] ` : ''}in ${telemetry.mode} (${telemetry.liftType} lift, F${telemetry.currentFloor})`,
      });
    } else if (skipsIncreased) {
      const ev = telemetry.activeBypassEvent;
      const jevTxt = ev?.jevDecision
        ? ` (JEV ${ev.jevDecision.jevScore >= 0 ? '+' : ''}${ev.jevDecision.jevScore})`
        : '';
      get().appendLog({
        deviceId: telemetry.deviceId,
        deviceName: telemetry.deviceName,
        category: 'milestone',
        summary: `${ev?.headline ?? `Skipped F${telemetry.currentFloor}`}${jevTxt} · +${ev?.timeSavedSec ?? 12}s saved`,
      });
    } else if (jevStopTriggered) {
      const ev = telemetry.activeBypassEvent!;
      const jevTxt = ev.jevDecision
        ? `JEV ${ev.jevDecision.jevScore >= 0 ? '+' : ''}${ev.jevDecision.jevScore} → STOP`
        : 'JEV → STOP';
      get().appendLog({
        deviceId: telemetry.deviceId,
        deviceName: telemetry.deviceName,
        category: 'milestone',
        summary: `${ev.headline} (${jevTxt})`,
      });
    } else if (extChanged) {
      get().appendLog({
        deviceId: telemetry.deviceId,
        deviceName: telemetry.deviceName,
        category: 'milestone',
        summary:
          telemetry.externalLobbyState === 'waiting'
            ? `EXT CAM scanning waiting caller ahead of F${telemetry.currentFloor}`
            : `EXT CAM detected empty waiting area — stop cancelled`,
      });
    } else if (phaseChanged && telemetry.phase === 'debrief') {
      const skipTxt =
        (telemetry.skippedStops ?? 0) > 0
          ? ` · ${telemetry.skippedStops} stop(s) skipped (+${telemetry.timeSavedSec ?? 0}s)`
          : '';
      get().appendLog({
        deviceId: telemetry.deviceId,
        deviceName: telemetry.deviceName,
        category: 'debrief',
        summary: `Completed ${telemetry.scenarioName} — Score ${telemetry.spaceScore}/100${skipTxt}`,
      });
    } else if (phaseChanged && telemetry.phase === 'mid_ride_shift') {
      get().appendLog({
        deviceId: telemetry.deviceId,
        deviceName: telemetry.deviceName,
        category: 'milestone',
        summary: `Mid-ride event triggered at F${telemetry.currentFloor} (${telemetry.lobbyStatus})`,
      });
    }
  },

  updatePreview: (deviceId, preview) => {
    const prev = get().devices[deviceId];
    if (!prev) return;
    set((s) => ({
      devices: {
        ...s.devices,
        [deviceId]: {
          ...prev,
          preview,
        },
      },
    }));
  },

  removeDevice: (deviceId) => {
    const prev = get().devices[deviceId];
    if (!prev) return;
    const next = { ...get().devices };
    delete next[deviceId];
    set((s) => ({
      devices: next,
      selectedDeviceId: s.selectedDeviceId === deviceId ? null : s.selectedDeviceId,
      spectatingDeviceId: s.spectatingDeviceId === deviceId ? null : s.spectatingDeviceId,
    }));
    get().appendLog({
      deviceId,
      deviceName: prev.telemetry.deviceName,
      category: 'leave',
      summary: 'Disconnected from fleet',
    });
  },

  pruneStaleDevices: (maxAgeMs = 15000) => {
    const now = Date.now();
    const devices = get().devices;
    const staleIds = Object.keys(devices).filter(
      (id) => !devices[id].telemetry.isSimulated && now - devices[id].telemetry.updatedAt > maxAgeMs,
    );
    for (const id of staleIds) {
      get().removeDevice(id);
    }
  },

  setSelectedDeviceId: (selectedDeviceId) => set({ selectedDeviceId }),
  setSpectatingDeviceId: (spectatingDeviceId) => set({ spectatingDeviceId }),
  setGlobalCardView: (globalCardView) => set({ globalCardView }),

  appendLog: (entry) => {
    const item: FleetLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      ...entry,
    };
    set((s) => ({
      eventLogs: [item, ...s.eventLogs].slice(0, 120),
    }));
  },

  clearLogs: () => set({ eventLogs: [] }),

  setPinLockEnabled: (enabled) => set({ pinLockEnabled: enabled, pinUnlocked: !enabled }),

  unlockWithPin: (attempt) => {
    if (attempt.trim() === get().pinCode) {
      set({ pinUnlocked: true });
      return true;
    }
    return false;
  },

  recordCommandLog: (targetDeviceId, action) => {
    const dev = targetDeviceId === 'ALL' ? null : get().devices[targetDeviceId];
    const targetName = targetDeviceId === 'ALL' ? 'ALL DEVICES' : dev?.telemetry.deviceName ?? targetDeviceId;
    let desc: string = action.kind;
    if (action.kind === 'force_scenario') desc = `Pushed scenario "${action.scenarioId}"`;
    else if (action.kind === 'set_lift_class') desc = `Switched lift class → ${action.liftType}`;
    else if (action.kind === 'set_guidance') desc = `Set Guidance ${action.enabled ? 'ON' : 'OFF'}`;
    else if (action.kind === 'set_compliance') desc = `Set Compliance → ${Math.round(action.complianceRate * 100)}%`;
    else if (action.kind === 'inject_event') desc = `Injected live event: ${action.eventType}`;
    else if (action.kind === 'send_toast') desc = `Sent hint: "${action.message}"`;
    else if (action.kind === 'new_run') desc = 'Triggered remote New Run';
    else if (action.kind === 'adjust_vr_gap') desc = action.direction === 1 ? 'Increased headset gap' : 'Decreased headset gap';
    else if (action.kind === 'restore_vr_gap') desc = 'Restored headset gap to ' + action.pct + '%';

    get().appendLog({
      deviceId: targetDeviceId,
      deviceName: targetName,
      category: 'command',
      summary: desc,
    });
  },
}));
