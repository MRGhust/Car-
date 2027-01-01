import { describe, expect, it } from 'vitest';
import { createSteeringFilterState, updateKeyboardSteering } from '../src/input/steeringFilter.ts';
import { createDrivetrainState, sampleTorqueCurve, stepDrivetrain } from '../src/vehicle/drivetrain.ts';
import { solveSuspension, type WheelSuspensionInput } from '../src/vehicle/suspension.ts';
import {
  computeEffectiveMu,
  computeTireForces,
  createTirePeakCache,
  pacejkaNormalized,
} from '../src/vehicle/tireModel.ts';
import { VEHICLE_CONFIG } from '../src/vehicle/vehicleConfig.ts';

describe('tireModel (pure)', () => {
  const cfg = VEHICLE_CONFIG.tire;
  const peaks = createTirePeakCache(cfg);

  it('peaks and then falls off for both longitudinal and lateral Pacejka curves', () => {
    const fxPeak = pacejkaNormalized(peaks.kappaPeak, cfg.longitudinal);
    const fxLock = pacejkaNormalized(1.0, cfg.longitudinal);
    expect(fxPeak).toBeGreaterThan(0.99);
    expect(fxLock).toBeLessThan(fxPeak * 0.9);
    expect(peaks.kappaPeak).toBeGreaterThan(0.10);
    expect(peaks.kappaPeak).toBeLessThan(0.28);

    const fyPeak = pacejkaNormalized(peaks.alphaPeak, cfg.lateral);
    const fyHigh = pacejkaNormalized(0.9, cfg.lateral);
    expect(fyPeak).toBeGreaterThan(0.99);
    expect(fyHigh).toBeLessThan(fyPeak);
  });

  it('applies load sensitivity (higher load lowers effective mu)', () => {
    const muLow = computeEffectiveMu(0.8, 2000, 3200, cfg);
    const muNom = computeEffectiveMu(0.8, 3200, 3200, cfg);
    const muHigh = computeEffectiveMu(0.8, 6000, 3200, cfg);
    expect(muLow).toBeGreaterThan(muNom);
    expect(muNom).toBeCloseTo(0.8, 6);
    expect(muHigh).toBeLessThan(muNom);
  });

  it('respects the combined-slip friction ellipse and reduces lateral grip under lockup', () => {
    const baseInput = {
      vx: 15,
      vy: 3.0,
      wheelRadius: 0.384,
      normalLoad: 3200,
      nominalLoad: 3200,
      cornerMass: 326,
      surfaceMu: 0.8,
      rollingResistance: 0.02,
      gripStiffnessScale: 1,
      handbrakeOrBrakeHold: false,
    };
    const freeRolling = computeTireForces({ ...baseInput, wheelOmega: 15 / 0.384 }, cfg, peaks);
    const locked = computeTireForces({ ...baseInput, wheelOmega: 0 }, cfg, peaks);

    expect(Math.hypot(freeRolling.fx, freeRolling.fy)).toBeLessThanOrEqual(freeRolling.fMax + 1e-6);
    expect(Math.hypot(locked.fx, locked.fy)).toBeLessThanOrEqual(locked.fMax + 1e-6);
    // Locking rear wheel consumes friction ellipse longitudinally -> large drop in lateral force.
    expect(Math.abs(locked.fy)).toBeLessThan(Math.abs(freeRolling.fy) * 0.5);
  });

  it('returns zero dynamic forces when airborne (normalLoad = 0)', () => {
    const out = computeTireForces(
      {
        vx: 20,
        vy: 5,
        wheelOmega: 60,
        wheelRadius: 0.384,
        normalLoad: 0,
        nominalLoad: 3200,
        cornerMass: 326,
        surfaceMu: 0.8,
        rollingResistance: 0.02,
        gripStiffnessScale: 1,
        handbrakeOrBrakeHold: false,
      },
      cfg,
      peaks,
    );
    expect(out.fx).toBe(0);
    expect(out.fy).toBe(0);
    expect(out.fRolling).toBe(0);
  });
});

