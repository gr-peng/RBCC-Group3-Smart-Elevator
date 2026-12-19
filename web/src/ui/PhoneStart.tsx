import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Glasses } from 'lucide-react';
import { direction, listenRemote, type Bindings, type PhoneInput } from '../vr/shinecon';
import { useNetworkStore } from '../store/useNetworkStore';
import { soundEngine } from '../engine/soundEngine';

interface Props {
  laptop: {status: string; start: React.MutableRefObject<(() => void) | null>} | null;
  phone: PhoneInput;
  bindings: Bindings;
  onStart: () => void;
}

export function PhoneStart({phone, bindings, onStart, laptop}: Props) {
  const status = useNetworkStore(s => s.connectionStatus);
  const [stick, setStick] = useState('');
  const [report, setReport] = useState('');
  const [starting, setStarting] = useState(false);
  const start = useRef(onStart);
  const laptopStart = laptop?.start;
  start.current = onStart;
  useEffect(() => {
    let last = '';
    let busy = false;
    phone.onUnbound = token => setStick('Input ' + token);
    phone.onStick = letter => {
      if (letter === 'C') {
        setReport(prev => prev.endsWith('C') ? prev : (prev ? prev + ' → C' : 'C'));
        setStick('Centered · Stopped');
      } else {
        setReport(({S:'Forward',A:'Right',W:'Back',D:'Left'} as Record<string,string>)[letter] + ' ' + letter);
      }
    };
    const launch = () => {
      if (busy) return;
      busy = true;
      soundEngine.testSound();
      setStarting(true);
      start.current();
    };
    if (laptopStart) laptopStart.current = launch;
    const stop = listenRemote(bindings, false, (token, command) => {
      if (!command) phone.onUnbound?.(token);
      if (command === 'next') launch();
    }, motion => {
      const next = direction(motion);
      if (last === next) return;
      last = next;
      setStick(next || 'Centered · Stopped');
    }, phone);
    return () => {
      if (laptopStart) laptopStart.current = null;
      phone.onUnbound = phone.onStick = undefined;
      stop();
    };
  }, [bindings, phone, laptopStart]);
  return (
    <button type="button" data-remote-scene="" aria-label="Enter stereo VR"
      className="fixed inset-0 z-40 flex h-full w-full touch-none select-none items-center justify-center bg-concrete p-4 text-left text-ink outline-none"
      style={{cursor:'none', WebkitTapHighlightColor:'transparent'}}>
      <span className="block w-full max-w-lg border-2 border-ink bg-white p-4 shadow-[5px_5px_0_#161616]">
        <span className="flex items-center justify-between gap-2 border-b border-ink pb-2 text-xs font-bold">
          <span className="flex items-center gap-2 font-mono tracking-wider">
            <span className="flex border border-ink bg-signal p-1"><ArrowUp size={14}/><ArrowDown size={14}/></span>
            SPACE MATTERS
          </span>
          <span>{{live_sim:'Connected',local_engine:'Local mode',connecting:'Connecting',disconnected:'Offline · Reload'}[status]}</span>
        </span>
        <span className="mt-3 block text-xl font-black">Make room</span>
        <span className="mt-1 block text-sm">Push forward or back to walk. With head tracking, look at a button or a floor spot for 1 second to use it.</span>
        <span className="mt-3 flex items-center justify-between gap-2 bg-slatefloor px-3 py-2 text-sm text-white">
          <span>{report || 'SC-B03 · @ + Y'}</span>
          <strong data-stick-status="" className="text-signal">{stick || 'Test walking'}</strong>
        </span>
        <span className="mt-2 flex items-center justify-center gap-3 border border-ink bg-signal px-2 py-3 font-bold">
          <Glasses size={22}/>{starting ? 'Starting…' : 'Tap to enter VR with sound'}
        </span>
        <span className="mt-3 block text-xs leading-relaxed">{window.isSecureContext
          ? 'Tap once to allow motion and orientation.'
          : 'For motion, scan the Head tracking code on your PC.'}</span>
        <span className="block text-xs leading-relaxed text-ink/70">Flick left or right to confirm. Two-finger tap for settings and sound. {laptop?.status==='linked' ? 'Keyboard linked.' : ''}</span>
      </span>
    </button>
  );
}
