import { describe, expect, it } from 'vitest';
import { CAR_SPEC } from '../src/car/carSpec.ts';
import { quatIdentity, v3RotateByQuat } from '../src/math/vec3.ts';
import { createSimulation, FIXED_DT, RESET_PENALTY_S } from '../src/sim/simulation.ts';
import { emptyInput } from '../src/sim/types.ts';
import { createFlatTestStage } from '../src/stage/flatTestStage.ts';
import { generateStage } from '../src/stage/stageGenerator.ts';
import { SurfaceId } from '../src/stage/surface.ts';
import { VEHICLE_CONFIG } from '../src/vehicle/vehicleConfig.ts';

function settleCar(sim: Awaited<ReturnType<typeof createSimulation>>, seconds = 2.0): void {
  const ticks = Math.round(seconds / FIXED_DT);
  const idle = emptyInput();
  for (let i = 0; i < ticks; i += 1) {
    sim.stepFixed(idle);
  }
}

function stabilizeSpeed(
  sim: Awaited<ReturnType<typeof createSimulation>>,
  targetSpeedMs: number,
  maxSeconds = 12,
): void {
  const maxTicks = Math.round(maxSeconds / FIXED_DT);
  for (let i = 0; i < maxTicks; i += 1) {
    const speed = sim.getSnapshot().speedLongMs;
    const err = targetSpeedMs - speed;
    if (Math.abs(err) < 0.08 && i > 120) {
      break;
    }
    const throttle = err > 0 ? Math.min(1, 0.25 + err * 0.25) : 0;
    const brake = err < -0.2 ? Math.min(0.8, -err * 0.2) : 0;
    sim.stepFixed({ ...emptyInput(), throttle, brake });
  }
}

describe('Rapier heightfield & bridge collider alignment', () => {
  it('matches analytical sampleHeight on road, off-road (asymmetric X/Z), and bridge deck', async () => {
    const stage = generateStage(1337);
    const sim = await createSimulation({ stage, spec: CAR_SPEC });
    try {
      // Check off-road asymmetric points to catch any row/col transpose bugs.
      const offRoadChecks = [
        [-580, -320],
        [490, -210],
        [-220, 560],
        [520, 410],
        [150, -560],
      ] as const;
      for (const [x, z] of offRoadChecks) {
        const hit = sim.physics.castStaticRay({ x, y: 120, z }, { x: 0, y: -1, z: 0 }, 240);
        expect(hit.hit).toBe(true);
        const expected = stage.sampleHeight(x, z);
        // 3 m heightfield interpolation differs slightly from analytic fBm; check tight agreement.
        expect(Math.abs(hit.point.y - expected)).toBeLessThan(0.5);
      }

      // Check road ribbon points match very closely (< 0.08 m).
      for (const s of [50, 500, 1200, 2200, 3200]) {
        const sp = stage.spline!.sampleAtS(s);
        const hit = sim.physics.castStaticRay(
          { x: sp.x, y: sp.y + 15, z: sp.z },
          { x: 0, y: -1, z: 0 },
          30,
        );
        expect(hit.hit).toBe(true);
        expect(Math.abs(hit.point.y - stage.sampleHeight(sp.x, sp.z))).toBeLessThan(0.08);
      }

      // Check wooden bridge deck collider sits above depressed stream bed.
      const bridge = stage.bridgeDeck!;
      const bHit = sim.physics.castStaticRay(
        { x: bridge.center.x, y: bridge.center.y + 10, z: bridge.center.z },
        { x: 0, y: -1, z: 0 },
        20,
      );
      expect(bHit.hit).toBe(true);
      expect(bHit.isRigidDeck).toBe(true);
      expect(bHit.point.y).toBeCloseTo(bridge.center.y + bridge.thickness * 0.5, 2);
    } finally {
      sim.dispose();
    }
  });
});

