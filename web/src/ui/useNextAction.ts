import { useMemo } from 'react';
import {
  deriveNextAction,
  describeStopEvent,
  NEXT_ACTION_TEXT,
  useGameStore,
  type NextActionKind,
} from '../store/useGameStore';

export type PromptInput = 'keyboard' | 'touch' | 'gaze';

export interface NextActionView {
  kind: NextActionKind;
  /** The one instruction, in plain words. */
  title: string;
  /** Optional supporting line (countdown, event callout). */
  detail: string | null;
  /** True when the player can do this step themselves (E / tap / gaze). */
  actionable: boolean;
  /** Keyboard hint, desktop only. */
  keyHint: string | null;
  /** Whole seconds until auto-assist does it for them. */
  assistInSec: number | null;
  /** Shown briefly after auto-assist acted. */
  notice: string | null;
  /** Mid-ride event callout, if a stop is in progress. */
  callout: string | null;
}

const ACTIONABLE: NextActionKind[] = ['call', 'glide', 'press', 'shift', 'restart'];

const TOUCH_TITLE: Partial<Record<NextActionKind, string>> = {
  call: 'Call lift',
  glide: 'Step into your spot',
  press: 'Press 1',
  shift: 'Step to new ring',
  restart: 'Ride again',
};

const GAZE_TITLE: Partial<Record<NextActionKind, string>> = {
  call: 'Look at the call button',
  glide: 'Look at the yellow ring',
  press: 'Look at button 1',
  shift: 'Look at your new ring',
};

/**
 * Shared "what do I do now?" model for every HUD (desktop, touch, stereo VR).
 * Selects only primitives / stable references so it never re-renders per frame.
 */
export function useNextAction(input: PromptInput): NextActionView {
  const kind = useGameStore((s) => deriveNextAction(s));
  const task = useGameStore(s => s.task);
  const preArrival = useGameStore((s) => Math.ceil(s.preArrivalSec));
  const currentFloor = useGameStore((s) => s.currentFloor);
  const targetFloor = useGameStore((s) => s.targetFloor);
  const guidanceEnabled = useGameStore((s) => s.guidanceEnabled);
  const stopEvent = useGameStore((s) => s.activeStopEvent);
  const assistInSec = useGameStore((s) => s.assistInSec);
  const notice = useGameStore((s) => s.assistNotice?.message ?? null);

  return useMemo(() => {
    const callout = stopEvent ? describeStopEvent(stopEvent) : null;
    let detail: string | null = null;
    switch (kind) {
      case 'call':
        detail = 'The riders inside will make room for you';
        break;
      case 'arriving':
        detail = guidanceEnabled
          ? `${preArrival}s · Riders inside are making room`
          : `${preArrival}s · Guidance off: watch the doorway`;
        break;
      case 'full':
        detail = `Next car in ${preArrival}s`;
        break;
      case 'glide':
        detail = guidanceEnabled ? 'Follow the yellow ring' : null;
        break;
      case 'ride':
        detail = `Floor ${currentFloor} → ${targetFloor}`;
        break;
      case 'shift':
      case 'watch':
        detail = callout;
        break;
      case 'paused':
        detail = 'Stand by';
        break;
      default:
        detail = null;
    }

    const actionable = ACTIONABLE.includes(kind);
    const title =
      (task && kind !== 'restart' && kind !== 'paused' && task.label) ||
      (input === 'touch' && TOUCH_TITLE[kind]) ||
      (input === 'gaze' && GAZE_TITLE[kind]) ||
      NEXT_ACTION_TEXT[kind];

    return {
      kind,
      title,
      detail,
      actionable,
      keyHint: input === 'keyboard' && actionable ? 'E' : null,
      assistInSec: actionable ? assistInSec : null,
      notice,
      callout,
    };
  }, [kind, task, preArrival, currentFloor, targetFloor, guidanceEnabled, stopEvent, assistInSec, notice, input]);
}
