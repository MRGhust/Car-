import type { AssistPresetName } from '../app/urlParams.ts';
import type { CarSpec } from '../car/carSpec.ts';
import {
  lerp,
  quatFromYaw,
  quatSlerp,
  v3Dot,
  v3Length,
  v3RotateByQuat,
  type Quat,
  type Vec3,
} from '../math/vec3.ts';
import { getSpawnPose, type StageData } from '../stage/stageGenerator.ts';
import { makeUniformSurface, SurfaceId } from '../stage/surface.ts';
import { computeAutodriveInput, createAutodriveState, type AutodriveState } from '../vehicle/autodrive.ts';
import { ASSIST_PRESETS, VEHICLE_CONFIG, type VehicleConfig } from '../vehicle/vehicleConfig.ts';
import {
  createVehicleDynamicState,
  createVehiclePeakCache,
  stepVehicle,
  type VehicleDynamicState,
} from '../vehicle/vehicleStep.ts';
import { createPhysicsWorld, ensureRapierInitialized, type PhysicsWorldHandle } from './physicsWorld.ts';
import { emptyInput, type VehicleInput, type VehicleSnapshot, type WheelSnapshot } from './types.ts';

export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.05; // Cap prevents spiral-of-death in slow cloud software rendering.
export const RESET_PENALTY_S = 5.0;

export interface SimulationOptions {
  readonly stage: StageData;
  readonly spec: CarSpec;
  readonly config?: VehicleConfig;
  readonly assistPreset?: AssistPresetName;
  readonly autoTransmission?: boolean;
  readonly autodrive?: boolean;
  readonly startS?: number;
}

export interface InterpolatedPose {
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly wheels: readonly [WheelSnapshot, WheelSnapshot, WheelSnapshot, WheelSnapshot];
}

export interface SimulationHandle {
  readonly stage: StageData;
  readonly spec: CarSpec;
  readonly physics: PhysicsWorldHandle;
  readonly vehicleState: VehicleDynamicState;
  readonly autodriveState: AutodriveState;
  readonly fixedDt: number;
  getSnapshot(): VehicleSnapshot;
  getInterpolatedPose(): InterpolatedPose;
  getTimeS(): number;
  getPenaltyS(): number;
  getResetCount(): number;
  getDistanceS(): number;
  getLateralOffsetM(): number;
  isAutodriveEnabled(): boolean;
  isAutodriveFinished(): boolean;
  setAssistPreset(preset: AssistPresetName): void;
  setAutoTransmission(auto: boolean): void;
  stepFixed(input: VehicleInput, steerAngleOverrideRad?: number): void;
  advanceFrame(frameDtS: number, input: VehicleInput): number;
  resetToRoad(): void;
  dispose(): void;
}

function buildSnapshot(
  physics: PhysicsWorldHandle,
  state: VehicleDynamicState,
): VehicleSnapshot {
  const pos = physics.query.position;
  const rot = physics.query.rotation;
  const vel = physics.query.linearVelocity;
  const angVel = physics.query.angularVelocity;
  const fwd = v3RotateByQuat({ x: 0, y: 0, z: -1 }, rot);
  const right = v3RotateByQuat({ x: 1, y: 0, z: 0 }, rot);
  const speedMs = v3Length(vel);
  const speedLongMs = v3Dot(vel, fwd);
  const speedLatMs = v3Dot(vel, right);

  let grounded = 0;
  let dominant = makeUniformSurface(SurfaceId.PackedGravel);
  let maxLoad = -1;
  for (const w of state.lastWheels) {
    if (w.grounded) {
      grounded += 1;
      if (w.normalLoad > maxLoad) {
        maxLoad = w.normalLoad;
        dominant = w.surface;
      }
    }
  }

  return {
    position: pos,
    rotation: rot,
    linearVelocity: vel,
    angularVelocity: angVel,
    forward: fwd,
    speedMs,
    speedKmh: speedMs * 3.6,
    speedLongMs,
    speedLatMs,
    gear: state.drivetrain.gear,
    rpm: state.drivetrain.rpm,
    groundedWheels: grounded,
    steerAngleRad: state.currentSteerRad,
    wheels: [
      { ...state.lastWheels[0] },
      { ...state.lastWheels[1] },
      { ...state.lastWheels[2] },
      { ...state.lastWheels[3] },
    ],
    dominantSurface: dominant,
  };
}

