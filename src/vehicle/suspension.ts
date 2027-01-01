import { clamp, v3Dot, type Vec3 } from '../math/vec3.ts';
import type { SuspensionConfig } from './vehicleConfig.ts';

export interface WheelSuspensionInput {
  readonly grounded: boolean;
  readonly hitDistance: number;   // ray origin to contact patch (m)
  readonly hitNormal: Vec3;       // world contact normal
  readonly hardpointVelocity: Vec3;
  readonly wheelRadius: number;
  readonly isFront: boolean;
}

export interface WheelSuspensionOutput {
  readonly grounded: boolean;
  readonly compression: number;      // x_i in [0, restLength]
  readonly compressionVel: number;   // positive = compressing
  readonly suspLength: number;       // restLength - compression
  readonly springForce: number;
  readonly damperForce: number;
  readonly arbForce: number;
  readonly totalSuspForce: number;   // applied along chassis up axis
  readonly normalLoad: number;       // Fz used by tyre model
}

/**
 * Pure 4-wheel suspension + anti-roll bar solver.
 * Wheel order: [0]=FL, [1]=FR, [2]=RL, [3]=RR.
 */
export function solveSuspension(
  inputs: readonly [
    WheelSuspensionInput,
    WheelSuspensionInput,
    WheelSuspensionInput,
    WheelSuspensionInput,
  ],
  chassisUp: Vec3,
  vehicleMassKg: number,
  cfg: SuspensionConfig,
  gravity: number,
): [
  WheelSuspensionOutput,
  WheelSuspensionOutput,
  WheelSuspensionOutput,
  WheelSuspensionOutput,
] {
  const maxForce = cfg.maxSuspForceMult * vehicleMassKg * gravity;

  const compressions: [number, number, number, number] = [0, 0, 0, 0];
  const compVels: [number, number, number, number] = [0, 0, 0, 0];
  const springs: [number, number, number, number] = [0, 0, 0, 0];
  const dampers: [number, number, number, number] = [0, 0, 0, 0];

  for (let i = 0; i < 4; i += 1) {
    const inp = inputs[i]!;
    if (!inp.grounded) continue;

    const suspLen = clamp(inp.hitDistance - inp.wheelRadius, 0, cfg.restLength);
    const x = cfg.restLength - suspLen;
    // Analytical velocity removes finite-difference noise when parked at rest.
    const vComp = -v3Dot(inp.hardpointVelocity, chassisUp);

    const k = inp.isFront ? cfg.springFront : cfg.springRear;
    const c =
      vComp >= 0
        ? inp.isFront
          ? cfg.bumpDampFront
          : cfg.bumpDampRear
        : inp.isFront
          ? cfg.reboundDampFront
          : cfg.reboundDampRear;

    const bsExcess = Math.max(0, x - cfg.bumpStopStart);
    const fBumpStop = cfg.bumpStopCoeff * bsExcess * bsExcess;

    compressions[i] = x;
    compVels[i] = vComp;
    springs[i] = k * x + fBumpStop;
    dampers[i] = c * vComp;
  }

  // Anti-roll bars resist body roll without stiffening pure heave.
  const fArbFront =
    inputs[0].grounded && inputs[1].grounded
      ? cfg.arbFront * (compressions[0] - compressions[1])
      : 0;
  const fArbRear =
    inputs[2].grounded && inputs[3].grounded
      ? cfg.arbRear * (compressions[2] - compressions[3])
      : 0;
  const arbs: [number, number, number, number] = [
    fArbFront === 0 ? 0 : fArbFront,
    fArbFront === 0 ? 0 : -fArbFront,
    fArbRear === 0 ? 0 : fArbRear,
    fArbRear === 0 ? 0 : -fArbRear,
  ];

  const build = (i: number): WheelSuspensionOutput => {
    const inp = inputs[i]!;
    if (!inp.grounded) {
      return {
        grounded: false,
        compression: 0,
        compressionVel: 0,
        suspLength: cfg.restLength,
        springForce: 0,
        damperForce: 0,
        arbForce: 0,
        totalSuspForce: 0,
        normalLoad: 0,
      };
    }

    const raw = springs[i]! + dampers[i]! + arbs[i]!;
    const normalDot = clamp(v3Dot(chassisUp, inp.hitNormal), 0, 1);
    const scaledSusp = clamp(raw, 0, maxForce) * Math.max(cfg.minNormalDot, normalDot);
    const normalLoad = clamp(raw, 0, maxForce) * normalDot;

    return {
      grounded: true,
      compression: compressions[i]!,
      compressionVel: compVels[i]!,
      suspLength: cfg.restLength - compressions[i]!,
      springForce: springs[i]!,
      damperForce: dampers[i]!,
      arbForce: arbs[i]!,
      totalSuspForce: scaledSusp,
      normalLoad,
    };
  };

  return [build(0), build(1), build(2), build(3)];
}
