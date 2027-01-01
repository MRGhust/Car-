import { describe, expect, it } from 'vitest';
import { CAR_SPEC } from '../src/car/carSpec.ts';
import { createSimulation, FIXED_DT } from '../src/sim/simulation.ts';
import { generateStage } from '../src/stage/stageGenerator.ts';
import { computeAutodriveInput } from '../src/vehicle/autodrive.ts';

describe('Autodrive full stage completion', () => {
  it('completes the 3.5 km seeded stage without falling through terrain or getting stuck', async () => {
    const stage = generateStage(1337);
    const sim = await createSimulation({
      stage,
      spec: CAR_SPEC,
      assistPreset: 'normal',
      autodrive: true,
    });

    try {
      const maxSimSeconds = 360;
      const maxTicks = Math.round(maxSimSeconds / FIXED_DT);
      let fellThrough = false;
      let maxSpeedKmh = 0;
      let maxLateralAbs = 0;
      let lastLogS = 0;
      let minGroundedOnRoad = 4;

      for (let i = 0; i < maxTicks; i += 1) {
        const snap = sim.getSnapshot();
        const input = computeAutodriveInput(sim.autodriveState, stage, snap, FIXED_DT);
        sim.stepFixed(input);

        const after = sim.getSnapshot();
        expect(Number.isFinite(after.position.x)).toBe(true);
        expect(Number.isFinite(after.position.y)).toBe(true);
        expect(Number.isFinite(after.position.z)).toBe(true);

        const groundY = stage.sampleHeight(after.position.x, after.position.z);
        if (after.position.y < groundY - 1.5) {
          fellThrough = true;
          console.error(`Fell through at s=${sim.getDistanceS().toFixed(1)}, y=${after.position.y.toFixed(2)}, groundY=${groundY.toFixed(2)}`);
          break;
        }
        if (after.speedKmh > maxSpeedKmh) maxSpeedKmh = after.speedKmh;
        const latAbs = Math.abs(sim.getLateralOffsetM());
        if (latAbs > maxLateralAbs) maxLateralAbs = latAbs;
        if (after.groundedWheels < minGroundedOnRoad) minGroundedOnRoad = after.groundedWheels;

        if (sim.getDistanceS() - lastLogS >= 700) {
          lastLogS = sim.getDistanceS();
          console.log(`[autodrive] s=${sim.getDistanceS().toFixed(0)}/${stage.length.toFixed(0)} m, t=${sim.getTimeS().toFixed(1)} s, v=${after.speedKmh.toFixed(1)} km/h, lat=${sim.getLateralOffsetM().toFixed(2)} m, surface=${after.dominantSurface.surface}`);
        }

        if (sim.isAutodriveFinished()) {
          break;
        }
      }

      console.log(
        `[autodrive RESULT] finished=${sim.isAutodriveFinished()}, s=${sim.getDistanceS().toFixed(1)}/${stage.length.toFixed(1)} m, time=${sim.getTimeS().toFixed(2)} s, maxSpeed=${maxSpeedKmh.toFixed(1)} km/h, maxLat=${maxLateralAbs.toFixed(2)} m, recoveries=${sim.autodriveState.recoveryCount}, minGrounded=${minGroundedOnRoad}`,
      );

      expect(fellThrough).toBe(false);
      expect(sim.isAutodriveFinished()).toBe(true);
      expect(sim.autodriveState.recoveryCount).toBe(0);
      expect(sim.getResetCount()).toBe(0);
    } finally {
      sim.dispose();
    }
  }, 120_000);
});
