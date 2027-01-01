import './styles.css';
import {
  freezeGameState,
  installReadOnlyGameState,
  type GameDebugState,
} from './app/gameState.ts';
import { parseUrlParams } from './app/urlParams.ts';
import { createPhase0Scene } from './render/greyboxScene.ts';
import { createRenderer } from './render/renderer.ts';
import { DebugOverlay } from './ui/debugOverlay.ts';

function showFatalError(message: string): void {
  const box = document.createElement('div');
  box.className = 'fatal-error';
  box.setAttribute('role', 'alert');
  box.textContent = `Renderer initialization failed: ${message}`;
  document.body.appendChild(box);
}

async function bootstrap(): Promise<void> {
  const urlParams = parseUrlParams(window.location.search);
  const canvas = document.getElementById('scene-canvas');
  const overlayEl = document.getElementById('debug-overlay');

  if (!(canvas instanceof HTMLCanvasElement) || !(overlayEl instanceof HTMLElement)) {
    throw new Error('Missing required #scene-canvas or #debug-overlay element.');
  }

  const sceneHandle = createPhase0Scene();
  const overlay = new DebugOverlay(overlayEl, urlParams.debug);
  const ctx = await createRenderer(canvas, sceneHandle.camera);

  let latestState: GameDebugState = freezeGameState({
    phase: 0,
    backend: ctx.backend,
    fps: 0,
    frameTimeMs: 0,
    drawCalls: 0,
    triangles: 0,
    textures: 0,
    seed: urlParams.seed,
    shot: urlParams.shot,
    debug: urlParams.debug,
    autodrive: urlParams.autodrive,
  });

  installReadOnlyGameState(window, () => latestState);

  let smoothedFrameMs = 16.67;
  let lastOverlayUpdateMs = 0;

  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyH') {
      overlay.toggle();
    }
  });

  window.addEventListener('beforeunload', () => {
    sceneHandle.dispose();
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

    ctx.renderer.render(sceneHandle.scene, sceneHandle.camera);

    const nowMs = performance.now();
    const info = ctx.renderer.info;
    latestState = freezeGameState({
      phase: 0,
      backend: ctx.backend,
      fps: smoothedFrameMs > 0 ? 1000 / smoothedFrameMs : 0,
      frameTimeMs: smoothedFrameMs,
      drawCalls: info.render.drawCalls,
      triangles: info.render.triangles,
      textures: info.memory.textures,
      seed: urlParams.seed,
      shot: urlParams.shot,
      debug: urlParams.debug,
      autodrive: urlParams.autodrive,
    });

    if (nowMs - lastOverlayUpdateMs >= 100 || lastOverlayUpdateMs === 0) {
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
