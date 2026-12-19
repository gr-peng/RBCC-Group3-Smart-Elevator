import React, { useState } from 'react';
import { missions } from '../services/backend/liveContract';
import { aiDemo, useVision } from '../services/backend/notebook';
import { useGameStore } from '../store/useGameStore';

const routes = [
  ...missions,
  { key: 'door', id: 'two_way_exchange', tag: 'F7', label: 'Suitcase demo' },
] as const;

export function MissionMenu({ inline = false }: { inline?: boolean }) {
  const pending = useGameStore(s => s.restartPending);
  const current = useGameStore(s => s.scenario.id);
  const start = useGameStore(s => s.startNewRun);
  const [expanded, setExpanded] = useState(() => window.innerWidth >= 850 && window.innerHeight >= 550);
  if (!aiDemo) return null;
  const select = (route: typeof routes[number]) => {
    if (pending) return;
    if (window.innerWidth < 850) setExpanded(false);
    const url = new URL(window.location.href);
    if (route.key === 'door') {
      url.searchParams.delete('mission');
      url.searchParams.set('case', '4');
    } else {
      url.searchParams.set('mission', route.key);
      url.searchParams.delete('case');
    }
    window.history.replaceState(window.history.state, '', url);
    useVision.setState({ active: true });
    void start({ scenarioId: route.id, persona: 'commuter', startFloor: 10, complianceRate: 1,
      ...(route.key === 'door' ? { liftType: 'large' as const } : {}) });
  };
  return <nav aria-label="Milestones" className={inline ? 'border-t border-ink/25 px-5 py-2' :
      'sm-surface pointer-events-auto absolute right-3 top-16 max-h-[55vh] overflow-y-auto sm:right-4'}>
    {!inline && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
      className="flex w-full items-center justify-between gap-4 bg-slatefloor px-3 py-2 font-mono text-[11px] font-bold text-concrete">
      MILESTONES <span className="text-signal">{expanded ? '−' : '+'}</span>
    </button>}
    {(inline || expanded) && <div className={inline ? 'flex flex-wrap gap-1' : 'w-[184px] divide-y divide-ink/15'}>
      {routes.map(m => <button key={m.id} type="button" aria-pressed={current === m.id} disabled={pending}
        onClick={e => { e.currentTarget.blur(); select(m); }}
        className={'flex items-center text-left font-bold hover:bg-signal/60 ' +
          (inline ? 'gap-1 border border-ink/25 px-2 py-1 text-[11px] ' : 'w-full gap-2 px-3 py-2.5 text-[12px] ') +
          (current === m.id ? 'bg-signal' : 'bg-concrete')}>
        <span className={'font-mono text-[11px] text-ink/70 ' + (inline ? '' : 'w-9')}>{m.tag}</span>{m.label}
      </button>)}
    </div>}
  </nav>;
}
