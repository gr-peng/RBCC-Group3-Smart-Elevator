import { describe, expect, it, vi } from 'vitest';
import { keyToken, RemoteInput } from './shinecon';
import { deriveNextAction, useGameStore } from '../store/useGameStore';
import { parseInput } from './linkProtocol';

function pad(pressed: number[] = [], axes = [0, 0]) {
  return {
    id: 'SC-B03 test', index: 0, axes,
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i), value: 0 })),
  } as unknown as Gamepad;
}

describe('SC-B03 phone input', () => {
  it('requires neutral at launch and after reconnect, and ignores held and hybrid duplicates', () => {
    const emit = vi.fn();
    const input = new RemoteInput({}, emit);
    input.sample(pad([7]), 0);
    expect(emit).not.toHaveBeenCalled();
    input.sample(pad(), 50);
    input.sample(pad([7]), 60);
    input.click(70);
    input.sample(pad([7]), 1200);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('pad:7', 'next');
    input.sample(null, 1300);
    input.sample(pad([7]), 1500);
    expect(emit).toHaveBeenCalledTimes(1);
    input.sample(pad(), 1600);
    input.sample(pad([7]), 1700);
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('learns a non-standard key and handles repeat, focus loss, and key-only media events', () => {
    const emit = vi.fn();
    const input = new RemoteInput({ 'key:KeyZ': 'center' }, emit);
    input.key('key:KeyZ', true, false, 0);
    input.key('key:KeyZ', true, true, 900);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('key:KeyZ', 'center');
    input.key('key:ArrowUp', true, false, 950);
    expect(input.sample(null, 990).y).toBe(1);
    input.reset();
    expect(input.sample(null, 1000).y).toBe(0);
    expect(keyToken({ key: 'MediaPlayPause' } as KeyboardEvent)).toBe('key:MediaPlayPause');
    expect(keyToken({ key: 'AudioVolumeUp' } as KeyboardEvent)).toBeNull();
    expect(keyToken({ code: 'KeyA', metaKey: true } as KeyboardEvent)).toBeNull();
  });

  it('filters drift, clamps diagonal movement and clears stale keys or disconnected sticks', () => {
    const input = new RemoteInput({ 'pad:8': 'left' }, vi.fn());
    expect(input.sample(pad([], [0.08, -0.09]), 0).x).toBe(0);
    const { x, y } = input.sample(pad([], [1, -1]), 10);
    expect(x).toBeCloseTo(Math.SQRT1_2);
    expect(y).toBeCloseTo(Math.SQRT1_2);
    expect(input.sample(pad([8]), 20).x).toBe(-1);
    expect(input.sample(null, 30)).toEqual({ x: 0, y: 0 });
    input.key('key:ArrowDown', true, false, 40);
    expect(input.sample(null, 50).y).toBe(-1);
    expect(input.sample(null, 1640).y).toBe(0);
  });

  it('forwards only recognized game actions and bounded movement', () => {
    expect(parseInput({ action: 'next', extra: 'x' })).toEqual({ action: 'next' });
    expect(parseInput({ action: 'move', x: 0, y: 1 })).toEqual({ action: 'move', x: 0, y: 1 });
    expect(parseInput({ action: 'move', x: 1, y: 1 })).toBeNull();
    expect(parseInput({ action: 'move', x: '0', y: 1 })).toBeNull();
    expect(parseInput({ action: 'admin' })).toBeNull();
  });

  it('moves to a new ring only when the player is assigned a mid-ride shift', async () => {
    const game = useGameStore.getState;
    game().holdLoop('vr-remote', Infinity);
    try {
      await game().startNewRun({ scenarioId: 'mid_ride_wheelchair', liftType: 'standard',
        startFloor: 10, complianceRate: 1 });
      for (let i = 0; i < 800; i++) {
        const action = deriveNextAction(game());
        if (action === 'shift') break;
        if (['call', 'glide', 'press'].includes(action)) game().performNextAction();
        game().tickSimulation(0.05);
      }
      expect(deriveNextAction(game())).toBe('shift');
      expect(game().midShiftFollowed).toBe(false);
      game().performNextAction();
      expect(game().midShiftFollowed).toBe(true);
      expect(game().snapTarget).toBeTruthy();
    } finally {
      game().releaseLoop('vr-remote');
    }
  });

  it('waits for each trigger through call, boarding, floor 1, arrival and manual replay', async () => {
    const game = useGameStore.getState;
    game().holdLoop('vr-remote', Infinity);
    try {
      await game().startNewRun({ scenarioId: 'vienna_door_hog', liftType: 'standard', startFloor: 10 });
      const tick = (seconds: number) => {
        for (let i = 0; i < seconds * 20; i++) game().tickSimulation(0.05);
      };
      const input = new RemoteInput({}, (_, cmd) => {
        if (cmd === 'next') game().performNextAction();
      });
      tick(30);
      expect(deriveNextAction(game())).toBe('call');
      input.click(0);
      tick(15);
      expect(deriveNextAction(game())).toBe('glide');
      input.click(1000);
      tick(15);
      expect(deriveNextAction(game())).toBe('press');
      input.click(2000);
      tick(60);
      expect(deriveNextAction(game())).toBe('restart');
      expect(game().currentFloor).toBe(1);
      input.click(3000);
      await Promise.resolve();
      expect(deriveNextAction(game())).not.toBe('restart');
    } finally {
      game().releaseLoop('vr-remote');
    }
  });
});
