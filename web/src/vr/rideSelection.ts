export type Side = -1 | 1;
export const HOLD_MS = 5000;
export const ADVANCE_MS = 10000;
export const CHOICE_MS = 4000;

export type RideView = {
  held: Side | null;
  progress: number;
  choice: number | null;
  seconds: number;
};

export function wrapRide(index: number, count: number) {
  return ((index % count) + count) % count;
}

/** Use elapsed foreground time. Releasing a long hold never confirms a ride action. */
export class RideSelection {
  private held: Side | null = null;
  private holdStarted = 0;
  private elapsed = 0;
  private choice: number | null = null;
  private deadline: number | null = null;
  private finished = false;
  private locked = false;

  constructor(readonly index: number, readonly count: number, private start: (index: number) => void) {}

  private go(index: number) {
    if (this.locked) return;
    this.locked = true;
    this.start(wrapRide(index,this.count));
  }

  finish() {
    if (this.finished) return;
    this.finished = true;
    if (this.choice === null) this.deadline = this.elapsed + ADVANCE_MS;
  }

  get selecting() { return this.choice !== null; }
  get busy() { return this.held !== null || this.selecting || this.locked; }

  confirm(action: () => void) {
    if (this.held || this.locked) return;
    if (this.choice !== null) this.go(this.choice);
    else if (this.finished) this.go(this.index + 1);
    else action();
  }

  side(dir: Side | 0, action: () => void) {
    if (this.locked) return;
    if (dir !== 0) {
      if (!this.held) {
        this.held = dir;
        this.holdStarted = this.elapsed;
        this.browse(dir);
      }
      return;
    }
    if (!this.held) return;
    this.held = null;
    if (this.choice !== null) this.deadline = this.elapsed + CHOICE_MS;
    else this.confirm(action);
  }

  private browse(dir: Side) {
    if (this.choice === null) return;
    this.choice = wrapRide(this.choice + dir, this.count);
    this.deadline = null;
  }

  cancelHold() {
    if (this.held && this.choice !== null) this.deadline = this.elapsed + CHOICE_MS;
    this.held = null;
  }

  tick(ms: number): RideView {
    this.elapsed += Math.max(0, ms);
    const duration = this.held ? this.elapsed - this.holdStarted : 0;
    if (this.held && this.choice === null && duration >= HOLD_MS) {
      this.choice = wrapRide(this.index + this.held, this.count);
      this.deadline = null;
    }
    if (!this.held && this.deadline !== null && this.elapsed >= this.deadline) {
      this.go(this.choice ?? this.index + 1);
    }
    return {
      held: this.held,
      progress: Math.min(1,duration / HOLD_MS),
      choice: this.choice,
      seconds: this.deadline === null ? 0 : Math.max(0,Math.ceil((this.deadline-this.elapsed)/1000)),
    };
  }
}
