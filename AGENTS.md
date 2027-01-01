# Project rules: Forest Rally (Three.js)

Every conversation starts fresh. Before doing anything, read:
1. `SPEC.md`: what we are building, and the acceptance criteria of each phase.
2. `PROGRESS.md`: current state. If it does not exist, we are at Phase 0.

## Stack (pinned; ask before swapping, upgrading or adding runtime dependencies)
- Node >= 22.12, TypeScript 7 (strict), Vite 8, Vitest 5. Vanilla TS + DOM/CSS, no UI framework.
- three@0.188.0 and @types/three@0.188.0: `WebGPURenderer` from `three/webgpu`, shaders and post in TSL (`three/tsl`), automatic WebGL2 fallback.
- @dimforge/rapier3d-compat@0.21.0 for the physics world and collisions.
- Build-time only: @dgreenheck/ez-tree@1.1.0, @gltf-transform/cli@4.5.1, meshoptimizer@1.3.0.

## Never write APIs from memory
- Clone three.js at tag `r188` into `reference/three/` (git-ignored). Base rendering code on its `examples/webgpu_*.html`, and Rapier setup on `examples/physics_rapier_*.html`.
- Check Rapier calls against the `.d.ts` files in `node_modules`.
- `WebGPURenderer` does not run `onBeforeCompile` or GLSL `ShaderMaterial`. Use node materials.
- Post-processing uses `THREE.RenderPipeline`, as in the r188 examples.

## Code
- Small modules with one job, under 400 lines each. Metres, kilograms, seconds; Y is up.
- No placeholders, TODOs, stubs, fake data or "simplified for now" code. If something cannot be done, stop and say why and what you tried.
- Physics runs at a fixed 120 Hz with render interpolation. Vehicle and stage logic are pure and testable in Node without a renderer.
- All randomness is seeded: same seed, same stage.

## Definition of done (every task)
1. `npm run check` (tsc --noEmit), `npm test` and `npm run build` pass.
2. Run it in the browser. No console errors and no repeating warnings.
3. If visuals changed, take screenshots of the benchmark shots (`?shot=1..5`).
4. Report with evidence. State plainly what you could not verify.
5. Update `PROGRESS.md` (done / next / known issues / decisions), commit and push.

## Performance in the cloud
The cloud browser may have no GPU (software rendering, possibly no WebGPU). Never judge FPS there, and never lower visual quality because frames are slow there. Report backend, draw calls, triangles and texture memory instead. I measure FPS on my own PC (RTX 5070).

## Assets
Only CC0 or CC BY. Record every asset in `ASSETS.md` (source URL, author, licence). No brand logos or trademarks, nothing ripped from games, no copyrighted sound or music.

## Scope
Do only the phase or task I asked for. No unrelated refactors.
