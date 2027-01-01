import { clamp, type Vec3 } from '../math/vec3.ts';

export interface SplineControlPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly halfWidth: number;
  readonly zone: RoadZone;
}

export type RoadZone =
  | 'start'
  | 'fast'
  | 'hairpin'
  | 'crest'
  | 'tight'
  | 'clearing'
  | 'bridge'
  | 'ford'
  | 'finish'
  | 'runoff';

export interface SplineSample {
  readonly s: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tx: number;
  readonly ty: number;
  readonly tz: number;
  /** Horizontal unit right vector (tangent_xz x +Y). */
  readonly rx: number;
  readonly rz: number;
  readonly halfWidth: number;
  /** Signed horizontal curvature (rad/m). Positive = curving left (+Y CCW). */
  readonly curvatureH: number;
  /** Vertical curvature (d²y/ds², negative over crest apex). */
  readonly curvatureV: number;
  readonly zone: RoadZone;
}

export interface ProjectionResult {
  readonly s: number;
  readonly lateral: number; // signed offset along right vector (+ right, - left)
  readonly distSq: number;
  readonly sample: SplineSample;
}

export interface StageSpline {
  readonly length: number;       // total arc length including run-off
  readonly finishS: number;      // finish line arc length (3000..4000 m)
  readonly sampleStep: number;
  readonly samples: readonly SplineSample[];
  sampleAtS(s: number): SplineSample;
  projectXZ(x: number, z: number, hintS?: number): ProjectionResult;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

interface RawPoint {
  x: number;
  y: number;
  z: number;
  halfWidth: number;
  zone: RoadZone;
  s: number;
}

export function buildStageSpline(
  controlPoints: readonly SplineControlPoint[],
  finishIndex: number,
  sampleStep = 1.0,
): StageSpline {
  const n = controlPoints.length;
  if (n < 4) {
    throw new Error('Stage spline requires at least 4 control points.');
  }

  // Dense oversampling first to compute accurate arc length.
  const raw: RawPoint[] = [];
  let accumS = 0;
  let finishS = 0;

  for (let i = 0; i < n - 1; i += 1) {
    const p0 = controlPoints[Math.max(0, i - 1)]!;
    const p1 = controlPoints[i]!;
    const p2 = controlPoints[i + 1]!;
    const p3 = controlPoints[Math.min(n - 1, i + 2)]!;
    const chord = Math.hypot(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z);
    const subSteps = Math.max(4, Math.ceil(chord / 0.5));
    const startJ = i === 0 ? 0 : 1;

    for (let j = startJ; j <= subSteps; j += 1) {
      const t = j / subSteps;
      const x = catmullRom(p0.x, p1.x, p2.x, p3.x, t);
      const y = catmullRom(p0.y, p1.y, p2.y, p3.y, t);
      const z = catmullRom(p0.z, p1.z, p2.z, p3.z, t);
      const halfWidth = p1.halfWidth + (p2.halfWidth - p1.halfWidth) * t;
      const zone = t < 0.5 ? p1.zone : p2.zone;
      if (raw.length > 0) {
        const prev = raw[raw.length - 1]!;
        accumS += Math.hypot(x - prev.x, y - prev.y, z - prev.z);
      }
      raw.push({ x, y, z, halfWidth, zone, s: accumS });
      if (i + 1 === finishIndex && j === subSteps) {
        finishS = accumS;
      }
    }
  }

  const totalLen = accumS;
  if (finishS <= 0) finishS = totalLen;

  // Resample uniformly by arc length.
  const count = Math.floor(totalLen / sampleStep) + 1;
  const basePts: Array<{ x: number; y: number; z: number; halfWidth: number; zone: RoadZone; s: number }> = [];
  let cursor = 0;

  for (let k = 0; k < count; k += 1) {
    const s = Math.min(totalLen, k * sampleStep);
    while (cursor < raw.length - 2 && raw[cursor + 1]!.s < s) {
      cursor += 1;
    }
    const a = raw[cursor]!;
    const b = raw[cursor + 1]!;
    const span = Math.max(1e-6, b.s - a.s);
    const t = clamp((s - a.s) / span, 0, 1);
    basePts.push({
      s,
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      halfWidth: a.halfWidth + (b.halfWidth - a.halfWidth) * t,
      zone: t < 0.5 ? a.zone : b.zone,
    });
  }

  // Compute smooth tangents and signed curvatures.
  const samples: SplineSample[] = [];
  const windowIdx = 4; // 4 m symmetric derivative window reduces discretization noise

  for (let i = 0; i < basePts.length; i += 1) {
    const p = basePts[i]!;
    const prev = basePts[Math.max(0, i - 1)]!;
    const next = basePts[Math.min(basePts.length - 1, i + 1)]!;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const dLen = Math.max(1e-6, Math.hypot(dx, dy, dz));
    const tx = dx / dLen;
    const ty = dy / dLen;
    const tz = dz / dLen;

    const horizLen = Math.max(1e-6, Math.hypot(tx, tz));
    // right = tangent_xz x (0, 1, 0) = (-tz, 0, tx) normalized
    const rx = -tz / horizLen;
    const rz = tx / horizLen;

    const pBack = basePts[Math.max(0, i - windowIdx)]!;
    const pFwd = basePts[Math.min(basePts.length - 1, i + windowIdx)]!;
    const hBackX = p.x - pBack.x;
    const hBackZ = p.z - pBack.z;
    const hFwdX = pFwd.x - p.x;
    const hFwdZ = pFwd.z - p.z;
    const dsBack = Math.max(1e-3, Math.hypot(hBackX, hBackZ));
    const dsFwd = Math.max(1e-3, Math.hypot(hFwdX, hFwdZ));
    const aBack = Math.atan2(-hBackX, -hBackZ);
    const aFwd = Math.atan2(-hFwdX, -hFwdZ);
    let dAngle = aFwd - aBack;
    while (dAngle > Math.PI) dAngle -= Math.PI * 2;
    while (dAngle < -Math.PI) dAngle += Math.PI * 2;
    const curvatureH = dAngle / (0.5 * (dsBack + dsFwd));

    const slopeBack = (p.y - pBack.y) / Math.max(1e-3, p.s - pBack.s);
    const slopeFwd = (pFwd.y - p.y) / Math.max(1e-3, pFwd.s - p.s);
    const curvatureV =
      i >= windowIdx && i < basePts.length - windowIdx
        ? (slopeFwd - slopeBack) / Math.max(1e-3, 0.5 * (pFwd.s - pBack.s))
        : 0;

    samples.push({
      s: p.s,
      x: p.x,
      y: p.y,
      z: p.z,
      tx,
      ty,
      tz,
      rx,
      rz,
      halfWidth: p.halfWidth,
      curvatureH,
      curvatureV,
      zone: p.zone,
    });
  }

  // Coarse 2D spatial grid (24 m cells) for fast global XZ -> spline projection.
  const cellSize = 24;
  const grid = new Map<number, number[]>();
  const keyOf = (cx: number, cz: number): number => ((cx + 512) << 12) | (cz + 512);

  for (let i = 0; i < samples.length; i += 2) {
    const s = samples[i]!;
    const cx = Math.floor(s.x / cellSize);
    const cz = Math.floor(s.z / cellSize);
    const key = keyOf(cx, cz);
    let bucket = grid.get(key);
    if (bucket === undefined) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(i);
  }

  const sampleAtS = (sInput: number): SplineSample => {
    const s = clamp(sInput, 0, totalLen);
    const idxF = s / sampleStep;
    const i0 = Math.min(samples.length - 1, Math.floor(idxF));
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const t = idxF - i0;
    const a = samples[i0]!;
    const b = samples[i1]!;
    if (i0 === i1 || t <= 1e-6) return a;
    const tx = a.tx + (b.tx - a.tx) * t;
    const ty = a.ty + (b.ty - a.ty) * t;
    const tz = a.tz + (b.tz - a.tz) * t;
    const tLen = Math.max(1e-6, Math.hypot(tx, ty, tz));
    const ntx = tx / tLen;
    const nty = ty / tLen;
    const ntz = tz / tLen;
    const hLen = Math.max(1e-6, Math.hypot(ntx, ntz));
    return {
      s,
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      tx: ntx,
      ty: nty,
      tz: ntz,
      rx: -ntz / hLen,
      rz: ntx / hLen,
      halfWidth: a.halfWidth + (b.halfWidth - a.halfWidth) * t,
      curvatureH: a.curvatureH + (b.curvatureH - a.curvatureH) * t,
      curvatureV: a.curvatureV + (b.curvatureV - a.curvatureV) * t,
      zone: t < 0.5 ? a.zone : b.zone,
    };
  };

  const refineAround = (bestIdx: number, x: number, z: number): ProjectionResult => {
    const a = samples[Math.max(0, bestIdx - 1)]!;
    const b = samples[bestIdx]!;
    const c = samples[Math.min(samples.length - 1, bestIdx + 1)]!;
    const projectSeg = (p0: SplineSample, p1: SplineSample): number => {
      const vx = p1.x - p0.x;
      const vz = p1.z - p0.z;
      const l2 = vx * vx + vz * vz;
      if (l2 < 1e-8) return p0.s;
      const u = clamp(((x - p0.x) * vx + (z - p0.z) * vz) / l2, 0, 1);
      return p0.s + (p1.s - p0.s) * u;
    };
    const s0 = projectSeg(a, b);
    const s1 = projectSeg(b, c);
    const p0 = sampleAtS(s0);
    const p1 = sampleAtS(s1);
    const d0 = (x - p0.x) ** 2 + (z - p0.z) ** 2;
    const d1 = (x - p1.x) ** 2 + (z - p1.z) ** 2;
    const chosen = d0 <= d1 ? p0 : p1;
    const distSq = Math.min(d0, d1);
    const lateral = (x - chosen.x) * chosen.rx + (z - chosen.z) * chosen.rz;
    return { s: chosen.s, lateral, distSq, sample: chosen };
  };

  const projectXZ = (x: number, z: number, hintS?: number): ProjectionResult => {
    let bestIdx = -1;
    let bestDistSq = Infinity;

    if (hintS !== undefined) {
      const center = clamp(Math.round(hintS / sampleStep), 0, samples.length - 1);
      const lo = Math.max(0, center - 40);
      const hi = Math.min(samples.length - 1, center + 40);
      for (let i = lo; i <= hi; i += 1) {
        const s = samples[i]!;
        const d2 = (x - s.x) ** 2 + (z - s.z) ** 2;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
      if (bestDistSq < 18 * 18) {
        return refineAround(bestIdx, x, z);
      }
    }

    const cx = Math.floor(x / cellSize);
    const cz = Math.floor(z / cellSize);
    for (let ring = 0; ring <= 2; ring += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        for (let dz = -ring; dz <= ring; dz += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const bucket = grid.get(keyOf(cx + dx, cz + dz));
          if (bucket === undefined) continue;
          for (const idx of bucket) {
            const s = samples[idx]!;
            const d2 = (x - s.x) ** 2 + (z - s.z) ** 2;
            if (d2 < bestDistSq) {
              bestDistSq = d2;
              bestIdx = idx;
            }
          }
        }
      }
      if (bestIdx !== -1 && bestDistSq <= (ring * cellSize) ** 2) break;
    }

    if (bestIdx === -1) {
      // Fallback linear scan (far off-road query).
      for (let i = 0; i < samples.length; i += 4) {
        const s = samples[i]!;
        const d2 = (x - s.x) ** 2 + (z - s.z) ** 2;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    } else {
      const lo = Math.max(0, bestIdx - 2);
      const hi = Math.min(samples.length - 1, bestIdx + 2);
      for (let i = lo; i <= hi; i += 1) {
        const s = samples[i]!;
        const d2 = (x - s.x) ** 2 + (z - s.z) ** 2;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    return refineAround(Math.max(0, bestIdx), x, z);
  };

  return {
    length: totalLen,
    finishS,
    sampleStep,
    samples,
    sampleAtS,
    projectXZ,
  };
}

export function splinePointVec3(s: SplineSample): Vec3 {
  return { x: s.x, y: s.y, z: s.z };
}
