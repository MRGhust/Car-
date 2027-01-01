import type { Vec3, Quat } from '../math/vec3.ts';
import type { SurfaceSample } from '../stage/surface.ts';

export interface VehicleInput {
  readonly throttle: number;   // 0..1
  readonly brake: number;      // 0..1
  readonly steer: number;      // -1 (right) .. +1 (left)
  readonly handbrake: number;  // 0..1
  readonly shiftUp: boolean;   // edge-triggered
  readonly shiftDown: boolean; // edge-triggered
  readonly lookX: number;      // -1..1 (camera only)
  readonly lookY: number;      // -1..1 (camera only)
}

export interface RaycastHit {
  readonly hit: boolean;
  readonly distance: number;
  readonly point: Vec3;
  readonly normal: Vec3;
  readonly surface: SurfaceSample;
  readonly isRigidDeck: boolean;
}

export interface ChassisQuery {
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly linearVelocity: Vec3;
  readonly angularVelocity: Vec3;
  pointVelocity(worldPoint: Vec3): Vec3;
  castWheelRay(origin: Vec3, dir: Vec3, maxDist: number): RaycastHit;
  applyForceAtPoint(force: Vec3, worldPoint: Vec3): void;
  applyForce(force: Vec3): void;
  applyTorque(torque: Vec3): void;
}

export interface WheelSnapshot {
  readonly grounded: boolean;
  readonly steerAngleRad: number;
  readonly spinAngleRad: number;
  readonly omega: number;
  readonly compression: number;
  readonly suspLength: number;
  readonly normalLoad: number;
  readonly slipRatio: number;
  readonly slipAngle: number;
  readonly surface: SurfaceSample;
}

export interface VehicleSnapshot {
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly linearVelocity: Vec3;
  readonly angularVelocity: Vec3;
  readonly forward: Vec3;
  readonly speedMs: number;
  readonly speedKmh: number;
  readonly speedLongMs: number;
  readonly speedLatMs: number;
  readonly gear: number;
  readonly rpm: number;
  readonly groundedWheels: number;
  readonly steerAngleRad: number;
  readonly wheels: readonly [WheelSnapshot, WheelSnapshot, WheelSnapshot, WheelSnapshot];
  readonly dominantSurface: SurfaceSample;
}

export function emptyInput(): VehicleInput {
  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: 0,
    shiftUp: false,
    shiftDown: false,
    lookX: 0,
    lookY: 0,
  };
}
