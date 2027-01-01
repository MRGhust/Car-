export type RendererBackendName = 'webgpu' | 'webgl2' | 'unknown';

export interface CarDebugState {
  readonly position: readonly [number, number, number];
  readonly forward: readonly [number, number, number];
  readonly speedKmh: number;
  readonly rpm: number;
  readonly gear: number; // -1 = R, 0 = N, 1..6
  readonly groundedWheels: number;
  readonly distanceS: number;
  readonly lateralOffsetM: number;
  readonly surface: string;
  readonly wheelCompression: readonly [number, number, number, number];
  readonly wheelSlipRatio: readonly [number, number, number, number];
}

export interface GameDebugState {
  readonly phase: 0 | 1 | 2;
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
  readonly autodriveFinished: boolean;
  readonly stageLengthM: number;
  readonly timeS: number;
  readonly penaltyS: number;
  readonly resetCount: number;
  readonly paused: boolean;
  readonly autoTransmission: boolean;
  readonly cameraMode: 'chase' | 'far_chase';
  readonly car: CarDebugState | null;
}

declare global {
  interface Window {
    readonly __game?: GameDebugState;
  }
}

export function freezeGameState(state: GameDebugState): GameDebugState {
  return Object.freeze({
    ...state,
    car:
      state.car === null
        ? null
        : Object.freeze({
            ...state.car,
            position: Object.freeze([...state.car.position]) as readonly [number, number, number],
            forward: Object.freeze([...state.car.forward]) as readonly [number, number, number],
            wheelCompression: Object.freeze([...state.car.wheelCompression]) as readonly [
              number,
              number,
              number,
              number,
            ],
            wheelSlipRatio: Object.freeze([...state.car.wheelSlipRatio]) as readonly [
              number,
              number,
              number,
              number,
            ],
          }),
  });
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
