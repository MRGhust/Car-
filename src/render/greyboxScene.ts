import * as THREE from 'three/webgpu';
import type { StageData } from '../stage/stageGenerator.ts';
import { SurfaceId } from '../stage/surface.ts';

export interface GreyboxSceneHandle {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly dispose: () => void;
}

/** Physically plausible linear albedos per SPEC.md section 7 (visual-only; physics untouched). */
const LINEAR_SURFACE_COLORS: Readonly<Record<number, readonly [number, number, number]>> = {
  [SurfaceId.PackedGravel]: [0.19, 0.165, 0.135],
  [SurfaceId.LooseGravel]: [0.24, 0.195, 0.145],
  [SurfaceId.Mud]: [0.06, 0.045, 0.032],
  [SurfaceId.ForestFloor]: [0.055, 0.048, 0.033],
  [SurfaceId.GrassVerge]: [0.065, 0.105, 0.045],
  [SurfaceId.Water]: [0.025, 0.065, 0.095],
};

function createGate(
  x: number,
  y: number,
  z: number,
  yawRad: number,
  width: number,
  bannerColor: number,
  disposables: Array<{ dispose(): void }>,
): THREE.Group {
  const gate = new THREE.Group();
  gate.position.set(x, y, z);
  gate.rotation.y = yawRad;

  const postGeo = new THREE.CylinderGeometry(0.14, 0.14, 4.4, 8);
  const barGeo = new THREE.BoxGeometry(width + 1.0, 0.65, 0.25);
  const postMat = new THREE.MeshStandardNodeMaterial({ color: 0x22262a, roughness: 0.65, metalness: 0.3 });
  const barMat = new THREE.MeshStandardNodeMaterial({ color: bannerColor, roughness: 0.58 });
  disposables.push(postGeo, barGeo, postMat, barMat);

  const halfW = width * 0.5 + 0.5;
  const left = new THREE.Mesh(postGeo, postMat);
  left.position.set(-halfW, 2.2, 0);
  left.castShadow = true;
  left.receiveShadow = true;
  const right = new THREE.Mesh(postGeo, postMat);
  right.position.set(halfW, 2.2, 0);
  right.castShadow = true;
  right.receiveShadow = true;
  const bar = new THREE.Mesh(barGeo, barMat);
  bar.position.set(0, 4.15, 0);
  bar.castShadow = true;
  bar.receiveShadow = true;
  gate.add(left, right, bar);
  return gate;
}

