import { clamp } from '../math/vec3.ts';
import type { AssistPreset } from './vehicleConfig.ts';

export interface AssistOutput {
  readonly throttleScale: number;
  readonly brakeScale: readonly [number, number, number, number];
  readonly escYawTorque: number; // Nm around world +Y
}

export function computeAssists(
  preset: AssistPreset,
  slipRatios: readonly [number, number, number, number],
  chassisSpeedLong: number,
  chassisSpeedLat: number,
  yawRate: number,
  steerAngleRad: number,
  wheelbase: number,
  handbrake: number,
): AssistOutput {
  const hbActive = handbrake > 0.2;

  // ABS modulates brake torque per wheel if longitudinal braking slip exceeds threshold.
  const brakeScale: [number, number, number, number] = [1, 1, 1, 1];
  if (preset.absEnabled && Math.abs(chassisSpeedLong) > 1.5) {
    for (let i = 0; i < 4; i += 1) {
      // Do not ABS-release rear wheels during handbrake turns.
      if (hbActive && i >= 2) continue;
      if (slipRatios[i]! < -preset.absTargetSlip * 1.05) {
        brakeScale[i] = 0.2;
      }
    }
  }

  // TCS reduces throttle under excessive positive wheelspin (disabled on handbrake).
  let throttleScale = 1;
  if (preset.tcsEnabled && !hbActive && chassisSpeedLong > 0.5) {
    let maxSlip = 0;
    for (let i = 0; i < 4; i += 1) {
      if (slipRatios[i]! > maxSlip) maxSlip = slipRatios[i]!;
    }
    if (maxSlip > preset.tcsTargetSlip) {
      const excess = maxSlip - preset.tcsTargetSlip;
      throttleScale = clamp(1 - excess * 2.2, 0.2, 1);
    }
  }

  // ESC applies gentle yaw damping torque toward neutral bicycle-model yaw rate.
  let escYawTorque = 0;
  if (preset.escEnabled && !hbActive && chassisSpeedLong > 6.0) {
    const bodySlip = Math.atan2(chassisSpeedLat, Math.abs(chassisSpeedLong));
    if (Math.abs(bodySlip) > preset.escSlipThresholdRad) {
      const targetYawRate = (chassisSpeedLong / Math.max(0.5, wheelbase)) * Math.tan(steerAngleRad);
      const yawErr = targetYawRate - yawRate;
      const strength = clamp(
        (Math.abs(bodySlip) - preset.escSlipThresholdRad) / 0.25,
        0,
        1,
      );
      escYawTorque = clamp(yawErr * preset.escYawGain * strength, -2800, 2800);
    }
  }

  return { throttleScale, brakeScale, escYawTorque };
}
