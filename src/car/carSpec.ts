import type { Vec3 } from '../math/vec3.ts';

export type WheelId = 'FL' | 'FR' | 'RL' | 'RR';

export interface WheelNodeSpec {
  readonly id: WheelId;
  readonly isFront: boolean;
  readonly isLeft: boolean;
  readonly groupNode: string;
  readonly rimNode: string;
  readonly brakeDiscNode: string;
  readonly brakePadNode: string;
  /** Offset from chassis origin in physics local space (+X right, +Y up, -Z forward). */
  readonly mountLocal: Vec3;
  readonly radius: number;
  readonly width: number;
}

export interface CarSpec {
  readonly name: string;
  readonly modelPath: string;
  readonly modelForwardAxis: '+Z' | '-Z';
  /** Yaw rotation (rad) needed to align GLB (+Z forward) with physics (-Z forward). */
  readonly modelYawOffsetRad: number;
  readonly requiresExtensions: readonly string[];
  readonly totalTriangles: number;
  /** Measured from Models/CarConcept/GLB/CarConcept.glb tire node bounds. */
  readonly wheelbase: number;
  readonly frontAxleZ: number;
  readonly rearAxleZ: number;
  readonly frontTrack: number;
  readonly rearTrack: number;
  readonly wheelRadius: number;
  readonly wheelWidth: number;
  /** Overall GLB exterior dimensions (meters). */
  readonly bodyWidth: number;
  readonly bodyHeight: number;
  readonly bodyLength: number;
  /** Chassis rigid body mass properties (kg, kg·m²). */
  readonly massKg: number;
  /** Weight fraction carried by front axle at static rest (0..1). */
  readonly frontWeightRatio: number;
  /** Centre of mass offset relative to chassis origin (wheel-axle plane origin). */
  readonly comLocal: Vec3;
  /** Principal moments of inertia (Ixx pitch, Iyy yaw, Izz roll). */
  readonly inertiaKgM2: Vec3;
  /** Raised convex-hull points in chassis local space so ruts/crests never snag underside. */
  readonly chassisHullPoints: readonly Vec3[];
  readonly wheels: readonly [WheelNodeSpec, WheelNodeSpec, WheelNodeSpec, WheelNodeSpec];
  readonly cockpitNodes: {
    readonly steeringWheel: readonly string[];
    readonly pedalAccel: string;
    readonly pedalBrake: string;
    readonly cage: string;
  };
}

/**
 * Exact dimensions measured from KhronosGroup/glTF-Sample-Assets:
 *   Models/CarConcept/GLB/CarConcept.glb (10,267,996 bytes, 213,347 tris)
 *   - Requires KHR_texture_basisu (KTX2Loader needed in Phase 5).
 *   - GLB faces +Z (Hood z=+1.79, Headlights z=+2.18, Taillights z=-1.57).
 *   - Front wheels are pre-steered -30.0 deg in vertex coordinates (r=None).
 *   - Tire child nodes [84],[89],[94],[99] (unnamed mesh children of Wheel*):
 *       FL center (+0.9755, 0.3838, +1.4857), width 0.2799, diam Y/Z 0.7680 (r=0.3840)
 *       FR center (-0.9767, 0.3838, +1.4840), width 0.2799, diam Y/Z 0.7651 (r=0.3825)
 *       RL center (+0.9825, 0.3838, -1.3141), width 0.2799, diam Y/Z 0.7680 (r=0.3840)
 *       RR center (-0.9817, 0.3838, -1.3141), width 0.2799, diam Y/Z 0.7651 (r=0.3825)
 *   - Mapped to physics frame (+X right, +Y up, -Z forward) via 180 deg Y rotation.
 *   - Wheelbase: mean 2.799 m (L: 2.7998 m, R: 2.7981 m).
 *   - Track: front 1.952 m, rear 1.964 m (mean 1.958 m).
 *   - Wheel radius: 0.384 m (max YZ radius of tires); width: 0.280 m.
 *   - Overall bounds: X 2.716 m (with mirrors/steered wheels; body ~2.23 m),
 *     roof maxY 1.149 m, length Z 4.357 m (rear -1.940 to front +2.417).
 */
const WHEELBASE = 2.799;
const FRONT_WEIGHT_RATIO = 0.52;
const FRONT_AXLE_DIST = WHEELBASE * (1 - FRONT_WEIGHT_RATIO); // forward of CoM -> -Z
const REAR_AXLE_DIST = WHEELBASE * FRONT_WEIGHT_RATIO;        // behind CoM -> +Z
const FRONT_HALF_TRACK = 1.952 / 2;
const REAR_HALF_TRACK = 1.964 / 2;
const WHEEL_RADIUS = 0.384;
const WHEEL_WIDTH = 0.28;

