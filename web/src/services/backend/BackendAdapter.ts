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
import type { GenerateScenarioOptions } from '../../engine/scenarioGenerator';
import type { SolverInput } from '../../engine/localSolver';

export type BackendConnectionStatus = 'local_engine' | 'connecting' | 'live_sim' | 'disconnected';

/** Synchronous browser solver. The live engine instead consumes authoritative frames. */
export interface BackendAdapter {
  readonly modeLabel: string;
  connectSession(sessionId: string): Promise<void>;
  disconnect(): void;
  getStatus(): BackendConnectionStatus;
  onStatusChange(cb: (status: BackendConnectionStatus) => void): () => void;
  onGuidanceFrame(cb: (frame: GuidanceFrame) => void): () => void;

  solveFrame(input: SolverInput): GuidanceFrame;
  sendHallRequest(evt: HallRequestEvent): void;
  sendPlayerState(evt: PlayerStateEvent): void;
  sendControlConfig(evt: ControlConfigEvent): void;
  setCvMode(mode: InputMode): Promise<void>;

  fetchScenario(options?: GenerateScenarioOptions): Promise<ScenarioConfig>;
  triageObject(labelHint: string): Promise<TriageObjectResponse>;
  fetchDebrief(telemetry: RunTelemetrySummary): Promise<DebriefResponse>;
  fetchBacktestDataset(): Promise<BacktestDataset>;
}
