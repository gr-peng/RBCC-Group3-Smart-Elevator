import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { QrCode, RotateCcw, Shield, Smartphone, Volume2, VolumeX, X } from 'lucide-react';
import { useGameStore } from '../store/useGameStore';
import { useNetworkStore } from '../store/useNetworkStore';
import { LIFT_CLASS_LIST } from '../engine/liftSpecs';
import { SCENARIO_CATALOG } from '../engine/scenarioGenerator';
import { soundEngine } from '../engine/soundEngine';
import type { InputMode, PlayerPersona, ScenarioId } from '../types/contract';
import { QrJoinModal } from '../admin/QrJoinModal';
import { PERSONA_EYE, PERSONA_LABEL, PERSONA_ORDER } from './copy';

const INPUT_MODES: { id: InputMode; label: string }[] = [
  { id: 'sim', label: '3D simulation (local)' },
  { id: 'cv_replay', label: 'Camera replay (sample)' },
  { id: 'cv_fullscale', label: 'Camera full-scale (edge)' },
  { id: 'cv_tabletop', label: 'Camera tabletop (edge)' },
  { id: 'hybrid', label: 'Hybrid VR + camera (edge)' },
];

interface SettingsSheetProps {
  onClose: () => void;
}

const Switch: React.FC<{
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}> = ({ label, hint, checked, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="sm-btn flex w-full items-center justify-between gap-3 py-2 text-left hover:bg-black/[0.03]"
  >
    <span>
      <span className="block text-[13px] font-bold leading-tight">{label}</span>
      {hint && <span className="mt-0.5 block text-[11px] leading-snug text-ink/60">{hint}</span>}
    </span>
    <span
      aria-hidden
      className={`relative h-5 w-9 shrink-0 border border-ink transition-colors ${checked ? 'bg-signal' : 'bg-white'}`}
    >
      <span
        className={`absolute top-[2px] h-[14px] w-[14px] bg-ink transition-[left] duration-200 ${checked ? 'left-[18px]' : 'left-[2px]'}`}
      />
    </span>
  </button>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="border-t border-ink/15 px-4 pb-4 pt-3 first:border-t-0">
    <h3 className="mb-2 text-[11px] font-bold text-ink/55">{title}</h3>
    {children}
  </section>
);

/**
 * Operator / advanced settings, tucked behind "⋯". Nothing here is needed to play;
 * everything that used to crowd the HUD lives here. While open, the auto-loop holds.
 */
export const SettingsSheet: React.FC<SettingsSheetProps> = ({ onClose }) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [showQr, setShowQr] = useState(false);
  const [muted, setMuted] = useState(soundEngine.muted);

  const scenario = useGameStore((s) => s.scenario);
  const liftType = useGameStore((s) => s.liftType);
  const playerPersona = useGameStore((s) => s.playerPersona);
  const complianceRate = useGameStore((s) => s.complianceRate);
  const autoLoopEnabled = useGameStore((s) => s.autoLoopEnabled);
  const autoAssistEnabled = useGameStore((s) => s.autoAssistEnabled);
  const rotateScenarios = useGameStore((s) => s.rotateScenarios);
  const deviceName = useGameStore((s) => s.deviceName);
  const fps = useGameStore((s) => s.fps);
  const spaceScore = useGameStore((s) => s.spaceScore);
  const laneCm = useGameStore((s) => s.guidanceFrame?.metrics.doorway_clearance_cm ?? 0);
  const spacingCm = useGameStore((s) => s.guidanceFrame?.metrics.avg_spacing_cm ?? 0);

  const setAutoLoopEnabled = useGameStore((s) => s.setAutoLoopEnabled);
  const setAutoAssistEnabled = useGameStore((s) => s.setAutoAssistEnabled);
  const setRotateScenarios = useGameStore((s) => s.setRotateScenarios);
  const setLiftType = useGameStore((s) => s.setLiftType);
  const setPlayerPersona = useGameStore((s) => s.setPlayerPersona);
  const setComplianceRate = useGameStore((s) => s.setComplianceRate);
  const startNewRun = useGameStore((s) => s.startNewRun);
  const restartNow = useGameStore((s) => s.restartNow);
  const holdLoop = useGameStore((s) => s.holdLoop);
  const releaseLoop = useGameStore((s) => s.releaseLoop);

  const connectionStatus = useNetworkStore((s) => s.connectionStatus);
  const live = useNetworkStore(s => s.live);
  const preferLiveBackend = useNetworkStore((s) => s.preferLiveBackend);
  const setPreferLiveBackend = useNetworkStore((s) => s.setPreferLiveBackend);
  const inputMode = useNetworkStore((s) => s.inputMode);
  const setInputMode = useNetworkStore((s) => s.setInputMode);
  const lastLatency = useNetworkStore((s) => s.lastSolverLatencyMs);

  // Hold the loop while the operator is in here; any interaction refreshes the hold
  useEffect(() => {
    holdLoop('settings');
    return () => releaseLoop('settings');
  }, [holdLoop, releaseLoop]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onDown = (e: PointerEvent) => {
      const el = sheetRef.current;
      const target = e.target as HTMLElement | null;
      if (!el || !target) return;
      if (el.contains(target) || target.closest('[data-settings-trigger]') || target.closest('[data-qr-modal]')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [onClose]);

  const refreshHold = () => holdLoop('settings');

  const toggleMute = () => {
    soundEngine.muted = !muted;
    setMuted(!muted);
  };

  useEffect(() => soundEngine.subscribe(setMuted), []);

  const backendLabel =
    connectionStatus === 'live_sim' ? 'FastAPI · sim' : connectionStatus === 'connecting' ? 'Probing…' : 'Local engine';

  return (
    <div
      ref={sheetRef}
      id="sm-settings"
      role="dialog"
      aria-label="Settings"
      onPointerDown={refreshHold}
      onChange={refreshHold}
      className="sm-surface sm-anim-sheet pointer-events-auto flex max-h-[calc(100vh-6.5rem)] w-[340px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden bg-concrete"
    >
      <div className="flex items-center justify-between border-b border-ink px-4 py-3">
        <div>
          <div className="text-sm font-bold leading-tight">Settings</div>
          <div className="font-mono text-[11px] text-ink/55">{deviceName}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          className="sm-btn flex h-8 w-8 items-center justify-center hover:bg-black/5"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="overflow-y-auto">
        <Section title="Booth loop">
          <Switch
            label="Restart automatically"
            hint="A new ride starts a few seconds after each result."
            checked={autoLoopEnabled}
            onChange={setAutoLoopEnabled}
          />
          <Switch
            label="Help idle players"
            hint="Shows a hint, then does the next step for them."
            checked={autoAssistEnabled}
            onChange={setAutoAssistEnabled}
          />
          <Switch
            label="Vary each ride"
            hint="Rotate scenarios and lift sizes. Off replays this setup."
            checked={rotateScenarios}
            onChange={setRotateScenarios}
          />
          <button
            type="button"
            onClick={() => restartNow()}
            className="sm-btn mt-2 flex w-full items-center justify-center gap-2 border border-ink bg-white py-2 text-[13px] font-bold hover:bg-signal"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            New ride now
          </button>
        </Section>

        <Section title="Ride">
          <label className="mb-1 block text-[12px] font-bold" htmlFor="sm-scenario">
            Scenario
          </label>
          <select
            id="sm-scenario"
            value={scenario.id}
            onChange={(e) =>
              startNewRun({ scenarioId: e.target.value as ScenarioId, complianceRate })
            }
            className="sm-focus mb-3 w-full border border-ink bg-white px-2 py-1.5 text-[13px]"
          >
            <optgroup label="Team Milestone Scenarios (Doc)">
              {SCENARIO_CATALOG.filter((sc) => sc.isMilestoneFlagship).map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.shortName}
                </option>
              ))}
            </optgroup>
            <optgroup label="Additional 3D Edge Cases">
              {SCENARIO_CATALOG.filter((sc) => !sc.isMilestoneFlagship).map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.moment} · {sc.shortName}
                </option>
              ))}
            </optgroup>
          </select>

          <div className="mb-1 text-[12px] font-bold">Lift size</div>
          <div className="mb-3 grid grid-cols-4 border border-ink" role="radiogroup" aria-label="Lift size">
            {LIFT_CLASS_LIST.map((lift, i) => (
              <button
                key={lift.id}
                type="button"
                role="radio"
                aria-checked={liftType === lift.id}
                disabled={!!live?.allowed && !live.allowed.includes(lift.id)}
                onClick={() => setLiftType(lift.id)}
                title={`${lift.width_cm} × ${lift.depth_cm} cm`}
                className={`sm-btn disabled:opacity-30 py-1.5 text-center ${i > 0 ? 'border-l border-ink' : ''} ${
                  liftType === lift.id ? 'bg-slatefloor text-signal' : 'bg-white hover:bg-black/5'
                }`}
              >
                <span className="block text-[12px] font-bold capitalize">{lift.id}</span>
                <span className="block font-mono text-[10px] opacity-70">
                  {lift.width_cm}×{lift.depth_cm}
                </span>
              </button>
            ))}
          </div>

          <label className="mb-1 block text-[12px] font-bold" htmlFor="sm-persona">
            You are
          </label>
          <select
            id="sm-persona"
            value={playerPersona}
            onChange={(e) => setPlayerPersona(e.target.value as PlayerPersona)}
            className="sm-focus mb-3 w-full border border-ink bg-white px-2 py-1.5 text-[13px]"
          >
            {PERSONA_ORDER.map((p) => (
              <option key={p} value={p}>
                {PERSONA_LABEL[p]} · eye level {PERSONA_EYE[p]}
              </option>
            ))}
          </select>

          <div className="mb-1 flex items-baseline justify-between text-[12px]">
            <label className="font-bold" htmlFor="sm-compliance">
              Riders who follow the rings
            </label>
            <span className="font-mono">{Math.round(complianceRate * 100)}%</span>
          </div>
          <input
            id="sm-compliance"
            type="range"
            min={50}
            max={100}
            step={5}
            value={Math.round(complianceRate * 100)}
            onChange={(e) => setComplianceRate(Number(e.target.value) / 100)}
            className="sm-range sm-focus my-2"
          />
        </Section>

        <Section title="Perception & backend">
          <label className="sr-only" htmlFor="sm-input">
            Perception input
          </label>
          <select
            id="sm-input" disabled={preferLiveBackend}
            value={inputMode}
            onChange={(e) => setInputMode(e.target.value as InputMode)}
            className="sm-focus mb-2 w-full border border-ink bg-white px-2 py-1.5 text-[13px]"
          >
            {INPUT_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {preferLiveBackend ? '3D simulation (FastAPI)' : m.label}
              </option>
            ))}
          </select>
          {inputMode === 'cv_replay' && (
            <p className="mb-2 text-[11px] leading-snug text-ink/60">
              Camera replay drives the cabin from recorded tracks. The game loop pauses.
            </p>
          )}
          <button
            type="button"
            onClick={() => setPreferLiveBackend(!preferLiveBackend)}
            title="Switch between FastAPI simulation and local play. Starts a new ride."
            className="sm-btn flex w-full items-center justify-between border border-ink bg-white px-2 py-1.5 text-[13px] hover:bg-black/5"
          >
            <span>{preferLiveBackend ? 'Use local engine' : 'Connect FastAPI'}</span>
            <span className="flex items-center gap-1.5 font-mono text-[12px] font-bold">
              <span
                className={`h-2 w-2 ${connectionStatus === 'live_sim' ? 'bg-emerald-600' : connectionStatus === 'connecting' ? 'bg-signalDark' : 'bg-ink/40'}`}
              />
              {backendLabel}
            </span>
          </button>
          <dl className="mt-3 grid grid-cols-5 gap-2 font-mono text-[11px]">
            {[
              ['Lane', `${laneCm}cm`],
              ['Space', `${spacingCm}cm`],
              ['Solver', `${lastLatency.toFixed(1)}ms`],
              ['FPS', `${fps}`],
              ['Score', `${spaceScore}`],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-ink/50">{k}</dt>
                <dd className="font-bold">{v}</dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section title="Devices & sound">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setShowQr(true)}
              className="sm-btn flex items-center justify-center gap-1.5 border border-ink bg-white py-2 text-[12px] font-bold hover:bg-black/5"
            >
              <QrCode className="h-3.5 w-3.5" /> Phone QR
            </button>
            <Link
              to={preferLiveBackend ? "/vr" + window.location.search : "/vr"}
              className="sm-btn sm-focus flex items-center justify-center gap-1.5 border border-ink bg-white py-2 text-[12px] font-bold hover:bg-black/5"
            >
              <Smartphone className="h-3.5 w-3.5" /> Open /vr
            </Link>
            <button
              type="button"
              onClick={toggleMute}
              aria-pressed={muted}
              className="sm-btn flex items-center justify-center gap-1.5 border border-ink bg-white py-2 text-[12px] font-bold hover:bg-black/5"
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              {muted ? 'Sound off' : 'Sound on'}
            </button>
            <Link
              to="/admin"
              title="Operator dashboard (Shift+Alt+A)"
              className="sm-btn sm-focus flex items-center justify-center gap-1.5 border border-ink bg-white py-2 text-[12px] font-bold hover:bg-black/5"
            >
              <Shield className="h-3.5 w-3.5" /> Operator
            </Link>
          </div>
        </Section>

        <p className="border-t border-ink/15 px-4 py-3 text-[11px] leading-relaxed text-ink/60">
          <span className="sm-key mr-1 !h-5 !min-w-5 !text-[10px]">E</span> next step ·{' '}
          <span className="font-mono">WASD</span> move · drag to look ·{' '}
          <span className="font-mono">G</span> guidance · <span className="font-mono">C</span> camera
        </p>
      </div>

      {showQr &&
        createPortal(
          <div data-qr-modal>
            <QrJoinModal onClose={() => setShowQr(false)} />
          </div>,
          document.body,
        )}
    </div>
  );
};
