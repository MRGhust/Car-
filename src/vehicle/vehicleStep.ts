import type { CarSpec } from '../car/carSpec.ts';
import {
  clamp,
  v3Add,
  v3Cross,
  v3Dot,
  v3Normalize,
  v3RotateByQuat,
  v3Scale,
  v3Sub,
  type Vec3,
} from '../math/vec3.ts';
import type { ChassisQuery, VehicleInput, WheelSnapshot } from '../sim/types.ts';
import { makeUniformSurface, SurfaceId } from '../stage/surface.ts';
import { computeAssists } from './assists.ts';
import { createDrivetrainState, stepDrivetrain, type DrivetrainState } from './drivetrain.ts';
import { solveSuspension, type WheelSuspensionInput } from './suspension.ts';
import { computeTireForces, createTirePeakCache, type TirePeakCache } from './tireModel.ts';
import type { AssistPreset, VehicleConfig } from './vehicleConfig.ts';

export interface VehicleDynamicState {
  wheelOmegas: [number, number, number, number];
  wheelSpinAngles: [number, number, number, number];
  wheelSteerAngles: [number, number, number, number];
  prevSlipRatios: [number, number, number, number];
  drivetrain: DrivetrainState;
  lastWheels: [WheelSnapshot, WheelSnapshot, WheelSnapshot, WheelSnapshot];
  currentSteerRad: number;
}

export function createVehicleDynamicState(cfg: VehicleConfig): VehicleDynamicState {
  const defaultSurf = makeUniformSurface(SurfaceId.PackedGravel);
  const makeWheel = (): WheelSnapshot => ({
    grounded: false,
    steerAngleRad: 0,
    spinAngleRad: 0,
    omega: 0,
    compression: 0,
    suspLength: cfg.suspension.restLength,
    normalLoad: 0,
    slipRatio: 0,
    slipAngle: 0,
    surface: defaultSurf,
  });
  return {
    wheelOmegas: [0, 0, 0, 0],
    wheelSpinAngles: [0, 0, 0, 0],
    wheelSteerAngles: [0, 0, 0, 0],
    prevSlipRatios: [0, 0, 0, 0],
    drivetrain: createDrivetrainState(),
    lastWheels: [makeWheel(), makeWheel(), makeWheel(), makeWheel()],
    currentSteerRad: 0,
  };
}

function computeAckermannAngles(
  steerRad: number,
  wheelbase: number,
  track: number,
  factor: number,
): { left: number; right: number } {
  if (Math.abs(steerRad) < 1e-5 || factor <= 0) {
    return { left: steerRad, right: steerRad };
  }
  const absS = Math.abs(steerRad);
  const turnR = wheelbase / Math.tan(absS);
  const halfT = track * 0.5 * factor;
  const sInner = Math.atan(wheelbase / Math.max(0.5, turnR - halfT));
  const sOuter = Math.atan(wheelbase / (turnR + halfT));
  return steerRad > 0
    ? { left: sInner, right: sOuter }
    : { left: -sOuter, right: -sInner };
}

export interface VehicleStepContext {
  readonly spec: CarSpec;
  readonly cfg: VehicleConfig;
  readonly peaks: TirePeakCache;
  readonly assist: AssistPreset;
  readonly autoTransmission: boolean;
  /** Direct mechanical steer angle override (rad), bypassing speed filter (used by tests). */
  readonly steerAngleOverrideRad?: number;
}

export function createVehiclePeakCache(cfg: VehicleConfig): TirePeakCache {
  return createTirePeakCache(cfg.tire);
}

/**
 * Pure per-tick vehicle dynamics update at fixed physics dt (120 Hz).
 * Reads chassis pose/velocity and casts 4 wheel rays via ChassisQuery,
 * solves suspension + anti-roll + assists + drivetrain + 4x sub-stepped tyres,
 * and applies resulting forces and torques back through ChassisQuery.
 */
