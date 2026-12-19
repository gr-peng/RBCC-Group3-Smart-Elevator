import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { GuidanceFrame as Frame } from '../../../../shared/v1';
import { SCENARIO_CATALOG } from '../../engine/scenarioGenerator';
import { backendSessionToTelemetry } from './adminBackendMonitor';
import { cases, guidance, missions, scenarioBody, scenarioConfig, selectedPlayer, type Preset } from './liveContract';

const fixture = JSON.parse(readFileSync(new URL('../../../../shared/doorway.json', import.meta.url), 'utf8'));
const [moving, open] = fixture.server as Frame[];

describe('FastAPI v1 → Space Matters', () => {
  it('keeps an intermediate pose distinct from the assigned target', () => {
    const f = guidance(moving);
    const rider = f.riders.find(r => r.id === 'npc_2');
    expect([rider?.y_cm, rider?.target_y_cm]).toEqual([45, 85]);
    expect(f.shift_assignments[0].shift_cm).toBe(40);
    expect(guidance(open).riders[1].y_cm).toBe(85);
    expect(guidance(open).incoming_spot).toMatchObject({ x_cm: 80, y_cm: 25 });
  });

  it('excludes the locally drawn player from NPCs and marks an exit separately', () => {
    const player = { ...open.riders[0], id: 'player' };
    const f = guidance({ ...open, exit_id: 'npc_1', riders: [...open.riders, player] });
    expect(f.riders).toHaveLength(3);
    expect(f.riders.some(r => r.id === 'player')).toBe(false);
    expect(f.phase_mode).toBe('alighting');
    expect(f.clear_corridor_poly).toEqual([]);
    expect(f.exit_corridor_poly).toEqual(open.clear_corridor_poly);
  });

  it('keeps precise accessibility and family profiles behind the three call buttons', () => {
    expect(selectedPlayer('elderly', 'wheelchair')).toBe('elderly');
    expect(selectedPlayer('stroller', 'luggage')).toBe('stroller');
    expect(selectedPlayer('commuter', 'wheelchair')).toBe('wheelchair');
    expect(scenarioBody({ persona: 'parent_child', scenarioId: 'family_stroller' }, 42))
      .toMatchObject({ persona: 'family', scenario_id: 7, seed: 42 });
  });

  it('preserves the six live mission ids even with reused v1 case numbers', () => {
    expect(new Set(missions.map(m => m.id)).size).toBe(6);
    for (const m of missions) {
      const config = scenarioConfig({
        mission: m.id, milestone_tag: m.tag, scenario_id: 1, riders: [], persona: 'comfort',
        stops: [], hall_request: open, spawn: [140, 180],
      } as unknown as Preset);
      expect(config).toMatchObject({ id: m.id, milestone_tag: m.tag, starts_in_cabin: true, player_spawn_cm: [140, 180] });
    }
    expect(guidance({ ...open, intervention_mode: 'standby_no_intervention' }).intervention_mode)
      .toBe('standby_no_intervention');
  });

  it('translates all ten cases and only emits server scenario fields', () => {
    expect(new Set(cases).size).toBe(10);
    for (const [i, scenarioId] of cases.entries()) {
      const body = scenarioBody({ scenarioId, startFloor: 10, complianceRate: 1 }, 42);
      expect(JSON.parse(JSON.stringify(body))).toEqual({
        scenario_id: i + 1, floor: 10, compliance_rate: 1, seed: 42,
      });
    }
  });

  it('maps all 14 SCENARIO_CATALOG scenarios cleanly with milestone tags and pass-by animation', () => {
    expect(SCENARIO_CATALOG).toHaveLength(14);
    for (const def of SCENARIO_CATALOG) {
      const caseIdx = cases.indexOf(def.id);
      const missionEntry = missions.find((m) => m.id === def.id);
      expect(caseIdx >= 0 || Boolean(missionEntry), `Unmapped scenario: ${def.id}`).toBe(true);

      const cfg = scenarioConfig({
        mission: caseIdx >= 0 ? undefined : missionEntry?.id,
        scenario_id: caseIdx >= 0 ? caseIdx + 1 : 1,
        title: '',
        story: 'test',
        floor: 10,
        lift_type: def.defaultLiftType,
        persona: 'comfort',
        compliance_rate: 1,
        seed: 42,
        riders: [],
        stops: [],
        hall_request: open,
      } as unknown as Preset);

      expect(cfg.milestone_tag).toBe(def.milestoneTag);
      expect(cfg.name).toBe(def.name);
      expect(Boolean(cfg.animate_shaft_passby)).toBe(def.id === 'truly_full_wait_next');
    }
  });

  it('converts active FastAPI sessions to valid admin telemetry for missions and base cases', () => {
    for (const m of missions) {
      const tel = backendSessionToTelemetry({
        session_id: `sess-${m.key}`,
        clients: 1,
        has_driver: true,
        title: m.label,
        milestone_tag: m.tag,
        frame: { ...open, mission: m.id, phase: m.id === 'truly_full_wait_next' ? 'wait_next' : open.phase },
      });
      expect(tel.backendStatus).toBe('live_sim');
      expect(tel.isBackendDirect).toBe(true);
      expect(tel.backendSessionId).toBe(`sess-${m.key}`);
      expect(tel.scenarioId).toBe(m.id);
      expect(tel.milestoneTag).toBe(m.tag);
      if (m.id === 'truly_full_wait_next') {
        expect(tel.activeBypassEvent?.kind).toBe('lobby_full_passby');
      }
    }

    const baseTel = backendSessionToTelemetry({
      session_id: 'sess-case-4',
      clients: 1,
      has_driver: false,
      title: null,
      frame: { ...open, scenario_id: 4, mission: undefined },
    });
    expect(baseTel.scenarioId).toBe('two_way_exchange');
    expect(baseTel.milestoneTag).toBe('S1');
    expect(baseTel.backendStatus).toBe('live_sim');
  });
});
