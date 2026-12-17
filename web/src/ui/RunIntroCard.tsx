import React, { useEffect, useState } from 'react';
import { useGameStore } from '../store/useGameStore';
import { getScenarioDefinition } from '../engine/scenarioGenerator';
import { LIFT_LABEL, PERSONA_LABEL } from './copy';

interface RunIntroCardProps {
  /** 'compact' is used per-eye in stereo VR. */
  variant?: 'full' | 'compact';
}

const INTRO_MS = 3600;

/**
 * Run title card: one sentence that tells a judge what this ride is about.
 * Keyed on runNumber, so it plays at the start of every looped run.
 */
export const RunIntroCard: React.FC<RunIntroCardProps> = ({ variant = 'full' }) => {
  const runNumber = useGameStore((s) => s.runNumber);
  const scenario = useGameStore((s) => s.scenario);
  const persona = useGameStore((s) => s.playerPersona);
  const guidanceEnabled = useGameStore((s) => s.guidanceEnabled);
  const [visibleRun, setVisibleRun] = useState<number | null>(runNumber);

  useEffect(() => {
    setVisibleRun(runNumber);
    const t = window.setTimeout(() => setVisibleRun(null), INTRO_MS);
    return () => window.clearTimeout(t);
  }, [runNumber]);

  if (visibleRun !== runNumber) return null;
  const def = getScenarioDefinition(scenario.id);

  if (variant === 'compact') {
    return (
      <div key={runNumber} className="sm-anim-title sm-surface-dark max-w-[86%] px-3 py-2 text-center">
        <div className="text-[13px] font-bold leading-tight text-signal">
          {def.moment} · Floor {scenario.start_floor}
        </div>
        <div className="mt-0.5 text-[11px] leading-snug">{def.hook}</div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center px-6">
      <div key={runNumber} className="sm-anim-title sm-surface-dark w-full max-w-xl overflow-hidden">
        <div className="sm-anim-bar h-1.5 bg-signal" />
        <div className="px-6 pb-6 pt-5 sm:px-8 sm:pb-7">
          <div className="font-mono text-xs text-signal">
            Milestone {def.milestoneTag} · Ride {runNumber} · Floor {scenario.start_floor} → {scenario.destination_floor}
          </div>
          <h2 className="mt-2 text-4xl font-bold leading-none tracking-[-0.03em] sm:text-5xl">{def.moment}</h2>
          <p className="mt-3 max-w-[38ch] text-lg leading-snug text-concrete/90 sm:text-xl">{def.hook}</p>
          <p className="mt-4 text-sm text-concrete/60">
            You: {PERSONA_LABEL[persona].toLowerCase()} · {LIFT_LABEL[scenario.lift_type]} lift · Guidance{' '}
            <span className={guidanceEnabled ? 'font-bold text-signal' : 'font-bold text-concrete'}>
              {guidanceEnabled ? 'on' : 'off'}
            </span>
          </p>
        </div>
      </div>
    </div>
  );
};
