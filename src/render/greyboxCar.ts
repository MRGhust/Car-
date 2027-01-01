import * as THREE from 'three/webgpu';
import type { CarSpec } from '../car/carSpec.ts';
import type { InterpolatedPose } from '../sim/simulation.ts';

export interface GreyboxCarHandle {
  readonly group: THREE.Group;
  update(pose: InterpolatedPose): void;
  dispose(): void;
}

/**
 * Grey-box vehicle visual built strictly from measured CAR_SPEC dimensions
 * (CarConcept.glb visual integration stays in Phase 5).
 */
export function createGreyboxCar(spec: CarSpec): GreyboxCarHandle {
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const bodyMat = track(
    new THREE.MeshStandardNodeMaterial({ color: 0x8c959d, roughness: 0.38, metalness: 0.25 }),
  );
  const cabinMat = track(
    new THREE.MeshStandardNodeMaterial({ color: 0x161b20, roughness: 0.16, metalness: 0.35 }),
  );
  const tyreMat = track(
    new THREE.MeshStandardNodeMaterial({ color: 0x131517, roughness: 0.90, metalness: 0.0 }),
  );
  const rimMat = track(
    new THREE.MeshStandardNodeMaterial({ color: 0x8b959c, roughness: 0.30, metalness: 0.78 }),
  );
  const headMat = track(
    new THREE.MeshStandardNodeMaterial({ color: 0xfff3c4, emissive: 0xffe4a0, emissiveIntensity: 0.6, roughness: 0.2 }),
  );
  const tailMat = track(
    new THREE.MeshStandardNodeMaterial({ color: 0xd93838, emissive: 0xb91c1c, emissiveIntensity: 0.7, roughness: 0.3 }),
  );

  // Narrower visual body between wheels so steering/spin/travel read clearly in Phase 1 grey-box.
  // (Physics hull and CAR_SPEC.bodyWidth remain exact measured CarConcept dimensions.)
  const visualBodyWidth = spec.frontTrack - spec.wheelWidth - 0.12;
  const chassisGeo = track(new THREE.BoxGeometry(visualBodyWidth, 0.46, spec.bodyLength));
  const chassisMesh = new THREE.Mesh(chassisGeo, bodyMat);
  chassisMesh.position.set(0, 0.04, -0.05);
  chassisMesh.castShadow = true;
  chassisMesh.receiveShadow = true;
  group.add(chassisMesh);

  // Low concept canopy cabin.
  const cabinGeo = track(new THREE.BoxGeometry(visualBodyWidth * 0.86, 0.42, spec.bodyLength * 0.44));
  const cabinMesh = new THREE.Mesh(cabinGeo, cabinMat);
  cabinMesh.position.set(0, 0.46, 0.14);
  cabinMesh.castShadow = true;
  cabinMesh.receiveShadow = true;
  group.add(cabinMesh);

  // Headlights (-Z forward) and taillights (+Z rear) so orientation reads instantly.
  const lampGeo = track(new THREE.BoxGeometry(visualBodyWidth * 0.82, 0.10, 0.08));
  const headBar = new THREE.Mesh(lampGeo, headMat);
  headBar.position.set(0, 0.14, -spec.bodyLength * 0.5 - 0.06);
  group.add(headBar);

  const tailBar = new THREE.Mesh(lampGeo, tailMat);
  tailBar.position.set(0, 0.18, spec.bodyLength * 0.5 - 0.04);
  group.add(tailBar);

  // Wheel assemblies: steerPivot (yaw +Y) -> spinMesh (pitch -X for forward roll).
  const wheelGeo = track(new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, spec.wheelWidth, 24));
  wheelGeo.rotateZ(Math.PI * 0.5);
  const spokeGeo = track(new THREE.BoxGeometry(spec.wheelWidth + 0.02, spec.wheelRadius * 1.4, 0.08));

  const steerPivots: THREE.Group[] = [];
  const spinGroups: THREE.Group[] = [];

  for (const w of spec.wheels) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(w.mountLocal.x, w.mountLocal.y - 0.16, w.mountLocal.z);

    const spinGroup = new THREE.Group();
    const tyreMesh = new THREE.Mesh(wheelGeo, tyreMat);
    tyreMesh.castShadow = true;
    tyreMesh.receiveShadow = true;
    spinGroup.add(tyreMesh);

    const spokeMesh = new THREE.Mesh(spokeGeo, rimMat);
    spinGroup.add(spokeMesh);

    steerPivot.add(spinGroup);
    group.add(steerPivot);
    steerPivots.push(steerPivot);
    spinGroups.push(spinGroup);
  }

  const update = (pose: InterpolatedPose): void => {
    group.position.set(pose.position.x, pose.position.y, pose.position.z);
    group.quaternion.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w);

    for (let i = 0; i < 4; i += 1) {
      const ws = spec.wheels[i]!;
      const wp = pose.wheels[i]!;
      const pivot = steerPivots[i]!;
      const spin = spinGroups[i]!;
      pivot.position.set(ws.mountLocal.x, ws.mountLocal.y - wp.suspLength, ws.mountLocal.z);
      pivot.rotation.y = wp.steerAngleRad;
      // Forward is -Z, so forward rolling torque is negative rotation around +X.
      spin.rotation.x = -wp.spinAngleRad;
    }
  };

  const dispose = (): void => {
    for (const d of disposables) {
      d.dispose();
    }
  };

  return { group, update, dispose };
}
