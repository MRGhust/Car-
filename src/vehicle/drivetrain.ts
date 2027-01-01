import { clamp } from '../math/vec3.ts';
import type { DrivetrainConfig } from './vehicleConfig.ts';

export interface DrivetrainState {
  gear: number;         // -1 = R, 0 = N, 1..6 = forward
  rpm: number;
  shiftTimerS: number;
  pendingGear: number | null;
}

export interface DrivetrainStepInput {
  readonly throttle: number;     // 0..1 (post-TCS)
  readonly brake: number;        // 0..1
  readonly handbrake: number;    // 0..1
  readonly shiftUp: boolean;
  readonly shiftDown: boolean;
  readonly autoTransmission: boolean;
  readonly vehicleSpeedLong: number; // signed forward speed (m/s)
  readonly wheelOmegas: readonly [number, number, number, number];
  readonly dt: number;
}

export interface DrivetrainOutput {
  readonly driveTorques: [number, number, number, number]; // Nm per wheel (+ fwd)
  readonly brakeTorques: [number, number, number, number]; // Nm per wheel (>= 0)
  readonly rearDriveConnected: boolean;
  readonly gear: number;
  readonly rpm: number;
  readonly engineTorque: number;
}

export function createDrivetrainState(): DrivetrainState {
  return {
    gear: 1,
    rpm: 1000,
    shiftTimerS: 0,
    pendingGear: null,
  };
}

export function sampleTorqueCurve(rpm: number, cfg: DrivetrainConfig): number {
  const pts = cfg.torqueCurve;
  const r = clamp(rpm, cfg.idleRpm, cfg.redlineRpm);
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    if (r >= p0[0] && r <= p1[0]) {
      const t = (r - p0[0]) / Math.max(1, p1[0] - p0[0]);
      return p0[1] + (p1[1] - p0[1]) * t;
    }
  }
  return pts[pts.length - 1]![1];
}

export function gearRatioFor(gear: number, cfg: DrivetrainConfig): number {
  if (gear === -1) return cfg.reverseRatio;
  if (gear >= 1 && gear <= cfg.gearRatios.length) {
    return cfg.gearRatios[gear - 1]!;
  }
  return 0;
}

