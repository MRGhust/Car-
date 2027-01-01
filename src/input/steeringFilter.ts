import { clamp } from '../math/vec3.ts';

export interface SteeringFilterState {
  value: number; // normalized [-1, +1] (+1 = left)
}

export function createSteeringFilterState(): SteeringFilterState {
  return { value: 0 };
}

/** Speed-sensitive max wheel lock (32 deg low speed, tapering gently at high speed). */
export function maxSteerAngleForSpeed(speedMs: number, maxMechanicalRad: number): number {
  const speedKmh = Math.abs(speedMs) * 3.6;
  if (speedKmh <= 35) return maxMechanicalRad;
  const t = clamp((speedKmh - 35) / 130, 0, 1);
  const minRatio = 0.44; // ~14 deg at >=165 km/h
  return maxMechanicalRad * (1 - t * (1 - minRatio));
}

/**
 * Pure keyboard steering filter:
 *  - Smooth ramp turning into corners (~3.2 units/s)
 *  - Faster self-centering (~5.5 units/s)
 *  - Immediate counter-steer response (~8.5 units/s) when input opposes current slip or steer sign
 */
export function updateKeyboardSteering(
  state: SteeringFilterState,
  rawTarget: number,
  speedMs: number,
  chassisSpeedLat: number,
  yawRate: number,
  dt: number,
  maxMechanicalRad: number,
): number {
  const target = clamp(rawTarget, -1, 1);
  const current = state.value;
  const diff = target - current;
  if (Math.abs(diff) < 1e-6) {
    return current * (maxSteerAngleForSpeed(speedMs, maxMechanicalRad) / maxMechanicalRad);
  }

  // Counter-steering when player steers opposite to current steer or opposes an active slide/yaw.
  const opposingWheel = target !== 0 && current !== 0 && Math.sign(target) !== Math.sign(current);
  const slidingRight = chassisSpeedLat > 1.2 || yawRate < -0.25;
  const slidingLeft = chassisSpeedLat < -1.2 || yawRate > 0.25;
  const counterSteer =
    opposingWheel || (target > 0 && slidingRight) || (target < 0 && slidingLeft);

  const recentering = target === 0;
  const rate = counterSteer ? 8.5 : recentering ? 5.5 : 3.2;

  const maxStep = rate * dt;
  state.value = Math.abs(diff) <= maxStep ? target : current + Math.sign(diff) * maxStep;

  const speedScale = maxSteerAngleForSpeed(speedMs, maxMechanicalRad) / maxMechanicalRad;
  return state.value * speedScale;
}
