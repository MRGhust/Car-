export const SurfaceId = {
  PackedGravel: 0,
  LooseGravel: 1,
  Mud: 2,
  ForestFloor: 3,
  GrassVerge: 4,
  Water: 5,
} as const;
export type SurfaceId = (typeof SurfaceId)[keyof typeof SurfaceId];

export const SURFACE_COUNT = 6;

export interface SurfaceParams {
  readonly id: SurfaceId;
  readonly name: string;
  readonly friction: number;
  readonly rollingResistance: number;
  readonly bumpAmplitude: number;
  readonly gripStiffnessScale: number;
  /** Muted linear-ish sRGB grey-box colour for Phase 1 visual inspection. */
  readonly debugColor: readonly [number, number, number];
}

/** Starting grip values per SPEC.md section 4 — single source of truth. */
export const SURFACES: readonly SurfaceParams[] = [
  {
    id: SurfaceId.PackedGravel,
    name: 'packed_gravel',
    friction: 0.80,
    rollingResistance: 0.020,
    bumpAmplitude: 0.008,
    gripStiffnessScale: 1.00,
    debugColor: [0.58, 0.55, 0.50],
  },
  {
    id: SurfaceId.LooseGravel,
    name: 'loose_gravel',
    friction: 0.65,
    rollingResistance: 0.035,
    bumpAmplitude: 0.016,
    gripStiffnessScale: 0.88,
    debugColor: [0.64, 0.56, 0.44],
  },
  {
    id: SurfaceId.Mud,
    name: 'mud',
    friction: 0.50,
    rollingResistance: 0.060,
    bumpAmplitude: 0.020,
    gripStiffnessScale: 0.72,
    debugColor: [0.34, 0.27, 0.20],
  },
  {
    id: SurfaceId.ForestFloor,
    name: 'forest_floor',
    friction: 0.50,
    rollingResistance: 0.050,
    bumpAmplitude: 0.024,
    gripStiffnessScale: 0.78,
    debugColor: [0.30, 0.29, 0.22],
  },
  {
    id: SurfaceId.GrassVerge,
    name: 'grass_verge',
    friction: 0.45,
    rollingResistance: 0.040,
    bumpAmplitude: 0.014,
    gripStiffnessScale: 0.80,
    debugColor: [0.30, 0.42, 0.25],
  },
  {
    id: SurfaceId.Water,
    name: 'water',
    friction: 0.35,
    rollingResistance: 0.080,
    bumpAmplitude: 0.006,
    gripStiffnessScale: 0.65,
    debugColor: [0.22, 0.42, 0.58],
  },
];

export type SurfaceWeights = readonly [number, number, number, number, number, number];

export interface SurfaceSample {
  readonly surface: SurfaceId;
  readonly weights: SurfaceWeights;
  readonly friction: number;
  readonly rollingResistance: number;
  readonly bumpAmplitude: number;
  readonly gripStiffnessScale: number;
}

export function makeUniformSurface(id: SurfaceId): SurfaceSample {
  const s = SURFACES[id]!;
  const weights: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
  weights[id] = 1;
  return {
    surface: id,
    weights,
    friction: s.friction,
    rollingResistance: s.rollingResistance,
    bumpAmplitude: s.bumpAmplitude,
    gripStiffnessScale: s.gripStiffnessScale,
  };
}

export function blendSurfaces(
  a: SurfaceId,
  b: SurfaceId,
  tB: number,
): SurfaceSample {
  const t = tB < 0 ? 0 : tB > 1 ? 1 : tB;
  if (t <= 0.001 || a === b) return makeUniformSurface(a);
  if (t >= 0.999) return makeUniformSurface(b);
  const sa = SURFACES[a]!;
  const sb = SURFACES[b]!;
  const wA = 1 - t;
  const weights: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
  weights[a] += wA;
  weights[b] += t;
  return {
    surface: t >= 0.5 ? b : a,
    weights,
    friction: sa.friction * wA + sb.friction * t,
    rollingResistance: sa.rollingResistance * wA + sb.rollingResistance * t,
    bumpAmplitude: sa.bumpAmplitude * wA + sb.bumpAmplitude * t,
    gripStiffnessScale: sa.gripStiffnessScale * wA + sb.gripStiffnessScale * t,
  };
}
