import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';

export interface PostPipelineHandle {
  readonly pipeline: THREE.RenderPipeline;
  render(): void;
  dispose(): void;
}

/**
 * Three.js r188 RenderPipeline wrapper.
 * Applies AgX tone mapping and sRGB output transform (configured on renderer)
 * while leaving clean insertion point for Phase 7 GTAO/bloom/TRAA passes.
 */
export function createPostPipeline(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): PostPipelineHandle {
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 0.92;

  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  pipeline.outputNode = scenePass;

  const render = (): void => {
    pipeline.render();
  };

  const dispose = (): void => {
    pipeline.dispose();
  };

  return { pipeline, render, dispose };
}
