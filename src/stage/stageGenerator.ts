import { createNoise2D } from '../math/noise2d.ts';
import { clamp, smoothstep, v3Normalize, type Vec3 } from '../math/vec3.ts';
import { evaluateRoadCrossSection } from './roadProfile.ts';
import { buildStageSpline, type RoadZone, type StageSpline } from './spline.ts';
import { buildStageLayout } from './stageLayout.ts';
import { makeUniformSurface, SurfaceId, SURFACES, type SurfaceSample } from './surface.ts';

export interface RoadRibbonData {
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  readonly indices: Uint32Array;
  readonly uvs: Float32Array;
}

export interface BridgeDeckSpec {
  readonly center: Vec3;
  readonly yawRad: number;
  readonly width: number;
  readonly length: number;
  readonly thickness: number;
  readonly startS: number;
  readonly endS: number;
}

export interface StageFeature {
  readonly type: 'hairpin' | 'crest' | 'tight' | 'clearing' | 'bridge' | 'ford';
  readonly s: number;
  readonly label: string;
}

export interface StageData {
  readonly seed: number;
  readonly isFlatTest: boolean;
  readonly length: number;       // finish line distance (3000..4000 m)
  readonly totalLength: number;  // including run-off
  readonly worldSize: number;
  readonly heightfieldSize: number; // grid vertices per side (e.g. 513)
  /** Heightfield heights stored in Rapier column-major order: [col * size + row] where row->X, col->Z. */
  readonly heights: Float32Array;
  /** Visual terrain vertex heights in standard row-major order [iz * size + ix]. */
  readonly visualHeights: Float32Array;
  readonly roadRibbon: RoadRibbonData | null;
  readonly bridgeDeck: BridgeDeckSpec | null;
  readonly spline: StageSpline | null;
  readonly features: readonly StageFeature[];
  readonly checkpoints: readonly number[];
  readonly clearingCenter: { readonly x: number; readonly z: number; readonly radius: number } | null;
  sampleHeight(x: number, z: number): number;
  sampleNormal(x: number, z: number): Vec3;
  sampleSurface(x: number, z: number): SurfaceSample;
}

const WORLD_SIZE = 1536;
const HF_SIZE = 513; // 3.0 m cell spacing over 1536 m
const RIBBON_STEP_S = 1.5;
const RIBBON_LATERAL_SAMPLES = 15; // across road + shoulders + ditches

function findZoneSpans(spline: StageSpline, zone: RoadZone): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  let inSpan = false;
  let start = 0;
  for (const s of spline.samples) {
    if (s.zone === zone && !inSpan) {
      inSpan = true;
      start = s.s;
    } else if (s.zone !== zone && inSpan) {
      inSpan = false;
      spans.push({ start, end: s.s });
    }
  }
  if (inSpan) {
    spans.push({ start, end: spline.length });
  }
  return spans;
}

