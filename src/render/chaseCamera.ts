import * as THREE from 'three/webgpu';
import { clamp, lerp } from '../math/vec3.ts';
import type { InterpolatedPose } from '../sim/simulation.ts';
import type { VehicleSnapshot } from '../sim/types.ts';
import type { StageData } from '../stage/stageGenerator.ts';

export type CameraMode = 'chase' | 'far_chase';

export interface ChaseCameraHandle {
  readonly mode: CameraMode;
  cycleMode(): CameraMode;
  snap(pose: InterpolatedPose, snapshot: VehicleSnapshot, stage: StageData): void;
  update(
    pose: InterpolatedPose,
    snapshot: VehicleSnapshot,
    stage: StageData,
    lookX: number,
    lookY: number,
    dt: number,
    elapsedS: number,
  ): void;
}

const MODE_PARAMS: Readonly<
  Record<CameraMode, { distance: number; height: number; lookAhead: number; targetHeight: number }>
> = {
  chase: { distance: 7.4, height: 2.65, lookAhead: 6.0, targetHeight: 1.0 },
  far_chase: { distance: 11.6, height: 4.3, lookAhead: 7.8, targetHeight: 1.2 },
};

export function createChaseCamera(camera: THREE.PerspectiveCamera): ChaseCameraHandle {
  let mode: CameraMode = 'chase';
  const currentPos = new THREE.Vector3();
  const currentTarget = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const velDir = new THREE.Vector3();
  const desiredDir = new THREE.Vector3();
  const desiredPos = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  let currentFov = 60;

  const computeDesired = (
    pose: InterpolatedPose,
    snapshot: VehicleSnapshot,
    stage: StageData,
    lookX: number,
    lookY: number,
  ): void => {
    const p = MODE_PARAMS[mode];
    quat.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w);
    forward.set(0, 0, -1).applyQuaternion(quat).setY(0);
    if (forward.lengthSq() < 1e-6) {
      forward.set(0, 0, -1);
    } else {
      forward.normalize();
    }

    // Blend heading with velocity vector so slides show clearly in third-person.
    const hSpeed = Math.hypot(snapshot.linearVelocity.x, snapshot.linearVelocity.z);
    const velBlend = snapshot.speedLongMs > 2.0 ? clamp((hSpeed - 3.0) / 14.0, 0, 0.45) : 0;
    if (hSpeed > 0.5) {
      velDir.set(snapshot.linearVelocity.x, 0, snapshot.linearVelocity.z).normalize();
      desiredDir.copy(forward).lerp(velDir, velBlend).normalize();
    } else {
      desiredDir.copy(forward);
    }

    // Optional right-stick camera orbit offset.
    if (Math.abs(lookX) > 0.01) {
      const yaw = -lookX * 1.1;
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const nx = desiredDir.x * c + desiredDir.z * s;
      const nz = -desiredDir.x * s + desiredDir.z * c;
      desiredDir.set(nx, 0, nz);
    }

    desiredPos.set(
      pose.position.x - desiredDir.x * p.distance,
      pose.position.y + p.height + lookY * 1.1,
      pose.position.z - desiredDir.z * p.distance,
    );

    // Keep camera spring arm strictly above terrain.
    const groundAtCam = stage.sampleHeight(desiredPos.x, desiredPos.z);
    if (desiredPos.y < groundAtCam + 0.9) {
      desiredPos.y = groundAtCam + 0.9;
    }

    desiredTarget.set(
      pose.position.x + desiredDir.x * p.lookAhead,
      pose.position.y + p.targetHeight,
      pose.position.z + desiredDir.z * p.lookAhead,
    );
  };

  const snap = (pose: InterpolatedPose, snapshot: VehicleSnapshot, stage: StageData): void => {
    computeDesired(pose, snapshot, stage, 0, 0);
    currentPos.copy(desiredPos);
    currentTarget.copy(desiredTarget);
    camera.position.copy(currentPos);
    camera.lookAt(currentTarget);
  };

  const update = (
    pose: InterpolatedPose,
    snapshot: VehicleSnapshot,
    stage: StageData,
    lookX: number,
    lookY: number,
    dt: number,
    elapsedS: number,
  ): void => {
    computeDesired(pose, snapshot, stage, lookX, lookY);
    const posAlpha = 1 - Math.exp(-8.5 * Math.max(0.001, dt));
    const tgtAlpha = 1 - Math.exp(-12.0 * Math.max(0.001, dt));

    currentPos.lerp(desiredPos, posAlpha);
    const groundNow = stage.sampleHeight(currentPos.x, currentPos.z);
    if (currentPos.y < groundNow + 0.85) {
      currentPos.y = groundNow + 0.85;
    }
    currentTarget.lerp(desiredTarget, tgtAlpha);

    // Subtle speed- and surface-roughness shake while grounded.
    const shakeAmp =
      snapshot.groundedWheels > 0
        ? snapshot.dominantSurface.bumpAmplitude * clamp(snapshot.speedMs / 25, 0, 1.4) * 1.4
        : 0;
    const sx = shakeAmp > 0 ? Math.sin(elapsedS * 41.3) * shakeAmp : 0;
    const sy = shakeAmp > 0 ? Math.cos(elapsedS * 53.7) * shakeAmp * 0.8 : 0;

    camera.position.set(currentPos.x + sx, currentPos.y + sy, currentPos.z);
    camera.lookAt(currentTarget);

    // FOV scales 60 deg -> 75 deg with speed per SPEC §6.
    const targetFov = lerp(60, 75, clamp(snapshot.speedKmh / 160, 0, 1));
    currentFov = lerp(currentFov, targetFov, 1 - Math.exp(-4.5 * Math.max(0.001, dt)));
    if (Math.abs(camera.fov - currentFov) > 0.05) {
      camera.fov = currentFov;
      camera.updateProjectionMatrix();
    }
  };

  return {
    get mode() {
      return mode;
    },
    cycleMode(): CameraMode {
      mode = mode === 'chase' ? 'far_chase' : 'chase';
      return mode;
    },
    snap,
    update,
  };
}
