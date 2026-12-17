import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { GuidanceFrame as Frame } from '../../../../shared/v1';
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
});
