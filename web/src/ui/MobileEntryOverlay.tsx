import { useNetworkStore } from '../store/useNetworkStore';
import React, { useEffect, useState } from 'react';
import type { LinkStatus } from '../vr/controllerLink';
import { ShineconSetup, type RemoteSetupProps } from './ShineconSetup';
import { PhoneStart } from './PhoneStart';
import type { PhoneInput } from '../vr/shinecon';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  Glasses,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react';
import { LIFT_CLASS_LIST, type LiftClassId } from '../engine/liftSpecs';
import { useGameStore } from '../store/useGameStore';
import type { PlayerPersona } from '../types/contract';
import { requestGyroPermission, type VrOpticsConfig } from '../vr/CardboardStereoRig';
import { LIFT_LABEL, PERSONA_EYE, PERSONA_LABEL, PERSONA_ORDER } from './copy';

export type VrLaunchMode = 'stereo' | 'webxr' | 'touch';

interface MobileEntryOverlayProps {
  phone?: PhoneInput;
  advanced?: boolean;
  onReturn?: () => void;
  remote: RemoteSetupProps;
  laptop: { status: LinkStatus; disconnect: () => void; start: React.MutableRefObject<(() => void) | null> } | null;
  optics: VrOpticsConfig;
  onChangeOptics: (next: Partial<VrOpticsConfig>) => void;
  onLaunch: (mode: VrLaunchMode, gyroGranted: boolean) => void;
}

export function goFullscreenSync() {
  try {
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) {
      const p = req.call(el);
      if (p && typeof (p as Promise<void>).catch === 'function') {
        (p as Promise<void>).catch(() => {});
      }
    }
    const orient = screen.orientation as unknown as { lock?: (o: string) => Promise<void> };
    if (orient?.lock) {
      orient.lock('landscape').catch(() => {});
    }
  } catch {
    // unsupported on older iOS Safari; Add to Home Screen still gives fullscreen
  }
}