describe('suspension (pure)', () => {
  const up = { x: 0, y: 1, z: 0 };
  const mk = (dist: number, vy: number, isFront: boolean): WheelSuspensionInput => ({
    grounded: true,
    hitDistance: dist,
    hitNormal: up,
    hardpointVelocity: { x: 0, y: vy, z: 0 },
    wheelRadius: 0.384,
    isFront,
  });

  it('produces stronger rebound damping than bump damping for equal speed', () => {
    const bump = solveSuspension(
      [mk(0.54, -1.0, true), mk(0.54, -1.0, true), mk(0.54, -1.0, false), mk(0.54, -1.0, false)],
      up,
      1300,
      VEHICLE_CONFIG.suspension,
      9.81,
    );
    const rebound = solveSuspension(
      [mk(0.54, +1.0, true), mk(0.54, +1.0, true), mk(0.54, +1.0, false), mk(0.54, +1.0, false)],
      up,
      1300,
      VEHICLE_CONFIG.suspension,
      9.81,
    );
    expect(bump[0].damperForce).toBeGreaterThan(0);
    expect(rebound[0].damperForce).toBeLessThan(0);
    expect(Math.abs(rebound[0].damperForce)).toBeGreaterThan(Math.abs(bump[0].damperForce));
  });

  it('transfers roll stiffness via anti-roll bars without affecting heave symmetry', () => {
    const symmetric = solveSuspension(
      [mk(0.54, 0, true), mk(0.54, 0, true), mk(0.54, 0, false), mk(0.54, 0, false)],
      up,
      1300,
      VEHICLE_CONFIG.suspension,
      9.81,
    );
    expect(symmetric[0].arbForce).toBe(0);
    expect(symmetric[1].arbForce).toBe(0);

    const rolled = solveSuspension(
      [mk(0.49, 0, true), mk(0.59, 0, true), mk(0.54, 0, false), mk(0.54, 0, false)],
      up,
      1300,
      VEHICLE_CONFIG.suspension,
      9.81,
    );
    expect(rolled[0].arbForce).toBeGreaterThan(0);
    expect(rolled[1].arbForce).toBe(-rolled[0].arbForce);
  });

  it('engages progressive bump stop near bottom-out', () => {
    const mid = solveSuspension(
      [mk(0.49, 0, true), mk(0.49, 0, true), mk(0.49, 0, false), mk(0.49, 0, false)],
      up,
      1300,
      VEHICLE_CONFIG.suspension,
      9.81,
    );
    const deep = solveSuspension(
      [mk(0.40, 0, true), mk(0.40, 0, true), mk(0.40, 0, false), mk(0.40, 0, false)],
      up,
      1300,
      VEHICLE_CONFIG.suspension,
      9.81,
    );
    expect(deep[0].springForce).toBeGreaterThan(mid[0].springForce * 2.5);
  });
});

describe('drivetrain & steering filter (pure)', () => {
  it('peaks torque at ~400 Nm and disconnects rear drive during handbrake', () => {
    expect(sampleTorqueCurve(4400, VEHICLE_CONFIG.drivetrain)).toBeCloseTo(400, 1);

    const state = createDrivetrainState();
    const out = stepDrivetrain(
      state,
      {
        throttle: 1,
        brake: 0,
        handbrake: 1,
        shiftUp: false,
        shiftDown: false,
        autoTransmission: true,
        vehicleSpeedLong: 14,
        wheelOmegas: [36, 36, 0, 0],
        dt: 1 / 120,
      },
      VEHICLE_CONFIG.drivetrain,
    );
    expect(out.rearDriveConnected).toBe(false);
    expect(out.driveTorques[0]).toBeGreaterThan(0);
    expect(out.driveTorques[2]).toBe(0);
    expect(out.brakeTorques[2]).toBeGreaterThan(5000);
  });

  it('steers back faster when counter-steering than when turning in', () => {
    const maxRad = VEHICLE_CONFIG.maxMechanicalSteerRad;
    const sTurn = createSteeringFilterState();
    const aTurn = updateKeyboardSteering(sTurn, 1, 20, 0, 0, 0.05, maxRad);

    const sCounter = createSteeringFilterState();
    sCounter.value = 0.8; // currently steering left while sliding right (+lat)
    const before = sCounter.value;
    updateKeyboardSteering(sCounter, -1, 20, 3.0, -0.5, 0.05, maxRad);
    const deltaCounter = Math.abs(sCounter.value - before);

    expect(deltaCounter).toBeGreaterThan(Math.abs(aTurn) * 1.5);
  });
});
