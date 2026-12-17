import type { SolverInput } from '../../engine/localSolver';
import type { GenerateScenarioOptions } from '../../engine/scenarioGenerator';
import type {
  BacktestDataset,
  ControlConfigEvent,
  DebriefResponse,
  GuidanceFrame,
  HallRequestEvent,
  InputMode,
  PlayerStateEvent,
  RunTelemetrySummary,
  ScenarioConfig,
  TriageObjectResponse,
} from '../../types/contract';
import type { BackendAdapter, BackendConnectionStatus } from './BackendAdapter';
import { MockBackendAdapter } from './mockBackendAdapter';

/**
 * Ready-to-Wire Backend Edge Stub (Plan 03).
 * Connects to FastAPI `/ws/session/{sessionId}` and `/api/ai/*` over the same HTTPS/WSS origin.
 * Automatically fails over to MockBackendAdapter (`localSolver.ts`) if backend is offline or >1500ms.
 */
export class LiveWebSocketAdapter implements BackendAdapter {
  public readonly modeLabel = 'LIVE AI (Backend Edge)';
  private fallback = new MockBackendAdapter();
  private ws: WebSocket | null = null;
  private status: BackendConnectionStatus = 'connecting';
  private statusListeners = new Set<(status: BackendConnectionStatus) => void>();
  private frameListeners = new Set<(frame: GuidanceFrame) => void>();

  private setStatus(next: BackendConnectionStatus) {
    this.status = next;
    this.statusListeners.forEach((cb) => cb(next));
  }

  public getStatus(): BackendConnectionStatus {
    return this.status;
  }

  public onStatusChange(cb: (status: BackendConnectionStatus) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  public onGuidanceFrame(cb: (frame: GuidanceFrame) => void): () => void {
    this.frameListeners.add(cb);
    return () => this.frameListeners.delete(cb);
  }

  public async connectSession(sessionId: string): Promise<void> {
    if (typeof window === 'undefined') {
      this.setStatus('failover_local');
      return;
    }
    this.setStatus('connecting');
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/session/${encodeURIComponent(sessionId)}`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;
      const timer = window.setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          ws.close();
          this.setStatus('failover_local');
        }
      }, 1500);

      ws.onopen = () => {
        window.clearTimeout(timer);
        this.setStatus('live_ai');
      };
      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data as string);
          if (parsed?.event === 'guidance_frame') {
            this.frameListeners.forEach((cb) => cb(parsed as GuidanceFrame));
          }
        } catch {
          // ignore malformed frame
        }
      };
      ws.onerror = () => {
        window.clearTimeout(timer);
        this.setStatus('failover_local');
      };
      ws.onclose = () => {
        window.clearTimeout(timer);
        if (this.status === 'live_ai' || this.status === 'connecting') {
          this.setStatus('failover_local');
        }
      };
    } catch {
      this.setStatus('failover_local');
    }
  }

  public disconnect(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private safeSend(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public solveFrame(input: SolverInput): GuidanceFrame {
    // Always returns immediate local estimate; live server pushes overwrite via onGuidanceFrame
    return this.fallback.solveFrame(input);
  }

  public sendHallRequest(evt: HallRequestEvent): void {
    this.safeSend(evt);
  }

  public sendPlayerState(evt: PlayerStateEvent): void {
    this.safeSend(evt);
  }

  public sendControlConfig(evt: ControlConfigEvent): void {
    this.safeSend(evt);
  }

  public async setCvMode(mode: InputMode): Promise<void> {
    try {
      await fetch('/api/cv/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input_mode: mode }),
      });
    } catch {
      // silent failover
    }
  }

  public async fetchScenario(options?: GenerateScenarioOptions): Promise<ScenarioConfig> {
    if (this.status === 'live_ai') {
      try {
        const res = await fetch('/api/ai/scenario', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options ?? {}),
        });
        if (res.ok) return (await res.json()) as ScenarioConfig;
      } catch {
        // fall through to local fallback
      }
    }
    return this.fallback.fetchScenario(options);
  }

  public async triageObject(labelHint: string): Promise<TriageObjectResponse> {
    if (this.status === 'live_ai') {
      try {
        const res = await fetch('/api/ai/triage-object', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ label_hint: labelHint }),
        });
        if (res.ok) return (await res.json()) as TriageObjectResponse;
      } catch {
        // fall through
      }
    }
    return this.fallback.triageObject(labelHint);
  }

  public async fetchDebrief(telemetry: RunTelemetrySummary): Promise<DebriefResponse> {
    if (this.status === 'live_ai') {
      try {
        const res = await fetch('/api/ai/debrief', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(telemetry),
        });
        if (res.ok) return (await res.json()) as DebriefResponse;
      } catch {
        // fall through
      }
    }
    return this.fallback.fetchDebrief(telemetry);
  }

  public async fetchBacktestDataset(): Promise<BacktestDataset> {
    return this.fallback.fetchBacktestDataset();
  }
}

export function createBackendAdapter(preferLive = false): BackendAdapter {
  return preferLive ? new LiveWebSocketAdapter() : new MockBackendAdapter();
}