export function generateStage(seed = 1337): StageData {
  const layout = buildStageLayout(seed);
  const spline = buildStageSpline(layout.controlPoints, layout.finishIndex, 1.0);
  const macroNoise = createNoise2D(seed ^ 0x93b17c21);
  const detailNoise = createNoise2D(seed ^ 0x2f7d41aa);

  const bridgeSpans = findZoneSpans(spline, 'bridge');
  const bridgeSpan = bridgeSpans[0] ?? null;

  let bridgeDeck: BridgeDeckSpec | null = null;
  if (bridgeSpan !== null) {
    const midS = 0.5 * (bridgeSpan.start + bridgeSpan.end);
    const sStart = spline.sampleAtS(bridgeSpan.start);
    const sEnd = spline.sampleAtS(bridgeSpan.end);
    const len = Math.hypot(sEnd.x - sStart.x, sEnd.z - sStart.z) + 4.0;
    const dx = sEnd.x - sStart.x;
    const dz = sEnd.z - sStart.z;
    // Forward is (-sin(yaw), -cos(yaw))
    const yawRad = Math.atan2(-dx, -dz);
    const mid = spline.sampleAtS(midS);
    bridgeDeck = {
      center: { x: mid.x, y: mid.y - 0.16, z: mid.z },
      yawRad,
      width: mid.halfWidth * 2 + 0.4,
      length: len,
      thickness: 0.32,
      startS: bridgeSpan.start,
      endS: bridgeSpan.end,
    };
  }

  const macroHeight = (x: number, z: number): number => {
    const base = macroNoise.fbm(x * 0.0028, z * 0.0028, 4) * 28 + 14;
    const micro = detailNoise.fbm(x * 0.015, z * 0.015, 3) * 2.2;
    const distEdge = Math.max(Math.abs(x), Math.abs(z)) / (WORLD_SIZE * 0.5);
    const rim = smoothstep(0.72, 1.0, distEdge) * 26;
    return base + micro + rim;
  };

  const sampleGround = (
    x: number,
    z: number,
    hintS?: number,
  ): { height: number; roadMask: number; surface: SurfaceSample; lateral: number; halfWidth: number } => {
    const mH = macroHeight(x, z);
    const proj = spline.projectXZ(x, z, hintS);
    const dist = Math.abs(proj.lateral);
    const maxInfluence = proj.sample.halfWidth + 14.0;

    if (dist > maxInfluence) {
      return {
        height: mH,
        roadMask: 0,
        surface: makeUniformSurface(SurfaceId.ForestFloor),
        lateral: proj.lateral,
        halfWidth: proj.sample.halfWidth,
      };
    }

    const cs = evaluateRoadCrossSection(proj.lateral, proj.sample.halfWidth, proj.sample.zone, 9.0);
    // Keep stream bed depressed beneath the bridge span.
    const underBridge =
      bridgeSpan !== null && proj.s >= bridgeSpan.start - 1.5 && proj.s <= bridgeSpan.end + 1.5;
    let targetY = proj.sample.y + cs.heightOffset;
    if (underBridge && dist <= proj.sample.halfWidth + 1.2) {
      targetY = proj.sample.y - 1.55;
    }

    const height = mH * (1 - cs.roadMask) + targetY * cs.roadMask;
    return {
      height,
      roadMask: cs.roadMask,
      surface: cs.surface,
      lateral: proj.lateral,
      halfWidth: proj.sample.halfWidth,
    };
  };

  const sampleHeight = (x: number, z: number): number => {
    if (bridgeDeck !== null) {
      const dx = x - bridgeDeck.center.x;
      const dz = z - bridgeDeck.center.z;
      const sy = Math.sin(bridgeDeck.yawRad);
      const cy = Math.cos(bridgeDeck.yawRad);
      const localX = dx * cy - dz * sy;
      const localZ = dx * sy + dz * cy;
      if (
        Math.abs(localX) <= bridgeDeck.width * 0.5 &&
        Math.abs(localZ) <= bridgeDeck.length * 0.5
      ) {
        return bridgeDeck.center.y + bridgeDeck.thickness * 0.5;
      }
    }
    return sampleGround(x, z).height;
  };

  const sampleNormal = (x: number, z: number): Vec3 => {
    const eps = 0.35;
    const hL = sampleHeight(x - eps, z);
    const hR = sampleHeight(x + eps, z);
    const hD = sampleHeight(x, z - eps);
    const hU = sampleHeight(x, z + eps);
    return v3Normalize({ x: hL - hR, y: 2 * eps, z: hD - hU });
  };

  const sampleSurface = (x: number, z: number): SurfaceSample => {
    if (bridgeDeck !== null) {
      const dx = x - bridgeDeck.center.x;
      const dz = z - bridgeDeck.center.z;
      const sy = Math.sin(bridgeDeck.yawRad);
      const cy = Math.cos(bridgeDeck.yawRad);
      const localX = dx * cy - dz * sy;
      const localZ = dx * sy + dz * cy;
      if (
        Math.abs(localX) <= bridgeDeck.width * 0.5 &&
        Math.abs(localZ) <= bridgeDeck.length * 0.5
      ) {
        return makeUniformSurface(SurfaceId.PackedGravel);
      }
    }
    return sampleGround(x, z).surface;
  };

  // Build macro heightfield arrays (visual row-major [iz*size+ix], Rapier col-major [ix*size+iz]).
  // Depress corridor beneath road ribbon (-0.35 m) so visual/physics wheels only contact road trimesh cleanly.
  const visualHeights = new Float32Array(HF_SIZE * HF_SIZE);
  const heights = new Float32Array(HF_SIZE * HF_SIZE);
  const halfWorld = WORLD_SIZE * 0.5;
  const cellStep = WORLD_SIZE / (HF_SIZE - 1);

  for (let iz = 0; iz < HF_SIZE; iz += 1) {
    const z = -halfWorld + iz * cellStep;
    for (let ix = 0; ix < HF_SIZE; ix += 1) {
      const x = -halfWorld + ix * cellStep;
      const g = sampleGround(x, z);
      const inRibbonCorridor =
        1 - smoothstep(g.halfWidth + 2.8, g.halfWidth + 5.2, Math.abs(g.lateral));
      const h = g.height - inRibbonCorridor * 0.35;
      visualHeights[iz * HF_SIZE + ix] = h;
      heights[ix * HF_SIZE + iz] = h;
    }
  }

  // Build high-resolution road ribbon mesh & trimesh collider (excluding bridge deck surface).
  const positionsArr: number[] = [];
  const colorsArr: number[] = [];
  const uvsArr: number[] = [];
  const indicesArr: number[] = [];

  const stations = Math.floor(spline.length / RIBBON_STEP_S) + 1;
  const halfCols = Math.floor(RIBBON_LATERAL_SAMPLES / 2);

  for (let i = 0; i < stations; i += 1) {
    const s = Math.min(spline.length, i * RIBBON_STEP_S);
    const sp = spline.sampleAtS(s);
    const ribbonHalf = sp.halfWidth + 5.5;
    for (let j = 0; j < RIBBON_LATERAL_SAMPLES; j += 1) {
      const frac = (j - halfCols) / halfCols; // -1 .. +1
      // Slightly denser near road/ruts using mild signed curve
      const lateral = Math.sign(frac) * Math.pow(Math.abs(frac), 1.15) * ribbonHalf;
      const px = sp.x + sp.rx * lateral;
      const pz = sp.z + sp.rz * lateral;
      const g = sampleGround(px, pz, s);
      // Taper outermost edge skirt downward by -0.22 m to tuck seamlessly beneath macro heightfield
      const edgeDrop = Math.abs(frac) >= 0.99 ? -0.22 : 0;
      const py = g.height + edgeDrop;

      positionsArr.push(px, py, pz);
      uvsArr.push(frac * 0.5 + 0.5, s * 0.125);

      const dom = SURFACES[g.surface.surface]!;
      colorsArr.push(dom.debugColor[0], dom.debugColor[1], dom.debugColor[2]);
    }
  }

  for (let i = 0; i < stations - 1; i += 1) {
    const row0 = i * RIBBON_LATERAL_SAMPLES;
    const row1 = (i + 1) * RIBBON_LATERAL_SAMPLES;
    for (let j = 0; j < RIBBON_LATERAL_SAMPLES - 1; j += 1) {
      const a = row0 + j;
      const b = row0 + j + 1;
      const c = row1 + j;
      const d = row1 + j + 1;
      // Tangent goes forward (row0 -> row1), lateral goes right (j -> j+1).
      // CCW upward (+Y) normal: (b - a) x (c - a) = right x forward = +Y!
      indicesArr.push(a, b, c);
      indicesArr.push(b, d, c);
    }
  }

  const roadRibbon: RoadRibbonData = {
    positions: new Float32Array(positionsArr),
    colors: new Float32Array(colorsArr),
    indices: new Uint32Array(indicesArr),
    uvs: new Float32Array(uvsArr),
  };

  // Collect feature markers
  const features: StageFeature[] = [];
  for (const [idx, span] of findZoneSpans(spline, 'hairpin').entries()) {
    features.push({ type: 'hairpin', s: 0.5 * (span.start + span.end), label: `Hairpin ${idx + 1}` });
  }
  for (const [idx, span] of findZoneSpans(spline, 'crest').entries()) {
    features.push({ type: 'crest', s: 0.5 * (span.start + span.end), label: `Crest ${idx + 1}` });
  }
  for (const [idx, span] of findZoneSpans(spline, 'tight').entries()) {
    features.push({ type: 'tight', s: 0.5 * (span.start + span.end), label: `Tight ${idx + 1}` });
  }
  for (const span of findZoneSpans(spline, 'clearing')) {
    features.push({ type: 'clearing', s: 0.5 * (span.start + span.end), label: 'Clearing' });
    break;
  }
  if (bridgeSpan !== null) {
    features.push({ type: 'bridge', s: 0.5 * (bridgeSpan.start + bridgeSpan.end), label: 'Wooden Bridge' });
  }
  for (const span of findZoneSpans(spline, 'ford')) {
    features.push({ type: 'ford', s: 0.5 * (span.start + span.end), label: 'Stream Ford' });
  }
  features.sort((a, b) => a.s - b.s);

  const finishS = spline.finishS;
  const checkpoints = [0, finishS * 0.25, finishS * 0.5, finishS * 0.75, finishS];

  return {
    seed,
    isFlatTest: false,
    length: finishS,
    totalLength: spline.length,
    worldSize: WORLD_SIZE,
    heightfieldSize: HF_SIZE,
    heights,
    visualHeights,
    roadRibbon,
    bridgeDeck,
    spline,
    features,
    checkpoints,
    clearingCenter: layout.clearingCenter,
    sampleHeight,
    sampleNormal,
    sampleSurface,
  };
}

export function getSpawnPose(stage: StageData, startS = 0): { position: Vec3; yawRad: number } {
  if (stage.spline === null) {
    return { position: { x: 0, y: 0.55, z: 0 }, yawRad: 0 };
  }
  const sp = stage.spline.sampleAtS(clamp(startS, 0, stage.length));
  const groundY = stage.sampleHeight(sp.x, sp.z);
  const yawRad = Math.atan2(-sp.tx, -sp.tz);
  return {
    position: { x: sp.x, y: groundY + 0.52, z: sp.z },
    yawRad,
  };
}
