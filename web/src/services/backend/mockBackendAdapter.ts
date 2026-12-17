import { solveCabinGuidance, type SolverInput } from '../../engine/localSolver';
import {
  generateScenarioConfig,
  type GenerateScenarioOptions,
} from '../../engine/scenarioGenerator';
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
import { generateMockDebrief } from './mockAiService';
import type { BackendAdapter, BackendConnectionStatus } from './BackendAdapter';

export class MockBackendAdapter implements BackendAdapter {
  public readonly modeLabel = 'LOCAL ENGINE (Mock Edges)';
  private status: BackendConnectionStatus = 'local_engine';
  private statusListeners = new Set<(status: BackendConnectionStatus) => void>();
  private frameListeners = new Set<(frame: GuidanceFrame) => void>();
  private cachedBacktest: BacktestDataset | null = null;

  public async connectSession(_sessionId: string): Promise<void> {
    this.setStatus('local_engine');
  }

  public disconnect(): void {
    // No external socket in local mode
  }

  public getStatus(): BackendConnectionStatus {
    return this.status;
  }

  private setStatus(next: BackendConnectionStatus) {
    this.status = next;
    this.statusListeners.forEach((cb) => cb(next));
  }

  public onStatusChange(cb: (status: BackendConnectionStatus) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  public onGuidanceFrame(cb: (frame: GuidanceFrame) => void): () => void {
    this.frameListeners.add(cb);
    return () => this.frameListeners.delete(cb);
  }

  public solveFrame(input: SolverInput): GuidanceFrame {
    const frame = solveCabinGuidance(input);
    this.frameListeners.forEach((cb) => cb(frame));
    return frame;
  }

  public sendHallRequest(_evt: HallRequestEvent): void {
    // Edge hook: forwarded to FastAPI /ws/session/{id} when LiveWebSocketAdapter is enabled
  }

  public sendPlayerState(_evt: PlayerStateEvent): void {
    // Edge hook: throttled 15 Hz pose stream in LiveWebSocketAdapter
  }

  public sendControlConfig(_evt: ControlConfigEvent): void {
    // Edge hook: propagates guidance/compliance/CV switches in LiveWebSocketAdapter
  }

  public async setCvMode(_mode: InputMode): Promise<void> {
    // Edge hook: POST /api/cv/mode in LiveWebSocketAdapter
  }

  public async fetchScenario(options?: GenerateScenarioOptions): Promise<ScenarioConfig> {
    return generateScenarioConfig(options);
  }

  public async triageObject(labelHint: string): Promise<TriageObjectResponse> {
    return {
      object_label: labelHint || 'Fragile Architectural Model',
      footprint_class: 'bulky_fragile',
      extra_clearance_cm: 20,
      preferred_zone: 'back_corner',
      quiet_lobby_cue: 'Reserving wide protective corner pocket (6s)',
    };
  }

  public async fetchDebrief(telemetry: RunTelemetrySummary): Promise<DebriefResponse> {
    return generateMockDebrief(telemetry);
  }

  public async fetchBacktestDataset(): Promise<BacktestDataset> {
    if (this.cachedBacktest) return this.cachedBacktest;
    try {
      const res = await fetch('/data/backtest_results.json');
      if (res.ok) {
        const json = (await res.json()) as BacktestDataset;
        this.cachedBacktest = json;
        return json;
      }
    } catch {
      // Fallback inline sample if served in test environment without public fetch
    }
    const fallback: BacktestDataset = {
      is_sample: true,
      note: 'Sample benchmark dataset',
      trials_per_bucket: 500,
      generated_at: new Date().toISOString(),
      buckets: [
        {
          compliance_pct: 50,
          everyday_spacing_baseline_cm: 39.4,
          everyday_spacing_guided_cm: 51.8,
          luggage_clear_baseline_pct: 42,
          luggage_clear_guided_pct: 74,
          wheelchair_fit_baseline_pct: 28,
          wheelchair_fit_guided_pct: 66,
          exit_unblocked_baseline_pct: 46,
          exit_unblocked_guided_pct: 79,
        },
        {
          compliance_pct: 75,
          everyday_spacing_baseline_cm: 39.4,
          everyday_spacing_guided_cm: 61.5,
          luggage_clear_baseline_pct: 42,
          luggage_clear_guided_pct: 89,
          wheelchair_fit_baseline_pct: 28,
          wheelchair_fit_guided_pct: 84,
          exit_unblocked_baseline_pct: 46,
          exit_unblocked_guided_pct: 91,
        },
        {
          compliance_pct: 90,
          everyday_spacing_baseline_cm: 39.4,
          everyday_spacing_guided_cm: 67.2,
          luggage_clear_baseline_pct: 42,
          luggage_clear_guided_pct: 95,
          wheelchair_fit_baseline_pct: 28,
          wheelchair_fit_guided_pct: 93,
          exit_unblocked_baseline_pct: 46,
          exit_unblocked_guided_pct: 96,
        },
      ],
      by_lift_class: [
        { lift_type: 'compact', label: 'Compact (1.1×1.3m)', baseline_first_car_pct: 31, guided_first_car_pct: 72 },
        { lift_type: 'standard', label: 'Standard (1.6×1.4m)', baseline_first_car_pct: 41, guided_first_car_pct: 86 },
        { lift_type: 'large', label: 'Large (2.1×1.6m)', baseline_first_car_pct: 54, guided_first_car_pct: 92 },
        { lift_type: 'huge', label: 'Huge (2.4×2.2m)', baseline_first_car_pct: 62, guided_first_car_pct: 96 },
      ],
    };
    this.cachedBacktest = fallback;
    return fallback;
  }
}
