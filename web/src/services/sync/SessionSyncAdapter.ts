import type {
  AdminCommandAction,
  AdminCommandMessage,
  DevicePreviewFrame,
  DeviceTelemetry,
  FleetDeviceRecord,
} from '../../types/fleet';

export type SyncTransportKind = 'ws_relay' | 'broadcast_channel' | 'disconnected';

export interface SessionSyncHandlers {
  onSnapshot?: (devices: FleetDeviceRecord[]) => void;
  onDeviceTelemetry?: (telemetry: DeviceTelemetry) => void;
  onDevicePreview?: (deviceId: string, preview: DevicePreviewFrame) => void;
  onDeviceDisconnected?: (deviceId: string) => void;
  onAdminCommand?: (cmd: AdminCommandMessage) => void;
  onAdminPresence?: (activeAdmins: number) => void;
  onTransportChange?: (kind: SyncTransportKind) => void;
}

/**
 * Clean Multi-Device Sync Interface.
 * Active: LocalRelayAdapter (Vite /ws/relay for LAN/tunnel devices + BroadcastChannel multi-tab fallback).
 * Future Backend Edge: Point WS URL to FastAPI /ws/relay with zero UI changes.
 */
export interface SessionSyncAdapter {
  connect(role: 'player' | 'admin', deviceId: string, handlers: SessionSyncHandlers): void;
  disconnect(): void;
  publishTelemetry(telemetry: DeviceTelemetry): void;
  publishPreview(deviceId: string, imageDataUrl: string): void;
  sendAdminCommand(targetDeviceId: string, action: AdminCommandAction): void;
  requestSnapshot(): void;
  getTransportKind(): SyncTransportKind;
}