export function stepDrivetrain(
  state: DrivetrainState,
  input: DrivetrainStepInput,
  cfg: DrivetrainConfig,
): DrivetrainOutput {
  const rearDriveConnected = input.handbrake < 0.2;

  // Handle manual shift requests.
  if (state.shiftTimerS <= 0) {
    if (input.shiftUp && state.gear < cfg.gearRatios.length) {
      state.pendingGear = state.gear === 0 ? 1 : state.gear + 1;
      state.shiftTimerS = cfg.shiftTimeS;
    } else if (input.shiftDown && state.gear > -1) {
      state.pendingGear = state.gear === 1 && input.autoTransmission ? 1 : state.gear - 1;
      state.shiftTimerS = cfg.shiftTimeS;
    }
  }

  // Q7: Auto-engage reverse in auto mode when stopped and holding brake.
  let effThrottle = input.throttle;
  let effBrake = input.brake;
  if (input.autoTransmission && state.shiftTimerS <= 0) {
    if (state.gear >= 1 && input.vehicleSpeedLong < 0.5 && input.brake > 0.15 && input.throttle < 0.05) {
      state.gear = -1;
    } else if (state.gear === -1) {
      if (input.vehicleSpeedLong > -0.5 && input.throttle > 0.15 && input.brake < 0.05) {
        state.gear = 1;
      } else {
        // While reversing, brake key acts as reverse throttle and throttle key brakes forward.
        effThrottle = input.brake;
        effBrake = input.throttle;
      }
    }
  } else if (state.gear === -1) {
    effThrottle = input.brake;
    effBrake = input.throttle;
  }

  if (state.shiftTimerS > 0) {
    state.shiftTimerS -= input.dt;
    if (state.shiftTimerS <= 0 && state.pendingGear !== null) {
      state.gear = state.pendingGear;
      state.pendingGear = null;
      state.shiftTimerS = 0;
    }
  }

  const frontAvg = 0.5 * (input.wheelOmegas[0] + input.wheelOmegas[1]);
  const rearAvg = 0.5 * (input.wheelOmegas[2] + input.wheelOmegas[3]);
  const wheelAvg = rearDriveConnected
    ? frontAvg * cfg.frontTorqueSplit + rearAvg * (1 - cfg.frontTorqueSplit)
    : frontAvg;

  const ratio = gearRatioFor(state.gear, cfg);
  const wheelRpm = Math.abs(wheelAvg * ratio * cfg.finalDrive) * (60 / (2 * Math.PI));
  const minClutchRpm = effThrottle > 0.05 ? cfg.launchRpm : cfg.idleRpm;
  state.rpm = clamp(Math.max(minClutchRpm, wheelRpm), cfg.idleRpm, cfg.redlineRpm);

  // Automatic sequential shifts.
  if (input.autoTransmission && state.shiftTimerS <= 0 && state.gear >= 1) {
    if (state.rpm >= cfg.upshiftRpm && state.gear < cfg.gearRatios.length) {
      state.pendingGear = state.gear + 1;
      state.shiftTimerS = cfg.shiftTimeS;
    } else if (wheelRpm < cfg.downshiftRpm && state.gear > 1) {
      state.pendingGear = state.gear - 1;
      state.shiftTimerS = cfg.shiftTimeS;
    }
  }

  // Engine torque with soft rev limiter and shift cut.
  let engineTorque = 0;
  if (state.shiftTimerS <= 0 && ratio !== 0) {
    const peakAvail = sampleTorqueCurve(state.rpm, cfg);
    const limiter =
      state.rpm > cfg.limiterStartRpm
        ? clamp(1 - (state.rpm - cfg.limiterStartRpm) / (cfg.redlineRpm - cfg.limiterStartRpm), 0, 1)
        : 1;
    engineTorque = peakAvail * effThrottle * limiter - cfg.engineBrakeTorque * (1 - effThrottle);
    if (state.rpm <= cfg.idleRpm + 20 && effThrottle <= 0.02) {
      engineTorque = 0;
    }
  }

  const totalWheelTorque = engineTorque * ratio * cfg.finalDrive * cfg.efficiency;

  // Hydraulic handbrake disconnects rear axle from AWD center coupling.
  const frontShare = rearDriveConnected ? cfg.frontTorqueSplit : 1.0;
  const rearShare = rearDriveConnected ? 1.0 - cfg.frontTorqueSplit : 0.0;
  const tFrontAxle = totalWheelTorque * frontShare;
  const tRearAxle = totalWheelTorque * rearShare;

  // Light viscous LSD torque transfer across each axle and between front/rear.
  const dFront = (input.wheelOmegas[0] - input.wheelOmegas[1]) * cfg.lsdAxleViscous;
  const dRear = rearDriveConnected
    ? (input.wheelOmegas[2] - input.wheelOmegas[3]) * cfg.lsdAxleViscous
    : 0;
  const dCenter = rearDriveConnected
    ? (frontAvg - rearAvg) * cfg.lsdCenterViscous
    : 0;

  const driveTorques: [number, number, number, number] = [
    tFrontAxle * 0.5 - dFront - dCenter * 0.5,
    tFrontAxle * 0.5 + dFront - dCenter * 0.5,
    tRearAxle * 0.5 - dRear + dCenter * 0.5,
    tRearAxle * 0.5 + dRear + dCenter * 0.5,
  ];

  const bF = effBrake * cfg.brakeTorqueFront;
  const bR = Math.max(effBrake * cfg.brakeTorqueRear, input.handbrake * cfg.handbrakeTorque);

  return {
    driveTorques,
    brakeTorques: [bF, bF, bR, bR],
    rearDriveConnected,
    gear: state.gear,
    rpm: state.rpm,
    engineTorque,
  };
}
