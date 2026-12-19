import { describe, expect, it } from 'vitest';
import { detectScreenFit, screenChoice, stereoLayout } from './screenFit';

describe('phone stereo display fit', () => {
  it('recognizes either screen orientation and keeps other displays unchanged', () => {
    expect(detectScreenFit(430,932,3)).toBe('14pm');
    expect(detectScreenFit(932,430,3)).toBe('14pm');
    expect(detectScreenFit(402,874,3)).toBe('17');
    expect(detectScreenFit(874,402,3)).toBe('17');
    expect(detectScreenFit(430,932,2)).toBe('standard');
    expect(detectScreenFit(390,844,3)).toBe('standard');
    expect(screenChoice('invalid')).toBe('auto');
    expect(screenChoice(null)).toBe('auto');
    expect(screenChoice('14pm')).toBe('14pm');
  });

  it('matches physical lens centers and image diameters at the same pixel density', () => {
    expect(stereoLayout('17',4)).toEqual({offsetNdc:.04,eyeScale:.84});
    for (const gap of [-10, 0, 3.5, 4, 4.5, 16]) {
      const reference = stereoLayout('17', gap);
      const max = stereoLayout('14pm', gap);
      expect(stereoLayout('standard',gap)).toEqual(reference);
      expect(2796 * (1 + max.offsetNdc) / 2).toBeCloseTo(2622 * (1 + reference.offsetNdc) / 2);
      expect(1290 * max.eyeScale).toBeCloseTo(1206 * reference.eyeScale);
      expect(Math.abs(max.offsetNdc) + max.eyeScale).toBeLessThan(1);
    }
  });
});
