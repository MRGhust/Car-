import { createRng } from './prng.ts';

/** Deterministic seeded 2D value-gradient noise + fBm for terrain generation. */
export interface Noise2D {
  sample(x: number, z: number): number;
  fbm(x: number, z: number, octaves?: number, lacunarity?: number, gain?: number): number;
}

export function createNoise2D(seed: number | string): Noise2D {
  const rng = createRng(seed);
  const perm = new Uint8Array(512);
  const gradsX = new Float32Array(256);
  const gradsZ = new Float32Array(256);

  const base = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) {
    base[i] = i;
    const angle = rng.next() * Math.PI * 2;
    gradsX[i] = Math.cos(angle);
    gradsZ[i] = Math.sin(angle);
  }
  for (let i = 255; i > 0; i -= 1) {
    const j = rng.int(0, i);
    const tmp = base[i]!;
    base[i] = base[j]!;
    base[j] = tmp;
  }
  for (let i = 0; i < 512; i += 1) {
    perm[i] = base[i & 255]!;
  }

  const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

  const sample = (x: number, z: number): number => {
    const xi = Math.floor(x);
    const zi = Math.floor(z);
    const xf = x - xi;
    const zf = z - zi;
    const x0 = xi & 255;
    const z0 = zi & 255;
    const x1 = (x0 + 1) & 255;
    const z1 = (z0 + 1) & 255;

    const u = fade(xf);
    const v = fade(zf);

    const h00 = perm[perm[x0]! + z0]!;
    const h10 = perm[perm[x1]! + z0]!;
    const h01 = perm[perm[x0]! + z1]!;
    const h11 = perm[perm[x1]! + z1]!;

    const d00 = gradsX[h00]! * xf + gradsZ[h00]! * zf;
    const d10 = gradsX[h10]! * (xf - 1) + gradsZ[h10]! * zf;
    const d01 = gradsX[h01]! * xf + gradsZ[h01]! * (zf - 1);
    const d11 = gradsX[h11]! * (xf - 1) + gradsZ[h11]! * (zf - 1);

    const ix0 = d00 + u * (d10 - d00);
    const ix1 = d01 + u * (d11 - d01);
    return ix0 + v * (ix1 - ix0);
  };

  const fbm = (
    x: number,
    z: number,
    octaves = 4,
    lacunarity = 2.02,
    gain = 0.5,
  ): number => {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i += 1) {
      sum += amp * sample(x * freq, z * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return norm > 0 ? sum / norm : 0;
  };

  return { sample, fbm };
}
