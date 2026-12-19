export type ScreenFit = 'standard' | '17' | '14pm';
export type ScreenChoice = 'auto' | Exclude<ScreenFit, 'standard'>;
export const screenNames: Record<ScreenFit, string> = {
  standard: 'Standard', '17': 'iPhone 17', '14pm': '14 Pro Max',
};
export const DEFAULT_GAP = 4;
export const GAP_STEP = .5;

export function clampGap(value: number) {
  return Math.min(16, Math.max(-10, Math.round(value / GAP_STEP) * GAP_STEP));
}

export function readGap(key: string): number | undefined {
  try {
    const value = localStorage.getItem(key);
    if (value?.trim() && Number.isFinite(Number(value))) return clampGap(Number(value));
  } catch { /* Storage may be disabled. */ }
}

export function screenChoice(value: string | null): ScreenChoice {
  return value === '17' || value === '14pm' ? value : 'auto';
}

// Match the display geometry, not a model name inferred from the user agent.
// screen dimensions survive rotation and Chrome's toolbar resizing the viewport.
export function detectScreenFit(width: number, height: number, dpr: number): ScreenFit {
  if (dpr !== 3) return 'standard';
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  if (short === 430 && long === 932) return '14pm';
  if (short === 402 && long === 874) return '17';
  return 'standard';
}

export function stereoLayout(fit: ScreenFit, gapPct: number) {
  // Both displays are 460 ppi. Match the iPhone 17's physical image spacing
  // and circular aperture, leaving virtual camera IPD and FOV independent.
  const gap = gapPct / 100;
  const scale = Math.max(.68, Math.min(.84, .96 - Math.abs(gap)));
  return fit === '14pm'
    ? { offsetNdc: (1 + gap) * (2622 / 2796) - 1, eyeScale: scale * (1206 / 1290) }
    : { offsetNdc: gap, eyeScale: scale };
}
