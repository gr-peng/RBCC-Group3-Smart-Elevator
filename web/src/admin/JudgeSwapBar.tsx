import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Pause,
  Play,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import type { AdminCommandAction, FleetDeviceRecord } from '../types/fleet';
import { readGap, screenNames } from '../vr/screenFit';

interface JudgeSwapBarProps {
  devices: FleetDeviceRecord[];
  selectedDeviceId: string | null;
  onDispatchCommand: (targetDeviceId: string, action: AdminCommandAction) => void;
}

interface PairScoreSnapshot {
  label: string;
  avgScore: number;
  avgClearanceCm: number;
  totalTimeSavedSec: number;
  deviceCount: number;
  perDevice: { name: string; score: number; clearanceCm: number }[];
}

const HALF_DURATION_SEC = 120;

function formatClock(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function selectActivePairDevices(devices: FleetDeviceRecord[]): FleetDeviceRecord[] {
  const vrDevices = devices.filter(
    (d) => d.telemetry.mode === 'mobile-vr-stereo' || d.telemetry.mode === 'mobile-webxr',
  );
  if (vrDevices.length > 0) return vrDevices.slice(0, 2);
  const realDevices = devices.filter((d) => !d.telemetry.isSimulated);
  if (realDevices.length > 0) return realDevices.slice(0, 2);
  return devices.slice(0, 2);
}

function buildSnapshot(label: string, devices: FleetDeviceRecord[]): PairScoreSnapshot {
  const pool = selectActivePairDevices(devices);
  if (pool.length === 0) {
    return {
      label,
      avgScore: 0,
      avgClearanceCm: 0,
      totalTimeSavedSec: 0,
      deviceCount: 0,
      perDevice: [],
    };
  }
  const avgScore = Math.round(
    pool.reduce((acc, d) => acc + d.telemetry.spaceScore, 0) / pool.length,
  );
  const avgClearanceCm = Math.round(
    pool.reduce((acc, d) => acc + d.telemetry.metrics.doorway_clearance_cm, 0) / pool.length,
  );
  const totalTimeSavedSec = pool.reduce((acc, d) => acc + (d.telemetry.timeSavedSec ?? 0), 0);
  return {
    label,
    avgScore,
    avgClearanceCm,
    totalTimeSavedSec,
    deviceCount: pool.length,
    perDevice: pool.map((d) => ({
      name: d.telemetry.deviceName,
      score: d.telemetry.spaceScore,
      clearanceCm: d.telemetry.metrics.doorway_clearance_cm,
    })),
  };
}

function HeadsetGap({devices, selectedDeviceId, onDispatchCommand}: JudgeSwapBarProps) {
  const phones = devices.map(d => d.telemetry).filter(t => t.screenGap && !t.isSimulated && !t.isBackendDirect);
  const phone = phones.length === 1 ? phones[0] : phones.find(t => t.deviceId === selectedDeviceId);
  const id = phone?.deviceId;
  const gap = phone?.screenGap;
  const fit = gap?.fit;
  const pct = gap?.pct;
  const configured = gap?.configured;
  const dispatch = React.useRef(onDispatchCommand);
  dispatch.current = onDispatchCommand;

  // Mirror confirmed phone values on this computer. A new QR origin may have
  // no storage yet. Never replace an existing phone calibration on reconnect.
  useEffect(() => {
    if (!id || id === 'ALL' || !fit || pct === undefined || !Number.isFinite(pct)) return;
    const key = 'sm.admin.gap.' + fit;
    if (configured) {
      try { localStorage.setItem(key, String(pct)); } catch { /* Phone still holds its own setting. */ }
    } else {
      const backup = readGap(key);
      if (backup !== undefined) dispatch.current(id, {kind:'restore_vr_gap', fit, pct:backup});
    }
  }, [id, fit, pct, configured]);

  const adjust = (direction: -1 | 1) => {
    if (id && id !== 'ALL' && fit) onDispatchCommand(id, {kind:'adjust_vr_gap', fit, direction});
  };
  const button = 'swiss-btn bg-white px-2 py-0.5 text-[10px] font-bold text-ink disabled:opacity-50';
  return (
    <div role="group" aria-label="Headset gap" title={phone?.deviceName ?? 'Scan the player QR code to connect a phone'}
      className="flex items-center gap-1 whitespace-nowrap">
      <span className="mr-1 text-[10px] font-bold text-signal">{fit ? screenNames[fit] : phones.length ? 'Select VR' : 'No VR'}</span>
      <button type="button" className={button} disabled={!gap || gap.pct <= -10} onClick={() => adjust(-1)}>Gap −</button>
      <output className="min-w-[46px] text-center font-bold tabular-nums text-signal">{gap ? gap.pct.toFixed(1)+'%' : '—'}</output>
      <button type="button" className={button} disabled={!gap || gap.pct >= 16} onClick={() => adjust(1)}>Gap +</button>
    </div>
  );
}

export const JudgeSwapBar: React.FC<JudgeSwapBarProps> = ({ devices, selectedDeviceId, onDispatchCommand }) => {
  const [expanded, setExpanded] = useState(false);
  const [activeHalf, setActiveHalf] = useState<1 | 2 | 'done'>(1);
  const [secondsLeft, setSecondsLeft] = useState(HALF_DURATION_SEC);
  const [timerRunning, setTimerRunning] = useState(false);
  const [half1Snapshot, setHalf1Snapshot] = useState<PairScoreSnapshot | null>(null);
  const [half2Snapshot, setHalf2Snapshot] = useState<PairScoreSnapshot | null>(null);

  useEffect(() => {
    if (!timerRunning || activeHalf === 'done') return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeHalf, timerRunning]);

  const livePairSnapshot = useMemo(
    () => buildSnapshot(activeHalf === 1 ? 'Pair A · Judges 1 & 2' : 'Pair B · Judges 3 & 4', devices),
    [activeHalf, devices],
  );

  const pairADisplay = activeHalf === 1 ? livePairSnapshot : half1Snapshot;
  const pairBDisplay =
    activeHalf === 2 ? livePairSnapshot : activeHalf === 'done' ? half2Snapshot : null;

  const winner: 'A' | 'B' | 'tie' | null =
    activeHalf === 'done' && half1Snapshot && half2Snapshot && half1Snapshot.deviceCount > 0 && half2Snapshot.deviceCount > 0
      ? half1Snapshot.avgScore > half2Snapshot.avgScore
        ? 'A'
        : half2Snapshot.avgScore > half1Snapshot.avgScore
          ? 'B'
          : 'tie'
      : null;

  const handleSwapToHalf2 = () => {
    const snap = buildSnapshot('Pair A · Judges 1 & 2', devices);
    setHalf1Snapshot(snap);

    const primary = selectActivePairDevices(devices);
    primary.forEach((dev, idx) => {
      onDispatchCommand(dev.telemetry.deviceId, {
        kind: 'rename_device',
        deviceName: `Judge ${idx + 3} (VR ${idx + 1})`,
      });
    });

    onDispatchCommand('ALL', { kind: 'recenter_vr' });
    onDispatchCommand('ALL', { kind: 'new_run' });
    onDispatchCommand('ALL', {
      kind: 'send_toast',
      message: 'HALF 2 · WELCOME JUDGES 3 & 4! VIEW RECENTERED',
    });

    setActiveHalf(2);
    setSecondsLeft(HALF_DURATION_SEC);
    setTimerRunning(true);
  };

  const handleFinishDemo = () => {
    setHalf2Snapshot(buildSnapshot('Pair B · Judges 3 & 4', devices));
    setTimerRunning(false);
    setActiveHalf('done');
  };

  const handleResetDemo = () => {
    const primary = selectActivePairDevices(devices);
    primary.forEach((dev, idx) => {
      onDispatchCommand(dev.telemetry.deviceId, {
        kind: 'rename_device',
        deviceName: `Judge ${idx + 1} (VR ${idx + 1})`,
      });
    });
    setHalf1Snapshot(null);
    setHalf2Snapshot(null);
    setActiveHalf(1);
    setSecondsLeft(HALF_DURATION_SEC);
    setTimerRunning(false);
  };

  const timeUp = secondsLeft === 0 && activeHalf !== 'done';
  const lowTime = secondsLeft > 0 && secondsLeft <= 20 && activeHalf !== 'done';

  return (
    <section className="border-b-2 border-ink bg-white">
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slatefloor/95 px-4 py-1.5 font-mono text-[11px] text-concrete">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex items-center gap-1 font-bold text-signal hover:underline"
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            4-JUDGE ROLE SWAP (2 MIN + 2 MIN)
          </button>

          <span
            className={`border px-1.5 py-0.5 text-[10px] font-bold ${
              activeHalf === 1
                ? 'border-signal bg-signal text-ink'
                : activeHalf === 2
                  ? 'border-emerald-400 bg-emerald-300 text-ink'
                  : 'border-amber-300 bg-amber-200 text-ink'
            }`}
          >
            {activeHalf === 1
              ? 'HALF 1 · PAIR A (J1–J2) IN VR · PAIR B ON ADMIN'
              : activeHalf === 2
                ? 'HALF 2 · PAIR B (J3–J4) IN VR · PAIR A ON ADMIN'
                : 'DEMO COMPLETE · SCORE COMPARISON'}
          </span>

          {activeHalf !== 'done' && (
            <span
              className={`border px-2 py-0.5 text-xs font-bold tabular-nums ${
                timeUp
                  ? 'animate-pulse border-red-400 bg-red-600 text-white'
                  : lowTime
                    ? 'border-amber-300 bg-amber-400 text-ink'
                    : 'border-concrete/40 bg-black/50 text-signal'
              }`}
            >
              {timeUp ? '00:00 · SWAP NOW!' : formatClock(secondsLeft)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <HeadsetGap devices={devices} selectedDeviceId={selectedDeviceId} onDispatchCommand={onDispatchCommand} />
          {activeHalf !== 'done' && (
            <>
              <button
                type="button"
                onClick={() => setTimerRunning((r) => !r)}
                className="swiss-btn flex items-center gap-1 bg-white px-2 py-0.5 text-[10px] font-bold text-ink"
              >
                {timerRunning ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {timerRunning ? 'Pause' : 'Start 2:00'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setSecondsLeft(HALF_DURATION_SEC);
                }}
                className="swiss-btn flex items-center gap-1 bg-white px-2 py-0.5 text-[10px] font-bold text-ink"
                title="Reset current half countdown to 02:00"
              >
                <RotateCcw className="h-3 w-3" />
                02:00
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onDispatchCommand('ALL', { kind: 'recenter_vr' })}
            className="swiss-btn flex items-center gap-1 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-ink hover:bg-signal"
            title="Remotely recenter all connected VR headsets"
          >
            <Crosshair className="h-3 w-3" />
            Recenter VR
          </button>

          {activeHalf === 1 && (
            <button
              type="button"
              onClick={handleSwapToHalf2}
              className="swiss-btn flex items-center gap-1 bg-signal px-2.5 py-0.5 text-[10px] font-bold text-ink"
            >
              <ArrowLeftRight className="h-3 w-3" />
              Swap Headsets → Half 2
            </button>
          )}
          {activeHalf === 2 && (
            <button
              type="button"
              onClick={handleFinishDemo}
              className="swiss-btn flex items-center gap-1 bg-emerald-300 px-2.5 py-0.5 text-[10px] font-bold text-ink"
            >
              <Trophy className="h-3 w-3" />
              Finish & Compare
            </button>
          )}
          {activeHalf === 'done' && (
            <button
              type="button"
              onClick={handleResetDemo}
              className="swiss-btn flex items-center gap-1 bg-signal px-2.5 py-0.5 text-[10px] font-bold text-ink"
            >
              <RotateCcw className="h-3 w-3" />
              Reset 4-Judge Demo
            </button>
          )}
        </div>
      </div>

      {/* Expandable Side-by-Side Pair A vs Pair B Scoreboard */}
      {expanded && (
        <div className="grid grid-cols-1 gap-2 px-4 py-2 md:grid-cols-2">
          {/* Pair A Card */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 border px-3 py-1.5 font-mono text-[11px] ${
              winner === 'A'
                ? 'border-emerald-700 bg-emerald-50'
                : activeHalf === 1
                  ? 'border-ink bg-signal/25'
                  : 'border-ink/30 bg-concrete/40'
            }`}
          >
            <div className="flex items-center gap-2">
              <strong className="text-xs">PAIR A · J1 & J2</strong>
              <span className="border border-ink/30 bg-white px-1.5 py-0.5 text-[9px] font-bold">
                {activeHalf === 1 ? 'LIVE IN VR' : 'LOCKED'}
              </span>
              {winner === 'A' && (
                <span className="flex items-center gap-0.5 bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                  <Trophy className="h-2.5 w-2.5" /> LEAD
                </span>
              )}
            </div>
            {pairADisplay && pairADisplay.deviceCount > 0 ? (
              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <span>
                  SCORE <strong className="bg-signal px-1 py-0.5">{pairADisplay.avgScore}</strong>
                </span>
                <span>
                  LANE <strong>{pairADisplay.avgClearanceCm}cm</strong>
                </span>
                <span>
                  SAVED <strong className="text-emerald-700">~{pairADisplay.totalTimeSavedSec}s</strong>
                </span>
              </div>
            ) : (
              <span className="text-ink/55">Waiting for VR / player devices…</span>
            )}
          </div>

          {/* Pair B Card */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 border px-3 py-1.5 font-mono text-[11px] ${
              winner === 'B'
                ? 'border-emerald-700 bg-emerald-50'
                : activeHalf === 2
                  ? 'border-ink bg-emerald-100'
                  : 'border-ink/30 bg-concrete/40'
            }`}
          >
            <div className="flex items-center gap-2">
              <strong className="text-xs">PAIR B · J3 & J4</strong>
              <span className="border border-ink/30 bg-white px-1.5 py-0.5 text-[9px] font-bold">
                {activeHalf === 1 ? 'ON ADMIN (UP NEXT)' : activeHalf === 2 ? 'LIVE IN VR' : 'LOCKED'}
              </span>
              {winner === 'B' && (
                <span className="flex items-center gap-0.5 bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                  <Trophy className="h-2.5 w-2.5" /> LEAD
                </span>
              )}
              {winner === 'tie' && (
                <span className="bg-slatefloor px-1.5 py-0.5 text-[9px] font-bold text-signal">TIE</span>
              )}
            </div>
            {pairBDisplay && pairBDisplay.deviceCount > 0 ? (
              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <span>
                  SCORE <strong className="bg-signal px-1 py-0.5">{pairBDisplay.avgScore}</strong>
                </span>
                <span>
                  LANE <strong>{pairBDisplay.avgClearanceCm}cm</strong>
                </span>
                <span>
                  SAVED <strong className="text-emerald-700">~{pairBDisplay.totalTimeSavedSec}s</strong>
                </span>
              </div>
            ) : (
              <span className="text-ink/55">
                {activeHalf === 1
                  ? 'Swaps into VR at 02:00'
                  : 'Waiting for VR / player devices…'}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
