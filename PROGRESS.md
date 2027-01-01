# Forest Rally — Progress

## Done
- **Phase 0: Setup** (completed 2027-01-01)
  - Project scaffold with exact pinned stack: `three@0.188.0`, `@types/three@0.188.0`, `@dimforge/rapier3d-compat@0.21.0`, `typescript@7.1.2`, `vite@8.4.6`, `vitest@5.1.2`, `@types/node@22.20.8`.
  - Scripts in `package.json`: `dev`, `build`, `preview`, `check` (`tsc --noEmit`), `test` (`vitest run`), `test:watch` (`vitest`).
  - Idempotent setup script `scripts/setup-env.sh` + repo-scoped `.agents/environment.json` (`npm ci` + shallow clone of `three.js` tag `r188` into git-ignored `reference/three/` at commit `ef8cc6431ec0caea30aa9326dcf5d55d83f77391`). Verified two consecutive clean runs exiting `0`.
  - Strict TypeScript 7 config (`tsconfig.json`), Vite 8 config (`vite.config.ts`, `VITE_BASE_PATH` defaulting to `./`), Vitest 5 Node config (`vitest.config.ts`), `src/vite-env.d.ts`, `.gitignore`, `ASSETS.md`.
  - WebGPU renderer foundation (`src/render/renderer.ts`) using `WebGPURenderer` from `three/webgpu` with automatic WebGL2 fallback, `THREE.AgXToneMapping`, `THREE.PCFShadowMap`, `THREE.Timer` (called with no args to avoid r186–r188 negative-delta visibility bug), and resize handling.
  - Lit ground plane scene (`src/render/greyboxScene.ts`) using `MeshStandardNodeMaterial`, hemisphere light, shadowed directional light, distance fog, procedural grid `CanvasTexture`, and calibration block.
  - Read-only `window.__game` snapshot (`src/app/gameState.ts`), URL param parser (`src/app/urlParams.ts`), minimal debug overlay (`src/ui/debugOverlay.ts`: backend badge by default in Phase 0, full stats on `?debug=1`, toggleable with `H`).
  - Inline SVG favicon in `index.html` to prevent `/favicon.ico` 404 console error.
  - Smoke tests (`tests/phase0.smoke.test.ts`): 5/5 passing.
  - Verification: `npm run check`, `npm test`, and `npm run build` all pass. Browser preview rendered cleanly on **WebGL2 fallback** (no WebGPU GPU in cloud sandbox), `Draws: 5`, `Tris: 2,011` (`1,984` from `Background.js` `SphereGeometry(1,32,32)` when using `scene.backgroundNode` + `12` shadow box + `12` marker box + `2` ground + `1` output), `Textures: 5`, **0 console errors**.

## Next
- **Phase 1: Drivable grey box**
  - **First step (required by Q4):** download and inspect `Models/CarConcept/GLB/CarConcept.glb` from `KhronosGroup/glTF-Sample-Assets` (note: user confirms `GLB/CarConcept.glb` requires `KHR_texture_basisu` — inspect node tree, scale, forward axis, and measure exact `wheelbase`, `track`, and `wheelRadius` from its wheel nodes). Store them in `src/car/carSpec.ts` (visual GLB integration stays in Phase 5).
  - Pure math (`src/math/*`), stage generator (`src/stage/*`), vehicle physics (`src/vehicle/*`), Rapier 120 Hz fixed-step simulation with render interpolation (`src/sim/*`), keyboard + Xbox gamepad input (`src/input/*`), grey-box terrain/road/bridge/car meshes + chase/far-chase camera (`src/render/*`), and full Vitest suite mapped to every SPEC §15 Phase 1 acceptance criterion.

## Approved Decisions (Phase 0 & Phase 1)
- **Q1 (Bridge/ford):** Wooden bridge over shallow stream bed + water puddle/shallow section so both bridge colliders and `water: 0.35` grip are exercised.
- **Q2 (Build-time deps):** Defer `@dgreenheck/ez-tree@1.1.0`, `@gltf-transform/cli@4.5.1`, and `meshoptimizer@1.3.0` until Phases 4/5/7.
- **Q3 (Setup script):** Repo-scoped `.agents/environment.json` running `bash scripts/setup-env.sh`.
- **Q4 (`carSpec.ts` dimensions):** Do NOT use guessed dimensions. Before Phase 1 coding, read `Models/CarConcept/GLB/CarConcept.glb` and measure wheelbase, track, and wheel radius from its wheel nodes. Visual integration stays in Phase 5.
- **Q5 (Overlay visibility):** Show minimal backend badge by default in Phase 0/1 grey-box, full stats on `?debug=1`.
- **Q6 (Assist preset for Phase 1 tests):** `0–100`, `60 km/h lock`, `handbrake`, `rest`, and `autodrive` on **Normal**; `80–0` braking verified on **both Normal (ABS) and Pro (no ABS)**.
- **Q7 (Reverse on `S`/`Down`):** Auto-engage reverse in auto mode when holding brake at `< 0.5 m/s`; manual shift in manual mode.
- **Q8 (Cameras in Phase 1):** Chase + Far Chase (`C` cycles); Cockpit + Hood in Phase 5.
- **Q9 (`R` reset / `Esc` pause):** `R` resets unconditionally to nearest centreline facing forward (`+0.5 m` drop, zero velocity, `+5 s` penalty); `Esc` toggles minimal pause state/banner.
- **Q10 (Base path):** `VITE_BASE_PATH` env var defaulting to `'./'`.
- **Q11 (Test stage):** Isolated vehicle tests run on `createFlatTestStage('packed_gravel')`; `autodrive` runs on the full seeded 3.5 km stage.
- **Phase 1 steer-lock test change:** "Full steering lock at 60 km/h" must use the **maximum mechanical steer angle (`32°`)**, not the speed-reduced angle.
- **Strict acceptance rule:** Never loosen an acceptance threshold or special-case a test to make it pass. If a target cannot be met, stop and report why.

## Known Issues / Unverified Items
- Cloud browser sandbox has no WebGPU GPU, so Phase 0 verified on the **WebGL2 fallback**; native **WebGPU** backend remains to be verified on user hardware (RTX 5070).
- Browser sandbox HUD surfaces `console.error` only (does not expose `console.warn` stream or `page.evaluate`), so in-page `window.__game` inspection and `console.warn` absence could not be verified directly in the browser (read-only `window.__game` behavior is covered by Vitest unit tests).
- Vite emits a non-fatal chunk-size warning (>500 kB) for the single bundled `three/webgpu` chunk (`838.96 kB` raw / `228.07 kB` gzipped); revisit code splitting in Phase 7 when optimizing initial download budget.
- Using `scene.backgroundNode = color(...)` creates a 1,984-triangle internal sphere (`Background.js` in `r188`); will be replaced by the HDRI sky in Phase 2.
