export const ADVANCE_MS = 10000;

export function nextRideIndex(index: number, count: number) {
  return (index + 1) % count;
}

// Advance once per completed run, counting only active foreground time.
export class RideCountdown {
  private remaining = ADVANCE_MS;
  tick(elapsedMs: number, advance: () => void) {
    if (this.remaining > 0) {
      this.remaining = Math.max(0, this.remaining - elapsedMs);
      if (!this.remaining) advance();
    }
    return Math.ceil(this.remaining / 1000);
  }
}
