import { useNetworkStore } from '../store/useNetworkStore';
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  Gamepad2,
  Glasses,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react';
import { LIFT_CLASS_LIST, type LiftClassId } from '../engine/liftSpecs';
import { useGameStore } from '../store/useGameStore';
import type { PlayerPersona } from '../types/contract';
import type { VrOpticsConfig } from '../vr/CardboardStereoRig';
import { LIFT_LABEL, PERSONA_EYE, PERSONA_LABEL, PERSONA_ORDER } from './copy';

export type VrLaunchMode = 'stereo' | 'webxr' | 'touch';

interface MobileEntryOverlayProps {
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
  optics,
  onChangeOptics,
  onLaunch,
}) => {
  const [webXrSupported, setWebXrSupported] = useState(false);
  const [gamepadName, setGamepadName] = useState<string | null>(null);
  const [permissionNote, setPermissionNote] = useState<string | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);

  const isSecure = typeof window === 'undefined' ? true : window.isSecureContext;

  const live = useNetworkStore(s => s.live);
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

    const checkPads = () => {
      const pads = navigator.getGamepads?.() ?? [];
      for (const p of pads) {
        if (p && p.connected) {
          setGamepadName(p.id.slice(0, 36));
          return;
        }
      }
      setGamepadName(null);
    };
    checkPads();
    window.addEventListener('gamepadconnected', checkPads);
    window.addEventListener('gamepaddisconnected', checkPads);
    return () => {
      window.removeEventListener('gamepadconnected', checkPads);
      window.removeEventListener('gamepaddisconnected', checkPads);
    };
  }, []);

  /**
   * CRITICAL iOS Safari Ordering:
   * 1. Call `goFullscreenSync()` SYNCHRONOUSLY inside the tap handler FIRST,
   *    because the iOS Motion & Orientation permission dialog consumes the user gesture!
   * 2. Then call `DeviceOrientationEvent.requestPermission()` (for BOTH Stereo VR and Handheld Gyro).
   * 3. Then request `Screen Wake Lock` and enter the 3D scene.
   */
  const launchWithPermissions = (mode: VrLaunchMode) => {
    if (mode === 'stereo') {
      goFullscreenSync();
    }

    const DOE =
      typeof DeviceOrientationEvent !== 'undefined'
        ? (DeviceOrientationEvent as unknown as {
            requestPermission?: () => Promise<'granted' | 'denied'>;
          })
        : null;

    let ready: Promise<boolean>;
    if (DOE && typeof DOE.requestPermission === 'function') {
      ready = DOE.requestPermission()
        .then((res) => {
          if (res !== 'granted') {
            setPermissionNote('Gyroscope denied — drag-to-look & touch controls stay active.');
            return false;
          }
          return true;
        })
        .catch(() => false);
    } else {
      ready = Promise.resolve(isSecure);
    }

    ready.then((gyroGranted) => {
      try {
        const nav = navigator as unknown as {
          wakeLock?: { request?: (t: string) => Promise<unknown> };
        };
        nav.wakeLock?.request?.('screen').catch(() => {});
      } catch {
        // ignore
      }
      onLaunch(mode, gyroGranted);
    });
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto bg-concrete p-4">
      <div className="sm-surface w-full max-w-md bg-concrete p-5 shadow-[5px_5px_0_#000000]">
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-ink pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="h-3.5 w-3.5 border border-ink bg-signal" />
              <span className="font-mono text-[11px] font-bold">SPACE MATTERS · MOBILE & VR</span>
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">Smartphone & Phone VR</h1>
          </div>
          <Link
            to={"/" + window.location.search}
            className="sm-btn flex items-center gap-1 border border-ink bg-white px-2.5 py-1.5 text-xs font-bold hover:bg-black/5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Desktop
          </Link>
        </div>

        {/* Honest HTTPS Gyroscope Readiness Notice */}
        {!isSecure && (
          <div className="mt-3 flex items-start gap-2 border border-ink bg-signal/45 p-2.5 text-[11px] leading-snug">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <strong>HTTP Mode Detected (Gyroscope Disabled on Phones):</strong> Touch Mode &amp;
              Stereo preview work now, but iPhone/Android gyroscopes require HTTPS. Run{' '}
              <code className="font-mono font-bold">npm run setup:https</code> once in{' '}
              <code>web/</code> to enable local Wi-Fi HTTPS (port <code>5174</code>).
            </div>
          </div>
        )}

        {permissionNote && (
          <div className="mt-3 border border-ink bg-signal/40 px-3 py-1.5 text-xs">
            {permissionNote}
          </div>
        )}

        {/* Primary Launch Buttons */}
        <div className="mt-4 space-y-2.5">
          <button
            type="button"
            onClick={() => launchWithPermissions('touch')}
            className="sm-btn flex w-full items-center justify-between border border-ink bg-white px-4 py-3.5 text-left text-ink hover:bg-black/5"
          >
            <span className="flex items-center gap-3">
              <Smartphone className="h-5 w-5 shrink-0" />
              <span>
                <span className="block text-sm font-bold leading-tight">
                  NORMAL HANDHELD MODE
                </span>
                <span className="mt-0.5 block text-[11px] text-ink/60">
                  Single screen · thumbstick &amp; optional gyro
                </span>
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => launchWithPermissions('stereo')}
            className="sm-btn sm-action flex w-full items-center justify-between px-4 py-3.5 text-left text-ink"
          >
            <span className="flex items-center gap-3">
              <Glasses className="h-5 w-5 shrink-0" />
              <span>
                <span className="block text-sm font-bold leading-tight">
                  ENTER PHONE VR (HEADSET)
                </span>
                <span className="mt-0.5 block text-[11px] text-ink/75">
                  Cardboard stereo lenses · 1.2s gaze &amp; auto-loop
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

              {/* Bluetooth Controller Status */}
              <div className="flex items-center justify-between border border-ink/25 bg-concrete/60 px-2.5 py-1.5 font-mono text-[10px]">
                <span className="flex items-center gap-1.5 font-bold">
                  <Gamepad2 className="h-3.5 w-3.5" />
                  BLUETOOTH
                </span>
                <span className={gamepadName ? 'font-bold text-emerald-700' : 'text-ink/60'}>
                  {gamepadName ? gamepadName : 'NONE (1.2s Gaze Active)'}
                </span>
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
                      max={122}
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
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
