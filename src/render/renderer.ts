import * as THREE from 'three/webgpu';
import type { RendererBackendName } from '../app/gameState.ts';

export interface RendererContext {
  readonly renderer: THREE.WebGPURenderer;
  readonly backend: RendererBackendName;
  readonly timer: THREE.Timer;
  resize: () => void;
  dispose: () => void;
}

function detectBackend(renderer: THREE.WebGPURenderer): RendererBackendName {
  const backend = renderer.backend as {
    isWebGPUBackend?: boolean;
    isWebGLBackend?: boolean;
  };
  if (backend.isWebGPUBackend === true) {
    return 'webgpu';
  }
  if (backend.isWebGLBackend === true) {
    return 'webgl2';
  }
  return 'unknown';
}

export async function createRenderer(
  canvas: HTMLCanvasElement,
  camera: THREE.PerspectiveCamera,
): Promise<RendererContext> {
  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  await renderer.init();

  const timer = new THREE.Timer();
  timer.connect(document);

  const resize = (): void => {
    const width = Math.max(window.innerWidth, 1);
    const height = Math.max(window.innerHeight, 1);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
  };

  window.addEventListener('resize', resize);

  const dispose = (): void => {
    window.removeEventListener('resize', resize);
    renderer.setAnimationLoop(null);
    timer.dispose();
    renderer.dispose();
  };

  return {
    renderer,
    backend: detectBackend(renderer),
    timer,
    resize,
    dispose,
  };
}
