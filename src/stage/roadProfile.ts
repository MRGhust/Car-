import { smoothstep } from '../math/vec3.ts';
import type { RoadZone } from './spline.ts';
import { blendSurfaces, makeUniformSurface, SurfaceId, type SurfaceSample } from './surface.ts';

export interface CrossSectionSample {
  /** Height offset relative to road centreline Y (metres). */
  readonly heightOffset: number;
  /** Blend factor: 1 = fully road-profiled, 0 = fully macro terrain. */
  readonly roadMask: number;
  readonly surface: SurfaceSample;
}

/**
 * Analytic road cross-section:
 *   - Parabolic camber crown (+0.07 m at centre)
 *   - Two subtle wheel ruts matching ~1.96 m track (+/- 0.98 m)
 *   - Loose gravel shoulders
 *   - Shallow drainage ditches outside shoulders
 *   - Smooth blend out into macro forest terrain
 */
export function evaluateRoadCrossSection(
  lateral: number,
  halfWidth: number,
  zone: RoadZone,
  corridorHalfBlend = 8.0,
): CrossSectionSample {
  const absD = Math.abs(lateral);

  // On wooden bridge deck keep road flat with slight side curbs outside ribbon mesh.
  if (zone === 'bridge') {
    const blend = 1 - smoothstep(halfWidth + 0.5, halfWidth + 6.0, absD);
    if (absD <= halfWidth) {
      return {
        heightOffset: 0,
        roadMask: 1,
        surface: makeUniformSurface(SurfaceId.PackedGravel),
      };
    }
    return {
      heightOffset: -1.6 * smoothstep(halfWidth, halfWidth + 2.5, absD),
      roadMask: blend,
      surface: makeUniformSurface(SurfaceId.Water),
    };
  }

  const u = Math.min(1, absD / Math.max(1e-3, halfWidth));
  const camber = 0.065 * (1 - u * u);

  // Wheel ruts centered on vehicle track (+/- 0.98 m).
  const rutDepth = zone === 'tight' ? 0.042 : 0.028;
  const rutL = Math.exp(-(((lateral + 0.98) / 0.34) ** 2));
  const rutR = Math.exp(-(((lateral - 0.98) / 0.34) ** 2));
  const ruts = -rutDepth * (rutL + rutR);

  const shoulderStart = halfWidth - 0.55;
  const shoulderEnd = halfWidth + 0.65;
  const ditchCenter = halfWidth + 1.85;
  const ditchEnd = halfWidth + 3.4;

  let offset = camber + ruts;

  // Shoulder drop
  if (absD > shoulderStart) {
    const tSh = smoothstep(shoulderStart, shoulderEnd, absD);
    offset = offset * (1 - tSh) - 0.07 * tSh;
  }

  // Drainage ditch (suppressed in ford so stream stays wide and shallow)
  if (zone !== 'ford' && absD > shoulderEnd - 0.2) {
    const ditchT = Math.exp(-(((absD - ditchCenter) / 0.85) ** 2));
    const ditchDepth = zone === 'clearing' ? 0.22 : 0.38;
    offset -= ditchDepth * ditchT;
  }

  const outerEnd = ditchEnd + corridorHalfBlend;
  const roadMask = 1 - smoothstep(ditchEnd - 0.5, outerEnd, absD);

  // Surface mask driven strictly by lateral offset + zone.
  let surface: SurfaceSample;
  if (zone === 'ford' && absD <= halfWidth + 1.0) {
    surface = blendSurfaces(SurfaceId.Water, SurfaceId.Mud, smoothstep(halfWidth - 0.4, halfWidth + 1.0, absD));
  } else if (absD <= shoulderStart) {
    // Ruts pack slightly firmer; slight loose blend near shoulders.
    const tEdge = smoothstep(shoulderStart - 0.7, shoulderStart, absD);
    surface = blendSurfaces(SurfaceId.PackedGravel, SurfaceId.LooseGravel, tEdge * 0.45);
  } else if (absD <= shoulderEnd) {
    const t = smoothstep(shoulderStart, shoulderEnd, absD);
    surface = blendSurfaces(SurfaceId.LooseGravel, SurfaceId.GrassVerge, t * 0.35);
  } else if (absD <= ditchEnd) {
    const t = smoothstep(shoulderEnd, ditchEnd, absD);
    const ditchSurf = zone === 'clearing' ? SurfaceId.Mud : SurfaceId.GrassVerge;
    surface = blendSurfaces(SurfaceId.LooseGravel, ditchSurf, t);
  } else {
    const t = smoothstep(ditchEnd, ditchEnd + 3.5, absD);
    surface = blendSurfaces(SurfaceId.GrassVerge, SurfaceId.ForestFloor, t);
  }

  return {
    heightOffset: offset,
    roadMask,
    surface,
  };
}