export async function createSimulation(options: SimulationOptions): Promise<SimulationHandle> {
  await ensureRapierInitialized();
  const config = options.config ?? VEHICLE_CONFIG;
  const peaks = createVehiclePeakCache(config);
  let assist = ASSIST_PRESETS[options.assistPreset ?? 'normal'];
  let autoTransmission = options.autoTransmission ?? true;
  const autodriveEnabled = options.autodrive ?? false;

  const spawn = getSpawnPose(options.stage, options.startS ?? 0);
  const physics = createPhysicsWorld(
    options.stage,
    options.spec,
    spawn.position,
    spawn.yawRad,
    FIXED_DT,
  );
  const vehicleState = createVehicleDynamicState(config);
  const autodriveState = createAutodriveState();

  let accumulator = 0;
  let elapsedS = 0;
  let penaltyS = 0;
  let resetCount = 0;
  let distanceS = options.startS ?? 0;
  let lateralOffsetM = 0;

  let prevPose: InterpolatedPose = {
    position: { ...spawn.position },
    rotation: quatFromYaw(spawn.yawRad),
    wheels: [
      { ...vehicleState.lastWheels[0] },
      { ...vehicleState.lastWheels[1] },
      { ...vehicleState.lastWheels[2] },
      { ...vehicleState.lastWheels[3] },
    ],
  };
  let currPose: InterpolatedPose = { ...prevPose };
  let latestSnapshot = buildSnapshot(physics, vehicleState);

  const capturePose = (): InterpolatedPose => ({
    position: physics.query.position,
    rotation: physics.query.rotation,
    wheels: [
      { ...vehicleState.lastWheels[0] },
      { ...vehicleState.lastWheels[1] },
      { ...vehicleState.lastWheels[2] },
      { ...vehicleState.lastWheels[3] },
    ],
  });

  const stepFixed = (input: VehicleInput, steerAngleOverrideRad?: number): void => {
    prevPose = currPose;
    stepVehicle(
      vehicleState,
      physics.query,
      input,
      steerAngleOverrideRad === undefined
        ? {
            spec: options.spec,
            cfg: config,
            peaks,
            assist,
            autoTransmission,
          }
        : {
            spec: options.spec,
            cfg: config,
            peaks,
            assist,
            autoTransmission,
            steerAngleOverrideRad,
          },
      FIXED_DT,
    );
    physics.step(FIXED_DT);
    elapsedS += FIXED_DT;
    latestSnapshot = buildSnapshot(physics, vehicleState);
    currPose = capturePose();

    if (options.stage.spline !== null) {
      const proj = options.stage.spline.projectXZ(
        latestSnapshot.position.x,
        latestSnapshot.position.z,
        distanceS,
      );
      distanceS = proj.s;
      lateralOffsetM = proj.lateral;
    }
  };

  const advanceFrame = (frameDtS: number, manualInput: VehicleInput): number => {
    const clampedDt = Math.min(Math.max(frameDtS, 0), MAX_FRAME_DT);
    accumulator += clampedDt;
    let steps = 0;
    let firstTick = true;

    while (accumulator >= FIXED_DT && steps < 8) {
      const stepInput = autodriveEnabled
        ? computeAutodriveInput(autodriveState, options.stage, latestSnapshot, FIXED_DT)
        : firstTick
          ? manualInput
          : { ...manualInput, shiftUp: false, shiftDown: false };
      stepFixed(stepInput);
      accumulator -= FIXED_DT;
      steps += 1;
      firstTick = false;
    }

    if (steps >= 8) {
      accumulator = 0;
    }
    return steps;
  };

  const resetToRoad = (): void => {
    resetCount += 1;
    penaltyS += RESET_PENALTY_S;
    const pose = getSpawnPose(options.stage, options.stage.spline !== null ? distanceS : 0);
    physics.setChassisPose(pose.position, quatFromYaw(pose.yawRad));
    vehicleState.wheelOmegas = [0, 0, 0, 0];
    vehicleState.prevSlipRatios = [0, 0, 0, 0];
    vehicleState.drivetrain.gear = 1;
    vehicleState.drivetrain.rpm = config.drivetrain.idleRpm;
    vehicleState.drivetrain.shiftTimerS = 0;
    vehicleState.drivetrain.pendingGear = null;
    latestSnapshot = buildSnapshot(physics, vehicleState);
    prevPose = capturePose();
    currPose = prevPose;
    accumulator = 0;
  };

  const getInterpolatedPose = (): InterpolatedPose => {
    const alpha = Math.min(1, Math.max(0, accumulator / FIXED_DT));
    const lerpWheel = (i: 0 | 1 | 2 | 3): WheelSnapshot => {
      const a = prevPose.wheels[i];
      const b = currPose.wheels[i];
      return {
        ...b,
        steerAngleRad: lerp(a.steerAngleRad, b.steerAngleRad, alpha),
        spinAngleRad: lerp(a.spinAngleRad, b.spinAngleRad, alpha),
        suspLength: lerp(a.suspLength, b.suspLength, alpha),
        compression: lerp(a.compression, b.compression, alpha),
      };
    };
    return {
      position: {
        x: lerp(prevPose.position.x, currPose.position.x, alpha),
        y: lerp(prevPose.position.y, currPose.position.y, alpha),
        z: lerp(prevPose.position.z, currPose.position.z, alpha),
      },
      rotation: quatSlerp(prevPose.rotation, currPose.rotation, alpha),
      wheels: [lerpWheel(0), lerpWheel(1), lerpWheel(2), lerpWheel(3)],
    };
  };

  // Run one zero-input query pass so initial snapshot reports initial ground contacts.
  stepVehicle(vehicleState, physics.query, emptyInput(), {
    spec: options.spec,
    cfg: config,
    peaks,
    assist,
    autoTransmission,
  }, FIXED_DT);
  physics.chassisBody.resetForces(true);
  physics.chassisBody.resetTorques(true);
  latestSnapshot = buildSnapshot(physics, vehicleState);
  prevPose = capturePose();
  currPose = prevPose;

  return {
    stage: options.stage,
    spec: options.spec,
    physics,
    vehicleState,
    autodriveState,
    fixedDt: FIXED_DT,
    getSnapshot: () => latestSnapshot,
    getInterpolatedPose,
    getTimeS: () => elapsedS,
    getPenaltyS: () => penaltyS,
    getResetCount: () => resetCount,
    getDistanceS: () => distanceS,
    getLateralOffsetM: () => lateralOffsetM,
    isAutodriveEnabled: () => autodriveEnabled,
    isAutodriveFinished: () => autodriveState.finished,
    setAssistPreset: (presetName: AssistPresetName) => {
      assist = ASSIST_PRESETS[presetName];
    },
    setAutoTransmission: (auto: boolean) => {
      autoTransmission = auto;
    },
    stepFixed,
    advanceFrame,
    resetToRoad,
    dispose: () => {
      physics.dispose();
    },
  };
}
