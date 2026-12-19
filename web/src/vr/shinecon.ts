import { connectedPad } from './GamepadController';

export const commands = {
  next: 'Confirm', center: 'Recenter', guide: 'Guidance',
  up: 'Forward', down: 'Back', left: 'Left', right: 'Right',
} as const;
export type Command = keyof typeof commands;
export type Bindings = Partial<Record<string, Command>>;
export type Motion = { x: number; y: number };
export function direction({ x, y }: Motion) {
  if (Math.hypot(x, y) < 0.05) return '';
  return ['Forward ↑','Forward right ↗','Right →','Back right ↘','Back ↓','Back left ↙','Left ←','Forward left ↖']
    [(Math.round(Math.atan2(x, y) / (Math.PI / 4)) + 8) % 8];
}
const defaults: Bindings = {
  'stick:S': 'up', 'stick:W': 'down', 'stick:side': 'next',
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
  if (e.keyCode === 179 || /^(MediaPlay|MediaPause|MediaPlayPause)$/.test(e.key)) return 'key:MediaPlayPause';
  let code = e.code;
  if (!code || code === 'Unidentified') {
    code = e.key === ' ' ? 'Space' : /^[a-z]$/i.test(e.key) ? 'Key' + e.key.toUpperCase() : e.key;
  }
  // Never trap system navigation, editing shortcuts or volume controls.
  return /^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Space|Enter|NumpadEnter|Media(PlayPause|TrackNext|TrackPrevious))$/.test(code)
    ? 'key:' + code : null;
}

type Signal = (token: string, command: Command | undefined) => void;

// This SC-B03 reports one short letter per direction and C for neutral.
// The keyboard keyup immediately following a letter is not stick release.
export class PhoneInput {
  onSide?: (dir: -1 | 0 | 1) => void;
  private sideSource?: 'letters' | 'axes';
  private beginSide(source: 'letters' | 'axes', dir: -1 | 1, fallback: () => void) {
    if (!this.onSide) return fallback();
    if (this.sideSource) return;
    this.sideSource = source;
    this.onSide(dir);
  }
  private endSide(source: 'letters' | 'axes') {
    if (this.sideSource !== source) return;
    this.sideSource = undefined;
    this.onSide?.(0);
  }
  // Letter reports and continuous axes have independent release signals.
  private letters: 'neutral' | 'walking' | 'latched' = 'neutral';
  private axes: 'neutral' | 'walking' | 'latched' = 'neutral';
  reset() {
    this.letters = this.axes = 'neutral';
    this.sideSource = undefined;
  }

  // A sideways push cannot also strafe or turn. When changing direction
  // during a walk, require a trip through the dead zone before confirming.
  motion({x, y}: Motion, confirm: () => void): Motion {
    const stopped = {x:0, y:0};
    if (Math.hypot(x, y) < .15) {
      this.axes = 'neutral';
      this.endSide('axes');
      return stopped;
    }
    if (this.axes === 'latched') return stopped;
    if (Math.abs(y) > .18 && Math.abs(y) >= Math.abs(x)) {
      this.axes = 'walking';
      return {x:0, y};
    }
    if (Math.abs(x) >= .6 && Math.abs(y) < .35) {
      const fire = this.axes === 'neutral';
      this.axes = 'latched';
      if (fire) this.beginSide('axes', x < 0 ? -1 : 1, confirm);
    }
    return stopped;
  }

  onUnbound?: (token: string) => void;
  onStick?: (letter: string) => void;
  token(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return null;
    // On iOS a physical key may arrive with an IME keycode or only a
    // printable character. Accept just the controller alphabet in that case.
    const code = e.code || '';
    const letter = /^[sawdc]$/i.test(e.key) ? e.key.toUpperCase()
      : /^Key[SAWDC]$/.test(code) ? code.slice(-1) : String.fromCharCode(e.keyCode);
    return /^[SAWDC]$/.test(letter) ? 'key:Key' + letter : keyToken(e);
  }
  stick(remote: RemoteInput, token: string, down: boolean, now: number) {
    if (!/^key:Key[SAWDC]$/.test(token)) return false;
    if (down) {
      const key = token.slice(-1);
      this.onStick?.(key);
      const side = key === 'A' || key === 'D';
      const fire = side && this.letters === 'neutral';
      if (key === 'C') this.letters = 'neutral';
      else if (side) this.letters = 'latched';
      else if (this.letters !== 'latched') this.letters = 'walking';
      for (const dir of 'SW') {
        remote.key('stick:' + dir, key === dir && this.letters === 'walking', false, now);
      }
      if (key === 'C') this.endSide('letters');
      if (fire) this.beginSide('letters', key === 'D' ? -1 : 1, () => remote.side(now));
    }
    return true;
  }

