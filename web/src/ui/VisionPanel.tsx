import React from 'react';
import { useGameStore } from '../store/useGameStore';
import { aiDemo, isNotebook, useVision } from '../services/backend/notebook';
import { suitcase } from '../services/backend/suitcase';

export const VisionPanel: React.FC = () => {
  const { active, applied, result, reason, elapsed } = useVision();
  const phase = useGameStore(s => s.phase);
  const persona = useGameStore(s => s.playerPersona);
  const width = useGameStore(s => s.guidanceFrame?.incoming_spot?.corridor_width_cm);
  if (!aiDemo || phase === 'debrief') return null;
  const recognized = result?.provider === 'qwen';
  const luggage = persona === 'luggage';
  const value = recognized && active && luggage ? result.extra_clearance_cm : 0;
  const inLobby = phase === 'lobby';
  return (
    <aside data-testid="vision" className="sm-surface pointer-events-auto absolute left-3 top-[104px] hidden w-[218px] bg-concrete p-3 text-[12px] leading-snug sm:left-4 md:block">
      <div className="flex items-center justify-between gap-1 border-b border-ink/25 pb-2 font-mono text-[11px] font-bold">
        <span>{recognized ? 'QWEN3-VL · 2B' : 'VISION · OFF'}</span>
        <span>{isNotebook ? 'COLAB' : 'GPU API'}</span>
      </div>
      <div className="my-2 flex items-center gap-2">
        <img src={'data:image/png;base64,' + suitcase} alt="Synthetic game prop" className="h-[52px] w-[52px] border border-ink/25" />
        <div>
          <strong className="block text-sm">{recognized ? result.object_label : 'No model result'}</strong>
          <span className="text-ink/65">{recognized ? 'Game image · ' + elapsed.toFixed(1) + ' s' : reason}</span>
        </div>
      </div>
      {inLobby ? <>
        <button type="button" role="switch" aria-label="Apply vision buffer" aria-checked={!!value}
          disabled={!recognized || !luggage} onClick={() => useVision.setState({active: !active})}
          className={'sm-btn flex w-full justify-between border border-ink px-2 py-2 font-bold ' + (value ? 'bg-signal' : 'bg-white')}>
          <span>Vision buffer</span><span>{value ? '+' + value + ' cm' : 'OFF'}</span>
        </button>
        <div className="mt-2 text-ink/70">{luggage ?
          'Press E to call with this bag. Toggle the buffer before calling to compare.' :
          'The buffer only applies to the suitcase rider.'}</div>
      </> : <>
        <div className="flex justify-between"><span>Applied buffer</span><strong>+{applied} cm</strong></div>
        {width != null && <div className="mt-1 flex justify-between"><span>Planned lane</span><strong>{width} cm</strong></div>}
      </>}
    </aside>
  );
};