export const MobileEntryOverlay: React.FC<MobileEntryOverlayProps> = ({
  phone, advanced, onReturn,
  remote,
  laptop,
  optics,
  onChangeOptics,
  onLaunch,
}) => {
  const [webXrSupported, setWebXrSupported] = useState(false);
  const [permissionNote, setPermissionNote] = useState<string | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);

  const isSecure = typeof window === 'undefined' ? true : window.isSecureContext;

  const live = useNetworkStore(s => s.live);
  const iphone = new URLSearchParams(location.search).get('iphone') === '1';
  const liftType = useGameStore((s) => s.liftType);
  const playerPersona = useGameStore((s) => s.playerPersona);
  const setLiftType = useGameStore((s) => s.setLiftType);
  const setPlayerPersona = useGameStore((s) => s.setPlayerPersona);

  useEffect(() => {
    const xr = (navigator as unknown as { xr?: { isSessionSupported?: (m: string) => Promise<boolean> } }).xr;
    if (xr?.isSessionSupported) {
      xr.isSessionSupported('immersive-vr')
        .then((ok) => setWebXrSupported(Boolean(ok)))
        .catch(() => setWebXrSupported(false));
    }
  }, []);

  const launchWithPermissions = (mode: VrLaunchMode) => {
    // Request motion while the tap still has user activation, before fullscreen consumes it.
    const permission = requestGyroPermission();
    if (mode === 'stereo') {
      goFullscreenSync();
    }

    permission.then((res) => {
      if (!res.granted && res.reason) {
        setPermissionNote(res.reason);
      }
      try {
        const nav = navigator as unknown as {
          wakeLock?: { request?: (t: string) => Promise<unknown> };
        };
        nav.wakeLock?.request?.('screen').catch(() => {});
      } catch {
        // ignore
      }
      onLaunch(mode, res.granted);
    });
  };

  if (phone && !advanced) {
    return <PhoneStart phone={phone} laptop={laptop} bindings={remote.bindings} onStart={() => {
      remote.onChange(true, remote.bindings);
      launchWithPermissions('stereo');
    }} />;
  }

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-concrete p-4">
      <div className="sm-surface my-auto w-full max-w-md bg-concrete p-5 shadow-[5px_5px_0_#000000]">
        {phone && <button type="button" className="mb-3 text-sm font-bold underline" onClick={onReturn}>
          Back to start
        </button>}
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-ink pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="h-3.5 w-3.5 border border-ink bg-signal" />
              <span className="font-mono text-[11px] font-bold">SPACE MATTERS · MOBILE & VR</span>
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">{iphone?'Make room':'Smartphone & Phone VR'}</h1>
          </div>
          {iphone ? <span className="border border-ink bg-signal px-2 py-1 text-xs font-bold">{live?'Connected':'Local mode'}</span> : <Link
            to={"/" + window.location.search}
            className="sm-btn flex items-center gap-1 border border-ink bg-white px-2.5 py-1.5 text-xs font-bold hover:bg-black/5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Desktop
          </Link>}
        </div>

        {/* Honest HTTPS Gyroscope Readiness Notice */}
        {!isSecure && (
          <div className="mt-3 flex items-start gap-2 border border-ink bg-signal/45 p-2.5 text-[11px] leading-snug">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {iphone ? <div>Stereo and controls are available. For motion, check the certificate under Head tracking on your PC.
              <a className="ml-1 font-bold underline" href="/Space-Matters.cer">Download certificate</a></div> : <div>
              <strong>HTTP preview.</strong> Buttons and stereo work here. Open this game over
              trusted HTTPS for head tracking, then allow motion access on the phone.
            </div>}
          </div>
        )}

        {permissionNote && (
          <div className="mt-3 border border-ink bg-signal/40 px-3 py-1.5 text-xs">
            {permissionNote}
          </div>
        )}

        {laptop && !phone ? (
          <div className="mt-3 border border-ink bg-white p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <strong>SC-B03 · Laptop {laptop.status}</strong>
              <button className="underline" onClick={laptop.disconnect}>Use phone only</button>
            </div>
            <p aria-live="polite" className="mt-2 bg-signal/60 p-2 font-bold">
              {laptop.status === 'busy' ? 'QR in use. Close the other phone tab.'
                : laptop.status !== 'linked' ? 'Keep the controller tab open on your laptop.'
                : remote.enabled ? 'Confirm received · Ready for Phone VR'
                : 'Press the trigger in the laptop control area to test. Until then, VR uses gaze.'}
            </p>
          </div>
        ) : null}
        {(!laptop || phone) && <ShineconSetup {...remote} />}

        {/* Primary Launch Buttons */}
        <div className={iphone?'mt-4 flex flex-col-reverse gap-2.5':'mt-4 space-y-2.5'}>
          <button
            type="button"
            onClick={() => launchWithPermissions('touch')}
            className="sm-btn flex w-full items-center justify-between border border-ink bg-white px-4 py-3.5 text-left text-ink hover:bg-black/5"
          >
            <span className="flex items-center gap-3">
              <Smartphone className="h-5 w-5 shrink-0" />
              <span>
                <span className="block text-sm font-bold leading-tight">
                  {iphone?'Handheld mode':'NORMAL HANDHELD MODE'}
                </span>
                <span className="mt-0.5 block text-[11px] text-ink/60">
                  Single screen · thumbstick &amp; optional gyro
                </span>
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (phone) remote.onChange(true, remote.bindings);
              launchWithPermissions('stereo');
            }}
            className="sm-btn sm-action flex w-full items-center justify-between px-4 py-3.5 text-left text-ink"
          >
            <span className="flex items-center gap-3">
              <Glasses className="h-5 w-5 shrink-0" />
              <span>
                <span className="block text-sm font-bold leading-tight">
                  {iphone?'Enter stereo VR':'ENTER PHONE VR (HEADSET)'}
                </span>
                <span className="mt-0.5 block text-[11px] text-ink/75">
                  {iphone ? 'Turn the phone sideways before putting on your headset' : remote.enabled ? 'SC-B03 · Trigger follows the prompt' : 'Cardboard stereo lenses · 1.2s gaze & auto-loop'}
                </span>
              </span>
            </span>
          </button>

          {webXrSupported && (
            <button
              type="button"
              onClick={() => launchWithPermissions('webxr')}
              className="sm-btn flex w-full items-center justify-center gap-2 border border-ink bg-slatefloor px-4 py-3 text-sm font-bold text-signal"
            >
              <Glasses className="h-5 w-5" />
              ENTER NATIVE WEBXR HEADSET
            </button>
          )}
        </div>

        {/* Collapsible Headset Optics & Options Accordion (Closed by Default) */}
        <div className="mt-4 border border-ink bg-white">
          <button
            type="button"
            aria-expanded={optionsOpen}
            onClick={() => setOptionsOpen((v) => !v)}
            className="sm-btn flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-black/[0.03]"
          >
            <span className="flex items-center gap-2 text-xs font-bold">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Headset Optics &amp; Options
            </span>
            <span className="flex items-center gap-2 font-mono text-[10px] text-ink/60">
              <span>
                {LIFT_LABEL[liftType]} · {PERSONA_LABEL[playerPersona].split(' ')[0]}
              </span>
              <ChevronDown
                className={`h-4 w-4 text-ink transition-transform duration-200 ${
                  optionsOpen ? 'rotate-180' : ''
                }`}
              />
            </span>
          </button>

          {optionsOpen && (
            <div className="space-y-3 border-t border-ink/20 p-3">
              {/* Lift Class & Persona */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-mono text-[10px] font-bold text-ink/65">
                    LIFT CLASS
                  </label>
                  <select
                    value={liftType}
                    onChange={(e) => setLiftType(e.target.value as LiftClassId)}
                    className="w-full border border-ink bg-white px-2 py-1.5 text-xs font-bold"
                  >
                    {LIFT_CLASS_LIST.map((l) => (
                      <option key={l.id} value={l.id} disabled={!!live?.allowed && !live.allowed.includes(l.id)}>
                        {l.shortLabel}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[10px] font-bold text-ink/65">
                    PERSONA (EYE LEVEL)
                  </label>
                  <select
                    value={playerPersona}
                    onChange={(e) => setPlayerPersona(e.target.value as PlayerPersona)}
                    className="w-full border border-ink bg-white px-2 py-1.5 text-xs font-bold"
                  >
                    {PERSONA_ORDER.map((p) => (
                      <option key={p} value={p}>
                        {PERSONA_LABEL[p]} ({PERSONA_EYE[p]})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Cardboard Headset Optics Calibration (Persisted per phone) */}
              <div className="space-y-2.5 border-t border-ink/15 pt-2.5">
                <div className="font-mono text-[10px] font-bold text-ink/65">
                  VR HEADSET OPTICS (SAVED PER PHONE)
                </div>

                <div>
                  <div className="mb-1 flex justify-between font-mono text-[11px] font-bold">
                    <span>Lens Barrel Warp</span>
                    <span>
                      {Math.round(optics.lensStrength * 100)}%
                      {optics.lensStrength === 0
                        ? ' (Flat)'
                        : optics.lensStrength < 0
                          ? ' (Inward)'
                          : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-0.8}
                    max={1.6}
                    step={0.1}
                    value={optics.lensStrength}
                    onChange={(e) => onChangeOptics({ lensStrength: Number(e.target.value) })}
                    className="sm-range"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[10px] font-bold">
                      <span>FOV Scale</span>
                      <span>{optics.vrFov}°</span>
                    </div>
                    <input
                      type="range"
                      min={78}
                      max={128}
                      step={2}
                      value={optics.vrFov}
                      onChange={(e) => onChangeOptics({ vrFov: Number(e.target.value) })}
                      className="sm-range"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[10px] font-bold">
                      <span>IPD</span>
                      <span>{optics.ipdMm} mm</span>
                    </div>
                    <input
                      type="range"
                      min={56}
                      max={72}
                      step={1}
                      value={optics.ipdMm}
                      onChange={(e) => onChangeOptics({ ipdMm: Number(e.target.value) })}
                      className="sm-range"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex justify-between font-mono text-[10px] font-bold">
                    <span>Eye Separation (Gap)</span>
                    <span>{optics.eyeSepPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={-10}
                    max={16}
                    step={2}
                    value={optics.eyeSepPct}
                    onChange={(e) => onChangeOptics({ eyeSepPct: Number(e.target.value) })}
                    className="sm-range"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
