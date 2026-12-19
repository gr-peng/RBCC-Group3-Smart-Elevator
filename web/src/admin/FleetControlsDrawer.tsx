import React, { useState } from 'react';
import { Crosshair, Radio, Send, Sliders, Zap } from 'lucide-react';
import { LIFT_CLASS_LIST, type LiftClassId } from '../engine/liftSpecs';
import { SCENARIO_CATALOG } from '../engine/scenarioGenerator';
import type { PlayerPersona, ScenarioId } from '../types/contract';
import type { AdminCommandAction, CameraMode, DeviceTelemetry } from '../types/fleet';

interface FleetControlsDrawerProps {
  selectedDevice: DeviceTelemetry | null;
  totalDevices: number;
  onDispatchCommand: (targetDeviceId: string, action: AdminCommandAction) => void;
}

const PERSONAS: { id: PlayerPersona; label: string }[] = [
  { id: 'commuter', label: 'Commuter' },
  { id: 'luggage', label: 'Luggage / Arch Model' },
  { id: 'parent_child', label: 'Parent + Child' },
  { id: 'stroller', label: 'Baby Stroller' },
  { id: 'elderly', label: 'Elderly (Cane)' },
  { id: 'wheelchair', label: 'Wheelchair' },
];

export const FleetControlsDrawer: React.FC<FleetControlsDrawerProps> = ({
  selectedDevice,
  totalDevices,
  onDispatchCommand,
}) => {
  const [targetScope, setTargetScope] = useState<'selected' | 'ALL'>('selected');
  const [pushScenario, setPushScenario] = useState<ScenarioId>('vienna_door_hog');
  const [pushLift, setPushLift] = useState<LiftClassId>('standard');
  const [pushPersona, setPushPersona] = useState<PlayerPersona>('wheelchair');
  const [pushFloor, setPushFloor] = useState<number>(10);
  const [complianceSlider, setComplianceSlider] = useState<number>(75);
  const [toastMsg, setToastMsg] = useState('');

  const effectiveTarget =
    targetScope === 'ALL' || !selectedDevice ? 'ALL' : selectedDevice.deviceId;
  const targetIsLiveBackend =
    effectiveTarget !== 'ALL' && selectedDevice?.backendStatus === 'live_sim';
  const targetLabel =
    effectiveTarget === 'ALL'
      ? `ALL DEVICES (${totalDevices})`
      : selectedDevice?.deviceName ?? 'No Device';

  const send = (action: AdminCommandAction) => {
    onDispatchCommand(effectiveTarget, action);
  };

  return (
    <div className="flex h-full flex-col border-l-2 border-ink bg-concrete">
      {/* Header + Scope Toggle */}
      <div className="border-b-2 border-ink bg-slatefloor p-3 text-concrete">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-xs font-bold text-signal">
            <Sliders className="h-3.5 w-3.5" />
            FLEET ORCHESTRATOR
          </span>
          <span className="font-mono text-[10px] text-concrete/70">REMOTE CONTROL</span>
        </div>

        <div className="mt-2 grid grid-cols-2 border border-concrete/30 bg-black/30 p-0.5 text-[11px] font-bold">
          <button
            onClick={() => setTargetScope('selected')}
            disabled={!selectedDevice}
            className={`py-1 ${
              effectiveTarget !== 'ALL'
                ? 'bg-signal text-ink'
                : 'text-concrete/75 disabled:opacity-40'
            }`}
          >
            Selected Device
          </button>
          <button
            onClick={() => setTargetScope('ALL')}
            className={`flex items-center justify-center gap-1 py-1 ${
              effectiveTarget === 'ALL' ? 'bg-signal text-ink' : 'text-concrete/75'
            }`}
          >
            <Radio className="h-3 w-3" />
            Broadcast ALL
          </button>
        </div>

        <div className="mt-2 truncate font-mono text-[11px]">
          TARGET: <strong className="text-signal">{targetLabel}</strong>
        </div>
      </div>

      {/* Scrollable Control Sections */}
      <div className="flex-1 space-y-4 overflow-y-auto p-3 text-xs">
        {/* 1. Scenario, Lift Size & Persona Push */}
        <div className="border border-ink bg-white p-3">
          <div className="mb-2 font-mono text-[10px] font-bold text-ink/70">
            1. PUSH SCENARIO, LIFT SIZE & PERSONA
          </div>

          <label className="mb-1 block text-[11px] font-bold">
            Scenario ({SCENARIO_CATALOG.length} Situations)
          </label>
          <select
            value={pushScenario}
            onChange={(e) => setPushScenario(e.target.value as ScenarioId)}
            className="mb-2 w-full border border-ink bg-concrete/40 px-2 py-1 text-xs font-bold"
          >
            <optgroup label="Team Milestone Scenarios (Doc)">
              {SCENARIO_CATALOG.filter((s) => s.isMilestoneFlagship).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Additional 3D Edge Cases">
              {SCENARIO_CATALOG.filter((s) => !s.isMilestoneFlagship).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </optgroup>
          </select>

          <div className="mb-2 grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold">Lift Class</label>
              <select
                value={pushLift}
                onChange={(e) => setPushLift(e.target.value as LiftClassId)}
                className="w-full border border-ink bg-concrete/40 px-1.5 py-1 text-xs font-bold"
              >
                {LIFT_CLASS_LIST.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.id.toUpperCase()} ({l.width_cm}×{l.depth_cm})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold">Start Floor</label>
              <select
                value={pushFloor}
                onChange={(e) => setPushFloor(Number(e.target.value))}
                className="w-full border border-ink bg-concrete/40 px-1.5 py-1 font-mono text-xs font-bold"
              >
                {[12, 11, 10, 9, 8].map((f) => (
                  <option key={f} value={f}>
                    Floor {f}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="mb-1 block text-[11px] font-bold">Player Persona</label>
          <select
            value={pushPersona}
            onChange={(e) => setPushPersona(e.target.value as PlayerPersona)}
            className="mb-2.5 w-full border border-ink bg-concrete/40 px-2 py-1 text-xs font-bold"
          >
            {PERSONAS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>

          <button
            onClick={() =>
              send({
                kind: 'force_scenario',
                scenarioId: pushScenario,
                liftType: pushLift,
                persona: pushPersona,
                startFloor: pushFloor,
              })
            }
            className="swiss-btn w-full bg-signal py-2 text-xs font-bold text-ink"
          >
            Push Run to {effectiveTarget === 'ALL' ? 'All Devices' : 'Selected Device'}
          </button>

          {/* Quick 1-Click Team Milestone Triggers */}
          <div className="mt-2.5 border-t border-ink/15 pt-2">
            <div className="mb-1.5 font-mono text-[10px] font-bold text-ink/65">
              1-CLICK MILESTONE PUSH (DOC)
            </div>
            <div className="grid grid-cols-2 gap-1 font-mono text-[10px] font-bold">
              {(
                [
                  { id: 'vienna_door_hog' as ScenarioId, label: 'S1 · Reallocate' },
                  { id: 'step_out_back' as ScenarioId, label: 'Step Out, Step Back' },
                  { id: 'fragile_delivery' as ScenarioId, label: 'The Fragile Delivery' },
                  { id: 's1_no_intervention' as ScenarioId, label: 'S1 · Standby' },
                  { id: 'skip_full_onboard' as ScenarioId, label: 'S2.1 · Full Skip' },
                  { id: 'truly_full_wait_next' as ScenarioId, label: 'S2.1 · Lobby Pass-By' },
                  { id: 'skip_empty_lobby' as ScenarioId, label: 'S2.2 · Empty Cam' },
                  { id: 'jev_adaptive_75' as ScenarioId, label: 'S3 · JEV 75%' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() =>
                    send({
                      kind: 'force_scenario',
                      scenarioId: m.id,
                      liftType: pushLift,
                      startFloor: 10,
                      preferMission: true,
                    })
                  }
                  className="swiss-btn bg-concrete/70 px-1.5 py-1 text-left hover:bg-signal"
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 2. Live Guidance, Compliance & Camera Overrides */}
        <div className="border border-ink bg-white p-3">
          <div className="mb-2 font-mono text-[10px] font-bold text-ink/70">
            2. LIVE RULE & VIEW OVERRIDES
          </div>

          <div className="mb-2.5 grid grid-cols-2 gap-1.5">
            <button
              onClick={() => send({ kind: 'set_guidance', enabled: true })}
              className="swiss-btn bg-signal py-1.5 font-bold"
            >
              Guidance ON
            </button>
            <button
              onClick={() => send({ kind: 'set_guidance', enabled: false })}
              className="swiss-btn bg-white py-1.5 font-bold"
            >
              Guidance OFF
            </button>
          </div>

          <div className="mb-2.5">
            <div className="flex justify-between font-mono text-[10px] font-bold">
              <span>COMPLIANCE OVERRIDE</span>
              <span>{complianceSlider}%</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="range"
                min={50}
                max={100}
                step={5}
                value={complianceSlider}
                onChange={(e) => setComplianceSlider(Number(e.target.value))}
                className="flex-1 accent-black"
              />
              <button
                onClick={() => send({ kind: 'set_compliance', complianceRate: complianceSlider / 100 })}
                className="swiss-btn bg-slatefloor px-2 py-0.5 font-mono text-[10px] font-bold text-signal"
              >
                Apply
              </button>
            </div>
          </div>

          <div className="mb-2 grid grid-cols-3 gap-1 font-mono text-[10px] font-bold">
            {(
              [
                { id: 'first_person' as CameraMode, label: '1st-Person' },
                { id: 'cutaway' as CameraMode, label: 'Cutaway' },
                { id: 'overhead_tof' as CameraMode, label: 'ToF View' },
              ] as const
            ).map((cam) => (
              <button
                key={cam.id}
                onClick={() => send({ kind: 'set_camera', cameraMode: cam.id })}
                className="swiss-btn bg-concrete py-1"
              >
                {cam.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => send({ kind: 'recenter_vr' })}
            className="swiss-btn flex w-full items-center justify-center gap-1.5 bg-amber-100 py-1.5 font-mono text-[10px] font-bold text-ink hover:bg-signal"
            title="Re-zero phone gyroscope view toward elevator doors without removing headset"
          >
            <Crosshair className="h-3.5 w-3.5" />
            Recenter VR Headset View
          </button>
        </div>

        {/* 3. Live Event & Chaos Injector */}
        <div className="border border-ink bg-white p-3">
          <div className="mb-2 flex items-center justify-between gap-1 font-mono text-[10px] font-bold text-ink/70">
            <span className="flex items-center gap-1">
              <Zap className="h-3 w-3" />
              3. INJECT LIVE MID-RIDE EVENT / OBSTACLE
            </span>
            {targetIsLiveBackend && <span className="text-amber-700">LOCAL ONLY</span>}
          </div>
          {targetIsLiveBackend && (
            <p className="mb-2 font-mono text-[10px] text-amber-800">
              FastAPI v1 owns server-side NPCs — obstacle injection applies to local devices only.
            </p>
          )}
          <div className="grid grid-cols-2 gap-1.5 text-[11px] font-bold">
            <button
              onClick={() => send({ kind: 'inject_event', eventType: 'wheelchair_pickup' })}
              disabled={targetIsLiveBackend}
              className="swiss-btn bg-concrete/60 px-2 py-1.5 text-left hover:bg-signal disabled:cursor-not-allowed disabled:opacity-40"
            >
              + Wheelchair Pickup
            </button>
            <button
              onClick={() => send({ kind: 'inject_event', eventType: 'stroller_pickup' })}
              disabled={targetIsLiveBackend}
              className="swiss-btn bg-concrete/60 px-2 py-1.5 text-left hover:bg-signal disabled:cursor-not-allowed disabled:opacity-40"
            >
              + Baby Stroller
            </button>
            <button
              onClick={() => send({ kind: 'inject_event', eventType: 'elderly_pickup' })}
              disabled={targetIsLiveBackend}
              className="swiss-btn bg-concrete/60 px-2 py-1.5 text-left hover:bg-signal disabled:cursor-not-allowed disabled:opacity-40"
            >
              + Elderly Walker
            </button>
            <button
              onClick={() => send({ kind: 'inject_event', eventType: 'trapped_exit' })}
              disabled={targetIsLiveBackend}
              className="swiss-btn bg-concrete/60 px-2 py-1.5 text-left hover:bg-signal disabled:cursor-not-allowed disabled:opacity-40"
            >
              + Trapped Back Exit
            </button>
            <button
              onClick={() => send({ kind: 'inject_event', eventType: 'fragile_model' })}
              disabled={targetIsLiveBackend}
              className="swiss-btn bg-concrete/60 px-2 py-1.5 text-left hover:bg-signal disabled:cursor-not-allowed disabled:opacity-40"
            >
              + Arch Model (+20cm)
            </button>
            <button
              onClick={() => send({ kind: 'inject_event', eventType: 'service_cart' })}
              disabled={targetIsLiveBackend}
              className="swiss-btn bg-concrete/60 px-2 py-1.5 text-left hover:bg-signal disabled:cursor-not-allowed disabled:opacity-40"
            >
              + Service Cart
            </button>
            <button
              onClick={() => send({ kind: 'inject_event', eventType: 'stubborn_npc' })}
              disabled={targetIsLiveBackend}
              className="swiss-btn col-span-2 bg-red-50 px-2 py-1.5 text-center text-red-900 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              + Drop Stubborn Phone-Staring NPC
            </button>
          </div>
        </div>

        {/* 4. Operator Hint Toast & Pause/Reset */}
        <div className="border border-ink bg-white p-3">
          <div className="mb-2 font-mono text-[10px] font-bold text-ink/70">
            4. OPERATOR MESSAGE & SESSION OPS
          </div>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={toastMsg}
              onChange={(e) => setToastMsg(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && toastMsg.trim()) {
                  send({ kind: 'send_toast', message: toastMsg.trim() });
                  setToastMsg('');
                }
              }}
              placeholder="e.g. Step into the yellow ring!"
              className="min-w-0 flex-1 border border-ink px-2 py-1 text-xs"
            />
            <button
              onClick={() => {
                if (!toastMsg.trim()) return;
                send({ kind: 'send_toast', message: toastMsg.trim() });
                setToastMsg('');
              }}
              className="swiss-btn bg-slatefloor px-2.5 py-1 text-signal"
              aria-label="Send operator toast"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1.5 font-mono text-[10px] font-bold">
            <button
              onClick={() => send({ kind: 'pause', paused: true })}
              disabled={targetIsLiveBackend}
              title={targetIsLiveBackend ? 'Pause is only supported in local simulation mode' : 'Pause device'}
              className="swiss-btn bg-white py-1 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Pause
            </button>
            <button
              onClick={() => send({ kind: 'pause', paused: false })}
              disabled={targetIsLiveBackend}
              title={targetIsLiveBackend ? 'Resume is only supported in local simulation mode' : 'Resume device'}
              className="swiss-btn bg-white py-1 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Resume
            </button>
            <button onClick={() => send({ kind: 'new_run' })} className="swiss-btn bg-signal py-1">
              Reset Run
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
