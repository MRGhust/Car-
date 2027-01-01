import { describe, expect, it } from 'vitest';
import {
  freezeGameState,
  installReadOnlyGameState,
  type GameDebugState,
} from '../src/app/gameState.ts';
import { parseUrlParams } from '../src/app/urlParams.ts';

describe('parseUrlParams', () => {
  it('returns defaults for empty query string', () => {
    expect(parseUrlParams('')).toEqual({
      debug: false,
      shot: null,
      autodrive: false,
      seed: 1337,
      assists: 'normal',
    });
  });

  it('parses debug, shot, autodrive, numeric seed, and assists flags', () => {
    expect(
      parseUrlParams('?debug=1&shot=3&autodrive=1&seed=42&assists=pro'),
    ).toEqual({
      debug: true,
      shot: 3,
      autodrive: true,
      seed: 42,
      assists: 'pro',
    });
  });

  it('hashes string seeds deterministically into uint32', () => {
    const a = parseUrlParams('?seed=nordic-stage').seed;
    const b = parseUrlParams('?seed=nordic-stage').seed;
    const c = parseUrlParams('?seed=other-stage').seed;
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(Number.isInteger(a)).toBe(true);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThanOrEqual(0xffffffff);
  });

  it('ignores invalid shot values and unknown assist presets', () => {
    expect(parseUrlParams('?shot=0&assists=ultra')).toMatchObject({
      shot: null,
      assists: 'normal',
    });
    expect(parseUrlParams('?shot=6')).toMatchObject({ shot: null });
    expect(parseUrlParams('?shot=2.5')).toMatchObject({ shot: null });
  });
});

describe('gameState', () => {
  it('freezes snapshots and exposes a read-only __game getter', () => {
    const state: GameDebugState = {
      phase: 0,
      backend: 'webgpu',
      fps: 60,
      frameTimeMs: 16.6,
      drawCalls: 1,
      triangles: 2,
      textures: 1,
      seed: 1337,
      shot: null,
      debug: true,
      autodrive: false,
      autodriveFinished: false,
      stageLengthM: 0,
      timeS: 0,
      penaltyS: 0,
      resetCount: 0,
      paused: false,
      autoTransmission: true,
      cameraMode: 'chase',
      car: null,
    };

    const target: { __game?: GameDebugState } = {};
    let current = freezeGameState(state);
    installReadOnlyGameState(target, () => current);

    expect(Object.isFrozen(target.__game)).toBe(true);
    expect(target.__game?.backend).toBe('webgpu');
    expect(() => {
      (target as Record<string, unknown>).__game = {};
    }).toThrow(TypeError);

    current = freezeGameState({ ...state, backend: 'webgl2', drawCalls: 4 });
    expect(target.__game?.backend).toBe('webgl2');
    expect(target.__game?.drawCalls).toBe(4);
  });
});
