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
    {ready && children}
    {ready && connectionStatus === 'connecting' && (
      stereo ? (
        <div role="status" className="pointer-events-none fixed inset-x-0 top-3 z-[120] grid grid-cols-2 place-items-center text-center font-mono text-[11px] font-bold text-signal">
          {[0, 1].map(eye => (
            <span key={eye} aria-hidden={eye === 1} className="border border-ink bg-slatefloor/90 px-2.5 py-1">
              {scanning ? 'Inspecting prop…' : 'Syncing lift session…'}
            </span>
          ))}
        </div>
      ) : (
        <div role="status" className="pointer-events-none fixed inset-x-0 top-3 z-[120] flex justify-center">
          <div className="border border-ink bg-slatefloor/90 px-3 py-1 font-mono text-[11px] font-bold text-signal">
            {scanning ? 'Inspecting prop…' : 'Syncing lift session…'}
          </div>
        </div>
      )
    )}
    {(!ready && connectionStatus !== 'live_sim') && (
      <div className="fixed inset-0 z-[120] grid place-items-center bg-concrete/95 p-4 text-ink">
        <section className="sm-surface max-w-sm p-5" role="status">
          <div className="mb-3 font-mono text-xs font-bold">SPACE MATTERS · FASTAPI</div>
          <h1 className="text-xl font-bold">{failed ? 'Ride disconnected' : scanning ? 'Inspecting the suitcase…' : 'Connecting to the lift…'}</h1>
          {failed && <>
            <p className="my-3 text-sm">{problem}. {isNotebook ? 'Check that Colab is connected, then retry.' : 'Start the simulation server on port 8000 and retry, or play locally.'}</p>
            <div className="flex gap-2">
              <button className="sm-btn sm-action px-3 py-2" onClick={() => void useGameStore.getState().startNewRun()}>Retry</button>
              <button className="sm-btn border border-ink px-3 py-2" onClick={() => setPreferLiveBackend(false)}>Play locally</button>
            </div>
          </>}
        </section>
      </div>
    )}
    {ready && failed && (
      <div className="fixed inset-x-0 top-4 z-[120] flex justify-center px-4">
        <section className="sm-surface flex max-w-md flex-wrap items-center gap-3 p-3.5 text-ink" role="status">
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[10px] font-bold text-red-700">CONNECTION INTERRUPTED</div>
            <div className="truncate text-xs font-bold">{problem || 'Session lost'}</div>
          </div>
          <div className="flex gap-2">
            <button className="sm-btn sm-action px-3 py-1.5 text-xs font-bold" onClick={() => void useGameStore.getState().startNewRun()}>Reconnect</button>
            <button className="sm-btn border border-ink bg-white px-3 py-1.5 text-xs font-bold" onClick={() => setPreferLiveBackend(false)}>Play locally</button>
          </div>
        </section>
      </div>
    )}
  </>;
}
