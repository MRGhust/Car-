import { describe, expect, it } from 'vitest';
import { createNoise2D } from '../src/math/noise2d.ts';
import { createRng, hashSeed } from '../src/math/prng.ts';

describe('prng', () => {
  it('produces identical sequences for the same seed', () => {
    const a = createRng(1337);
    const b = createRng(1337);
    for (let i = 0; i < 100; i += 1) {
      expect(a.next()).toBe(b.next());
    }
  });

  it('produces distinct sequences for different seeds', () => {
    const a = createRng('stage-a');
    const b = createRng('stage-b');
    const seqA = Array.from({ length: 12 }, () => a.next());
    const seqB = Array.from({ length: 12 }, () => b.next());
    expect(seqA).not.toEqual(seqB);
  });

  it('hashes strings deterministically to uint32', () => {
    expect(hashSeed('nordic-forest')).toBe(hashSeed('nordic-forest'));
    expect(hashSeed(42)).toBe(42);
    expect(hashSeed(-1)).toBe(0xffffffff);
  });

  it('keeps range, int, and signed outputs within bounds', () => {
    const rng = createRng(99);
    for (let i = 0; i < 200; i += 1) {
      const u = rng.next();
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
      const r = rng.range(-5, 10);
      expect(r).toBeGreaterThanOrEqual(-5);
      expect(r).toBeLessThan(10);
      const k = rng.int(2, 6);
      expect(Number.isInteger(k)).toBe(true);
      expect(k).toBeGreaterThanOrEqual(2);
      expect(k).toBeLessThanOrEqual(6);
      const s = rng.signed();
      expect(s).toBeGreaterThanOrEqual(-1);
      expect(s).toBeLessThan(1);
    }
  });
});

describe('noise2d', () => {
  it('is deterministic and smooth', () => {
    const n1 = createNoise2D(123);
    const n2 = createNoise2D(123);
    expect(n1.fbm(12.34, -56.78, 4)).toBe(n2.fbm(12.34, -56.78, 4));
    const a = n1.fbm(1.0, 2.0, 3);
    const b = n1.fbm(1.01, 2.01, 3);
    expect(Math.abs(a - b)).toBeLessThan(0.05);
  });
});