export function stepVehicle(
  state: VehicleDynamicState,
  chassis: ChassisQuery,
  input: VehicleInput,
  ctx: VehicleStepContext,
  dt: number,
): void {
  const { spec, cfg, peaks, assist } = ctx;
  const up = v3RotateByQuat({ x: 0, y: 1, z: 0 }, chassis.rotation);
  const down = v3Scale(up, -1);
  const fwd = v3RotateByQuat({ x: 0, y: 0, z: -1 }, chassis.rotation);
  const right = v3RotateByQuat({ x: 1, y: 0, z: 0 }, chassis.rotation);

  const vLong = v3Dot(chassis.linearVelocity, fwd);
  const vLat = v3Dot(chassis.linearVelocity, right);
  const yawRate = v3Dot(chassis.angularVelocity, up);
  const speedSq = v3Dot(chassis.linearVelocity, chassis.linearVelocity);

  // Determine front wheel steer angles (left = +rad around +Y).
  const steerRad = clamp(
    ctx.steerAngleOverrideRad ?? input.steer * cfg.maxMechanicalSteerRad,
    -cfg.maxMechanicalSteerRad,
    cfg.maxMechanicalSteerRad,
  );
  state.currentSteerRad = steerRad;
  const ack = computeAckermannAngles(
    steerRad,
    spec.wheelbase,
    spec.frontTrack,
    cfg.ackermannFactor,
  );
  state.wheelSteerAngles = [ack.left, ack.right, 0, 0];

  // Aerodynamics: drag opposes velocity, downforce pushes along chassis -up.
  const speed = Math.sqrt(speedSq);
  const aeroScale = 0.5 * cfg.aero.airDensity * speedSq;
  const dragForce = speed > 0.05 ? v3Scale(chassis.linearVelocity, -(aeroScale * cfg.aero.dragArea) / speed) : { x: 0, y: 0, z: 0 };
  const downforceMag = aeroScale * cfg.aero.downforceArea;
  chassis.applyForce(dragForce);
  chassis.applyForce(v3Scale(up, -downforceMag));

  // Cast 4 suspension rays.
  const hardpoints: Vec3[] = [];
  const hits = [];
  const suspInputs: WheelSuspensionInput[] = [];
  for (let i = 0; i < 4; i += 1) {
    const w = spec.wheels[i]!;
    const hpWorld = v3Add(chassis.position, v3RotateByQuat(w.mountLocal, chassis.rotation));
    const hpVel = chassis.pointVelocity(hpWorld);
    const maxRay = cfg.suspension.restLength + w.radius;
    const hit = chassis.castWheelRay(hpWorld, down, maxRay);
    hardpoints.push(hpWorld);
    hits.push(hit);
    suspInputs.push({
      grounded: hit.hit,
      hitDistance: hit.distance,
      hitNormal: hit.normal,
      hardpointVelocity: hpVel,
      wheelRadius: w.radius,
      isFront: w.isFront,
    });
  }

  const suspOut = solveSuspension(
    [suspInputs[0]!, suspInputs[1]!, suspInputs[2]!, suspInputs[3]!],
    up,
    spec.massKg,
    cfg.suspension,
    cfg.gravity,
  );

  // Add aero downforce share to normal loads used by tyres.
  const downPerWheel: [number, number, number, number] = [
    downforceMag * cfg.aero.downforceFrontRatio * 0.5,
    downforceMag * cfg.aero.downforceFrontRatio * 0.5,
    downforceMag * (1 - cfg.aero.downforceFrontRatio) * 0.5,
    downforceMag * (1 - cfg.aero.downforceFrontRatio) * 0.5,
  ];
  const fz0Front = (spec.massKg * cfg.gravity * spec.frontWeightRatio) * 0.5;
  const fz0Rear = (spec.massKg * cfg.gravity * (1 - spec.frontWeightRatio)) * 0.5;
  const nominalLoads: [number, number, number, number] = [fz0Front, fz0Front, fz0Rear, fz0Rear];
  const cornerMasses: [number, number, number, number] = [
    fz0Front / cfg.gravity,
    fz0Front / cfg.gravity,
    fz0Rear / cfg.gravity,
    fz0Rear / cfg.gravity,
  ];

  // Apply suspension forces at hardpoints.
  for (let i = 0; i < 4; i += 1) {
    const s = suspOut[i]!;
    if (s.grounded && s.totalSuspForce > 0) {
      chassis.applyForceAtPoint(v3Scale(up, s.totalSuspForce), hardpoints[i]!);
    }
  }

  // Compute assists (ABS/TCS/ESC).
  const assistOut = computeAssists(
    assist,
    state.prevSlipRatios,
    vLong,
    vLat,
    yawRate,
    steerRad,
    spec.wheelbase,
    input.handbrake,
  );
  if (Math.abs(assistOut.escYawTorque) > 1e-3) {
    chassis.applyTorque(v3Scale(up, assistOut.escYawTorque));
  }

  // Step drivetrain once per 120 Hz tick.
  const drive = stepDrivetrain(
    state.drivetrain,
    {
      throttle: input.throttle * assistOut.throttleScale,
      brake: input.brake,
      handbrake: input.handbrake,
      shiftUp: input.shiftUp,
      shiftDown: input.shiftDown,
      autoTransmission: ctx.autoTransmission,
      vehicleSpeedLong: vLong,
      wheelOmegas: state.wheelOmegas,
      dt,
    },
    cfg.drivetrain,
  );

  // Precompute tangent frames and contact-patch velocities.
  const wheelTangentsFwd: Vec3[] = [];
  const wheelTangentsRight: Vec3[] = [];
  const patchVelLong: [number, number, number, number] = [0, 0, 0, 0];
  const patchVelLat: [number, number, number, number] = [0, 0, 0, 0];
  for (let i = 0; i < 4; i += 1) {
    const hit = hits[i]!;
    if (!hit.hit) {
      wheelTangentsFwd.push(fwd);
      wheelTangentsRight.push(right);
      continue;
    }
    const cs = Math.cos(state.wheelSteerAngles[i]!);
    const ss = Math.sin(state.wheelSteerAngles[i]!);
    // Steer left (+delta) rotates fwd toward -right.
    const steeredFwd = v3Add(v3Scale(fwd, cs), v3Scale(right, -ss));
    const projFwd = v3Normalize(
      v3Sub(steeredFwd, v3Scale(hit.normal, v3Dot(steeredFwd, hit.normal))),
    );
    const tf = v3Dot(projFwd, projFwd) > 0.1 ? projFwd : fwd;
    const tr = v3Normalize(v3Cross(tf, hit.normal));
    const cpVel = chassis.pointVelocity(hit.point);
    wheelTangentsFwd.push(tf);
    wheelTangentsRight.push(tr);
    patchVelLong[i] = v3Dot(cpVel, tf);
    patchVelLat[i] = v3Dot(cpVel, tr);
  }

  // 4x sub-stepped wheel angular velocity & tyre force integration (prevents brake/slip chatter).
  const substeps = Math.max(1, cfg.wheelSubsteps);
  const dtSub = dt / substeps;
  const invIw = 1 / cfg.tire.wheelInertia;
  const avgFx: [number, number, number, number] = [0, 0, 0, 0];
  const avgFy: [number, number, number, number] = [0, 0, 0, 0];
  const avgFrr: [number, number, number, number] = [0, 0, 0, 0];
  const lastSlipR: [number, number, number, number] = [0, 0, 0, 0];
  const lastSlipA: [number, number, number, number] = [0, 0, 0, 0];

  const parkedHold = input.throttle < 0.02 && speed < 0.25 && input.handbrake < 0.2;

  for (let i = 0; i < 4; i += 1) {
    const w = spec.wheels[i]!;
    const hit = hits[i]!;
    const s = suspOut[i]!;
    const brakeTorque =
      drive.brakeTorques[i]! * assistOut.brakeScale[i]! + (parkedHold ? 400 : 0);
    const driveTorque = drive.driveTorques[i]!;
    const holdWheel =
      input.brake > 0.1 || (i >= 2 && input.handbrake > 0.2) || parkedHold;
    const totalNormal = s.grounded ? s.normalLoad + downPerWheel[i]! : 0;

    let omega = state.wheelOmegas[i]!;
    for (let step = 0; step < substeps; step += 1) {
      let rxTorque = 0;
      if (s.grounded && totalNormal > 0) {
        const out = computeTireForces(
          {
            vx: patchVelLong[i]!,
            vy: patchVelLat[i]!,
            wheelOmega: omega,
            wheelRadius: w.radius,
            normalLoad: totalNormal,
            nominalLoad: nominalLoads[i]!,
            cornerMass: cornerMasses[i]!,
            surfaceMu: hit.surface.friction,
            rollingResistance: hit.surface.rollingResistance,
            gripStiffnessScale: hit.surface.gripStiffnessScale,
            handbrakeOrBrakeHold: holdWheel,
          },
          cfg.tire,
          peaks,
        );
        avgFx[i] = avgFx[i]! + out.fx;
        avgFy[i] = avgFy[i]! + out.fy;
        avgFrr[i] = avgFrr[i]! + out.fRolling;
        lastSlipR[i] = out.slipRatio;
        lastSlipA[i] = out.slipAngle;
        rxTorque = out.driveReactionTorque;
      }

      // Integrate wheel spin with exact zero-crossing brake clamp.
      omega += (driveTorque - rxTorque) * invIw * dtSub;
      if (brakeTorque > 0) {
        const maxDelta = brakeTorque * invIw * dtSub;
        if (Math.abs(omega) <= maxDelta) {
          omega = 0;
        } else {
          omega -= Math.sign(omega) * maxDelta;
        }
      }
      // Clamp extreme runaway spin when airborne.
      omega = clamp(omega, -180, 180);
    }

    state.wheelOmegas[i] = omega;
    state.wheelSpinAngles[i] = state.wheelSpinAngles[i]! + omega * dt;
    state.prevSlipRatios[i] = lastSlipR[i]!;

    if (s.grounded) {
      const fLong = (avgFx[i]! + avgFrr[i]!) / substeps;
      const fLat = avgFy[i]! / substeps;
      const forceWorld = v3Add(
        v3Scale(wheelTangentsFwd[i]!, fLong),
        v3Scale(wheelTangentsRight[i]!, fLat),
      );
      chassis.applyForceAtPoint(forceWorld, hit.point);
    }

    state.lastWheels[i] = {
      grounded: s.grounded,
      steerAngleRad: state.wheelSteerAngles[i]!,
      spinAngleRad: state.wheelSpinAngles[i]!,
      omega,
      compression: s.compression,
      suspLength: s.suspLength,
      normalLoad: totalNormal,
      slipRatio: lastSlipR[i]!,
      slipAngle: lastSlipA[i]!,
      surface: hit.hit ? hit.surface : makeUniformSurface(SurfaceId.ForestFloor),
    };
  }
}
