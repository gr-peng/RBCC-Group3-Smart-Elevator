export interface GamepadInputSnapshot {
  connected: boolean;
  controllerName: string;
  moveForward: number;
  moveStrafe: number;
  snapTurnRad: number;
  buttonAPressed: boolean;
  buttonBPressed: boolean;
}

const DEADZONE = 0.18;
let prevA = false;
let prevB = false;
let snapCooldown = 0;

/**
 * Tier-1 Bluetooth VR Controller / Gamepad polling (`navigator.getGamepads()`).
 * Handles generic ¥25 mini VR Bluetooth joysticks, Xbox/PS gamepads, and Quest/Pico controllers.
 */
export function pollBluetoothGamepad(dt: number): GamepadInputSnapshot {
  if (snapCooldown > 0) snapCooldown = Math.max(0, snapCooldown - dt);

  if (typeof navigator === 'undefined' || !navigator.getGamepads) {
    return {
      connected: false,
      controllerName: '',
      moveForward: 0,
      moveStrafe: 0,
      snapTurnRad: 0,
      buttonAPressed: false,
      buttonBPressed: false,
    };
  }

  const pads = navigator.getGamepads();
  let pad: Gamepad | null = null;
  for (let i = 0; i < pads.length; i++) {
    if (pads[i] && pads[i]!.connected) {
      pad = pads[i];
      break;
    }
  }

  if (!pad) {
    prevA = false;
    prevB = false;
    return {
      connected: false,
      controllerName: '',
      moveForward: 0,
      moveStrafe: 0,
      snapTurnRad: 0,
      buttonAPressed: false,
      buttonBPressed: false,
    };
  }

  const ax0 = Math.abs(pad.axes[0] ?? 0) > DEADZONE ? (pad.axes[0] ?? 0) : 0;
  const ax1 = Math.abs(pad.axes[1] ?? 0) > DEADZONE ? (pad.axes[1] ?? 0) : 0;
  const ax2 = Math.abs(pad.axes[2] ?? 0) > DEADZONE ? (pad.axes[2] ?? 0) : 0;

  let snapTurnRad = 0;
  if (Math.abs(ax2) > 0.65 && snapCooldown <= 0) {
    snapTurnRad = ax2 > 0 ? -Math.PI / 6 : Math.PI / 6; // 30° comfort snap-turn
    snapCooldown = 0.32;
  }

  // Primary trigger / Button A (covers standard gamepad button 0, 2, 6, 7 & mini VR controllers)
  const currA = Boolean(
    pad.buttons[0]?.pressed || pad.buttons[6]?.pressed || pad.buttons[7]?.pressed,
  );
  const currB = Boolean(pad.buttons[1]?.pressed || pad.buttons[3]?.pressed);

  const buttonAPressed = currA && !prevA;
  const buttonBPressed = currB && !prevB;
  prevA = currA;
  prevB = currB;

  return {
    connected: true,
    controllerName: pad.id.slice(0, 32),
    moveForward: -ax1,
    moveStrafe: ax0,
    snapTurnRad,
    buttonAPressed,
    buttonBPressed,
  };
}
