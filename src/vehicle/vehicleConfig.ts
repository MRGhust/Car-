import type { AssistPresetName } from '../app/urlParams.ts';

export interface SuspensionConfig {
  readonly restLength: number;
  readonly springFront: number;
  readonly springRear: number;
  readonly bumpDampFront: number;
  readonly bumpDampRear: number;
  readonly reboundDampFront: number;
  readonly reboundDampRear: number;
  readonly arbFront: number;
  readonly arbRear: number;
  readonly bumpStopStart: number;
  readonly bumpStopCoeff: number;
  readonly maxSuspForceMult: number;
  readonly minNormalDot: number;
}

export interface TireCurveParams {
  readonly B: number;
  readonly C: number;
  readonly E: number;
}

export interface TireConfig {
  readonly longitudinal: TireCurveParams;
  readonly lateral: TireCurveParams;
  readonly loadSensitivity: number;
  readonly muScaleMin: number;
  readonly muScaleMax: number;
  readonly slipVelEpsilon: number;
  readonly lowSpeedBlendMax: number;
  readonly staticTauS: number;
  readonly wheelInertia: number;
}

export interface DrivetrainConfig {
  readonly idleRpm: number;
  readonly redlineRpm: number;
  readonly limiterStartRpm: number;
  readonly launchRpm: number;
  readonly upshiftRpm: number;
  readonly downshiftRpm: number;
  readonly shiftTimeS: number;
  readonly finalDrive: number;
  readonly reverseRatio: number;
  readonly gearRatios: readonly number[];
  readonly efficiency: number;
  readonly frontTorqueSplit: number;
  readonly lsdAxleViscous: number;
  readonly lsdCenterViscous: number;
  readonly engineBrakeTorque: number;
  readonly brakeTorqueFront: number;
  readonly brakeTorqueRear: number;
  readonly handbrakeTorque: number;
  readonly torqueCurve: readonly (readonly [number, number])[];
}

export interface AeroConfig {
  readonly airDensity: number;
  readonly dragArea: number;
  readonly downforceArea: number;
  readonly downforceFrontRatio: number;
}

export interface AssistPreset {
  readonly name: AssistPresetName;
  readonly absEnabled: boolean;
  readonly absTargetSlip: number;
  readonly tcsEnabled: boolean;
  readonly tcsTargetSlip: number;
  readonly escEnabled: boolean;
  readonly escSlipThresholdRad: number;
  readonly escYawGain: number;
}

export interface VehicleConfig {
  readonly gravity: number;
  readonly maxMechanicalSteerRad: number;
  readonly ackermannFactor: number;
  readonly wheelSubsteps: number;
  readonly suspension: SuspensionConfig;
  readonly tire: TireConfig;
  readonly drivetrain: DrivetrainConfig;
  readonly aero: AeroConfig;
}

export const VEHICLE_CONFIG: VehicleConfig = {
  gravity: 9.81,
  maxMechanicalSteerRad: (32 * Math.PI) / 180,
  ackermannFactor: 0.45,
  wheelSubsteps: 4,
  suspension: {
    restLength: 0.26,
    springFront: 34000,
    springRear: 31000,
    bumpDampFront: 2710,    // zeta ~0.40
    bumpDampRear: 2490,
    reboundDampFront: 4404, // zeta ~0.65
    reboundDampRear: 4046,
    arbFront: 10000,
    arbRear: 8000,
    bumpStopStart: 0.21,
    bumpStopCoeff: 6_000_000,
    maxSuspForceMult: 3.5,
    minNormalDot: 0.25,
  },
  tire: {
    longitudinal: { B: 10.5, C: 1.58, E: 0.35 }, // peak kappa ~0.170, lock ~0.767
    lateral: { B: 7.8, C: 1.48, E: -0.10 },      // peak alpha ~12.6 deg, 45 deg ~0.862
    loadSensitivity: 0.14,
    muScaleMin: 0.72,
    muScaleMax: 1.15,
    slipVelEpsilon: 1.0,
    lowSpeedBlendMax: 0.65,
    staticTauS: 0.08,
    wheelInertia: 1.4,
  },
  drivetrain: {
    idleRpm: 1000,
    redlineRpm: 7200,
    limiterStartRpm: 7050,
    launchRpm: 2800,
    upshiftRpm: 6800,
    downshiftRpm: 3450,
    shiftTimeS: 0.12,
    // Tuned for measured CarConcept wheelRadius = 0.384 m (6th tops out ~206 km/h).
    finalDrive: 5.15,
    reverseRatio: -3.1,
    gearRatios: [3.35, 2.40, 1.82, 1.44, 1.18, 0.98],
    efficiency: 0.90,
    frontTorqueSplit: 0.40,
    lsdAxleViscous: 18,
    lsdCenterViscous: 24,
    engineBrakeTorque: 48,
    brakeTorqueFront: 4400,
    brakeTorqueRear: 2550,
    handbrakeTorque: 7000,
    torqueCurve: [
      [1000, 190],
      [2000, 265],
      [3000, 345],
      [4000, 400],
      [4800, 400],
      [5500, 375],
      [6200, 335],
      [6800, 295],
      [7200, 260],
    ],
  },
  aero: {
    airDensity: 1.225,
    dragArea: 0.78,
    downforceArea: 0.45,
    downforceFrontRatio: 0.35,
  },
};

export const ASSIST_PRESETS: Readonly<Record<AssistPresetName, AssistPreset>> = {
  beginner: {
    name: 'beginner',
    absEnabled: true,
    absTargetSlip: 0.17,
    tcsEnabled: true,
    tcsTargetSlip: 0.22,
    escEnabled: true,
    escSlipThresholdRad: (12 * Math.PI) / 180,
    escYawGain: 4800,
  },
  normal: {
    name: 'normal',
    absEnabled: true,
    absTargetSlip: 0.18,
    tcsEnabled: true,
    tcsTargetSlip: 0.35,
    escEnabled: true,
    escSlipThresholdRad: (22 * Math.PI) / 180,
    escYawGain: 2800,
  },
  pro: {
    name: 'pro',
    absEnabled: false,
    absTargetSlip: 1,
    tcsEnabled: false,
    tcsTargetSlip: 1,
    escEnabled: false,
    escSlipThresholdRad: Math.PI,
    escYawGain: 0,
  },
};
