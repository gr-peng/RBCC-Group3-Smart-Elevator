import { useEffect, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { QrCode, Volume2, VolumeX } from 'lucide-react';
import { LocalRelayAdapter } from '../services/sync/localRelayAdapter';
import type { DeviceTelemetry } from '../types/fleet';
import { SpectatorWorld } from '../scene/SpectatorWorld';
import { SceneRecovery } from '../scene/SceneRecovery';
import { SCENARIO_CATALOG } from '../engine/scenarioGenerator';

const headset = (t: DeviceTelemetry) => t.mode === 'mobile-vr-stereo' || t.mode === 'mobile-webxr';

// Read the local relay without becoming an admin. Registering an admin would
// force the phone to render, read back and encode an extra camera preview.
export function usePhoneMirror(enabled: boolean) {
  const [live, setLive] = useState<DeviceTelemetry>();
  useEffect(() => {
    if (!enabled) return;
    const relay = new LocalRelayAdapter();
    let lastId = '';
    let lastSample = 0;
    let lastRequest = -Infinity;
    let stopped = false;
    relay.connect('player', '', {
      onTransportChange(transport) {
        if (stopped || transport === 'ws_relay') return;
        lastId = '';
        setLive(undefined);
      },
      onSnapshot(devices) {
        if (stopped) return;
        // Prefer the last headset to join if a previous phone tab is still open.
        const current = devices.slice().reverse().find(d => headset(d.telemetry))?.telemetry;
        if (!current) {
          lastId = '';
          setLive(undefined);
          return;
        }
        if (current.deviceId === lastId && current.updatedAt === lastSample) return;
        lastId = current.deviceId;
        lastSample = current.updatedAt;
        setLive(current);
      },
    });
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (document.hidden || now - lastRequest < (lastId ? 55 : 650)) return;
      lastRequest = now;
      relay.requestSnapshot();
    }, 64);
    return () => {
      stopped = true;
      clearInterval(timer);
      relay.disconnect();
    };
  }, [enabled]);
  return live;
}

function FirstFrame({ ready }: { ready: (value: boolean) => void }) {
  const frames = useRef(0);
  useFrame(() => {
    if (++frames.current === 2) ready(true);
  });
  return null;
}

export function PhoneMirror({ live, onPair }: { live: DeviceTelemetry; onPair?: () => void }) {
  const [painted, setPainted] = useState(false);
  const vr = live.vr;
  const index = SCENARIO_CATALOG.findIndex(r => r.id === live.scenarioId);
  const name = SCENARIO_CATALOG[index]?.shortName ?? live.scenarioName;
  const title = live.backendStatus === 'connecting' ? 'Loading ride…' : vr?.title ?? live.task?.label;
  const AudioIcon = vr?.audio === 'running' ? Volume2 : VolumeX;
  return <main data-mirror={live.scenarioId} data-phase={live.phase} data-painted={painted}
    data-yaw={live.playerYawRad} data-audio={vr?.audio}
    className="relative flex h-full w-full flex-col overflow-hidden bg-slatefloor text-concrete">
    <header className="flex shrink-0 items-center gap-2 border-b border-white/15 px-3 py-2">
      <span className="flex items-center gap-2 font-mono text-xs font-bold tracking-widest text-signal">
        <span className="h-2 w-2 rounded-full bg-signal"/>LIVE
      </span>
      <h1 className="min-w-0 flex-1 truncate text-sm font-bold">
        {index >= 0 && <span className="mr-2 font-mono text-signal">{String(index+1).padStart(2,'0')}</span>}{name}
      </h1>
      <span className="font-mono text-sm font-bold">F{String(live.currentFloor).padStart(2,'0')}</span>
      {vr && onPair && <span className="hidden items-center gap-1.5 text-xs sm:flex" title="Audio status on the phone">
        <AudioIcon size={16}/>{vr.audio === 'running' ? 'Phone audio on' : vr.audio === 'muted' ? 'Phone muted' : 'Tap phone for sound'}
      </span>}
      {onPair && <button className="flex items-center gap-2 border border-white/40 px-3 py-2 text-xs font-bold hover:border-signal hover:text-signal"
        onClick={onPair}><QrCode size={16}/>Show QR</button>}
    </header>
    <div className="relative min-h-0 flex-1">
      <SceneRecovery>
        <Canvas dpr={1} gl={{antialias:false, stencil:false, powerPreference:'high-performance'}}
          camera={{fov: Math.min(90, vr?.fov ?? 86), near:.08, far:50}} style={{pointerEvents:'none'}}>
          <SpectatorWorld telemetry={live} viewMode="first_person" />
          <FirstFrame ready={setPainted} />
        </Canvas>
      </SceneRecovery>
      {!painted ? <div className="pointer-events-none absolute inset-0 grid place-items-center font-mono text-sm text-signal">
        Loading headset view…
      </div> : <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="h-3 w-3 rounded-full border-2 border-white bg-black/35 shadow-[0_0_0_1px_#111]" />
        {(title || vr?.gaze || live.activeBypassEvent) && <div className="absolute top-1/2 mt-3 max-w-[90%] border border-white/20 bg-slatefloor/95 px-3 py-1 text-xs shadow-lg">
          <div className="font-bold text-signal">{title ?? live.activeBypassEvent?.headline}</div>
          {vr?.detail && <div className="mt-1 text-sm">{vr.detail}</div>}
          {vr?.gaze && <div className="mt-1 text-sm">{vr.gaze}
            <div className="mt-2 h-1 bg-white/20"><div className="h-full bg-signal" style={{width:vr.progress*100+'%'}}/></div>
          </div>}
        </div>}
      </div>}
    </div>
  </main>;
}
