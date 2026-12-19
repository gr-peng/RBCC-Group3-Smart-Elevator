import { useState } from 'react';
import { Crosshair, Glasses } from 'lucide-react';
import { useNetworkStore } from '../store/useNetworkStore';
import { soundEngine } from '../engine/soundEngine';

export function PhoneStart({onStart, screenControl}: {onStart: () => void; screenControl: React.ReactNode}) {
  const status = useNetworkStore(s => s.connectionStatus);
  const [starting, setStarting] = useState(false);
  return (
    <div className="fixed inset-0 z-40 flex select-none items-center justify-center bg-concrete p-3 text-left text-ink">
      <button type="button" onClick={() => { soundEngine.testSound(); setStarting(true); onStart(); }} disabled={starting} aria-label="Enter stereo VR"
        className="absolute inset-0 h-full w-full touch-none outline-none"
        style={{cursor:'none', WebkitTapHighlightColor:'transparent'}} />
      <span className="pointer-events-none relative block w-full max-w-lg border-2 border-ink bg-white p-4 shadow-[5px_5px_0_#161616]">
        <span className="flex items-center justify-between gap-2 border-b border-ink pb-2 text-xs font-bold">
          <span className="flex items-center gap-2 font-mono tracking-wider">
            <span className="flex border border-ink bg-signal p-1"><Crosshair size={16}/></span>
            SPACE MATTERS
          </span>
          <span>{{live_sim:'Connected',local_engine:'Local mode',connecting:'Connecting',disconnected:'Offline · Reload'}[status]}</span>
        </span>
        <span className="mt-2 flex items-center justify-between gap-1">
          <span className="text-xl font-black">Make room</span>
          {screenControl}
        </span>
        <span className="mt-1 block text-sm">Turn your head to follow the yellow arrow. Center the dot on the highlighted button or floor ring.</span>
        <span className="mt-3 block bg-slatefloor px-3 py-2 text-center text-sm font-bold text-signal">
          Hold your gaze for 1 second to confirm
        </span>
        <span className="mt-2 flex items-center justify-center gap-3 border border-ink bg-signal px-2 py-3 font-bold">
          <Glasses size={22}/>{starting ? 'Starting…' : 'Tap to enter VR with sound'}
        </span>
        <span className="mt-3 block text-xs leading-relaxed">{window.isSecureContext
          ? 'Tap once to allow motion and orientation.'
          : 'For motion, scan the Head tracking code on your PC.'}</span>
        <span className="block text-xs leading-relaxed text-ink/70">Rides advance automatically. Two-finger tap for settings and sound.</span>
      </span>
    </div>
  );
}
