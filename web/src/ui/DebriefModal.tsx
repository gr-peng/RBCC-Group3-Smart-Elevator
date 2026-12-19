import { MissionMenu } from './MissionMenu';
import { LaneComparison } from './VisionPanel';
import { useVision } from '../services/backend/notebook';
import { useNetworkStore } from '../store/useNetworkStore';
import React, { useEffect, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  Pause,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import { useGameStore } from '../store/useGameStore';
import { getLiftSpec } from '../engine/liftSpecs';
import { getScenarioDefinition } from '../engine/scenarioGenerator';

interface DebriefModalProps {
  onClose?: () => void;
}

export const DebriefModal: React.FC<DebriefModalProps> = ({ onClose }) => {
  const live = useNetworkStore(s => s.preferLiveBackend);
  const currentFloor = useGameStore(s => s.currentFloor);
  const phase = useGameStore((s) => s.phase);
  const scenario = useGameStore((s) => s.scenario);
  const liftType = useGameStore((s) => s.liftType);
  const guidanceEnabled = useGameStore((s) => s.guidanceEnabled);
  const complianceRate = useGameStore((s) => s.complianceRate);
  const spaceScore = useGameStore((s) => s.spaceScore);
  const debrief = useGameStore((s) => s.debrief);
  const backtest = useGameStore((s) => s.backtest);
  const autoLoopEnabled = useGameStore((s) => s.autoLoopEnabled);
  const showcase = useVision(s => s.showcase);
  const debriefAutoRestartSec = useGameStore((s) => s.debriefAutoRestartSec);
  const restartTotalSec = useGameStore((s) => s.restartTotalSec);
  const autoRestartPaused = useGameStore((s) => s.autoRestartPaused);
  const loopHeld = useGameStore((s) => s.loopHeld);
  const skippedStops = useGameStore((s) => s.skippedStops);
  const timeSavedSec = useGameStore((s) => s.timeSavedSec);

  const restartNow = useGameStore((s) => s.restartNow);
  const toggleAutoRestartPause = useGameStore((s) => s.toggleAutoRestartPause);
  const setAutoRestartPaused = useGameStore((s) => s.setAutoRestartPaused);
  const loadBacktestDataset = useGameStore((s) => s.loadBacktestDataset);

  const [tab, setTab] = useState<'summary' | 'backtest'>('summary');
  const [selectedCompliance, setSelectedCompliance] = useState<number>(75);
  const pausedByBenchmarkRef = useRef(false);

  useEffect(() => {
    if (phase === 'debrief') {
      setTab('summary');
      pausedByBenchmarkRef.current = false;
      loadBacktestDataset().catch(() => {});
    } else {
      pausedByBenchmarkRef.current = false;
    }
  }, [phase, loadBacktestDataset]);

  if (phase !== 'debrief') return null;

  const spec = getLiftSpec(liftType);
  const def = getScenarioDefinition(scenario.id);
  const activeBucket =
    backtest?.buckets.find((b) => b.compliance_pct === selectedCompliance) ??
    backtest?.buckets[1];

  const comparisonData = activeBucket
    ? [
        {
          metric: 'Personal Space (cm)',
          Baseline: activeBucket.everyday_spacing_baseline_cm,
          Guided: activeBucket.everyday_spacing_guided_cm,
        },
        {
          metric: 'Bulky Clear (%)',
          Baseline: activeBucket.luggage_clear_baseline_pct,
          Guided: activeBucket.luggage_clear_guided_pct,
        },
        {
          metric: 'Wheelchair Fit (%)',
          Baseline: activeBucket.wheelchair_fit_baseline_pct,
          Guided: activeBucket.wheelchair_fit_guided_pct,
        },
        {
          metric: 'Exit Unblocked (%)',
          Baseline: activeBucket.exit_unblocked_baseline_pct,
          Guided: activeBucket.exit_unblocked_guided_pct,
        },
      ]
    : [];

  const openBenchmark = () => {
    setTab('backtest');
    if (!autoRestartPaused) {
      pausedByBenchmarkRef.current = true;
      setAutoRestartPaused(true);
    }
  };

  const backToSummary = () => {
    setTab('summary');
    if (pausedByBenchmarkRef.current) {
      pausedByBenchmarkRef.current = false;
      setAutoRestartPaused(false);
    }
  };

  const handleTogglePause = () => {
    pausedByBenchmarkRef.current = false;
    toggleAutoRestartPause();
  };

  const isPaused = autoRestartPaused || loopHeld;
  const totalSec = Math.max(1, restartTotalSec || 8);
  const progressPct = Math.max(0, Math.min(100, (debriefAutoRestartSec / totalSec) * 100));
  const displaySec = Math.max(1, Math.ceil(debriefAutoRestartSec));
  const spacingGain = debrief?.baseline_delta_spacing_cm ?? (guidanceEnabled ? 22.1 : 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Trip Debrief Scorecard"
        className="sm-surface sm-anim-enter flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden bg-concrete shadow-[6px_6px_0_#000000]"
      >
        {/* Header: Big Bold Space Score + Crisp Headline */}
        <div className="flex items-center justify-between gap-4 border-b border-ink bg-slatefloor px-5 py-4 text-concrete">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-signal">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ARRIVED FLOOR {String(currentFloor).padStart(2, '0')} · {spec.shortLabel.toUpperCase()}
            </div>
            <h2 className="mt-1 text-lg font-bold leading-snug tracking-tight sm:text-xl">
              {debrief?.headline ?? def.takeaway}
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <div className="border border-ink bg-signal px-3.5 py-2 text-center text-ink">
              <div className="font-mono text-[9px] font-bold tracking-wide leading-none">
                SPACE SCORE
              </div>
              <div className="mt-0.5 font-mono text-3xl font-bold leading-none tabular-nums">
                {spaceScore}
              </div>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="sm-btn p-1 text-concrete/75 hover:text-signal"
                aria-label="Close debrief"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5">
          {tab === 'summary' ? (
            <div className="space-y-4">
              {/* Concise 1–2 sentence Spatial Debrief */}
              <div className="border border-ink bg-white p-3.5">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-ink/70">
                    <Sparkles className="h-3.5 w-3.5" />
                    {live ? 'TRIP DATA · ' + (debrief?.provider === 'qwen' ? 'QWEN TIP' : 'RULES') : 'SPATIAL DEBRIEF'}
                  </span>
                  {!live && <button
                    type="button"
                    onClick={openBenchmark}
                    className="sm-btn flex items-center gap-1.5 border border-ink bg-concrete px-2.5 py-1 font-mono text-[11px] font-bold text-ink hover:bg-signal"
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    500-Trial Benchmark
                  </button>}
                </div>
                <p className="text-[14px] leading-relaxed text-ink">
                  {debrief?.summary ?? def.takeaway}
                </p>
                {showcase && <LaneComparison />}
              </div>

              {/* Compact 4-Stat Metric Strip */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="border border-ink bg-white p-2.5" title={scenario.name}>
                  <div className="font-mono text-[10px] font-bold text-ink/55">SCENARIO</div>
                  <div className="mt-1 truncate text-[13px] font-bold leading-tight">
                    {def.shortName}
                  </div>
                </div>
                <div className="border border-ink bg-white p-2.5">
                  <div className="font-mono text-[10px] font-bold text-ink/55">GUIDANCE</div>
                  <div className="mt-1 flex items-center gap-1.5 text-[13px] font-bold leading-tight">
                    <span
                      className={`h-2 w-2 rounded-full border border-ink ${
                        guidanceEnabled ? 'bg-signal' : 'bg-transparent'
                      }`}
                    />
                    {guidanceEnabled ? 'ON' : 'OFF'}
                  </div>
                </div>
                <div className="border border-ink bg-white p-2.5">
                  <div className="font-mono text-[10px] font-bold text-ink/55">{live ? 'NPC SHIFT' : 'SPACING GAIN'}</div>
                  <div className="mt-1 font-mono text-[13px] font-bold leading-tight tabular-nums">
                    {live ? (debrief?.shift_cm ?? 0).toFixed(1) :
                      (spacingGain >= 0 ? '+' : '') + spacingGain.toFixed(1)} cm
                  </div>
                </div>
                <div className="border border-ink bg-white p-2.5">
                  <div className="font-mono text-[10px] font-bold text-ink/55">COMPLIANCE</div>
                  <div className="mt-1 font-mono text-[13px] font-bold leading-tight tabular-nums">
                    {Math.round(complianceRate * 100)}%
                  </div>
                </div>
              </div>

              {skippedStops > 0 && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="border border-ink bg-signal/25 p-2.5">
                    <div className="font-mono text-[10px] font-bold text-ink/65">
                      UNNECESSARY STOPS SKIPPED
                    </div>
                    <div className="mt-1 font-mono text-[14px] font-bold tabular-nums">
                      {skippedStops} stop{skippedStops > 1 ? 's' : ''}
                    </div>
                  </div>
                  <div className="border border-ink bg-signal/25 p-2.5">
                    <div className="font-mono text-[10px] font-bold text-ink/65">
                      EST. TIME SAVED
                    </div>
                    <div className="mt-1 font-mono text-[14px] font-bold tabular-nums">
                      ~{timeSavedSec}s
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={backToSummary}
                  className="sm-btn flex items-center gap-1 border border-ink bg-white px-2.5 py-1 font-mono text-[11px] font-bold hover:bg-signal"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Scorecard
                </button>

                <div className="flex items-center gap-1 font-mono text-[11px]">
                  <span className="mr-1 text-ink/65">Compliance:</span>
                  {[50, 75, 90].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setSelectedCompliance(pct)}
                      className={`sm-btn border border-ink px-2 py-0.5 font-bold ${
                        selectedCompliance === pct
                          ? 'bg-signal text-ink'
                          : 'bg-white text-ink/70 hover:bg-black/5'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-[11px] text-ink/65">
                {backtest?.is_sample
                  ? '500-trial Baseline vs. Guided benchmark dataset (illustrative sample)'
                  : 'Verified 500-trial Baseline vs. Guided benchmark'}
              </div>

              <div className="h-52 w-full border border-ink bg-white p-2.5">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparisonData} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4de" />
                    <XAxis dataKey="metric" tick={{ fontSize: 10, fill: '#161616' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#161616' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#161616',
                        color: '#f2f1ec',
                        border: '1px solid #000',
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="Baseline" name="Unguided Baseline" fill="#8c9298" />
                    <Bar dataKey="Guided" name="Space Matters Guided" fill="#161616" />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {backtest?.by_lift_class && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {backtest.by_lift_class.map((row) => (
                    <div key={row.lift_type} className="border border-ink bg-white p-2">
                      <div className="font-mono text-[10px] font-bold text-ink/65">{row.label}</div>
                      <div className="mt-1 flex items-baseline justify-between font-mono">
                        <span className="text-[11px] text-ink/50">{row.baseline_first_car_pct}%</span>
                        <span className="text-[13px] font-bold text-ink">
                          → {row.guided_first_car_pct}%
                        </span>
                      </div>
                      <div className="text-[10px] text-ink/55">1st-car fit</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Animated Auto-Restart Progress Bar + Footer Actions */}
        <div className="border-t border-ink bg-concrete">
          {autoLoopEnabled && (
            <div className="h-1.5 w-full bg-ink/10" aria-hidden>
              <div
                className={`h-full transition-[width] duration-150 ease-linear ${
                  isPaused ? 'bg-ink/35' : 'bg-ink'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}

          {live && <MissionMenu inline />}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div className="font-mono text-[12px] text-ink/75 tabular-nums">
              {!autoLoopEnabled
                ? 'Auto-restart off'
                : isPaused
                  ? tab === 'backtest'
                    ? 'Paused while viewing benchmark'
                    : 'Auto-restart paused'
                  : `Starting next random ride in ${displaySec}s…`}
            </div>

            <div className="flex items-center gap-2">
              {autoLoopEnabled && (
                <button
                  type="button"
                  onClick={handleTogglePause}
                  className="sm-btn flex items-center gap-1.5 border border-ink bg-white px-3 py-2 text-[13px] font-bold text-ink hover:bg-black/5"
                >
                  {autoRestartPaused ? (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      Resume
                    </>
                  ) : (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      Pause
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => restartNow()}
                className="sm-btn sm-action flex items-center gap-2 px-4 py-2 text-[13px] font-bold text-ink"
              >
                <span>{showcase ? 'Replay setup' : 'Next Ride Now'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
