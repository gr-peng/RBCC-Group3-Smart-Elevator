import React, { useEffect, useState } from 'react';
import { aiDemo, isNotebook, useVision, showcaseRoute } from '../services/backend/notebook';
import { cases, missions } from '../services/backend/liveContract';
import { useGameStore } from '../store/useGameStore';
import { params, useNetworkStore } from '../store/useNetworkStore';

export function LiveSession({ children }: { children: React.ReactNode }) {
  const live = useNetworkStore(s => s.live);
  const connectionStatus = useNetworkStore(s => s.connectionStatus);
  const problem = useNetworkStore(s => s.problem);
  const setPreferLiveBackend = useNetworkStore(s => s.setPreferLiveBackend);
  const scanning = useVision(s => s.busy);
  const stereo = useGameStore(s => s.deviceMode === 'mobile-vr-stereo');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!live) return;
    const pinnedMission = missions.find(m => m.key === params.get('mission'))?.id;
    const pinnedCase = params.has('case') ? cases[Number(params.get('case')) - 1] : undefined;
    const scenarioId = pinnedMission ?? pinnedCase;
    if (scenarioId) {
      void useGameStore.getState().startNewRun({
        scenarioId, ...(aiDemo && scenarioId === 'two_way_exchange' ?
          showcaseRoute ? { liftType: 'large' as const, persona: 'commuter' as const } :
          { liftType: 'standard' as const, persona: 'luggage' as const } : {}),
      });
    } else {
      void useGameStore.getState().startNewRun();
    }
    return () => live.disconnect();
  }, [live]);
  useEffect(() => {
    if (connectionStatus === 'live_sim') setReady(true);
  }, [connectionStatus]);
  if (!live) return <>{children}</>;
  const failed = connectionStatus === 'disconnected';
  return <>
    {ready && !failed && children}
    {connectionStatus !== 'live_sim' && (ready && stereo && !failed ? (
      <div role="status" className="fixed inset-0 z-[120] grid grid-cols-2 place-items-center bg-slatefloor text-center text-sm font-bold text-signal">
        {[0, 1].map(eye => <span key={eye} aria-hidden={eye === 1}>
          {scanning ? 'Inspecting the suitcase…' : 'Loading ride…'}
        </span>)}
      </div>
    ) : (
      <div className="fixed inset-0 z-[120] grid place-items-center bg-concrete/95 p-4 text-ink">
        <section className="sm-surface max-w-sm p-5" role="status">
          <div className="mb-3 font-mono text-xs font-bold">SPACE MATTERS · FASTAPI</div>
          <h1 className="text-xl font-bold">{failed ? 'Ride disconnected' : scanning ? 'Inspecting the suitcase…' : 'Connecting to the lift…'}</h1>
          {failed && <>
            <p className="my-3 text-sm">{problem}. {isNotebook ? 'Check that Colab is connected, then retry.' : 'Start the simulation server on port 8000 and retry, or play locally.'}</p>
            <div className="flex gap-2">
              <button className="sm-btn sm-action px-3 py-2" onClick={() => location.reload()}>Retry</button>
              <button className="sm-btn border border-ink px-3 py-2" onClick={() => setPreferLiveBackend(false)}>Play locally</button>
            </div>
          </>}
        </section>
      </div>
    ))}
  </>;
}
