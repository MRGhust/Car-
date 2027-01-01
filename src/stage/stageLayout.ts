import { createRng } from '../math/prng.ts';
import type { RoadZone, SplineControlPoint } from './spline.ts';

export interface StageLayout {
  readonly controlPoints: readonly SplineControlPoint[];
  readonly finishIndex: number;
  readonly bridgeSpanIndices: { readonly start: number; readonly end: number };
  readonly fordSpanIndices: { readonly start: number; readonly end: number };
  readonly clearingCenter: { readonly x: number; readonly z: number; readonly radius: number };
}

/**
 * Non-intersecting 4-leg serpentine rally stage layout inside [-600, +600] m.
 * Leg 1 (West, northbound): start + fast S + Crest 1
 * Hairpin 1 (Right, R=24 m, 174 deg)
 * Leg 2 (Mid-west, southbound): fast straight + tight winding forest section
 * Clearing (eastbound): open meadow + wooden bridge + shallow stream ford
 * Leg 3 (Mid-east, northbound): fast straight + Crest 2
 * Hairpin 2 (Right, R=26 m, 172 deg)
 * Leg 4 (East, southbound): technical forest exit + finish straight + run-off
 */
export function buildStageLayout(seed: number): StageLayout {
  const rng = createRng(seed ^ 0x51a6e001);
  const pts: SplineControlPoint[] = [];

  let x = -470;
  let y = 12;
  let z = 460;
  // Heading 0 = north (-Z). Positive heading turns CCW left (-X).
  let heading = 0;

  const push = (halfWidth: number, zone: RoadZone): number => {
    pts.push({ x, y, z, halfWidth, zone });
    return pts.length - 1;
  };

  const advance = (dist: number, dy: number, dHeading: number, halfWidth: number, zone: RoadZone): void => {
    heading += dHeading;
    x += -Math.sin(heading) * dist;
    z += -Math.cos(heading) * dist;
    y += dy;
    push(halfWidth, zone);
  };

  const addStraight = (
    totalDist: number,
    steps: number,
    dyTotal: number,
    halfWidth: number,
    zone: RoadZone,
  ): void => {
    const step = totalDist / steps;
    for (let i = 0; i < steps; i += 1) {
      advance(step, dyTotal / steps, 0, halfWidth, zone);
    }
  };

  const addArc = (
    radius: number,
    sweepRad: number,
    steps: number,
    dyTotal: number,
    halfWidth: number,
    zone: RoadZone,
  ): void => {
    const ds = (Math.abs(sweepRad) * radius) / steps;
    const da = sweepRad / steps;
    for (let i = 0; i < steps; i += 1) {
      heading += da * 0.5;
      x += -Math.sin(heading) * ds;
      z += -Math.cos(heading) * ds;
      heading += da * 0.5;
      y += dyTotal / steps;
      push(halfWidth, zone);
    }
  };

  const addCrest = (length: number, rise: number, halfWidth: number): void => {
    const profile = [
      [0.14, 0.22],
      [0.14, 0.50],
      [0.12, 0.28],
      [0.10, 0.0],
      [0.12, -0.32],
      [0.16, -0.46],
      [0.22, -0.22],
    ] as const;
    for (const [fLen, fH] of profile) {
      advance(length * fLen, rise * fH, 0, halfWidth, 'crest');
    }
  };

  const j = rng.range(-0.04, 0.04);

  // Leg 1: Start straight + fast S + Crest 1 (~900 m, heading north)
  push(4.0, 'start');
  addStraight(220, 7, 2.5, 4.0, 'start');
  addArc(130, -0.32 + j, 5, 2.0, 3.8, 'fast');
  addArc(130, 0.32 - j, 5, 1.5, 3.8, 'fast');
  addStraight(160, 5, 1.5, 3.9, 'fast');
  addCrest(200, 6.8, 3.9);
  addStraight(160, 4, 0.0, 3.9, 'fast');

  // Hairpin 1: Right turn (~175 deg, R=24 m) -> heading south
  addArc(24, -(175 * Math.PI) / 180, 10, -2.5, 4.2, 'hairpin');

  // Leg 2: Fast straight + tight winding forest section (~810 m, heading south)
  addStraight(220, 6, -2.0, 3.8, 'fast');
  addArc(76, 0.42 + j, 5, -1.0, 3.2, 'tight');
  addArc(68, -0.52, 5, 0.8, 3.1, 'tight');
  addArc(72, 0.44 - j, 5, 0.5, 3.1, 'tight');
  addArc(76, -0.34, 5, -1.0, 3.1, 'tight');
  addStraight(180, 5, -1.0, 3.3, 'tight');
  addStraight(160, 4, -1.0, 3.7, 'fast');

  // Turn Left (~90 deg) east into Open Clearing + Bridge + Ford (~530 m)
  addArc(60, Math.PI * 0.5, 6, -1.5, 4.0, 'clearing');
  const clearingIdx = pts.length - 1;
  addStraight(130, 4, -1.0, 4.2, 'clearing');

  // Straight level wooden bridge span (28 m) — tag existing point to avoid duplicate cusp.
  const bridgeStart = pts.length - 1;
  pts[bridgeStart] = { ...pts[bridgeStart]!, halfWidth: 3.7, zone: 'bridge' };
  advance(28, 0, 0, 3.7, 'bridge');
  const bridgeEnd = pts.length - 1;

  addStraight(80, 3, -0.4, 4.1, 'clearing');

  // Shallow water ford / puddle section (32 m) — tag existing point to avoid duplicate cusp.
  const fordStart = pts.length - 1;
  pts[fordStart] = { ...pts[fordStart]!, halfWidth: 4.2, zone: 'ford' };
  advance(16, -0.14, 0, 4.2, 'ford');
  advance(16, 0.14, 0, 4.2, 'ford');
  const fordEnd = pts.length - 1;

  addStraight(135, 4, 1.0, 4.0, 'clearing');

  // Turn Left (~90 deg) north onto Leg 3 (~840 m)
  addArc(60, Math.PI * 0.5, 6, 1.5, 3.8, 'fast');
  addStraight(230, 6, 2.5, 3.9, 'fast');
  addCrest(200, 6.2, 3.9);
  addArc(130, 0.25 + j, 5, 1.0, 3.8, 'fast');
  addArc(130, -0.25 - j, 5, 0.5, 3.8, 'fast');
  addStraight(150, 4, 0.0, 3.9, 'fast');

  // Hairpin 2: Right turn (~175 deg, R=26 m) -> heading south on east side
  addArc(26, -(175 * Math.PI) / 180, 10, -2.0, 4.2, 'hairpin');

  // Leg 4: Technical exit + finish straight + run-off (~790 m timed + 120 m run-off)
  addStraight(190, 5, -1.5, 3.8, 'fast');
  addArc(92, -0.35 + j, 5, -1.0, 3.3, 'tight');
  addArc(92, 0.35 - j, 5, -0.5, 3.3, 'tight');
  addStraight(190, 5, -1.0, 3.7, 'fast');
  addStraight(210, 6, 0.0, 4.0, 'finish');
  const finishIndex = pts.length - 1;
  addStraight(120, 4, 0.0, 4.0, 'runoff');

  const clearingPt = pts[clearingIdx]!;
  return {
    controlPoints: pts,
    finishIndex,
    bridgeSpanIndices: { start: bridgeStart, end: bridgeEnd },
    fordSpanIndices: { start: fordStart, end: fordEnd },
    clearingCenter: { x: clearingPt.x, z: clearingPt.z, radius: 95 },
  };
}
