import React, { useEffect, useState } from 'react';
import { CabinRadarCanvas } from '../admin/CabinRadarCanvas';
import { useGameStore } from '../store/useGameStore';
import { aiDemo, isNotebook, useVision } from '../services/backend/notebook';
import { missions } from '../services/backend/liveContract';
import { suitcase } from '../services/backend/suitcase';

export function LaneComparison() {
  const { comparison, applied } = useVision();
  if (!comparison) return null;
  const { base, actual } = comparison;
  return <div className="mt-2 border-t border-ink/30 pt-2 tabular-nums">
    <div className="mb-1 font-mono text-[11px] font-bold">F7 · PLANNER COMPARISON (cm)</div>
    <table className="w-full text-right text-[12px]">
      <thead className="text-ink/65"><tr><th className="text-left">Plan</th><th>Lane</th><th>You</th><th>NPC</th></tr></thead>
      <tbody>
        {[base, actual].map((v, i) => (
          <tr key={i} className={i ? 'bg-signal font-bold' : ''}>
            <td className="py-0.5 pl-1 text-left">{i ? (applied ? 'Vision' : 'Used') : 'Base'}</td>
            <td>{v.lane_cm}</td>
            {v.status === 'FULL' ? <td colSpan={2}>Blocked</td> :
              <><td>{v.player_cm}</td><td className="pr-1">{v.move_cm}</td></>}
          </tr>
        ))}
      </tbody>
    </table>
  </div>;
}

// The same telemetry and floorplan as /admin. Only this small canvas needs
// position updates, so the surrounding panel doesn't re-render on every tick.
function LiveRadar() {
  const [frame, setFrame] = useState(() => useGameStore.getState().buildTelemetrySnapshot());
  useEffect(() => useGameStore.subscribe((s, prev) => {
    if (s.guidanceFrame !== prev.guidanceFrame || s.riders !== prev.riders ||
        s.playerXcm !== prev.playerXcm || s.playerYcm !== prev.playerYcm ||
        s.playerYawRad !== prev.playerYawRad || s.doorOpenProgress !== prev.doorOpenProgress ||
        s.liftType !== prev.liftType || s.guidanceEnabled !== prev.guidanceEnabled) {
      setFrame(s.buildTelemetrySnapshot());
    }
  }), []);
  return <CabinRadarCanvas telemetry={frame} width={248} height={188} playerView />;
}