export function createGreyboxScene(stage: StageData): GreyboxSceneHandle {
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(
    60,
    Math.max(window.innerWidth, 1) / Math.max(window.innerHeight, 1),
    0.15,
    1200,
  );

  // Macro terrain heightfield mesh aligned directly with Rapier visualHeights (row-major [iz*size+ix]).
  const size = stage.heightfieldSize;
  const terrainGeo = track(new THREE.PlaneGeometry(stage.worldSize, stage.worldSize, size - 1, size - 1));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.getAttribute('position') as THREE.BufferAttribute;
  const vertCount = posAttr.count;
  const terrainColors = new Float32Array(vertCount * 3);
  const forestCol = LINEAR_SURFACE_COLORS[SurfaceId.ForestFloor]!;
  const grassCol = LINEAR_SURFACE_COLORS[SurfaceId.GrassVerge]!;

  for (let i = 0; i < vertCount; i += 1) {
    const h = stage.visualHeights[i]!;
    posAttr.setY(i, h);
    const tint = Math.max(0.75, Math.min(1.22, 0.85 + (h - 10) * 0.012));
    const useGrass =
      stage.clearingCenter !== null &&
      Math.hypot(posAttr.getX(i) - stage.clearingCenter.x, posAttr.getZ(i) - stage.clearingCenter.z) <
        stage.clearingCenter.radius;
    const base = useGrass ? grassCol : forestCol;
    terrainColors[i * 3] = base[0] * tint;
    terrainColors[i * 3 + 1] = base[1] * tint;
    terrainColors[i * 3 + 2] = base[2] * tint;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(terrainColors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = track(
    new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.0 }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = false;
  scene.add(terrainMesh);

  // Remap ribbon vertex colours to realistic linear albedos without touching stageGenerator.
  if (stage.roadRibbon !== null) {
    const r = stage.roadRibbon;
    const linearColors = new Float32Array(r.colors.length);
    for (let i = 0; i < r.colors.length; i += 3) {
      // Stage debugColor encodes surface tint; convert sRGB-ish tone to physically plausible linear range.
      linearColors[i] = Math.pow(r.colors[i]!, 2.2) * 0.62;
      linearColors[i + 1] = Math.pow(r.colors[i + 1]!, 2.2) * 0.62;
      linearColors[i + 2] = Math.pow(r.colors[i + 2]!, 2.2) * 0.62;
    }
    const roadGeo = track(new THREE.BufferGeometry());
    roadGeo.setAttribute('position', new THREE.BufferAttribute(r.positions, 3));
    roadGeo.setAttribute('color', new THREE.BufferAttribute(linearColors, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(r.uvs, 2));
    roadGeo.setIndex(new THREE.BufferAttribute(r.indices, 1));
    roadGeo.computeVertexNormals();

    const roadMat = track(
      new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.0 }),
    );
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    scene.add(roadMesh);
  }

  // Wooden bridge deck + side rails + shallow stream water sheet beneath bridge.
  if (stage.bridgeDeck !== null) {
    const b = stage.bridgeDeck;
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(b.center.x, b.center.y, b.center.z);
    bridgeGroup.rotation.y = b.yawRad;

    const woodMat = track(new THREE.MeshStandardNodeMaterial({ color: 0x5c432e, roughness: 0.88 }));
    const deckGeo = track(new THREE.BoxGeometry(b.width, b.thickness, b.length));
    const deckMesh = new THREE.Mesh(deckGeo, woodMat);
    deckMesh.castShadow = true;
    deckMesh.receiveShadow = true;
    bridgeGroup.add(deckMesh);

    const railGeo = track(new THREE.BoxGeometry(0.22, 0.72, b.length));
    const railL = new THREE.Mesh(railGeo, woodMat);
    railL.position.set(-b.width * 0.5 + 0.12, b.thickness * 0.5 + 0.36, 0);
    const railR = new THREE.Mesh(railGeo, woodMat);
    railR.position.set(b.width * 0.5 - 0.12, b.thickness * 0.5 + 0.36, 0);
    railL.castShadow = true;
    railR.castShadow = true;
    bridgeGroup.add(railL, railR);

    const streamGeo = track(new THREE.PlaneGeometry(b.width * 4.5, b.length * 0.7));
    streamGeo.rotateX(-Math.PI / 2);
    const streamMat = track(
      new THREE.MeshStandardNodeMaterial({ color: 0x1d3f52, roughness: 0.12, metalness: 0.05 }),
    );
    const streamMesh = new THREE.Mesh(streamGeo, streamMat);
    streamMesh.position.y = -1.05;
    streamMesh.receiveShadow = true;
    bridgeGroup.add(streamMesh);

    scene.add(bridgeGroup);
  }

  // Start, checkpoint, and finish gates + subtle roadside distance bollards every 50 m.
  if (stage.spline !== null) {
    const startSp = stage.spline.sampleAtS(0);
    scene.add(
      createGate(
        startSp.x,
        stage.sampleHeight(startSp.x, startSp.z),
        startSp.z,
        Math.atan2(-startSp.tx, -startSp.tz),
        startSp.halfWidth * 2,
        0x22c55e,
        disposables,
      ),
    );
    const finSp = stage.spline.sampleAtS(stage.length);
    scene.add(
      createGate(
        finSp.x,
        stage.sampleHeight(finSp.x, finSp.z),
        finSp.z,
        Math.atan2(-finSp.tx, -finSp.tz),
        finSp.halfWidth * 2,
        0xf59e0b,
        disposables,
      ),
    );

    const postGeo = track(new THREE.BoxGeometry(0.14, 0.9, 0.14));
    const postMat = track(new THREE.MeshStandardNodeMaterial({ color: 0xe2e8f0, roughness: 0.6 }));
    const markersPerSide = Math.floor(stage.totalLength / 45);
    const inst = new THREE.InstancedMesh(postGeo, postMat, markersPerSide * 2);
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let m = 1; m <= markersPerSide; m += 1) {
      const s = m * 45;
      const sp = stage.spline.sampleAtS(s);
      const off = sp.halfWidth + 1.0;
      for (const side of [-1, 1] as const) {
        const px = sp.x + sp.rx * off * side;
        const pz = sp.z + sp.rz * off * side;
        const py = stage.sampleHeight(px, pz);
        dummy.position.set(px, py + 0.45, pz);
        dummy.rotation.set(0, Math.atan2(-sp.tx, -sp.tz), 0);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);
        idx += 1;
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = true;
    inst.receiveShadow = true;
    scene.add(inst);
  }

  const dispose = (): void => {
    for (const d of disposables) {
      d.dispose();
    }
  };

  return { scene, camera, dispose };
}
