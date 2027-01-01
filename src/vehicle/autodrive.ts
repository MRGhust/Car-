import { clamp, wrapAnglePi } from '../math/vec3.ts';
import type { VehicleInput, VehicleSnapshot } from '../sim/types.ts';
import type { StageData } from '../stage/stageGenerator.ts';

export interface AutodriveState {
  hintS: number;
  finished: boolean;
  stuckTimerS: number;
  recoveryTimerS: number;
  recoveryCount: number;
  lastProgressS: number;
  maxS: number;
}

export function createAutodriveState(): AutodriveState {
  return {
    hintS: 0,
    finished: false,
    stuckTimerS: 0,
    recoveryTimerS: 0,
    recoveryCount: 0,
    lastProgressS: 0,
    maxS: 0,
  };
}

/**
 * Pure lookahead pure-pursuit + curvature speed-envelope autodrive controller.
 * Keeps lateral demand comfortably inside gravel grip and brakes ahead of hairpins.
 */
export function computeAutodriveInput(
  state: AutodriveState,
  stage: StageData,
  snapshot: VehicleSnapshot,
  dt: number,
): VehicleInput {
  const spline = stage.spline;
  if (spline === null) {
    return { throttle: 0, brake: 1, steer: 0, handbrake: 0, shiftUp: false, shiftDown: false, lookX: 0, lookY: 0 };
  }

  const proj = spline.projectXZ(snapshot.position.x, snapshot.position.z, state.hintS);
  state.hintS = proj.s;
  if (proj.s > state.maxS) {
    state.maxS = proj.s;
  }

  if (proj.s >= stage.length) {
    state.finished = true;
    return {
      throttle: 0,
      brake: 1,
      steer: 0,
      handbrake: snapshot.speedMs > 2 ? 0.5 : 1,
      shiftUp: false,
      shiftDown: false,
      lookX: 0,
      lookY: 0,
    };
  }

  // Stuck detection (should remain 0 on normal runs; safety fallback if wedged).
  if (proj.s > state.lastProgressS + 1.0) {
    state.lastProgressS = proj.s;
    state.stuckTimerS = 0;
  } else {
    state.stuckTimerS += dt;
  }

  if (state.recoveryTimerS > 0) {
    state.recoveryTimerS -= dt;
    return {
      throttle: 0,
      brake: 0.7,
      steer: proj.lateral >= 0 ? -0.5 : 0.5,
      handbrake: 0,
      shiftUp: false,
      shiftDown: false,
      lookX: 0,
      lookY: 0,
    };
  }
  if (state.stuckTimerS > 3.5) {
    state.stuckTimerS = 0;
    state.recoveryTimerS = 1.1;
    state.recoveryCount += 1;
  }

  const speed = Math.max(0, snapshot.speedLongMs);
  const lookDist = clamp(7.5 + speed * 0.48, 8.0, 26.0);
  const target = spline.sampleAtS(proj.s + lookDist);

  // Pull slightly harder back toward centreline if drifting wide.
  const dx = target.x - snapshot.position.x;
  const dz = target.z - snapshot.position.z;
  const targetYaw = Math.atan2(-dx, -dz);
  const carYaw = Math.atan2(-snapshot.forward.x, -snapshot.forward.z);
  const headingErr = wrapAnglePi(targetYaw - carYaw);

  // Map heading error into normalized steer (-1 right, +1 left).
  const steer = clamp(headingErr * 2.15, -1, 1);

  // Scan curvature ahead up to 130 m to compute safe target speed envelope.
  let vTarget = 34.0; // ~122 km/h top pace on open gravel straights
  const aLatSafe = 0.46 * 9.81;
  const aBrakeSafe = 0.48 * 9.81;

  for (let ds = 6; ds <= 130; ds += 4) {
    const ahead = spline.sampleAtS(proj.s + ds);
    const kAbs = Math.abs(ahead.curvatureH);
    let vCorner = 34.0;
    if (kAbs > 0.002) {
      vCorner = Math.sqrt(aLatSafe / kAbs);
    }
    // Slow modestly over steep crests so landings stay straight and controlled.
    if (ahead.zone === 'crest' || ahead.curvatureV < -0.004) {
      vCorner = Math.min(vCorner, 24.0);
    }
    // Slow modestly for wooden bridge and water ford (mu = 0.35).
    if (ahead.zone === 'bridge') {
      vCorner = Math.min(vCorner, 22.0);
    } else if (ahead.zone === 'ford') {
      vCorner = Math.min(vCorner, 15.0);
    } else if (ahead.zone === 'tight') {
      vCorner = Math.min(vCorner, 22.0);
    }
    const vAllowedHere = Math.sqrt(vCorner * vCorner + 2 * aBrakeSafe * Math.max(0, ds - 6));
    if (vAllowedHere < vTarget) {
      vTarget = vAllowedHere;
    }
  }

  // Also ease speed if off-center or facing far from road tangent.
  if (Math.abs(proj.lateral) > 2.2) {
    vTarget = Math.min(vTarget, 14.0);
  }
  if (Math.abs(headingErr) > 0.45) {
    vTarget = Math.min(vTarget, 10.5);
  }

  const speedErr = vTarget - snapshot.speedMs;
  let throttle = 0;
  let brake = 0;
  if (speedErr > 0.6) {
    throttle = clamp(0.35 + speedErr * 0.14, 0.35, 1);
  } else if (speedErr < -1.2) {
    brake = clamp((-speedErr - 0.8) * 0.22, 0.15, 0.95);
  } else if (snapshot.speedMs < vTarget) {
    throttle = 0.25;
  }

  return {
    throttle,
    brake,
    steer,
    handbrake: 0,
    shiftUp: false,
    shiftDown: false,
    lookX: 0,
    lookY: 0,
  };
}
