import * as THREE from 'three/webgpu';
import { color } from 'three/tsl';

export interface Phase0SceneHandle {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly dispose: () => void;
}

function createGridTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.fillStyle = '#5e6468';
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = '#555b5f';
    const half = size / 2;
    ctx.fillRect(0, 0, half, half);
    ctx.fillRect(half, half, half, half);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 4; i += 1) {
      const p = (i * size) / 4;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(30, 30);
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export function createPhase0Scene(): Phase0SceneHandle {
  const scene = new THREE.Scene();
  scene.backgroundNode = color(0x9fb3c4);
  scene.fog = new THREE.Fog(0x9fb3c4, 45, 160);

  const camera = new THREE.PerspectiveCamera(
    60,
    Math.max(window.innerWidth, 1) / Math.max(window.innerHeight, 1),
    0.1,
    300,
  );
  camera.position.set(0, 4.2, 11.5);
  camera.lookAt(0, 0.5, 0);

  const hemiLight = new THREE.HemisphereLight(0xd9e8f5, 0x3f433d, 1.15);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff1dc, 2.8);
  sunLight.position.set(16, 22, 14);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 80;
  sunLight.shadow.camera.left = -22;
  sunLight.shadow.camera.right = 22;
  sunLight.shadow.camera.top = 22;
  sunLight.shadow.camera.bottom = -22;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.03;
  scene.add(sunLight);

  const gridTexture = createGridTexture();
  const groundGeometry = new THREE.PlaneGeometry(160, 160);
  const groundMaterial = new THREE.MeshStandardNodeMaterial({
    map: gridTexture,
    roughness: 0.92,
    metalness: 0.0,
  });

  const ground = new THREE.Mesh(groundGeometry, groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Subtle calibration block to confirm directional light and PCF shadow reception.
  const markerGeometry = new THREE.BoxGeometry(1.2, 1.0, 2.4);
  const markerMaterial = new THREE.MeshStandardNodeMaterial({
    color: 0xc2ccd1,
    roughness: 0.65,
    metalness: 0.05,
  });
  const marker = new THREE.Mesh(markerGeometry, markerMaterial);
  marker.position.set(0, 0.5, 0);
  marker.castShadow = true;
  marker.receiveShadow = true;
  scene.add(marker);

  const dispose = (): void => {
    gridTexture.dispose();
    groundGeometry.dispose();
    groundMaterial.dispose();
    markerGeometry.dispose();
    markerMaterial.dispose();
  };

  return { scene, camera, dispose };
}
