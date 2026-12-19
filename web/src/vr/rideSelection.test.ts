import { describe, expect, it, vi } from 'vitest';
import { ADVANCE_MS, nextRideIndex, RideCountdown } from './rideSelection';

describe('VR automatic progression', () => {
  it('advances exactly once, ignoring time spent paused', () => {
    const advance = vi.fn();
    const clock = new RideCountdown();
    expect(clock.tick(0, advance)).toBe(3);
    expect(ADVANCE_MS).toBe(3000);
    expect(clock.tick(ADVANCE_MS - 1, advance)).toBe(1);
    expect(clock.tick(0, advance)).toBe(1);
    expect(advance).not.toHaveBeenCalled();
    clock.tick(1, advance);
    clock.tick(5000, advance);
    expect(advance).toHaveBeenCalledTimes(1);
  });
  it('continues from the current admin selection and wraps around', () => {
    expect(nextRideIndex(7, 16)).toBe(8);
    expect(nextRideIndex(15, 16)).toBe(0);
  });
});
