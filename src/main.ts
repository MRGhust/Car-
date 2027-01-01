import './styles.css';
import {
  freezeGameState,
  installReadOnlyGameState,
  type GameDebugState,
} from './app/gameState.ts';
import { parseUrlParams } from './app/urlParams.ts';
import { CAR_SPEC } from './car/carSpec.ts';
import { GamepadInput } from './input/gamepadInput.ts';
import { KeyboardInput } from './input/keyboardInput.ts';
import { createSteeringFilterState, updateKeyboardSteering } from './input/steeringFilter.ts';
import { createChaseCamera } from './render/chaseCamera.ts';
import { createGreyboxCar } from './render/greyboxCar.ts';
import { createGreyboxScene } from './render/greyboxScene.ts';
import { createRenderer } from './render/renderer.ts';
import { createSimulation } from './sim/simulation.ts';
import type { VehicleInput } from './sim/types.ts';
import { generateStage } from './stage/stageGenerator.ts';
import { SURFACES } from './stage/surface.ts';
import { DebugOverlay } from './ui/debugOverlay.ts';
import { VEHICLE_CONFIG } from './vehicle/vehicleConfig.ts';

function showFatalError(message: string): void {
  const box = document.createElement('div');
  box.className = 'fatal-error';
  box.setAttribute('role', 'alert');
  box.textContent = `Initialization failed: ${message}`;
  document.body.appendChild(box);
}

