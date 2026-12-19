import { connectedPad } from './GamepadController';

export const commands = {
  next: 'Confirm', center: 'Recenter', guide: 'Guidance',
  up: 'Forward', down: 'Back', left: 'Left', right: 'Right',
} as const;
export type Command = keyof typeof commands;
export type Bindings = Partial<Record<string, Command>>;
export type Motion = { x: number; y: number };
const defaults: Bindings = {
  'click': 'next', 'pad:0': 'next', 'pad:6': 'next', 'pad:7': 'next',
  'pad:1': 'guide', 'pad:2': 'center',
  'pad:12': 'up', 'pad:13': 'down', 'pad:14': 'left', 'pad:15': 'right',
  'key:Space': 'next', 'key:Enter': 'next', 'key:NumpadEnter': 'next',
  'key:KeyE': 'next', 'key:MediaPlayPause': 'next',
  'key:KeyG': 'guide', 'key:KeyR': 'center',
  'key:ArrowUp': 'up', 'key:ArrowDown': 'down', 'key:ArrowLeft': 'left', 'key:ArrowRight': 'right',
  'key:KeyW': 'up', 'key:KeyS': 'down', 'key:KeyA': 'left', 'key:KeyD': 'right',
};
const storageKey = 'sm.vr.sc-b03.bindings.v1';
export function readBindings(): Bindings {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    const result: Bindings = {};
    for (const [key, value] of Object.entries(saved)) {
      if (/^(pad:\d+|key:\w+)$/.test(key) && typeof value === 'string' &&
          Object.prototype.hasOwnProperty.call(commands, value)) result[key] = value as Command;
    }
    return result;
  } catch {
    return {};
  }
}

export function saveBindings(bindings: Bindings) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(bindings));
  } catch { /* Session bindings still work in private browsing. */ }
}

export function resolveCommand(token: string, bindings: Bindings) {
  return bindings[token] ?? defaults[token];
}

export function keyToken(e: KeyboardEvent): string | null {
  if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return null;
  let code = e.code;
  if (!code || code === 'Unidentified') {
    code = e.key === ' ' ? 'Space' : /^[a-z]$/i.test(e.key) ? 'Key' + e.key.toUpperCase() : e.key;
  }
  // Never trap system navigation, editing shortcuts or volume controls.
  return /^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Space|Enter|NumpadEnter|Media(PlayPause|TrackNext|TrackPrevious))$/.test(code)
    ? 'key:' + code : null;
}

type Signal = (token: string, command: Command | undefined) => void;
export class RemoteInput {
  private buttons = new Set<string>();
  private keys = new Map<string, number>();
  private device = '';
  private lastAction = -Infinity;
  private armed = false;

  constructor(private bindings: Bindings, private emit: Signal, private testing = false) {}

  reset() {
    this.keys.clear();
    this.buttons.clear();
    this.device = '';
    this.armed = false;
  }

  private press(token: string, now: number) {
    const command = resolveCommand(token, this.bindings);
    // A hybrid HID may report a click and a gamepad edge for the same trigger.
    if (!this.testing && (command === 'next' || command === 'center' || command === 'guide')) {
      if (now - this.lastAction < 220) return;
      this.lastAction = now;
    }
    this.emit(token, command);
  }

  click(now: number) {
    this.press('click', now);
  }

  key(token: string, down: boolean, repeat: boolean, now: number) {
    if (!down) return this.keys.delete(token);
    const first = !this.keys.has(token);
    this.keys.set(token, now);
    if (first && !repeat) this.press(token, now);
  }

  sample(pad: Gamepad | null, now: number): Motion {
    const id = pad ? pad.index + ':' + pad.id : '';
    if (this.device !== id) {
      this.device = id;
      this.buttons.clear();
      this.armed = this.testing;
    }
    const pressed = new Set<string>();
    if (pad) {
      pad.buttons.forEach((button, i) => {
        if (!button.pressed && !(button.value > 0.55)) return;
        const token = 'pad:' + i;
        if (this.armed && !this.buttons.has(token)) this.press(token, now);
        pressed.add(token);
      });
    }
    const x = pad?.axes[0] ?? 0;
    const y = -(pad?.axes[1] ?? 0);
    const r = Math.hypot(x, y);
    // Require neutral once after launch or reconnect. Never play a held test press.
    if (!pressed.size && r <= 0.2) this.armed = true;
    this.buttons = pressed;
    const scale = this.armed && r > 0.2 ? Math.min(1, (r - 0.2) / 0.8) / r : 0;
    const held = new Set<Command>();
    const add = (token: string) => {
      const cmd = resolveCommand(token, this.bindings);
      if (cmd) held.add(cmd);
    };
    if (this.armed) pressed.forEach(add);
    for (const [token, time] of this.keys) {
      // Some Bluetooth keyboards disappear without sending keyup.
      if (now - time > 1500) this.keys.delete(token);
      else add(token);
    }
    const dx = x * scale + Number(held.has('right')) - Number(held.has('left'));
    const dy = y * scale + Number(held.has('up')) - Number(held.has('down'));
    const len = Math.max(1, Math.hypot(dx, dy));
    return { x: dx / len, y: dy / len };
  }
}

/** Same event path for the test surface and the phone's stereo game. No server relay. */
export function listenRemote(
  bindings: Bindings, testing: boolean, onSignal: Signal,
  onMove: (motion: Motion, pad: Gamepad | null) => void,
) {
  const remote = new RemoteInput(bindings, onSignal, testing);
  let frame = 0;
  let active = !document.hidden;
  function poll() {
    if (!active) return;
    const pad = connectedPad();
    onMove(remote.sample(pad, performance.now()), pad);
    frame = requestAnimationFrame(poll);
  }
  function pause() {
    active = false;
    cancelAnimationFrame(frame);
    remote.reset();
    onMove({ x: 0, y: 0 }, null);
  }
  function resume() {
    if (active || document.hidden) return;
    active = true;
    poll();
  }
  function visibility() {
    if (document.hidden) pause();
    else resume();
  }
  function key(e: KeyboardEvent) {
    if (!active || (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable=true]'))) return;
    const token = keyToken(e);
    if (!token || (!testing && !resolveCommand(token, bindings))) return;
    e.preventDefault();
    e.stopPropagation();
    remote.key(token, e.type === 'keydown', e.repeat, performance.now());
  }
  function click(e: MouseEvent) {
    if (!active || e.button !== 0 || !(e.target instanceof Element)) return;
    // AssistiveTouch may synthesize a touch click. Accept both, but leave the menu alone.
    if (!e.target.closest(testing ? '[data-remote-test]' : '[data-remote-scene]')) return;
    e.preventDefault();
    e.stopPropagation();
    remote.click(performance.now());
  }
  window.addEventListener('keydown', key, true);
  window.addEventListener('keyup', key, true);
  window.addEventListener('click', click, true);
  window.addEventListener('blur', pause);
  window.addEventListener('focus', resume);
  document.addEventListener('visibilitychange', visibility);
  poll();
  return () => {
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('keyup', key, true);
    window.removeEventListener('click', click, true);
    window.removeEventListener('blur', pause);
    window.removeEventListener('focus', resume);
    document.removeEventListener('visibilitychange', visibility);
    active = false;
    cancelAnimationFrame(frame);
  };
}
