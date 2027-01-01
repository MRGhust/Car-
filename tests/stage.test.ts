import { describe, expect, it } from 'vitest';
import { CAR_SPEC } from '../src/car/carSpec.ts';
import { evaluateRoadCrossSection } from '../src/stage/roadProfile.ts';
import { generateStage } from '../src/stage/stageGenerator.ts';
import { SurfaceId, SURFACES } from '../src/stage/surface.ts';

describe('CAR_SPEC measured CarConcept dimensions', () => {
  it('matches measured wheelbase, track, and wheel radius', () => {
    expect(CAR_SPEC.wheelbase).toBeCloseTo(2.799, 3);
    expect(CAR_SPEC.frontTrack).toBeCloseTo(1.952, 3);
    expect(CAR_SPEC.rearTrack).toBeCloseTo(1.964, 3);
    expect(CAR_SPEC.wheelRadius).toBeCloseTo(0.384, 3);
    expect(CAR_SPEC.wheels).toHaveLength(4);
    expect(CAR_SPEC.modelForwardAxis).toBe('+Z');
    expect(CAR_SPEC.modelYawOffsetRad).toBeCloseTo(Math.PI, 6);
  });
});

describe('roadProfile', () => {
  it('creates crown, wheel ruts near +/-0.98 m, and drainage ditches', () => {
    const center = evaluateRoadCrossSection(0, 3.8, 'fast');
    const rut = evaluateRoadCrossSection(0.98, 3.8, 'fast');
    const ditch = evaluateRoadCrossSection(3.8 + 1.85, 3.8, 'fast');
    expect(center.heightOffset).toBeGreaterThan(rut.heightOffset);
    expect(rut.heightOffset).toBeGreaterThan(ditch.heightOffset);
    expect(center.surface.surface).toBe(SurfaceId.PackedGravel);
    expect(center.surface.friction).toBeCloseTo(SURFACES[SurfaceId.PackedGravel]!.friction, 4);
  });
});

describe('generateStage', () => {
  const stage = generateStage(1337);

  it('is deterministic for the same seed', () => {
    const stage2 = generateStage(1337);
    expect(stage.length).toBe(stage2.length);
    expect(stage.heights[12345]).toBe(stage2.heights[12345]);
    expect(stage.heights[67890]).toBe(stage2.heights[67890]);
    expect(stage.features).toEqual(stage2.features);
  });

  it('meets length 3..4 km and stays within 1536 m heightfield bounds', () => {
    expect(stage.length).toBeGreaterThanOrEqual(3000);
    expect(stage.length).toBeLessThanOrEqual(4000);
    const half = stage.worldSize * 0.5 - 40;
    for (const s of stage.spline!.samples) {
      expect(Math.abs(s.x)).toBeLessThan(half);
      expect(Math.abs(s.z)).toBeLessThan(half);
    }
  });

  it('contains >=2 hairpins, crests, tight section, clearing, wooden bridge, and stream ford', () => {
    const types = stage.features.map((f) => f.type);
    expect(types.filter((t) => t === 'hairpin').length).toBeGreaterThanOrEqual(2);
    expect(types.filter((t) => t === 'crest').length).toBeGreaterThanOrEqual(2);
    expect(types.filter((t) => t === 'tight').length).toBeGreaterThanOrEqual(1);
    expect(types).toContain('clearing');
    expect(types).toContain('bridge');
    expect(types).toContain('ford');
    expect(stage.bridgeDeck).not.toBeNull();
  });

  it('exposes water friction (0.35) in the stream ford and packed gravel (0.80) on the bridge', () => {
    const ford = stage.features.find((f) => f.type === 'ford')!;
    const fPt = stage.spline!.sampleAtS(ford.s);
    expect(stage.sampleSurface(fPt.x, fPt.z).friction).toBeCloseTo(0.35, 2);

    const bridge = stage.bridgeDeck!;
    expect(stage.sampleSurface(bridge.center.x, bridge.center.z).friction).toBeCloseTo(0.80, 2);
  });

  it('never crosses or overlaps non-adjacent road segments', () => {
    const samples = stage.spline!.samples;
    let minDist = Infinity;
    for (let i = 0; i < samples.length; i += 3) {
      const a = samples[i]!;
      for (let j = i + 80; j < samples.length; j += 3) {
        const b = samples[j]!;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < minDist) minDist = d;
      }
    }
    expect(minDist).toBeGreaterThanOrEqual(30);
  });

  it('has smooth tangent continuity with no reversal cusps', () => {
    const samples = stage.spline!.samples;
    for (let i = 0; i < samples.length - 1; i += 1) {
      const a = samples[i]!;
      const b = samples[i + 1]!;
      const dot = a.tx * b.tx + a.ty * b.ty + a.tz * b.tz;
      expect(dot).toBeGreaterThan(0.9);
    }
  });
});