async function bootstrap(): Promise<void> {
  const urlParams = parseUrlParams(window.location.search);
  const canvas = document.getElementById('scene-canvas');
  const overlayEl = document.getElementById('debug-overlay');
  if (!(canvas instanceof HTMLCanvasElement) || !(overlayEl instanceof HTMLElement)) {
    throw new Error('Missing required #scene-canvas or #debug-overlay element.');
  }

  const stage = generateStage(urlParams.seed);
  let autoTransmission = true;
  const sim = await createSimulation({
    stage,
    spec: CAR_SPEC,
    assistPreset: urlParams.assists,
    autoTransmission,
    autodrive: urlParams.autodrive,
  });

  const sceneHandle = createGreyboxScene(stage);
  const carVisual = createGreyboxCar(CAR_SPEC);
  sceneHandle.scene.add(carVisual.group);
  const chaseCam = createChaseCamera(sceneHandle.camera);
  chaseCam.snap(sim.getInterpolatedPose(), sim.getSnapshot(), stage);
  carVisual.update(sim.getInterpolatedPose());

  const overlay = new DebugOverlay(overlayEl, urlParams.debug);
  const ctx = await createRenderer(canvas, sceneHandle.camera);

  let paused = false;
  const steerFilter = createSteeringFilterState();
  const gamepad = new GamepadInput();
  const keyboard = new KeyboardInput({
    onCycleCamera: () => {
      chaseCam.cycleMode();
    },
    onReset: () => {
      if (!paused) {
        sim.resetToRoad();
        chaseCam.snap(sim.getInterpolatedPose(), sim.getSnapshot(), stage);
      }
    },
    onToggleHud: () => {
      overlay.toggle();
    },
    onTogglePause: () => {
      paused = !paused;
    },
    onToggleTransmission: () => {
      autoTransmission = !autoTransmission;
      sim.setAutoTransmission(autoTransmission);
    },
  });

  const makeState = (fps: number, frameTimeMs: number): GameDebugState => {
    const snap = sim.getSnapshot();
    const info = ctx.renderer.info;
    return freezeGameState({
      phase: 1,
      backend: ctx.backend,
      fps,
      frameTimeMs,
      drawCalls: info.render.drawCalls,
      triangles: info.render.triangles,
      textures: info.memory.textures,
      seed: urlParams.seed,
      shot: urlParams.shot,
      debug: urlParams.debug,
      autodrive: urlParams.autodrive,
      autodriveFinished: sim.isAutodriveFinished(),
      stageLengthM: stage.length,
      timeS: sim.getTimeS(),
      penaltyS: sim.getPenaltyS(),
      resetCount: sim.getResetCount(),
      paused,
      autoTransmission,
      cameraMode: chaseCam.mode,
      car: {
        position: [snap.position.x, snap.position.y, snap.position.z],
        forward: [snap.forward.x, snap.forward.y, snap.forward.z],
        speedKmh: snap.speedKmh,
        rpm: snap.rpm,
        gear: snap.gear,
        groundedWheels: snap.groundedWheels,
        distanceS: sim.getDistanceS(),
        lateralOffsetM: sim.getLateralOffsetM(),
        surface: SURFACES[snap.dominantSurface.surface]!.name,
        wheelCompression: [
          snap.wheels[0].compression,
          snap.wheels[1].compression,
          snap.wheels[2].compression,
          snap.wheels[3].compression,
        ],
        wheelSlipRatio: [
          snap.wheels[0].slipRatio,
          snap.wheels[1].slipRatio,
          snap.wheels[2].slipRatio,
          snap.wheels[3].slipRatio,
        ],
      },
    });
  };

  let latestState = makeState(0, 0);
  installReadOnlyGameState(window, () => latestState);

  let smoothedFrameMs = 16.67;
  let lastOverlayUpdateMs = 0;

  window.addEventListener('beforeunload', () => {
    keyboard.dispose();
    carVisual.dispose();
    sceneHandle.dispose();
    sim.dispose();
    ctx.dispose();
  });

  await ctx.renderer.setAnimationLoop(() => {
    ctx.timer.update();
    const rawDelta = ctx.timer.getDelta();
    const deltaS = Math.min(Math.max(rawDelta, 0), 0.1);
    const frameMs = deltaS * 1000;
    if (frameMs > 0) {
      smoothedFrameMs = smoothedFrameMs * 0.9 + frameMs * 0.1;
    }

    const kb = keyboard.sample();
    const gp = gamepad.sample();
    if (gp.cycleCamera) {
      chaseCam.cycleMode();
    }

    const snapBefore = sim.getSnapshot();
    const yawRate = snapBefore.angularVelocity.y;
    const kbSteer = updateKeyboardSteering(
      steerFilter,
      kb.steerTarget,
      snapBefore.speedMs,
      snapBefore.speedLatMs,
      yawRate,
      deltaS,
      VEHICLE_CONFIG.maxMechanicalSteerRad,
    );

    const combinedInput: VehicleInput = gp.connected && gp.anyActive
      ? {
          throttle: Math.max(kb.throttle, gp.throttle),
          brake: Math.max(kb.brake, gp.brake),
          steer: Math.abs(gp.steer) > 0.01 ? gp.steer : kbSteer,
          handbrake: Math.max(kb.handbrake, gp.handbrake),
          shiftUp: kb.shiftUp || gp.shiftUp,
          shiftDown: kb.shiftDown || gp.shiftDown,
          lookX: gp.lookX,
          lookY: gp.lookY,
        }
      : {
          throttle: kb.throttle,
          brake: kb.brake,
          steer: kbSteer,
          handbrake: kb.handbrake,
          shiftUp: kb.shiftUp,
          shiftDown: kb.shiftDown,
          lookX: gp.lookX,
          lookY: gp.lookY,
        };

    if (!paused) {
      sim.advanceFrame(deltaS, combinedInput);
    }

    const pose = sim.getInterpolatedPose();
    const snap = sim.getSnapshot();
    carVisual.update(pose);
    chaseCam.update(pose, snap, stage, combinedInput.lookX, combinedInput.lookY, deltaS, sim.getTimeS());

    // Keep directional shadow frustum centered near the car.
    sceneHandle.sunLight.target.position.set(pose.position.x, pose.position.y, pose.position.z);
    sceneHandle.sunLight.position.set(pose.position.x + 80, pose.position.y + 110, pose.position.z + 65);

    const nowMs = performance.now();
    if (!paused && gp.connected && snap.groundedWheels > 0) {
      const slipMax = Math.max(...snap.wheels.map((w) => Math.abs(w.slipRatio)));
      const rough = snap.dominantSurface.bumpAmplitude * Math.min(1, snap.speedMs / 20) * 18;
      gamepad.updateRumble(Math.min(1, rough), Math.min(1, slipMax * 0.5), nowMs);
    }

    ctx.renderer.render(sceneHandle.scene, sceneHandle.camera);

    latestState = makeState(smoothedFrameMs > 0 ? 1000 / smoothedFrameMs : 0, smoothedFrameMs);
    if (nowMs - lastOverlayUpdateMs >= 80 || lastOverlayUpdateMs === 0) {
      overlay.update(latestState);
      lastOverlayUpdateMs = nowMs;
    }
  });
}

bootstrap().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message, err);
  showFatalError(message);
});
