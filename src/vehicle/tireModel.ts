import { clamp } from '../math/vec3.ts';
import type { TireConfig, TireCurveParams } from './vehicleConfig.ts';

/** Normalized simplified Pacejka Magic Formula curve (peak ~1.0). */
export function pacejkaNormalized(slip: number, p: TireCurveParams): number {
  const x = p.B * slip;
  return Math.sin(p.C * Math.atan(x - p.E * (x - Math.atan(x))));
}

/** Numerically locates the slip value where the curve attains its positive peak. */
export function findCurvePeakSlip(p: TireCurveParams): number {
  let bestSlip = 0.15;
  let bestVal = -Infinity;
  for (let i = 1; i <= 500; i += 1) {
    const s = i * 0.002;
    const v = pacejkaNormalized(s, p);
    if (v > bestVal) {
      bestVal = v;
      bestSlip = s;
    }
  }
  return bestSlip;
}

export interface TireInput {
  readonly vx: number;            // longitudinal wheel-plane speed (m/s)
  readonly vy: number;            // lateral wheel-plane speed (m/s, + right)
  readonly wheelOmega: number;    // rad/s
  readonly wheelRadius: number;   // m
  readonly normalLoad: number;    // Fz (N)
  readonly nominalLoad: number;   // static corner load Fz0 (N)
  readonly cornerMass: number;    // m_corner (kg) for low-speed static stabilization
  readonly surfaceMu: number;
  readonly rollingResistance: number;
  readonly gripStiffnessScale: number;
  readonly handbrakeOrBrakeHold: boolean;
}

export interface TireOutput {
  readonly fx: number;            // longitudinal force on chassis (N)
  readonly fy: number;            // lateral force on chassis (N)
  readonly fRolling: number;      // rolling resistance (N, opposes vx)
  readonly fMax: number;          // friction-ellipse limit (N)
  readonly slipRatio: number;     // kappa
  readonly slipAngle: number;     // alpha (rad)
  readonly driveReactionTorque: number; // torque resisting wheel spin (fx * r)
}

export interface TirePeakCache {
  readonly kappaPeak: number;
  readonly alphaPeak: number;
}

export function createTirePeakCache(cfg: TireConfig): TirePeakCache {
  return {
    kappaPeak: findCurvePeakSlip(cfg.longitudinal),
    alphaPeak: findCurvePeakSlip(cfg.lateral),
  };
}

export function computeEffectiveMu(
  surfaceMu: number,
  normalLoad: number,
  nominalLoad: number,
  cfg: TireConfig,
): number {
  const ratio = (normalLoad - nominalLoad) / Math.max(1, nominalLoad);
  const scale = clamp(1 - cfg.loadSensitivity * ratio, cfg.muScaleMin, cfg.muScaleMax);
  return surfaceMu * scale;
}

export function computeTireForces(
  input: TireInput,
  cfg: TireConfig,
  peaks: TirePeakCache,
): TireOutput {
  if (input.normalLoad <= 0 || input.surfaceMu <= 0) {
    return {
      fx: 0,
      fy: 0,
      fRolling: 0,
      fMax: 0,
      slipRatio: 0,
      slipAngle: 0,
      driveReactionTorque: 0,
    };
  }

  const muEff = computeEffectiveMu(input.surfaceMu, input.normalLoad, input.nominalLoad, cfg);
  const fMax = muEff * input.normalLoad;
  const vWheel = input.wheelOmega * input.wheelRadius;
  const denom = Math.max(Math.abs(input.vx), Math.abs(vWheel), cfg.slipVelEpsilon);

  const kappa = clamp((vWheel - input.vx) / denom, -1.5, 1.5);
  const alpha = clamp(-Math.atan2(input.vy, Math.max(Math.abs(input.vx), cfg.slipVelEpsilon)), -1.4, 1.4);

  const sx = kappa / peaks.kappaPeak;
  const sy = alpha / peaks.alphaPeak;
  const rSlip = Math.hypot(sx, sy);

  let fxDyn = 0;
  let fyDyn = 0;
  if (rSlip > 1e-6) {
    const ux = sx / rSlip;
    const uy = sy / rSlip;
    const wx = ux * ux;
    const wy = uy * uy;
    const bScale = input.gripStiffnessScale;
    const b = (wx * cfg.longitudinal.B + wy * cfg.lateral.B) * bScale;
    const c = wx * cfg.longitudinal.C + wy * cfg.lateral.C;
    const e = wx * cfg.longitudinal.E + wy * cfg.lateral.E;
    const sEq = rSlip * (wx * peaks.kappaPeak + wy * peaks.alphaPeak);
    const phi = pacejkaNormalized(sEq, { B: b, C: c, E: e });
    const mag = Math.min(fMax, fMax * Math.max(0, phi));
    fxDyn = ux * mag;
    fyDyn = uy * mag;
  }

  // Low-speed parking/rest static-friction blend prevents creeping and slip chatter at rest.
  const speed = Math.hypot(input.vx, input.vy);
  let fx = fxDyn;
  let fy = fyDyn;
  if (speed < cfg.lowSpeedBlendMax && Math.abs(vWheel) < cfg.lowSpeedBlendMax) {
    const blendT = input.handbrakeOrBrakeHold
      ? 1 - speed / cfg.lowSpeedBlendMax
      : Math.max(0, 1 - speed / (cfg.lowSpeedBlendMax * 0.5)) * 0.5;
    const kStatic = input.cornerMass / cfg.staticTauS;
    let fsx = -input.vx * kStatic;
    let fsy = -input.vy * kStatic;
    const fMag = Math.hypot(fsx, fsy);
    if (fMag > fMax && fMag > 1e-6) {
      const s = fMax / fMag;
      fsx *= s;
      fsy *= s;
    }
    fx = fxDyn * (1 - blendT) + fsx * blendT;
    fy = fyDyn * (1 - blendT) + fsy * blendT;
    const tot = Math.hypot(fx, fy);
    if (tot > fMax && tot > 1e-6) {
      const s = fMax / tot;
      fx *= s;
      fy *= s;
    }
  }

  const fRolling = -input.rollingResistance * input.normalLoad * Math.tanh(input.vx / 0.5);

  return {
    fx,
    fy,
    fRolling,
    fMax,
    slipRatio: kappa,
    slipAngle: alpha,
    driveReactionTorque: fxDyn * input.wheelRadius,
  };
}