// Hardpoint Y in chassis origin frame (origin at CoM height ~0.46 m above flat ground at static sag).
// Static sag ~0.10 m with restLength 0.26 m => hub sits at y_hardpoint - 0.16 m.
// Setting y_hardpoint = +0.08 m puts static hub at -0.08 m relative to CoM (ground at -0.464 m).
const MOUNT_Y = 0.08;

export const CAR_SPEC: CarSpec = {
  name: 'CarConcept',
  modelPath: 'Models/CarConcept/GLB/CarConcept.glb',
  modelForwardAxis: '+Z',
  modelYawOffsetRad: Math.PI,
  requiresExtensions: ['KHR_texture_basisu'],
  totalTriangles: 213347,
  wheelbase: WHEELBASE,
  frontAxleZ: -FRONT_AXLE_DIST,
  rearAxleZ: REAR_AXLE_DIST,
  frontTrack: 1.952,
  rearTrack: 1.964,
  wheelRadius: WHEEL_RADIUS,
  wheelWidth: WHEEL_WIDTH,
  bodyWidth: 2.23,
  bodyHeight: 1.04,
  bodyLength: 4.357,
  massKg: 1300,
  frontWeightRatio: FRONT_WEIGHT_RATIO,
  // Origin IS the CoM in our physics chassis body; axle offsets above encode 52/48 balance.
  comLocal: { x: 0, y: 0, z: 0 },
  inertiaKgM2: { x: 1850, y: 2120, z: 610 },
  chassisHullPoints: [
    // Lower deck (~0.24 m ground clearance at rest -> y = -0.22 in CoM frame)
    { x: -0.96, y: -0.20, z: -2.02 },
    { x: 0.96, y: -0.20, z: -2.02 },
    { x: -1.04, y: -0.20, z: 1.92 },
    { x: 1.04, y: -0.20, z: 1.92 },
    // Beltline
    { x: -1.06, y: 0.24, z: -1.85 },
    { x: 1.06, y: 0.24, z: -1.85 },
    { x: -1.10, y: 0.30, z: 1.65 },
    { x: 1.10, y: 0.30, z: 1.65 },
    // Roofline (low wide concept canopy, maxY ~ 1.15 m -> +0.69 m above CoM)
    { x: -0.68, y: 0.67, z: -0.58 },
    { x: 0.68, y: 0.67, z: -0.58 },
    { x: -0.68, y: 0.69, z: 0.56 },
    { x: 0.68, y: 0.69, z: 0.56 },
  ],
  wheels: [
    {
      id: 'FL',
      isFront: true,
      isLeft: true,
      groupNode: 'WheelFrontL',
      rimNode: 'WheelFrontLRim',
      brakeDiscNode: 'WheelFrontLBrakeDisc',
      brakePadNode: 'WheelFrontLBrakePad',
      mountLocal: { x: -FRONT_HALF_TRACK, y: MOUNT_Y, z: -FRONT_AXLE_DIST },
      radius: WHEEL_RADIUS,
      width: WHEEL_WIDTH,
    },
    {
      id: 'FR',
      isFront: true,
      isLeft: false,
      groupNode: 'WheelFrontR',
      rimNode: 'WheelFrontRRim',
      brakeDiscNode: 'WheelFrontRBrakeDisc',
      brakePadNode: 'WheelFrontRBrakePad',
      mountLocal: { x: FRONT_HALF_TRACK, y: MOUNT_Y, z: -FRONT_AXLE_DIST },
      radius: WHEEL_RADIUS,
      width: WHEEL_WIDTH,
    },
    {
      id: 'RL',
      isFront: false,
      isLeft: true,
      groupNode: 'WheelRearL',
      rimNode: 'WheelRearLRim',
      brakeDiscNode: 'WheelRearLBrakeDisc',
      brakePadNode: 'WheelRearLBrakePad',
      mountLocal: { x: -REAR_HALF_TRACK, y: MOUNT_Y, z: REAR_AXLE_DIST },
      radius: WHEEL_RADIUS,
      width: WHEEL_WIDTH,
    },
    {
      id: 'RR',
      isFront: false,
      isLeft: false,
      groupNode: 'WheelRearR',
      rimNode: 'WheelRearRRim',
      brakeDiscNode: 'WheelRearRBrakeDisc',
      brakePadNode: 'WheelRearRBrakePad',
      mountLocal: { x: REAR_HALF_TRACK, y: MOUNT_Y, z: REAR_AXLE_DIST },
      radius: WHEEL_RADIUS,
      width: WHEEL_WIDTH,
    },
  ],
  cockpitNodes: {
    steeringWheel: [
      'InteriorSteeringWheel01',
      'InteriorSteeringWheel02',
      'InteriorSteeringWheel03',
      'InteriorSteeringWheel04',
    ],
    pedalAccel: 'InteriorPedalAccel',
    pedalBrake: 'InteriorPedalBrake',
    cage: 'InteriorCage',
  },
};