  // Some iOS keyboard layouts deliver text but no usable keydown. Consume
  // only single game codes. Do not forward text, pasted data or compositions.
  text(remote: RemoteInput, char: string, now: number, testing = false) {
    const token = /^[a-z]$/i.test(char) ? 'key:Key' + char.toUpperCase() :
      /^[0-9]$/.test(char) ? 'key:Digit' + char : null;
    if (token) {
      if (!testing && this.stick(remote, token, true, now)) return;
      remote.key(token, true, false, now);
      remote.key(token, false, false, now);
    } else if (char === ' ' || char === '\n') remote.click(now);
  }
}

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

  side(now: number) {
    this.press('stick:side', now);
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
      if (now - time > (token.startsWith('stick:') ? 5000 : 1500)) this.keys.delete(token);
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
  phone?: PhoneInput,
  inGame = false,
) {
  const remote = new RemoteInput(bindings, onSignal, testing);
  let frame = 0;
  let active = !document.hidden;
  const receiver = phone ? document.createElement('input') : null;
  const focusStick = () => {
    if (receiver && !document.hidden && document.activeElement !== receiver) {
      receiver.focus({preventScroll:true});
    }
  };
  if (phone && receiver) {
    receiver.type = 'text';
    receiver.inputMode = 'none';
    receiver.tabIndex = -1;
    receiver.autocomplete = 'off';
    receiver.autocapitalize = 'off';
    receiver.spellcheck = false;
    receiver.setAttribute('autocorrect','off');
    receiver.setAttribute('aria-label','SC-B03 controller input');
    receiver.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;font-size:16px;opacity:0;pointer-events:none';
    receiver.oninput = event => {
      const char = receiver.value;
      receiver.value = '';
      if (active && (event as InputEvent).inputType === 'insertText') {
        phone.text(remote, char, performance.now(), testing);
      }
    };
    document.body.appendChild(receiver);
    focusStick();
  }
  function poll() {
    if (!active) return;
    const pad = connectedPad();
    const now = performance.now();
    const motion = remote.sample(pad, now);
    onMove(phone && !testing ? phone.motion(motion, () => remote.side(now)) : motion, pad);
    frame = requestAnimationFrame(poll);
  }
  function pause() {
    active = false;
    phone?.reset();
    cancelAnimationFrame(frame);
    remote.reset();
    onMove({ x: 0, y: 0 }, null);
  }
  function resume() {
    if (active || document.hidden) return;
    active = true;
    focusStick();
    poll();
  }
  function visibility() {
    if (document.hidden) pause();
    else resume();
  }
  function key(e: KeyboardEvent) {
    if (!active || (e.target !== receiver && e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable=true]'))) return;
    const token = phone ? phone.token(e) : keyToken(e);
    if (!token) return;
    if (phone && token.startsWith('key:Media')) {
      e.preventDefault();
      return;
    }
    const stick = !testing && phone?.stick(remote, token, e.type === 'keydown', performance.now());
    if (!stick && !testing && !resolveCommand(token, bindings)) {
      if (e.type === 'keydown') phone?.onUnbound?.(token);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (stick) return;
    remote.key(token, e.type === 'keydown', e.repeat, performance.now());
  }
  function click(e: MouseEvent) {
    if (!active || (!phone && e.button !== 0) || !(e.target instanceof Element)) return;
    // AssistiveTouch may synthesize a touch click. Accept both, but leave the menu alone.
    if (!e.target.closest(testing ? '[data-remote-test]' : '[data-remote-scene]')) {
      if (!phone || !testing || e.target.closest('a,button,input,textarea,select')) return;
    }
    e.preventDefault();
    e.stopPropagation();
    focusStick();
    if (!phone || !inGame) remote.click(performance.now());
  }
  window.addEventListener('keydown', key, true);
  window.addEventListener('keyup', key, true);
  window.addEventListener('click', click, true);
  if (phone) window.addEventListener('auxclick', click, true);
  window.addEventListener('blur', pause);
  window.addEventListener('focus', resume);
  document.addEventListener('visibilitychange', visibility);
  poll();
  return () => {
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('keyup', key, true);
    window.removeEventListener('click', click, true);
    window.removeEventListener('auxclick', click, true);
    window.removeEventListener('blur', pause);
    window.removeEventListener('focus', resume);
    document.removeEventListener('visibilitychange', visibility);
    receiver?.remove();
    active = false;
    cancelAnimationFrame(frame);
  };
}
