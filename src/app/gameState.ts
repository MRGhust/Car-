export type RendererBackendName = 'webgpu' | 'webgl2' | 'unknown';

export interface GameDebugState {
  readonly phase: 0 | 1;
  readonly backend: RendererBackendName;
  readonly fps: number;
  readonly frameTimeMs: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly textures: number;
  readonly seed: number;
  readonly shot: number | null;
  readonly debug: boolean;
  readonly autodrive: boolean;
}

declare global {
  interface Window {
    readonly __game?: GameDebugState;
  }
}

export function freezeGameState(state: GameDebugState): GameDebugState {
  return Object.freeze({ ...state });
}

export function installReadOnlyGameState(
  target: object,
  getSnapshot: () => GameDebugState,
): void {
  Object.defineProperty(target, '__game', {
    configurable: true,
    enumerable: true,
    get: getSnapshot,
  });
}
