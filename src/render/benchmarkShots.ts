import * as THREE from 'three/webgpu';
import type { InterpolatedPose } from '../sim/simulation.ts';
import type { StageData } from '../stage/stageGenerator.ts';

export interface BenchmarkShotSpec {
  readonly id: number;
  readonly name: string;
  readonly carStartS: number;
  /** Number of fixed 120 Hz ticks to settle suspension before capture. */
  readonly settleTicks: number;
  /** If true, hide the grey-box roof/cabin mesh so cockpit view looks over the hood unobstructed. */
  readonly isCockpit: boolean;
  computeCamera(
    stage: StageData,
    carPose: InterpolatedPose,
    camera: THREE.PerspectiveCamera,
  ): void;
}

function setPoseFromSpline(
  stage: StageData,
  camS: number,
  lateralOffset: number,
  heightAboveGround: number,
  lookS: number,
  lookLateral: number,
  lookHeightOffset: number,
  fov: number,
  camera: THREE.PerspectiveCamera,
): void {
  const sp = stage.spline!.sampleAtS(camS);
  const cx = sp.x + sp.rx * lateralOffset;
  const cz = sp.z + sp.rz * lateralOffset;
  const cy = stage.sampleHeight(cx, cz) + heightAboveGround;

  const lp = stage.spline!.sampleAtS(lookS);
  const lx = lp.x + lp.rx * lookLateral;
  const lz = lp.z + lp.rz * lookLateral;
  const ly = stage.sampleHeight(lx, lz) + lookHeightOffset;

  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.position.set(cx, cy, cz);
  camera.lookAt(lx, ly, lz);
}

/**
 * 5 fixed benchmark camera poses per SPEC.md section 12:
 *   1: Start line   2: Hairpin   3: Jump (crest)   4: Deep forest (tight)   5: Cockpit
 */
export function getBenchmarkShot(id: number, stage: StageData): BenchmarkShotSpec | null {
  const byType = (type: string, index = 0): number => {
    const matches = stage.features.filter((f) => f.type === type);
    return matches[index]?.s ?? 0;
  };

  const crestS = byType('crest', 0);
  const hairpinS = byType('hairpin', 0);
  const tightS = byType('tight', 0);

  switch (id) {
    case 1:
      return {
        id: 1,
        name: 'start_line',
        carStartS: 12,
        settleTicks: 120,
        isCockpit: false,
        computeCamera(st, _pose, cam) {
          // Elevated 3/4 view behind the car looking down the start straight toward horizon & golden sun.
          setPoseFromSpline(st, 2.5, -3.2, 2.6, 36, 0.8, 2.4, 58, cam);
        },
      };
    case 2:
      return {
        id: 2,
        name: 'hairpin',
        carStartS: Math.max(0, hairpinS - 8),
        settleTicks: 120,
        isCockpit: false,
        computeCamera(st, carPose, cam) {
          // Trackside view outside the hairpin apex showing the sweeping bend, banking, and shadows.
          const apex = st.spline!.sampleAtS(hairpinS + 14);
          const cx = apex.x - apex.rx * 13.0;
          const cz = apex.z - apex.rz * 13.0;
          const cy = Math.max(st.sampleHeight(cx, cz) + 4.4, carPose.position.y + 4.0);
          cam.fov = 52;
          cam.updateProjectionMatrix();
          cam.position.set(cx, cy, cz);
          cam.lookAt(carPose.position.x, carPose.position.y + 0.6, carPose.position.z);
        },
      };
    case 3:
      return {
        id: 3,
        name: 'jump_crest',
        carStartS: Math.max(0, crestS - 14),
        settleTicks: 120,
        isCockpit: false,
        computeCamera(st, carPose, cam) {
          // Low 3/4 roadside angle near Crest 1 showing car silhouette, shadows, sky, and fog.
          const sp = st.spline!.sampleAtS(crestS + 2);
          const cx = sp.x + sp.rx * 6.8;
          const cz = sp.z + sp.rz * 6.8;
          const cy = Math.max(st.sampleHeight(cx, cz) + 2.4, carPose.position.y + 1.8);
          cam.fov = 52;
          cam.updateProjectionMatrix();
          cam.position.set(cx, cy, cz);
          cam.lookAt(carPose.position.x, carPose.position.y + 0.9, carPose.position.z);
        },
      };
    case 4:
      return {
        id: 4,
        name: 'deep_forest',
        carStartS: Math.max(0, tightS + 10),
        settleTicks: 120,
        isCockpit: false,
        computeCamera(st, _pose, cam) {
          // Tight narrow section with deep ditches, curving forward into distance haze.
          setPoseFromSpline(st, Math.max(0, tightS - 8), -1.8, 2.7, tightS + 75, 1.5, 2.0, 58, cam);
        },
      };
    case 5:
      return {
        id: 5,
        name: 'cockpit',
        carStartS: 48,
        settleTicks: 120,
        isCockpit: true,
        computeCamera(_st, carPose, cam) {
          const q = new THREE.Quaternion(
            carPose.rotation.x,
            carPose.rotation.y,
            carPose.rotation.z,
            carPose.rotation.w,
          );
          // Driver's eye (left-hand drive) inside cabin looking forward down the hood line.
          const eyeLocal = new THREE.Vector3(-0.36, 0.78, -0.15).applyQuaternion(q);
          const lookLocal = new THREE.Vector3(-0.22, 0.62, -16.0).applyQuaternion(q);
          cam.fov = 62;
          cam.updateProjectionMatrix();
          cam.position.set(
            carPose.position.x + eyeLocal.x,
            carPose.position.y + eyeLocal.y,
            carPose.position.z + eyeLocal.z,
          );
          cam.lookAt(
            carPose.position.x + lookLocal.x,
            carPose.position.y + lookLocal.y,
            carPose.position.z + lookLocal.z,
          );
        },
      };
    default:
      return null;
  }
}
