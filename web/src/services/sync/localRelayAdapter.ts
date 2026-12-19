import type {
  AdminCommandAction,
  AdminCommandMessage,
  DeviceTelemetry,
  FleetDeviceRecord,
} from '../../types/fleet';
import type {
  SessionSyncAdapter,
  SessionSyncHandlers,
  SyncTransportKind,
} from './SessionSyncAdapter';

const CHANNEL_NAME = 'space-matters-fleet-v1';

/**
 * Zero-Backend Multi-Device Sync Adapter.
 * Uses Vite's built-in `/ws/relay` WebSocket for cross-device sync (phones, tablets, laptops)
 * AND simultaneously bridges `BroadcastChannel` for offline same-browser multi-tab sync.
 */
export class LocalRelayAdapter implements SessionSyncAdapter {
  private ws: WebSocket | null = null;
  private bc: BroadcastChannel | null = null;
  private role: 'player' | 'admin' = 'player';
  private deviceId = '';
  private handlers: SessionSyncHandlers = {};
  private transport: SyncTransportKind = 'disconnected';
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private seenCommandIds = new Set<string>();
  private closedManually = false;

  public getTransportKind(): SyncTransportKind {
    return this.transport;
  }

  private setTransport(kind: SyncTransportKind) {
    if (this.transport !== kind) {
      this.transport = kind;
      this.handlers.onTransportChange?.(kind);
    }
  }

  public connect(role: 'player' | 'admin', deviceId: string, handlers: SessionSyncHandlers): void {
    this.disconnect();
    this.role = role;
    this.deviceId = deviceId;
    this.handlers = handlers;
    this.closedManually = false;

    // 1. Always attach BroadcastChannel for instant zero-latency local multi-tab testing
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      this.bc = new BroadcastChannel(CHANNEL_NAME);
      this.bc.onmessage = (ev) => this.handleIncoming(ev.data, 'bc');
      this.setTransport('broadcast_channel');
      if (role === 'admin') {
        this.bc.postMessage({ type: 'admin_presence', activeAdmins: 1 });
        this.bc.postMessage({ type: 'request_snapshot' });
      }
    }

    // 2. Connect cross-device Vite /ws/relay WebSocket
    if (document.documentElement.dataset.colab !== 'true') this.openWebSocket();
  }

  private openWebSocket() {
    if (typeof window === 'undefined' || this.closedManually) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/relay`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.setTransport('ws_relay');
        ws.send(
          JSON.stringify({
            type: 'register',
            role: this.role,
            deviceId: this.deviceId,
          }),
        );
        if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
        this.pingTimer = window.setInterval(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };

      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data as string);
          this.handleIncoming(parsed, 'ws');
        } catch {
          // ignore malformed
        }
      };

      ws.onclose = () => {
        if (this.pingTimer !== null) {
          window.clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (this.ws === ws) this.ws = null;
        if (!this.closedManually) {
          this.setTransport(this.bc ? 'broadcast_channel' : 'disconnected');
          this.reconnectTimer = window.setTimeout(() => this.openWebSocket(), 2500);
        }
      };

      ws.onerror = () => {
        // Fallback to BroadcastChannel stays active
      };
    } catch {
      this.setTransport(this.bc ? 'broadcast_channel' : 'disconnected');
    }
  }

  private handleIncoming(msg: Record<string, unknown>, _via: 'ws' | 'bc') {
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'fleet_snapshot': {
        if (Array.isArray(msg.devices)) {
          this.handlers.onSnapshot?.(msg.devices as FleetDeviceRecord[]);
        }
        break;
      }
      case 'device_telemetry': {
        if (msg.telemetry) {
          this.handlers.onDeviceTelemetry?.(msg.telemetry as DeviceTelemetry);
        }
        break;
      }
      case 'device_preview': {
        if (typeof msg.deviceId === 'string' && typeof msg.imageDataUrl === 'string') {
          this.handlers.onDevicePreview?.(msg.deviceId, {
            imageDataUrl: msg.imageDataUrl,
            updatedAt: typeof msg.updatedAt === 'number' ? msg.updatedAt : Date.now(),
          });
        }
        break;
      }
      case 'device_disconnected': {
        if (typeof msg.deviceId === 'string') {
          this.handlers.onDeviceDisconnected?.(msg.deviceId);
        }
        break;
      }
      case 'admin_command': {
        const cmd = msg as unknown as AdminCommandMessage;
        if (cmd.commandId) {
          if (this.seenCommandIds.has(cmd.commandId)) break;
          this.seenCommandIds.add(cmd.commandId);
          if (this.seenCommandIds.size > 64) {
            const first = this.seenCommandIds.values().next().value;
            if (first !== undefined) this.seenCommandIds.delete(first);
          }
        }
        if (
          this.role === 'player' &&
          (cmd.targetDeviceId === 'ALL' || cmd.targetDeviceId === this.deviceId)
        ) {
          this.handlers.onAdminCommand?.(cmd);
        }
        break;
      }
      case 'admin_presence': {
        if (typeof msg.activeAdmins === 'number') {
          this.handlers.onAdminPresence?.(msg.activeAdmins);
        }
        break;
      }
      case 'request_snapshot': {
        // When another local tab opens /admin over BroadcastChannel, players will publish on next heartbeat
        if (this.role === 'player') {
          this.handlers.onAdminPresence?.(1);
        }
        break;
      }
    }
  }

  public disconnect(): void {
    this.closedManually = true;
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    if (this.bc) {
      if (this.role === 'player' && this.deviceId) {
        this.bc.postMessage({ type: 'device_disconnected', deviceId: this.deviceId });
      }
      this.bc.close();
      this.bc = null;
    }
    this.setTransport('disconnected');
  }

  private sendPayload(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
    // Also mirror over BroadcastChannel when WS relay isn't active so local tabs never duplicate
    if (this.bc && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
      this.bc.postMessage(payload);
    }
  }

  public publishTelemetry(telemetry: DeviceTelemetry): void {
    // Drop stale samples instead of backing up headset traffic on a slow LAN.
    if (this.ws && this.ws.bufferedAmount > 128 * 1024) return;
    this.sendPayload({ type: 'device_telemetry', telemetry });
  }

  public publishPreview(deviceId: string, imageDataUrl: string): void {
    this.sendPayload({
      type: 'device_preview',
      deviceId,
      imageDataUrl,
      updatedAt: Date.now(),
    });
  }

  public sendAdminCommand(targetDeviceId: string, action: AdminCommandAction): void {
    const cmd: AdminCommandMessage = {
      type: 'admin_command',
      commandId: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      targetDeviceId,
      sentAt: Date.now(),
      action,
    };
    // Send over BOTH WS relay and BroadcastChannel so remote phones AND local tabs receive it reliably
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(cmd));
    }
    if (this.bc) {
      this.bc.postMessage(cmd);
    }
  }

  public requestSnapshot(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'request_snapshot' }));
    }
    if (this.bc) {
      this.bc.postMessage({ type: 'request_snapshot' });
    }
  }
}
