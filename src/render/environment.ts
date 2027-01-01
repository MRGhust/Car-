import * as THREE from 'three/webgpu';
import {
  add,
  cameraPosition,
  clamp,
  color,
  dot,
  exp,
  exponentialHeightFogFactor,
  float,
  fog,
  mix,
  mul,
  normalize,
  positionView,
  positionWorld,
  pow,
  sub,
  uniform,
} from 'three/tsl';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export interface EnvironmentHandle {
  readonly sunLight: THREE.DirectionalLight;
  readonly sunDirection: THREE.Vector3;
  readonly csm: CSMShadowNode;
  readonly hdrTexture: THREE.DataTexture;
  updateForCamera(camera: THREE.PerspectiveCamera): void;
  dispose(): void;
}

/**
 * Measured directly from public/env/lilienstein_2k.hdr (Poly Haven CC0 1.0, Andreas Mischok):
 *   peak_uv = (0.6008, 0.6167), max_lum = 10,736.1 (36,931x median), elev = 21.06 deg
 *   sun_dir_world (Three.js EquirectUV) = (0.7521, 0.3594, 0.5525)
 *   sun_color_linear = (1.000, 0.772, 0.564)
 */
const RAW_SUN_DIR = new THREE.Vector3(0.7521, 0.3594, 0.5525).normalize();
const SUN_COLOR_LINEAR = new THREE.Color().setRGB(1.0, 0.772, 0.564, THREE.LinearSRGBColorSpace);

// Rotate HDRI +1.72 rad around +Y so the low golden sun sits ~28 deg ahead-right on the start straight.
export const HDR_YAW_ROTATION = 1.72;

export function computeRotatedSunDirection(yawRad = HDR_YAW_ROTATION): THREE.Vector3 {
  return RAW_SUN_DIR.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), yawRad).normalize();
}

export async function loadEnvironment(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): Promise<EnvironmentHandle> {
  const hdrUrl = `${import.meta.env.BASE_URL}env/lilienstein_2k.hdr`;
  const hdrTexture = await new HDRLoader().loadAsync(hdrUrl);
  hdrTexture.mapping = THREE.EquirectangularReflectionMapping;

  scene.background = hdrTexture;
  scene.environment = hdrTexture;
  scene.backgroundRotation.set(0, HDR_YAW_ROTATION, 0);
  scene.environmentRotation.set(0, HDR_YAW_ROTATION, 0);
  scene.backgroundIntensity = 0.85;
  scene.environmentIntensity = 0.72;

  const sunDirection = computeRotatedSunDirection(HDR_YAW_ROTATION);

  // One directional sun aligned strictly with the HDRI sun disk (no competing fill lights).
  const sunLight = new THREE.DirectionalLight(SUN_COLOR_LINEAR, 3.6);
  sunLight.position.copy(sunDirection).multiplyScalar(250);
  sunLight.target.position.set(0, 0, 0);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 650;
  // Base bias multiplied by (cascadeIndex + 1) inside CSMShadowNode.
  sunLight.shadow.bias = -0.00018;
  sunLight.shadow.normalBias = 0.08;

  const csm = new CSMShadowNode(sunLight, {
    cascades: 3,
    maxFar: 220,
    mode: 'practical',
    lightMargin: 120,
  });
  sunLight.shadow.shadowNode = csm;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Height fog + subtle aerial perspective matched to lilienstein_2k.hdr treeline luminance
  // (measured 0-3 deg horizon RGB ≈ (0.029, 0.035, 0.022), 3-8 deg ≈ (0.131, 0.133, 0.129)).
  const fogDensity = uniform(0.00006);
  const fogHeight = uniform(18.0);
  const sunDirUniform = uniform(sunDirection.clone());
  const coolHaze = color(new THREE.Color().setRGB(0.075, 0.090, 0.085, THREE.LinearSRGBColorSpace));
  const warmHaze = color(new THREE.Color().setRGB(0.30, 0.22, 0.14, THREE.LinearSRGBColorSpace));

  const heightFactor = exponentialHeightFogFactor(fogDensity, fogHeight) as ReturnType<typeof float>;
  const viewDist = positionView.z.negate().max(0);
  const distFactor = sub(float(1.0), exp(pow(mul(viewDist, 0.00080), 2.0).negate()));
  const scaledDist = mul(distFactor, 0.55);
  const combinedFactor = clamp(
    sub(add(heightFactor, scaledDist), mul(heightFactor, scaledDist)),
    0.0,
    0.65,
  );

  const viewDir = normalize(sub(positionWorld, cameraPosition));
  const sunScatter = pow(clamp(dot(viewDir, sunDirUniform), 0.0, 1.0), 4.0);
  const fogColorNode = mix(coolHaze, warmHaze, mul(sunScatter, 0.72));
  scene.fogNode = fog(fogColorNode, combinedFactor);

  let lastFov = camera.fov;
  let lastAspect = camera.aspect;
  const updateForCamera = (cam: THREE.PerspectiveCamera): void => {
    if (Math.abs(cam.fov - lastFov) > 0.5 || Math.abs(cam.aspect - lastAspect) > 0.01) {
      lastFov = cam.fov;
      lastAspect = cam.aspect;
      csm.updateFrustums();
    }
  };

  const dispose = (): void => {
    csm.dispose();
    hdrTexture.dispose();
  };

  return {
    sunLight,
    sunDirection,
    csm,
    hdrTexture,
    updateForCamera,
    dispose,
  };
}