describe('Phase 1 Vehicle Acceptance Criteria (Node + Rapier)', () => {
  it('At rest for 5 s: chassis height varies < 1 cm and no creeping', async () => {
    const stage = createFlatTestStage(SurfaceId.PackedGravel);
    const sim = await createSimulation({ stage, spec: CAR_SPEC, assistPreset: 'normal' });
    try {
      settleCar(sim, 2.0);
      const startPos = sim.getSnapshot().position;
      let minY = startPos.y;
      let maxY = startPos.y;
      let maxDrift = 0;
      const ticks = Math.round(5.0 / FIXED_DT);

      for (let i = 0; i < ticks; i += 1) {
        sim.stepFixed(emptyInput());
        const p = sim.getSnapshot().position;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
        const drift = Math.hypot(p.x - startPos.x, p.z - startPos.z);
        if (drift > maxDrift) maxDrift = drift;
      }

      const heightVar = maxY - minY;
      console.log(`[rest 5s] heightVar=${(heightVar * 100).toFixed(4)} cm, maxDrift=${(maxDrift * 100).toFixed(4)} cm, endSpeed=${sim.getSnapshot().speedMs.toFixed(5)} m/s`);
      expect(heightVar).toBeLessThan(0.01);
      expect(maxDrift).toBeLessThan(0.01);
      expect(sim.getSnapshot().speedMs).toBeLessThan(0.02);
    } finally {
      sim.dispose();
    }
  });

  it('0 to 100 km/h on packed gravel in 4 to 7 s (Normal)', async () => {
    const stage = createFlatTestStage(SurfaceId.PackedGravel);
    const sim = await createSimulation({ stage, spec: CAR_SPEC, assistPreset: 'normal' });
    try {
      settleCar(sim, 1.5);
      const targetMs = 100 / 3.6;
      const maxTicks = Math.round(12 / FIXED_DT);
      let timeS = -1;

      for (let i = 1; i <= maxTicks; i += 1) {
        sim.stepFixed({ ...emptyInput(), throttle: 1 });
        if (sim.getSnapshot().speedMs >= targetMs) {
          timeS = i * FIXED_DT;
          break;
        }
      }

      console.log(`[0-100 km/h Normal] time=${timeS.toFixed(3)} s, endGear=${sim.getSnapshot().gear}`);
      expect(timeS).toBeGreaterThanOrEqual(4.0);
      expect(timeS).toBeLessThanOrEqual(7.0);
    } finally {
      sim.dispose();
    }
  });

  it.each(['normal', 'pro'] as const)(
    'Full braking from 80 km/h on packed gravel stops in 28 to 45 m (%s)',
    async (preset) => {
      const stage = createFlatTestStage(SurfaceId.PackedGravel);
      const sim = await createSimulation({ stage, spec: CAR_SPEC, assistPreset: preset });
      try {
        settleCar(sim, 1.0);
        const startSpeedMs = 80 / 3.6;
        // Initialize moving cleanly at exact 80 km/h with matched wheel spin.
        const pose = sim.getSnapshot();
        sim.physics.setChassisPose(
          pose.position,
          quatIdentity(),
          { x: 0, y: 0, z: -startSpeedMs },
          { x: 0, y: 0, z: 0 },
        );
        const w0 = startSpeedMs / CAR_SPEC.wheelRadius;
        sim.vehicleState.wheelOmegas = [w0, w0, w0, w0];
        sim.vehicleState.drivetrain.gear = 2;

        // 0.25 s settle coasting at 80 km/h before slamming brakes
        for (let i = 0; i < 30; i += 1) {
          sim.stepFixed({ ...emptyInput(), throttle: 0.25 });
        }
        const brakeStart = sim.getSnapshot().position;
        const vAtBrake = sim.getSnapshot().speedLongMs;
        // Re-set exact 80 km/h snapshot speed if coast drifted slightly
        sim.physics.setChassisPose(
          brakeStart,
          sim.getSnapshot().rotation,
          { x: 0, y: 0, z: -startSpeedMs },
          { x: 0, y: 0, z: 0 },
        );
        sim.vehicleState.wheelOmegas = [w0, w0, w0, w0];
        const p0 = sim.getSnapshot().position;

        const maxTicks = Math.round(10 / FIXED_DT);
        let distM = 0;
        let stopS = 0;
        for (let i = 1; i <= maxTicks; i += 1) {
          sim.stepFixed({ ...emptyInput(), brake: 1 });
          const snap = sim.getSnapshot();
          distM = Math.hypot(snap.position.x - p0.x, snap.position.z - p0.z);
          if (snap.speedLongMs <= 0.1) {
            stopS = i * FIXED_DT;
            break;
          }
        }

        console.log(`[80-0 km/h ${preset}] preCoastV=${(vAtBrake * 3.6).toFixed(1)} km/h -> dist=${distM.toFixed(2)} m in ${stopS.toFixed(2)} s`);
        expect(distM).toBeGreaterThanOrEqual(28.0);
        expect(distM).toBeLessThanOrEqual(45.0);
      } finally {
        sim.dispose();
      }
    },
  );

  it('Full mechanical steering lock (32 deg) at 60 km/h on flat ground does not roll', async () => {
    const stage = createFlatTestStage(SurfaceId.PackedGravel);
    const sim = await createSimulation({ stage, spec: CAR_SPEC, assistPreset: 'normal' });
    try {
      settleCar(sim, 1.0);
      stabilizeSpeed(sim, 60 / 3.6);
      const maxSteerRad = VEHICLE_CONFIG.maxMechanicalSteerRad;
      expect(maxSteerRad).toBeCloseTo((32 * Math.PI) / 180, 5);

      let minUpDot = 1.0;
      const ticks = Math.round(3.0 / FIXED_DT);
      for (let i = 0; i < ticks; i += 1) {
        sim.stepFixed({ ...emptyInput(), throttle: 0.45, steer: 1 }, maxSteerRad);
        const snap = sim.getSnapshot();
        const up = v3RotateByQuat({ x: 0, y: 1, z: 0 }, snap.rotation);
        if (up.y < minUpDot) minUpDot = up.y;
        expect(Number.isFinite(snap.position.y)).toBe(true);
      }

      console.log(`[32 deg lock @ 60 km/h] minUpDot=${minUpDot.toFixed(4)} (max tilt=${((Math.acos(Math.min(1, minUpDot)) * 180) / Math.PI).toFixed(2)} deg)`);
      expect(minUpDot).toBeGreaterThan(0.75);
    } finally {
      sim.dispose();
    }
  });

  it('Handbrake plus steering at 50 km/h rotates >= 90 deg within 2 s', async () => {
    const stage = createFlatTestStage(SurfaceId.PackedGravel);
    const sim = await createSimulation({ stage, spec: CAR_SPEC, assistPreset: 'normal' });
    try {
      settleCar(sim, 1.0);
      const v0 = 50 / 3.6;
      const pose = sim.getSnapshot();
      sim.physics.setChassisPose(
        pose.position,
        quatIdentity(),
        { x: 0, y: 0, z: -v0 },
        { x: 0, y: 0, z: 0 },
      );
      const w0 = v0 / CAR_SPEC.wheelRadius;
      sim.vehicleState.wheelOmegas = [w0, w0, w0, w0];
      sim.vehicleState.drivetrain.gear = 2;

      let totalYaw = 0;
      let prevYaw = Math.atan2(-sim.getSnapshot().forward.x, -sim.getSnapshot().forward.z);
      const ticks = Math.round(2.0 / FIXED_DT);

      for (let i = 0; i < ticks; i += 1) {
        sim.stepFixed({ ...emptyInput(), steer: 1, handbrake: 1 });
        const f = sim.getSnapshot().forward;
        const yaw = Math.atan2(-f.x, -f.z);
        let dYaw = yaw - prevYaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        totalYaw += dYaw;
        prevYaw = yaw;
      }

      const yawDeg = (Math.abs(totalYaw) * 180) / Math.PI;
      console.log(`[handbrake + steer @ 50 km/h, 2.0 s] yaw=${yawDeg.toFixed(1)} deg, endSpeed=${sim.getSnapshot().speedKmh.toFixed(1)} km/h`);
      expect(yawDeg).toBeGreaterThanOrEqual(90.0);
    } finally {
      sim.dispose();
    }
  });

  it('R reset places car upright on road with zero velocity and adds 5 s penalty', async () => {
    const stage = generateStage(1337);
    const sim = await createSimulation({ stage, spec: CAR_SPEC, startS: 100 });
    try {
      sim.stepFixed({ ...emptyInput(), throttle: 1, steer: 0.4 });
      const beforePenalty = sim.getPenaltyS();
      sim.resetToRoad();
      expect(sim.getResetCount()).toBe(1);
      expect(sim.getPenaltyS() - beforePenalty).toBeCloseTo(RESET_PENALTY_S, 6);
      expect(sim.getSnapshot().speedMs).toBeLessThan(0.01);
      const up = v3RotateByQuat({ x: 0, y: 1, z: 0 }, sim.getSnapshot().rotation);
      expect(up.y).toBeGreaterThan(0.99);
    } finally {
      sim.dispose();
    }
  });
});
