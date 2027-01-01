import { clamp } from '../math/vec3.ts';

export interface GamepadSample {
  readonly connected: boolean;
  readonly throttle: number;
  readonly brake: number;
  readonly steer: number; // -1 (right) .. +1 (left)
  readonly handbrake: number;
  readonly shiftUp: boolean;
  readonly shiftDown: boolean;
  readonly cycleCamera: boolean;
  readonly lookX: number;
  readonly lookY: number;
  readonly anyActive: boolean;
}

const DEADZONE = 0.08;
const RESPONSE_EXPONENT = 1.6;

function applyStickCurve(raw: number): number {
  const abs = Math.abs(raw);
  if (abs <= DEADZONE) return 0;
  const normalized = clamp((abs - DEADZONE) / (1 - DEADZONE), 0, 1);
  return Math.sign(raw) * Math.pow(normalized, RESPONSE_EXPONENT);
}

/** Xbox-layout Gamepad API poller with deadzone, response curve, and dual-rumble. */
export class GamepadInput {
  private prevShiftUp = false;
  private prevShiftDown = false;
  private prevCam = false;
  private lastRumbleMs = 0;

  private getActivePad(): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    const pads = navigator.getGamepads();
    for (const pad of pads) {
      if (pad !== null && pad.connected) return pad;
    }
    return null;
  }

  public sample(): GamepadSample {
    const pad = this.getActivePad();
    if (pad === null) {
      this.prevShiftUp = false;
      this.prevShiftDown = false;
      this.prevCam = false;
      return {
        connected: false,
        throttle: 0,
        brake: 0,
        steer: 0,
        handbrake: 0,
        shiftUp: false,
        shiftDown: false,
        cycleCamera: false,
        lookX: 0,
        lookY: 0,
        anyActive: false,
      };
    }

    const throttle = pad.buttons[7]?.value ?? 0;
    const brake = pad.buttons[6]?.value ?? 0;
    // Standard Gamepad X: -1 is left, +1 is right. Physics steer: +1 is left.
    const steer = -applyStickCurve(pad.axes[0] ?? 0);
    const lookX = applyStickCurve(pad.axes[2] ?? 0);
    const lookY = applyStickCurve(pad.axes[3] ?? 0);
    const handbrake = pad.buttons[0]?.pressed ? 1 : 0; // A

    const rb = pad.buttons[5]?.pressed ?? false; // RB
    const lb = pad.buttons[4]?.pressed ?? false; // LB
    const yBtn = pad.buttons[3]?.pressed ?? false; // Y

    const shiftUp = rb && !this.prevShiftUp;
    const shiftDown = lb && !this.prevShiftDown;
    const cycleCamera = yBtn && !this.prevCam;
    this.prevShiftUp = rb;
    this.prevShiftDown = lb;
    this.prevCam = yBtn;

    const anyActive =
      throttle > 0.02 ||
      brake > 0.02 ||
      Math.abs(steer) > 0.01 ||
      handbrake > 0 ||
      shiftUp ||
      shiftDown ||
      cycleCamera;

    return {
      connected: true,
      throttle: clamp(throttle, 0, 1),
      brake: clamp(brake, 0, 1),
      steer,
      handbrake,
      shiftUp,
      shiftDown,
      cycleCamera,
      lookX,
      lookY,
      anyActive,
    };
  }

  public updateRumble(weak: number, strong: number, nowMs: number): void {
    if (nowMs - this.lastRumbleMs < 80) return;
    const pad = this.getActivePad();
    if (pad === null) return;
    const actuator = (
      pad as Gamepad & {
        vibrationActuator?: {
          playEffect?: (
            type: string,
            params: { duration: number; strongMagnitude: number; weakMagnitude: number },
          ) => Promise<string>;
        };
      }
    ).vibrationActuator;
    if (actuator?.playEffect === undefined) return;
    const w = clamp(weak, 0, 1);
    const s = clamp(strong, 0, 1);
    if (w < 0.04 && s < 0.04) return;
    this.lastRumbleMs = nowMs;
    actuator
      .playEffect('dual-rumble', { duration: 95, weakMagnitude: w, strongMagnitude: s })
      .catch(() => {
        // Ignore browser permission/gesture rejections for haptics.
      });
  }
}