export const VisionPanel: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { active, applied, result, reason, elapsed, showcase, events, action, mission, decisions } = useVision();
  const phase = useGameStore(s => s.phase);
  const floor = useGameStore(s => s.currentFloor);
  const persona = useGameStore(s => s.playerPersona);
  const room = useGameStore(s => s.guidanceFrame?.metrics.occupancy_pct);
  const [expanded, setExpanded] = useState(() => !compact && window.innerWidth >= 760 && window.innerHeight >= 550);
  if (!aiDemo || phase === 'debrief') return null;
  const recognized = result?.provider === 'qwen';
  const route = missions.find(m => m.id === mission);
  const luggage = (!mission && showcase) || mission === 'vienna_door_hog' || mission === 'jev_adaptive_75' || persona === 'luggage';
  const value = recognized && active && luggage ? result.extra_clearance_cm : 0;
  const inLobby = phase === 'lobby';
  const cue = phase === 'mid_ride_shift' ? action :
    phase === 'riding' && floor > 7 ? 'You are standing at the door' :
    phase === 'riding' && floor > 4 ? 'Next stop · F4' :
    phase === 'riding' ? 'Next stop · F1' : 'Wait at the door for the F7 cue';
  const pos = compact ? 'fixed left-2 top-[58px] z-30 max-h-[calc(100dvh-181px)]' :
    'absolute left-3 sm:left-4 top-[104px] max-h-[calc(100dvh-196px)]';
  return (
    <aside data-testid="vision" className={pos + ' sm-surface pointer-events-auto w-[248px] max-w-[78vw] overflow-y-auto bg-concrete text-[12px] leading-snug'}>
      <button type="button" aria-expanded={expanded} aria-label="Toggle cabin radar and Qwen result"
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center justify-between bg-slatefloor px-3 py-2 font-mono text-[11px] font-bold text-concrete">
        <span>2D CABIN RADAR</span><span className="text-signal">{expanded ? 'SIM' : recognized ? result.object_label : 'SIM'} {expanded ? '−' : '+'}</span>
      </button>
      {expanded && <>
        <LiveRadar />
        <div className="flex items-center justify-between bg-slatefloor px-3 py-1.5 font-mono text-[10px] font-bold text-concrete">
          <span className="text-signal">● YOU</span><span>● NPC</span>
          {!mission && <span style={{color: floor <= 4 ? '#38bdf8' : '#fb923c'}}>{floor <= 4 ? '● STROLLER' : '● BAG'}</span>}
          <span>{room != null ? Math.round(room) + '% OCC' : 'LOBBY'}</span>
        </div>
        <div className="px-3 pb-3 pt-2">
          {route && <section className="mb-1.5">
            <div className="mb-1 font-bold">{route.tag} · {route.label}</div>
            <p>{route.note}</p>
            {decisions?.map(d => <p key={d.floor} className="mt-1 border-t border-ink/20 pt-1 font-bold">
              {d.headline}{d.jevDecision ? ' · ' + (d.jevDecision.jevScore >= 0 ? '+' : '') + d.jevDecision.jevScore + ' → ' + d.jevDecision.recommendation : ' · skipped'}
            </p>)}
            {phase === 'mid_ride_shift' && action && <strong className="mt-1 block">{action}</strong>}
            {events?.map((ev, i) => <p key={i} className="mt-1 font-bold">F{ev.floor} · {ev.kind === 'comfort' ? 'Rider' : ev.kind} {ev.result}</p>)}
          </section>}
          {luggage && <>
          <div className="flex items-center justify-between font-mono text-[11px] font-bold">
            <span>{recognized ? 'QWEN3-VL · 2B' : 'VISION · OFF'}</span>
            <span>{isNotebook ? 'COLAB' : 'GPU API'}{recognized ? ' · ' + elapsed.toFixed(1) + ' s' : ''}</span>
          </div>
          <div className="my-2 flex items-center gap-2.5">
            <img src={'data:image/png;base64,' + suitcase} alt="Game prop sent to the vision model" className="h-[46px] w-[46px] border border-ink/25" />
            <div>
              <div className="text-[11px] text-ink/70">{mission === 'jev_adaptive_75' ? 'F8 · Game prop' : mission ? 'Cabin · Game prop' : showcase ? 'F7 · Game prop' : 'Game prop'}</div>
              <strong className="block text-sm">{recognized ? result.object_label : 'No model result'}</strong>
              {!recognized && <span>{reason}</span>}
            </div>
          </div>
          {inLobby ? (
            <button type="button" role="switch" aria-label="Apply vision buffer" aria-checked={!!value}
              disabled={!recognized || !luggage} onClick={() => useVision.setState({active: !active})}
              className={'sm-btn flex w-full justify-between border border-ink px-2 py-1.5 font-bold ' + (value ? 'bg-signal' : 'bg-white')}>
              <span>Vision buffer</span><span>{value ? '+' + value + ' cm' : 'OFF'}</span>
            </button>
          ) : <div className="flex justify-between"><span>Applied buffer</span><strong>+{applied} cm</strong></div>}
          </>}
          {showcase && !mission && <>
            <div className="mt-2 border-t border-ink/25 pt-2 font-bold" role="status">{cue}</div>
            <div className="mt-1 flex justify-between text-ink/75">
              <span>F7 · Suitcase</span><span>{events?.find(e => e.floor === 7)?.result ?? 'Pick up'}</span>
            </div>
            <div className="flex justify-between text-ink/75">
              <span>F4 · Stroller</span><span>{events?.find(e => e.kind === 'stroller')?.result ?? 'Pick up'}</span>
            </div>
            {events?.some(e => e.result === 'exited') &&
              <div className="flex justify-between text-ink/75"><span>F4 · Suitcase</span><span>exited</span></div>}
            <LaneComparison />
          </>}
        </div>
      </>}
    </aside>
  );
};
