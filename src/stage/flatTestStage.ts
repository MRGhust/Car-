import type { StageData } from './stageGenerator.ts';
import { makeUniformSurface, SurfaceId } from './surface.ts';

/**
 * Pure flat proving-ground stage for isolated Node vehicle acceptance tests.
 * Uses the exact same StageData interface as the procedural rally stage.
 */
export function createFlatTestStage(
  surfaceId: SurfaceId = SurfaceId.PackedGravel,
  worldSize = 600,
): StageData {
  const surface = makeUniformSurface(surfaceId);
  const size = 17;
  const heights = new Float32Array(size * size);
  const visualHeights = new Float32Array(size * size);

  return {
    seed: 0,
    isFlatTest: true,
    length: 1000,
    totalLength: 1000,
    worldSize,
    heightfieldSize: size,
    heights,
    visualHeights,
    roadRibbon: null,
    bridgeDeck: null,
    spline: null,
    features: [],
    checkpoints: [0, 1000],
    clearingCenter: null,
    sampleHeight: () => 0,
    sampleNormal: () => ({ x: 0, y: 1, z: 0 }),
    sampleSurface: () => surface,
  };
}
